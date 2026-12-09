/**
 * Regression tests for the pass-1 data defects: decimal-separator evidence
 * in CSV files, file-relative rejected row numbers, orphaned settings
 * records, and the formula guard's round trip.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-data.test.ts
 * from artifacts/mobile. Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import { deriveChain } from "@/utils/analytics";
import { buildCsv } from "@/utils/csv";
import {
  parseFuelCsv,
  type CsvImportOptions,
} from "@/utils/csvImport";
import {
  normalizeSettingsWithReport,
  parseBackup,
} from "@/utils/dataValidation";
import type { FillUp } from "@/types";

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

function opts(partial: Partial<CsvImportOptions> = {}): CsvImportOptions {
  return {
    targetVehicleId: "v1",
    knownVehicleIds: ["v1"],
    fallbackUnitSystem: "metric",
    existing: [],
    ...partial,
  };
}

let seq = 0;
function f(partial: Partial<FillUp> & { odometer: number }): FillUp {
  return {
    id: `p1-${seq++}`,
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

console.log("\nB1 — decimal separators are decided from the file's evidence");

test("a semicolon file with dot decimals does not multiply every value by 1000", () => {
  // The old rule made every semicolon file comma-decimal, so every dot was
  // stripped as a thousands separator: 45.5 litres became 455.
  const result = parseFuelCsv(
    "Date;Odometer;Volume;Price Per Unit;Total Cost\n" +
      "2026-01-01;12345.6;45.5;1.59;72.5\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345.6);
  assert.equal(result.fillUps[0]?.volume, 45.5);
  assert.equal(result.fillUps[0]?.pricePerUnit, 1.59);
  assert.equal(result.fillUps[0]?.totalCost, 72.5);
});

test("a tab file reads 45,123 as 45.123 litres", () => {
  // The comma is free to be the decimal separator in a tab file, just as in
  // a semicolon file; with no evidence either way the delimiter decides.
  const result = parseFuelCsv(
    "Date\tOdometer\tVolume\n2026-01-01\t10000\t45,123\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.summary.delimiter, "\t");
  assert.equal(result.fillUps[0]?.volume, 45.123);
});

test("a semicolon file with 12.345 odometers and 45,5 volumes still reads both as before", () => {
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n2026-01-01;12.345;45,5\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[0]?.volume, 45.5);
});

test("a semicolon file whose only separators are 12.345-shaped still groups them", () => {
  // Every separator is followed by exactly three digits, so there is no
  // evidence either way and the delimiter decides: dot groups, comma decimals.
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n" +
      "2026-01-01;12.345;40\n2026-01-08;13.345;38\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[1]?.odometer, 13345);
});

test("1.234.567,89 reads as 1234567.89", () => {
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n2026-01-01;1.234.567,89;40\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 1234567.89);
});

test("a comma-delimited file is unchanged", () => {
  const result = parseFuelCsv(
    'Date,Odometer,Volume\n2026-01-01,"12,345",40\n',
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[0]?.volume, 40);
});

test("a US tab file whose decimals all have exactly three digits reads its dots as decimals", () => {
  // No cell carries usable evidence: 1.599, 45.500 and integer odometers are
  // all three-digit-shaped. Making every non-comma-delimited file
  // comma-decimal stripped those dots as grouping — price 1599, volume 45500.
  // The volume column names the dot: read as grouping, one volume would be a
  // fill-up of hundreds of units, which is not a car's tank.
  const result = parseFuelCsv(
    "Date\tOdometer\tVolume\tPrice Per Unit\n2026-01-01\t10000\t45.500\t1.599\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 45.5);
  assert.equal(result.fillUps[0]?.pricePerUnit, 1.599);
  assert.equal(result.fillUps[0]?.odometer, 10000);
});

test("a tab file with 45,123 volumes and 12.345 odometers reads the comma as the decimal", () => {
  // The volume step names the comma (45,123 litres, not 45 thousand), so the
  // dot-grouped odometer still reads as twelve thousand.
  const result = parseFuelCsv(
    "Date\tOdometer\tVolume\n2026-01-01\t12.345\t45,123\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 45.123);
  assert.equal(result.fillUps[0]?.odometer, 12345);
});

test("a semicolon file with 1.599 prices and 45.500 volumes reads its dots as decimals", () => {
  // The volume column overrules the semicolon fallback: 45.500 litres is not
  // grouping, so the file is dot-decimal and 1.599 is its price.
  const result = parseFuelCsv(
    "Date;Odometer;Volume;Price Per Unit\n2026-01-01;10000;45.500;1.599\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 45.5);
  assert.equal(result.fillUps[0]?.pricePerUnit, 1.599);
});

test("a semicolon file with 12.345 odometers and integer volumes still reads 12345", () => {
  // No volume cell names a separator, so the old fallback stands: a
  // semicolon delimiter without evidence is comma-decimal and the dot groups.
  const result = parseFuelCsv(
    "Date;Odometer;Volume\n2026-01-01;12.345;40\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[0]?.volume, 40);
});

test("a comma-delimited file with quoted 12,345 odometers and integer volumes still reads 12345", () => {
  // Delimiter is a comma and no volume names a separator, so the per-cell
  // rule stands: a lone comma with exactly three digits groups.
  const result = parseFuelCsv(
    'Date,Odometer,Volume\n2026-01-01,"12,345",40\n',
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.odometer, 12345);
  assert.equal(result.fillUps[0]?.volume, 40);
});

test("a file with both kinds of evidence still reads a lone dot decimal as a decimal", () => {
  // Comma evidence ("45,5") keeps the file comma-decimal, but a lone dot
  // followed by two digits cannot be a thousands group, so 1.59 must not
  // become 159.
  const result = parseFuelCsv(
    "Date;Odometer;Volume;Price Per Unit\n2026-01-01;10000;45,5;1.59\n",
    opts(),
  );
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps[0]?.volume, 45.5);
  assert.equal(result.fillUps[0]?.pricePerUnit, 1.59);
});

console.log("\nB2 — rejected rows are numbered by their line in the file");

test("a bad row in a sectioned file is reported by its file line, not its table row", () => {
  const text = [
    "## Vehicle", // 1
    "Vehicle,Name", // 2
    "1,Family car", // 3
    "", // 4
    "## Log", // 5
    "Date,Odometer,Volume", // 6
    "2026-01-01,10000,40", // 7
    "2026-01-08,10400,38", // 8
    "2026-02-30,10800,39", // 9  <- not a real date
    "2026-01-15,11200,41", // 10
    "",
  ].join("\n");
  const result = parseFuelCsv(text, opts());
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 3);
  assert.deepEqual(result.rejected, [
    { index: 9, reason: "date: not a real calendar date" },
  ]);
});

console.log("\nB3 — records for a dropped vehicle are not kept invisibly");

function dependentSettings() {
  return {
    vehicles: [{ id: "v1", name: "Kept" }, { name: "No id, dropped" }],
    maintenanceReminders: [
      {
        id: "m-kept",
        vehicleId: "v1",
        name: "Oil",
        intervalDistance: 5000,
        unitSystem: "metric",
        lastServiceOdometer: 10000,
      },
      {
        id: "m-ghost",
        vehicleId: "ghost",
        name: "Oil",
        intervalDistance: 5000,
        unitSystem: "metric",
        lastServiceOdometer: 10000,
      },
    ],
    maintenanceRecords: [
      {
        id: "r-kept",
        vehicleId: "v1",
        name: "Oil",
        date: "2026-01-01",
        odometer: 10000,
        unitSystem: "metric",
      },
      {
        id: "r-ghost",
        vehicleId: "ghost",
        name: "Oil",
        date: "2026-01-01",
        odometer: 10000,
        unitSystem: "metric",
      },
    ],
    trips: [
      {
        id: "t-kept",
        vehicleId: "v1",
        name: "Trip",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "t-ghost",
        vehicleId: "ghost",
        name: "Trip",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  };
}

test("a backup's dependents of a dropped vehicle are dropped and reported", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [
        {
          id: "f1",
          vehicleId: "v1",
          unitSystem: "metric",
          date: "2026-01-01",
          odometer: 10000,
          volume: 40,
          pricePerUnit: 1.5,
          totalCost: 60,
        },
      ],
      settings: dependentSettings(),
    }),
  );
  assert.ok(parsed !== null);
  assert.ok(parsed.settings);
  assert.deepEqual(
    parsed.settings.maintenanceReminders.map((r) => r.id),
    ["m-kept"],
  );
  assert.deepEqual(
    parsed.settings.maintenanceRecords.map((r) => r.id),
    ["r-kept"],
  );
  assert.deepEqual(
    parsed.settings.trips.map((t) => t.id),
    ["t-kept"],
  );
  assert.equal(parsed.summary.droppedVehicleCount, 1);
  assert.equal(parsed.summary.droppedReminderCount, 1);
  assert.equal(parsed.summary.droppedRecordCount, 1);
  assert.equal(parsed.summary.droppedTripCount, 1);

  // The same orphans surface through the settings report itself, at their
  // raw-array positions, so the load warning counts them too.
  const report = normalizeSettingsWithReport(dependentSettings());
  assert.equal(report.droppedReminders.length, 1);
  assert.equal(report.droppedReminders[0]?.index, 1);
  assert.ok(report.droppedReminders[0]?.reason.includes("ghost"));
  assert.equal(report.droppedRecords.length, 1);
  assert.equal(report.droppedRecords[0]?.index, 1);
  assert.equal(report.droppedTrips.length, 1);
  assert.equal(report.droppedTrips[0]?.index, 1);
});

test("a healthy backup keeps every dependent and reports nothing dropped", () => {
  const settings = dependentSettings();
  const healthy = {
    ...settings,
    vehicles: [{ id: "v1", name: "Kept" }, { id: "ghost", name: "Also kept" }],
  };
  const report = normalizeSettingsWithReport(healthy);
  assert.equal(report.settings.maintenanceReminders.length, 2);
  assert.equal(report.settings.maintenanceRecords.length, 2);
  assert.equal(report.settings.trips.length, 2);
  assert.equal(report.droppedVehicles.length, 0);
  assert.equal(report.droppedReminders.length, 0);
  assert.equal(report.droppedRecords.length, 0);
  assert.equal(report.droppedTrips.length, 0);
});

test("a backup's dependents of a device-only vehicle are kept apart, not dropped", () => {
  // Mirrors deviceOnlyFillUps: the backup lacks vDevice but this device has
  // it, so its reminder, service record and trip are held for a merge
  // instead of being counted as rejected — and they are not in the backup's
  // own settings, where a replace would strand them again.
  const settings = {
    vehicles: [{ id: "v1", name: "Kept" }],
    maintenanceReminders: [
      {
        id: "m-device",
        vehicleId: "vDevice",
        name: "Oil",
        intervalDistance: 5000,
        unitSystem: "metric",
        lastServiceOdometer: 10000,
      },
      {
        id: "m-ghost",
        vehicleId: "ghost",
        name: "Oil",
        intervalDistance: 5000,
        unitSystem: "metric",
        lastServiceOdometer: 10000,
      },
    ],
    maintenanceRecords: [
      {
        id: "r-device",
        vehicleId: "vDevice",
        name: "Oil",
        date: "2026-01-01",
        odometer: 10000,
        unitSystem: "metric",
      },
      {
        id: "r-ghost",
        vehicleId: "ghost",
        name: "Oil",
        date: "2026-01-01",
        odometer: 10000,
        unitSystem: "metric",
      },
    ],
    trips: [
      {
        id: "t-device",
        vehicleId: "vDevice",
        name: "Trip",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "t-ghost",
        vehicleId: "ghost",
        name: "Trip",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  };
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [
        {
          id: "f1",
          vehicleId: "v1",
          unitSystem: "metric",
          date: "2026-01-01",
          odometer: 10000,
          volume: 40,
          pricePerUnit: 1.5,
          totalCost: 60,
        },
      ],
      settings,
    }),
    ["vDevice"],
  );
  assert.ok(parsed !== null);
  assert.ok(parsed.settings);
  assert.deepEqual(parsed.deviceOnlyReminders.map((r) => r.id), ["m-device"]);
  assert.deepEqual(parsed.deviceOnlyRecords.map((r) => r.id), ["r-device"]);
  assert.deepEqual(parsed.deviceOnlyTrips.map((t) => t.id), ["t-device"]);
  assert.deepEqual(parsed.settings.maintenanceReminders, []);
  assert.deepEqual(parsed.settings.maintenanceRecords, []);
  assert.deepEqual(parsed.settings.trips, []);
  assert.equal(parsed.summary.deviceOnlyReminderCount, 1);
  assert.equal(parsed.summary.deviceOnlyRecordCount, 1);
  assert.equal(parsed.summary.deviceOnlyTripCount, 1);
  // Only the nowhere-vehicle dependents are dropped and reported.
  assert.equal(parsed.summary.droppedReminderCount, 1);
  assert.equal(parsed.summary.droppedRecordCount, 1);
  assert.equal(parsed.summary.droppedTripCount, 1);

  // The report carries the same split when handed the device ids; without
  // them (the load path) the device-only dependents are simply orphans.
  const withDevice = normalizeSettingsWithReport(settings, ["vDevice"]);
  assert.deepEqual(withDevice.deviceOnlyReminders.map((r) => r.id), ["m-device"]);
  assert.deepEqual(withDevice.deviceOnlyRecords.map((r) => r.id), ["r-device"]);
  assert.deepEqual(withDevice.deviceOnlyTrips.map((t) => t.id), ["t-device"]);
  assert.equal(withDevice.droppedReminders.length, 1);
  const load = normalizeSettingsWithReport(settings);
  assert.deepEqual(load.deviceOnlyReminders, []);
  assert.equal(load.droppedReminders.length, 2);
  assert.equal(load.droppedRecords.length, 2);
  assert.equal(load.droppedTrips.length, 2);
});

test("a backup with no device vehicles drops device-only dependents as before", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [
        {
          id: "f1",
          vehicleId: "v1",
          unitSystem: "metric",
          date: "2026-01-01",
          odometer: 10000,
          volume: 40,
          pricePerUnit: 1.5,
          totalCost: 60,
        },
      ],
      settings: {
        vehicles: [{ id: "v1", name: "Kept" }],
        maintenanceReminders: [
          {
            id: "m-device",
            vehicleId: "vDevice",
            name: "Oil",
            intervalDistance: 5000,
            unitSystem: "metric",
            lastServiceOdometer: 10000,
          },
        ],
        maintenanceRecords: [],
        trips: [],
      },
    }),
  );
  assert.ok(parsed !== null);
  assert.deepEqual(parsed.deviceOnlyReminders, []);
  assert.equal(parsed.summary.deviceOnlyReminderCount, 0);
  assert.equal(parsed.summary.droppedReminderCount, 1);
});

console.log("\nB4 — the formula guard and its undoing are symmetric");

function roundTripText(value: string): FillUp {
  const original = f({
    station: value,
    notes: value,
    odometer: 10000,
    volume: 40,
    pricePerUnit: 1.5,
    totalCost: 60,
  });
  const csv = buildCsv(deriveChain([original], "metric"), "metric", "USD");
  const result = parseFuelCsv(csv, opts());
  assert.ok(result.ok, result.ok ? "" : result.error);
  if (!result.ok) throw new Error("import failed");
  const imported = result.fillUps[0];
  assert.ok(imported);
  if (!imported) throw new Error("no fill-up imported");
  return imported;
}

test("round-trip preserves =x", () => {
  const imported = roundTripText("=x");
  assert.equal(imported.notes, "=x");
  assert.equal(imported.station, "=x");
});

test("round-trip preserves '=x instead of stripping it to a formula", () => {
  const imported = roundTripText("'=x");
  assert.equal(imported.notes, "'=x");
  assert.equal(imported.station, "'=x");
});

test("round-trip preserves ''=x", () => {
  const imported = roundTripText("''=x");
  assert.equal(imported.notes, "''=x");
  assert.equal(imported.station, "''=x");
});

test("round-trip preserves ' -5'", () => {
  // Notes carry the value exactly; a station is trimmed by the record
  // schema, as it always has been, apostrophe or not.
  const imported = roundTripText(" -5");
  assert.equal(imported.notes, " -5");
  assert.equal(imported.station, "-5");
});

test("round-trip preserves 'plain with its apostrophe", () => {
  const imported = roundTripText("'plain");
  assert.equal(imported.notes, "'plain");
  assert.equal(imported.station, "'plain");
});

test("round-trip preserves an ordinary name", () => {
  const imported = roundTripText("Shell");
  assert.equal(imported.notes, "Shell");
  assert.equal(imported.station, "Shell");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
