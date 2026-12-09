import * as Haptics from "expo-haptics";
import { useLocalSearchParams } from "expo-router";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInput as TextInputType,
} from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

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
import { useSettings, type MaintenanceRecord, type MaintenanceReminder } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useTheme, type Theme } from "@/theme";
import { todayIso } from "@/utils/analytics";
import { moneyLabel } from "@/utils/currency";
import { formatNumber, parseLocalizedNumber } from "@/utils/localeNumber";
import { getMaintenanceStatus } from "@/utils/maintenance";
import {
  convertDistance,
  distanceLabel,
  distanceFullLabel,
  type UnitSystem,
} from "@/utils/units";
import { confirmDestructive } from "@/utils/confirm";
import { intervalMonthsError, maintenanceDateError } from "@/utils/formRules";
import { useDismiss } from "@/hooks/useDismiss";
import { formatPlain } from "@/utils/intl";

/**
 * Maintenance: upcoming reminders AND a real service history.
 *
 * This used to be a to-do list. Marking a reminder done overwrote
 * `lastServiceOdometer` and destroyed the only evidence that the work ever
 * happened — no date, no cost, no vendor, and no way to see what the car had
 * done to it. Logging a service here writes a `MaintenanceRecord` and resets
 * the reminder's interval in the same step, so the promise and the history stay
 * in step with each other.
 *
 * Intervals can be distance, calendar, or both. A coolant flush every two
 * years and an oil change every 5,000 miles are different kinds of promise,
 * and only a distance interval could be expressed before.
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
          style={[styles.groupBody, { backgroundColor: groupSurface(theme) }]}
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

function Field({
  label,
  value,
  onChange,
  placeholder,
  error,
  hint,
  optional,
  autoFocus,
  inputRef,
  nextRef,
  keyboardType = "default",
  multiline,
  onBlur,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  error?: string | null;
  hint?: string;
  optional?: boolean;
  autoFocus?: boolean;
  /** Bound to this input so the PREVIOUS field's "next" key can focus it. */
  inputRef?: React.RefObject<TextInputType | null>;
  nextRef?: React.RefObject<TextInputType | null>;
  keyboardType?: "default" | "numeric" | "decimal-pad";
  multiline?: boolean;
  onBlur?: () => void;
  /** A currency symbol, shown in the label so a bare amount is not ambiguous. */
  suffix?: string;
}) {
  const theme = useTheme();
  const hasSuffix = typeof suffix === "string" && suffix !== "";
  // The visible label carries the suffix, so the spoken one must too —
  // otherwise VoiceOver reads "COST" and never says which currency.
  const spokenLabel = [
    label,
    ...(hasSuffix ? [suffix] : []),
    ...(optional ? [] : ["required"]),
  ].join(", ");
  return (
    <View style={styles.field}>
      <Txt variant="footnote" color="textSecondary">
        {label.toUpperCase()}
        {hasSuffix ? ` (${suffix})` : ""}
        {optional ? " — OPTIONAL" : ""}
      </Txt>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.placeholder}
        keyboardType={keyboardType}
        autoFocus={autoFocus}
        multiline={multiline === true}
        textAlignVertical={multiline === true ? "top" : "center"}
        returnKeyType={nextRef ? "next" : "done"}
        onSubmitEditing={() => nextRef?.current?.focus()}
        accessibilityLabel={spokenLabel}
        accessibilityHint={hint}
        style={[
          styles.input,
          multiline === true ? styles.inputMultiline : null,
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
      {error !== undefined && error !== null ? (
        <View style={styles.inlineError} accessibilityLiveRegion="polite">
          <Glyph
            name={sym("exclamationmark.circle.fill", "alert-circle")}
            size={14}
            color={theme.colors.bad}
          />
          <Txt variant="caption" color="bad" style={styles.flex}>
            {error}
          </Txt>
        </View>
      ) : hint ? (
        <Txt variant="caption" color="textTertiary">
          {hint}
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
  selected,
}: {
  title: string;
  subtitle?: string;
  icon: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  first?: boolean;
  selected?: boolean;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic={destructive ? "medium" : "light"}
      disabled={disabled}
      accessibilityRole={selected === true ? "radio" : "button"}
      accessibilityState={{
        disabled: disabled === true,
        selected,
        checked: selected,
      }}
      accessibilityLabel={title}
      accessibilityHint={subtitle}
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
      <Glyph
        name={icon}
        color={destructive ? theme.colors.bad : theme.colors.info}
      />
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
      {selected === true ? (
        <Glyph name={sym("checkmark", "check")} size={18} color={theme.colors.primary} />
      ) : null}
    </Touchable>
  );
}

// ─── due-date maths ─────────────────────────────────────────────────────────

type Tone = "bad" | "warning" | "good" | "neutral";

interface DueCopy {
  label: string;
  tone: Tone;
  /** Ties a colour to words, so nothing is signalled by colour alone. */
  word: string;
}

/**
 * `Date#toLocaleDateString(locales, options)` builds a fresh
 * `Intl.DateTimeFormat` on every call and discards it: 0.027 ms per date,
 * against 0.0005 ms through an instance that was built once. At one date per
 * history row that made formatting 96% of the row's render cost, and this
 * function is called twice per row once the swipe action exists.
 *
 * The formatter is hoisted to module scope, the way `utils/currency.ts`
 * already does it. `undefined` resolves to the device locale, which is
 * resolved once here rather than per call — the same locale for the life of
 * the app, since nothing here can change it at runtime. Output is identical
 * for every valid date.
 */
const HISTORY_DATE = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return HISTORY_DATE.format(d);
}

/**
 * A recorded cost, or nothing at all when the service was logged without one.
 * The distinction matters: the shared formatter answers "—" for a missing
 * value, which in a history row would claim we do not know the cost when what
 * actually happened is that none was entered. The formatter is passed in
 * rather than imported so the row stays bound to the user's currency.
 */
function costLabel(
  value: number | undefined,
  format: (n: number | null | undefined) => string,
): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  return format(value);
}

/**
 * The trailing "· <amount> total" clause for the history summary, or "" when
 * there is no honest total to print.
 *
 * Summing `r.cost ?? 0` treats a service logged without a cost as a service
 * that cost nothing, so a car whose services were all logged without a price
 * would claim "$0.00 total" — a factual claim about money that is false. When
 * only some records carry a cost the sum is real but partial, so it says which
 * records it covers rather than under-reporting silently.
 */
function totalClause(
  records: MaintenanceRecord[],
  formatCompact: (n: number | null | undefined) => string,
): string {
  const priced = records.filter(
    (r) => r.cost !== undefined && Number.isFinite(r.cost),
  );
  if (priced.length === 0) return "";
  const sum = priced.reduce((acc, r) => acc + (r.cost ?? 0), 0);
  if (priced.length === records.length) {
    return ` · ${formatCompact(sum)} total`;
  }
  return ` · ${formatCompact(sum)} total for the ${priced.length} of ${
    records.length
  } with a cost`;
}

/**
 * One line describing when a service is next due. Whichever of distance and
 * calendar comes first wins, because that is the one that will actually catch
 * the user out.
 *
 * Both triggers are read off the one shared result, `evaluateReminders`:
 * the distance fields and the calendar fields (`nextDueDate`,
 * `daysUntilDue`, already counted in whole local calendar days there).
 * This screen only words them — it no longer computes a second calendar
 * due date of its own that the dashboard could disagree with.
 */
function dueCopy(
  reminder: MaintenanceReminder,
  currentOdometer: number | null,
  unitSystem: UnitSystem,
  now: number,
): DueCopy {
  const distLabel = distanceLabel(reminder.unitSystem);

  const service = getMaintenanceStatus(reminder, currentOdometer, unitSystem, now);
  const distanceLine: DueCopy | null =
    service.remaining === null
      ? null
      : service.remaining <= 0
        ? {
            label: `${formatPlain(Math.round(Math.abs(service.remaining)))} ${distLabel} overdue`,
            tone: "bad",
            word: "Overdue",
          }
        : service.status === "due_soon" && service.dueBy === "distance"
          ? {
              label: `${formatPlain(Math.round(service.remaining))} ${distLabel} remaining`,
              tone: "warning",
              word: "Due soon",
            }
          : {
              label: `${formatPlain(Math.round(service.remaining))} ${distLabel} remaining`,
              tone: "good",
              word: "OK",
            };

  let calendarLine: DueCopy | null = null;
  if (service.nextDueDate !== null && service.daysUntilDue !== null) {
    const days = service.daysUntilDue;
    calendarLine =
      days < 0
        ? {
            label: `${formatPlain(Math.abs(days))} ${Math.abs(days) === 1 ? "day" : "days"} past due by date`,
            tone: "bad",
            word: "Overdue",
          }
        : days <= 14
          ? {
              // "Due now", not "Overdue": the label says the service is
              // still in the future, and the word has to agree with it.
              label:
                days === 0
                  ? "Due today"
                  : `Due in ${formatPlain(days)} ${days === 1 ? "day" : "days"}`,
              tone: "warning",
              word: "Due now",
            }
          : days <= 30
            ? {
                label: `Due in ${formatPlain(days)} days`,
                tone: "warning",
                word: "Due soon",
              }
            : {
                label: `Due ${formatDate(service.nextDueDate)}`,
                tone: "good",
                word: "OK",
              };
  }

  // Whichever is more urgent wins. An unknown distance reading is not a reason
  // to hide a calendar deadline that is already in the past.
  if (calendarLine === null) {
    return distanceLine ?? { label: "Not enough data yet", tone: "neutral", word: "No data" };
  }
  if (distanceLine === null) return calendarLine;
  const severity: Record<Tone, number> = {
    bad: 0,
    warning: 1,
    good: 2,
    neutral: 3,
  };
  return severity[calendarLine.tone] <= severity[distanceLine.tone]
    ? calendarLine
    : distanceLine;
}

function toneColor(theme: Theme, tone: Tone): string {
  if (tone === "bad") return theme.colors.bad;
  if (tone === "warning") return theme.colors.warning;
  if (tone === "good") return theme.colors.good;
  return theme.colors.textTertiary;
}

// ─── validation ─────────────────────────────────────────────────────────────

/*
 * These are pure functions of the form's strings, with no reference to a
 * `submitted`/`touched` flag, because the save handlers need them too.
 *
 * Gating a memo on `submitted || touched` is right for DISPLAY — nothing
 * should be shouted at someone before they have finished typing — and wrong
 * for a guard. A handler runs before the state update it triggers has
 * re-rendered, so on the first press it read the memo from a render where
 * `show` was false and every field was `undefined`: the guard passed on an
 * empty form, and the errors that appeared afterwards were never seen.
 */

function numericError(raw: string): string | null {
  if (raw.trim() === "") return "Required";
  // The locale's own parser, not Number(). A user typing "1.234,5" in a
  // comma-decimal locale got NaN from Number() and was told to type numbers
  // only, for a perfectly good number.
  const value = parseLocalizedNumber(raw);
  if (value === null) return "Numbers only";
  if (value < 0) return "Cannot be negative";
  return null;
}

function dateError(raw: string): string | null {
  // A NaN check admits 2026-02-30: Date rolls it over to 2 March instead of
  // failing, so the day has to be checked against the month's real length.
  return maintenanceDateError(raw);
}

interface ReminderErrors {
  name?: string;
  distance?: string;
  months?: string;
  odometer?: string;
  date?: string;
}

interface ServiceErrors {
  name?: string;
  date?: string;
  odometer?: string;
  cost?: string;
}

const NO_REMINDER_ERRORS: ReminderErrors = {};
const NO_SERVICE_ERRORS: ServiceErrors = {};

function hasErrors(errors: ReminderErrors | ServiceErrors): boolean {
  return Object.keys(errors).length > 0;
}

function validateReminder(values: {
  name: string;
  intervalDistance: string;
  intervalMonths: string;
  lastOdometer: string;
  lastServiceDate: string;
}): ReminderErrors {
  const errors: ReminderErrors = {};
  if (values.name.trim() === "") errors.name = "Required";

  // The distance interval is not optional in the model — a reminder is
  // tracked against distance, with a calendar as a second trigger. It used to
  // be allowed to be left blank, and a default was silently written in its
  // place: a promise the user had explicitly declined to make, and one
  // `dueCopy` then acted on.
  if (values.intervalDistance.trim() === "") {
    errors.distance = "Required";
  } else {
    const distance = parseLocalizedNumber(values.intervalDistance);
    if (distance === null || distance <= 0) {
      errors.distance = "Must be above 0";
    }
  }

  const monthsError = intervalMonthsError(values.intervalMonths);
  if (monthsError !== null) errors.months = monthsError;

  // Optional: blank means "start from my most recent reading".
  if (values.lastOdometer.trim() !== "") {
    const odometer = numericError(values.lastOdometer);
    if (odometer !== null) errors.odometer = odometer;
  }

  const date = dateError(values.lastServiceDate);
  if (date !== null) errors.date = date;

  return errors;
}

/**
 * `requireName` is false when a reminder is targeted: the reminder supplies
 * the name of the work, so there is nothing for the user to type.
 */
function validateService(
  values: { name: string; date: string; odometer: string; cost: string },
  requireName: boolean,
): ServiceErrors {
  const errors: ServiceErrors = {};
  if (requireName && values.name.trim() === "") errors.name = "Required";

  const date = dateError(values.date);
  if (date !== null) errors.date = date;

  const odometer = numericError(values.odometer);
  if (odometer !== null) {
    errors.odometer = odometer;
  } else if ((parseLocalizedNumber(values.odometer.trim()) ?? 0) <= 0) {
    // A blank string would have become 0 rather than NaN, and a service at 0
    // would reset the reminder to look overdue before the car had moved.
    errors.odometer = "Must be above 0";
  }

  if (values.cost.trim() !== "") {
    const cost = parseLocalizedNumber(values.cost);
    if (cost === null || cost < 0) errors.cost = "Must be 0 or more";
  }

  return errors;
}

// ─── rows ───────────────────────────────────────────────────────────────────

const HistoryRow = memo(function HistoryRow({
  record,
  unitSystem,
  onDelete,
  swipeEnabled,
}: {
  record: MaintenanceRecord;
  unitSystem: UnitSystem;
  onDelete: () => void;
  swipeEnabled: boolean;
}) {
  const theme = useTheme();
  const { format } = useMoney();
  const cost = costLabel(record.cost, format);
  // The odometer is stored in the unit it was entered in, tagged on the record.
  // It is converted to the app's current unit on read, the same way the
  // fill-up chain does, so a service logged in miles never reads as kilometres
  // after a unit switch — and the spoken value matches the printed one.
  const odometer = convertDistance(record.odometer, record.unitSystem, unitSystem);
  const details = [
    `${formatPlain(Math.round(odometer))} ${distanceLabel(unitSystem)}`,
    cost,
    record.vendor,
  ].filter(Boolean);

  return (
    <ReanimatedSwipeable
      enabled={swipeEnabled}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={() => {
        if (!swipeEnabled) return null;
        return (
          <Touchable
            onPress={onDelete}
            scaleOnPress={false}
            haptic="medium"
            accessibilityRole="button"
            accessibilityLabel={`Delete the ${record.name} record from ${formatDate(record.date)}`}
            style={[
              styles.swipeAction,
              {
                backgroundColor: theme.colors.bad,
                minWidth: theme.platform.minTouch + 28,
              },
            ]}
          >
            <Glyph name={sym("trash", "trash-2")} color={theme.colors.onPrimary} />
            <Txt variant="micro" style={{ color: theme.colors.onPrimary }}>
              DELETE
            </Txt>
          </Touchable>
        );
      }}
    >
      <View
        style={[
          styles.historyRow,
          {
            minHeight: theme.platform.minTouch,
            backgroundColor: groupSurface(theme),
          },
        ]}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${record.name}, ${formatDate(record.date)}, ${details.join(", ")}`}
      >
        <View style={styles.flex}>
          <Txt variant="body" numberOfLines={1}>
            {record.name}
          </Txt>
          <Txt variant="footnote" color="textSecondary">
            {details.join(" · ")}
          </Txt>
        </View>
        {cost ? (
          <Txt variant="callout" color="text">
            {cost}
          </Txt>
        ) : null}
      </View>
      {swipeEnabled ? null : (
        // Swipe is disabled on web, so a swipe-only delete left web users
        // with no way to remove a record at all.
        <View
          style={[
            styles.removeBar,
            {
              backgroundColor: groupSurface(theme),
              borderTopColor: theme.colors.separator,
              borderTopWidth: theme.platform.hairlineWidth,
            },
          ]}
        >
          <Touchable
            onPress={onDelete}
            scaleOnPress={false}
            haptic="medium"
            accessibilityRole="button"
            accessibilityLabel={`Delete the ${record.name} record from ${formatDate(record.date)}`}
            style={{ minHeight: theme.isAndroid ? 40 : 32 }}
          >
            <Txt variant="caption" color="bad">
              DELETE
            </Txt>
          </Touchable>
        </View>
      )}
    </ReanimatedSwipeable>
  );
});

const ReminderRow = memo(function ReminderRow({
  reminder,
  due,
  onLogService,
  onRemove,
  first,
}: {
  reminder: MaintenanceReminder;
  due: DueCopy;
  onLogService: () => void;
  onRemove: () => void;
  first: boolean;
}) {
  const theme = useTheme();
  const interval = [
    `every ${formatPlain(reminder.intervalDistance)} ${distanceLabel(reminder.unitSystem)}`,
    reminder.intervalMonths !== undefined
      ? `or every ${reminder.intervalMonths} ${reminder.intervalMonths === 1 ? "month" : "months"}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <View>
      <Touchable
        onPress={onLogService}
        scaleOnPress={false}
        haptic="light"
        accessibilityRole="button"
        accessibilityLabel={`${reminder.name}. ${due.word}. ${due.label}. ${interval}.`}
        accessibilityHint="Opens the form to log this service as done"
        style={[
          styles.actionRow,
          {
            minHeight: theme.platform.minTouch,
            backgroundColor: groupSurface(theme),
            borderTopWidth: first ? 0 : theme.platform.hairlineWidth,
            borderTopColor: theme.colors.separator,
          },
        ]}
      >
        <View
          style={[
            styles.statusPip,
            { backgroundColor: toneColor(theme, due.tone) },
          ]}
        />
        <View style={styles.actionText}>
          <Txt variant="body" numberOfLines={1}>
            {reminder.name}
          </Txt>
          <Txt variant="footnote" color="textSecondary">
            {due.label} · {interval}
          </Txt>
        </View>
        <Txt
          variant="micro"
          style={{ color: toneColor(theme, due.tone) }}
        >
          {due.word.toUpperCase()}
        </Txt>
      </Touchable>
      <View
        style={[
          styles.removeBar,
          {
            backgroundColor: groupSurface(theme),
            borderTopColor: theme.colors.separator,
            borderTopWidth: theme.platform.hairlineWidth,
          },
        ]}
      >
        <Touchable
          onPress={onRemove}
          scaleOnPress={false}
          haptic="none"
          accessibilityRole="button"
          accessibilityLabel={`Remove the ${reminder.name} reminder`}
          accessibilityHint="The service history is kept"
          style={{ minHeight: theme.isAndroid ? 40 : 32 }}
        >
          <Txt variant="caption" color="textTertiary">
            REMOVE REMINDER
          </Txt>
        </Touchable>
      </View>
    </View>
  );
});

// ─── screen ─────────────────────────────────────────────────────────────────

type Mode = "reminder" | "service";

const PRESETS = [
  "Oil Change",
  "Tire Rotation",
  "Air Filter",
  "Coolant Flush",
  "Brake Inspection",
  "Spark Plugs",
  "Transmission Service",
  "Battery Check",
  "Wiper Blades",
];

const DEFAULT_INTERVAL: Record<UnitSystem, number> = {
  imperial: 5000,
  metric: 8000,
};

export default function MaintenanceScreen() {
  const theme = useTheme();
  const { bottom: bottomPad } = useScreenInsets();
  const dismiss = useDismiss();
  const { formatCompact, code } = useMoney();
  const params = useLocalSearchParams<{ mode?: string; reminderId?: string }>();

  const {
    activeVehicleId,
    activeVehicle,
    unitSystem,
    maintenanceReminders,
    maintenanceRecords,
    addMaintenanceReminder,
    deleteMaintenanceReminder,
    completeMaintenance,
    addMaintenanceRecord,
    deleteMaintenanceRecord,
    loading: settingsLoading,
  } = useSettings();
  const { chain, loading: fuelLoading } = useFuel();

  const vehicleReminders = useMemo(
    () => maintenanceReminders.filter((r) => r.vehicleId === activeVehicleId),
    [maintenanceReminders, activeVehicleId],
  );
  const vehicleRecords = useMemo(
    () =>
      maintenanceRecords
        .filter((r) => r.vehicleId === activeVehicleId)
        .slice()
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [maintenanceRecords, activeVehicleId],
  );

  /** The most recent odometer reading we have for the active vehicle. */
  const latestOdometer = useMemo(() => {
    if (chain.length === 0) return null;
    const last = chain[chain.length - 1];
    return last.odometer;
  }, [chain]);

  const paramReminder = useMemo(() => {
    const id = params.reminderId;
    if (typeof id !== "string") return null;
    return vehicleReminders.find((r) => r.id === id) ?? null;
  }, [params.reminderId, vehicleReminders]);

  // Deep links straight into logging a specific service, e.g. from a reminder
  // card. Without params the screen opens on the reminder form, which is what
  // the "Add" button on the dashboard means.
  const [mode, setMode] = useState<Mode>(
    params.mode === "service" || paramReminder !== null ? "service" : "reminder",
  );
  const [targetId, setTargetId] = useState<string | null>(
    paramReminder?.id ?? null,
  );

  const targetReminder = useMemo(
    () => vehicleReminders.find((r) => r.id === targetId) ?? null,
    [vehicleReminders, targetId],
  );

  // "Due in N days" is relative to a clock. Reading the clock inside the
  // memo is an impure operation — the answer changes on every re-render, and
  // the React Compiler rejects it. The reference time is captured once per
  // mount, so the due-status text is stable while the screen is open.
  const [now] = useState(() => Date.now());

  const dueById = useMemo(() => {
    const map = new Map<string, DueCopy>();
    for (const r of vehicleReminders) {
      map.set(r.id, dueCopy(r, latestOdometer, unitSystem, now));
    }
    return map;
  }, [vehicleReminders, latestOdometer, unitSystem, now]);

  // ── reminder form state ──────────────────────────────────────────────────

  const [reminderName, setReminderName] = useState("");
  const [intervalDistance, setIntervalDistance] = useState(
    // formatNumber, not String(). String() always emits a period, and the
    // locale parser reads that period as a group separator in every
    // comma-decimal locale — so a default of 5000 was seeded as "5000" and
    // came back as 5000 in the right locale but 5.000 as 5 thousands in the
    // wrong one.
    formatNumber(DEFAULT_INTERVAL[unitSystem]),
  );
  const [intervalMonths, setIntervalMonths] = useState("");
  const [lastOdometer, setLastOdometer] = useState(
    latestOdometer !== null ? formatNumber(Math.round(latestOdometer)) : "",
  );
  const [lastServiceDate, setLastServiceDate] = useState(todayIso());
  const [reminderSubmitted, setReminderSubmitted] = useState(false);
  const [reminderTouched, setReminderTouched] = useState(false);

  // ── service form state ───────────────────────────────────────────────────

  const [serviceName, setServiceName] = useState(paramReminder?.name ?? "");
  const [serviceDate, setServiceDate] = useState(todayIso());
  const [serviceOdometer, setServiceOdometer] = useState(
    latestOdometer !== null ? formatNumber(Math.round(latestOdometer)) : "",
  );
  const [serviceCost, setServiceCost] = useState("");
  const [serviceVendor, setServiceVendor] = useState("");
  const [serviceNotes, setServiceNotes] = useState("");
  const [serviceSubmitted, setServiceSubmitted] = useState(false);
  const [serviceTouched, setServiceTouched] = useState(false);

  const nameRef = useRef<TextInputType>(null);
  const odometerRef = useRef<TextInputType>(null);
  const costRef = useRef<TextInputType>(null);
  const vendorRef = useRef<TextInputType>(null);

  const distLbl = distanceLabel(unitSystem);
  const distFull = distanceFullLabel(unitSystem);
  const swipeEnabled = !theme.isWeb;

  /** A reminder can be measured in the other unit system, and the service
   *  entry form follows the APP's unit. When they differ the conversion is
   *  stated rather than left for the user to discover in the history. */
  const reminderUnitDiffers =
    targetReminder !== null && targetReminder.unitSystem !== unitSystem;

  // ── validation ───────────────────────────────────────────────────────────

  // Display only. The handlers below call the validators directly.
  const reminderErrors = useMemo(() => {
    if (!(reminderSubmitted || reminderTouched)) return NO_REMINDER_ERRORS;
    return validateReminder({
      name: reminderName,
      intervalDistance,
      intervalMonths,
      lastOdometer,
      lastServiceDate,
    });
  }, [
    reminderSubmitted,
    reminderTouched,
    reminderName,
    intervalDistance,
    intervalMonths,
    lastOdometer,
    lastServiceDate,
  ]);

  const serviceErrors = useMemo(() => {
    if (!(serviceSubmitted || serviceTouched)) return NO_SERVICE_ERRORS;
    return validateService(
      {
        name: serviceName,
        date: serviceDate,
        odometer: serviceOdometer,
        cost: serviceCost,
      },
      targetReminder === null,
    );
  }, [
    serviceSubmitted,
    serviceTouched,
    serviceName,
    serviceDate,
    serviceOdometer,
    serviceCost,
    targetReminder,
  ]);

  // ── actions ──────────────────────────────────────────────────────────────

  const handleSaveReminder = () => {
    setReminderSubmitted(true);
    const errors = validateReminder({
      name: reminderName,
      intervalDistance,
      intervalMonths,
      lastOdometer,
      lastServiceDate,
    });
    if (hasErrors(errors) || activeVehicleId === null) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    const trimmedMonths = intervalMonths.trim();
    const trimmedOdo = lastOdometer.trim();
    const fallbackOdo =
      latestOdometer !== null ? Math.round(latestOdometer) : 0;

    addMaintenanceReminder({
      vehicleId: activeVehicleId,
      name: reminderName.trim(),
      intervalDistance: parseLocalizedNumber(intervalDistance) ?? 0,
      unitSystem,
      lastServiceOdometer:
        trimmedOdo === ""
          ? fallbackOdo
          : (parseLocalizedNumber(trimmedOdo) ?? fallbackOdo),
      lastServiceDate: lastServiceDate.trim(),
      ...(trimmedMonths === ""
        ? {}
        : { intervalMonths: parseLocalizedNumber(trimmedMonths) ?? 0 }),
    });

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    dismiss();
  };

  const handleSaveService = () => {
    setServiceSubmitted(true);
    const errors = validateService(
      {
        name: serviceName,
        date: serviceDate,
        odometer: serviceOdometer,
        cost: serviceCost,
      },
      targetReminder === null,
    );
    if (hasErrors(errors) || activeVehicleId === null) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    const trimmedCost = serviceCost.trim();
    const trimmedVendor = serviceVendor.trim();
    // The field is labelled in the APP's unit, so that is the unit the user
    // typed in. `completeMaintenance` stores the record — and resets the
    // reminder's interval — in the REMINDER's unit, so a metric app logging
    // against an imperial reminder has to convert on write, not on read.
    const enteredOdometer = parseLocalizedNumber(serviceOdometer.trim()) ?? 0;
    const odometer =
      targetReminder === null
        ? enteredOdometer
        : convertDistance(enteredOdometer, unitSystem, targetReminder.unitSystem);
    const details = {
      date: serviceDate.trim(),
      odometer,
      ...(trimmedCost === ""
        ? {}
        : { cost: parseLocalizedNumber(trimmedCost) ?? 0 }),
      ...(trimmedVendor === "" ? {} : { vendor: trimmedVendor }),
      ...(serviceNotes.trim() === "" ? {} : { notes: serviceNotes.trim() }),
    };

    if (targetReminder) {
      // One step: the record is written AND the interval resets. Marking a
      // reminder done without leaving a record is what used to erase history.
      completeMaintenance(targetReminder, details);
    } else {
      addMaintenanceRecord({
        vehicleId: activeVehicleId,
        name: serviceName.trim(),
        unitSystem,
        ...details,
      });
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    dismiss();
  };

  const beginServiceFor = useCallback((reminder: MaintenanceReminder) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTargetId(reminder.id);
    setServiceName(reminder.name);
    setServiceTouched(false);
    setServiceSubmitted(false);
    setMode("service");
  }, []);

  // ── loading / no vehicle ─────────────────────────────────────────────────

  // Storage has not been read yet, so `activeVehicleId` is still its `null`
  // default and the history below is empty. Rendering either of those as fact
  // is a lie the user has to unpick, so the screen waits.
  if (settingsLoading || fuelLoading) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <View
          style={styles.loading}
          accessible
          accessibilityRole="text"
          accessibilityLabel="Loading your service history"
        >
          <ActivityIndicator color={theme.colors.primary} />
          <Txt variant="footnote" color="textSecondary">
            Loading your history…
          </Txt>
        </View>
      </View>
    );
  }

  if (activeVehicleId === null) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <ScrollView contentContainerStyle={styles.scroll}>
          <EmptyState
            icon="truck"
            title="No vehicle selected"
            message="Maintenance is tracked per vehicle. Choose one in Settings and come back."
          />
        </ScrollView>
      </View>
    );
  }

  // A present-but-unknown reminderId matches nothing: falling through to the
  // forms would let a save create a record against a reminder the user
  // believed they were logging this service under.
  if (
    typeof params.reminderId === "string" &&
    params.reminderId !== "" &&
    paramReminder === null
  ) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <ScrollView contentContainerStyle={styles.scroll}>
          <EmptyState
            icon={sym("exclamationmark.circle", "alert-circle")}
            title="Reminder not found"
            message="It may have been deleted, or belong to a different vehicle."
            action={<Button label="Close" onPress={() => dismiss()} fullWidth={false} />}
          />
        </ScrollView>
      </View>
    );
  }

  // ── render ───────────────────────────────────────────────────────────────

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
        <View
          style={[
            styles.modeSwitch,
            {
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.fill,
            },
          ]}
        >
          <ModeButton
            label="Add Reminder"
            icon={sym("plus.circle", "plus-circle")}
            selected={mode === "reminder"}
            onPress={() => {
              Haptics.selectionAsync();
              setMode("reminder");
            }}
          />
          <ModeButton
            label="Log Service"
            icon={sym("check.circle", "check-circle")}
            selected={mode === "service"}
            onPress={() => {
              Haptics.selectionAsync();
              setMode("service");
            }}
          />
        </View>

        {mode === "reminder" ? (
          <>
            <FormGroup title="Service">
              <View style={styles.presetRow}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.presetScroll}
                >
                  {PRESETS.map((preset) => {
                    const selected = reminderName === preset;
                    return (
                      <Touchable
                        key={preset}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setReminderName(preset);
                        }}
                        scaleOnPress={false}
                        haptic="none"
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={preset}
                        style={[
                          styles.preset,
                          {
                            minHeight: theme.platform.minTouch,
                            borderRadius: theme.radius.pill,
                            backgroundColor: selected
                              ? theme.colors.primary
                              : theme.colors.fill,
                            borderColor: selected
                              ? theme.colors.primary
                              : theme.colors.border,
                          },
                        ]}
                      >
                        <Txt
                          variant="footnote"
                          style={{
                            color: selected
                              ? theme.colors.onPrimary
                              : theme.colors.text,
                          }}
                        >
                          {preset}
                        </Txt>
                      </Touchable>
                    );
                  })}
                </ScrollView>
              </View>

              <Field
                label="Name"
                value={reminderName}
                onChange={setReminderName}
                placeholder="e.g. Oil Change"
                error={reminderErrors.name}
                onBlur={() => setReminderTouched(true)}
              />
            </FormGroup>

            <FormGroup
              title="How often"
              footer="Set a distance. Add a number of months as a second trigger, and whichever comes first is the one that will remind you. For a service that is really only annual, set the distance high enough that the date is what actually triggers it."
            >
              <Field
                label={`Every (${distLbl})`}
                value={intervalDistance}
                onChange={setIntervalDistance}
                placeholder={`e.g. ${DEFAULT_INTERVAL[unitSystem]}`}
                keyboardType="numeric"
                error={reminderErrors.distance}
                onBlur={() => setReminderTouched(true)}
              />
              <Field
                label="Every (months)"
                value={intervalMonths}
                onChange={setIntervalMonths}
                placeholder="e.g. 12 for once a year"
                keyboardType="numeric"
                optional
                error={reminderErrors.months}
                onBlur={() => setReminderTouched(true)}
              />
            </FormGroup>

            <FormGroup
              title="Last service"
              footer="The starting point for the next interval. Leave the odometer empty to start from your most recent reading."
            >
              <Field
                label={`Odometer (${distLbl})`}
                value={lastOdometer}
                onChange={setLastOdometer}
                placeholder={
                  latestOdometer !== null
                    ? formatNumber(Math.round(latestOdometer))
                    : "0"
                }
                keyboardType="numeric"
                optional
                error={reminderErrors.odometer}
                onBlur={() => setReminderTouched(true)}
              />
              <Field
                label="Date"
                value={lastServiceDate}
                onChange={setLastServiceDate}
                placeholder="YYYY-MM-DD"
                error={reminderErrors.date}
                onBlur={() => setReminderTouched(true)}
              />
              <View
                style={[
                  styles.quickRow,
                  { borderTopColor: theme.colors.separator },
                ]}
              >
                <Txt variant="caption" color="textTertiary" style={styles.flex}>
                  Distance is measured in {distFull}.
                </Txt>
                <Touchable
                  onPress={() => setLastServiceDate(todayIso())}
                  scaleOnPress={false}
                  haptic="none"
                  accessibilityRole="button"
                  accessibilityLabel="Use today's date"
                  style={{ minHeight: theme.isAndroid ? 40 : 32 }}
                >
                  <Txt variant="caption" color="primary">
                    TODAY
                  </Txt>
                </Touchable>
              </View>
            </FormGroup>

            <Button
              label="Add Reminder"
              icon="plus"
              onPress={handleSaveReminder}
              accessibilityHint="Saves the reminder and returns to the dashboard"
            />
          </>
        ) : (
          <>
            <FormGroup
              title="Satisfies a reminder"
              footer="Pick the reminder this work resets. The interval restarts from today's odometer and the service is written to the history below."
            >
              <ActionRow
                first
                title="A one-off job"
                subtitle="Records the service without touching any reminder"
                icon={sym("wrench.and.screwdriver", "tool")}
                selected={targetReminder === null}
                onPress={() => {
                  Haptics.selectionAsync();
                  setTargetId(null);
                }}
              />
              {vehicleReminders.map((reminder) => {
                const due = dueById.get(reminder.id);
                return (
                  <ActionRow
                    key={reminder.id}
                    title={reminder.name}
                    subtitle={
                      due !== undefined
                        ? `${due.label} · every ${formatPlain(reminder.intervalDistance)} ${distanceLabel(reminder.unitSystem)}`
                        : undefined
                    }
                    icon={sym("arrow.triangle.2.circlepath", "refresh-cw")}
                    selected={targetId === reminder.id}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setTargetId(reminder.id);
                      setServiceName(reminder.name);
                    }}
                  />
                );
              })}
              {vehicleReminders.length === 0 ? (
                <View style={styles.groupNote}>
                  <Txt variant="footnote" color="textTertiary">
                    No reminders yet for {activeVehicle?.name ?? "this vehicle"}.
                    Anything you log now is still kept as history.
                  </Txt>
                </View>
              ) : null}
            </FormGroup>

            <FormGroup
              title="What was done"
              footer="Anything you leave blank is simply not recorded — nothing is invented."
            >
              {targetReminder === null ? (
                <Field
                  label="Service"
                  value={serviceName}
                  onChange={setServiceName}
                  placeholder="e.g. Oil Change"
                  error={serviceErrors.name}
                  inputRef={nameRef}
                  nextRef={odometerRef}
                  onBlur={() => setServiceTouched(true)}
                />
              ) : (
                // The reminder supplies the name, and `completeMaintenance`
                // writes `reminder.name` to the record — so a field the user
                // could type into and have discarded would be a lie.
                <View style={styles.field}>
                  <Txt variant="footnote" color="textSecondary">
                    SERVICE
                  </Txt>
                  <View
                    style={{
                      minHeight: theme.platform.minTouch,
                      justifyContent: "center",
                      paddingHorizontal: theme.space.md,
                      borderRadius: theme.platform.controlRadius,
                      backgroundColor: theme.colors.input,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <Txt variant="body">{targetReminder.name}</Txt>
                  </View>
                  <Txt variant="caption" color="textTertiary">
                    Taken from the reminder you selected. Choose “A one-off job”
                    above to record something else.
                  </Txt>
                </View>
              )}
              <Field
                label="Date"
                value={serviceDate}
                onChange={setServiceDate}
                placeholder="YYYY-MM-DD"
                error={serviceErrors.date}
                inputRef={odometerRef}
                nextRef={costRef}
                onBlur={() => setServiceTouched(true)}
              />
              <View
                style={[
                  styles.quickRow,
                  {
                    borderTopColor: theme.colors.separator,
                    borderTopWidth: theme.platform.hairlineWidth,
                    paddingTop: 0,
                  },
                ]}
              >
                <Txt variant="caption" color="textTertiary" style={styles.flex}>
                  {maintenanceDateError(serviceDate) === null
                    ? `Reads as ${formatDate(serviceDate)}`
                    : "Enter a date as YYYY-MM-DD"}
                </Txt>
                <Touchable
                  onPress={() => setServiceDate(todayIso())}
                  scaleOnPress={false}
                  haptic="none"
                  accessibilityRole="button"
                  accessibilityLabel="Use today's date"
                  style={{ minHeight: theme.isAndroid ? 40 : 32 }}
                >
                  <Txt variant="caption" color="primary">
                    TODAY
                  </Txt>
                </Touchable>
              </View>
              <Field
                label={`Odometer (${distLbl})`}
                value={serviceOdometer}
                onChange={setServiceOdometer}
                placeholder={
                  latestOdometer !== null
                    ? formatNumber(Math.round(latestOdometer))
                    : "0"
                }
                keyboardType="numeric"
                error={serviceErrors.odometer}
                hint={
                  reminderUnitDiffers
                    ? `Entered in ${distFull}, saved as ${distanceLabel(
                        targetReminder?.unitSystem ?? unitSystem,
                      )} because the ${targetReminder?.name} reminder is measured that way.`
                    : undefined
                }
                inputRef={costRef}
                nextRef={vendorRef}
                onBlur={() => setServiceTouched(true)}
              />
              <Field
                label="Cost"
                suffix={moneyLabel(code)}
                value={serviceCost}
                onChange={setServiceCost}
                placeholder="0.00"
                keyboardType="decimal-pad"
                optional
                error={serviceErrors.cost}
                inputRef={vendorRef}
                onBlur={() => setServiceTouched(true)}
              />
              <Field
                label="Vendor"
                value={serviceVendor}
                onChange={setServiceVendor}
                placeholder="Who did the work"
                optional
                onBlur={() => setServiceTouched(true)}
              />
              <Field
                label="Notes"
                value={serviceNotes}
                onChange={setServiceNotes}
                placeholder="Parts, warranty, anything worth remembering"
                optional
                multiline
                onBlur={() => setServiceTouched(true)}
              />
            </FormGroup>

            <Button
              label="Log Service"
              icon="check"
              onPress={handleSaveService}
              accessibilityHint={
                targetReminder
                  ? `Writes the service to the history and resets the ${targetReminder.name} interval`
                  : "Writes the service to the history"
              }
            />
          </>
        )}

        {/* ── UPCOMING ── */}
        <FormGroup title={`Upcoming for ${activeVehicle?.name ?? "this vehicle"}`}>
          {vehicleReminders.length === 0 ? (
            <View style={styles.groupNote}>
              <Txt variant="footnote" color="textTertiary">
                Nothing scheduled. Add a reminder above and this fills up.
              </Txt>
            </View>
          ) : (
            vehicleReminders.map((reminder, index) => {
              const due = dueById.get(reminder.id);
              return (
                <ReminderRow
                  key={reminder.id}
                  reminder={reminder}
                  due={
                    due ?? {
                      label: "Not enough data yet",
                      tone: "neutral",
                      word: "No data",
                    }
                  }
                  first={index === 0}
                  onLogService={() => beginServiceFor(reminder)}
                  onRemove={() => {
                    confirmDestructive(
                      `Remove “${reminder.name}”?`,
                      "This removes the reminder. Your service history is kept.",
                      "Remove",
                      () => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        deleteMaintenanceReminder(reminder.id);
                      },
                    );
                  }}
                />
              );
            })
          )}
        </FormGroup>

        {/* ── HISTORY ── */}
        <FormGroup
          title="Service History"
          footer={
            vehicleRecords.length > 0 && swipeEnabled
              ? "Swipe a record to delete it. Deleting a record does not change any reminder."
              : vehicleRecords.length > 0
                ? "Tap DELETE on a record to remove it. Deleting a record does not change any reminder."
                : "Every service you have logged for this vehicle."
          }
        >
          {vehicleRecords.length === 0 ? (
            <EmptyState
              icon="clipboard"
              title="No services logged yet"
              message="Log the work as it is done and the cost of running this vehicle builds up here, alongside the fuel."
            />
          ) : (
            vehicleRecords.map((record) => (
              <HistoryRow
                key={record.id}
                record={record}
                unitSystem={unitSystem}
                swipeEnabled={swipeEnabled}
                onDelete={() => {
                  confirmDestructive(
                    "Delete this service record?",
                    `This deletes the ${record.name} record from ${formatDate(record.date)}. Deleting a record does not change any reminder.`,
                    "Delete",
                    () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      deleteMaintenanceRecord(record.id);
                    },
                  );
                }}
              />
            ))
          )}
        </FormGroup>

        {vehicleRecords.length > 0 ? (
          <Card>
            <Txt variant="footnote" color="textSecondary">
              {`${vehicleRecords.length} ${
                vehicleRecords.length === 1 ? "service" : "services"
              } logged${totalClause(vehicleRecords, formatCompact)}`}
            </Txt>
          </Card>
        ) : null}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function ModeButton({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="none"
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      style={[
        styles.modeButton,
        {
          minHeight: theme.platform.minTouch,
          backgroundColor: selected
            ? theme.colors.surface
            : theme.colors.fill,
          borderRadius: theme.radius.sm,
        },
      ]}
    >
      <Glyph
        name={icon}
        size={16}
        color={selected ? theme.colors.primary : theme.colors.textSecondary}
      />
      <Txt variant="subhead" color={selected ? "text" : "textSecondary"}>
        {label}
      </Txt>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  scroll: { padding: 16, gap: 24 },
  group: { gap: 8 },
  groupBody: { padding: 16, gap: 16 },
  groupNote: { paddingVertical: 8 },
  footer: { paddingHorizontal: 4 },
  flex: { flex: 1 },
  field: { gap: 8 },
  inlineError: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  inputMultiline: { minHeight: 96, paddingTop: 12 },
  presetRow: { marginHorizontal: -16 },
  presetScroll: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  preset: {
    justifyContent: "center",
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  quickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  actionText: { flex: 1, gap: 4 },
  statusPip: { width: 10, height: 10, borderRadius: 5 },
  removeBar: { paddingHorizontal: 16, paddingVertical: 4, alignItems: "flex-end" },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  swipeAction: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 12,
  },
  modeSwitch: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
  },
  modeButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
});
