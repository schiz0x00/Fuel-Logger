/**
 * Tests that the form primitives live in one place.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/form-primitives.test.ts
 *
 * The primitives were implemented several times over — Field four times,
 * FieldGroup/FieldRow twice, FormGroup/ActionRow/Glyph twice — and two copies
 * of a component are two chances for them to disagree. This reads the screens'
 * source for a local declaration of any of them and checks that
 * components/form.tsx exports each shared primitive, so a fifth copy cannot
 * appear without this failing.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

const SCREENS = [
  "app/log.tsx",
  "app/trip.tsx",
  "app/vehicle.tsx",
  "app/maintenance.tsx",
  "app/(tabs)/settings.tsx",
];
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

for (const screen of SCREENS) {
  test(`${relative(APP_ROOT, join(APP_ROOT, screen))} declares no local form primitive`, () => {
    const source = readFileSync(join(APP_ROOT, screen), "utf8");
    // Every declaration shape: a copy written as an arrow function is still
    // a copy, and `function Name(` alone let `const Glyph = () => null`
    // through — as would a generic `function Field<T>(...)` or a
    // `let`/`var` declaration, which the narrower patterns missed.
    const declared = LOCAL_PRIMITIVES.filter((name) =>
      new RegExp(
        `(?:function|const|let|var)\\s+${name}(?:\\s*<[^>]*>)?\\s*[(=]`,
      ).test(source),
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
    assert.ok(importMatch, `${screen} must import from "@/components/form"`);
    const imported = new Set(
      (importMatch[1] ?? "")
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0])
        .filter((part): part is string => part !== undefined && part !== ""),
    );
    const body = source.replace(importMatch[0], "");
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
    (name) =>
      !new RegExp(
        `export (?:function|const|let|var)\\s+${name}(?:\\s*<[^>]*>)?\\s*[(=]`,
      ).test(source),
  );
  assert.deepEqual(missing, [], `not exported from components/form.tsx: ${missing.join(", ")}`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
