/**
 * Regression tests for the form defects found in the first-pass review:
 * the fill-up preview trusting flagged readings, a grade seeded from the
 * vehicle onto an edit, money fields opening dirty at a rounded seed, a
 * service odometer accepted implausibly low, and an archived vehicle made
 * active.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-forms.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import { deriveChain, type DerivedFillUp } from "@/utils/analytics";
import {
  fillUpTotalSeedValue,
  moneySeed,
  previewBestAndUsual,
  seededGrade,
  serviceOdometerWarning,
  storedMoneyValue,
} from "@/utils/formRules";
import { formatNumber, parseLocalizedNumber, sameNumber } from "@/utils/localeNumber";
import { resolveRequestedActiveVehicleId } from "@/utils/settingsOps";
import type { FillUp, Vehicle } from "@/types";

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
    id: `r${seq++}`,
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

function derived(partial: Partial<DerivedFillUp>): DerivedFillUp {
  const fillUp = f({ odometer: partial.odometer ?? 0 });
  return {
    fillUp,
    odometer: fillUp.odometer,
    volume: fillUp.volume,
    litres: fillUp.volume,
    pricePerUnit: fillUp.pricePerUnit,
    effectivePricePerUnit: fillUp.pricePerUnit,
    efficiency: null,
    distance: null,
    consumed: null,
    isFullTank: true,
    isAnomaly: false,
    anomalyReason: null,
    timestamp: 0,
    ...partial,
  };
}

console.log("\nE1 — the preview's usual and best ignore flagged readings");

test("a flagged 80 mpg tank among 30s neither raises the usual nor becomes the best", () => {
  // Five honest 30 mpg intervals, then a missed fill-up's 800 miles on
  // 10 gallons. Including that interval lifted the usual to about 37 and
  // made 80 the personal best no real tank could beat.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
      f({ odometer: 900, date: "2026-02-15" }),
      f({ odometer: 1200, date: "2026-03-01" }),
      f({ odometer: 1500, date: "2026-03-15" }),
      f({ odometer: 2300, date: "2026-04-01" }),
    ],
    "imperial",
  );
  const flagged = chain[chain.length - 1];
  assert.equal(flagged.efficiency, 80, "the missed fill-up reads as 80 mpg");
  assert.equal(flagged.isAnomaly, true, "and the pipeline flags it");
  const { bestBefore, averageBefore } = previewBestAndUsual(chain, true, "imperial");
  assert.equal(averageBefore, 30, "the usual stays at the honest tanks' economy");
  assert.equal(bestBefore, 30, "the best is the best honest tank, not the flagged one");
});

test("the usual needs a minimum number of trustworthy intervals, like the dashboard's", () => {
  // Two readings are a coincidence, not a usual: trustedAverageEfficiency
  // returns null below three measured intervals, and the preview must not
  // present one anyway.
  const pool = [
    derived({ efficiency: 30, distance: 300, consumed: 10 }),
    derived({ efficiency: 30, distance: 300, consumed: 10 }),
  ];
  const { bestBefore, averageBefore } = previewBestAndUsual(pool, true, "imperial");
  assert.equal(averageBefore, null, "two intervals are not yet a usual");
  assert.equal(bestBefore, 30, "the best has no minimum-sample gate of its own");
});

test("on a lower-is-better scale the best is the smallest honest reading", () => {
  const pool = [
    derived({ efficiency: 8, distance: 500, consumed: 40 }),
    derived({ efficiency: 9, distance: 500, consumed: 45 }),
    derived({ efficiency: 3, distance: 500, consumed: 15, isAnomaly: true, anomalyReason: "history" }),
  ];
  const { bestBefore } = previewBestAndUsual(pool, false, "metric");
  assert.equal(bestBefore, 8, "the flagged 3 L/100km is not the personal best");
});

console.log("\nE2 — an edit seeds its grade from the record, not the vehicle");

test("editing a gradeless fill-up on a diesel vehicle seeds 'any', not diesel", () => {
  // Seeding from the vehicle made the untouched form dirty, claimed a grade
  // was recorded, and stamped diesel onto a record that never had one.
  assert.equal(seededGrade(true, "diesel", undefined), "any");
  assert.equal(seededGrade(true, "e85", undefined), "any");
});

test("editing keeps the grade the record actually has", () => {
  assert.equal(seededGrade(true, "diesel", "diesel"), "diesel");
  assert.equal(seededGrade(true, "gasoline", "premium"), "premium");
});

test("a new fill-up still seeds from the vehicle", () => {
  assert.equal(seededGrade(false, "diesel", undefined), "diesel");
  assert.equal(seededGrade(false, "e85", undefined), "e85");
  assert.equal(seededGrade(false, "gasoline", undefined), "any");
  assert.equal(seededGrade(false, undefined, undefined), "any");
});

console.log("\nE3 — the fill-up total seeds and compares at two decimals, stores exact");

test("an imported total with more decimals opens clean against its seed", () => {
  // 41.237 seeded at two decimals ("41.24") compared against the raw stored
  // value read as edited the moment the form opened.
  const seedValue = fillUpTotalSeedValue(41.237);
  assert.equal(seedValue, 41.24);
  assert.equal(
    sameNumber(formatNumber(seedValue, 2), seedValue),
    true,
    "the field as seeded matches the seed it is compared against",
  );
  assert.equal(
    sameNumber(formatNumber(seedValue, 2), 41.237),
    false,
    "against the raw stored value it would have opened dirty",
  );
});

test("an untouched total is written back exactly as stored, not as seeded", () => {
  // Saving any other change must not rewrite 41.237 to the rounded 41.24
  // the field happened to display.
  assert.equal(storedMoneyValue(41.237, 41.24, 41.24, 41.24), 41.237);
});

test("a touched total stores what was entered", () => {
  assert.equal(storedMoneyValue(41.237, 42, 41.24, 42), 42);
});

console.log("\nE4 — a service odometer far from the vehicle's readings warns");

test("a dropped digit below the previous service reading warns", () => {
  // 4,500 entered for 45,000: accepted silently, it reset the reminder to
  // be forever tens of thousands overdue, on a record that cannot be edited.
  assert.equal(
    serviceOdometerWarning({
      enteredOdometer: 4500,
      previousServiceOdometer: 45000,
      latestOdometer: 45000,
      intervalDistance: 5000,
    }),
    "below-previous",
  );
});

test("an odometer below the previous service warns even with no fill-up reading", () => {
  assert.equal(
    serviceOdometerWarning({
      enteredOdometer: 9000,
      previousServiceOdometer: 10000,
      latestOdometer: null,
      intervalDistance: 5000,
    }),
    "below-previous",
  );
});

test("more than one full interval beyond the latest reading warns", () => {
  assert.equal(
    serviceOdometerWarning({
      enteredOdometer: 51000,
      previousServiceOdometer: 45000,
      latestOdometer: 45000,
      intervalDistance: 5000,
    }),
    "beyond-latest",
  );
});

test("a reading at the previous service, or within one interval of the latest, is silent", () => {
  const base = { previousServiceOdometer: 45000, latestOdometer: 45000, intervalDistance: 5000 };
  assert.equal(serviceOdometerWarning({ ...base, enteredOdometer: 45000 }), null);
  assert.equal(serviceOdometerWarning({ ...base, enteredOdometer: 46000 }), null);
  assert.equal(serviceOdometerWarning({ ...base, enteredOdometer: 50000 }), null);
});

test("with nothing to compare against there is nothing to warn about", () => {
  assert.equal(
    serviceOdometerWarning({
      enteredOdometer: 4500,
      previousServiceOdometer: null,
      latestOdometer: null,
      intervalDistance: null,
    }),
    null,
  );
});

console.log("\nE5 — an archived vehicle can never become the active vehicle");

const vehicle = (id: string, archived?: boolean): Vehicle => ({
  id,
  name: id,
  make: "",
  model: "",
  year: "",
  fuelType: "gasoline",
  ...(archived ? { archived: true } : {}),
});

test("requesting an archived vehicle resolves to a vehicle that can be active", () => {
  const vehicles = [vehicle("a", true), vehicle("b")];
  assert.equal(resolveRequestedActiveVehicleId(vehicles, "a"), "b");
});

test("requesting a usable vehicle keeps it", () => {
  const vehicles = [vehicle("a", true), vehicle("b"), vehicle("c")];
  assert.equal(resolveRequestedActiveVehicleId(vehicles, "c"), "c");
});

test("with every vehicle archived there is no active vehicle to fall back to", () => {
  const vehicles = [vehicle("a", true), vehicle("b", true)];
  assert.equal(resolveRequestedActiveVehicleId(vehicles, "a"), null);
});

test("an explicit 'no vehicle' request stays no vehicle", () => {
  assert.equal(resolveRequestedActiveVehicleId([vehicle("a")], null), null);
});

test("an unknown id falls back like the resolve rule does", () => {
  const vehicles = [vehicle("a", true), vehicle("b")];
  assert.equal(resolveRequestedActiveVehicleId(vehicles, "ghost"), "b");
});

console.log("\nE7 — a trip's other costs seed at the precision they were stored with");

test("a stored cost of 10.999 seeds at three decimals and reads back exact", () => {
  // Seeded at two decimals it opened dirty and an untouched save wrote 11.
  const seed = moneySeed(10.999);
  assert.equal(seed.value, 10.999);
  assert.ok(seed.digits >= 3, `seeded with ${seed.digits} digits, the cost would round`);
  assert.equal(parseLocalizedNumber(formatNumber(seed.value, seed.digits)), 10.999);
});

test("a whole-cent cost still seeds at the currency's two decimals", () => {
  const seed = moneySeed(10.5);
  assert.equal(seed.digits, 2);
  assert.equal(seed.value, 10.5);
});

test("an untouched trip cost is written back exactly as stored", () => {
  const seed = moneySeed(10.99999);
  assert.equal(storedMoneyValue(10.99999, seed.value, seed.value, seed.value), 10.99999);
  assert.equal(storedMoneyValue(10.999, 11, 10.999, 11), 11);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
