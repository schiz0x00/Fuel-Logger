import {
  parseIsoDate,
  todayIso,
  trustedAverageEfficiency,
  type DerivedFillUp,
} from "@/utils/analytics";
import { isFutureCalendarDate, isSuspiciousReading } from "@/utils/displayRules";
import { computeForecast } from "@/utils/forecast";
import { formatDayMonthYear, formatMonthDay } from "@/utils/intl";
import { formatNumber } from "@/utils/localeNumber";
import { efficiencyLabel, volumeLabel, type UnitSystem } from "@/utils/units";

/**
 * The home-screen widget's facts, as ready-to-show strings.
 *
 * A widget extension (iOS) or a background task handler (Android) renders
 * this and nothing else: it cannot import the app's formatters, so every
 * figure is formatted here, while the formatter and the domain rules are
 * still in reach. The object is strings and booleans only, small enough to
 * serialise into a widget snapshot without a second thought.
 *
 * The next fill-up is a calendar DATE ("Next fill-up around 14 Dec"), never
 * a countdown. A widget is redrawn rarely, so "in 2 days" goes stale
 * overnight while a future date stays true until the forecast itself moves.
 * Once the projected date has passed, though, the forecast clamps it to
 * "now" — the day this summary was built — so printing that date would go
 * stale the next morning. That case prints "Fill-up due about now" instead,
 * which stays true however long the widget sits undrawn.
 */

// One fraction digit, always shown — the same presentation as the
// dashboard hero's economy figure.
const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export interface WidgetSummaryInput {
  /** The active vehicle's derived chain, oldest first. */
  chain: DerivedFillUp[];
  unitSystem: UnitSystem;
  /**
   * The user's currency code, carried with the rest of the settings
   * snapshot. No money figure is shown, so nothing here is formatted from
   * it yet; accepting it keeps the snapshot one shape.
   */
  currency: string;
  activeVehicle: { name: string } | null;
  now: number;
}

export interface WidgetSummary {
  vehicleName: string;
  /** The headline economy figure, formatted, or "—" when there is none. */
  headlineValue: string;
  headlineUnit: string;
  headlineCaption: string;
  /**
   * An explanatory line for the empty and distrusted states ("Log two full
   * tanks…", "Check this reading"), or "" when the headline needs none.
   */
  message: string;
  /** "Last fill-up 12 Feb · 10 gal", "Nothing logged yet", or "". */
  lastFillUpText: string;
  /** "Next fill-up around 26 Feb", "Fill-up due about now", or "" when none. */
  nextFillUpText: string;
  /** No vehicle, nothing logged, or not enough full tanks to measure. */
  isEmpty: boolean;
  hasVehicle: boolean;
  accessibilityLabel: string;
}

/** Newest entry carrying an economy reading, plus whether it looks wrong. */
function latestMeasured(chain: DerivedFillUp[]) {
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const entry = chain[i];
    if (entry.efficiency !== null) {
      return {
        efficiency: entry.efficiency,
        isSuspicious: isSuspiciousReading(entry),
      };
    }
  }
  return null;
}

export function buildWidgetSummary(input: WidgetSummaryInput): WidgetSummary {
  const { chain, unitSystem, activeVehicle, now } = input;
  const unit = efficiencyLabel(unitSystem);

  if (activeVehicle === null) {
    const message = "Add a vehicle to see your fuel economy here";
    return {
      vehicleName: "",
      headlineValue: "—",
      headlineUnit: unit,
      headlineCaption: "Fuel Logger",
      message,
      lastFillUpText: "",
      nextFillUpText: "",
      isEmpty: true,
      hasVehicle: false,
      accessibilityLabel: `Fuel Logger. ${message}.`,
    };
  }

  const vehicleName = activeVehicle.name.trim();
  const displayName = vehicleName === "" ? "Fuel Logger" : vehicleName;

  const last = chain.length > 0 ? chain[chain.length - 1] : null;
  let lastFillUpText = "";
  if (last !== null) {
    const parsed = parseIsoDate(last.fillUp.date);
    // An imported backup can carry a fill-up dated in the future. Shown as
    // an ordinary last fill-up it reads as history, so — as the dashboard
    // hero does — the case is named, with the year.
    lastFillUpText =
      parsed === null
        ? "Last fill-up date unknown"
        : isFutureCalendarDate(last.fillUp.date, todayIso(new Date(now)))
          ? `Last fill-up dated ${formatDayMonthYear(parsed)}, in the future`
          : `Last fill-up ${formatMonthDay(parsed)} · ${formatNumber(last.volume, 1)} ${volumeLabel(unitSystem)}`;
  }

  const forecast = computeForecast(chain, now);
  const nextFillUpText =
    forecast.nextFillUpDate === null
      ? ""
      : forecast.daysUntilNextFillUp !== null &&
          forecast.daysUntilNextFillUp <= 0
        ? "Fill-up due about now"
        : `Next fill-up around ${formatMonthDay(forecast.nextFillUpDate)}`;

  const latest = latestMeasured(chain);

  // Nothing measured yet. The wording is the dashboard hero's, so the
  // widget and the screen tell the same story about the same history:
  // nothing logged at all is an invitation, one full tank is a baseline.
  if (latest === null) {
    const message =
      chain.length === 0
        ? "Log two full tanks to see your economy"
        : "Economy needs two full tanks to measure";
    if (chain.length === 0) lastFillUpText = "Nothing logged yet";
    return {
      vehicleName,
      headlineValue: "—",
      headlineUnit: unit,
      headlineCaption: "Last fill-up economy",
      message,
      lastFillUpText,
      nextFillUpText,
      isEmpty: true,
      hasVehicle: true,
      accessibilityLabel: `${displayName}. ${lastFillUpText}. ${message}.`,
    };
  }

  // A suspicious latest reading must not be presented as the economy —
  // the dashboard already refuses to rank one, and a widget headline
  // would be the ranking. The vehicle's usual stands in when there is
  // one; without a usual there is no honest figure to headline, so the
  // widget says to check the reading instead of printing it as fact.
  if (latest.isSuspicious) {
    const usual = trustedAverageEfficiency(chain, unitSystem);
    if (usual !== null) {
      const message = "Latest reading flagged — showing your usual";
      return {
        vehicleName,
        headlineValue: oneDp.format(usual),
        headlineUnit: unit,
        headlineCaption: "Your usual economy",
        message,
        lastFillUpText,
        nextFillUpText,
        isEmpty: false,
        hasVehicle: true,
        accessibilityLabel: `${displayName}. Your usual economy ${oneDp.format(usual)} ${unit}. Latest reading flagged as a possible typo. ${lastFillUpText}.${nextFillUpText === "" ? "" : ` ${nextFillUpText}.`}`,
      };
    }
    const message = "Check this reading";
    return {
      vehicleName,
      headlineValue: "—",
      headlineUnit: unit,
      headlineCaption: "Last fill-up economy",
      message,
      lastFillUpText,
      nextFillUpText,
      isEmpty: true,
      hasVehicle: true,
      accessibilityLabel: `${displayName}. No fuel economy reading yet. Check this reading.${lastFillUpText === "" ? "" : ` ${lastFillUpText}.`}${nextFillUpText === "" ? "" : ` ${nextFillUpText}.`}`,
    };
  }

  return {
    vehicleName,
    headlineValue: oneDp.format(latest.efficiency),
    headlineUnit: unit,
    headlineCaption: "Last fill-up economy",
    message: "",
    lastFillUpText,
    nextFillUpText,
    isEmpty: false,
    hasVehicle: true,
    accessibilityLabel: `${displayName}. Last fill-up economy ${oneDp.format(latest.efficiency)} ${unit}.${lastFillUpText === "" ? "" : ` ${lastFillUpText}.`}${nextFillUpText === "" ? "" : ` ${nextFillUpText}.`}`,
  };
}
