import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { normalizeFillUps } from "@/utils/dataValidation";
import { createId } from "@/utils/id";
import {
  UnitSystem,
  computeEfficiency,
  convertDistance,
  convertVolume,
  fromMpg,
  toMpg,
} from "@/utils/units";
import { useSettings } from "./SettingsContext";

const STORAGE_KEY = "@fuel_tracker_fillups_v2";
const L_PER_GAL = 3.78541;

export type FuelGrade = "regular" | "midgrade" | "premium" | "diesel" | "e85";

export interface FillUp {
  id: string;
  vehicleId: string;
  unitSystem: UnitSystem;
  date: string;
  odometer: number;
  volume: number;
  pricePerUnit: number;
  totalCost: number;
  notes: string;
  efficiency: number | null;
  tripId?: string;
  station?: string;
  isPartial?: boolean;
  fuelGrade?: FuelGrade;
}

export interface FuelStats {
  averageEfficiency: number | null;
  lastEfficiency: number | null;
  bestEfficiency: number | null;
  worstEfficiency: number | null;
  totalSpent: number;
  totalVolume: number;
  totalDistance: number;
  fillUpCount: number;
  avgPricePerUnit: number | null;
  costPerDistance: number | null;
}

const EMPTY_STATS: FuelStats = {
  averageEfficiency: null,
  lastEfficiency: null,
  bestEfficiency: null,
  worstEfficiency: null,
  totalSpent: 0,
  totalVolume: 0,
  totalDistance: 0,
  fillUpCount: 0,
  avgPricePerUnit: null,
  costPerDistance: null,
};

function computeStats(fillUps: FillUp[], displayUnit: UnitSystem): FuelStats {
  if (fillUps.length === 0) return EMPTY_STATS;

  const totalSpent = fillUps.reduce((s, f) => s + f.totalCost, 0);

  const totalVolume = fillUps.reduce((s, f) => {
    return s + convertVolume(f.volume, f.unitSystem, displayUnit);
  }, 0);

  const sortedByDateAll = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );
  let totalDistance = 0;
  for (let i = 1; i < sortedByDateAll.length; i++) {
    const delta =
      convertDistance(
        sortedByDateAll[i].odometer,
        sortedByDateAll[i].unitSystem,
        displayUnit,
      ) -
      convertDistance(
        sortedByDateAll[i - 1].odometer,
        sortedByDateAll[i - 1].unitSystem,
        displayUnit,
      );
    if (delta > 0) totalDistance += delta;
  }

  const effInMpg = fillUps
    .filter((f) => f.efficiency !== null)
    .map((f) => toMpg(f.efficiency!, f.unitSystem));

  const avgMpg =
    effInMpg.length > 0
      ? effInMpg.reduce((a, b) => a + b, 0) / effInMpg.length
      : null;
  const bestMpg = effInMpg.length > 0 ? Math.max(...effInMpg) : null;
  const worstMpg = effInMpg.length > 0 ? Math.min(...effInMpg) : null;

  const sortedByDate = [...fillUps]
    .filter((f) => f.efficiency !== null)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const lastMpg =
    sortedByDate.length > 0
      ? toMpg(
          sortedByDate[sortedByDate.length - 1].efficiency!,
          sortedByDate[sortedByDate.length - 1].unitSystem,
        )
      : null;

  const round1 = (n: number) => Math.round(n * 10) / 10;

  const averageEfficiency =
    avgMpg !== null ? round1(fromMpg(avgMpg, displayUnit)) : null;
  const bestEfficiency =
    bestMpg !== null ? round1(fromMpg(bestMpg, displayUnit)) : null;
  const worstEfficiency =
    worstMpg !== null ? round1(fromMpg(worstMpg, displayUnit)) : null;
  const lastEfficiency =
    lastMpg !== null ? round1(fromMpg(lastMpg, displayUnit)) : null;

  const pricesConverted = fillUps.map((f) => {
    if (f.unitSystem === displayUnit) return f.pricePerUnit;
    return f.unitSystem === "imperial"
      ? f.pricePerUnit / L_PER_GAL
      : f.pricePerUnit * L_PER_GAL;
  });
  const avgPricePerUnit =
    pricesConverted.reduce((a, b) => a + b, 0) / pricesConverted.length;

  const costPerDistance = totalDistance > 0 ? totalSpent / totalDistance : null;

  return {
    averageEfficiency,
    lastEfficiency,
    bestEfficiency,
    worstEfficiency,
    totalSpent,
    totalVolume,
    totalDistance,
    fillUpCount: fillUps.length,
    avgPricePerUnit,
    costPerDistance,
  };
}

interface FuelContextType {
  fillUps: FillUp[];
  vehicleFillUps: FillUp[];
  stats: FuelStats;
  addFillUp: (
    data: Omit<FillUp, "id" | "efficiency" | "vehicleId" | "unitSystem">,
  ) => void;
  deleteFillUp: (id: string) => void;
  restoreData: (fillUps: FillUp[]) => Promise<void>;
  loading: boolean;
  fillUpsForTrip: (tripId: string) => FillUp[];
}

const FuelContext = createContext<FuelContextType | null>(null);

export function FuelProvider({ children }: { children: React.ReactNode }) {
  const { unitSystem, activeVehicleId } = useSettings();
  const [fillUps, setFillUps] = useState<FillUp[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        try {
          setFillUps(normalizeFillUps(JSON.parse(raw)));
        } catch (e) {
          console.warn("Failed to parse fill-ups", e);
        }
      })
      .catch((e) => console.warn("Failed to load fill-ups", e))
      .finally(() => setLoading(false));
  }, []);

  const persist = useCallback(async (updated: FillUp[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  const vehicleFillUps = useMemo(
    () => fillUps.filter((f) => f.vehicleId === activeVehicleId),
    [fillUps, activeVehicleId],
  );

  const stats = useMemo(
    () => computeStats(vehicleFillUps, unitSystem),
    [vehicleFillUps, unitSystem],
  );

  const addFillUp = useCallback(
    (data: Omit<FillUp, "id" | "efficiency" | "vehicleId" | "unitSystem">) => {
      if (!activeVehicleId) return;
      setFillUps((prev) => {
        const vehicleEntries = prev.filter(
          (f) => f.vehicleId === activeVehicleId,
        );
        const sorted = [...vehicleEntries]
          .map((f) => convertDistance(f.odometer, f.unitSystem, unitSystem))
          .sort((a, b) => a - b);
        const prevEntry = sorted.filter((f) => f < data.odometer).pop();

        const raw =
          prevEntry !== undefined && !data.isPartial
            ? computeEfficiency(
                data.odometer,
                prevEntry,
                convertVolume(data.volume, unitSystem, unitSystem),
                unitSystem,
              )
            : null;

        const newEntry: FillUp = {
          ...data,
          id: createId(),
          vehicleId: activeVehicleId,
          unitSystem,
          efficiency: raw !== null ? Math.round(raw * 10) / 10 : null,
        };

        const updated = [...prev, newEntry];
        persist(updated);
        return updated;
      });
    },
    [persist, activeVehicleId, unitSystem],
  );

  const deleteFillUp = useCallback(
    (id: string) => {
      setFillUps((prev) => {
        const updated = prev.filter((f) => f.id !== id);
        persist(updated);
        return updated;
      });
    },
    [persist],
  );

  const restoreData = useCallback(async (data: FillUp[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    setFillUps(data);
  }, []);

  const fillUpsForTrip = useCallback(
    (tripId: string) => fillUps.filter((f) => f.tripId === tripId),
    [fillUps],
  );

  return (
    <FuelContext.Provider
      value={{
        fillUps,
        vehicleFillUps,
        stats,
        addFillUp,
        deleteFillUp,
        restoreData,
        loading,
        fillUpsForTrip,
      }}
    >
      {children}
    </FuelContext.Provider>
  );
}

export function useFuel() {
  const ctx = useContext(FuelContext);
  if (!ctx) throw new Error("useFuel must be used within FuelProvider");
  return ctx;
}
