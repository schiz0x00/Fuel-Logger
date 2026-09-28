export type UnitSystem = "imperial" | "metric";

const KM_PER_MILE = 1.60934;
const L_PER_GAL = 3.78541;

export function distanceLabel(u: UnitSystem) {
  return u === "imperial" ? "mi" : "km";
}
export function volumeLabel(u: UnitSystem) {
  return u === "imperial" ? "gal" : "L";
}
export function priceLabel(u: UnitSystem) {
  return u === "imperial" ? "/gal" : "/L";
}
export function efficiencyLabel(u: UnitSystem) {
  return u === "imperial" ? "mpg" : "L/100km";
}
export function distanceFullLabel(u: UnitSystem) {
  return u === "imperial" ? "miles" : "kilometers";
}
export function volumeFullLabel(u: UnitSystem) {
  return u === "imperial" ? "gallons" : "liters";
}
export function efficiencyFullLabel(u: UnitSystem) {
  return u === "imperial" ? "MPG" : "L/100km";
}

export function mpgToL100km(mpg: number) {
  return 235.215 / mpg;
}
export function l100kmToMpg(l100km: number) {
  return 235.215 / l100km;
}

export function milesToKm(miles: number) {
  return miles * KM_PER_MILE;
}
export function kmToMiles(km: number) {
  return km / KM_PER_MILE;
}
export function galToL(gal: number) {
  return gal * L_PER_GAL;
}
export function lToGal(l: number) {
  return l / L_PER_GAL;
}

export function convertVolume(v: number, from: UnitSystem, to: UnitSystem) {
  if (from === to) return v;
  return from === "imperial" ? galToL(v) : lToGal(v);
}

export function convertDistance(d: number, from: UnitSystem, to: UnitSystem) {
  if (from === to) return d;
  return from === "imperial" ? milesToKm(d) : kmToMiles(d);
}

export function convertEfficiency(e: number, from: UnitSystem, to: UnitSystem) {
  if (from === to) return e;
  if (from === "imperial") return mpgToL100km(e);
  return l100kmToMpg(e);
}

export function toMpg(val: number, u: UnitSystem) {
  return u === "imperial" ? val : l100kmToMpg(val);
}
export function fromMpg(mpg: number, u: UnitSystem) {
  return u === "imperial" ? mpg : mpgToL100km(mpg);
}

export function computeEfficiency(
  currOdo: number,
  prevOdo: number,
  volume: number,
  u: UnitSystem
): number | null {
  const dist = currOdo - prevOdo;
  if (dist <= 0 || volume <= 0) return null;
  if (u === "imperial") return dist / volume;
  return (volume / dist) * 100;
}

export function isHigherBetter(u: UnitSystem) {
  return u === "imperial";
}

export function formatEfficiency(val: number | null, u: UnitSystem) {
  if (val === null) return "—";
  return `${val.toFixed(1)} ${efficiencyLabel(u)}`;
}

/** The countries that measure road distance in miles. */
const IMPERIAL_REGIONS = new Set(["US", "LR", "MM"]);

/**
 * Best guess at the user's unit system from a BCP 47 locale tag.
 *
 * `Intl.DateTimeFormat().resolvedOptions().locale` returns a full tag
 * ("en-US"), not a bare region, and `Intl.Locale` does not exist in Hermes.
 * Comparing the tag itself against "US" therefore never matches, which
 * silently handed metric units to every user regardless of where they were.
 *
 * The UK is deliberately metric here: it drives in miles but sells fuel by the
 * litre, and fuel is what this app measures.
 */
export function guessUnitSystemFromLocale(
  tag: string | undefined | null,
): UnitSystem {
  if (!tag) return "metric";
  const region = tag.split(/[-_]/).pop()?.toUpperCase() ?? "";
  return IMPERIAL_REGIONS.has(region) ? "imperial" : "metric";
}
