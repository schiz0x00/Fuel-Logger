import type { DerivedFillUp } from "@/utils/analytics";
import { FUEL_TYPES, type FuelType } from "@/types";
import { formatNumber } from "@/utils/localeNumber";

/**
 * CO2 estimates.
 *
 * These are emission factors, not measurements: the honest framing is "about
 * N kg", and the UI says so. Volume is converted to litres first, so a
 * metric record and an imperial record of the same fuel agree.
 */

export type { FuelType };
export { FUEL_TYPES };

export interface FuelTypeOption {
  value: FuelType;
  label: string;
  sublabel: string;
  /** Plain-text glyph; emoji render inconsistently across platforms. */
  glyph: string;
  /** kg CO2 emitted per litre burned. */
  kgPerLitre: number;
}

const GASOLINE_KG_PER_LITRE = 2.31;

export const FUEL_TYPE_OPTIONS: FuelTypeOption[] = [
  {
    value: "gasoline",
    label: "Gasoline",
    sublabel: "Regular, mid or premium",
    glyph: "P",
    kgPerLitre: GASOLINE_KG_PER_LITRE,
  },
  {
    value: "diesel",
    label: "Diesel",
    sublabel: "ULSD or biodiesel",
    glyph: "D",
    kgPerLitre: 2.68,
  },
  {
    value: "e85",
    label: "E85",
    sublabel: "Flex fuel",
    glyph: "E",
    kgPerLitre: 1.55,
  },
  {
    value: "hybrid",
    label: "Hybrid",
    sublabel: "Gasoline-electric",
    glyph: "H",
    // The gasoline factor, referenced rather than repeated. The factor is
    // per litre BURNED, and a hybrid burns gasoline — its lower
    // consumption is already in the litres it bought. A smaller factor
    // would discount the same saving a second time.
    kgPerLitre: GASOLINE_KG_PER_LITRE,
  },
];

export function getFuelTypeOption(fuelType?: FuelType): FuelTypeOption {
  return (
    FUEL_TYPE_OPTIONS.find((o) => o.value === fuelType) ??
    FUEL_TYPE_OPTIONS[0]
  );
}

export function getEmissionFactor(fuelType?: FuelType): number {
  return getFuelTypeOption(fuelType).kgPerLitre;
}

/**
 * Volume in litres, whatever unit system the record was entered in.
 *
 * `row.volume` is in the DISPLAY unit, not the record's stored unit —
 * deriveChain converted it — so converting it again from
 * `row.fillUp.unitSystem` treated an already-converted value as an unconverted
 * one and multiplied every imperial record by 3.79 a second time. The litres
 * are computed once, in deriveChain, where both units are known.
 */
export function volumeInLitres(row: DerivedFillUp): number {
  return row.litres;
}

export function fillUpCo2Kg(row: DerivedFillUp, kgPerLitre = 2.31): number {
  return volumeInLitres(row) * kgPerLitre;
}

/**
 * The CO2 from a set of fill-ups, in kilograms.
 *
 * This is the ONE CO2 path. The Stats screen used to compute its own total
 * from the display-unit volume, converted to litres at the call site, which
 * is the same calculation this does -- with a second copy of it, one step
 * away from the double-conversion bug the litres field exists to prevent.
 */
export function totalCo2Kg(rows: DerivedFillUp[], kgPerLitre = 2.31): number {
  return rows.reduce((s, d) => s + volumeInLitres(d) * kgPerLitre, 0);
}

export function formatCo2(kg: number): string {
  if (kg >= 1000) return `${formatNumber(kg / 1000, 1)} t`;
  if (kg >= 100) return `${formatNumber(kg, 0)} kg`;
  if (kg >= 10) return `${formatNumber(kg, 0)} kg`;
  return `${formatNumber(kg, 1)} kg`;
}

/** Mature trees absorb roughly 21 kg CO2 a year; a rough, honest comparison. */
export function co2ToTrees(kg: number): number {
  return kg / 21;
}

/**
 * The distance a mid-size car would have to drive to emit the same CO2.
 *
 * The emission factor is per kilometre, so the result is in kilometres. It
 * used to be returned as a bare number and the UI printed "km" next to it
 * whatever the user's unit system was — so a US user was told their
 * emissions equalled "the same as driving 4,200 km in an average car" while
 * the sentence above them was in miles.
 *
 * The caller converts to the display unit and labels it, so the number and
 * its unit always agree.
 */
export function co2ToEquivKm(kg: number): number {
  // A mid-size car emits roughly 0.17 kg/km.
  return kg / 0.17;
}
