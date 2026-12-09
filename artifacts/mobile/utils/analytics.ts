import type {
  FillUp,
  FuelGrade,
  MaintenanceRecord,
  MaintenanceReminder,
} from "@/types";
import {
  type UnitSystem,
  convertDistance,
  convertVolume,
  isHigherBetter,
  l100kmToMpg,
} from "@/utils/units";
import { formatShortMonth } from "@/utils/intl";

/**
 * All fuel-economy mathematics lives here, as pure functions over plain data.
 *
 * Nothing in this file imports React, storage, or a context, which is what
 * makes it testable and safe to call from a render.
 */

const L_PER_GAL = 3.78541;
const MS_PER_DAY = 86_400_000;

/**
 * How far the odometer has to go BACKWARDS before it is called a reset.
 *
 * A reset is not always a drop to zero: a replaced odometer starts at
 * whatever the replacement happened to read, and a user who logs in miles
 * after logging in kilometres produces a large apparent drop. A fixed
 * threshold in miles would call one of those a typo and the other a reset.
 *
 * So the test is RELATIVE: a reading that is more than this fraction below
 * the previous one is a reset, and anything smaller is noise — a mistyped
 * digit, a unit slip, an odometer that moved backwards by a mile because it
 * was replaced and re-rolled.
 */
const ODOMETER_RESET_TOLERANCE = 0.01;

/** A reading this far from the running median is a typo or a missed fill-up. */
const ANOMALY_LOW = 0.55;
const ANOMALY_HIGH = 1.9;

/** Below this, an "interval" is conversion noise rather than a real journey. */
const MIN_MEASURABLE_DISTANCE: Record<UnitSystem, number> = {
  imperial: 0.5,
  metric: 0.8,
};

export interface DerivedFillUp {
  fillUp: FillUp;
  /** Odometer converted to the display unit system. */
  odometer: number;
  /** Fuel added, converted to the display unit system. */
  volume: number;
  /**
   * The same fuel, always in litres. Emission factors are per litre and there
   * is no "litre" unit system to convert between, so the litres are computed
   * once here — the one place that knows both the record's stored unit and
   * the display unit — rather than re-derived by each consumer that needs
   * them. Re-deriving is how a value that had already been converted to the
   * display unit got converted a second time.
   */
  litres: number;
  /** Price per unit converted to the display unit system. */
  pricePerUnit: number;
  /**
   * The price per unit the user ACTUALLY paid, in display units.
   *
   * `pricePerUnit` is what the keypad said; `totalCost / volume` is what
   * left the account. The app supports a receipt total that disagrees with
   * volume x price — that is the whole point of the "use the receipt total"
   * flow — so the two genuinely differ, and every price statistic in the app
   * has to pick one.
   *
   * It picks this one: the money actually spent. A user who got a discount,
   * paid a cash price, or was charged a service fee is reporting what they
   * paid, and the app's job is to report that number back to them
   * consistently. The key price is a secondary fact, not a competing
   * definition of the same thing.
   *
   * Computed once, here, so that no two screens can compute "the average
   * price per unit" by different routes and disagree.
   */
  effectivePricePerUnit: number;
  /**
   * Economy over the interval that ENDED at this fill-up, in display units.
   * Null for the first full tank of a vehicle, and for partial fills.
   */
  efficiency: number | null;
  /** Distance covered since the previous full tank, display units. */
  distance: number | null;
  /** Fuel consumed over that interval (this fill plus any partials), display units. */
  consumed: number | null;
  isFullTank: boolean;
  /**
   * Plausible-looking but inconsistent with this vehicle's own history, OR
   * the reading that closed an odometer reset or rollover.
   */
  isAnomaly: boolean;
  /**
   * Why this record is an anomaly. Null when it is not one.
   *
   * The distinction matters: a reading that disagrees with the vehicle's
   * recent history is probably a typo, and the user can fix it. A reading
   * that closes an odometer reset is CORRECT — the odometer really did go
   * backwards — and flagging it as wrong would be a lie. The UI shows this
   * reason so the user is not asked to "fix" something that is not broken.
   */
  anomalyReason: "history" | "odometer_reset" | null;
  timestamp: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Parses a stored YYYY-MM-DD as LOCAL midnight.
 *
 * `new Date("2026-01-01")` is specified as UTC midnight, so in
 * America/New_York it is 31 December 2025 at 19:00 local. Every consumer that
 * then reads a local getter — a month bucket, a formatted label, a day of
 * month — shows the previous day, for every user west of UTC. Fill-ups are
 * calendar dates the user typed, not instants, so they have to be built in
 * local time.
 */
export function parseIsoDate(iso: string): Date | null {
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  const d = new Date(year, month - 1, day);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** YYYY-MM for a stored calendar date, in the reader's own timezone. */
export function monthKeyOf(iso: string): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * YYYY-MM-DD for *now*, from LOCAL getters.
 *
 * `new Date().toISOString().slice(0, 10)` is UTC, so a user west of UTC who
 * logs a service after 20:00 local gets a record dated tomorrow, while the
 * confirmation dialog they just dismissed said "record this service as done
 * today". This is the mirror of parseIsoDate, and it lives beside it so the
 * two halves of the same round trip cannot disagree.
 */
export function todayIso(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * The calendar date `months` whole months after a stored date, or null when
 * the stored date does not exist.
 *
 * Local Y/M/D throughout, never an instant: a stored date is a calendar date
 * (domain rule 4). Two traps are handled here rather than left to `Date`:
 *
 * - Month-end rollover. `setMonth(+1)` on 31 January lands on 3 March,
 *   because February has no 31st to land on. Adding a month to the 31st
 *   must clamp to the last day of the target month (28 February, or 29th in
 *   a leap year), not spill into the month after.
 * - Impossible dates. `new Date(2026, 1, 30)` silently becomes 2 March, so
 *   a stored "2026-02-30" would produce a plausible-looking due date a
 *   month late. A date that does not exist yields no date at all.
 *
 * A fractional month count is rounded to the nearest whole month, minimum
 * one: an interval of half a month is a month, and zero months is not an
 * interval anyone can be due under.
 */
export function addMonths(iso: string, months: number): Date | null {
  if (!Number.isFinite(months)) return null;
  const m = ISO_DATE.exec(iso);
  const start = parseIsoDate(iso);
  if (!m || !start) return null;
  if (
    start.getFullYear() !== Number(m[1]) ||
    start.getMonth() !== Number(m[2]) - 1 ||
    start.getDate() !== Number(m[3])
  ) {
    return null;
  }
  const whole = Math.max(1, Math.round(months));
  const total = start.getFullYear() * 12 + start.getMonth() + whole;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const day = Math.min(start.getDate(), lastDay);
  const result = new Date(year, month, day);
  // An absurd month count builds a date outside the representable range;
  // handing an Invalid Date on would surface as "NaN-NaN-NaN" downstream.
  return Number.isFinite(result.getTime()) ? result : null;
}

function timeOf(date: string): number {
  const d = parseIsoDate(date);
  return d ? d.getTime() : 0;
}

/**
 * Oldest first; ties broken by odometer so same-day entries order sanely.
 *
 * The timestamp is computed once per record rather than inside the comparator.
 * `new Date(str).getTime()` allocates a Date per comparison, which for n
 * records is O(n log n) allocations; measured at 5000 records that was 2.7ms
 * against 0.5ms for a precomputed key.
 */
export function sortFillUps(fillUps: FillUp[]): FillUp[] {
  return fillUps
    .map((fillUp) => ({
      fillUp,
      t: timeOf(fillUp.date),
      // Same-day ties are broken by odometer, so the odometers have to be
      // in one unit: raw, 1,609.34 km sorts after 1,001 mi even though the
      // kilometre reading is the earlier one.
      odo: convertDistance(fillUp.odometer, fillUp.unitSystem, "metric"),
    }))
    .sort((a, b) => (a.t !== b.t ? a.t - b.t : a.odo - b.odo))
    .map((entry) => entry.fillUp);
}

/**
 * Walks the fill-up history and works out what was actually consumed between
 * consecutive full tanks.
 *
 * The accounting follows the standard tank-to-tank method: fuel economy is
 * only measurable across an interval that starts and ends with a full tank.
 * Partials in between are accumulated and charged to the next full tank, so a
 * top-up does not corrupt the reading that follows it — and because this is
 * derived on every read, editing, deleting or backdating a record can never
 * leave a stale number behind.
 */
export function deriveChain(
  fillUps: FillUp[],
  displayUnit: UnitSystem,
): DerivedFillUp[] {
  const sorted = sortFillUps(fillUps);

  let lastFullOdo: number | null = null;
  let fuelSinceFull = 0;

  const derived: DerivedFillUp[] = [];

  for (const fillUp of sorted) {
    const odometer = convertDistance(
      fillUp.odometer,
      fillUp.unitSystem,
      displayUnit,
    );
    const volume = convertVolume(fillUp.volume, fillUp.unitSystem, displayUnit);
    const litres = convertVolume(fillUp.volume, fillUp.unitSystem, "metric");
    const isFullTank = !fillUp.isPartial;

    // The price the user actually paid per unit, in display units.
    //
    // `totalCost` is the money that left their account and `volume` is what
    // went in the tank, so their ratio is the real unit price — including any
    // discount, cash price or service fee they were actually charged. The
    // keypad's pricePerUnit is a different number whenever the user accepted
    // a receipt total instead of the multiplication.
    //
    // The cost is stored in the currency the user paid in and the volume in
    // the record's own unit system, so the ratio has to be built in the
    // record's own units and only then converted to the display system.
    const effectivePricePerUnit = convertPricePerUnit(
      effectivePricePerUnitIn(
        fillUp.totalCost,
        fillUp.volume,
        fillUp.pricePerUnit,
      ),
      fillUp.unitSystem,
      displayUnit,
    );

    let efficiency: number | null = null;
    let distance: number | null = null;
    let consumed: number | null = null;
    let odometerReset = false;

    if (!isFullTank) {
      // A partial only accumulates; it neither starts nor ends an interval.
      fuelSinceFull += volume;
    } else if (lastFullOdo === null) {
      // First full tank: nothing to measure against yet.
      //
      // Any fuel bought before it — a partial logged before the vehicle's
      // first full tank — is discarded here, because there is no baseline to
      // measure it against: the tank's contents when the vehicle was first
      // seen are unknown, so that fuel cannot be attributed to any interval.
      // The fuel still counts toward spend and volume; it is only the
      // ECONOMY that cannot include it.
      lastFullOdo = odometer;
      fuelSinceFull = 0;
    } else {
      // A reading that went BACKWARDS by more than the tolerance is an
      // odometer reset or a rollover, not a journey. Measuring across it
      // produces an economy figure that is wrong in a way no anomaly
      // detector can catch: after a rollover from 999,900 to 100,200 the
      // NEXT interval spans the entire 100,900-mile wrap and reports a
      // perfectly plausible 60 mpg, and after a reset to zero every
      // subsequent reading looks like a 50-mile trip.
      //
      // So the interval is ended here, without charging fuel to it, and the
      // record that closed it is flagged. The odometer reading is taken as
      // the new baseline, so the history after the reset is measured from
      // the reset rather than from the old base.
      if (odometer - lastFullOdo < 0 && isOdometerReset(odometer, lastFullOdo)) {
        odometerReset = true;
        lastFullOdo = odometer;
        fuelSinceFull = 0;
      } else {
        const span = odometer - lastFullOdo;
        const burn = fuelSinceFull + volume;
        // A span below half a display unit is a float-conversion artefact or
        // a mistyped odometer, not a journey. Reporting it would produce an
        // efficiency thousands of times worse than the vehicle is capable
        // of, and with no history yet the anomaly detector cannot catch it.
        if (span >= MIN_MEASURABLE_DISTANCE[displayUnit] && burn > 0) {
          distance = span;
          consumed = burn;
          efficiency =
            displayUnit === "imperial" ? span / burn : (burn / span) * 100;
        }
        lastFullOdo = odometer;
        fuelSinceFull = 0;
      }
    }

    derived.push({
      fillUp,
      odometer,
      volume,
      litres,
      pricePerUnit: convertPricePerUnit(
        fillUp.pricePerUnit,
        fillUp.unitSystem,
        displayUnit,
      ),
      effectivePricePerUnit,
      efficiency,
      distance,
      consumed,
      isFullTank,
      isAnomaly: odometerReset,
      anomalyReason: odometerReset ? "odometer_reset" : null,
      timestamp: timeOf(fillUp.date),
    });
  }

  markAnomalies(derived, displayUnit);
  return derived;
}

/**
 * Flags readings that disagree sharply with this vehicle's own recent history.
 *
 * A digit dropped from an odometer or a missed fill-up produces an economy
 * figure that is technically computable and completely wrong. Flagging is
 * better than hiding: the record still counts toward spend, and the user can
 * see why we distrust its economy number.
 */
function markAnomalies(derived: DerivedFillUp[], displayUnit: UnitSystem): void {
  const seen: number[] = [];
  for (const d of derived) {
    if (d.efficiency === null) continue;
    // An odometer reset was already flagged in deriveChain, and it carries a
    // different reason: the record is not wrong, the odometer really did go
    // backwards. Re-classifying it as a history anomaly would tell the user
    // to fix something that is not broken.
    if (d.anomalyReason === "odometer_reset") continue;
    if (seen.length >= 5) {
      const baseline = median(seen.slice(-12));
      if (baseline > 0) {
        const ratio = toMpg(d.efficiency, displayUnit) / baseline;
        d.isAnomaly = ratio < ANOMALY_LOW || ratio > ANOMALY_HIGH;
        if (d.isAnomaly) d.anomalyReason = "history";
      }
    }
    seen.push(toMpg(d.efficiency, displayUnit));
  }
}

/**
 * Whether an odometer that went backwards is a reset rather than noise.
 *
 * Relative, so it works in either unit system and at any magnitude: a
 * reading more than 1% below the previous one is a reset, anything less is a
 * typo or a small correction. A fixed distance threshold would misclassify
 * one of those two cases.
 */
function isOdometerReset(current: number, previous: number): boolean {
  if (previous <= 0) return true;
  return (previous - current) / previous > ODOMETER_RESET_TOLERANCE;
}

/**
 * The distance the chain actually covers, across odometer resets.
 *
 * `last - first` is the lifetime distance only while the odometer counts
 * up monotonically. After a reset to zero (50,000 -> 50,200 -> 100 -> 400)
 * that subtraction goes negative and clamps to zero, which silently
 * erases a whole history: cost-per-distance becomes null and the forecast
 * reports "not enough data" for four records.
 *
 * So the chain is walked in segments. A reading below the previous one
 * that `isOdometerReset` calls a reset closes the current segment and
 * starts a new one at that reading. A backwards reading that is NOT a
 * reset — a small correction — neither closes the segment nor adds
 * distance: the segment simply continues from its start. With no reset
 * in the history this is exactly last-minus-first, so nothing else moves.
 *
 * An isolated spike is skipped the same way a history anomaly is: an
 * interior reading far above its successor, by a margin `isOdometerReset`
 * would call a reset, while its predecessor is not above that successor
 * (`prev <= next < current`) — one mistyped reading between two that agree
 * with each other. A genuine reset is unaffected, because after a real
 * reset the predecessor IS above the successor (89,000, 90,000, 50, 400).
 * The last reading has no successor and cannot be judged, so it is left.
 */
export function trackedDistance(chain: DerivedFillUp[]): number {
  // A history anomaly is not a trusted odometer reading: a mistyped extra
  // digit (121000 between 12100 and 12400) would otherwise look exactly
  // like a reset on the way back down and close a segment at the typo,
  // inflating the lifetime distance by the whole spike. Skipping it
  // without moving `previous` or the segment keeps the walk on trusted
  // readings; a genuine reset carries "odometer_reset" and is unaffected.
  //
  // A partial fill-up can carry the same spike and never be flagged — it
  // has no economy figure for the anomaly detector to judge — so the
  // neighbour test below catches it on the trusted list instead.
  const trusted = chain.filter((d) => d.anomalyReason !== "history");
  if (trusted.length === 0) return 0;
  let total = 0;
  let segmentStart = trusted[0].odometer;
  let previous = trusted[0].odometer;
  for (let i = 1; i < trusted.length; i++) {
    const current = trusted[i].odometer;
    if (i < trusted.length - 1) {
      const next = trusted[i + 1].odometer;
      if (
        previous <= next &&
        next < current &&
        isOdometerReset(next, current)
      ) {
        continue;
      }
    }
    if (current < previous && isOdometerReset(current, previous)) {
      total += Math.max(0, previous - segmentStart);
      segmentStart = current;
    }
    previous = current;
  }
  total += Math.max(0, previous - segmentStart);
  return total;
}

/**
 * The distance a chain's spend actually covered.
 *
 * `trackedDistance(chain)` starts at the chain's first reading, but a
 * sliced range keeps its first measured tank's economy figure — measured
 * from a full tank before the range — and that tank's cost is in the
 * range's spend. Without adding the part of that interval lying before
 * the slice, cost per distance divides the range's spend by less distance
 * than its fuel covered.
 *
 * The lead-in is therefore the first entry that carries a distance, minus
 * the odometer span from the slice's first reading to that entry: when
 * the measured entry is the slice's first entry the span is 0 and its
 * whole interval is added (the old behaviour), and when the slice opens
 * on partials the part of the interval already inside the slice is not
 * counted twice. For a whole history the first measured interval starts
 * at the first reading, so the lead-in is 0 and lifetime figures do not
 * move. No lead-in is added when an odometer reset lies between the
 * slice start and that entry — the span across a reset is not distance
 * anyone drove on the slice's fuel.
 */
export function coveredDistance(chain: DerivedFillUp[]): number {
  const measuredIndex = chain.findIndex((d) => d.distance !== null);
  if (measuredIndex === -1) return trackedDistance(chain);
  const measured = chain[measuredIndex];
  const distance = measured?.distance ?? 0;
  const first = chain[0];
  const span = first === undefined ? 0 : (measured?.odometer ?? 0) - first.odometer;
  let resetBetween = false;
  for (let i = 1; i <= measuredIndex; i += 1) {
    const entry = chain[i];
    const previous = chain[i - 1];
    if (entry === undefined || previous === undefined) continue;
    if (entry.anomalyReason === "odometer_reset") resetBetween = true;
    if (
      entry.odometer < previous.odometer &&
      isOdometerReset(entry.odometer, previous.odometer)
    ) {
      resetBetween = true;
    }
  }
  const leadIn = resetBetween
    ? 0
    : Math.min(distance, Math.max(0, distance - span));
  return trackedDistance(chain) + leadIn;
}

/**
 * The price per unit actually paid, in the record's own unit system.
 *
 * `totalCost / volume` — the money that left the account over what went in
 * the tank. Falls back to the keypad's unit price when the record has no
 * usable total.
 *
 * A total of ZERO is not a usable total: a fill-up that cost nothing has no
 * price to report, and dividing zero by the volume would report a price of
 * zero, which would then drag the average price down for the whole history.
 * So a zero total falls back to the keypad's unit price, which is at least
 * the number the user typed for the price.
 */
function effectivePricePerUnitIn(
  totalCost: number,
  volume: number,
  fallback: number,
): number {
  if (Number.isFinite(totalCost) && totalCost > 0 && volume > 0) {
    return totalCost / volume;
  }
  return fallback;
}

function toMpg(value: number, unit: UnitSystem): number {
  return unit === "imperial" ? value : l100kmToMpg(value);
}

/**
 * How many trustworthy readings make a history rather than a coincidence.
 *
 * Below this the app says "not enough data yet" rather than printing a
 * number, because a mean of two readings is a coincidence wearing a
 * decimal point.
 */
export const MIN_INTERVALS_FOR_AN_AVERAGE = 3;

/**
 * The baseline every comparison in the app is measured against.
 *
 * `computeStats.averageEfficiency` is a distance-weighted mean over every
 * entry that has a reading — including the ones `markAnomalies` flagged. A
 * dropped odometer digit produces an economy figure that is computable,
 * completely wrong, and heavy enough to drag the mean down with it. The
 * dashboard refuses to rank an anomaly and the history card refuses to
 * compare one, so averaging those same readings in here would quietly undo
 * both cautions and present the result as "your usual".
 *
 * Hence: the same aggregation, over the trustworthy subset, and null until
 * that subset is a history rather than a coincidence.
 *
 * This lives here, in the pure domain layer, because two screens were
 * answering "what is this vehicle's usual tank?" with two different
 * definitions — the dashboard excluded anomalies and demanded three
 * readings, while the log form's "did you miss a fill-up?" warning included
 * anomalies and demanded two. The warning could therefore fire on a history
 * the dashboard considered too short to have a "usual" at all.
 */
export function trustedAverageEfficiency(
  chain: DerivedFillUp[],
  unitSystem: UnitSystem,
): number | null {
  let measured = 0;
  let distance = 0;
  let fuel = 0;
  for (const d of chain) {
    if (d.efficiency === null || d.isAnomaly) continue;
    if (d.distance === null || d.consumed === null) continue;
    measured += 1;
    distance += d.distance;
    fuel += d.consumed;
  }
  if (measured < MIN_INTERVALS_FOR_AN_AVERAGE) return null;
  if (distance <= 0 || fuel <= 0) return null;
  return unitSystem === "imperial" ? distance / fuel : (fuel / distance) * 100;
}

/**
 * The typical distance between full tanks, over the readings worth trusting.
 *
 * Used by the log form to notice a possible missed fill-up. It shares the
 * trustworthiness rules of `trustedAverageEfficiency` — anomalies excluded,
 * a minimum sample size — so the warning and the dashboard's "your usual"
 * are measured against the same history and cannot disagree about what
 * normal is.
 */
export function trustedAverageFillDistance(
  chain: DerivedFillUp[],
): number | null {
  const gaps: number[] = [];
  let previousOdometer: number | null = null;
  let previousTrusted = false;
  for (const d of chain) {
    if (!d.isFullTank) continue;
    // A reset tank is flagged, but its odometer is the new baseline the
    // rest of the history is measured from, so a gap measured FROM it is
    // real. A history anomaly's odometer may be the wrong reading itself,
    // so neither adjacent gap counts. Either way the previous reading
    // advances on EVERY full tank: skipping an anomalous tank without
    // advancing would measure the next gap across two tanks (600 instead
    // of 300), and skipping a reset would make the first gap after it
    // negative and lose it.
    const trusted = !d.isAnomaly || d.anomalyReason === "odometer_reset";
    if (previousOdometer !== null && trusted && previousTrusted) {
      const gap = d.odometer - previousOdometer;
      if (gap > 1) gaps.push(gap);
    }
    previousOdometer = d.odometer;
    previousTrusted = trusted;
  }
  if (gaps.length < MIN_INTERVALS_FOR_AN_AVERAGE) return null;
  return gaps.reduce((a, b) => a + b, 0) / gaps.length;
}

/**
 * The mean number of days between full tanks.
 *
 * One definition, used by the Stats screen and by the fill-up forecast, so
 * the two cannot report different numbers for the same history. They used
 * to: the forecast measured the gap to whichever record came before — so a
 * top-up in the middle of a tank cycle split one interval into two — while
 * the stats measured full tank to full tank. The same records produced
 * "14 days" on one screen and "9 days" on another, and the due-date
 * reminder was built from the smaller one, so the user was told to refuel
 * sooner than they needed to.
 *
 * The interval is the gap between consecutive FULL tanks. A partial fill-up
 * is not a tank, so it cannot define one.
 *
 * The wall-clock gap is counted even when the odometer reading cannot be
 * trusted — a reset or an unmeasurable span makes the DISTANCE unreliable,
 * but the time between two full tanks is still a fact about the user's
 * driving. And a gap of zero days is not an interval: two full tanks
 * recorded on the same day are a duplicate, not a tank cycle.
 */
export function averageFillIntervalDays(
  chain: DerivedFillUp[],
): number | null {
  const intervals: number[] = [];
  let previousFullTank: DerivedFillUp | null = null;
  for (const d of chain) {
    if (!d.isFullTank) continue;
    if (previousFullTank) {
      const days = (d.timestamp - previousFullTank.timestamp) / MS_PER_DAY;
      if (days > 0) intervals.push(days);
    }
    previousFullTank = d;
  }
  if (intervals.length === 0) return null;
  return round(intervals.reduce((a, b) => a + b, 0) / intervals.length);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function convertPricePerUnit(
  price: number,
  from: UnitSystem,
  to: UnitSystem,
): number {
  if (from === to) return price;
  // $/gal <-> $/L. 1 gal = L_PER_GAL litres.
  return from === "imperial" ? price / L_PER_GAL : price * L_PER_GAL;
}

export interface FuelStats {
  /** Distance-weighted (harmonic) mean, in display units. */
  averageEfficiency: number | null;
  lastEfficiency: number | null;
  bestEfficiency: number | null;
  worstEfficiency: number | null;
  medianEfficiency: number | null;
  totalSpent: number;
  /**
   * Every litre or gallon bought, including fuel bought but not yet burned.
   */
  totalVolume: number;
  /**
   * The fuel that was actually charged to a measured interval.
   *
   * `totalVolume` is all the fuel bought; this is the fuel that an economy
   * figure was computed from. They differ at the end of a tank cycle: a
   * trailing partial's fuel has been bought and paid for, but no interval
   * has closed over it yet, so it is in `totalVolume` and not here.
   *
   * Both are exposed because a fuel app says "you spent $X on Y gallons" and
   * "your car does Z miles per gallon" and those are two different
   * populations. Which one the UI shows is a product decision; the point is
   * that the number is available and named.
   */
  measuredVolume: number;
  totalDistance: number;
  fillUpCount: number;
  /** Volume-weighted mean price, in display units. */
  avgPricePerUnit: number | null;
  costPerDistance: number | null;
  /** Cost per unit distance, in display units. */
  co2Kg: number;
  lastFillUpDate: string | null;
  daysSinceLastFillUp: number | null;
  /** Mean days between full tanks. */
  avgFillIntervalDays: number | null;
  /** Mean distance between full tanks, display units. */
  avgFillDistance: number | null;
  /** Volume of the most recent full tank, display units. */
  lastFullVolume: number | null;
  partialCount: number;
}

export const EMPTY_STATS: FuelStats = {
  averageEfficiency: null,
  lastEfficiency: null,
  bestEfficiency: null,
  worstEfficiency: null,
  medianEfficiency: null,
  totalSpent: 0,
  totalVolume: 0,
  measuredVolume: 0,
  totalDistance: 0,
  fillUpCount: 0,
  avgPricePerUnit: null,
  costPerDistance: null,
  co2Kg: 0,
  lastFillUpDate: null,
  daysSinceLastFillUp: null,
  avgFillIntervalDays: null,
  avgFillDistance: null,
  lastFullVolume: null,
  partialCount: 0,
};

function round(n: number, places = 1): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

export function computeStats(
  derived: DerivedFillUp[],
  displayUnit: UnitSystem,
  kgPerLitre = 2.31,
  now: number = Date.now(),
): FuelStats {
  if (derived.length === 0) return EMPTY_STATS;

  let totalSpent = 0;
  let totalVolume = 0;
  let co2Kg = 0;
  let partialCount = 0;

  // Economy is aggregated as total distance over total fuel, NOT as the mean
  // of per-tank ratios. A short tank and a long tank carry very different
  // weights; averaging the ratios lets one 5-mile top-up swing the "average"
  // as hard as a 400-mile tank, which is why the arithmetic mean of per-tank
  // MPG misleads.
  let measuredDistance = 0;
  let measuredFuel = 0;
  // deriveChain already normalises every value to the display unit, so these
  // are directly comparable and need no further conversion.
  const efficiencies: number[] = [];
  const fillDistances: number[] = [];

  let priceWeighted = 0;
  let priceWeight = 0;

  for (const d of derived) {
    const f = d.fillUp;
    if (Number.isFinite(f.totalCost)) totalSpent += f.totalCost;
    totalVolume += d.volume;
    // Litres, not display volume: the factor is per litre, and multiplying a
    // display-unit volume by it would count a metric user's litres as gallons.
    co2Kg += d.litres * kgPerLitre;
    if (d.isFullTank) {
      // The price actually paid, not the keypad's unit price. This is the
      // same number the station table and the ownership card use, so the app
      // cannot show two different averages for the same records.
      //
      // A record with no usable price (an imported row with empty money
      // cells) is not a free fill-up, so it stays out of the price average;
      // it still counts toward spend, volume and the fill-up count above.
      if (d.effectivePricePerUnit > 0) {
        priceWeighted += d.effectivePricePerUnit * d.volume;
        priceWeight += d.volume;
      }
    } else {
      partialCount++;
    }

    if (d.efficiency !== null) {
      efficiencies.push(d.efficiency);
      if (d.distance !== null && d.consumed !== null) {
        measuredDistance += d.distance;
        measuredFuel += d.consumed;
        fillDistances.push(d.distance);
      }
    }
  }

  const totalDistance = coveredDistance(derived);

  const last = derived[derived.length - 1];
  const lastEfficiency =
    efficiencies.length > 0 ? efficiencies[efficiencies.length - 1] : null;
  // Guards on the LAST record: the first being in the past says nothing
  // about the latest fill-up, and a future-dated latest record would
  // otherwise clamp to a confident "0 days since".
  //
  // Whole CALENDAR days between the last fill-up's local date and today's
  // local date, the way calendarTrigger counts them: flooring elapsed
  // milliseconds reads a fill-up two calendar dates ago as one day across
  // a spring-forward change, because that second day had 23 hours in it.
  let daysSince: number | null = null;
  if (last.timestamp <= now) {
    const lastDate = new Date(last.timestamp);
    const lastMidnight = new Date(
      lastDate.getFullYear(),
      lastDate.getMonth(),
      lastDate.getDate(),
    ).getTime();
    const nowDate = new Date(now);
    const todayMidnight = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
    ).getTime();
    daysSince = Math.max(
      0,
      Math.round((todayMidnight - lastMidnight) / MS_PER_DAY),
    );
  }

  const averageEfficiency =
    measuredFuel > 0
      ? displayUnit === "imperial"
        ? measuredDistance / measuredFuel
        : (measuredFuel / measuredDistance) * 100
      : null;

  const lastFull = [...derived].reverse().find((d) => d.isFullTank);

  return {
    averageEfficiency: averageEfficiency === null ? null : round(averageEfficiency),
    lastEfficiency: lastEfficiency === null ? null : round(lastEfficiency),
    // "Best" is the end of the scale that is good in the display unit:
    // the largest mpg, or the smallest L/100km. Taking max/min blindly
    // swapped the two for every metric user.
    bestEfficiency:
      efficiencies.length === 0
        ? null
        : round(
            isHigherBetter(displayUnit)
              ? Math.max(...efficiencies)
              : Math.min(...efficiencies),
          ),
    worstEfficiency:
      efficiencies.length === 0
        ? null
        : round(
            isHigherBetter(displayUnit)
              ? Math.min(...efficiencies)
              : Math.max(...efficiencies),
          ),
    medianEfficiency:
      efficiencies.length === 0 ? null : round(median(efficiencies)),
    totalSpent,
    totalVolume,
    measuredVolume: round(measuredFuel, 2),
    totalDistance: round(totalDistance),
    fillUpCount: derived.length,
    avgPricePerUnit:
      priceWeight > 0 ? round(priceWeighted / priceWeight, 3) : null,
    costPerDistance:
      totalDistance > 0 ? round(totalSpent / totalDistance, 3) : null,
    co2Kg: round(co2Kg, 1),
    lastFillUpDate: last.fillUp.date,
    daysSinceLastFillUp: daysSince,
    avgFillIntervalDays:
      averageFillIntervalDays(derived),
    avgFillDistance:
      fillDistances.length > 0
        ? round(
            fillDistances.reduce((a, b) => a + b, 0) / fillDistances.length,
          )
        : null,
    lastFullVolume: lastFull ? round(lastFull.volume, 2) : null,
    partialCount,
  };
}



export interface MonthlyBucket {
  /** YYYY-MM */
  key: string;
  label: string;
  cost: number;
  volume: number;
  distance: number;
  count: number;
}

export interface DuplicateFillUp {
  /** The id of the record that appears to be a duplicate. */
  id: string;
  /** The id of the record it duplicates. */
  ofId: string;
  /** The date both records share. */
  date: string;
}

/**
 * Fill-ups that look like the same entry recorded twice.
 *
 * There is no automatic deletion, because there is no way to be sure: a user
 * who genuinely filled twice on the same day, at the same odometer, for the
 * same volume, has done something rare but not impossible. So this is a
 * WARNING, surfaced to the user, and the records keep counting toward spend
 * until the user acts.
 *
 * The match is deliberately strict -- same vehicle, same date, same odometer,
 * same volume -- because a looser rule would flag a legitimate pair of
 * top-ups. The odometer is what makes it a duplicate rather than two
 * visits: two fills at the same odometer reading are the same visit.
 */
export function findDuplicateFillUps(
  derived: DerivedFillUp[],
): DuplicateFillUp[] {
  const seen = new Map<string, DerivedFillUp>();
  const duplicates: DuplicateFillUp[] = [];
  for (const d of derived) {
    const key = [
      d.fillUp.vehicleId,
      d.fillUp.date,
      d.odometer.toFixed(3),
      d.volume.toFixed(3),
    ].join("|");
    const previous = seen.get(key);
    if (previous === undefined) {
      seen.set(key, d);
      continue;
    }
    duplicates.push({
      id: d.fillUp.id,
      ofId: previous.fillUp.id,
      date: d.fillUp.date,
    });
  }
  return duplicates;
}

/**
 * Whether a fill-up is dated in the future.
 *
 * The calendar disables future days in the picker, but an IMPORTED backup can
 * carry a future date and it is accepted. A future record has no odometer
 * reading behind it, so it cannot be measured against, and it skews the
 * fill interval and the forecast.
 *
 * This is a warning rather than a rejection: a user travelling east across
 * a date line, or who plans a fill-up ahead of time, has a legitimate reason
 * for a date that is "tomorrow" in the app's timezone.
 */
export function isFutureDated(
  date: string,
  now: number = Date.now(),
): boolean {
  const parsed = parseIsoDate(date);
  if (!parsed) return false;
  // A fill-up is dated with a CALENDAR DAY, so the comparison is between
  // calendar days, not between instants.
  //
  // Today is never "in the future" — however late the user logs it, and
  // however early in the day it is. Tomorrow always is. Comparing the
  // record's day against the current instant gets both of those wrong: a
  // record dated today reads as future until midnight, and a record dated
  // tomorrow reads as past for the first second of the day.
  const today = new Date(now);
  const startOfToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  ).getTime();
  return parsed.getTime() > startOfToday;
}

export interface StationPricePoint {
  /** The stored calendar date of the fill-up. */
  date: string;
  /** The price per unit actually paid, in display units. */
  price: number;
  /** The volume bought, in display units. */
  volume: number;
  /** The money paid, in the user's currency. */
  cost: number;
}

/**
 * The price history of one station, oldest first.
 *
 * A station's AVERAGE tells the user what that station costs. A station's
 * HISTORY tells them whether it is getting more expensive, and whether the
 * gap between two stations is widening -- which is the thing a user is
 * actually trying to work out when they ask "where should I fill up?".
 *
 * The data was already collected: the station name is on every fill-up, and
 * the price paid is on every fill-up. This only groups them.
 */
export function stationPriceHistory(
  derived: DerivedFillUp[],
  station: string,
): StationPricePoint[] {
  const target = station.trim().toLowerCase();
  const points: StationPricePoint[] = [];
  for (const d of derived) {
    const name = d.fillUp.station?.trim();
    if (!name || name.toLowerCase() !== target) continue;
    // A record with no usable price is not a zero-price observation.
    if (!(d.effectivePricePerUnit > 0)) continue;
    points.push({
      date: d.fillUp.date,
      price: d.effectivePricePerUnit,
      volume: d.volume,
      cost: Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0,
    });
  }
  return points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * How much a station's price has moved, and how much of that is trend rather
 * than noise.
 *
 * The split is by half the range: if the first half of the history and the
 * second half differ by more than the typical variation, the price moved. A
 * station that is just noisy reads as "steady", which is the honest answer.
 */
export interface StationPriceTrend {
  /** The average price over the first half of the history. */
  earlier: number;
  /** The average price over the second half. */
  later: number;
  /** later - earlier. Positive means it got more expensive. */
  change: number;
  /** Whether the change is larger than the noise in the history. */
  isTrend: boolean;
}

export function stationPriceTrend(
  points: StationPricePoint[],
): StationPriceTrend | null {
  if (points.length < 4) return null;
  const midpoint = Math.floor(points.length / 2);
  const earlier = points.slice(0, midpoint);
  const later = points.slice(midpoint);
  if (earlier.length === 0 || later.length === 0) return null;

  const mean = (list: StationPricePoint[]): number =>
    list.reduce((sum, p) => sum + p.price, 0) / list.length;
  const earlierMean = mean(earlier);
  const laterMean = mean(later);

  // The noise is how much the individual prices differ from their own
  // average. If the change is no bigger than that, it is variation, not a
  // trend, and saying "the price is rising" would be inventing a story.
  const spread = (list: StationPricePoint[], avg: number): number => {
    if (list.length === 0) return 0;
    const total = list.reduce((sum, p) => sum + Math.abs(p.price - avg), 0);
    return total / list.length;
  };
  const noise = (spread(earlier, earlierMean) + spread(later, laterMean)) / 2;
  const change = laterMean - earlierMean;

  return {
    earlier: round(earlierMean, 3),
    later: round(laterMean, 3),
    change: round(change, 3),
    isTrend: Math.abs(change) > noise,
  };
}

/** Monthly totals, oldest first, with empty months filled in so a chart never lies about a gap. */
export function bucketByMonth(
  derived: DerivedFillUp[],
  months: number,
  now: number = Date.now(),
): MonthlyBucket[] {
  if (months <= 0) return [];
  const buckets = new Map<string, MonthlyBucket>();

  const cursor = new Date(now);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    buckets.set(key, {
      key,
      label: formatShortMonth(d),
      cost: 0,
      volume: 0,
      distance: 0,
      count: 0,
    });
  }

  for (const d of derived) {
    // Keyed from the stored calendar date, not from the timestamp: deriving the
    // month from a UTC instant and reading it back with a local getter is what
    // put a 1 January fill-up into December for anyone west of UTC.
    const key = monthKeyOf(d.fillUp.date);
    if (key === null) continue;
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.cost += Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0;
    bucket.volume += d.volume;
    bucket.distance += d.distance ?? 0;
    bucket.count += 1;
  }

  return [...buckets.values()];
}

/** Centred moving average; nulls are skipped so gaps do not poison the window. */
export function movingAverage(
  values: (number | null)[],
  window: number,
): (number | null)[] {
  const half = Math.max(0, Math.floor((window - 1) / 2));
  return values.map((_, i) => {
    const slice = values.slice(
      Math.max(0, i - half),
      Math.min(values.length, i + half + 1),
    );
    const nums = slice.filter((v): v is number => v !== null && Number.isFinite(v));
    if (nums.length === 0) return null;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  });
}

export interface StationSummary {
  station: string;
  count: number;
  totalVolume: number;
  totalCost: number;
  /**
   * The price per unit the user paid here, on the same basis as
   * `computeStats.avgPricePerUnit`: the volume-weighted mean of the price
   * actually paid, over full-tank fills.
   */
  avgPricePerUnit: number;
  /** The cheapest unit price paid at this station, on the same basis. */
  lowestPrice: number;
  /** The dearest unit price paid at this station, on the same basis. */
  highestPrice: number;
}

export function summariseStations(
  derived: DerivedFillUp[],
  limit = 8,
): StationSummary[] {
  // Keyed by the trimmed lower-case name — the same key
  // `stationPriceHistory` matches on — so "Shell" and "shell" are one
  // station, not two cards carrying the same trend. The first-seen
  // trimmed spelling is the one displayed.
  const map = new Map<
    string,
    { station: string; vols: number[]; costs: number[]; pricedVols: number[]; pricedPrices: number[]; fullPricedVols: number[]; fullPricedPrices: number[] }
  >();

  for (const d of derived) {
    const name = d.fillUp.station?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const entry = map.get(key) ?? {
      station: name,
      vols: [],
      costs: [],
      pricedVols: [],
      pricedPrices: [],
      fullPricedVols: [],
      fullPricedPrices: [],
    };
    entry.vols.push(d.volume);
    entry.costs.push(Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0);
    // The unit price the user actually paid on that day, in display units —
    // the same source the average is computed from.
    //
    // These used to be different numbers: the range came from the keypad's
    // price per unit and the average from totalCost / volume, so a station
    // card could read "average $3.00/gal, range $4.00-$4.00" — an average
    // outside its own stated range.
    //
    // A record with no usable price is not a free fill-up, so it is left
    // out of every price figure below; its volume and cost still count.
    if (d.effectivePricePerUnit > 0) {
      entry.pricedVols.push(d.volume);
      entry.pricedPrices.push(d.effectivePricePerUnit);
      if (d.isFullTank) {
        entry.fullPricedVols.push(d.volume);
        entry.fullPricedPrices.push(d.effectivePricePerUnit);
      }
    }
    map.set(key, entry);
  }

  const out: StationSummary[] = [];
  for (const { station, vols, costs, pricedVols, pricedPrices, fullPricedVols, fullPricedPrices } of map.values()) {
    const totalVolume = vols.reduce((a, b) => a + b, 0);
    const totalCost = costs.reduce((a, b) => a + b, 0);
    if (totalVolume <= 0) continue;
    // The price statistics are taken over full-tank fills, which is the same
    // population `computeStats.avgPricePerUnit` uses. A station where the
    // user only ever topped up would otherwise report no price at all, so
    // those fall back to every priced fill at that station.
    const priceVols = fullPricedVols.length > 0 ? fullPricedVols : pricedVols;
    const priceList = fullPricedPrices.length > 0 ? fullPricedPrices : pricedPrices;
    const priceWeight = priceVols.reduce((a, b) => a + b, 0);
    const avgPrice =
      priceWeight > 0
        ? priceList.reduce((sum, price, i) => sum + price * priceVols[i], 0) /
          priceWeight
        : 0;
    out.push({
      station,
      count: vols.length,
      totalVolume: round(totalVolume, 2),
      totalCost: round(totalCost, 2),
      avgPricePerUnit: round(avgPrice, 3),
      lowestPrice: priceList.length > 0 ? round(Math.min(...priceList), 3) : 0,
      highestPrice: priceList.length > 0 ? round(Math.max(...priceList), 3) : 0,
    });
  }

  return out.sort((a, b) => b.totalVolume - a.totalVolume).slice(0, limit);
}

export function summariseGrades(
  derived: DerivedFillUp[],
): { grade: FuelGrade; count: number; totalVolume: number; avgPricePerUnit: number }[] {
  // Volume-weighted over `effectivePricePerUnit` — the price actually
  // paid (domain rule 6), not raw totalCost over volume. A zero total
  // falls back to the keypad price inside `effectivePricePerUnit`, so
  // summing raw totals here would drag a grade carrying one zero-total
  // fill-up to half its real price while every other screen disagrees.
  const map = new Map<FuelGrade, { volume: number; pricedVolume: number; weightedPrice: number; count: number }>();
  for (const d of derived) {
    const grade = d.fillUp.fuelGrade;
    if (!grade) continue;
    const e = map.get(grade) ?? { volume: 0, pricedVolume: 0, weightedPrice: 0, count: 0 };
    e.volume += d.volume;
    // A record with no usable price does not dilute the grade's average,
    // but its volume and count still describe what was bought.
    if (d.effectivePricePerUnit > 0) {
      e.pricedVolume += d.volume;
      e.weightedPrice += d.effectivePricePerUnit * d.volume;
    }
    e.count += 1;
    map.set(grade, e);
  }
  return [...map.entries()]
    .map(([grade, e]) => ({
      grade,
      count: e.count,
      totalVolume: round(e.volume, 2),
      avgPricePerUnit: e.pricedVolume > 0 ? round(e.weightedPrice / e.pricedVolume, 3) : 0,
    }))
    .sort((a, b) => b.totalVolume - a.totalVolume);
}

export interface OwnershipCost {
  fuel: number;
  maintenance: number;
  total: number;
  fuelPerDistance: number | null;
  maintenancePerDistance: number | null;
  totalPerDistance: number | null;
}

/** What the vehicle actually costs to run, per unit of distance. */
export function computeOwnership(
  derived: DerivedFillUp[],
  records: MaintenanceRecord[],
): OwnershipCost {
  const fuel = derived.reduce(
    (s, d) => s + (Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0),
    0,
  );
  const maintenance = records.reduce(
    (s, r) => s + (Number.isFinite(r.cost) ? (r.cost as number) : 0),
    0,
  );
  const totalDistance = coveredDistance(derived);
  return {
    fuel: round(fuel, 2),
    maintenance: round(maintenance, 2),
    total: round(fuel + maintenance, 2),
    fuelPerDistance: totalDistance > 0 ? round(fuel / totalDistance, 3) : null,
    maintenancePerDistance:
      totalDistance > 0 ? round(maintenance / totalDistance, 3) : null,
    totalPerDistance:
      totalDistance > 0 ? round((fuel + maintenance) / totalDistance, 3) : null,
  };
}

export interface DueService extends MaintenanceReminder {
  status: "overdue" | "due_soon" | "ok" | "unknown";
  remaining: number | null;
  percentUsed: number | null;
  nextDueOdometer: number;
  /**
   * The next calendar due date as a YYYY-MM-DD calendar date, or null when
   * the reminder carries no usable calendar trigger. A date that does not
   * exist (2026-02-30) yields null rather than a rolled-over date — there
   * is no calendar promise to report.
   */
  nextDueDate: string | null;
  /**
   * Whole calendar days from today until `nextDueDate` — negative when
   * past due — or null with it. Both sides are local calendar dates, so
   * "due today" is 0 however late in the day it is read.
   */
  daysUntilDue: number | null;
  /** Which trigger produced `status`; null when neither can be read. */
  dueBy: "distance" | "calendar" | null;
}

type DueStatus = DueService["status"];

/** More urgent means a smaller rank; unknown is the least urgent of all. */
const STATUS_RANK: Record<DueStatus, number> = {
  overdue: 0,
  due_soon: 1,
  ok: 2,
  unknown: 3,
};

/**
 * The calendar trigger of a reminder, on the same thresholds the
 * maintenance screen has always used: past the date is overdue, within
 * 30 days is due soon (the first 14 of them "due now" in that screen's
 * wording), beyond that it is fine. Both dates are local calendar
 * dates — anchored to local midnight and rounded, so a 23- or 25-hour
 * DST day still counts as one day.
 */
function calendarTrigger(
  reminder: MaintenanceReminder,
  now: number,
): { nextDueDate: string | null; daysUntilDue: number | null; status: DueStatus | null } {
  if (reminder.intervalMonths === undefined || !reminder.lastServiceDate) {
    return { nextDueDate: null, daysUntilDue: null, status: null };
  }
  const next = addMonths(reminder.lastServiceDate, reminder.intervalMonths);
  if (next === null) {
    return { nextDueDate: null, daysUntilDue: null, status: null };
  }
  const nowDate = new Date(now);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const daysUntilDue = Math.round(
    (next.getTime() - startOfToday.getTime()) / MS_PER_DAY,
  );
  const status: DueStatus =
    daysUntilDue < 0 ? "overdue" : daysUntilDue <= 30 ? "due_soon" : "ok";
  return { nextDueDate: todayIso(next), daysUntilDue, status };
}

/**
 * The one due-status rule: distance and calendar combined.
 *
 * `status` is the MORE URGENT of the two triggers — whichever comes
 * first is the one that will actually catch the user out — and `dueBy`
 * says which one it was, so a screen can say WHY an item is due instead
 * of showing a distance figure for an item that is overdue by date.
 *
 * An unknown distance reading is not a reason to hide a calendar
 * deadline already in the past, so the calendar carries the status on
 * its own when the odometer cannot be read. A reminder with no calendar
 * fields behaves exactly as the distance-only rule always did.
 */
export function evaluateReminders(
  reminders: MaintenanceReminder[],
  currentOdometer: number | null,
  currentUnit: UnitSystem,
  now: number = Date.now(),
): DueService[] {
  return reminders.map((reminder) => {
    const nextDueOdometer = reminder.lastServiceOdometer + reminder.intervalDistance;
    const calendar = calendarTrigger(reminder, now);

    let distanceStatus: DueStatus = "unknown";
    let remaining: number | null = null;
    let percentUsed: number | null = null;

    if (currentOdometer !== null) {
      const current = convertDistance(
        currentOdometer,
        currentUnit,
        reminder.unitSystem,
      );
      const distanceRemaining = nextDueOdometer - current;
      // A reading further ahead than the whole interval means the odometer was
      // reset or the unit changed. Reporting that as "overdue" would be a lie, so
      // treat it as unknown rather than crying wolf.
      if (distanceRemaining <= reminder.intervalDistance) {
        remaining = distanceRemaining;
        const traveled = current - reminder.lastServiceOdometer;
        percentUsed =
          reminder.intervalDistance > 0
            ? Math.min(100, Math.max(0, (traveled / reminder.intervalDistance) * 100))
            : null;
        distanceStatus =
          remaining <= 0
            ? "overdue"
            : remaining <= reminder.intervalDistance * 0.15
              ? "due_soon"
              : "ok";
      }
    }

    let status = distanceStatus;
    let dueBy: DueService["dueBy"] = distanceStatus === "unknown" ? null : "distance";
    if (
      calendar.status !== null &&
      STATUS_RANK[calendar.status] <= STATUS_RANK[distanceStatus]
    ) {
      status = calendar.status;
      dueBy = "calendar";
    }

    return {
      ...reminder,
      status,
      remaining,
      percentUsed,
      nextDueOdometer,
      nextDueDate: calendar.nextDueDate,
      daysUntilDue: calendar.daysUntilDue,
      dueBy,
    };
  });
}
