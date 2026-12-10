import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
import {
  DEFAULT_SETTINGS,
  normalizeSettingsWithReport,
} from "@/utils/dataValidation";
import { getEmissionFactor } from "@/utils/co2";
import { setThemePreference } from "@/theme";
import { createId } from "@/utils/id";
import { formatNumber } from "@/utils/localeNumber";
import {
  mergeSettings,
  removeVehicle,
  resolveRequestedActiveVehicleId,
  setVehicleArchivedIn,
} from "@/utils/settingsOps";
import {
  errorMessage,
  loadJSONWithStatus,
  queueWrite,
  removeStorageKey,
  reportReadError,
  reportReadWarning,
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
  /**
   * The last load failed, so what is on screen is not the stored
   * settings. While this is set, ordinary mutations neither change
   * state nor write: onboarding re-running against the defaults would
   * replace the stored settings wholesale.
   */
  loadFailed: boolean;
  /** Re-reads settings from storage. The way back from a failed read. */
  reload: () => void;
  /**
   * Deletes the unreadable stored settings and starts again from the
   * defaults. The explicit recovery beside `replaceAll`; nothing here
   * is reachable until the user confirms it.
   */
  resetUnreadable: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function applyColorScheme(scheme: ColorSchemePreference) {
  // The app's own colours follow the preference directly (see theme/index.ts);
  // the call below is for what the system draws, and does not exist on web.
  setThemePreference(scheme);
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

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  // Whether the last load succeeded. A ref, not the state above, because
  // the writers read it from callbacks created before the state settled.
  // A key that was never written is a success.
  const loadSucceededRef = useRef(false);
  // Bumped by reload() to re-run the load effect, which is the only way back
  // from a payload AsyncStorage could not hand back.
  const [loadToken, setLoadToken] = useState(0);

  const reload = useCallback(() => setLoadToken((token) => token + 1), []);

  const resetUnreadable = useCallback(async () => {
    // Only a resolved removal earns the loaded-and-defaults state: if the
    // delete rejects, the unreadable payload is still intact, and marking
    // loaded would let the next ordinary save write over it — the exact
    // loss the blocking screen exists to prevent.
    try {
      await removeStorageKey(StorageKeys.settings);
    } catch (e) {
      reportReadError(
        StorageKeys.settings,
        errorMessage(e, "Could not delete your unreadable settings"),
      );
      throw e;
    }
    loadSucceededRef.current = true;
    setLoadFailed(false);
    // Seeded as a first launch is (load effect below): the locale guess, not
    // the defaults' imperial onboarding would preselect wrongly.
    const fresh = { ...DEFAULT_SETTINGS, unitSystem: guessUnitSystem() };
    setState(fresh);
    applyColorScheme(fresh.colorScheme);
    // The removal succeeded, so the reported error and warning now
    // describe data that no longer exists: clear both, as replaceAll does.
    reportReadError(StorageKeys.settings, null);
    reportReadWarning(StorageKeys.settings, null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadSucceededRef.current = false;
    // Captured from the migrator so the success handler knows what the
    // non-reporting load used to drop silently.
    let droppedCount = 0;
    const migrate = (raw: unknown): PersistedSettings => {
      const report = normalizeSettingsWithReport(raw);
      droppedCount =
        report.droppedVehicles.length +
        report.droppedReminders.length +
        report.droppedRecords.length +
        report.droppedTrips.length;
      return report.settings;
    };
    // The rejection handler is not defensive: chaining only .then would skip
    // the completion step below, and `loading` would stay true for the life of
    // the app with an unhandled rejection on top.
    loadJSONWithStatus(StorageKeys.settings, migrate, DEFAULT_SETTINGS)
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
          loadSucceededRef.current = true;
          setLoadFailed(false);
          setState(next);
          applyColorScheme(next.colorScheme);
          reportReadError(StorageKeys.settings, null);
          reportReadWarning(
            StorageKeys.settings,
            droppedCount > 0
              ? `${formatNumber(droppedCount)} saved setting${droppedCount === 1 ? "" : "s"} could not be read and were left out.`
              : null,
          );
        },
        (error: unknown) => {
          if (cancelled) return;
          loadSucceededRef.current = false;
          setLoadFailed(true);
          reportReadWarning(StorageKeys.settings, null);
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

  // The one guarded writer. Until a load has succeeded, an ordinary
  // mutation must not change state and must not write: against the
  // DEFAULT_SETTINGS left by a failed read, onboarding completing would
  // queue a write replacing the stored settings wholesale.
  const commitSettings = useCallback(
    (mutate: (prev: PersistedSettings) => PersistedSettings) => {
      if (!loadSucceededRef.current) return;
      setState((prev) => {
        const next = mutate(prev);
        queueWrite(StorageKeys.settings, next);
        return next;
      });
    },
    [],
  );

  const update = useCallback(
    (patch: Partial<PersistedSettings>) => {
      commitSettings((prev) => ({ ...prev, ...patch }));
    },
    [commitSettings],
  );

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
      if (!loadSucceededRef.current) return;
      applyColorScheme(colorScheme);
      update({ colorScheme });
    },
    [update],
  );
  // Resolved through the pure rule, never stored raw: an archived vehicle
  // must not become active through this setter while a usable one exists,
  // or everything would run on the hidden vehicle until the next cold
  // start silently switched back.
  const setActiveVehicleId = useCallback(
    (activeVehicleId: string | null) =>
      commitSettings((prev) => ({
        ...prev,
        activeVehicleId: resolveRequestedActiveVehicleId(prev.vehicles, activeVehicleId),
      })),
    [commitSettings],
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
      commitSettings((prev) => ({
        ...prev,
        vehicles: [...prev.vehicles, vehicle],
        activeVehicleId: prev.activeVehicleId ?? vehicle.id,
      }));
      return vehicle;
    },
    [commitSettings],
  );

  const updateVehicle = useCallback(
    (id: string, patch: Partial<Omit<Vehicle, "id">>) => {
      commitSettings((prev) => ({
        ...prev,
        vehicles: prev.vehicles.map((v) => (v.id === id ? { ...v, ...patch } : v)),
      }));
    },
    [commitSettings],
  );

  const setVehicleArchived = useCallback(
    (id: string, archived: boolean) => {
      commitSettings((prev) => setVehicleArchivedIn(prev, id, archived));
    },
    [commitSettings],
  );

  // Deleting a vehicle used to silently orphan every fill-up it owned, which
  // the user could not see or recover. Archiving is the default path; a real
  // delete is still available but has to be asked for explicitly.
  const deleteVehicle = useCallback(
    (id: string) => {
      commitSettings((prev) => removeVehicle(prev, id));
    },
    [commitSettings],
  );

  const addMaintenanceReminder = useCallback(
    (data: Omit<MaintenanceReminder, "id">) => {
      const reminder: MaintenanceReminder = { ...data, id: createId() };
      commitSettings((prev) => ({
        ...prev,
        maintenanceReminders: [...prev.maintenanceReminders, reminder],
      }));
      return reminder;
    },
    [commitSettings],
  );

  const updateMaintenanceReminder = useCallback(
    (id: string, patch: Partial<Omit<MaintenanceReminder, "id">>) => {
      commitSettings((prev) => ({
        ...prev,
        maintenanceReminders: prev.maintenanceReminders.map((r) =>
          r.id === id ? { ...r, ...patch } : r,
        ),
      }));
    },
    [commitSettings],
  );

  const deleteMaintenanceReminder = useCallback(
    (id: string) => {
      commitSettings((prev) => ({
        ...prev,
        maintenanceReminders: prev.maintenanceReminders.filter((r) => r.id !== id),
      }));
    },
    [commitSettings],
  );

  const addMaintenanceRecord = useCallback(
    (data: Omit<MaintenanceRecord, "id">) => {
      const record: MaintenanceRecord = { ...data, id: createId() };
      commitSettings((prev) => ({
        ...prev,
        maintenanceRecords: [...prev.maintenanceRecords, record],
      }));
      return record;
    },
    [commitSettings],
  );

  const deleteMaintenanceRecord = useCallback(
    (id: string) => {
      commitSettings((prev) => ({
        ...prev,
        maintenanceRecords: prev.maintenanceRecords.filter((r) => r.id !== id),
      }));
    },
    [commitSettings],
  );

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
      commitSettings((prev) => ({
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
      }));
      return record;
    },
    [commitSettings],
  );

  const addTrip = useCallback(
    (data: Omit<Trip, "id" | "createdAt">) => {
      const trip: Trip = { ...data, id: createId(), createdAt: new Date().toISOString() };
      commitSettings((prev) => ({ ...prev, trips: [...prev.trips, trip] }));
      return trip;
    },
    [commitSettings],
  );

  const updateTrip = useCallback(
    (id: string, patch: Partial<Omit<Trip, "id" | "createdAt">>) => {
      commitSettings((prev) => ({
        ...prev,
        trips: prev.trips.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      }));
    },
    [commitSettings],
  );

  const endTrip = useCallback(
    (id: string) => {
      commitSettings((prev) => ({
        ...prev,
        trips: prev.trips.map((t) =>
          t.id === id ? { ...t, endedAt: new Date().toISOString() } : t,
        ),
      }));
    },
    [commitSettings],
  );

  const deleteTrip = useCallback(
    (id: string) => {
      commitSettings((prev) => ({
        ...prev,
        trips: prev.trips.filter((t) => t.id !== id),
      }));
    },
    [commitSettings],
  );

  const replaceAll = useCallback(async (settings: PersistedSettings) => {
    // The explicit recovery action: replacing the settings wholesale is
    // the user choosing to write, so it is allowed past a failed load
    // and marks the provider loaded.
    const next = { ...DEFAULT_SETTINGS, ...settings };
    loadSucceededRef.current = true;
    setLoadFailed(false);
    reportReadError(StorageKeys.settings, null);
    reportReadWarning(StorageKeys.settings, null);
    queueWrite(StorageKeys.settings, next);
    setState(next);
    applyColorScheme(next.colorScheme);
  }, []);

  /**
   * Merges settings into the current ones. The merge itself — the unions,
   * the scalar rule, the active-vehicle fallback — is the pure
   * `mergeSettings` in utils/settingsOps.ts.
   */
  const mergeAll = useCallback(
    async (settings: PersistedSettings) => {
      commitSettings((prev) => mergeSettings(prev, settings));
    },
    [commitSettings],
  );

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
      loadFailed,
      reload,
      resetUnreadable,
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
      loadFailed,
      reload,
      resetUnreadable,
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
