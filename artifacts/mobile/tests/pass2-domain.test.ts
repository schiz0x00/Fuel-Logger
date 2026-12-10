/**
 * Regression tests for the pass-2 domain defects in the forecast.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-domain.test.ts
 * from artifacts/mobile. Each test names the failure it pins down.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { deriveChain } from "@/utils/analytics";
import type { FillUp } from "@/types";
import { computeForecast, formatDaysUntil } from "@/utils/forecast";
import { formatNumber, setNumberLocale } from "@/utils/localeNumber";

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
    unitSystem: "metric",
    date: "2026-01-01",
    volume: 10,
    pricePerUnit: 1.5,
    totalCost: 15,
    notes: "",
    ...partial,
  };
}

console.log("\nA1 — an impossible fuel level is unknown, not a confident empty tank");

test("a negative remainder reports no fuel level instead of a confident 0%", () => {
  // A mistyped partial odometer (100,600 for 10,600) makes the arithmetic
  // burn far more than the tank holds. Clamping that to 0 told the user the
  // tank was empty; the inputs contradict each other, so the level is
  // unknown.
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 40, totalCost: 60, date: "2026-01-01" }),
      f({ odometer: 10300, volume: 40, totalCost: 60, date: "2026-01-15" }),
      f({ odometer: 10600, volume: 40, totalCost: 60, date: "2026-01-29" }),
      f({ odometer: 100600, volume: 5, totalCost: 7.5, isPartial: true, date: "2026-02-05" }),
    ],
    "metric",
  );
  const forecast = computeForecast(chain, new Date(2026, 1, 10).getTime(), 50);
  assert.equal(forecast.fuelLevel, null);
  assert.equal(forecast.rangeRemaining, null);
});

test("the fuel level still clamps at full when the remainder overshoots", () => {
  // Topping up more than was burned since the last full tank cannot make
  // the tank more than full.
  const chain = deriveChain(
    [
      f({ odometer: 1000, volume: 10, date: "2026-01-01" }),
      f({ odometer: 1300, volume: 10, date: "2026-01-15" }),
      f({ odometer: 1350, volume: 10, isPartial: true, date: "2026-01-20" }),
    ],
    "metric",
  );
  const forecast = computeForecast(chain, new Date(2026, 0, 21).getTime(), 10);
  assert.equal(forecast.fuelLevel, 1);
});

console.log("\nA2 — every number in formatDaysUntil goes through formatNumber");

test("formatDaysUntil uses localized digits in days, weeks and months", () => {
  setNumberLocale("fa-IR");
  try {
    assert.equal(formatDaysUntil(5), `In ${formatNumber(5, 0)} days`);
    assert.equal(formatDaysUntil(7), `In ${formatNumber(7, 0)} days`);
    assert.equal(formatDaysUntil(21), `In ${formatNumber(3, 0)} weeks`);
    assert.equal(formatDaysUntil(1234), `In ${formatNumber(41, 0)} months`);
  } finally {
    setNumberLocale(undefined);
  }
});

console.log("\nA3 — a future-dated last full tank promises no next fill-up");

test("a last full tank dated after today yields no days-until and no date", () => {
  // Clamping the negative elapsed time promised the next fill-up a full
  // interval from today — before the future-dated last tank itself.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-11" }),
      f({ odometer: 1600, date: "2026-01-21" }),
      f({ odometer: 1900, date: "2026-03-12" }),
    ],
    "metric",
  );
  const forecast = computeForecast(chain, new Date(2026, 1, 20, 12).getTime());
  assert.equal(forecast.daysUntilNextFillUp, null);
  assert.equal(forecast.nextFillUpDate, null);
  assert.equal(forecast.distanceRemaining, null);
});

console.log("\nA4 — the usual fill excludes history-flagged tanks");

test("a history-flagged tank's volume stays out of the usual-fill average", () => {
  // Seven steady tanks, the first of them priceless (its volume was still
  // bought), then a mistyped 40-unit tank the anomaly detector flags. The
  // usual fill is the bought, trustworthy volumes only: (20 + 6*10) / 7.
  const chain = deriveChain(
    [
      f({ odometer: 0, volume: 20, pricePerUnit: 0, totalCost: 0, date: "2026-01-01" }),
      f({ odometer: 300, volume: 10, date: "2026-01-15" }),
      f({ odometer: 600, volume: 10, date: "2026-01-29" }),
      f({ odometer: 900, volume: 10, date: "2026-02-12" }),
      f({ odometer: 1200, volume: 10, date: "2026-02-26" }),
      f({ odometer: 1500, volume: 10, date: "2026-03-12" }),
      f({ odometer: 1800, volume: 10, date: "2026-03-26" }),
      f({ odometer: 2100, volume: 40, totalCost: 60, date: "2026-04-09" }),
    ],
    "metric",
  );
  assert.equal(
    chain[chain.length - 1].anomalyReason,
    "history",
    "setup: the mistyped tank is flagged",
  );
  assert.equal(chain[0].effectivePricePerUnit, 0, "setup: the first tank is priceless");
  const forecast = computeForecast(chain, new Date(2026, 3, 15).getTime());
  assert.equal(forecast.avgFillUpVolume, 80 / 7);
  assert.equal(forecast.estimatedVolume, 80 / 7);
});

console.log("\nA5 — confidence counts measured intervals, not records");

test("eight partials around two full tanks do not claim full confidence", () => {
  // One measured interval behind the projection, however many records
  // surround it: the old record count claimed "full history of full tanks"
  // for a single interval.
  const partials = Array.from({ length: 8 }, (_, i) =>
    f({
      odometer: 1100 + i * 20,
      volume: 2,
      totalCost: 3,
      isPartial: true,
      date: `2026-01-${String(2 + i).padStart(2, "0")}`,
    }),
  );
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      ...partials,
      f({ odometer: 1300, date: "2026-01-12" }),
    ],
    "metric",
  );
  const forecast = computeForecast(chain, new Date(2026, 0, 20).getTime());
  assert.equal(forecast.hasEnoughData, true);
  assert.equal(forecast.confidence, 1);
});

test("three measured intervals are a history; two are still early", () => {
  // The same minimum trustedAverageEfficiency demands before it will call
  // anything "usual" (MIN_INTERVALS_FOR_AN_AVERAGE).
  const threeIntervals = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
      f({ odometer: 1900, date: "2026-02-12" }),
    ],
    "metric",
  );
  assert.equal(
    computeForecast(threeIntervals, new Date(2026, 1, 20).getTime()).confidence,
    2,
  );

  const twoIntervals = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
    ],
    "metric",
  );
  assert.equal(
    computeForecast(twoIntervals, new Date(2026, 1, 20).getTime()).confidence,
    1,
  );
});

console.log("\nA7–A10 — storage and export invariants (structural: storage imports react-native)");

const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

function source(relativePath: string): string {
  return readFileSync(join(APP_ROOT, relativePath), "utf8");
}

/**
 * The body of the function or branch starting at `marker`: from the first
 * `{` after the marker to its matching `}`, string contents skipped so a
 * brace inside a literal cannot close it early. Asserting inside the slice
 * is what makes these checks fail when the load-bearing line itself is
 * deleted — a word search over the whole file stays green on the other
 * occurrences of the same word.
 */
function bodySlice(text: string, marker: string): string {
  const at = text.indexOf(marker);
  assert.ok(at !== -1, `source must contain ${marker}`);
  const open = text.indexOf("{", at);
  assert.ok(open !== -1, `${marker} has no body`);
  let depth = 0;
  let state: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] ?? "";
    if (state === "code") {
      if (ch === "/" && next === "/") state = "line";
      else if (ch === "/" && next === "*") state = "block";
      else if (ch === "'") state = "single";
      else if (ch === '"') state = "double";
      else if (ch === "`") state = "template";
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) return text.slice(open, i + 1);
      }
    } else if (state === "line") {
      if (ch === "\n") state = "code";
    } else if (state === "block") {
      if (ch === "*" && next === "/") state = "code";
    } else if (ch === "\\") {
      i++;
    } else if (
      (state === "single" && ch === "'") ||
      (state === "double" && ch === '"') ||
      (state === "template" && ch === "`")
    ) {
      state = "code";
    }
  }
  assert.fail(`${marker} body never closes`);
  throw new Error(`${marker} body never closes`);
}

function removeInvalidatesQueuedWrites(storageSource: string): boolean {
  const body = bodySlice(
    storageSource,
    "export async function removeStorageKey",
  );
  return body.includes("writeGenerations.set(key, generationFor(key) + 1)");
}

function settleHandlersCountDown(storageSource: string): boolean {
  const body = bodySlice(storageSource, "function flush()");
  const settles = body.split("inFlightWrites -= 1").length - 1;
  return (
    settles >= 2 &&
    !body.includes("inFlightWrites = 0") &&
    !body.includes("status.pendingWrites = 0")
  );
}

function warningsPublishTogether(storageSource: string): boolean {
  const body = bodySlice(storageSource, "reportReadWarning");
  return (
    body.includes("[...readWarnings.keys()].sort()") &&
    body.includes('parts.join(" ")') &&
    !body.includes("readWarnings.values()][0]")
  );
}

function webRevokeIsDeferred(exportSource: string): boolean {
  const branch = bodySlice(exportSource, 'if (Platform.OS === "web")');
  return /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 0\)/.test(branch);
}

test("removeStorageKey invalidates writes already handed to the queue", () => {
  // flush() snapshots pending writes into the serial queue; a removal must
  // bump a per-key generation that the queued run checks, or the captured
  // write resurrects the deleted key.
  const body = source("utils/storage.ts");
  assert.ok(
    removeInvalidatesQueuedWrites(body),
    "removeStorageKey bumps the key's write generation inside its own body",
  );
  const mutated = body.replace(
    "  writeGenerations.set(key, generationFor(key) + 1);\n",
    "",
  );
  assert.ok(
    !removeInvalidatesQueuedWrites(mutated),
    "deleting the generation bump must fail this check",
  );
});

test("pendingWrites counts down as each flushed write settles, not at hand-off", () => {
  // Zeroing the count when flush() hands writes to the queue told Settings
  // "All changes saved" while the writes were still in flight.
  const body = source("utils/storage.ts");
  assert.ok(
    settleHandlersCountDown(body),
    "both settle handlers decrement the in-flight count inside flush()",
  );
  const mutated = body.slice();
  const zeroed = mutated
    .split("inFlightWrites -= 1")
    .join("inFlightWrites = 0");
  assert.ok(
    !settleHandlersCountDown(zeroed),
    "zeroing the count at hand-off must fail this check",
  );
});

test("both stores' read warnings are published together, in key order", () => {
  // Publishing only the first warning hid the other store's loss behind
  // whichever load happened to report first.
  const body = source("utils/storage.ts");
  assert.ok(
    warningsPublishTogether(body),
    "reportReadWarning joins every key's warning, sorted by key",
  );
  const mutated = body.replace(
    'const next = parts.length === 0 ? null : parts.join(" ");',
    "const next = readWarnings.get(keys[0]) ?? null;",
  );
  assert.ok(
    !warningsPublishTogether(mutated),
    "publishing only the first warning must fail this check",
  );
});

test("the web export defers revoking the blob URL past the click", () => {
  // Revoking in the same task as click() can cancel the download in some
  // browsers, with no error shown.
  const body = source("utils/exportCsv.ts");
  assert.ok(
    webRevokeIsDeferred(body),
    "the revoke runs inside a setTimeout in the web branch of writeAndShare",
  );
  const mutated = body.replace(
    "setTimeout(() => URL.revokeObjectURL(url), 0);",
    "URL.revokeObjectURL(url);",
  );
  assert.ok(
    !webRevokeIsDeferred(mutated),
    "an immediate revoke must fail this check",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
