import { DEFAULT_SETTINGS } from "@/utils/dataValidation";
import type { PersistedSettings } from "@/types";

/**
 * Pure reducers over PersistedSettings.
 *
 * The vehicle rules — what happens to the trips, reminders and records
 * recorded against a vehicle when it goes, and which vehicle is active
 * afterwards — live here rather than inside the context, so they can be
 * exercised in plain Node. The context calls these and handles the write.
 */

/**
 * The active vehicle after a change, under one rule: an archived vehicle is
 * never active while a non-archived one exists, and when every vehicle is
 * archived there is no active vehicle at all — a dashboard quietly logging
 * to a hidden vehicle is worse than one that says none is selected.
 */
function resolveActiveVehicleId(
  vehicles: PersistedSettings["vehicles"],
  activeVehicleId: string | null,
): string | null {
  const active = vehicles.find((v) => v.id === activeVehicleId);
  if (active && active.archived !== true) return active.id;
  const fallback = vehicles.find((v) => v.archived !== true);
  return fallback ? fallback.id : null;
}

/**
 * The active vehicle a caller asked for, under the same rule.
 *
 * The setter is no way round it: storing an archived vehicle's id as active
 * ran everything on a hidden vehicle until the next cold start silently
 * switched away. So a requested archived (or unknown) id resolves through
 * `resolveActiveVehicleId` to the fallback. An explicit null — no vehicle —
 * is honoured as asked: clearing a selection is a legitimate request,
 * whereas an archived id is never usable while a non-archived vehicle exists.
 */
export function resolveRequestedActiveVehicleId(
  vehicles: PersistedSettings["vehicles"],
  requestedId: string | null,
): string | null {
  if (requestedId === null) return null;
  return resolveActiveVehicleId(vehicles, requestedId);
}

/**
 * Deletes a vehicle and everything recorded against it.
 *
 * Trips, reminders and service records carry the vehicle id too, and
 * filtering only `vehicles` left them in storage — and in every export —
 * pointing at nothing, invisible on every screen.
 */
export function removeVehicle(
  state: PersistedSettings,
  id: string,
): PersistedSettings {
  const vehicles = state.vehicles.filter((v) => v.id !== id);
  return {
    ...state,
    vehicles,
    activeVehicleId: resolveActiveVehicleId(vehicles, state.activeVehicleId),
    trips: state.trips.filter((t) => t.vehicleId !== id),
    maintenanceReminders: state.maintenanceReminders.filter(
      (r) => r.vehicleId !== id,
    ),
    maintenanceRecords: state.maintenanceRecords.filter(
      (r) => r.vehicleId !== id,
    ),
  };
}

/**
 * Archives or un-archives a vehicle, keeping the active vehicle usable.
 *
 * Archiving the active vehicle has to move the selection: the picker no
 * longer lists it, so leaving it active showed and logged to a vehicle the
 * user could not pick. Un-archiving into a state with no usable active
 * vehicle makes the restored vehicle active, rather than leaving the app
 * with vehicles but nothing selected.
 */
export function setVehicleArchivedIn(
  state: PersistedSettings,
  id: string,
  archived: boolean,
): PersistedSettings {
  const vehicles = state.vehicles.map((v) =>
    v.id === id ? { ...v, archived } : v,
  );
  const active = vehicles.find((v) => v.id === state.activeVehicleId);
  let activeVehicleId = state.activeVehicleId;
  if (!archived && (!active || active.archived === true)) {
    activeVehicleId = id;
  } else if (archived && id === state.activeVehicleId) {
    activeVehicleId = resolveActiveVehicleId(vehicles, state.activeVehicleId);
  }
  return { ...state, vehicles, activeVehicleId };
}

/** Unions two lists of records by id, with the incoming one winning. */
function unionById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

/**
 * Merges settings into the current ones.
 *
 * Vehicles are unioned by id, with the incoming one winning a conflict,
 * so a user combining two devices' backups keeps both cars. The other
 * lists -- reminders, service records, trips -- are unioned the same way.
 *
 * The active vehicle is NOT taken from the import: the user is looking at
 * this device, and switching them to a vehicle they did not choose would
 * be a surprise. The current one stays if it is still usable.
 *
 * A scalar the import carries is only taken if this device has not set
 * one. The user's own choice on the device they are using wins — except
 * on a device with no vehicles, where nothing has been set up yet and
 * the import's units and currency are the only ones anybody chose, so
 * they are adopted rather than silently replaced by defaults.
 */
export function mergeSettings(
  prev: PersistedSettings,
  settings: PersistedSettings,
): PersistedSettings {
  const next = { ...prev };
  const incoming = { ...DEFAULT_SETTINGS, ...settings };

  const vehicles = new Map(prev.vehicles.map((v) => [v.id, v]));
  for (const vehicle of incoming.vehicles) {
    vehicles.set(vehicle.id, vehicle);
  }
  next.vehicles = [...vehicles.values()];

  next.maintenanceReminders = unionById(
    prev.maintenanceReminders,
    incoming.maintenanceReminders,
  );
  next.maintenanceRecords = unionById(
    prev.maintenanceRecords,
    incoming.maintenanceRecords,
  );
  next.trips = unionById(prev.trips, incoming.trips);

  if (next.monthlyBudget === null && incoming.monthlyBudget !== null) {
    next.monthlyBudget = incoming.monthlyBudget;
  }

  if (prev.vehicles.length === 0) {
    next.unitSystem = incoming.unitSystem;
    next.currency = incoming.currency;
  }

  // The active vehicle has to still be usable after the merge, and there
  // has to BE one. Merging into a device that had no vehicles would
  // otherwise leave the app showing "no vehicle selected" while a
  // vehicle sat in the list, which the user would have to notice and
  // fix themselves.
  next.activeVehicleId = resolveActiveVehicleId(
    next.vehicles,
    next.activeVehicleId,
  );

  return next;
}
