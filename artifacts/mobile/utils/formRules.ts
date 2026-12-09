import type { FuelGrade } from "@/types";
import { isRealCalendarDate } from "@/utils/dataValidation";
import { parseLocalizedNumber } from "@/utils/localeNumber";

/**
 * Pure validation rules shared by the entry forms, kept out of the screens
 * so they can be tested in plain Node.
 */

/**
 * The one grade this user has always put in at a station, or null when the
 * history disagrees or says nothing. Keyed on the station NAME PASSED IN,
 * not on whatever the station field currently holds: a chip tap must apply
 * the tapped station's grade before the field state has caught up.
 */
export function soleGradeForStation(
  entries: readonly { station?: string; fuelGrade?: FuelGrade }[],
  stationName: string,
): FuelGrade | null {
  const wanted = stationName.trim().toLowerCase();
  if (wanted === "") return null;
  const seen = new Set<FuelGrade>();
  for (const entry of entries) {
    if (entry.station?.trim().toLowerCase() !== wanted) continue;
    if (entry.fuelGrade !== undefined) seen.add(entry.fuelGrade);
    if (seen.size > 1) return null;
  }
  if (seen.size !== 1) return null;
  const only: FuelGrade | undefined = seen.values().next().value;
  return only === undefined ? null : only;
}

/**
 * Whether a non-empty tank-size input must block the save. Empty is allowed
 * (no tank size), but garbage is not "empty": parseLocalizedNumber returns
 * null for both, and treating garbage as empty silently erased a stored
 * tank size.
 */
export function tankSizeInputInvalid(raw: string): boolean {
  if (raw.trim() === "") return false;
  const parsed = parseLocalizedNumber(raw);
  return parsed === null || !(parsed > 0);
}

/**
 * A maintenance date must be a day that exists. `new Date("2026-02-30…")`
 * rolls over to 2 March instead of producing NaN, so the shape check plus
 * a NaN check admits impossible dates that are then stored verbatim and
 * displayed as a different day.
 */
export function maintenanceDateError(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return "Use YYYY-MM-DD";
  if (!isRealCalendarDate(trimmed)) return "Not a real date";
  return null;
}

/**
 * "Every (months)" is a count of months. A fractional count would schedule
 * the next service mid-month, so only whole months of at least 1 are valid.
 * Blank stays valid: it means no calendar trigger.
 */
export function intervalMonthsError(raw: string): string | null {
  if (raw.trim() === "") return null;
  const months = parseLocalizedNumber(raw);
  if (months === null || months <= 0) return "Must be above 0";
  if (!Number.isInteger(months)) return "Must be a whole number of months";
  return null;
}
