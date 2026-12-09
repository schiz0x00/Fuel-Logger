import { formatDecimal, getNumberLocale, setIntlNumberLocale } from "@/utils/intl";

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
 *
 * Locales are not all "," and "." with ASCII digits. In fa-IR or ar-EG a
 * seeded field holds e.g. "۱۲٫۵" — Persian or Arabic-Indic digits with an
 * Arabic decimal separator — and a parser that only knew "," and "." read
 * the app's own seed back as null, so every numeric edit form opened
 * "edited" and refused to save. Both separators therefore come from
 * `formatToParts`, and any Unicode decimal digit is transliterated to
 * ASCII before parsing.
 */

let cachedDecimalSeparator: string | null = null;
let cachedGroupSeparator: string | null = null;
// The locale the cached separators were derived under, so changing it
// through utils/intl.ts cannot leave stale separators behind.
let cachedForLocale: string | undefined | null = null;

function separatorsParts(): Intl.NumberFormatPart[] {
  // A try body may not contain a branch, so the fallback lives outside it.
  let parts: Intl.NumberFormatPart[] = [];
  try {
    parts = Intl.NumberFormat(getNumberLocale()).formatToParts(1234567.8);
  } catch {
    // Intl is unavailable on this engine; a period is the safe default.
  }
  return parts;
}

function refreshSeparators(): void {
  const locale = getNumberLocale();
  if (cachedForLocale === locale && cachedDecimalSeparator !== null) return;
  const parts = separatorsParts();
  const decimal = parts.find((p) => p.type === "decimal");
  const group = parts.find((p) => p.type === "group");
  cachedDecimalSeparator = decimal === undefined ? "." : decimal.value;
  cachedGroupSeparator = group === undefined ? "," : group.value;
  cachedForLocale = locale;
}

export function decimalSeparator(): string {
  refreshSeparators();
  return cachedDecimalSeparator ?? ".";
}

export function groupSeparator(): string {
  refreshSeparators();
  return cachedGroupSeparator ?? ",";
}

/**
 * Sets the locale the separators (and `formatNumber`) are derived from.
 * Passing undefined restores the device locale. This is what lets a test
 * on a machine in one locale exercise a fa-IR-style configuration.
 */
export function setNumberLocale(locale: string | undefined): void {
  setIntlNumberLocale(locale);
  cachedDecimalSeparator = null;
  cachedGroupSeparator = null;
  cachedForLocale = null;
}

// Regular spaces plus the narrow no-break and thin spaces several locales use
// as group separators.
const SPACE_CHARS = /[\s   ]/g;

// Unicode decimal-digit blocks: each runs 0-9 in order, so a digit's value
// is its offset from the block start. Arabic-Indic and Extended
// Arabic-Indic (Persian) are the ones fa-IR and ar-EG seed fields with;
// the rest keep the same round trip working in other scripts.
const DIGIT_BLOCK_STARTS = [
  0x0660, // Arabic-Indic
  0x06f0, // Extended Arabic-Indic (Persian)
  0x07c0, // NKo
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Oriya
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0x0de6, // Sinhala
  0x0e50, // Thai
  0x0ed0, // Lao
  0x0f20, // Tibetan
  0x1040, // Myanmar
  0x1090, // Myanmar Shan
  0x17e0, // Khmer
  0x1810, // Mongolian
  0x1946, // Limbu
  0x19d0, // New Tai Lue
  0x1a80, // Tai Tham Hora
  0x1a90, // Tai Tham Tham
  0x1b50, // Balinese
  0x1bb0, // Sundanese
  0x1c40, // Lepcha
  0x1c50, // Ol Chiki
  0xa620, // Vai
  0xa8d0, // Saurashtra
  0xa900, // Kayah Li
  0xa9d0, // Javanese
  0xa9f0, // Myanmar Tai Laing
  0xaa50, // Cham
  0xabf0, // Meetei Mayek
  0xff10, // Fullwidth
];

function transliterateDigits(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    let digit = -1;
    for (const start of DIGIT_BLOCK_STARTS) {
      if (code >= start && code <= start + 9) {
        digit = code - start;
        break;
      }
    }
    out += digit >= 0 ? String(digit) : ch;
  }
  return out;
}

const ARABIC_DECIMAL_SEPARATOR = "٫";
const ARABIC_THOUSANDS_SEPARATOR = "٬";

function removeAll(value: string, separator: string): string {
  return separator === "" ? value : value.split(separator).join("");
}

/**
 * Parses a number the user typed, in their own locale. Returns null for
 * anything that is not one well-formed number, so callers can tell "empty" and
 * "nonsense" apart from zero.
 */
export function parseLocalizedNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const stripped = removeAll(transliterateDigits(trimmed).replace(SPACE_CHARS, ""), ARABIC_THOUSANDS_SEPARATOR);
  const decimal = decimalSeparator();
  const group = groupSeparator();
  let normalised: string;
  if (decimal === ",") {
    // The Arabic decimal separator counts as this locale's decimal
    // separator, so the multiple-separator check covers it too.
    const asComma = stripped.split(ARABIC_DECIMAL_SEPARATOR).join(",");
    if (asComma.split(",").length > 2) return null;
    normalised = removeAll(asComma, ".");
    if (group !== "." && group !== ",") {
      normalised = removeAll(normalised, group);
    }
    normalised = normalised.split(",").join(".");
  } else {
    normalised = stripped.split(ARABIC_DECIMAL_SEPARATOR).join(".");
    if (decimal !== ".") {
      normalised = normalised.split(decimal).join(".");
    }
    if (group !== decimal && group !== ".") {
      normalised = removeAll(normalised, group);
    }
    normalised = normalised.replace(/,/g, "");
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
