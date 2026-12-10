import type { UnitSystem } from "@/utils/units";

/**
 * The domain model.
 *
 * This module deliberately has no dependency on React, on the storage layer
 * or on any context. Everything else in the app imports its types from here,
 * so the dependency arrow points from framework -> domain, never the reverse.
 * (It used to point the other way: utils/co2.ts imported from
 * context/FuelContext, which made the pure math untestable in isolation.)
 */

export const FUEL_GRADES = [
  "regular",
  "midgrade",
  "premium",
  "diesel",
  "e85",
] as const;
export type FuelGrade = (typeof FUEL_GRADES)[number];

export const FUEL_TYPES = ["gasoline", "diesel", "e85", "hybrid"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];
export const DEFAULT_FUEL_TYPE: FuelType = "gasoline";

export const COLOR_SCHEMES = ["light", "dark", "system"] as const;
export type ColorSchemePreference = (typeof COLOR_SCHEMES)[number];

/**
 * A single refuelling.
 *
 * Numbers are stored exactly as the user entered them, tagged with the unit
 * system they were entered in. Nothing is normalised on write — converting a
 * value the user can see and edit loses information and makes the stored
 * record a lie. Conversion happens on read, in utils/analytics.ts, where the
 * display unit system is known.
 *
 * `efficiency` is deliberately absent. Fuel economy is a property of the gap
 * *between* two fill-ups, not of one record, so it is derived on read. Storing
 * it is what allowed it to silently drift out of date whenever a record was
 * edited, deleted, or backdated.
 */
export interface FillUp {
  id: string;
  vehicleId: string;
  unitSystem: UnitSystem;
  /** ISO date, YYYY-MM-DD. Time of day is not recorded. */
  date: string;
  odometer: number;
  volume: number;
  pricePerUnit: number;
  totalCost: number;
  notes: string;
  tripId?: string;
  station?: string;
  /** A partial fill does not empty the tank, so it cannot end an economy interval. */
  isPartial?: boolean;
  fuelGrade?: FuelGrade;
}

export interface Vehicle {
  id: string;
  name: string;
  make: string;
  model: string;
  year: string;
  fuelType: FuelType;
  /** Capacity of a full tank, in `tankSizeUnit`. */
  tankSize?: number;
  tankSizeUnit?: UnitSystem;
  /** Archived vehicles keep their history but drop out of the picker. */
  archived?: boolean;
  colorIndex?: number;
}

/** An upcoming service, tracked against distance travelled. */
export interface MaintenanceReminder {
  id: string;
  vehicleId: string;
  name: string;
  /** How often the service falls due, in `unitSystem` distance. */
  intervalDistance: number;
  unitSystem: UnitSystem;
  lastServiceOdometer: number;
  /** Day of the last service, used for the "due in N days" line. */
  lastServiceDate?: string;
  /**
   * Whole months between services; absent means no calendar trigger. A
   * stored value is rounded to at least 1 on load, so 0 never survives
   * into the app as a sentinel.
   */
  intervalMonths?: number;
}

/** A completed service. This is the service *history*; a reminder is a promise. */
export interface MaintenanceRecord {
  id: string;
  vehicleId: string;
  name: string;
  date: string;
  odometer: number;
  unitSystem: UnitSystem;
  cost?: number;
  /** Set when this record satisfies a reminder, so the interval resets. */
  reminderId?: string;
  notes?: string;
  vendor?: string;
}

export interface Trip {
  id: string;
  vehicleId: string;
  name: string;
  createdAt: string;
  endedAt?: string;
  startOdometer?: number;
  endOdometer?: number;
  /**
   * The unit system each odometer reading was entered in, exactly as for
   * FillUp.odometer. Both are tagged because a trip can straddle a change of
   * units, and subtracting a kilometre reading from a mile reading is the kind
   * of error that looks like a plausible number.
   */
  startUnitSystem?: UnitSystem;
  endUnitSystem?: UnitSystem;
  cost?: number;
  notes?: string;
}

export interface PersistedSettings {
  unitSystem: UnitSystem;
  /** ISO 4217 code. Fuel is bought in local currency nearly everywhere. */
  currency: string;
  vehicles: Vehicle[];
  activeVehicleId: string | null;
  remindersEnabled: boolean;
  reminderDaysBefore: number;
  maintenanceReminders: MaintenanceReminder[];
  maintenanceRecords: MaintenanceRecord[];
  trips: Trip[];
  monthlyBudget: number | null;
  colorScheme: ColorSchemePreference;
  /** Seeds the defaults on first launch, then goes unused. */
  hasCompletedOnboarding?: boolean;
  odometerReminderEnabled?: boolean;
}
