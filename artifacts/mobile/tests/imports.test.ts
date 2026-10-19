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
import { existsSync } from "node:fs";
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

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
