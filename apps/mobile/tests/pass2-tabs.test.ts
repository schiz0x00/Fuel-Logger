/**
 * Regression tests for the second-pass tab-screen and component defects:
 * counts spoken differently from how they are shown, and saved History
 * preferences landing over a choice the user already made.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-tabs.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported — the screens'
 * copy helpers live in utils/displayRules so they can be exercised here.
 */

import assert from "node:assert/strict";

import {
  fillUpsShownLabel,
  loadedPreferencesToApply,
  pluralizedCount,
} from "@/utils/displayRules";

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

console.log("\nB3 — counts in visible and spoken text are formatted, and agree in number");

test("a single fill-up keeps the singular: 'over 1 fill-up', never 'over 1 fill-ups'", () => {
  // The dashboard's Spent caption printed the raw count with a fixed plural,
  // so one fill-up read "over 1 fill-ups" beside every other figure that
  // was correctly formatted.
  const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
  assert.equal(
    pluralizedCount(1, "fill-up", "fill-ups"),
    `${whole.format(1)} fill-up`,
  );
  assert.equal(
    pluralizedCount(2, "fill-up", "fill-ups"),
    `${whole.format(2)} fill-ups`,
  );
  assert.equal(
    pluralizedCount(0, "fill-up", "fill-ups"),
    `${whole.format(0)} fill-ups`,
  );
});

test("a large count is grouped by the locale formatter, not printed raw", () => {
  // Five thousand fill-ups showed as "5,000" in the toolbar's visible text
  // while the same screen's screen-reader label read the raw "5000". The
  // helper formats with the same whole-number Intl formatter the visible
  // text uses, so the two cannot disagree.
  const grouped = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 0,
  }).format(5000);
  assert.equal(
    pluralizedCount(5000, "fill-up", "fill-ups"),
    `${grouped} fill-ups`,
  );
});

test("the History shown-count agrees with the visible toolbar count, grammar included", () => {
  // "5000 of 5000 fill-ups shown" was the spoken version of text that
  // displayed with grouping; and at one fill-up the spoken noun was plural
  // while the visible text was singular.
  const grouped = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 0,
  }).format(5000);
  assert.equal(fillUpsShownLabel(5000, 5000), `${grouped} of ${grouped} fill-ups shown`);
  const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
  assert.equal(
    fillUpsShownLabel(1, 1),
    `${whole.format(1)} of ${whole.format(1)} fill-up shown`,
  );
  assert.equal(
    fillUpsShownLabel(1, 5000),
    `${whole.format(1)} of ${grouped} fill-ups shown`,
  );
});

console.log("\nB5 — loaded History preferences must not overwrite a choice already made");

test("preferences the user touched before the load landed are kept, not overwritten", () => {
  // On a cold open the list renders under the defaults while the saved
  // preferences are still being read. A sort/filter tap in that window was
  // silently replaced when the read landed, so the tap appeared to do
  // nothing. The loaded value is applied only when untouched.
  //
  // Per field now, not all-or-nothing: discarding the whole load because one
  // field was touched left the defaults standing for the fields the user
  // never changed, and the write that follows the load persisted those
  // defaults over the saved values.
  const loaded = { sort: "oldest", grade: "premium", fill: "full" };
  const current = { sort: "newest", grade: "diesel", fill: "all" };
  assert.deepEqual(
    loadedPreferencesToApply(loaded, current, new Set(["grade"])),
    { sort: "oldest", grade: "diesel", fill: "full" },
    "the touched grade stays; the untouched sort and fill take the saved values",
  );
});

test("loaded preferences apply in full when the user touched nothing", () => {
  const loaded = { sort: "oldest", grade: "premium", fill: "full" };
  const current = { sort: "newest", grade: "all", fill: "all" };
  assert.deepEqual(
    loadedPreferencesToApply(loaded, current, new Set()),
    loaded,
    "an untouched screen opens on the saved preferences exactly as before",
  );
});

test("loaded preferences change nothing when the user touched every field", () => {
  const loaded = { sort: "oldest", grade: "premium", fill: "full" };
  const current = { sort: "best", grade: "diesel", fill: "partial" };
  assert.deepEqual(
    loadedPreferencesToApply(
      loaded,
      current,
      new Set(["sort", "grade", "fill"] as const),
    ),
    current,
    "every early choice wins over the late-arriving saved preferences",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
