import type { DerivedFillUp } from "@/utils/analytics";

/**
 * Pure helpers behind the Stats screen.
 *
 * Nothing here touches React, and nothing here re-derives a statistic that
 * utils/analytics already owns. The screen slices the derived chain once and
 * runs computeStats over that slice, so the filtered view and the all-time view
 * are literally the same function applied to different input — the bug that
 * lived here before was a second, hand-rolled copy of the maths drifting away
 * from the library.
 */

const MS_PER_DAY = 86_400_000;

export type RangeKey = "30d" | "3m" | "6m" | "1y" | "all";

export interface RangeOption {
  key: RangeKey;
  /** What is drawn in the control. */
  label: string;
  /** What VoiceOver reads. "3M" alone means nothing out loud. */
  full: string;
  /** As a heading. */
  title: string;
  days: number | null;
}

export const RANGES: RangeOption[] = [
  { key: "30d", label: "30d", full: "Last 30 days", title: "Last 30 days", days: 30 },
  { key: "3m", label: "3M", full: "Last 3 months", title: "Last 3 months", days: 91 },
  { key: "6m", label: "6M", full: "Last 6 months", title: "Last 6 months", days: 182 },
  { key: "1y", label: "1Y", full: "Last year", title: "Last year", days: 365 },
  { key: "all", label: "All", full: "All time", title: "All time", days: null },
];

export function rangeOption(key: RangeKey): RangeOption {
  return RANGES.find((r) => r.key === key) ?? RANGES[RANGES.length - 1];
}

/**
 * The records that fall inside the range, oldest first.
 *
 * Deliberately exact: no "one extra record for context" lead-in, because that
 * record's cost and volume would then land in the range's spend total. The cost
 * is that the first fill-up in a window has no economy figure — there is no
 * tank in range to measure it against — and the chart shows that as a gap
 * rather than inventing a number.
 */
export function sliceRange(
  chain: DerivedFillUp[],
  key: RangeKey,
  now: number,
): DerivedFillUp[] {
  const days = rangeOption(key).days;
  if (days === null) return chain;
  const cutoff = now - days * MS_PER_DAY;
  return chain.filter((d) => d.timestamp >= cutoff);
}

/** How many months the data actually spans, for choosing a bucket width. */
export function monthsSpanned(chain: DerivedFillUp[]): number {
  if (chain.length === 0) return 0;
  const first = new Date(chain[0].timestamp);
  const last = new Date(chain[chain.length - 1].timestamp);
  if (!Number.isFinite(first.getTime()) || !Number.isFinite(last.getTime())) return 0;
  return (
    (last.getFullYear() - first.getFullYear()) * 12 +
    (last.getMonth() - first.getMonth()) +
    1
  );
}

/**
 * Indices to plot, capped at `max`.
 *
 * A 1,272-record history is 1,272 native views per series, which is how a
 * scroll drops frames. The stride keeps the shape, the priority set keeps
 * everything that must not be sampled away — here the anomalies, which are the
 * points a user most needs to see. The screen discloses when it thins.
 */
export function selectIndices(
  count: number,
  max: number,
  priority: ReadonlySet<number> = new Set(),
): number[] {
  if (count <= 0) return [];
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const keep = new Set<number>();
  const step = count / max;
  for (let i = 0; i < max; i++) {
    keep.add(Math.min(count - 1, Math.floor(i * step)));
  }
  for (const i of priority) {
    if (i >= 0 && i < count) keep.add(i);
  }
  keep.add(0);
  keep.add(count - 1);
  return [...keep].sort((a, b) => a - b);
}

export interface YearBucket {
  key: string;
  label: string;
  cost: number;
  count: number;
}

/**
 * Yearly spend, for the all-time view once monthly buckets stop being legible.
 * Reported per year rather than per month, so a bar still means "a year's
 * worth of fuel" instead of being squeezed into an unreadable sliver.
 */
export function bucketByYear(chain: DerivedFillUp[]): YearBucket[] {
  const map = new Map<string, YearBucket>();
  for (const d of chain) {
    const date = new Date(d.timestamp);
    if (!Number.isFinite(date.getTime())) continue;
    const key = String(date.getFullYear());
    const bucket = map.get(key) ?? { key, label: key, cost: 0, count: 0 };
    bucket.cost += Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0;
    bucket.count += 1;
    map.set(key, bucket);
  }
  return [...map.values()].sort((a, b) => Number(a.key) - Number(b.key));
}

// Formatters are built once at module scope. Constructing an Intl object per
// row is one of the classic ways to make a list feel slow.

const MONEY_0 = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const MONEY_2 = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const MONEY_3 = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});
const NUMBER_0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const NUMBER_1 = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function money(value: number, decimals: 0 | 2 | 3 = 2): string {
  if (!Number.isFinite(value)) return "—";
  if (decimals === 0) return MONEY_0.format(value);
  if (decimals === 3) return MONEY_3.format(value);
  return MONEY_2.format(value);
}

export function number(value: number | null, decimals: 0 | 1 = 0): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return decimals === 1 ? NUMBER_1.format(value) : NUMBER_0.format(value);
}

const DATE_SHORT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const DATE_LONG = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

/** "12 Mar" — an axis tick has room for this and nothing more. */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return DATE_SHORT.format(date);
}

/** "12 Mar 2026" — a readout has room for the year, and it matters here. */
export function longDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return DATE_LONG.format(date);
}

/** One point in a time series, pre-formatted for display. */
export interface SeriesPoint {
  /** Axis label. */
  label: string;
  value: number | null;
  /** Pre-formatted so the chart component stays a pure renderer. */
  valueText: string;
  /** The secondary line in the readout: volume and cost, or the interval. */
  detail: string;
  /** Full date, for the readout. */
  date: string;
}

/**
 * Compares the most recent economy reading with a baseline and returns the
 * comparison in words. The glyph is a reinforcement, never the message: "▲
 * 3.1% above average" survives being read aloud or seen in greyscale.
 */
export interface Trend {
  direction: "up" | "down" | "flat";
  glyph: string;
  text: string;
  /** Higher is better in imperial, lower in metric. */
  improving: boolean;
}

export function describeTrend(
  latest: number | null,
  baseline: number | null,
  unit: string,
  higherIsBetter: boolean,
): Trend | null {
  if (latest === null || baseline === null || baseline === 0) return null;
  const delta = (latest - baseline) / Math.abs(baseline);
  if (Math.abs(delta) < 0.02) {
    return {
      direction: "flat",
      glyph: "=",
      text: `Level with your average of ${baseline.toFixed(1)} ${unit}`,
      improving: true,
    };
  }
  const up = delta > 0;
  const improving = up === higherIsBetter;
  return {
    direction: up ? "up" : "down",
    glyph: up ? "▲" : "▼",
    text: `${up ? "Above" : "Below"} your average of ${baseline.toFixed(1)} ${unit} by ${number(
      Math.abs(delta) * 100,
      1,
    )}%`,
    improving,
  };
}
