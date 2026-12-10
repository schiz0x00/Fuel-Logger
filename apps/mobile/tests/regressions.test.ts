/**
 * Regression tests for the defects the audit found.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx apps/mobile/tests/regressions.test.ts
 *
 * Each test names the failure it pins down. They are here, separately from
 * tests/analytics.test.ts, because that file covers the mathematics that has
 * always been right — this one covers the places where the app was quietly
 * wrong.
 */

import assert from "node:assert/strict";

import {
  computeStats,
  deriveChain,
  summariseStations,
  trustedAverageEfficiency,
  trustedAverageFillDistance,
  type DerivedFillUp,
} from "@/utils/analytics";
import type { FillUp } from "@/types";
import { parseBackup, normalizeSettings } from "@/utils/dataValidation";
import { computeForecast } from "@/utils/forecast";
import { findDuplicateFillUps, isFutureDated, stationPriceHistory, stationPriceTrend } from "@/utils/analytics";
import {
  decimalSeparator,
  formatNumber,
  parseLocalizedNumber,
} from "@/utils/localeNumber";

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
    id: `r${seq++}`,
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

console.log("\nF-01 / F-11 — one price statistic, one definition");

test("the dashboard and the station table report the same average price", () => {
  // The user paid $30 for 10 gallons, not the $40 the keypad's unit price
  // implies. The dashboard said $4.00/gal and the station table said
  // $3.00/gal for the same records.
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 10, pricePerUnit: 4, totalCost: 30, station: "Shell", date: "2026-01-01" }),
      f({ odometer: 10300, volume: 10, pricePerUnit: 4, totalCost: 40, station: "Shell", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", Date.parse("2026-02-01"));
  const stations = summariseStations(chain);
  assert.equal(stats.avgPricePerUnit, 3.5, "the price actually paid");
  assert.equal(stations[0].avgPricePerUnit, 3.5, "and the station table agrees");
  assert.equal(
    stats.avgPricePerUnit,
    stations[0].avgPricePerUnit,
    "the app must not contradict itself on its core financial metric",
  );
});

test("a station's average lies inside its own stated range", () => {
  // The range came from the keypad's unit price and the average from
  // totalCost / volume, so the card could read "average $3.00/gal, range
  // $4.00-$4.00" — an average outside its own range.
  const chain = deriveChain(
    [
      f({ odometer: 10000, volume: 10, pricePerUnit: 4, totalCost: 30, station: "Shell", date: "2026-01-01" }),
      f({ odometer: 10300, volume: 10, pricePerUnit: 4, totalCost: 40, station: "Shell", date: "2026-01-15" }),
    ],
    "imperial",
  );
  const station = summariseStations(chain)[0];
  assert.ok(
    station.avgPricePerUnit >= station.lowestPrice - 1e-9 &&
      station.avgPricePerUnit <= station.highestPrice + 1e-9,
    `average ${station.avgPricePerUnit} must lie within ${station.lowestPrice}-${station.highestPrice}`,
  );
});

test("a record with no usable total falls back to its keypad price", () => {
  const chain = deriveChain(
    [f({ odometer: 0, volume: 0, pricePerUnit: 3.25, totalCost: 0, date: "2026-01-01" })],
    "imperial",
  );
  assert.equal(chain[0].effectivePricePerUnit, 3.25, "no division by zero");
});

console.log("\nF-02 — the fill interval measures tanks, not records");

test("a partial fill-up does not shorten the measured tank interval", () => {
  // full(01-01) -> partial(01-08) -> full(01-15) -> full(01-29).
  // The true full-tank-to-full-tank mean is (14 + 14) / 2 = 14 days. The
  // partial was being treated as "the previous tank", which split the first
  // interval into 7 and 7 days and reported 10.5.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, volume: 5, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
    ],
    "imperial",
  );
  const stats = computeStats(chain, "imperial", Date.parse("2026-02-01"));
  assert.equal(stats.avgFillIntervalDays, 14);
});

test("the forecast and the stats card report the same tank interval", () => {
  // The same defect, in the other half of the app.
  //
  // `computeStats` was fixed to measure full tank to full tank, but
  // `computeForecast` kept measuring the gap to whichever record came
  // before. So the same history produced "14 days" on the Stats screen and
  // "9 days" on the forecast card — and the due-date reminder was built
  // from the 9, so the user was told to refuel five days early.
  //
  // One definition per named statistic, asserted here rather than assumed.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, volume: 5, isPartial: true, date: "2026-01-08" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
    ],
    "imperial",
  );
  const now = Date.parse("2026-02-01T12:00:00Z");
  const stats = computeStats(chain, "imperial", now);
  const forecast = computeForecast(chain, now);
  assert.equal(
    forecast.avgFillUpIntervalDays,
    stats.avgFillIntervalDays,
    "the two screens must not disagree about the same statistic",
  );
  assert.equal(forecast.avgFillUpIntervalDays, 14);
});

test("a top-up does not reset the fill-up countdown", () => {
  // The countdown runs from the last FULL TANK, because the interval it is
  // counting down is full tank to full tank. Measuring from the last
  // record of any kind meant that topping up reset the clock — the user
  // was told the next fill-up was due in a full tank's worth of days again,
  // on the day they had just topped up.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1400, volume: 4, isPartial: true, date: "2026-01-20" }),
    ],
    "imperial",
  );
  // Local midnight, so the assertion holds in every timezone: a fill-up's
  // timestamp is local midnight, and a UTC instant would make "days since"
  // depend on where the test runs.
  const now = new Date(2026, 0, 22).getTime();
  const forecast = computeForecast(chain, now);
  // 14 days per tank, 7 days since the last full tank on the 15th.
 assert.equal(forecast.avgFillUpIntervalDays, 14);
  assert.equal(forecast.daysUntilNextFillUp, 7);
});

console.log("\nF-06 — an odometer that goes backwards is a reset, not a journey");

test("an odometer rollover ends the interval instead of spanning it", () => {
  // 999,900 -> 100,200 -> 100,800. The old code rejected the negative span
  // and then measured the NEXT interval across the whole 100,900-mile wrap,
  // reporting a perfectly plausible 60 mpg.
  const chain = deriveChain(
    [
      f({ odometer: 999900, date: "2026-01-01" }),
      f({ odometer: 100200, date: "2026-01-15" }),
      f({ odometer: 100800, date: "2026-02-01" }),
    ],
    "imperial",
  );
  assert.equal(chain[1].efficiency, null, "the reset itself has no economy");
  assert.equal(chain[1].isAnomaly, true, "and it is flagged");
  assert.equal(chain[1].anomalyReason, "odometer_reset");
  assert.equal(chain[2].distance, 600, "measured from the reset, not across it");
  assert.equal(chain[2].efficiency, 60, "600 miles on 10 gallons");
});

test("an odometer reset to zero is caught", () => {
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 300, date: "2026-01-25" }),
    ],
    "imperial",
  );
  assert.equal(chain[2].isAnomaly, true, "the reset is flagged");
  assert.equal(chain[2].anomalyReason, "odometer_reset");
  assert.equal(chain[2].efficiency, null, "and charges no fuel to the interval");
  assert.equal(chain[3].distance, 200, "the history after the reset is measured from the reset");
});

test("a small backwards correction is not called a reset", () => {
  // A reading one mile below the last is a typo or a re-roll, not a reset.
  // Treating it as a reset would throw away a readable history.
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 49999, date: "2026-01-15" }),
      f({ odometer: 50300, date: "2026-01-20" }),
    ],
    "imperial",
  );
  assert.equal(chain[1].anomalyReason, null, "not a reset");
  assert.equal(chain[1].isAnomaly, false);
});

test("a reset is reported as a reset, not as a bad reading", () => {
  // A reset is CORRECT — the odometer really did go backwards. Telling the
  // user to "fix this reading" would be a lie.
  const chain = deriveChain(
    [f({ odometer: 50000, date: "2026-01-01" }), f({ odometer: 100, date: "2026-01-15" })],
    "imperial",
  );
  assert.equal(chain[1].anomalyReason, "odometer_reset");
  assert.notEqual(chain[1].anomalyReason, "history");
});

console.log("\nF-10 — one definition of the vehicle's usual tank");

test("the log form and the dashboard measure against the same baseline", () => {
  // A history with one implausible reading in it. The dashboard excludes
  // anomalies from "your usual"; the log form's "did you miss a fill-up?"
  // warning used to include them and needed only two readings, so the two
  // could disagree about what normal is.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
      f({ odometer: 900, date: "2026-02-15" }),
      f({ odometer: 1200, date: "2026-03-01" }),
      f({ odometer: 1500, date: "2026-03-15" }),
      f({ odometer: 1800, date: "2026-04-01" }),
      // Six steady 30-mpg tanks, then a genuinely implausible one: 300
      // miles on 40 gallons is 7.5 mpg, far enough from the vehicle's own
      // history to be flagged — so the trusted figures below prove the
      // anomaly was excluded, not merely that something was computed.
      f({ odometer: 2100, volume: 40, date: "2026-04-15" }),
    ],
    "imperial",
  );
  assert.equal(chain[chain.length - 1].anomalyReason, "history", "setup: the implausible tank is flagged");
  const average = trustedAverageEfficiency(chain, "imperial");
  const gap = trustedAverageFillDistance(chain);
  assert.ok(average !== null, "the steady tanks are a history");
  assert.ok(gap !== null, "and a usual tank range");
  assert.equal(average, 30, "the trusted average is exactly the steady figure");
  assert.equal(gap, 300, "the typical distance between full tanks");
});

test("the first full tank is the baseline for the first gap", () => {
  // The first full tank has no distance of its own -- there is nothing before
  // it to measure from -- so a helper that skipped it would also skip the
  // gap between the first tank and the second. Four tanks are three gaps,
  // and three gaps is a history.
  const chain = deriveChain(
    [
      f({ odometer: 0, date: "2026-01-01" }),
      f({ odometer: 300, date: "2026-01-15" }),
      f({ odometer: 600, date: "2026-02-01" }),
      f({ odometer: 900, date: "2026-02-15" }),
    ],
    "imperial",
  );
  assert.equal(trustedAverageFillDistance(chain), 300);
  assert.equal(trustedAverageEfficiency(chain, "imperial"), 30);
});

test("a history too short to have a usual says so", () => {
  const chain = deriveChain(
    [f({ odometer: 0, date: "2026-01-01" }), f({ odometer: 300, date: "2026-01-15" })],
    "imperial",
  );
  assert.equal(trustedAverageEfficiency(chain, "imperial"), null);
  assert.equal(trustedAverageFillDistance(chain), null);
});

console.log("\nF-05 — one bad optional field does not remove a vehicle");

test("a vehicle with a negative tank size survives an import", () => {
  // The vehicle schema rejected a negative tankSize, and pickArray dropped
  // the WHOLE element — so one bad field removed the vehicle and stranded
  // every fill-up it owned.
  const parsed = normalizeSettings({
    vehicles: [
      { id: "v1", name: "Good" },
      { id: "v2", name: "Bad", tankSize: -5 },
    ],
  });
  assert.equal(parsed.vehicles.length, 2, "both vehicles must survive");
  assert.equal(parsed.vehicles[1].tankSize, undefined, "the bad field is dropped");
  assert.equal(parsed.vehicles[1].name, "Bad", "but the vehicle is not");
});

test("a tank size is either a positive number or nothing at all", () => {
  // Not just the negative case. Every value the field can hold has to
  // normalise to undefined or to a valid positive number, because the
  // consumers check `=== undefined` and a null or a NaN would sail past
  // that check and into the unit conversion.
  const bad = [-5, 0, "12", null, NaN, Infinity, {}];
  for (const tankSize of bad) {
    const parsed = normalizeSettings({
      vehicles: [{ id: "v1", name: "X", tankSize }],
    });
    assert.equal(parsed.vehicles.length, 1, "the vehicle survives " + JSON.stringify(tankSize));
    const value = parsed.vehicles[0].tankSize;
    assert.ok(
      value === undefined || (typeof value === "number" && value > 0),
      "tankSize must be undefined or a positive number, got " + JSON.stringify(value),
    );
  }
  const good = normalizeSettings({ vehicles: [{ id: "v1", name: "X", tankSize: 15.5 }] });
  assert.equal(good.vehicles[0].tankSize, 15.5, "a valid value is kept");
});

console.log("\nF-13 — a fill-up cannot point at a vehicle that does not exist");

test("a backup with a fill-up for an unknown vehicle reports it", () => {
  const parsed = parseBackup(
    JSON.stringify({
      fillUps: [
        { id: "f1", vehicleId: "v1", unitSystem: "imperial", date: "2026-01-01", odometer: 1, volume: 1, pricePerUnit: 1, totalCost: 1 },
        { id: "f2", vehicleId: "GHOST", unitSystem: "imperial", date: "2026-01-02", odometer: 2, volume: 1, pricePerUnit: 1, totalCost: 1 },
      ],
      settings: { vehicles: [{ id: "v1", name: "Real" }] },
    }),
  );
  assert.ok(parsed !== null);
  assert.equal(parsed.fillUps.length, 1, "only the fill-up with a real vehicle is kept");
  assert.equal(parsed.rejected.length, 1, "and the other is reported");
  assert.ok(parsed.rejected[0].reason.includes("GHOST"), "by name: " + parsed.rejected[0].reason);
});

console.log("\nF-07 — every number reaches a field through the locale parser");

test("a number survives the seed-and-read round trip in this locale", () => {
  // `String(value)` always emits a period, and parseLocalizedNumber reads
  // that period as a group separator in every comma-decimal locale — so a
  // trip cost of 12.50 was seeded as "12.5" and came back as 125, a ten-fold
  // inflation of the money the user actually spent.
  //
  // The digit count matters as much as the separator: the odometer is a
  // whole number, the cost and the budget are money to the cent, and a tank
  // size is a fractional volume.
  const cases: { value: number; digits: number }[] = [
    { value: 12345, digits: 0 },
    { value: 12.5, digits: 2 },
    { value: 120.5, digits: 2 },
    { value: 5000, digits: 0 },
  ];
  for (const { value, digits } of cases) {
    const seeded = formatNumber(value, digits);
    const back = parseLocalizedNumber(seeded);
    assert.notEqual(back, null, `could not read back ${seeded}`);
    assert.ok(
      Math.abs((back ?? 0) - value) < 1e-6,
      `${value} seeded as "${seeded}" came back as ${back}`,
    );
  }
});

test("the locale parser reads the locale's own separator", () => {
  // Whichever separator this machine's locale uses, the parser must read a
  // number written with it as that number, and not as some other number that
  // happens to look plausible.
  const separator = decimalSeparator();
  const typed = separator === "," ? "120,50" : "120.50";
  assert.equal(parseLocalizedNumber(typed), 120.5);
});

console.log("\nF-14 — the tank size is used, not just stored");

test("the fuel level is known once there is a full tank and a measured interval", () => {
  // A 12-gallon tank, 300 miles on 12 gallons, so 25 miles per gallon.
  // Just filled: a full tank, and 300 miles of range.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-15" })],
    "imperial",
  );
  // Read on the day of the fill: nothing has been driven since.
  const forecast = computeForecast(chain, new Date(2026, 0, 15, 12).getTime(), 12);
  assert.equal(forecast.fuelLevel, 1, "the tank was just filled");
  assert.equal(forecast.rangeRemaining, 300, "300 miles of range");
});

test("the fuel level is today's, not the last reading's", () => {
  // The card said "about 100% of the tank left" four days after a fill-up,
  // beside a countdown to the next one: the level was the level at the
  // last odometer reading. 300 miles in 15 days is 20 miles a day; five
  // days on that is 100 miles, 4 gallons at 25 mpg, leaving 8 of 12.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-16" })],
    "imperial",
  );
  const forecast = computeForecast(chain, new Date(2026, 0, 21, 12).getTime(), 12);
  assert.ok(Math.abs((forecast.fuelLevel ?? 0) - 8 / 12) < 1e-9, String(forecast.fuelLevel));
  assert.ok(Math.abs((forecast.rangeRemaining ?? 0) - 200) < 1e-6, String(forecast.rangeRemaining));
});

test("a history left unlogged past empty reports no fuel level, not 0%", () => {
  // Sixty days at 20 miles a day is four tanks' worth: the car has been
  // refuelled without a record, or parked. Either way the level is
  // unknown, and a confident "0% left" would be a guess.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-16" })],
    "imperial",
  );
  const forecast = computeForecast(chain, new Date(2026, 2, 17, 12).getTime(), 12);
  assert.equal(forecast.fuelLevel, null);
  assert.equal(forecast.rangeRemaining, null);
});

test("a future-dated last reading is not projected backwards", () => {
  // Nothing has been driven since a reading that has not happened yet.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-16" })],
    "imperial",
  );
  const forecast = computeForecast(chain, new Date(2026, 0, 10, 12).getTime(), 12);
  assert.equal(forecast.fuelLevel, 1);
});

test("a partial fill-up changes the fuel level", () => {
  // 150 miles since the full tank, at 25 mpg, is 6 gallons burned. A 5
  // gallon top-up leaves 12 - 6 + 5 = 11 gallons, which is 11/12 of the tank.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-15" }),
     f({ odometer: 450, volume: 5, isPartial: true, date: "2026-01-20" })],
    "imperial",
  );
  // Read on the day of the top-up, so nothing has been driven since it.
  const forecast = computeForecast(chain, new Date(2026, 0, 20, 12).getTime(), 12);
  assert.ok(forecast.fuelLevel !== null);
  assert.ok(
    Math.abs((forecast.fuelLevel ?? 0) - 11 / 12) < 1e-9,
    "expected 11/12 of the tank, got " + forecast.fuelLevel,
  );
  assert.ok(
    Math.abs((forecast.rangeRemaining ?? 0) - 275) < 1e-6,
    "expected 275 miles of range, got " + forecast.rangeRemaining,
  );
});

test("a station's price trend is told apart from noise", () => {
  // A station's average says what it costs; its trend says whether that is
  // getting worse. A difference no larger than the variation in the history
  // is noise, and calling it a rise would be inventing a story.
  const rising = deriveChain(
    [
      f({ odometer: 0, station: "Shell", pricePerUnit: 3.0, totalCost: 30, date: "2026-01-01" }),
      f({ odometer: 300, station: "Shell", pricePerUnit: 3.1, totalCost: 31, date: "2026-01-02" }),
      f({ odometer: 600, station: "Shell", pricePerUnit: 3.4, totalCost: 34, date: "2026-01-03" }),
      f({ odometer: 900, station: "Shell", pricePerUnit: 3.6, totalCost: 36, date: "2026-01-04" }),
    ],
    "imperial",
  );
  const rise = stationPriceTrend(stationPriceHistory(rising, "Shell"));
  assert.ok(rise !== null);
  assert.equal(rise.isTrend, true, "a clear rise is a trend");
  assert.ok(rise.change > 0, "and it went up");

  // Big swings, no direction.
  const noisy = deriveChain(
    [
      f({ odometer: 0, station: "Shell", pricePerUnit: 3.0, totalCost: 30, date: "2026-01-01" }),
      f({ odometer: 300, station: "Shell", pricePerUnit: 3.6, totalCost: 36, date: "2026-01-02" }),
      f({ odometer: 600, station: "Shell", pricePerUnit: 3.1, totalCost: 31, date: "2026-01-03" }),
      f({ odometer: 900, station: "Shell", pricePerUnit: 3.5, totalCost: 35, date: "2026-01-04" }),
    ],
    "imperial",
  );
  const noise = stationPriceTrend(stationPriceHistory(noisy, "Shell"));
  assert.ok(noise !== null);
  assert.equal(noise.isTrend, false, "swinging around is not a trend");
});

test("a station's price history needs enough points to judge", () => {
  const few = deriveChain(
    [
      f({ odometer: 0, station: "Shell", pricePerUnit: 3.0, totalCost: 30, date: "2026-01-01" }),
      f({ odometer: 300, station: "Shell", pricePerUnit: 3.4, totalCost: 34, date: "2026-01-02" }),
    ],
    "imperial",
  );
  assert.equal(stationPriceTrend(stationPriceHistory(few, "Shell")), null);
});

test("the fuel level is not guessed when it cannot be known", () => {
  // No tank size: there is no capacity to be a fraction of.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 12, date: "2026-01-01" }),
     f({ odometer: 300, volume: 12, date: "2026-01-15" })],
    "imperial",
  );
  assert.equal(computeForecast(chain, Date.now(), null).fuelLevel, null);

  // A tank size but no measured interval: nothing says what was burned.
  const single = deriveChain([f({ odometer: 0, volume: 12, date: "2026-01-01" })], "imperial");
  assert.equal(computeForecast(single, Date.now(), 12).fuelLevel, null);
});

console.log("\nData quality — the rules the app had no rule for");

test("a fill-up recorded twice is found, and not deleted", () => {
  // A double-tapped Save, or a backup imported twice, leaves two identical
  // records. They do not break the tank-to-tank accounting -- a zero-mile
  // interval is ignored -- but they both count toward spend.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
    ],
    "imperial",
  );
  const duplicates = findDuplicateFillUps(chain);
  assert.equal(duplicates.length, 1, "exactly the repeated entry");
  assert.equal(duplicates[0].date, "2026-01-01");
  // The records are still in the chain: the user decides, not the app.
  assert.equal(chain.length, 3, "nothing was removed");
});

test("two different fill-ups on one day are not duplicates", () => {
  // The same odometer reading is what makes it a duplicate. Two fills at
  // different readings are two visits.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1100, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
    ],
    "imperial",
  );
  assert.equal(findDuplicateFillUps(chain).length, 0);
});

test("a fill-up dated in the future is noticed", () => {
  const now = Date.parse("2026-01-10T12:00:00");
  assert.equal(isFutureDated("2026-02-01", now), true);
  assert.equal(isFutureDated("2026-01-10", now), false, "today is not the future");
  assert.equal(isFutureDated("2026-01-01", now), false);
});

test("today is never in the future, and tomorrow always is", () => {
  // A fill-up is dated with a CALENDAR DAY, so the comparison is between
  // calendar days, not between instants. Comparing against the current
  // instant gets both of these wrong: a record dated today reads as future
  // until midnight, and a record dated tomorrow reads as past for the first
  // second of the day.
  const midday = Date.parse("2026-01-10T12:00:00");
  const lastSecondOfTheDay = new Date(2026, 0, 10, 23, 59, 0).getTime();
  const firstSecondOfTheNext = new Date(2026, 0, 11, 0, 1, 0).getTime();

  assert.equal(isFutureDated("2026-01-10", midday), false);
  assert.equal(isFutureDated("2026-01-11", midday), true);
  assert.equal(
    isFutureDated("2026-01-10", lastSecondOfTheDay),
    false,
    "today, at 23:59, is still today",
  );
  assert.equal(
    isFutureDated("2026-01-11", lastSecondOfTheDay),
    true,
    "and tomorrow, at 23:59, is still tomorrow",
  );
  assert.equal(
    isFutureDated("2026-01-11", firstSecondOfTheNext),
    false,
    "a record dated today is not in the future at 00:01",
  );
});

test("a fill-up that cost nothing does not report a price of zero", () => {
  // A zero total is not a usable total. Dividing it by the volume would
  // report a price of zero, which would then drag the average price down
  // for the whole history.
  const chain = deriveChain(
    [f({ odometer: 0, volume: 10, pricePerUnit: 3, totalCost: 0, date: "2026-01-01" })],
    "imperial",
  );
  assert.equal(chain[0].effectivePricePerUnit, 3, "falls back to the keypad price");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
