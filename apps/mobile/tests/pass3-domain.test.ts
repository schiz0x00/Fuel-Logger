/**
 * Regression tests for the third full audit, domain pass.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-domain.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import {
  bestTrustedEfficiency,
  computeStats,
  deriveChain,
  lifetimeDistanceCaption,
  parseIsoDate,
  trustedBestEconomy,
  type DerivedFillUp,
} from "@/utils/analytics";
import { parseFuelCsv, type CsvImportOptions } from "@/utils/csvImport";
import { totalCo2Kg } from "@/utils/co2";
import {
  bestTrustedEfficiency as bestTrustedEfficiencyFromFormRules,
  previewBestAndUsual,
} from "@/utils/formRules";
import type { FillUp } from "@/types";
import { convertPricePerUnit } from "@/utils/analytics";
import { convertVolume } from "@/utils/units";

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
    id: `p3-${seq++}`,
    vehicleId: "v1",
    unitSystem: "imperial",
    date: "2026-01-01",
    volume: 10,
    pricePerUnit: 3.5,
    totalCost: 35,
    notes: "",
    ...partial,
  };
}

function opts(partial: Partial<CsvImportOptions> = {}): CsvImportOptions {
  return {
    targetVehicleId: "v1",
    knownVehicleIds: ["v1"],
    fallbackUnitSystem: "imperial",
    existing: [],
    ...partial,
  };
}

console.log("\nBest economy — one trusted definition");

test("an anomalous record tank is not the personal best, in any copy of the rule", () => {
  // Six steady 30 mpg tanks, then 300 miles on 1 gallon — a dropped digit
  // that computes to 300 mpg. A best taken over every reading crowns the
  // typo; the trusted population must return 30 everywhere it is asked.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
      f({ odometer: 900, date: "2026-02-15" }),
      f({ odometer: 1200, date: "2026-03-01" }),
      f({ odometer: 1500, date: "2026-03-15" }),
      f({ odometer: 1800, date: "2026-04-01" }),
      f({ odometer: 2100, volume: 1, totalCost: 3.5, date: "2026-04-15" }),
    ],
    "imperial",
  );
  const last = chain[chain.length - 1];
  assert.equal(last?.anomalyReason, "history", "setup: the 300 mpg tank is flagged");
  assert.equal(bestTrustedEfficiency(chain, true), 30);
  assert.equal(bestTrustedEfficiencyFromFormRules(chain, true), 30);
  assert.equal(previewBestAndUsual(chain, true, "imperial").bestBefore, 30);
  const trusted = trustedBestEconomy(chain, true);
  assert.equal(trusted.best, 30);
  assert.equal(trusted.measured, 6, "the flagged tank is not counted as measured");
});

test("the trusted best in metric is the smallest trusted L/100km, anomalies excluded", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-01-01" }),
      f({ odometer: 400, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-01-15" }),
      f({ odometer: 800, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-02-01" }),
      f({ odometer: 1200, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-02-15" }),
      f({ odometer: 1600, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-03-01" }),
      f({ odometer: 2000, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-03-15" }),
      f({ odometer: 2400, unitSystem: "metric", volume: 32, pricePerUnit: 1.5, totalCost: 48, date: "2026-04-01" }),
      // 400 km on 4 L is 1 L/100km — impossibly good, and flagged.
      f({ odometer: 2800, unitSystem: "metric", volume: 4, pricePerUnit: 1.5, totalCost: 6, date: "2026-04-15" }),
    ],
    "metric",
  );
  assert.equal(chain[chain.length - 1]?.anomalyReason, "history", "setup: the 1 L/100km tank is flagged");
  assert.equal(bestTrustedEfficiency(chain, false), 8);
});

console.log("\nFuelStats — no dead fields, one CO2 path");

test("computeStats reports no best/worst/median/last efficiency or second CO2 total", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", Date.parse("2026-02-01"));
  for (const field of [
    "lastEfficiency",
    "bestEfficiency",
    "worstEfficiency",
    "medianEfficiency",
    "measuredVolume",
    "co2Kg",
    "avgFillDistance",
    "lastFullVolume",
    "partialCount",
  ]) {
    assert.equal(field in stats, false, `${field} must not be carried on FuelStats`);
  }
  // The one CO2 path still agrees with the litres the chain derived.
  const expected = totalCo2Kg(chain, 2.31);
  const litresKg = chain.reduce((s: number, d: DerivedFillUp) => s + d.litres * 2.31, 0);
  assert.ok(Math.abs(expected - litresKg) < 1e-9, "totalCo2Kg sums each fill-up's litres once");
});

console.log("\nCalendar dates — impossible dates are not other dates");

test("parseIsoDate rejects impossible calendar dates instead of rolling them over", () => {
  assert.equal(parseIsoDate("2026-02-30"), null, "30 February does not exist");
  assert.equal(parseIsoDate("2026-13-01"), null, "there is no thirteenth month");
  assert.equal(parseIsoDate("2026-02-29"), null, "2026 is not a leap year");
  const leap = parseIsoDate("2024-02-29");
  assert.ok(leap !== null && leap.getDate() === 29 && leap.getMonth() === 1, "29 Feb 2024 exists");
  const ordinary = parseIsoDate("2026-01-31");
  assert.ok(ordinary !== null && ordinary.getDate() === 31, "31 January exists");
});

console.log("\nUnit factors — one definition");

test("the price-per-unit conversion uses the same gallon factor as volume conversion", () => {
  const litresPerGallon = convertVolume(1, "imperial", "metric");
  assert.ok(
    Math.abs(convertPricePerUnit(litresPerGallon, "imperial", "metric") - 1) < 1e-9,
    "a price of one gallon's litres per gallon is $1 per litre",
  );
  assert.ok(
    Math.abs(convertPricePerUnit(1, "metric", "imperial") - litresPerGallon) < 1e-9,
    "$1/L is litresPerGallon per gallon",
  );
});

console.log("\nCSV date order — the file's stated units beat the device fallback");

test("a metric-stated file with ambiguous dates is read day-first on an imperial device", () => {
  const csv = [
    "Date,Odometer (km),Volume (litres),Price Per Unit,Total Cost",
    "02/03/2026,1000,40,1.50,60",
    "03/04/2026,1400,40,1.50,60",
  ].join("\n");
  const result = parseFuelCsv(csv, opts({ fallbackUnitSystem: "imperial" }));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.summary.dateOrder, "dmy");
  assert.equal(result.summary.dateOrderAssumed, true);
  assert.equal(result.fillUps[0]?.date, "2026-03-02", "02/03 in a metric file is 2 March");
});

test("an imperial-stated file with ambiguous dates is read month-first on a metric device", () => {
  const csv = [
    "Date,Odometer (mi),Volume (gal),Price Per Unit,Total Cost",
    "02/03/2026,1000,10,3.50,35",
    "03/04/2026,1300,10,3.50,35",
  ].join("\n");
  const result = parseFuelCsv(csv, opts({ fallbackUnitSystem: "metric" }));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.summary.dateOrder, "mdy");
  assert.equal(result.summary.dateOrderAssumed, true);
  assert.equal(result.fillUps[0]?.date, "2026-02-03", "02/03 in an imperial file is 3 February");
});

console.log("\nCSV odometer — a negative cell is not a valid number");

test('an odometer cell of "-5" is rejected as not a valid number', () => {
  const csv = [
    "Date,Odometer (km),Volume (litres)",
    "2026-01-01,-5,40",
  ].join("\n");
  const result = parseFuelCsv(csv, opts());
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.fillUps.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0]?.reason, "odometer: not a valid number");
});

console.log("\nLifetime card caption — the second fill-up wording is only for before it");

test("the zero-distance caption promises a second fill-up only before there have been two", () => {
  assert.equal(
    lifetimeDistanceCaption(1),
    "of fuel so far — distance appears at your second fill-up",
  );
  assert.equal(
    lifetimeDistanceCaption(3),
    "of fuel so far — no distance recorded yet",
    "after the second fill-up the promise reads as a mistake",
  );
  // The card is unreachable with no fill-ups, but the gate is `< 2` either way.
  assert.equal(lifetimeDistanceCaption(0), "of fuel so far — distance appears at your second fill-up");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
