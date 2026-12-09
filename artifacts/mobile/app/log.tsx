import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
// Not re-exported from the package root in SDK 57, but it is the hook the
// Stack itself uses, and it is the only way to intercept the iOS
// swipe-to-dismiss on a form sheet. Without it a half-typed fill-up is lost
// to a gesture.
//
// PINNED TO expo-router 57.0.28. expo-router's package.json has no
// "exports" field, so deep paths are not gated by semver: an upgrade can
// move or remove this file without a major version bump. The test in
// tests/imports.test.ts asserts that it still exists, so a restructure
// breaks the build rather than the app.
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Segmented } from "@/components/charts";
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
import type { FillUp, FuelGrade } from "@/types";
import {
  summariseStations,
  todayIso,
  trustedAverageFillDistance,
} from "@/utils/analytics";
import { moneyLabel } from "@/utils/currency";
import {
  formatNumber,
  parseLocalizedNumber,
  sameNumber,
} from "@/utils/localeNumber";
import { confirmDestructive } from "@/utils/confirm";
import {
  computeEfficiency,
  convertVolume,
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  priceLabel,
  volumeLabel,
} from "@/utils/units";
import type { UnitSystem } from "@/utils/units";
import { useDismiss } from "@/hooks/useDismiss";
import { soleGradeForStation } from "@/utils/formRules";

// ─── Numbers ────────────────────────────────────────────────────────────────
//
// The keypad renders the locale's decimal separator, so a user in Germany types
// "12,5". parseFloat("12,5") is 12, which passes every guard in this form and
// is stored as 12 litres. Every numeric field in this app goes through
// utils/localeNumber.ts, which is shared with the trip form so the two
// parsers cannot drift apart.

// Money is formatted by useMoney() inside the form that spends it, so every
// amount on this screen follows the currency the user picked. There is no
// module-scope money helper here to fall out of step with the setting.

function roundTo(value: number, places: number): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}

// ─── Dates ──────────────────────────────────────────────────────────────────
//
// Stored as YYYY-MM-DD — the type says so, and utils/dataValidation truncates
// on read. Parsed back through local noon so a user east of UTC does not see
// their fill-up on the previous day.

function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function fromISODate(iso: string): Date {
  const parts = iso.split("-");
  const y = Number.parseInt(parts[0] ?? "", 10);
  const m = Number.parseInt(parts[1] ?? "", 10);
  const d = Number.parseInt(parts[2] ?? "", 10);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

// ─── Intl formatters ────────────────────────────────────────────────────────
//
// `Date#toLocaleDateString(locales, options)` constructs a fresh
// `Intl.DateTimeFormat` on every single call and throws it away. Measured on
// this machine: 0.816 ms to format 30 dates with options against 0.015 ms
// through an instance built once — 55x. The calendar below builds 30 of them
// per render, so the construction was 99% of the grid's JS cost and it was
// repeated on every month the user paged through.
//
// So the formatters are built once, at module scope, exactly as
// `utils/currency.ts` already does it. `undefined` means the device locale;
// it is resolved once here rather than per call, which is the same locale for
// the life of the app because nothing in this app can change it at runtime.
// Output is byte-identical to `toLocaleDateString` for every valid date.

const WEEKDAY_NARROW = new Intl.DateTimeFormat(undefined, {
  weekday: "narrow",
});

/** The form's "Sun, 14 September 2026" line. */
const LONG_DATE = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** `relativeDayLabel`'s fallback, for anything more than a week out. */
const RELATIVE_DAY = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** The calendar's per-day accessibility label, with the year spelled out. */
const CALENDAR_DAY = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** The calendar's heading, "September 2026". */
const MONTH_TITLE = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});

/**
 * `Intl.DateTimeFormat#format` THROWS a `RangeError` for an invalid Date,
 * where `Date#toLocaleDateString` prints "Invalid Date" (ECMA-402 asks for
 * exactly that string, so it is not engine-specific). Routing every call
 * through the cached formatter would therefore turn a malformed stored date
 * into a red screen instead of a bad label, which is the wrong trade for a
 * saving of 27 microseconds. The invalid case is special-cased back to the
 * old behaviour; on a valid date the check is one `getTime()`.
 */
function formatDay(formatter: Intl.DateTimeFormat, date: Date): string {
  return Number.isNaN(date.getTime()) ? "Invalid Date" : formatter.format(date);
}

/** Strips a stored date to its YYYY-MM-DD day, whatever time it carries. */
function dateKey(iso: string): string {
  return iso.slice(0, 10);
}

function longDate(iso: string): string {
  return formatDay(LONG_DATE, fromISODate(iso));
}

function relativeDayLabel(iso: string): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const target = fromISODate(iso);
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === -1) return "Yesterday";
  if (days === 1) return "Tomorrow";
  if (days < 0 && days >= -6) return `${formatNumber(-days)} days ago`;
  if (days > 1 && days <= 6) return `In ${formatNumber(days)} days`;
  return formatDay(RELATIVE_DAY, target);
}

function useWeekdayInitials(): string[] {
  return useMemo(() => {
    // 7 January 2024 was a Sunday, so stepping a day from there lines the
    // columns up with Date#getDay, which is Sunday-first.
    const out: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      out.push(formatDay(WEEKDAY_NARROW, new Date(2024, 0, 7 + i)));
    }
    return out;
  }, []);
}

function buildMonthGrid(year: number, month: number): (string | null)[] {
  const cells: (string | null)[] = [];
  const lead = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  for (let i = 0; i < lead; i += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) {
    cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// ─── Small shared pieces ────────────────────────────────────────────────────

/**
 * `Icon` resolves an SF Symbol on iOS and a Feather glyph elsewhere, and the
 * two do not share names. This picks the right one per platform so no call
 * site has to branch inline.
 */
function useIconName(): (sf: string, feather: string) => string {
  const theme = useTheme();
  return (sf, feather) => (theme.isIOS ? sf : feather);
}

/** The uppercase section-label treatment, which lives outside theme.type. */
function Overline({ children, style }: { children: React.ReactNode; style?: object }) {
  const theme = useTheme();
  return (
    <Txt variant="caption" color="textTertiary" style={[theme.overline, style]}>
      {children}
    </Txt>
  );
}

/** Feather renders glyphs as text, which VoiceOver will otherwise read aloud. */
function Decorative({ children }: { children: React.ReactNode }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

/**
 * The form's surface. iOS gets an inset-grouped container with hairlines
 * between rows; Android gets a Material surface with tonal elevation. Same
 * product, each platform's language.
 */
function FieldGroup({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  if (theme.isIOS) return <InsetGroup>{children}</InsetGroup>;
  // Unpadded: FieldRow owns the padding, so the Material separator spans the
  // card edge to edge instead of floating 16px in from both sides.
  return <Card padded={false}>{children}</Card>;
}

function FieldRow({
  children,
  divided,
}: {
  children: React.ReactNode;
  divided?: boolean;
}) {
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

function FieldLabel({
  children,
  suffix,
}: {
  children: React.ReactNode;
  suffix?: string;
}) {
  return (
    <Txt variant="subhead" color="textSecondary">
      {children}
      {typeof suffix === "string" && suffix !== "" ? ` (${suffix})` : ""}
    </Txt>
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
  returnKeyType,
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
  returnKeyType?: "next" | "done";
  onSubmitEditing?: () => void;
  inputRef?: React.RefObject<TextInput | null>;
  multiline?: boolean;
  /** A unit marker on the label, e.g. the currency symbol on a price field. */
  suffix?: string;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const hasError = typeof error === "string" && error !== "";
  // The visible label carries the suffix, so the spoken one must too —
  // otherwise VoiceOver reads "Total" and never says which currency.
  const spokenLabel =
    typeof suffix === "string" && suffix !== "" ? `${label}, ${suffix}` : label;
  return (
    <View style={styles.fieldBlock}>
      <FieldLabel suffix={suffix}>{label}</FieldLabel>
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
        // iOS takes the keyboard from keyboardType, Android from inputMode;
        // passing both on both platforms makes the two disagree.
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
        returnKeyType={multiline === true ? "default" : returnKeyType}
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
          <Txt
            variant="caption"
            style={[styles.hintText, { color: theme.colors.bad }]}
            accessibilityLiveRegion="polite"
          >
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

/** A tappable phrase inside a hint line. */
function InlineAction({
  label,
  onPress,
  tone = "primary",
}: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "bad";
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      haptic="selection"
      scaleOnPress={false}
      hitSlop={theme.hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.inlineAction}
    >
      <Txt
        variant="caption"
        style={{
          color: tone === "bad" ? theme.colors.bad : theme.colors.primary,
        }}
      >
        {label}
      </Txt>
    </Touchable>
  );
}

function Note({
  icon,
  tone = "neutral",
  children,
}: {
  icon: string;
  tone?: "neutral" | "warning" | "info";
  children: React.ReactNode;
}) {
  const theme = useTheme();
  // The icon carries the meaning as much as the colour does, so a warning is
  // never signalled by hue alone.
  const accent =
    tone === "warning" ? theme.colors.warning : tone === "info" ? theme.colors.info : theme.colors.textSecondary;
  return (
    <View
      style={[
        styles.note,
        {
          backgroundColor: theme.colors.fill,
          borderColor: tone === "neutral" ? theme.colors.borderStrong : accent,
          borderRadius: theme.radius.md,
        },
      ]}
    >
      <Decorative>
        <Icon name={icon} size={15} color={accent} />
      </Decorative>
      <Txt variant="caption" color="textSecondary" style={styles.noteText}>
        {children}
      </Txt>
    </View>
  );
}

function Checkbox({
  checked,
  label,
  onPress,
}: {
  checked: boolean;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const icon = useIconName();
  return (
    <Touchable
      onPress={onPress}
      haptic="selection"
      scaleOnPress={false}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={[
        styles.checkbox,
        {
          borderRadius: theme.radius.md,
          backgroundColor: checked ? theme.colors.selected : theme.colors.fill,
          borderColor: checked ? theme.colors.primary : theme.colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.checkboxBox,
          { borderColor: checked ? theme.colors.primary : theme.colors.borderStrong },
        ]}
      >
        {checked ? (
          <Decorative>
            <Icon name={icon("checkmark", "check")} size={14} color={theme.colors.primary} />
          </Decorative>
        ) : null}
      </View>
      <Txt variant="caption" color="text" style={styles.checkboxLabel}>
        {label}
      </Txt>
    </Touchable>
  );
}

function Chip({
  label,
  selected,
  onPress,
  glyph,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  glyph?: string;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      haptic="none"
      scaleOnPress={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          borderRadius: theme.radius.pill,
          minHeight: theme.platform.minTouch - 8,
          backgroundColor: selected ? theme.colors.selected : theme.colors.fill,
          borderColor: selected ? theme.colors.primary : theme.colors.border,
        },
      ]}
    >
      {typeof glyph === "string" ? (
        <Decorative>
          <Icon
            name={glyph}
            size={13}
            color={selected ? theme.colors.primary : theme.colors.textSecondary}
          />
        </Decorative>
      ) : null}
      <Txt variant="caption" color={selected ? "primary" : "text"} numberOfLines={1}>
        {label}
      </Txt>
    </Touchable>
  );
}

// ─── Cancel / Save bar ──────────────────────────────────────────────────────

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
        style={styles.barButton}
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
        style={styles.barButton}
      >
        <Txt variant="callout" style={{ color: theme.colors.primary }}>
          Save
        </Txt>
      </Touchable>
    </View>
  );
}

// ─── Date picker ────────────────────────────────────────────────────────────
//
// A month grid rather than a text field: typing "2026-03-04" on a phone
// keyboard is a worse experience than picking a day, and it keeps the stored
// value honest.

function CalendarSheet({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (iso: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const insets = useSafeAreaInsets();
  const weekdayInitials = useWeekdayInitials();

  const seed = fromISODate(value);
  const [cursor, setCursor] = useState(() => ({
    year: seed.getFullYear(),
    month: seed.getMonth(),
  }));

  const now = new Date();
  const today = toISODate(now);
  const atCurrentMonth = cursor.year === now.getFullYear() && cursor.month === now.getMonth();
  const cells = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor.year, cursor.month]);
  const monthLabel = formatDay(MONTH_TITLE, new Date(cursor.year, cursor.month, 1));

  function shiftMonth(delta: number) {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.scrim }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Dismiss date picker"
      />
      <View style={styles.sheetWrap} pointerEvents="box-none">
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.xl,
              paddingBottom: Math.max(insets.bottom, theme.space.lg),
            },
          ]}
        >
          <View style={styles.sheetHeader}>
            <View style={styles.sheetNav}>
              <Touchable
                onPress={() => shiftMonth(-1)}
                haptic="selection"
                scaleOnPress={false}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={styles.navButton}
              >
                <Icon name={icon("chevron.left", "chevron-left")} size={20} color={theme.colors.primary} />
              </Touchable>
            </View>
            <Txt variant="headline">{monthLabel}</Txt>
            <View style={styles.sheetNav}>
              {atCurrentMonth ? null : (
                <Touchable
                  onPress={() => shiftMonth(1)}
                  haptic="selection"
                  scaleOnPress={false}
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  style={styles.navButton}
                >
                  <Icon name={icon("chevron.right", "chevron-right")} size={20} color={theme.colors.primary} />
                </Touchable>
              )}
            </View>
          </View>

          <View style={styles.weekRow}>
            {weekdayInitials.map((initial, index) => (
              <Txt
                key={`${initial}-${index}`}
                variant="caption"
                color="textTertiary"
                center
                style={styles.gridCell}
              >
                {initial}
              </Txt>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((iso, index) => {
              if (iso === null) return <View key={`pad-${index}`} style={styles.gridCell} />;
              const selected = iso === value;
              const isToday = iso === today;
              const future = iso > today;
              const day = Number(iso.slice(8, 10));
              return (
                <View key={iso} style={styles.gridCell}>
                  <Touchable
                    onPress={() => {
                      Haptics.selectionAsync();
                      onSelect(iso);
                    }}
                    haptic="none"
                    scaleOnPress={false}
                    disabled={future}
                    accessibilityRole="button"
                    accessibilityLabel={formatDay(CALENDAR_DAY, fromISODate(iso))}
                    accessibilityState={{ selected, disabled: future }}
                    style={[
                      styles.day,
                      {
                        minHeight: theme.platform.minTouch,
                        borderRadius: theme.radius.pill,
                        backgroundColor: selected
                          ? theme.colors.primary
                          : isToday
                            ? theme.colors.selected
                            : "transparent",
                      },
                    ]}
                  >
                    <Txt
                      variant="subhead"
                      center
                      style={{
                        color: selected
                          ? theme.colors.onPrimary
                          : future
                            ? theme.colors.textTertiary
                            : theme.colors.text,
                      }}
                    >
                      {formatNumber(day)}
                    </Txt>
                  </Touchable>
                </View>
              );
            })}
          </View>

          <View style={styles.sheetActions}>
            <Button
              label="Today"
              onPress={() => onSelect(today)}
              variant="secondary"
              icon="clock"
              fullWidth={false}
              style={styles.sheetActionButton}
            />
            <Button
              label="Cancel"
              onPress={onClose}
              variant="ghost"
              fullWidth={false}
              style={styles.sheetActionButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Live economy preview ───────────────────────────────────────────────────

/**
 * Why the preview has nothing to show yet, and what to say about it. One
 * boolean could not carry this: a user with a year of history who had simply
 * not typed the volume yet was told, confidently, that the tank they were
 * logging was the first one on record.
 */
const PREVIEW_WAITING_COPY = {
  partial: "A partial fill has no economy reading of its own.",
  odometer: "Enter the odometer and the volume to see the economy this fill-up will record.",
  volume: "Enter the volume to see the economy this fill-up will record.",
  "first-tank":
    "This is the first full tank on record. Log your next fill-up — the distance between the two is where your fuel economy comes from.",
  "no-interval":
    "This reading is not above your last full tank, so there is no distance to measure yet.",
} as const;

type PreviewWaiting = keyof typeof PREVIEW_WAITING_COPY;

function EconomyPreview({
  efficiency,
  distance,
  consumed,
  average,
  unitSystem,
  higher,
  isPartial,
  waitingFor,
}: {
  efficiency: number | null;
  distance: number;
  consumed: number;
  average: number | null;
  unitSystem: UnitSystem;
  /** Whether a larger number is the better economy, in `unitSystem`. */
  higher: boolean;
  isPartial: boolean;
  /** Which guard in the preview stopped it, or null once there is a number. */
  waitingFor: PreviewWaiting | null;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const unit = efficiencyLabel(unitSystem);

  if (isPartial) {
    return (
      <Card style={styles.previewCard}>
        <View style={styles.previewHeader}>
          <Decorative>
            <Icon name={icon("drop", "droplet")} size={15} color={theme.colors.textSecondary} />
          </Decorative>
          <Overline style={styles.previewOverline}>
            THIS FILL-UP
          </Overline>
        </View>
        <Txt variant="body" color="textSecondary">
          A partial fill does not empty the tank, so it has no economy reading of its
          own — its fuel is carried into the next full tank.
        </Txt>
      </Card>
    );
  }

  if (waitingFor !== null) {
    return (
      <Card style={styles.previewCard}>
        <View style={styles.previewHeader}>
          <Decorative>
            <Icon name={icon("info.circle", "info")} size={15} color={theme.colors.textSecondary} />
          </Decorative>
          <Overline style={styles.previewOverline}>
            THIS FILL-UP
          </Overline>
        </View>
        <Txt variant="body" color="textSecondary">
          {PREVIEW_WAITING_COPY[waitingFor]}
        </Txt>
      </Card>
    );
  }

  // The preview memo pairs a null efficiency with a reason on every branch that
  // returns one, so there is a number by this point.
  if (efficiency === null) return null;

  const delta = average === null ? null : efficiency - average;
  // mpg goes up when you improve; L/100km goes down. Reading the sign without
  // asking which scale we are on tells a metric driver that 8.0 is worse than
  // their usual 9.0.
  const same = delta !== null && Math.abs(delta) < 0.05;
  const better = delta === null || same ? null : higher ? delta > 0 : delta < 0;

  return (
    <Card style={styles.previewCard}>
      <View style={styles.previewHeader}>
        <Decorative>
          <Icon name={icon("speedometer", "activity")} size={15} color={theme.colors.primary} />
        </Decorative>
        <Overline style={styles.previewOverline}>
          THIS FILL-UP WILL RECORD
        </Overline>
      </View>
      <View
        style={styles.previewValueRow}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`This fill-up records ${formatNumber(efficiency, 1)} ${unit}`}
      >
        <Txt variant="display" color="text">
          {formatNumber(efficiency, 1)}
        </Txt>
        <Txt variant="subhead" color="textSecondary" style={styles.previewUnit}>
          {unit}
        </Txt>
      </View>
      <Txt variant="caption" color="textSecondary">
        {formatNumber(distance, 1)} {distanceLabel(unitSystem)} on {formatNumber(consumed, 2)}{" "}
        {volumeLabel(unitSystem)}
      </Txt>
      {delta === null || average === null ? (
        <Txt variant="caption" color="textTertiary">
          Your first full tank on record — this sets the baseline.
        </Txt>
      ) : same ? (
        <View style={styles.comparisonRow}>
          <Decorative>
            <Icon
              name={icon("equal", "minus")}
              size={15}
              color={theme.colors.textSecondary}
            />
          </Decorative>
          <Txt variant="footnote" color="textSecondary" style={styles.comparisonText}>
            {`Matches your usual ${formatNumber(average, 1)} ${unit}`}
          </Txt>
        </View>
      ) : (
        <View style={styles.comparisonRow}>
          <Decorative>
            <Icon
              name={
                better === true
                  ? icon("arrow.up.right", "trending-up")
                  : icon("arrow.down.right", "trending-down")
              }
              size={15}
              color={better === true ? theme.colors.good : theme.colors.bad}
            />
          </Decorative>
          <Txt
            variant="footnote"
            style={{
              flex: 1,
              color: better === true ? theme.colors.good : theme.colors.bad,
            }}
          >
            {better === true ? "Better" : "Worse"} than your usual {formatNumber(average, 1)}{" "}
            {unit} — by {formatNumber(Math.abs(delta), 1)}
          </Txt>
        </View>
      )}
    </Card>
  );
}

function PersonalBestSheet({
  value,
  previous,
  unit,
  onDone,
}: {
  value: number;
  previous: number | null;
  unit: string;
  onDone: () => void;
}) {
  const theme = useTheme();
  const icon = useIconName();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDone} statusBarTranslucent>
      <View style={[styles.centered, { backgroundColor: theme.colors.scrim }]}>
        <Card style={styles.personalBest}>
          <Decorative>
            <Icon name={icon("star.fill", "star")} size={44} color={theme.colors.primary} />
          </Decorative>
          <Txt variant="title3" center>
            New personal best
          </Txt>
          <View style={styles.previewValueRow}>
            <Txt variant="display" color="primary">
              {formatNumber(value, 1)}
            </Txt>
            <Txt variant="subhead" color="textSecondary" style={styles.previewUnit}>
              {unit}
            </Txt>
          </View>
          {previous !== null ? (
            <Txt variant="footnote" color="textSecondary" center>
              Previous best {formatNumber(previous, 1)} {unit}
            </Txt>
          ) : null}
          <Button label="Done" onPress={onDone} style={styles.personalBestButton} />
        </Card>
      </View>
    </Modal>
  );
}

// ─── Fuel grade ─────────────────────────────────────────────────────────────

const GRADE_LABEL: Record<FuelGrade, string> = {
  regular: "Regular",
  midgrade: "Midgrade",
  premium: "Premium",
  diesel: "Diesel",
  e85: "E85",
};

type GradeChoice = "any" | FuelGrade;

function gradeChoices(fuelType: string | undefined): { key: GradeChoice; label: string }[] {
  // A diesel car cannot take midgrade, so the control offers what the car can
  // actually be filled with rather than a fixed five.
  if (fuelType === "diesel") {
    return [
      { key: "any", label: "Any" },
      { key: "diesel", label: "Diesel" },
    ];
  }
  if (fuelType === "e85") {
    return [
      { key: "any", label: "Any" },
      { key: "e85", label: "E85" },
    ];
  }
  return [
    { key: "any", label: "Any" },
    { key: "regular", label: "Reg" },
    { key: "midgrade", label: "Mid" },
    { key: "premium", label: "Prem" },
  ];
}

function defaultGrade(fuelType: string | undefined, existing: FuelGrade | undefined): GradeChoice {
  if (existing !== undefined) return existing;
  if (fuelType === "diesel") return "diesel";
  if (fuelType === "e85") return "e85";
  return "any";
}

// ─── The form ───────────────────────────────────────────────────────────────

function LogForm({ record }: { record: FillUp | null }) {
  const theme = useTheme();
  const router = useRouter();
  const dismiss = useDismiss();
  const navigation = useNavigation();
  const { bottom } = useScreenInsets({ presentation: "sheet" });
  const icon = useIconName();

  const { addFillUp, updateFillUp, chain } = useFuel();
  const { activeVehicle, activeVehicleId, unitSystem, trips } = useSettings();
  // format = a total the user paid, formatUnit = a price per gallon/litre.
  // Both are memoised on the currency code, so the memos below stay stable.
  const { format, formatUnit, code } = useMoney();

  const isEditing = record !== null;

  /**
   * The record being edited, as the chain sees it. A stored fill-up carries the
   * unit system it was entered in; `deriveChain` has already converted it to
   * the one the app is displaying now. Seeding the form from here rather than
   * from the raw record is what makes every label on the screen — and every
   * number the preview divides — true in the user's current units.
   */
  const editing = useMemo(() => {
    if (record === null) return null;
    for (const entry of chain) {
      if (entry.fillUp.id === record.id) return entry;
    }
    // The screen above only hands this form a record belonging to the active
    // vehicle, so a record missing from the chain has no seed to show.
    return null;
  }, [chain, record]);

  /**
   * The same values rounded the way the fields will round them. Held as one
   * object so the state initialisers and the dirty check compare against
   * literally the same numbers — comparing a rounded field against the raw
   * derived value would report an untouched form as edited.
   */
  const seed = useMemo(() => {
    if (editing === null) return null;
    return {
      odometer: roundTo(editing.odometer, 0),
      volume: roundTo(editing.volume, 3),
      pricePerUnit: roundTo(editing.pricePerUnit, 4),
    };
  }, [editing]);

  // Seeded once per mount. The parent remounts this component under a key that
  // changes with the target, so moving between a new fill-up and an edit resets
  // every field without an effect that synchronises state — which is the shape
  // the React Compiler refuses to compile past.
  const [dateISO, setDateISO] = useState(() =>
    record !== null ? record.date.slice(0, 10) : todayIso(),
  );
  const [odometerInput, setOdometerInput] = useState(() =>
    seed === null ? "" : formatNumber(seed.odometer),
  );
  const [volumeInput, setVolumeInput] = useState(() =>
    seed === null ? "" : formatNumber(seed.volume, 3),
  );
  const [priceInput, setPriceInput] = useState(() =>
    seed === null ? "" : formatNumber(seed.pricePerUnit, 4),
  );
  const [totalInput, setTotalInput] = useState(() =>
    record !== null ? formatNumber(record.totalCost, 2) : "",
  );
  const [stationInput, setStationInput] = useState(() => record?.station ?? "");
  const [notes, setNotes] = useState(() => record?.notes ?? "");
  const [grade, setGrade] = useState<GradeChoice>(() =>
    defaultGrade(activeVehicle?.fuelType, record?.fuelGrade),
  );
  const [isPartial, setIsPartial] = useState(() => record?.isPartial === true);
  const [tripId, setTripId] = useState<string | null>(() => record?.tripId ?? null);
  const [isCorrection, setIsCorrection] = useState(false);

  const [touched, setTouched] = useState({ odometer: false, volume: false, price: false, total: false });
  const [attempted, setAttempted] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  // The user's acknowledgement that a hand-entered total really is the number
  // on the receipt, when it disagrees with volume x price. It is cleared
  // whenever either of those changes, because then it is a new disagreement.
  const [totalOverrideConfirmed, setTotalOverrideConfirmed] = useState(false);
  const [personalBest, setPersonalBest] = useState<{ value: number; previous: number | null } | null>(
    null,
  );
  const [settled, setSettled] = useState(false);

  // Set the moment the form is saved or explicitly discarded. The
  // unsaved-changes guard is registered from render, so a same-tick
  // setState would not have reached it by the time dismiss() runs; the ref
  // is what actually lets the navigation through.
  const settledRef = useRef(false);

  const odometerRef = useRef<TextInput>(null);
  const volumeRef = useRef<TextInput>(null);
  const priceRef = useRef<TextInput>(null);
  const totalRef = useRef<TextInput>(null);
  const stationRef = useRef<TextInput>(null);

  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const prLabel = priceLabel(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const higher = isHigherBetter(unitSystem);

  // ── Derived numbers ──────────────────────────────────────────────────────

  const odometer = useMemo(() => parseLocalizedNumber(odometerInput), [odometerInput]);
  const volume = useMemo(() => parseLocalizedNumber(volumeInput), [volumeInput]);
  const price = useMemo(() => parseLocalizedNumber(priceInput), [priceInput]);
  const enteredTotal = useMemo(() => parseLocalizedNumber(totalInput), [totalInput]);

  const calculatedTotal = useMemo(() => {
    if (volume === null || price === null) return null;
    if (volume <= 0 || price <= 0) return null;
    return roundTo(volume * price, 2);
  }, [volume, price]);

  const hasOverride = enteredTotal !== null && enteredTotal > 0;
  const totalMismatch =
    hasOverride && calculatedTotal !== null ? Math.abs(enteredTotal - calculatedTotal) > 0.01 : false;
  const effectiveTotal = hasOverride
    ? roundTo(enteredTotal, 2)
    : calculatedTotal;

  /**
   * Everything the form needs to know about the history around this record: the
   * last full tank, the fuel poured in since it, the previous reading, and the
   * economy of everything that came before. Recomputed when the date moves,
   * because a backdated fill-up is measured against a different part of the
   * chain. The record being edited is excluded, so editing a number never
   * compares the record to itself.
   */
  const history = useMemo(() => {
    const others = record === null ? chain : chain.filter((d) => d.fillUp.id !== record.id);
    // Compared as day strings, not timestamps: a stored "2026-09-28" is UTC
    // midnight, which is the previous day for anyone east of UTC, and a
    // backdated fill-up would then land on the wrong side of the cut.
    const before = others.filter((d) => dateKey(d.fillUp.date) <= dateISO);
    const after = others.filter((d) => dateKey(d.fillUp.date) > dateISO);
    // A fill-up dated before every record has no measured baseline behind it;
    // the earliest known full tank is the least wrong stand-in.
    const pool = before.length > 0 ? before : after;

    let lastFullOdo: number | null = null;
    let pendingPartials = 0;
    let bestBefore: number | null = null;
    let measuredDistance = 0;
    let measuredFuel = 0;

    for (const entry of pool) {
      if (entry.isFullTank) {
        lastFullOdo = entry.odometer;
        pendingPartials = 0;
      } else {
        pendingPartials += entry.volume;
      }
      if (entry.efficiency === null) continue;
      if (bestBefore === null) {
        bestBefore = entry.efficiency;
      } else if (higher ? entry.efficiency > bestBefore : entry.efficiency < bestBefore) {
        bestBefore = entry.efficiency;
      }
      if (entry.distance !== null && entry.consumed !== null) {
        measuredDistance += entry.distance;
        measuredFuel += entry.consumed;
      }
    }

    const averageBefore =
      measuredFuel > 0
        ? unitSystem === "imperial"
          ? measuredDistance / measuredFuel
          : (measuredFuel / measuredDistance) * 100
        : null;

    // The reading this one follows is the last one dated before it — not the
    // newest reading in the log, or backfilling three months of history would
    // demand a "correction" acknowledgement for every entry.
    const previousEntry = before.length > 0 ? before[before.length - 1] : null;
    return {
      lastFullOdo,
      pendingPartials,
      bestBefore,
      averageBefore,
      lastOdo: previousEntry !== null ? previousEntry.odometer : null,
      lastDate: previousEntry !== null ? dateKey(previousEntry.fillUp.date) : null,
    };
  }, [chain, record, dateISO, higher, unitSystem]);

  // The average gap between full tanks, used only to notice a missed fill-up.
  //
  // It comes from the shared helper rather than a local copy, because the
  // dashboard's "your usual" is measured the same way. The local version
  // counted every full tank INCLUDING the ones the pipeline flagged as
  // implausible, needed only two readings, and ignored the record being
  // edited — so the warning could fire on a history the dashboard considered
  // too short to have a "usual" at all, and the two screens could disagree
  // about what normal is.
  const averageGap = useMemo(() => {
    const others =
      record === null ? chain : chain.filter((d) => d.fillUp.id !== record.id);
    return trustedAverageFillDistance(others);
  }, [chain, record]);

  const stations = useMemo(() => summariseStations(chain, 6), [chain]);

  /**
   * The one grade this user has always put in at this station. When the
   * history contains no disagreement it is a safe thing to pre-select, which
   * is the difference between capturing a grade and capturing a useful one.
   */
  const stationGrade = useMemo(
    () => soleGradeForStation(chain.map((entry) => entry.fillUp), stationInput),
    [chain, stationInput],
  );

  const stationSummary = useMemo(() => {
    const wanted = stationInput.trim().toLowerCase();
    if (wanted === "") return null;
    for (const s of stations) {
      if (s.station.toLowerCase() === wanted) return s;
    }
    return null;
  }, [stations, stationInput]);

  // What this fill-up will do to the economy record, as it is typed.
  const preview = useMemo(() => {
    // Each early return names the guard that fired, so the empty state can say
    // which field is missing instead of asserting that this is the first tank
    // on a vehicle that may have a year of history behind it.
    const empty = (waitingFor: PreviewWaiting) => ({
      efficiency: null,
      distance: 0,
      consumed: 0,
      waitingFor,
    });
    if (isPartial) return empty("partial");
    if (odometer === null) return empty("odometer");
    if (volume === null || volume <= 0) return empty("volume");
    if (history.lastFullOdo === null) return empty("first-tank");
    const distance = odometer - history.lastFullOdo;
    if (distance <= 0) return empty("no-interval");
    const consumed = history.pendingPartials + volume;
    if (consumed <= 0) return empty("no-interval");
    return {
      efficiency: computeEfficiency(odometer, history.lastFullOdo, consumed, unitSystem),
      distance,
      consumed,
      waitingFor: null,
    };
  }, [isPartial, odometer, volume, history.lastFullOdo, history.pendingPartials, unitSystem]);

  // ── Validation ───────────────────────────────────────────────────────────

  const odometerError = useMemo(() => {
    if (odometerInput.trim() === "") return "Enter the reading on the dashboard.";
    if (odometer === null) return "That is not a number.";
    if (odometer <= 0) return "Must be greater than zero.";
    if (history.lastOdo !== null && odometer < history.lastOdo && !isCorrection) {
      return `Lower than your last reading of ${formatNumber(history.lastOdo)} ${distLabel}.`;
    }
    return null;
  }, [odometerInput, odometer, history.lastOdo, isCorrection, distLabel]);

  const volumeError = useMemo(() => {
    if (volumeInput.trim() === "") return `Enter the fuel added, in ${volLabel}.`;
    if (volume === null) return "That is not a number.";
    if (volume <= 0) return "Must be greater than zero.";
    return null;
  }, [volumeInput, volume, volLabel]);

  /**
   * The vehicle's tank capacity, in the DISPLAY unit system.
   *
   * `tankSize` is stored with its own unit tag, exactly like an odometer
   * reading, so it has to be converted rather than read. Until now it was
   * captured, validated, stored, exported and never read at all — a form
   * field the user filled in for nothing.
   */
  const tankCapacity = useMemo(() => {
    if (activeVehicle?.tankSize === undefined) return null;
    return convertVolume(
      activeVehicle.tankSize,
      activeVehicle.tankSizeUnit ?? unitSystem,
      unitSystem,
    );
  }, [activeVehicle, unitSystem]);

  /**
 * A fill-up larger than the tank is a data-entry mistake, not a journey.
   *
   * It used to be undetectable: the app had the tank size and never used
   * it. A typo in the volume field — 150 gallons into a 15-gallon tank —
   * then poisoned the fuel economy of every tank after it.
   */
  const overTankCapacity = useMemo(() => {
    if (tankCapacity === null || volume === null || volume <= 0) return false;
    return volume > tankCapacity * 1.01;
  }, [tankCapacity, volume]);

  const priceError = useMemo(() => {
    if (priceInput.trim() === "") return `Enter the price per ${volLabel}.`;
    if (price === null) return "That is not a number.";
    if (price <= 0) return "Must be greater than zero.";
    return null;
  }, [priceInput, price, volLabel]);

  const totalError = useMemo(() => {
    if (totalInput.trim() === "") return null;
    if (enteredTotal === null) return "That is not a number.";
    if (enteredTotal <= 0) return "Must be greater than zero.";
    if (totalMismatch && !totalOverrideConfirmed) {
      return `Disagrees with ${volume === null ? "—" : formatNumber(volume, 2)} ${volLabel} × ${formatUnit(price)} ${prLabel}. Choose which number to keep.`;
    }
    return null;
  }, [totalInput, enteredTotal, totalMismatch, totalOverrideConfirmed, volume, price, volLabel, prLabel, formatUnit]);

  const showOdometerError = (touched.odometer || attempted) && odometerError !== null;
  const showVolumeError = (touched.volume || attempted) && volumeError !== null;
  const showPriceError = (touched.price || attempted) && priceError !== null;
  // The unacknowledged mismatch shows at once, while the user is still in
  // the field: it offers a choice between two numbers, and deferring it to
  // blur would strand them on the next field with no prompt to resolve.
  const showTotalError =
    totalError !== null &&
    (touched.total || attempted || (totalMismatch && !totalOverrideConfirmed));

  const goesBackwards = odometer !== null && history.lastOdo !== null && odometer < history.lastOdo;

  const largeGap = useMemo(() => {
    if (odometer === null || isPartial || history.lastFullOdo === null) return null;
    const distance = odometer - history.lastFullOdo;
    if (distance <= 0) return null;
    if (averageGap !== null && averageGap > 0 && distance > averageGap * 1.6) return distance;
    if (unitSystem === "imperial" ? distance > 500 : distance > 800) return distance;
    return null;
  }, [odometer, isPartial, history.lastFullOdo, averageGap, unitSystem]);

  const canSave =
    odometerError === null &&
    volumeError === null &&
    priceError === null &&
    totalError === null &&
    effectiveTotal !== null;

  // The total field's hint: what it was derived from, and — when the two
  // disagree — exactly by how much.
  const totalHint = useMemo(() => {
    if (showTotalError) return undefined;
    if (calculatedTotal === null) {
      return "Calculated from volume and price. Type the receipt total to override it.";
    }
    const difference = enteredTotal === null ? null : enteredTotal - calculatedTotal;
    const formula = `${volume === null ? "—" : formatNumber(volume, 2)} ${volLabel} × ${formatUnit(price)} ${prLabel} = ${format(calculatedTotal)}`;
    if (!hasOverride) return `Calculated: ${formula}`;
    if (totalMismatch) {
      return `${formula}, but you entered ${format(enteredTotal)} — a difference of ${format(difference)}.`;
    }
    return `Matches ${formula}.`;
  }, [
    showTotalError,
    calculatedTotal,
    volume,
    price,
    volLabel,
    prLabel,
    hasOverride,
    totalMismatch,
    enteredTotal,
    format,
    formatUnit,
  ]);

  const odometerHint = useMemo(() => {
    if (history.lastOdo === null) return "Current reading on the dashboard";
    const when = history.lastDate === null ? "" : ` · ${relativeDayLabel(history.lastDate)}`;
    return `Your last was ${formatNumber(history.lastOdo)} ${distLabel}${when}`;
  }, [history.lastOdo, history.lastDate, distLabel]);

  const stationHint = useMemo(() => {
    if (stationSummary !== null) {
      return `You have paid ${formatUnit(stationSummary.avgPricePerUnit)} ${prLabel} on average over ${formatNumber(stationSummary.count)} fill-ups.`;
    }
    if (stationGrade !== null) {
      return `You have always used ${GRADE_LABEL[stationGrade]} here.`;
    }
    return "Name a station to compare its price against the others you use.";
  }, [stationSummary, stationGrade, prLabel, formatUnit]);

  // ── Dirty tracking ───────────────────────────────────────────────────────
  //
  // Derived from the state rather than tracked by a flag a stray keystroke can
  // desynchronise: the form is dirty when any field differs from what it was
  // seeded with.

  const dirty = useMemo(() => {
    if (settled) return false;
    if (record === null) {
      return (
        odometerInput !== "" ||
        volumeInput !== "" ||
        priceInput !== "" ||
        totalInput !== "" ||
        stationInput !== "" ||
        notes !== "" ||
        isPartial ||
        tripId !== null ||
        grade !== defaultGrade(activeVehicle?.fuelType, undefined) ||
        dateISO !== todayIso()
      );
    }
    return (
      // Compared against the seeds, not the raw record: the fields are seeded
      // in display units, so a record stored in the other unit system would
      // otherwise look edited the moment the form opened.
      !sameNumber(odometerInput, seed?.odometer) ||
      !sameNumber(volumeInput, seed?.volume) ||
      !sameNumber(priceInput, seed?.pricePerUnit) ||
      !sameNumber(totalInput, record.totalCost) ||
      stationInput !== (record.station ?? "") ||
      notes !== record.notes ||
      isPartial !== (record.isPartial === true) ||
      (tripId ?? undefined) !== record.tripId ||
      (grade === "any" ? undefined : grade) !== record.fuelGrade ||
      dateISO !== record.date.slice(0, 10)
    );
  }, [
    record,
    seed,
    odometerInput,
    volumeInput,
    priceInput,
    totalInput,
    stationInput,
    notes,
    isPartial,
    tripId,
    grade,
    dateISO,
    activeVehicle?.fuelType,
    settled,
  ]);

  usePreventRemove(dirty, ({ data }) => {
    const action = data.action;
    if (settledRef.current) {
      navigation.dispatch(action);
      return;
    }
    // confirmDestructive, not Alert.alert: Alert is a no-op on web, so the
    // unsaved-changes guard was inert in the browser build and a half-typed
    // fill-up was lost to navigation with no prompt at all.
    confirmDestructive(
      "Discard changes?",
      "This fill-up has edits that have not been saved.",
      "Discard",
      () => {
        settledRef.current = true;
        navigation.dispatch(action);
      },
    );
  });

  // ── Actions ──────────────────────────────────────────────────────────────

  function focusFirstProblem() {
    if (odometerError !== null) {
      odometerRef.current?.focus();
      return;
    }
    if (volumeError !== null) {
      volumeRef.current?.focus();
      return;
    }
    if (priceError !== null) {
      priceRef.current?.focus();
      return;
    }
    totalRef.current?.focus();
  }

  function handleSave() {
    setAttempted(true);
    if (!canSave || odometer === null || volume === null || price === null || effectiveTotal === null) {
      focusFirstProblem();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (activeVehicle === null) return;

    const payload = {
      date: dateISO,
      odometer,
      volume,
      pricePerUnit: price,
      totalCost: effectiveTotal,
      notes: notes.trim(),
      tripId: tripId ?? undefined,
      station: stationInput.trim() === "" ? undefined : stationInput.trim(),
      isPartial,
      fuelGrade: grade === "any" ? undefined : grade,
    };

    const beatPreviousBest =
      preview.efficiency !== null &&
      history.bestBefore !== null &&
      (higher
        ? preview.efficiency > history.bestBefore
        : preview.efficiency < history.bestBefore);

    // Every number in that payload is in the display unit system, so the
    // record has to carry that tag. Without it an edit to a fill-up logged in
    // kilometres would be saved back as though the user had read kilometres off
    // a dashboard showing miles.
    if (record !== null) updateFillUp(record.id, { ...payload, unitSystem });
    else addFillUp(payload);

    settledRef.current = true;
    setSettled(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    if (beatPreviousBest && preview.efficiency !== null) {
      setPersonalBest({ value: preview.efficiency, previous: history.bestBefore });
    } else {
      dismiss();
    }
  }

  function handleDiscard() {
    confirmDestructive(
      "Discard changes?",
      "This fill-up has edits that have not been saved.",
      "Discard",
      () => {
        settledRef.current = true;
        setSettled(true);
        dismiss();
      },
    );
  }

  function handleCancel() {
    if (dirty) {
      handleDiscard();
      return;
    }
    settledRef.current = true;
    setSettled(true);
    dismiss();
  }

  function chooseStation(name: string) {
    Haptics.selectionAsync();
    setStationInput(name);
    // The tapped name, not stationGrade: that memo reads the field as it was
    // before this tap, when it was still empty.
    const gradeForTapped = soleGradeForStation(
      chain.map((entry) => entry.fillUp),
      name,
    );
    if (gradeForTapped !== null) setGrade(gradeForTapped);
  }

  const activeTrips = useMemo(
    () => trips.filter((t) => t.vehicleId === activeVehicleId && !t.endedAt),
    [trips, activeVehicleId],
  );

  if (activeVehicle === null) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
        <EmptyState
          icon={icon("car", "truck")}
          title="No vehicle selected"
          message="Pick a vehicle in Settings before logging a fill-up."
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
        title={isEditing ? "Edit Fill-Up" : "New Fill-Up"}
        subtitle={
          isEditing
            ? `Logged ${relativeDayLabel(record.date.slice(0, 10))}`
            : `${activeVehicle.name} · ${activeVehicle.year} ${activeVehicle.make} ${activeVehicle.model}`
        }
        onCancel={handleCancel}
        onSave={handleSave}
      />

      <KeyboardAwareScrollViewCompat
        bottomOffset={0}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: bottom + theme.space.xxl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <SectionHeader title="When" />
        <FieldGroup>
          <FieldRow>
            <View style={styles.dateRow}>
              <View style={styles.dateText}>
                <FieldLabel>Date</FieldLabel>
                <Txt variant="body" color="text" numberOfLines={1}>
                  {relativeDayLabel(dateISO)}
                </Txt>
                <Txt variant="caption" color="textTertiary" numberOfLines={1}>
                  {longDate(dateISO)}
                </Txt>
              </View>
              <Button
                label="Change"
                onPress={() => setShowCalendar(true)}
                variant="secondary"
                icon="calendar"
                fullWidth={false}
                accessibilityHint="Opens a calendar to backdate this fill-up"
              />
            </View>
            <Txt variant="caption" color="textTertiary" style={styles.explainer}>
              Fill-ups are logged days after they happen. Set the day you actually filled up.
            </Txt>
          </FieldRow>
          {largeGap === null ? null : (
            <FieldRow divided>
              <Note tone="warning" icon={icon("exclamationmark.triangle", "alert-triangle")}>
                {formatNumber(largeGap, 0)} {distLabel} since your last full tank
                {averageGap !== null && averageGap > 0
                  ? `, against an average tank of ${formatNumber(averageGap, 0)} ${distLabel}. Did you miss one?`
                  : ". Did you miss a fill-up?"}
              </Note>
            </FieldRow>
          )}
        </FieldGroup>

        <SectionHeader title="Reading" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="Odometer"
              value={odometerInput}
              onChangeText={setOdometerInput}
              placeholder={unitSystem === "imperial" ? "42500" : "68400"}
              numeric
              integer
              autoFocus={!isEditing}
              hint={odometerHint}
              error={showOdometerError ? odometerError : null}
              onBlur={() => setTouched((t) => ({ ...t, odometer: true }))}
              returnKeyType="next"
              onSubmitEditing={() => volumeRef.current?.focus()}
              inputRef={odometerRef}
            />
          </FieldRow>

          {goesBackwards && !isCorrection ? (
            <FieldRow divided>
              <Note tone="warning" icon={icon("exclamationmark.triangle", "alert-triangle")}>
                This is lower than your last reading. If you are fixing a typo that is
                expected — otherwise the distance between these two fill-ups is wrong.
              </Note>
              <View style={styles.checkboxWrap}>
                <Checkbox
                  checked={isCorrection}
                  label="This is a correction to an earlier reading"
                  onPress={() => setIsCorrection((v) => !v)}
                />
              </View>
            </FieldRow>
          ) : null}

          {goesBackwards && isCorrection ? (
            <FieldRow divided>
              <Note tone="info" icon={icon("info.circle", "info")}>
                Saved as a correction. Earlier records keep their own readings.
              </Note>
            </FieldRow>
          ) : null}

          <FieldRow divided>
            <Field
              label="Volume"
              value={volumeInput}
              onChangeText={(v) => {
                setVolumeInput(v);
                setTotalOverrideConfirmed(false);
              }}
              placeholder={unitSystem === "imperial" ? "12.5" : "47.3"}
              numeric
              hint={
                volumeError !== null
                  ? undefined
                  : overTankCapacity
                    ? `More than the ${formatNumber(tankCapacity ?? 0, 1)} ${volLabel} tank`
                    : `Fuel added, in ${volLabel}`
              }
              error={showVolumeError ? volumeError : null}
              onBlur={() => setTouched((t) => ({ ...t, volume: true }))}
              returnKeyType="next"
              onSubmitEditing={() => priceRef.current?.focus()}
              inputRef={volumeRef}
            />
          </FieldRow>

          {overTankCapacity ? (
            <FieldRow divided>
              <Note tone="warning" icon={icon("exclamationmark.triangle", "alert-triangle")}>
                {`That is more than the ${formatNumber(tankCapacity ?? 0, 1)} ${volLabel} tank of ${activeVehicle.name}. Check the volume \u2014 a number this large will distort the fuel economy of the tanks after it.`}
              </Note>
            </FieldRow>
          ) : null}

          <FieldRow divided>
            <Field
              label="Price per unit"
              suffix={moneyLabel(code)}
              value={priceInput}
              onChangeText={(v) => {
                setPriceInput(v);
                setTotalOverrideConfirmed(false);
              }}
              placeholder={unitSystem === "imperial" ? "3.49" : "1.52"}
              numeric
              hint={priceError !== null ? undefined : prLabel}
              error={showPriceError ? priceError : null}
              onBlur={() => setTouched((t) => ({ ...t, price: true }))}
              returnKeyType="next"
              onSubmitEditing={() => totalRef.current?.focus()}
              inputRef={priceRef}
            />
          </FieldRow>

          <FieldRow divided>
            <Field
              label="Total"
              suffix={moneyLabel(code)}
              value={totalInput}
              onChangeText={(v) => {
                setTotalInput(v);
                // Editing the total itself is a new disagreement until the
                // user acknowledges this number, not the previous one.
                setTotalOverrideConfirmed(false);
              }}
              onBlur={() => setTouched((t) => ({ ...t, total: true }))}
              placeholder={
                calculatedTotal === null
                  ? "Auto-calculated"
                  : formatNumber(calculatedTotal, 2)
              }
              numeric
              hint={totalHint}
              error={showTotalError ? totalError : null}
              returnKeyType="next"
              onSubmitEditing={() => stationRef.current?.focus()}
              inputRef={totalRef}
            />
            <View style={styles.totalActions}>
              {totalMismatch ? (
                <>
                  <InlineAction
                    label={`Use ${format(calculatedTotal)}`}
                    onPress={() => {
                      setTotalInput(formatNumber(calculatedTotal ?? 0, 2));
                      setTotalOverrideConfirmed(false);
                    }}
                  />
                  <InlineAction
                    label={`Keep ${format(enteredTotal)}`}
                    tone="bad"
                    onPress={() => {
                      Haptics.selectionAsync();
                      setTotalOverrideConfirmed(true);
                    }}
                  />
                </>
              ) : null}
              {!totalMismatch && hasOverride && calculatedTotal !== null ? (
                <InlineAction
                  label={`Use ${format(calculatedTotal)}`}
                  onPress={() => {
                    setTotalInput(formatNumber(calculatedTotal, 2));
                    setTotalOverrideConfirmed(false);
                  }}
                />
              ) : null}
              {totalInput !== "" && !totalMismatch ? (
                <InlineAction
                  label="Back to calculated"
                  onPress={() => {
                    setTotalInput("");
                    setTotalOverrideConfirmed(false);
                  }}
                />
              ) : null}
            </View>
          </FieldRow>
        </FieldGroup>

        <SectionHeader title="Result" />
        <EconomyPreview
          efficiency={preview.efficiency}
          distance={preview.distance}
          consumed={preview.consumed}
          average={history.averageBefore}
          unitSystem={unitSystem}
          higher={higher}
          isPartial={isPartial}
          waitingFor={preview.waitingFor}
        />

        <SectionHeader title="Where" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="Station"
              value={stationInput}
              onChangeText={setStationInput}
              placeholder="Shell, Costco, BP…"
              hint={stationHint}
              returnKeyType="done"
              inputRef={stationRef}
            />
            {stations.length === 0 ? null : (
              <View style={styles.chipWrap}>
                {stations.map((s) => (
                  <Chip
                    key={s.station}
                    label={s.station}
                    selected={stationInput.trim() === s.station}
                    onPress={() => chooseStation(s.station)}
                  />
                ))}
              </View>
            )}
          </FieldRow>
        </FieldGroup>

        <SectionHeader title="What" />
        <FieldGroup>
          <FieldRow>
            <FieldLabel>Fuel grade</FieldLabel>
            <View style={styles.segmentWrap}>
              <Segmented
                options={gradeChoices(activeVehicle.fuelType)}
                value={grade}
                onChange={(v) => {
                  Haptics.selectionAsync();
                  setGrade(v);
                }}
                accessibilityLabel="Fuel grade"
              />
            </View>
            <Txt variant="caption" color="textTertiary" style={styles.explainer}>
              {grade === "any"
                ? "Not recorded. Grade is what makes price-per-grade and grade-mix analysis possible."
                : `${GRADE_LABEL[grade]} — recorded against this fill-up.`}
            </Txt>
          </FieldRow>
          <FieldRow divided>
            <FieldLabel>Fill type</FieldLabel>
            <View style={styles.segmentWrap}>
              <Segmented
                options={[
                  { key: "full", label: "Full tank" },
                  { key: "partial", label: "Partial" },
                ]}
                value={isPartial ? "partial" : "full"}
                onChange={(v) => {
                  Haptics.selectionAsync();
                  setIsPartial(v === "partial");
                }}
                accessibilityLabel="Fill type"
              />
            </View>
            <Txt variant="caption" color="textTertiary" style={styles.explainer}>
              {isPartial
                ? "Use this when you topped up without emptying the tank. The fuel is carried into your next full tank, so it records no economy of its own."
                : "Use this when you filled the tank to the top. A full tank ends a measurement interval — this is what produces an economy reading."}
            </Txt>
          </FieldRow>
        </FieldGroup>

        {activeTrips.length === 0 ? null : (
          <>
            <SectionHeader title="Trip" />
            <FieldGroup>
              <FieldRow>
                <View style={styles.chipWrap}>
                  <Chip
                    label="No trip"
                    selected={tripId === null}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setTripId(null);
                    }}
                  />
                  {activeTrips.map((t) => (
                    <Chip
                      key={t.id}
                      label={t.name}
                      glyph={icon("map", "map")}
                      selected={tripId === t.id}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setTripId(t.id);
                      }}
                    />
                  ))}
                </View>
              </FieldRow>
            </FieldGroup>
          </>
        )}

        <SectionHeader title="Notes" />
        <FieldGroup>
          <FieldRow>
            <Field
              label="Notes"
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything worth remembering…"
              multiline
            />
          </FieldRow>
        </FieldGroup>

        <Txt variant="caption" color="textTertiary" center style={styles.footerNote}>
          {isEditing
            ? "The original date is kept unless you change it above."
            : "Every field can be corrected later — tap a fill-up in History to edit it."}
        </Txt>
      </KeyboardAwareScrollViewCompat>

      {showCalendar ? (
        <CalendarSheet
          value={dateISO}
          onSelect={(iso) => {
            setDateISO(iso);
            setShowCalendar(false);
          }}
          onClose={() => setShowCalendar(false)}
        />
      ) : null}

      {personalBest === null ? null : (
        <PersonalBestSheet
          value={personalBest.value}
          previous={personalBest.previous}
          unit={effLabel}
          onDone={() => {
            settledRef.current = true;
            setSettled(true);
            setPersonalBest(null);
            dismiss();
          }}
        />
      )}
    </View>
  );
}

export default function LogScreen() {
  const theme = useTheme();
  const dismiss = useDismiss();
  const icon = useIconName();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { getById, loading } = useFuel();
  const { activeVehicleId, loading: settingsLoading } = useSettings();

  const record = useMemo(() => {
    if (typeof id !== "string" || id === "") return null;
    const found = getById(id) ?? null;
    // A fill-up belonging to another vehicle previews and validates against
    // the active vehicle's chain, so it is not this form's to edit.
    if (found !== null && found.vehicleId !== activeVehicleId) return null;
    return found;
  }, [id, getById, activeVehicleId]);

  const missing = id !== undefined && record === null;

  return (
    <>
      {/* Set from inside this file: app/_layout.tsx belongs to another agent.
          A form sheet with its own Cancel/Save bar, not a full-screen modal
          with a Back button the user has to find. */}
      <Stack.Screen
        options={{
          presentation: theme.isIOS ? "formSheet" : "modal",
          headerShown: false,
          animation: theme.isIOS ? "default" : "slide_from_bottom",
        }}
      />
      {loading || settingsLoading ? (
        <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : missing ? (
        <View style={[styles.centered, { backgroundColor: theme.colors.background }]}>
          <EmptyState
            icon={icon("exclamationmark.circle", "alert-circle")}
            title="Fill-up not found"
            message="It may have been deleted, or belong to a different vehicle."
            action={<Button label="Close" onPress={() => dismiss()} fullWidth={false} />}
          />
        </View>
      ) : (
        <LogForm key={record?.id ?? "new-fill-up"} record={record} />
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
  inlineAction: { paddingHorizontal: 4, paddingVertical: 6 },
  note: { flexDirection: "row", gap: 8, borderWidth: 1, padding: 12, alignItems: "flex-start" },
  noteText: { flex: 1 },
  checkboxWrap: { marginTop: 2 },
  checkbox: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxLabel: { flex: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    maxWidth: "100%",
  },
  sheetBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  barButton: { minWidth: 60, minHeight: 44, justifyContent: "center" },
  barTitle: { flex: 1, alignItems: "center" },
  sheetWrap: { flex: 1, justifyContent: "flex-end", padding: 12 },
  sheet: { padding: 16, gap: 12 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sheetNav: { width: 44, alignItems: "center" },
  navButton: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  weekRow: { flexDirection: "row" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  gridCell: { width: "14.2857%", alignItems: "center", justifyContent: "center" },
  day: { width: 42, alignItems: "center", justifyContent: "center" },
  sheetActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  sheetActionButton: { minWidth: 96 },
  previewCard: { gap: 6 },
  previewHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  previewOverline: { flex: 1 },
  previewValueRow: { flexDirection: "row", alignItems: "baseline" },
  previewUnit: { marginLeft: 6, marginBottom: 4 },
  comparisonRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  comparisonText: { flex: 1 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  dateText: { flex: 1, gap: 2 },
  totalActions: { flexDirection: "row", flexWrap: "wrap", gap: 16, marginTop: 2 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  segmentWrap: { marginTop: 2 },
  explainer: { marginTop: 2 },
  footerNote: { marginTop: 8 },
  personalBest: { gap: 8, alignItems: "center", padding: 24, width: "100%", maxWidth: 360 },
  personalBestButton: { marginTop: 8 },
});
