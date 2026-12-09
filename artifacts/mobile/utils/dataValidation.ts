import { z } from "zod";

import { DEFAULT_CURRENCY, isSupportedCurrency } from "@/utils/currency";

import {
  COLOR_SCHEMES,
  FUEL_GRADES,
  FUEL_TYPES,
  type MaintenanceRecord,
  type MaintenanceReminder,
  type PersistedSettings,
  type Trip,
  type Vehicle,
} from "@/types";
import type { FillUp } from "@/types";

/**
 * Import/backup validation.
 *
 * Every path that brings data into the app from outside goes through here, and
 * nothing is silently dropped: a record that fails validation is reported to
 * the caller so the user learns their backup was partly rejected instead of
 * discovering months later that entries quietly vanished.
 */

const UNIT_SYSTEMS = ["imperial", "metric"] as const;

/**
 * A calendar date the user could actually have typed.
 *
 * The shape check alone (`/^\d{4}-\d{2}-\d{2}/`) admits dates that do not
 * exist: "2026-13-45" and "2026-02-30" both pass it, and `new Date(y, m-1,
 * d)` then rolls them over silently — 13 January becomes 14 February of the
 * next year, and 30 February becomes 2 March. A backup containing a typo
 * would be restored with the fill-up silently moved to a different day, and
 * every month bucket it belonged to would be wrong.
 *
 * So the month and day are checked against the length of the month, with
 * February allowed its leap day.
 */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isRealCalendarDate(value: string): boolean {
  // The stored shape is a calendar date, but a payload written by an older
  // build may carry a time suffix — the schema truncates to the first ten
  // characters, so the check is made on those ten.
  const match = ISO_DATE.exec(value.slice(0, 10));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  // Day 0 of the next month is the last day of this one, so the check is
  // `day <= daysInMonth` rather than a lookup table.
  const daysInMonth = new Date(year, month, 0).getDate();
  return day <= daysInMonth;
}

export const FillUpSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  unitSystem: z.enum(UNIT_SYSTEMS),
  date: z
    .string()
    .refine(isRealCalendarDate, "date must be a real calendar date (YYYY-MM-DD)")
    .transform((v) => v.slice(0, 10)),
  odometer: z.number().finite().nonnegative(),
  volume: z.number().finite().nonnegative(),
  pricePerUnit: z.number().finite().nonnegative(),
  totalCost: z.number().finite().nonnegative(),
  notes: z.string().nullish().transform((v) => v ?? ""),
  tripId: z.string().nullish().transform((v) => v ?? undefined),
  station: z
    .string()
    .nullish()
    .transform((v) => {
      const t = v?.trim();
      return t ? t : undefined;
    }),
  isPartial: z.boolean().nullish().transform((v) => v ?? undefined),
  fuelGrade: z.enum(FUEL_GRADES).nullish().transform((v) => v ?? undefined),
});

export interface NormalizeResult<T> {
  items: T[];
  /**
   * The raw-array position of each kept item, parallel to `items`.
   * Optional for consumers that never look at it: `items` stays the plain
   * records, but a caller reporting a kept-then-rejected record (a fill-up
   * for an unknown vehicle) needs the raw position, not the position in
   * the filtered list — the two bases collide otherwise.
   */
  sourceIndices?: number[];
  /** Records that were dropped, with the reason. Surfaced to the user. */
  rejected: { index: number; reason: string }[];
}

export function normalizeFillUps(raw: unknown): FillUp[] {
  return normalizeFillUpsWithReport(raw).items;
}

export function normalizeFillUpsWithReport(raw: unknown): NormalizeResult<FillUp> {
  const items: FillUp[] = [];
  const sourceIndices: number[] = [];
  const rejected: { index: number; reason: string }[] = [];
  const seenIds = new Set<string>();
  if (!Array.isArray(raw)) return { items, sourceIndices, rejected };

  // Two records with one id are the same record twice — a backup merged
  // into itself, say. Keeping both doubles their spend, and editing or
  // deleting one hits both, so the first is kept and later ones reported.
  const keep = (data: FillUp, index: number): void => {
    if (seenIds.has(data.id)) {
      rejected.push({ index, reason: "id: duplicate of an earlier record" });
      return;
    }
    seenIds.add(data.id);
    items.push(data);
    sourceIndices.push(index);
  };

  raw.forEach((item, index) => {
    const parsed = FillUpSchema.safeParse(item);
    if (parsed.success) {
      keep(parsed.data, index);
      return;
    }
    // A v1 backup carries the derived `efficiency` field. It is recomputed on
    // read now, so drop it rather than rejecting the record over it.
    if (item !== null && typeof item === "object" && "efficiency" in item) {
      const { efficiency: _ignored, ...rest } = item as Record<string, unknown>;
      const retry = FillUpSchema.safeParse(rest);
      if (retry.success) {
        keep(retry.data, index);
        return;
      }
    }
    const issue = parsed.error.issues[0];
    rejected.push({
      index,
      reason: issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid",
    });
  });

  return { items, sourceIndices, rejected };
}

const vehicleSchema = z.object({
  id: z.string().min(1),
  // The text fields are informational too, so they get the tank-size
  // treatment below: a bad value falls back to "" and the vehicle is kept.
  // Only `id` is strict, because it is the key everything else points at.
  name: z
    .string()
    .nullish()
    .catch("")
    .transform((v) => v ?? ""),
  make: z
    .string()
    .nullish()
    .catch("")
    .transform((v) => v ?? ""),
  model: z
    .string()
    .nullish()
    .catch("")
    .transform((v) => v ?? ""),
  year: z
    .string()
    .nullish()
    .catch("")
    .transform((v) => v ?? ""),
  fuelType: z
    .enum(FUEL_TYPES)
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
  // A tank size is an OPTIONAL, informational field. A negative or
  // non-numeric one is a typo in a field nobody has to fill in — and it used
  // to reject the whole vehicle, which removed it from the app AND stranded
  // every fill-up that referenced it, with nothing on screen saying so.
  //
  // So the bad value is dropped and the vehicle is kept. A missing tank size
  // costs the user a feature; a missing vehicle costs them their history.
  tankSize: z
    .number()
    .finite()
    .positive()
    .nullish()
    .catch(undefined)
    .transform((v) => (v === null ? undefined : v)),
  tankSizeUnit: z
    .enum(UNIT_SYSTEMS)
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
  archived: z
    .boolean()
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
  colorIndex: z
    .number()
    .int()
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
});

/** An instant a trip's timestamps have to be at least parseable as. */
function isParseableDate(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

const reminderSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  name: z.string(),
  intervalDistance: z.number().finite().positive(),
  unitSystem: z.enum(UNIT_SYSTEMS),
  lastServiceOdometer: z.number().finite().nonnegative(),
  // Optional, so an impossible date drops the field and keeps the reminder,
  // exactly as a bad optional vehicle field drops the field, not the vehicle.
  lastServiceDate: z
    .string()
    .refine(isRealCalendarDate, "lastServiceDate must be a real calendar date (YYYY-MM-DD)")
    .transform((v) => v.slice(0, 10))
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
  // A count of months: 1.5 stored as 1.5 would schedule the next service
  // mid-month, so it is rounded to the nearest whole month, at least 1.
  intervalMonths: z
    .number()
    .finite()
    .nonnegative()
    .optional()
    .transform((v) => (v === undefined ? undefined : Math.max(1, Math.round(v)))),
});

const recordSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  name: z.string(),
  date: z
    .string()
    .refine(isRealCalendarDate, "date must be a real calendar date (YYYY-MM-DD)")
    .transform((v) => v.slice(0, 10)),
  odometer: z.number().finite().nonnegative(),
  unitSystem: z.enum(UNIT_SYSTEMS),
  cost: z.number().finite().nonnegative().optional(),
  reminderId: z.string().optional(),
  notes: z.string().optional(),
  vendor: z.string().optional(),
});

const tripSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  name: z.string().default("Trip"),
  createdAt: z
    .string()
    .refine(isParseableDate, "createdAt must be a parseable date"),
  endedAt: z
    .string()
    .refine(isParseableDate, "endedAt must be a parseable date")
    .nullish()
    .catch(undefined)
    .transform((v) => v ?? undefined),
  startOdometer: z.number().finite().nonnegative().optional(),
  endOdometer: z.number().finite().nonnegative().optional(),
  startUnitSystem: z.enum(UNIT_SYSTEMS).optional(),
  endUnitSystem: z.enum(UNIT_SYSTEMS).optional(),
  cost: z.number().finite().nonnegative().optional(),
  notes: z.string().optional(),
});

export const PersistedSettingsSchema = z.object({
  unitSystem: z.enum(UNIT_SYSTEMS).optional(),
  currency: z.string().min(3).max(3).optional(),
  vehicles: z.array(vehicleSchema).optional(),
  activeVehicleId: z.string().nullish(),
  remindersEnabled: z.boolean().optional(),
  reminderDaysBefore: z.number().int().min(0).max(30).optional(),
  maintenanceReminders: z.array(reminderSchema).optional(),
  maintenanceRecords: z.array(recordSchema).optional(),
  trips: z.array(tripSchema).optional(),
  monthlyBudget: z.number().finite().nonnegative().nullish(),
  colorScheme: z.enum(COLOR_SCHEMES).optional(),
  hasCompletedOnboarding: z.boolean().optional(),
  odometerReminderEnabled: z.boolean().optional(),
});

export const DEFAULT_SETTINGS: PersistedSettings = {
  unitSystem: "imperial",
  currency: DEFAULT_CURRENCY,
  vehicles: [],
  activeVehicleId: null,
  remindersEnabled: false,
  reminderDaysBefore: 2,
  maintenanceReminders: [],
  maintenanceRecords: [],
  trips: [],
  monthlyBudget: null,
  colorScheme: "system",
  hasCompletedOnboarding: false,
  odometerReminderEnabled: false,
};

/**
 * Settings are validated FIELD BY FIELD, not as one object.
 *
 * Validating the whole object at once means a single malformed maintenance
 * reminder — from a backup written by a different version, or a partial write —
 * fails the entire parse and returns DEFAULT_SETTINGS. That empties `vehicles`,
 * and vehicles are the foreign key for every fill-up in the other store, so
 * the symptom is a user who opens the app to an empty dashboard and no obvious
 * way back. Losing one bad field is recoverable; losing the vehicle list is
 * not. A reviewer argued the impact was negligible; it is the worst failure
 * mode this function has.
 */
export function normalizeSettings(raw: unknown): PersistedSettings {
  return normalizeSettingsWithReport(raw).settings;
}

export interface SettingsNormalizeResult {
  settings: PersistedSettings;
  /** Vehicles that could not be parsed and were dropped. */
  droppedVehicles: { index: number; reason: string }[];
  /** Reminders dropped: unparseable, or for a vehicle kept nowhere. */
  droppedReminders: { index: number; reason: string }[];
  /** Service records dropped: unparseable, or for a vehicle kept nowhere. */
  droppedRecords: { index: number; reason: string }[];
  /** Trips dropped: unparseable, or for a vehicle kept nowhere. */
  droppedTrips: { index: number; reason: string }[];
  /**
   * Reminders whose vehicle is not in this settings block but IS a device
   * vehicle (see the `deviceVehicleIds` argument). Held apart from
   * `settings` — a replace would strand them — so a merge can keep them,
   * exactly as device-only fill-ups are held apart in `parseBackup`.
   */
  deviceOnlyReminders: MaintenanceReminder[];
  /** Service records held apart for the same reason. */
  deviceOnlyRecords: MaintenanceRecord[];
  /** Trips held apart for the same reason. */
  deviceOnlyTrips: Trip[];
}

/**
 * The same normalisation, but it reports what it dropped.
 *
 * A vehicle is the foreign key for every fill-up in the other store, so a
 * dropped vehicle is not a minor loss — it is the loss of a whole vehicle's
 * history, which becomes invisible. The import path needs to be able to say
 * so, because the user is the only one who can fix it.
 */
export function normalizeSettingsWithReport(
  raw: unknown,
  deviceVehicleIds: readonly string[] = [],
): SettingsNormalizeResult {
  const obj: Record<string, unknown> =
    raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const scalar = pick(obj, {
    unitSystem: z.enum(UNIT_SYSTEMS),
    currency: z.string().min(3).max(3),
    activeVehicleId: z.string().nullish(),
    remindersEnabled: z.boolean(),
    reminderDaysBefore: z.number().int().min(0).max(30),
    monthlyBudget: z.number().finite().nonnegative().nullish(),
    colorScheme: z.enum(COLOR_SCHEMES),
    hasCompletedOnboarding: z.boolean(),
    odometerReminderEnabled: z.boolean(),
  }) as Partial<PersistedSettings>;

  const pickedVehicles = pickArray(obj, "vehicles", vehicleSchema);
  const vehicles = pickedVehicles.items.map((v) => ({
    ...v,
    archived: v.archived ?? false,
    fuelType: v.fuelType ?? "gasoline",
  })) as Vehicle[];

  // A currency we do not support would make every Intl call throw at render
  // time, so an unrecognised code falls back rather than being stored.
  const rawCurrency = scalar.currency;
  const currency =
    typeof rawCurrency === "string" && isSupportedCurrency(rawCurrency)
      ? rawCurrency
      : DEFAULT_SETTINGS.currency;

  const pickedReminders = pickArray(obj, "maintenanceReminders", reminderSchema);
  const pickedRecords = pickArray(obj, "maintenanceRecords", recordSchema);
  const pickedTrips = pickArray(obj, "trips", tripSchema);

  // A reminder, service record or trip whose vehicle was dropped is
  // orphaned: every screen filters by vehicle, so it would be stored
  // invisibly, counted in the Settings subtitle, and re-exported forever —
  // the same ghost-record state parseBackup rejects fill-ups for. Now that
  // the vehicle list is resolved, drop those too and report them alongside
  // the unparseable ones, at their raw-array positions, so the load warning
  // and the import summary count each dropped record exactly once. Records
  // already rejected by pickArray never reach this filter, so nothing is
  // counted twice.
  //
  // One exception mirrors device-only fill-ups in parseBackup: a dependent
  // whose vehicle is not in this block but exists on the device is not
  // nowhere — a merge would display it, so it is held apart in the report's
  // device-only lists (never in `settings`, where a replace would strand
  // it) rather than dropped. Only a vehicle kept nowhere is reported as
  // dropped. On the load path no device ids are passed, so every orphaned
  // dependent is dropped exactly as before.
  const keptVehicleIds = new Set(vehicles.map((v) => v.id));
  const deviceIds = new Set(deviceVehicleIds);
  const dropOrphaned = <T extends { vehicleId: string }>(picked: {
    items: T[];
    sourceIndices: number[];
    rejected: { index: number; reason: string }[];
  }): {
    items: T[];
    deviceOnly: T[];
    rejected: { index: number; reason: string }[];
  } => {
    const items: T[] = [];
    const deviceOnly: T[] = [];
    const rejected = [...picked.rejected];
    picked.items.forEach((item, itemIndex) => {
      if (keptVehicleIds.has(item.vehicleId)) {
        items.push(item);
        return;
      }
      if (deviceIds.has(item.vehicleId)) {
        deviceOnly.push(item);
        return;
      }
      rejected.push({
        index: picked.sourceIndices[itemIndex] ?? itemIndex,
        reason: `vehicleId: no kept vehicle with id "${item.vehicleId}"`,
      });
    });
    rejected.sort((a, b) => a.index - b.index);
    return { items, deviceOnly, rejected };
  };
  const reminders = dropOrphaned(pickedReminders);
  const records = dropOrphaned(pickedRecords);
  const trips = dropOrphaned(pickedTrips);

  // The active vehicle has to name a vehicle in this list. An import can
  // carry an id from the device it was made on that exists nowhere here,
  // and addVehicle's `??` fallback never repairs an id that is set but
  // wrong — the dashboard would sit blank with vehicles in the list.
  //
  // An archived vehicle cannot be the active one when a non-archived
  // vehicle exists, for the same reason the picker hides it. When every
  // vehicle is archived there is no active vehicle at all. This is the
  // same three-line rule as resolveActiveVehicleId in utils/settingsOps
  // (which imports from here, so the twin is restated, not imported):
  // the active vehicle if it exists and is not archived, else the first
  // non-archived vehicle, else null.
  const activeVehicle = vehicles.find((v) => v.id === scalar.activeVehicleId);
  let activeVehicleId: string | null;
  if (activeVehicle && activeVehicle.archived !== true) {
    activeVehicleId = activeVehicle.id;
  } else {
    const fallback = vehicles.find((v) => v.archived !== true);
    activeVehicleId = fallback ? fallback.id : null;
  }

  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...scalar,
      currency,
      vehicles,
      activeVehicleId,
      maintenanceReminders: reminders.items as MaintenanceReminder[],
      maintenanceRecords: records.items as MaintenanceRecord[],
      trips: trips.items as Trip[],
    },
    droppedVehicles: pickedVehicles.rejected,
    droppedReminders: reminders.rejected,
    droppedRecords: records.rejected,
    droppedTrips: trips.rejected,
    deviceOnlyReminders: reminders.deviceOnly as MaintenanceReminder[],
    deviceOnlyRecords: records.deviceOnly as MaintenanceRecord[],
    deviceOnlyTrips: trips.deviceOnly as Trip[],
  };
}

/** Parses each named key independently, keeping the ones that are valid. */
function pick(
  obj: Record<string, unknown>,
  fields: Record<string, z.ZodTypeAny>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(fields)) {
    if (!(key in obj)) continue;
    const parsed = schema.safeParse(obj[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out;
}

/**
 * Parses an array, dropping only the elements that fail rather than the whole
 * list — and reporting what was dropped so the caller can tell the user.
 */
function pickArray<T>(
  obj: Record<string, unknown>,
  key: string,
  schema: z.ZodType<T>,
): {
  items: T[];
  rejected: { index: number; reason: string }[];
  /** The raw-array position of each kept item, parallel to `items`. */
  sourceIndices: number[];
} {
  const raw = obj[key];
  if (!Array.isArray(raw)) return { items: [], rejected: [], sourceIndices: [] };
  const out: T[] = [];
  const sourceIndices: number[] = [];
  const rejected: { index: number; reason: string }[] = [];
  const seenIds = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    const parsed = schema.safeParse(item);
    if (parsed.success) {
      // Same rule as fill-ups: two records with one id are one record
      // twice, and keeping both would double-count it everywhere.
      const id = (parsed.data as { id?: unknown }).id;
      if (typeof id === "string" && seenIds.has(id)) {
        rejected.push({ index, reason: "id: duplicate of an earlier record" });
      } else {
        if (typeof id === "string") seenIds.add(id);
        out.push(parsed.data);
        sourceIndices.push(index);
      }
    } else {
      const issue = parsed.error.issues[0];
      rejected.push({
        index,
        reason: issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid",
      });
    }
  }
  return { items: out, rejected, sourceIndices };
}

export interface ParsedBackup {
  fillUps: FillUp[];
  /**
   * Fill-ups whose vehicle is not in the backup but exists on this device.
   * Applied only by a merge: a replace would store them against vehicles
   * the backup's settings have just replaced away.
   */
  deviceOnlyFillUps: FillUp[];
  /**
   * Reminders, service records and trips whose vehicle is not in the backup
   * but exists on this device — the dependents' counterpart to
   * `deviceOnlyFillUps`, held apart for a merge and left out of a replace
   * for the same reason: a replace's settings replaced their vehicle away.
   */
  deviceOnlyReminders: MaintenanceReminder[];
  deviceOnlyRecords: MaintenanceRecord[];
  deviceOnlyTrips: Trip[];
  settings?: PersistedSettings;
  /** Human-readable summary shown before anything is written. */
  summary: {
    fillUpCount: number;
    rejectedCount: number;
    vehicleCount: number;
    /** Fill-ups that referenced a vehicle the backup did not contain. */
    unknownVehicleCount: number;
    /** Fill-ups held for a merge because their vehicle is only on this device. */
    deviceOnlyFillUpCount: number;
    /** Dependents held for a merge for the same device-only reason. */
    deviceOnlyReminderCount: number;
    deviceOnlyRecordCount: number;
    deviceOnlyTripCount: number;
    /** Vehicles that were dropped because their record was unusable. */
    droppedVehicleCount: number;
    droppedReminderCount: number;
    droppedRecordCount: number;
    droppedTripCount: number;
    hasSettings: boolean;
  };
  rejected: { index: number; reason: string }[];
}

/**
 * Parses a pasted or picked backup. Returns null only when the payload is not
 * a backup at all; a partly-valid backup parses, and reports what it dropped.
 *
 * `deviceVehicleIds` are the vehicles already on this device. A fill-up
 * for one of them is not unknown — a merge would display it — so it is
 * reported separately in `deviceOnlyFillUps` rather than rejected. Its
 * reminders, service records and trips get the same separation
 * (`deviceOnlyReminders`/`deviceOnlyRecords`/`deviceOnlyTrips`): one rule
 * for a backup's dependents, not opposite rules for fill-ups and the rest.
 */
export function parseBackup(
  rawText: string,
  deviceVehicleIds: readonly string[] = [],
): ParsedBackup | null {
  let raw: unknown = null;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.fillUps)) return null;

  const { items, sourceIndices, rejected } = normalizeFillUpsWithReport(obj.fillUps);
  const hasSettings =
    obj.settings !== undefined &&
    obj.settings !== null &&
    typeof obj.settings === "object";

  const normalized = hasSettings
    ? normalizeSettingsWithReport(obj.settings, deviceVehicleIds)
    : undefined;
  const settings = normalized?.settings;

  // A fill-up that points at a vehicle the backup does not contain can never
  // be shown: every screen filters by vehicle, so the record exists in
  // storage and is invisible everywhere. It is also the state the app got
  // into when a vehicle was deleted or dropped, and the app had no way to
  // reconnect those.
  //
  // So the reference is checked here, where both sides are known. A fill-up
  // whose vehicle is missing is reported rather than stored silently.
  //
  // The check only applies when the backup carries a settings block at
  // all: a fill-up-only backup has nothing to check against, and
  // rejecting every record in it would destroy the data it exists to
  // recover. A settings block with zero vehicles still counts — a
  // Replace import from it would store a history pointing at vehicles
  // that do not exist.
  //
  // A fill-up for a vehicle that is only on this device is kept apart
  // rather than rejected: a merge displays it, so rejecting it would
  // throw away data the user can see. It must not ride along with
  // `fillUps` itself, because a replace would write it against a
  // settings block that no longer contains its vehicle.
  const knownVehicleIds = new Set((settings?.vehicles ?? []).map((v) => v.id));
  const deviceIds = new Set(deviceVehicleIds);
  const checkVehicles = settings !== undefined;
  const keptFillUps: FillUp[] = [];
  const deviceOnlyFillUps: FillUp[] = [];
  const unknownVehicleRejections: { index: number; reason: string }[] = [];
  items.forEach((item, index) => {
    if (checkVehicles && !knownVehicleIds.has(item.vehicleId)) {
      if (deviceIds.has(item.vehicleId)) {
        deviceOnlyFillUps.push(item);
        return;
      }
      unknownVehicleRejections.push({
        // The raw position, the same base a schema rejection reports:
        // the filtered-list index would point at a different record.
        index: sourceIndices?.[index] ?? index,
        reason: `vehicleId: no vehicle with id "${item.vehicleId}" in this backup`,
      });
      return;
    }
    keptFillUps.push(item);
  });

  const allRejected = [...rejected, ...unknownVehicleRejections];

  return {
    fillUps: keptFillUps,
    deviceOnlyFillUps,
    deviceOnlyReminders: normalized?.deviceOnlyReminders ?? [],
    deviceOnlyRecords: normalized?.deviceOnlyRecords ?? [],
    deviceOnlyTrips: normalized?.deviceOnlyTrips ?? [],
    settings,
    summary: {
      fillUpCount: keptFillUps.length,
      rejectedCount: allRejected.length,
      vehicleCount: settings?.vehicles.length ?? 0,
      unknownVehicleCount: unknownVehicleRejections.length,
      deviceOnlyFillUpCount: deviceOnlyFillUps.length,
      deviceOnlyReminderCount: normalized?.deviceOnlyReminders.length ?? 0,
      deviceOnlyRecordCount: normalized?.deviceOnlyRecords.length ?? 0,
      deviceOnlyTripCount: normalized?.deviceOnlyTrips.length ?? 0,
      droppedVehicleCount: normalized?.droppedVehicles.length ?? 0,
      droppedReminderCount: normalized?.droppedReminders.length ?? 0,
      droppedRecordCount: normalized?.droppedRecords.length ?? 0,
      droppedTripCount: normalized?.droppedTrips.length ?? 0,
      hasSettings,
    },
    rejected: allRejected,
  };
}

/** The shape written by "Export Backup". */
export interface BackupFile {
  version: 2;
  exportedAt: string;
  fillUps: FillUp[];
  settings: PersistedSettings;
}

export function buildBackup(
  fillUps: FillUp[],
  settings: PersistedSettings,
): BackupFile {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    fillUps,
    settings,
  };
}
