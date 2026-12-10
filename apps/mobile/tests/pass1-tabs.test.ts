/**
 * Regression tests for the tab-screen defects: trip cost composition,
 * delete-confirmation economy consequences, hero/widget captions, and
 * History sort order.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-tabs.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported.
 */

import assert from "node:assert/strict";

import { deriveChain, type DerivedFillUp } from "@/utils/analytics";
import type { FillUp } from "@/types";
import {
  byBestEconomy,
  byNewestFirst,
  byOldestFirst,
  byWorstEconomy,
  latestMeasuredEconomyCaption,
  otherEconomyChangesOnDelete,
} from "@/utils/displayRules";
import { tripCostBreakdown } from "@/utils/tripStats";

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

function chainOf(specs: FillUp[]): DerivedFillUp[] {
  return deriveChain(specs, "imperial");
}

console.log("\nC1 — a trip's typed cost is besides its fuel, and the total is both");

test("fuel only: the total is the fuel assigned to the trip", () => {
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: 80, fillUpCount: 2, otherCost: null }),
    { fuel: 80, other: null, total: 80 },
  );
});

test("other only: the total is the typed cost when no fuel is assigned", () => {
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: null, fillUpCount: 0, otherCost: 20 }),
    { fuel: null, other: 20, total: 20 },
  );
});

test("both: the total is fuel plus the typed cost, not the typed cost alone", () => {
  // $80 of fuel assigned and $20 of tolls typed in used to show "spent $20"
  // beside "$80 of $20 is fuel".
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: 80, fillUpCount: 2, otherCost: 20 }),
    { fuel: 80, other: 20, total: 100 },
  );
});

test("neither: nothing known is a null total, not zero", () => {
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: null, fillUpCount: 0, otherCost: null }),
    { fuel: null, other: null, total: null },
  );
});

test("a known $0 fuel total with fill-ups stays known", () => {
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: 0, fillUpCount: 1, otherCost: null }),
    { fuel: 0, other: null, total: 0 },
  );
});

test("$0 typed cost is a known other of zero and does not swallow the fuel", () => {
  assert.deepEqual(
    tripCostBreakdown({ fuelCost: 80, fillUpCount: 1, otherCost: 0 }),
    { fuel: 80, other: 0, total: 80 },
  );
});

console.log("\nC3 — deleting a fill-up changes only the other figures it truly changes");

test("a mid-chain partial changes exactly the next full tank's figure", () => {
  const partial = f({ odometer: 1100, date: "2026-01-08", volume: 5, isPartial: true });
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    partial,
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 1600, date: "2026-01-29" }),
  ]);
  assert.equal(otherEconomyChangesOnDelete(chain, partial.id, "imperial"), 1);
});

test("a trailing partial changes no other figure — its fuel is charged to nothing yet", () => {
  const partial = f({ odometer: 1400, date: "2026-01-20", volume: 5, isPartial: true });
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    partial,
  ]);
  assert.equal(otherEconomyChangesOnDelete(chain, partial.id, "imperial"), 0);
});

test("a partial before the first full tank changes no figure — its fuel is discarded", () => {
  const partial = f({ odometer: 900, date: "2025-12-20", volume: 5, isPartial: true });
  const chain = chainOf([
    partial,
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
  ]);
  assert.equal(otherEconomyChangesOnDelete(chain, partial.id, "imperial"), 0);
});

test("the first full tank changes its measured successor, which loses its figure", () => {
  const first = f({ odometer: 1000, date: "2026-01-01" });
  const chain = chainOf([
    first,
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 1600, date: "2026-01-29" }),
  ]);
  assert.equal(otherEconomyChangesOnDelete(chain, first.id, "imperial"), 1);
});

test("an only full tank changes nothing else", () => {
  const only = f({ odometer: 1000, date: "2026-01-01" });
  const chain = chainOf([only]);
  assert.equal(otherEconomyChangesOnDelete(chain, only.id, "imperial"), 0);
});

test("a middle full tank changes only the next tank, which absorbs its distance and fuel", () => {
  const middle = f({ odometer: 1300, date: "2026-01-15" });
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    middle,
    // A 60 mpg tank next, so absorbing the deleted tank's leg visibly moves it.
    f({ odometer: 1900, date: "2026-01-29" }),
    f({ odometer: 2200, date: "2026-02-12" }),
  ]);
  assert.equal(otherEconomyChangesOnDelete(chain, middle.id, "imperial"), 1);
});

console.log("\nC4 — the newest measured reading may belong to an older fill-up");

test("a chain ending in its measured full tank captions the figure as the last fill-up's", () => {
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
  ]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last fill-up economy");
});

test("a chain ending in a partial does not caption the measured figure as the last fill-up's own", () => {
  // The newest measured reading belongs to the full tank before the
  // partial, so the caption names that tank — captioning it as the last
  // fill-up's own figure attributes it beside the partial's date to a
  // fill-up it does not belong to.
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 1400, date: "2026-01-20", volume: 5, isPartial: true }),
  ]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last full tank economy");
  assert.notEqual(
    latestMeasuredEconomyCaption(chain),
    "Last fill-up economy",
    "the scanned-back figure must not be captioned as the partial's own",
  );
});

test("an empty chain, and a chain with no measured reading, keep the last fill-up caption", () => {
  // With no measured reading there is no figure to attribute, and the
  // caption stays the last fill-up's (the hero shows no value beside it).
  assert.equal(latestMeasuredEconomyCaption([]), "Last fill-up economy");
  const chain = chainOf([f({ odometer: 1000, date: "2026-01-01" })]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last fill-up economy");
});

console.log("\nC5 — newest first puts the later same-day fill-up above the earlier one");

test("same-day ties break by odometer in the sort's own direction", () => {
  const morning = { id: "morning", timestamp: 1000, odometer: 1000, efficiencyMpg: null };
  const evening = { id: "evening", timestamp: 1000, odometer: 1300, efficiencyMpg: null };
  assert.deepEqual(
    [morning, evening].sort(byNewestFirst).map((r) => r.id),
    ["evening", "morning"],
    "newest first: the evening full tank above the morning partial",
  );
  assert.deepEqual(
    [evening, morning].sort(byOldestFirst).map((r) => r.id),
    ["morning", "evening"],
    "oldest first: ascending odometer on the same day",
  );
  const later = { id: "later", timestamp: 2000, odometer: 1600, efficiencyMpg: null };
  assert.deepEqual(
    [morning, later].sort(byNewestFirst).map((r) => r.id),
    ["later", "morning"],
    "the date still decides before the tie-break",
  );
});

console.log("\nC6 — rows with no reading sort last, ahead of no real efficiency at all");

test("a real efficiency above the old sentinel still sorts before a missing reading", () => {
  const missing = { id: "missing", timestamp: 4000, odometer: 4000, efficiencyMpg: null };
  const huge = { id: "huge", timestamp: 3000, odometer: 3000, efficiencyMpg: 2e9 };
  const mid = { id: "mid", timestamp: 2000, odometer: 2000, efficiencyMpg: 30 };
  const low = { id: "low", timestamp: 1000, odometer: 1000, efficiencyMpg: 20 };
  assert.deepEqual(
    [missing, huge, mid, low].sort(byBestEconomy).map((r) => r.id),
    ["huge", "mid", "low", "missing"],
    "best: descending, and the row with no reading last",
  );
  assert.deepEqual(
    [missing, huge, mid, low].sort(byWorstEconomy).map((r) => r.id),
    ["low", "mid", "huge", "missing"],
    "worst: ascending, and the row with no reading still last",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
