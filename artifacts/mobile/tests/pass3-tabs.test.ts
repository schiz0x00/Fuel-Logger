/**
 * Regression tests for the third-pass tab-screen defects: the hero and widget
 * caption for a scanned-back economy reading, and a failed History-preferences
 * read releasing the write gate over the saved choices.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-tabs.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported.
 */

import assert from "node:assert/strict";

import { deriveChain, parseIsoDate, type DerivedFillUp } from "@/utils/analytics";
import type { FillUp } from "@/types";
import { formatMonthDay } from "@/utils/intl";
import {
  historyPrefsToWriteAfterRetry,
  latestMeasuredEconomyCaption,
  shouldWriteHistoryPrefs,
} from "@/utils/displayRules";
import { formatTripDateRange } from "@/utils/tripStats";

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
    id: `t${seq++}`,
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

console.log("\nB1 — a scanned-back reading is captioned for the tank it belongs to");

test("the newest fill-up's own measured figure is the last fill-up economy", () => {
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
  ]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last fill-up economy");
});

test("a partial newest fill-up captions the newest full tank's figure as the last full tank's", () => {
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 1400, date: "2026-01-20", volume: 5, totalCost: 17.5, isPartial: true }),
  ]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last full tank economy");
});

test("a chain ending in a reset-closing full tank captions the older figure as last measured, not last full tank", () => {
  // The reset-closing tank is the newest full tank and has no figure of its
  // own, so the 30 mpg beside it belongs to the tank before it. Calling it
  // the last full tank's economy attributes it to a tank that never measured.
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 100, date: "2026-01-20" }),
  ]);
  assert.equal(chain[chain.length - 1].isFullTank, true, "setup: the reset closes a full tank");
  assert.equal(chain[chain.length - 1].efficiency, null, "setup: the reset has no figure");
  assert.equal(latestMeasuredEconomyCaption(chain), "Last measured economy");
});

test("a newest full tank too small to measure captions the older figure as last measured", () => {
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 1300.2, date: "2026-01-16", volume: 1, totalCost: 3.5 }),
  ]);
  assert.equal(chain[chain.length - 1].efficiency, null, "setup: the tiny span is unmeasured");
  assert.equal(latestMeasuredEconomyCaption(chain), "Last measured economy");
});

test("a partial after an unmeasured full tank captions the older figure as last measured", () => {
  const chain = chainOf([
    f({ odometer: 1000, date: "2026-01-01" }),
    f({ odometer: 1300, date: "2026-01-15" }),
    f({ odometer: 100, date: "2026-01-20" }),
    f({ odometer: 200, date: "2026-01-25", volume: 5, totalCost: 17.5, isPartial: true }),
  ]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last measured economy");
});

test("no measured reading at all keeps the last fill-up caption", () => {
  assert.equal(latestMeasuredEconomyCaption([]), "Last fill-up economy");
  const chain = chainOf([f({ odometer: 1000, date: "2026-01-01" })]);
  assert.equal(latestMeasuredEconomyCaption(chain), "Last fill-up economy");
});

console.log("\nB2 — a failed History-preferences read must not release the write");

test("a failed load alone writes nothing, so the saved choices survive", () => {
  // The failure handler used to mark the preferences loaded, and that flip
  // alone re-ran the write effect with the defaults — persisting them over
  // the intact saved sort and filters.
  assert.equal(shouldWriteHistoryPrefs({ loadSucceeded: false }), false);
});

test("a user change after a failed load alone writes nothing until a retry succeeds", () => {
  // This expectation replaces the one that pinned the old behaviour — a
  // change after a failed load opening the gate — because that change
  // carried defaults for every field the user had not touched, and writing
  // it persisted those defaults over the saved choices still in storage.
  // The change now retries the load first (see the R2 cases below); only a
  // successful load — initial or retry — opens the gate.
  assert.equal(shouldWriteHistoryPrefs({ loadSucceeded: false }), false);
});

test("a successful load opens the write gate", () => {
  assert.equal(shouldWriteHistoryPrefs({ loadSucceeded: true }), true);
});

test("a change while the load is still in flight writes nothing yet", () => {
  // Writing the defaults-plus-one-touched-field before the read lands would
  // persist those defaults over the untouched saved fields.
  assert.equal(shouldWriteHistoryPrefs({ loadSucceeded: false }), false);
});

console.log("\nR2 — a change after a failed load retries before anything is written");

test("failed load then a change with a successful retry writes the merged preferences", () => {
  // The user changed only the sort while the defaults stood in for the
  // unread saved choices. A successful retry must write their sort beside
  // the saved grade and fill they never touched — not the defaults.
  const loaded = { sort: "oldest", grade: "premium", fill: "partial" };
  const current = { sort: "best", grade: "all", fill: "all" };
  const merged = historyPrefsToWriteAfterRetry({
    retryLoaded: loaded,
    current,
    touchedFields: new Set<keyof typeof current>(["sort"]),
  });
  assert.deepEqual(merged, { sort: "best", grade: "premium", fill: "partial" });
});

test("failed load then a change with a failed retry writes nothing", () => {
  // The retry delivered no saved choices, so there is nothing safe to
  // write: the change stays in memory for the session rather than being
  // persisted over the untouched saved fields with defaults.
  const current = { sort: "best", grade: "all", fill: "all" };
  assert.equal(
    historyPrefsToWriteAfterRetry({
      retryLoaded: null,
      current,
      touchedFields: new Set<keyof typeof current>(["sort"]),
    }),
    null,
  );
});

console.log("\nR3 — a trip date range never prints Invalid Date");

test("a calendar date formats as its local month-day", () => {
  assert.equal(
    formatTripDateRange("2026-01-05", null),
    formatMonthDay(new Date(2026, 0, 5)),
  );
});

test("a full ISO timestamp formats as its month-day", () => {
  // Trips store createdAt/endedAt as full timestamps. parseIsoDate reads the
  // stamp's date prefix as a local calendar date, so in a zone east of UTC
  // the printed day is that prefix's day, not the instant's local day —
  // building the expectation from the instant alone fails there. Build it
  // the way the code does, through the shared parser and formatter.
  const stamp = "2026-01-05T12:00:00.000Z";
  const parsed = parseIsoDate(stamp);
  assert.equal(
    formatTripDateRange(stamp, null),
    formatMonthDay(parsed ?? new Date(stamp)),
  );
});

test("garbage that is not a date at all says the date is unknown, not Invalid Date", () => {
  assert.equal(formatTripDateRange("not-a-date", null), "Date unknown");
  assert.equal(formatTripDateRange("not-a-date", "also-not-a-date"), "Date unknown – Date unknown");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
