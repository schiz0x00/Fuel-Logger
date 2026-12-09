import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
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
import { FloatingLayer, useScreenInsets } from "@/components/layout";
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
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useNotificationPermission } from "@/hooks/useReminders";
import { CONTACT_LEGAL, CONTACT_PRIVACY } from "@/legal/content";
import { useTheme, type Theme } from "@/theme";
import { sortFillUps, type DerivedFillUp } from "@/utils/analytics";
import type { ColorSchemePreference, PersistedSettings, Vehicle } from "@/types";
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
import type { UnitSystem } from "@/utils/units";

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

/** The surface a settings row sits on. iOS grouped lists are raised cards;
 *  Material settings are a tonal container. */
function groupSurface(theme: Theme): string {
  return theme.isIOS ? theme.colors.surface : theme.colors.fill;
}

/** SF Symbol on iOS, Feather everywhere else. Never mix the two on one screen. */
function sym(sf: string, feather: string): string {
  return Platform.OS === "ios" ? sf : feather;
}

/** Icons beside a row label are decoration — the label already says it, and a
 *  glyph read aloud is noise. */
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
    `${fillUpCount} ${fillUpCount === 1 ? "fill-up" : "fill-ups"}`,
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
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAgo(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

function useStorageHealth() {
  const [status, setStatus] = useState<StorageStatus>(getStorageStatus);
  const [usage, setUsage] = useState<{ keys: number; bytes: number } | null>(
    null,
  );

  useEffect(() => subscribeToStorageStatus(setStatus), []);

  // Re-measured when Settings regains focus, not on every write: pulling every
  // key back out of AsyncStorage on each save would be absurd.
  useFocusEffect(
    useCallback(() => {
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

  return { status, usage };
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

interface ImportSheetProps {
  visible: boolean;
  stage: ImportStage;
  onStage: (stage: ImportStage) => void;
  parsed: ParsedBackup | null;
  onParsed: (parsed: ParsedBackup) => void;
  onClose: () => void;
  onRun: (parsed: ParsedBackup, mode: ImportMode) => Promise<void>;
  currentCounts: { fillUps: number; vehicles: number };
  unknownVehicleCount: number;
  importError: string | null;
  onError: (message: string) => void;
}

function ImportSheet({
  visible,
  stage,
  onStage,
  parsed,
  onParsed,
  onClose,
  onRun,
  currentCounts,
  unknownVehicleCount,
  importError,
  onError,
}: ImportSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const review = useCallback(() => {
    const found = parseBackup(text);
    if (!found) {
      setParseError(
        "That isn't a Fuel Logger backup. Export a backup from this app first, then paste the whole file.",
      );
      return;
    }
    if (found.summary.fillUpCount === 0) {
      setParseError(
        "This file parsed, but it holds no usable fill-ups. Nothing has been changed.",
      );
      return;
    }
    setParseError(null);
    onParsed(found);
    onStage("review");
  }, [text, onParsed, onStage]);

  const confirm = useCallback(
    (mode: ImportMode) => {
      if (!parsed) return;
      setBusy(true);
      onRun(parsed, mode).then(
        () => {
          setBusy(false);
          onStage("done");
        },
        (e: unknown) => {
          // The screen owns the error so the banner above the sheet survives a
          // failed restore; swallowing it here would re-enable the button with
          // no explanation of why nothing happened.
          setBusy(false);
          onError(e instanceof Error ? e.message : "The restore did not finish.");
        },
      );
    },
    [parsed, onRun, onStage, onError],
  );

  const summary = parsed?.summary ?? null;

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
          <Txt variant="headline">Import Backup</Txt>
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
                This build cannot open the system file picker, so a backup has
                to be pasted in. Open the .json file in any text editor, select
                all, and paste it below. Nothing is written until you have seen
                what the file contains.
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
                  placeholder='{"fillUps":[…]}'
                  placeholderTextColor={theme.colors.placeholder}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Backup file contents"
                  style={[
                    styles.pasteInput,
                    { color: theme.colors.inputText },
                  ]}
                  selectionColor={theme.colors.primary}
                />
              </View>
              {parseError ? <InlineError message={parseError} /> : null}
              <Button
                label="Review Backup"
                icon="search"
                onPress={review}
                disabled={text.trim().length === 0}
                accessibilityHint="Checks the file and shows what it contains before anything is written"
              />
            </View>
          ) : null}

          {stage === "review" && parsed !== null && summary !== null ? (
            <View style={styles.group}>
              <Card>
                <Txt variant="headline">What this backup contains</Txt>
                <View style={styles.summaryGrid}>
                  <SummaryFigure
                    label="Fill-ups"
                    value={String(summary.fillUpCount)}
                  />
                  <SummaryFigure
                    label="Vehicles"
                    value={summary.hasSettings ? String(summary.vehicleCount) : "—"}
                  />
                  <SummaryFigure
                    label="Rejected"
                    value={String(summary.rejectedCount)}
                    tone={summary.rejectedCount > 0 ? "bad" : "neutral"}
                  />
                </View>
              </Card>

              <Txt variant="subhead" color="textSecondary">
                Right now you have {currentCounts.fillUps} fill-ups and{" "}
                {currentCounts.vehicles}{" "}
                {currentCounts.vehicles === 1 ? "vehicle" : "vehicles"}. This
                backup holds {summary.fillUpCount}
                {summary.hasSettings
                  ? ` fill-ups and ${summary.vehicleCount} vehicles.`
                  : " fill-ups."}
              </Txt>

              {!summary.hasSettings ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message="This backup carries no settings block, so its fill-ups are matched against the vehicles you already have. Any that name a vehicle you do not have will be stored but never displayed."
                />
              ) : null}

              {unknownVehicleCount > 0 ? (
                <Notice
                  tone="warning"
                  icon={sym("exclamationmark.triangle.fill", "alert-triangle")}
                  message={`${unknownVehicleCount} of these fill-ups belong to a vehicle that is not in the backup. They will be stored but will not appear anywhere in the app.`}
                />
              ) : null}

              {summary.rejectedCount > 0 ? (
                <Notice
                  tone="bad"
                  icon={sym("xmark.octagon.fill", "alert-octagon")}
                  message={`${summary.rejectedCount} record${
                    summary.rejectedCount === 1 ? "" : "s"
                  } failed validation and will be skipped rather than restored. First reasons: ${parsed.rejected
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
                onPress={() => confirm("merge")}
                accessibilityHint="Adds the backup to what is already here, keeping both"
              />
              <Button
                label="Replace Everything"
                icon="trash"
                variant="destructive"
                loading={busy}
                onPress={() => confirm("replace")}
                accessibilityHint="Overwrites the data on this device with the backup"
              />
              <Button label="Keep What I Have" variant="ghost" onPress={onClose} />
            </View>
          ) : null}

          {stage === "done" && summary !== null ? (
            <View style={styles.group}>
              <Notice
                tone={summary.rejectedCount > 0 ? "warning" : "info"}
                icon={
                  summary.rejectedCount > 0
                    ? sym("exclamationmark.triangle.fill", "alert-triangle")
                    : sym("checkmark.circle.fill", "check-circle")
                }
                message={`Restored ${summary.fillUpCount} fill-ups${
                  summary.hasSettings
                    ? ` and ${summary.vehicleCount} vehicles`
                    : ""
                }.`}
              />
              {summary.rejectedCount > 0 ? (
                <Notice
                  tone="bad"
                  icon={sym("xmark.octagon.fill", "alert-octagon")}
                  message={`${summary.rejectedCount} record${
                    summary.rejectedCount === 1 ? " was" : "s were"
                  } rejected and not restored: ${parsed?.rejected
                    .slice(0, 5)
                    .map((r) => r.reason)
                    .join("; ")}${summary.rejectedCount > 5 ? "…" : ""}`}
                />
              ) : null}
              <Button label="Done" onPress={onClose} />
            </View>
          ) : null}

          {importError !== null ? (
            <Notice
              tone="bad"
              icon={sym("xmark.octagon.fill", "alert-octagon")}
              message={`The restore did not finish: ${importError} Your data may be half-restored — import the same backup again to put it right.`}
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
  const { status: storageStatus, usage } = useStorageHealth();

  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  // The orphaned vehicle id whose fill-ups the user is reattaching.
  const [reattach, setReattach] = useState<string | null>(null);
  const [importVisible, setImportVisible] = useState(false);
  const [currencyVisible, setCurrencyVisible] = useState(false);
  const [importStage, setImportStage] = useState<ImportStage>("paste");
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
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

  const unknownVehicleCount = useMemo(() => {
    if (!parsed) return 0;
    const known = new Set(
      parsed.settings
        ? parsed.settings.vehicles.map((v) => v.id)
        : vehicles.map((v) => v.id),
    );
    let n = 0;
    for (const f of parsed.fillUps) if (!known.has(f.vehicleId)) n += 1;
    return n;
  }, [parsed, vehicles]);

  // ── vehicles ─────────────────────────────────────────────────────────────

  const requestDelete = useCallback(
    (vehicle: Vehicle) => {
      const count = fillUpCounts.get(vehicle.id) ?? 0;
      const fillUps = `${count} ${count === 1 ? "fill-up" : "fill-ups"}`;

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

      if (count > 0) {
        setConfirm({
          title: `Delete “${vehicle.name}”?`,
          message: `This deletes the vehicle and the ${fillUps} recorded against it. There is no way back from inside Fuel Logger. Archiving keeps everything and just hides the vehicle from the picker.`,
          confirmLabel: "Delete",
          destructive: true,
          onConfirm: performDelete,
          alternative: {
            label: "Archive instead",
            onPress: () => {
              setVehicleArchived(vehicle.id, true);
              setConfirm(null);
            },
          },
        });
        return;
      }

      // No fill-ups: nothing can be stranded, so one step is enough.
      setConfirm({
        title: `Delete “${vehicle.name}”?`,
        message: "This vehicle has no fill-ups recorded against it, so nothing else is affected.",
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: performDelete,
      });
    },
    [fillUpCounts, deleteFillUpsForVehicle, deleteVehicle, setVehicleArchived],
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
    // `chain` is already converted to the display unit, so the export is
    // labelled in the display unit too. The currency rides along in its own
    // column, or the spreadsheet cannot tell a euro total from a dollar one.
    shareCsv(chain, unitSystem, currency).then(undefined, reportFailure("The export failed."));
  }, [chain, unitSystem, currency, reportFailure]);

  const runExportBackup = useCallback(() => {
    if (backupRows.length === 0) {
      setActionError("There is nothing to back up yet.");
      return;
    }
    shareBackup(makeBackup(backupRows, backupSettings)).then(
      undefined,
      reportFailure("The backup export failed."),
    );
  }, [backupRows, backupSettings, reportFailure]);

  const runImport = useCallback(
    async (found: ParsedBackup, mode: ImportMode) => {
      setImportError(null);
      if (mode === "merge") {
        // Settings first, for the same reason as replace: a fill-up whose
        // vehicle has not been created yet is worse than a vehicle with no
        // fill-ups, and a failed settings write would leave orphaned records
        // behind.
        if (found.settings) await mergeAllSettings(found.settings);
        await mergeFillUps(found.fillUps);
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

  const closeImport = useCallback(() => {
    setImportVisible(false);
    setImportStage("paste");
    setParsed(null);
    setImportError(null);
  }, []);

  const openImport = useCallback(() => {
    setParsed(null);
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

  // The "written N minutes ago" line is relative to a clock, and reading the
  // clock during render is an impure operation — it produces a different
  // answer on every re-render, which the React Compiler rejects outright and
  // which would make the label flicker as the screen re-renders for any
  // other reason. The reference time is captured once per mount instead, so
  // the line is stable for as long as the screen is open.
  const [now] = useState(() => Date.now());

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
            accessibilityLabel={`${orphaned.total} fill-ups are stored on this device but are not linked to any vehicle, so no screen can show them. Reattach them to a vehicle to make them visible again.`}
          >
            <Glyph
              name={sym("exclamationmark.triangle.fill", "alert-triangle")}
              size={18}
              color={theme.colors.warning}
            />
            <View style={styles.flex}>
              <Txt variant="subhead">
                {orphaned.total} fill-ups are not linked to a vehicle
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
                label={`Reattach ${orphaned.counts.get(orphanId) ?? 0} fill-up${
                  (orphaned.counts.get(orphanId) ?? 0) === 1 ? "" : "s"
                }`}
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
            accessibilityLabel={`No vehicle is selected, so every screen reads as empty. Your ${allFillUps.length} fill-ups are safe — tap a vehicle below to make it active and bring them all back.`}
          >
            <Glyph name={sym("car", "truck")} size={18} color={theme.colors.info} />
            <View style={styles.flex}>
              <Txt variant="subhead">No vehicle is selected</Txt>
              <Txt variant="footnote" color="textSecondary">
                Your {allFillUps.length} fill-ups are safe. Tap a vehicle below
                to make it active and everything comes back.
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
            subtitle={`${maintenanceReminders.length} ${
              maintenanceReminders.length === 1 ? "reminder" : "reminders"
            } · ${maintenanceRecords.length} logged ${
              maintenanceRecords.length === 1 ? "service" : "services"
            }`}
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
                  remindersArmed
                    ? reminderDaysBefore === 0
                      ? "Notifies you on the day the next fill-up is due."
                      : `Notifies you ${reminderDaysBefore} ${
                          reminderDaysBefore === 1 ? "day" : "days"
                        } before the next fill-up is due.`
                    : "Predicts your next fill-up from your own history."
                }
                icon={sym("bell", "bell")}
                value={remindersArmed}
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
              {remindersArmed ? (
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
            title="Import Backup"
            subtitle="Restore fill-ups and settings from a backup"
            icon={sym("square.and.arrow.down", "download")}
            onPress={openImport}
            accessibilityHint="Shows what the backup contains before anything is written"
          />
          <SettingRow
            title="Export Fill-Up History"
            subtitle={
              chain.length === 0
                ? "Nothing to export yet"
                : `${chain.length} ${chain.length === 1 ? "entry" : "entries"} for ${
                    activeVehicleName ?? "the active vehicle"
                  } as a spreadsheet (.csv)`
            }
            icon={sym("tablecells", "grid")}
            onPress={runExportCsv}
            disabled={chain.length === 0}
            accessibilityHint={`Exports ${
              activeVehicleName ?? "the active vehicle"
            }'s fill-up history as a CSV file`}
          />
          <SettingRow
            title="Export Full Backup"
            subtitle={
              backupRows.length === 0
                ? "Nothing to export yet"
                : `${backupRows.length} ${
                    backupRows.length === 1 ? "entry" : "entries"
                  } from every vehicle, plus every setting, as .json`
            }
            icon={sym("doc.badge.gearshape", "file-text")}
            onPress={runExportBackup}
            disabled={backupRows.length === 0}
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
                ? `${usage.keys} storage ${usage.keys === 1 ? "key" : "keys"} · ${formatBytes(usage.bytes)}`
                : "Measuring…"
            }
            value={`${allFillUps.length} ${
              allFillUps.length === 1 ? "fill-up" : "fill-ups"
            }`}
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
        parsed={parsed}
        onParsed={setParsed}
        onClose={closeImport}
        onRun={runImport}
        currentCounts={{ fillUps: allFillUps.length, vehicles: vehicles.length }}
        unknownVehicleCount={unknownVehicleCount}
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
});
