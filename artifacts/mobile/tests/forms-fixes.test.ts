/**
 * Regression tests for form validation defects.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/forms-fixes.test.ts
 * from artifacts/mobile.
 */

import assert from "node:assert/strict";

import {
  intervalMonthsError,
  maintenanceDateError,
  soleGradeForStation,
  tankSizeInputInvalid,
} from "@/utils/formRules";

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

console.log("\nC3 — a station chip applies the tapped station's grade");

test("the sole grade for the tapped station name is returned", () => {
  const entries = [
    { station: "Shell", fuelGrade: "premium" as const },
    { station: "shell ", fuelGrade: "premium" as const },
    { station: "BP", fuelGrade: "regular" as const },
  ];
  assert.equal(soleGradeForStation(entries, "Shell"), "premium");
});

test("mixed grades at a station give no sole grade", () => {
  const entries = [
    { station: "Shell", fuelGrade: "premium" as const },
    { station: "Shell", fuelGrade: "regular" as const },
  ];
  assert.equal(soleGradeForStation(entries, "Shell"), null);
});

test("an unknown or blank station gives no sole grade", () => {
  const entries = [{ station: "Shell", fuelGrade: "premium" as const }];
  assert.equal(soleGradeForStation(entries, "Esso"), null);
  assert.equal(soleGradeForStation(entries, "  "), null);
});

console.log("\nC6 — non-numeric tank size does not silently erase the stored value");

test("garbage tank input is invalid, empty is not", () => {
  assert.equal(tankSizeInputInvalid("abc"), true, "non-empty garbage must block the save");
  assert.equal(tankSizeInputInvalid(""), false, "empty means no tank size, which is allowed");
  assert.equal(tankSizeInputInvalid("0"), true, "zero is not a tank size");
  assert.equal(tankSizeInputInvalid("55"), false);
});

console.log("\nC10 — impossible maintenance dates are rejected");

test("2026-02-30, 2026-13-01 and 2026-01-00 are not real dates", () => {
  assert.notEqual(maintenanceDateError("2026-02-30"), null);
  assert.notEqual(maintenanceDateError("2026-13-01"), null);
  assert.notEqual(maintenanceDateError("2026-01-00"), null);
  assert.equal(maintenanceDateError("2026-02-28"), null);
  assert.equal(maintenanceDateError("2024-02-29"), null, "a leap day is real");
});

console.log("\nC11 — fractional month intervals are rejected");

test("1.5 and 0.5 months are rejected, whole months from 1 pass", () => {
  assert.notEqual(intervalMonthsError("1.5"), null);
  assert.notEqual(intervalMonthsError("0.5"), null);
  assert.notEqual(intervalMonthsError("0"), null);
  assert.equal(intervalMonthsError("1"), null);
  assert.equal(intervalMonthsError("12"), null);
  assert.equal(intervalMonthsError(""), null, "blank means no calendar trigger");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
