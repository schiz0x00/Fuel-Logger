/**
 * Tests for the fuel-economy mathematics.
 *
 * Run with:  pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/analytics.test.ts
 *
 * These are the calculations the whole product rests on, and the previous
 * implementation shipped with a bug that made every efficiency NaN, so they
 * are worth pinning down explicitly rather than leaving to manual QA.
 */
import assert from "node:assert/strict";

import {
  bucketByMonth,
  computeOwnership,
  computeStats,
  convertPricePerUnit,
  deriveChain,
  movingAverage,
  summariseGrades,
  summariseStations,
  type DerivedFillUp,
} from "@/utils/analytics";
import type { FillUp } from "@/types";
import { getMaintenanceStatus } from "@/utils/maintenance";
import { normalizeFillUps, normalizeSettings } from "@/utils/dataValidation";
import { computeTripStats } from "@/utils/tripStats";
import { buildCsv } from "@/utils/csv";
import { evaluateReminders, monthKeyOf, parseIsoDate } from "@/utils/analytics";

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
    id: `f${seq++}`,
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

console.log("\nfuel economy — the core calculation");

test("full tanks: efficiency is distance over fuel", () => {
  const d = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15", volume: 10 }),
      f({ odometer: 1600, date: "2026-02-01", volume: 10 }),
    ],
    "imperial",
  );
  assert.equal(d[0].efficiency, null, "first tank has nothing to measure");
  assert.equal(d[1].efficiency, 30, "300 miles on 10 gallons");
  assert.equal(d[2].efficiency, 30);
});

test("the historical NaN bug: efficiency is never NaN", () => {
  const d = deriveChain(
    [f({ odometer: 42500, date: "2026-01-01" }), f({ odometer: 44000, date: "2026-02-01" })],
    "metric",
  );
  for (const row of d) {
    if (row.efficiency !== null) assert.ok(Number.isFinite(row.efficiency), "efficiency must be finite");
  }
  // Finiteness alone would pass an all-null chain: the second tank covers
  // 1,500 miles on 10 gallons, which is 37.8541 litres over 2,414.01 km.
  assert.ok(d[1].efficiency !== null, "the second tank has a measurable economy");
  assert.ok(
    Math.abs((d[1].efficiency ?? 0) - (37.8541 / (1500 * 1.60934)) * 100) < 1e-9,
    "the hand-computed L/100km for the second tank",
  );
});

test("a previous odometer of exactly 0 is not treated as missing", () => {
  const d = deriveChain(
    [f({ odometer: 0, date: "2026-01-01" }), f({ odometer: 300, date: "2026-02-01" })],
    "imperial",
  );
  assert.equal(d[1].efficiency, 30, "0 is a real odometer reading, not a falsy gap");
});

test("metric: efficiency is litres per 100 km", () => {
  const d = deriveChain(
    [f({ odometer: 1000, unitSystem: "metric", date: "2026-01-01" }),
     f({ odometer: 1500, unitSystem: "metric", date: "2026-02-01", volume: 40, totalCost: 70 })],
    "metric",
  );
  assert.ok(Math.abs((d[1].efficiency ?? 0) - 8) < 1e-9, "40 L over 500 km = 8 L/100km");
});

test("mixed-unit records convert into one consistent chain", () => {
  const d = deriveChain(
    [f({ odometer: 1000, unitSystem: "imperial", date: "2026-01-01" }),
     f({ odometer: 1609.34, unitSystem: "metric", date: "2026-02-01", volume: 37.8541 })],
    "imperial",
  );
  // 1609.34 km == exactly 1000 mi, so no distance was covered and the
  // conversion noise must not be reported as a (wildly bad) economy figure.
  assert.equal(d[1].odometer, 1000);
  assert.equal(d[1].efficiency, null, "no distance travelled means no efficiency");
});

test("a sub-half-mile odometer delta is conversion noise, not a journey", () => {
  const d = deriveChain(
    [f({ odometer: 1000, date: "2026-01-01" }),
     f({ odometer: 1000.2, volume: 3, date: "2026-01-02" })],
    "imperial",
  );
  assert.equal(d[1].efficiency, null);
});

test("partial fills accumulate into the next full tank", () => {
  // Tank 1 at 1000. A 5 gal top-up. Then a full fill covering all three.
  const d = deriveChain(
    [
      f({ odometer: 1000, volume: 12, date: "2026-01-01" }),
      f({ odometer: 1150, volume: 5, isPartial: true, date: "2026-01-20" }),
      f({ odometer: 1400, volume: 12, date: "2026-02-10" }),
    ],
    "imperial",
  );
  // 400 miles burned 5 + 12 = 17 gallons.
  assert.equal(d[2].consumed, 17);
  assert.ok(Math.abs((d[2].efficiency ?? 0) - 400 / 17) < 1e-9);
  assert.equal(d[1].efficiency, null, "a partial never reports economy on its own");
});

test("a non-increasing odometer yields no efficiency rather than a negative one", () => {
  const d = deriveChain(
    [f({ odometer: 1000, date: "2026-01-01" }), f({ odometer: 1000, date: "2026-02-01" })],
    "imperial",
  );
  assert.equal(d[1].efficiency, null);
});

test("out-of-order entry is sorted before measuring", () => {
  const d = deriveChain(
    [f({ odometer: 1600, date: "2026-03-01" }),
     f({ odometer: 1000, date: "2026-01-01" }),
     f({ odometer: 1300, date: "2026-02-01" })],
    "imperial",
  );
  assert.deepEqual(d.map((x) => x.odometer), [1000, 1300, 1600]);
  assert.equal(d[1].efficiency, 30);
});

test("every value is derived, so deleting a record re-derives the rest", () => {
  const all = [
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-02-01" }),
    f({ odometer: 1600, date: "2026-03-01" }),
  ];
  const withMiddle = deriveChain(all, "imperial");
  const without = deriveChain(all.filter((x) => x.odometer !== 1300), "imperial");
  assert.equal(withMiddle[2].efficiency, 30);
  // Tank-to-tank accounting charges the interval's fuel to the fill that ends
  // it, so removing the middle tank leaves 600 miles on the 10 gallons added
  // at 1600 — a lower economy, recomputed rather than left stale.
  assert.equal(without[1].efficiency, 60);
});

test("backdating a record moves the interval it belongs to", () => {
  const d = deriveChain(
    [f({ odometer: 1000, date: "2026-01-01" }),
     f({ odometer: 1300, date: "2026-05-01" }),
     f({ odometer: 1600, date: "2026-02-01" })],
    "imperial",
  );
  assert.deepEqual(d.map((x) => x.odometer), [1000, 1600, 1300]);
});

console.log("\naggregates");

test("average economy over two wildly different tanks is total distance over total volume", () => {
  // Retitled: this case does not separate the two formulas — 20 miles on
  // 10 gallons and 1000 miles on 10 gallons make both 51 mpg — so what it
  // pins is the total-over-total figure itself. The separation is pinned
  // by "average economy is distance-weighted where the mean of ratios
  // differs" below.
  const d = deriveChain(
    [f({ odometer: 0, volume: 10, date: "2026-01-01" }),
     f({ odometer: 20, volume: 10, date: "2026-02-01" }),   // 2 mpg
     f({ odometer: 1020, volume: 10, date: "2026-03-01" })], // 100 mpg
    "imperial",
  );
  const stats = computeStats(d, "imperial", 2.31, Date.parse("2026-03-02"));
  const meanOfRatios = (2 + 100) / 2; // 51
  const weighted = 1020 / 20; // 51 — same here, so use a sharper case:
  assert.ok(stats.averageEfficiency !== null);
  assert.ok(Math.abs((stats.averageEfficiency ?? 0) - weighted) < 0.05);
  assert.ok(Math.abs(meanOfRatios - weighted) < 0.05);
});

test("a tiny tank cannot dominate the lifetime average", () => {
  const d = deriveChain(
    [f({ odometer: 0, volume: 10, date: "2026-01-01" }),
     f({ odometer: 5, volume: 10, date: "2026-01-15" }),      // 0.5 mpg
     f({ odometer: 1005, volume: 10, date: "2026-02-01" }),  // 100 mpg
     f({ odometer: 2005, volume: 10, date: "2026-03-01" })], // 100 mpg
    "imperial",
  );
  const stats = computeStats(d, "imperial", 2.31, Date.parse("2026-03-02"));
  // 2005 miles over 30 gallons. The unweighted mean of ratios would be
  // (0.5 + 100 + 100) / 3 = 66.8 — the same here, so this test pins the
  // total-over-total figure across an implausible tank rather than the
  // weighting; the next test separates weighting from mean-of-ratios.
  assert.equal(stats.averageEfficiency, Math.round((2005 / 30) * 10) / 10);
  assert.ok((stats.averageEfficiency ?? 0) < 70, "weighted average must ignore the 0.5 outlier's pull");
});

test("average economy is distance-weighted where the mean of ratios differs", () => {
  // 100 miles on 10 gallons is 10 mpg; 400 miles on 8 gallons is 50 mpg.
  // The mean of ratios is (10 + 50) / 2 = 30 mpg; the distance-weighted
  // figure is 500 miles over 18 gallons = 27.8 mpg. A mean-of-ratios
  // implementation reports 30 and passes the coincident cases above.
  const d = deriveChain(
    [f({ odometer: 0, volume: 10, date: "2026-01-01" }),
     f({ odometer: 100, volume: 10, date: "2026-01-15" }),
     f({ odometer: 500, volume: 8, date: "2026-02-01" })],
    "imperial",
  );
  const stats = computeStats(d, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.equal(stats.averageEfficiency, 27.8);
  assert.ok(Math.abs((stats.averageEfficiency ?? 0) - 500 / 18) < 0.05);
  assert.notEqual(stats.averageEfficiency, 30, "not the mean of the two ratios");
});

test("average price is weighted by volume, not a flat mean", () => {
  const d = deriveChain(
    [f({ odometer: 0, volume: 1, pricePerUnit: 5, totalCost: 5, date: "2026-01-01" }),
     f({ odometer: 300, volume: 19, pricePerUnit: 3, totalCost: 57, date: "2026-02-01" })],
    "imperial",
  );
  const stats = computeStats(d, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.ok(stats.avgPricePerUnit !== null);
  assert.ok(Math.abs((stats.avgPricePerUnit ?? 0) - 62 / 20) < 0.01, "volume-weighted, not (5+3)/2");
});

test("price converts between $/gal and $/L", () => {
  assert.ok(Math.abs(convertPricePerUnit(3.78541, "imperial", "metric") - 1) < 1e-9);
  assert.ok(Math.abs(convertPricePerUnit(1, "metric", "imperial") - 3.78541) < 1e-9);
  assert.equal(convertPricePerUnit(3, "imperial", "imperial"), 3);
});

test("stats on no data are all null rather than zero", () => {
  const s = computeStats([], "imperial", 2.31, Date.now());
  assert.equal(s.averageEfficiency, null);
  assert.equal(s.totalSpent, 0);
  assert.equal(s.fillUpCount, 0);
});

test("partials are counted and excluded from the price average", () => {
  // The third record's total used to be $87 for 10 gallons at $3/gal, which
  // is not a state the app can produce: the log form writes volume x price
  // unless the user explicitly overrides the total with the receipt figure.
  // The old code read the keypad's unit price, so the impossible total was
  // never exercised and the inconsistency went unnoticed.
  //
  // Now the price actually PAID is the source of truth, so that record would
  // correctly mean $8.70/gal and pull the average up. The total is made
  // consistent with the volume and price so this test measures what it says
  // it measures — that a partial is excluded — rather than also testing what
  // an inconsistent total does to the average. That case is covered by the
  // receipt-total test in tests/regressions.test.ts.
  const d = deriveChain(
    [f({ odometer: 0, pricePerUnit: 3, totalCost: 30, date: "2026-01-01" }),
     f({ odometer: 10, pricePerUnit: 99, totalCost: 99, isPartial: true, date: "2026-01-02" }),
     f({ odometer: 300, pricePerUnit: 3, totalCost: 30, date: "2026-02-01" })],
    "imperial",
  );
  const s = computeStats(d, "imperial", 2.31, Date.parse("2026-02-02"));
  assert.equal(s.partialCount, 1);
  assert.ok(Math.abs((s.avgPricePerUnit ?? 0) - 3) < 0.001, "the 99/gallon partial must not skew the average");
});

test("an implausible reading is flagged but not discarded", () => {
  // A steady 30 mpg history, then one fill-up that burns 40 gallons over 300
  // miles — 7.5 mpg, which is what a dropped odometer digit looks like.
  const steady: FillUp[] = [];
  let o = 0;
  for (let i = 0; i < 8; i++) {
    // Distinct days: the chain sorts by date, and two records on the same day
    // order by odometer, which would pair the wrong two records.
    steady.push(f({ odometer: o, date: `2026-01-${String(i * 2 + 1).padStart(2, "0")}` }));
    steady.push(f({ odometer: o + 300, volume: 10, date: `2026-01-${String(i * 2 + 2).padStart(2, "0")}` }));
    o += 300;
  }
  // The bad reading is a full tank 300 miles later that took 40 gallons
  // instead of 10 — 7.5 mpg over a 300-mile tank.
  const chain = deriveChain(
    [...steady, f({ odometer: o + 300, volume: 40, date: "2026-02-01" }), f({ odometer: o + 600, volume: 10, date: "2026-02-15" })],
    "imperial",
  );
  const readings = chain.filter((r) => r.efficiency !== null);
  const flagged = readings.filter((r) => r.isAnomaly);
  assert.equal(flagged.length, 1, "exactly the one bad reading is flagged");
  assert.ok(Math.abs((flagged[0].efficiency ?? 0) - 300 / 40) < 1e-9, "it is the 40-gallon reading");
  assert.equal(flagged[0].volume, 40, "it is the tank that burned 40 gallons");
  // Flagged, not discarded: it still counts toward spend.
  assert.ok(chain.some((r) => r.fillUp.volume === 40), "the record is still in the chain");
});

console.log("\nseries and summaries");

test("monthly buckets fill gaps instead of skipping months", () => {
  const now = Date.parse("2026-04-15");
  const d = deriveChain(
    [f({ odometer: 0, date: "2026-01-10", totalCost: 50 }),
     f({ odometer: 300, date: "2026-04-01", totalCost: 70 })],
    "imperial",
  );
  const buckets = bucketByMonth(d, 6, now);
  assert.equal(buckets.length, 6);
  assert.deepEqual(buckets.map((b) => b.key).slice(0, 2), ["2025-11", "2025-12"]);
  assert.equal(buckets[0].cost, 0, "empty months are present and zero");
  assert.equal(buckets.find((b) => b.key === "2026-01")?.cost, 50);
  assert.equal(buckets.find((b) => b.key === "2026-04")?.cost, 70);
});

test("moving average ignores nulls rather than treating them as zero", () => {
  // A window wide enough to straddle the gap: 10 and 30 average to 20, not 10.
  const avg = movingAverage([10, null, null, 30], 5);
  assert.equal(avg[1], 20);
  assert.equal(avg[0], 10, "a window with only one value returns that value");
});

test("stations are ranked by volume with a real average price", () => {
  const d = deriveChain(
    [f({ odometer: 0, station: "Shell", volume: 10, totalCost: 35, date: "2026-01-01" }),
     f({ odometer: 300, station: "Shell", volume: 10, totalCost: 37, date: "2026-02-01" }),
     f({ odometer: 600, station: "BP", volume: 5, totalCost: 17, date: "2026-03-01" })],
    "imperial",
  );
  const s = summariseStations(d);
  assert.equal(s[0].station, "Shell");
  assert.ok(Math.abs(s[0].avgPricePerUnit - 3.6) < 0.001);
  assert.equal(s[1].station, "BP");
});

test("fuel grades are grouped", () => {
  const d = deriveChain(
    [f({ odometer: 0, fuelGrade: "regular", volume: 10, totalCost: 35, date: "2026-01-01" }),
     f({ odometer: 300, fuelGrade: "premium", volume: 10, totalCost: 45, date: "2026-02-01" })],
    "imperial",
  );
  const g = summariseGrades(d);
  assert.equal(g.length, 2);
  assert.equal(g.find((x) => x.grade === "premium")?.avgPricePerUnit, 4.5);
});

test("ownership cost separates fuel from maintenance", () => {
  const d = deriveChain(
    [f({ odometer: 0, totalCost: 100, date: "2026-01-01" }),
     f({ odometer: 1000, totalCost: 300, date: "2026-02-01" })],
    "imperial",
  );
  const o = computeOwnership(d, [
    { id: "m1", vehicleId: "v1", name: "Oil", date: "2026-01-15", odometer: 500, unitSystem: "imperial", cost: 75 },
  ]);
  assert.equal(o.fuel, 400);
  assert.equal(o.maintenance, 75);
  assert.equal(o.total, 475);
  assert.equal(o.fuelPerDistance, 0.4);
});

test("a 5000-record history derives without blowing up", () => {
  const big: FillUp[] = [];
  for (let i = 0; i < 5000; i++) {
    big.push(f({ odometer: i * 300, date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10) }));
  }
  const t0 = performance.now();
  const d = deriveChain(big, "imperial");
  const s = computeStats(d, "imperial", 2.31, Date.now());
  const ms = performance.now() - t0;
  assert.equal(d.length, 5000);
  assert.equal(s.fillUpCount, 5000);
  // A blow-up-only bound, not a performance gate: a 400 ms budget fails
  // spuriously on a loaded machine with no defect, while 5 s still catches
  // an accidental exponential or quadratic blow-up. The counts above are
  // the correctness assertion.
  assert.ok(ms < 5000, `derive+stats took ${ms.toFixed(0)}ms`);
  console.log(`       (5000 records derived + aggregated in ${ms.toFixed(1)}ms)`);
});

console.log("\nCO2 — emission factors are per litre, and litres are not a display unit");
test("a gallon is converted to litres exactly once, not twice", () => {
  // 10 US gallons == 37.8541 L. At 2.31 kg/L that is 87.44 kg.
  // The bug this pins down: deriving litres from the DISPLAY volume using the
  // record's own unitSystem converted an already-converted value a second
  // time, multiplying every imperial record by 3.785.
  const d = deriveChain(
    [f({ odometer: 0, unitSystem: "imperial", volume: 10, date: "2026-01-01" })],
    "imperial",
  );
  assert.ok(Math.abs(d[0].litres - 37.8541) < 1e-3, "got " + d[0].litres);
  const s2 = computeStats(d, "imperial", 2.31, Date.parse("2026-01-02"));
  assert.ok(Math.abs(s2.co2Kg - 37.8541 * 2.31) < 0.2, "got " + s2.co2Kg);
  assert.ok(s2.co2Kg < 100, "a double conversion would report ~330kg for one tank");
});

test("a metric record reports the same CO2 for the same litres", () => {
  const d = deriveChain(
    [f({ odometer: 0, unitSystem: "metric", volume: 37.8541, date: "2026-01-01" })],
    "metric",
  );
  assert.ok(Math.abs(d[0].litres - 37.8541) < 1e-3);
});

console.log("\nMaintenance due-status");
test("the due-status rule has exactly one implementation", () => {
  // utils/maintenance.ts used to carry a second, hand-written copy of this
  // rule, and the two had drifted: the dashboard card said "ok" while the
  // service screen reported a distance for the same reminder and reading.
  const reminder = {
    id: "r1",
    vehicleId: "v1",
    name: "Oil",
    intervalDistance: 5000,
    unitSystem: "imperial" as const,
    lastServiceOdometer: 10000,
  };
  // Due at 15000. At 12000 it is ok; at 15500 it is overdue.
  for (const [odo, expected] of [[12000, "ok"], [14400, "due_soon"], [15500, "overdue"]] as const) {
    const viaAdapter = getMaintenanceStatus(reminder, odo, "imperial");
    const viaAnalytics = evaluateReminders([reminder], odo, "imperial")[0];
    assert.equal(viaAdapter.status, viaAnalytics.status, "status disagreed at " + odo);
    assert.equal(viaAdapter.remaining, viaAnalytics.remaining, "remaining disagreed at " + odo);
    assert.equal(viaAdapter.status, expected, "at " + odo);
  }
  // A reading further ahead than the whole interval means the odometer was
  // reset or the units changed. Reporting that as "overdue" is a lie.
  const afterReset = getMaintenanceStatus(reminder, 200, "imperial");
  assert.equal(afterReset.status, "unknown");
  assert.equal(afterReset.remaining, null);
});

console.log("\nCalendar dates — a fill-up is a date the user typed, not an instant");
test("a stored date is read in the reader's own timezone, not UTC", () => {
  // new Date("2026-01-01") is UTC midnight. In America/New_York that is
  // 31 December 2025 at 19:00, so every local getter — the month bucket, the
  // formatted label — reports the previous day for anyone west of UTC.
  assert.equal(monthKeyOf("2026-01-01"), "2026-01");
  assert.equal(monthKeyOf("2026-12-31"), "2026-12");
  const parsed = parseIsoDate("2026-03-15")!;
  assert.equal(parsed.getFullYear(), 2026);
  assert.equal(parsed.getMonth(), 2);
  assert.equal(parsed.getDate(), 15);
  assert.equal(parsed.getHours(), 0, "local midnight, not an offset from UTC");
  assert.equal(parseIsoDate("nonsense"), null);
});

test("a 1 January fill-up buckets into January, whatever the timezone", () => {
  const rows = deriveChain(
    [f({ odometer: 0, date: "2026-01-01", totalCost: 40 }),
     f({ odometer: 300, date: "2025-12-31", totalCost: 50 })],
    "imperial",
  );
  const buckets = bucketByMonth(rows, 3, Date.parse("2026-01-15T12:00:00Z"));
  const jan = buckets.find((b) => b.key === "2026-01");
  const dec = buckets.find((b) => b.key === "2025-12");
  assert.equal(jan?.count, 1, "the 1st belongs to January");
  assert.equal(jan?.cost, 40);
  assert.equal(dec?.count, 1, "the 31st belongs to December");
  assert.equal(dec?.cost, 50);
});

test("a trip that starts mid-history reports economy over its own distance", () => {
  const rows = deriveChain(
    [f({ odometer: 0, date: "2026-01-01" }),
     f({ odometer: 100, date: "2026-01-02", tripId: "t1" }),
     f({ odometer: 150, date: "2026-01-03", tripId: "t1" })],
    "imperial",
  );
  const trip = computeTripStats(rows.filter((d) => d.fillUp.tripId === "t1"), "imperial");
  // The trip drove 100 -> 150 and burned the 10 gallons it took at 100.
  // The 0 -> 100 leg belongs to the vehicle: counting it is what once made
  // this card claim 7.5 mpg over the 50 miles its own distance column showed.
  assert.equal(trip.totalDistance, 50);
  assert.equal(trip.avgEfficiency, 5);
});

test("a trip covering the whole history matches the vehicle economy", () => {
  const rows = deriveChain(
    [f({ odometer: 0, date: "2026-01-01", tripId: "t1" }),
     f({ odometer: 300, date: "2026-01-15", tripId: "t1" }),
     f({ odometer: 900, date: "2026-02-01", tripId: "t1" })],
    "imperial",
  );
  const trip = computeTripStats(rows, "imperial");
  assert.equal(trip.avgEfficiency, computeStats(rows, "imperial").averageEfficiency);
  assert.equal(trip.avgEfficiency, 45, "900 miles on 20 gallons, not a mean of ratios");
});

test("a trip that opens on a partial still measures from inside the trip", () => {
  const rows = deriveChain(
    [f({ odometer: 0, date: "2026-01-01" }),
     f({ odometer: 100, date: "2026-01-02", volume: 4, isPartial: true, tripId: "t1" }),
     f({ odometer: 150, date: "2026-01-03", tripId: "t1" }),
     f({ odometer: 300, date: "2026-01-04", tripId: "t1" })],
    "imperial",
  );
  const trip = computeTripStats(rows.filter((d) => d.fillUp.tripId === "t1"), "imperial");
  // The first full tank in the trip measures 0 -> 150, half of it before the
  // trip began; only the 150 -> 300 interval is the trip's.
  assert.equal(trip.avgEfficiency, 15, "150 miles on 10 gallons");
  assert.equal(trip.totalDistance, 200);
});

test("a trip with a single measurable interval has no economy to show", () => {
  const rows = deriveChain(
    [f({ odometer: 0, date: "2026-01-01" }),
     f({ odometer: 300, date: "2026-01-15", tripId: "t1" })],
    "imperial",
  );
  const trip = computeTripStats(rows.filter((d) => d.fillUp.tripId === "t1"), "imperial");
  assert.equal(trip.fillUpCount, 1);
  assert.equal(trip.avgEfficiency, null, "the only interval began before the trip");
});

console.log("\nSettings import — one bad field must not cost the user everything");
test("a malformed reminder does not take the vehicle list with it", () => {
  // Validating the whole settings object at once meant one bad element failed
  // the parse and returned DEFAULT_SETTINGS — which empties vehicles, and
  // vehicles are the foreign key for every fill-up in the other store.
  const parsed = normalizeSettings({
    unitSystem: "metric",
    currency: "EUR",
    remindersEnabled: true,
    vehicles: [
      { id: "v1", name: "Daily", make: "Toyota", model: "Corolla", year: "2019" },
      { id: "v2", name: "Truck", make: "Ford", model: "F150", year: "2021" },
    ],
    maintenanceReminders: [
      { id: "r1", vehicleId: "v1", name: "Oil", intervalDistance: 5000, unitSystem: "metric", lastServiceOdometer: 10000 },
      { id: "BROKEN" },
      { vehicleId: "v2", name: "no id" },
    ],
  });
  assert.equal(parsed.vehicles.length, 2, "the vehicle list must survive");
  assert.equal(parsed.vehicles[0].name, "Daily");
  assert.equal(parsed.unitSystem, "metric", "unrelated settings must survive");
  assert.equal(parsed.currency, "EUR");
  assert.equal(parsed.remindersEnabled, true);
  assert.equal(parsed.maintenanceReminders.length, 1, "only the broken ones are dropped");
  assert.equal(parsed.maintenanceReminders[0].name, "Oil");
});

test("an unsupported currency falls back rather than being stored", () => {
  assert.equal(normalizeSettings({ currency: "ZZZ" }).currency, "USD");
  assert.equal(normalizeSettings({ currency: "GBP" }).currency, "GBP");
});

test("garbage settings degrade to defaults, not to a crash", () => {
  const parsed = normalizeSettings({ unitSystem: "furlongs", vehicles: "nope", trips: 42 });
  assert.equal(parsed.unitSystem, "imperial");
  assert.deepEqual(parsed.vehicles, []);
  assert.deepEqual(parsed.trips, []);
  assert.deepEqual(normalizeSettings(null).vehicles, []);
  assert.deepEqual(normalizeSettings("string").vehicles, []);
});

console.log("\nImport — a date that does not exist is not silently moved to one that does");

test("a calendar date that does not exist is rejected, not rolled over", () => {
  // "2026-13-45" and "2026-02-30" both satisfy the YYYY-MM-DD shape, and
  // `new Date(y, m-1, d)` rolls them over silently — 13 January became 14
  // February of the next year. A backup with a typo in it would restore with
  // the fill-up on a different day, in a different month bucket.
  const rejected = normalizeFillUps([
    { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2026-13-45", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
    { id: "f2", vehicleId: "v1", unitSystem: "imperial", date: "2026-02-30", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
    { id: "f3", vehicleId: "v1", unitSystem: "imperial", date: "2026-00-10", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
  ]);
  assert.equal(rejected.length, 0, "no impossible date may be stored");
});

test("a real date, including a leap day, is accepted", () => {
  const kept = normalizeFillUps([
    { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2024-02-29", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
    { id: "f2", vehicleId: "v1", unitSystem: "imperial", date: "2026-12-31", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
  ]);
  assert.equal(kept.length, 2);
  assert.equal(kept[0].date, "2024-02-29");
});

console.log("\nCSV export — a station name is never a live formula, and never a broken cell");

test("a station name that looks like a formula is neutralised", () => {
  // Excel and Sheets execute a cell that begins with = + - @. The station
  // name is user input, so it must not reach the spreadsheet as a formula.
  const csv = buildCsv(
    [
      {
        fillUp: { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2026-01-01", odometer: 100, volume: 10, pricePerUnit: 3, totalCost: 30, notes: "", station: "=cmd|calc" },
        odometer: 100, volume: 10, litres: 37.85, pricePerUnit: 3, efficiency: null, distance: null, consumed: null, isFullTank: true, isAnomaly: false, timestamp: 0,
      },
    ],
    "imperial",
    "USD",
  );
  assert.ok(!/^=cmd/m.test(csv), "the cell must not start with a formula");
  assert.ok(csv.includes("'=cmd|calc"), "the apostrophe guard must be present");
});

test("a station name with a comma stays one cell", () => {
  // The guard was appended to the ALREADY-QUOTED cell, so the apostrophe
  // landed inside the quotes and the name was split into two fields.
  const csv = buildCsv(
    [
      {
        fillUp: { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2026-01-01", odometer: 100, volume: 10, pricePerUnit: 3, totalCost: 30, notes: "", station: "=SUM(A1,B2)" },
        odometer: 100, volume: 10, litres: 37.85, pricePerUnit: 3, efficiency: null, distance: null, consumed: null, isFullTank: true, isAnomaly: false, timestamp: 0,
      },
    ],
    "imperial",
    "USD",
  );
  const stationCell = csv.split("\r\n")[1].split(",").slice(-1)[0];
  assert.ok(stationCell !== "=SUM(A1,B2)", "the cell must not be a bare formula");
  assert.ok(csv.includes("'=SUM(A1,B2)"), "the whole name must stay in one cell");
});

test("a station named like a number is still text, and a negative total is still a number", () => {
  // Deciding "is this a number?" by looking at the cell's contents is wrong
  // in both directions. A station called "-12.50" is text, and must still be
  // guarded; a total of -12.50 is a number, and must stay unquoted so a
  // spreadsheet can sum the column.
  const csv = buildCsv(
    [
      {
        fillUp: { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2026-01-01", odometer: 100, volume: 10, pricePerUnit: 3, totalCost: -12.5, notes: "", station: "-12.50" },
        odometer: 100, volume: 10, litres: 37.85, pricePerUnit: 3, efficiency: null, distance: null, consumed: null, isFullTank: true, isAnomaly: false, timestamp: 0,
      },
    ],
    "imperial",
    "USD",
  );
  const body = csv.split("\r\n")[1];
  assert.ok(body.includes("'-12.50"), "a text cell that looks like a negative number is still guarded");
  assert.ok(body.includes(",-12.50,"), "a real number is written bare, so the column can be summed");
});

console.log("\nCSV export flags — a reset is correct data, not a reading to check");

test("the Flagged column says 'odometer reset' for a reset and 'check reading' only for a history anomaly", () => {
  // A reset is correct data (README rule 5), so the export must not call it
  // a bad reading. Only a history anomaly — a typo against the vehicle's own
  // economy — earns "check reading".
  const resetChain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 400, date: "2026-01-25" }),
    ],
    "imperial",
  );
  assert.equal(resetChain[2].anomalyReason, "odometer_reset", "setup: the reset record");
  const resetRows = buildCsv(resetChain, "imperial", "USD").split("\r\n");
  const flagOf = (rows: string[], i: number) => rows[i]?.split(",")[14];
  assert.equal(flagOf(resetRows, 3), "odometer reset", "the reset row is explained, not flagged as wrong");
  assert.equal(flagOf(resetRows, 2), "", "an ordinary row carries no flag");

  // A steady history, then one tank implying 300 mpg: a dropped digit.
  const specs: { odometer: number; date: string }[] = [];
  for (let i = 0; i < 6; i++) {
    specs.push({ odometer: i * 300, date: `2026-0${i + 1}-01` });
  }
  specs.push({ odometer: 1500 + 3000, date: "2026-07-01" });
  const historyChain = deriveChain(specs.map((s) => f(s)), "imperial");
  assert.equal(historyChain[6].anomalyReason, "history", "setup: the implausible tank");
  const historyRows = buildCsv(historyChain, "imperial", "USD").split("\r\n");
  assert.equal(flagOf(historyRows, 7), "check reading", "a genuine anomaly still says check reading");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
