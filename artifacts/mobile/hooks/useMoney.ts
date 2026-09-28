import { useCallback, useMemo } from "react";

import { useSettings } from "@/context/SettingsContext";
import {
  DEFAULT_CURRENCY,
  formatMoney,
  formatMoneyCompact,
  formatUnitPrice,
} from "@/utils/currency";

/**
 * Currency formatting bound to the user's choice.
 *
 * Every screen formats money through this rather than writing "$" — which is
 * how the app got to be wrong for most of the world. The formatters are
 * memoised on the currency code, because a row in the history list calls them
 * and Intl formatter construction is not free.
 */
export interface Money {
  /** "$1,204.55" */
  format: (value: number | null | undefined) => string;
  /** "$1,205" — rounded, for a headline figure. */
  formatCompact: (value: number | null | undefined) => string;
  /** "$3.499" — per-unit prices conventionally show more precision. */
  formatUnit: (value: number | null | undefined) => string;
  /** The currency code, e.g. "USD". */
  code: string;
}

export function useMoney(): Money {
  const { currency } = useSettings();
  const code = currency || DEFAULT_CURRENCY;

  const format = useCallback(
    (value: number | null | undefined) => formatMoney(value, code),
    [code],
  );
  const formatCompact = useCallback(
    (value: number | null | undefined) => formatMoneyCompact(value, code),
    [code],
  );
  const formatUnit = useCallback(
    (value: number | null | undefined) => formatUnitPrice(value, code),
    [code],
  );

  return useMemo(
    () => ({ format, formatCompact, formatUnit, code }),
    [format, formatCompact, formatUnit, code],
  );
}

/** The plain formatter, for code outside React (CSV export, notifications). */
export function moneyFormatter(code: string = DEFAULT_CURRENCY) {
  return {
    format: (value: number | null | undefined) => formatMoney(value, code),
    formatCompact: (value: number | null | undefined) =>
      formatMoneyCompact(value, code),
    formatUnit: (value: number | null | undefined) => formatUnitPrice(value, code),
  };
}
