import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
// PINNED TO expo-router 57.0.28. Not re-exported from the package root,
// and expo-router's package.json has no "exports" field, so deep paths are
// not gated by semver: an upgrade can move or remove this file without a
// major version bump. The test in tests/imports.test.ts asserts that it
// still exists, so a restructure breaks the build rather than the app.
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, TextInput, View } from "react-native";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useScreenInsets } from "@/components/layout";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  InsetGroup,
  SectionHeader,
  Touchable,
  Txt,
} from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import type { Trip } from "@/types";
import { moneyLabel } from "@/utils/currency";
import { convertDistance, distanceLabel, type UnitSystem } from "@/utils/units";
import { formatNumber, parseLocalizedNumber, sameNumber } from "@/utils/localeNumber";
import { confirmDestructive } from "@/utils/confirm";
import { useDismiss } from "@/hooks/useDismiss";
import { formatDecimal, formatPlain } from "@/utils/intl";

/**
 * A trip is a named run of fill-ups. The record carries its own odometers and
 * cost so a trip can be summarised without re-deriving it from a chain that
 * may since have been edited.
 */

const PRESET_NAMES = [
  "Road Trip",
  "Commute",
  "Business Travel",
  "Vacation",
  "Weekend Getaway",
  "Cross-Country",
];

// Locale-aware parsing, the same contract as the fill-up form: the keypad
// renders the locale's separator, so "12,5" has to survive the round trip.
// The parser itself is shared with the fill-up form — see
// utils/localeNumber.ts — so the two cannot drift apart.

// Money on this screen goes through useMoney() inside TripForm, so the cost a
// trip was logged at follows the currency the user picked. There is no
// module-scope money helper here to fall out of step with that setting.

function Decorative({ children }: { children: React.ReactNode }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

function useIconName(): (sf: string, feather: string) => string {
  const theme = useTheme();
  return (sf, feather) => (theme.isIOS ? sf : feather);
}

/** iOS gets an inset-grouped container; Android a Material surface. */
function FieldGroup({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  if (theme.isIOS) return <InsetGroup>{children}</InsetGroup>;
  // Unpadded: FieldRow owns the padding, so the Material separator spans the
  // card edge to edge instead of floating 16px in from both sides.
  return <Card padded={false}>{children}</Card>;
}

function FieldRow({ children, divided }: { children: React.ReactNode; divided?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.fieldRow,
        {
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.md,
          borderTopWidth: divided === true ? theme.platform.hairlineWidth : 0,
          borderTopColor: theme.colors.separator,
        },
      ]}
    >
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  numeric,
  integer,
  autoFocus,
  hint,
  error,
  onBlur,
  onSubmitEditing,
  inputRef,
  multiline,
  suffix,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  numeric?: boolean;
  integer?: boolean;
  autoFocus?: boolean;
  hint?: string;
  error?: string | null;
  onBlur?: () => void;
  onSubmitEditing?: () => void;
  inputRef?: React.RefObject<TextInput | null>;
  multiline?: boolean;
  suffix?: string;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const hasError = typeof error === "string" && error !== "";
  // The visible label carries the suffix, so the spoken one must too —
  // otherwise VoiceOver reads "Cost" and never says which currency.
  const spokenLabel =
    typeof suffix === "string" && suffix !== "" ? `${label}, ${suffix}` : label;
  return (
    <View style={styles.fieldBlock}>
      <Txt variant="subhead" color="textSecondary">
        {label}
        {typeof suffix === "string" && suffix !== "" ? ` (${suffix})` : ""}
      </Txt>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.placeholder}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        multiline={multiline}
        keyboardType={
          numeric === true && Platform.OS === "ios"
            ? integer === true
              ? "number-pad"
              : "decimal-pad"
            : undefined
        }
        inputMode={
          numeric === true ? (integer === true ? "numeric" : "decimal") : "text"
        }
        returnKeyType={multiline === true ? "default" : "next"}
        onSubmitEditing={onSubmitEditing}
        selectionColor={theme.colors.primary}
        accessibilityLabel={spokenLabel}
        style={[
          styles.input,
          theme.type.body,
          {
            color: theme.colors.inputText,
            backgroundColor: theme.colors.input,
            borderRadius: theme.radius.md,
            borderWidth: hasError ? 1.5 : theme.platform.hairlineWidth,
            borderColor: hasError ? theme.colors.bad : theme.colors.border,
            minHeight: multiline === true ? 88 : theme.platform.minTouch + 8,
          },
          multiline === true ? styles.multilineInput : null,
        ]}
      />
      {hasError ? (
        <View style={styles.hintRow}>
          <Decorative>
            <Icon name={icon("exclamationmark.circle.fill", "alert-circle")} size={13} color={theme.colors.bad} />
          </Decorative>
          <Txt variant="caption" style={[styles.hintText, { color: theme.colors.bad }]} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        </View>
      ) : typeof hint === "string" && hint !== "" ? (
        <Txt variant="caption" color="textTertiary" style={styles.hintText}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

function SheetBar({
  title,
  subtitle,
  onCancel,
  onSave,
}: {
  title: string;
  subtitle?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const theme = useTheme();
  // headerShown: false, so this bar owns the top inset — none on an iOS sheet,
  // which sits below the status bar; the full status bar on Android.
  const { top } = useScreenInsets({ presentation: "sheet" });
  return (
    <View
      style={[
        styles.sheetBar,
        {
          paddingTop: top + theme.space.sm,
          paddingHorizontal: theme.space.lg,
          paddingBottom: theme.space.sm,
          backgroundColor: theme.colors.surface,
          borderBottomWidth: theme.platform.hairlineWidth,
          borderBottomColor: theme.colors.separator,
        },
      ]}
    >
      <Touchable
        onPress={onCancel}
        scaleOnPress={false}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
        accessibilityHint="Closes this form without saving"
        style={[styles.barButton, { minHeight: theme.platform.minTouch }]}
      >
        <Txt variant="callout" color="textSecondary">
          Cancel
        </Txt>
      </Touchable>
      <View style={styles.barTitle}>
        <Txt variant="callout" center numberOfLines={1}>
          {title}
        </Txt>
        {typeof subtitle === "string" && subtitle !== "" ? (
          <Txt variant="caption" color="textTertiary" center numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      <Touchable
        onPress={onSave}
        haptic="medium"
        scaleOnPress={false}
        accessibilityRole="button"
        accessibilityLabel="Save"
        style={[styles.barButton, { minHeight: theme.platform.minTouch }]}
      >
        <Txt variant="callout" style={{ color: theme.colors.primary }}>
          Save
        </Txt>
      </Touchable>
    </View>
  );
}

function PresetChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      haptic="selection"
      scaleOnPress={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          borderRadius: theme.radius.pill,
          // The full token, not a token minus something: Touchable sets
          // hitSlop to 0 on Android, so a chip that is 8pt short of 48dp has
          // no backstop and simply is not a legal touch target there.
          minHeight: theme.platform.minTouch,
          backgroundColor: selected ? theme.colors.selected : theme.colors.fill,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
        },
      ]}
    >
      <Txt variant="caption" color={selected ? "primary" : "text"}>
        {label}
      </Txt>
    </Touchable>
  );
}

function TripForm({ trip }: { trip: Trip | null }) {
  const theme = useTheme();
  const router = useRouter();
  const dismiss = useDismiss();
  const navigation = useNavigation();
  const { bottom } = useScreenInsets({ presentation: "sheet" });
  const icon = useIconName();

  const { chain } = useFuel();
  const { addTrip, updateTrip, endTrip, activeVehicle, activeVehicleId, unitSystem } = useSettings();
  // format = a total the user paid; code so the cost field can say which
  // currency the number under the user's fingers is meant to be.
  const { format, code } = useMoney();

  const isEditing = trip !== null;

  /**
   * The stored odometer readings, converted into the unit system on display.
   * The fields below are seeded from these, never from the raw record, so a
   * trip logged in kilometres stays legible after the app is switched to miles
   * — and so the two numbers the form subtracts are in the same units.
   */
  const seedStart = useMemo(() => {
    if (trip?.startOdometer === undefined) return null;
    return Math.round(convertDistance(trip.startOdometer, trip.startUnitSystem ?? unitSystem, unitSystem));
  }, [trip, unitSystem]);

  const seedEnd = useMemo(() => {
    if (trip?.endOdometer === undefined) return null;
    return Math.round(convertDistance(trip.endOdometer, trip.endUnitSystem ?? unitSystem, unitSystem));
  }, [trip, unitSystem]);

  const [name, setName] = useState(() => trip?.name ?? "");
  const [startInput, setStartInput] = useState(() =>
    seedStart === null ? "" : formatNumber(seedStart),
  );
  const [endInput, setEndInput] = useState(() =>
    seedEnd === null ? "" : formatNumber(seedEnd),
  );
  const [costInput, setCostInput] = useState(() =>
    // formatNumber, not String(). String() always emits a period, and the
    // locale parser reads that period as a group separator in every
    // comma-decimal locale — so a trip cost of 12.50 was seeded as "12.5"
    // and came back as 125, a ten-fold inflation of the money the user
    // actually spent. The trip cost field covers tolls and parking, so this
    // is money the user is tracking to the cent.
    trip?.cost === undefined ? "" : formatNumber(trip.cost, 2),
  );
  const [notes, setNotes] = useState(() => trip?.notes ?? "");
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState({ name: false, start: false, end: false, cost: false });
  const [settled, setSettled] = useState(false);

  const settledRef = useRef(false);
  const startRef = useRef<TextInput>(null);
  const endRef = useRef<TextInput>(null);
  const costRef = useRef<TextInput>(null);

  const distLabel = distanceLabel(unitSystem);
  const isActive = trip === null || trip.endedAt === undefined;

  // The vehicle's most recent reading, in display units — the common answer to
  // "where was the odometer when the trip started".
  const latestOdometer = useMemo(() => {
    if (chain.length === 0) return null;
    return chain[chain.length - 1].odometer;
  }, [chain]);

  const startOdometer = useMemo(() => parseLocalizedNumber(startInput), [startInput]);
  const endOdometer = useMemo(() => parseLocalizedNumber(endInput), [endInput]);
  const cost = useMemo(() => parseLocalizedNumber(costInput), [costInput]);

  const nameError = name.trim() === "" ? "Give this trip a name." : null;
  const startError =
    startInput.trim() !== "" && (startOdometer === null || startOdometer < 0)
      ? "That is not a number."
      : null;
  const endError = useMemo(() => {
    if (endInput.trim() === "") return null;
    if (endOdometer === null || endOdometer < 0) return "That is not a number.";
    if (startOdometer !== null && endOdometer < startOdometer) {
      return `Lower than the ${distLabel} reading at the start.`;
    }
    return null;
  }, [endInput, endOdometer, startOdometer, distLabel]);
  const costError =
    costInput.trim() !== "" && (cost === null || cost < 0) ? "That is not a number." : null;

  const distance =
    startOdometer !== null && endOdometer !== null && endOdometer >= startOdometer
      ? endOdometer - startOdometer
      : null;

  const canSave = nameError === null && startError === null && endError === null && costError === null;

  const dirty = useMemo(() => {
    if (settled) return false;
    if (trip === null) {
      return (
        name !== "" || startInput !== "" || endInput !== "" || costInput !== "" || notes !== ""
      );
    }
    return (
      name !== trip.name ||
      // Against the converted seeds, not the stored numbers, for the same
      // reason the fields were seeded from them.
      !sameNumber(startInput, seedStart ?? undefined) ||
      !sameNumber(endInput, seedEnd ?? undefined) ||
      !sameNumber(costInput, trip.cost) ||
      notes !== (trip.notes ?? "")
    );
  }, [settled, trip, seedStart, seedEnd, name, startInput, endInput, costInput, notes]);

  usePreventRemove(dirty, ({ data }) => {
    const action = data.action;
    if (settledRef.current) {
      navigation.dispatch(action);
      return;
    }
    // confirmDestructive, not Alert.alert: Alert is a no-op on web, so the
    // unsaved-changes guard was inert in the browser build and a half-typed
    // trip was lost to navigation with no prompt at all.
    confirmDestructive(
      "Discard changes?",
      "This trip has edits that have not been saved.",
      "Discard",
      () => {
        settledRef.current = true;
        navigation.dispatch(action);
      },
    );
  });

  /**
   * What to write for one odometer field. An untouched field keeps the exact
   * number it was stored with *and* the unit tag that number was stored under:
   * re-stamping the current unit system onto an unchanged value is how a
   * kilometre reading quietly becomes a mile reading. Only a value the user
   * actually typed is expressed in the units currently on screen.
   */
  function odometerField(
    raw: string,
    parsed: number | null,
    seed: number | null,
    storedValue: number | undefined,
    storedUnit: UnitSystem | undefined,
  ): { value: number | undefined; unit: UnitSystem | undefined } {
    if (parsed === null) return { value: undefined, unit: undefined };
    if (seed !== null && storedValue !== undefined && sameNumber(raw, seed)) {
      return { value: storedValue, unit: storedUnit };
    }
    return { value: parsed, unit: unitSystem };
  }

  function payload() {
    const start = odometerField(
      startInput,
      startOdometer,
      seedStart,
      trip?.startOdometer,
      trip?.startUnitSystem,
    );
    const end = odometerField(
      endInput,
      endOdometer,
      seedEnd,
      trip?.endOdometer,
      trip?.endUnitSystem,
    );
    return {
      name: name.trim(),
      startOdometer: start.value,
      startUnitSystem: start.unit,
      endOdometer: end.value,
      endUnitSystem: end.unit,
      cost: cost ?? undefined,
      notes: notes.trim() === "" ? undefined : notes.trim(),
    };
  }

  function commit(complete: boolean) {
    setAttempted(true);
    if (!canSave) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (trip !== null) {
      updateTrip(trip.id, payload());
      if (complete && trip.endedAt === undefined) endTrip(trip.id);
    } else {
      if (activeVehicleId === null) return;
      const created = addTrip({ vehicleId: activeVehicleId, ...payload() });
      if (complete) endTrip(created.id);
    }
    settledRef.current = true;
    setSettled(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    dismiss();
  }

  function handleCancel() {
    if (!dirty) {
      settledRef.current = true;
      setSettled(true);
      dismiss();
      return;
    }
    confirmDestructive(
      "Discard changes?",
      "This trip has edits that have not been saved.",
      "Discard",
      () => {
        settledRef.current = true;
        setSettled(true);
        dismiss();
      },
    );
  }

  if (activeVehicle === null) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          icon={icon("car", "truck")}
          title="No vehicle selected"
          message="Pick a vehicle in Settings before starting a trip."
          action={
            <Button
              label="Go to Settings"
              onPress={() => {
                settledRef.current = true;
                setSettled(true);
                dismiss();
                router.push("/(tabs)/settings");
              }}
              fullWidth={false}
              icon="settings"
            />
          }
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <SheetBar
        title={isEditing ? "Edit Trip" : "New Trip"}
        subtitle={`${activeVehicle.name} · ${unitSystem === "imperial" ? "miles" : "kilometres"}`}
        onCancel={handleCancel}
        onSave={() => commit(false)}
      />

      <KeyboardAwareScrollViewCompat
        bottomOffset={0}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, { paddingBottom: bottom + theme.space.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        <SectionHeader title="Trip" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="Name"
              value={name}
              onChangeText={setName}
              placeholder="Summer road trip"
              autoFocus={!isEditing}
              error={(attempted || touched.name) ? nameError : null}
              onBlur={() => setTouched((t) => ({ ...t, name: true }))}
              onSubmitEditing={() => startRef.current?.focus()}
            />
            <View style={styles.chipWrap}>
              {PRESET_NAMES.map((preset) => (
                <PresetChip
                  key={preset}
                  label={preset}
                  selected={name === preset}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setName(preset);
                  }}
                />
              ))}
            </View>
          </FieldRow>
        </FieldGroup>

        <SectionHeader title="Odometer" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="At the start"
              suffix={distLabel}
              value={startInput}
              onChangeText={setStartInput}
              placeholder={unitSystem === "imperial" ? "42500" : "68400"}
              numeric
              integer
              error={(attempted || touched.start) ? startError : null}
              onBlur={() => setTouched((t) => ({ ...t, start: true }))}
              onSubmitEditing={() => endRef.current?.focus()}
              inputRef={startRef}
              hint={
                latestOdometer === null
                  ? "Leave blank if you did not note it."
                  : `Your latest reading is ${formatDecimal(latestOdometer)} ${distLabel}.`
              }
            />
            {latestOdometer === null ? null : (
              <View style={styles.inlineActions}>
                <Touchable
                  onPress={() => {
                    Haptics.selectionAsync();
                    // formatNumber, not String(). The field's own parser
                    // reads a period as a group separator in a comma-decimal
                    // locale, so a seeded "12345" would come back as 12345
                    // in the wrong locale and 123.45 in the right one.
                    setStartInput(formatNumber(Math.round(latestOdometer)));
                  }}
                  haptic="none"
                  scaleOnPress={false}
                  hitSlop={theme.hitSlop}
                  accessibilityRole="button"
                  accessibilityLabel="Use the latest reading as the start"
                  style={styles.inlineAction}
                >
                  <Txt variant="caption" style={{ color: theme.colors.primary }}>
                    {`Use latest (${formatPlain(Math.round(latestOdometer))})`}
                  </Txt>
                </Touchable>
              </View>
            )}
          </FieldRow>
          <FieldRow divided>
            <Field
              label="At the end"
              suffix={distLabel}
              value={endInput}
              onChangeText={setEndInput}
              placeholder={unitSystem === "imperial" ? "43120" : "69420"}
              numeric
              integer
              error={(attempted || touched.end) ? endError : null}
              onBlur={() => setTouched((t) => ({ ...t, end: true }))}
              onSubmitEditing={() => costRef.current?.focus()}
              inputRef={endRef}
              hint="Leave blank while the trip is still running."
            />
            {distance === null ? null : (
              <Txt variant="caption" color="textSecondary" style={styles.inlineActions}>
                {`${formatDecimal(distance)} ${distLabel} on this trip`}
              </Txt>
            )}
          </FieldRow>
        </FieldGroup>

        <SectionHeader title="Cost & notes" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="Cost"
              suffix={moneyLabel(code)}
              value={costInput}
              onChangeText={setCostInput}
              placeholder="142.50"
              numeric
              error={(attempted || touched.cost) ? costError : null}
              onBlur={() => setTouched((t) => ({ ...t, cost: true }))}
              inputRef={costRef}
              hint={
                cost === null
                  ? "Tolls, parking, and anything else the trip cost you."
                  : `Recorded as ${format(cost)}.`
              }
            />
          </FieldRow>
          <FieldRow divided>
            <Field
              label="Notes"
              value={notes}
              onChangeText={setNotes}
              placeholder="Who was there, what broke, where you stopped…"
              multiline
            />
          </FieldRow>
        </FieldGroup>

        {isActive ? (
          <View style={styles.footer}>
            <Button
              label="Save and end trip"
              onPress={() => commit(true)}
              variant="secondary"
              icon="check"
              accessibilityHint="Saves the trip and marks it complete"
            />
            <Txt variant="caption" color="textTertiary" center>
              Ending it keeps every fill-up already assigned — only the trip status
              changes.
            </Txt>
          </View>
        ) : (
          <Txt variant="caption" color="textTertiary" center style={styles.footer}>
            This trip ended{" "}
            {trip !== null && trip.endedAt !== undefined
              ? new Date(trip.endedAt).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              : ""}
            . Saving here keeps it complete.
          </Txt>
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

export default function TripScreen() {
  const theme = useTheme();
  const dismiss = useDismiss();
  const icon = useIconName();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { trips, loading } = useSettings();

  const trip = useMemo(() => {
    if (typeof id !== "string" || id === "") return null;
    return trips.find((t) => t.id === id) ?? null;
  }, [id, trips]);

  // A present-but-unknown id is not "no id": resolving it to null would open
  // a New Trip form, and saving would create a trip the user believed they
  // were editing. Only an absent id opens the create form.
  const missing =
    !loading && typeof id === "string" && id !== "" && trip === null;

  return (
    <>
      <Stack.Screen
        options={{
          presentation: theme.isIOS ? "formSheet" : "modal",
          headerShown: false,
          animation: theme.isIOS ? "default" : "slide_from_bottom",
        }}
      />
      {loading ? (
        <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : missing ? (
        <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
          <EmptyState
            icon={icon("exclamationmark.circle", "alert-circle")}
            title="Trip not found"
            message="It may have been deleted, or belong to a different vehicle."
            action={<Button label="Close" onPress={() => dismiss()} fullWidth={false} />}
          />
        </View>
      ) : (
        <TripForm key={trip?.id ?? "new-trip"} trip={trip} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 8 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  fieldRow: { gap: 6 },
  fieldBlock: { gap: 6 },
  input: { paddingHorizontal: 14, paddingVertical: 12 },
  multilineInput: { textAlignVertical: "top" },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  hintText: { flex: 1 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    maxWidth: "100%",
  },
  inlineActions: { marginTop: 2, flexDirection: "row" },
  inlineAction: { paddingVertical: 6 },
  sheetBar: { flexDirection: "row", alignItems: "center", gap: 8 },
  barButton: { minWidth: 60, justifyContent: "center" },
  barTitle: { flex: 1, alignItems: "center" },
  footer: { marginTop: 8, gap: 8 },
});
