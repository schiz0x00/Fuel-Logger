import type { DerivedFillUp } from "@/utils/analytics";
import { DEFAULT_CURRENCY, isSupportedCurrency } from "@/utils/currency";
import {
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  volumeLabel,
  type UnitSystem,
} from "@/utils/units";

/**
 * CSV construction.
 *
 * This is the pure half of the export, split out from utils/exportCsv.ts so
 * it can be exercised by the test suite. The other half writes the file and
 * hands it to the share sheet, which needs `Platform` and therefore a React
 * Native runtime — and the tests run in plain Node, where importing
 * react-native fails to transform.
 *
 * Economy is included from the DERIVED chain, not from the record, so a
 * spreadsheet never disagrees with what the app shows.
 *
 * Every value on a `DerivedFillUp` has already been converted to the display
 * unit, so the column headers are labelled from that same unit. Labelling them
 * from a record's STORED unit instead put kilometres under a "mi" header the
 * moment the user logged in one system and displayed in the other.
 *
 * Costs travel as bare numbers — a spreadsheet has to be able to sum them —
 * so the file states the currency in its own column. Without it a € export
 * and a $ export were byte-identical, and the only thing telling them apart
 * was a number nobody could place.
 */

/**
 * A cell that holds a number.
 *
 * Whether a cell is a number is stated by the caller, not guessed from what
 * the cell contains. Guessing is wrong in both directions: a total of -12.50
 * looks enough like the start of a formula for a guard to want to prefix it,
 * and prefixing it turns the cell into text that a spreadsheet cannot sum —
 * while a station genuinely named "-12.50" or "007" is text, and a
 * spreadsheet reading it as a number has silently changed the user's data.
 */
interface NumericCell {
  readonly text: string;
}

function escapeCell(val: string | NumericCell | null | undefined): string {
  if (val === null || val === undefined) return "";
  // A number is written out as it stands: it cannot be a formula, and
  // quoting it would turn it into text that cannot be summed.
  if (typeof val === "object") return val.text;
  const s = val;
  // Formula injection: a cell beginning with = + - @ is executed by Excel and
  // Sheets. A user-supplied station name must never become a live formula.
  //
  // The guard is applied to the value, and the quoting to the guarded value.
  // Appending the quote to an already-quoted cell put the apostrophe INSIDE
  // the quotes — `"'=SUM(A1,B2)"` — which a spreadsheet reads as a literal
  // string starting with an apostrophe, and which a strict RFC 4180 parser
  // reads as two fields. The station name was corrupted and the protection
  // did not work. Guard first, then quote.
  // Leading whitespace is skipped by spreadsheet importers before they
  // classify a cell, so " =cmd" is a formula to them even though it does
  // not start with one here. The apostrophe still goes on the original
  // string, whitespace and all, so the value round-trips unchanged.
  //
  // Apostrophes already at the start are skipped the same way: "'=cmd" is
  // a station a user really typed, and leaving it unguarded let the
  // importer's unguard strip its apostrophe on the way back, returning
  // "=cmd" — formula-shaped text the guard exists to prevent. Guarding it
  // too (one MORE apostrophe) keeps the pair symmetric: the importer
  // removes exactly the one added here, so every value round-trips.
  const guarded = /^(\s*'*(\s*[=+\-@])|[\t\r])/.test(s) ? `'${s}` : s;
  // A carriage return ends the row just as a newline does, so it is quoted
  // on the same terms.
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

function num(n: number | null | undefined, digits: number): NumericCell {
  if (typeof n !== "number" || !Number.isFinite(n)) {
    return { text: "" };
  }
  return { text: n.toFixed(digits) };
}

function row(...cells: (string | NumericCell | null | undefined)[]): string {
  return cells.map(escapeCell).join(",");
}

/**
 * `currency` is required, not defaulted. A default made a forgotten argument
 * silent: one call site omitted it and every exported file said `USD` whatever
 * the user had picked. A compile error is the cheap way to say that.
 */
export function buildCsv(
  rows: DerivedFillUp[],
  displayUnit: UnitSystem,
  currency: string,
): string {
  // An unrecognised code would put a blank in the only column saying what the
  // money is in, which is worse than naming a real currency.
  const money = isSupportedCurrency(currency) ? currency : DEFAULT_CURRENCY;

  const header = row(
    "Date",
    "Odometer",
    "Distance Unit",
    "Distance Since Full Tank",
    "Volume",
    "Volume Unit",
    "Price Per Unit",
    "Listed Price Per Unit",
    "Price Unit",
    "Currency",
    "Total Cost",
    "Efficiency",
    "Efficiency Unit",
    "Full Tank",
    "Flagged",
    "Station",
    "Fuel Grade",
    "Trip",
    "Notes",
    "Vehicle ID",
  );

  const body = rows.map((d) =>
    row(
      d.fillUp.date,
      num(d.odometer, 1),
      distanceLabel(displayUnit),
      num(d.distance, 1),
      num(d.volume, 3),
      volumeLabel(displayUnit),
      // The price actually PAID, which is what every screen in the app now
      // shows, so a user who pivots this file by station gets the same
      // numbers the app gives them.
      num(d.effectivePricePerUnit, 4),
      // What the pump displayed. Kept as its own column because it is a
      // different fact — a user who overrode the total with the receipt
      // figure has two real numbers here, and the spreadsheet is the one
      // place both can live.
      num(d.pricePerUnit, 4),
      priceLabel(displayUnit),
      money,
      num(d.fillUp.totalCost, 2),
      num(d.efficiency, 2),
      d.efficiency === null ? "" : efficiencyLabel(displayUnit),
      d.isFullTank ? "yes" : "partial",
      // A reset is correct data (domain rule 5), so it is named as one
      // rather than flagged as a reading to check; only a history anomaly
      // is a bad reading.
      d.anomalyReason === "history"
        ? "check reading"
        : d.anomalyReason === "odometer_reset"
          ? "odometer reset"
          : "",
      d.fillUp.station ?? "",
      d.fillUp.fuelGrade ?? "",
      d.fillUp.tripId ?? "",
      d.fillUp.notes,
      d.fillUp.vehicleId,
    ),
  );

  // Prepend a BOM so Excel opens UTF-8 station names correctly.
  return "﻿" + [header, ...body].join("\r\n");
}
