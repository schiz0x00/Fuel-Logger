import { FillUp } from "@/context/FuelContext";

// kg CO₂ emitted per litre of fuel burned
// Source: UK DEFRA 2023 emission factors (market average gasoline)
export const KG_CO2_PER_LITRE = 2.31;

const L_PER_GAL = 3.78541;

/** Returns volume in litres regardless of the fill-up's unit system */
export function toVolumeInLitres(fillUp: FillUp): number {
  return fillUp.unitSystem === "imperial"
    ? fillUp.volume * L_PER_GAL
    : fillUp.volume;
}

/** kg CO₂ emitted for a single fill-up */
export function fillUpCo2Kg(fillUp: FillUp): number {
  return toVolumeInLitres(fillUp) * KG_CO2_PER_LITRE;
}

/** Total kg CO₂ across an array of fill-ups */
export function totalCo2Kg(fillUps: FillUp[]): number {
  return fillUps.reduce((sum, f) => sum + fillUpCo2Kg(f), 0);
}

/** Format CO₂ mass for display: < 1 t → "X.X kg", ≥ 1 t → "X.XX t" */
export function formatCo2(kg: number): string {
  if (kg >= 1000) return `${(kg / 1000).toFixed(2)} t`;
  if (kg >= 100) return `${Math.round(kg)} kg`;
  return `${kg.toFixed(1)} kg`;
}

/** Equivalent number of trees that must grow for one year to absorb the CO₂.
 *  A mature tree sequesters ~21 kg CO₂/year (EPA average). */
export function co2ToTrees(kg: number): number {
  return Math.round(kg / 21);
}

/** Equivalent km driven in a typical passenger car (avg ~120 g CO₂/km) */
export function co2ToEquivKm(kg: number): number {
  return Math.round((kg * 1000) / 120);
}
