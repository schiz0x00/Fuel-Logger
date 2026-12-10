import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
// PINNED TO expo-router 57.0.28. Not re-exported from the package root,
// and expo-router's package.json has no "exports" field, so deep paths are
// not gated by semver: an upgrade can move or remove this file without a
// major version bump. The test in tests/imports.test.ts asserts that it
// still exists, so a restructure breaks the build rather than the app.
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, TextInput, View } from "react-native";

import { Field, FieldGroup, FieldRow, SheetBar, useIconName } from "@/components/form";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useScreenInsets } from "@/components/layout";
import { Button, EmptyState, SectionHeader, Touchable, Txt } from "@/components/ui";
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
import { isMissingRouteId } from "@/utils/routeParams";
import { formatDecimal, formatPlain } from "@/utils/intl";
import { deriveChain } from "@/utils/analytics";
import { moneySeed, storedMoneyValue } from "@/utils/formRules";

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
          // The full token, not a token minus something: the visual target
          // stays at the platform minimum even though theme.hitSlop adds
          // 8pt each side, so small text never has to rely on the slop to
          // be tappable.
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

  const { chain, allFillUps } = useFuel();
  const { addTrip, updateTrip, endTrip, activeVehicle, activeVehicleId, unitSystem, vehicles } =
    useSettings();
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
  // Seeded at the stored value's own precision, the way the vehicle form
  // seeds the tank size: a fixed two decimals rounds a stored 10.999 to
  // "11.00", which compared dirty against the raw value and would have
  // saved the rounded number. `costSeedValue` is the value the seed actually
  // represents, which is what the dirty check compares against.
  const costSeed = trip?.cost !== undefined ? moneySeed(trip.cost) : null;
  const costSeedValue = costSeed?.value;
  const [costInput, setCostInput] = useState(() =>
    // formatNumber, not String(). String() always emits a period, and the
    // locale parser reads that period as a group separator in every
    // comma-decimal locale — so a trip cost of 12.50 was seeded as "12.5"
    // and came back as 125, a ten-fold inflation of the money the user
    // actually spent. The trip cost field covers tolls and parking, so this
    // is money the user is tracking to the cent.
    costSeed === null ? "" : formatNumber(costSeed.value, costSeed.digits),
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

  /**
   * The vehicle this form is about. An edit belongs to the trip's vehicle,
   * which need not be the active one — a link or a web URL can open another
   * vehicle's trip — so the subtitle names it and "Use latest" reads its
   * fill-ups, not the active vehicle's.
   */
  const tripVehicle = trip !== null ? (vehicles.find((v) => v.id === trip.vehicleId) ?? null) : null;
  const subtitleVehicle = trip !== null ? tripVehicle : activeVehicle;

  // The vehicle's most recent reading, in display units — the common answer to
  // "where was the odometer when the trip started". For an edit that is the
  // trip vehicle's own latest reading, derived from all fill-ups because the
  // context's chain only ever holds the active vehicle's.
  const latestOdometer = useMemo(() => {
    if (trip !== null) {
      const own = deriveChain(
        allFillUps.filter((f) => f.vehicleId === trip.vehicleId),
        unitSystem,
      );
      return own.length === 0 ? null : own[own.length - 1].odometer;
    }
    if (chain.length === 0) return null;
    return chain[chain.length - 1].odometer;
  }, [trip, allFillUps, chain, unitSystem]);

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
      !sameNumber(costInput, costSeedValue) ||
      notes !== (trip.notes ?? "")
    );
  }, [settled, trip, seedStart, seedEnd, costSeedValue, name, startInput, endInput, costInput, notes]);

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
      // An untouched cost still holds its seed, so write the stored amount
      // back exactly rather than the rounded number the seed displays.
      cost: storedMoneyValue(trip?.cost, cost, costSeedValue ?? null, cost),
      notes: notes.trim() === "" ? undefined : notes.trim(),
    };
  }

  function commit(complete: boolean) {
    // Checked synchronously at entry: a second tap landing before the
    // dismiss unmounts the form would otherwise create a second trip.
    // The ref is set below, in the same tick as the save, so a form that
    // fails validation still leaves the user free to correct and retry.
    if (settledRef.current) return;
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

  // Only creating needs an active vehicle. An existing trip carries its own
  // vehicle, so with none active it can still be opened and edited.
  if (!isEditing && activeVehicle === null) {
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
        subtitle={`${subtitleVehicle?.name ?? "This vehicle"} · ${unitSystem === "imperial" ? "miles" : "kilometers"}`}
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
              label="Other costs"
              suffix={moneyLabel(code)}
              value={costInput}
              onChangeText={setCostInput}
              placeholder={formatNumber(142.5, 2)}
              numeric
              error={(attempted || touched.cost) ? costError : null}
              onBlur={() => setTouched((t) => ({ ...t, cost: true }))}
              inputRef={costRef}
              hint={
                cost === null
                  ? "Tolls, parking and anything else. Fuel you assign to this trip is added on its own."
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

  const [heldTrip, setHeldTrip] = useState<Trip | null>(null);
  // Hold the last trip this screen found. Deleting it while its form is open
  // removes it from `trips`, and resolving that as "not found" flashed the
  // not-found screen over the closing form. "Not found" is decided by what
  // matched when loading finished; once found, the form keeps the last
  // record until it unmounts — never the not-found state, never a blank
  // create form.
  if (trip !== null && heldTrip?.id !== trip.id) {
    setHeldTrip(trip);
  }
  const effectiveTrip =
    trip ?? (typeof id === "string" && heldTrip?.id === id ? heldTrip : null);

  // A present-but-unknown id is not "no id": resolving it to null would open
  // a New Trip form, and saving would create a trip the user believed they
  // were editing. Only an absent id opens the create form.
  const missing = !loading && isMissingRouteId(id, effectiveTrip);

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
        <TripForm key={effectiveTrip?.id ?? "new-trip"} trip={effectiveTrip} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 8 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    maxWidth: "100%",
  },
  inlineActions: { marginTop: 2, flexDirection: "row" },
  inlineAction: { paddingVertical: 6 },
  footer: { marginTop: 8, gap: 8 },
});
