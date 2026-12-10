/**
 * Regression tests for the third-pass form defects.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-forms.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import type { MaintenanceRecord, MaintenanceReminder } from "@/types";
import { formatPlain } from "@/utils/intl";
import { formatNumber } from "@/utils/localeNumber";
import { costLabel, dueCopy, totalClause } from "@/utils/maintenance";
import { isMissingRouteId } from "@/utils/routeParams";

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

// Local midday on 15 Jan 2026, so calendar-day counts hold in any timezone.
const NOW = new Date(2026, 0, 15, 12).getTime();

function reminder(partial: Partial<MaintenanceReminder>): MaintenanceReminder {
  return {
    id: "r1",
    vehicleId: "v1",
    name: "Oil Change",
    intervalDistance: 5000,
    unitSystem: "imperial",
    lastServiceOdometer: 10000,
    ...partial,
  };
}

// A reminder whose calendar due date is `days` days after NOW: last service
// one month before that date, on a one-month interval.
function reminderDueInDays(days: number): MaintenanceReminder {
  const due = new Date(2026, 0, 15 + days);
  const last = new Date(due.getFullYear(), due.getMonth() - 1, due.getDate());
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return reminder({
    intervalMonths: 1,
    lastServiceDate: iso(last),
  });
}

console.log("\nMaintenance due wording — whichever trigger is more urgent wins");

test("overdue by distance says so when there is no calendar trigger", () => {
  const copy = dueCopy(reminder({}), 15400, "imperial", NOW);
  assert.equal(copy.tone, "bad");
  assert.equal(copy.word, "Overdue");
  assert.equal(copy.label, `${formatPlain(400)} mi overdue`);
});

test("overdue by date wins over a distance reading that is still fine", () => {
  // Due 1 Jan 2026 by date; 4000 miles still remaining by distance.
  const copy = dueCopy(
    reminder({ intervalMonths: 6, lastServiceDate: "2025-07-01" }),
    11000,
    "imperial",
    NOW,
  );
  assert.equal(copy.tone, "bad");
  assert.equal(copy.word, "Overdue");
  assert.equal(copy.label, `${formatPlain(14)} days past due by date`);
});

test("when both triggers are overdue the calendar line wins the tie", () => {
  const copy = dueCopy(
    reminder({ intervalMonths: 6, lastServiceDate: "2025-07-01" }),
    15400,
    "imperial",
    NOW,
  );
  assert.equal(copy.label, `${formatPlain(14)} days past due by date`);
});

test("overdue by distance wins over a calendar date still in the future", () => {
  const copy = dueCopy(
    reminder({ intervalMonths: 12, lastServiceDate: "2025-07-15" }),
    15400,
    "imperial",
    NOW,
  );
  assert.equal(copy.label, `${formatPlain(400)} mi overdue`);
});

test("an unknown distance does not hide a calendar deadline already past", () => {
  const copy = dueCopy(
    reminder({ intervalMonths: 6, lastServiceDate: "2025-07-01" }),
    null,
    "imperial",
    NOW,
  );
  assert.equal(copy.tone, "bad");
  assert.equal(copy.label, `${formatPlain(14)} days past due by date`);
});

test("one day past due by date keeps the singular", () => {
  const copy = dueCopy(reminderDueInDays(-1), null, "imperial", NOW);
  assert.equal(copy.label, `${formatPlain(1)} day past due by date`);
});

test("no reading and no calendar trigger says there is not enough data", () => {
  const copy = dueCopy(reminder({}), null, "imperial", NOW);
  assert.equal(copy.tone, "neutral");
  assert.equal(copy.word, "No data");
  assert.equal(copy.label, "Not enough data yet");
});

console.log("\nMaintenance due wording — the day-count thresholds");

test("due today is 'Due now', not overdue", () => {
  const copy = dueCopy(reminderDueInDays(0), 11000, "imperial", NOW);
  assert.equal(copy.label, "Due today");
  assert.equal(copy.word, "Due now");
  assert.equal(copy.tone, "warning");
});

test("due in one day keeps the singular", () => {
  const copy = dueCopy(reminderDueInDays(1), 11000, "imperial", NOW);
  assert.equal(copy.label, `Due in ${formatPlain(1)} day`);
  assert.equal(copy.word, "Due now");
});

test("14 days out is still 'Due now'", () => {
  const copy = dueCopy(reminderDueInDays(14), 11000, "imperial", NOW);
  assert.equal(copy.word, "Due now");
  assert.equal(copy.tone, "warning");
});

test("15 days out drops to 'Due soon'", () => {
  const copy = dueCopy(reminderDueInDays(15), 11000, "imperial", NOW);
  assert.equal(copy.word, "Due soon");
  assert.equal(copy.tone, "warning");
});

test("30 days out is still 'Due soon'", () => {
  const copy = dueCopy(reminderDueInDays(30), 11000, "imperial", NOW);
  assert.equal(copy.word, "Due soon");
});

test("31 days out is named by date and reads OK", () => {
  const copy = dueCopy(reminderDueInDays(31), 11000, "imperial", NOW);
  assert.equal(copy.word, "OK");
  assert.equal(copy.tone, "good");
  assert.ok(copy.label.startsWith("Due "), `expected a date, got "${copy.label}"`);
  assert.ok(!copy.label.includes(formatPlain(31)), `expected no day count, got "${copy.label}"`);
});

console.log("\nMaintenance history costs — a missing price is not a free service");

const money = (n: number | null | undefined) => `$${n}`;

function record(cost: number | undefined): MaintenanceRecord {
  return {
    id: `rec-${String(cost)}`,
    vehicleId: "v1",
    name: "Oil Change",
    date: "2026-01-01",
    odometer: 10000,
    unitSystem: "imperial",
    cost,
  };
}

test("costLabel is nothing for a service logged without a cost", () => {
  assert.equal(costLabel(undefined, money), null);
  assert.equal(costLabel(NaN, money), null);
  assert.equal(costLabel(12.5, money), "$12.5");
});

test("the history total is empty when no record carries a cost", () => {
  assert.equal(totalClause([record(undefined), record(undefined)], money), "");
  assert.equal(totalClause([], money), "");
});

test("the history total is plain when every record carries a cost", () => {
  assert.equal(totalClause([record(10), record(20)], money), " · $30 total");
});

test("the history total names the priced records when only some carry a cost", () => {
  assert.equal(
    totalClause([record(10), record(undefined)], money),
    ` · $10 total for the ${formatNumber(1)} of ${formatNumber(2)} with a cost`,
  );
});

console.log("\nRoute ids — a present id that matches nothing is missing, whatever its shape");

test("a string id that matched a record is not missing", () => {
  assert.equal(isMissingRouteId("v1", { id: "v1" }), false);
});

test("a string id that matched nothing is missing", () => {
  assert.equal(isMissingRouteId("nope", null), true);
});

test("an absent id is not missing: it opens the create form", () => {
  assert.equal(isMissingRouteId(undefined, null), false);
});

test("an empty id is treated as absent, not as an edit target", () => {
  assert.equal(isMissingRouteId("", null), false);
});

test("a repeated id arrives as an array and is still missing when nothing matched", () => {
  // fuellogger://vehicle?id=a&id=b — expo-router hands back ["a", "b"]
  // despite the string cast, and the typeof guard used to let it through
  // to a create form.
  assert.equal(isMissingRouteId(["a", "b"], null), true);
});

test("an array id with a matched record is not missing", () => {
  assert.equal(isMissingRouteId(["a"], { id: "a" }), false);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
