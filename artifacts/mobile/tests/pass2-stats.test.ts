/**
 * Regression tests for the stats/settings pass-2 defects.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-stats.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported.
 */

import assert from "node:assert/strict";

import { deriveChain } from "@/utils/analytics";
import type { FillUp } from "@/types";
import {
  latestTrustedEfficiency,
  number,
  pricedEntryAccessibilityLabel,
  rankedRowsWithLast,
} from "@/components/stats-utils";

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
    id: `p2-${seq++}`,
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

console.log("\nC7 — the dearest station the verdict names is shown, at its real rank");

test("more than five stations: the dearest is appended with its real rank", () => {
  // The verdict compares the cheapest against the dearest by name. With six
  // or more priced stations the dearest was sliced out of the five displayed
  // rows, so the verdict named a station that appears nowhere in the list.
  const ranked = ["A", "B", "C", "D", "E", "F", "G"];
  const rows = rankedRowsWithLast(ranked, 5);
  assert.equal(rows.length, 6, "five shown, plus the dearest the verdict names");
  assert.deepEqual(
    rows.map((r) => r.rank),
    [0, 1, 2, 3, 4, 6],
    "the appended row carries its real rank, not position five",
  );
  assert.equal(rows[5].item, "G", "and it is the dearest station");
});

test("six stations: the sixth row is the dearest at rank five", () => {
  const rows = rankedRowsWithLast(["A", "B", "C", "D", "E", "F"], 5);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[5], { item: "F", rank: 5 });
});

test("five or fewer stations: nothing is appended or duplicated", () => {
  assert.deepEqual(rankedRowsWithLast(["A", "B", "C"], 5), [
    { item: "A", rank: 0 },
    { item: "B", rank: 1 },
    { item: "C", rank: 2 },
  ]);
  assert.equal(rankedRowsWithLast(["A", "B", "C", "D", "E"], 5).length, 5);
  assert.deepEqual(rankedRowsWithLast([], 5), []);
});

console.log("\nC8 — station and grade labels pluralise, format counts, and carry the trend");

test("a single fill-up is announced in the singular", () => {
  // The visible text said "1 fill-up" but the accessibility label hardcoded
  // the plural, so a screen reader announced "across 1 fill-ups".
  const label = pricedEntryAccessibilityLabel({
    name: "Shell",
    priceText: "$3.00",
    unitWord: "gallon",
    count: 1,
  });
  assert.equal(label, `Shell: $3.00 per gallon across ${number(1)} fill-up.`);
});

test("a large count is announced through the locale formatter, not raw", () => {
  const label = pricedEntryAccessibilityLabel({
    name: "Shell",
    priceText: "$3.00",
    unitWord: "gallon",
    count: 1234,
  });
  assert.equal(
    label,
    `Shell: $3.00 per gallon across ${number(1234)} fill-ups.`,
  );
  assert.ok(!label.includes("across 1234"), "the raw digit run must not be announced");
});

test("the visible price trend is part of the label", () => {
  const label = pricedEntryAccessibilityLabel({
    name: "Shell",
    priceText: "$3.00",
    unitWord: "gallon",
    count: 4,
    trendText: "$0.05 pricier than before",
  });
  assert.equal(
    label,
    `Shell: $3.00 per gallon across ${number(4)} fill-ups. $0.05 pricier than before.`,
  );
});

test("cheapest and price range survive in the label, in order", () => {
  const label = pricedEntryAccessibilityLabel({
    name: "Shell",
    priceText: "$3.00",
    unitWord: "gallon",
    count: 3,
    kind: "cheapest",
    priceRangeText: "Price range $2.90 to $3.10",
  });
  assert.equal(
    label,
    `Shell: $3.00 per gallon across ${number(3)} fill-ups. Cheapest. Price range $2.90 to $3.10.`,
  );
});

test("an unpriced entry with one fill-up is singular and says so", () => {
  const label = pricedEntryAccessibilityLabel({
    name: "Regular",
    priceText: null,
    unitWord: "gallon",
    count: 1,
  });
  assert.equal(label, `Regular: no price recorded across ${number(1)} fill-up.`);
});

console.log("\nC12 — a flagged latest reading is not ranked against the average");

test("a suspicious latest measured reading yields no figure for the trend", () => {
  // Six steady 30-mpg tanks, then 300 miles on 40 gallons (7.5 mpg) — far
  // enough from the vehicle's own history to be flagged "history". The trend
  // caption used to rank exactly this reading against the user's average
  // while the same screen told them to check it.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
      f({ odometer: 900, date: "2026-02-15" }),
      f({ odometer: 1200, date: "2026-03-01" }),
      f({ odometer: 1500, date: "2026-03-15" }),
      f({ odometer: 1800, date: "2026-04-01" }),
      f({ odometer: 2100, volume: 40, date: "2026-04-15" }),
    ],
    "imperial",
  );
  assert.equal(
    chain[chain.length - 1].anomalyReason,
    "history",
    "setup: the newest measured reading is the flagged one",
  );
  assert.equal(latestTrustedEfficiency(chain), null);
});

test("a trusting latest reading is the figure the trend ranks", () => {
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
    ],
    "imperial",
  );
  assert.equal(latestTrustedEfficiency(chain), 30);
});

test("an older suspicious reading does not suppress a sound latest one", () => {
  const entries = [
    { efficiency: 150, anomalyReason: "history" as const },
    { efficiency: null, anomalyReason: null },
    { efficiency: 31, anomalyReason: null },
    { efficiency: null, anomalyReason: null },
  ];
  assert.equal(latestTrustedEfficiency(entries), 31);
});

test("the scan passes unmeasured tanks to reach the newest measured reading", () => {
  const entries = [
    { efficiency: 28, anomalyReason: null },
    { efficiency: null, anomalyReason: null },
  ];
  assert.equal(latestTrustedEfficiency(entries), 28);
});

test("a suspicious newest measured reading suppresses the scanned-back figure too", () => {
  const entries = [
    { efficiency: 30, anomalyReason: null },
    { efficiency: 7.5, anomalyReason: "history" as const },
    { efficiency: null, anomalyReason: null },
  ];
  assert.equal(latestTrustedEfficiency(entries), null);
});

test("an odometer reset measuring is correct data, never suppressed", () => {
  const entries = [
    { efficiency: 30, anomalyReason: null },
    { efficiency: 26, anomalyReason: "odometer_reset" as const },
  ];
  assert.equal(latestTrustedEfficiency(entries), 26);
});

test("no measured reading anywhere yields no figure", () => {
  assert.equal(latestTrustedEfficiency([]), null);
  assert.equal(
    latestTrustedEfficiency([{ efficiency: null, anomalyReason: null }]),
    null,
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
