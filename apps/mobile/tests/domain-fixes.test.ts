/**
 * Regression tests for the domain-layer defects found in review.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/domain-fixes.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts.
 */

import assert from "node:assert/strict";

import {
  addMonths,
  bestTrustedEfficiency,
  computeOwnership,
  computeStats,
  deriveChain,
  evaluateReminders,
  summariseGrades,
  summariseStations,
  todayIso,
  trackedDistance,
  trustedAverageFillDistance,
} from "@/utils/analytics";
import type { FillUp, MaintenanceReminder } from "@/types";
import { computeForecast } from "@/utils/forecast";
import { getEmissionFactor, FUEL_TYPE_OPTIONS } from "@/utils/co2";
import { guessUnitSystemFromLocale } from "@/utils/units";
import { getMaintenanceStatus } from "@/utils/maintenance";
import { describeTrend, number } from "@/components/stats-utils";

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
    id: `d${seq++}`,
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

function reminder(partial: Partial<MaintenanceReminder>): MaintenanceReminder {
  return {
    id: "r1",
    vehicleId: "v1",
    name: "Oil",
    intervalDistance: 5000,
    unitSystem: "imperial",
    lastServiceOdometer: 10000,
    ...partial,
  };
}

console.log("\nA1 — lifetime distance across an odometer reset/rollover");

test("trackedDistance sums the segments either side of a reset", () => {
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 400, date: "2026-01-25" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 500, "200 before the reset + 300 after it");
});

test("trackedDistance sums the segments either side of a rollover", () => {
  const chain = deriveChain(
    [
      f({ odometer: 999900, date: "2026-01-01" }),
      f({ odometer: 100200, date: "2026-01-15" }),
      f({ odometer: 100800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 600);
});

test("trackedDistance with no reset equals last minus first", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-02-01" }),
    ],
    "imperial",
  );
  assert.equal(
    trackedDistance(chain),
    chain[chain.length - 1].odometer - chain[0].odometer,
  );
});

test("a small backwards correction is not a reset segment", () => {
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 50190, date: "2026-01-20" }),
      f({ odometer: 50400, date: "2026-01-25" }),
    ],
    "imperial",
  );
  assert.equal(trackedDistance(chain), 400, "still last minus first");
});

test("stats and ownership report the tracked distance after a reset", () => {
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 400, date: "2026-01-25" }),
    ],
    "imperial",
  );
  const now = new Date(2026, 1, 1).getTime();
  const stats = computeStats(chain, "imperial", now);
  assert.equal(stats.totalDistance, 500);
  assert.ok(stats.costPerDistance !== null, "cost per distance must not vanish");
  const ownership = computeOwnership(chain, []);
  assert.ok(ownership.fuelPerDistance !== null, "ownership per-distance must not vanish");
});

test("trackedDistance ignores a typo-spiked odometer flagged as a history anomaly", () => {
  // Steady 300-mile tanks from 10000 to 12100, then one reading mistyped as
  // 121000 (flagged "history" against the steady economy), then a correct
  // 12400. The drop from the spike passes the reset test, so a walk that
  // trusts every reading closes a segment at 121000 and reports ~111000
  // instead of 2400 — cost-per-distance and the forecast are then ~45x wrong.
  const specs: { odometer: number; date: string }[] = [];
  for (let i = 0; i < 8; i++) {
    specs.push({ odometer: 10000 + i * 300, date: `2026-01-${String(i * 2 + 1).padStart(2, "0")}` });
  }
  specs.push({ odometer: 121000, date: "2026-01-17" });
  specs.push({ odometer: 12400, date: "2026-02-01" });
  const chain = deriveChain(specs.map((s) => f(s)), "imperial");
  assert.equal(chain[8].anomalyReason, "history", "setup: the spiked reading is flagged");
  assert.equal(trackedDistance(chain), 2400, "the spike is not a trusted odometer reading");
});

test("trackedDistance starts from the first trusted reading when the first is a history anomaly", () => {
  const specs: { odometer: number; date: string }[] = [];
  for (let i = 0; i < 8; i++) {
    specs.push({ odometer: 10000 + i * 300, date: `2026-01-${String(i * 2 + 1).padStart(2, "0")}` });
  }
  const chain = deriveChain(specs.map((s) => f(s)), "imperial");
  // A hand-flagged first record: no derived chain can flag its first entry,
  // but the walk must not anchor a segment on an untrusted starting reading.
  const flaggedFirst = chain.map((d, i) =>
    i === 0 ? { ...d, isAnomaly: true, anomalyReason: "history" as const } : d,
  );
  assert.equal(trackedDistance(flaggedFirst), 1800, "10300 to 12100, starting at the first trusted reading");
});

test("the forecast has enough data after a reset", () => {
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 400, date: "2026-01-25" }),
    ],
    "imperial",
  );
  const forecast = computeForecast(chain, new Date(2026, 1, 1).getTime());
  assert.equal(forecast.hasEnoughData, true);
});

console.log("\nA3 — the calendar trigger of a maintenance reminder");

test("a reminder due by calendar but not by distance is overdue", () => {
  const r = reminder({
    intervalMonths: 6,
    lastServiceDate: "2026-01-01",
  });
  // Due by date on 2026-07-01; at 2026-07-15 it is 14 days past.
  // By distance it still has 4,000 of 5,000 left.
  const now = new Date(2026, 6, 15).getTime();
  const [due] = evaluateReminders([r], 11000, "imperial", now);
  assert.equal(due.status, "overdue");
  assert.equal(due.nextDueDate, "2026-07-01");
  assert.equal(due.daysUntilDue, -14);
});

test("whichever trigger comes first wins when both exist", () => {
  const now = new Date(2026, 6, 15).getTime();
  // Calendar due soon (2026-07-20), distance fine.
  const byCalendar = reminder({
    intervalMonths: 6,
    lastServiceDate: "2026-01-20",
  });
  assert.equal(evaluateReminders([byCalendar], 11000, "imperial", now)[0].status, "due_soon");
  // Distance overdue, calendar fine (due 2026-12-01).
  const byDistance = reminder({
    intervalMonths: 6,
    lastServiceDate: "2026-06-01",
  });
  const [due] = evaluateReminders([byDistance], 16000, "imperial", now);
  assert.equal(due.status, "overdue");
  assert.equal(due.remaining, -1000);
});

test("a reminder with no calendar fields behaves exactly as before", () => {
  const r = reminder({});
  const now = new Date(2026, 6, 15).getTime();
  const [due] = evaluateReminders([r], 12000, "imperial", now);
  assert.equal(due.status, "ok");
  assert.equal(due.remaining, 3000);
  assert.equal(due.percentUsed, 40);
  assert.equal(due.nextDueDate, null);
  assert.equal(due.daysUntilDue, null);
});

test("the maintenance adapter forwards the reference time", () => {
  // Due by date on 2026-12-01: fine in July, overdue later — the passed
  // `now` must be the one that is used.
  const r = reminder({ intervalMonths: 6, lastServiceDate: "2026-06-01" });
  const july = new Date(2026, 6, 15).getTime();
  assert.equal(getMaintenanceStatus(r, 11000, "imperial", july).status, "ok");
});

test("addMonths clamps to the last day of the target month", () => {
  assert.equal(todayIso(addMonths("2026-01-31", 1)!), "2026-02-28");
  assert.equal(todayIso(addMonths("2024-01-31", 1)!), "2024-02-29", "leap February");
  assert.equal(todayIso(addMonths("2026-03-31", 1)!), "2026-04-30");
});

test("addMonths rounds a fractional month count, minimum one", () => {
  assert.equal(todayIso(addMonths("2026-01-15", 1.6)!), "2026-03-15");
  assert.equal(todayIso(addMonths("2026-01-15", 0.2)!), "2026-02-15");
});

test("an impossible last service date yields no calendar trigger", () => {
  assert.equal(addMonths("2026-02-30", 1), null);
  const r = reminder({ intervalMonths: 6, lastServiceDate: "2026-02-30" });
  const [due] = evaluateReminders([r], 11000, "imperial", new Date(2026, 6, 15).getTime());
  assert.equal(due.nextDueDate, null);
  assert.equal(due.daysUntilDue, null);
  assert.equal(due.status, "ok", "distance alone decides, and it is fine");
});

console.log("\nA4 — the typical gap between full tanks");

test("an anomalous tank does not double the next gap", () => {
  // Steady 300-mile tanks on 10 gallons, then one 40-gallon tank (7.5 mpg,
  // flagged against the steady history), then steady again.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-03" }),
      f({ odometer: 600, date: "2026-01-05" }),
      f({ odometer: 900, date: "2026-01-07" }),
      f({ odometer: 1200, date: "2026-01-09" }),
      f({ odometer: 1500, date: "2026-01-11" }),
      f({ odometer: 1800, date: "2026-01-13" }),
      f({ odometer: 2100, volume: 40, totalCost: 140, date: "2026-01-15" }),
      f({ odometer: 2400, date: "2026-01-17" }),
      f({ odometer: 2700, date: "2026-01-19" }),
      f({ odometer: 3000, date: "2026-01-21" }),
    ],
    "imperial",
  );
  assert.equal(chain[7].isAnomaly, true, "setup: the 40-gallon tank is flagged");
  assert.equal(chain[7].anomalyReason, "history");
  assert.equal(trustedAverageFillDistance(chain), 300);
});

test("the gap after a rollover is not lost", () => {
  const chain = deriveChain(
    [
      f({ odometer: 999000, date: "2026-01-01" }),
      f({ odometer: 999300, date: "2026-01-05" }),
      f({ odometer: 999600, date: "2026-01-10" }),
      f({ odometer: 100200, date: "2026-01-15" }),
      f({ odometer: 100900, date: "2026-01-20" }),
      f({ odometer: 101200, date: "2026-01-25" }),
      f({ odometer: 101500, date: "2026-02-01" }),
    ],
    "imperial",
  );
  assert.equal(chain[3].anomalyReason, "odometer_reset", "setup: the rollover tank");
  // Gaps: 300, 300, (into the reset: none), 700 from the reset tank,
  // 300, 300 — average 380. Dropping the 700 (the old behaviour) reads 300.
  assert.equal(trustedAverageFillDistance(chain), 380);
});

console.log("\nA5 — the fuel-level estimate and an anomalous last interval");

test("the fuel level is unknown when the last interval is anomalous", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, volume: 12, totalCost: 42, date: "2026-01-01" }),
      f({ odometer: 300, volume: 12, totalCost: 42, date: "2026-01-03" }),
      f({ odometer: 600, volume: 12, totalCost: 42, date: "2026-01-05" }),
      f({ odometer: 900, volume: 12, totalCost: 42, date: "2026-01-07" }),
      f({ odometer: 1200, volume: 12, totalCost: 42, date: "2026-01-09" }),
      f({ odometer: 1500, volume: 12, totalCost: 42, date: "2026-01-11" }),
      f({ odometer: 1800, volume: 12, totalCost: 42, date: "2026-01-13" }),
      f({ odometer: 2100, volume: 48, totalCost: 168, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(chain[chain.length - 1].isAnomaly, true, "setup: the last tank is flagged");
  const forecast = computeForecast(chain, new Date(2026, 0, 20).getTime(), 12);
  assert.equal(forecast.fuelLevel, null, "unknown, not guessed from a bad interval");
  assert.equal(forecast.rangeRemaining, null);
});

console.log("\nA6 — a future-dated latest fill-up");

test("days since the last fill-up is null when the latest fill-up is future-dated", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", new Date(2026, 0, 15).getTime());
  assert.equal(stats.daysSinceLastFillUp, null);
});

console.log("\nA7 — grade prices use the price actually paid");

test("a zero-total fill-up does not halve its grade's average price", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, volume: 10, pricePerUnit: 4, totalCost: 40, fuelGrade: "regular", date: "2026-01-01" }),
      f({ odometer: 300, volume: 10, pricePerUnit: 4, totalCost: 0, fuelGrade: "regular", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const grades = summariseGrades(chain);
  assert.equal(grades.length, 1);
  assert.equal(grades[0].avgPricePerUnit, 4);
});

console.log("\nA8 — best/worst efficiency in metric");

test("in L/100km the best tank is the smallest number", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, unitSystem: "metric", volume: 40, pricePerUnit: 1.75, totalCost: 70, date: "2026-01-01" }),
      f({ odometer: 500, unitSystem: "metric", volume: 40, pricePerUnit: 1.75, totalCost: 70, date: "2026-02-01" }),
      f({ odometer: 1000, unitSystem: "metric", volume: 25, pricePerUnit: 1.75, totalCost: 43.75, date: "2026-03-01" }),
    ],
    "metric",
  );
  // FuelStats no longer carries best/worst (nothing read them, and their
  // population included anomalies); the one trusted-best definition is
  // `bestTrustedEfficiency`, read at the good end for the unit system and
  // at the opposite end for the worst trusted tank.
  assert.equal(bestTrustedEfficiency(chain, false), 5, "500 km on 25 L");
  assert.equal(bestTrustedEfficiency(chain, true), 8, "500 km on 40 L");
});

test("in mpg the best tank remains the largest number", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, volume: 10, date: "2026-02-01" }),
      f({ odometer: 600, volume: 5, totalCost: 17.5, date: "2026-03-01" }),
    ],
    "imperial",
  );
  assert.equal(bestTrustedEfficiency(chain, true), 60);
  assert.equal(bestTrustedEfficiency(chain, false), 30);
});

console.log("\nA9 — station summaries and case variants");

test("Shell and shell are one station, shown under the first-seen name", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, station: "Shell", volume: 10, date: "2026-01-01" }),
      f({ odometer: 300, station: " shell ", volume: 10, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const stations = summariseStations(chain);
  assert.equal(stations.length, 1);
  assert.equal(stations[0].station, "Shell");
  assert.equal(stations[0].count, 2);
  assert.equal(stations[0].totalVolume, 20);
});

console.log("\nA10 — trend text uses the Intl formatter");

test("describeTrend prints the baseline through the locale number formatter", () => {
  const flat = describeTrend(1234.5, 1234.5, "mpg", true);
  assert.ok(flat !== null);
  assert.equal(flat!.text, `Level with your average of ${number(1234.5, 1)} mpg`);
  const moved = describeTrend(1600, 1234.5, "mpg", true);
  assert.ok(moved !== null);
  assert.ok(moved!.text.includes(number(1234.5, 1)), moved!.text);
});

console.log("\nA11 — the hybrid emission factor");

test("a hybrid burns gasoline, at the gasoline factor per litre", () => {
  assert.equal(getEmissionFactor("hybrid"), getEmissionFactor("gasoline"));
  assert.equal(
    FUEL_TYPE_OPTIONS.find((o) => o.value === "hybrid")!.kgPerLitre,
    FUEL_TYPE_OPTIONS.find((o) => o.value === "gasoline")!.kgPerLitre,
  );
});

console.log("\nA12 — unit-system guess from a locale tag");

test("the region is found wherever it sits in the tag", () => {
  for (const tag of ["en-US", "en_US", "en-US-POSIX", "en-US-u-nu-latn"] as const) {
    assert.equal(guessUnitSystemFromLocale(tag), "imperial", tag);
  }
  for (const tag of ["en-GB", "de", "sr-Latn-RS", "fa-IR", undefined] as const) {
    assert.equal(guessUnitSystemFromLocale(tag), "metric", String(tag));
  }
  assert.equal(guessUnitSystemFromLocale("my-MM"), "imperial");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
