/**
 * Tests that every glyph the app hands to Feather is one Feather has.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/icons.test.ts
 *
 * Android and web draw icons with Feather, and an unknown Feather name renders
 * as a "?" box with no warning. iOS draws SF Symbols, so a name that only
 * exists there (the dashboard's vehicle switcher shipped as a bare "car")
 * looks right on the simulator and broken everywhere else. This reads the
 * screens' source for every non-iOS glyph and checks it against the glyph map
 * of the installed Feather font.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";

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

const vectorIcons = dirname(require.resolve("@expo/vector-icons/package.json"));
const feather = new Set(
  Object.keys(
    JSON.parse(
      readFileSync(
        join(vectorIcons, "build/vendor/react-native-vector-icons/glyphmaps/Feather.json"),
        "utf8",
      ),
    ),
  ),
);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

/**
 * Every place a Feather name is written: the non-iOS half of a
 * `Platform.select`, an `{ ios, android }` pair, a bare `Glyph` constant, a
 * bare `icon`/`name` prop, and the Feather argument of the screens'
 * `sym(sf, feather)` helpers. Route names in `_layout.tsx` files are also
 * `name="..."` and are skipped as routes — the tab bar layout is the one
 * exception, read separately below for its `android:` glyph names only.
 */
const PATTERNS = [
  /default:\s*"([a-z0-9.-]+)"/g,
  /android:\s*"([a-z0-9.-]+)"/g,
  /Glyph\s*=\s*"([a-z0-9.-]+)"/g,
  /\b(?:icon|name|glyph)=\{?"([a-z0-9.-]+)"/g,
  /\b(?:icon|glyph):\s*"([a-z0-9.-]+)"/g,
  /\b(?:sym|icon|iconName)\(\s*"[^"]+",\s*"([^"]+)"\s*\)/g,
  // The one-argument `iconName("…")` of components/stats-Deco takes a Feather
  // name outright — there is no second, feather half for the pattern above to
  // capture, so an SF Symbol name passed there reached Feather unchanged and
  // rendered as a "?" box on Android and web.
  /\biconName\(\s*"([a-z0-9.-]+)"\s*\)/g,
];

test("every glyph drawn on Android and web exists in Feather", () => {
  const unknown: string[] = [];
  const files = [
    ...sourceFiles(join(APP_ROOT, "app")),
    ...sourceFiles(join(APP_ROOT, "components")),
  ].filter((f) => !f.endsWith("_layout.tsx"));
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const pattern of PATTERNS) {
      for (const match of source.matchAll(pattern)) {
        if (!feather.has(match[1])) {
          const line = source.slice(0, match.index).split("\n").length;
          unknown.push(`${relative(APP_ROOT, file)}:${line} "${match[1]}"`);
        }
      }
    }
  }
  // The tab bar layout is skipped above because its route names are also
  // `name="..."`, but its tab specs carry the Android glyphs under
  // `android:` — those are glyphs, routes are not, so only that one key
  // is read from that one file.
  const tabLayout = join(APP_ROOT, "app/(tabs)/_layout.tsx");
  const tabSource = readFileSync(tabLayout, "utf8");
  for (const match of tabSource.matchAll(/android:\s*"([a-z0-9.-]+)"/g)) {
    if (!feather.has(match[1])) {
      const line = tabSource.slice(0, match.index).split("\n").length;
      unknown.push(`app/(tabs)/_layout.tsx:${line} "${match[1]}"`);
    }
  }
  assert.deepEqual(unknown, [], `not Feather glyphs:\n       ${unknown.join("\n       ")}`);
});

test("every bare icon name is mapped to an SF Symbol or is an SF name itself", () => {
  // A bare name handed to Icon (directly, or through Button/EmptyState/FAB/
  // DecoIcon) is looked up in the Feather-to-SF map on iOS, and a name that
  // is neither a key of that map nor an SF Symbol name itself — SF names
  // carry a dot, like "exclamationmark.circle" — reaches SymbolView
  // unchanged and renders as nothing. "alert-circle" shipped exactly that
  // way into the legal empty state. Keys are read from the map's own
  // source, so this fails when a new bare name arrives without its entry.
  const uiSource = readFileSync(join(APP_ROOT, "components/ui.tsx"), "utf8");
  const mapStart = uiSource.indexOf("const SF_SYMBOL_BY_FEATHER");
  const mapEnd = uiSource.indexOf("\n};", mapStart);
  assert.ok(
    mapStart >= 0 && mapEnd > mapStart,
    "SF_SYMBOL_BY_FEATHER not found in components/ui.tsx",
  );
  const sfKeys = new Set(
    [...uiSource.slice(mapStart, mapEnd).matchAll(/^\s*(?:"([^"]+)"|([A-Za-z0-9_-]+)):/gm)].map(
      (m) => m[1] ?? m[2],
    ),
  );

  // The same bare-literal shapes the Feather test collects, minus the
  // already-resolved pairs (`sym(sf, feather)`, Platform.select halves,
  // `android:` values), which never reach the map as a bare name.
  const BARE_PATTERNS = [
    /\b(?:icon|name|glyph)=\{?"([a-z0-9.-]+)"/g,
    /\b(?:icon|glyph):\s*"([a-z0-9.-]+)"/g,
    /Glyph\s*=\s*"([a-z0-9.-]+)"/g,
  ];

  const missing: string[] = [];
  const files = [
    ...sourceFiles(join(APP_ROOT, "app")),
    ...sourceFiles(join(APP_ROOT, "components")),
  ].filter((f) => !f.endsWith("_layout.tsx"));
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const pattern of BARE_PATTERNS) {
      for (const match of source.matchAll(pattern)) {
        const name = match[1];
        if (!sfKeys.has(name) && !name.includes(".")) {
          const line = source.slice(0, match.index).split("\n").length;
          missing.push(`${relative(APP_ROOT, file)}:${line} "${name}"`);
        }
      }
    }
  }
  assert.deepEqual(
    missing,
    [],
    `bare icon names with no SF Symbol mapping:\n       ${missing.join("\n       ")}`,
  );
});

test("every iOS tab-bar glyph is an SF Symbol the installed types declare", () => {
  // The tab specs are typed SFSymbol now, so a typo fails typecheck; this
  // reads the installed declaration text so the names are also pinned
  // against the union itself, in case the tab specs ever leave that type.
  const tabSource = readFileSync(join(APP_ROOT, "app/(tabs)/_layout.tsx"), "utf8");
  const names = [
    ...tabSource.matchAll(/\bios(?:Selected)?:\s*"([^"]+)"/g),
  ].map((m) => m[1]);
  assert.ok(names.length > 0, "no iOS tab glyphs found in the tab layout");
  // expo-symbols does not export ./package.json, so its entry point locates
  // the package root (build/index.js), and sf-symbols-typescript — the
  // package its SFSymbol type is re-exported from — sits beside it.
  const symbolsRoot = dirname(dirname(require.resolve("expo-symbols")));
  const declarationPath = join(symbolsRoot, "../sf-symbols-typescript/dist/index.d.ts");
  assert.ok(
    existsSync(declarationPath),
    `installed SFSymbol declaration not found at ${declarationPath}`,
  );
  const declaration = readFileSync(declarationPath, "utf8");
  const unknown = names.filter((name) => !declaration.includes(`'${name}'`));
  assert.deepEqual(unknown, [], `not SF Symbol names:\n       ${unknown.join("\n       ")}`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
