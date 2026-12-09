import { type DueService, evaluateReminders } from "@/utils/analytics";
import type { MaintenanceReminder } from "@/context/SettingsContext";
import type { UnitSystem } from "@/utils/units";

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
