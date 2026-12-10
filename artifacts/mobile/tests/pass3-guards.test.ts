/**
 * Regression tests for the third full audit's test-guard findings: guards
 * that passed while the thing they guarded was gone.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-guards.test.ts
 * from artifacts/mobile. Each test names the failure it pins down.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { deriveChain } from "@/utils/analytics";
import { buildCsv } from "@/utils/csv";
import { parseBackup } from "@/utils/dataValidation";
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

const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
/** The repo root: this file sits in artifacts/mobile/tests. */
const REPO_ROOT = resolve(APP_ROOT, "../..");

function source(relativePath: string, root: string = APP_ROOT): string {
  return readFileSync(join(root, relativePath), "utf8");
}

let seq = 0;
function f(partial: Partial<FillUp> & { odometer: number }): FillUp {
  return {
    id: `g${seq++}`,
    vehicleId: "v1",
    unitSystem: "metric",
    date: "2026-01-01",
    volume: 40,
    pricePerUnit: 1.5,
    totalCost: 60,
    notes: "",
    ...partial,
  };
}

console.log("\nMock data — euro prices must say EUR, not be read as dollars");

test("the mock-data generator emits the currency its prices are modelled in", () => {
  // The price model is €/L, but the emitted settings carried no currency,
  // so a fresh import defaulted to USD and every price displayed as dollars.
  const generator = source("scripts/src/generate-mock-data.ts", REPO_ROOT);
  const settingsAt = generator.indexOf("settings: {");
  assert.ok(settingsAt >= 0, "the generator's emitted settings object is not found");
  const settingsSlice = generator.slice(settingsAt, settingsAt + 800);
  assert.ok(
    /currency:\s*"EUR"/.test(settingsSlice),
    'the emitted settings must carry currency: "EUR" beside unitSystem: "metric"',
  );
});

test("a backup carrying EUR validates back as EUR through parseBackup", () => {
  // The same shape the generator emits now: euro prices must not become
  // dollars on the way through backup validation.
  const parsed = parseBackup(
    JSON.stringify({
      version: 1,
      exportedAt: "2026-07-19T00:00:00.000Z",
      fillUps: [
        {
          id: "fu1",
          vehicleId: "v1_golf",
          unitSystem: "metric",
          date: "2026-01-01",
          odometer: 10000,
          volume: 40,
          pricePerUnit: 1.68,
          totalCost: 67.2,
        },
      ],
      settings: {
        unitSystem: "metric",
        currency: "EUR",
        vehicles: [{ id: "v1_golf", name: "Golf Daily" }],
        activeVehicleId: "v1_golf",
      },
    }),
  );
  assert.ok(parsed !== null, "the backup must parse");
  assert.equal(parsed.settings.currency, "EUR");
  assert.equal(parsed.fillUps.length, 1);
});

console.log("\nCSV export — fixed decimals are the stated precision, not exactness");

test("a volume stored with four decimals exports at the column's precision (3dp)", () => {
  // The CSV writes fixed decimals per column (volume 3dp), so a stored
  // 45.1234 comes back as 45.123: the CSV round-trips at the precision it
  // prints, and the JSON backup is the exact path. Pinning the rounding
  // keeps a future "exact CSV" claim honest about what the file holds.
  const originals = [
    f({ odometer: 10000, volume: 45.1234, pricePerUnit: 1.5, totalCost: 67.6851, date: "2026-01-01" }),
    f({ odometer: 10400, volume: 40, pricePerUnit: 1.5, totalCost: 60, date: "2026-01-15" }),
  ];
  const csv = buildCsv(deriveChain(originals, "metric"), "metric", "EUR");
  const bodyLine = csv.split("\r\n")[1];
  assert.ok(bodyLine, "the export has a data row");
  assert.ok(
    bodyLine.includes("45.123"),
    `the volume is printed at 3dp, got row: ${bodyLine}`,
  );
  assert.ok(
    !bodyLine.includes("45.1234"),
    "the fourth decimal is not in the file — the CSV is not the exact path",
  );
});

console.log("\nLegal text — the app opens no third-party websites");

test("Terms section 6 does not present the in-app documents as third-party websites", () => {
  // The Privacy Policy and Terms are screens inside the app, and the app's
  // only outbound link opens the device's own settings. Saying the app may
  // open third-party websites, with those screens as the example, states a
  // behaviour the app does not have.
  const legal = source("legal/content.ts");
  assert.ok(
    !legal.includes("may link to or open third-party websites"),
    "section 6 must not claim third-party websites the app never opens",
  );
  assert.ok(
    !/such as the privacy policy and these terms/.test(legal),
    "the in-app Privacy Policy and Terms are not third-party websites",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
