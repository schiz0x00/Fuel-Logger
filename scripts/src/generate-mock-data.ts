/**
 * Generates a large, realistic set of metric mock data for Fuel Logger.
 *
 * Run:   pnpm --filter @workspace/scripts exec tsx ./src/generate-mock-data.ts
 * Output: fuel-tracker-backup.json
 *
 * Import via Settings → Import Data → Choose File (paste the JSON as a
 * fallback).
 *
 * Schema:
 *   { version: 2, exportedAt: string, fillUps: FillUp[],
 *     settings: PersistedSettings } — settings carries vehicles,
 *     maintenanceReminders, maintenanceRecords and trips alongside the
 *     unit/currency/reminder preferences.
 */

import { writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─── Helpers ────────────────────────────────────────────────────────────────

const rand = (min: number, max: number) => Math.random() * (max - min) + min;
const randInt = (min: number, max: number) => Math.round(rand(min, max));
const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

function isoDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

function generateDates(start: Date, end: Date, count: number): Date[] {
  const span = end.getTime() - start.getTime();
  const step = span / count;
  const dates: Date[] = [];
  for (let i = 0; i < count; i++) {
    const base = start.getTime() + step * i;
    const jitter = (Math.random() - 0.5) * step * 0.6;
    dates.push(new Date(base + jitter));
  }
  dates.sort((a, b) => a.getTime() - b.getTime());
  return dates;
}

// ─── Vehicle Profiles (metric) ──────────────────────────────────────────────

interface VehicleProfile {
  id: string;
  name: string;
  make: string;
  model: string;
  year: string;
  fuelType: "gasoline" | "diesel" | "e85" | "hybrid";
  tankSizeL: number;
  avgConsumption: number;  // L/100km
  avgKmPerYear: number;
  fillEveryKm: number;
  seasonalEff: [number, number, number, number]; // winter, spring, summer, fall
  stations: string[];
  fuelGrade: "regular" | "midgrade" | "premium" | "diesel" | "e85";
  startOdometer: number;
  startDate: Date;
}

const VEHICLES: VehicleProfile[] = [
  {
    id: "v1_golf",
    name: "Golf Daily",
    make: "Volkswagen",
    model: "Golf 8 1.5 TSI",
    year: "2023",
    fuelType: "gasoline",
    tankSizeL: 55,
    avgConsumption: 6.5,
    avgKmPerYear: 22000,
    fillEveryKm: 620,
    seasonalEff: [1.12, 1.0, 0.95, 1.05],
    stations: ["Shell", "BP", "Esso", "Aral", "Jet", "OMV", "Total", "Circle K", "Statoil", "Agip"],
    fuelGrade: "regular",
    startOdometer: 5000,
    startDate: new Date("2023-04-01"),
  },
  {
    id: "v2_bmw",
    name: "BMW Long Range",
    make: "BMW",
    model: "320d xDrive",
    year: "2022",
    fuelType: "diesel",
    tankSizeL: 50,
    avgConsumption: 5.0,
    avgKmPerYear: 35000,
    fillEveryKm: 800,
    seasonalEff: [1.08, 1.0, 0.93, 1.03],
    stations: ["Shell", "BP", "Aral", "Total", "OMV", "Esso", "Jet", "Circle K", "Avia", "Statoil"],
    fuelGrade: "diesel",
    startOdometer: 10000,
    startDate: new Date("2022-06-01"),
  },
  {
    id: "v3_toyota",
    name: "Corolla Hybrid",
    make: "Toyota",
    model: "Corolla Hybrid",
    year: "2024",
    fuelType: "hybrid",
    tankSizeL: 43,
    avgConsumption: 4.3,
    avgKmPerYear: 28000,
    fillEveryKm: 700,
    seasonalEff: [1.15, 1.0, 0.90, 1.08],
    stations: ["Shell", "BP", "Esso", "Aral", "Jet", "Total", "OMV", "Circle K", "Star", "Tango"],
    fuelGrade: "regular",
    startOdometer: 500,
    startDate: new Date("2024-02-01"),
  },
  {
    id: "v4_mx5",
    name: "MX-5 Weekend",
    make: "Mazda",
    model: "MX-5 ND 2.0",
    year: "2021",
    fuelType: "gasoline",
    tankSizeL: 45,
    avgConsumption: 8.2,
    avgKmPerYear: 10000,
    fillEveryKm: 400,
    seasonalEff: [1.20, 1.0, 0.92, 1.10],
    stations: ["Shell", "BP", "Esso", "Aral", "Jet", "Total", "OMV"],
    fuelGrade: "premium",
    startOdometer: 8000,
    startDate: new Date("2021-09-01"),
  },
  {
    id: "v5_transit",
    name: "Transit Cargo",
    make: "Ford",
    model: "Transit Custom 2.0 EcoBlue",
    year: "2020",
    fuelType: "diesel",
    tankSizeL: 70,
    avgConsumption: 8.5,
    avgKmPerYear: 40000,
    fillEveryKm: 600,
    seasonalEff: [1.10, 1.0, 0.95, 1.04],
    stations: ["Shell", "BP", "Aral", "Total", "OMV", "Esso", "Jet", "Avia", "Circle K", "Tamoil"],
    fuelGrade: "diesel",
    startOdometer: 15000,
    startDate: new Date("2020-04-01"),
  },
  {
    id: "v6_abarth",
    name: "Abarth Hot Hatch",
    make: "Abarth",
    model: "595 Competizione",
    year: "2019",
    fuelType: "gasoline",
    tankSizeL: 35,
    avgConsumption: 7.8,
    avgKmPerYear: 12000,
    fillEveryKm: 380,
    seasonalEff: [1.18, 1.0, 0.92, 1.12],
    stations: ["Shell", "BP", "Esso", "Aral", "Jet", "Tamoil", "Q8", "IP"],
    fuelGrade: "premium",
    startOdometer: 2000,
    startDate: new Date("2019-06-01"),
  },
  {
    id: "v7_volvo",
    name: "Volvo Family Wagon",
    make: "Volvo",
    model: "V90 T8 Recharge",
    year: "2022",
    fuelType: "hybrid",
    tankSizeL: 60,
    avgConsumption: 2.8,
    avgKmPerYear: 18000,
    fillEveryKm: 900,
    seasonalEff: [1.25, 1.0, 0.85, 1.10],
    stations: ["Shell", "BP", "Esso", "Aral", "Circle K", "OKQ8", "Ingo"],
    fuelGrade: "regular",
    startOdometer: 3000,
    startDate: new Date("2022-10-01"),
  },
];

// ─── Price Model (€/L) ─────────────────────────────────────────────────────

const BASE_PRICES: Record<string, number> = {
  regular: 1.68,
  midgrade: 1.78,
  premium: 1.92,
  diesel: 1.55,
  e85: 1.10,
};

const MONTHLY_PRICE_MODIFIERS: number[] = [
  // 2019
  0.92, 0.93, 0.95, 0.97, 0.98, 0.96,
  0.95, 0.94, 0.96, 0.97, 0.95, 0.94,
  // 2020
  0.93, 0.90, 0.85, 0.82, 0.80, 0.83,
  0.85, 0.86, 0.88, 0.90, 0.92, 0.94,
  // 2021
  0.95, 0.97, 1.00, 1.02, 1.04, 1.06,
  1.05, 1.04, 1.06, 1.08, 1.07, 1.05,
  // 2022
  1.06, 1.10, 1.18, 1.22, 1.20, 1.15,
  1.12, 1.10, 1.08, 1.10, 1.09, 1.06,
  // 2023
  1.04, 1.03, 1.02, 1.04, 1.03, 1.01,
  1.00, 1.02, 1.04, 1.06, 1.04, 1.02,
  // 2024
  1.00, 1.02, 1.05, 1.07, 1.06, 1.04,
  1.03, 1.01, 1.03, 1.06, 1.04, 1.02,
  // 2025
  1.01, 1.03, 1.06, 1.09, 1.08, 1.05,
  1.04, 1.02, 1.05, 1.07, 1.06, 1.03,
  // 2026
  1.02, 1.04, 1.07, 1.10, 1.09, 1.06,
  1.05,
];

function getPrice(fuelGrade: string, date: Date): number {
  const base = BASE_PRICES[fuelGrade] ?? 1.68;
  const monthIndex = (date.getFullYear() - 2019) * 12 + date.getMonth();
  const mod = monthIndex >= 0 && monthIndex < MONTHLY_PRICE_MODIFIERS.length
    ? MONTHLY_PRICE_MODIFIERS[monthIndex]
    : 1.05;
  const noise = 1 + (Math.random() - 0.5) * 0.04;
  return Math.round(base * mod * noise * 100) / 100;
}

// ─── Types ──────────────────────────────────────────────────────────────────

interface FillUp {
  id: string;
  vehicleId: string;
  unitSystem: "metric";
  date: string;
  odometer: number;
  volume: number;
  pricePerUnit: number;
  totalCost: number;
  notes: string;
  // No efficiency field: economy is derived from the gap between fill-ups,
  // never stored on a record, and the importer discards one if present.
  tripId?: string;
  station?: string;
  isPartial?: boolean;
  fuelGrade?: string;
}

interface Trip {
  id: string;
  vehicleId: string;
  name: string;
  createdAt: string;
  endedAt?: string;
}

interface MaintenanceReminder {
  id: string;
  vehicleId: string;
  name: string;
  intervalDistance: number;
  unitSystem: "metric";
  lastServiceOdometer: number;
}

interface MaintenanceRecord {
  id: string;
  vehicleId: string;
  name: string;
  date: string;
  odometer: number;
  unitSystem: "metric";
  cost?: number;
  notes?: string;
  vendor?: string;
}

// ─── Notes Pool ─────────────────────────────────────────────────────────────

const NOTE_POOLS: Record<string, string[]> = {
  default: [
    "", "", "", "", "", "", "", "", "", "",
    "", "", "", "", "", "", "", "", "", "",
    "Mixed commute", "City driving", "Motorway cruising",
    "Short trips", "Filled up before trip",
  ],
  v1_golf: [
    "", "", "", "", "", "", "A/C on full blast", "Winter tyres on",
    "Traffic jam heavy", "Economy run — 5.8 L/100km!",
    "Roof box fitted", "Filled up near work",
  ],
  v2_bmw: [
    "", "", "", "", "", "Autobahn cruising", "Business trip",
    "Long distance — 4.3 L/100km best", "Towing trailer",
    "AdBlue refill", "DPF regen completed",
  ],
  v3_toyota: [
    "", "", "", "", "", "Stop & go traffic", "EV mode mostly",
    "Regen braking city run", "Hybrid system working well",
    "Best tank: 3.9 L/100km!",
  ],
  v4_mx5: [
    "", "", "", "", "Spirited driving \ud83c\udfce\ufe0f", "Sunday canyon run",
    "Track day! \ud83c\udfc1", "Top down cruising", "Loud pedal fun",
  ],
  v5_transit: [
    "", "", "", "", "Heavy load", "Motorway delivery run",
    "City deliveries", "Full cargo", "Refrigerated run",
  ],
  v6_abarth: [
    "", "", "", "Record mode engaged", "Sport mode all day",
    "Exhaust pops & burbles \ud83d\udd25", "Canyon carving",
    "City ripper", "Weekend toy",
  ],
  v7_volvo: [
    "", "", "", "Charged at home", "Electric commute",
    "Polestar mode", "Family road trip",
    "Mostly electric this tank", "Sensus nav route",
  ],
};

function getNote(vehicleId: string): string {
  const pool = NOTE_POOLS[vehicleId] ?? NOTE_POOLS.default;
  return pick(pool);
}

// ─── Generate Fill-ups ─────────────────────────────────────────────────────

function generateFillUps(
  vehicle: VehicleProfile,
  endDate: Date,
  vehicleTrips: Trip[],
): FillUp[] {
  const years = (endDate.getTime() - vehicle.startDate.getTime()) / (365.25 * 24 * 3600 * 1000);
  const totalKm = vehicle.avgKmPerYear * years;
  const baseCount = Math.round(totalKm / vehicle.fillEveryKm);
  const count = Math.max(5, baseCount + randInt(-5, 10));

  const dates = generateDates(vehicle.startDate, endDate, count);
  const fillUps: FillUp[] = [];
  let currentOdo = vehicle.startOdometer;

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const month = date.getMonth();
    let si: number;
    if (month >= 11 || month <= 1) si = 0;
    else if (month <= 4) si = 1;
    else if (month <= 7) si = 2;
    else si = 3;

    const kmDriven = vehicle.fillEveryKm * (0.65 + Math.random() * 0.70) * vehicle.seasonalEff[si];
    currentOdo += Math.round(kmDriven);

    const isPartial = Math.random() < 0.07;
    let volume: number;
    if (isPartial) {
      volume = Math.round(rand(vehicle.tankSizeL * 0.20, vehicle.tankSizeL * 0.55) * 10) / 10;
    } else {
      volume = Math.round(rand(vehicle.tankSizeL * 0.72, vehicle.tankSizeL * 0.99) * 10) / 10;
    }

    const pricePerUnit = getPrice(vehicle.fuelGrade, date);
    const totalCost = Math.round(volume * pricePerUnit * 100) / 100;
    const station = pick(vehicle.stations);
    const notes = getNote(vehicle.id);

    // A fill-up carries a trip only when its date falls inside the trip's
    // window: tagging it with a journey from another year files fuel bought
    // outside the trip under the trip's cost.
    const fillDate = isoDate(date);
    const containingTrips = vehicleTrips.filter(
      (t) =>
        fillDate >= t.createdAt &&
        (t.endedAt === undefined || fillDate <= t.endedAt),
    );
    let tripId: string | undefined;
    if (containingTrips.length > 0 && Math.random() < 0.25) {
      tripId = pick(containingTrips).id;
    }

    fillUps.push({
      id: `fu_${vehicle.id}_${String(i).padStart(4, "0")}`,
      vehicleId: vehicle.id,
      unitSystem: "metric",
      date: isoDate(date),
      odometer: currentOdo,
      volume,
      pricePerUnit,
      totalCost,
      notes,
      tripId,
      station,
      isPartial: isPartial || undefined,
      fuelGrade: vehicle.fuelGrade,
    });
  }

  return fillUps;
}

// ─── Servicing Records ─────────────────────────────────────────────────────

// Servicing is service history, not fuel: a record with no fuel bought in it
// would land its whole cost in fuel spend and never reach the Service
// History screen, so these are MaintenanceRecords, carried in settings.
function generateServicing(): MaintenanceRecord[] {
  const servicing: FillUp[] = [
    { id: "srv_oil_golf_1",    vehicleId: "v1_golf",    unitSystem: "metric", date: "2024-06-15", odometer: 30500,  volume: 0, pricePerUnit: 0, totalCost: 289.00,  notes: "Oil change + filter — dealership",               station: "VW Dealer",      isPartial: true },
    { id: "srv_oil_golf_2",    vehicleId: "v1_golf",    unitSystem: "metric", date: "2025-12-10", odometer: 52000,  volume: 0, pricePerUnit: 0, totalCost: 310.00,  notes: "Oil change + inspection",                        station: "VW Dealer",      isPartial: true },
    { id: "srv_brakes_bmw",    vehicleId: "v2_bmw",     unitSystem: "metric", date: "2025-02-10", odometer: 78500,  volume: 0, pricePerUnit: 0, totalCost: 1240.00, notes: "Front & rear brake pads + discs",                 station: "BMW Service",    isPartial: true },
    { id: "srv_tires_bmw",     vehicleId: "v2_bmw",     unitSystem: "metric", date: "2024-11-20", odometer: 62000,  volume: 0, pricePerUnit: 0, totalCost: 960.00,  notes: "Winter tyres + alloy swap",                      station: "Tire Center",    isPartial: true },
    { id: "srv_tires_transit", vehicleId: "v5_transit",  unitSystem: "metric", date: "2025-01-20", odometer: 88000,  volume: 0, pricePerUnit: 0, totalCost: 780.00,  notes: "4x winter tyres + fitting",                      station: "Tire Center",    isPartial: true },
    { id: "srv_hybrid_toyota", vehicleId: "v3_toyota",   unitSystem: "metric", date: "2025-10-05", odometer: 38000,  volume: 0, pricePerUnit: 0, totalCost: 450.00,  notes: "Hybrid battery health check + software update",   station: "Toyota Service", isPartial: true },
    { id: "srv_timing_volvo",  vehicleId: "v7_volvo",    unitSystem: "metric", date: "2025-08-15", odometer: 45000,  volume: 0, pricePerUnit: 0, totalCost: 920.00,  notes: "Major service + polestar optimization",           station: "Volvo Dealer",   isPartial: true },
    { id: "srv_transit_clutch",vehicleId: "v5_transit",  unitSystem: "metric", date: "2024-08-01", odometer: 72000,  volume: 0, pricePerUnit: 0, totalCost: 1850.00, notes: "Clutch replacement + DMF",                        station: "Ford Truck Ctr", isPartial: true },
    { id: "srv_abarth_exh",    vehicleId: "v6_abarth",   unitSystem: "metric", date: "2024-04-20", odometer: 28000,  volume: 0, pricePerUnit: 0, totalCost: 650.00,  notes: "Record Monza exhaust fitted \ud83d\udca5",        station: "Abarth Garage",  isPartial: true },
    { id: "srv_mx5_service",   vehicleId: "v4_mx5",      unitSystem: "metric", date: "2024-07-01", odometer: 32000,  volume: 0, pricePerUnit: 0, totalCost: 540.00,  notes: "Annual service + transmission oil",               station: "Mazda Specialist",isPartial: true },
    { id: "srv_volvo_tyres",   vehicleId: "v7_volvo",    unitSystem: "metric", date: "2024-10-10", odometer: 28000,  volume: 0, pricePerUnit: 0, totalCost: 1100.00, notes: "Premium winter tyres 19\"",                       station: "Volvo Dealer",   isPartial: true },
  ];
  return servicing.map((s) => ({
    id: s.id,
    vehicleId: s.vehicleId,
    name: s.notes,
    date: s.date,
    odometer: s.odometer,
    unitSystem: s.unitSystem,
    cost: s.totalCost,
    vendor: s.station,
  }));
}

// ─── Trips ──────────────────────────────────────────────────────────────────

function generateTrips(): Trip[] {
  return [
    { id: "trip_alps",         vehicleId: "v2_bmw",    name: "Summer Road Trip — Alps",           createdAt: "2025-07-10", endedAt: "2025-07-24" },
    { id: "trip_berlin",       vehicleId: "v2_bmw",    name: "Berlin Business Trip",               createdAt: "2024-11-03", endedAt: "2024-11-07" },
    { id: "trip_croatia",      vehicleId: "v1_golf",   name: "Croatia Coast Holiday",             createdAt: "2025-08-01", endedAt: "2025-08-15" },
    { id: "trip_ski",          vehicleId: "v1_golf",   name: "Ski Trip — Austria",                createdAt: "2025-01-15", endedAt: "2025-01-19" },
    { id: "trip_paris",        vehicleId: "v3_toyota",  name: "Weekend in Paris",                  createdAt: "2024-09-20", endedAt: "2024-09-22" },
    { id: "trip_london",       vehicleId: "v2_bmw",    name: "London via Channel Tunnel",          createdAt: "2025-03-14", endedAt: "2025-03-18" },
    { id: "trip_nurburgring",  vehicleId: "v4_mx5",    name: "N\u00fcrburgring Track Day",        createdAt: "2025-05-20", endedAt: "2025-05-21" },
    { id: "trip_nurburgring2", vehicleId: "v6_abarth",  name: "Nordschleife Weekend",              createdAt: "2025-08-25", endedAt: "2025-08-26" },
    { id: "trip_delivery",     vehicleId: "v5_transit", name: "Intercity Delivery Run",            createdAt: "2025-06-10", endedAt: "2025-06-12" },
    { id: "trip_italy",        vehicleId: "v4_mx5",    name: "Tuscany Road Trip",                 createdAt: "2025-09-05", endedAt: "2025-09-14" },
    { id: "trip_munich",       vehicleId: "v3_toyota",  name: "Munich Oktoberfest",                createdAt: "2024-10-01", endedAt: "2024-10-05" },
    { id: "trip_spain",        vehicleId: "v5_transit", name: "Barcelona Delivery",                createdAt: "2025-04-01", endedAt: "2025-04-05" },
    { id: "trip_scandinavia",  vehicleId: "v2_bmw",    name: "Scandinavia Road Trip",             createdAt: "2025-06-20", endedAt: "2025-07-05" },
    { id: "trip_france",       vehicleId: "v1_golf",   name: "Provence Summer Vacation",          createdAt: "2024-07-20", endedAt: "2024-08-03" },
    { id: "trip_swiss",        vehicleId: "v7_volvo",   name: "Swiss Mountain Passes",             createdAt: "2025-07-01", endedAt: "2025-07-08" },
    { id: "trip_monaco",       vehicleId: "v6_abarth",  name: "Monaco Grand Prix Trip",            createdAt: "2025-05-22", endedAt: "2025-05-26" },
    { id: "trip_amsterdam",    vehicleId: "v7_volvo",   name: "Amsterdam Weekend",                 createdAt: "2024-06-14", endedAt: "2024-06-16" },
    { id: "trip_poland",       vehicleId: "v5_transit", name: "Warsaw Cargo Run",                  createdAt: "2025-09-01", endedAt: "2025-09-04" },
    { id: "trip_corsica",      vehicleId: "v4_mx5",    name: "Corsica Coastal Drive",             createdAt: "2024-09-01", endedAt: "2024-09-08" },
    { id: "trip_england",      vehicleId: "v1_golf",   name: "England South Coast Tour",          createdAt: "2024-04-10", endedAt: "2024-04-17" },
  ];
}

// ─── Maintenance Reminders ──────────────────────────────────────────────────

function generateMaintenance(vehicles: { id: string; name: string }[]): MaintenanceReminder[] {
  const baseOdo: Record<string, number> = {
    v1_golf: 35000, v2_bmw: 85000, v3_toyota: 28000,
    v4_mx5: 31000, v5_transit: 115000, v6_abarth: 35000, v7_volvo: 38000,
  };

  const reminders: MaintenanceReminder[] = [];
  let c = 1;
  for (const v of vehicles) {
    const odo = baseOdo[v.id] ?? 50000;
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Oil Change",                    intervalDistance: 15000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Tire Rotation",                 intervalDistance: 10000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Air Filter Replacement",        intervalDistance: 30000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Brake Fluid Change",            intervalDistance: 30000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Cabin Filter Replacement",      intervalDistance: 20000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Spark Plugs",                   intervalDistance: 60000, unitSystem: "metric", lastServiceOdometer: odo });
    reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Coolant Flush",                 intervalDistance: 50000, unitSystem: "metric", lastServiceOdometer: odo });

    if (v.id === "v2_bmw" || v.id === "v5_transit") {
      reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Timing Belt Inspection",      intervalDistance: 90000, unitSystem: "metric", lastServiceOdometer: odo });
    }
    if (v.id === "v3_toyota" || v.id === "v7_volvo") {
      reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "Hybrid Battery Service",      intervalDistance: 80000, unitSystem: "metric", lastServiceOdometer: odo });
    }
    if (v.id === "v5_transit") {
      reminders.push({ id: `mnt_${c++}`, vehicleId: v.id, name: "AdBlue Top-Up",              intervalDistance: 12000, unitSystem: "metric", lastServiceOdometer: odo });
    }
  }
  return reminders;
}

// ─── Main ───────────────────────────────────────────────────────────────────

function main() {
  const endDate = new Date("2026-07-19");

  const trips = generateTrips();

  let allFillUps: FillUp[] = [];
  for (const vehicle of VEHICLES) {
    // A fill-up can only carry one of its own vehicle's trips: tagging it
    // with another vehicle's trip would file it under a journey on a car
    // it was never driven in.
    const ownTrips = trips.filter((t) => t.vehicleId === vehicle.id);
    const fillUps = generateFillUps(vehicle, endDate, ownTrips);
    allFillUps = allFillUps.concat(fillUps);
    const last = fillUps[fillUps.length - 1];
    console.log(
      `  ${vehicle.name} (${vehicle.model}): ${fillUps.length} fill-ups, ` +
      `odo ${last?.odometer?.toLocaleString() ?? "\u2014"} km`
    );
  }

  const maintenanceRecords = generateServicing();
  console.log(`  + ${maintenanceRecords.length} service records`);

  allFillUps.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const vehicleEntries = VEHICLES.map((v) => ({
    id: v.id,
    name: v.name,
    make: v.make,
    model: v.model,
    year: v.year,
    fuelType: v.fuelType,
    tankSize: v.tankSizeL,
    tankSizeUnit: "metric" as const,
  }));

  const maintenanceReminders = generateMaintenance(vehicleEntries);

  const backup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    fillUps: allFillUps,
    settings: {
      unitSystem: "metric",
      // The price model above is €/L; without a currency the import reads
      // these prices as the default dollars.
      currency: "EUR",
      vehicles: vehicleEntries,
      activeVehicleId: "v1_golf",
      remindersEnabled: true,
      reminderDaysBefore: 2,
      maintenanceReminders,
      maintenanceRecords,
      trips,
      monthlyBudget: 350,
      colorScheme: "system",
    },
  };

  const outputPath = join(__dirname, "../../fuel-tracker-backup.json");
  const json = JSON.stringify(backup, null, 2);
  writeFileSync(outputPath, json, "utf-8");

  const mb = (Buffer.byteLength(json, "utf-8") / 1024 / 1024).toFixed(2);
  const fillUpCount = allFillUps.length;

  console.log(`\n\u2705 Done!`);
  console.log(`   ${fillUpCount} fill-ups`);
  console.log(`   ${maintenanceRecords.length} service records`);
  console.log(`   ${trips.length} trips`);
  console.log(`   ${maintenanceReminders.length} maintenance reminders`);
  console.log(`   File: ${outputPath}`);
  console.log(`   Size: ${mb} MB`);
  console.log(`\n\ud83d\udccc Import: Settings \u2192 Import Data \u2192 Choose File`);
  console.log(`   (open ${outputPath} in the picker; paste its JSON into the sheet as a fallback)`);
}

main();
