import {
  parseIsoDate,
  todayIso,
  trustedAverageEfficiency,
  type DerivedFillUp,
} from "@/utils/analytics";
import {
  isFutureCalendarDate,
  isSuspiciousReading,
  latestMeasuredEconomyCaption,
} from "@/utils/displayRules";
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
 * Once the projected date is today or earlier, though, printing that date
 * would go stale the next morning — the forecast clamps a passed date to
 * "now", and a fraction of today is still today. That case prints "Fill-up
 * due about now" instead, which stays true however long the widget sits.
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
  /**
   * Whether any vehicle exists at all, including archived ones. Without it
   * "no active vehicle" cannot be told apart from a fresh install, and the
   * widget would tell someone with vehicles to add one. Optional so
   * existing callers keep compiling; absent means no vehicles, the
   * fresh-install reading.
   */
  hasAnyVehicle?: boolean;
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

/**
 * Joins fragments into one spoken label, one sentence each. A fragment may
 * already end with sentence punctuation — a German month-day does ("12.
 * Feb."), so appending the label's own period would speak "Feb.." A join
 * that adds a period only where the fragment has no sentence punctuation
 * yet keeps every locale to one period per sentence.
 */
function joinSentences(parts: string[]): string {
  return parts
    .filter((part) => part !== "")
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(" ");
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
  const hasAnyVehicle = input.hasAnyVehicle ?? false;

  if (activeVehicle === null) {
    // Vehicles that exist but are not active (all archived, or the
    // selection cleared) need choosing or un-archiving in the app — telling
    // that user to add a vehicle invites a duplicate.
    const message = hasAnyVehicle
      ? "Choose a vehicle in Fuel Logger"
      : "Add a vehicle to see your fuel economy here";
    return {
      vehicleName: "",
      headlineValue: "—",
      headlineUnit: unit,
      headlineCaption: "Fuel Logger",
      message,
      lastFillUpText: "",
      nextFillUpText: "",
      isEmpty: true,
      hasVehicle: hasAnyVehicle,
      accessibilityLabel: joinSentences(["Fuel Logger", message]),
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
  // Due about now is a CALENDAR judgement, not a fractional one: a forecast
  // 0.3 days out whose projected instant is still today prints today's date,
  // which is wrong tomorrow on a widget that may not redraw. So the projected
  // date is due once its calendar day is today or earlier, however much of
  // today is left of it.
  const projected = forecast.nextFillUpDate;
  const dueAboutNow =
    projected !== null &&
    forecast.daysUntilNextFillUp !== null &&
    (forecast.daysUntilNextFillUp <= 0 ||
      !isFutureCalendarDate(todayIso(projected), todayIso(new Date(now))));
  const nextFillUpText =
    projected === null
      ? ""
      : dueAboutNow
        ? "Fill-up due about now"
        : `Next fill-up around ${formatMonthDay(projected)}`;

  const latest = latestMeasured(chain);

  // When the newest fill-up carries no figure of its own — a partial, or a
  // full tank that closed a reset — the figure below scans back to the
  // newest MEASURED tank, an older fill-up than the date beside it. The
  // caption names the tank the figure belongs to, so it is not attributed
  // to the fill-up beside it.
  const measuredCaption = latestMeasuredEconomyCaption(chain);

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
      accessibilityLabel: joinSentences([displayName, lastFillUpText, message]),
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
        accessibilityLabel: joinSentences([
          displayName,
          `Your usual economy ${oneDp.format(usual)} ${unit}`,
          "Latest reading flagged as a possible typo",
          lastFillUpText,
          nextFillUpText,
        ]),
      };
    }
    const message = "Check this reading";
    return {
      vehicleName,
      headlineValue: "—",
      headlineUnit: unit,
      headlineCaption: measuredCaption,
      message,
      lastFillUpText,
      nextFillUpText,
      isEmpty: true,
      hasVehicle: true,
      accessibilityLabel: joinSentences([
        displayName,
        "No fuel economy reading yet",
        "Check this reading",
        lastFillUpText,
        nextFillUpText,
      ]),
    };
  }

  return {
    vehicleName,
    headlineValue: oneDp.format(latest.efficiency),
    headlineUnit: unit,
    headlineCaption: measuredCaption,
    message: "",
    lastFillUpText,
    nextFillUpText,
    isEmpty: false,
    hasVehicle: true,
    accessibilityLabel: joinSentences([
      displayName,
      `${measuredCaption} ${oneDp.format(latest.efficiency)} ${unit}`,
      lastFillUpText,
      nextFillUpText,
    ]),
  };
}
