import { Platform } from "react-native";

/**
 * Choosing a file to import, on web and native through one call.
 *
 * The caller gets the file's text and nothing else, because the content —
 * not the name or type a provider claims for it — decides whether the import
 * is a backup or a CSV. A CSV's MIME type differs between file providers, so
 * the native picker allows every type and a greyed-out export is never the
 * failure mode; a wrong pick is caught by the readers instead.
 *
 * No try/catch with conditionals inside: Hermes V1 cannot compile it (see
 * utils/storage.ts), so branches live in promise handlers.
 */

export type PickedText =
  | { canceled: true }
  | { canceled: false; name: string; text: string };

// A backup or a fuel history is a small text file. Reading a very large one
// into a string just to reject it afterwards would spend the memory anyway,
// so the size is refused before any read.
const MAX_BYTES = 25 * 1024 * 1024;

function tooLargeError(name: string): Error {
  return new Error(
    `“${name}” is larger than 25 MB, so it cannot be imported here. Choose a smaller file, or paste its contents instead.`,
  );
}

function readableError(what: string, error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error);
  return new Error(`${what}: ${detail}`);
}

function pickTextFileWeb(): Promise<PickedText> {
  return new Promise<PickedText>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,.csv,.txt,application/json,text/csv,text/plain";

    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = (): void => {
      if (focusTimer !== undefined) clearTimeout(focusTimer);
      window.removeEventListener("focus", onFocus);
      input.remove();
    };

    const cancel = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ canceled: true });
    };

    // Browsers without a `cancel` event on file inputs give no signal when
    // the dialog is dismissed except that the window regains focus with no
    // file chosen. The short delay lets a `change` from a real pick land
    // first, so a successful pick is never resolved as a cancel.
    const onFocus = (): void => {
      focusTimer = setTimeout(() => {
        if ((input.files?.length ?? 0) === 0) cancel();
      }, 300);
    };

    input.addEventListener("cancel", cancel);
    window.addEventListener("focus", onFocus);

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file === undefined) {
        cancel();
        return;
      }
      settled = true;
      cleanup();
      if (file.size > MAX_BYTES) {
        reject(tooLargeError(file.name));
        return;
      }
      file.text().then(
        (text) => resolve({ canceled: false, name: file.name, text }),
        (error: unknown) =>
          reject(readableError(`“${file.name}” could not be read`, error)),
      );
    });

    document.body.appendChild(input);
    input.click();
  });
}

function pickTextFileNative(): Promise<PickedText> {
  // Dynamic, native branch only: the web build has no native module to load,
  // for the same reason utils/exportCsv.ts imports expo-file-system lazily.
  return import("expo-file-system").then(
    (fileSystem) =>
      fileSystem.File.pickFileAsync({ mimeTypes: ["*/*"] }).then(
        (picked) => {
          if (picked.canceled) {
            return { canceled: true } as PickedText;
          }
          const file = picked.result;
          if (file.size > MAX_BYTES) {
            throw tooLargeError(file.name);
          }
          return file.text().then(
            (text): PickedText => ({ canceled: false, name: file.name, text }),
            (error: unknown): Promise<never> =>
              Promise.reject(
                readableError(`“${file.name}” could not be read`, error),
              ),
          );
        },
        (error: unknown): Promise<never> =>
          Promise.reject(
            readableError("The file picker could not be opened", error),
          ),
      ),
    (error: unknown): Promise<never> =>
      Promise.reject(
        readableError("The file picker could not be opened", error),
      ),
  );
}

export function pickTextFile(): Promise<PickedText> {
  return Platform.OS === "web" ? pickTextFileWeb() : pickTextFileNative();
}
