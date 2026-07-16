import { FillUp } from "@/context/FuelContext";

// ─── Fuel types ─────────────────────────────────────────────────────────────

export type FuelType = "gasoline" | "diesel" | "e85" | "hybrid";

export interface FuelTypeOption {
  value: FuelType;
  label: string;
  sublabel: string;
  emoji: string;
  /** kg CO₂ emitted per litre burned */
  kgPerLitre: number;
}

export const FUEL_TYPE_OPTIONS: FuelTypeOption[] = [
  {
    value: "gasoline",
    label: "Gasoline",
    sublabel: "Regular / premium",
    emoji: "⛽",
    kgPerLitre: 2.31,
  },
  {
    value: "diesel",
    label: "Diesel",
    sublabel: "ULSD / biodiesel",
    emoji: "🛢️",
    kgPerLitre: 2.68,
  },
  {
    value: "e85",
    label: "E85",
    sublabel: "Flex-fuel / ethanol",
    emoji: "🌽",
    kgPerLitre: 1.55,
  },
  {
    value: "hybrid",
    label: "Hybrid",
    sublabel: "Gas-electric",
    emoji: "🔋",
    kgPerLitre: 2.31,
  },
];

export const DEFAULT_FUEL_TYPE: FuelType = "gasoline";

export function getFuelTypeOption(fuelType?: FuelType): FuelTypeOption {
  return (
    FUEL_TYPE_OPTIONS.find((o) => o.value === (fuelType ?? DEFAULT_FUEL_TYPE)) ??
    FUEL_TYPE_OPTIONS[0]
  );
}

/** kg CO₂ per litre for the given fuel type */
export function getEmissionFactor(fuelType?: FuelType): number {
  return getFuelTypeOption(fuelType).kgPerLitre;
}

// ─── Calculation helpers ─────────────────────────────────────────────────────

const L_PER_GAL = 3.78541;

/** Returns volume in litres regardless of the fill-up's unit system */
export function toVolumeInLitres(fillUp: FillUp): number {
  return fillUp.unitSystem === "imperial"
    ? fillUp.volume * L_PER_GAL
    : fillUp.volume;
}

/** kg CO₂ emitted for a single fill-up.
 *  Pass the vehicle's emission factor (kg/L); defaults to gasoline. */
export function fillUpCo2Kg(fillUp: FillUp, kgPerLitre = 2.31): number {
  return toVolumeInLitres(fillUp) * kgPerLitre;
}

/** Total kg CO₂ across an array of fill-ups */
export function totalCo2Kg(fillUps: FillUp[], kgPerLitre = 2.31): number {
  return fillUps.reduce((sum, f) => sum + fillUpCo2Kg(f, kgPerLitre), 0);
}

/** Format CO₂ mass for display: < 1 t → "X.X kg", ≥ 1000 kg → "X.XX t" */
export function formatCo2(kg: number): string {
  if (kg >= 1000) return `${(kg / 1000).toFixed(2)} t`;
  if (kg >= 100) return `${Math.round(kg)} kg`;
  return `${kg.toFixed(1)} kg`;
}

/** Trees that must grow for one year to absorb the CO₂ (≈21 kg/tree/yr, EPA) */
export function co2ToTrees(kg: number): number {
  return Math.round(kg / 21);
}

/** Equivalent km in a typical passenger car (avg ~120 g CO₂/km) */
export function co2ToEquivKm(kg: number): number {
  return Math.round((kg * 1000) / 120);
}
