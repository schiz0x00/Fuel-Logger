/**
 * Regression tests for the third full audit pass, stats findings.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-stats.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported — the helpers
 * behind the price chart and the stations card live in
 * components/stats-utils so they can be exercised in plain Node.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { computeStats, deriveChain } from "@/utils/analytics";
import type { FillUp } from "@/types";
import {
  plottedPriceAverage,
  plottedPriceValue,
  priceSeriesSelection,
  shownWithOverflow,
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

console.log("\nC1 — a priceless full tank is a gap in the price chart, not a point at zero");

test("a full tank with no price plots as a gap, not at 0", () => {
  // The average excludes this tank (`> 0` guard in computeStats), so plotting
  // its finite 0 put the line on the axis beside an average computed without
  // it, and the tap readout called it "$0.000 per gallon".
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 10, pricePerUnit: 3, totalCost: 30, date: "2026-01-01" }),
      f({ odometer: 10300, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-15" }),
      f({ odometer: 10600, volume: 10, pricePerUnit: 4, totalCost: 40, date: "2026-01-29" }),
    ],
    "imperial",
  );
  const selection = priceSeriesSelection(chain);
  assert.deepEqual(selection.indices, [0, 1, 2], "the priceless full tank is still selected");
  assert.equal(plottedPriceValue(chain[1]), null, "but it stands for no price: a gap");
  assert.equal(plottedPriceValue(chain[0]), 3);
  assert.equal(plottedPriceValue(chain[2]), 4);
});

test("a non-finite or negative price plots as a gap, never as a number", () => {
  assert.equal(plottedPriceValue({ effectivePricePerUnit: Number.NaN }), null);
  assert.equal(plottedPriceValue({ effectivePricePerUnit: Number.POSITIVE_INFINITY }), null);
  assert.equal(plottedPriceValue({ effectivePricePerUnit: -1 }), null);
  assert.equal(plottedPriceValue({ effectivePricePerUnit: 0 }), null);
});

console.log("\nC2 — the price readout averages what is plotted when the range average is null");

test("a range of priced partials still has a plotted average to read out", () => {
  // No full tank in range, so computeStats.avgPricePerUnit is null — but the
  // fallback selection plots the partials' prices, and the readout said
  // "Not enough data yet" over a chart drawing prices under a lifetime line.
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 5, pricePerUnit: 3, totalCost: 15, isPartial: true, date: "2026-01-01" }),
      f({ odometer: 10100, volume: 15, pricePerUnit: 4, totalCost: 60, isPartial: true, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", Date.parse("2026-02-01"));
  assert.equal(stats.avgPricePerUnit, null, "setup: no full tank, so no range average");
  const selection = priceSeriesSelection(chain);
  const entries = selection.indices.map((i) => chain[i]);
  // Volume-weighted: (3*5 + 4*15) / 20 = 3.75, not the arithmetic mean 3.5.
  assert.equal(plottedPriceAverage(entries), 3.75);
});

test("the plotted average leaves priceless tanks out of both sides of the mean", () => {
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 5, pricePerUnit: 3, totalCost: 15, isPartial: true, date: "2026-01-01" }),
      f({ odometer: 10100, volume: 100, pricePerUnit: 0, totalCost: 0, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 10200, volume: 15, pricePerUnit: 4, totalCost: 60, isPartial: true, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(plottedPriceAverage(chain), 3.75, "the 100-unit priceless tank weighs nothing");
});

test("nothing priced plotted means no plotted average", () => {
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-01" }),
      f({ odometer: 10300, volume: 10, pricePerUnit: 0, totalCost: 0, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(plottedPriceAverage(chain), null);
  assert.equal(plottedPriceAverage([]), null);
});

console.log("\nC6 — unpriced stations are capped, with the rest named as a count");

test("only the first few unpriced stations are shown, the rest counted", () => {
  const stations = Array.from({ length: 60 }, (_, i) => `Station ${i}`);
  const { shown, hiddenCount } = shownWithOverflow(stations, 4);
  assert.deepEqual(shown, stations.slice(0, 4));
  assert.equal(hiddenCount, 56);
});

test("at or under the cap nothing is hidden", () => {
  assert.deepEqual(shownWithOverflow(["a", "b"], 4), { shown: ["a", "b"], hiddenCount: 0 });
  assert.deepEqual(shownWithOverflow(["a", "b", "c", "d"], 4), {
    shown: ["a", "b", "c", "d"],
    hiddenCount: 0,
  });
  assert.deepEqual(shownWithOverflow([], 4), { shown: [], hiddenCount: 0 });
});

test("a zero cap hides everything and counts it all", () => {
  assert.deepEqual(shownWithOverflow(["a", "b"], 0), { shown: [], hiddenCount: 2 });
});

console.log("\nR1 — the Average price tile and the price readout are one statistic");

const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

test("the Average price tile is given the same value the price readout uses", () => {
  // With priced partials but no full tank in range, `rangeStats.avgPricePerUnit`
  // is null while the readout falls back to the plotted average — the tile
  // showed "—" over a chart reading out a real average. Both must be handed
  // the one computed `priceAverageValue`.
  const source = readFileSync(join(APP_ROOT, "app/(tabs)/stats.tsx"), "utf8");
  assert.ok(
    source.includes("value={formatUnit(priceAverageValue)}"),
    "the Average price tile must show priceAverageValue, the readout's value",
  );
  assert.ok(
    source.includes("formatUnit(priceAverageValue)} average per"),
    "the price readout must keep reading priceAverageValue",
  );
  assert.ok(
    !source.includes("value={formatUnit(rangeStats.avgPricePerUnit)}"),
    "the tile must not read rangeStats.avgPricePerUnit directly: it is null exactly where the fallback readout has a figure",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
