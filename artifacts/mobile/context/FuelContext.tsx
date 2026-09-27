import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { FillUp } from "@/types";
import {
  computeStats,
  deriveChain,
  type DerivedFillUp,
  type FuelStats,
} from "@/utils/analytics";
import { normalizeFillUps } from "@/utils/dataValidation";
import { createId } from "@/utils/id";
import { loadJSON, queueWrite, StorageKeys } from "@/utils/storage";
import { useSettings } from "./SettingsContext";

export type { FillUp };

export type NewFillUp = Omit<FillUp, "id" | "vehicleId" | "unitSystem">;

interface FuelContextValue {
  /** Every fill-up for every vehicle, as stored. */
  allFillUps: FillUp[];
  /** The active vehicle's fill-ups, newest first. */
  fillUps: FillUp[];
  /** The active vehicle's fill-ups with economy derived, oldest first. */
  chain: DerivedFillUp[];
  stats: FuelStats;
  addFillUp: (data: NewFillUp) => FillUp;
  updateFillUp: (id: string, patch: Partial<FillUp>) => void;
  deleteFillUp: (id: string) => void;
  replaceAll: (fillUps: FillUp[]) => Promise<void>;
  getById: (id: string) => FillUp | undefined;
  loading: boolean;
}

const FuelContext = createContext<FuelContextValue | null>(null);

export function FuelProvider({ children }: { children: React.ReactNode }) {
  const { unitSystem, activeVehicleId, kgPerLitre } = useSettings();
  const [allFillUps, setAllFillUps] = useState<FillUp[]>([]);
  const [loading, setLoading] = useState(true);

  const kgPerLitreRef = useRef(kgPerLitre);
  kgPerLitreRef.current = kgPerLitre;

  useEffect(() => {
    let cancelled = false;
    loadJSON(StorageKeys.fillUps, normalizeFillUps, []).then((data) => {
      if (!cancelled) setAllFillUps(data);
    }).then(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const vehicleFillUps = useMemo(
    () => allFillUps.filter((f) => f.vehicleId === activeVehicleId),
    [allFillUps, activeVehicleId],
  );

  // Economy is derived, never stored. Anything that mutates history —
  // add, edit, delete, backdate, restore, or a unit-system change — flows
  // through here, so a derived number can never be left stale.
  const chain = useMemo(
    () => deriveChain(vehicleFillUps, unitSystem),
    [vehicleFillUps, unitSystem],
  );

  const stats = useMemo(
    () => computeStats(chain, unitSystem, kgPerLitreRef.current),
    [chain, unitSystem],
  );

  const commit = useCallback(
    (mutate: (prev: FillUp[]) => FillUp[]) => {
      setAllFillUps((prev) => {
        const next = mutate(prev);
        queueWrite(StorageKeys.fillUps, next);
        return next;
      });
    },
    [],
  );

  const addFillUp = useCallback(
    (data: NewFillUp): FillUp => {
      const record: FillUp = {
        ...data,
        id: createId(),
        vehicleId: activeVehicleId ?? "",
        unitSystem,
      };
      commit((prev) => [...prev, record]);
      return record;
    },
    [commit, activeVehicleId, unitSystem],
  );

  const updateFillUp = useCallback(
    (id: string, patch: Partial<FillUp>) => {
      commit((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    },
    [commit],
  );

  const deleteFillUp = useCallback(
    (id: string) => {
      commit((prev) => prev.filter((f) => f.id !== id));
    },
    [commit],
  );

  const replaceAll = useCallback(async (fillUps: FillUp[]) => {
    const normalised = normalizeFillUps(fillUps);
    queueWrite(StorageKeys.fillUps, normalised);
    setAllFillUps(normalised);
  }, []);

  const getById = useCallback(
    (id: string) => allFillUps.find((f) => f.id === id),
    [allFillUps],
  );

  // Stable identity: consumers of this context do not re-render when an
  // unrelated part of the tree does. The previous provider built a fresh
  // object literal on every render, so every screen re-rendered on every
  // keystroke anywhere in the app.
  const value = useMemo<FuelContextValue>(
    () => ({
      allFillUps,
      fillUps: [...vehicleFillUps].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      ),
      chain,
      stats,
      addFillUp,
      updateFillUp,
      deleteFillUp,
      replaceAll,
      getById,
      loading,
    }),
    [
      allFillUps,
      vehicleFillUps,
      chain,
      stats,
      addFillUp,
      updateFillUp,
      deleteFillUp,
      replaceAll,
      getById,
      loading,
    ],
  );

  return <FuelContext.Provider value={value}>{children}</FuelContext.Provider>;
}

export function useFuel(): FuelContextValue {
  const ctx = useContext(FuelContext);
  if (!ctx) throw new Error("useFuel must be used within FuelProvider");
  return ctx;
}

/** Derived fill-up chain only — for screens that never mutate history. */
export function useFuelChain(): DerivedFillUp[] {
  return useFuel().chain;
}

export function useFuelStats(): FuelStats {
  return useFuel().stats;
}
