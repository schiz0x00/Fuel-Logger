/**
 * Tests for the CSV reader.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/csvImport.test.ts
 *
 * Each test names the failure it pins down. The reader has to do three jobs
 * at once — read the app's own export back exactly, read other apps' exports
 * (Fuelio-shaped files, semicolon-and-comma-decimal files), and refuse the
 * rows that are not fill-ups — and each of those has a way to be quietly
 * wrong that a manual check would never notice.
 */

import assert from "node:assert/strict";

import { deriveChain, sortFillUps } from "@/utils/analytics";
import { buildCsv } from "@/utils/csv";
import {
  parseCsvDate,
  parseCsvNumber,
  parseCsvTable,
  parseFuelCsv,
  type CsvImportOptions,
} from "@/utils/csvImport";
import type { FillUp } from "@/types";
import type { UnitSystem } from "@/utils/units";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${e instanceof Error ? e.message : String(e)}`);
  }
}

let seq = 0;
function f(partial: Partial<FillUp> & { odometer: number }): FillUp {
  return {
    id: `c${seq++}`,
    vehicleId: "v1",
    unitSystem: "metric",
    date: "2026-01-01",
    volume: 40,
    pricePerUnit: 1.5,
    totalCost: 60,
    notes: "",
    ...partial,
  };
}

function opts(partial: Partial<CsvImportOptions> = {}): CsvImportOptions {
  return {
    targetVehicleId: "v1",
    knownVehicleIds: ["v1"],
    fallbackUnitSystem: "metric",
    existing: [],
    ...partial,
  };
}

console.log("\nNumber reading — the file states its format, the device does not");

test("grouped and decimal separators both read as the same number", () => {
  // `1,234.56` (en) and `1.234,56` (eu) are the same amount of money. Reading
  // either through the other locale's convention turns it into a different
  // amount, so the file's own last separator decides.
  assert.equal(parseCsvNumber("1,234.56", ","), 1234.56);
  assert.equal(parseCsvNumber("1.234,56", ";"), 1234.56);
  assert.equal(parseCsvNumber("47.312", ","), 47.312);
});

test("a lone comma is decimal unless it groups three digits", () => {
  // `12,5` is twelve and a half; `1,234` is a thousand two hundred thirty
  // four, not one point two three four. Confusing them moves an odometer by
  // three orders of magnitude.
  assert.equal(parseCsvNumber("12,5", ","), 12.5);
  assert.equal(parseCsvNumber("12,5", ";"), 12.5);
  assert.equal(parseCsvNumber("1,234", ","), 1234);
});

test("non-numbers are rejected, not repaired", () => {
  // Stripping a unit or a sign would invent a number the file did not
  // state: `12 L` is a cell with text in it, `-5` and `1e3` are conventions
  // this reader does not accept, and an empty cell is no number at all.
  assert.equal(parseCsvNumber("-5", ","), null);
  assert.equal(parseCsvNumber("1e3", ","), null);
  assert.equal(parseCsvNumber("", ","), null);
  assert.equal(parseCsvNumber("12 L", ","), null);
});

test("typographic spaces group a European number", () => {
  // A French export separates thousands with a narrow no-break space. Only
  // stripping the ASCII space would leave that character in place to fail
  // the digit check, and the whole file would be rejected.
  assert.equal(parseCsvNumber("1 234,56", ";"), 1234.56);
  assert.equal(parseCsvNumber("1 234,56", ";"), 1234.56);
});

console.log("\nTable parsing — quoting is structure, not decoration");

test("quoted delimiters, doubled quotes and newlines stay inside their cell", () => {
  // A station called "Shell, North" and a note with a quote and a line break
  // in it are one cell each. Splitting on the comma inside the quotes, or
  // ending the row at the newline inside them, shuffles every later column.
  const { rows, delimiter } = parseCsvTable(
    'Date,Station,Notes\r\n2026-01-01,"Shell, North","he said ""hi""\nsecond line"\r\n',
  );
  assert.equal(delimiter, ",");
  assert.equal(rows.length, 2);
  assert.equal(rows[1]?.[1], "Shell, North");
  assert.equal(rows[1]?.[2], 'he said "hi"\nsecond line');
});

test("a BOM, CRLF endings and blank rows do not become records", () => {
  // The app's own export starts with a BOM (so Excel reads the UTF-8) and
  // ends rows with CRLF. Reading the BOM as part of the first header would
  // hide the Date column, and a blank line would be reported as a row the
  // user has to explain.
  const { rows } = parseCsvTable(
    "﻿Date,Odometer,Volume\r\n\r\n2026-01-01,1000,40\r\n",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.[0], "Date");
});

test("a semicolon file with comma decimals is read correctly", () => {
  // The European spreadsheet convention: semicolon fields because the comma
  // is the decimal separator. Detecting the delimiter from the header line
  // (outside quotes) is what keeps `50,63` from being read as two fields.
  const result = parseFuelCsv(
    "Date;Odometer;Volume;Price Per Unit;Total Cost\n" +
      "2026-01-01;10000;40,5;1,25;50,63\n",
    opts(),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.delimiter, ";");
  assert.equal(result.fillUps.length, 1);
  assert.equal(result.fillUps[0]?.volume, 40.5);
  assert.equal(result.fillUps[0]?.pricePerUnit, 1.25);
  assert.equal(result.fillUps[0]?.totalCost, 50.63);
});

console.log("\nDates — a calendar date, never an instant, never a rollover");

test("year-first dates are read in every separator, with times dropped", () => {
  assert.equal(parseCsvDate("2026-01-02", "ymd"), "2026-01-02");
  assert.equal(parseCsvDate("2026/01/02", "ymd"), "2026-01-02");
  assert.equal(parseCsvDate("2026.01.02", "ymd"), "2026-01-02");
  // Exports carry a time of day; the app records none, and guessing a
  // timezone for it would move the fill-up across midnight for someone.
  assert.equal(parseCsvDate("2026-01-02T13:45:00", "ymd"), "2026-01-02");
  assert.equal(parseCsvDate("2026-01-02 13:45", "ymd"), "2026-01-02");
});

test("day-first and month-first dates follow the declared order", () => {
  assert.equal(parseCsvDate("2/1/2026", "dmy"), "2026-01-02");
  assert.equal(parseCsvDate("2.1.2026", "mdy"), "2026-02-01");
  assert.equal(parseCsvDate("02-03-2026 09:15", "dmy"), "2026-03-02");
});

test("a date that does not exist is rejected, not rolled over", () => {
  // `new Date(2026, 1, 30)` silently becomes 2 March. A typo in a backup
  // would then restore with the fill-up on a different day, in a different
  // month bucket, with nothing anywhere saying so.
  assert.equal(parseCsvDate("2026-02-30", "ymd"), null);
  assert.equal(parseCsvDate("31/04/2026", "dmy"), null);
  assert.equal(parseCsvDate("2026-13-01", "ymd"), null);
});

test("a leap day exists only in a leap year", () => {
  assert.equal(parseCsvDate("2024-02-29", "ymd"), "2024-02-29");
  assert.equal(parseCsvDate("2026-02-29", "ymd"), null);
});

test("a day above 12 settles the file as day-first", () => {
  const result = parseFuelCsv(
    "Date,Odometer,Volume\n13/02/2026,1000,40\n02/03/2026,1400,38\n",
    opts({ fallbackUnitSystem: "imperial" }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.dateOrder, "dmy");
  assert.equal(result.summary.dateOrderAssumed, false);
  assert.equal(result.fillUps[0]?.date, "2026-02-13");
  assert.equal(result.fillUps[1]?.date, "2026-03-02");
});

test("a second part above 12 settles the file as month-first", () => {
  const result = parseFuelCsv(
    "Date,Odometer,Volume\n02/13/2026,1000,40\n03/02/2026,1400,38\n",
    opts({ fallbackUnitSystem: "metric" }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.dateOrder, "mdy");
  assert.equal(result.summary.dateOrderAssumed, false);
  assert.equal(result.fillUps[0]?.date, "2026-02-13");
  assert.equal(result.fillUps[1]?.date, "2026-03-02");
});

test("an all-ambiguous file assumes the order and says so", () => {
  // `02/03/2026` reads both ways, so the order is a guess. Guessing silently
  // would date half the rows by the wrong convention; the summary flags the
  // assumption, and the fallback unit system is the only signal available.
  const text = "Date,Odometer,Volume\n02/03/2026,1000,40\n";
  const metric = parseFuelCsv(text, opts({ fallbackUnitSystem: "metric" }));
  assert.ok(metric.ok);
  if (!metric.ok) return;
  assert.equal(metric.summary.dateOrder, "dmy");
  assert.equal(metric.summary.dateOrderAssumed, true);
  assert.equal(metric.fillUps[0]?.date, "2026-03-02");

  const imperial = parseFuelCsv(text, opts({ fallbackUnitSystem: "imperial" }));
  assert.ok(imperial.ok);
  if (!imperial.ok) return;
  assert.equal(imperial.summary.dateOrder, "mdy");
  assert.equal(imperial.summary.dateOrderAssumed, true);
  assert.equal(imperial.fillUps[0]?.date, "2026-02-03");
});

console.log("\nThe app's own export — round trips and re-imports");

function roundTripOriginals(unit: UnitSystem): FillUp[] {
  // Values at the export's own precision (odometer 1dp, volume 3dp, prices
  // 4dp, total 2dp) so the expected values are the originals themselves.
  // The first total deliberately disagrees with volume x price — a receipt
  // total the user accepted instead of the multiplication — because the
  // export writes both figures and the import must keep both.
  if (unit === "metric") {
    return [
      f({
        unitSystem: "metric",
        date: "2026-01-01",
        odometer: 10000,
        volume: 40.123,
        pricePerUnit: 1.2345,
        totalCost: 61.23,
        station: "=SUM(A1,B2)",
        notes: 'he said "hi"\nsecond line',
        fuelGrade: "premium",
      }),
      f({
        unitSystem: "metric",
        date: "2026-01-15",
        odometer: 10500.5,
        volume: 10.5,
        pricePerUnit: 1.3,
        totalCost: 13.65,
        station: "Shell, North",
        isPartial: true,
        fuelGrade: "diesel",
      }),
      f({
        unitSystem: "metric",
        date: "2026-02-01",
        odometer: 11000,
        volume: 42,
        pricePerUnit: 1.33,
        totalCost: 55.86,
        station: "Shell, North",
        notes: "plain",
        fuelGrade: "regular",
      }),
    ];
  }
  return [
    f({
      unitSystem: "imperial",
      date: "2026-01-01",
      odometer: 6213.7,
      volume: 10.6,
      pricePerUnit: 3.4999,
      totalCost: 38.71,
      station: "=SUM(A1,B2)",
      notes: 'he said "hi"\nsecond line',
      fuelGrade: "premium",
    }),
    f({
      unitSystem: "imperial",
      date: "2026-01-15",
      odometer: 6526,
      volume: 2.772,
      pricePerUnit: 3.4,
      totalCost: 9.42,
      station: "Shell, North",
      isPartial: true,
      fuelGrade: "diesel",
    }),
    f({
      unitSystem: "imperial",
      date: "2026-02-01",
      odometer: 6835.1,
      volume: 11.09,
      pricePerUnit: 3.25,
      totalCost: 36.04,
      station: "Shell, North",
      notes: "plain",
      fuelGrade: "regular",
    }),
  ];
}

function assertRoundTrips(unit: UnitSystem): void {
  const originals = roundTripOriginals(unit);
  const csv = buildCsv(deriveChain(originals, unit), unit, "USD");
  const other: UnitSystem = unit === "metric" ? "imperial" : "metric";
  const result = parseFuelCsv(csv, opts({ fallbackUnitSystem: other }));
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  // The old single `unitSource` flag is gone: distance and volume stating
  // their units are separate facts, each reported on its own.
  assert.equal(result.summary.distanceUnitSource, "file", "the export states its distance units");
  assert.equal(result.summary.volumeUnitSource, "file", "and its volume units");
  assert.deepEqual(result.summary.unitSystems, [unit]);
  assert.equal(result.fillUps.length, originals.length);
  assert.equal(result.rejected.length, 0);

  const sorted = sortFillUps(originals);
  result.fillUps.forEach((imported, i) => {
    const original = sorted[i];
    assert.ok(original, `row ${i} exists`);
    if (!original) return;
    assert.equal(imported.date, original.date, `row ${i} date`);
    assert.equal(imported.odometer, original.odometer, `row ${i} odometer`);
    assert.equal(imported.volume, original.volume, `row ${i} volume`);
    assert.equal(imported.pricePerUnit, original.pricePerUnit, `row ${i} pricePerUnit`);
    assert.equal(imported.totalCost, original.totalCost, `row ${i} totalCost`);
    assert.equal(imported.isPartial, original.isPartial, `row ${i} isPartial`);
    assert.equal(imported.station, original.station, `row ${i} station`);
    assert.equal(imported.notes, original.notes, `row ${i} notes`);
    assert.equal(imported.fuelGrade, original.fuelGrade, `row ${i} fuelGrade`);
    assert.equal(imported.vehicleId, original.vehicleId, `row ${i} vehicleId`);
    assert.equal(imported.unitSystem, unit, `row ${i} unitSystem`);
  });
}

test("the app's own metric export round-trips at the precision it prints", () => {
  // Includes a partial, a formula-named station, a quoted note spanning two
  // lines and a receipt total that disagrees with volume x price. Losing any
  // of those on the way out and back means the export is not a backup. The
  // fixtures sit at the export's own column precision (odometer 1dp, volume
  // 3dp, prices 4dp, total 2dp), where they come back exact; a value stored
  // with more precision is rounded to what the column prints — the rounding
  // is pinned in tests/pass3-guards.test.ts, and the JSON backup, not the
  // CSV, is the exact path.
  assertRoundTrips("metric");
});

test("the app's own imperial export round-trips at the precision it prints", () => {
  assertRoundTrips("imperial");
});

test("exporting and importing into the same history adds nothing", () => {
  // The export rounds and the stored records carry their own ids, so neither
  // the numbers nor the ids match exactly. Without the tolerance-based
  // duplicate check, re-importing your own backup would double the history.
  const originals = roundTripOriginals("metric");
  const csv = buildCsv(deriveChain(originals, "metric"), "metric", "EUR");
  const result = parseFuelCsv(csv, opts({ existing: originals }));
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 0);
  assert.equal(result.summary.duplicateCount, originals.length);
  assert.equal(result.summary.rowCount, originals.length);
  assert.equal(result.rejected.length, 0);
});

test("the same history adds nothing even when the display unit differs", () => {
  // Stored in kilometres, exported in miles/gallons. The duplicate check has
  // to convert the stored record into the file's system (and absorb the
  // export's rounding) or every row looks new at a different number.
  const originals = roundTripOriginals("metric");
  const csv = buildCsv(deriveChain(originals, "imperial"), "imperial", "USD");
  const result = parseFuelCsv(
    csv,
    opts({ existing: originals, fallbackUnitSystem: "metric" }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 0);
  assert.equal(result.summary.duplicateCount, originals.length);
});

test("importing the same file twice yields identical ids", () => {
  // Deterministic ids are what make a re-import merge instead of doubling:
  // a random id would mint a fresh identity for the same fill-up every time.
  const csv = buildCsv(
    deriveChain(roundTripOriginals("metric"), "metric"),
    "metric",
    "USD",
  );
  const first = parseFuelCsv(csv, opts());
  const second = parseFuelCsv(csv, opts());
  assert.ok(first.ok && second.ok);
  if (!first.ok || !second.ok) return;
  assert.deepEqual(
    first.fillUps.map((x) => x.id),
    second.fillUps.map((x) => x.id),
  );
  for (const id of first.fillUps.map((x) => x.id)) {
    assert.match(id, /^csv-[0-9a-f]{8}$/);
  }
});

test("a row repeated inside one file is counted as a duplicate, not added", () => {
  const text =
    "Date,Odometer,Volume\n2026-01-01,1000,40\n2026-01-01,1000,40\n";
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 1);
  assert.equal(result.summary.duplicateCount, 1);
  assert.equal(result.rejected.length, 0);
});

console.log("\nOther apps' files — sections, hints and conversions");

test("a Fuelio-style sectioned file imports its Log table", () => {
  // Fuelio writes several tables in one file. The Vehicle table is not a
  // history, `Price` there means the total (with the per-unit figure in
  // `VolumePrice`), and the units come from the header hints `(km)` and
  // `(litres)` — reading any of those the other way imports the wrong table
  // at the wrong prices in the wrong units.
  const text = [
    "## Vehicle",
    "Vehicle,Name",
    "1,Family car",
    "",
    "## Log",
    '"Data","Odo (km)","Fuel (litres)","Full","Price (optional)","l/100km (optional)","City (optional)","Notes (optional)","VolumePrice"',
    "2026-01-01,10000,40,1,60,,,first,1.5",
    "2026-01-15,10400,5,0,7.5,,,top-up,1.5",
    "",
  ].join("\n");
  const result = parseFuelCsv(text, opts({ fallbackUnitSystem: "imperial" }));
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 2);
  assert.deepEqual(result.summary.unitSystems, ["metric"]);
  assert.equal(result.summary.distanceUnitSource, "file");
  assert.equal(result.summary.volumeUnitSource, "file");
  assert.deepEqual(
    result.summary.mappedColumns.find((m) => m.header === "Price (optional)"),
    { header: "Price (optional)", field: "totalCost" },
  );
  assert.deepEqual(
    result.summary.mappedColumns.find((m) => m.header === "VolumePrice"),
    { header: "VolumePrice", field: "pricePerUnit" },
  );
  assert.ok(result.summary.ignoredColumns.includes("City (optional)"));

  const first = result.fillUps[0];
  assert.ok(first);
  if (!first) return;
  assert.equal(first.odometer, 10000);
  assert.equal(first.volume, 40);
  assert.equal(first.totalCost, 60, "Price is read as the total");
  assert.equal(first.pricePerUnit, 1.5, "VolumePrice is the per-unit price");
  assert.equal(first.isPartial, undefined);
  assert.equal(first.notes, "first");
  assert.equal(first.station, undefined, "City is not a station column");

  const second = result.fillUps[1];
  assert.ok(second);
  if (!second) return;
  assert.equal(second.isPartial, true, "Full = 0 reads as a partial");
  assert.equal(second.totalCost, 7.5);
});

test("kilometres with gallons convert volume and unit price into litres", () => {
  // Distance says km, volume says gallons: the record is metric, so the
  // gallons become litres and the price per gallon becomes a price per
  // litre — the inverse conversion. Converting the price the same way as
  // the volume would report $14.27/L for a $3.79/gal fill.
  const text =
    "Date,Odometer (km),Volume (gallons),Price Per Unit,Total Cost\n" +
    "2026-01-01,10000,10,3.78541,\n";
  const result = parseFuelCsv(text, opts({ fallbackUnitSystem: "imperial" }));
  assert.ok(result.ok);
  if (!result.ok) return;
  const record = result.fillUps[0];
  assert.ok(record);
  if (!record) return;
  assert.equal(record.unitSystem, "metric");
  assert.ok(
    Math.abs(record.volume - 37.8541) < 1e-9,
    `10 gal is 37.8541 L, got ${record.volume}`,
  );
  assert.ok(
    Math.abs(record.pricePerUnit - 1) < 1e-9,
    `$3.78541/gal is $1/L, got ${record.pricePerUnit}`,
  );
  assert.equal(record.totalCost, 37.85, "the total is derived from the converted figures");
  assert.deepEqual(result.summary.unitSystems, ["metric"]);
});

test("an unknown vehicle goes to the target and is counted; a known one is kept", () => {
  // A record pointing at a vehicle this device does not have would be
  // invisible on every screen (they all filter by vehicle). Re-homing it to
  // the import's target keeps it visible, and the count says how many rows
  // were re-homed so the review screen can warn about it.
  const text =
    "Date,Odometer,Volume,Vehicle ID\n" +
    "2026-01-01,1000,40,v2\n" +
    "2026-01-08,1400,38,ghost\n";
  const result = parseFuelCsv(
    text,
    opts({ knownVehicleIds: ["v1", "v2"] }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 2);
  assert.equal(result.fillUps[0]?.vehicleId, "v2", "a known vehicle is kept");
  assert.equal(result.fillUps[1]?.vehicleId, "v1", "an unknown vehicle goes to the target");
  assert.equal(result.summary.assignedToTargetCount, 1);
});

console.log("\nRejections — bad rows are reported by number, the rest imports");

test("a bad row is rejected with its row number and the rest still imports", () => {
  // One impossible date must not cost the whole file: the rows around it are
  // real fill-ups. The index is the row's number in the table (header = 1)
  // so the user can find the offending line in their file.
  const text =
    "Date,Odometer,Volume\n" +
    "2026-01-01,1000,40\n" +
    "2026-02-30,1400,38\n" +
    "2026-02-10,1800,39\n";
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 2);
  assert.equal(result.summary.rowCount, 3);
  assert.deepEqual(result.rejected, [
    { index: 3, reason: "date: not a real calendar date" },
  ]);
});

test("zero volume and negative numbers are rejected", () => {
  // A zero-volume row bought no fuel and cannot close an economy interval;
  // a negative odometer is a typo, not a reading. Importing either would put
  // a phantom stop in the chain every later statistic is measured over.
  const text =
    "Date,Odometer,Volume\n" +
    "2026-01-01,1000,40\n" +
    "2026-01-08,1400,0\n" +
    "2026-01-15,-5,38\n";
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 1);
  assert.equal(result.rejected.length, 2);
  assert.equal(result.rejected[0]?.index, 3);
  assert.match(result.rejected[0]?.reason ?? "", /^volume:/);
  assert.equal(result.rejected[1]?.index, 4);
  assert.match(result.rejected[1]?.reason ?? "", /^odometer:/);
});

test("a non-empty money cell that does not parse rejects its row by name", () => {
  // An empty price cell means "unknown" and the row imports. A cell claiming
  // a price it cannot read is different: importing the fill-up with an
  // invented price would put wrong money in the history.
  const text =
    "Date,Odometer,Volume,Total Cost\n2026-01-01,1000,40,sixty\n";
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 0);
  assert.match(result.rejected[0]?.reason ?? "", /^totalCost:/);
});

test("a missing required column fails the file and names the column", () => {
  const result = parseFuelCsv("Date,Volume\n2026-01-01,40\n", opts());
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.error, /Odometer/);
  assert.match(result.error, /needs Date, Odometer and Volume/);
});

test("JSON text and empty text are not CSV files", () => {
  // A JSON backup fed to the CSV reader would otherwise be shredded into
  // one-cell rows and reported as missing every column. Saying what the
  // file actually is sends the user to the restore flow instead.
  const json = parseFuelCsv('{"fillUps":[]}', opts());
  assert.equal(json.ok, false);
  if (!json.ok) assert.match(json.error, /JSON/);

  const list = parseFuelCsv("[1,2,3]", opts());
  assert.equal(list.ok, false);

  const empty = parseFuelCsv("", opts());
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.error, /empty/i);

  const blank = parseFuelCsv("  \n\n", opts());
  assert.equal(blank.ok, false);
});

console.log("\nDecimal commas — decided per column, not per cell");

test("a semicolon file reads 45,123 litres as 45.123, not 45123", () => {
  // The old per-cell rule took a lone comma followed by exactly three digits
  // as a thousands group, so a European volume of forty-five point one two
  // three litres became forty-five thousand. A semicolon delimiter settles
  // it: the comma is the decimal separator in every cell of the column.
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n" + "2026-01-01;10000;45,123\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 45.123);
});

test("one 12,5 cell makes its whole comma-delimited column comma-decimal", () => {
  // Quoted "12,5" can only be twelve and a half, and that settles the column:
  // the "45,123" beside it is then forty-five point one two three, not a
  // thousands group. Per-cell reading gave the two rows different conventions.
  const result = parseFuelCsv(
    'Date,Odometer,Volume\n2026-01-01,10000,"12,5"\n2026-01-08,10400,"45,123"\n',
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 12.5);
  assert.equal(result.fillUps[1]?.volume, 45.123);
});

test("an odometer column of only 12,345-style cells still reads as thousands", () => {
  // Nothing in the column forces comma-decimal, so the existing rule stands:
  // a lone comma followed by exactly three digits groups thousands. Reading
  // these as decimals would shrink a twelve-thousand odometer to twelve.
  const result = parseFuelCsv(
    'Date,Odometer,Volume\n2026-01-01,"12,345",40\n2026-01-08,"13,345",38\n',
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[1]?.odometer, 13345);
});

test("1.234,5 reads as 1234.5 — the dot groups, the comma decimals", () => {
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n2026-01-01;1.234,5;40\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 1234.5);
});

test("a station named ' =SUM(A1)' round-trips through the export guard", () => {
  // The export prefixes an apostrophe to a cell starting with whitespace then
  // a formula character, so spreadsheets do not execute it. Reading it back
  // must remove that one apostrophe — otherwise the station keeps a leading
  // "'" the user never typed.
  const original = f({
    station: " =SUM(A1)",
    date: "2026-01-01",
    odometer: 10000,
    volume: 40,
    pricePerUnit: 1.5,
    totalCost: 60,
  });
  const csv = buildCsv(deriveChain([original], "metric"), "metric", "USD");
  const result = parseFuelCsv(csv, opts());
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.station, "=SUM(A1)");
});

test("the ok result previews the first three accepted records", () => {
  const text =
    "Date,Odometer,Volume\n" +
    "2026-01-01,1000,40\n" +
    "2026-01-08,1400,38\n" +
    "2026-01-15,1800,39\n" +
    "2026-01-22,2200,41\n";
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.preview.length, 3);
  assert.deepEqual(result.preview, result.fillUps.slice(0, 3));
});

console.log("\nHeader units written as bare words — no parentheses needed");

test("bare unit words in headers are stripped and read as the column's unit", () => {
  // `Odometer km` / `Volume litres` without parentheses used to fail the
  // exact alias lookup and report a missing Odometer column, even though
  // the header-unit readers were written for exactly this shape.
  const metric = parseFuelCsv(
    "Date,Odometer km,Volume litres\n2026-01-01,10000,40\n",
    opts({ fallbackUnitSystem: "imperial" }),
  );
  assert.ok(metric.ok, metric.ok ? "" : metric.error);
  if (!metric.ok) return;
  assert.equal(metric.fillUps[0]?.unitSystem, "metric");
  assert.equal(metric.fillUps[0]?.odometer, 10000);
  assert.equal(metric.fillUps[0]?.volume, 40);
  assert.equal(metric.summary.distanceUnitSource, "file");
  assert.equal(metric.summary.volumeUnitSource, "file");

  const imperial = parseFuelCsv(
    "Date,Odometer mi,Gallons\n2026-01-01,10000,10\n",
    opts({ fallbackUnitSystem: "metric" }),
  );
  assert.ok(imperial.ok, imperial.ok ? "" : imperial.error);
  if (!imperial.ok) return;
  assert.equal(imperial.fillUps[0]?.unitSystem, "imperial");
  assert.equal(imperial.fillUps[0]?.volume, 10);
  assert.equal(imperial.summary.distanceUnitSource, "file");
  assert.equal(imperial.summary.volumeUnitSource, "file");
});

test("a header that is itself a unit alias still maps as the volume column", () => {
  // Stripping must not eat a header that already IS an alias: "Gallons" as a
  // bare header is the volume column itself, not a unit word trailing one.
  const result = parseFuelCsv(
    "Date,Odometer,Litres\n2026-01-01,10000,40\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.summary.volumeUnitSource, "file");
  assert.equal(result.fillUps[0]?.volume, 40, "40 litres stay 40 in a metric record system");
});

console.log("\nDecimal commas — decided once per file, not per column");

test("comma-decimal evidence in one column settles every column in the file", () => {
  // A comma-delimited European file: the odometer is dot-grouped ("12.345"
  // is twelve thousand) and the volume carries the comma-decimal evidence
  // ("45,5"). Deciding per column read the odometer as 12.345 — the
  // convention belongs to the file, not to each column separately.
  const result = parseFuelCsv(
    'Date,Odometer,Volume\n2026-01-01,"12.345","45,5"\n',
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[0]?.volume, 45.5);
});

console.log("\nUnit sources — distance and volume are stated separately");

test("both unit sources are reported when the file states both units", () => {
  const result = parseFuelCsv(
    "Date,Odometer (km),Volume (litres)\n2026-01-01,10000,40\n",
    opts({ fallbackUnitSystem: "imperial" }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.distanceUnitSource, "file");
  assert.equal(result.summary.volumeUnitSource, "file");
});

test("a stated distance unit does not make an assumed volume unit look stated", () => {
  // The volume merely followed the distance unit, so reporting one shared
  // "stated in the file" flag told the user both were stated when only the
  // distance unit was.
  const result = parseFuelCsv(
    "Date,Odometer (km),Volume\n2026-01-01,10000,40\n",
    opts({ fallbackUnitSystem: "imperial" }),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.distanceUnitSource, "file");
  assert.equal(result.summary.volumeUnitSource, "fallback");
});

test("both unit sources fall back when the file states neither", () => {
  const result = parseFuelCsv(
    "Date,Odometer,Volume\n2026-01-01,10000,40\n",
    opts(),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.distanceUnitSource, "fallback");
  assert.equal(result.summary.volumeUnitSource, "fallback");
});

test("a stated volume unit alone is reported separately from an assumed distance unit", () => {
  const result = parseFuelCsv(
    "Date,Odometer,Volume (gallons)\n2026-01-01,10000,10\n",
    opts(),
  );
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.summary.distanceUnitSource, "fallback");
  assert.equal(result.summary.volumeUnitSource, "file");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
