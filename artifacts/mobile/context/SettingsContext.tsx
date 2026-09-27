import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Appearance } from "react-native";

import { normalizeSettings } from "@/utils/dataValidation";
import { createId } from "@/utils/id";
import { UnitSystem } from "@/utils/units";
import { FuelType, DEFAULT_FUEL_TYPE } from "@/utils/co2";

export type { FuelType };

const STORAGE_KEY = "@fuel_tracker_settings";

export interface Vehicle {
  id: string;
  name: string;
  make: string;
  model: string;
  year: string;
  fuelType: FuelType;
  tankSize?: number;
  tankSizeUnit?: UnitSystem;
}

export interface MaintenanceReminder {
  id: string;
  vehicleId: string;
  name: string;
  intervalDistance: number;
  unitSystem: UnitSystem;
  lastServiceOdometer: number;
}

export interface Trip {
  id: string;
  vehicleId: string;
  name: string;
  createdAt: string;
  endedAt?: string;
}

export interface PersistedSettings {
  unitSystem: UnitSystem;
  vehicles: Vehicle[];
  activeVehicleId: string | null;
  remindersEnabled: boolean;
  reminderDaysBefore: number;
  maintenanceReminders: MaintenanceReminder[];
  trips: Trip[];
  monthlyBudget: number | null;
  colorScheme: "light" | "dark" | "system";
}

interface SettingsContextType {
  unitSystem: UnitSystem;
  vehicles: Vehicle[];
  activeVehicleId: string | null;
  activeVehicle: Vehicle | null;
  remindersEnabled: boolean;
  reminderDaysBefore: number;
  maintenanceReminders: MaintenanceReminder[];
  trips: Trip[];
  monthlyBudget: number | null;
  colorScheme: "light" | "dark" | "system";
  setUnitSystem: (u: UnitSystem) => void;
  setMonthlyBudget: (v: number | null) => void;
  setColorScheme: (s: "light" | "dark" | "system") => void;
  addVehicle: (data: Omit<Vehicle, "id">) => Vehicle;
  updateVehicle: (id: string, patch: Partial<Omit<Vehicle, "id">>) => void;
  deleteVehicle: (id: string) => void;
  setActiveVehicleId: (id: string | null) => void;
  setRemindersEnabled: (v: boolean) => void;
  setReminderDaysBefore: (v: number) => void;
  addMaintenanceReminder: (
    data: Omit<MaintenanceReminder, "id">,
  ) => MaintenanceReminder;
  deleteMaintenanceReminder: (id: string) => void;
  markMaintenanceDone: (id: string, currentOdometer: number) => void;
  addTrip: (data: Omit<Trip, "id" | "createdAt">) => Trip;
  endTrip: (id: string) => void;
  deleteTrip: (id: string) => void;
  restoreSettings: (data: PersistedSettings) => Promise<void>;
  loading: boolean;
}

const SettingsContext = createContext<SettingsContextType | null>(null);

const DEFAULT: PersistedSettings = {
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

function applyColorScheme(scheme: "light" | "dark" | "system") {
  // RN 0.86 replaced the old `null` "follow the system" sentinel with the
  // explicit "unspecified" value. The ternary is hoisted out of the try
  // because Hermes V1 cannot lower conditionals inside a try body.
  const resolved = scheme === "system" ? "unspecified" : scheme;
  try {
    Appearance.setColorScheme(resolved);
  } catch (_) {}
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedSettings>(DEFAULT);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        try {
          const next = normalizeSettings(JSON.parse(raw));
          setState(next);
          applyColorScheme(next.colorScheme);
        } catch (e) {
          console.warn("Failed to parse settings", e);
        }
      })
      .catch((e) => console.warn("Failed to load settings", e))
      .finally(() => setLoading(false));
  }, []);

  const persist = useCallback((next: PersistedSettings) => {
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const update = useCallback(
    (patch: Partial<PersistedSettings>) => {
      setState((prev) => {
        const next = { ...prev, ...patch };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const setUnitSystem = useCallback(
    (u: UnitSystem) => update({ unitSystem: u }),
    [update],
  );
  const setMonthlyBudget = useCallback(
    (v: number | null) => update({ monthlyBudget: v }),
    [update],
  );
  const setColorScheme = useCallback(
    (scheme: "light" | "dark" | "system") => {
      applyColorScheme(scheme);
      update({ colorScheme: scheme });
    },
    [update],
  );
  const restoreSettings = useCallback(async (data: PersistedSettings) => {
    const vehicles = (data.vehicles ?? []).map((v) => ({
      ...v,
      fuelType: v.fuelType ?? DEFAULT_FUEL_TYPE,
    }));
    const next = { ...DEFAULT, ...data, vehicles };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setState(next);
    applyColorScheme(next.colorScheme);
  }, []);

  const addVehicle = useCallback(
    (data: Omit<Vehicle, "id">) => {
      const newVehicle: Vehicle = {
        ...data,
        fuelType: data.fuelType ?? DEFAULT_FUEL_TYPE,
        id: createId(),
      };
      setState((prev) => {
        const vehicles = [...prev.vehicles, newVehicle];
        const activeVehicleId = prev.activeVehicleId ?? newVehicle.id;
        const next = { ...prev, vehicles, activeVehicleId };
        persist(next);
        return next;
      });
      return newVehicle;
    },
    [persist],
  );

  const updateVehicle = useCallback(
    (id: string, patch: Partial<Omit<Vehicle, "id">>) => {
      setState((prev) => {
        const vehicles = prev.vehicles.map((v) =>
          v.id === id ? { ...v, ...patch } : v,
        );
        const next = { ...prev, vehicles };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const deleteVehicle = useCallback(
    (id: string) => {
      setState((prev) => {
        const vehicles = prev.vehicles.filter((v) => v.id !== id);
        const activeVehicleId =
          prev.activeVehicleId === id
            ? (vehicles[0]?.id ?? null)
            : prev.activeVehicleId;
        const next = { ...prev, vehicles, activeVehicleId };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const setActiveVehicleId = useCallback(
    (id: string | null) => update({ activeVehicleId: id }),
    [update],
  );

  const setRemindersEnabled = useCallback(
    (v: boolean) => update({ remindersEnabled: v }),
    [update],
  );

  const setReminderDaysBefore = useCallback(
    (v: number) => update({ reminderDaysBefore: v }),
    [update],
  );

  const addMaintenanceReminder = useCallback(
    (data: Omit<MaintenanceReminder, "id">) => {
      const newReminder: MaintenanceReminder = {
        ...data,
        id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
      };
      setState((prev) => {
        const maintenanceReminders = [
          ...prev.maintenanceReminders,
          newReminder,
        ];
        const next = { ...prev, maintenanceReminders };
        persist(next);
        return next;
      });
      return newReminder;
    },
    [persist],
  );

  const deleteMaintenanceReminder = useCallback(
    (id: string) => {
      setState((prev) => {
        const maintenanceReminders = prev.maintenanceReminders.filter(
          (r) => r.id !== id,
        );
        const next = { ...prev, maintenanceReminders };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const markMaintenanceDone = useCallback(
    (id: string, currentOdometer: number) => {
      setState((prev) => {
        const maintenanceReminders = prev.maintenanceReminders.map((r) =>
          r.id === id ? { ...r, lastServiceOdometer: currentOdometer } : r,
        );
        const next = { ...prev, maintenanceReminders };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const addTrip = useCallback(
    (data: Omit<Trip, "id" | "createdAt">) => {
      const newTrip: Trip = {
        ...data,
        id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => {
        const trips = [...prev.trips, newTrip];
        const next = { ...prev, trips };
        persist(next);
        return next;
      });
      return newTrip;
    },
    [persist],
  );

  const endTrip = useCallback(
    (id: string) => {
      setState((prev) => {
        const trips = prev.trips.map((t) =>
          t.id === id ? { ...t, endedAt: new Date().toISOString() } : t,
        );
        const next = { ...prev, trips };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const deleteTrip = useCallback(
    (id: string) => {
      setState((prev) => {
        const trips = prev.trips.filter((t) => t.id !== id);
        const next = { ...prev, trips };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const activeVehicle = useMemo(
    () => state.vehicles.find((v) => v.id === state.activeVehicleId) ?? null,
    [state.vehicles, state.activeVehicleId],
  );

  return (
    <SettingsContext.Provider
      value={{
        ...state,
        activeVehicle,
        setUnitSystem,
        setMonthlyBudget,
        setColorScheme,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        setActiveVehicleId,
        setRemindersEnabled,
        setReminderDaysBefore,
        addMaintenanceReminder,
        deleteMaintenanceReminder,
        markMaintenanceDone,
        addTrip,
        endTrip,
        deleteTrip,
        restoreSettings,
        loading,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}
