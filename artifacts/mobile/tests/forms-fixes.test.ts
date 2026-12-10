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
  tankSizeSeed,
} from "@/utils/formRules";
import {
  formatNumber,
  parseLocalizedNumber,
  sameNumber,
  setNumberLocale,
} from "@/utils/localeNumber";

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
  // The typed text is the subject, so the locale it is typed in is pinned:
  // in a comma-decimal locale "1.5" groups to 15, a whole number of months,
  // and this test would pin a parsing accident instead of the rule.
  setNumberLocale("en-US");
  try {
    assert.notEqual(intervalMonthsError("1.5"), null);
    assert.notEqual(intervalMonthsError("0.5"), null);
    assert.notEqual(intervalMonthsError("0"), null);
    assert.equal(intervalMonthsError("1"), null);
    assert.equal(intervalMonthsError("12"), null);
    assert.equal(intervalMonthsError(""), null, "blank means no calendar trigger");
  } finally {
    setNumberLocale(undefined);
  }
});

console.log("\nZ1 — an untouched vehicle form does not open dirty on a stored tank size");

test("a tank size with more than two decimals seeds exactly and reads back unchanged", () => {
  // Seeding at 2 digits showed "47.31" for a stored 47.312, dirty compared
  // against the raw stored value, and an untouched form asked "Discard
  // changes?" — and saving it would have stored the rounded value.
  const seed = tankSizeSeed(47.312);
  assert.equal(seed.digits, 3);
  assert.equal(seed.value, 47.312);
  const field = formatNumber(seed.value, seed.digits);
  assert.equal(parseLocalizedNumber(field), 47.312);
  assert.equal(sameNumber(field, seed.value), true);
});

test("the seed carries no forced trailing zeros beyond the stored precision", () => {
  assert.deepEqual(tankSizeSeed(55), { digits: 0, value: 55 });
  assert.deepEqual(tankSizeSeed(47.3), { digits: 1, value: 47.3 });
  assert.deepEqual(tankSizeSeed(47.31), { digits: 2, value: 47.31 });
  assert.deepEqual(tankSizeSeed(47.3123), { digits: 4, value: 47.3123 });
});

test("beyond four decimals the seed is the rounded value the field actually shows", () => {
  // The field cannot show more than the seed's digits, so dirty must compare
  // against the seed value, not the raw stored number — otherwise an
  // untouched form is dirty whatever it shows.
  const seed = tankSizeSeed(47.31234);
  assert.equal(seed.digits, 4);
  assert.equal(seed.value, 47.3123);
  const field = formatNumber(seed.value, seed.digits);
  assert.equal(sameNumber(field, seed.value), true, "untouched seed is not dirty");
  assert.equal(sameNumber(field, 47.31234), false, "the raw value is not what the seed represents");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
