/**
 * Currency.
 *
 * The app previously hardcoded "$" everywhere, which is wrong for most of the
 * world and quietly wrong for the UK, Canada, Australia and New Zealand even
 * where the symbol happens to be similar. Fuel is bought in local currency
 * almost everywhere, so this is table stakes rather than a nice-to-have.
 *
 * Formatters are built lazily and cached per (currency, fraction digits)
 * because constructing an Intl.NumberFormat is expensive and these are
 * called per row in the history list.
 */

export interface CurrencyOption {
  code: string;
  label: string;
  symbol: string;
}

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: "USD", label: "US Dollar", symbol: "$" },
  { code: "EUR", label: "Euro", symbol: "€" },
  { code: "GBP", label: "British Pound", symbol: "£" },
  { code: "JPY", label: "Japanese Yen", symbol: "¥" },
  { code: "CNY", label: "Chinese Yuan", symbol: "¥" },
  { code: "CAD", label: "Canadian Dollar", symbol: "$" },
  { code: "AUD", label: "Australian Dollar", symbol: "$" },
  { code: "NZD", label: "New Zealand Dollar", symbol: "$" },
  { code: "CHF", label: "Swiss Franc", symbol: "CHF" },
  { code: "SEK", label: "Swedish Krona", symbol: "kr" },
  { code: "NOK", label: "Norwegian Krone", symbol: "kr" },
  { code: "DKK", label: "Danish Krone", symbol: "kr" },
  { code: "PLN", label: "Polish Zloty", symbol: "zł" },
  { code: "CZK", label: "Czech Koruna", symbol: "Kč" },
  { code: "HUF", label: "Hungarian Forint", symbol: "Ft" },
  { code: "INR", label: "Indian Rupee", symbol: "₹" },
  { code: "BRL", label: "Brazilian Real", symbol: "R$" },
  { code: "MXN", label: "Mexican Peso", symbol: "$" },
  { code: "ZAR", label: "South African Rand", symbol: "R" },
  { code: "KRW", label: "South Korean Won", symbol: "₩" },
  { code: "SGD", label: "Singapore Dollar", symbol: "$" },
  { code: "TRY", label: "Turkish Lira", symbol: "₺" },
];

export const DEFAULT_CURRENCY = "USD";

export function isSupportedCurrency(code: string): boolean {
  return CURRENCY_OPTIONS.some((c) => c.code === code);
}

export function currencySymbol(code: string): string {
  return CURRENCY_OPTIONS.find((c) => c.code === code)?.symbol ?? "$";
}

/** Currencies the locale formatter is known not to place a decimal point in. */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);

export function currencyFractionDigits(code: string): number {
  return ZERO_DECIMAL.has(code) ? 0 : 2;
}

const cache = new Map<string, Intl.NumberFormat>();

function formatter(code: string, digits: number): Intl.NumberFormat {
  const key = `${code}:${digits}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let made: Intl.NumberFormat;
  try {
    made = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  } catch {
    // An unknown code throws a RangeError. Falling back to the symbol keeps
    // the screen rendering rather than taking the whole tab down.
    made = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }
  cache.set(key, made);
  return made;
}

function safeNumber(value: number): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** A full amount, e.g. "$1,204.55". */
export function formatMoney(
  value: number | null | undefined,
  code: string = DEFAULT_CURRENCY,
): string {
  const n = safeNumber(value ?? NaN);
  if (n === null) return "—";
  return formatter(code, currencyFractionDigits(code)).format(n);
}

/**
 * A rounded amount for a headline figure, where "$1,205" reads better than
 * "$1,204.55". Still currency-formatted, so grouping and symbol placement
 * follow the user's locale.
 */
export function formatMoneyCompact(
  value: number | null | undefined,
  code: string = DEFAULT_CURRENCY,
): string {
  const n = safeNumber(value ?? NaN);
  if (n === null) return "—";
  const abs = Math.abs(n);
  if (abs >= 10_000) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: code,
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(n);
    } catch {
      return formatter(code, 0).format(n);
    }
  }
  return formatter(code, currencyFractionDigits(code)).format(n);
}

/** A per-unit price, which conventionally shows more precision than a total. */
export function formatUnitPrice(
  value: number | null | undefined,
  code: string = DEFAULT_CURRENCY,
): string {
  const n = safeNumber(value ?? NaN);
  if (n === null) return "—";
  return formatter(code, 3).format(n);
}

export function moneyLabel(code: string = DEFAULT_CURRENCY): string {
  return currencySymbol(code);
}

/** Best-effort default for a fresh install, from the device locale. */
export function guessCurrencyFromLocale(tag: string | undefined | null): string {
  if (!tag) return DEFAULT_CURRENCY;
  try {
    const region = tag.split(/[-_]/).pop()?.toUpperCase() ?? "";
    const byRegion: Record<string, string> = {
      US: "USD", GB: "GBP", IE: "EUR", DE: "EUR", FR: "EUR", ES: "EUR",
      IT: "EUR", PT: "EUR", NL: "EUR", BE: "EUR", AT: "EUR", FI: "EUR",
      GR: "EUR", LU: "EUR", SK: "EUR", SI: "EUR", EE: "EUR", LV: "EUR",
      LT: "EUR", CY: "EUR", MT: "EUR", HR: "EUR",
      JP: "JPY", CN: "CNY", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF",
      SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", IN: "INR",
      BR: "BRL", MX: "MXN", ZA: "ZAR", KR: "KRW", SG: "SGD", TR: "TRY",
    };
    return byRegion[region] ?? DEFAULT_CURRENCY;
  } catch {
    return DEFAULT_CURRENCY;
  }
}
