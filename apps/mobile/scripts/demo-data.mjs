// The demo history the README screenshots are taken with.
//
// It is generated, not recorded: a seeded generator produces the same two
// vehicles, the same fourteen months of fill-ups and the same services on
// every run, dated backwards from the day the screenshots are captured so
// the forecast and "days since" figures are always current. Nothing here
// is anyone's real data.
//
// The shapes are the app's own (`types/index.ts`), and the result is
// written the way the app writes it (`utils/storage.ts`): one envelope
// per storage key.

const DAY = 24 * 60 * 60 * 1000;

/** A small seeded generator: the same sequence on every run. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const round = (value, places) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** Pump prices drift over the year instead of jumping around. */
function priceOn(date, base) {
  const years = date.getTime() / DAY / 365;
  return base + 0.08 * Math.sin(years * 2 * Math.PI) + 0.03 * Math.sin(years * 6 * Math.PI);
}

const STATIONS = [
  { name: "Nordring", offset: -0.03 },
  { name: "Hafenstrasse", offset: 0.0 },
  { name: "Autohof A7", offset: 0.11 },
  { name: "Marktplatz", offset: 0.02 },
  { name: "Lindenallee", offset: -0.05 },
];

function buildFillUps({ vehicleId, today, random, startOdometer, daysBack, lastDaysAgo, consumption, basePrice, grade, kmPerDay, partialEvery }) {
  const fillUps = [];
  let odometer = startOdometer;
  let date = new Date(today.getTime() - daysBack * DAY);
  const end = new Date(today.getTime() - lastDaysAgo * DAY);
  const start = date;
  let burnedSinceFull = 0;
  let afterPartial = false;
  let index = 0;

  // The opening tank: there is no interval before it to measure.
  fillUps.push(record(index++, date, odometer, 38.4, false));

  while (true) {
    // A splash is taken mid-journey, so the legs around it are short ones.
    const partial = partialEvery > 0 && index % partialEvery === partialEvery - 1;
    const short = partial || afterPartial;
    const distance = Math.round(short ? 260 + random() * 90 : 470 + random() * 200);
    const days = Math.max(3, Math.round(distance / kmPerDay + (random() - 0.5) * 4));
    const next = new Date(date.getTime() + days * DAY);
    if (next > end) break;
    date = next;
    odometer += distance;
    // The car settles in over the history, so the trend reads as improving
    // whatever month the screenshots are taken in.
    const progress = (date.getTime() - start.getTime()) / (end.getTime() - start.getTime());
    const settling = 1.05 - 0.07 * progress;
    burnedSinceFull += (distance * consumption * settling * (0.96 + random() * 0.08)) / 100;

    afterPartial = partial;
    if (partial) {
      // A splash on the road: it is charged to the next full tank.
      const volume = round(14 + random() * 8, 2);
      burnedSinceFull -= volume;
      fillUps.push(record(index++, date, odometer, volume, true));
    } else {
      fillUps.push(record(index++, date, odometer, round(burnedSinceFull, 2), false));
      burnedSinceFull = 0;
    }
  }

  // Move the whole history so its last entry lands on `lastDaysAgo`.
  const last = fillUps[fillUps.length - 1];
  const shift = Math.round((end.getTime() - new Date(`${last.date}T12:00:00`).getTime()) / DAY);
  for (const fillUp of fillUps) {
    const moved = new Date(new Date(`${fillUp.date}T12:00:00`).getTime() + shift * DAY);
    fillUp.date = isoDate(moved);
  }
  return fillUps;

  function record(i, when, reading, volume, isPartial) {
    // Mostly the usual two or three places, now and then somewhere else.
    const station = STATIONS[(i * 2 + Math.floor(random() * 3)) % STATIONS.length];
    const pricePerUnit = round(priceOn(when, basePrice) + station.offset, 3);
    return {
      id: `demo-${vehicleId}-${String(i).padStart(3, "0")}`,
      vehicleId,
      unitSystem: "metric",
      date: isoDate(when),
      odometer: reading,
      volume,
      pricePerUnit,
      totalCost: round(volume * pricePerUnit, 2),
      notes: "",
      station: station.name,
      isPartial,
      fuelGrade: grade,
    };
  }
}

/**
 * Builds the two storage values for a demo history ending on `today`.
 * `colorScheme` is the appearance the app should open in.
 */
export function buildDemoData(today, colorScheme) {
  const random = seeded(20260110);

  const golf = buildFillUps({
    vehicleId: "golf",
    today,
    random,
    startOdometer: 41280,
    daysBack: 430,
    lastDaysAgo: 4,
    consumption: 6.1,
    basePrice: 1.74,
    grade: "regular",
    kmPerDay: 52,
    partialEvery: 9,
  });
  const camper = buildFillUps({
    vehicleId: "camper",
    today,
    random,
    startOdometer: 118450,
    daysBack: 300,
    lastDaysAgo: 19,
    consumption: 8.4,
    basePrice: 1.63,
    grade: "diesel",
    kmPerDay: 21,
    partialEvery: 0,
  });

  const golfOdometer = golf[golf.length - 1].odometer;
  const daysAgo = (days) => isoDate(new Date(today.getTime() - days * DAY));
  const stamp = (days) => new Date(today.getTime() - days * DAY).toISOString();

  // A finished trip in the summer, and one that is still running.
  const summer = golf.filter((f) => f.date >= daysAgo(168) && f.date <= daysAgo(150));
  for (const fillUp of summer) fillUp.tripId = "trip-dolomites";
  golf[golf.length - 1].tripId = "trip-coast";
  golf[golf.length - 1].notes = "Motorway most of the way";

  const settings = {
    unitSystem: "metric",
    currency: "EUR",
    vehicles: [
      { id: "golf", name: "Golf", make: "Volkswagen", model: "Golf 1.5 TSI", year: "2022", fuelType: "gasoline", tankSize: 50, tankSizeUnit: "metric", colorIndex: 0 },
      { id: "camper", name: "Camper", make: "Volkswagen", model: "California", year: "2019", fuelType: "diesel", tankSize: 70, tankSizeUnit: "metric", colorIndex: 2 },
    ],
    activeVehicleId: "golf",
    remindersEnabled: false,
    reminderDaysBefore: 2,
    maintenanceReminders: [
      { id: "rem-oil", vehicleId: "golf", name: "Oil change", intervalDistance: 15000, unitSystem: "metric", lastServiceOdometer: golfOdometer - 13900, lastServiceDate: daysAgo(318), intervalMonths: 12 },
      { id: "rem-tyres", vehicleId: "golf", name: "Tyre rotation", intervalDistance: 10000, unitSystem: "metric", lastServiceOdometer: golfOdometer - 4150, lastServiceDate: daysAgo(96) },
      { id: "rem-brake", vehicleId: "golf", name: "Brake fluid", intervalDistance: 40000, unitSystem: "metric", lastServiceOdometer: golfOdometer - 17800, lastServiceDate: daysAgo(402), intervalMonths: 24 },
    ],
    maintenanceRecords: [
      { id: "rec-1", vehicleId: "golf", name: "Brake fluid", date: daysAgo(402), odometer: golfOdometer - 17800, unitSystem: "metric", cost: 89, reminderId: "rem-brake", vendor: "Werkstatt Lindner" },
      { id: "rec-2", vehicleId: "golf", name: "Oil change", date: daysAgo(318), odometer: golfOdometer - 13900, unitSystem: "metric", cost: 139, reminderId: "rem-oil", vendor: "Werkstatt Lindner" },
      { id: "rec-3", vehicleId: "golf", name: "Wiper blades", date: daysAgo(201), odometer: golfOdometer - 9300, unitSystem: "metric", cost: 34, notes: "Front pair" },
      { id: "rec-4", vehicleId: "golf", name: "Tyre rotation", date: daysAgo(96), odometer: golfOdometer - 4150, unitSystem: "metric", cost: 45, reminderId: "rem-tyres", vendor: "Reifen Brandt" },
    ],
    trips: [
      {
        id: "trip-dolomites",
        vehicleId: "golf",
        name: "Dolomites week",
        createdAt: stamp(170),
        endedAt: stamp(149),
        startOdometer: summer.length > 0 ? summer[0].odometer - 540 : undefined,
        endOdometer: summer.length > 0 ? summer[summer.length - 1].odometer + 180 : undefined,
        startUnitSystem: "metric",
        endUnitSystem: "metric",
        cost: 86,
        notes: "Brenner toll and two nights of parking",
      },
      {
        id: "trip-coast",
        vehicleId: "golf",
        name: "North Sea coast",
        createdAt: stamp(6),
        startOdometer: golfOdometer - 310,
        startUnitSystem: "metric",
        cost: 12,
      },
    ],
    monthlyBudget: 160,
    colorScheme,
    hasCompletedOnboarding: true,
    odometerReminderEnabled: false,
  };

  const savedAt = today.getTime();
  return {
    "@fuel_logger/fillups/v2": JSON.stringify({ v: 2, savedAt, data: [...golf, ...camper] }),
    "@fuel_logger/settings/v2": JSON.stringify({ v: 2, savedAt, data: settings }),
  };
}
