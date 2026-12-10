import { type DueService, evaluateReminders } from "@/utils/analytics";
import type { MaintenanceReminder } from "@/context/SettingsContext";
import type { MaintenanceRecord } from "@/types";
import { formatPlain } from "@/utils/intl";
import { formatNumber } from "@/utils/localeNumber";
import { distanceLabel, type UnitSystem } from "@/utils/units";

/**
 * Due-status for a single reminder.
 *
 * The rule itself belongs to `evaluateReminders` in utils/analytics.ts, and
 * this file used to carry a second, hand-written copy of it. They had already
 * drifted: on an odometer reset or a unit switch this file said "ok" while
 * analytics said "unknown", so the dashboard card stayed silent while the
 * service screen reported a distance remaining — for the same reminder and the
 * same reading. One implementation, one answer.
 *
 * The export is kept because app/maintenance.tsx still calls it; it is a thin
 * adapter, not a second source of truth.
 */

export type MaintenanceStatus = DueService["status"];
export type MaintenanceStatusInfo = DueService;

export function getMaintenanceStatus(
  reminder: MaintenanceReminder,
  currentOdometer: number | null,
  currentOdoUnitSystem: UnitSystem,
  now: number = Date.now(),
): MaintenanceStatusInfo {
  const [due] = evaluateReminders(
    [reminder],
    currentOdometer,
    currentOdoUnitSystem,
    now,
  );
  return due;
}

// ─── wording ─────────────────────────────────────────────────────────────────
//
// The maintenance screen's due-status line and history costs, as pure
// functions of a reminder and the records, so the urgency choice and the
// partial-total clause can be pinned in plain Node. The screen only words
// what `getMaintenanceStatus` decides.

export type Tone = "bad" | "warning" | "good" | "neutral";

export interface DueCopy {
  label: string;
  tone: Tone;
  /** Ties a colour to words, so nothing is signalled by colour alone. */
  word: string;
}

const HISTORY_DATE = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

/**
 * A stored calendar date as the device renders it, or the raw string when it
 * is not one. The formatter is built once at module scope:
 * `Date#toLocaleDateString` builds and discards a fresh one per call, and at
 * one date per history row that was most of a row's render cost.
 */
export function formatMaintenanceDate(iso: string): string {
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
export function costLabel(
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
 * Summing a missing cost as 0 treats a service logged without a cost as a
 * service that cost nothing, so a car whose services were all logged without
 * a price would claim "$0.00 total" — a factual claim about money that is
 * false. When only some records carry a cost the sum is real but partial, so
 * it says which records it covers rather than under-reporting silently.
 */
export function totalClause(
  records: readonly Pick<MaintenanceRecord, "cost">[],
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
  return ` · ${formatCompact(sum)} total for the ${formatNumber(priced.length)} of ${formatNumber(
    records.length,
  )} with a cost`;
}

/**
 * One line describing when a service is next due. Whichever of distance and
 * calendar comes first wins, because that is the one that will actually catch
 * the user out.
 *
 * Both triggers are read off the one shared result, `evaluateReminders`:
 * the distance fields and the calendar fields (`nextDueDate`,
 * `daysUntilDue`, already counted in whole local calendar days there).
 * This only words them — it computes no second calendar due date of its own
 * that another screen could disagree with.
 */
export function dueCopy(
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
                label: `Due ${formatMaintenanceDate(service.nextDueDate)}`,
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
