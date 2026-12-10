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

test("minimatch, as @expo/fingerprint resolves it, can expand a brace pattern", () => {
  // minimatch 10 calls brace-expansion's named `expand`. A 2.x pin under it
  // installed cleanly and threw on the first `{a,b}` pattern.
  const fingerprint = requireFrom(requireFrom(require, "expo"), "@expo/fingerprint");
  const { minimatch } = fingerprint("minimatch") as {
    minimatch(path: string, pattern: string): boolean;
  };
  assert.equal(minimatch("index.ts", "*.{ts,tsx}"), true);
  assert.equal(minimatch("index.js", "*.{ts,tsx}"), false);
});

test("the Xcode project writer can still mint ids and read plists", () => {
  // `xcode` asks for uuid ^7 and is given 11, and its plist reader asks for
  // xmldom ^0.9 and is given 0.8: both pins are outside the parent's range
  // and work only because of how they are called (a named `v4`, and a MIME
  // type passed to parseFromString). This is the call, so a future pin
  // that breaks it fails here and not in an iOS build.
  const xcode = requireFrom(
    requireFrom(requireFrom(require, "expo"), "@expo/config-plugins"),
    "xcode",
  );
  const uuid = xcode("uuid") as { v4(): string };
  assert.match(uuid.v4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const simplePlist = requireFrom(xcode, "simple-plist");
  const plist = simplePlist("plist") as { parse(xml: string): unknown };
  assert.deepEqual(
    { ...(plist.parse(
      '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>A</key><string>b</string></dict></plist>',
    ) as Record<string, unknown>) },
    { A: "b" },
  );
});

test("@expo/ngrok can mint a uuid the way ngrok asks for it", () => {
  // ngrok asks for uuid ^3.3.2 and is given 11; it works only because
  // ngrok does `const uuid = require("uuid")` and calls uuid.v4() on the
  // namespace (index.js), and 11's CJS build still exposes that property.
  // Resolve uuid from ngrok's own location, as ngrok would.
  const ngrokRequire = requireFrom(require, "@expo/ngrok");
  const uuid = ngrokRequire("uuid") as { v4(): string };
  assert.match(uuid.v4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("esbuild, as tsx resolves it, can transform a line of TypeScript", () => {
  // tsx asks for esbuild ~0.27.0 and is given 0.28.1; it works only
  // because tsx imports esbuild and calls transformSync, an entry point
  // unchanged across 0.25→0.28. tsx lives in the scripts workspace (it is
  // what runs this suite), so resolve it from there, then esbuild from tsx.
  const scriptsRequire = createRequire(resolve(APP_ROOT, "../../scripts/package.json"));
  const tsxRequire = requireFrom(scriptsRequire, "tsx");
  const esbuild = tsxRequire("esbuild") as {
    transformSync(code: string, options: { loader: string }): { code: string };
  };
  const out = esbuild.transformSync("const answer: number = 42;", { loader: "ts" });
  assert.match(out.code, /const answer = 42;/);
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
