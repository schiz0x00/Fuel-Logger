import { formatNumber } from "@/utils/localeNumber";

/**
 * What deleting a vehicle deletes, said out loud before it happens.
 *
 * The vehicle is the foreign key for more than its fill-ups: trips,
 * maintenance reminders and service records carry the vehicle id too, and
 * removing the vehicle removes all of them. A confirmation that counted
 * only fill-ups told the owner of a vehicle with trips but no fill-ups
 * that "nothing else is affected" while deleting those trips — so the
 * wording lives here, counted from all four kinds, and the screens that
 * ask share it rather than each summarising the cascade its own way.
 */

export interface VehicleDeleteCounts {
  fillUps: number;
  trips: number;
  reminders: number;
  serviceRecords: number;
}

export interface VehicleDeleteDescription {
  /** The message for the confirmation, without the screen's title. */
  message: string;
  /** Whether anything besides the vehicle itself is deleted. */
  hasDependents: boolean;
}

function counted(count: number, one: string, many: string): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`;
}

/** "a, b and c" — the last item joined by "and", as in ordinary lists. */
function joinParts(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export function describeVehicleDelete(
  counts: VehicleDeleteCounts,
): VehicleDeleteDescription {
  const parts: string[] = [];
  if (counts.fillUps > 0) {
    parts.push(counted(counts.fillUps, "fill-up", "fill-ups"));
  }
  if (counts.trips > 0) {
    parts.push(counted(counts.trips, "trip", "trips"));
  }
  if (counts.reminders > 0) {
    parts.push(
      counted(counts.reminders, "maintenance reminder", "maintenance reminders"),
    );
  }
  if (counts.serviceRecords > 0) {
    parts.push(
      counted(counts.serviceRecords, "service record", "service records"),
    );
  }

  if (parts.length === 0) {
    return {
      message:
        "This vehicle has no fill-ups, trips, reminders or service records recorded against it, so nothing else is affected.",
      hasDependents: false,
    };
  }
  return {
    message: `This deletes the vehicle and ${joinParts(parts)} recorded against it. There is no way back from inside Fuel Logger.`,
    hasDependents: true,
  };
}
