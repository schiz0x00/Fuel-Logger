/**
 * Regression tests for the app-screens pass defects.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-app.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported; the screen and
 * hook wiring is pinned by reading the source, as in tests/pass1-stats.test.ts,
 * because a pure test cannot see whether a screen calls the helper at all.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { formatNumber, setNumberLocale } from "@/utils/localeNumber";
import { buildFillUpReminderBody } from "@/utils/reminderSchedule";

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

function source(path: string): string {
  return readFileSync(join(APP_ROOT, path), "utf8");
}

/** The slice of a file starting at `marker` — enough to pin one handler. */
function section(text: string, marker: string, length: number): string {
  const at = text.indexOf(marker);
  assert.ok(at !== -1, `source must contain ${marker}`);
  return text.slice(at, at + length);
}

console.log("\nE6 — reminder day counts go through formatNumber");

test("the reminder body groups a large lead time instead of stamping it raw", () => {
  // A raw `${reminderDaysBefore}` reads "1234 days" in en-US and carries
  // ASCII digits in a Persian locale, while every neighbouring figure in
  // the app is grouped and localized.
  setNumberLocale("en-US");
  try {
    const body = buildFillUpReminderBody({
      vehicleName: "Daily Driver",
      reminderDaysBefore: 1234,
      clampedToDue: false,
      costSuffix: "",
    });
    assert.equal(body, "Daily Driver is due for a fill-up in 1,234 days.");
  } finally {
    setNumberLocale(undefined);
  }
});

test("the reminder body localizes the lead digits in a non-Latin-digit locale", () => {
  setNumberLocale("fa-IR");
  try {
    const body = buildFillUpReminderBody({
      vehicleName: "Daily Driver",
      reminderDaysBefore: 1234,
      clampedToDue: false,
      costSuffix: " About $54.",
    });
    assert.ok(
      body.includes(formatNumber(1234)),
      `the lead must be formatted, got: ${body}`,
    );
    assert.ok(!body.includes("1234"), `no raw ASCII lead in the body: ${body}`);
    assert.ok(body.endsWith(" About $54."), "and the cost suffix survives");
  } finally {
    setNumberLocale(undefined);
  }
});

test("the reminder body words today, tomorrow and the due-date clamp as before", () => {
  // Regression pin for the wording the builder must preserve: zero or
  // negative lead and a lead already clamped to the due date both fire
  // "today", one day fires "tomorrow".
  const base = { vehicleName: "Van", costSuffix: "" };
  assert.equal(
    buildFillUpReminderBody({ ...base, reminderDaysBefore: 0, clampedToDue: false }),
    "Van is due for a fill-up today.",
  );
  assert.equal(
    buildFillUpReminderBody({ ...base, reminderDaysBefore: -3, clampedToDue: false }),
    "Van is due for a fill-up today.",
  );
  assert.equal(
    buildFillUpReminderBody({ ...base, reminderDaysBefore: 1, clampedToDue: false }),
    "Van is due for a fill-up tomorrow.",
  );
  assert.equal(
    buildFillUpReminderBody({ ...base, reminderDaysBefore: 5, clampedToDue: true }),
    "Van is due for a fill-up today.",
    "a lead clamped to the due date fires on the due day itself",
  );
});

console.log("\nE1 — create handlers refuse a second submission");

test("the vehicle save checks the settled ref before it can save twice", () => {
  const body = section(source("app/vehicle.tsx"), "const handleSave", 600);
  assert.match(body, /if \(settledRef\.current\) return;/);
});

test("the vehicle archive, set-active and delete actions check the settled ref", () => {
  // These three dismiss too, and each re-runs its mutation on a second tap:
  // archiving twice settles on the wrong state, deleting twice cascades
  // against a vehicle that is already gone.
  const text = source("app/vehicle.tsx");
  for (const marker of ["const performDelete", "title=\"Set as active vehicle\"", "archived ? \"Restore this vehicle\""]) {
    const at = text.indexOf(marker);
    assert.ok(at !== -1, `source must contain ${marker}`);
    const around = text.slice(Math.max(0, at - 200), at + 900);
    assert.match(
      around,
      /if \(settledRef\.current\) return;/,
      `${marker} must refuse a second run`,
    );
  }
});

test("the trip commit checks the settled ref before it can create twice", () => {
  const body = section(source("app/trip.tsx"), "function commit(", 650);
  assert.match(body, /if \(settledRef\.current\) return;/);
});

test("onboarding finish is guarded so the first vehicle is not added twice", () => {
  const body = section(source("app/onboarding.tsx"), "function finish()", 360);
  assert.match(body, /if \(finishedRef\.current\) return;/);
  assert.match(body, /finishedRef\.current = true;/);
});

console.log("\nE2 — permission and scheduling re-read on foreground");

test("the permission hook refreshes when the app becomes active, not only at mount", () => {
  const text = source("hooks/useReminders.ts");
  const body = section(text, "export function useNotificationPermission", 1200);
  assert.match(body, /AppState\.addEventListener\("change"/);
  assert.match(body, /"active"/);
});

test("the scheduling effect re-runs on foreground through a token in its deps", () => {
  const text = source("hooks/useReminders.ts");
  assert.match(text, /foregroundToken/);
  const deps = section(text, "reminderDaysBefore,\n    lastFillUpId,", 500);
  assert.match(deps, /foregroundToken/);
});

console.log("\nE3 — Start Fresh clears the error and warning it just obsoleted");

test("settings resetUnreadable clears error and warning after the removal", () => {
  const body = section(source("context/SettingsContext.tsx"), "const resetUnreadable", 1250);
  assert.match(body, /reportReadError\(StorageKeys\.settings, null\)/);
  assert.match(body, /reportReadWarning\(StorageKeys\.settings, null\)/);
});

test("fuel resetUnreadable clears error and warning after the removal", () => {
  const body = section(source("context/FuelContext.tsx"), "const resetUnreadable", 900);
  assert.match(body, /reportReadError\(StorageKeys\.fillUps, null\)/);
  assert.match(body, /reportReadWarning\(StorageKeys\.fillUps, null\)/);
});

console.log("\nE4 — the onboarding gate renders its children except while loading");

test("the gate returns null only while loading, and renders its children in every other state", () => {
  // The children ARE the navigator the redirect effect asks to replace the
  // route, so rendering nothing while a redirect is pending unmounts the
  // thing the redirect goes through: router.replace has nowhere to land
  // and the app sits blank. One frame of the wrong screen is the lesser
  // fault, and the gate must render its children in every state but loading.
  const body = section(source("app/_layout.tsx"), "function OnboardingGate", 1900);
  assert.match(body, /if \(loading\) return null;/);
  assert.match(body, /return <>\{children\}<\/>;/);
  assert.doesNotMatch(body, /redirectNeeded/);
  assert.match(body, /router\.replace\("\/onboarding"\)/);
  assert.match(body, /router\.replace\("\/\(tabs\)"\)/);
});

console.log("\nE5 — a rename reschedules the reminder under the new name");

test("the scheduling effect depends on the vehicle name the body reads", () => {
  const text = source("hooks/useReminders.ts");
  const deps = section(text, "unitSystem,\n    activeVehicle?.id,", 500);
  assert.match(deps, /activeVehicle\?\.name/);
  assert.match(text, /vehicleName: activeVehicle\.name/);
});

console.log("\nE6 — the vehicle banner count goes through formatNumber");

test("the banner formats the fill-up count instead of interpolating it raw", () => {
  const text = source("app/vehicle.tsx");
  assert.match(text, /formatNumber\(fillUpCount\)/);
  assert.doesNotMatch(text, /\$\{fillUpCount\} \$\{fillUpCount === 1/);
});

console.log("\nE7 / E8 — legal headings and onboarding glyphs");

test("legal h3 sub-headings carry the header accessibility role like h2", () => {
  const body = section(source("app/legal/[doc].tsx"), 'case "h3":', 320);
  assert.match(body, /accessibilityRole="header"/);
});

test("onboarding decorative glyphs are hidden from assistive technology", () => {
  const text = source("app/onboarding.tsx");
  assert.match(text, /styles\.markGlyph[\s\S]{0,140}accessible=\{false\}/);
  assert.match(text, /styles\.pointGlyph[\s\S]{0,200}accessible=\{false\}/);
});

console.log("\nE9 — the Android channel is awaited and a failed schedule is not armed");

test("the scheduling run awaits the cached channel before scheduling", () => {
  const text = source("hooks/useReminders.ts");
  assert.match(text, /await ensureNotificationChannel\(\);/);
  assert.match(text, /function ensureNotificationChannel/);
  const ensureAt = text.indexOf("await ensureNotificationChannel();");
  const scheduleAt = text.indexOf("scheduleNotificationAsync({");
  assert.ok(ensureAt !== -1 && scheduleAt !== -1 && ensureAt < scheduleAt);
});

test("a rejected schedule is caught and never recorded as armed", () => {
  const body = section(source("hooks/useReminders.ts"), "const id = await scheduleNotificationAsync", 900);
  assert.match(body, /\.catch\(\(\) => null\)/);
  assert.match(body, /if \(id === null\) return;/);
  const nullAt = body.indexOf("if (id === null) return;");
  const armedAt = body.indexOf("scheduledRef.current = id;");
  assert.ok(armedAt === -1 || nullAt < armedAt, "the armed ref is set only past the null guard");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
