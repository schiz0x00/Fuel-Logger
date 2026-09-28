import { type DerivedFillUp, computeStats, parseIsoDate } from "@/utils/analytics";
import type { UnitSystem } from "@/utils/units";

/**
 * Per-trip rollups.
 *
 * A trip is a label the user puts on fill-ups, so its stats are the same
 * economy maths restricted to that subset. It goes through computeStats so a
 * trip can never disagree with the vehicle-level figure for the same records.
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

export function computeTripStats(
  chain: DerivedFillUp[],
  displayUnit: UnitSystem,
): TripStats {
  if (chain.length === 0) return EMPTY;

  const stats = computeStats(chain, displayUnit);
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
