import { formatDecimal } from "@/utils/intl";

/**
 * Locale-aware number parsing and formatting.
 *
 * The keypad renders the locale's decimal separator, so a user in Germany types
 * "12,5". `parseFloat("12,5")` is 12, which passes every guard in a form and
 * is stored as 12 litres. Every numeric field in this app goes through here.
 *
 * This lives in its own module because two forms needed the same parser, and
 * two copies of a parser is two chances for them to disagree — the second
 * copy in app/trip.tsx had already lost the narrow-no-break-space handling
 * that the first one had.
 */

let cachedDecimalSeparator: string | null = null;

function decimalSeparatorParts(): Intl.NumberFormatPart[] {
  // A try body may not contain a branch, so the fallback lives outside it.
  let parts: Intl.NumberFormatPart[] = [];
  try {
    parts = Intl.NumberFormat().formatToParts(1.1);
  } catch {
    // Intl is unavailable on this engine; a period is the safe default.
  }
  return parts;
}

export function decimalSeparator(): string {
  if (cachedDecimalSeparator !== null) return cachedDecimalSeparator;
  const match = decimalSeparatorParts().find((p) => p.type === "decimal");
  cachedDecimalSeparator = match === undefined ? "." : match.value;
  return cachedDecimalSeparator;
}

// Regular spaces plus the narrow no-break and thin spaces several locales use
// as group separators.
const SPACE_CHARS = /[\s   ]/g;

/**
 * Parses a number the user typed, in their own locale. Returns null for
 * anything that is not one well-formed number, so callers can tell "empty" and
 * "nonsense" apart from zero.
 */
export function parseLocalizedNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const stripped = trimmed.replace(SPACE_CHARS, "");
  let normalised: string;
  if (decimalSeparator() === ",") {
    if (stripped.split(",").length > 2) return null;
    normalised = stripped.replace(/\./g, "").replace(",", ".");
  } else {
    normalised = stripped.replace(/,/g, "");
  }
  if (normalised === "") return null;
  // "5", "5.", ".5", "5.25" and nothing else: no exponents, no stray signs.
  if (!/^\d*(\.\d*)?$/.test(normalised)) return null;
  const value = Number(normalised);
  return Number.isFinite(value) ? value : null;
}

/**
 * Whether a text field still holds the stored value. Numeric, so "12.50" and
 * 12.5 are the same entry and an untouched edit form is not reported dirty
 * because of a float printed at full precision.
 */
export function sameNumber(raw: string, stored: number | undefined): boolean {
  if (stored === undefined) return raw.trim() === "";
  const parsed = parseLocalizedNumber(raw);
  return parsed !== null && Math.abs(parsed - stored) < 1e-6;
}

/**
 * The only way a number reaches a numeric input in this app, seeded or
 * written. `String(value)` would be wrong: it always emits a period, and
 * parseLocalizedNumber reads that period as a group separator in every
 * comma-decimal locale, so a seed of "47.312" comes back as 47312. `digits` has
 * to be at least the precision the value was rounded to, or the seed does not
 * survive the round trip and the form calls itself edited the moment it opens.
 */
export function formatNumber(value: number, digits = 0): string {
  return formatDecimal(value, digits);
}
