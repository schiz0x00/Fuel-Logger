/**
 * Tests that the build toolchain's transitive dependencies still work the
 * way their parents call them.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/toolchain.test.ts
 *
 * pnpm-workspace.yaml pins patched versions of vulnerable transitive
 * packages. A pin that crosses a major its parent did not ask for installs
 * cleanly, typechecks, passes every test of the app's own code — and breaks
 * the parent at the moment it is used. Two did:
 *
 *  - @xmldom/xmldom 0.9 under @expo/plist, which calls parseFromString(xml)
 *    with no MIME type. 0.9 throws on that, so `expo prebuild --platform
 *    ios` died reading Info.plist and no iOS build could be produced.
 *  - decode-uri-component 0.5 (ESM, default export) under query-string,
 *    which require()s it as a function, so queryString.parse threw.
 *
 * Neither is the app's code, so nothing else here would notice. These call
 * each parent the way the toolchain does, resolved from where the toolchain
 * resolves it.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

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
const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

/** A require() rooted at an installed package, as that package would resolve. */
function requireFrom(from: NodeRequire, name: string): NodeRequire {
  return createRequire(from.resolve(`${name}/package.json`));
}

console.log("\nPinned transitive dependencies still serve their parents");

test("@expo/plist can read an Info.plist (iOS prebuild depends on it)", () => {
  const configPlugins = requireFrom(requireFrom(require, "expo"), "@expo/config-plugins");
  const plist = configPlugins("@expo/plist") as {
    default?: { parse(xml: string): unknown };
    parse?(xml: string): unknown;
  };
  const parse = plist.default?.parse ?? plist.parse;
  assert.ok(parse, "@expo/plist no longer exposes parse");
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    "<key>CFBundleName</key><string>Fuel Logger</string>",
    "<key>UIBackgroundModes</key><array/>",
    "</dict></plist>",
  ].join("\n");
  // The parser returns a prototype-less object; compare its own entries.
  assert.deepEqual(
    { ...(parse(xml) as Record<string, unknown>) },
    { CFBundleName: "Fuel Logger", UIBackgroundModes: [] },
  );
});

test("query-string, as expo-router resolves it, can parse an encoded query", () => {
  const queryString = requireFrom(require, "expo-router")("query-string") as {
    parse(query: string): Record<string, unknown>;
    stringify(value: Record<string, unknown>): string;
  };
  assert.deepEqual({ ...queryString.parse("id=a%20b&n=1") }, { id: "a b", n: "1" });
  assert.equal(queryString.stringify({ id: "a b" }), "id=a%20b");
});

console.log("\nLocal config plugins");

test("every local plugin app.json names exists and exports a function", () => {
  const appJson = JSON.parse(readFileSync(resolve(APP_ROOT, "app.json"), "utf8")) as {
    expo: { plugins: (string | [string, unknown])[] };
  };
  const local = appJson.expo.plugins
    .map((entry) => (typeof entry === "string" ? entry : entry[0]))
    .filter((name) => name.startsWith("./"));
  assert.ok(local.includes("./plugins/withGradleHeap"), "the Gradle heap plugin is not registered");
  for (const name of local) {
    const file = resolve(APP_ROOT, `${name}.js`);
    assert.ok(existsSync(file), `${name} is named in app.json but ${file} does not exist`);
    assert.equal(typeof require(file), "function", `${name} does not export a plugin function`);
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
