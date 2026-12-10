import { Alert, Platform } from "react-native";

/**
 * Destructive confirmations that work on every platform.
 *
 * `Alert.alert` is a NO-OP on React Native Web — the call returns without
 * showing anything and without ever calling `onPress`. So every
 * "Are you sure?" built on it silently did nothing in the browser build:
 * "Delete fill-up", "Delete trip", "End trip" and the unsaved-changes guard
 * on the log and trip forms.
 *
 * Two solutions already existed in the codebase for the same problem — a
 * themed modal in settings, and a `globalThis.confirm` fallback in history —
 * and neither was shared. So the bug was re-introduced nine times.
 *
 * This module is the shared fallback for the cases that need an answer
 * *before* a React tree can render a dialog: the `usePreventRemove` guard on
 * the form screens, and the card-level delete buttons. Where a screen can
 * own dialog state, the themed `ConfirmDialog` component is better, because
 * it matches the app.
 *
 * The web path uses the browser's own dialog, which is synchronous and
 * therefore the only thing that can answer a question asked from inside a
 * navigation guard.
 */

const IS_WEB = Platform.OS === "web";

/**
 * Asks for confirmation before a destructive action.
 *
 * Returns nothing: on native the answer arrives through the callback, and on
 * web it arrives synchronously. A caller that needs the answer as a value
 * cannot use this — that is what the `ConfirmDialog` component is for.
 */
export function confirmDestructive(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
): void {
  ask(title, message, confirmLabel, onConfirm, "destructive");
}

/**
 * A confirmation for an action that is not destructive — "Log service",
 * "End trip". Same mechanism, different button styling, so the destructive
 * ones still read as destructive.
 */
export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
): void {
  ask(title, message, confirmLabel, onConfirm, "default");
}

function ask(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
  style: "destructive" | "default",
): void {
  if (IS_WEB) {
    const host = globalThis as { confirm?: (text: string) => boolean };
    // Not named `ask`: that is this function's own name, and shadowing it
    // inside the branch that calls it is the kind of thing that reads fine
    // and breaks the moment the function is renamed.
    const browserConfirm = host.confirm;
    if (
      typeof browserConfirm === "function" &&
      browserConfirm(`${title}\n\n${message}`)
    ) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmLabel, style, onPress: onConfirm },
  ]);
}

/** An informational message. Also a no-op on web without this fallback. */
export function showAlert(title: string, message: string): void {
  if (IS_WEB) {
    const host = globalThis as { alert?: (text: string) => void };
    host.alert?.(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message, [{ text: "OK" }]);
}
