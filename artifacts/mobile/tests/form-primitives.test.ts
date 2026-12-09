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

const SCREENS = ["app/log.tsx", "app/trip.tsx", "app/vehicle.tsx", "app/maintenance.tsx"];
// Everything components/form.tsx exports. SheetBar is deliberately still
// local to app/log.tsx and app/trip.tsx, so it is left out on purpose.
const LOCAL_PRIMITIVES = [
  "Field",
  "FieldGroup",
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
    // Both declaration shapes: a copy written as an arrow function is still
    // a copy, and `function Name(` alone let `const Glyph = () => null`
    // through.
    const declared = LOCAL_PRIMITIVES.filter(
      (name) =>
        new RegExp(`function ${name}\\(`).test(source) ||
        new RegExp(`const ${name}\\s*=`).test(source),
    );
    assert.deepEqual(
      declared,
      [],
      `local form primitives still declared: ${declared.join(", ")}`,
    );
  });
}

test("components/form.tsx exports each shared primitive", () => {
  const source = readFileSync(join(APP_ROOT, "components/form.tsx"), "utf8");
  const missing = SHARED_PRIMITIVES.filter(
    (name) =>
      !new RegExp(`export function ${name}\\(`).test(source) &&
      !new RegExp(`export const ${name}\\s*=`).test(source),
  );
  assert.deepEqual(missing, [], `not exported from components/form.tsx: ${missing.join(", ")}`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
