/**
 * Splitting priced entries from entries that have no price to report.
 *
 * `summariseStations` and `summariseGrades` report an average price of 0
 * when every fill-up behind the entry lacked a usable price — the figure is
 * the empty average's stand-in, not a price anyone paid. Displaying that 0
 * would crown the entry the cheapest in the app for the opposite of the
 * reason: it has no price at all. So the price displays partition on the
 * value `summariseStations`/`summariseGrades` already report: a positive
 * average is a price that was paid, and zero is none.
 */

export function hasPrice(entry: { avgPricePerUnit: number }): boolean {
  return entry.avgPricePerUnit > 0;
}

export interface PricedPartition<T> {
  priced: T[];
  unpriced: T[];
}

/** Each side keeps the entries in the order they arrived. */
export function partitionPricedEntries<T extends { avgPricePerUnit: number }>(
  entries: readonly T[],
): PricedPartition<T> {
  const priced: T[] = [];
  const unpriced: T[] = [];
  for (const entry of entries) {
    if (hasPrice(entry)) priced.push(entry);
    else unpriced.push(entry);
  }
  return { priced, unpriced };
}
