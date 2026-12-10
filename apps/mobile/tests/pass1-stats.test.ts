/**
 * Regression tests for the stats/settings pass defects.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-stats.test.ts
 *
 * Each test names the failure it pins down, in the style of
 * tests/regressions.test.ts. Only pure modules are imported.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  bucketByMonth,
  deriveChain,
  summariseStations,
  type DerivedFillUp,
} from "@/utils/analytics";
import type { FillUp } from "@/types";
import {
  bucketByYear,
  costBarWindow,
  describeMissingDistance,
  trimEmptyBuckets,
} from "@/components/stats-utils";
import { describeVehicleDelete } from "@/utils/vehicleDelete";
import { formatNumber } from "@/utils/localeNumber";
import { compareDueServices } from "@/utils/dueOrder";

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
    id: `s${seq++}`,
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

function chainOf(
  specs: {
    odometer: number;
    date: string;
    totalCost?: number;
    volume?: number;
    pricePerUnit?: number;
    station?: string;
  }[],
): DerivedFillUp[] {
  return deriveChain(
    specs.map((s) =>
      f({
        odometer: s.odometer,
        date: s.date,
        totalCost: s.totalCost ?? 35,
        volume: s.volume ?? 10,
        pricePerUnit: s.pricePerUnit ?? 3.5,
        station: s.station,
      }),
    ),
    "imperial",
  );
}

console.log("\nD1 — deleting a vehicle names everything it deletes");

test("nothing attached: the message says nothing else is affected", () => {
  const described = describeVehicleDelete({
    fillUps: 0,
    trips: 0,
    reminders: 0,
    serviceRecords: 0,
  });
  assert.equal(described.hasDependents, false);
  assert.equal(
    described.message,
    "This vehicle has no fill-ups, trips, reminders or service records recorded against it, so nothing else is affected.",
  );
});

test("fill-ups only: the message names them and archiving is offered", () => {
  const described = describeVehicleDelete({
    fillUps: 2,
    trips: 0,
    reminders: 0,
    serviceRecords: 0,
  });
  assert.equal(described.hasDependents, true);
  assert.equal(
    described.message,
    `This deletes the vehicle and ${formatNumber(2)} fill-ups recorded against it. There is no way back from inside Fuel Logger.`,
  );
});

test("no fill-ups but trips, reminders and records: every kind is named", () => {
  // A vehicle with no fill-ups can still own trips, reminders and service
  // records, and deleting it deletes those too — saying "nothing else is
  // affected" because the fill-up count was zero hid exactly that.
  const described = describeVehicleDelete({
    fillUps: 0,
    trips: 2,
    reminders: 1,
    serviceRecords: 3,
  });
  assert.equal(described.hasDependents, true);
  assert.equal(
    described.message,
    `This deletes the vehicle and ${formatNumber(2)} trips, ${formatNumber(1)} maintenance reminder and ${formatNumber(3)} service records recorded against it. There is no way back from inside Fuel Logger.`,
  );
});

test("singular and plural: one of each kind reads in the singular", () => {
  const described = describeVehicleDelete({
    fillUps: 1,
    trips: 1,
    reminders: 1,
    serviceRecords: 1,
  });
  assert.equal(described.hasDependents, true);
  assert.equal(
    described.message,
    `This deletes the vehicle and ${formatNumber(1)} fill-up, ${formatNumber(1)} trip, ${formatNumber(1)} maintenance reminder and ${formatNumber(1)} service record recorded against it. There is no way back from inside Fuel Logger.`,
  );
});

console.log("\nD2 — empty cost buckets between real ones stay drawn as gaps");

test("trimming drops leading and trailing empties but keeps the gap between", () => {
  // January and June with nothing between them must not be drawn as
  // neighbours: the four empty months between them are the gap, and the
  // chart has to show it. The empties before January and after June are
  // window dressing from the bounded range, and those go.
  const buckets = [
    { label: "Nov", count: 0 },
    { label: "Dec", count: 0 },
    { label: "Jan", count: 1 },
    { label: "Feb", count: 0 },
    { label: "Mar", count: 0 },
    { label: "Apr", count: 0 },
    { label: "May", count: 0 },
    { label: "Jun", count: 1 },
    { label: "Jul", count: 0 },
  ];
  const trimmed = trimEmptyBuckets(buckets);
  assert.deepEqual(
    trimmed.map((b) => b.label),
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
    "interior empties kept, leading and trailing empties dropped",
  );
});

test("trimming an all-empty window leaves nothing to draw", () => {
  assert.deepEqual(trimEmptyBuckets([{ label: "Jan", count: 0 }]), []);
  assert.deepEqual(trimEmptyBuckets([]), []);
});

test("monthly buckets drawn for January and June keep the months between", () => {
  const chain = chainOf([
    { odometer: 1000, date: "2026-01-10" },
    { odometer: 1300, date: "2026-06-10" },
  ]);
  const now = new Date(2026, 11, 9).getTime();
  const window = costBarWindow(chain, "all", now);
  const drawn = trimEmptyBuckets(bucketByMonth(chain, window.count, window.anchor));
  assert.equal(drawn.length, 6, "January to June inclusive is what is drawn");
  assert.equal(drawn[0].count, 1, "and it starts at the first real month");
  assert.equal(drawn[drawn.length - 1].count, 1, "and ends at the last one");
  assert.ok(
    drawn.slice(1, -1).every((b) => b.count === 0),
    "the months between the records are empty bars, not missing ones",
  );
});

test("yearly buckets are contiguous: a year with no spend is still a bar", () => {
  const chain = chainOf([
    { odometer: 1000, date: "2024-03-10" },
    { odometer: 1300, date: "2026-06-10" },
  ]);
  const years = trimEmptyBuckets(bucketByYear(chain));
  assert.deepEqual(
    years.map((y) => y.label),
    ["2024", "2025", "2026"],
    "2025 has no records but is between two years that do",
  );
  assert.equal(years[1].count, 0);
  assert.equal(years[1].cost, 0);
});

console.log("\nD3 — stations are ranked by price before any limit is applied");

test("with 51 stations the cheapest is not cut by a volume limit", () => {
  // Fifty stations bought 10 gallons each at $5.00, and one bought a single
  // gallon at $1.00. Truncating to the 50 highest-volume stations before
  // ranking by price drops the cheap one — the 51st by volume — and the
  // card then crowns the wrong station as cheapest.
  const specs: {
    odometer: number;
    date: string;
    volume: number;
    pricePerUnit: number;
    totalCost: number;
    station: string;
  }[] = [];
  for (let i = 0; i < 50; i++) {
    specs.push({
      odometer: 1000 + i * 100,
      date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
      volume: 10,
      pricePerUnit: 5,
      totalCost: 50,
      station: `Pricey ${i}`,
    });
  }
  specs.push({
    odometer: 99999,
    date: "2026-06-01",
    volume: 1,
    pricePerUnit: 1,
    totalCost: 1,
    station: "CheapCo",
  });
  const chain = chainOf(specs);

  const limited = summariseStations(chain, 50);
  assert.equal(limited.length, 50);
  assert.ok(
    !limited.some((s) => s.station === "CheapCo"),
    "the volume limit is exactly what cuts the cheapest station",
  );

  const all = summariseStations(chain, Number.POSITIVE_INFINITY);
  assert.equal(all.length, 51, "no station is cut before ranking");
  const cheapest = [...all].sort((a, b) => a.avgPricePerUnit - b.avgPricePerUnit)[0];
  assert.equal(cheapest.station, "CheapCo");
  assert.equal(cheapest.avgPricePerUnit, 1);
});

console.log("\nD4 — why a full tank has no distance, by reason");

test("the first full tank has no distance behind it", () => {
  const chain = chainOf([{ odometer: 1000, date: "2026-01-01" }]);
  assert.equal(chain[0].distance, null);
  assert.match(describeMissingDistance(chain, 0), /first full tank/);
});

test("a tank that closed an odometer reset is measured from the reset", () => {
  const chain = chainOf([
    { odometer: 50000, date: "2026-01-01" },
    { odometer: 100, date: "2026-01-15" },
  ]);
  assert.equal(chain[1].anomalyReason, "odometer_reset");
  assert.equal(chain[1].distance, null);
  const reason = describeMissingDistance(chain, 1);
  assert.match(reason, /odometer reset/);
  assert.match(reason, /measured from the reset/);
  assert.doesNotMatch(reason, /first full tank/);
});

test("a span too small to measure is not called the first tank or a reset", () => {
  const chain = chainOf([
    { odometer: 1000, date: "2026-01-01" },
    { odometer: 1000, date: "2026-01-15" },
  ]);
  assert.equal(chain[1].distance, null, "a zero span measures nothing");
  assert.equal(chain[1].anomalyReason, null, "and it is not a reset");
  const reason = describeMissingDistance(chain, 1);
  assert.match(reason, /too small to measure/);
  assert.doesNotMatch(reason, /first full tank/);
  assert.doesNotMatch(reason, /reset/);
});

console.log("\nD6 — due services are ordered in one unit, calendar by days");

test("a mixed-unit pair is compared after converting to one unit", () => {
  // 60 miles remaining is about 96.6 km. Raw, 60 < 90 would rank the
  // imperial item first; in one unit the metric item (90 km) is closer.
  const imperial = {
    status: "due_soon" as const,
    remaining: 60,
    unitSystem: "imperial" as const,
    dueBy: "distance" as const,
    daysUntilDue: null,
  };
  const metric = {
    status: "due_soon" as const,
    remaining: 90,
    unitSystem: "metric" as const,
    dueBy: "distance" as const,
    daysUntilDue: null,
  };
  assert.ok(
    compareDueServices(imperial, metric) > 0,
    "60 mi remaining is further away than 90 km remaining",
  );
  assert.deepEqual(
    [imperial, metric].sort(compareDueServices),
    [metric, imperial],
    "the closer one sorts first",
  );
});

test("calendar-triggered items rank by days until due, not by distance", () => {
  // Both overdue. The calendar item is 20 days past its date with a lot of
  // distance still in hand; the distance item is 10 km past. Ranking the
  // calendar item by its distance remaining buried it behind items that
  // are not due by date at all.
  const byCalendarLongPast = {
    status: "overdue" as const,
    remaining: 8000,
    unitSystem: "metric" as const,
    dueBy: "calendar" as const,
    daysUntilDue: -20,
  };
  const byCalendarJustPast = {
    status: "overdue" as const,
    remaining: 10,
    unitSystem: "metric" as const,
    dueBy: "calendar" as const,
    daysUntilDue: -2,
  };
  const byDistance = {
    status: "overdue" as const,
    remaining: -10,
    unitSystem: "metric" as const,
    dueBy: "distance" as const,
    daysUntilDue: null,
  };
  assert.deepEqual(
    [byDistance, byCalendarJustPast, byCalendarLongPast].sort(compareDueServices),
    [byCalendarLongPast, byCalendarJustPast, byDistance],
    "earliest calendar deadline first, whatever the distance says",
  );
});

test("status still comes first: overdue before due soon in any unit", () => {
  const overdue = {
    status: "overdue" as const,
    remaining: 500,
    unitSystem: "metric" as const,
    dueBy: "distance" as const,
    daysUntilDue: null,
  };
  const dueSoon = {
    status: "due_soon" as const,
    remaining: 1,
    unitSystem: "metric" as const,
    dueBy: "distance" as const,
    daysUntilDue: null,
  };
  assert.ok(compareDueServices(overdue, dueSoon) < 0);
});

console.log("\nD7 — the screens actually call the shared helpers these tests pin");

const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

test("stats.tsx calls summariseStations without a finite numeric limit", () => {
  // The pure-helper test above cannot see the wiring: reverting the screen
  // to summariseStations(rangeChain, 50) — cutting the cheapest station by
  // volume before ranking by price — would leave every other test green.
  // The argument list is parsed with balanced parentheses and split at the
  // top level, because the old first-close-paren scan could be bypassed by a
  // nested call (summariseStations(chain.slice(0), 50) hid the 50 behind the
  // slice's close paren) and the comma-digit scan missed a named constant
  // limit entirely. Omitting the limit is no better: the library default is
  // a finite cut, so the second argument must be present and infinite.
  const source = readFileSync(join(APP_ROOT, "app/(tabs)/stats.tsx"), "utf8");
  const calls = [...source.matchAll(/summariseStations\(/g)];
  assert.ok(calls.length > 0, "stats.tsx must call summariseStations");
  for (const call of calls) {
    const open = (call.index ?? 0) + "summariseStations".length;
    let depth = 0;
    let quote: string | null = null;
    let closedAt = -1;
    for (let i = open; i < source.length; i++) {
      const ch = source[i];
      if (quote !== null) {
        if (ch === "\\") i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          closedAt = i;
          break;
        }
      }
    }
    assert.ok(closedAt !== -1, "the summariseStations call must close");
    const inside = source.slice(open + 1, closedAt);
    const args: string[] = [];
    let argDepth = 0;
    let argQuote: string | null = null;
    let start = 0;
    for (let i = 0; i < inside.length; i++) {
      const ch = inside[i];
      if (argQuote !== null) {
        if (ch === "\\") i += 1;
        else if (ch === argQuote) argQuote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") argQuote = ch;
      else if (ch === "(" || ch === "[" || ch === "{") argDepth += 1;
      else if (ch === ")" || ch === "]" || ch === "}") argDepth -= 1;
      else if (ch === "," && argDepth === 0) {
        args.push(inside.slice(start, i).trim());
        start = i + 1;
      }
    }
    args.push(inside.slice(start).trim());
    assert.equal(
      args.length,
      2,
      "summariseStations must be called with an explicit limit: the default is a finite volume cut",
    );
    assert.match(
      args[1],
      /^(Number\.POSITIVE_INFINITY|Infinity)$/,
      "the limit must be infinite, or a finite limit cuts stations by volume before they are ranked by price",
    );
  }
});

test("MaintenanceDueCard.tsx sorts with compareDueServices", () => {
  // Same wiring gap: an inline sort in the card would sort mixed-unit
  // remainders raw again while the helper's own tests stay green.
  const source = readFileSync(
    join(APP_ROOT, "components/MaintenanceDueCard.tsx"),
    "utf8",
  );
  assert.match(source, /compareDueServices/);
  assert.match(source, /\.sort\(\s*compareDueServices\s*\)/);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
