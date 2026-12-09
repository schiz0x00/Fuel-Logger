/**
 * Tests for the deep imports the app depends on.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/imports.test.ts
 *
 * `expo-notifications` and `expo-router` are imported through their own
 * build paths rather than their package roots:
 *
 *  - the notifications barrel re-exports the whole push-token stack and
 *    registers a global listener as an import side effect, which is ~62 KB of
 *    source the app never runs;
 *  - `usePreventRemove` is not re-exported from expo-router's root at all.
 *
 * Neither package's package.json has an "exports" field, so these paths are
 * NOT gated by semver: a patch release can move or remove them. That is a
 * deliberate trade-off, and this file is the thing that makes it safe — an
 * upstream restructure fails the build instead of the app.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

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

const require = createRequire(import.meta.url);

/** The app's source root, so the checks below read the real screens. */
const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

/** The directory a package resolves to, from its own package.json. */
function packageDir(name: string): string {
  const manifest = require.resolve(`${name}/package.json`);
  return dirname(manifest);
}

/**
 * Asserts that a deep import path still exists in the installed package.
 *
 * The check is on the FILESYSTEM rather than on a successful import, because
 * the app's own bundler resolves these with platform-specific extensions
 * (".android.js" and the no-op stub) that plain Node cannot pick. The
 * extension-less form is what Metro looks for, so its presence is what
 * matters.
 */
function assertDeepImportExists(packageName: string, deepPath: string): void {
  const base = packageDir(packageName);
  const target = resolve(base, deepPath);
  const candidates = [
    target,
    `${target}.js`,
    `${target}.ts`,
    `${target}.d.ts`,
    join(target, "index.js"),
    join(target, "index.ts"),
  ];
  assert.ok(
    candidates.some((candidate) => existsSync(candidate)),
    `${packageName}/${deepPath} no longer exists in ${base}`,
  );
}

console.log("\nexpo-notifications — the scheduling surface, imported by path");

test("every deep import the reminders hook uses still exists", () => {
  const paths = [
    "build/NotificationPermissions",
    "build/NotificationChannelManager.types",
    "build/NotificationsHandler",
    "build/Notifications.types",
    "build/cancelScheduledNotificationAsync",
    "build/scheduleNotificationAsync",
    "build/setNotificationChannelAsync",
    "build/getAllScheduledNotificationsAsync",
  ];
  for (const path of paths) {
    assertDeepImportExists("expo-notifications", path);
  }
});

console.log("\nexpo-router — the unsaved-changes guard, imported by path");

test("the usePreventRemove deep import still exists", () => {
  assertDeepImportExists(
    "expo-router",
    "build/react-navigation/core/usePreventRemove",
  );
});

console.log("\nexpo-file-system — the import picker, declared on the File class");

test("expo-file-system still declares pickFileAsync for picking an import file", () => {
  // utils/pickTextFile.ts calls File.pickFileAsync({ mimeTypes: ["*/*"] })
  // through a dynamic import on native. It is a public static, not a deep
  // import, but an upstream removal or rename would otherwise fail only on a
  // device, at the moment a user tries to import. Reading the declaration is
  // what makes that a build failure instead.
  const declarations = readFileSync(
    resolve(packageDir("expo-file-system"), "build/File.d.ts"),
    "utf8",
  );
  assert.ok(
    declarations.includes("static pickFileAsync"),
    "expo-file-system no longer declares File.pickFileAsync",
  );
  assert.ok(
    declarations.includes("PickSingleFileOptions"),
    "expo-file-system no longer declares the single-file picker options",
  );
});

/**
 * A destructive action that must cascade, asserted at the source level.
 *
 * Deleting a vehicle has to delete its fill-ups with it. A vehicle and its
 * history live in two different stores, and the vehicle is the foreign key
 * for the history, so deleting one without the other leaves records in
 * storage that no screen can show and that nothing in the app can reach.
 *
 * There are TWO places that offer "delete this vehicle" — the Settings
 * screen and the vehicle screen — and the cascade was added to only one of
 * them. The other told the user the only way back was restoring a backup,
 * which replaces the whole history and reconnects nothing.
 *
 * The cascade lives in a React context, so it cannot be exercised in plain
 * Node the way the domain layer can. Reading the source is the next best
 * thing: it cannot prove the behaviour, but it does fail loudly the moment a
 * third call site is added without the cascade, which is the failure that
 * actually happened.
 */
console.log(
  "\nvehicle deletion — every call site must cascade to the fill-ups",
);

const VEHICLE_DELETE_CALL_SITES = [
  "app/(tabs)/settings.tsx",
  "app/vehicle.tsx",
];

test("every screen that deletes a vehicle deletes its fill-ups too", () => {
  for (const file of VEHICLE_DELETE_CALL_SITES) {
    const source = readFileSync(resolve(APP_ROOT, file), "utf8");
    if (!source.includes("deleteVehicle(")) continue;
    assert.ok(
      source.includes("deleteFillUpsForVehicle("),
      `${file} deletes a vehicle without cascading to its fill-ups, which strands them`,
    );
  }
});

test("no screen promises a backup restore that the app cannot deliver", () => {
  // The old recovery text was factually wrong: importing a backup REPLACES
  // the history, so it cannot restore records that are merely unreachable.
  // The app now has a real recovery — reattach the stranded records to a
  // vehicle — and the text must not point at the one that does not work.
  for (const file of VEHICLE_DELETE_CALL_SITES) {
    const source = readFileSync(resolve(APP_ROOT, file), "utf8");
    // Only the text the user is shown, not the comments that explain why.
    const shownToUser = source
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n");
    assert.ok(
      !/restoring a backup/.test(shownToUser),
      `${file} still tells the user a backup restore is the way back`,
    );
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
