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
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Segmented } from "@/components/charts";
import {
  Checkbox,
  Chip,
  Decorative,
  Field,
  FieldGroup,
  FieldLabel,
  FieldRow,
  InlineAction,
  Note,
  SheetBar,
  useIconName,
} from "@/components/form";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { useScreenInsets } from "@/components/layout";
import {
  Button,
  Card,
  EmptyState,
  Icon,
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
import { isMissingRouteId } from "@/utils/routeParams";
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
import {
  fillUpTotalSeedValue,
  gradeOptionsForVehicle,
  personalBestJudgement,
  previewBestAndUsual,
  previewCaptionKind,
  resolveStoredFillUpNumbers,
  seededGrade,
  soleGradeForStation,
  splitChainAtPosition,
  storedMoneyValue,
  type GradeChoice,
} from "@/utils/formRules";
import { hasPrice } from "@/utils/pricedEntries";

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

/** The uppercase section-label treatment, which lives outside theme.type. */
function Overline({ children, style }: { children: React.ReactNode; style?: object }) {
  const theme = useTheme();
  return (
    <Txt variant="caption" color="textTertiary" style={[theme.overline, style]}>
      {children}
    </Txt>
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
  hasFullTankPredecessor,
  unitSystem,
  higher,
  isPartial,
  waitingFor,
}: {
  efficiency: number | null;
  distance: number;
  consumed: number;
  average: number | null;
  /** Whether a full tank precedes this one — the baseline it was measured from. */
  hasFullTankPredecessor: boolean;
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
  // No trusted average yet is not the same as no predecessor: the second
  // and third tanks have a figure measured from a real baseline, so only a
  // tank with no full tank behind it is the first on record.
  const captionKind = previewCaptionKind({ average, hasFullTankPredecessor });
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
          {captionKind === "first-tank"
            ? "Your first full tank on record — this sets the baseline."
            : "Your usual is not established yet."}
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
      // The total gets the same treatment as the other seeded fields:
      // seeded at two decimals, so compared against its two-decimal seed,
      // not the raw stored total an imported record may carry more of.
      totalCost: fillUpTotalSeedValue(editing.fillUp.totalCost),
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
    seededGrade(record !== null, activeVehicle?.fuelType, record?.fuelGrade),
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
  // Set when the user picks a grade by hand in this session: a station
  // resolved from typing may then no longer override that choice.
  const gradeChosenByHandRef = useRef(false);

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
    // Position in the chain, not date alone: the later of two same-day
    // fill-ups is AFTER the earlier one, so comparing by day put it in the
    // "before" pool and blocked an edit to the earlier record with a
    // reading it never exceeded. The entered odometer places the target
    // within its day; an edit whose odometer field is momentarily blank
    // keeps its recorded place (compared as day strings inside
    // splitChainAtPosition, so a stored UTC-midnight date cannot land on
    // the wrong side of the day cut).
    const editingOdo = editing === null ? null : editing.odometer;
    const positionOdometer = odometer !== null ? odometer : editingOdo;
    const { before } = splitChainAtPosition(others, dateISO, positionOdometer);
    // A fill-up dated before every record has no measured baseline behind
    // it, so the pool is the predecessors only — the future records are not
    // a stand-in for one, and pooling them ended at the last future tank.
    const pool = before;

    let lastFullOdo: number | null = null;
    let pendingPartials = 0;

    // Odometer bookkeeping only. The usual comes from previewBestAndUsual,
    // which skips flagged intervals: counting a missed fill-up here lifted
    // the usual and made its figure the personal best.
    for (const entry of pool) {
      if (entry.isFullTank) {
        lastFullOdo = entry.odometer;
        pendingPartials = 0;
      } else {
        pendingPartials += entry.volume;
      }
    }

    const { averageBefore } = previewBestAndUsual(pool, higher, unitSystem);
    // No best-overall is computed here: the save judges its personal best
    // against the chain re-derived with the entered values in place (see
    // personalBestJudgement), because the next tank's reading starts at
    // this record and the numbers in `others` are about to change.

    // The reading this one follows is the last one preceding it in the
    // chain — not the newest reading in the log, or backfilling three
    // months of history would demand a "correction" for every entry.
    const previousEntry = before.length > 0 ? before[before.length - 1] : null;
    return {
      lastFullOdo,
      pendingPartials,
      averageBefore,
      hasFullTankPredecessor: lastFullOdo !== null,
      lastOdo: previousEntry !== null ? previousEntry.odometer : null,
      lastDate: previousEntry !== null ? dateKey(previousEntry.fillUp.date) : null,
    };
  }, [chain, record, dateISO, higher, unitSystem, odometer, editing]);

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
    // A partial fill has no economy reading of its own; EconomyPreview gives
    // it its own card before it ever reads `waitingFor`, so there is no
    // waiting copy for this branch to name.
    if (isPartial) {
      return { efficiency: null, distance: 0, consumed: 0, waitingFor: null };
    }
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
    // A station whose fill-ups all lack a price reports an average of 0 —
    // the empty average's stand-in, not a price anyone paid — so saying
    // "$0.00 on average" would present no price as a free tank.
    if (stationSummary !== null && hasPrice(stationSummary)) {
      return `You have paid ${formatUnit(stationSummary.avgPricePerUnit)} ${prLabel} on average over ${formatNumber(stationSummary.count)} ${stationSummary.count === 1 ? "fill-up" : "fill-ups"}.`;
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
        grade !== seededGrade(false, activeVehicle?.fuelType, undefined) ||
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
      !sameNumber(totalInput, seed?.totalCost) ||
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
    // Checked and set synchronously, before anything else: a second tap
    // landing before the dismiss animation unmounts the screen would
    // otherwise mint a second, distinct record. A failed save hands the
    // form back by clearing the ref on its way out.
    if (settledRef.current) return;
    settledRef.current = true;
    setAttempted(true);
    if (!canSave || odometer === null || volume === null || price === null || effectiveTotal === null) {
      settledRef.current = false;
      focusFirstProblem();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (activeVehicle === null) {
      settledRef.current = false;
      return;
    }

    // An untouched total still holds its two-decimal seed, so store the
    // exact amount the record carried, not the rounded display — saving
    // an unrelated change must not rewrite 41.237 to 41.24.
    //
    // Resolved in plain statements, not inline in the object below: an
    // optional chain and a `??` nested inside another `??` is a shape the
    // React Compiler refuses outright ("Unexpected terminal kind `logical`
    // for logical test block"), and that refusal fails the native bundle
    // while typecheck, lint and the unit tests all stay green.
    const storedTotal = record === null ? undefined : record.totalCost;
    const seededTotal = seed === null ? null : seed.totalCost;
    const keptTotal = storedMoneyValue(storedTotal, enteredTotal, seededTotal, effectiveTotal);
    const totalToStore = keptTotal === undefined ? effectiveTotal : keptTotal;

    // The odometer, volume and price get the total's treatment, in their
    // own unit system: a field still holding its seed is written back as
    // stored (converted once, from the stored value, if another field's
    // edit retags the record), and only a touched field stores what was
    // typed. Resolved in plain statements for the React Compiler, above.
    const storedNumbers =
      record === null
        ? null
        : {
            odometer: record.odometer,
            volume: record.volume,
            pricePerUnit: record.pricePerUnit,
            unitSystem: record.unitSystem,
          };
    const seedNumbers =
      seed === null
        ? null
        : {
            odometer: seed.odometer,
            volume: seed.volume,
            pricePerUnit: seed.pricePerUnit,
          };
    const resolvedNumbers = resolveStoredFillUpNumbers({
      stored: storedNumbers,
      seed: seedNumbers,
      entered: { odometer, volume, pricePerUnit: price },
      displayUnitSystem: unitSystem,
    });

    const payload = {
      date: dateISO,
      odometer: resolvedNumbers.odometer,
      volume: resolvedNumbers.volume,
      pricePerUnit: resolvedNumbers.pricePerUnit,
      totalCost: totalToStore,
      notes: notes.trim(),
      tripId: tripId ?? undefined,
      station: stationInput.trim() === "" ? undefined : stationInput.trim(),
      isPartial,
      fuelGrade: grade === "any" ? undefined : grade,
    };

    // Judged against the chain re-derived with these entered values in
    // place, not the readings derived before the save: the next full
    // tank's interval starts at this record, so its figure in the current
    // chain is one this save is about to change — possibly past this
    // record's own. The candidate carries the resolved numbers exactly as
    // they will be stored.
    const candidateId = record === null ? "__candidate__" : record.id;
    const otherFillUps = chain
      .filter((d) => record === null || d.fillUp.id !== record.id)
      .map((d) => d.fillUp);
    const judgement = personalBestJudgement({
      others: otherFillUps,
      candidate: {
        id: candidateId,
        vehicleId: activeVehicle.id,
        unitSystem: resolvedNumbers.unitSystem,
        date: payload.date,
        odometer: payload.odometer,
        volume: payload.volume,
        pricePerUnit: payload.pricePerUnit,
        totalCost: payload.totalCost,
        notes: payload.notes,
        tripId: payload.tripId,
        station: payload.station,
        isPartial: payload.isPartial,
        fuelGrade: payload.fuelGrade,
      },
      higher,
      unitSystem,
    });
    const beatPreviousBest = judgement.isPersonalBest;

    // The record's one unit tag follows the numbers resolved above: still
    // the stored system when nothing was touched, the display system once
    // any field was edited in it.
    if (record !== null) {
      updateFillUp(record.id, { ...payload, unitSystem: resolvedNumbers.unitSystem });
    } else {
      addFillUp(payload);
    }

    setSettled(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    if (beatPreviousBest && judgement.candidateEfficiency !== null) {
      setPersonalBest({
        value: judgement.candidateEfficiency,
        previous: judgement.previousBest,
      });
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

  /**
   * Typing a known station's name applies its sole grade the way tapping
   * its chip does — on blur or submit, not on every keystroke, so a name
   * still being typed cannot flip the grade under the user's hands. A
   * grade already chosen by hand in this session is never overridden.
   */
  function applyTypedStationGrade() {
    if (gradeChosenByHandRef.current) return;
    const typedGrade = soleGradeForStation(
      chain.map((entry) => entry.fillUp),
      stationInput,
    );
    if (typedGrade !== null) setGrade(typedGrade);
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

  // The fill-up's current trip, which may have ended or been deleted since
  // it was linked. It is still saved back on a save, so it has to stay
  // visible — marked as ended, or as no longer existing — or there is no
  // way to see or unlink a link the form is about to write again.
  const linkedTrip = useMemo(() => {
    if (tripId === null) return null;
    return trips.find((t) => t.id === tripId) ?? null;
  }, [trips, tripId]);
  const linkedTripEnded = linkedTrip !== null && Boolean(linkedTrip.endedAt);
  const linkedTripMissing = tripId !== null && linkedTrip === null;
  const showTripSection = activeTrips.length > 0 || tripId !== null;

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
              placeholder={unitSystem === "imperial" ? formatNumber(42500) : formatNumber(68400)}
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
              placeholder={unitSystem === "imperial" ? formatNumber(12.5, 1) : formatNumber(47.3, 1)}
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
              placeholder={unitSystem === "imperial" ? formatNumber(3.49, 2) : formatNumber(1.52, 2)}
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
          hasFullTankPredecessor={history.hasFullTankPredecessor}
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
              onBlur={applyTypedStationGrade}
              onSubmitEditing={applyTypedStationGrade}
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
                options={gradeOptionsForVehicle(activeVehicle.fuelType, grade)}
                value={grade}
                onChange={(v) => {
                  Haptics.selectionAsync();
                  gradeChosenByHandRef.current = true;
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

        {showTripSection ? (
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
                  {linkedTrip !== null && linkedTripEnded ? (
                    <Chip
                      label={`${linkedTrip.name} (ended)`}
                      glyph={icon("map", "map")}
                      selected={tripId === linkedTrip.id}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setTripId(linkedTrip.id);
                      }}
                    />
                  ) : null}
                  {linkedTripMissing ? (
                    <Chip
                      label="Linked trip no longer exists"
                      glyph={icon("map", "map")}
                      selected
                      onPress={() => {
                        Haptics.selectionAsync();
                        setTripId(null);
                      }}
                    />
                  ) : null}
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
                {linkedTripEnded ? (
                  <Txt variant="caption" color="textTertiary" style={styles.explainer}>
                    This fill-up belongs to an ended trip. Tap “No trip” to unlink it.
                  </Txt>
                ) : null}
                {linkedTripMissing ? (
                  <Txt variant="caption" color="textTertiary" style={styles.explainer}>
                    This fill-up was linked to a trip that no longer exists. Tap “No
                    trip” to unlink it.
                  </Txt>
                ) : null}
              </FieldRow>
            </FieldGroup>
          </>
        ) : null}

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
    // the active vehicle's chain, so it is not this form's to edit. Only
    // when there IS an active vehicle: with none, rejecting here reported
    // "Fill-up not found" instead of the form's "No vehicle selected" state.
    if (
      found !== null &&
      activeVehicleId !== null &&
      found.vehicleId !== activeVehicleId
    )
      return null;
    return found;
  }, [id, getById, activeVehicleId]);

  const missing = isMissingRouteId(id, record);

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
  checkboxWrap: { marginTop: 2 },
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
