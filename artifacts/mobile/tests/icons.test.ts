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
/**
 * Every string literal in a ternary BRANCH of an `icon=` / `name=` /
 * `glyph=` prop expression (`icon={cond ? "check" : "share-2"}`), with its
 * offset in the source. A pattern that requires the quote to follow `=` or
 * `={` sees neither branch of a ternary, so a bogus glyph there rendered
 * "?" on Android/web and passed every guard. Resolved pairs are not
 * branches: the SF half of `sym(sf, feather)`, a `Platform.select` call and
 * an `ios:` value are removed first (the patterns below already check the
 * halves that reach Feather), as is the condition, whose literals compare
 * rather than draw.
 */
function propExpressionLiterals(source: string): { value: string; index: number }[] {
  const found: { value: string; index: number }[] = [];
  const propRe = /\b(?:icon|name|glyph)\s*=\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = propRe.exec(source)) !== null) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let state: "code" | "single" | "double" | "template" = "code";
    let end = -1;
    for (let i = open; i < source.length; i++) {
      const ch = source[i];
      if (state === "code") {
        if (ch === "'") state = "single";
        else if (ch === '"') state = "double";
        else if (ch === "`") state = "template";
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      } else if (ch === "\\") {
        i++;
      } else if (
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch === "`")
      ) {
        state = "code";
      }
    }
    if (end === -1) continue;
    // Strip resolved pairs and Platform.select calls (same length, so
    // offsets still index the source), then take the text after the first
    // top-level `?` — both branches, nested ternaries included.
    let expr = source.slice(open, end + 1);
    const blank = (from: number, to: number) => {
      expr =
        expr.slice(0, from) +
        expr.slice(from, to).replace(/[^\n]/g, " ") +
        expr.slice(to);
    };
    for (const pair of expr.matchAll(/\b(?:sym|icon|iconName)\(\s*"[^"]+",\s*"[^"]+"\s*\)/g)) {
      blank(pair.index, pair.index + pair[0].length);
    }
    for (const sel of expr.matchAll(/Platform\.select\s*\(/g)) {
      let d = 0;
      let s: "code" | "single" | "double" | "template" = "code";
      const parenOpen = sel.index + sel[0].length - 1;
      for (let i = parenOpen; i < expr.length; i++) {
        const ch = expr[i];
        if (s === "code") {
          if (ch === "'") s = "single";
          else if (ch === '"') s = "double";
          else if (ch === "`") s = "template";
          else if (ch === "(") d++;
          else if (ch === ")") {
            d--;
            if (d === 0) {
              blank(sel.index, i + 1);
              break;
            }
          }
        } else if (ch === "\\") {
          i++;
        } else if (
          (s === "single" && ch === "'") ||
          (s === "double" && ch === '"') ||
          (s === "template" && ch === "`")
        ) {
          s = "code";
        }
      }
    }
    for (const iosPair of expr.matchAll(/\bios(?:Selected)?:\s*"[^"]+"/g)) {
      blank(iosPair.index, iosPair.index + iosPair[0].length);
    }
    // The first top-level `?` (outside any nested bracket, string already
    // blanked only for pairs — scan skipping literals here).
    let nest = 0;
    let branchAt = -1;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const close = ch;
        i++;
        while (i < expr.length && expr[i] !== close) {
          if (expr[i] === "\\") i++;
          i++;
        }
        continue;
      }
      if (ch === "{" || ch === "(" || ch === "[") nest++;
      else if (ch === "}" || ch === ")" || ch === "]") nest--;
      else if (ch === "?" && nest === 1 && expr[i + 1] !== "?") {
        branchAt = i + 1;
        break;
      }
    }
    if (branchAt === -1) continue;
    const branches = expr.slice(branchAt);
    for (const lit of branches.matchAll(/"([^"]+)"/g)) {
      found.push({ value: lit[1], index: open + branchAt + lit.index });
    }
    for (const lit of branches.matchAll(/'([^']+)'/g)) {
      found.push({ value: lit[1], index: open + branchAt + lit.index });
    }
  }
  return found;
}

test("glyph literals in a ternary prop expression are extracted, both branches", () => {
  const snippet = `icon={saved ? "check" : "share-2"}`;
  assert.deepEqual(
    propExpressionLiterals(snippet).map((l) => l.value),
    ["check", "share-2"],
    "neither ternary branch may escape the glyph checks",
  );
});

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
    for (const lit of propExpressionLiterals(source)) {
      if (/^[a-z0-9.-]+$/.test(lit.value) && !feather.has(lit.value)) {
        const line = source.slice(0, lit.index).split("\n").length;
        unknown.push(`${relative(APP_ROOT, file)}:${line} "${lit.value}"`);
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
    const seen = new Set<string>();
    const consider = (name: string, index: number) => {
      if (!/^[a-z0-9.-]+$/.test(name)) return;
      if (sfKeys.has(name) || name.includes(".")) return;
      const line = source.slice(0, index).split("\n").length;
      const entry = `${relative(APP_ROOT, file)}:${line} "${name}"`;
      if (!seen.has(entry)) {
        seen.add(entry);
        missing.push(entry);
      }
    };
    for (const pattern of BARE_PATTERNS) {
      for (const match of source.matchAll(pattern)) {
        consider(match[1], match.index);
      }
    }
    for (const lit of propExpressionLiterals(source)) {
      consider(lit.value, lit.index);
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
