import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
import {
  errorMessage,
  loadJSON,
  queueWrite,
  reportReadError,
  StorageKeys,
} from "@/utils/storage";
import { useSettings } from "./SettingsContext";

export type { FillUp };

export type NewFillUp = Omit<FillUp, "id" | "vehicleId" | "unitSystem">;

interface FuelContextValue {
  /** Every fill-up for every vehicle, as stored. */
  allFillUps: FillUp[];
  /**
   * The active vehicle's fill-ups with economy derived, oldest first.
   *
   * There is deliberately no "newest first" copy of the active vehicle's
   * history here. One used to exist and it was the single most expensive part
   * of a history edit — a full O(n log n) sort with a `new Date()` allocated
   * per comparison, 6.4ms p50 at 5000 records on one vehicle — paid on every
   * add, edit, delete, vehicle switch and unit switch, to build an array that
   * no screen ever read. `chain` is sorted ascending by `sortFillUps` and is
   * what every screen actually renders from. A screen that needs newest-first
   * should sort in its own `useMemo`, over its own rows, rather than tax every
   * consumer of this context for it.
   */
  chain: DerivedFillUp[];
  stats: FuelStats;
  addFillUp: (data: NewFillUp) => FillUp;
  updateFillUp: (id: string, patch: Partial<FillUp>) => void;
  deleteFillUp: (id: string) => void;
  /** Deletes every fill-up belonging to a vehicle. The cascade a vehicle
   *  deletion needs, so no record is left pointing at nothing. */
  deleteFillUpsForVehicle: (vehicleId: string) => void;
  /**
   * Moves every fill-up that references a missing vehicle onto another one.
   *
   * The recovery path for records stranded by an earlier version of the app,
   * which could delete a vehicle without touching its history. They were
   * stored, uncounted by every screen, and the only thing the app ever said
   * about them was "import a backup to reconnect them" — which replaced the
   * whole history and reconnected nothing.
   */
  reassignFillUps: (fromVehicleId: string, toVehicleId: string) => number;
  replaceAll: (fillUps: FillUp[]) => Promise<void>;
  /**
   * Adds records that are not already here, and updates the ones that are.
   *
   * The counterpart to `replaceAll`, which is destructive by design. Merge
   * is what a user with two devices, or a backup from last month, actually
   * wants: it is the only way to combine two histories, and it is the only
   * non-destructive path back from records stranded by a deleted vehicle.
   */
  mergeFillUps: (fillUps: FillUp[]) => Promise<void>;
  getById: (id: string) => FillUp | undefined;
  loading: boolean;
  /** Re-reads history from storage. The way back from a failed read. */
  reload: () => void;
}

const FuelContext = createContext<FuelContextValue | null>(null);

export function FuelProvider({ children }: { children: React.ReactNode }) {
  const { unitSystem, activeVehicleId, kgPerLitre } = useSettings();
  const [allFillUps, setAllFillUps] = useState<FillUp[]>([]);
  const [loading, setLoading] = useState(true);
  // Bumped by reload() to re-run the load effect, which is the only way back
  // from a payload AsyncStorage could not hand back.
  const [loadToken, setLoadToken] = useState(0);

  const reload = useCallback(() => setLoadToken((token) => token + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // A rejection handler is mandatory, not defensive: chaining only .then
    // would skip the completion step below, and `loading` would stay true for
    // the life of the app with an unhandled rejection on top.
    loadJSON(StorageKeys.fillUps, normalizeFillUps, [])
      .then(
        (data) => {
          if (cancelled) return;
          setAllFillUps(data);
          reportReadError(StorageKeys.fillUps, null);
        },
        (error: unknown) => {
          if (cancelled) return;
          reportReadError(
            StorageKeys.fillUps,
            errorMessage(error, "Could not read your fill-up history"),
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

  // The emission factor is a plain dependency, not a ref read during render:
  // changing it in Settings must actually recompute the CO2 figures, which a
  // ref could not do — the memo would not re-run — and the React Compiler
  // rejects a ref written during render outright.
  const stats = useMemo(
    () => computeStats(chain, unitSystem, kgPerLitre),
    [chain, unitSystem, kgPerLitre],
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

  /**
   * Deletes every fill-up belonging to a vehicle.
   *
   * A vehicle and its fill-ups live in two different stores, and a vehicle
   * is the foreign key for its history — so deleting one without the other
   * leaves records that exist in storage, cannot be shown by any screen, and
   * cannot be reached from inside the app. That was the app's only
   * unrecoverable data-loss path, and the recovery it advertised ("import a
   * backup to reconnect them") replaced the whole history rather than
   * reconnecting anything.
   *
   * This is the cascade that makes deleting a vehicle mean what it says.
   */
  const deleteFillUpsForVehicle = useCallback(
    (vehicleId: string) => {
      commit((prev) => prev.filter((f) => f.vehicleId !== vehicleId));
    },
    [commit],
  );

  const reassignFillUps = useCallback(
    (fromVehicleId: string, toVehicleId: string) => {
      // The count is computed from the CURRENT state, not inside the state
      // updater. React may call an updater more than once (StrictMode
      // double-invokes it), so a counter incremented there would be
      // incremented twice and report twice the number of records moved.
      const moved = allFillUps.filter(
        (f) => f.vehicleId === fromVehicleId,
      ).length;
      commit((prev) =>
        prev.map((f) =>
          f.vehicleId === fromVehicleId
            ? { ...f, vehicleId: toVehicleId }
            : f,
        ),
      );
      return moved;
    },
    [allFillUps, commit],
  );

  /**
   * Replaces the entire history.
   *
   * The array must already be normalised — every field present, every default
   * filled in. `parseBackup` returns exactly that, because it runs the records
   * through `normalizeFillUpsWithReport` itself, so the import path used to pay
   * for a second full zod pass over 5000 records here for a result that was
   * guaranteed to be identical (every transform in `FillUpSchema` is
   * idempotent). That was 34ms p50 / 64ms p95 of blocking JS on the confirm tap
   * alone. If a future caller has raw, unvalidated records, it must call
   * `normalizeFillUps` itself rather than pushing that cost back here.
   */
  const replaceAll = useCallback(async (fillUps: FillUp[]) => {
    queueWrite(StorageKeys.fillUps, fillUps);
    setAllFillUps(fillUps);
  }, []);

  /**
   * Merges records into the history.
   *
   * Union by fill-up id, with the incoming record winning on a conflict: a
   * user importing a backup expects the backup's version of a record they
   * also have to be the one that survives, since the backup is the thing
   * they deliberately chose to restore.
   *
   * The order of the result is not significant — `deriveChain` sorts before
   * measuring — but it is kept stable so the history list does not reshuffle
   * under the user after an import.
   */
  const mergeFillUps = useCallback(async (fillUps: FillUp[]) => {
    commit((prev) => {
      const byId = new Map(prev.map((f) => [f.id, f]));
      for (const incoming of fillUps) {
        byId.set(incoming.id, incoming);
      }
      return [...byId.values()];
    });
  }, [commit]);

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
      chain,
      stats,
      addFillUp,
      updateFillUp,
      deleteFillUp,
      deleteFillUpsForVehicle,
      reassignFillUps,
      replaceAll,
      mergeFillUps,
      getById,
      loading,
      reload,
    }),
    [
      allFillUps,
      chain,
      stats,
      addFillUp,
      updateFillUp,
      deleteFillUp,
      deleteFillUpsForVehicle,
      reassignFillUps,
      replaceAll,
      mergeFillUps,
      getById,
      loading,
      reload,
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
