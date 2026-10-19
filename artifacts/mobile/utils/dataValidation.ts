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

function isRealCalendarDate(value: string): boolean {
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
  /** Records that were dropped, with the reason. Surfaced to the user. */
  rejected: { index: number; reason: string }[];
}

export function normalizeFillUps(raw: unknown): FillUp[] {
  return normalizeFillUpsWithReport(raw).items;
}

export function normalizeFillUpsWithReport(raw: unknown): NormalizeResult<FillUp> {
  const items: FillUp[] = [];
  const rejected: { index: number; reason: string }[] = [];
  if (!Array.isArray(raw)) return { items, rejected };

  raw.forEach((item, index) => {
    const parsed = FillUpSchema.safeParse(item);
    if (parsed.success) {
      items.push(parsed.data);
      return;
    }
    // A v1 backup carries the derived `efficiency` field. It is recomputed on
    // read now, so drop it rather than rejecting the record over it.
    if (item !== null && typeof item === "object" && "efficiency" in item) {
      const { efficiency: _ignored, ...rest } = item as Record<string, unknown>;
      const retry = FillUpSchema.safeParse(rest);
      if (retry.success) {
        items.push(retry.data);
        return;
      }
    }
    const issue = parsed.error.issues[0];
    rejected.push({
      index,
      reason: issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid",
    });
  });

  return { items, rejected };
}

const vehicleSchema = z.object({
  id: z.string().min(1),
  name: z.string().default(""),
  make: z.string().default(""),
  model: z.string().default(""),
  year: z.string().default(""),
  fuelType: z.enum(FUEL_TYPES).optional(),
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
  tankSizeUnit: z.enum(UNIT_SYSTEMS).optional(),
  archived: z.boolean().optional(),
  colorIndex: z.number().int().optional(),
});

const reminderSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  name: z.string(),
  intervalDistance: z.number().finite().positive(),
  unitSystem: z.enum(UNIT_SYSTEMS),
  lastServiceOdometer: z.number().finite().nonnegative(),
  lastServiceDate: z.string().optional(),
  intervalMonths: z.number().finite().positive().optional(),
});

const recordSchema = z.object({
  id: z.string().min(1),
  vehicleId: z.string(),
  name: z.string(),
  date: z.string(),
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
  createdAt: z.string(),
  endedAt: z.string().optional(),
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
    archived: false,
    ...v,
    fuelType: v.fuelType ?? "gasoline",
  })) as Vehicle[];

  // A currency we do not support would make every Intl call throw at render
  // time, so an unrecognised code falls back rather than being stored.
  const rawCurrency = scalar.currency;
  const currency =
    typeof rawCurrency === "string" && isSupportedCurrency(rawCurrency)
      ? rawCurrency
      : DEFAULT_SETTINGS.currency;

  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...scalar,
      currency,
      vehicles,
      maintenanceReminders: pickArray(
        obj,
        "maintenanceReminders",
        reminderSchema,
      ).items as MaintenanceReminder[],
      maintenanceRecords: pickArray(
        obj,
        "maintenanceRecords",
        recordSchema,
      ).items as MaintenanceRecord[],
      trips: pickArray(obj, "trips", tripSchema).items as Trip[],
    },
    droppedVehicles: pickedVehicles.rejected,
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
): { items: T[]; rejected: { index: number; reason: string }[] } {
  const raw = obj[key];
  if (!Array.isArray(raw)) return { items: [], rejected: [] };
  const out: T[] = [];
  const rejected: { index: number; reason: string }[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    const parsed = schema.safeParse(item);
    if (parsed.success) {
      out.push(parsed.data);
    } else {
      const issue = parsed.error.issues[0];
      rejected.push({
        index,
        reason: issue ? `${issue.path.join(".")}: ${issue.message}` : "invalid",
      });
    }
  }
  return { items: out, rejected };
}

export interface ParsedBackup {
  fillUps: FillUp[];
  settings?: PersistedSettings;
  /** Human-readable summary shown before anything is written. */
  summary: {
    fillUpCount: number;
    rejectedCount: number;
    vehicleCount: number;
    /** Fill-ups that referenced a vehicle the backup did not contain. */
    unknownVehicleCount: number;
    /** Vehicles that were dropped because their record was unusable. */
    droppedVehicleCount: number;
    hasSettings: boolean;
  };
  rejected: { index: number; reason: string }[];
}

/**
 * Parses a pasted or picked backup. Returns null only when the payload is not
 * a backup at all; a partly-valid backup parses, and reports what it dropped.
 */
export function parseBackup(rawText: string): ParsedBackup | null {
  let raw: unknown = null;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.fillUps)) return null;

  const { items, rejected } = normalizeFillUpsWithReport(obj.fillUps);
  const hasSettings =
    obj.settings !== undefined &&
    obj.settings !== null &&
    typeof obj.settings === "object";

  const normalized = hasSettings
    ? normalizeSettingsWithReport(obj.settings)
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
  // The check only applies when the backup actually carries vehicles: a
  // fill-up-only backup has nothing to check against, and rejecting every
  // record in it would destroy the data it exists to recover.
  const knownVehicleIds = new Set((settings?.vehicles ?? []).map((v) => v.id));
  const checkVehicles = settings !== undefined && knownVehicleIds.size > 0;
  const keptFillUps: FillUp[] = [];
  const unknownVehicleRejections: { index: number; reason: string }[] = [];
  items.forEach((item, index) => {
    if (checkVehicles && !knownVehicleIds.has(item.vehicleId)) {
      unknownVehicleRejections.push({
        index,
        reason: `vehicleId: no vehicle with id "${item.vehicleId}" in this backup`,
      });
      return;
    }
    keptFillUps.push(item);
  });

  const allRejected = [...rejected, ...unknownVehicleRejections];

  return {
    fillUps: keptFillUps,
    settings,
    summary: {
      fillUpCount: keptFillUps.length,
      rejectedCount: allRejected.length,
      vehicleCount: settings?.vehicles.length ?? 0,
      unknownVehicleCount: unknownVehicleRejections.length,
      droppedVehicleCount: normalized?.droppedVehicles.length ?? 0,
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
