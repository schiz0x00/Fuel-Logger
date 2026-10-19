import { type DerivedFillUp } from "@/utils/analytics";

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
  hasEnoughData: boolean;
  /** 0 = nothing logged, 1 = a handful of fill-ups, 2 = a real history. */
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
  hasEnoughData: false,
  confidence: 0,
};

export function computeForecast(
  chain: DerivedFillUp[],
  now: number = Date.now(),
): ForecastResult {
  if (chain.length < 2) return EMPTY;

  const first = chain[0].timestamp;
  const last = chain[chain.length - 1].timestamp;
  const spanDays = (last - first) / MS_PER_DAY;
  const totalDistance = Math.max(
    0,
    chain[chain.length - 1].odometer - chain[0].odometer,
  );
  if (spanDays <= 0 || totalDistance <= 0) return EMPTY;

  const avgDailyDistance = totalDistance / spanDays;

  const intervals: number[] = [];
  for (let i = 1; i < chain.length; i++) {
    const days = (chain[i].timestamp - chain[i - 1].timestamp) / MS_PER_DAY;
    if (days > 0) intervals.push(days);
  }
  const avgFillUpIntervalDays =
    intervals.length > 0
      ? intervals.reduce((a, b) => a + b, 0) / intervals.length
      : null;

  const fullTanks = chain.filter((d) => d.isFullTank);
  const volumes = fullTanks.map((d) => d.volume);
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
  const priceWeight = volumes.reduce((a, b) => a + b, 0);
  const avgPricePerUnit =
    priceWeight > 0
      ? fullTanks.reduce(
          (s, d) => s + d.effectivePricePerUnit * d.volume,
          0,
        ) / priceWeight
      : null;

  const daysSinceLast = Math.max(0, (now - last) / MS_PER_DAY);
  const daysUntilNextFillUp =
    avgFillUpIntervalDays === null
      ? null
      : Math.max(0, avgFillUpIntervalDays - daysSinceLast);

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
    hasEnoughData: true,
    confidence: chain.length >= 8 ? 2 : 1,
  };
}

export function formatDaysUntil(days: number | null): string {
  if (days === null) return "—";
  if (days < 0.5) return "Due now";
  if (days < 1.5) return "Tomorrow";
  if (days < 14) return `In ${Math.round(days)} days`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return `In ${weeks} week${weeks === 1 ? "" : "s"}`;
  return `In ${Math.round(days / 30)} months`;
}

export function formatShortDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
