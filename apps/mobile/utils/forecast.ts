import {
  averageFillIntervalDays,
  MIN_INTERVALS_FOR_AN_AVERAGE,
  trackedDistance,
  type DerivedFillUp,
} from "@/utils/analytics";
import { formatMonthDay } from "@/utils/intl";
import { formatNumber } from "@/utils/localeNumber";

/**
 * "When am I due next, and what will it cost?"
 *
 * Derived from the user's own history rather than a fixed assumption, and it
 * states its own confidence: with two fill-ups a projection is a guess, and
 * the UI is told so rather than being handed a confident number.
 */

const MS_PER_DAY = 86_400_000;

export interface ForecastResult {
  /** Distance covered per day, averaged over the whole history. */
  avgDailyDistance: number | null;
  avgFillUpIntervalDays: number | null;
  avgFillUpVolume: number | null;
  avgPricePerUnit: number | null;
  daysUntilNextFillUp: number | null;
  nextFillUpDate: Date | null;
  estimatedCost: number | null;
  estimatedVolume: number | null;
  /** Distance remaining before the next fill-up, from the last reading. */
  distanceRemaining: number | null;
  /**
   * How much fuel is left in the tank, as a fraction of capacity, and the
   * range that implies.
   *
   * Null when the vehicle has no tank size recorded, or when the history
   * cannot say how much fuel is in the tank — which is the case until the
   * first full tank is followed by another one.
   */
  fuelLevel: number | null;
  /** The range the remaining fuel represents, in display units. */
  rangeRemaining: number | null;
  hasEnoughData: boolean;
  /**
   * 0 = nothing logged, 1 = fewer measured intervals than a history,
   * 2 = at least as many measured intervals as `trustedAverageEfficiency`
   * demands before it will name a usual.
   */
  confidence: 0 | 1 | 2;
}

const EMPTY: ForecastResult = {
  avgDailyDistance: null,
  avgFillUpIntervalDays: null,
  avgFillUpVolume: null,
  avgPricePerUnit: null,
  daysUntilNextFillUp: null,
  nextFillUpDate: null,
  estimatedCost: null,
  estimatedVolume: null,
  distanceRemaining: null,
  fuelLevel: null,
  rangeRemaining: null,
  hasEnoughData: false,
  confidence: 0,
};

export function computeForecast(
  chain: DerivedFillUp[],
  now: number = Date.now(),
  tankCapacity: number | null = null,
): ForecastResult {
  if (chain.length < 2) return EMPTY;

  const first = chain[0].timestamp;
  const last = chain[chain.length - 1].timestamp;
  const spanDays = (last - first) / MS_PER_DAY;
  // Tracked across resets, not last-minus-first: after a reset that
  // subtraction goes negative and a real history read as "not enough data".
  const totalDistance = trackedDistance(chain);
  if (spanDays <= 0 || totalDistance <= 0) return EMPTY;

  const avgDailyDistance = totalDistance / spanDays;

  // The interval between FULL TANKS, not between consecutive records, and
  // the same shared definition the Stats screen reads.
  //
  // A partial fill-up is not a tank, so it cannot define a fill interval.
  // This used to measure the gap to whichever record happened to come
  // before, so a top-up in the middle of a tank cycle split one interval
  // into two and the mean came out too small — and this is the number the
  // "next fill-up" date and the reminder notification are built from, so
  // the user was told to refuel sooner than they needed to.
  //
  // The same history produced a second value elsewhere: `computeStats`
  // reported the full-tank-to-full-tank mean, so the Stats screen's "Between
  // tanks" and this card's "Between tanks" disagreed for the same records.
  // One definition per named statistic, measured over the same population.
  const avgFillUpIntervalDays = averageFillIntervalDays(chain);

  const fullTanks = chain.filter((d) => d.isFullTank);
  // A history-flagged tank's volume is the suspect reading itself — a typo
  // there would name a "usual fill" nobody buys. A priceless tank stays in:
  // its volume was genuinely bought, only its price is missing.
  const volumes = fullTanks
    .filter((d) => d.anomalyReason !== "history")
    .map((d) => d.volume);
  const avgFillUpVolume =
    volumes.length > 0
      ? volumes.reduce((a, b) => a + b, 0) / volumes.length
      : null;

  // Volume-weighted, so one expensive small fill cannot skew the estimate.
  //
  // The price is the one actually PAID — the same figure the dashboard's
  // "average price" and the station table use. The keypad's unit price was
  // used here, so a user who accepted receipt totals got a forecast priced
  // off numbers the rest of the app does not show.
  //
  // A full tank with no usable price — an imported fill-up with no price —
  // is not a free fill-up, so it stays out of this average's numerator and
  // weight alike; otherwise it halves the estimated cost on the forecast
  // card and in the reminder notification. It stays in the volume average
  // above: the fuel was bought whether or not its price was recorded.
  const pricedFullTanks = fullTanks.filter(
    (d) => d.effectivePricePerUnit > 0,
  );
  const priceWeight = pricedFullTanks.reduce((a, d) => a + d.volume, 0);
  const avgPricePerUnit =
    priceWeight > 0
      ? pricedFullTanks.reduce(
          (s, d) => s + d.effectivePricePerUnit * d.volume,
          0,
        ) / priceWeight
      : null;

  // The countdown runs from the last FULL TANK, because the interval it is
  // counting down is full tank to full tank.
  //
  // It used to run from the last record of any kind, so a top-up reset the
  // clock: the user was told the next fill-up was due in the full number of
  // days again, on the day they had just topped up. The "between tanks"
  // figure and the "days until" countdown then described different windows.
  const lastFullTank = fullTanks.length > 0 ? fullTanks[fullTanks.length - 1] : null;
  // A last full tank dated after today has not happened yet on the
  // calendar the countdown runs on. Clamping its negative elapsed time to
  // zero would promise the next fill-up a full interval from today —
  // before that last tank itself — so, like `daysSinceLastFillUp`, the
  // countdown is unknown rather than clamped.
  const lastFullTankIsFuture =
    lastFullTank !== null && lastFullTank.timestamp > now;
  const daysSinceLast = lastFullTank
    ? Math.max(0, (now - lastFullTank.timestamp) / MS_PER_DAY)
    : 0;
  const daysUntilNextFillUp =
    avgFillUpIntervalDays === null || lastFullTank === null || lastFullTankIsFuture
      ? null
      : Math.max(0, avgFillUpIntervalDays - daysSinceLast);

  /**
   * How much fuel is in the tank today.
   *
   * Tank-to-tank accounting knows how much was bought since the last full
   * tank, and how much of it has been burned since. What is left is the
   * difference: a full tank, minus what has been used, plus whatever has
   * been topped up since.
   *
   * This is only knowable once there has been a full tank AND a measurement
   * of the distance covered since it — before that the tank's contents are
 * unknown, and saying "full" would be a guess dressed as a fact.
   */
  //
  // The last reading is not today. Between then and now the car has been
  // driven, at the pace this history measures, so the level is projected
  // forward by that distance. Without it a tank filled four days ago read
  // "about 100% left" beside a countdown saying the next fill-up was a
  // week away — the two halves of one card describing different days.
  const lastRecord = chain[chain.length - 1];
  const drivenSinceLastReading =
    avgDailyDistance * wholeDaysSince(lastRecord.timestamp, now);
  const fuelLevel = computeFuelLevel(chain, tankCapacity, drivenSinceLastReading);

  // The range the remaining fuel represents, from the vehicle's own economy.
  // `fuelLevel` is a fraction of the tank, so the fuel left is that
  // fraction of the capacity, and the distance is that much fuel at the
  // distance the vehicle covers on it.
  let rangeRemaining: number | null = null;
  if (fuelLevel !== null && tankCapacity !== null) {
    let measuredDistance = 0;
    let measuredFuel = 0;
    for (const d of chain) {
      if (d.efficiency === null || d.isAnomaly) continue;
      if (d.distance === null || d.consumed === null) continue;
      measuredDistance += d.distance;
      measuredFuel += d.consumed;
    }
    if (measuredFuel > 0 && measuredDistance > 0) {
      const distancePerUnit = measuredDistance / measuredFuel;
      rangeRemaining = distancePerUnit * fuelLevel * tankCapacity;
    }
  }

  // Confidence counts measured economy intervals — the same trustworthy
  // subset `trustedAverageEfficiency` counts, anomalies excluded — not
  // records. Eight partials around two full tanks are still one interval,
  // and claiming a full history for them would dress a single measurement
  // up as a pattern.
  let measuredIntervals = 0;
  for (const d of chain) {
    if (d.efficiency === null || d.isAnomaly) continue;
    if (d.distance === null || d.consumed === null) continue;
    measuredIntervals += 1;
  }

  return {
    avgDailyDistance,
    avgFillUpIntervalDays,
    avgFillUpVolume,
    avgPricePerUnit,
    daysUntilNextFillUp,
    nextFillUpDate:
      daysUntilNextFillUp === null
        ? null
        : new Date(now + daysUntilNextFillUp * MS_PER_DAY),
    estimatedCost:
      avgFillUpVolume !== null && avgPricePerUnit !== null
        ? avgFillUpVolume * avgPricePerUnit
        : null,
    estimatedVolume: avgFillUpVolume,
    distanceRemaining:
      daysUntilNextFillUp !== null
        ? avgDailyDistance * daysUntilNextFillUp
        : null,
    fuelLevel,
    rangeRemaining,
    hasEnoughData: true,
    confidence: measuredIntervals >= MIN_INTERVALS_FOR_AN_AVERAGE ? 2 : 1,
  };
}

/**
 * Whole calendar days from a record's date to today, in local time, and
 * zero for a record dated in the future. Calendar days, not elapsed
 * milliseconds: a fill-up this morning has not yet had a day's driving
 * taken out of it, and a 23-hour spring-forward day is still a day.
 */
function wholeDaysSince(timestamp: number, now: number): number {
  const then = new Date(timestamp);
  const today = new Date(now);
  const thenMidnight = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.max(0, Math.round((todayMidnight - thenMidnight) / MS_PER_DAY));
}

export function formatDaysUntil(days: number | null): string {
  if (days === null) return "—";
  if (days < 0.5) return "Due now";
  if (days < 1.5) return "Tomorrow";
  if (days < 14) return `In ${formatNumber(Math.round(days), 0)} days`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return `In ${formatNumber(weeks, 0)} week${weeks === 1 ? "" : "s"}`;
  return `In ${formatNumber(Math.round(days / 30), 0)} months`;
}

/**
 * What fraction of the tank is still full, or null when that cannot be
 * known.
 *
 * The chain knows the odometer reading of every record, so it knows how far
 * the car had driven since the last full tank when it was last read, and
 * `drivenSinceLastReading` is the estimate of how far it has gone since.
 * With the vehicle's own burn rate, that distance says how much fuel has
 * been used, and the partial fills since then say how much was put back.
 *
 * It needs three things to be knowable, and returns null without any of
 * them: a tank size on the vehicle, a full tank to measure from, and a
 * measured interval to learn the burn rate from. Without a tank size there
 * is no capacity to be a fraction of; without a full tank there is no
 * baseline; without a measured interval there is no way to know what was
 * burned.
 *
 * Reporting "full" in those cases would be a guess presented as a fact, so
 * the answer is nothing.
 */
function computeFuelLevel(
  chain: DerivedFillUp[],
  tankCapacity: number | null,
  drivenSinceLastReading: number,
): number | null {
  if (tankCapacity === null || tankCapacity <= 0) return null;

  // The last full tank is the baseline: the tank was full at that moment.
  let lastFullIndex = -1;
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    if (chain[i].isFullTank) {
      lastFullIndex = i;
      break;
    }
  }
  if (lastFullIndex === -1) return null;

  // The interval that ENDED at that full tank is the vehicle's burn rate.
  // Without one there is no way to convert a distance into fuel.
  const full = chain[lastFullIndex];
  // An anomalous interval's burn rate is the suspect reading itself — a
  // volume typo there would convert a just-filled tank into a gauge
  // reading empty. Unknown, not guessed, is this function's whole design.
  if (full.isAnomaly) return null;
  if (full.distance === null || full.consumed === null) return null;
  if (full.distance <= 0 || full.consumed <= 0) return null;
  const distancePerUnit = full.distance / full.consumed;

  // How far the car has driven since that full tank, and how much was put
  // in. Every record carries an odometer reading, including a partial, so
  // the distance is known even when the last fill was only a top-up.
  const lastOdometer = chain[chain.length - 1].odometer;
  const recordedSince = lastOdometer - chain[lastFullIndex].odometer;
  if (recordedSince < 0) return null;
  // Plus the distance driven since that last reading, which no record
  // carries yet: the caller's estimate from the history's daily pace.
  const distanceSince = recordedSince + Math.max(0, drivenSinceLastReading);

  let addedSinceFull = 0;
  for (let i = lastFullIndex + 1; i < chain.length; i += 1) {
    addedSinceFull += chain[i].volume;
  }

  const burned = distanceSince / distancePerUnit;
  const remaining = tankCapacity - burned + addedSinceFull;

  // A negative remainder is not an empty tank. Either the inputs
  // contradict each other (a mistyped odometer, capacity or burn rate), or
  // the projection has run past empty because nothing has been logged for
  // weeks — the car has been refuelled without a record, or driven less
  // than usual. Both ways the level is unknown, the same call this
  // function makes for every other impossible input. Clamped above only:
  // a tank topped up past its burn since the last full tank cannot be
  // more than full.
  if (remaining < 0) return null;
  return Math.min(1, remaining / tankCapacity);
}

export function formatShortDate(date: Date | null): string {
  if (!date) return "—";
  return formatMonthDay(date);
}
