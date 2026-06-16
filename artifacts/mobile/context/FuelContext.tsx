import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const STORAGE_KEY = "@fuel_tracker_fillups";

export interface FillUp {
  id: string;
  date: string;
  odometer: number;
  gallons: number;
  pricePerGallon: number;
  totalCost: number;
  notes: string;
  mpg: number | null;
}

export interface FuelStats {
  averageMpg: number | null;
  lastMpg: number | null;
  bestMpg: number | null;
  worstMpg: number | null;
  totalSpent: number;
  totalGallons: number;
  totalMiles: number;
  fillUpCount: number;
  avgPricePerGallon: number | null;
  costPerMile: number | null;
}

interface FuelContextType {
  fillUps: FillUp[];
  stats: FuelStats;
  addFillUp: (data: Omit<FillUp, "id" | "mpg">) => void;
  deleteFillUp: (id: string) => void;
  loading: boolean;
}

const FuelContext = createContext<FuelContextType | null>(null);

function computeStats(fillUps: FillUp[]): FuelStats {
  if (fillUps.length === 0) {
    return {
      averageMpg: null,
      lastMpg: null,
      bestMpg: null,
      worstMpg: null,
      totalSpent: 0,
      totalGallons: 0,
      totalMiles: 0,
      fillUpCount: 0,
      avgPricePerGallon: null,
      costPerMile: null,
    };
  }

  const sorted = [...fillUps].sort((a, b) => a.odometer - b.odometer);
  const mpgValues = sorted
    .map((f) => f.mpg)
    .filter((m): m is number => m !== null);

  const totalSpent = fillUps.reduce((sum, f) => sum + f.totalCost, 0);
  const totalGallons = fillUps.reduce((sum, f) => sum + f.gallons, 0);
  const totalMiles =
    sorted.length >= 2
      ? sorted[sorted.length - 1].odometer - sorted[0].odometer
      : 0;

  const averageMpg =
    mpgValues.length > 0
      ? mpgValues.reduce((a, b) => a + b, 0) / mpgValues.length
      : null;

  const lastMpg =
    mpgValues.length > 0 ? mpgValues[mpgValues.length - 1] : null;
  const bestMpg = mpgValues.length > 0 ? Math.max(...mpgValues) : null;
  const worstMpg = mpgValues.length > 0 ? Math.min(...mpgValues) : null;

  const avgPricePerGallon =
    fillUps.length > 0
      ? fillUps.reduce((sum, f) => sum + f.pricePerGallon, 0) / fillUps.length
      : null;

  const costPerMile =
    totalMiles > 0 ? totalSpent / totalMiles : null;

  return {
    averageMpg,
    lastMpg,
    bestMpg,
    worstMpg,
    totalSpent,
    totalGallons,
    totalMiles,
    fillUpCount: fillUps.length,
    avgPricePerGallon,
    costPerMile,
  };
}

export function FuelProvider({ children }: { children: React.ReactNode }) {
  const [fillUps, setFillUps] = useState<FillUp[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setFillUps(JSON.parse(raw) as FillUp[]);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const persist = useCallback(async (updated: FillUp[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  const addFillUp = useCallback(
    (data: Omit<FillUp, "id" | "mpg">) => {
      setFillUps((prev) => {
        const sorted = [...prev].sort((a, b) => a.odometer - b.odometer);
        const prevEntry = sorted.findLast(
          (f) => f.odometer < data.odometer
        );
        const mpg =
          prevEntry != null
            ? (data.odometer - prevEntry.odometer) / data.gallons
            : null;

        const newEntry: FillUp = {
          ...data,
          id: Date.now().toString() + Math.random().toString(36).slice(2, 9),
          mpg: mpg !== null ? Math.round(mpg * 10) / 10 : null,
        };

        const updated = [...prev, newEntry];
        persist(updated);
        return updated;
      });
    },
    [persist]
  );

  const deleteFillUp = useCallback(
    (id: string) => {
      setFillUps((prev) => {
        const updated = prev.filter((f) => f.id !== id);
        persist(updated);
        return updated;
      });
    },
    [persist]
  );

  const stats = useMemo(() => computeStats(fillUps), [fillUps]);

  return (
    <FuelContext.Provider value={{ fillUps, stats, addFillUp, deleteFillUp, loading }}>
      {children}
    </FuelContext.Provider>
  );
}

export function useFuel() {
  const ctx = useContext(FuelContext);
  if (!ctx) throw new Error("useFuel must be used within FuelProvider");
  return ctx;
}
