/**
 * Regression tests for the follow-up defects in the price displays.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-follow.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported.
 */

import assert from "node:assert/strict";

import { deriveChain, summariseGrades, summariseStations } from "@/utils/analytics";
import { partitionPricedEntries } from "@/utils/pricedEntries";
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
    id: `pf${seq++}`,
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

console.log("\nF1 — a station or grade with no priced fill-up has no price to rank");

test("a station whose fill-ups all lack a price is unpriced, not the cheapest at zero", () => {
  const chain = deriveChain(
    [
      f({ odometer: 10000, station: "Priced Station", pricePerUnit: 3.5, totalCost: 35, date: "2026-01-01" }),
      f({ odometer: 10300, station: "Priced Station", pricePerUnit: 3.5, totalCost: 35, date: "2026-01-15" }),
      f({ odometer: 10600, station: "Mystery Station", pricePerUnit: 0, totalCost: 0, date: "2026-02-01" }),
    ],
    "imperial",
  );
  const stations = summariseStations(chain);
  const mystery = stations.find((s) => s.station === "Mystery Station");
  assert.ok(mystery !== undefined, "the station is still listed");
  assert.equal(mystery.avgPricePerUnit, 0, "summariseStations reports no price as 0");
  const { priced, unpriced } = partitionPricedEntries(stations);
  assert.deepEqual(
    unpriced.map((s) => s.station),
    ["Mystery Station"],
    "the priceless station is partitioned out of the price figures",
  );
  const ranked = [...priced].sort((a, b) => a.avgPricePerUnit - b.avgPricePerUnit);
  assert.equal(ranked[0].station, "Priced Station", "and cannot be crowned cheapest");
});

test("a grade whose fill-ups all lack a price is unpriced, not the cheapest at zero", () => {
  const chain = deriveChain(
    [
      f({ odometer: 10000, fuelGrade: "regular", pricePerUnit: 3.5, totalCost: 35, date: "2026-01-01" }),
      f({ odometer: 10300, fuelGrade: "premium", pricePerUnit: 0, totalCost: 0, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const grades = summariseGrades(chain);
  const premium = grades.find((g) => g.grade === "premium");
  assert.ok(premium !== undefined, "the grade is still listed");
  assert.equal(premium.avgPricePerUnit, 0, "summariseGrades reports no price as 0");
  const { priced, unpriced } = partitionPricedEntries(grades);
  assert.deepEqual(
    unpriced.map((g) => g.grade),
    ["premium"],
    "the priceless grade is partitioned out of the price figures",
  );
  assert.deepEqual(
    priced.map((g) => g.grade),
    ["regular"],
    "the priced grade is the only one left to rank",
  );
});

test("partitioning keeps the entries' relative order inside each side", () => {
  const { priced, unpriced } = partitionPricedEntries([
    { name: "a", avgPricePerUnit: 0 },
    { name: "b", avgPricePerUnit: 3 },
    { name: "c", avgPricePerUnit: 0 },
    { name: "d", avgPricePerUnit: 4 },
  ]);
  assert.deepEqual(priced.map((e) => e.name), ["b", "d"]);
  assert.deepEqual(unpriced.map((e) => e.name), ["a", "c"]);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
