import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";

/**
 * Persistence.
 *
 * Three things this fixes over writing a JSON blob by hand from each context:
 *
 *  1. Writes are debounced and serialised. Previously every single mutation
 *     rewrote the entire history synchronously from inside a setState updater,
 *     so a burst of edits meant a burst of full-history serialisations and a
 *     race where the last writer was not necessarily the last edit.
 *  2. Keys are split, so changing a setting does not rewrite every fill-up.
 *  3. Every payload carries a version, so a future schema change has
 *     something to migrate from instead of silently discarding a user's
 *     history.
 *
 * NOTE: no try/catch with conditionals inside. Hermes V1 cannot compile it.
 */

const PREFIX = "@fuel_logger";
const VERSION = 2;

export const StorageKeys = {
  fillUps: `${PREFIX}/fillups/v${VERSION}`,
  settings: `${PREFIX}/settings/v${VERSION}`,
} as const;

interface Envelope<T> {
  v: number;
  savedAt: number;
  data: T;
}

export interface StorageStatus {
  lastError: string | null;
  /**
   * A read that failed. Separate from `lastError` because a failed *write*
   * leaves the data on screen merely stale, while a failed *read* means what
   * is on screen is not the user's data at all — the difference between a
   * quiet warning and a screen that must say so.
   */
  lastReadError: string | null;
  /**
   * A read that succeeded but dropped records it could not read. Unlike
   * `lastReadError` this does not block the app — the data that was read
   * is usable — but the loss must be sayable, because the next write
   * makes it permanent. Reported per key like `lastReadError`, and
   * cleared on a clean load.
   */
  lastReadWarning: string | null;
  lastSavedAt: number | null;
  pendingWrites: number;
}

type Listener = (status: StorageStatus) => void;

const status: StorageStatus = {
  lastError: null,
  lastReadError: null,
  lastReadWarning: null,
  lastSavedAt: null,
  pendingWrites: 0,
};
const listeners = new Set<Listener>();

let emitScheduled = false;

/**
 * Notifies listeners on a microtask, coalesced.
 *
 * The contexts call queueWrite inside setState updaters, which React runs
 * while rendering the provider. A synchronous emit there set state in every
 * subscribed screen mid-render ("Cannot update a component while rendering a
 * different component"). Deferring moves the notification out of render, and
 * listeners still read the latest status when it fires.
 */
function emit() {
  if (emitScheduled) return;
  emitScheduled = true;
  queueMicrotask(() => {
    emitScheduled = false;
    for (const l of listeners) l({ ...status });
  });
}

export function subscribeToStorageStatus(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...status });
  return () => {
    listeners.delete(listener);
  };
}

export function getStorageStatus(): StorageStatus {
  return { ...status };
}

/**
 * Records the outcome of a read, so a screen can render an error state instead
 * of an indefinite spinner. Each key reports independently — a healthy
 * settings load must not mask a corrupt history — and the aggregate clears only
 * once every reader has succeeded. Pass null to clear that reader's error.
 */
const readErrors = new Map<string, string>();

export function reportReadError(key: string, message: string | null): void {
  if (message === null) readErrors.delete(key);
  else readErrors.set(key, message);
  const next = readErrors.size === 0 ? null : [...readErrors.values()][0];
  if (status.lastReadError === next) return;
  status.lastReadError = next;
  emit();
}

/**
 * Records the outcome of a read that dropped records, per key like
 * `reportReadError`. Pass null on a clean load to clear that key's warning.
 */
const readWarnings = new Map<string, string>();

export function reportReadWarning(key: string, message: string | null): void {
  if (message === null) readWarnings.delete(key);
  else readWarnings.set(key, message);
  // Every key's warning is published, joined in key order so the result is
  // stable however the two loads raced. Each warning is its own sentence,
  // so the banner's trailing "What is shown may be incomplete." still
  // follows the last one without a seam.
  const keys = [...readWarnings.keys()].sort();
  const parts: string[] = [];
  for (const k of keys) {
    const warning = readWarnings.get(k);
    if (warning !== undefined) parts.push(warning);
  }
  const next = parts.length === 0 ? null : parts.join(" ");
  if (status.lastReadWarning === next) return;
  status.lastReadWarning = next;
  emit();
}

/** A read error as something a person can be shown. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message !== "") return error.message;
  if (typeof error === "string" && error !== "") return error;
  return fallback;
}

export interface LoadResult<T> {
  value: T;
  /** False when the key has never held anything: a genuinely fresh install. */
  found: boolean;
}

/**
 * Read a versioned payload, transparently accepting older shapes, and report
 * whether there was one to read. A caller that has to tell "first launch" from
 * "launch" cannot get that from the parsed value — a normalizer fills in the
 * defaults for every field, so the result is indistinguishable either way.
 */
export async function loadJSONWithStatus<T>(
  key: string,
  migrate: (raw: unknown) => T,
  fallback: T,
): Promise<LoadResult<T>> {
  const text = await AsyncStorage.getItem(key);
  if (text === null) return { value: fallback, found: false };

  const parsed = JSON.parse(text) as unknown;
  if (parsed !== null && typeof parsed === "object" && "data" in parsed) {
    return { value: migrate((parsed as Envelope<T>).data), found: true };
  }
  // Pre-versioning payloads were stored bare. Accept them rather than
  // throwing the user's history away on upgrade.
  return { value: migrate(parsed), found: true };
}

/** Read a versioned payload, transparently accepting older shapes. */
export async function loadJSON<T>(
  key: string,
  migrate: (raw: unknown) => T,
  fallback: T,
): Promise<T> {
  const result = await loadJSONWithStatus(key, migrate, fallback);
  return result.value;
}

interface QueueEntry {
  key: string;
  /** The key's write generation when this write was queued. */
  generation: number;
  run: () => Promise<void>;
}

let queue: Promise<void> = Promise.resolve();
const pending = new Map<string, QueueEntry>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const DEBOUNCE_MS = 400;

/**
 * Per-key write generations, bumped by `removeStorageKey`. A write captures
 * the generation at queue time and checks it when its turn on the serial
 * queue comes: a removal in between makes the captured value stale, and
 * the write does nothing instead of resurrecting the removed key. Writes
 * queued after the removal capture the new generation and proceed.
 */
const writeGenerations = new Map<string, number>();

function generationFor(key: string): number {
  return writeGenerations.get(key) ?? 0;
}

/**
 * Writes handed to the serial queue whose runs have not settled yet.
 * Counted separately from `pending` (debounced, not yet flushed) so
 * `pendingWrites` is the two together: it reaches zero only when the last
 * write has actually completed or failed, never when flush() merely hands
 * the writes over.
 */
let inFlightWrites = 0;

function refreshPendingWrites(): void {
  status.pendingWrites = pending.size + inFlightWrites;
}

/**
 * Queues a write. Repeated writes to the same key within the debounce window
 * collapse into one, and writes never overlap, so the last edit is always the
 * one that survives.
 */
export function queueWrite(key: string, data: unknown): void {
  const generation = generationFor(key);
  pending.set(key, {
    key,
    generation,
    run: async () => {
      // A removal since this write was queued bumped the generation: the
      // key was deleted on purpose, so writing this snapshot back would
      // undo the deletion.
      if (generationFor(key) !== generation) return;
      const envelope: Envelope<unknown> = {
        v: VERSION,
        savedAt: Date.now(),
        data,
      };
      await AsyncStorage.setItem(key, JSON.stringify(envelope));
    },
  });

  refreshPendingWrites();
  emit();

  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, DEBOUNCE_MS);
}

/**
 * Keys whose most recent write failed, with that failure's message.
 *
 * Failures are tracked PER KEY, not per flush: a fill-ups write that fails
 * in one flush must not be forgotten because the next flush — perhaps only
 * a settings change — succeeds. A success removes only its own key (every
 * write is a full snapshot, so a later success on the same key does clear
 * it), and `lastError` stays non-null while any key's failure remains.
 */
const writeErrors = new Map<string, string>();

function refreshWriteError(): void {
  const messages = [...writeErrors.values()];
  status.lastError = messages.length === 0 ? null : messages[messages.length - 1];
}

function flush(): void {
  flushTimer = null;
  const entries = [...pending.values()];
  pending.clear();
  // Handing writes to the queue is not saving them: they stay counted
  // until each one settles, so "All changes saved" cannot precede the
  // writes it describes.
  inFlightWrites += entries.length;
  refreshPendingWrites();
  emit();

  entries.forEach((entry) => {
    queue = queue
      .then(entry.run)
      .then(() => {
        inFlightWrites -= 1;
        refreshPendingWrites();
        // A write a removal invalidated neither saved nor failed — its
        // run wrote nothing. Recording a save (or clearing the key's
        // error) for it would attribute the removal's outcome to a write
        // that never landed.
        if (generationFor(entry.key) !== entry.generation) {
          emit();
          return;
        }
        status.lastSavedAt = Date.now();
        writeErrors.delete(entry.key);
        refreshWriteError();
        emit();
      })
      .catch((e: unknown) => {
        inFlightWrites -= 1;
        refreshPendingWrites();
        if (generationFor(entry.key) !== entry.generation) {
          emit();
          return;
        }
        // Delete-then-set moves this key to the most-recent position, so
        // `lastError` is always the newest failure's message.
        writeErrors.delete(entry.key);
        writeErrors.set(entry.key, e instanceof Error ? e.message : "Write failed");
        refreshWriteError();
        emit();
      });
  });
}

/**
 * Removes one key outright, and drops any write still queued for it so a
 * debounced flush cannot resurrect what was just removed.
 *
 * The guarantee covers writes flush() has already handed to the serial
 * queue, not only debounced ones: bumping the key's generation makes every
 * earlier write — captured in `pending` or waiting for its turn on the
 * queue — a no-op when it runs, because it checks the generation before
 * writing. Writes queued after this removal capture the new generation
 * and are unaffected.
 */
export async function removeStorageKey(key: string): Promise<void> {
  writeGenerations.set(key, generationFor(key) + 1);
  pending.delete(key);
  refreshPendingWrites();
  emit();
  await AsyncStorage.removeItem(key);
  // The key is gone on purpose, so a failure recorded against its last
  // write no longer describes anything the user is owed.
  writeErrors.delete(key);
  refreshWriteError();
  emit();
  reportReadError(key, null);
  reportReadWarning(key, null);
}

/** Forces any debounced writes out now. Call before backgrounding the app. */
export function flushWrites(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  flush();
  return queue;
}

// The debounce window is a window in which an edit can be lost: log a fill-up
// and swipe the app away inside 400ms and the write never happens, with nothing
// on screen to say so. This subscribes at module scope rather than asking the
// root layout to remember, because the guarantee belongs to the persistence
// layer, not to whichever component happens to be mounted.
//
// "inactive" is included deliberately: on iOS that is what Control Centre and
// the app switcher produce, and it is often the last event before the app is
// killed. Flushing early is harmless — the queue is idempotent and there is
// nothing to roll back.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (next) => {
    if (next === "active") return;
    void flushWrites();
  });
} else if (typeof window !== "undefined" && typeof document !== "undefined") {
  // Web has no AppState: closing the tab inside the debounce window used
  // to lose the edit entirely. `pagehide` is the last reliable chance to
  // flush before unload, and becoming hidden usually precedes it.
  window.addEventListener("pagehide", () => {
    void flushWrites();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      void flushWrites();
    }
  });
}

/** Rough size of everything this app owns, for the Settings screen. */
export async function measureUsage(): Promise<{ keys: number; bytes: number }> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) =>
    k.startsWith(PREFIX),
  );
  const entries = await AsyncStorage.multiGet(keys);
  let bytes = 0;
  for (const [, value] of entries) bytes += (value?.length ?? 0) * 2;
  return { keys: keys.length, bytes };
}
