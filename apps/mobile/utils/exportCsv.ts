import { Platform } from "react-native";

import { buildBackup, type BackupFile } from "@/utils/dataValidation";
import type { DerivedFillUp } from "@/utils/analytics";
import type { PersistedSettings } from "@/types";
import { buildCsv } from "@/utils/csv";
import type { UnitSystem } from "@/utils/units";

/**
 * Export.
 *
 * The CSV itself is built in utils/csv.ts, which is pure and has no React
 * Native dependency. This module owns the part that needs a device: writing
 * the file and handing it to the share sheet.
 */

export { buildCsv };

async function writeAndShare(
  contents: string,
  filename: string,
  mimeType: string,
  dialogTitle: string,
  uti?: string,
): Promise<void> {
  if (Platform.OS === "web") {
    const blob = new Blob([contents], { type: `${mimeType};charset=utf-8;` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // Revoking in the same task as the click can cancel the download in
    // some browsers — no file, and no error, because the export has
    // already resolved by then. Deferring past the click task lets the
    // download start first; the anchor can still go synchronously.
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return;
  }

  // Legacy API: the modern File/Directory API has no write-then-share path on
  // web, and expo-file-system is only imported on native anyway.
  const FileSystem = await import("expo-file-system/legacy");
  const Sharing = await import("expo-sharing");

  const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
  if (!dir) throw new Error("No writable directory is available on this device.");
  const path = dir + filename;

  if (await FileSystem.getInfoAsync(path).then((i) => i.exists)) {
    await FileSystem.deleteAsync(path, { idempotent: true });
  }
  await FileSystem.writeAsStringAsync(path, contents, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device.");
  }

  await Sharing.shareAsync(path, {
    mimeType,
    dialogTitle,
    ...(uti ? { UTI: uti } : {}),
  });
}

export async function shareCsv(
  rows: DerivedFillUp[],
  displayUnit: UnitSystem,
  currency: string,
): Promise<void> {
  if (rows.length === 0) throw new Error("There is nothing to export yet.");
  await writeAndShare(
    buildCsv(rows, displayUnit, currency),
    "fuel-history.csv",
    "text/csv",
    "Export Fill-Up History",
    "public.comma-separated-values-text",
  );
}

export async function shareBackup(backup: BackupFile): Promise<void> {
  await writeAndShare(
    JSON.stringify(backup, null, 2),
    `fuel-logger-backup-${backup.exportedAt.slice(0, 10)}.json`,
    "application/json",
    "Save Fuel Logger Backup",
  );
}

export function makeBackup(
  rows: DerivedFillUp[],
  settings: PersistedSettings,
): BackupFile {
  return buildBackup(
    rows.map((d) => d.fillUp),
    settings,
  );
}
