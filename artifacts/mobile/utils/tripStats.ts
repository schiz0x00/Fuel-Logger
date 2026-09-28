import { type DerivedFillUp, computeStats, parseIsoDate } from "@/utils/analytics";
import type { UnitSystem } from "@/utils/units";

/**
 * Per-trip rollups.
 *
 * A trip is a label the user puts on fill-ups, so its stats are the same
 * economy maths restricted to that subset. It goes through computeStats so the
 * arithmetic is not written twice.
 *
 * One thing is deliberately NOT "the same maths": the first fill-up in a trip
 * carries an efficiency that deriveChain measured from the last full tank
 * *before* the trip began. That leg is the vehicle's, and counting it would
 * print a trip economy covering a longer window than the trip distance shown
 * beside it.
 */

export interface TripStats {
  fillUpCount: number;
  totalDistance: number;
  totalCost: number;
  totalVolume: number;
  avgEfficiency: number | null;
  startDate: string | null;
  endDate: string | null;
  days: number | null;
}

const EMPTY: TripStats = {
  fillUpCount: 0,
  totalDistance: 0,
  totalCost: 0,
  totalVolume: 0,
  avgEfficiency: null,
  startDate: null,
  endDate: null,
  days: null,
};

/**
 * The trip's first full tank is the one entry whose measuring interval can
 * have begun outside the trip: deriveChain anchored it to the last full tank
 * in the *vehicle's* history, and a trip can begin at any fill-up. Dropping
 * that entry from the rollup — and only that one — leaves every later
 * interval, which starts at a full tank inside the trip, untouched.
 *
 * A trip that opens with a partial fill-up is handled by the same rule: the
 * partial has no interval to drop, and the first full tank after it is the one
 * whose interval reaches back before the trip.
 */
function intervalsStartingInsideTrip(chain: DerivedFillUp[]): DerivedFillUp[] {
  const firstFull = chain.findIndex((d) => d.isFullTank);
  if (firstFull === -1 || chain[firstFull].efficiency === null) return chain;
  return chain.map((d, i) =>
    i === firstFull ? { ...d, efficiency: null, distance: null, consumed: null } : d,
  );
}

export function computeTripStats(
  chain: DerivedFillUp[],
  displayUnit: UnitSystem,
): TripStats {
  if (chain.length === 0) return EMPTY;

  const stats = computeStats(intervalsStartingInsideTrip(chain), displayUnit);
  const first = chain[0].timestamp;
  const last = chain[chain.length - 1].timestamp;
  const days = Math.max(0, Math.round((last - first) / 86_400_000));

  return {
    fillUpCount: chain.length,
    totalDistance: stats.totalDistance,
    totalCost: stats.totalSpent,
    totalVolume: Math.round(stats.totalVolume * 100) / 100,
    avgEfficiency: stats.averageEfficiency,
    startDate: chain[0].fillUp.date,
    endDate: chain[chain.length - 1].fillUp.date,
    days,
  };
}

export function formatTripDateRange(
  startDate: string | null,
  endDate: string | null,
): string {
  if (!startDate) return "No fill-ups yet";
  // Parsed as a local calendar date: new Date("2026-01-01") is UTC midnight,
  // which in America/New_York is 31 December and prints the wrong day.
  const fmt = (d: string) => {
    const local = parseIsoDate(d);
    return (local ?? new Date(d)).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  };
  if (!endDate || startDate === endDate) return fmt(startDate);
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}
