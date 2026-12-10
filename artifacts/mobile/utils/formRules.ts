import type { FillUp, FuelGrade } from "@/types";
import {
  convertPricePerUnit,
  deriveChain,
  trustedAverageEfficiency,
  type DerivedFillUp,
} from "@/utils/analytics";
import { isRealCalendarDate } from "@/utils/dataValidation";
import { budgetSeedDigits } from "@/utils/displayRules";
import { parseLocalizedNumber } from "@/utils/localeNumber";
import { convertDistance, convertVolume, type UnitSystem } from "@/utils/units";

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
/**
 * How a stored tank size must be seeded into the vehicle form, and the value
 * that seed actually represents.
 *
 * Seeding at a fixed two decimals rounds a stored 47.312 to "47.31": compared
 * against the raw stored value the untouched form then reads as edited, and
 * saving it would silently store the rounded number. So the field shows the
 * precision the value actually has (up to four decimals, no forced trailing
 * zeros — a tank size is not money, so there is no currency floor), and dirty
 * compares against `value`, the rounded number the seed shows, the way the
 * fill-up form compares against its seed.
 */
export function tankSizeSeed(value: number): { digits: number; value: number } {
  const digits = budgetSeedDigits(value, 0);
  const scale = 10 ** digits;
  return { digits, value: Math.round(value * scale) / scale };
}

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
/**
 * The preview's personal best and "your usual" over the fill-ups before the
 * one being logged.
 *
 * Anomalous intervals are skipped for both. A flagged interval is usually a
 * missed fill-up: counting it lifted the usual from 30 to about 37 mpg (so a
 * normal tank read as "worse than your usual") and made its figure a personal
 * best no real tank could beat. The usual is gated by
 * `trustedAverageEfficiency` over this same before-pool, so the preview and
 * the dashboard cannot disagree about what normal is, or about how much
 * history it takes to have one.
 */
export function previewBestAndUsual(
  pool: readonly DerivedFillUp[],
  higher: boolean,
  unitSystem: UnitSystem,
): { bestBefore: number | null; averageBefore: number | null } {
  let bestBefore: number | null = null;
  for (const entry of pool) {
    if (entry.isAnomaly || entry.efficiency === null) continue;
    if (
      bestBefore === null ||
      (higher ? entry.efficiency > bestBefore : entry.efficiency < bestBefore)
    ) {
      bestBefore = entry.efficiency;
    }
  }
  return {
    bestBefore,
    averageBefore: trustedAverageEfficiency([...pool], unitSystem),
  };
}

/**
 * The grade the fill-up form opens on.
 *
 * An edit seeds from the record alone: a fill-up with no grade recorded
 * opens on "any", never on the vehicle's fuel type. Seeding an edit from the
 * vehicle made the untouched form dirty, claimed a grade was recorded, and
 * stamped diesel or E85 onto a record that never had one when any other
 * change was saved. The vehicle default applies only to a new fill-up.
 */
export function seededGrade(
  isEditing: boolean,
  vehicleFuelType: string | undefined,
  recordedGrade: FuelGrade | undefined,
): "any" | FuelGrade {
  if (recordedGrade !== undefined) return recordedGrade;
  if (isEditing) return "any";
  if (vehicleFuelType === "diesel") return "diesel";
  if (vehicleFuelType === "e85") return "e85";
  return "any";
}

/**
 * What a stored fill-up total is seeded and compared at: two decimals, the
 * way the field shows it. Comparing the seeded field against the raw stored
 * total opened an imported 41.237 as edited, because the field can only
 * display 41.24.
 */
export function fillUpTotalSeedValue(storedTotal: number): number {
  const scale = 100;
  return Math.round(storedTotal * scale) / scale;
}

/**
 * How a stored amount of money must be seeded into a form, and the value
 * that seed actually represents — the trip cost's version of `tankSizeSeed`.
 *
 * Seeding at a fixed two decimals rounds a stored 10.999 to "11.00":
 * compared against the raw value the untouched form reads as edited, and
 * saving it would silently store the rounded number. So the field shows the
 * precision the value actually has, never below the currency's two decimals,
 * and dirty compares against `value`, the rounded number the seed shows.
 */
export function moneySeed(value: number): { digits: number; value: number } {
  const digits = budgetSeedDigits(value, 2);
  const scale = 10 ** digits;
  return { digits, value: Math.round(value * scale) / scale };
}

/**
 * What to store for a money field that was seeded from a stored value.
 *
 * An untouched field still holds the seed — possibly a rounded display of a
 * stored value carrying more decimals — so writing the parsed field back
 * would replace the exact stored number with its rounded display. Untouched
 * means the entered value is still the seed value; anything else stores the
 * effective value the form computed.
 */
export function storedMoneyValue(
  storedValue: number | undefined,
  enteredValue: number | null,
  seedValue: number | null,
  effectiveValue: number | null,
): number | undefined {
  if (
    storedValue !== undefined &&
    enteredValue !== null &&
    seedValue !== null &&
    Math.abs(enteredValue - seedValue) < 1e-6
  ) {
    return storedValue;
  }
  return effectiveValue ?? undefined;
}

/**
 * Whether a service odometer the user just typed cannot be right, so the
 * form should warn (without blocking the save). All three readings must be
 * in the same unit — the reminder's, which is the unit the entered value is
 * converted into before it is stored.
 *
 * A dropped digit (4,500 for 45,000) sits below the previous service
 * reading; accepting it silently reset the reminder to be forever tens of
 * thousands overdue, on a record that cannot be edited afterwards. A reading
 * more than one full interval beyond the latest fill-up reading is the same
 * slip in the other direction.
 */
export function serviceOdometerWarning(args: {
  enteredOdometer: number;
  previousServiceOdometer?: number | null;
  latestOdometer?: number | null;
  intervalDistance?: number | null;
}): "below-previous" | "beyond-latest" | null {
  const { enteredOdometer, previousServiceOdometer, latestOdometer, intervalDistance } = args;
  if (previousServiceOdometer != null && enteredOdometer < previousServiceOdometer) {
    return "below-previous";
  }
  if (
    latestOdometer != null &&
    intervalDistance != null &&
    intervalDistance > 0 &&
    enteredOdometer > latestOdometer + intervalDistance
  ) {
    return "beyond-latest";
  }
  return null;
}

/**
 * Splits the chain (already in `sortFillUps` order: date, then converted
 * odometer) into the entries before and after the fill-up being logged.
 *
 * By date alone, the later of two same-day fill-ups counted as "before" an
 * edit to the earlier one, so its odometer blocked the save with "Lower
 * than your last reading" and the preview measured a negative distance.
 * Position in the chain is the order the records actually stand in: the
 * edited record is excluded by the caller, and the target's place is found
 * by its date and then its entered odometer within that day. A backdated
 * entry before every record gets an empty `before` — there is no measured
 * predecessor behind it, and the future records are not a stand-in for one.
 * Without a reading yet, same-day order is unknowable, so same-day entries
 * stay in `before` until the reading is typed.
 */
export function splitChainAtPosition(
  chain: readonly DerivedFillUp[],
  dateISO: string,
  odometer: number | null,
): { before: DerivedFillUp[]; after: DerivedFillUp[] } {
  let index = chain.length;
  for (let i = 0; i < chain.length; i += 1) {
    const entry = chain[i];
    const entryDate = entry.fillUp.date.slice(0, 10);
    const isAfter =
      entryDate > dateISO ||
      (entryDate === dateISO && odometer !== null && entry.odometer > odometer);
    if (isAfter) {
      index = i;
      break;
    }
  }
  return { before: [...chain.slice(0, index)], after: [...chain.slice(index)] };
}

/**
 * The best trusted economy among these entries — the personal best a new
 * preview figure has to beat. Flagged intervals are skipped, for the same
 * reason `previewBestAndUsual` skips them: a missed fill-up's figure is a
 * record no real tank could beat.
 */
export function bestTrustedEfficiency(
  entries: readonly DerivedFillUp[],
  higher: boolean,
): number | null {
  let best: number | null = null;
  for (const entry of entries) {
    if (entry.isAnomaly || entry.efficiency === null) continue;
    if (best === null || (higher ? entry.efficiency > best : entry.efficiency < best)) {
      best = entry.efficiency;
    }
  }
  return best;
}

/**
 * Whether the fill-up being saved is a personal best, judged against the
 * chain re-derived with its entered values in place.
 *
 * The other readings as derived before the save are the wrong pool: the
 * next full tank's interval starts at this record, so its distance — and
 * its fuel, when this record is a partial — is one of the numbers the save
 * is about to change. Editing a middle tank's odometer down stretches its
 * successor's interval and improves the successor's figure past the edited
 * tank's own, yet against the successor's pre-edit figure the edit still
 * looked like a record. Re-deriving the candidate list (the others plus
 * this record with the entered values) is what puts every reading the
 * judgement compares on the footing the save will leave behind. The trust
 * rules are the pool's own: flagged intervals count for neither side.
 */
export function personalBestJudgement(args: {
  others: readonly FillUp[];
  candidate: FillUp;
  higher: boolean;
  unitSystem: UnitSystem;
}): {
  isPersonalBest: boolean;
  previousBest: number | null;
  candidateEfficiency: number | null;
} {
  const { others, candidate, higher, unitSystem } = args;
  const chain = deriveChain([...others, candidate], unitSystem);
  let candidateEfficiency: number | null = null;
  const otherEntries: DerivedFillUp[] = [];
  for (const entry of chain) {
    if (entry.fillUp.id === candidate.id) {
      candidateEfficiency =
        entry.isAnomaly || entry.efficiency === null ? null : entry.efficiency;
    } else {
      otherEntries.push(entry);
    }
  }
  const previousBest = bestTrustedEfficiency(otherEntries, higher);
  const isPersonalBest =
    candidateEfficiency !== null &&
    previousBest !== null &&
    (higher ? candidateEfficiency > previousBest : candidateEfficiency < previousBest);
  return { isPersonalBest, previousBest, candidateEfficiency };
}

export type GradeChoice = "any" | FuelGrade;

const GRADE_SHORT_LABEL: Record<FuelGrade, string> = {
  regular: "Reg",
  midgrade: "Mid",
  premium: "Prem",
  diesel: "Diesel",
  e85: "E85",
};

/**
 * The grades the fill-up form offers for this vehicle, with the grade
 * currently on the form included even when the vehicle does not offer it.
 * A recorded grade outside the vehicle's choices (the fuel type was
 * corrected after the fill-up, or a station applied its grade) otherwise
 * rendered as a control with nothing selected while the caption insisted
 * that grade was recorded.
 */
export function gradeOptionsForVehicle(
  fuelType: string | undefined,
  currentGrade: GradeChoice,
): { key: GradeChoice; label: string }[] {
  let options: { key: GradeChoice; label: string }[];
  if (fuelType === "diesel") {
    options = [
      { key: "any", label: "Any" },
      { key: "diesel", label: "Diesel" },
    ];
  } else if (fuelType === "e85") {
    options = [
      { key: "any", label: "Any" },
      { key: "e85", label: "E85" },
    ];
  } else {
    options = [
      { key: "any", label: "Any" },
      { key: "regular", label: "Reg" },
      { key: "midgrade", label: "Mid" },
      { key: "premium", label: "Prem" },
    ];
  }
  if (
    currentGrade !== "any" &&
    !options.some((option) => option.key === currentGrade)
  ) {
    options = [...options, { key: currentGrade, label: GRADE_SHORT_LABEL[currentGrade] }];
  }
  return options;
}

export type PreviewCaptionKind = "first-tank" | "usual-not-established" | "comparison";

/**
 * Which caption an economy preview with no trusted average carries. The
 * trusted average needs three measured intervals, so the second and third
 * tanks have a real figure and no usual yet — calling those the first tank
 * on record is false. "First" is only for a tank with no full-tank
 * predecessor it was measured from.
 */
export function previewCaptionKind(args: {
  average: number | null;
  hasFullTankPredecessor: boolean;
}): PreviewCaptionKind {
  if (args.average !== null) return "comparison";
  return args.hasFullTankPredecessor ? "usual-not-established" : "first-tank";
}

/**
 * What to store for a fill-up's odometer, volume and price when an edit is
 * saved — the total's `storedMoneyValue` rule, for the three fields that
 * carry a unit system.
 *
 * The fields are seeded in the display units at display precision, so
 * writing the parsed fields back rewrites an untouched 45,000.3 as 45,000,
 * and a record logged in kilometres as a rounded number of miles. A record
 * carries ONE unit system, so: when no field was touched, the stored
 * numbers and the record's own unit system are kept exactly; when any
 * field was touched, the record is retagged to the display system, the
 * touched fields store what was typed, and the untouched ones are
 * converted once from the stored values — never from their rounded seeds.
 */
export function resolveStoredFillUpNumbers(args: {
  stored: {
    odometer: number;
    volume: number;
    pricePerUnit: number;
    unitSystem: UnitSystem;
  } | null;
  seed: { odometer: number; volume: number; pricePerUnit: number } | null;
  entered: { odometer: number; volume: number; pricePerUnit: number };
  displayUnitSystem: UnitSystem;
}): {
  odometer: number;
  volume: number;
  pricePerUnit: number;
  unitSystem: UnitSystem;
} {
  const { stored, seed, entered, displayUnitSystem } = args;
  if (stored === null || seed === null) {
    return { ...entered, unitSystem: displayUnitSystem };
  }
  const untouched = (value: number, seedValue: number): boolean =>
    Math.abs(value - seedValue) < 1e-6;
  const odometerUntouched = untouched(entered.odometer, seed.odometer);
  const volumeUntouched = untouched(entered.volume, seed.volume);
  const priceUntouched = untouched(entered.pricePerUnit, seed.pricePerUnit);
  if (odometerUntouched && volumeUntouched && priceUntouched) {
    return {
      odometer: stored.odometer,
      volume: stored.volume,
      pricePerUnit: stored.pricePerUnit,
      unitSystem: stored.unitSystem,
    };
  }
  return {
    odometer: odometerUntouched
      ? convertDistance(stored.odometer, stored.unitSystem, displayUnitSystem)
      : entered.odometer,
    volume: volumeUntouched
      ? convertVolume(stored.volume, stored.unitSystem, displayUnitSystem)
      : entered.volume,
    pricePerUnit: priceUntouched
      ? convertPricePerUnit(stored.pricePerUnit, stored.unitSystem, displayUnitSystem)
      : entered.pricePerUnit,
    unitSystem: displayUnitSystem,
  };
}

export function intervalMonthsError(raw: string): string | null {
  if (raw.trim() === "") return null;
  const months = parseLocalizedNumber(raw);
  if (months === null || months <= 0) return "Must be above 0";
  if (!Number.isInteger(months)) return "Must be a whole number of months";
  return null;
}
