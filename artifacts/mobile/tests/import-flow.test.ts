/**
 * Tests for the import source detection and the pure import flow.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/import-flow.test.ts
 * (from artifacts/mobile)
 *
 * Each test names the failure it pins down. The sheet offers one box for two
 * very different files — a JSON backup and a fuel-history CSV — and routes by
 * the text itself, so the routing has to be boring: a backup misread as CSV
 * is shredded, and a CSV misread as a backup is refused with no explanation.
 */

import assert from "node:assert/strict";

import { deriveChain } from "@/utils/analytics";
import { buildCsv } from "@/utils/csv";
import { parseFuelCsv } from "@/utils/csvImport";
import { detectImportKind } from "@/utils/importSource";
import type { FillUp } from "@/types";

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

let seq = 0;
function f(partial: Partial<FillUp> & { odometer: number }): FillUp {
  return {
    id: `i${seq++}`,
    vehicleId: "v1",
    unitSystem: "metric",
    date: "2026-01-01",
    volume: 40,
    pricePerUnit: 1.5,
    totalCost: 60,
    notes: "",
    ...partial,
  };
}

console.log("\nSource detection — the first character decides the route");

test("a JSON object is a backup, pasted or picked", () => {
  assert.equal(detectImportKind('{"fillUps":[]}'), "backup");
});

test("a JSON array is a backup", () => {
  assert.equal(detectImportKind("[1,2,3]"), "backup");
});

test("leading whitespace and a BOM do not hide a backup", () => {
  // Editors and file pickers hand back text with a BOM or a stray newline in
  // front of it. Routing on the literal first byte would send a real backup
  // to the CSV reader, which reports it as missing every column.
  assert.equal(detectImportKind("﻿{\"fillUps\":[]}"), "backup");
  assert.equal(detectImportKind("  \n\t{\"fillUps\":[]}"), "backup");
  assert.equal(detectImportKind("﻿  [1]"), "backup");
});

test("blank text is empty, not a CSV with no rows", () => {
  assert.equal(detectImportKind(""), "empty");
  assert.equal(detectImportKind("  \n\t "), "empty");
  assert.equal(detectImportKind("﻿"), "empty");
});

test("anything else is treated as CSV text for the CSV reader to judge", () => {
  assert.equal(detectImportKind("Date,Odometer,Volume\n2026-01-01,1000,40\n"), "csv");
  assert.equal(detectImportKind("﻿Date,Odometer,Volume\n"), "csv");
  assert.equal(detectImportKind("hello"), "csv");
});

console.log("\nThe pure flow — export, detect, import, re-import");

test("an exported history detects as csv and imports whole into an empty device", () => {
  // The app's own spreadsheet is the file a user is most likely to hand back
  // to it. It must be recognised as CSV, and every row must survive the trip
  // into a device that has nothing yet.
  const originals = [
    f({ date: "2026-01-01", odometer: 10000, volume: 40.123, pricePerUnit: 1.5, totalCost: 60.18, station: "Shell" }),
    f({ date: "2026-01-15", odometer: 10400, volume: 38, pricePerUnit: 1.5, totalCost: 57, station: "Shell" }),
    f({ date: "2026-02-01", odometer: 10800, volume: 41.5, pricePerUnit: 1.52, totalCost: 63.08 }),
  ];
  const csv = buildCsv(deriveChain(originals, "metric"), "metric", "USD");
  assert.equal(detectImportKind(csv), "csv");

  const intoEmpty = parseFuelCsv(csv, {
    targetVehicleId: "v1",
    knownVehicleIds: ["v1"],
    fallbackUnitSystem: "imperial",
    existing: [],
  });
  assert.ok(intoEmpty.ok, intoEmpty.ok ? "" : intoEmpty.error);
  if (!intoEmpty.ok) return;
  assert.equal(intoEmpty.fillUps.length, originals.length);
  assert.equal(intoEmpty.rejected.length, 0);
});

test("importing that export into the same device adds nothing — all duplicates", () => {
  // A re-import must merge into the history it came from, not double it. The
  // stored records carry different ids than the deterministic CSV ids, so
  // this pins the tolerance-based duplicate check on the whole flow.
  const originals = [
    f({ date: "2026-01-01", odometer: 10000, volume: 40.123, pricePerUnit: 1.5, totalCost: 60.18 }),
    f({ date: "2026-01-15", odometer: 10400, volume: 38, pricePerUnit: 1.5, totalCost: 57 }),
  ];
  const csv = buildCsv(deriveChain(originals, "metric"), "metric", "USD");
  assert.equal(detectImportKind(csv), "csv");

  const intoSame = parseFuelCsv(csv, {
    targetVehicleId: "v1",
    knownVehicleIds: ["v1"],
    fallbackUnitSystem: "metric",
    existing: originals,
  });
  assert.ok(intoSame.ok, intoSame.ok ? "" : intoSame.error);
  if (!intoSame.ok) return;
  assert.equal(intoSame.fillUps.length, 0);
  assert.equal(intoSame.summary.duplicateCount, originals.length);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
