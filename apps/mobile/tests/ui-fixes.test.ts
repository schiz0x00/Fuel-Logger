/**
 * Regression tests for the UI-layer defects: numbers and readings presented
 * as something they are not.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/ui-fixes.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported — the helpers
 * behind the screen copy live in utils/displayRules and
 * components/stats-utils so they can be exercised in plain Node.
 */

import assert from "node:assert/strict";

import {
  deriveChain,
  bucketByMonth,
  type DerivedFillUp,
} from "@/utils/analytics";
import type { FillUp } from "@/types";
import { computeForecast } from "@/utils/forecast";
import {
  costBarWindow,
  priceSeriesSelection,
  sliceRange,
} from "@/components/stats-utils";
import {
  bestEconomyCaption,
  budgetSeedDigits,
  chartDomain,
  currentMonthKey,
  forecastTone,
  isFutureCalendarDate,
  isOdometerResetReading,
  isSuspiciousReading,
  isSameLocalDay,
  latestOdometer,
} from "@/utils/displayRules";
import { formatNumber, parseLocalizedNumber } from "@/utils/localeNumber";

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
    id: `u${seq++}`,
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

function chainOf(
  specs: { odometer: number; date: string; totalCost?: number; isPartial?: boolean }[],
): DerivedFillUp[] {
  return deriveChain(
    specs.map((s) =>
      f({
        odometer: s.odometer,
        date: s.date,
        totalCost: s.totalCost ?? 35,
        isPartial: s.isPartial,
      }),
    ),
    "imperial",
  );
}

function bucketSum(chain: DerivedFillUp[], key: "all" | "30d" | "1y", now: number): number {
  const window = costBarWindow(chain, key, now);
  return bucketByMonth(chain, window.count, window.anchor)
    .filter((b) => b.count > 0)
    .reduce((sum, b) => sum + b.cost, 0);
}

function totalCost(chain: DerivedFillUp[]): number {
  return chain.reduce((sum, d) => sum + d.fillUp.totalCost, 0);
}

console.log("\nD1 — the current odometer is the latest reading, not the largest");

test("after an odometer reset the current odometer is the reset reading", () => {
  // Latest reading 800 after an older 99,800. Taking the maximum reported a
  // service ~99,000 overdue and stored the old reading as lastServiceOdometer.
  const chain = chainOf([
    { odometer: 99800, date: "2026-01-01" },
    { odometer: 800, date: "2026-02-01" },
  ]);
  assert.equal(latestOdometer(chain), 800);
  assert.equal(latestOdometer([]), null);
});

console.log("\nD2 — a reset is never presented as a suspicious reading");

test("only a history anomaly is suspicious; a reset is explained, not flagged", () => {
  const reset = chainOf([
    { odometer: 50000, date: "2026-01-01" },
    { odometer: 100, date: "2026-01-15" },
  ]);
  assert.equal(reset[1].anomalyReason, "odometer_reset");
  assert.equal(isSuspiciousReading(reset[1]), false, "a reset must not read as a wrong reading");
  assert.equal(isOdometerResetReading(reset[1]), true);

  // Six ordinary 30 mpg tanks, then one implying 300 mpg: a dropped digit.
  const specs: { odometer: number; date: string }[] = [];
  for (let i = 0; i < 6; i++) {
    specs.push({ odometer: i * 300, date: `2026-0${i + 1}-01` });
  }
  specs.push({ odometer: 1800 + 3000, date: "2026-08-01" });
  const history = chainOf(specs);
  const suspect = history[history.length - 1];
  assert.equal(suspect.anomalyReason, "history");
  assert.equal(isSuspiciousReading(suspect), true, "a genuine anomaly stays flagged");
  assert.equal(isOdometerResetReading(suspect), false);

  assert.equal(
    isSuspiciousReading({ isAnomaly: false, anomalyReason: null }),
    false,
    "an ordinary reading is not suspicious",
  );
});

console.log("\nD3 — an unknown next fill-up date is not drawn in the good tone");

test("two partials give no due date, and no due date is neutral, not good", () => {
  const chain = chainOf([
    { odometer: 1000, date: "2026-01-01", isPartial: true },
    { odometer: 1300, date: "2026-01-15", isPartial: true },
  ]);
  const forecast = computeForecast(chain, Date.parse("2026-01-20"));
  assert.equal(forecast.hasEnoughData, true);
  assert.equal(forecast.daysUntilNextFillUp, null, "a partial does not end a tank");
  assert.equal(forecastTone(forecast.daysUntilNextFillUp), "neutral");
  assert.equal(forecastTone(1), "bad");
  assert.equal(forecastTone(3), "warning");
  assert.equal(forecastTone(14), "good");
});

console.log("\nD5 — the budget month is a dependency, so it cannot go stale");

test("the month key rolls over at the boundary and is stable within a month", () => {
  const endOfDec = new Date(2026, 11, 31, 23, 59).getTime();
  const startOfJan = new Date(2027, 0, 1, 0, 1).getTime();
  assert.notEqual(currentMonthKey(endOfDec), currentMonthKey(startOfJan));
  assert.equal(
    currentMonthKey(new Date(2026, 11, 1).getTime()),
    currentMonthKey(endOfDec),
    "one key for the whole month",
  );
});

console.log("\nD6 — the best-economy caption must not contradict its value");

test("one measured tank shows a real value with a singular caption", () => {
  const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
  assert.equal(
    bestEconomyCaption(30, 1),
    `best economy across ${whole.format(1)} measured tank`,
  );
  assert.equal(
    bestEconomyCaption(30, 3),
    `best economy across ${whole.format(3)} measured tanks`,
  );
  assert.match(bestEconomyCaption(null, 0), /two full tanks needed/);
});

console.log("\nD7 — a future-dated latest fill-up is named as future, not unknown");

test("a calendar date after today is in the future; today and the past are not", () => {
  assert.equal(isFutureCalendarDate("2027-01-05", "2026-12-09"), true);
  assert.equal(isFutureCalendarDate("2026-12-09", "2026-12-09"), false);
  assert.equal(isFutureCalendarDate("2026-12-08", "2026-12-09"), false);
  assert.equal(isFutureCalendarDate("not-a-date", "2026-12-09"), false);
});

console.log("\nD9 — every in-range record lands in a cost bar");

test("an old-only history anchored at now still bars every record", () => {
  // Mar–May 2024, opened in Dec 2026 with "All time": a window built
  // backwards from now held Oct–Dec 2026 and no bars at all.
  const chain = chainOf([
    { odometer: 1000, date: "2024-03-10", totalCost: 30 },
    { odometer: 1300, date: "2024-04-10", totalCost: 40 },
    { odometer: 1600, date: "2024-05-10", totalCost: 50 },
  ]);
  const now = new Date(2026, 11, 9).getTime();
  assert.equal(bucketSum(chain, "all", now), totalCost(chain));
});

test("a future-dated record lands in a bar for all-time and bounded ranges", () => {
  const now = new Date(2026, 11, 9).getTime();
  const chain = chainOf([
    { odometer: 1000, date: "2026-11-20", totalCost: 30 },
    { odometer: 1300, date: "2026-12-01", totalCost: 40 },
    { odometer: 1600, date: "2027-01-10", totalCost: 50 },
  ]);
  assert.equal(bucketSum(chain, "all", now), totalCost(chain), "'all' includes the future record");
  assert.equal(bucketSum(chain, "30d", now), totalCost(chain), "'30d' includes it too");
});

test("a normal history bars its full spend", () => {
  const now = new Date(2026, 11, 9).getTime();
  const chain = chainOf([
    { odometer: 1000, date: "2026-02-10", totalCost: 30 },
    { odometer: 1300, date: "2026-06-10", totalCost: 40 },
    { odometer: 1600, date: "2026-11-10", totalCost: 50 },
  ]);
  assert.equal(bucketSum(chain, "1y", now), totalCost(chain));
  assert.equal(bucketSum(chain, "all", now), totalCost(chain));
});

console.log("\nD11 — the reference line is folded into the chart domain");

test("a reference outside the points extends the domain instead of vanishing", () => {
  assert.deepEqual(chartDomain([20, 30], 10), { min: 10, max: 30 });
  assert.deepEqual(chartDomain([20, 30], 40), { min: 20, max: 40 });
  assert.deepEqual(chartDomain([20, 30], 25), { min: 20, max: 30 });
  assert.deepEqual(chartDomain([20, 30], null), { min: 20, max: 30 });
  assert.equal(chartDomain([], null), null);
});

console.log("\nD14 — the budget seed keeps the precision the stored value has");

test("more than two decimals survive the seed; zero-decimal currencies stay whole", () => {
  assert.equal(budgetSeedDigits(12.3456, 2), 4);
  assert.equal(budgetSeedDigits(12.345, 2), 3);
  assert.equal(budgetSeedDigits(12.5, 2), 2);
  assert.equal(budgetSeedDigits(5000, 0), 0);
  assert.equal(budgetSeedDigits(5000.5, 0), 1);

  // The seeded text reads back as the stored value, so a blur cannot store a
  // rounded-over budget the user never typed.
  for (const [value, digits] of [
    [12.3456, 2],
    [5000, 0],
  ] as const) {
    const seeded = formatNumber(value, budgetSeedDigits(value, digits));
    assert.equal(parseLocalizedNumber(seeded), value, `${value} seeded as "${seeded}"`);
  }
});

console.log("\nX5 — refreshing the stats clock within the same local day changes nothing");

test("the same local day compares equal all day; the next local day does not", () => {
  const startOfDay = new Date(2026, 11, 9, 0, 1).getTime();
  const endOfDay = new Date(2026, 11, 9, 23, 59).getTime();
  const nextDay = new Date(2026, 11, 10, 0, 1).getTime();
  const prevDay = new Date(2026, 11, 8, 23, 59).getTime();
  assert.equal(isSameLocalDay(startOfDay, endOfDay), true, "00:01 and 23:59 are the same day");
  assert.equal(isSameLocalDay(endOfDay, nextDay), false, "the next local day is a new day");
  assert.equal(isSameLocalDay(endOfDay, prevDay), false, "the previous local day is not today");
});

console.log("\nP1 — the price chart plots the same population as the average-price statistic");

test("the price series takes full tanks only when the range holds any, and indices map back to the chain", () => {
  // computeStats.avgPricePerUnit averages full tanks only, so plotting
  // partials against that average drew a line persistently off its own
  // dashed reference. The selection hands back chain indices — not copies —
  // so a plotted point still maps to the record it came from.
  const chain = chainOf([
    { odometer: 0, date: "2026-01-01" },
    { odometer: 100, date: "2026-01-08", isPartial: true },
    { odometer: 300, date: "2026-01-15" },
    { odometer: 400, date: "2026-01-20", isPartial: true },
    { odometer: 600, date: "2026-02-01" },
  ]);
  const selection = priceSeriesSelection(chain);
  assert.deepEqual(selection.indices, [0, 2, 4], "full tanks only");
  assert.equal(selection.omittedPartials, 2, "both partials are reported as left out");
  assert.ok(
    selection.indices.every((i) => chain[i].isFullTank),
    "every selected index maps back to a full tank in the chain",
  );
  assert.equal(
    chain[selection.indices[1]].fillUp.date,
    "2026-01-15",
    "the second plotted point is the second full tank, not the partial beside it",
  );
});

test("the price series falls back to every fill-up when the range holds no full tank", () => {
  // A range of nothing but top-ups: the statistic has no full tank to average,
  // and the chart would draw nothing at all rather than show the prices paid.
  // The same fallback summariseStations uses per station applies here.
  const chain = chainOf([
    { odometer: 1000, date: "2026-01-01", isPartial: true },
    { odometer: 1100, date: "2026-01-08", isPartial: true },
  ]);
  const selection = priceSeriesSelection(chain);
  assert.deepEqual(selection.indices, [0, 1], "every fill-up, partials included");
  assert.equal(selection.omittedPartials, 0, "nothing was left out");
  assert.deepEqual(priceSeriesSelection([]).indices, [], "an empty range selects nothing");
  assert.equal(priceSeriesSelection([]).omittedPartials, 0);
});

console.log("\nP2 — a range reports the tanks completed in it, first tank included");

test("a tank filled inside the range keeps its reading; a tank filled before the range contributes nothing", () => {
  // A tank's economy belongs to the day it was filled. The Jan 1 tank is
  // outside a 30-day range ending Feb 15, so it contributes no record — but
  // the Jan 20 tank inside the range keeps the reading measured from it,
  // rather than showing a gap for an interval that mostly happened in range.
  const chain = chainOf([
    { odometer: 1000, date: "2026-01-01" },
    { odometer: 1300, date: "2026-01-20" },
    { odometer: 1600, date: "2026-02-10" },
  ]);
  const now = new Date(2026, 1, 15).getTime();
  const sliced = sliceRange(chain, "30d", now);
  assert.deepEqual(
    sliced.map((d) => d.fillUp.date),
    ["2026-01-20", "2026-02-10"],
    "only tanks filled inside the range are in it",
  );
  assert.equal(
    sliced[0].efficiency,
    30,
    "the first tank in the range keeps its economy figure, measured from the full tank before the range",
  );
  assert.equal(
    sliced.reduce((sum, d) => sum + d.fillUp.totalCost, 0),
    70,
    "spend stays exact to the range: the pre-range tank's cost is not in it",
  );

  const beforeOnly = sliceRange(chainOf([{ odometer: 1000, date: "2025-12-01" }]), "30d", now);
  assert.equal(beforeOnly.length, 0, "a tank filled before the range contributes nothing");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
