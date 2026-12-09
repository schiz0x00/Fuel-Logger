import type { DueService } from "@/utils/analytics";
import { convertDistance, type UnitSystem } from "@/utils/units";

/**
 * How due services are ordered: most urgent first.
 *
 * `evaluateReminders` reports each reminder's remaining distance in that
 * reminder's own unit system, so comparing the raw figures ranked a
 * reminder 60 miles from due ahead of one 90 kilometres from due — the
 * metric one is closer, and the raw comparison cannot see that. Distances
 * are therefore converted to one unit (kilometres) before they are
 * compared.
 *
 * A reminder due by calendar is due on a date whether the vehicle is
 * driven or not, so within a status the calendar-triggered items come
 * first, ordered by days until due, and their distance remaining — which
 * may be large precisely because the car has been standing — does not
 * bury a deadline that has already arrived. Distance-triggered items
 * follow, closest first.
 */

export interface DueOrderItem {
  status: DueService["status"];
  /** Remaining distance in this item's own unit system, or null. */
  remaining: number | null;
  unitSystem: UnitSystem;
  dueBy: "distance" | "calendar" | null;
  daysUntilDue: number | null;
}

/** Overdue first, then closest to due, then everything else. */
const STATUS_ORDER: Record<DueService["status"], number> = {
  overdue: 0,
  due_soon: 1,
  unknown: 2,
  ok: 3,
};

/** Remaining distance in kilometres, or null when there is no reading. */
function remainingKm(item: DueOrderItem): number | null {
  if (item.remaining === null) return null;
  return convertDistance(item.remaining, item.unitSystem, "metric");
}

/** Ascending, with nulls last: an unreadable item is never the most urgent. */
function compareNullable(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export function compareDueServices(a: DueOrderItem, b: DueOrderItem): number {
  const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  if (byStatus !== 0) return byStatus;

  const aByCalendar = a.dueBy === "calendar" && a.daysUntilDue !== null;
  const bByCalendar = b.dueBy === "calendar" && b.daysUntilDue !== null;
  if (aByCalendar && bByCalendar) {
    const byDays = compareNullable(a.daysUntilDue, b.daysUntilDue);
    if (byDays !== 0) return byDays;
    return compareNullable(remainingKm(a), remainingKm(b));
  }
  if (aByCalendar !== bByCalendar) return aByCalendar ? -1 : 1;

  const byRemaining = compareNullable(remainingKm(a), remainingKm(b));
  if (byRemaining !== 0) return byRemaining;
  return compareNullable(a.daysUntilDue, b.daysUntilDue);
}
