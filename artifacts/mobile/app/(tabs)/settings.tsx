import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Segmented } from "@/components/charts";
import { Glyph, groupSurface, sym } from "@/components/form";
import { FloatingLayer, useScreenInsets } from "@/components/layout";
import {
  Button,
  Card,
  InsetGroup,
  SectionHeader,
  Touchable,
  Txt,
} from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useNotificationPermission } from "@/hooks/useReminders";
import { CONTACT_LEGAL, CONTACT_PRIVACY } from "@/legal/content";
import { useTheme } from "@/theme";
import { parseIsoDate, sortFillUps, type DerivedFillUp } from "@/utils/analytics";
import type { ColorSchemePreference, FillUp, PersistedSettings, Vehicle } from "@/types";
import { getFuelTypeOption } from "@/utils/co2";
import { CURRENCY_OPTIONS, currencyFractionDigits, currencySymbol } from "@/utils/currency";
import { budgetSeedDigits } from "@/utils/displayRules";
import { parseBackup, type ParsedBackup } from "@/utils/dataValidation";
import { ReattachDialog } from "@/components/ReattachDialog";
import { ConfirmDialog, type ConfirmSpec } from "@/components/ConfirmDialog";
import { formatNumber, parseLocalizedNumber } from "@/utils/localeNumber";
import { makeBackup, shareBackup, shareCsv } from "@/utils/exportCsv";
import {
  getStorageStatus,
  measureUsage,
  subscribeToStorageStatus,
  type StorageStatus,
} from "@/utils/storage";
import { parseFuelCsv, type CsvImportResult } from "@/utils/csvImport";
import { detectImportKind } from "@/utils/importSource";
import { formatDayMonthYear } from "@/utils/intl";
import { pickTextFile } from "@/utils/pickTextFile";
import { distanceLabel, volumeLabel, type UnitSystem } from "@/utils/units";
import { describeVehicleDelete } from "@/utils/vehicleDelete";

/**
 * Settings.
 *
 * A real settings list, not a wall of cards: inset-grouped with hairline
 * separators on iOS, a Material 3 tonal container with 48dp targets on
 * Android. The same rows and the same product, each in its own platform's
 * language.
 *
 * Two things here exist because deleting data in a fuel log is easy to do by
 * accident and impossible to undo:
 *
 *  - Archiving a vehicle is offered wherever a destructive action is, and is
 *    what the delete confirmation recommends first.
 *  - Importing shows what was FOUND before it writes anything, and what was
 *    REJECTED after, so a partly-bad backup is never a silent partial restore.
 */

// ─── local primitives ───────────────────────────────────────────────────────
//
// groupSurface, sym and Glyph are the shared ones in components/form.tsx —
// declared here as well, they were three more copies free to drift from the
// screens they were copied out of.

interface SettingRowProps {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  destructive?: boolean;
  first?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  /** Marks the row as one choice of a set, so it reads as a radio and
   *  announces its state instead of being an unlabelled button. */
  selected?: boolean;
}

function SettingRow({
  title,
  subtitle,
  value,
  icon,
  onPress,
  trailing,
  destructive,
  first,
  disabled,
  accessibilityHint,
  selected,
}: SettingRowProps) {
  const theme = useTheme();

  const body = (
    <View
      style={[
        styles.row,
        {
          minHeight: theme.platform.minTouch,
          backgroundColor: groupSurface(theme),
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {icon ? (
        <Glyph
          name={icon}
          color={destructive ? theme.colors.bad : theme.colors.info}
        />
      ) : null}
      <View style={styles.rowText}>
        <Txt variant="body" color={destructive ? "bad" : "text"}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="footnote" color="textSecondary">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt variant="body" color="textSecondary" numberOfLines={1}>
          {value}
        </Txt>
      ) : null}
      {trailing}
      {onPress && !disabled ? (
        <Glyph
          name={sym("chevron.right", "chevron-right")}
          size={16}
          color={theme.colors.textTertiary}
        />
      ) : null}
    </View>
  );

  if (!onPress || disabled) return body;

  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="none"
      accessibilityRole={selected === undefined ? "button" : "radio"}
      accessibilityState={selected === undefined ? undefined : { selected }}
      accessibilityLabel={value ? `${title}, ${value}` : title}
      accessibilityHint={accessibilityHint ?? subtitle}
      style={{
        borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
        borderTopColor: theme.colors.separator,
      }}
    >
      {body}
    </Touchable>
  );
}

function SwitchRow({
  title,
  subtitle,
  icon,
  value,
  onValueChange,
  first,
  disabled,
}: {
  title: string;
  subtitle?: string;
  icon?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  first?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
        borderTopColor: theme.colors.separator,
      }}
    >
      <View
        style={[
          styles.row,
          {
            minHeight: theme.platform.minTouch,
            backgroundColor: groupSurface(theme),
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        {icon ? <Glyph name={icon} color={theme.colors.info} /> : null}
        <View style={styles.rowText}>
          <Txt variant="body">{title}</Txt>
          {subtitle ? (
            <Txt variant="footnote" color="textSecondary">
              {subtitle}
            </Txt>
          ) : null}
        </View>
        <Switch
          value={value}
          onValueChange={onValueChange}
          disabled={disabled}
          trackColor={{
            false: theme.colors.borderStrong,
            true: theme.colors.primary,
          }}
          thumbColor={theme.colors.surface}
          ios_backgroundColor={theme.colors.borderStrong}
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          accessibilityState={{ checked: value, disabled: disabled === true }}
        />
      </View>
    </View>
  );
}

/** A row that holds a control rather than navigating. */
function ControlRow({
  label,
  hint,
  first,
  children,
}: {
  label?: string;
  hint?: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.controlRow,
        {
          backgroundColor: groupSurface(theme),
          borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
          borderTopColor: theme.colors.separator,
        },
      ]}
    >
      {label ? (
        <Txt variant="footnote" color="textSecondary">
          {label}
        </Txt>
      ) : null}
      {children}
      {hint ? (
        <Txt variant="caption" color="textTertiary">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

function SettingsGroup({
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
                // Material separates a section with a tonal container rather
                // than a hairline.
                backgroundColor: theme.colors.fill,
                borderWidth: 0,
                borderRadius: theme.radius.xl,
              }
        }
      >
        {children}
      </InsetGroup>
      {footer ? (
        <Txt variant="footnote" color="textSecondary" style={styles.footer}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

/**
 * The monthly budget field.
 *
 * It owns the text it is editing and is keyed by its parent on the STORED
 * value. That matters after a restore: the store's budget changes, the key
 * changes, the field remounts holding the restored number. The previous
 * version kept the text in the screen's own state and re-synced it with an
 * effect, so the field kept the pre-import value and the next blur wrote that
 * stale number straight back over the restored budget.
 */
function BudgetControl({
  monthlyBudget,
  setMonthlyBudget,
}: {
  monthlyBudget: number | null;
  setMonthlyBudget: (next: number | null) => void;
}) {
  const theme = useTheme();
  const { code } = useMoney();
  const [text, setText] = useState(
    // Seeded with the locale's own formatting, never String(value).
    // String() always emits a period, and parseLocalizedNumber reads that
    // period as a group separator in every comma-decimal locale — so a seed
    // of "120.50" came back as 12050, a hundred-fold inflation of the
    // user's budget. This is the one rule utils/localeNumber.ts exists to
    // enforce, and this field was breaking it.
    // Seeded at the precision the stored value actually has, not the
    // currency's usual two: a budget carrying more (12.3456, from an import)
    // came back rounded on remount and the next blur stored the rounded
    // number, while a zero-decimal currency showed decimals it does not use.
    monthlyBudget !== null
      ? formatNumber(
          monthlyBudget,
          budgetSeedDigits(monthlyBudget, currencyFractionDigits(code)),
        )
      : "",
  );
  const [error, setError] = useState<string | null>(null);

  // The field takes a bare number so it can be typed into; the symbol beside it
  // and the label VoiceOver reads both come from the user's own currency, so
  // a euro budget never announces itself in dollars.
  const symbol = currencySymbol(code);

  const commit = useCallback(() => {
    const raw = text.trim();
    if (raw === "") {
      setError(null);
      setMonthlyBudget(null);
      return;
    }
    // The locale's own parser, not Number(). A user typing "120,50" in a
    // comma-decimal locale got NaN from Number(), and was told to enter an
    // amount greater than zero for a perfectly good number.
    const value = parseLocalizedNumber(raw);
    if (value === null || value <= 0) {
      setError(
        "Enter an amount greater than zero, or clear the field to turn the budget off.",
      );
      return;
    }
    setError(null);
    setMonthlyBudget(value);
  }, [text, setMonthlyBudget]);

  return (
    <>
      <ControlRow first>
        <View style={styles.budgetRow}>
          <Txt variant="title3" color="textSecondary">
            {symbol}
          </Txt>
          <TextInput
            value={text}
            onChangeText={(next) => {
              setText(next);
              setError(null);
            }}
            onBlur={commit}
            onSubmitEditing={commit}
            placeholder="No budget set"
            placeholderTextColor={theme.colors.placeholder}
            keyboardType="decimal-pad"
            returnKeyType="done"
            accessibilityLabel={`Monthly fuel budget in ${code}`}
            style={[
              styles.budgetInput,
              {
                minHeight: theme.platform.minTouch,
                backgroundColor: theme.colors.input,
                borderColor: error ? theme.colors.bad : theme.colors.border,
                color: theme.colors.inputText,
                borderRadius: theme.radius.sm,
              },
            ]}
            selectionColor={theme.colors.primary}
          />
          <Txt variant="subhead" color="textTertiary">
            / month
          </Txt>
        </View>
        {error ? <InlineError message={error} /> : null}
      </ControlRow>
      {monthlyBudget !== null && error === null ? (
        <SettingRow
          title="Clear budget"
          destructive
          onPress={() => {
            setError(null);
            setMonthlyBudget(null);
          }}
        />
      ) : null}
    </>
  );
}

function Notice({
  tone,
  icon,
  message,
  accessibilityLabel,
}: {
  tone: "bad" | "warning" | "info";
  icon: string;
  message: string;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const color =
    tone === "bad"
      ? theme.colors.bad
      : tone === "warning"
        ? theme.colors.warning
        : theme.colors.info;
  return (
    <View
      style={[
        styles.notice,
        {
          backgroundColor: theme.colors.fill,
          borderColor: tone === "bad" ? theme.colors.bad : theme.colors.border,
        },
      ]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? message}
    >
      <Glyph name={icon} size={17} color={color} />
      <Txt variant="footnote" color="textSecondary" style={styles.flex}>
        {message}
      </Txt>
    </View>
  );
}

function InlineError({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <View style={styles.inlineError} accessibilityLiveRegion="polite">
      <Glyph
        name={sym("exclamationmark.circle.fill", "alert-circle")}
        size={15}
        color={theme.colors.bad}
      />
      <Txt variant="footnote" color="bad" style={styles.flex}>
        {message}
      </Txt>
    </View>
  );
}

// ─── swipe actions ──────────────────────────────────────────────────────────

function SwipeAction({
  label,
  icon,
  background,
  foreground,
  onPress,
}: {
  label: string;
  icon: string;
  background: string;
  foreground: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.swipeAction,
        {
          backgroundColor: background,
          minWidth: theme.platform.minTouch + 28,
        },
      ]}
    >
      <Glyph name={icon} color={foreground} />
      <Txt variant="micro" style={{ color: foreground }}>
        {label.toUpperCase()}
      </Txt>
    </Touchable>
  );
}

const VehicleRow = memo(function VehicleRow({
  vehicle,
  active,
  fillUpCount,
  onPress,
  onEdit,
  onArchive,
  onDelete,
  swipeEnabled,
}: {
  vehicle: Vehicle;
  active: boolean;
  fillUpCount: number;
  onPress: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
  swipeEnabled: boolean;
}) {
  const theme = useTheme();
  const archived = vehicle.archived === true;
  const fuel = getFuelTypeOption(vehicle.fuelType);
  const descriptor = [vehicle.year, vehicle.make, vehicle.model]
    .filter(Boolean)
    .join(" ");
  const subtitle = [
    descriptor,
    fuel.label,
    countLabel(fillUpCount, "fill-up", "fill-ups"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ReanimatedSwipeable
      enabled={swipeEnabled}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(
        _progress: unknown,
        _translation: unknown,
        _methods: SwipeableMethods,
      ) => {
        if (!swipeEnabled) return null;
        return (
          <View style={styles.swipeRow}>
            <SwipeAction
              label="Edit"
              icon={sym("pencil", "edit-2")}
              background={theme.colors.info}
              foreground={theme.colors.onPrimary}
              onPress={onEdit}
            />
            <SwipeAction
              label={archived ? "Restore" : "Archive"}
              icon={sym("archivebox", "archive")}
              background={theme.colors.warning}
              foreground={theme.colors.onPrimary}
              onPress={onArchive}
            />
            <SwipeAction
              label="Delete"
              icon={sym("trash", "trash-2")}
              background={theme.colors.bad}
              foreground={theme.colors.onPrimary}
              onPress={onDelete}
            />
          </View>
        );
      }}
    >
      <SettingRow
        first
        title={archived ? `${vehicle.name} (archived)` : vehicle.name}
        subtitle={subtitle}
        icon={sym("car", "truck")}
        onPress={onPress}
        accessibilityHint="Opens the vehicle editor"
        trailing={
          active ? (
            <View style={styles.rowTrailing}>
              <Glyph
                name={sym("checkmark", "check")}
                size={16}
                color={theme.colors.good}
              />
              <Txt variant="footnote" color="textSecondary">
                Active
              </Txt>
            </View>
          ) : undefined
        }
      />
    </ReanimatedSwipeable>
  );
});

// ─── storage health ─────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${formatNumber(bytes / (1024 * 1024), 1)} MB`;
}

function formatAgo(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${formatNumber(seconds)} seconds ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? "a minute ago" : `${formatNumber(minutes)} minutes ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${formatNumber(hours)} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${formatNumber(days)} days ago`;
}

function useStorageHealth() {
  const [status, setStatus] = useState<StorageStatus>(getStorageStatus);
  const [usage, setUsage] = useState<{ keys: number; bytes: number } | null>(
    null,
  );

  // The reference instant for "last written … ago". Reading the clock during
  // render is impure, so it lives in state — but state captured once at mount
  // goes stale for a screen that stays mounted all session: a save an hour
  // after opening still read "just now". It moves when a save lands (the
  // subscription callback below is where a landed save is first known) and
  // when the screen regains focus, not on a timer.
  const [now, setNow] = useState(() => Date.now());
  const prevSavedAtRef = useRef<StorageStatus["lastSavedAt"]>(null);
  useEffect(
    () =>
      subscribeToStorageStatus((next) => {
        setStatus(next);
        const prevSavedAt = prevSavedAtRef.current;
        prevSavedAtRef.current = next.lastSavedAt;
        if (next.lastSavedAt !== null && next.lastSavedAt !== prevSavedAt) {
          setNow(Date.now());
        }
      }),
    [],
  );

  // Re-measured when Settings regains focus, not on every write: pulling every
  // key back out of AsyncStorage on each save would be absurd.
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      let cancelled = false;
      measureUsage().then(
        (next) => {
          if (!cancelled) setUsage(next);
        },
        () => {},
      );
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return { status, usage, now };
}

// ─── import sheet ───────────────────────────────────────────────────────────

type ImportStage = "paste" | "review" | "done";

/**
 * How an import is applied.
 *
 * "merge" adds the backup to what is already here; "replace" throws the
 * device's own data away. Replace is the only way to undo a bad import, so
 * it stays available -- but it is no longer the ONLY option, because a
 * destructive-only import is what made the app's advertised recovery from
 * stranded records a lie.
 */
type ImportMode = "merge" | "replace";

/**
 * What the review stage is reviewing. A backup and a CSV are different
 * shapes with different promises — a backup can replace the whole history, a
 * CSV only ever adds to it — so the two are kept apart rather than bent into
 * one another's type.
 */
type CsvOkResult = Extract<CsvImportResult, { ok: true }>;
type ReviewedImport =
  | { kind: "backup"; parsed: ParsedBackup }
  | { kind: "csv"; result: CsvOkResult };

/** The plain-words name for a CSV field key, for the "how this file was read" card. */
const CSV_FIELD_WORDS: Readonly<Record<string, string>> = {
  date: "Date",
  odometer: "Odometer",
  volume: "Volume",
  listedPrice: "Listed Price Per Unit",
  pricePerUnit: "Price Per Unit",
  totalCost: "Total Cost",
  fullTank: "Full Tank",
  partial: "Partial",
  station: "Station",
  fuelGrade: "Fuel Grade",
  notes: "Notes",
  vehicleId: "Vehicle ID",
  tripId: "Trip",
  distanceUnit: "Distance Unit",
  volumeUnit: "Volume Unit",
};

/** "3 reminders" / "1 reminder" — every count here goes through Intl. */
function countLabel(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

interface ImportSheetProps {
  visible: boolean;
  stage: ImportStage;
  onStage: (stage: ImportStage) => void;
  reviewed: ReviewedImport | null;
  onReviewed: (reviewed: ReviewedImport) => void;
  onClose: () => void;
  onRunBackup: (parsed: ParsedBackup, mode: ImportMode) => Promise<void>;
  onRunCsv: (result: CsvOkResult) => Promise<void>;
  currentCounts: { fillUps: number; vehicles: number };
  deviceVehicleIds: readonly string[];
  knownTripIds: readonly string[];
  existingFillUps: readonly FillUp[];
  activeVehicleId: string | null;
  activeVehicleName: string | null;
  vehicles: readonly { id: string; name: string; archived?: boolean }[];
  unitSystem: UnitSystem;
  importError: string | null;
  onError: (message: string) => void;
}

function ImportSheet({
  visible,
  stage,
  onStage,
  reviewed,
  onReviewed,
  onClose,
  onRunBackup,
  onRunCsv,
  currentCounts,
  deviceVehicleIds,
  knownTripIds,
  existingFillUps,
  activeVehicleId,
  activeVehicleName,
  vehicles,
  unitSystem,
  importError,
  onError,
}: ImportSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [restoredFillUpCount, setRestoredFillUpCount] = useState<number | null>(null);

  // A generation counter for the sheet's async work. Cancel stays live
  // while a pick or an import is in flight; without a guard, closing and
  // reopening before the promise settles let the stale result jump the
  // fresh sheet to "review" or "done" over nothing. Bumped on every
  // close and open; a handler whose captured generation is stale does
  // nothing.
  const generationRef = useRef(0);
  useEffect(() => {
    if (visible) generationRef.current += 1;
  }, [visible]);

  // Pasted text is a staging area, not storage: closing the sheet clears it,
  // so a backup pasted once is never silently re-offered on the next open.
  // Every close path in the sheet goes through here for that reason.
  const handleClose = useCallback(() => {
    generationRef.current += 1;
    setText("");
    setParseError(null);
    setBusy(false);
    setPicking(false);
    setRestoredFillUpCount(null);
    onClose();
  }, [onClose]);

  const reviewText = useCallback(
    (rawText: string) => {
      const kind = detectImportKind(rawText);
      if (kind === "empty") {
        setParseError(
          "That file is empty. Choose a Fuel Logger backup (.json) or a fuel-history CSV file.",
        );
        return;
      }
      if (kind === "backup") {
        const found = parseBackup(rawText, deviceVehicleIds);
        if (!found) {
          setParseError(
            "That isn't a Fuel Logger backup. Export a backup from this app first, then choose that file or paste its whole contents.",
          );
          return;
        }
        if (
          found.summary.fillUpCount === 0 &&
          found.summary.deviceOnlyFillUpCount === 0 &&
          found.summary.deviceOnlyReminderCount === 0 &&
          found.summary.deviceOnlyRecordCount === 0 &&
          found.summary.deviceOnlyTripCount === 0
        ) {
          setParseError(
            "This file parsed, but it holds no usable fill-ups. Nothing has been changed.",
          );
          return;
        }
        setParseError(null);
        onReviewed({ kind: "backup", parsed: found });
        onStage("review");
        return;
      }
      // A CSV does not say which vehicle its fill-ups belong to, and guessing
      // would file them under a vehicle nobody chose.
      if (activeVehicleId === null) {
        setParseError(
          "Add a vehicle first - a CSV file does not say which vehicle its fill-ups belong to.",
        );
        return;
      }
      const result = parseFuelCsv(rawText, {
        targetVehicleId: activeVehicleId,
        knownVehicleIds: deviceVehicleIds,
        knownTripIds,
        fallbackUnitSystem: unitSystem,
        existing: existingFillUps,
      });
      if (!result.ok) {
        setParseError(result.error);
        return;
      }
      setParseError(null);
      onReviewed({ kind: "csv", result });
      onStage("review");
    },
    [
      deviceVehicleIds,
      knownTripIds,
      existingFillUps,
      activeVehicleId,
      unitSystem,
      onReviewed,
      onStage,
    ],
  );

  const chooseFile = useCallback(() => {
    const generation = generationRef.current;
    setPicking(true);
    setParseError(null);
    pickTextFile().then(
      (picked) => {
        if (generation !== generationRef.current) return;
        setPicking(false);
        if (picked.canceled) return;
        reviewText(picked.text);
      },
      (e: unknown) => {
        if (generation !== generationRef.current) return;
        setPicking(false);
        setParseError(
          e instanceof Error
            ? e.message
            : "The file could not be opened. Choose the file again, or paste its contents below.",
        );
      },
    );
  }, [reviewText]);

  const confirmBackup = useCallback(
    (mode: ImportMode) => {
      if (reviewed?.kind !== "backup") return;
      const generation = generationRef.current;
      const parsed = reviewed.parsed;
      setBusy(true);
      onRunBackup(parsed, mode).then(
        () => {
          if (generation !== generationRef.current) return;
          setBusy(false);
          // The count actually written: a merge writes the backup's
          // fill-ups PLUS the device-only ones held for it, so reporting
          // only `fillUpCount` undercounted every merge that carried any.
          setRestoredFillUpCount(
            mode === "merge"
              ? parsed.fillUps.length + parsed.deviceOnlyFillUps.length
              : parsed.summary.fillUpCount,
          );
          onStage("done");
        },
        (e: unknown) => {
          if (generation !== generationRef.current) return;
          // The screen owns the error so the banner above the sheet survives a
          // failed restore; swallowing it here would re-enable the button with
          // no explanation of why nothing happened.
          setBusy(false);
          onError(e instanceof Error ? e.message : "The restore did not finish.");
        },
      );
    },
    [reviewed, onRunBackup, onStage, onError],
  );

  const confirmCsv = useCallback(() => {
    if (reviewed?.kind !== "csv") return;
    const generation = generationRef.current;
    setBusy(true);
    onRunCsv(reviewed.result).then(
      () => {
        if (generation !== generationRef.current) return;
        setBusy(false);
        onStage("done");
      },
      (e: unknown) => {
        if (generation !== generationRef.current) return;
        setBusy(false);
        onError(e instanceof Error ? e.message : "The import did not finish.");
      },
    );
  }, [reviewed, onRunCsv, onStage, onError]);

  const backupParsed = reviewed?.kind === "backup" ? reviewed.parsed : null;
  const backupSummary = backupParsed?.summary ?? null;
  const csvResult = reviewed?.kind === "csv" ? reviewed.result : null;

  // Where the CSV's fill-ups will actually go, derived from the parsed
  // result rather than assumed to be the active vehicle: a row naming a
  // vehicle this device knows keeps that vehicle, so importing vehicle
  // B's export while A is active writes to B — and the review must say so.
  const csvDestinationText = useMemo(() => {
    if (csvResult === null) return activeVehicleName ?? "the active vehicle";
    const counts = new Map<string, number>();
    for (const fillUp of csvResult.fillUps) {
      counts.set(fillUp.vehicleId, (counts.get(fillUp.vehicleId) ?? 0) + 1);
    }
    if (counts.size === 0) return "no vehicle (nothing to add)";
    return [...counts.entries()]
      .map(([vehicleId, count]) => {
        const vehicle = vehicles.find((v) => v.id === vehicleId);
        const name = vehicle?.name ?? vehicleId;
        // An archived destination keeps the rows but shows them on no screen:
        // saying so here is the difference between an import the user can
        // account for and fill-ups that appear to have vanished.
        const archivedNote =
          vehicle?.archived === true ? ", archived - hidden until restored" : "";
        return `${name} (${countLabel(count, "fill-up", "fill-ups")}${archivedNote})`;
      })
      .join(", ");
  }, [csvResult, vehicles, activeVehicleName]);

  const systemWord = (u: UnitSystem): string => (u === "metric" ? "Metric" : "Imperial");
  const csvDistanceUnitText =
    csvResult !== null && csvResult.summary.unitSystems.length > 0
      ? csvResult.summary.unitSystems.map(systemWord).join(", ")
      : systemWord(unitSystem);
  const csvVolumeUnitText =
    csvResult !== null && csvResult.summary.volumeUnitSystems.length > 0
      ? csvResult.summary.volumeUnitSystems.map(systemWord).join(", ")
      : systemWord(unitSystem);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <View style={[styles.sheet, { backgroundColor: theme.colors.background }]}>
        <View
          style={[
            styles.sheetHeader,
            { borderBottomColor: theme.colors.separator },
          ]}
        >
          <View style={styles.sheetSide}>
            <Touchable
              onPress={handleClose}
              scaleOnPress={false}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="Cancel import"
              style={{
                minHeight: theme.platform.minTouch,
                justifyContent: "center",
                alignItems: "flex-start",
              }}
            >
              <Txt variant="subhead" color="primary">
                Cancel
              </Txt>
            </Touchable>
          </View>
          <Txt variant="headline">Import Data</Txt>
          <View style={styles.sheetSide} />
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.sheetBody,
            { paddingBottom: insets.bottom + theme.space.xl },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {stage === "paste" ? (
            <View style={styles.group}>
              <Txt variant="subhead" color="textSecondary">
                Choose a Fuel Logger backup (.json) or a fuel-history CSV file.
                Nothing is written until you have seen what the file contains
                and how it was read.
              </Txt>
              <Button
                label="Choose File"
                icon="folder"
                onPress={chooseFile}
                loading={picking}
                accessibilityHint="Opens the system file picker to choose a backup or CSV file"
              />
              {parseError ? <InlineError message={parseError} /> : null}
              <Txt variant="subhead" color="textSecondary">
                or paste the file&apos;s contents
              </Txt>
              <View
                style={[
                  styles.pasteBox,
                  {
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.input,
                    borderColor: parseError
                      ? theme.colors.bad
                      : theme.colors.border,
                  },
                ]}
              >
                <TextInput
                  value={text}
                  onChangeText={(next) => {
                    setText(next);
                    setParseError(null);
                  }}
                  placeholder="Paste a backup (.json) or CSV file…"
                  placeholderTextColor={theme.colors.placeholder}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Pasted file contents"
                  accessibilityHint="Backup JSON or CSV text to review before anything is written"
                  style={[
                    styles.pasteInput,
                    { color: theme.colors.inputText },
                  ]}
                  selectionColor={theme.colors.primary}
                />
              </View>
              <Button
                label="Review File"
                icon="search"
                onPress={() => reviewText(text)}
                disabled={text.trim().length === 0}
                accessibilityHint="Checks the pasted file and shows what it contains before anything is written"
              />
            </View>
          ) : null}

          {stage === "review" && backupParsed !== null && backupSummary !== null ? (
            <View style={styles.group}>
              <Card>
                <Txt variant="headline">What this backup contains</Txt>
                <View style={styles.summaryGrid}>
                  <SummaryFigure
                    label="Fill-ups"
                    value={formatNumber(backupSummary.fillUpCount)}
                  />
                  <SummaryFigure
                    label="Vehicles"
                    value={
                      backupSummary.hasSettings
                        ? formatNumber(backupSummary.vehicleCount)
                        : "—"
                    }
                  />
                  <SummaryFigure
                    label="Rejected"
                    value={formatNumber(backupSummary.rejectedCount)}
                    tone={backupSummary.rejectedCount > 0 ? "bad" : "neutral"}
                  />
                </View>
              </Card>

              <Txt variant="subhead" color="textSecondary">
                Right now you have {formatNumber(currentCounts.fillUps)}{" "}
                {currentCounts.fillUps === 1 ? "fill-up" : "fill-ups"} and{" "}
                {formatNumber(currentCounts.vehicles)}{" "}
                {currentCounts.vehicles === 1 ? "vehicle" : "vehicles"}. This
                backup holds {formatNumber(backupSummary.fillUpCount)}
                {backupSummary.hasSettings
                  ? ` fill-ups and ${formatNumber(backupSummary.vehicleCount)} vehicles.`
                  : " fill-ups."}
              </Txt>

              {!backupSummary.hasSettings ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message="This backup carries no settings block, so its fill-ups are matched against the vehicles you already have. Any that name a vehicle you do not have will be stored but never displayed."
                />
              ) : null}

              {backupSummary.deviceOnlyFillUpCount > 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message={`${countLabel(backupSummary.deviceOnlyFillUpCount, "fill-up belongs", "fill-ups belong")} to a vehicle that exists on this device but not in the backup. Merge keeps them; Replace does not.`}
                />
              ) : null}

              {backupSummary.deviceOnlyReminderCount > 0 ||
              backupSummary.deviceOnlyRecordCount > 0 ||
              backupSummary.deviceOnlyTripCount > 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message={`${[
                    backupSummary.deviceOnlyReminderCount > 0
                      ? `${countLabel(backupSummary.deviceOnlyReminderCount, "reminder belongs", "reminders belong")} to a vehicle that exists on this device but not in the backup`
                      : null,
                    backupSummary.deviceOnlyRecordCount > 0
                      ? `${countLabel(backupSummary.deviceOnlyRecordCount, "service record belongs", "service records belong")} to a vehicle that exists on this device but not in the backup`
                      : null,
                    backupSummary.deviceOnlyTripCount > 0
                      ? `${countLabel(backupSummary.deviceOnlyTripCount, "trip belongs", "trips belong")} to a vehicle that exists on this device but not in the backup`
                      : null,
                  ]
                    .filter((part) => part !== null)
                    .join(", ")}. Merge keeps them; Replace does not.`}
                />
              ) : null}

              {backupSummary.fillUpCount === 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message="Replace isn't offered for this backup: nothing in it would survive a replace, because every fill-up belongs to a vehicle that exists only on this device. Merge keeps these fill-ups."
                />
              ) : null}

              {backupSummary.unknownVehicleCount > 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message={`${countLabel(backupSummary.unknownVehicleCount, "fill-up belongs", "fill-ups belong")} to a vehicle that is not in this backup or on this device. Those fill-ups have been rejected and will not be restored.`}
                />
              ) : null}

              {backupSummary.droppedReminderCount > 0 ||
              backupSummary.droppedRecordCount > 0 ||
              backupSummary.droppedTripCount > 0 ||
              backupSummary.droppedVehicleCount > 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message={`${[
                    backupSummary.droppedVehicleCount > 0
                      ? countLabel(backupSummary.droppedVehicleCount, "vehicle", "vehicles")
                      : null,
                    backupSummary.droppedReminderCount > 0
                      ? countLabel(backupSummary.droppedReminderCount, "reminder", "reminders")
                      : null,
                    backupSummary.droppedRecordCount > 0
                      ? countLabel(backupSummary.droppedRecordCount, "service record", "service records")
                      : null,
                    backupSummary.droppedTripCount > 0
                      ? countLabel(backupSummary.droppedTripCount, "trip", "trips")
                      : null,
                  ]
                    .filter((part) => part !== null)
                    .join(", ")} in this backup could not be read and will be skipped.`}
                />
              ) : null}

              {backupSummary.rejectedCount > 0 ? (
                <Notice
                  tone="bad"
                  icon={sym("xmark.octagon.fill", "alert-octagon")}
                  message={`${countLabel(backupSummary.rejectedCount, "record failed", "records failed")} validation and will be skipped rather than restored. First reasons: ${backupParsed.rejected
                    .slice(0, 3)
                    .map((r) => r.reason)
                    .join("; ")}.`}
                />
              ) : null}

              <Button
                label="Merge Into My Data"
                icon="download"
                variant="primary"
                loading={busy}
                onPress={() => confirmBackup("merge")}
                accessibilityHint="Adds the backup to what is already here, keeping both"
              />
              {backupSummary.fillUpCount > 0 ? (
                <Button
                  label="Replace Everything"
                  icon="trash"
                  variant="destructive"
                  loading={busy}
                  onPress={() => confirmBackup("replace")}
                  accessibilityHint="Overwrites the data on this device with the backup"
                />
              ) : null}
              <Button label="Keep What I Have" variant="ghost" onPress={handleClose} />
            </View>
          ) : null}

          {stage === "review" && csvResult !== null ? (
            <View style={styles.group}>
              <Card>
                <Txt variant="headline">What this file contains</Txt>
                <View style={styles.summaryGrid}>
                  <SummaryFigure
                    label="To Add"
                    value={formatNumber(csvResult.summary.fillUpCount)}
                  />
                  <SummaryFigure
                    label="Already Here"
                    value={formatNumber(csvResult.summary.duplicateCount)}
                  />
                  <SummaryFigure
                    label="Rejected"
                    value={formatNumber(csvResult.summary.rejectedCount)}
                    tone={csvResult.summary.rejectedCount > 0 ? "bad" : "neutral"}
                  />
                </View>
              </Card>

              <Card>
                <Txt variant="headline">How this file was read</Txt>
                <View style={styles.readLines}>
                  <Txt variant="footnote" color="textSecondary">
                    {`Distance: ${csvDistanceUnitText} (${
                      csvResult.summary.distanceUnitSource === "file"
                        ? "stated in the file"
                        : "assumed from your settings"
                    })`}
                  </Txt>
                  <Txt variant="footnote" color="textSecondary">
                    {`Volume: ${csvVolumeUnitText} (${
                      csvResult.summary.volumeUnitSource === "file"
                        ? "stated in the file"
                        : "assumed from your settings"
                    })`}
                  </Txt>
                  <Txt variant="footnote" color="textSecondary">
                    Dates:{" "}
                    {csvResult.summary.dateOrder === "ymd"
                      ? "year first"
                      : csvResult.summary.dateOrder === "dmy"
                        ? "day first"
                        : "month first"}
                  </Txt>
                  <Txt variant="footnote" color="textSecondary">
                    Fill-ups go to: {csvDestinationText}
                  </Txt>
                  {csvResult.summary.assignedToTargetCount > 0 ? (
                    <Txt variant="footnote" color="textSecondary">
                      {countLabel(
                        csvResult.summary.assignedToTargetCount,
                        "row names",
                        "rows name",
                      )}{" "}
                      no vehicle this device knows, so{" "}
                      {csvResult.summary.assignedToTargetCount === 1
                        ? "it goes"
                        : "they go"}{" "}
                      to {activeVehicleName ?? "the active vehicle"}.
                    </Txt>
                  ) : null}
                  {csvResult.summary.mappedColumns.map((m) => (
                    <Txt
                      key={`${m.header}-${m.field}`}
                      variant="footnote"
                      color="textSecondary"
                    >
                      {m.header} -&gt; {CSV_FIELD_WORDS[m.field] ?? m.field}
                    </Txt>
                  ))}
                  <Txt variant="footnote" color="textSecondary">
                    Ignored columns:{" "}
                    {csvResult.summary.ignoredColumns.length > 0
                      ? csvResult.summary.ignoredColumns.join(", ")
                      : "none"}
                  </Txt>
                </View>
                {csvResult.summary.dateOrderAssumed ? (
                  <Notice
                    tone="warning"
                    icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                    message={`Dates like 03/04/2026 could be read two ways. This file was read as ${
                      csvResult.summary.dateOrder === "dmy"
                        ? "day first (03/04/2026 is 3 April)"
                        : "month first (03/04/2026 is March 4)"
                    }, because every date in it was ambiguous.`}
                  />
                ) : null}
                {csvResult.summary.volumeUnitSource === "fallback" &&
                csvResult.summary.distanceUnitSource === "file" ? (
                  <Notice
                    tone="warning"
                    icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                    message="The file states its distance unit but not its volume unit, so the volume unit was assumed to follow the distance unit. If that is wrong, the volumes were converted into the wrong unit — check the preview below."
                  />
                ) : null}
              </Card>

              {csvResult.preview.length > 0 ? (
                <Card>
                  <Txt variant="headline">First fill-ups as read</Txt>
                  <View style={styles.readLines}>
                    {csvResult.preview.map((record) => {
                      const parsedDate = parseIsoDate(record.date);
                      const dateText =
                        parsedDate !== null
                          ? formatDayMonthYear(parsedDate)
                          : record.date;
                      const stationText =
                        record.station !== undefined
                          ? ` · ${record.station}`
                          : "";
                      return (
                        <Txt
                          key={record.id}
                          variant="footnote"
                          color="textSecondary"
                        >
                          {`${dateText} · ${formatNumber(record.odometer, 1)} ${distanceLabel(record.unitSystem)} · ${formatNumber(record.volume, 3)} ${volumeLabel(record.unitSystem)} · ${money.format(record.totalCost)}${stationText}`}
                        </Txt>
                      );
                    })}
                  </View>
                </Card>
              ) : null}

              {csvResult.rejected.length > 0 ? (
                <Card>
                  <Txt variant="headline">Rejected rows</Txt>
                  <View style={styles.readLines}>
                    {csvResult.rejected.slice(0, 5).map((r) => (
                      <Txt
                        key={r.index}
                        variant="footnote"
                        color="textSecondary"
                      >
                        {`Row ${formatNumber(r.index)}: ${r.reason}`}
                      </Txt>
                    ))}
                    {csvResult.rejected.length > 5 ? (
                      <Txt variant="footnote" color="textSecondary">
                        {`and ${formatNumber(csvResult.rejected.length - 5)} more`}
                      </Txt>
                    ) : null}
                  </View>
                </Card>
              ) : null}

              {csvResult.summary.fillUpCount > 0 ? (
                <>
                  <Button
                    label={`Add ${formatNumber(csvResult.summary.fillUpCount)} ${csvResult.summary.fillUpCount === 1 ? "Fill-Up" : "Fill-Ups"}`}
                    icon="download"
                    variant="primary"
                    loading={busy}
                    onPress={confirmCsv}
                    accessibilityHint={`Adds ${formatNumber(csvResult.summary.fillUpCount)} fill-ups from this CSV file to ${csvDestinationText}`}
                  />
                  <Button label="Cancel" variant="ghost" onPress={handleClose} />
                </>
              ) : (
                <>
                  <Notice
                    tone="info"
                    icon={sym("checkmark.circle.fill", "check-circle")}
                    message={
                      csvResult.summary.duplicateCount > 0
                        ? "These fill-ups are already here, so there is nothing new to add."
                        : "No fill-ups in this file could be added."
                    }
                  />
                  <Button label="Done" onPress={handleClose} />
                </>
              )}
            </View>
          ) : null}

          {stage === "done" && backupSummary !== null ? (
            <View style={styles.group}>
              <Notice
                tone={backupSummary.rejectedCount > 0 ? "warning" : "info"}
                icon={
                  backupSummary.rejectedCount > 0
                    ? sym("exclamationmark.triangle.fill", "alert-triangle")
                    : sym("checkmark.circle.fill", "check-circle")
                }
                message={`Restored ${formatNumber(restoredFillUpCount ?? backupSummary.fillUpCount)} fill-ups${
                  backupSummary.hasSettings
                    ? ` and ${formatNumber(backupSummary.vehicleCount)} vehicles`
                    : ""
                }.`}
              />
              {backupSummary.rejectedCount > 0 ? (
                <Notice
                  tone="bad"
                  icon={sym("xmark.octagon.fill", "alert-octagon")}
                  message={`${countLabel(backupSummary.rejectedCount, "record was", "records were")} rejected and not restored: ${backupParsed?.rejected
                    .slice(0, 5)
                    .map((r) => r.reason)
                    .join("; ")}${backupSummary.rejectedCount > 5 ? "…" : ""}`}
                />
              ) : null}
              <Button label="Done" onPress={handleClose} />
            </View>
          ) : null}

          {stage === "done" && csvResult !== null ? (
            <View style={styles.group}>
              <Notice
                tone={csvResult.rejected.length > 0 ? "warning" : "info"}
                icon={
                  csvResult.rejected.length > 0
                    ? sym("exclamationmark.triangle.fill", "alert-triangle")
                    : sym("checkmark.circle.fill", "check-circle")
                }
                message={`Added ${formatNumber(csvResult.summary.fillUpCount)} ${csvResult.summary.fillUpCount === 1 ? "fill-up" : "fill-ups"}.`}
              />
              {csvResult.summary.duplicateCount > 0 ? (
                <Notice
                  tone="info"
                  icon={sym("checkmark.circle.fill", "check-circle")}
                  message={`${countLabel(csvResult.summary.duplicateCount, "fill-up was", "fill-ups were")} already here and ${csvResult.summary.duplicateCount === 1 ? "was" : "were"} skipped.`}
                />
              ) : null}
              {csvResult.rejected.length > 0 ? (
                <Notice
                  tone="bad"
                  icon={sym("xmark.octagon.fill", "alert-octagon")}
                  message={`${countLabel(csvResult.rejected.length, "row was", "rows were")} rejected and not added: ${csvResult.rejected
                    .slice(0, 5)
                    .map((r) => `row ${formatNumber(r.index)}: ${r.reason}`)
                    .join("; ")}${csvResult.rejected.length > 5 ? "…" : ""}`}
                />
              ) : null}
              <Button label="Done" onPress={handleClose} />
            </View>
          ) : null}

          {importError !== null ? (
            <Notice
              tone="bad"
              icon={sym("xmark.octagon.fill", "alert-octagon")}
              message={
                reviewed?.kind === "csv"
                  ? `The import did not finish: ${importError} No fill-ups were added. Try importing the file again.`
                  : `The restore did not finish: ${importError} Your data may be half-restored — import the same backup again to put it right.`
              }
            />
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─── currency sheet ─────────────────────────────────────────────────────────

/**
 * The currency picker, as a sheet rather than a segmented control: there are
 * more than a handful of choices, and a segment that narrow is unreadable.
 * Fuel is bought in local currency almost everywhere, so this is a real
 * setting rather than a cosmetic one — getting it wrong misreports every
 * figure the user has.
 */
function CurrencySheet({
  visible,
  value,
  onChange,
  onClose,
}: {
  visible: boolean;
  value: string;
  onChange: (code: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.sheet, { backgroundColor: theme.colors.background }]}>
        <View
          style={[
            styles.sheetHeader,
            { borderBottomColor: theme.colors.separator },
          ]}
        >
          <View style={styles.sheetSide}>
            <Touchable
              onPress={onClose}
              scaleOnPress={false}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="Cancel currency change"
              style={{
                minHeight: theme.platform.minTouch,
                justifyContent: "center",
                alignItems: "flex-start",
              }}
            >
              <Txt variant="subhead" color="primary">
                Cancel
              </Txt>
            </Touchable>
          </View>
          <Txt variant="headline">Currency</Txt>
          <View style={styles.sheetSide} />
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.sheetBody,
            { paddingBottom: insets.bottom + theme.space.xl },
          ]}
        >
          <View style={styles.group}>
            {CURRENCY_OPTIONS.map((option, index) => {
              const selected = option.code === value;
              return (
                <SettingRow
                  key={option.code}
                  title={option.label}
                  value={option.symbol}
                  first={index === 0}
                  onPress={() => onChange(option.code)}
                  selected={selected}
                  accessibilityHint="Shows every price in this currency"
                  trailing={
                    selected ? (
                      <Glyph
                        name={sym("checkmark", "check")}
                        color={theme.colors.primary}
                      />
                    ) : undefined
                  }
                />
              );
            })}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function SummaryFigure({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "bad";
}) {
  return (
    <View style={styles.summaryCell}>
      <Txt variant="title3" color={tone === "bad" ? "bad" : "text"}>
        {value}
      </Txt>
      <Txt variant="caption" color="textTertiary">
        {label.toUpperCase()}
      </Txt>
    </View>
  );
}

// ─── screen ─────────────────────────────────────────────────────────────────

const UNIT_OPTIONS: { key: UnitSystem; label: string }[] = [
  { key: "imperial", label: "Imperial" },
  { key: "metric", label: "Metric" },
];

const SCHEME_OPTIONS: { key: ColorSchemePreference; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "system", label: "System" },
  { key: "dark", label: "Dark" },
];

const REMINDER_DAY_OPTIONS = [
  { key: "0", label: "Day of" },
  { key: "1", label: "1 day" },
  { key: "2", label: "2 days" },
  { key: "3", label: "3 days" },
] as const;

export default function SettingsScreen() {
  const theme = useTheme();
  const { scrollTop, scrollBottom, scrollProps } = useScreenInsets();
  const router = useRouter();
  const isWeb = theme.isWeb;

  const settings = useSettings();
  const {
    unitSystem,
    setUnitSystem,
    currency,
    setCurrency,
    vehicles,
    activeVehicleId,
    setActiveVehicleId,
    deleteVehicle,
    setVehicleArchived,
    remindersEnabled,
    reminderDaysBefore,
    setRemindersEnabled,
    setReminderDaysBefore,
    monthlyBudget,
    setMonthlyBudget,
    colorScheme,
    setColorScheme,
    maintenanceReminders,
    maintenanceRecords,
    trips,
    loading,
    replaceAll: replaceAllSettings,
    mergeAll: mergeAllSettings,
  } = settings;

  const {
    allFillUps,
    chain,
    loading: fuelLoading,
    replaceAll: replaceAllFillUps,
    mergeFillUps,
    deleteFillUpsForVehicle,
    reassignFillUps,
  } = useFuel();
  const { state: permissionState, request: requestPermission } =
    useNotificationPermission();
  const { status: storageStatus, usage, now } = useStorageHealth();

  // The synchronous twin of `exporting`: state does not update between two
  // taps, so the ref is what stops a second export racing the first onto the
  // same fixed file path.
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);

  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  // The orphaned vehicle id whose fill-ups the user is reattaching.
  const [reattach, setReattach] = useState<string | null>(null);
  const [importVisible, setImportVisible] = useState(false);
  const [currencyVisible, setCurrencyVisible] = useState(false);
  const [importStage, setImportStage] = useState<ImportStage>("paste");
  const [reviewed, setReviewed] = useState<ReviewedImport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.archived !== true),
    [vehicles],
  );
  const archivedVehicles = useMemo(
    () => vehicles.filter((v) => v.archived === true),
    [vehicles],
  );

  // The Units row names the currency in words, not with a bare symbol: "€"
  // alone next to a row called Currency tells the reader nothing they did not
  // already know, and four of the supported currencies share it.
  const currencyLabel = useMemo(() => {
    const match = CURRENCY_OPTIONS.find((c) => c.code === currency);
    return match ? `${match.symbol} ${match.label}` : currency;
  }, [currency]);

  // The CSV export holds the active vehicle's history only (`chain` is scoped
  // to it), so the row names that vehicle: with several vehicles, an unnamed
  // "Export Fill-Up History" does not say which history the file will hold.
  const activeVehicleName = useMemo(
    () => vehicles.find((v) => v.id === activeVehicleId)?.name ?? null,
    [vehicles, activeVehicleId],
  );

  // One pass over the history, not one per row.
  const fillUpCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of allFillUps) {
      counts.set(f.vehicleId, (counts.get(f.vehicleId) ?? 0) + 1);
    }
    return counts;
  }, [allFillUps]);

  /**
   * The fill-ups whose vehicle no longer exists: invisible, but not gone.
   *
   * Older versions of the app could delete a vehicle without touching its
   * history, so these records exist in storage with nothing pointing at
   * them. They are not lost -- they are unreachable -- and the fix is to
   * point them at a vehicle that does exist.
   *
   * One pass, producing both the total and the per-vehicle breakdown, so
   * the two can never disagree about how many records are stranded.
   */
  const orphaned = useMemo(() => {
    const known = new Set(vehicles.map((v) => v.id));
    const counts = new Map<string, number>();
    for (const f of allFillUps) {
      if (known.has(f.vehicleId)) continue;
      counts.set(f.vehicleId, (counts.get(f.vehicleId) ?? 0) + 1);
    }
    let total = 0;
    for (const n of counts.values()) total += n;
    return { total, counts };
  }, [allFillUps, vehicles]);

  // ── vehicles ─────────────────────────────────────────────────────────────

  const requestDelete = useCallback(
    (vehicle: Vehicle) => {
      // Everything the cascade deletes, counted by kind. The vehicle is
      // the foreign key for its trips, reminders and service records as
      // well as its fill-ups, so a vehicle with no fill-ups can still lose
      // records here — and the dialog has to say so before it happens.
      const described = describeVehicleDelete({
        fillUps: fillUpCounts.get(vehicle.id) ?? 0,
        trips: trips.filter((t) => t.vehicleId === vehicle.id).length,
        reminders: maintenanceReminders.filter(
          (r) => r.vehicleId === vehicle.id,
        ).length,
        serviceRecords: maintenanceRecords.filter(
          (r) => r.vehicleId === vehicle.id,
        ).length,
      });

      const performDelete = () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        // The cascade. A vehicle and its history live in two different
        // stores, and the vehicle is the foreign key for the history — so
        // deleting one without the other left records in storage that no
        // screen could show and that nothing in the app could reach.
        deleteFillUpsForVehicle(vehicle.id);
        deleteVehicle(vehicle.id);
        setConfirm(null);
      };

      setConfirm({
        title: `Delete “${vehicle.name}”?`,
        message: described.hasDependents
          ? `${described.message} Archiving keeps everything and just hides the vehicle from the picker.`
          : described.message,
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: performDelete,
        ...(described.hasDependents
          ? {
              alternative: {
                label: "Archive instead",
                onPress: () => {
                  setVehicleArchived(vehicle.id, true);
                  setConfirm(null);
                },
              },
            }
          : {}),
      });
    },
    [
      fillUpCounts,
      trips,
      maintenanceReminders,
      maintenanceRecords,
      deleteFillUpsForVehicle,
      deleteVehicle,
      setVehicleArchived,
    ],
  );

  const toggleArchive = useCallback(
    (vehicle: Vehicle) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setVehicleArchived(vehicle.id, vehicle.archived !== true);
    },
    [setVehicleArchived],
  );

  /**
   * Moves stranded fill-ups onto a vehicle that exists.
   *
   * This is the recovery the app always claimed it had and never had. The
   * old banner said "import a backup to reconnect them", and importing
   * REPLACES the whole history — so it reconnected nothing while destroying
   * everything else.
   */
  const performReattach = useCallback(
    (orphanId: string, targetId: string) => {
      const moved = reassignFillUps(orphanId, targetId);
      setReattach(null);
      if (moved > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    },
    [reassignFillUps],
  );

  /**
   * Tapping a row normally opens the editor. The exception is the recovery
   * case: with no vehicle selected every screen in the app reads as empty even
   * though the data is right there, so the tap selects instead — one press to
   * make the whole history visible again.
   */
  const handlePressVehicle = useCallback(
    (vehicle: Vehicle) => {
      if (activeVehicleId === null) {
        Haptics.selectionAsync();
        setActiveVehicleId(vehicle.id);
        return;
      }
      router.push(`/vehicle?id=${vehicle.id}`);
    },
    [activeVehicleId, setActiveVehicleId, router],
  );

  // ── data ─────────────────────────────────────────────────────────────────

  // Every persisted field, explicitly. The two optional ones are here because
  // they used to be left out: on import, `normalizeSettings` spreads
  // DEFAULT_SETTINGS first, so a missing `hasCompletedOnboarding` comes back as
  // `false` and OnboardingGate bounces the user back through onboarding after a
  // restore of a backup the app itself produced. Omitting an optional field
  // here silently resets it on every round trip.
  const backupSettings = useMemo<PersistedSettings>(
    () => ({
      unitSystem,
      currency,
      vehicles,
      activeVehicleId,
      remindersEnabled,
      reminderDaysBefore,
      maintenanceReminders,
      maintenanceRecords,
      trips,
      monthlyBudget,
      colorScheme,
      hasCompletedOnboarding: settings.hasCompletedOnboarding ?? true,
      odometerReminderEnabled: settings.odometerReminderEnabled ?? false,
    }),
    [
      unitSystem,
      currency,
      vehicles,
      activeVehicleId,
      remindersEnabled,
      reminderDaysBefore,
      maintenanceReminders,
      maintenanceRecords,
      trips,
      monthlyBudget,
      colorScheme,
      settings.hasCompletedOnboarding,
      settings.odometerReminderEnabled,
    ],
  );

  /**
   * A "full" backup has to hold every vehicle's fill-ups, not just the active
   * one's. `chain` is scoped to the active vehicle, so exporting it produced a
   * file with N vehicles and one vehicle's history — and restoring it
   * replaced the whole history with that one vehicle's.
   *
   * `deriveChain` walked the records in date order and so carried no
   * per-vehicle boundary, but `makeBackup` only reads `d.fillUp`, so the
   * derived economy across vehicle boundaries never reached the file. Which
   * means the derivation was pure waste: 1.9ms at 1272 records and 3.9ms at
   * 5000, on the Settings screen's first render and again on every history
   * edit, producing numbers that were discarded on the next line.
   *
   * `sortFillUps` produces the exact order `deriveChain` walked, so the
   * exported JSON is byte-identical; the wrapper objects are what
   * `makeBackup`'s `DerivedFillUp[]` parameter asks for, and are as cheap as
   * the records they point at.
   */
  const backupRows = useMemo<DerivedFillUp[]>(
    () => sortFillUps(allFillUps).map((fillUp) => ({ fillUp } as DerivedFillUp)),
    [allFillUps],
  );

  const reportFailure = useCallback((fallback: string) => {
    return (e: unknown) => {
      setActionError(e instanceof Error ? e.message : fallback);
    };
  }, []);

  const runExportCsv = useCallback(() => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    // `chain` is already converted to the display unit, so the export is
    // labelled in the display unit too. The currency rides along in its own
    // column, or the spreadsheet cannot tell a euro total from a dollar one.
    shareCsv(chain, unitSystem, currency).then(undefined, reportFailure("The export failed.")).then(
      () => {
        exportingRef.current = false;
        setExporting(false);
      },
      () => {
        exportingRef.current = false;
        setExporting(false);
      },
    );
  }, [chain, unitSystem, currency, reportFailure]);

  const runExportBackup = useCallback(() => {
    if (backupRows.length === 0) {
      setActionError("There is nothing to back up yet.");
      return;
    }
    if (exportingRef.current) return;
    const backup = makeBackup(backupRows, backupSettings);
    exportingRef.current = true;
    setExporting(true);
    shareBackup(backup).then(
      undefined,
      reportFailure("The backup export failed."),
    ).then(
      () => {
        exportingRef.current = false;
        setExporting(false);
      },
      () => {
        exportingRef.current = false;
        setExporting(false);
      },
    );
  }, [backupRows, backupSettings, reportFailure]);

  const runImportBackup = useCallback(
    async (found: ParsedBackup, mode: ImportMode) => {
      setImportError(null);
      if (mode === "merge") {
        // Settings first, for the same reason as replace: a fill-up whose
        // vehicle has not been created yet is worse than a vehicle with no
        // fill-ups, and a failed settings write would leave orphaned records
        // behind.
        if (found.settings) {
          // Device-only dependents ride along with the merge settings for
          // the same reason device-only fill-ups ride along below: their
          // vehicle exists on this device, so a merge displays them, and a
          // replace (which never sees them) would strand them again.
          const settingsToMerge = {
            ...found.settings,
            maintenanceReminders: [
              ...found.settings.maintenanceReminders,
              ...found.deviceOnlyReminders,
            ],
            maintenanceRecords: [
              ...found.settings.maintenanceRecords,
              ...found.deviceOnlyRecords,
            ],
            trips: [...found.settings.trips, ...found.deviceOnlyTrips],
          };
          await mergeAllSettings(settingsToMerge);
        }
        // Device-only fill-ups ride along with a merge — their vehicle exists
        // on this device, so a merge displays them — and are excluded from a
        // replace, whose settings block would strand them again.
        await mergeFillUps([...found.fillUps, ...found.deviceOnlyFillUps]);
        return;
      }
      // Settings first: a fill-up whose vehicle has not been created yet is
      // worse than a vehicle with no fill-ups, and a failed settings write
      // would leave orphaned records behind.
      if (found.settings) await replaceAllSettings(found.settings);
      await replaceAllFillUps(found.fillUps);
    },
    [
      mergeAllSettings,
      mergeFillUps,
      replaceAllSettings,
      replaceAllFillUps,
    ],
  );

  // A CSV only ever merges. Replacing a whole history with one vehicle's
  // spreadsheet would be a foot-gun dressed as a feature, so there is no
  // replace path for it to take.
  const runImportCsv = useCallback(
    async (result: CsvOkResult) => {
      setImportError(null);
      await mergeFillUps(result.fillUps);
    },
    [mergeFillUps],
  );

  const closeImport = useCallback(() => {
    setImportVisible(false);
    setImportStage("paste");
    setReviewed(null);
    setImportError(null);
  }, []);

  const openImport = useCallback(() => {
    setReviewed(null);
    setImportError(null);
    setImportStage("paste");
    setImportVisible(true);
  }, []);

  // ── currency ─────────────────────────────────────────────────────────────

  const openCurrency = useCallback(() => {
    setCurrencyVisible(true);
  }, []);

  const closeCurrency = useCallback(() => {
    setCurrencyVisible(false);
  }, []);

  // Picking from the sheet is the whole interaction, so the sheet closes
  // rather than leaving the user to dismiss it themselves.
  const chooseCurrency = useCallback(
    (code: string) => {
      Haptics.selectionAsync();
      setCurrency(code);
      setCurrencyVisible(false);
    },
    [setCurrency],
  );

  // ── reminders ────────────────────────────────────────────────────────────

  const remindersArmed = remindersEnabled && permissionState === "granted";

  // "Unknown" is its own state, not a denial: it is what the permission reads
  // while the first OS read is still in flight (and whenever the OS has not
  // been asked yet). Rendering the switch off for it flashed the toggle off
  // on every mount for a user whose reminders were on, so until the permission
  // is known the switch shows the stored choice; only a known denial (or a
  // known grant) decides it.
  const remindersSwitchValue =
    permissionState === "unknown" ? remindersEnabled : remindersArmed;

  const handleRemindersToggle = useCallback(
    (next: boolean) => {
      if (!next) {
        setRemindersEnabled(false);
        return;
      }
      if (permissionState === "granted") {
        setRemindersEnabled(true);
        return;
      }
      // A toggle that reads "on" but can never deliver a notification is a
      // lie, so permission is asked for first and the switch follows the
      // answer, not the other way round.
      requestPermission().then(
        (granted) => {
          setRemindersEnabled(granted);
        },
        () => {
          setRemindersEnabled(false);
        },
      );
    },
    [permissionState, requestPermission, setRemindersEnabled],
  );

  const openSystemSettings = useCallback(() => {
    Linking.openSettings().then(undefined, () => {});
  }, []);

  // ── about ────────────────────────────────────────────────────────────────

  const version =
    Constants.expoConfig?.version ??
    Constants.manifest2?.extra?.expoClient?.version ??
    "1.0.0";
  const build =
    Constants.expoConfig?.ios?.buildNumber ??
    Constants.expoConfig?.android?.versionCode;

  // The legal documents are rendered in-app at /legal/[doc], from the same
  // source the published markdown is generated from. Handing them to the
  // custom-scheme URL and the system browser instead meant a dead link with no
  // connectivity, and left Apple 5.1.1(i) / Google Play with nothing reachable
  // from inside the app.
  const openDocument = useCallback(
    (doc: "privacy" | "terms") => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      router.push(`/legal/${doc}`);
    },
    [router],
  );

  // ── render ───────────────────────────────────────────────────────────────

  // On Android the last group must scroll clear of the pinned Add Vehicle
  // pill: its height plus the gap under it and one above.
  const bottomPad =
    scrollBottom +
    (theme.isAndroid ? theme.platform.minTouch + theme.space.lg * 3 : theme.space.xxl);
  const swipeEnabled = !isWeb;

  const storageTitle =
    storageStatus.lastError !== null
      ? "Last save failed"
      : storageStatus.pendingWrites > 0
        ? "Saving…"
        : storageStatus.lastSavedAt !== null
          ? "All changes saved"
          : "No changes saved yet";

  const storageSubtitle =
    storageStatus.lastError !== null
      ? storageStatus.lastError
      : storageStatus.lastSavedAt !== null
        ? `Last written ${formatAgo(storageStatus.lastSavedAt, now)}.`
        : "Fill-ups and settings are written to this device as you make them.";

  // Storage has not been read yet. Everything below is a real, honest state —
  // "no vehicles yet", "0 fill-ups", a budget of nothing — and showing any of
  // them before the first read is a lie the user has to unpick. Every hook has
  // already run by this point, so returning here is just an early exit.
  if (loading || fuelLoading) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <View
          style={styles.loading}
          accessible
          accessibilityRole="text"
          accessibilityLabel="Loading your settings"
        >
          <ActivityIndicator color={theme.colors.primary} />
          <Txt variant="footnote" color="textSecondary">
            Loading your settings…
          </Txt>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
        {...scrollProps}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: scrollTop + theme.space.lg,
            paddingBottom: bottomPad,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {actionError !== null ? (
          <View
            style={[
              styles.banner,
              { backgroundColor: theme.colors.fill, borderColor: theme.colors.bad },
            ]}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={actionError}
          >
            <Glyph
              name={sym("xmark.octagon.fill", "alert-octagon")}
              size={18}
              color={theme.colors.bad}
            />
            <View style={styles.flex}>
              <Txt variant="subhead" color="bad">
                That did not work
              </Txt>
              <Txt variant="footnote" color="textSecondary">
                {actionError}
              </Txt>
            </View>
            <Touchable
              onPress={() => setActionError(null)}
              scaleOnPress={false}
              haptic="none"
              accessibilityRole="button"
              accessibilityLabel="Dismiss this message"
              style={{ minHeight: theme.platform.minTouch, justifyContent: "center" }}
            >
              <Glyph name={sym("xmark", "x")} size={16} color={theme.colors.textTertiary} />
            </Touchable>
          </View>
        ) : null}

        {orphaned.total > 0 ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: theme.colors.fill,
                borderColor: theme.colors.warning,
              },
            ]}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={`${countLabel(orphaned.total, "fill-up is", "fill-ups are")} stored on this device but not linked to any vehicle, so no screen can show them. Reattach them to a vehicle to make them visible again.`}
          >
            <Glyph
              name={sym("exclamationmark.triangle.fill", "alert-triangle")}
              size={18}
              color={theme.colors.warning}
            />
            <View style={styles.flex}>
              <Txt variant="subhead">
                {countLabel(orphaned.total, "fill-up is", "fill-ups are")} not linked to a vehicle
              </Txt>
              <Txt variant="footnote" color="textSecondary">
                They are still on this device, but nothing can display them.
                Reattach them to a vehicle to make them visible again.
              </Txt>
            </View>
          </View>
        ) : null}

        {orphaned.counts.size > 0 ? (
          <View style={styles.orphanActions}>
            {[...orphaned.counts.keys()].map((orphanId) => (
              <Button
                key={orphanId}
                label={`Reattach ${countLabel(
                  orphaned.counts.get(orphanId) ?? 0,
                  "fill-up",
                  "fill-ups",
                )}`}
                variant="secondary"
                onPress={() => setReattach(orphanId)}
                fullWidth={false}
                style={styles.orphanButton}
                accessibilityHint="Choose which vehicle these fill-ups belong to"
              />
            ))}
          </View>
        ) : null}

        {activeVehicleId === null && allFillUps.length > 0 ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: theme.colors.fill,
                borderColor: theme.colors.info,
              },
            ]}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={`No vehicle is selected, so every screen reads as empty. Your ${countLabel(allFillUps.length, "fill-up is", "fill-ups are")} safe — tap a vehicle below to make it active and bring them all back.`}
          >
            <Glyph name={sym("car", "truck")} size={18} color={theme.colors.info} />
            <View style={styles.flex}>
              <Txt variant="subhead">No vehicle is selected</Txt>
              <Txt variant="footnote" color="textSecondary">
                Your{" "}
                {countLabel(allFillUps.length, "fill-up is", "fill-ups are")} safe.
                Tap a vehicle below to make it active and everything comes back.
              </Txt>
            </View>
          </View>
        ) : null}

        {/* ── VEHICLES ── */}
        <SettingsGroup title="Vehicles">
          {activeVehicles.map((vehicle) => (
            <VehicleRow
              key={vehicle.id}
              vehicle={vehicle}
              active={vehicle.id === activeVehicleId}
              fillUpCount={fillUpCounts.get(vehicle.id) ?? 0}
              swipeEnabled={swipeEnabled}
              onPress={() => handlePressVehicle(vehicle)}
              onEdit={() => router.push(`/vehicle?id=${vehicle.id}`)}
              onArchive={() => toggleArchive(vehicle)}
              onDelete={() => requestDelete(vehicle)}
            />
          ))}
          {archivedVehicles.map((vehicle) => (
            <VehicleRow
              key={vehicle.id}
              vehicle={vehicle}
              active={false}
              fillUpCount={fillUpCounts.get(vehicle.id) ?? 0}
              swipeEnabled={swipeEnabled}
              onPress={() => router.push(`/vehicle?id=${vehicle.id}`)}
              onEdit={() => router.push(`/vehicle?id=${vehicle.id}`)}
              onArchive={() => toggleArchive(vehicle)}
              onDelete={() => requestDelete(vehicle)}
            />
          ))}

          {vehicles.length === 0 ? (
            <View style={[styles.row, { backgroundColor: groupSurface(theme) }]}>
              <View style={styles.rowText}>
                <Txt variant="body">No vehicles yet</Txt>
                <Txt variant="footnote" color="textSecondary">
                  Add one to start logging fill-ups.
                </Txt>
              </View>
            </View>
          ) : null}

          <SettingRow
            title="Add Vehicle"
            icon={sym("plus.circle.fill", "plus-circle")}
            onPress={() => router.push("/vehicle")}
            accessibilityHint="Opens the vehicle form"
          />
          <SettingRow
            title="Maintenance & Service History"
            subtitle={`${countLabel(maintenanceReminders.length, "reminder", "reminders")} · ${formatNumber(
              maintenanceRecords.length,
            )} logged ${maintenanceRecords.length === 1 ? "service" : "services"}`}
            icon={sym("wrench.and.screwdriver", "tool")}
            onPress={() => router.push("/maintenance")}
            accessibilityHint="Reminders and the full service log"
          />
        </SettingsGroup>

        {/* ── UNITS ── */}
        <SettingsGroup
          title="Units"
          footer="This changes how NEW fill-ups are recorded. Anything you have already logged keeps the units you entered it in and is converted for display, so no history is rewritten and no reading changes. Currency changes how every price reads, not what it is — no amount you have logged is altered."
        >
          <ControlRow first>
            <Segmented
              options={UNIT_OPTIONS}
              value={unitSystem}
              onChange={(next) => {
                Haptics.selectionAsync();
                setUnitSystem(next);
              }}
              accessibilityLabel="Unit system"
            />
          </ControlRow>
          <SettingRow
            title="Currency"
            icon={sym("creditcard", "credit-card")}
            value={currencyLabel}
            onPress={openCurrency}
            accessibilityHint="Choose the currency every price is shown in"
          />
        </SettingsGroup>

        {/* ── APPEARANCE ── */}
        <SettingsGroup title="Appearance">
          <ControlRow first>
            <Segmented
              options={SCHEME_OPTIONS}
              value={colorScheme}
              onChange={(next) => {
                Haptics.selectionAsync();
                setColorScheme(next);
              }}
              accessibilityLabel="Appearance"
            />
          </ControlRow>
        </SettingsGroup>

        {/* ── REMINDERS ── */}
        <SettingsGroup
          title="Reminders"
          footer={
            isWeb
              ? "Notifications are delivered by the iOS and Android apps only. The web build has no notification support."
              : permissionState === "denied"
                ? "Notifications are turned off for Fuel Logger in your system settings, so nothing will be delivered until you turn them back on."
                : undefined
          }
        >
          {isWeb ? (
            <SettingRow
              first
              title="Fill-Up Reminders"
              subtitle="Not available in the browser"
              icon={sym("bell", "bell")}
              value="—"
            />
          ) : (
            <>
              <SwitchRow
                first
                title="Fill-Up Reminders"
                subtitle={
                  remindersSwitchValue
                    ? reminderDaysBefore === 0
                      ? "Notifies you on the day the next fill-up is due."
                      : `Notifies you ${formatNumber(reminderDaysBefore)} ${
                          reminderDaysBefore === 1 ? "day" : "days"
                        } before the next fill-up is due.`
                    : "Predicts your next fill-up from your own history."
                }
                icon={sym("bell", "bell")}
                value={remindersSwitchValue}
                onValueChange={handleRemindersToggle}
              />
              {permissionState === "denied" ? (
                <SettingRow
                  title="Open System Settings"
                  subtitle="Turn notifications back on for Fuel Logger"
                  icon={sym("gear", "settings")}
                  onPress={openSystemSettings}
                />
              ) : null}
              {remindersSwitchValue ? (
                <ControlRow>
                  <Segmented
                    options={REMINDER_DAY_OPTIONS.map((o) => ({ ...o }))}
                    value={
                      String(reminderDaysBefore) as (typeof REMINDER_DAY_OPTIONS)[number]["key"]
                    }
                    onChange={(next) => {
                      Haptics.selectionAsync();
                      setReminderDaysBefore(Number(next));
                    }}
                    accessibilityLabel="Remind me before"
                  />
                </ControlRow>
              ) : null}
            </>
          )}
        </SettingsGroup>

        {/* ── BUDGET ── */}
        <SettingsGroup
          title="Monthly Budget"
          footer="Tracked against the active vehicle on the Dashboard. Leave it empty to turn the budget off."
        >
          <BudgetControl
            key={`budget-${monthlyBudget ?? "none"}`}
            monthlyBudget={monthlyBudget}
            setMonthlyBudget={setMonthlyBudget}
          />
        </SettingsGroup>

        {/* ── DATA ── */}
        <SettingsGroup
          title="Data"
          footer="Your data stays on this device. A backup is a plain JSON file that you keep wherever you like."
        >
          <SettingRow
            first
            title="Import Data"
            subtitle="Restore a backup (.json) or add fill-ups from a CSV file"
            icon={sym("square.and.arrow.down", "download")}
            onPress={openImport}
            accessibilityHint="Shows what the backup or CSV file contains before anything is written"
          />
          <SettingRow
            title="Export Fill-Up History"
            subtitle={
              chain.length === 0
                ? "Nothing to export yet"
                : `${countLabel(chain.length, "entry", "entries")} for ${
                    activeVehicleName ?? "the active vehicle"
                  } as a spreadsheet (.csv)`
            }
            icon={sym("tablecells", "grid")}
            onPress={runExportCsv}
            disabled={chain.length === 0 || exporting}
            accessibilityHint={`Exports ${
              activeVehicleName ?? "the active vehicle"
            }'s fill-up history as a CSV file`}
          />
          <SettingRow
            title="Export Full Backup"
            subtitle={
              backupRows.length === 0
                ? "Nothing to export yet"
                : `${countLabel(backupRows.length, "entry", "entries")} from every vehicle, plus every setting, as .json`
            }
            icon={sym("doc.badge.gearshape", "file-text")}
            onPress={runExportBackup}
            disabled={backupRows.length === 0 || exporting}
          />
        </SettingsGroup>

        {/* ── STORAGE ── */}
        <SettingsGroup title="Storage">
          <SettingRow
            first
            title={storageTitle}
            subtitle={storageSubtitle}
            icon={
              storageStatus.lastError !== null
                ? sym("exclamationmark.icloud", "alert-triangle")
                : storageStatus.pendingWrites > 0
                  ? sym("arrow.triangle.2.circlepath", "refresh-cw")
                  : sym("checkmark.icloud", "check-circle")
            }
            trailing={
              storageStatus.lastError !== null ? (
                <Txt variant="micro" color="bad">
                  FAILED
                </Txt>
              ) : storageStatus.pendingWrites > 0 ? (
                <Txt variant="micro" color="textTertiary">
                  PENDING
                </Txt>
              ) : null
            }
          />
          <SettingRow
            title="Records on this device"
            subtitle={
              usage !== null
                ? `${countLabel(usage.keys, "storage key", "storage keys")} · ${formatBytes(usage.bytes)}`
                : "Measuring…"
            }
            value={countLabel(allFillUps.length, "fill-up", "fill-ups")}
            icon={sym("internaldrive", "hard-drive")}
          />
        </SettingsGroup>

        {/* ── ABOUT ── */}
        <SettingsGroup
          title="About"
          footer={`Fuel Logger works entirely offline. Nothing you log is uploaded anywhere. Both documents below are also published online for the app store listings, from the same text. Privacy questions: ${CONTACT_PRIVACY}. Terms questions: ${CONTACT_LEGAL}.`}
        >
          <SettingRow
            first
            title="Version"
            value={build !== undefined ? `${version} (${build})` : version}
            icon={sym("info.circle", "info")}
          />
          <SettingRow
            title="Privacy Policy"
            icon={sym("hand.raised", "shield")}
            onPress={() => openDocument("privacy")}
            accessibilityHint="Reads the full policy here, offline"
          />
          <SettingRow
            title="Terms of Service"
            icon={sym("doc.text", "file-text")}
            onPress={() => openDocument("terms")}
            accessibilityHint="Reads the full terms here, offline"
          />
        </SettingsGroup>
      </ScrollView>

      {theme.isAndroid ? (
        <FloatingLayer>
          <View
            pointerEvents="box-none"
            style={[styles.fabHost, { bottom: theme.space.lg }]}
          >
            <Button
              label="Add Vehicle"
              icon="plus"
              fullWidth={false}
              onPress={() => router.push("/vehicle")}
              style={{
                borderRadius: theme.radius.pill,
                paddingHorizontal: theme.space.xl,
                shadowColor: theme.colors.shadow,
                shadowOpacity: 0.24,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 4 },
                elevation: 6,
              }}
              accessibilityHint="Opens the vehicle form"
            />
          </View>
        </FloatingLayer>
      ) : null}

      <ConfirmDialog spec={confirm} onCancel={() => setConfirm(null)} />

      <ReattachDialog
        visible={reattach !== null}
        count={reattach ? (orphaned.counts.get(reattach) ?? 0) : 0}
        // Non-archived only: records moved onto an archived vehicle stay
        // invisible, while the dialog promises they will reappear.
        vehicles={activeVehicles}
        onPick={(targetId) => {
          if (reattach) performReattach(reattach, targetId);
        }}
        onCancel={() => setReattach(null)}
      />

      <CurrencySheet
        visible={currencyVisible}
        value={currency}
        onChange={chooseCurrency}
        onClose={closeCurrency}
      />

      <ImportSheet
        visible={importVisible}
        stage={importStage}
        onStage={setImportStage}
        reviewed={reviewed}
        onReviewed={setReviewed}
        onClose={closeImport}
        onRunBackup={runImportBackup}
        onRunCsv={runImportCsv}
        currentCounts={{ fillUps: allFillUps.length, vehicles: vehicles.length }}
        deviceVehicleIds={vehicles.map((v) => v.id)}
        knownTripIds={trips.map((t) => t.id)}
        existingFillUps={allFillUps}
        activeVehicleId={activeVehicleId}
        activeVehicleName={activeVehicleName}
        vehicles={vehicles}
        unitSystem={unitSystem}
        importError={importError}
        onError={setImportError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  scroll: { paddingHorizontal: 16, gap: 24 },
  group: { gap: 8 },
  footer: { paddingHorizontal: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowText: { flex: 1, gap: 4 },
  rowTrailing: { flexDirection: "row", alignItems: "center", gap: 4 },
  controlRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    padding: 12,
  },
  orphanActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  orphanButton: {
    minHeight: 40,
  },
  inlineError: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex: { flex: 1 },
  budgetRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  budgetInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  swipeRow: { flexDirection: "row", alignItems: "stretch" },
  swipeAction: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 12,
  },
  fabHost: { position: "absolute", right: 20 },
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dialogWrap: { width: "100%", maxWidth: 400 },
  dialog: { overflow: "hidden" },
  dialogBody: { padding: 24, gap: 8 },
  dialogActions: { flexDirection: "row", flexWrap: "wrap" },
  dialogButton: { flexGrow: 1, flexBasis: 100 },
  sheet: { flex: 1 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  sheetSide: { width: 72 },
  sheetBody: { padding: 16, gap: 16 },
  pasteBox: { borderWidth: 1, padding: 12 },
  pasteInput: { minHeight: 160, fontSize: 12, textAlignVertical: "top" },
  summaryGrid: { flexDirection: "row", gap: 16, marginTop: 8 },
  summaryCell: { flex: 1, gap: 2 },
  readLines: { gap: 4, marginTop: 8 },
});
