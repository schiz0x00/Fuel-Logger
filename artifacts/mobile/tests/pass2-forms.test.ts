/**
 * Regression tests for the second full-audit pass over the entry forms:
 * the log form measuring against same-day successors, a recorded grade
 * outside the vehicle's choices, a personal best judged only against
 * earlier tanks, the first-tank caption, and an edit rewriting untouched
 * numbers at their rounded seeds.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-forms.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";

import { convertPricePerUnit, deriveChain, type DerivedFillUp } from "@/utils/analytics";
import {
  bestTrustedEfficiency,
  gradeOptionsForVehicle,
  personalBestJudgement,
  previewCaptionKind,
  resolveStoredFillUpNumbers,
  splitChainAtPosition,
} from "@/utils/formRules";
import { convertDistance, convertVolume } from "@/utils/units";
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
    id: `p2-${seq++}`,
    vehicleId: "v1",
    unitSystem: "imperial",
    date: "2026-01-01",
    volume: 10,
    pricePerUnit: 3.5,
    totalCost: 35,
    notes: "",
    ...partial,
  };
}

function derived(partial: Partial<DerivedFillUp>): DerivedFillUp {
  const fillUp = f({ odometer: partial.odometer ?? 0 });
  return {
    fillUp,
    odometer: fillUp.odometer,
    volume: fillUp.volume,
    litres: fillUp.volume,
    pricePerUnit: fillUp.pricePerUnit,
    effectivePricePerUnit: fillUp.pricePerUnit,
    efficiency: null,
    distance: null,
    consumed: null,
    isFullTank: true,
    isAnomaly: false,
    anomalyReason: null,
    timestamp: 0,
    ...partial,
  };
}

console.log("\nD1 — a fill-up is measured against its predecessors in chain order, not by date alone");

test("editing the earlier of two same-day fill-ups is not blocked by its successor", () => {
  // Two full tanks on 2026-01-02 at 1,000 and 1,100. By date alone (<=) the
  // 1,100 record counted as "before" the edit, so fixing only the volume of
  // the 1,000 record read "Lower than your last reading of 1,100".
  const earlier = f({ odometer: 1000, date: "2026-01-02" });
  const later = f({ odometer: 1100, date: "2026-01-02" });
  const chain = deriveChain(
    [f({ odometer: 800, date: "2026-01-01" }), earlier, later],
    "imperial",
  );
  const others = chain.filter((d) => d.fillUp.id !== earlier.id);
  const { before, after } = splitChainAtPosition(others, "2026-01-02", 1000);
  assert.deepEqual(
    before.map((d) => d.odometer),
    [800],
    "only the genuinely earlier reading precedes it",
  );
  assert.deepEqual(
    after.map((d) => d.odometer),
    [1100],
    "the same-day successor is after it, by converted odometer",
  );
});

test("editing the later of two same-day fill-ups does see the earlier one", () => {
  const later = f({ odometer: 1100, date: "2026-01-02" });
  const chain = deriveChain(
    [f({ odometer: 1000, date: "2026-01-02" }), later],
    "imperial",
  );
  const others = chain.filter((d) => d.fillUp.id !== later.id);
  const { before } = splitChainAtPosition(others, "2026-01-02", 1100);
  assert.deepEqual(before.map((d) => d.odometer), [1000]);
});

test("a new entry dated today sits after today's earlier reading and before a later one", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-03" }),
      f({ odometer: 1500, date: "2026-01-03" }),
    ],
    "imperial",
  );
  const { before, after } = splitChainAtPosition(chain, "2026-01-03", 1250);
  assert.deepEqual(before.map((d) => d.odometer), [1000]);
  assert.deepEqual(after.map((d) => d.odometer), [1500]);
});

test("a backdated entry before every record has no predecessor, not the last future tank", () => {
  // The old fallback pooled every future record, so the loop ended at the
  // LAST future full tank and measured the backdated entry against it.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-10" }),
      f({ odometer: 1300, date: "2026-01-20" }),
    ],
    "imperial",
  );
  const { before, after } = splitChainAtPosition(chain, "2026-01-01", 800);
  assert.deepEqual(before, [], "nothing precedes a backdated-earliest entry");
  assert.equal(after.length, 2, "every stored record is after it");
});

console.log("\nD6 — a recorded grade outside the vehicle's choices is still offered");

test("a premium grade on a diesel vehicle appears as an option", () => {
  // seededGrade returns the recorded grade unconditionally, but the control
  // offered only the vehicle's grades, so nothing read as selected.
  const options = gradeOptionsForVehicle("diesel", "premium");
  assert.ok(options.some((o) => o.key === "premium"), "the recorded grade is offered");
  assert.ok(options.some((o) => o.key === "diesel"), "the vehicle's own grade stays");
  assert.ok(options.some((o) => o.key === "any"), "and 'any' stays");
});

test("a grade already among the vehicle's choices is not offered twice", () => {
  const options = gradeOptionsForVehicle("diesel", "diesel");
  assert.equal(options.filter((o) => o.key === "diesel").length, 1);
  const petrol = gradeOptionsForVehicle("gasoline", "premium");
  assert.equal(petrol.filter((o) => o.key === "premium").length, 1);
  assert.equal(gradeOptionsForVehicle("e85", "any").filter((o) => o.key === "any").length, 1);
});

console.log("\nD7 — a personal best is judged against every other trusted reading");

test("a later, better tank stops an edited earlier tank claiming the record", () => {
  // Before-pool best is 30; a June tank at 35 sits after the edited January
  // one. Judging only against the before-pool celebrated 32 as a record
  // the history had already beaten.
  const others = [
    derived({ efficiency: 30, distance: 300, consumed: 10 }),
    derived({ efficiency: 35, distance: 350, consumed: 10 }),
  ];
  assert.equal(bestTrustedEfficiency(others, true), 35);
});

test("a flagged reading is never the personal best", () => {
  const others = [
    derived({ efficiency: 30, distance: 300, consumed: 10 }),
    derived({ efficiency: 80, distance: 800, consumed: 10, isAnomaly: true, anomalyReason: "history" }),
  ];
  assert.equal(bestTrustedEfficiency(others, true), 30);
  assert.equal(bestTrustedEfficiency([], true), null);
});

test("on a lower-is-better scale the best is the smallest trusted reading", () => {
  const others = [
    derived({ efficiency: 9, distance: 500, consumed: 45 }),
    derived({ efficiency: 8, distance: 500, consumed: 40 }),
  ];
  assert.equal(bestTrustedEfficiency(others, false), 8);
});

console.log("\nD7 (re-derived) — a personal best is judged against the chain with the entered values in place");

test("editing a middle tank's odometer so its successor improves past it does not claim a personal best", () => {
  // Metric, lower is better. The successor's old figure was 6.0 (30 L over
  // 500 km); editing the middle tank's odometer down from 10,500 to 10,400
  // gives it 5.5 (22 L over 400 km) — better than that old 6.0, so judging
  // against the pre-edit chain celebrated a record. But the same edit
  // stretches the successor's interval to 600 km, improving it to 5.0, past
  // the edited tank. Judged against the chain re-derived with the entered
  // values, 5.5 does not beat 5.0 and no record is claimed.
  const first = f({ unitSystem: "metric", date: "2026-01-01", odometer: 10000, volume: 40 });
  const successor = f({ unitSystem: "metric", date: "2026-02-01", odometer: 11000, volume: 30 });
  const candidate = f({ unitSystem: "metric", date: "2026-01-15", odometer: 10400, volume: 22 });
  const judgement = personalBestJudgement({
    others: [first, successor],
    candidate,
    higher: false,
    unitSystem: "metric",
  });
  assert.ok(judgement.candidateEfficiency !== null);
  assert.ok(Math.abs(judgement.candidateEfficiency - 5.5) < 1e-9);
  assert.ok(judgement.previousBest !== null);
  assert.ok(
    Math.abs(judgement.previousBest - 5.0) < 1e-9,
    "the best to beat is the successor's re-derived 5.0, not its pre-edit 6.0",
  );
  assert.equal(judgement.isPersonalBest, false);
});

test("a genuinely best new tank still claims a personal best against the re-derived chain", () => {
  const first = f({ unitSystem: "metric", date: "2026-01-01", odometer: 10000, volume: 40 });
  const second = f({ unitSystem: "metric", date: "2026-01-15", odometer: 10400, volume: 40 });
  const candidate = f({ unitSystem: "metric", date: "2026-02-01", odometer: 10800, volume: 20 });
  const judgement = personalBestJudgement({
    others: [first, second],
    candidate,
    higher: false,
    unitSystem: "metric",
  });
  assert.ok(judgement.candidateEfficiency !== null);
  assert.ok(Math.abs(judgement.candidateEfficiency - 5.0) < 1e-9);
  assert.ok(judgement.previousBest !== null);
  assert.ok(Math.abs(judgement.previousBest - 10.0) < 1e-9);
  assert.equal(judgement.isPersonalBest, true);
});

console.log("\nD8 — 'first full tank' only when there is no measured predecessor");

test("no average and no predecessor full tank is the first tank", () => {
  assert.equal(
    previewCaptionKind({ average: null, hasFullTankPredecessor: false }),
    "first-tank",
  );
});

test("no average but a predecessor full tank is not the first tank", () => {
  // The second and third tanks have no trusted average yet (three measured
  // intervals make a usual), but calling them the first on record is false.
  assert.equal(
    previewCaptionKind({ average: null, hasFullTankPredecessor: true }),
    "usual-not-established",
  );
});

test("with a trusted average the caption is a comparison", () => {
  assert.equal(
    previewCaptionKind({ average: 30, hasFullTankPredecessor: true }),
    "comparison",
  );
});

console.log("\nD15 — an untouched edit writes the stored numbers back exactly");

test("an untouched decimal odometer survives a save in the same unit system", () => {
  // 45,000.3 seeded at 0 decimals shows 45,000; saving an unrelated change
  // used to rewrite the stored value to the rounded seed.
  const result = resolveStoredFillUpNumbers({
    stored: { odometer: 45000.3, volume: 12.3456, pricePerUnit: 3.4999, unitSystem: "imperial" },
    seed: { odometer: 45000, volume: 12.346, pricePerUnit: 3.4999 },
    entered: { odometer: 45000, volume: 12.346, pricePerUnit: 3.4999 },
    displayUnitSystem: "imperial",
  });
  assert.equal(result.odometer, 45000.3);
  assert.equal(result.volume, 12.3456);
  assert.equal(result.pricePerUnit, 3.4999);
  assert.equal(result.unitSystem, "imperial");
});

test("an untouched cross-unit edit keeps the stored values and the record's unit system", () => {
  // Logged in kilometres, edited while the app shows miles: nothing touched,
  // so nothing may be converted, rounded or retagged.
  const stored = { odometer: 45000.3, volume: 47.312, pricePerUnit: 1.5199, unitSystem: "metric" as const };
  const seed = {
    odometer: Math.round(convertDistance(stored.odometer, "metric", "imperial")),
    volume: Math.round(convertVolume(stored.volume, "metric", "imperial") * 1000) / 1000,
    pricePerUnit:
      Math.round(convertPricePerUnit(stored.pricePerUnit, "metric", "imperial") * 10000) / 10000,
  };
  const result = resolveStoredFillUpNumbers({
    stored,
    seed,
    entered: { ...seed },
    displayUnitSystem: "imperial",
  });
  assert.equal(result.odometer, stored.odometer, "exact stored kilometres, not the rounded miles");
  assert.equal(result.volume, stored.volume);
  assert.equal(result.pricePerUnit, stored.pricePerUnit);
  assert.equal(result.unitSystem, "metric", "the record keeps its own unit system");
});

test("one touched field stores the typed value and converts the untouched ones exactly once", () => {
  // A record has one unit system. Touching the volume retags the record to
  // the display system, so the untouched odometer and price must arrive
  // there converted from the stored values — not from their rounded seeds.
  const stored = { odometer: 45000.3, volume: 47.312, pricePerUnit: 1.5199, unitSystem: "metric" as const };
  const seed = {
    odometer: Math.round(convertDistance(stored.odometer, "metric", "imperial")),
    volume: Math.round(convertVolume(stored.volume, "metric", "imperial") * 1000) / 1000,
    pricePerUnit:
      Math.round(convertPricePerUnit(stored.pricePerUnit, "metric", "imperial") * 10000) / 10000,
  };
  const result = resolveStoredFillUpNumbers({
    stored,
    seed,
    entered: { odometer: seed.odometer, volume: 13.5, pricePerUnit: seed.pricePerUnit },
    displayUnitSystem: "imperial",
  });
  assert.equal(result.volume, 13.5, "the touched field stores what was typed");
  assert.equal(result.odometer, convertDistance(stored.odometer, "metric", "imperial"));
  assert.equal(result.pricePerUnit, convertPricePerUnit(stored.pricePerUnit, "metric", "imperial"));
  assert.equal(result.unitSystem, "imperial", "the record is retagged with the edited fields");
});

test("all touched fields store exactly what was typed in the display system", () => {
  const result = resolveStoredFillUpNumbers({
    stored: { odometer: 45000.3, volume: 47.312, pricePerUnit: 1.5199, unitSystem: "metric" },
    seed: { odometer: 27962, volume: 12.5, pricePerUnit: 5.7498 },
    entered: { odometer: 28000, volume: 13, pricePerUnit: 5.8 },
    displayUnitSystem: "imperial",
  });
  assert.deepEqual(result, {
    odometer: 28000,
    volume: 13,
    pricePerUnit: 5.8,
    unitSystem: "imperial",
  });
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
