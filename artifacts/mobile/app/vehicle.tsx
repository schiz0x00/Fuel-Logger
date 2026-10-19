import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  StyleSheet,
  TextInput,
  View,
  type TextInput as TextInputType,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import {
  Button,
  Card,
  Icon,
  InsetGroup,
  SectionHeader,
  Touchable,
  Txt,
} from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings, type Vehicle } from "@/context/SettingsContext";
import { useTheme, type Theme } from "@/theme";
import { FUEL_TYPE_OPTIONS } from "@/utils/co2";
import { DEFAULT_FUEL_TYPE, type FuelType } from "@/types";
import { volumeFullLabel, type UnitSystem } from "@/utils/units";
import { formatNumber, parseLocalizedNumber } from "@/utils/localeNumber";

/**
 * The vehicle form, for both adding and editing.
 *
 * Validation is inline and immediate: the error sits under the field that
 * caused it, in the same words the field is in, and never as a modal that
 * blocks the form. A vehicle name is the only hard requirement — everything
 * else can be filled in later, and an incomplete vehicle is still a usable
 * vehicle.
 *
 * The form is keyed on the vehicle id in `VehicleScreen` below, so switching
 * targets remounts it and every field resets. The previous version re-synced
 * through a useEffect with a react-hooks/exhaustive-deps suppression, which
 * the React Compiler refuses to compile past.
 */

// ─── local primitives ───────────────────────────────────────────────────────

function groupSurface(theme: Theme): string {
  return theme.isIOS ? theme.colors.surface : theme.colors.fill;
}

function sym(sf: string, feather: string): string {
  return Platform.OS === "ios" ? sf : feather;
}

function Glyph({
  name,
  size = 20,
  color,
}: {
  name: string;
  size?: number;
  color: string;
}) {
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name={name} size={size} color={color} />
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  error,
  hint,
  required,
  autoFocus,
  inputRef,
  nextRef,
  keyboardType = "default",
  maxLength,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  autoFocus?: boolean;
  /** Bound to this input so the PREVIOUS field's "next" key can focus it. */
  inputRef?: React.RefObject<TextInputType | null>;
  nextRef?: React.RefObject<TextInputType | null>;
  keyboardType?: "default" | "numeric" | "decimal-pad" | "number-pad";
  maxLength?: number;
  onBlur?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <View style={styles.fieldHeader}>
        <Txt variant="footnote" color="textSecondary">
          {label.toUpperCase()}
          {required ? " *" : ""}
        </Txt>
        {error ? (
          <Txt variant="micro" color="bad">
            {error}
          </Txt>
        ) : null}
      </View>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.placeholder}
        keyboardType={keyboardType}
        autoFocus={autoFocus}
        maxLength={maxLength}
        returnKeyType={nextRef ? "next" : "done"}
        onSubmitEditing={() => nextRef?.current?.focus()}
        accessibilityLabel={required ? `${label}, required` : label}
        accessibilityHint={hint}
        style={[
          styles.input,
          {
            minHeight: theme.platform.minTouch,
            backgroundColor: theme.colors.input,
            borderColor: error ? theme.colors.bad : theme.colors.border,
            borderRadius: theme.platform.controlRadius,
            color: theme.colors.inputText,
          },
        ]}
        selectionColor={theme.colors.primary}
      />
      {error ? null : hint ? (
        <Txt variant="caption" color="textTertiary">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

function FormGroup({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <SectionHeader title={title} />
      <InsetGroup
        style={
          theme.isIOS
            ? undefined
            : {
                backgroundColor: theme.colors.fill,
                borderWidth: 0,
                borderRadius: theme.radius.xl,
              }
        }
      >
        <View
          style={[
            styles.groupBody,
            { backgroundColor: groupSurface(theme) },
          ]}
        >
          {children}
        </View>
      </InsetGroup>
      {footer ? (
        <Txt variant="footnote" color="textSecondary" style={styles.footer}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

function ActionRow({
  title,
  subtitle,
  icon,
  onPress,
  destructive,
  disabled,
  first,
}: {
  title: string;
  subtitle?: string;
  icon: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  first?: boolean;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic={destructive ? "medium" : "light"}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ disabled: disabled === true }}
      style={[
        styles.actionRow,
        {
          minHeight: theme.platform.minTouch,
          backgroundColor: groupSurface(theme),
          borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
          borderTopColor: theme.colors.separator,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Glyph name={icon} color={destructive ? theme.colors.bad : theme.colors.info} />
      <View style={styles.actionText}>
        <Txt variant="body" color={destructive ? "bad" : "text"}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="footnote" color="textSecondary">
            {subtitle}
          </Txt>
        ) : null}
      </View>
    </Touchable>
  );
}

interface ConfirmSpec {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  alternative?: { label: string; onPress: () => void };
}

function ConfirmDialog({
  spec,
  onCancel,
}: {
  spec: ConfirmSpec | null;
  onCancel: () => void;
}) {
  const theme = useTheme();
  if (!spec) return null;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <View style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}>
        <View style={styles.dialogWrap} pointerEvents="box-none">
          <Card padded={false} style={styles.dialog}>
            <View style={styles.dialogBody}>
              <Txt variant="headline" center>
                {spec.title}
              </Txt>
              <Txt variant="subhead" color="textSecondary" center>
                {spec.message}
              </Txt>
            </View>
            <View
              style={{
                height: theme.platform.hairlineWidth,
                backgroundColor: theme.colors.separator,
              }}
            />
            <View style={styles.dialogActions}>
              <Button
                label="Cancel"
                variant="secondary"
                onPress={onCancel}
                fullWidth={false}
                style={styles.dialogButton}
              />
              {spec.alternative ? (
                <Button
                  label={spec.alternative.label}
                  variant="ghost"
                  onPress={spec.alternative.onPress}
                  fullWidth={false}
                  style={styles.dialogButton}
                />
              ) : null}
              <Button
                label={spec.confirmLabel}
                variant={spec.destructive ? "destructive" : "primary"}
                onPress={spec.onConfirm}
                fullWidth={false}
                style={styles.dialogButton}
              />
            </View>
          </Card>
        </View>
      </View>
    </Modal>
  );
}

// ─── screen ─────────────────────────────────────────────────────────────────

/** Storage has not answered yet. Saying so beats rendering an empty form. */
function ScreenLoading({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <View
        style={styles.loading}
        accessible
        accessibilityRole="text"
        accessibilityLabel={label}
      >
        <ActivityIndicator color={theme.colors.primary} />
        <Txt variant="footnote" color="textSecondary">
          {label}
        </Txt>
      </View>
    </View>
  );
}

export default function VehicleScreen() {
  const { vehicles, loading } = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();

  // Until settings have been read, `vehicles` is empty, so an edit request
  // would resolve to "no such vehicle" and render the ADD form with the
  // keyboard already focused — one stray keystroke and a save would create a
  // duplicate instead of editing the vehicle that was asked for. The unit
  // system is wrong for the same reason: the tank-size field seeds from it.
  if (loading) {
    return (
      <ScreenLoading
        label={
          typeof id === "string" && id !== ""
            ? "Loading this vehicle…"
            : "Loading the vehicle form…"
        }
      />
    );
  }

  const existingVehicle = id
    ? (vehicles.find((v) => v.id === id) ?? null)
    : null;

  // Keying on the vehicle id remounts the form when the target changes, so
  // every field resets from scratch.
  return (
    <VehicleForm
      key={existingVehicle?.id ?? "new-vehicle"}
      vehicle={existingVehicle}
    />
  );
}

function VehicleForm({ vehicle }: { vehicle: Vehicle | null }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    addVehicle,
    updateVehicle,
    setVehicleArchived,
    deleteVehicle,
    setActiveVehicleId,
    activeVehicleId,
    vehicles,
    unitSystem,
  } = useSettings();
  const { allFillUps, deleteFillUpsForVehicle } = useFuel();

  const isEditing = vehicle !== null;
  const archived = vehicle?.archived === true;

  const [name, setName] = useState(vehicle?.name ?? "");
  const [make, setMake] = useState(vehicle?.make ?? "");
  const [model, setModel] = useState(vehicle?.model ?? "");
  const [year, setYear] = useState(vehicle?.year ?? "");
  const [fuelType, setFuelType] = useState<FuelType>(
    vehicle?.fuelType ?? DEFAULT_FUEL_TYPE,
  );
  const [tankSize, setTankSize] = useState(
    // formatNumber, not String(). String() always emits a period, and the
    // locale parser reads that period as a group separator in every
    // comma-decimal locale — so a tank size of 12.5 was seeded as "12.5" and
    // came back as 125.
    vehicle?.tankSize !== undefined ? formatNumber(vehicle.tankSize, 2) : "",
  );
  const [tankSizeUnit, setTankSizeUnit] = useState<UnitSystem>(
    vehicle?.tankSizeUnit ?? unitSystem,
  );
  const [submitted, setSubmitted] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [tankSizeTouched, setTankSizeTouched] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  const makeRef = useRef<TextInputType>(null);
  const modelRef = useRef<TextInputType>(null);
  const yearRef = useRef<TextInputType>(null);
  const tankRef = useRef<TextInputType>(null);

  const bottomPad = theme.isWeb ? 24 : insets.bottom;

  // ── validation ───────────────────────────────────────────────────────────

  const nameError =
    name.trim() === "" && (nameTouched || submitted) ? "Required" : null;

  const tankSizeError = useMemo(() => {
    const raw = tankSize.trim();
    if (raw === "" || !(tankSizeTouched || submitted)) return null;
    // The locale's own parser, not Number(). A user typing "12,5" in a
    // comma-decimal locale got NaN from Number(), and was told to type
    // numbers only.
    const value = parseLocalizedNumber(raw);
    if (value === null) return "Numbers only";
    if (value <= 0) return "Must be above 0";
    return null;
  }, [tankSize, tankSizeTouched, submitted]);

  const canSave = name.trim() !== "" && tankSizeError === null;

  // ── save ─────────────────────────────────────────────────────────────────

  const handleSave = () => {
    setSubmitted(true);
    // Read the tank value directly rather than through `tankSizeError`: that
    // memo is gated on `tankSizeTouched || submitted`, and this handler runs
    // before the `submitted` update has re-rendered, so a field that was typed
    // into and never blurred validated as empty and was silently dropped.
    const rawTankForSave = tankSize.trim();
    const parsedForSave =
      rawTankForSave === "" ? null : parseLocalizedNumber(rawTankForSave);
    const tankInvalid =
      parsedForSave !== null &&
      !(parsedForSave > 0);
    if (name.trim() === "" || tankInvalid) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    const rawTank = tankSize.trim();
    const parsedTank = rawTank === "" ? NaN : (parseLocalizedNumber(rawTank) ?? NaN);
    const tankData =
      Number.isFinite(parsedTank) && parsedTank > 0
        ? { tankSize: parsedTank, tankSizeUnit }
        : { tankSize: undefined, tankSizeUnit: undefined };

    if (vehicle) {
      updateVehicle(vehicle.id, {
        name: name.trim(),
        make: make.trim(),
        model: model.trim(),
        year: year.trim(),
        fuelType,
        ...tankData,
      });
    } else {
      addVehicle({
        name: name.trim(),
        make: make.trim(),
        model: model.trim(),
        year: year.trim(),
        fuelType,
        ...tankData,
      });
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  // ── vehicle actions ──────────────────────────────────────────────────────

  const fillUpCount = useMemo(() => {
    if (!vehicle) return 0;
    let n = 0;
    for (const f of allFillUps) if (f.vehicleId === vehicle.id) n += 1;
    return n;
  }, [allFillUps, vehicle]);

  const requestDelete = () => {
    if (!vehicle) return;
    const count = `${fillUpCount} ${fillUpCount === 1 ? "fill-up" : "fill-ups"}`;
    const isLast = vehicles.length === 1;

    const performDelete = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      // The cascade. A vehicle and its history live in two different
      // stores, and the vehicle is the foreign key for the history — so
      // deleting one without the other left records in storage that no
      // screen could show and that nothing in the app could reach.
      //
      // This screen and the Settings screen both offer "delete this
      // vehicle", and the Settings one cascades. This one did not, so
      // deleting a vehicle from here stranded its fill-ups and then told
      // the user the only way back was restoring a backup — which
      // REPLACES the whole history and reconnects nothing. The same
      // defect, in the second of the two places it could be reached from.
      deleteFillUpsForVehicle(vehicle.id);
      deleteVehicle(vehicle.id);
      setConfirm(null);
      router.back();
    };

    if (!isLast) {
      setConfirm({
        title: `Delete “${vehicle.name}”?`,
        message: `This deletes the vehicle and the ${count} recorded against it. There is no way back from inside Fuel Logger. Archiving keeps everything and just hides the vehicle from the picker.`,
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: performDelete,
        alternative: {
          label: "Archive instead",
          onPress: () => {
            setVehicleArchived(vehicle.id, true);
            setConfirm(null);
            router.back();
          },
        },
      });
      return;
    }

    setConfirm({
      title: "This is your only vehicle",
      message: `Deleting “${vehicle.name}” deletes its ${count} too. Every screen will read as empty, and there is no way back from inside Fuel Logger. Archiving does the same job without any of that.`,
      confirmLabel: "Continue",
      destructive: true,
      onConfirm: () => {
        setConfirm({
          title: `Permanently delete “${vehicle.name}”?`,
          message: `This deletes the vehicle and the ${count} recorded against it. This cannot be undone from inside Fuel Logger.`,
          confirmLabel: "Delete",
          destructive: true,
          onConfirm: performDelete,
        });
      },
    });
  };

  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <KeyboardAwareScrollViewCompat
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: bottomPad + theme.space.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {isEditing ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: theme.colors.fill,
                borderColor: archived ? theme.colors.warning : theme.colors.border,
              },
            ]}
            accessible
            accessibilityRole="text"
            accessibilityLabel={
              archived
                ? "This vehicle is archived. It keeps all of its fill-ups and service history but is hidden from the picker."
                : `Editing ${vehicle.name}`
            }
          >
            <Glyph
              name={archived ? sym("archivebox.fill", "archive") : sym("car", "truck")}
              color={archived ? theme.colors.warning : theme.colors.info}
            />
            <View style={styles.flex}>
              <Txt variant="subhead">{vehicle.name}</Txt>
              <Txt variant="footnote" color="textSecondary">
                {archived
                  ? "Archived. Its history is kept, but the vehicle is hidden from the picker."
                  : `${fillUpCount} ${fillUpCount === 1 ? "fill-up" : "fill-ups"} recorded against this vehicle.`}
              </Txt>
            </View>
          </View>
        ) : null}

        <FormGroup title="Vehicle">
          <Field
            label="Name"
            required
            value={name}
            onChange={setName}
            placeholder='e.g. "Daily Driver"'
            error={nameError}
            hint="Something you will recognise in a list"
            autoFocus={!isEditing}
            nextRef={makeRef}
            onBlur={() => setNameTouched(true)}
          />
          <Field
            label="Make"
            value={make}
            onChange={setMake}
            placeholder="e.g. Toyota"
            inputRef={makeRef}
            nextRef={modelRef}
          />
          <Field
            label="Model"
            value={model}
            onChange={setModel}
            placeholder="e.g. Camry"
            inputRef={modelRef}
            nextRef={yearRef}
          />
          <Field
            label="Year"
            value={year}
            onChange={setYear}
            placeholder="e.g. 2021"
            keyboardType="number-pad"
            maxLength={4}
            inputRef={yearRef}
            nextRef={tankRef}
          />
        </FormGroup>

        <FormGroup
          title="Fuel"
          footer="Used for CO₂ estimates. It has to match what you actually put in the tank."
        >
          {FUEL_TYPE_OPTIONS.map((option, index) => {
            const selected = fuelType === option.value;
            return (
              <Touchable
                key={option.value}
                onPress={() => {
                  Haptics.selectionAsync();
                  setFuelType(option.value);
                }}
                scaleOnPress={false}
                haptic="none"
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected }}
                accessibilityLabel={option.label}
                accessibilityHint={option.sublabel}
                style={[
                  styles.optionRow,
                  {
                    minHeight: theme.platform.minTouch,
                    borderTopWidth:
                      index === 0 ? 0 : theme.platform.hairlineWidth,
                    borderTopColor: theme.colors.separator,
                  },
                ]}
              >
                <View
                  style={[
                    styles.fuelGlyph,
                    {
                      backgroundColor: selected
                        ? theme.colors.primary
                        : theme.colors.fill,
                      borderRadius: theme.radius.sm,
                    },
                  ]}
                >
                  <Txt
                    variant="micro"
                    style={{
                      color: selected
                        ? theme.colors.onPrimary
                        : theme.colors.textSecondary,
                    }}
                  >
                    {option.glyph}
                  </Txt>
                </View>
                <View style={styles.actionText}>
                  <Txt variant="body">{option.label}</Txt>
                  <Txt variant="footnote" color="textSecondary">
                    {option.sublabel}
                  </Txt>
                </View>
                {selected ? (
                  <Glyph
                    name={sym("checkmark", "check")}
                    size={18}
                    color={theme.colors.primary}
                  />
                ) : null}
              </Touchable>
            );
          })}
        </FormGroup>

        <FormGroup
          title="Tank"
          footer="Optional. A tank size lets the app tell a full tank from a top-up, which is what makes fuel economy accurate."
        >
          <Field
            label={`Tank size (${volumeFullLabel(tankSizeUnit)})`}
            value={tankSize}
            onChange={setTankSize}
            placeholder={tankSizeUnit === "imperial" ? "e.g. 14.5" : "e.g. 55"}
            keyboardType="decimal-pad"
            error={tankSizeError}
            hint="Leave empty if you are not sure"
            inputRef={tankRef}
            onBlur={() => setTankSizeTouched(true)}
          />
          <View
            style={[
              styles.unitToggle,
              {
                borderTopColor: theme.colors.separator,
                borderTopWidth: theme.platform.hairlineWidth,
              },
            ]}
          >
            <Txt variant="footnote" color="textSecondary" style={styles.flex}>
              Measured in
            </Txt>
            <SegmentedUnits
              value={tankSizeUnit}
              onChange={setTankSizeUnit}
              unitSystem={unitSystem}
            />
          </View>
        </FormGroup>

        {isEditing && vehicle ? (
          <FormGroup title="This vehicle">
            <ActionRow
              first
              title="Set as active vehicle"
              subtitle={
                activeVehicleId === vehicle.id
                  ? "Already the active vehicle"
                  : "Dashboard, history and stats follow the active vehicle"
              }
              icon={sym("checkmark.circle", "check-circle")}
              disabled={activeVehicleId === vehicle.id}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setActiveVehicleId(vehicle.id);
                router.back();
              }}
            />
            <ActionRow
              title={archived ? "Restore this vehicle" : "Archive this vehicle"}
              subtitle={
                archived
                  ? "Bring it back into the vehicle picker"
                  : "Hides it from the picker and keeps every fill-up and service record"
              }
              icon={sym("archivebox", "archive")}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                setVehicleArchived(vehicle.id, !archived);
                router.back();
              }}
            />
            <ActionRow
              title="Delete this vehicle"
              subtitle={`${fillUpCount} ${fillUpCount === 1 ? "fill-up" : "fill-ups"} will stop being shown. Archiving is the safer option.`}
              icon={sym("trash", "trash-2")}
              destructive
              onPress={requestDelete}
            />
          </FormGroup>
        ) : null}

        <Button
          label={isEditing ? "Save Changes" : "Add Vehicle"}
          icon="check"
          onPress={handleSave}
          disabled={!canSave}
          accessibilityHint="Saves the vehicle and returns to Settings"
        />

        {isEditing ? (
          <Button
            label="Cancel"
            variant="ghost"
            onPress={() => router.back()}
          />
        ) : null}
      </KeyboardAwareScrollViewCompat>

      <ConfirmDialog spec={confirm} onCancel={() => setConfirm(null)} />
    </View>
  );
}

function SegmentedUnits({
  value,
  onChange,
  unitSystem,
}: {
  value: UnitSystem;
  onChange: (next: UnitSystem) => void;
  unitSystem: UnitSystem;
}) {
  const theme = useTheme();
  const options: { key: UnitSystem; label: string }[] = [
    { key: "imperial", label: "Gallons" },
    { key: "metric", label: "Litres" },
  ];
  return (
    <View
      style={[
        styles.unitSegments,
        {
          backgroundColor: theme.colors.fill,
          borderRadius: theme.radius.sm,
        },
      ]}
      accessibilityRole="tablist"
      accessibilityLabel="Tank size unit"
    >
      {options.map((option) => {
        const selected = value === option.key;
        return (
          <Touchable
            key={option.key}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(option.key);
            }}
            scaleOnPress={false}
            haptic="none"
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            style={[
              styles.unitSegment,
              {
                backgroundColor: selected
                  ? theme.colors.surface
                  : "transparent",
                borderRadius: theme.radius.sm - 2,
                minHeight: theme.isAndroid ? 40 : 32,
              },
            ]}
          >
            <Txt variant="footnote" color={selected ? "text" : "textSecondary"}>
              {option.label}
            </Txt>
          </Touchable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  scroll: { padding: 16, gap: 24 },
  group: { gap: 8 },
  groupBody: { padding: 16, gap: 16 },
  footer: { paddingHorizontal: 4 },
  flex: { flex: 1 },
  field: { gap: 8 },
  fieldHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: -16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fuelGlyph: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  unitToggle: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 },
  unitSegments: { flexDirection: "row", padding: 4 },
  unitSegment: {
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  actionText: { flex: 1, gap: 4 },
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dialogWrap: { width: "100%", maxWidth: 400 },
  dialog: { overflow: "hidden" },
  dialogBody: { padding: 24, gap: 8 },
  dialogActions: { flexDirection: "row", flexWrap: "wrap" },
  dialogButton: { flexGrow: 1, flexBasis: 100 },
});
