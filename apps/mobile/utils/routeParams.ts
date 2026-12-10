/**
 * Whether a route `id` parameter names a record that is not there.
 *
 * expo-router hands a repeated query key (`?id=a&id=b`) back as an array
 * despite the screens' `{ id?: string }` cast, and a `typeof id === "string"`
 * guard then reads as "no id" — opening a create form for the very edit the
 * link asked for. Presence is the question, not the shape: any id that is
 * there and matched nothing is missing. An empty string is the one exception
 * — `?id=` carries no target, so it is treated as no id at all, the way the
 * screens have always read it.
 */
export function isMissingRouteId(
  id: string | readonly string[] | undefined,
  found: unknown,
): boolean {
  if (id === undefined || id === "") return false;
  return found === null || found === undefined;
}
