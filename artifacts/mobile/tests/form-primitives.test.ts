/**
 * Tests that the form primitives live in one place.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/form-primitives.test.ts
 *
 * The primitives were implemented several times over — Field four times,
 * FieldGroup/FieldRow twice, FormGroup/ActionRow/Glyph twice — and two copies
 * of a component are two chances for them to disagree. This reads every
 * `.tsx` screen under `app/` — walked, not a fixed list, so a new screen is
 * scanned without being added anywhere — for a local declaration of any of
 * them, and checks that components/form.tsx exports each shared primitive, so
 * a fifth copy cannot appear without this failing.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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

const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

/** Every `.tsx` file under `app/`, the same walk imports.test.ts does. */
function collectScreens(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectScreens(full, out);
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out.sort();
}

const SCREENS = collectScreens(join(APP_ROOT, "app")).map((file) =>
  relative(APP_ROOT, file),
);
// Everything components/form.tsx exports.
const LOCAL_PRIMITIVES = [
  "Field",
  "FieldGroup",
  "SheetBar",
  "FieldRow",
  "FieldLabel",
  "Decorative",
  "Note",
  "Checkbox",
  "Chip",
  "InlineAction",
  "StackedField",
  "FormGroup",
  "ActionRow",
  "Glyph",
  "sym",
  "groupSurface",
  "useIconName",
];
const SHARED_PRIMITIVES = LOCAL_PRIMITIVES;

/**
 * Whether `source` declares a local `name`. Every declaration shape: a copy
 * written as an arrow function is still a copy, and `function Name(` alone
 * let `const Glyph = () => null` through — as would a generic
 * `function Field<T>(...)`, a type-annotated
 * `const Field: React.FC<Props> = ...`, a `class Field ...`, or a
 * `let`/`var` declaration, which the narrower patterns missed.
 */
function declaresPrimitive(source: string, name: string): boolean {
  return new RegExp(
    `(?:function|const|let|var|class)\\s+${name}(?:\\s*<[^>]*>)?` +
      `(?:\\s*:[^=\\n]+?)?(?:\\s+extends\\s+[\\w.]+(?:\\s*<[^>]*>)?)?\\s*(?:[(=]|\\{)`,
  ).test(source);
}

for (const screen of SCREENS) {
  test(`${relative(APP_ROOT, join(APP_ROOT, screen))} declares no local form primitive`, () => {
    const source = readFileSync(join(APP_ROOT, screen), "utf8");
    const declared = LOCAL_PRIMITIVES.filter((name) =>
      declaresPrimitive(source, name),
    );
    assert.deepEqual(
      declared,
      [],
      `local form primitives still declared: ${declared.join(", ")}`,
    );
  });

  test(`${relative(APP_ROOT, join(APP_ROOT, screen))} imports every primitive it uses from "@/components/form"`, () => {
    const source = readFileSync(join(APP_ROOT, screen), "utf8");
    const importMatch = source.match(
      /import\s*\{([^}]*)\}\s*from\s*"@\/components\/form";/,
    );
    // A screen that uses no primitive owes no import: most of `app/` has
    // none to make. The assertion that matters is the other direction — a
    // screen that DOES use one must have the shared one in hand.
    const imported = new Set(
      (importMatch?.[1] ?? "")
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0])
        .filter((part): part is string => part !== undefined && part !== ""),
    );
    const body = importMatch ? source.replace(importMatch[0], "") : source;
    // A use is a JSX tag, a call, or (for the value helpers) a bare
    // reference. A screen that inlines a copy's JSX while importing nothing
    // declares no local primitive and passes the test above — this one
    // fails it, because the primitives it uses are not the shared ones.
    const used = LOCAL_PRIMITIVES.filter(
      (name) =>
        new RegExp(`<${name}(?=[\\s/>])`).test(body) ||
        new RegExp(`\\b${name}\\(`).test(body) ||
        name === "groupSurface" && new RegExp(`\\b${name}\\b`).test(body),
    );
    const notImported = used.filter((name) => !imported.has(name));
    assert.deepEqual(
      notImported,
      [],
      `used but not imported from "@/components/form": ${notImported.join(", ")}`,
    );
  });
}

test("components/form.tsx exports each shared primitive", () => {
  const source = readFileSync(join(APP_ROOT, "components/form.tsx"), "utf8");
  const missing = SHARED_PRIMITIVES.filter(
    (name) => !declaresPrimitive(source, name),
  );
  assert.deepEqual(missing, [], `not exported from components/form.tsx: ${missing.join(", ")}`);
});

console.log("\nForm-primitives guard — the declaration shapes it must catch");

test("a type-annotated local copy is caught: const Field: React.FC<Props> =", () => {
  // A colon follows the name here, not `(` or `=`, so a pattern that only
  // allows those two let this copy through while the header claimed every
  // shape was covered.
  const fixture = `const Field: React.FC<Props> = ({ label }) => null;`;
  assert.equal(declaresPrimitive(fixture, "Field"), true);
});

test("a class local copy is caught: class Glyph extends React.Component", () => {
  const fixture = `class Glyph extends React.Component<Props> { render() { return null; } }`;
  assert.equal(declaresPrimitive(fixture, "Glyph"), true);
});

test("an import and a JSX use are not a local declaration", () => {
  const fixture = [
    `import { Field } from "@/components/form";`,
    `const view = <Field label="Name" />;`,
  ].join("\n");
  assert.equal(declaresPrimitive(fixture, "Field"), false);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
