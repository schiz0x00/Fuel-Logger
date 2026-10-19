import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Appearance } from "react-native";

import { DEFAULT_FUEL_TYPE, type FuelType } from "@/types";
import type {
  ColorSchemePreference,
  MaintenanceRecord,
  MaintenanceReminder,
  PersistedSettings,
  Trip,
  Vehicle,
} from "@/types";
import { guessUnitSystemFromLocale, type UnitSystem } from "@/utils/units";
import { DEFAULT_SETTINGS, normalizeSettings } from "@/utils/dataValidation";
import { getEmissionFactor } from "@/utils/co2";
import { createId } from "@/utils/id";
import {
  errorMessage,
  loadJSONWithStatus,
  queueWrite,
  reportReadError,
  StorageKeys,
} from "@/utils/storage";

export type { Vehicle, MaintenanceReminder, MaintenanceRecord, Trip, PersistedSettings, FuelType };

// There is exactly one set of defaults in the app, and it lives in
// utils/dataValidation.ts beside the schema that validates against it
// (DEFAULT_SETTINGS). A second copy used to be declared here; it had to be kept
// in step by hand, and the fresh-install check in the load effect was written
// against it — which is how that check ended up unreachable.

interface SettingsContextValue extends PersistedSettings {
  activeVehicle: Vehicle | null;
  activeVehicles: Vehicle[];
  /** Archived vehicles, hidden from the picker but still holding history. */
  archivedVehicles: Vehicle[];
  kgPerLitre: number;
  setUnitSystem: (u: UnitSystem) => void;
  setCurrency: (code: string) => void;
  setMonthlyBudget: (v: number | null) => void;
  setColorScheme: (s: ColorSchemePreference) => void;
  setActiveVehicleId: (id: string | null) => void;
  completeOnboarding: (u: UnitSystem) => void;
  addVehicle: (data: Omit<Vehicle, "id">) => Vehicle;
  updateVehicle: (id: string, patch: Partial<Omit<Vehicle, "id">>) => void;
  setVehicleArchived: (id: string, archived: boolean) => void;
  deleteVehicle: (id: string) => void;
  setRemindersEnabled: (v: boolean) => void;
  setReminderDaysBefore: (v: number) => void;
  addMaintenanceReminder: (
    data: Omit<MaintenanceReminder, "id">,
  ) => MaintenanceReminder;
  updateMaintenanceReminder: (
    id: string,
    patch: Partial<Omit<MaintenanceReminder, "id">>,
  ) => void;
  deleteMaintenanceReminder: (id: string) => void;
  /** Records the service and resets that reminder's interval in one step. */
  completeMaintenance: (
    reminder: MaintenanceReminder,
    details: { date: string; odometer: number; cost?: number; vendor?: string; notes?: string },
  ) => MaintenanceRecord;
  addMaintenanceRecord: (
    data: Omit<MaintenanceRecord, "id">,
  ) => MaintenanceRecord;
  deleteMaintenanceRecord: (id: string) => void;
  addTrip: (data: Omit<Trip, "id" | "createdAt">) => Trip;
  updateTrip: (id: string, patch: Partial<Omit<Trip, "id" | "createdAt">>) => void;
  endTrip: (id: string) => void;
  deleteTrip: (id: string) => void;
  replaceAll: (settings: PersistedSettings) => Promise<void>;
  /**
   * Adds settings that are not already here.
   *
   * The counterpart to `replaceAll`. Merge keeps the user's current vehicles
   * and adds the imported ones, which is what combining two devices'
   * histories needs — a replace would throw away whichever side the user
   * did not import.
   */
  mergeAll: (settings: PersistedSettings) => Promise<void>;
  loading: boolean;
  /** Re-reads settings from storage. The way back from a failed read. */
  reload: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function applyColorScheme(scheme: ColorSchemePreference) {
  // RN 0.86 replaced the old `null` "follow the system" sentinel with the
  // explicit "unspecified" value. The ternary is hoisted out of the try
  // because Hermes V1 cannot lower conditionals inside a try body.
  const resolved = scheme === "system" ? "unspecified" : scheme;
  try {
    Appearance.setColorScheme(resolved);
  } catch (_) {}
}

function guessUnitSystem(): UnitSystem {
  try {
    return guessUnitSystemFromLocale(
      Intl.DateTimeFormat().resolvedOptions().locale,
    );
  } catch (_) {
    return "metric";
  }
}

/**
 * Unions two lists of records by id, with the incoming one winning.
 *
 * Used by the merge import, so a record that exists on both sides is not
 * duplicated -- which would show the user the same fill-up twice and
 * corrupt the tank-to-tank accounting around it.
 */
function unionById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  // Bumped by reload() to re-run the load effect, which is the only way back
  // from a payload AsyncStorage could not hand back.
  const [loadToken, setLoadToken] = useState(0);

  const reload = useCallback(() => setLoadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // The rejection handler is not defensive: chaining only .then would skip
    // the completion step below, and `loading` would stay true for the life of
    // the app with an unhandled rejection on top.
    loadJSONWithStatus(StorageKeys.settings, normalizeSettings, DEFAULT_SETTINGS)
      .then(
        (result) => {
          if (cancelled) return;
          // Seed the unit system from the device locale on a genuinely fresh
          // install. It used to be hardcoded to imperial, so every metric user
          // started life with the wrong units.
          //
          // "Fresh" has to come from the storage read itself. The previous
          // check — `hasCompletedOnboarding === undefined` — could never be
          // true: normalizeSettings spreads DEFAULT_SETTINGS, which sets the
          // field, so a first launch and a hundredth one were identical and
          // the locale guess never ran.
          const next: PersistedSettings = result.found
            ? result.value
            : { ...result.value, unitSystem: guessUnitSystem() };
          setState(next);
          applyColorScheme(next.colorScheme);
          reportReadError(StorageKeys.settings, null);
        },
        (error: unknown) => {
          if (cancelled) return;
          reportReadError(
            StorageKeys.settings,
            errorMessage(error, "Could not read your settings"),
          );
        },
      )
      .then(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadToken]);

  const update = useCallback((patch: Partial<PersistedSettings>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const setUnitSystem = useCallback(
    (unitSystem: UnitSystem) => update({ unitSystem }),
    [update],
  );
  const setCurrency = useCallback(
    (currency: string) => update({ currency }),
    [update],
  );
  const setMonthlyBudget = useCallback(
    (monthlyBudget: number | null) => update({ monthlyBudget }),
    [update],
  );
  const setColorScheme = useCallback(
    (colorScheme: ColorSchemePreference) => {
      applyColorScheme(colorScheme);
      update({ colorScheme });
    },
    [update],
  );
  const setActiveVehicleId = useCallback(
    (activeVehicleId: string | null) => update({ activeVehicleId }),
    [update],
  );
  const setRemindersEnabled = useCallback(
    (remindersEnabled: boolean) => update({ remindersEnabled }),
    [update],
  );
  const setReminderDaysBefore = useCallback(
    (reminderDaysBefore: number) => update({ reminderDaysBefore }),
    [update],
  );

  const completeOnboarding = useCallback(
    (unitSystem: UnitSystem) =>
      update({ unitSystem, hasCompletedOnboarding: true }),
    [update],
  );

  const addVehicle = useCallback(
    (data: Omit<Vehicle, "id">) => {
      const vehicle: Vehicle = {
        ...data,
        fuelType: data.fuelType ?? DEFAULT_FUEL_TYPE,
        id: createId(),
      };
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          vehicles: [...prev.vehicles, vehicle],
          activeVehicleId: prev.activeVehicleId ?? vehicle.id,
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
      return vehicle;
    },
    [],
  );

  const updateVehicle = useCallback(
    (id: string, patch: Partial<Omit<Vehicle, "id">>) => {
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          vehicles: prev.vehicles.map((v) => (v.id === id ? { ...v, ...patch } : v)),
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
    },
    [],
  );

  const setVehicleArchived = useCallback(
    (id: string, archived: boolean) => updateVehicle(id, { archived }),
    [updateVehicle],
  );

  // Deleting a vehicle used to silently orphan every fill-up it owned, which
  // the user could not see or recover. Archiving is the default path; a real
  // delete is still available but has to be asked for explicitly.
  const deleteVehicle = useCallback((id: string) => {
    setState((prev) => {
      const vehicles = prev.vehicles.filter((v) => v.id !== id);
      const stillExists = vehicles.some((v) => v.id === prev.activeVehicleId);
      const next: PersistedSettings = {
        ...prev,
        vehicles,
        activeVehicleId: stillExists
          ? prev.activeVehicleId
          : (vehicles[0]?.id ?? null),
      };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const addMaintenanceReminder = useCallback(
    (data: Omit<MaintenanceReminder, "id">) => {
      const reminder: MaintenanceReminder = { ...data, id: createId() };
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          maintenanceReminders: [...prev.maintenanceReminders, reminder],
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
      return reminder;
    },
    [],
  );

  const updateMaintenanceReminder = useCallback(
    (id: string, patch: Partial<Omit<MaintenanceReminder, "id">>) => {
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          maintenanceReminders: prev.maintenanceReminders.map((r) =>
            r.id === id ? { ...r, ...patch } : r,
          ),
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
    },
    [],
  );

  const deleteMaintenanceReminder = useCallback((id: string) => {
    setState((prev) => {
      const next: PersistedSettings = {
        ...prev,
        maintenanceReminders: prev.maintenanceReminders.filter((r) => r.id !== id),
      };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const addMaintenanceRecord = useCallback(
    (data: Omit<MaintenanceRecord, "id">) => {
      const record: MaintenanceRecord = { ...data, id: createId() };
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          maintenanceRecords: [...prev.maintenanceRecords, record],
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
      return record;
    },
    [],
  );

  const deleteMaintenanceRecord = useCallback((id: string) => {
    setState((prev) => {
      const next: PersistedSettings = {
        ...prev,
        maintenanceRecords: prev.maintenanceRecords.filter((r) => r.id !== id),
      };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  /** Logging a service both records history and resets the interval. */
  const completeMaintenance = useCallback(
    (
      reminder: MaintenanceReminder,
      details: {
        date: string;
        odometer: number;
        cost?: number;
        vendor?: string;
        notes?: string;
      },
    ) => {
      const record: MaintenanceRecord = {
        vehicleId: reminder.vehicleId,
        name: reminder.name,
        reminderId: reminder.id,
        unitSystem: reminder.unitSystem,
        ...details,
        id: createId(),
      };
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          maintenanceRecords: [...prev.maintenanceRecords, record],
          maintenanceReminders: prev.maintenanceReminders.map((r) =>
            r.id === reminder.id
              ? {
                  ...r,
                  lastServiceOdometer: details.odometer,
                  lastServiceDate: details.date,
                }
              : r,
          ),
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
      return record;
    },
    [],
  );

  const addTrip = useCallback((data: Omit<Trip, "id" | "createdAt">) => {
    const trip: Trip = { ...data, id: createId(), createdAt: new Date().toISOString() };
    setState((prev) => {
      const next: PersistedSettings = { ...prev, trips: [...prev.trips, trip] };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
    return trip;
  }, []);

  const updateTrip = useCallback(
    (id: string, patch: Partial<Omit<Trip, "id" | "createdAt">>) => {
      setState((prev) => {
        const next: PersistedSettings = {
          ...prev,
          trips: prev.trips.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        };
        queueWrite(StorageKeys.settings, next);
        return next;
      });
    },
    [],
  );

  const endTrip = useCallback((id: string) => {
    setState((prev) => {
      const next: PersistedSettings = {
        ...prev,
        trips: prev.trips.map((t) =>
          t.id === id ? { ...t, endedAt: new Date().toISOString() } : t,
        ),
      };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const deleteTrip = useCallback((id: string) => {
    setState((prev) => {
      const next: PersistedSettings = {
        ...prev,
        trips: prev.trips.filter((t) => t.id !== id),
      };
      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const replaceAll = useCallback(async (settings: PersistedSettings) => {
    const next = { ...DEFAULT_SETTINGS, ...settings };
    queueWrite(StorageKeys.settings, next);
    setState(next);
    applyColorScheme(next.colorScheme);
  }, []);

  /**
   * Merges settings into the current ones.
   *
   * Vehicles are unioned by id, with the incoming one winning a conflict,
   * so a user combining two devices' backups keeps both cars. The other
   * lists -- reminders, service records, trips -- are unioned the same way.
   *
   * The active vehicle is NOT taken from the import: the user is looking at
   * this device, and switching them to a vehicle they did not choose would
   * be a surprise. The current one stays if it still exists.
   */
  const mergeAll = useCallback(async (settings: PersistedSettings) => {
    setState((prev) => {
      const next = { ...prev };
      const incoming = { ...DEFAULT_SETTINGS, ...settings };

      const vehicles = new Map(prev.vehicles.map((v) => [v.id, v]));
      for (const vehicle of incoming.vehicles) {
        vehicles.set(vehicle.id, vehicle);
      }
      next.vehicles = [...vehicles.values()];

      next.maintenanceReminders = unionById(
        prev.maintenanceReminders,
        incoming.maintenanceReminders,
      );
      next.maintenanceRecords = unionById(
        prev.maintenanceRecords,
        incoming.maintenanceRecords,
      );
      next.trips = unionById(prev.trips, incoming.trips);

      // A scalar the import carries is only taken if this device has not
      // set one. The user's own choice on the device they are using wins.
      if (next.monthlyBudget === null && incoming.monthlyBudget !== null) {
        next.monthlyBudget = incoming.monthlyBudget;
      }

      // The active vehicle has to still exist after the merge, and there
      // has to BE one. Merging into a device that had no vehicles would
      // otherwise leave the app showing "no vehicle selected" while a
      // vehicle sat in the list, which the user would have to notice and
      // fix themselves.
      const activeStillExists = next.vehicles.some(
        (v) => v.id === next.activeVehicleId,
      );
      if (!activeStillExists) {
        next.activeVehicleId = next.vehicles[0]?.id ?? null;
      }

      queueWrite(StorageKeys.settings, next);
      return next;
    });
  }, []);

  const activeVehicle = useMemo(
    () => state.vehicles.find((v) => v.id === state.activeVehicleId) ?? null,
    [state.vehicles, state.activeVehicleId],
  );

  const activeVehicles = useMemo(
    () => state.vehicles.filter((v) => v.archived !== true),
    [state.vehicles],
  );
  const archivedVehicles = useMemo(
    () => state.vehicles.filter((v) => v.archived === true),
    [state.vehicles],
  );

  const kgPerLitre = useMemo(
    () => getEmissionFactor(activeVehicle?.fuelType ?? DEFAULT_FUEL_TYPE),
    [activeVehicle],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      ...state,
      activeVehicle,
      activeVehicles,
      archivedVehicles,
      kgPerLitre,
      setUnitSystem,
      setCurrency,
      setMonthlyBudget,
      setColorScheme,
      setActiveVehicleId,
      completeOnboarding,
      addVehicle,
      updateVehicle,
      setVehicleArchived,
      deleteVehicle,
      setRemindersEnabled,
      setReminderDaysBefore,
      addMaintenanceReminder,
      updateMaintenanceReminder,
      deleteMaintenanceReminder,
      completeMaintenance,
      addMaintenanceRecord,
      deleteMaintenanceRecord,
      addTrip,
      updateTrip,
      endTrip,
      deleteTrip,
      replaceAll,
      mergeAll,
      loading,
      reload,
    }),
    [
      state,
      activeVehicle,
      activeVehicles,
      archivedVehicles,
      kgPerLitre,
      setUnitSystem,
      setCurrency,
      setMonthlyBudget,
      setColorScheme,
      setActiveVehicleId,
      completeOnboarding,
      addVehicle,
      updateVehicle,
      setVehicleArchived,
      deleteVehicle,
      setRemindersEnabled,
      setReminderDaysBefore,
      addMaintenanceReminder,
      updateMaintenanceReminder,
      deleteMaintenanceReminder,
      completeMaintenance,
      addMaintenanceRecord,
      deleteMaintenanceRecord,
      addTrip,
      updateTrip,
      endTrip,
      deleteTrip,
      replaceAll,
      mergeAll,
      loading,
      reload,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}

/** Narrow selectors, so a component that only needs the unit system does not
 *  re-render when an unrelated setting changes. */
export function useUnitSystem(): UnitSystem {
  return useSettings().unitSystem;
}
