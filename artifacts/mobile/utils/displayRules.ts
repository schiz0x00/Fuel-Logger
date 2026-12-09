import type { DerivedFillUp } from "@/utils/analytics";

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
