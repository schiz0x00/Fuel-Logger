import { FillUp } from "@/context/FuelContext";
import { UnitSystem, convertDistance, convertVolume } from "@/utils/units";

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const L_PER_GAL = 3.78541;

export interface ForecastResult {
  avgDailyDistance: number | null;
  avgFillUpIntervalDays: number | null;
  avgFillUpVolume: number | null;
  avgPricePerUnit: number | null;
  daysUntilNextFillUp: number | null;
  nextFillUpDate: Date | null;
  estimatedCost: number | null;
  estimatedVolume: number | null;
  hasEnoughData: boolean;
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
  hasEnoughData: false,
};

export function computeForecast(
  fillUps: FillUp[],
  displayUnit: UnitSystem
): ForecastResult {
  if (fillUps.length < 2) return EMPTY;

  const sorted = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  // Average fill-up interval in days
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const diff =
      (new Date(sorted[i].date).getTime() -
        new Date(sorted[i - 1].date).getTime()) /
      MS_PER_DAY;
    if (diff > 0) intervals.push(diff);
  }
  const avgFillUpIntervalDays =
    intervals.length > 0
      ? intervals.reduce((a, b) => a + b, 0) / intervals.length
      : null;

  // Average daily distance
  const firstDate = new Date(sorted[0].date);
  const lastDate = new Date(sorted[sorted.length - 1].date);
  const spanDays = (lastDate.getTime() - firstDate.getTime()) / MS_PER_DAY;
  const firstOdo = convertDistance(
    sorted[0].odometer,
    sorted[0].unitSystem,
    displayUnit
  );
  const lastOdo = convertDistance(
    sorted[sorted.length - 1].odometer,
    sorted[sorted.length - 1].unitSystem,
    displayUnit
  );
  const totalDistance = lastOdo - firstOdo;
  const avgDailyDistance =
    spanDays > 0 && totalDistance > 0 ? totalDistance / spanDays : null;

  // Average fill-up volume in display units
  const volumes = sorted.map((f) =>
    convertVolume(f.volume, f.unitSystem, displayUnit)
  );
  const avgFillUpVolume = volumes.reduce((a, b) => a + b, 0) / volumes.length;

  // Average price per unit, normalised to display unit
  const prices = sorted.map((f) => {
    if (f.unitSystem === displayUnit) return f.pricePerUnit;
    return f.unitSystem === "imperial"
      ? f.pricePerUnit / L_PER_GAL
      : f.pricePerUnit * L_PER_GAL;
  });
  const avgPricePerUnit = prices.reduce((a, b) => a + b, 0) / prices.length;

  // Days until next fill-up
  const lastFillUpDate = new Date(sorted[sorted.length - 1].date);
  const now = new Date();
  const daysSinceLast =
    (now.getTime() - lastFillUpDate.getTime()) / MS_PER_DAY;

  const daysUntilNextFillUp =
    avgFillUpIntervalDays !== null
      ? Math.max(0, avgFillUpIntervalDays - daysSinceLast)
      : null;

  const nextFillUpDate =
    daysUntilNextFillUp !== null
      ? new Date(now.getTime() + daysUntilNextFillUp * MS_PER_DAY)
      : null;

  const estimatedCost = avgFillUpVolume * avgPricePerUnit;

  return {
    avgDailyDistance,
    avgFillUpIntervalDays,
    avgFillUpVolume,
    avgPricePerUnit,
    daysUntilNextFillUp,
    nextFillUpDate,
    estimatedCost,
    estimatedVolume: avgFillUpVolume,
    hasEnoughData: true,
  };
}

export function formatDaysUntil(days: number | null): string {
  if (days === null) return "—";
  if (days < 1) return "Today";
  if (days < 1.5) return "Tomorrow";
  return `In ${Math.round(days)} days`;
}

export function formatDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
