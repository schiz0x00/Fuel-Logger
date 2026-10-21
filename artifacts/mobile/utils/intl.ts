/**
 * Shared, cached Intl formatters.
 *
 * `Number#toLocaleString(locales, options)` and
 * `Date#toLocaleDateString(locales, options)` build a fresh Intl formatter on
 * every call, and on Hermes that is the most expensive thing a list row does
 * — every trip card, month bucket and odometer reading paid for one per
 * render. Each distinct option set is built once here and reused; output is
 * identical to the one-off calls.
 */

const numberFormats = new Map<number, Intl.NumberFormat>();

/** `value.toLocaleString(undefined, { maximumFractionDigits: digits })`, cached. */
export function formatDecimal(value: number, digits = 0): string {
  let nf = numberFormats.get(digits);
  if (!nf) {
    nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: digits });
    numberFormats.set(digits, nf);
  }
  return nf.format(value);
}

/** Locale default grouping, as `value.toLocaleString()` prints it. */
const defaultNumber = new Intl.NumberFormat();
export function formatPlain(value: number): string {
  return defaultNumber.format(value);
}

const shortMonth = new Intl.DateTimeFormat(undefined, { month: "short" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const dayMonthYear = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

// Intl's format() throws on an invalid date where toLocaleDateString printed
// "Invalid Date"; keep the old, non-crashing behaviour.
function safe(fmt: Intl.DateTimeFormat, date: Date): string {
  return Number.isNaN(date.getTime()) ? "Invalid Date" : fmt.format(date);
}

/** "Jan" */
export function formatShortMonth(date: Date): string {
  return safe(shortMonth, date);
}

/** "Jan 5" */
export function formatMonthDay(date: Date): string {
  return safe(monthDay, date);
}

/** "5 Jan 2026" (locale order) */
export function formatDayMonthYear(date: Date): string {
  return safe(dayMonthYear, date);
}
