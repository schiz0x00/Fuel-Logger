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
import { readdirSync, readFileSync, statSync } from "node:fs";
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
 * `name="..."` and are skipped.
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
  assert.deepEqual(unknown, [], `not Feather glyphs:\n       ${unknown.join("\n       ")}`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
