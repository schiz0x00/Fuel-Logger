/**
 * Guards for what the repository shows a visitor: the README's screenshots
 * and the documentation around them.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/publishing.test.ts
 *
 * Each test names the failure it pins down.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { deriveChain } from "@/utils/analytics";
import { normalizeFillUpsWithReport, normalizeSettingsWithReport } from "@/utils/dataValidation";
import { distanceFullLabel, distanceSingularLabel } from "@/utils/units";

import { buildDemoData } from "../scripts/demo-data.mjs";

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

const PROJECT = resolve(__dirname, "..");
const REPO_ROOT = resolve(PROJECT, "../..");

// ─── The demo history behind the screenshots ────────────────────────────────

const TODAY = new Date(2026, 11, 10, 12);
const demo = buildDemoData(TODAY, "light");
const rawFillUps = JSON.parse(demo["@fuel_logger/fillups/v2"]).data as unknown[];
const rawSettings = JSON.parse(demo["@fuel_logger/settings/v2"]).data as Record<string, unknown[]>;

test("the app keeps every record of the demo history it is seeded with", () => {
  // The screenshot script writes this straight into storage. A record the
  // app's own loader would drop means a screenshot of a warning banner, or
  // of a history shorter than the one the script meant to show.
  const fillUps = normalizeFillUpsWithReport(rawFillUps);
  assert.deepEqual(fillUps.rejected, []);
  assert.equal(fillUps.items.length, rawFillUps.length);

  const settings = normalizeSettingsWithReport(rawSettings);
  assert.deepEqual(settings.droppedVehicles, []);
  assert.deepEqual(settings.droppedReminders, []);
  assert.deepEqual(settings.droppedRecords, []);
  assert.deepEqual(settings.droppedTrips, []);
  assert.equal(settings.settings.vehicles.length, rawSettings.vehicles.length);
  assert.equal(settings.settings.trips.length, rawSettings.trips.length);
});

test("the demo history is the same on every run", () => {
  // A generator that drew on Math.random would redraw every chart in the
  // README each time the screenshots were refreshed.
  assert.deepEqual(buildDemoData(TODAY, "light"), demo);
});

test("the demo history has no reading the app would flag", () => {
  // A demo that trips the anomaly detector, or fills a 50-litre tank with
  // 60 litres, advertises a bug the app does not have.
  const settings = normalizeSettingsWithReport(rawSettings).settings;
  const all = normalizeFillUpsWithReport(rawFillUps).items;
  for (const vehicle of settings.vehicles) {
    const own = all.filter((f) => f.vehicleId === vehicle.id);
    assert.ok(own.length >= 8, `${vehicle.name} has a history worth charting`);
    const chain = deriveChain(own, "metric");
    assert.deepEqual(
      chain.filter((entry) => entry.isAnomaly).map((entry) => entry.date),
      [],
    );
    for (const fillUp of own) {
      assert.ok(
        fillUp.volume <= (vehicle.tankSize ?? Infinity),
        `${fillUp.date}: ${fillUp.volume} L does not fit ${vehicle.name}'s tank`,
      );
    }
  }
});

test("the newest demo fill-up is days old, never in the future", () => {
  const dates = normalizeFillUpsWithReport(rawFillUps).items.map((f) => f.date).sort();
  const newest = dates[dates.length - 1];
  assert.ok(newest < "2026-12-10", newest);
  assert.ok(newest >= "2026-12-01", newest);
});

// ─── Copy the screenshots put in front of a reader ──────────────────────────

test("a cost is per kilometer or per mile, never per kilometers", () => {
  // Onboarding's first screen read "Cost per kilometers": it used the plural
  // label, which is right in "tank size (liters)" and wrong after "per".
  assert.equal(distanceSingularLabel("metric"), "kilometer");
  assert.equal(distanceSingularLabel("imperial"), "mile");
  assert.equal(distanceFullLabel("metric"), "kilometers");
  const onboarding = readFileSync(join(PROJECT, "app/onboarding.tsx"), "utf8");
  assert.ok(!/per \{?\$?\{?distanceFullLabel/.test(onboarding));
});

// ─── The documentation ──────────────────────────────────────────────────────

function markdownFiles(dir: string, depth: number): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".expo") continue;
    if (name === "android" || name === "ios" || name === ".ori") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (depth > 0) found.push(...markdownFiles(path, depth - 1));
    } else if (name.endsWith(".md")) {
      found.push(path);
    }
  }
  return found;
}

test("every relative link and image in the documentation points at a file", () => {
  // A README whose screenshots are broken images, or whose "see the
  // architecture guide" goes to a 404, is the first thing a visitor sees.
  const broken: string[] = [];
  for (const file of markdownFiles(REPO_ROOT, 4)) {
    const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
    const targets = [
      ...[...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]),
      ...[...text.matchAll(/(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1]),
    ];
    for (const target of targets) {
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const path = target.split("#")[0];
      if (path === "") continue;
      const resolved = path.startsWith("/") ? join(REPO_ROOT, path) : resolve(dirname(file), path);
      if (!existsSync(resolved)) broken.push(`${file.slice(REPO_ROOT.length + 1)} -> ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("the README shows screenshots that exist in both appearances", () => {
  const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
  const shown = [...readme.matchAll(/docs\/screenshots\/([a-z-]+)-(light|dark)\.png/g)];
  assert.ok(shown.length >= 6, "the README shows the app");
  for (const [, name] of shown) {
    for (const scheme of ["light", "dark"]) {
      assert.ok(
        existsSync(join(REPO_ROOT, `docs/screenshots/${name}-${scheme}.png`)),
        `${name}-${scheme}.png`,
      );
    }
  }
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
