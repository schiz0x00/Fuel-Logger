import { deriveChain, type DerivedFillUp } from "@/utils/analytics";
import type { UnitSystem } from "@/utils/units";

/**
 * Presentation rules shared by more than one screen, kept pure so they can be
 * tested in plain Node.
 *
 * Each rule exists because two screens had drifted into disagreeing about the
 * same fact — what the current odometer is, whether a reading is suspicious,
 * whether an unknown due date is good news. A named statistic belongs in one
 * place (README domain rule 6); these are the display-side counterparts.
 */

/**
 * A genuinely suspicious reading: one whose economy disagrees with the
 * vehicle's own history, almost always a typo the user can fix.
 *
 * An odometer reset is flagged in the same field but is CORRECT data — the
 * odometer really went backwards — so it is never suspicious (README domain
 * rule 5). Requiring the reason, rather than `isAnomaly` alone, is what keeps
 * a reset from being shown as a bad reading anywhere a pill, a count or a
 * chart marker is drawn.
 */
export function isSuspiciousReading(
  entry: Pick<DerivedFillUp, "anomalyReason">,
): boolean {
  return entry.anomalyReason === "history";
}

/** The reading that closed an odometer reset or rollover — correct, explained. */
export function isOdometerResetReading(
  entry: Pick<DerivedFillUp, "anomalyReason">,
): boolean {
  return entry.anomalyReason === "odometer_reset";
}

/**
 * The current odometer: the chronologically LAST reading, the same definition
 * the maintenance and trip screens use.
 *
 * The maximum reading ever recorded is a different number after a reset or
 * replacement — 99,800 stays the maximum forever once a new odometer starts
 * at 800, and every service interval measured from it is wrong by the reset.
 */
export function latestOdometer(
  chain: readonly Pick<DerivedFillUp, "odometer">[],
): number | null {
  return chain.length === 0 ? null : chain[chain.length - 1].odometer;
}

/**
 * The tone of a forecast countdown. An unknown date (a partial fill-up does
 * not end a tank, so no interval exists yet) is neutral — drawing it in the
 * "not due" tone would dress "we cannot say" as "you are fine".
 */
export function forecastTone(
  daysUntilNextFillUp: number | null,
): "bad" | "warning" | "good" | "neutral" {
  if (daysUntilNextFillUp === null) return "neutral";
  if (daysUntilNextFillUp < 2) return "bad";
  if (daysUntilNextFillUp < 5) return "warning";
  return "good";
}

/**
 * The calendar month an instant falls in, as a `YYYY-M` key.
 *
 * A memo keyed only on the data keeps showing last month's spend under this
 * month's label when the screen is left open over a month boundary; keying on
 * this instead re-buckets the moment the month changes.
 */
export function currentMonthKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}`;
}

/**
 * Whether two instants fall on the same LOCAL calendar day.
 *
 * A screen that refreshes its clock on every focus should only replace the
 * stored instant when the day has actually turned over: swapping in a new
 * timestamp on the same day invalidates every memo keyed on it, for no
 * change in any answer the screen gives.
 */
export function isSameLocalDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

const WHOLE = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 0,
});

/**
 * A count beside its noun, formatted and pluralised together.
 *
 * Interpolating the raw number prints Latin digits with no grouping in a
 * locale whose other figures group and localise ("5000fill-ups"), and a
 * fixed plural noun prints "1 fill-ups". Formatting and choosing the noun
 * from the same value is what keeps the spoken count identical to the
 * visible one, grammar included.
 */
export function pluralizedCount(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${WHOLE.format(count)} ${count === 1 ? singular : plural}`;
}

/** "1,272 fill-ups" — the noun every count in the app most often carries. */
export function fillUpCountLabel(count: number): string {
  return pluralizedCount(count, "fill-up", "fill-ups");
}

/**
 * History's spoken shown-count: "1,272 of 5,000 fill-ups shown".
 *
 * The noun agrees with the total: at one fill-up in one the visible text
 * already says the singular, and the accessibility label must not say the
 * plural over it.
 */
export function fillUpsShownLabel(count: number, total: number): string {
  const noun = total === 1 ? "fill-up" : "fill-ups";
  return `${WHOLE.format(count)} of ${WHOLE.format(total)} ${noun} shown`;
}

/**
 * The History preferences to show once the saved read lands: the loaded
 * value for every field the user did not change in the window before it
 * landed, the user's own value for the fields they did.
 *
 * The list renders under the defaults while the small preferences read is
 * still in flight, so a tap can land in that window. Applying the loaded
 * values unconditionally then silently replaces that tap. But discarding
 * the whole load because one field was touched is the mirror error: the
 * defaults stay standing for the fields the user never changed, and the
 * write that follows the load persists those defaults over the saved
 * values. Merging per field is what keeps both promises — the tap stands,
 * and the untouched saved choices survive to be written back.
 */
export function loadedPreferencesToApply<T extends object>(
  loaded: T,
  current: T,
  touchedFields: ReadonlySet<keyof T>,
): T {
  const merged = { ...loaded };
  for (const field of touchedFields) {
    merged[field] = current[field];
  }
  return merged;
}

/**
 * Whether History's sort/filter preferences may be written back.
 *
 * The gate opens on a successful load — the initial one, or a retry after a
 * failed one — and on nothing else. A failed read must not open it, and
 * neither must a change the user makes after the failure: that change
 * carries defaults for every field the user did not touch, so writing it
 * as-is would persist those defaults over saved choices still intact in
 * storage. A change while the load is still in flight opens nothing
 * either, for the same reason. What a post-failure change may write once
 * its retry has landed is `historyPrefsToWriteAfterRetry` below; only the
 * merged result of a successful retry makes the load count as succeeded.
 */
export function shouldWriteHistoryPrefs(input: {
  loadSucceeded: boolean;
}): boolean {
  return input.loadSucceeded;
}

/**
 * What a change made after a failed History-preferences load may write,
 * once the load has been tried again.
 *
 * The retry is the whole point: until it succeeds, the saved choices for
 * the fields the user did not touch are unread, and the preferences in
 * hand carry defaults in their place. Writing those defaults over the
 * saved choices is the failure this prevents. So a failed retry answers
 * null — write nothing, and keep the user's change in memory for the
 * session — while a successful retry answers the per-field merge
 * (`loadedPreferencesToApply`): touched fields keep the user's value,
 * untouched ones take the saved value that was just read.
 */
export function historyPrefsToWriteAfterRetry<T extends object>(input: {
  retryLoaded: T | null;
  current: T;
  touchedFields: ReadonlySet<keyof T>;
}): T | null {
  if (input.retryLoaded === null) return null;
  return loadedPreferencesToApply(
    input.retryLoaded,
    input.current,
    input.touchedFields,
  );
}

/**
 * The caption beside the best-economy value.
 *
 * The "needed" wording belongs to there being no value at all: with exactly
 * one measured tank there IS a best economy, and telling the user two tanks
 * are needed beside the number contradicts the number.
 */
export function bestEconomyCaption(
  bestValue: number | null,
  measured: number,
): string {
  if (bestValue === null) return "Best economy — two full tanks needed";
  return `best economy across ${WHOLE.format(measured)} measured tank${
    measured === 1 ? "" : "s"
  }`;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Whether a stored calendar date is after today, comparing calendar days —
 * the same basis `isFutureDated` uses — so a date known to be in the future
 * is described as such instead of falling through to "date unknown".
 */
export function isFutureCalendarDate(iso: string, todayIso: string): boolean {
  if (!ISO_DAY.test(iso) || !ISO_DAY.test(todayIso)) return false;
  return iso > todayIso;
}

/**
 * The y-domain a line chart must span: the plotted points, with the reference
 * value folded in BEFORE padding.
 *
 * A domain drawn from the ranged points alone puts a lifetime average outside
 * the window off the plot — line and label gone — while the caption still
 * announces it. Folding it in here keeps the announced reference visible.
 */
export function chartDomain(
  values: readonly number[],
  referenceValue: number | null | undefined,
): { min: number; max: number } | null {
  const finite = values.filter((v) => Number.isFinite(v));
  const ref =
    referenceValue !== null &&
    referenceValue !== undefined &&
    Number.isFinite(referenceValue)
      ? referenceValue
      : null;
  if (finite.length === 0 && ref === null) return null;
  let min = ref ?? Infinity;
  let max = ref ?? -Infinity;
  for (const v of finite) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

/**
 * How many fraction digits a stored budget has to be seeded with.
 *
 * Seeding at the currency's usual precision rounds a stored value that
 * carries more (12.3456 at 2 digits reads back 12.35, and the next blur
 * stores the rounded number), while forcing two decimals on a zero-decimal
 * currency shows a precision the currency does not use. So: the precision the
 * value actually has, never below what the currency uses, trimmed at four
 * decimals — a budget needs no more, and an untrimmed float tail is noise.
 */
export function budgetSeedDigits(value: number, currencyDigits: number): number {
  const MAX_DIGITS = 4;
  let actual = MAX_DIGITS;
  if (Number.isFinite(value)) {
    for (let d = 0; d <= MAX_DIGITS; d++) {
      const scale = 10 ** d;
      const rounded = Math.round(value * scale) / scale;
      if (Math.abs(rounded - value) <= 1e-9 * Math.max(1, Math.abs(value))) {
        actual = d;
        break;
      }
    }
  }
  const currency = Math.max(0, Math.min(MAX_DIGITS, currencyDigits));
  return Math.max(currency, actual);
}

/**
 * The caption for the newest measured economy reading, decided by which tank
 * that reading actually belongs to.
 *
 * The newest measured entry is compared with the newest entry AND the newest
 * full tank, because a partial is not the only way the newest fill-up can
 * lack a figure of its own: a full tank that closed an odometer reset, or
 * whose span was too small to measure, has none either. Captioning the
 * scanned-back figure as that tank's economy attributes it to a fill-up it
 * does not belong to — so the caption follows the measured entry: the newest
 * fill-up's own figure is the last fill-up's, the newest full tank's figure
 * (beside a newer partial) is the last full tank's, and anything older is
 * only the last measured economy. With no measured reading there is no
 * figure to attribute, and the caption stays the last fill-up's.
 */
export function latestMeasuredEconomyCaption(
  chain: readonly Pick<DerivedFillUp, "efficiency" | "isFullTank">[],
): string {
  let measuredIndex = -1;
  let fullIndex = -1;
  for (let i = 0; i < chain.length; i++) {
    if (chain[i].efficiency !== null) measuredIndex = i;
    if (chain[i].isFullTank) fullIndex = i;
  }
  if (measuredIndex === -1) return "Last fill-up economy";
  if (measuredIndex === chain.length - 1) return "Last fill-up economy";
  if (measuredIndex === fullIndex) return "Last full tank economy";
  return "Last measured economy";
}

const ONE_DP = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * How many OTHER fill-ups' economy figures change if this one is deleted.
 *
 * Derived by re-running the chain without the record and comparing the
 * figures that are actually displayed — one decimal — so a change smaller
 * than the rounding the user sees does not get promised. Deleting a partial
 * reaches a figure only when a later full tank charges its fuel: a trailing
 * partial and a partial before the first full tank change nothing, and a
 * middle full tank is absorbed by exactly the next one. Counting from the
 * derived chains, rather than reasoning about neighbours, is what keeps a
 * delete confirmation from promising consequences no row will actually see.
 */
export function otherEconomyChangesOnDelete(
  chain: readonly DerivedFillUp[],
  fillUpId: string,
  unitSystem: UnitSystem,
): number {
  const remaining = chain
    .map((entry) => entry.fillUp)
    .filter((fillUp) => fillUp.id !== fillUpId);
  if (remaining.length === chain.length) return 0;
  const without = deriveChain(remaining, unitSystem);
  const afterById = new Map(
    without.map((entry) => [entry.fillUp.id, entry.efficiency]),
  );
  let changed = 0;
  for (const entry of chain) {
    if (entry.fillUp.id === fillUpId) continue;
    const after = afterById.get(entry.fillUp.id);
    const beforeShown =
      entry.efficiency === null ? null : ONE_DP.format(entry.efficiency);
    const afterShown = after == null ? null : ONE_DP.format(after);
    if (beforeShown !== afterShown) changed += 1;
  }
  return changed;
}

/** The fields a History row is sorted by, as the comparators need them. */
export interface SortableRow {
  timestamp: number;
  odometer: number;
  efficiencyMpg: number | null;
}

/**
 * Newest first. Same-day fill-ups break by odometer DESCENDING: a day can
 * hold a morning partial and an evening full tank, and listing the morning
 * one above it, as the ascending tie-break did, puts the earlier fill-up
 * first in a list whose whole promise is newest at the top.
 */
export function byNewestFirst(a: SortableRow, b: SortableRow): number {
  return b.timestamp - a.timestamp || b.odometer - a.odometer;
}

/** Oldest first, with the same-day tie-break ascending to match. */
export function byOldestFirst(a: SortableRow, b: SortableRow): number {
  return a.timestamp - b.timestamp || a.odometer - b.odometer;
}

/**
 * Best economy first, with no-reading rows always last. The null is compared
 * explicitly rather than sunk behind a sentinel number: a sentinel at
 * ±1e9 sorts ahead of a real — absurd, but schema-valid — efficiency beyond
 * it, promoting a row with no reading above one that has a figure.
 */
export function byBestEconomy(a: SortableRow, b: SortableRow): number {
  if (a.efficiencyMpg === null && b.efficiencyMpg === null) return 0;
  if (a.efficiencyMpg === null) return 1;
  if (b.efficiencyMpg === null) return -1;
  return b.efficiencyMpg - a.efficiencyMpg;
}

/** Worst economy first, with no-reading rows still last. */
export function byWorstEconomy(a: SortableRow, b: SortableRow): number {
  if (a.efficiencyMpg === null && b.efficiencyMpg === null) return 0;
  if (a.efficiencyMpg === null) return 1;
  if (b.efficiencyMpg === null) return -1;
  return a.efficiencyMpg - b.efficiencyMpg;
}
