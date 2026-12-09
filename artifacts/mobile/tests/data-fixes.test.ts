/**
 * Regression tests for the data-layer defects found in review.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/data-fixes.test.ts
 * from artifacts/mobile. Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import type { DerivedFillUp } from "@/utils/analytics";
import { buildCsv } from "@/utils/csv";
import {
  DEFAULT_SETTINGS,
  normalizeFillUpsWithReport,
  normalizeSettings,
  normalizeSettingsWithReport,
  parseBackup,
} from "@/utils/dataValidation";
import {
  formatNumber,
  parseLocalizedNumber,
  setNumberLocale,
} from "@/utils/localeNumber";
import { reminderFireDate } from "@/utils/reminderSchedule";
import {
  mergeSettings,
  removeVehicle,
  setVehicleArchivedIn,
} from "@/utils/settingsOps";
import type { PersistedSettings } from "@/types";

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

function settings(partial: Partial<PersistedSettings>): PersistedSettings {
  return { ...DEFAULT_SETTINGS, ...partial };
}

console.log("\nB3 — one bad optional vehicle field does not delete the vehicle");

test("a bad fuelType keeps the vehicle and falls back to gasoline", () => {
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1", name: "Car", fuelType: "electric" }],
  });
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].fuelType, "gasoline");
});

test("a bad tankSizeUnit keeps the vehicle and drops the unit", () => {
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1", name: "Car", tankSizeUnit: "furlongs" }],
  });
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].tankSizeUnit, undefined);
});

test("a bad archived flag keeps the vehicle and reads as not archived", () => {
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1", name: "Car", archived: "yes" }],
  });
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].archived, false);
});

test("a non-integer colorIndex keeps the vehicle and drops the index", () => {
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1", name: "Car", colorIndex: 1.5 }],
  });
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].colorIndex, undefined);
});

test("non-string make/model/year keep the vehicle and fall back to empty", () => {
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1", name: 42, make: 42, model: {}, year: 2020 }],
  });
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].name, "");
  assert.equal(parsed.vehicles[0].make, "");
  assert.equal(parsed.vehicles[0].model, "");
  assert.equal(parsed.vehicles[0].year, "");
});

console.log("\nB5 — the active vehicle is reconciled with the vehicle list");

test("an unknown activeVehicleId falls back to the first non-archived vehicle", () => {
  const parsed = normalizeSettings({
    activeVehicleId: "ghost",
    vehicles: [
      { id: "a", archived: true },
      { id: "b" },
    ],
  });
  assert.equal(parsed.activeVehicleId, "b");
});

test("an unknown activeVehicleId with only archived vehicles becomes null", () => {
  // Same rule as an archived active vehicle (and as settingsOps'
  // resolveActiveVehicleId): an archived vehicle is never active while
  // no non-archived vehicle exists to take its place.
  const parsed = normalizeSettings({
    activeVehicleId: "ghost",
    vehicles: [{ id: "a", archived: true }, { id: "b", archived: true }],
  });
  assert.equal(parsed.activeVehicleId, null);
});

test("an archived active vehicle switches to the first non-archived one", () => {
  const parsed = normalizeSettings({
    activeVehicleId: "a",
    vehicles: [{ id: "a", archived: true }, { id: "b" }],
  });
  assert.equal(parsed.activeVehicleId, "b");
});

test("an archived active vehicle with every vehicle archived becomes null", () => {
  const parsed = normalizeSettings({
    activeVehicleId: "a",
    vehicles: [
      { id: "a", archived: true },
      { id: "b", archived: true },
    ],
  });
  assert.equal(parsed.activeVehicleId, null);
});

test("a valid non-archived active vehicle is kept, and no vehicles means null", () => {
  const kept = normalizeSettings({
    activeVehicleId: "b",
    vehicles: [{ id: "a" }, { id: "b" }],
  });
  assert.equal(kept.activeVehicleId, "b");
  assert.equal(normalizeSettings({ activeVehicleId: "x", vehicles: [] }).activeVehicleId, null);
});

console.log("\nB6 — numbers round-trip in non-Latin digit locales");

test("Persian digits and separators parse, and a seeded value reads back", () => {
  setNumberLocale("fa-IR");
  try {
    assert.equal(parseLocalizedNumber("۱۲٫۵"), 12.5);
    assert.equal(parseLocalizedNumber("۵٬۰۰۰"), 5000);
    const seeded = formatNumber(120.5, 2);
    assert.equal(parseLocalizedNumber(seeded), 120.5, `seeded as "${seeded}"`);
    assert.equal(parseLocalizedNumber("12.5"), 12.5, "ASCII digits still parse");
    assert.equal(parseLocalizedNumber("5000"), 5000);
  } finally {
    setNumberLocale(undefined);
  }
});

test("Arabic-Indic digits and separators parse", () => {
  setNumberLocale("ar-EG");
  try {
    assert.equal(parseLocalizedNumber("١٢٫٥"), 12.5);
    assert.equal(parseLocalizedNumber("٥٬٠٠٠"), 5000);
    const seeded = new Intl.NumberFormat("ar-EG", {
      maximumFractionDigits: 2,
    }).format(120.5);
    assert.equal(parseLocalizedNumber(seeded), 120.5, `seeded as "${seeded}"`);
  } finally {
    setNumberLocale(undefined);
  }
});

console.log("\nB7 — a reminder whose lead time has passed fires on the due date");

test("a future notify time is kept", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  const notifyAt = new Date("2026-01-12T12:00:00Z");
  const due = new Date("2026-01-14T12:00:00Z");
  assert.equal(reminderFireDate(notifyAt, due, now)?.getTime(), notifyAt.getTime());
});

test("a past notify time with a future due date fires on the due date, not now", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  const notifyAt = new Date("2026-01-09T12:00:00Z");
  const due = new Date("2026-01-11T12:00:00Z");
  assert.equal(reminderFireDate(notifyAt, due, now)?.getTime(), due.getTime());
});

test("a past notify time with a past due date schedules nothing", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  const notifyAt = new Date("2026-01-08T12:00:00Z");
  const due = new Date("2026-01-10T12:00:00Z");
  assert.equal(reminderFireDate(notifyAt, due, now), null);
});

console.log("\nB8 — dates outside fill-ups are validated");

test("a service record with an impossible date is rejected", () => {
  // v1 is listed so the surviving record is not dropped as an orphan of a
  // vehicle that is not kept; this test is about the date.
  const parsed = normalizeSettings({
    vehicles: [{ id: "v1" }],
    maintenanceRecords: [
      { id: "r1", vehicleId: "v1", name: "Oil", date: "2026-02-30", odometer: 1, unitSystem: "metric" },
      { id: "r2", vehicleId: "v1", name: "Tyres", date: "2026-02-28", odometer: 2, unitSystem: "metric" },
    ],
  });
  assert.equal(parsed.maintenanceRecords.length, 1);
  assert.equal(parsed.maintenanceRecords[0].id, "r2");
});

test("a reminder with an impossible lastServiceDate keeps the reminder, drops the date", () => {
  const parsed = normalizeSettings({
    // Listed so the reminder is not dropped as an orphan; see above.
    vehicles: [{ id: "v1" }],
    maintenanceReminders: [
      {
        id: "m1",
        vehicleId: "v1",
        name: "Oil",
        intervalDistance: 100,
        unitSystem: "metric",
        lastServiceOdometer: 1,
        lastServiceDate: "2026-13-01",
      },
    ],
  });
  assert.equal(parsed.maintenanceReminders.length, 1);
  assert.equal(parsed.maintenanceReminders[0].lastServiceDate, undefined);
});

test("intervalMonths is rounded to a whole month, minimum 1", () => {
  const one = (months: number) =>
    normalizeSettings({
      // Listed so the reminder is not dropped as an orphan; see above.
      vehicles: [{ id: "v1" }],
      maintenanceReminders: [
        {
          id: "m1",
          vehicleId: "v1",
          name: "Oil",
          intervalDistance: 100,
          unitSystem: "metric",
          lastServiceOdometer: 1,
          intervalMonths: months,
        },
      ],
    }).maintenanceReminders[0].intervalMonths;
  assert.equal(one(1.5), 2);
  assert.equal(one(1.4), 1);
  assert.equal(one(0.4), 1);
});

test("a trip with an unparseable createdAt is rejected; a bad endedAt is dropped", () => {
  const parsed = normalizeSettings({
    // Listed so the trip is not dropped as an orphan; see above.
    vehicles: [{ id: "v1" }],
    trips: [
      { id: "t1", vehicleId: "v1", createdAt: "not-a-date" },
      { id: "t2", vehicleId: "v1", createdAt: "2026-01-01T00:00:00.000Z", endedAt: "garbage" },
    ],
  });
  assert.equal(parsed.trips.length, 1);
  assert.equal(parsed.trips[0].id, "t2");
  assert.equal(parsed.trips[0].endedAt, undefined);
});

console.log("\nB9 — parseBackup judges fill-ups against backup and device vehicles");

function backupFillUp(id: string, vehicleId: string) {
  return {
    id,
    vehicleId,
    unitSystem: "imperial",
    date: "2026-01-01",
    odometer: 1,
    volume: 1,
    pricePerUnit: 1,
    totalCost: 1,
  };
}

test("a settings block with zero vehicles does not switch the check off", () => {
  const parsed = parseBackup(
    JSON.stringify({ fillUps: [backupFillUp("f1", "ghost")], settings: { vehicles: [] } }),
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 0);
  assert.equal(parsed.summary.unknownVehicleCount, 1);
});

test("a fill-up for a device-only vehicle goes to deviceOnlyFillUps", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [backupFillUp("f1", "v1"), backupFillUp("f2", "vDevice")],
      settings: { vehicles: [{ id: "v1" }] },
    }),
    ["vDevice"],
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 1);
  assert.equal(parsed.fillUps[0].id, "f1");
  assert.equal(parsed.deviceOnlyFillUps.length, 1);
  assert.equal(parsed.deviceOnlyFillUps[0].id, "f2");
  assert.equal(parsed.summary.fillUpCount, 1);
  assert.equal(parsed.summary.deviceOnlyFillUpCount, 1);
});

test("a fill-up for a vehicle in neither place is rejected", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [backupFillUp("f1", "ghost")],
      settings: { vehicles: [{ id: "v1" }] },
    }),
    ["vDevice"],
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 0);
  assert.equal(parsed.deviceOnlyFillUps.length, 0);
  assert.equal(parsed.rejected.length, 1);
});

test("a backup with no settings block keeps every fill-up, as before", () => {
  const parsed = parseBackup(JSON.stringify({ fillUps: [backupFillUp("f1", "any")] }), ["other"]);
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 1);
  assert.equal(parsed.deviceOnlyFillUps.length, 0);
});

test("dropped reminders, records and trips are counted in the summary", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [backupFillUp("f1", "v1")],
      settings: {
        vehicles: [{ id: "v1" }],
        maintenanceReminders: [{ id: "m1", vehicleId: "v1" }],
        maintenanceRecords: [{ id: "r1" }],
        trips: [{ id: "t1" }],
      },
    }),
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.summary.droppedReminderCount, 1);
  assert.equal(parsed.summary.droppedRecordCount, 1);
  assert.equal(parsed.summary.droppedTripCount, 1);
  const report = normalizeSettingsWithReport({
    maintenanceReminders: [{ id: "m1" }],
    maintenanceRecords: [{ id: "r1" }],
    trips: [{ id: "t1" }],
  });
  assert.equal(report.droppedReminders.length, 1);
  assert.equal(report.droppedRecords.length, 1);
  assert.equal(report.droppedTrips.length, 1);
});

console.log("\nB10 — duplicate ids inside one payload are dropped after the first");

test("a second fill-up with the same id is rejected as a duplicate", () => {
  const report = normalizeFillUpsWithReport([
    backupFillUp("dup", "v1"),
    backupFillUp("dup", "v1"),
  ]);
  assert.equal(report.items.length, 1);
  assert.equal(report.rejected.length, 1);
  assert.equal(report.rejected[0].reason, "id: duplicate of an earlier record");
});

test("a second vehicle with the same id is dropped and reported", () => {
  const report = normalizeSettingsWithReport({
    vehicles: [{ id: "v1", name: "First" }, { id: "v1", name: "Second" }],
  });
  assert.equal(report.settings.vehicles.length, 1);
  assert.equal(report.settings.vehicles[0].name, "First");
  assert.equal(report.droppedVehicles[0].reason, "id: duplicate of an earlier record");
});

console.log("\nB12 — the CSV formula guard sees leading whitespace");

test("a cell starting with a space then = is guarded, apostrophe on the original", () => {
  const row = {
    fillUp: {
      id: "f1",
      vehicleId: "v1",
      unitSystem: "imperial",
      date: "2026-01-01",
      odometer: 1,
      volume: 1,
      pricePerUnit: 1,
      totalCost: 1,
      notes: "",
      station: " =cmd|test",
    },
    odometer: 1,
    distance: null,
    volume: 1,
    effectivePricePerUnit: 1,
    efficiency: null,
    isFullTank: true,
    isAnomaly: false,
  } as unknown as DerivedFillUp;
  const csv = buildCsv([row], "imperial", "USD");
  assert.ok(csv.includes("' =cmd|test"), "the guarded cell keeps its leading space");
});

console.log("\nB13 — deleting a vehicle removes what was recorded against it");

test("removeVehicle drops its trips, reminders and records, and reassigns the active vehicle", () => {
  const state = settings({
    activeVehicleId: "v1",
    vehicles: [
      { id: "v1", name: "Gone", make: "", model: "", year: "", fuelType: "gasoline" },
      { id: "v2", name: "Old", make: "", model: "", year: "", fuelType: "gasoline", archived: true },
      { id: "v3", name: "Kept", make: "", model: "", year: "", fuelType: "gasoline" },
    ],
    trips: [
      { id: "t1", vehicleId: "v1", name: "Trip", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "t2", vehicleId: "v3", name: "Trip", createdAt: "2026-01-01T00:00:00.000Z" },
    ],
    maintenanceReminders: [
      { id: "m1", vehicleId: "v1", name: "Oil", intervalDistance: 100, unitSystem: "metric", lastServiceOdometer: 1 },
      { id: "m2", vehicleId: "v3", name: "Oil", intervalDistance: 100, unitSystem: "metric", lastServiceOdometer: 1 },
    ],
    maintenanceRecords: [
      { id: "r1", vehicleId: "v1", name: "Oil", date: "2026-01-01", odometer: 1, unitSystem: "metric" },
      { id: "r2", vehicleId: "v3", name: "Oil", date: "2026-01-01", odometer: 1, unitSystem: "metric" },
    ],
  });
  const next = removeVehicle(state, "v1");
  assert.deepEqual(next.vehicles.map((v) => v.id), ["v2", "v3"]);
  assert.deepEqual(next.trips.map((t) => t.id), ["t2"]);
  assert.deepEqual(next.maintenanceReminders.map((r) => r.id), ["m2"]);
  assert.deepEqual(next.maintenanceRecords.map((r) => r.id), ["r2"]);
  assert.equal(next.activeVehicleId, "v3", "first non-archived, not vehicles[0]");
});

console.log("\nB14 — the active vehicle is never an archived one");

test("archiving the active vehicle switches to the first non-archived one", () => {
  const state = settings({
    activeVehicleId: "v1",
    vehicles: [
      { id: "v1", name: "A", make: "", model: "", year: "", fuelType: "gasoline" },
      { id: "v2", name: "B", make: "", model: "", year: "", fuelType: "gasoline", archived: true },
      { id: "v3", name: "C", make: "", model: "", year: "", fuelType: "gasoline" },
    ],
  });
  assert.equal(setVehicleArchivedIn(state, "v1", true).activeVehicleId, "v3");
});

test("archiving the only non-archived vehicle leaves no active vehicle", () => {
  const state = settings({
    activeVehicleId: "v1",
    vehicles: [
      { id: "v1", name: "A", make: "", model: "", year: "", fuelType: "gasoline" },
      { id: "v2", name: "B", make: "", model: "", year: "", fuelType: "gasoline", archived: true },
    ],
  });
  assert.equal(setVehicleArchivedIn(state, "v1", true).activeVehicleId, null);
});

test("un-archiving with no active vehicle makes it active", () => {
  const state = settings({
    activeVehicleId: null,
    vehicles: [
      { id: "v1", name: "A", make: "", model: "", year: "", fuelType: "gasoline", archived: true },
    ],
  });
  assert.equal(setVehicleArchivedIn(state, "v1", false).activeVehicleId, "v1");
});

console.log("\nB15 — merging into a brand-new device adopts its units and currency");

test("merge into a device with no vehicles adopts unitSystem and currency", () => {
  const prev = settings({ unitSystem: "imperial", currency: "USD", monthlyBudget: null });
  const incoming = settings({
    unitSystem: "metric",
    currency: "EUR",
    monthlyBudget: 100,
    vehicles: [
      { id: "v9", name: "Imported", make: "", model: "", year: "", fuelType: "gasoline" },
    ],
  });
  const next = mergeSettings(prev, incoming);
  assert.equal(next.unitSystem, "metric");
  assert.equal(next.currency, "EUR");
  assert.equal(next.monthlyBudget, 100);
  assert.equal(next.activeVehicleId, "v9");
});

test("merge into a set-up device keeps its own units and currency", () => {
  const prev = settings({
    unitSystem: "imperial",
    currency: "USD",
    activeVehicleId: "mine",
    vehicles: [
      { id: "mine", name: "Mine", make: "", model: "", year: "", fuelType: "gasoline" },
    ],
  });
  const incoming = settings({ unitSystem: "metric", currency: "EUR" });
  const next = mergeSettings(prev, incoming);
  assert.equal(next.unitSystem, "imperial");
  assert.equal(next.currency, "USD");
  assert.equal(next.activeVehicleId, "mine");
});

test("merge fallback picks the first non-archived vehicle, not an archived one", () => {
  const prev = settings({ activeVehicleId: "ghost", vehicles: [] });
  const incoming = settings({
    vehicles: [
      { id: "old", name: "Old", make: "", model: "", year: "", fuelType: "gasoline", archived: true },
      { id: "new", name: "New", make: "", model: "", year: "", fuelType: "gasoline" },
    ],
  });
  assert.equal(mergeSettings(prev, incoming).activeVehicleId, "new");
});

console.log("\nparseBackup rejections — one index base, the raw array");

test("a schema rejection and a ghost-vehicle rejection report their raw positions", () => {
  // [bad-schema, ghost-vehicle, good]: schema rejections used the raw
  // position while vehicle rejections used the position in the filtered
  // list, so two different records could both report index 0 and neither
  // report the line the user has to fix.
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [
        { id: "bad", vehicleId: "v1", unitSystem: "imperial", date: "2026-13-01", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
        backupFillUp("ghost", "GHOST"),
        backupFillUp("good", "v1"),
      ],
      settings: { vehicles: [{ id: "v1" }] },
    }),
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 1);
  assert.equal(parsed.fillUps[0].id, "good");
  assert.equal(parsed.rejected.length, 2);
  const byIndex = [...parsed.rejected].sort((a, b) => a.index - b.index);
  assert.equal(byIndex[0].index, 0, "the bad-schema record is raw index 0");
  assert.equal(byIndex[1].index, 1, "the ghost-vehicle record is raw index 1, not filtered index 0");
  assert.ok(byIndex[1].reason.includes("GHOST"), byIndex[1].reason);
});

test("normalizeFillUpsWithReport exposes each kept item's raw source index", () => {
  const report = normalizeFillUpsWithReport([
    { id: "bad", vehicleId: "v1", unitSystem: "imperial", date: "nope", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
    backupFillUp("a", "v1"),
    backupFillUp("b", "v1"),
  ]);
  assert.equal(report.items.length, 2);
  assert.deepEqual(report.sourceIndices, [1, 2]);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
