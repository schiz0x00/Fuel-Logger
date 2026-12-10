import type { FillUp, FuelGrade } from "@/types";
import { FillUpSchema } from "@/utils/dataValidation";
import {
  convertDistance,
  convertVolume,
  type UnitSystem,
} from "@/utils/units";

/**
 * CSV import: the reader that round-trips utils/csv.ts and reads the files
 * other fuel apps export.
 *
 * This module is pure, like the rest of the domain layer: no React, no
 * storage, no context, and — critically — no `utils/localeNumber.ts`. The
 * locale parser answers "how does THIS device write numbers", but a file's
 * number format is a property of the file, not of the device that happens to
 * open it. Reading a European export through an American locale (or the
 * reverse) turns `12,5` into 125 or 12.5 depending on who picked the file up,
 * so every separator decision below is made from the file's own contents and
 * the delimiter it uses, never from `Intl`.
 *
 * Ids are deterministic (rule 10 below) so that importing the same file twice
 * merges into the existing history instead of doubling it: a re-import finds
 * the same ids — and, for a re-import of the app's own export into a history
 * whose records carry different ids, the same vehicle/date/odometer/volume
 * within tolerance — and skips those rows as duplicates rather than adding
 * them again.
 */

export type CsvDelimiter = "," | ";" | "\t";

/**
 * Parses CSV text into rows of cells (RFC 4180), and reports the delimiter
 * it detected.
 *
 * Delimiter detection runs on the first non-blank, non-section line and
 * counts each candidate OUTSIDE quotes: a header such as `"Station, North"`
 * must not make a semicolon file look comma-delimited, and a quoted comma in
 * the first line must not win an election it was never a candidate in.
 */
export function parseCsvTable(text: string): {
  rows: string[][];
  delimiter: CsvDelimiter;
  /**
   * The 1-based line in the original text where each row starts, parallel
   * to `rows`. A rejected row is reported by this line, so the user can
   * find it in their file even when the history table is the second or
   * third section of a sectioned export.
   */
  lineNumbers: number[];
} {
  const withoutBom = text.startsWith("﻿") ? text.slice(1) : text;
  const delimiter = detectDelimiter(withoutBom);
  const { rows, lineNumbers } = parseRows(withoutBom, delimiter);
  // Fully blank rows carry no record. Dropping them here — rather than at
  // every consumer — keeps a stray empty line at the end of an export from
  // being reported as a rejected row the user is asked to explain. Their
  // line numbers drop with them; the rows that remain keep the line they
  // actually start on.
  const keptRows: string[][] = [];
  const keptLineNumbers: number[] = [];
  rows.forEach((row, index) => {
    if (row.every((cell) => cell.trim() === "")) return;
    keptRows.push(row);
    keptLineNumbers.push(lineNumbers[index] ?? index + 1);
  });
  return { rows: keptRows, delimiter, lineNumbers: keptLineNumbers };
}

const DELIMITER_CANDIDATES: readonly CsvDelimiter[] = [",", ";", "\t"];

function detectDelimiter(text: string): CsvDelimiter {
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim() === "") continue;
    // A section marker (`## Log`) is not a table header, so it must not be
    // the line the delimiter is detected from: Fuelio's first marker line
    // contains no delimiter at all, and detecting from it would fall back to
    // comma for a semicolon file and split every header name apart.
    const trimmed = line.trim();
    const unquoted = trimmed.startsWith('"') ? trimmed.slice(1) : trimmed;
    if (unquoted.startsWith("#")) continue;

    let best: CsvDelimiter = ",";
    let bestCount = 0;
    for (const candidate of DELIMITER_CANDIDATES) {
      const count = countOutsideQuotes(line, candidate);
      // Strictly greater: ties (and a zero count everywhere) keep the comma
      // fallback, which is the delimiter the app's own export writes.
      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    }
    return best;
  }
  return ",";
}

function countOutsideQuotes(line: string, candidate: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      // A doubled quote inside a quoted field is an escaped quote, not the
      // end of the field. Toggling on both would leave the counter believing
      // it is outside quotes for the rest of the line.
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === candidate) {
      count += 1;
    }
  }
  return count;
}

function parseRows(
  text: string,
  delimiter: CsvDelimiter,
): { rows: string[][]; lineNumbers: number[] } {
  const rows: string[][] = [];
  const lineNumbers: number[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  // The current physical line (1-based) and the line the row being built
  // started on. A quoted newline advances the physical line without ending
  // the row, so a multi-line cell's row is reported at the line it began.
  let line = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          // RFC 4180: "" inside a quoted field is one literal quote. This is
          // how the app's export writes a note containing a quotation mark,
          // and reading only the first " would truncate the note there.
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        // Inside quotes the delimiter and line endings are data, not
        // structure: a station named "Shell, North" and a note spanning two
        // lines both rely on this. A line ending inside quotes still
        // advances the physical line — CRLF once, not twice — so the rows
        // after this one keep their true line numbers.
        if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) {
          line += 1;
        }
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field === "") {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      // CRLF is one row ending, not two: consuming the LF with the CR stops
      // every exported row from being followed by a phantom blank row.
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      lineNumbers.push(rowStartLine);
      row = [];
      line += 1;
      rowStartLine = line;
      continue;
    }
    field += ch;
  }

  // A missing final newline must not lose the last record: files trimmed by
  // an editor, or written by a tool that does not terminate the last row,
  // would otherwise silently drop their final fill-up.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
    lineNumbers.push(rowStartLine);
  }
  return { rows, lineNumbers };
}

/**
 * Reads a number written in the FILE's conventions.
 *
 * The rules are deliberately mechanical, because the alternative — guessing
 * from the device locale — reads the same file as two different amounts of
 * fuel on two different phones. Notes on the ambiguous cases:
 *
 * - Both separators present: the LAST one is the decimal separator (`1,234.56`
 *   and `1.234,56` are both 1234.56), because a group separator can repeat but
 *   a decimal separator cannot, so the last separator is the one that cannot
 *   be a group separator.
 * - Only commas: a single comma NOT followed by exactly three digits to the
 *   end is decimal (`12,5`); a single comma followed by exactly three digits
 *   (`1,234`), and any run of commas, are group separators. Three trailing
 *   digits is the shape a thousands group takes, and a price or volume with
 *   exactly three decimal digits and a comma is indistinguishable from it —
 *   the file has to pick one reading, and grouping is the one that keeps
 *   `1,234` (a plausible odometer) from becoming 1.234.
 * - Only dots: one dot is decimal (`47.312` litres); more than one is a group
 *   separator (`1.234.567`). In a comma-decimal file a dot still groups
 *   (`12.345` is twelve thousand) — except a lone dot NOT followed by exactly
 *   three digits (`45.5`, `1.59`), which cannot be a thousands group and so
 *   stays a decimal point even there.
 *
 * Anything that is not then a plain unsigned decimal is rejected rather than
 * repaired: `12 L`, `$12`, `-5` and `1e3` stay `null` so the caller can report
 * the row instead of importing a number nobody actually wrote. Stripping a
 * currency symbol or unit letters would be guessing which part of the cell
 * was the number — and guessing wrong on money is worse than rejecting it.
 */
export function parseCsvNumber(
  raw: string,
  // The delimiter no longer decides the reading on its own — the digit rule
  // above does — but it stays in the signature so a caller holding the file's
  // delimiter reads the number in the file's context, and so the rule can be
  // revisited in one place if a format shows up that needs it.
  _delimiter: CsvDelimiter,
  // Set by the caller from the whole file (see decimalSeparatorEvidence): in
  // a comma-decimal file a lone comma is the decimal separator in every cell,
  // even when three digits follow it, and dots group thousands instead —
  // subject to the lone-dot exception above.
  commaDecimal = false,
): number | null {
  // Spaces are group separators in some locales (`1 234,56`); NBSP, narrow
  // NBSP and thin space are the same separator wearing typographic clothes,
  // and an export written in French uses them. Removing only the ASCII space
  // would leave the rest in place to fail the digit check below.
  let s = raw.trim().replace(/[    ]/g, "");
  if (s === "") return null;

  const hasDot = s.includes(".");
  const hasComma = s.includes(",");

  if (hasDot && hasComma) {
    // Both separators present settles itself in either convention: the last
    // one cannot be a group separator, because a group separator can repeat
    // and a decimal separator cannot.
    const decimal = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
    const group = decimal === "." ? "," : ".";
    s = s.split(group).join("");
    if (decimal === ",") s = s.split(",").join(".");
  } else if (hasComma && commaDecimal) {
    const commaCount = s.split(",").length - 1;
    if (commaCount === 1) {
      s = s.split(",").join(".");
    } else {
      // Earlier commas group; the last one decimals, as with both separators.
      const last = s.lastIndexOf(",");
      s = s.slice(0, last).split(",").join("") + "." + s.slice(last + 1);
    }
  } else if (hasComma) {
    const commaCount = s.split(",").length - 1;
    const afterComma = s.slice(s.indexOf(",") + 1);
    const isThousandsGroup = /^\d{3}$/.test(afterComma);
    if (commaCount === 1 && !isThousandsGroup) {
      s = s.split(",").join(".");
    } else {
      s = s.split(",").join("");
    }
  } else if (hasDot) {
    if (commaDecimal) {
      // In a comma-decimal file a dot can only be grouping (`12.345` is
      // twelve thousand three hundred forty-five): reading it as a decimal
      // point would resurrect the hundred-fold error the file decision
      // exists to prevent. The one exception is a lone dot not followed by
      // exactly three digits (`1.59`): a thousands group is exactly three
      // digits, so such a dot cannot be grouping and must be a decimal
      // point — a file showing both kinds of evidence keeps the comma
      // reading elsewhere, but this cell still reads as written.
      const dotCount = s.split(".").length - 1;
      const afterDot = s.slice(s.indexOf(".") + 1);
      if (!(dotCount === 1 && !/^\d{3}$/.test(afterDot))) {
        s = s.split(".").join("");
      }
    } else {
      const dotCount = s.split(".").length - 1;
      if (dotCount > 1) s = s.split(".").join("");
    }
  }

  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const value = Number(s);
  return Number.isFinite(value) ? value : null;
}

/**
 * The decimal-separator evidence one cell carries, or null when it carries
 * none. Decided from every numeric cell in the file before any cell is
 * parsed (see the caller, which applies one file-level decision).
 *
 * Per cell the decision is impossible for `45,123`: three digits after a lone
 * comma is the shape of a thousands group, and it is also a volume written to
 * three decimal places — which is exactly the precision fuel is sold at. The
 * file's other cells settle what such a cell cannot:
 *
 * - A lone comma NOT followed by exactly three digits (`12,5`) cannot be
 *   grouping at all, so it is comma-decimal evidence; a lone dot NOT followed
 *   by exactly three digits (`45.5`, `1.59`, `12345.6`) likewise cannot be
 *   grouping, so it is dot-decimal evidence. A separator followed by exactly
 *   three digits is the ambiguous shape and evidences neither.
 * - A cell carrying both separators evidences its LAST separator
 *   (`1.234,56` for the comma, `1,234.56` for the dot), because a group
 *   separator can repeat but a decimal separator cannot.
 */
function decimalSeparatorEvidence(cell: string): "comma" | "dot" | null {
  const s = cell.trim().replace(/[\s   ]/g, "");
  if (!/^[\d.,]+$/.test(s)) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    return s.lastIndexOf(",") > s.lastIndexOf(".") ? "comma" : "dot";
  }
  if (hasComma) {
    if (s.split(",").length - 1 !== 1) return null;
    return /^\d{3}$/.test(s.slice(s.indexOf(",") + 1)) ? null : "comma";
  }
  if (hasDot) {
    if (s.split(".").length - 1 !== 1) return null;
    return /^\d{3}$/.test(s.slice(s.indexOf(".") + 1)) ? null : "dot";
  }
  return null;
}

export type DateOrder = "ymd" | "dmy" | "mdy";

const YEAR_FIRST_DATE =
  /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ][\s\S]*)?$/;
const DAY_FIRST_OR_MONTH_FIRST_DATE =
  /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T ][\s\S]*)?$/;

/**
 * Reads a calendar date and returns it as `YYYY-MM-DD`.
 *
 * A date here is a calendar date, not an instant (README domain rule 4), so
 * this never constructs a `Date` from the string and never calls
 * `toISOString`: `new Date("2026-01-01")` is UTC midnight, which is the
 * previous local day west of UTC, and `new Date(2026, 1, 30)` silently rolls
 * an impossible 30 February over to 2 March. Instead the parts are checked
 * against the length of the month, leap years included, and formatted
 * directly — `2026-02-30` is `null`, never a different day.
 *
 * A trailing time (`T…` or space-then-anything) is discarded: exports carry
 * one, and the time of day is not a fact this app records.
 */
export function parseCsvDate(raw: string, order: DateOrder): string | null {
  const text = raw.trim();
  if (text === "") return null;

  const yearFirst = YEAR_FIRST_DATE.exec(text);
  if (yearFirst) {
    const year = Number(yearFirst[1]);
    const month = Number(yearFirst[2]);
    const day = Number(yearFirst[3]);
    return formatCalendarDate(year, month, day);
  }

  const other = DAY_FIRST_OR_MONTH_FIRST_DATE.exec(text);
  if (!other) return null;
  // `ymd` gives no reading for a day-first-shaped date: interpreting
  // `02/03/2026` as either order on a guess would move the fill-up to a
  // different month. The caller detects the file's order (see
  // detectDateOrder) and passes `dmy`/`mdy`; reaching here with `ymd` means
  // the shape and the declared order disagree, which is not a date.
  if (order === "ymd") return null;

  const first = Number(other[1]);
  const second = Number(other[2]);
  const year = Number(other[3]);
  const day = order === "dmy" ? first : second;
  const month = order === "dmy" ? second : first;
  return formatCalendarDate(year, month, day);
}

function formatCalendarDate(
  year: number,
  month: number,
  day: number,
): string | null {
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  const yyyy = String(year).padStart(4, "0");
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export interface CsvImportOptions {
  /** Where a row goes when the file names no vehicle this device knows. */
  targetVehicleId: string;
  knownVehicleIds: readonly string[];
  knownTripIds?: readonly string[];
  /** Used only when the file does not state its own units. */
  fallbackUnitSystem: UnitSystem;
  /** The history already on the device, for duplicate detection. */
  existing: readonly FillUp[];
}

export interface CsvImportSummary {
  rowCount: number; // data rows seen (header excluded, blank rows excluded)
  fillUpCount: number; // records that will be added
  rejectedCount: number;
  duplicateCount: number; // rows skipped because the record is already here (or repeated in the file)
  delimiter: CsvDelimiter;
  unitSystems: UnitSystem[]; // distinct systems among the accepted records
  volumeUnitSystems: UnitSystem[]; // distinct volume systems among the accepted records
  /**
   * Whether the file itself stated each dimension's unit. Reported
   * separately because the two are independent facts: a file can state its
   * distance unit and leave its volume unit to follow it, and one shared
   * flag would call the assumed volume "stated". Volume counts as stated
   * only when a volume unit column or header said so — merely following
   * the distance unit is "fallback", as is assuming both.
   */
  distanceUnitSource: "file" | "fallback";
  volumeUnitSource: "file" | "fallback";
  dateOrder: DateOrder;
  /** True when every slash/dot date in the file was readable both ways, so the order was assumed. */
  dateOrderAssumed: boolean;
  /** Rows that were given targetVehicleId because the file named no known vehicle. */
  assignedToTargetCount: number;
  mappedColumns: { header: string; field: string }[]; // original header text -> what it was read as
  ignoredColumns: string[];
}

export type CsvImportResult =
  | { ok: false; error: string }
  | {
      ok: true;
      fillUps: FillUp[];
      /** The first three accepted records, for the review screen's preview. */
      preview: FillUp[];
      /** `index` is the row's 1-based line number in the original file (first line = 1). */
      rejected: { index: number; reason: string }[];
      summary: CsvImportSummary;
    };

type ImportField =
  | "date"
  | "odometer"
  | "volume"
  | "listedPrice"
  | "pricePerUnit"
  | "totalCost"
  | "fullTank"
  | "partial"
  | "station"
  | "fuelGrade"
  | "notes"
  | "vehicleId"
  | "tripId"
  | "distanceUnit"
  | "volumeUnit";

const REQUIRED_FIELDS: readonly ImportField[] = ["date", "odometer", "volume"];

const FIELD_ALIASES: Readonly<Record<ImportField, readonly string[]>> = {
  date: ["date", "data", "datum", "fill date", "date time", "datetime"],
  odometer: ["odometer", "odo", "mileage", "odometer reading"],
  volume: [
    "volume",
    "fuel",
    "quantity",
    "qty",
    "fuel volume",
    "fuel amount",
    "litres",
    "liters",
    "gallons",
  ],
  listedPrice: ["listed price per unit"],
  pricePerUnit: [
    "price per unit",
    "unit price",
    "volumeprice",
    "volume price",
    "price per litre",
    "price per liter",
    "price per gallon",
    "price l",
    "price gal",
  ],
  // A bare "price" is the TOTAL — that is Fuelio's convention, where `Price`
  // is what the fill cost and `VolumePrice` is the per-unit figure. Reading
  // it the other way would turn a $60 fill into a $60-per-litre fill. It is
  // also exactly why mappedColumns exists: the review screen shows the user
  // how each column was read, so a disagreement is visible before import.
  totalCost: ["total cost", "total", "cost", "total price", "amount paid", "price"],
  fullTank: ["full tank", "full", "is full", "full fill"],
  partial: ["partial", "is partial", "partial fill"],
  station: ["station", "gas station", "fuel station", "location", "place", "vendor"],
  fuelGrade: ["fuel grade", "grade", "fuel type", "fueltype"],
  notes: ["notes", "note", "comment", "comments", "remarks", "description"],
  vehicleId: ["vehicle id"],
  tripId: ["trip", "trip id"],
  distanceUnit: ["distance unit"],
  volumeUnit: ["volume unit"],
};

const ALIAS_TO_FIELD: ReadonlyMap<string, ImportField> = (() => {
  const map = new Map<string, ImportField>();
  for (const field of Object.keys(FIELD_ALIASES) as ImportField[]) {
    for (const alias of FIELD_ALIASES[field]) map.set(alias, field);
  }
  return map;
})();

const FIELD_PLAIN_WORDS: Readonly<Record<ImportField, string>> = {
  date: "Date",
  odometer: "Odometer",
  volume: "Volume",
  listedPrice: "Listed Price Per Unit",
  pricePerUnit: "Price Per Unit",
  totalCost: "Total Cost",
  fullTank: "Full Tank",
  partial: "Partial",
  station: "Station",
  fuelGrade: "Fuel Grade",
  notes: "Notes",
  vehicleId: "Vehicle ID",
  tripId: "Trip",
  distanceUnit: "Distance Unit",
  volumeUnit: "Volume Unit",
};

interface HeaderAnalysis {
  fields: Partial<Record<ImportField, number>>;
  /** Parenthesised text per column index, e.g. `km` in `Odo (km)`. */
  hints: Map<number, string>;
  mappedColumns: { header: string; field: string }[];
  ignoredColumns: string[];
  missingRequired: ImportField[];
}

/**
 * Splits a raw header cell into its normalised form and its parenthesised
 * hint. The hint is where other apps put the unit (`Odo (km)`, `Fuel
 * (litres)`, `Price (optional)`), so it is remembered before the parentheses
 * are removed — removing them first would throw away the only place the file
 * states its units.
 */
function normaliseHeader(raw: string): { normalised: string; hint: string } {
  const lowered = raw.trim().toLowerCase();
  const hintParts: string[] = [];
  for (const match of lowered.matchAll(/\(([^)]*)\)/g)) {
    hintParts.push(match[1] ?? "");
  }
  const withoutParens = lowered.replace(/\([^)]*\)/g, " ");
  const normalised = withoutParens.replace(/[^a-z0-9]+/g, " ").trim();
  return { normalised, hint: hintParts.join(" ") };
}

/**
 * Bare unit words other apps write without parentheses (`Odometer km`,
 * `Volume litres`). They are stripped from a header that matches no alias
 * exactly and retried; the stripped words are kept as the column's unit
 * hint, which is where `headerDistanceSystem`/`headerVolumeSystem` read
 * them from anyway.
 *
 * A header that IS itself an alias (`Gallons`, `Litres`) never reaches the
 * strip: the exact lookup runs first, so it stays the volume column it
 * already is instead of being eaten as its own trailing unit word.
 */
const BARE_UNIT_TOKENS: ReadonlySet<string> = new Set([
  "km",
  "mi",
  "mile",
  "miles",
  "kilometer",
  "kilometers",
  "kilometre",
  "kilometres",
  "l",
  "litre",
  "litres",
  "liter",
  "liters",
  "gal",
  "gallon",
  "gallons",
]);

function stripBareUnitTokens(normalised: string): { stripped: string; units: string[] } {
  const tokens = normalised.split(" ").filter((t) => t !== "");
  const units: string[] = [];
  while (tokens.length > 0) {
    const last = tokens[tokens.length - 1] ?? "";
    if (!BARE_UNIT_TOKENS.has(last)) break;
    units.unshift(tokens.pop() ?? "");
  }
  while (tokens.length > 0) {
    const first = tokens[0] ?? "";
    if (!BARE_UNIT_TOKENS.has(first)) break;
    units.push(tokens.shift() ?? "");
  }
  return { stripped: tokens.join(" "), units };
}

function analyseHeader(headerRow: readonly string[]): HeaderAnalysis {
  const fields: Partial<Record<ImportField, number>> = {};
  const hints = new Map<number, string>();
  const mappedColumns: HeaderAnalysis["mappedColumns"] = [];
  const ignoredColumns: string[] = [];

  headerRow.forEach((rawHeader, index) => {
    const { normalised, hint } = normaliseHeader(rawHeader);
    if (hint.trim() !== "") hints.set(index, hint);

    let field = normalised === "" ? undefined : ALIAS_TO_FIELD.get(normalised);
    if (field === undefined && normalised !== "") {
      const { stripped, units } = stripBareUnitTokens(normalised);
      if (stripped !== "" && units.length > 0) {
        const retried = ALIAS_TO_FIELD.get(stripped);
        if (retried !== undefined) {
          field = retried;
          // The stripped unit words state this column's unit, so they join
          // any parenthesised hint rather than being thrown away with the
          // rest of the header text.
          const existing = hints.get(index) ?? "";
          hints.set(index, [existing, units.join(" ")].filter((p) => p.trim() !== "").join(" "));
        }
      }
    }
    // First matching column wins. A spreadsheet a user has edited often has
    // the real column plus a stray copy of a header somewhere to the right;
    // taking the LAST copy would import the edited scratch column instead of
    // the data. Later duplicates are reported as ignored so the review
    // screen can show they were not used.
    if (field !== undefined && fields[field] === undefined) {
      fields[field] = index;
      mappedColumns.push({ header: rawHeader, field });
    } else {
      ignoredColumns.push(rawHeader);
    }
  });

  const missingRequired = REQUIRED_FIELDS.filter(
    (field) => fields[field] === undefined,
  );
  return { fields, hints, mappedColumns, ignoredColumns, missingRequired };
}

function missingColumnsError(missing: readonly ImportField[]): string {
  const words = missing.map((field) => FIELD_PLAIN_WORDS[field]);
  let list: string;
  if (words.length === 1) {
    list = words[0] ?? "";
  } else if (words.length === 2) {
    list = `${words[0] ?? ""} or ${words[1] ?? ""}`;
  } else {
    list = `${words.slice(0, -1).join(", ")} or ${words[words.length - 1] ?? ""}`;
  }
  return `This file has no ${list} column. A fuel history needs Date, Odometer and Volume.`;
}

/** A marker row introduces a table: its only non-empty cell starts with `#`. */
function isSectionMarkerRow(row: readonly string[]): boolean {
  const nonEmpty = row.map((cell) => cell.trim()).filter((cell) => cell !== "");
  return nonEmpty.length === 1 && (nonEmpty[0] ?? "").startsWith("#");
}

/**
 * One table of a parsed file, with the original-text line each of its rows
 * starts on. The line numbers travel with the split so a rejected row in
 * the second section of a file is reported by the line the user can find,
 * not by its row within that section's table.
 */
interface CsvSection {
  rows: string[][];
  lineNumbers: number[];
}

/**
 * Splits a parsed file into tables at its section markers. Fuelio exports
 * several tables in one file (`## Vehicle`, `## Log`, …) and only one of them
 * is a fuel history; reading the first table as the history would import the
 * vehicle list as fill-ups. With no markers the whole file is one table.
 */
function splitIntoTables(
  rows: readonly string[][],
  lineNumbers: readonly number[],
): CsvSection[] {
  const hasMarkers = rows.some(isSectionMarkerRow);
  if (!hasMarkers) {
    return [{ rows: rows.map((row) => [...row]), lineNumbers: [...lineNumbers] }];
  }

  const tables: CsvSection[] = [];
  let current: string[][] = [];
  let currentLineNumbers: number[] = [];
  let seenMarker = false;
  rows.forEach((row, index) => {
    if (isSectionMarkerRow(row)) {
      // Rows before the first marker form an unheaded preamble table; keep
      // them as their own segment rather than gluing them onto the first
      // marked table, whose header row would then be the preamble's last
      // line instead of its header.
      if (seenMarker || current.length > 0) {
        tables.push({ rows: current, lineNumbers: currentLineNumbers });
      }
      current = [];
      currentLineNumbers = [];
      seenMarker = true;
      return;
    }
    current.push([...row]);
    currentLineNumbers.push(lineNumbers[index] ?? index + 1);
  });
  tables.push({ rows: current, lineNumbers: currentLineNumbers });
  return tables;
}

function detectDateOrder(
  dataRows: readonly string[][],
  dateColumn: number,
  fallbackUnitSystem: UnitSystem,
): { order: DateOrder; assumed: boolean } {
  let sawDmyEvidence = false;
  let sawMdyEvidence = false;
  let sawNonYearFirst = false;

  for (const row of dataRows) {
    const cell = (row[dateColumn] ?? "").trim();
    const match = DAY_FIRST_OR_MONTH_FIRST_DATE.exec(cell);
    if (!match) continue;
    sawNonYearFirst = true;
    const first = Number(match[1]);
    const second = Number(match[2]);
    // A part above 12 cannot be a month, so whichever part that is settles
    // the order for the whole file. Reading each row independently would
    // date the ambiguous rows by one convention and the settled rows by
    // another, scattering one history across two calendars.
    if (first > 12) sawDmyEvidence = true;
    else if (second > 12) sawMdyEvidence = true;
  }

  if (sawDmyEvidence) return { order: "dmy", assumed: false };
  if (sawMdyEvidence) return { order: "mdy", assumed: false };
  if (sawNonYearFirst) {
    // Every date was readable both ways (`02/03/2026`), so the order is an
    // assumption and the summary says so. The caller passes the unit system
    // the file itself states when it states one, and the device fallback
    // only when it does not: a metric file is overwhelmingly likely to be
    // day-first, an imperial one month-first.
    return {
      order: fallbackUnitSystem === "metric" ? "dmy" : "mdy",
      assumed: true,
    };
  }
  return { order: "ymd", assumed: false };
}

function tokeniseUnitText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== "");
}

function distanceSystemFromText(text: string): UnitSystem | null {
  for (const token of tokeniseUnitText(text)) {
    if (token === "mi" || token === "mile" || token === "miles") return "imperial";
    if (
      token === "km" ||
      token === "kilometer" ||
      token === "kilometers" ||
      token === "kilometre" ||
      token === "kilometres"
    ) {
      return "metric";
    }
  }
  return null;
}

function volumeSystemFromText(text: string): UnitSystem | null {
  for (const token of tokeniseUnitText(text)) {
    // `us gal` needs no phrase handling: the `gal` token carries it.
    if (token === "gal" || token === "gallon" || token === "gallons") {
      return "imperial";
    }
    if (
      token === "l" ||
      token === "litre" ||
      token === "litres" ||
      token === "liter" ||
      token === "liters"
    ) {
      return "metric";
    }
  }
  return null;
}

/**
 * The unit a header states, from its parenthesised hint first and its own
 * words second. The hint wins because it is the explicit statement:
 * `Fuel (litres)` says litres whatever the rest of the header does, whereas
 * a bare header word is the fallback for files that write `Odometer km`
 * without brackets.
 */
function headerDistanceSystem(
  analysis: HeaderAnalysis,
  headerRow: readonly string[],
): UnitSystem | null {
  const column = analysis.fields.odometer;
  if (column === undefined) return null;
  const hint = analysis.hints.get(column);
  if (hint !== undefined) {
    const fromHint = distanceSystemFromText(hint);
    if (fromHint !== null) return fromHint;
  }
  return distanceSystemFromText(headerRow[column] ?? "");
}

function headerVolumeSystem(
  analysis: HeaderAnalysis,
  headerRow: readonly string[],
): UnitSystem | null {
  const column = analysis.fields.volume;
  if (column === undefined) return null;
  const hint = analysis.hints.get(column);
  if (hint !== undefined) {
    const fromHint = volumeSystemFromText(hint);
    if (fromHint !== null) return fromHint;
  }
  return volumeSystemFromText(headerRow[column] ?? "");
}

// Derived from convertVolume rather than restated as a constant, so the
// price conversion can never drift from the volume conversion: a per-gallon
// price converted with one factor while gallons are converted with another
// would make volume x price stop equalling the total.
const LITRES_PER_GALLON = convertVolume(1, "imperial", "metric");

/**
 * A per-unit price is money PER volume unit, so converting it is the inverse
 * of converting the volume: $3.78541/gal is $1/L (divide by the litres in a
 * gallon) and $1/L is $3.78541/gal (multiply).
 */
function convertFilePricePerUnit(
  price: number,
  volumeSystem: UnitSystem,
  recordSystem: UnitSystem,
): number {
  if (volumeSystem === recordSystem) return price;
  return volumeSystem === "imperial"
    ? price / LITRES_PER_GALLON
    : price * LITRES_PER_GALLON;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 32-bit FNV-1a over the record's identity fields.
 *
 * The id is a function of the record, not of the import, so the same file
 * imported twice produces the same ids and the second import merges instead
 * of doubling the history. A random id would make every re-import a fresh
 * set of fill-ups the duplicate check then has to catch by tolerance alone.
 */
function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function deterministicId(record: {
  vehicleId: string;
  date: string;
  odometer: number;
  volume: number;
  totalCost: number;
}): string {
  const key = `${record.vehicleId}|${record.date}|${record.odometer}|${record.volume}|${record.totalCost}`;
  return `csv-${fnv1a32(key)}`;
}

/**
 * Undoes the export's formula-injection guard for one text cell.
 *
 * utils/csv.ts prefixes an apostrophe to a cell starting with `= + - @`, tab
 * or CR — including one starting with whitespace then one of those, because
 * spreadsheet importers skip leading whitespace before classifying a cell,
 * and including one already starting with apostrophes then one of those
 * ("'=cmd" a user really typed). That apostrophe is transport armour, not
 * part of the user's data, so reading it back must remove exactly the one
 * the exporter added — and only when what follows it is optional whitespace,
 * any apostrophes that were already the user's, and then a character the
 * guard protects (or a tab/CR straight after the added apostrophe), so a
 * station genuinely named `'Tis` keeps its apostrophe. Removing exactly one
 * is what makes the pair symmetric: "'=x" exports as "''=x" and reads back
 * as "'=x", never as the formula-shaped "=x".
 */
function unguardFormulaCell(trimmed: string): string {
  if (trimmed[0] !== "'") return trimmed;
  const rest = trimmed.slice(1);
  if (
    /^\s*'*(\s*[=+\-@])/.test(rest) ||
    rest.startsWith("\t") ||
    rest.startsWith("\r")
  ) {
    return rest;
  }
  return trimmed;
}

const FUEL_GRADE_MAP: Readonly<Record<string, FuelGrade>> = {
  regular: "regular",
  midgrade: "midgrade",
  premium: "premium",
  diesel: "diesel",
  e85: "e85",
  mid: "midgrade",
  plus: "midgrade",
  super: "premium",
};

const FULL_WORDS: ReadonlySet<string> = new Set([
  "yes",
  "y",
  "true",
  "1",
  "full",
  "x",
]);
const PARTIAL_WORDS: ReadonlySet<string> = new Set([
  "no",
  "n",
  "false",
  "0",
  "partial",
]);

type MoneyParse =
  | { state: "absent" }
  | { state: "present"; value: number }
  | { state: "invalid" };

export function parseFuelCsv(
  text: string,
  options: CsvImportOptions,
): CsvImportResult {
  try {
    return parseFuelCsvInner(text, options);
  } catch (error) {
    // An import must never take the screen down with it: a file the reader
    // cannot handle is reported as a file problem, not thrown as a crash the
    // user cannot act on.
    return {
      ok: false,
      error:
        error instanceof Error
          ? `This file could not be read as a fuel history CSV: ${error.message}`
          : "This file could not be read as a fuel history CSV.",
    };
  }
}

function parseFuelCsvInner(
  text: string,
  options: CsvImportOptions,
): CsvImportResult {
  const withoutBom = text.startsWith("﻿") ? text.slice(1) : text;
  if (withoutBom.trim() === "") {
    return {
      ok: false,
      error:
        "This file is empty. A fuel history needs Date, Odometer and Volume columns.",
    };
  }
  const firstChar = withoutBom.trimStart()[0] ?? "";
  if (firstChar === "{" || firstChar === "[") {
    // A JSON backup pasted into the CSV importer would otherwise be split
    // into one-cell rows and reported as missing every column, which tells
    // the user nothing. Naming what the file actually is sends them to the
    // restore flow instead.
    return {
      ok: false,
      error:
        "This looks like a JSON backup, not a CSV file. Use Restore to bring a backup back.",
    };
  }

  const { rows, delimiter, lineNumbers } = parseCsvTable(text);
  if (rows.length === 0) {
    return {
      ok: false,
      error:
        "This file has no header row. A fuel history needs Date, Odometer and Volume columns.",
    };
  }

  const tables = splitIntoTables(rows, lineNumbers);

  // The first table whose header maps every required column is the fuel
  // history. Earlier tables in a sectioned file are other facts about other
  // things (the vehicle list, in Fuelio's case) and must not be mistaken for
  // a malformed history.
  let chosenTable: CsvSection | null = null;
  let chosenAnalysis: HeaderAnalysis | null = null;
  let bestMismatch: HeaderAnalysis | null = null;
  let bestMappedRequired = -1;

  for (const table of tables) {
    const headerRow = table.rows[0];
    if (headerRow === undefined) continue;
    const analysis = analyseHeader(headerRow);
    const mappedRequired =
      REQUIRED_FIELDS.length - analysis.missingRequired.length;
    if (mappedRequired > bestMappedRequired) {
      bestMappedRequired = mappedRequired;
      bestMismatch = analysis;
    }
    if (analysis.missingRequired.length === 0) {
      chosenTable = table;
      chosenAnalysis = analysis;
      break;
    }
  }

  if (chosenTable === null || chosenAnalysis === null) {
    if (bestMismatch === null) {
      return {
        ok: false,
        error:
          "This file has no header row. A fuel history needs Date, Odometer and Volume columns.",
      };
    }
    return { ok: false, error: missingColumnsError(bestMismatch.missingRequired) };
  }

  const headerRow = chosenTable.rows[0] ?? [];
  const analysis = chosenAnalysis;
  const fields = analysis.fields;
  const dateColumn = fields.date ?? -1;

  // Pad short rows once, up front: a row shorter than the header is a row
  // with trailing empty cells (a common way to write "no station, no notes"),
  // not a malformed row, and every cell lookup below can then be plain
  // indexing. Extra cells beyond the header are ignored by the same lookup.
  const dataRows = chosenTable.rows.slice(1).map((row) => {
    const padded = [...row];
    while (padded.length < headerRow.length) padded.push("");
    return padded;
  });

  const headerDistance = headerDistanceSystem(analysis, headerRow);
  const headerVolume = headerVolumeSystem(analysis, headerRow);

  // The file's own stated units outrank the device fallback for the date
  // guess too: a metric file read on an imperial device would otherwise
  // have every ambiguous date read month-first, even though the headers
  // already said which convention the file was written in.
  const { order: dateOrder, assumed: dateOrderAssumed } = detectDateOrder(
    dataRows,
    dateColumn,
    headerDistance ?? options.fallbackUnitSystem,
  );
  // Header-stated units are file information even before any row is read: a
  // file whose headers say `(km)`/`(litres)` stated its units, and reporting
  // "fallback" would tell the user the device guessed when it did not. The
  // two dimensions are tracked apart — stating one says nothing about the
  // other.
  let distanceStatedInFile = headerDistance !== null;
  let volumeStatedInFile = headerVolume !== null;

  const knownVehicleIds = new Set(options.knownVehicleIds);
  const knownTripIds = new Set(options.knownTripIds ?? []);

  // Existing records indexed by vehicle+date so duplicate detection stays
  // proportional to the rows that could collide, not to the whole history
  // times the whole file.
  const existingByKey = new Map<string, FillUp[]>();
  for (const record of options.existing) {
    const key = `${record.vehicleId}|${record.date}`;
    const bucket = existingByKey.get(key);
    if (bucket) bucket.push(record);
    else existingByKey.set(key, [record]);
  }

  const fillUps: FillUp[] = [];
  const rejected: { index: number; reason: string }[] = [];
  const acceptedIds = new Set<string>();
  const unitSystems: UnitSystem[] = [];
  const volumeUnitSystems: UnitSystem[] = [];
  let duplicateCount = 0;
  let assignedToTargetCount = 0;

  const cellFor = (row: readonly string[], field: ImportField): string => {
    const column = fields[field];
    return column === undefined ? "" : (row[column] ?? "");
  };

  // Decimal commas are decided ONCE per file, not per column: a European
  // file dot-groups its odometers ("12.345" is twelve thousand) while its
  // volumes carry the comma-decimal evidence ("45,5"), and reading each
  // column on its own evidence turned that odometer into 12.345. Decided
  // before any number is parsed, so every cell in the file is read the same
  // way, from the file's own evidence:
  //
  // - Comma-decimal evidence anywhere makes the file comma-decimal — lone
  //   commas are decimals and dots group thousands (a lone dot not followed
  //   by exactly three digits excepted, in parseCsvNumber).
  // - Otherwise dot-decimal evidence anywhere makes it dot-decimal, whatever
  //   the delimiter: a semicolon file written with dot decimals ("45.5",
  //   "1.59") must not have every dot stripped as grouping.
  // - Otherwise the VOLUME column decides: a volume holding one separator
  //   followed by exactly three digits (`45,123`, `45.500`) names that
  //   separator as the file's decimal separator, because read the other way
  //   it would be a fill-up of a thousand units or more, which is not a
  //   car's tank. This is what keeps a US tab file whose prices and volumes
  //   all carry exactly three decimal digits (`1.599`, `45.500`) from having
  //   every dot stripped as grouping. Volume cells pointing both ways, or
  //   none carrying a separator, settle nothing.
  // - Otherwise the delimiter decides, as before today: a semicolon means
  //   comma-decimal; any other delimiter leaves the per-cell rule (a lone
  //   comma with exactly three digits groups, a lone dot is a decimal point).
  const NUMERIC_FIELDS: readonly ImportField[] = [
    "odometer",
    "volume",
    "listedPrice",
    "pricePerUnit",
    "totalCost",
  ];
  let hasCommaEvidence = false;
  let hasDotEvidence = false;
  for (const field of NUMERIC_FIELDS) {
    const column = fields[field];
    if (column === undefined) continue;
    for (const row of dataRows) {
      const evidence = decimalSeparatorEvidence(row[column] ?? "");
      if (evidence === "comma") hasCommaEvidence = true;
      else if (evidence === "dot") hasDotEvidence = true;
    }
  }
  let volumeCommaShaped = false;
  let volumeDotShaped = false;
  const volumeColumn = fields.volume;
  if (volumeColumn !== undefined) {
    for (const row of dataRows) {
      const cell = (row[volumeColumn] ?? "").trim().replace(/[    ]/g, "");
      if (/^\d+,\d{3}$/.test(cell)) volumeCommaShaped = true;
      else if (/^\d+\.\d{3}$/.test(cell)) volumeDotShaped = true;
    }
  }
  let fileIsCommaDecimal: boolean;
  if (hasCommaEvidence) {
    fileIsCommaDecimal = true;
  } else if (hasDotEvidence) {
    fileIsCommaDecimal = false;
  } else if (volumeCommaShaped && !volumeDotShaped) {
    fileIsCommaDecimal = true;
  } else if (volumeDotShaped && !volumeCommaShaped) {
    fileIsCommaDecimal = false;
  } else {
    fileIsCommaDecimal = delimiter === ";";
  }
  const numberFor = (row: readonly string[], field: ImportField): number | null =>
    parseCsvNumber(cellFor(row, field), delimiter, fileIsCommaDecimal);

  dataRows.forEach((row, rowIndex) => {
    // The row's line in the original file (first line = 1), carried through
    // the table split: a bad row in the Log section of a Fuelio-style file
    // is found by its file line, not by its row within that table. For a
    // plain single-table file this is the same number as before — the
    // header is line 1, so the first data row is line 2. Data row i is
    // table row i+1 (the header is table row 0).
    const index = chosenTable.lineNumbers[rowIndex + 1] ?? rowIndex + 2;
    const reject = (reason: string): void => {
      rejected.push({ index, reason });
    };

    const date = parseCsvDate(cellFor(row, "date"), dateOrder);
    if (date === null) {
      reject("date: not a real calendar date");
      return;
    }

    const odometer = numberFor(row, "odometer");
    if (odometer === null) {
      reject("odometer: not a valid number");
      return;
    }

    const rawVolume = numberFor(row, "volume");
    if (rawVolume === null) {
      reject("volume: not a valid number");
      return;
    }
    if (rawVolume <= 0) {
      // A zero-volume row is not a fill-up: it bought no fuel, so it cannot
      // close an economy interval, and importing it would add a phantom stop.
      reject("volume: must be greater than 0");
      return;
    }

    // --- Units ------------------------------------------------------------
    // Distance first: the record's unit system IS the distance system, and
    // the volume system defaults to it when the file does not say otherwise.
    let distanceSystem: UnitSystem | null = null;
    const distanceUnitCell = cellFor(row, "distanceUnit").trim();
    if (distanceUnitCell !== "") {
      distanceSystem = distanceSystemFromText(distanceUnitCell);
      if (distanceSystem !== null) distanceStatedInFile = true;
    }
    if (distanceSystem === null) distanceSystem = headerDistance;
    if (distanceSystem === null) distanceSystem = options.fallbackUnitSystem;
    const recordSystem: UnitSystem = distanceSystem;

    let volumeSystem: UnitSystem | null = null;
    const volumeUnitCell = cellFor(row, "volumeUnit").trim();
    if (volumeUnitCell !== "") {
      volumeSystem = volumeSystemFromText(volumeUnitCell);
      if (volumeSystem !== null) volumeStatedInFile = true;
    }
    if (volumeSystem === null) volumeSystem = headerVolume;
    if (volumeSystem === null) volumeSystem = recordSystem;

    const volume = convertVolume(rawVolume, volumeSystem, recordSystem);
    if (!(volume > 0)) {
      reject("volume: must be greater than 0");
      return;
    }

    // --- Money ------------------------------------------------------------
    const parseMoney = (field: ImportField): MoneyParse => {
      if (fields[field] === undefined) return { state: "absent" };
      const rawCell = cellFor(row, field);
      // An empty money cell is "absent", not an error: Fuelio writes empty
      // cells for prices it does not have, and rejecting the row would lose
      // a fill-up over a price nobody claimed to know.
      if (rawCell.trim() === "") return { state: "absent" };
      const value = numberFor(row, field);
      // A NON-empty cell that does not parse is different: the file claims a
      // price there, and importing the fill-up with a silently-invented
      // price would put wrong money in the history. Reject, naming the
      // column, so the user can fix the cell.
      return value === null ? { state: "invalid" } : { state: "present", value };
    };

    const listed = parseMoney("listedPrice");
    if (listed.state === "invalid") {
      reject("listedPrice: not a valid number");
      return;
    }
    const unitPrice = parseMoney("pricePerUnit");
    if (unitPrice.state === "invalid") {
      reject("pricePerUnit: not a valid number");
      return;
    }
    const total = parseMoney("totalCost");
    if (total.state === "invalid") {
      reject("totalCost: not a valid number");
      return;
    }

    // Per-unit prices are stated per FILE volume unit, so they convert to
    // the record's system the opposite way to the volume itself.
    const listedConverted =
      listed.state === "present"
        ? convertFilePricePerUnit(listed.value, volumeSystem, recordSystem)
        : null;
    const unitPriceConverted =
      unitPrice.state === "present"
        ? convertFilePricePerUnit(unitPrice.value, volumeSystem, recordSystem)
        : null;
    const totalPresent = total.state === "present" ? total.value : null;

    // The listed (pump-displayed) price is the more primary fact when the
    // file carries both: it is what was charged per unit before any total
    // the user settled on, and the app's own export writes it in its own
    // column precisely so it survives. The effective per-unit column is the
    // fallback, then the ratio of the money actually paid.
    const knownPricePerUnit = listedConverted ?? unitPriceConverted;
    let pricePerUnit: number;
    if (knownPricePerUnit !== null) {
      pricePerUnit = knownPricePerUnit;
    } else if (totalPresent !== null) {
      pricePerUnit = totalPresent / volume;
    } else {
      pricePerUnit = 0;
    }

    let totalCost: number;
    if (totalPresent !== null) {
      totalCost = totalPresent;
    } else if (knownPricePerUnit !== null) {
      totalCost = round2(volume * knownPricePerUnit);
    } else {
      totalCost = 0;
    }

    // --- Full / partial -----------------------------------------------------
    let isPartial: boolean | undefined;
    const fullTankCell =
      fields.fullTank === undefined ? "" : cellFor(row, "fullTank").trim();
    const partialCell =
      fields.partial === undefined ? "" : cellFor(row, "partial").trim();

    if (fullTankCell !== "" || (fields.fullTank !== undefined && partialCell === "")) {
      const word = fullTankCell.toLowerCase();
      if (word === "" || FULL_WORDS.has(word)) {
        isPartial = undefined;
      } else if (PARTIAL_WORDS.has(word)) {
        isPartial = true;
      } else {
        reject("fullTank: unrecognised value");
        return;
      }
    } else if (partialCell !== "") {
      const word = partialCell.toLowerCase();
      // A partial column is the inverse statement: "yes, partial" means the
      // fill was partial, "full" in that column means it was not.
      if (word === "yes" || word === "y" || word === "true" || word === "1" || word === "partial" || word === "x") {
        isPartial = true;
      } else if (
        word === "no" ||
        word === "n" ||
        word === "false" ||
        word === "0" ||
        word === "full"
      ) {
        isPartial = undefined;
      } else {
        reject("partial: unrecognised value");
        return;
      }
    }

    // --- Vehicle ------------------------------------------------------------
    const fileVehicleId = cellFor(row, "vehicleId").trim();
    const assignedToTarget =
      fileVehicleId === "" || !knownVehicleIds.has(fileVehicleId);
    // A vehicle this device does not know cannot be imported as-is: every
    // screen filters by vehicle, so a record pointing at a ghost vehicle
    // would exist in storage and be invisible everywhere. Sending it to the
    // vehicle the user picked for the import keeps the fill-up visible, and
    // the count tells the review screen how many rows were re-homed.
    const vehicleId = assignedToTarget
      ? options.targetVehicleId
      : fileVehicleId;

    // --- Text fields --------------------------------------------------------
    const stationText =
      fields.station === undefined
        ? ""
        : unguardFormulaCell(cellFor(row, "station").trim());
    const station = stationText === "" ? undefined : stationText;

    const notes =
      fields.notes === undefined
        ? ""
        : unguardFormulaCell(cellFor(row, "notes").trim());

    const gradeWord = cellFor(row, "fuelGrade").trim().toLowerCase();
    // An unrecognised grade is left undefined rather than rejecting the row:
    // the grade is descriptive, and losing a whole fill-up because a file
    // said "super unleaded" would be a bad trade. The fuel still counts.
    const fuelGrade: FuelGrade | undefined =
      gradeWord === "" ? undefined : FUEL_GRADE_MAP[gradeWord];

    const fileTripId = cellFor(row, "tripId").trim();
    // A trip id from another app names a trip this device does not have;
    // keeping it would attach the fill-up to nothing. Only trips the device
    // knows survive.
    const tripId =
      fileTripId !== "" && knownTripIds.has(fileTripId) ? fileTripId : undefined;

    const candidate: FillUp = {
      id: "",
      vehicleId,
      unitSystem: recordSystem,
      date,
      odometer,
      volume,
      pricePerUnit,
      totalCost,
      notes,
      ...(station !== undefined ? { station } : {}),
      ...(isPartial === true ? { isPartial: true } : {}),
      ...(fuelGrade !== undefined ? { fuelGrade } : {}),
      ...(tripId !== undefined ? { tripId } : {}),
    };
    candidate.id = deterministicId(candidate);

    const validated = FillUpSchema.safeParse(candidate);
    if (!validated.success) {
      const issue = validated.error.issues[0];
      reject(
        issue
          ? `${issue.path.join(".")}: ${issue.message}`
          : "record: does not pass validation",
      );
      return;
    }
    const record = validated.data;

    // --- Duplicates ---------------------------------------------------------
    // (a) The same record twice in one file: identical ids. The second copy
    // is skipped, not rejected — the file is not malformed, the fill-up is
    // simply already accounted for.
    if (acceptedIds.has(record.id)) {
      duplicateCount += 1;
      return;
    }
    // (b) Already in the history on this device. The comparison converts the
    // EXISTING record into the row's unit system because the app's export
    // rounds (odometer to 1 decimal, volume to 3) and may be written in a
    // different display unit than the record is stored in: without the
    // conversion and the tolerance, "export, then import into the same
    // history" would re-add every row at a slightly different number.
    const existingCandidates = existingByKey.get(`${record.vehicleId}|${record.date}`) ?? [];
    const isDuplicate = existingCandidates.some((existing) => {
      const existingOdometer = convertDistance(
        existing.odometer,
        existing.unitSystem,
        record.unitSystem,
      );
      const existingVolume = convertVolume(
        existing.volume,
        existing.unitSystem,
        record.unitSystem,
      );
      return (
        Math.abs(existingOdometer - record.odometer) <= 0.15 &&
        Math.abs(existingVolume - record.volume) <= 0.005
      );
    });
    if (isDuplicate) {
      duplicateCount += 1;
      return;
    }

    acceptedIds.add(record.id);
    fillUps.push(record);
    if (assignedToTarget) assignedToTargetCount += 1;
    if (!unitSystems.includes(record.unitSystem)) {
      unitSystems.push(record.unitSystem);
    }
    if (!volumeUnitSystems.includes(volumeSystem)) {
      volumeUnitSystems.push(volumeSystem);
    }
  });

  return {
    ok: true,
    fillUps,
    preview: fillUps.slice(0, 3),
    rejected,
    summary: {
      rowCount: dataRows.length,
      fillUpCount: fillUps.length,
      rejectedCount: rejected.length,
      duplicateCount,
      delimiter,
      unitSystems,
      volumeUnitSystems,
      distanceUnitSource: distanceStatedInFile ? "file" : "fallback",
      volumeUnitSource: volumeStatedInFile ? "file" : "fallback",
      dateOrder,
      dateOrderAssumed,
      assignedToTargetCount,
      mappedColumns: analysis.mappedColumns,
      ignoredColumns: analysis.ignoredColumns,
    },
  };
}
