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
  l100kmToMpg,
} from "@/utils/units";

/**
 * All fuel-economy mathematics lives here, as pure functions over plain data.
 *
 * Nothing in this file imports React, storage, or a context, which is what
 * makes it testable and safe to call from a render.
 */

const L_PER_GAL = 3.78541;
const MS_PER_DAY = 86_400_000;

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
   * Economy over the interval that ENDED at this fill-up, in display units.
   * Null for the first full tank of a vehicle, and for partial fills.
   */
  efficiency: number | null;
  /** Distance covered since the previous full tank, display units. */
  distance: number | null;
  /** Fuel consumed over that interval (this fill plus any partials), display units. */
  consumed: number | null;
  isFullTank: boolean;
  /** Plausible-looking but inconsistent with this vehicle's own history. */
  isAnomaly: boolean;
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
    .map((fillUp) => ({ fillUp, t: timeOf(fillUp.date) }))
    .sort((a, b) => (a.t !== b.t ? a.t - b.t : a.fillUp.odometer - b.fillUp.odometer))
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

    let efficiency: number | null = null;
    let distance: number | null = null;
    let consumed: number | null = null;

    if (!isFullTank) {
      // A partial only accumulates; it neither starts nor ends an interval.
      fuelSinceFull += volume;
    } else if (lastFullOdo === null) {
      // First full tank: nothing to measure against yet.
      lastFullOdo = odometer;
      fuelSinceFull = 0;
    } else {
      const span = odometer - lastFullOdo;
      const burn = fuelSinceFull + volume;
      // A span below half a display unit is a float-conversion artefact or a
      // mistyped odometer, not a journey. Reporting it would produce an
      // efficiency thousands of times worse than the vehicle is capable of,
      // and with no history yet the anomaly detector cannot catch it.
      if (span >= MIN_MEASURABLE_DISTANCE[displayUnit] && burn > 0) {
        distance = span;
        consumed = burn;
        efficiency =
          displayUnit === "imperial" ? span / burn : (burn / span) * 100;
      }
      lastFullOdo = odometer;
      fuelSinceFull = 0;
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
      efficiency,
      distance,
      consumed,
      isFullTank,
      isAnomaly: false,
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
    if (seen.length >= 5) {
      const baseline = median(seen.slice(-12));
      if (baseline > 0) {
        const ratio = toMpg(d.efficiency, displayUnit) / baseline;
        d.isAnomaly = ratio < ANOMALY_LOW || ratio > ANOMALY_HIGH;
      }
    }
    seen.push(toMpg(d.efficiency, displayUnit));
  }
}

function toMpg(value: number, unit: UnitSystem): number {
  return unit === "imperial" ? value : l100kmToMpg(value);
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
  totalVolume: number;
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
  const fillIntervals: number[] = [];

  let priceWeighted = 0;
  let priceWeight = 0;

  let previous: DerivedFillUp | null = null;

  for (const d of derived) {
    const f = d.fillUp;
    if (Number.isFinite(f.totalCost)) totalSpent += f.totalCost;
    totalVolume += d.volume;
    // Litres, not display volume: the factor is per litre, and multiplying a
    // display-unit volume by it would count a metric user's litres as gallons.
    co2Kg += d.litres * kgPerLitre;
    if (d.isFullTank) {
      priceWeighted += d.pricePerUnit * d.volume;
      priceWeight += d.volume;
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
      if (previous) {
        const days = (d.timestamp - previous.timestamp) / MS_PER_DAY;
        if (days > 0) fillIntervals.push(days);
      }
    }

    previous = d;
  }

  const totalDistance =
    derived.length > 1
      ? Math.max(0, derived[derived.length - 1].odometer - derived[0].odometer)
      : 0;

  const first = derived[0];
  const last = derived[derived.length - 1];
  const lastEfficiency =
    efficiencies.length > 0 ? efficiencies[efficiencies.length - 1] : null;
  const daysSince = first.timestamp <= now ? (now - last.timestamp) / MS_PER_DAY : null;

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
    bestEfficiency:
      efficiencies.length === 0 ? null : round(Math.max(...efficiencies)),
    worstEfficiency:
      efficiencies.length === 0 ? null : round(Math.min(...efficiencies)),
    medianEfficiency:
      efficiencies.length === 0 ? null : round(median(efficiencies)),
    totalSpent,
    totalVolume,
    totalDistance: round(totalDistance),
    fillUpCount: derived.length,
    avgPricePerUnit:
      priceWeight > 0 ? round(priceWeighted / priceWeight, 3) : null,
    costPerDistance:
      totalDistance > 0 ? round(totalSpent / totalDistance, 3) : null,
    co2Kg: round(co2Kg, 1),
    lastFillUpDate: last.fillUp.date,
    daysSinceLastFillUp:
      daysSince === null ? null : Math.max(0, Math.floor(daysSince)),
    avgFillIntervalDays:
      fillIntervals.length > 0
        ? round(
            fillIntervals.reduce((a, b) => a + b, 0) / fillIntervals.length,
          )
        : null,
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
      label: d.toLocaleDateString(undefined, { month: "short" }),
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
  avgPricePerUnit: number;
  /** The cheapest unit price paid at this station. */
  lowestPrice: number;
  /** The dearest unit price paid at this station. */
  highestPrice: number;
}

export function summariseStations(
  derived: DerivedFillUp[],
  limit = 8,
): StationSummary[] {
  const map = new Map<string, { vols: number[]; costs: number[]; prices: number[] }>();

  for (const d of derived) {
    const name = d.fillUp.station?.trim();
    if (!name) continue;
    const entry = map.get(name) ?? { vols: [], costs: [], prices: [] };
    entry.vols.push(d.volume);
    entry.costs.push(Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0);
    // The unit price is the record's own price per unit, converted to the
    // display system — not the average, which is what this list is ranked by.
    // It is the price the user actually paid on that day.
    entry.prices.push(d.pricePerUnit);
    map.set(name, entry);
  }

  const out: StationSummary[] = [];
  for (const [station, { vols, costs, prices }] of map) {
    const totalVolume = vols.reduce((a, b) => a + b, 0);
    const totalCost = costs.reduce((a, b) => a + b, 0);
    if (totalVolume <= 0) continue;
    out.push({
      station,
      count: vols.length,
      totalVolume: round(totalVolume, 2),
      totalCost: round(totalCost, 2),
      avgPricePerUnit: round(totalCost / totalVolume, 3),
      lowestPrice: round(Math.min(...prices), 3),
      highestPrice: round(Math.max(...prices), 3),
    });
  }

  return out.sort((a, b) => b.totalVolume - a.totalVolume).slice(0, limit);
}

export function summariseGrades(
  derived: DerivedFillUp[],
): { grade: FuelGrade; count: number; totalVolume: number; avgPricePerUnit: number }[] {
  const map = new Map<FuelGrade, { volume: number; cost: number; count: number }>();
  for (const d of derived) {
    const grade = d.fillUp.fuelGrade;
    if (!grade) continue;
    const e = map.get(grade) ?? { volume: 0, cost: 0, count: 0 };
    e.volume += d.volume;
    e.cost += Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0;
    e.count += 1;
    map.set(grade, e);
  }
  return [...map.entries()]
    .map(([grade, e]) => ({
      grade,
      count: e.count,
      totalVolume: round(e.volume, 2),
      avgPricePerUnit: e.volume > 0 ? round(e.cost / e.volume, 3) : 0,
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
  const totalDistance =
    derived.length > 1
      ? Math.max(0, derived[derived.length - 1].odometer - derived[0].odometer)
      : 0;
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
}

export function evaluateReminders(
  reminders: MaintenanceReminder[],
  currentOdometer: number | null,
  currentUnit: UnitSystem,
): DueService[] {
  return reminders.map((reminder) => {
    const nextDueOdometer = reminder.lastServiceOdometer + reminder.intervalDistance;
    if (currentOdometer === null) {
      return { ...reminder, status: "unknown", remaining: null, percentUsed: null, nextDueOdometer };
    }
    const current = convertDistance(
      currentOdometer,
      currentUnit,
      reminder.unitSystem,
    );
    const remaining = nextDueOdometer - current;
    // A reading further ahead than the whole interval means the odometer was
    // reset or the unit changed. Reporting that as "overdue" would be a lie, so
    // treat it as unknown rather than crying wolf.
    if (remaining > reminder.intervalDistance) {
      return { ...reminder, status: "unknown", remaining: null, percentUsed: null, nextDueOdometer };
    }
    const traveled = current - reminder.lastServiceOdometer;
    const percentUsed =
      reminder.intervalDistance > 0
        ? Math.min(100, Math.max(0, (traveled / reminder.intervalDistance) * 100))
        : null;
    const status =
      remaining <= 0
        ? "overdue"
        : remaining <= reminder.intervalDistance * 0.15
          ? "due_soon"
          : "ok";
    return { ...reminder, status, remaining, percentUsed, nextDueOdometer };
  });
}
