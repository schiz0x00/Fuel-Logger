import { FillUp } from "@/context/FuelContext";
import {
  UnitSystem,
  convertDistance,
  convertVolume,
  distanceLabel,
  efficiencyLabel,
  fromMpg,
  toMpg,
  volumeLabel,
} from "@/utils/units";

export interface TripStats {
  fillUpCount: number;
  totalDistance: number;
  totalCost: number;
  totalVolume: number;
  avgEfficiency: number | null;
  startDate: string | null;
  endDate: string | null;
}

export function computeTripStats(
  fillUps: FillUp[],
  displayUnit: UnitSystem,
): TripStats {
  if (fillUps.length === 0) {
    return {
      fillUpCount: 0,
      totalDistance: 0,
      totalCost: 0,
      totalVolume: 0,
      avgEfficiency: null,
      startDate: null,
      endDate: null,
    };
  }

  const sorted = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );

  const totalCost = fillUps.reduce((s, f) => s + f.totalCost, 0);

  const totalVolume = fillUps.reduce(
    (s, f) => s + convertVolume(f.volume, f.unitSystem, displayUnit),
    0,
  );

  const odometersInDisplay = sorted.map((f) =>
    convertDistance(f.odometer, f.unitSystem, displayUnit),
  );
  let totalDistance = 0;
  for (let i = 1; i < odometersInDisplay.length; i++) {
    const delta = odometersInDisplay[i] - odometersInDisplay[i - 1];
    if (delta > 0) totalDistance += delta;
  }

  const effInMpg = fillUps
    .filter((f) => f.efficiency !== null)
    .map((f) => toMpg(f.efficiency!, f.unitSystem));

  const avgMpg =
    effInMpg.length > 0
      ? effInMpg.reduce((a, b) => a + b, 0) / effInMpg.length
      : null;

  const avgEfficiency =
    avgMpg !== null ? Math.round(fromMpg(avgMpg, displayUnit) * 10) / 10 : null;

  return {
    fillUpCount: fillUps.length,
    totalDistance,
    totalCost,
    totalVolume,
    avgEfficiency,
    startDate: sorted[0].date,
    endDate: sorted[sorted.length - 1].date,
  };
}

export function formatTripDateRange(
  startDate: string | null,
  endDate: string | null,
): string {
  if (!startDate) return "No fill-ups yet";
  const fmt = (d: string) =>
    new Date(d).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  if (!endDate || startDate === endDate) return fmt(startDate);
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

export { distanceLabel, efficiencyLabel, volumeLabel };
