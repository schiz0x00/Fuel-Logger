/**
 * Regression tests for the pass-1 domain defects in utils/analytics.ts and
 * utils/co2.ts.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-domain.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import {
  addMonths,
  computeOwnership,
  computeStats,
  coveredDistance,
  deriveChain,
  evaluateReminders,
  sortFillUps,
  summariseGrades,
  stationPriceHistory,
  summariseStations,
  trackedDistance,
} from "@/utils/analytics";
import { formatCo2 } from "@/utils/co2";
import { computeForecast } from "@/utils/forecast";
import { formatNumber, setNumberLocale } from "@/utils/localeNumber";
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

let seq = 0;
function f(partial: Partial<FillUp> & { odometer: number }): FillUp {
  return {
    id: `p${seq++}`,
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

console.log("\nA1 — an isolated odometer spike does not inflate tracked distance");

test("a partial fill-up with a mistyped odometer spike is skipped in trackedDistance", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, date: "2026-01-08" }),
      f({ odometer: 111000, volume: 5, isPartial: true, date: "2026-01-15" }),
      f({ odometer: 1200, date: "2026-01-22" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 200);
});

test("a full-tank spike with too little history to flag is still skipped in trackedDistance", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, date: "2026-01-08" }),
      f({ odometer: 111000, date: "2026-01-15" }),
      f({ odometer: 1200, date: "2026-01-22" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 200);
});

test("a genuine odometer reset still closes a segment in trackedDistance", () => {
  const chain = deriveChain(
    [
      f({ odometer: 89000, date: "2026-01-01" }),
      f({ odometer: 90000, date: "2026-01-08" }),
      f({ odometer: 50, date: "2026-01-15" }),
      f({ odometer: 400, date: "2026-01-22" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 1000 + 350);
});

test("a reset followed by exactly one reading still closes its segment", () => {
  const chain = deriveChain(
    [
      f({ odometer: 89000, date: "2026-01-01" }),
      f({ odometer: 90000, date: "2026-01-08" }),
      f({ odometer: 50, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 1000);
});

test("a monotonic chain's tracked distance is unchanged", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-08" }),
      f({ odometer: 1600, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 600);
});

console.log("\nA2 — same-day fill-ups sort by converted odometer");

test("sortFillUps compares same-day odometers in one unit, not raw numbers", () => {
  // 1,609.34 km is 1,000 miles; 1,001 miles is further. Raw comparison would
  // put the 1,001-mile reading first because 1001 < 1609.34.
  const km = f({ odometer: 1609.34, unitSystem: "metric", date: "2026-01-01" });
  const mi = f({ odometer: 1001, unitSystem: "imperial", date: "2026-01-01" });
  const sorted = sortFillUps([mi, km]);
  assert.deepEqual(sorted.map((x) => x.id), [km.id, mi.id]);
});

console.log("\nA3 — an absurd month count yields no date");

test("addMonths returns null for an absurd month count instead of an Invalid Date", () => {
  assert.equal(addMonths("2026-01-15", 999999999), null);
});

test("a reminder with an absurd calendar interval reports no due date or day count", () => {
  const due = evaluateReminders(
    [
      {
        id: "r1",
        vehicleId: "v1",
        name: "Oil",
        intervalDistance: 5000,
        unitSystem: "imperial",
        lastServiceOdometer: 10000,
        intervalMonths: 999999999,
        lastServiceDate: "2026-01-15",
      },
    ],
    12000,
    "imperial",
    Date.parse("2026-02-01"),
  )[0];
  assert.equal(due.nextDueDate, null);
  assert.equal(due.daysUntilDue, null);
});

console.log("\nA4 — days since the last fill-up counts calendar days");

test("daysSinceLastFillUp is 1 for yesterday's fill-up half an hour after midnight", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-09" }),
      f({ odometer: 1300, date: "2026-01-10" }),
    ],
    "imperial",
  );
  const now = new Date(2026, 0, 11, 0, 30).getTime();
  const stats = computeStats(chain, "imperial", 2.31, now);
  assert.equal(stats.daysSinceLastFillUp, 1);
});

test("daysSinceLastFillUp is 0 for a fill-up dated today", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-10" }),
      f({ odometer: 1300, date: "2026-01-11" }),
    ],
    "imperial",
  );
  const now = new Date(2026, 0, 11, 0, 30).getTime();
  const stats = computeStats(chain, "imperial", 2.31, now);
  assert.equal(stats.daysSinceLastFillUp, 0);
});

test("daysSinceLastFillUp counts calendar days either side of a spring-forward change", () => {
  // 8 March 2026 is the US spring-forward day. A fill-up on the 8th read at
  // 00:30 on the 10th is two calendar days ago, however many hours the
  // machine's zone actually gave those days.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-03-07" }),
      f({ odometer: 1300, date: "2026-03-08" }),
    ],
    "imperial",
  );
  const now = new Date(2026, 2, 10, 0, 30).getTime();
  const stats = computeStats(chain, "imperial", 2.31, now);
  assert.equal(stats.daysSinceLastFillUp, 2);
});

console.log("\nA5 — CO2 is formatted in the user's locale");

test("formatCo2 goes through formatNumber so comma-decimal locales get a comma", () => {
  setNumberLocale("de-DE");
  try {
    assert.equal(formatCo2(9.5), `${formatNumber(9.5, 1)} kg`);
    assert.equal(formatCo2(1500), `${formatNumber(1.5, 1)} t`);
    assert.equal(formatCo2(123.4), `${formatNumber(123.4, 0)} kg`);
    assert.equal(formatCo2(42.4), `${formatNumber(42.4, 0)} kg`);
  } finally {
    setNumberLocale(undefined);
  }
});

console.log("\nA6 — a range's distance includes the distance its first tank covered");

test("a sliced range divides spend by the distance its tanks' fuel covered", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, totalCost: 40, date: "2026-01-01" }),
      f({ odometer: 1400, totalCost: 40, date: "2026-01-15" }),
      f({ odometer: 1800, totalCost: 40, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const range = chain.slice(1);
  const stats = computeStats(range, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.equal(stats.totalDistance, 800);
  assert.equal(stats.costPerDistance, 0.1);
  assert.equal(coveredDistance(range), 800);
  const ownership = computeOwnership(range, []);
  assert.equal(ownership.fuelPerDistance, 0.1);
});

test("the full chain's distance and cost per distance are unchanged by coveredDistance", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, totalCost: 40, date: "2026-01-01" }),
      f({ odometer: 1400, totalCost: 40, date: "2026-01-15" }),
      f({ odometer: 1800, totalCost: 40, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.equal(stats.totalDistance, 800);
  assert.equal(stats.costPerDistance, 0.15);
  assert.equal(coveredDistance(chain), 800);
});

test("a slice starting on a partial adds the part of its first measured interval before the slice", () => {
  // Corrected from 700: the slice's spend covers the partial and both full
  // tanks, and the first measured interval (400, ending at 1400) began 300
  // units before the slice's first reading (1100) — so 100 of that interval
  // lies before the slice and belongs to its covered distance too.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, volume: 5, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 1400, date: "2026-01-15" }),
      f({ odometer: 1800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const range = chain.slice(1);
  assert.equal(range[0].distance, null, "setup: the slice opens on a partial");
  assert.equal(coveredDistance(range), 800);
  const stats = computeStats(range, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.equal(stats.totalDistance, 800);
});

test("a slice opening on two partials adds the part of its first measured interval before the slice", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, volume: 5, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 1200, volume: 5, isPartial: true, date: "2026-01-12" }),
      f({ odometer: 1500, date: "2026-01-15" }),
      f({ odometer: 1800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const range = chain.slice(1);
  assert.equal(range[0].distance, null, "setup: the slice opens on a partial");
  assert.equal(range[1].distance, null, "setup: and the next entry is one too");
  // First measured interval is 500 (1000 -> 1500); 400 of it lies from the
  // slice's first reading (1100) onward, so the lead-in is 100 and 700 + 100
  // is the distance the slice's fuel covered.
  assert.equal(coveredDistance(range), 800);
});

test("a slice whose first measured entry is its first entry adds that whole interval", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1400, date: "2026-01-15" }),
      f({ odometer: 1800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const range = chain.slice(1);
  assert.equal(range[0].distance, 400, "setup: the slice opens on a measured tank");
  assert.equal(coveredDistance(range), 800);
});

test("a whole chain's covered distance is unchanged: its lead-in is zero", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, volume: 5, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 1400, date: "2026-01-15" }),
      f({ odometer: 1800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  // The first measured interval (400, 1000 -> 1400) is entirely inside the
  // whole history and already in trackedDistance, so nothing is added.
  assert.equal(coveredDistance(chain), 800);
  assert.equal(coveredDistance(chain), trackedDistance(chain));
});

test("a slice with an odometer reset before its first measured entry adds no lead-in", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1400, date: "2026-01-08" }),
      f({ odometer: 1500, volume: 5, isPartial: true, date: "2026-01-12" }),
      f({ odometer: 100, date: "2026-01-19" }),
      f({ odometer: 400, date: "2026-01-26" }),
    ],
    "imperial",
  );
  const range = chain.slice(2);
  assert.equal(range[2].distance, 300, "setup: measured from the reset");
  // The span from the slice start (1500) to that entry (400) crosses the
  // reset, so subtracting it would invent distance that was never covered.
  assert.equal(coveredDistance(range), 300);
});

console.log("\nA7 — a fill-up with no price is not a free fill-up");

test("computeStats excludes a zero-price fill-up from the average price only", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 3, totalCost: 30, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", 2.31, Date.parse("2026-02-01"));
  assert.equal(stats.avgPricePerUnit, 3);
  assert.equal(stats.fillUpCount, 2);
  assert.equal(stats.totalVolume, 20);
  assert.equal(stats.totalSpent, 30);
});

test("summariseStations does not report a zero lowest price for a priceless fill-up", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, station: "Shell", date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 3, totalCost: 30, station: "Shell", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const station = summariseStations(chain)[0];
  assert.equal(station.lowestPrice, 3);
  assert.equal(station.avgPricePerUnit, 3);
  assert.equal(station.count, 2);
  assert.equal(station.totalVolume, 20);
  assert.equal(station.totalCost, 30);
});

test("summariseGrades does not dilute the grade average with a zero-price fill-up", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, fuelGrade: "regular", date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 4, totalCost: 40, fuelGrade: "regular", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const grade = summariseGrades(chain)[0];
  assert.equal(grade.avgPricePerUnit, 4);
  assert.equal(grade.count, 2);
  assert.equal(grade.totalVolume, 20);
});

test("stationPriceHistory leaves a zero-price fill-up out of the price history", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, station: "Shell", date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 3, totalCost: 30, station: "Shell", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const history = stationPriceHistory(chain, "Shell");
  assert.equal(history.length, 1);
  assert.equal(history[0].price, 3);
});

console.log("\nA8 — the forecast's price ignores fill-ups with no price");

test("computeForecast excludes a zero-price full tank from the price average only", () => {
  // An imported fill-up with no price halved the estimated cost on the
  // forecast card and in the reminder notification, because it weighted in
  // at price 0. Its volume still counts toward the usual-fill average.
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 3, totalCost: 30, date: "2026-01-15" }),
      f({ odometer: 1600, volume: 20, pricePerUnit: 4, totalCost: 80, date: "2026-01-29" }),
    ],
    "imperial",
  );
  const forecast = computeForecast(chain, Date.parse("2026-02-01"));
  // (3*10 + 4*20) / 30, not (0*10 + 3*10 + 4*20) / 40.
  assert.equal(forecast.avgPricePerUnit, 110 / 30);
  // The priceless tank stays in the volume average: (10 + 10 + 20) / 3.
  assert.equal(forecast.avgFillUpVolume, 40 / 3);
  assert.ok(Math.abs((forecast.estimatedCost ?? 0) - (40 / 3) * (110 / 30)) < 1e-9);
});

test("computeForecast reports no price and no estimated cost when no tank is priced", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const forecast = computeForecast(chain, Date.parse("2026-02-01"));
  assert.equal(forecast.avgPricePerUnit, null);
  assert.equal(forecast.estimatedCost, null);
  assert.equal(forecast.avgFillUpVolume, 10, "the volume average is unaffected");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
