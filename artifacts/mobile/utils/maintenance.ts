import { MaintenanceReminder } from "@/context/SettingsContext";
import { UnitSystem, convertDistance } from "@/utils/units";

export type MaintenanceStatus = "overdue" | "due_soon" | "ok" | "unknown";

export interface MaintenanceStatusInfo {
  status: MaintenanceStatus;
  remaining: number | null;
  nextDueOdometer: number;
  percentUsed: number | null;
}

export function getMaintenanceStatus(
  reminder: MaintenanceReminder,
  currentOdometer: number | null,
  currentOdoUnitSystem: UnitSystem,
): MaintenanceStatusInfo {
  const nextDueOdometer =
    reminder.lastServiceOdometer + reminder.intervalDistance;

  if (currentOdometer === null) {
    return {
      status: "unknown",
      remaining: null,
      nextDueOdometer,
      percentUsed: null,
    };
  }

  const currentInReminderUnits = convertDistance(
    currentOdometer,
    currentOdoUnitSystem,
    reminder.unitSystem,
  );

  const remaining = nextDueOdometer - currentInReminderUnits;

  // Odometer reset or unit switch: remaining larger than the full interval
  // means the reading no longer tracks the service odometer — don't report
  // a wildly wrong "overdue", treat as valid/safe instead.
  if (remaining > reminder.intervalDistance) {
    return {
      status: "ok",
      remaining: null,
      nextDueOdometer,
      percentUsed: null,
    };
  }

  const warnThreshold = reminder.intervalDistance * 0.15;
  const traveled = currentInReminderUnits - reminder.lastServiceOdometer;
  const percentUsed =
    reminder.intervalDistance > 0
      ? Math.min(100, Math.max(0, (traveled / reminder.intervalDistance) * 100))
      : null;

  let status: MaintenanceStatus;
  if (remaining <= 0) {
    status = "overdue";
  } else if (remaining <= warnThreshold) {
    status = "due_soon";
  } else {
    status = "ok";
  }

  return { status, remaining, nextDueOdometer, percentUsed };
}

export function statusColor(
  status: MaintenanceStatus,
  primaryColor: string,
): string {
  if (status === "overdue") return "#ef4444";
  if (status === "due_soon") return "#f59e0b";
  if (status === "ok") return "#22c55e";
  return primaryColor;
}

export function statusLabel(status: MaintenanceStatus): string {
  if (status === "overdue") return "Overdue";
  if (status === "due_soon") return "Due Soon";
  if (status === "ok") return "OK";
  return "No data";
}
