import { type DerivedFillUp, parseIsoDate } from "@/utils/analytics";
import { isSuspiciousReading } from "@/utils/displayRules";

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
 * record's cost and volume would then land in the range's spend total.
 *
 * This filters the ALREADY-DERIVED chain, so the first full tank inside the
 * range keeps the economy figure measured from the full tank before the
 * range. That is the rule, not a leak in it: a tank's economy belongs to the
 * day the tank was FILLED, so a range reports the tanks completed in it —
 * nulling the first one would leave a 30-day range with one or two readings.
 * The honest consequence is that the range's economy can include distance
 * driven shortly before the range began, while its spend and volume are
 * exact to the range.
 *
 * The cutoff is a CALENDAR DAY, not an instant. A fill-up is a date the user
 * typed, and a range of "the last 30 days" has to mean the same 30 days for
 * the fill-ups and for the maintenance records it is compared against.
 * Filtering on the timestamp put the boundary day in one population and not
 * the other, so the ownership card divided fuel spend by maintenance cost
 * over a range that did not mean one thing.
 */
export function sliceRange(
  chain: DerivedFillUp[],
  key: RangeKey,
  now: number,
): DerivedFillUp[] {
  const days = rangeOption(key).days;
  if (days === null) return chain;
  const cutoff = rangeCutoffDate(days, now);
  return chain.filter((d) => d.fillUp.date >= cutoff);
}

/**
 * The first calendar date still inside the range, as YYYY-MM-DD.
 *
 * Derived from LOCAL date components. `new Date(now - days * MS_PER_DAY)
 * .toISOString().slice(0, 10)` is a UTC instant turned into a date, so for
 * anyone whose local date differs from the UTC one the boundary was off by a
 * day — and the codebase had already migrated the rest of itself off exactly
 * that pattern.
 */
export interface PriceSeriesSelection {
  /** Indices into the chain passed in, oldest first. */
  indices: number[];
  /** Partial fill-ups in that chain the selection left out. */
  omittedPartials: number;
}

/**
 * Which records the price chart plots: the same population the average-price
 * statistic averages.
 *
 * `computeStats.avgPricePerUnit` averages full tanks only, so a series drawn
 * over every fill-up sat persistently off the average drawn beside it. The
 * chart therefore takes the full tanks when the chain holds any, and falls
 * back to every fill-up only when it holds none — the same fallback
 * `summariseStations` uses for a station where the user only ever topped up,
 * so a range of nothing but partials still shows the prices paid instead of
 * an empty chart.
 *
 * Indices, not records, so a plotted point maps straight back to its chain
 * entry for anomaly marking and tap-through alike.
 */
/**
 * The price one plotted point stands for, or null when it has none.
 *
 * A priceless tank (an imported row with empty money cells) carries an
 * effective price of 0 — the same population `computeStats` excludes from
 * the average with its `> 0` guard. Plotting that 0 drew the line on the
 * axis beside an average computed without the tank, and the tap readout
 * called it a free fill-up. Null instead: the chart already splits its
 * line at nulls, and the readout already has words for the gap.
 */
export function plottedPriceValue(
  entry: Pick<DerivedFillUp, "effectivePricePerUnit">,
): number | null {
  const price = entry.effectivePricePerUnit;
  return Number.isFinite(price) && price > 0 ? price : null;
}

/**
 * The volume-weighted mean of the prices actually plotted, or null when
 * nothing plotted carries a price.
 *
 * The fallback for the price readout only: when a range holds no full tank
 * the range average is null, yet the fallback selection is plotting priced
 * partials under a drawn lifetime average — "Not enough data yet" over
 * visible prices would contradict the chart. Priceless tanks stay out of
 * both the weighting and the weight, the same rule `computeStats` applies.
 */
export function plottedPriceAverage(
  entries: readonly Pick<DerivedFillUp, "effectivePricePerUnit" | "volume">[],
): number | null {
  let weighted = 0;
  let weight = 0;
  for (const entry of entries) {
    const price = plottedPriceValue(entry);
    if (price === null) continue;
    if (!Number.isFinite(entry.volume)) continue;
    weighted += price * entry.volume;
    weight += entry.volume;
  }
  return weight > 0 ? weighted / weight : null;
}

export function priceSeriesSelection(chain: DerivedFillUp[]): PriceSeriesSelection {
  const fullIndices: number[] = [];
  chain.forEach((d, i) => {
    if (d.isFullTank) fullIndices.push(i);
  });
  if (fullIndices.length > 0) {
    return {
      indices: fullIndices,
      omittedPartials: chain.length - fullIndices.length,
    };
  }
  return {
    indices: chain.map((_, i) => i),
    omittedPartials: 0,
  };
}

export function rangeCutoffDate(days: number, now: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export interface CostBarWindow {
  /** An instant inside the newest month the window must reach. */
  anchor: number;
  /** How many monthly buckets back from the anchor the window spans. */
  count: number;
}

function monthIndex(date: Date): number {
  return date.getFullYear() * 12 + date.getMonth();
}

/**
 * The monthly window the cost chart is drawn in, for one range.
 *
 * `bucketByMonth` builds its window backwards from its anchor, so anchoring
 * at "now" drops every record outside the trailing window — an old-only
 * history opened today drew three empty buckets for Oct–Dec while the spend
 * stat beside it showed the money, and a future-dated record landed in no
 * bar at all. Anchoring breaks that: "all" anchors at the NEWEST record and
 * sizes the window to the span; a bounded range anchors at the later of now
 * and the newest in-range record, sized to cover both the range length and
 * the span back to the oldest record in it. Every record in the chain is
 * therefore inside a bucket, and the bars sum to the range's spend.
 */
export function costBarWindow(
  chain: DerivedFillUp[],
  key: RangeKey,
  now: number,
): CostBarWindow {
  if (chain.length === 0) return { anchor: now, count: 1 };
  let first = Infinity;
  let last = -Infinity;
  for (const d of chain) {
    if (!Number.isFinite(d.timestamp)) continue;
    if (d.timestamp < first) first = d.timestamp;
    if (d.timestamp > last) last = d.timestamp;
  }
  if (!Number.isFinite(first) || !Number.isFinite(last)) {
    return { anchor: now, count: 1 };
  }
  const days = rangeOption(key).days;
  const anchorDate = days === null || last > now ? new Date(last) : new Date(now);
  let count = monthIndex(anchorDate) - monthIndex(new Date(first)) + 1;
  if (days !== null) {
    // A 30-day window touches two calendar months; a 365-day one touches
    // thirteen. Rounding down would hide in-range spend.
    const base = Math.ceil(days / 30.44) + 1;
    if (base > count) count = base;
  }
  return { anchor: anchorDate.getTime(), count: Math.max(1, count) };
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
 *
 * Contiguous, like `bucketByMonth`'s months: every year between the first
 * and the last record gets a bucket, empty where nothing was spent, so a
 * gap year is drawn as a gap instead of making the neighbouring years
 * look adjacent.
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
  if (map.size === 0) return [];
  const years = [...map.keys()].map(Number);
  const first = Math.min(...years);
  const last = Math.max(...years);
  const out: YearBucket[] = [];
  for (let year = first; year <= last; year++) {
    const key = String(year);
    out.push(map.get(key) ?? { key, label: key, cost: 0, count: 0 });
  }
  return out;
}

/**
 * The cost buckets to draw: leading and trailing empties dropped, the
 * empties between real buckets kept.
 *
 * `bucketByMonth` fills its whole window, and a bounded range's window is
 * wider than the history in it — the empty months at either end are the
 * window's, not the driver's. Filtering every empty bucket instead would
 * draw January and June as neighbours and hide a five-month gap behind
 * two adjacent bars, which is the lie the filled buckets exist to stop.
 */
export function trimEmptyBuckets<T extends { count: number }>(
  buckets: readonly T[],
): T[] {
  let start = 0;
  while (start < buckets.length && buckets[start].count === 0) start += 1;
  let end = buckets.length;
  while (end > start && buckets[end - 1].count === 0) end -= 1;
  return buckets.slice(start, end);
}

/**
 * Why the full tank at `index` in `chain` has no distance behind it.
 *
 * Three different facts arrive at the same null, and naming the wrong one
 * misleads: the chain's first full tank has nothing before it; a tank
 * that closed an odometer reset is measured from the reset reading, so
 * the span behind it ends at a reading that went backwards; anything
 * else had too little distance since the previous full tank to measure.
 * Calling all three "the first full tank" sent the user looking for a
 * missing earlier record on tanks that closed a reset.
 *
 * The chain is the derived whole history, not a range slice: a slice's
 * first tank may well have a distance measured from before the range,
 * and only the whole chain knows whether a tank is its first.
 */
export function describeMissingDistance(
  chain: DerivedFillUp[],
  index: number,
): string {
  const entry = chain[index];
  if (entry?.anomalyReason === "odometer_reset") {
    return "This tank closed an odometer reset, so it is measured from the reset and has no distance behind it";
  }
  const firstFullIndex = chain.findIndex((d) => d.isFullTank);
  if (index === firstFullIndex) {
    return "The first full tank has no distance behind it";
  }
  return "The distance since the previous full tank was too small to measure";
}

// Plain-number formatters are built once at module scope. Constructing an Intl
// object per row is one of the classic ways to make a list feel slow.
//
// Money is NOT formatted here. This file used to own a USD-hardcoded
// `money()` helper, which meant a screen could not honour the currency the
// user picked — the symbol was baked in at module load, before any setting was
// read. Money goes through useMoney()/utils/currency instead, so there is one
// formatting path rather than two.

const NUMBER_0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const NUMBER_1 = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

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

/**
 * "12 Mar" — an axis tick has room for this and nothing more.
 *
 * `iso` is a stored calendar date, so it is parsed as one, as local midnight.
 * `new Date(iso)` would treat it as UTC midnight and the local-time formatters
 * below would then report the previous day everywhere west of Greenwich.
 */
export function shortDate(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return "—";
  return DATE_SHORT.format(date);
}

/** "12 Mar 2026" — a readout has room for the year, and it matters here. */
export function longDate(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return "—";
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

export interface RankedRow<T> {
  item: T;
  /** 0-based position in the full ranking, not in the displayed slice. */
  rank: number;
}

/**
 * The `limit` best-ranked rows, plus — when the ranking runs past the limit —
 * the last-ranked row at its real rank.
 *
 * The stations verdict compares the cheapest against the dearest by name, so
 * a top-five slice that cut the dearest named a station the list itself never
 * showed. Appending the last row keeps every station the verdict mentions
 * visible and checkable, without drawing the whole ranking.
 */
export function rankedRowsWithLast<T>(
  ranked: readonly T[],
  limit = 5,
): RankedRow<T>[] {
  const take = Math.max(0, limit);
  const rows = ranked.slice(0, take).map((item, rank) => ({ item, rank }));
  if (ranked.length > take) {
    rows.push({ item: ranked[ranked.length - 1], rank: ranked.length - 1 });
  }
  return rows;
}

export interface ShownWithOverflow<T> {
  shown: T[];
  /** Entries past the cap, owed one "and N more" line rather than rows. */
  hiddenCount: number;
}

/**
 * The first `limit` entries, with the rest counted instead of rendered.
 *
 * A priceless import can name dozens of stations that only ever sold fuel
 * with no price recorded; appending every one rendered the whole import
 * inside the card. The cap keeps the card a handful of rows and the count
 * keeps the hidden remainder visible as a number, the way the anomalies
 * card already handles its overflow.
 */
export function shownWithOverflow<T>(
  items: readonly T[],
  limit: number,
): ShownWithOverflow<T> {
  const take = Math.max(0, limit);
  const shown = items.slice(0, take);
  return { shown, hiddenCount: items.length - shown.length };
}

export interface PricedEntryLabelInput {
  name: string;
  /** The price already formatted for the user's currency, or null when none is recorded. */
  priceText: string | null;
  unitWord: string;
  count: number;
  kind?: "cheapest" | "dearest" | null;
  /** "Price range $x to $y" — formatted by the caller, without a trailing full stop. */
  priceRangeText?: string | null;
  /** The volume line under the price, without a trailing full stop. */
  volumeText?: string | null;
  /** The visible price-trend line, without a trailing full stop. */
  trendText?: string | null;
}

/**
 * What a screen reader is told about one station or grade row.
 *
 * Built here, once, because the two cards had drifted into announcing
 * "across 1 fill-ups" (the visible text pluralised, the label did not),
 * spelling a large count as a raw digit run while the neighbouring figure was
 * locale-formatted, and dropping the price-trend line sighted users see.
 * Prices arrive pre-formatted — money formatting needs the user's currency,
 * which only the hook in the card knows — while the count is formatted here,
 * so the spoken number matches the shown one.
 */
export function pricedEntryAccessibilityLabel(
  input: PricedEntryLabelInput,
): string {
  const countText = `${number(input.count)} fill-up${input.count === 1 ? "" : "s"}`;
  const parts = [
    input.priceText === null
      ? `${input.name}: no price recorded across ${countText}.`
      : `${input.name}: ${input.priceText} per ${input.unitWord} across ${countText}.`,
  ];
  if (input.kind === "cheapest") parts.push("Cheapest.");
  if (input.kind === "dearest") parts.push("Most expensive.");
  if (input.volumeText) parts.push(`${input.volumeText}.`);
  if (input.priceRangeText) parts.push(`${input.priceRangeText}.`);
  if (input.trendText) parts.push(`${input.trendText}.`);
  return parts.join(" ");
}

/**
 * The newest measured economy reading, unless that reading is suspicious.
 *
 * A flagged newest tank is ranked by nothing: the trend caption must not
 * congratulate or warn about a figure the same screen marks as a reading to
 * check. Returning null hands the caption back to the plain count of
 * readings, exactly as the dashboard hero falls back when its latest
 * measured reading is flagged. An odometer reset is correct data and is
 * never suppressed — only `history` readings are suspicious.
 */
export function latestTrustedEfficiency(
  chain: readonly Pick<DerivedFillUp, "efficiency" | "anomalyReason">[],
): number | null {
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const entry = chain[i];
    if (entry.efficiency !== null) {
      return isSuspiciousReading(entry) ? null : entry.efficiency;
    }
  }
  return null;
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
      text: `Level with your average of ${number(baseline, 1)} ${unit}`,
      improving: true,
    };
  }
  const up = delta > 0;
  const improving = up === higherIsBetter;
  return {
    direction: up ? "up" : "down",
    glyph: up ? "▲" : "▼",
    text: `${up ? "Above" : "Below"} your average of ${number(baseline, 1)} ${unit} by ${number(
      Math.abs(delta) * 100,
      1,
    )}%`,
    improving,
  };
}
