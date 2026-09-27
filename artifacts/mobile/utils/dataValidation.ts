import { z } from "zod";

import type { FillUp } from "@/context/FuelContext";
import type {
  MaintenanceReminder,
  PersistedSettings,
  Trip,
  Vehicle,
} from "@/context/SettingsContext";
import { DEFAULT_FUEL_TYPE } from "@/utils/co2";

const UNIT_SYSTEMS = ["imperial", "metric"] as const;
const FUEL_GRADES = [
  "regular",
  "midgrade",
  "premium",
  "diesel",
  "e85",
] as const;
const FUEL_TYPES = ["gasoline", "diesel", "e85", "hybrid"] as const;
const COLOR_SCHEMES = ["light", "dark", "system"] as const;

export const FillUpSchema = z.object({
  id: z.string(),
  vehicleId: z.string(),
  unitSystem: z.enum(UNIT_SYSTEMS),
  date: z.string(),
  odometer: z.number().finite(),
  volume: z.number().finite().positive(),
  pricePerUnit: z.number().finite(),
  totalCost: z.number().finite(),
  notes: z
    .string()
    .nullish()
    .transform((v) => v ?? ""),
  efficiency: z
    .number()
    .finite()
    .nullish()
    .transform((v) => v ?? null),
  tripId: z
    .string()
    .nullish()
    .transform((v) => v ?? undefined),
  station: z
    .string()
    .nullish()
    .transform((v) => v ?? undefined),
  isPartial: z
    .boolean()
    .nullish()
    .transform((v) => v ?? undefined),
  fuelGrade: z
    .enum(FUEL_GRADES)
    .nullish()
    .transform((v) => v ?? undefined),
});

export function normalizeFillUps(raw: unknown): FillUp[] {
  if (!Array.isArray(raw)) return [];
  const result: FillUp[] = [];
  for (const item of raw) {
    const parsed = FillUpSchema.safeParse(item);
    if (parsed.success) result.push(parsed.data);
  }
  return result;
}

const vehicleSchema = z.object({
  id: z.string(),
  name: z.string(),
  make: z.string(),
  model: z.string(),
  year: z.string(),
  fuelType: z.enum(FUEL_TYPES).optional(),
  tankSize: z.number().finite().optional(),
  tankSizeUnit: z.enum(UNIT_SYSTEMS).optional(),
});

export const PersistedSettingsSchema = z.object({
  unitSystem: z.enum(UNIT_SYSTEMS).optional(),
  vehicles: z.array(vehicleSchema).optional(),
  activeVehicleId: z.string().nullish(),
  remindersEnabled: z.boolean().optional(),
  reminderDaysBefore: z.number().optional(),
  maintenanceReminders: z.array(z.unknown()).optional(),
  trips: z.array(z.unknown()).optional(),
  monthlyBudget: z.number().nullish(),
  colorScheme: z.enum(COLOR_SCHEMES).optional(),
});

const DEFAULT_SETTINGS: PersistedSettings = {
  unitSystem: "imperial",
  vehicles: [],
  activeVehicleId: null,
  remindersEnabled: false,
  reminderDaysBefore: 2,
  maintenanceReminders: [],
  trips: [],
  monthlyBudget: null,
  colorScheme: "system",
};

export function normalizeSettings(raw: unknown): PersistedSettings {
  let parsed: Partial<PersistedSettings> = {};
  if (raw !== null && typeof raw === "object") {
    const result = PersistedSettingsSchema.safeParse(raw);
    if (result.success) {
      parsed = result.data as Partial<PersistedSettings>;
    }
  }
  const vehicles: Vehicle[] = (parsed.vehicles ?? []).map((v) => ({
    ...v,
    fuelType: v.fuelType ?? DEFAULT_FUEL_TYPE,
  }));
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    vehicles,
    maintenanceReminders: (parsed.maintenanceReminders ??
      []) as MaintenanceReminder[],
    trips: (parsed.trips ?? []) as Trip[],
  };
}

export function parseBackup(
  rawText: string,
): { fillUps: FillUp[]; settings?: PersistedSettings } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || !Array.isArray(obj.fillUps)) return null;
  const settings =
    obj.settings !== undefined &&
    typeof obj.settings === "object" &&
    obj.settings !== null
      ? normalizeSettings(obj.settings)
      : undefined;
  return { fillUps: normalizeFillUps(obj.fillUps), settings };
}
