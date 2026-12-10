/**
 * Widget summary — the ready-to-show strings both home-screen widgets render.
 *
 * Run with:
 *   ../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/widget-summary.test.ts
 *
 * Each test names the failure it pins down. The summary is built in plain
 * Node because neither widget body can import a formatter: every figure has
 * to arrive already formatted, or the iOS extension would have to guess.
 */

import assert from "node:assert/strict";

import { deriveChain, parseIsoDate } from "@/utils/analytics";
import type { FillUp } from "@/types";
import { formatDayMonthYear, formatMonthDay } from "@/utils/intl";
import { formatNumber } from "@/utils/localeNumber";
import { buildWidgetSummary } from "@/utils/widgetSummary";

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
    id: `w${seq++}`,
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

const NOW = new Date(2026, 1, 20, 12).getTime(); // 20 Feb 2026, local

// The module formats its headline figure with this exact formatter, so every
// expected figure below is built the same way: a hard-coded "30.0" fails on a
// machine whose locale uses a decimal comma, for no defect in the module.
const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

console.log("\nWidget summary — empty and not-enough states");

test("empty history says nothing is logged yet, in the dashboard's words", () => {
  const summary = buildWidgetSummary({
    chain: deriveChain([], "imperial"),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.isEmpty, true);
  assert.equal(summary.hasVehicle, true);
  assert.equal(summary.vehicleName, "Roadster");
  assert.equal(summary.headlineValue, "—");
  assert.equal(summary.message, "Log two full tanks to see your economy");
  assert.equal(summary.lastFillUpText, "Nothing logged yet");
  assert.equal(summary.nextFillUpText, "");
  assert.ok(summary.accessibilityLabel.includes("Roadster"));
  assert.ok(summary.accessibilityLabel.includes("Nothing logged yet"));
});

test("one fill-up has a last fill-up but no economy yet", () => {
  // One full tank is a baseline, not a measurement. Presenting an economy
  // here would invent a number the history cannot support.
  const chain = deriveChain(
    [f({ odometer: 1000, date: "2026-01-01", volume: 10 })],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.isEmpty, true);
  assert.equal(summary.headlineValue, "—");
  assert.equal(summary.message, "Economy needs two full tanks to measure");
  assert.ok(
    summary.lastFillUpText.includes(`${formatNumber(10, 1)} gal`),
    summary.lastFillUpText,
  );
  // Exact text, with the date part built by the same Intl formatter the
  // module uses so the expectation does not depend on the machine's locale.
  const parsed = parseIsoDate("2026-01-01");
  assert.ok(parsed !== null);
  assert.equal(
    summary.lastFillUpText,
    `Last fill-up ${formatMonthDay(parsed)} · ${formatNumber(10, 1)} gal`,
  );
  assert.equal(summary.nextFillUpText, "");
});

test("no active vehicle is an explicit empty state, not a blank widget", () => {
  const summary = buildWidgetSummary({
    chain: deriveChain([], "imperial"),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: null,
    now: NOW,
  });
  assert.equal(summary.isEmpty, true);
  assert.equal(summary.hasVehicle, false);
  assert.equal(summary.vehicleName, "");
  assert.equal(summary.headlineValue, "—");
  assert.ok(summary.message.length > 0, "the empty state must say what to do");
  assert.equal(summary.lastFillUpText, "");
  assert.equal(summary.nextFillUpText, "");
  assert.ok(summary.accessibilityLabel.includes("Fuel Logger"));
});

console.log("\nWidget summary — a normal history, metric and imperial");

test("a normal imperial history shows the last tank, the last fill and a calendar next date", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
      f({ odometer: 1900, date: "2026-02-12" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.isEmpty, false);
  assert.equal(summary.headlineValue, oneDp.format(30));
  assert.equal(summary.headlineUnit, "mpg");
  assert.equal(summary.headlineCaption, "Last fill-up economy");
  assert.equal(summary.message, "");
  assert.ok(
    summary.lastFillUpText.includes(`${formatNumber(10, 1)} gal`),
    summary.lastFillUpText,
  );
  // A date, never a countdown: a widget redrawn days later would still be
  // telling the truth about "around 26 Feb" and lying about "in 6 days".
  assert.ok(summary.nextFillUpText.startsWith("Next fill-up around "), summary.nextFillUpText);
  assert.ok(
    summary.nextFillUpText.includes(formatMonthDay(new Date(2026, 1, 26))),
    summary.nextFillUpText,
  );
  assert.ok(!/in \d+ days/i.test(summary.nextFillUpText), summary.nextFillUpText);
  assert.ok(summary.accessibilityLabel.includes(`${oneDp.format(30)} mpg`), summary.accessibilityLabel);
  assert.ok(summary.accessibilityLabel.includes("Roadster"), summary.accessibilityLabel);
});

test("a metric history shows L/100km through the same summary", () => {
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01", unitSystem: "metric", volume: 10 }),
      f({ odometer: 1300, date: "2026-01-15", unitSystem: "metric", volume: 10 }),
      f({ odometer: 1600, date: "2026-01-29", unitSystem: "metric", volume: 10 }),
    ],
    "metric",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "metric",
    currency: "EUR",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.isEmpty, false);
  assert.equal(summary.headlineValue, oneDp.format((10 / 300) * 100));
  assert.equal(summary.headlineUnit, "L/100km");
  assert.ok(
    summary.lastFillUpText.includes(`${formatNumber(10, 1)} L`),
    summary.lastFillUpText,
  );
});

console.log("\nWidget summary — readings the pipeline distrusts");

test("a suspicious latest reading is not presented as the economy", () => {
  // Five honest 30 mpg tanks, then one claiming 150 mpg. The widget must
  // fall back to the vehicle's usual rather than headline the typo.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
      f({ odometer: 1900, date: "2026-02-12" }),
      f({ odometer: 2200, date: "2026-02-26" }),
      f({ odometer: 2500, date: "2026-03-12" }),
      f({ odometer: 2800, date: "2026-03-26", volume: 2, totalCost: 7 }),
    ],
    "imperial",
  );
  const now = new Date(2026, 2, 27, 12).getTime();
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now,
  });
  assert.notEqual(summary.headlineValue, oneDp.format(150), "the typo must not be the headline");
  assert.equal(summary.headlineValue, oneDp.format(30), "the usual stands in for it");
  assert.equal(summary.headlineCaption, "Your usual economy");
  assert.ok(/flagged|check/i.test(summary.message), summary.message);
  assert.equal(summary.isEmpty, false);
});

test("an odometer reset is measured from the reset, not flagged as a typo", () => {
  // 50,000 -> 50,200 -> 100 (reset) -> 300. The interval after the reset
  // is a real 200 miles on 10 gallons; a widget that spanned the reset
  // would report a journey that never happened.
  const chain = deriveChain(
    [
      f({ odometer: 50000, date: "2026-01-01" }),
      f({ odometer: 50200, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
      f({ odometer: 300, date: "2026-01-25" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: new Date(2026, 0, 27, 12).getTime(),
  });
  assert.equal(summary.headlineValue, oneDp.format(20));
  assert.equal(summary.headlineCaption, "Last fill-up economy");
  assert.equal(summary.message, "");
});

console.log("\nWidget summary — overdue, future-dated and unreachable states");

function normalHistory() {
  return deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
      f({ odometer: 1900, date: "2026-02-12" }),
    ],
    "imperial",
  );
}

test("an overdue fill-up says it is due about now instead of printing the push day as a date", () => {
  // The forecast clamps daysUntilNextFillUp at 0, so its date is "now" —
  // the day the summary was built. On a widget that may sit undrawn for
  // days (iOS has no periodic refresh) that date goes stale overnight,
  // while "due about now" stays true.
  const summary = buildWidgetSummary({
    chain: normalHistory(),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: new Date(2026, 2, 5, 12).getTime(),
  });
  assert.equal(summary.nextFillUpText, "Fill-up due about now");
  assert.ok(
    summary.accessibilityLabel.includes("Fill-up due about now"),
    summary.accessibilityLabel,
  );
  assert.ok(
    !summary.accessibilityLabel.includes("Next fill-up around"),
    summary.accessibilityLabel,
  );
});

test("a future projected fill-up date is still printed as a date", () => {
  const summary = buildWidgetSummary({
    chain: normalHistory(),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.ok(
    summary.nextFillUpText.startsWith("Next fill-up around "),
    summary.nextFillUpText,
  );
  assert.ok(
    summary.nextFillUpText.includes(formatMonthDay(new Date(2026, 1, 26))),
    summary.nextFillUpText,
  );
});

test("a future-dated last fill-up is named as in the future, with the year", () => {
  // An imported backup can carry a fill-up dated after today. Shown as an
  // ordinary "Last fill-up 12 Mar" it reads as history; the dashboard hero
  // names the case, and the widget mirrors it.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-03-12" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  const parsed = parseIsoDate("2026-03-12");
  assert.ok(parsed !== null);
  assert.equal(
    summary.lastFillUpText,
    `Last fill-up dated ${formatDayMonthYear(parsed)}, in the future`,
  );
  assert.ok(
    summary.accessibilityLabel.includes(summary.lastFillUpText),
    summary.accessibilityLabel,
  );
});

test("a history of partial fill-ups only has a last fill-up but no economy", () => {
  // Partials never close a tank, so no interval is measured: the widget
  // must say two full tanks are needed, not headline a partial's volume
  // as if it were a tank's economy.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01", isPartial: true }),
      f({ odometer: 1100, date: "2026-01-10", isPartial: true }),
      f({ odometer: 1200, date: "2026-01-20", isPartial: true, volume: 5, totalCost: 17.5 }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.isEmpty, true);
  assert.equal(summary.headlineValue, "—");
  assert.equal(summary.message, "Economy needs two full tanks to measure");
  const parsed = parseIsoDate("2026-01-20");
  assert.ok(parsed !== null);
  assert.equal(
    summary.lastFillUpText,
    `Last fill-up ${formatMonthDay(parsed)} · ${formatNumber(5, 1)} gal`,
  );
  assert.equal(summary.nextFillUpText, "");
});

test("a blank vehicle name falls back to Fuel Logger in the label, with no empty sentence", () => {
  const summary = buildWidgetSummary({
    chain: normalHistory(),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "   " },
    now: NOW,
  });
  assert.equal(summary.vehicleName, "");
  assert.ok(
    summary.accessibilityLabel.startsWith("Fuel Logger."),
    summary.accessibilityLabel,
  );
  assert.ok(!summary.accessibilityLabel.includes(".."), summary.accessibilityLabel);
  assert.ok(!summary.accessibilityLabel.includes(". ."), summary.accessibilityLabel);
});

test("a stored date that does not parse says the last fill-up date is unknown", () => {
  const chain = deriveChain(
    [f({ odometer: 1000, date: "not-a-date", volume: 10 })],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.lastFillUpText, "Last fill-up date unknown");
});

test("no branch's accessibility label contains an empty sentence or starts with a period", () => {
  const suspiciousChain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-01-29" }),
      f({ odometer: 1900, date: "2026-02-12" }),
      f({ odometer: 2200, date: "2026-02-26" }),
      f({ odometer: 2500, date: "2026-03-12" }),
      f({ odometer: 2800, date: "2026-03-26", volume: 2, totalCost: 7 }),
    ],
    "imperial",
  );
  const suspiciousNow = new Date(2026, 2, 27, 12).getTime();
  // Suspicious without a usual: every earlier reading is also distrusted,
  // so trustedAverageEfficiency has nothing to stand in with. Fabricated
  // on the derived chain because the detector needs five prior readings
  // before it can flag one, by which point a usual exists.
  const suspiciousAlone = suspiciousChain.map((entry, i) =>
    i < suspiciousChain.length - 1
      ? { ...entry, isAnomaly: true, anomalyReason: "history" as const }
      : entry,
  );
  const futureChain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-03-12" }),
    ],
    "imperial",
  );
  const oneChain = deriveChain(
    [f({ odometer: 1000, date: "2026-01-01", volume: 10 })],
    "imperial",
  );
  const suspiciousAloneSummary = buildWidgetSummary({
    chain: suspiciousAlone,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: suspiciousNow,
  });
  // The substance of the suspicious-with-no-usual branch, not just its
  // punctuation: no figure stands in, the user is told to check the reading,
  // and the flagged figure itself appears in none of the summary's strings.
  assert.equal(suspiciousAloneSummary.headlineValue, "—");
  assert.equal(suspiciousAloneSummary.message, "Check this reading");
  assert.equal(suspiciousAloneSummary.isEmpty, true);
  const flaggedFigure = oneDp.format(150);
  for (const value of Object.values(suspiciousAloneSummary)) {
    if (typeof value === "string") {
      assert.ok(
        !value.includes(flaggedFigure),
        `flagged figure ${flaggedFigure} leaked into "${value}"`,
      );
    }
  }
  const summaries = [
    buildWidgetSummary({
      chain: [],
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: null,
      now: NOW,
    }),
    buildWidgetSummary({
      chain: deriveChain([], "imperial"),
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: NOW,
    }),
    buildWidgetSummary({
      chain: oneChain,
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: NOW,
    }),
    buildWidgetSummary({
      chain: normalHistory(),
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: NOW,
    }),
    buildWidgetSummary({
      chain: suspiciousChain,
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: suspiciousNow,
    }),
    suspiciousAloneSummary,
    buildWidgetSummary({
      chain: normalHistory(),
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: new Date(2026, 2, 5, 12).getTime(),
    }),
    buildWidgetSummary({
      chain: futureChain,
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "Roadster" },
      now: NOW,
    }),
    buildWidgetSummary({
      chain: normalHistory(),
      unitSystem: "imperial",
      currency: "USD",
      activeVehicle: { name: "   " },
      now: NOW,
    }),
  ];
  for (const summary of summaries) {
    const label = summary.accessibilityLabel;
    assert.ok(!label.includes(".."), label);
    assert.ok(!label.includes(". ."), label);
    assert.ok(!label.startsWith("."), label);
  }
});

test("a chain ending in a partial captions the measured figure as the last full tank's", () => {
  // The newest fill-up is a partial with no figure of its own, so the
  // headline scans back to the newest measured tank. Calling that figure
  // "last fill-up" economy beside the partial's date misattributes it.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1400, date: "2026-01-20", volume: 5, totalCost: 17.5, isPartial: true }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.headlineValue, oneDp.format(30));
  assert.equal(summary.headlineCaption, "Last full tank economy");
  assert.ok(
    summary.accessibilityLabel.includes(
      `Last full tank economy ${oneDp.format(30)} mpg`,
    ),
    summary.accessibilityLabel,
  );
});

test("a chain ending in a reset-closing full tank captions the older figure as last measured, not last full tank", () => {
  // The reset-closing tank is the newest full tank and has no figure of its
  // own, so the headline scans back to the tank before it. Captioning that
  // figure as the last full tank's attributes it to a tank that never
  // measured — the dashboard caption said the same, so both move together.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 100, date: "2026-01-20" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.headlineValue, oneDp.format(30));
  assert.equal(summary.headlineCaption, "Last measured economy");
  assert.ok(
    summary.accessibilityLabel.includes(
      `Last measured economy ${oneDp.format(30)} mpg`,
    ),
    summary.accessibilityLabel,
  );
  assert.ok(
    !summary.accessibilityLabel.includes("Last full tank economy"),
    summary.accessibilityLabel,
  );
});

test("a forecast due later today is due about now, not a date that is already today", () => {
  // Intervals of 13, 13 and 14 days average 13.3 days (the forecast rounds
  // to one decimal), so the projected instant is 10 Feb + 13.3 days — the
  // morning of 23 Feb. Read at 01:00 that day the fill-up is due in a
  // fraction of a day whose projected DATE is today: printing it would be
  // wrong tomorrow on a widget that may not redraw.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-14" }),
      f({ odometer: 1600, date: "2026-01-27" }),
      f({ odometer: 1900, date: "2026-02-10" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: new Date(2026, 1, 23, 1).getTime(),
  });
  assert.equal(summary.nextFillUpText, "Fill-up due about now");
});

test("a future-dated last full tank shows no next fill-up line", () => {
  // The forecast once clamped the negative elapsed time and promised the
  // next fill-up before this future-dated last one — both lines printed
  // inches apart on the widget. With no projection, the line is omitted.
  const chain = deriveChain(
    [
      f({ odometer: 1000, date: "2026-01-01" }),
      f({ odometer: 1300, date: "2026-01-15" }),
      f({ odometer: 1600, date: "2026-03-12" }),
    ],
    "imperial",
  );
  const summary = buildWidgetSummary({
    chain,
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: { name: "Roadster" },
    now: NOW,
  });
  assert.equal(summary.nextFillUpText, "");
  assert.ok(!summary.accessibilityLabel.includes("Next fill-up around"), summary.accessibilityLabel);
  assert.ok(!summary.accessibilityLabel.includes("due about now"), summary.accessibilityLabel);
});

test("vehicles exist but none is active says to choose one, not to add one", () => {
  // Every vehicle archived (or the selection cleared) is a state where
  // activeVehicle resolves to null while vehicles exist. Telling the user
  // to add a vehicle sends them to create a duplicate.
  const summary = buildWidgetSummary({
    chain: deriveChain([], "imperial"),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: null,
    hasAnyVehicle: true,
    now: NOW,
  });
  assert.equal(summary.message, "Choose a vehicle in Fuel Logger");
  assert.ok(
    summary.accessibilityLabel.includes("Choose a vehicle in Fuel Logger"),
    summary.accessibilityLabel,
  );
  assert.ok(!summary.message.includes("Add a vehicle"), summary.message);
});

test("no vehicles at all still says to add a vehicle", () => {
  // The default when the caller does not say: existing shapes keep the
  // fresh-install wording.
  const summary = buildWidgetSummary({
    chain: deriveChain([], "imperial"),
    unitSystem: "imperial",
    currency: "USD",
    activeVehicle: null,
    now: NOW,
  });
  assert.equal(summary.message, "Add a vehicle to see your fuel economy here");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
