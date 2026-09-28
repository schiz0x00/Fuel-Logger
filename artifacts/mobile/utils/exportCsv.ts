import { Platform } from "react-native";

import { buildBackup, type BackupFile } from "@/utils/dataValidation";
import type { DerivedFillUp } from "@/utils/analytics";
import type { PersistedSettings } from "@/types";
import { DEFAULT_CURRENCY, isSupportedCurrency } from "@/utils/currency";
import {
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  volumeLabel,
  type UnitSystem,
} from "@/utils/units";

/**
 * Export.
 *
 * Economy is included from the DERIVED chain, not from the record, so a
 * spreadsheet never disagrees with what the app shows.
 *
 * Every value on a `DerivedFillUp` has already been converted to the display
 * unit, so the column headers are labelled from that same unit. Labelling them
 * from a record's STORED unit instead put kilometres under a "mi" header the
 * moment the user logged in one system and displayed in the other.
 *
 * Costs travel as bare numbers — a spreadsheet has to be able to sum them —
 * so the file states the currency in its own column. Without it a € export
 * and a $ export were byte-identical, and the only thing telling them apart
 * was a number nobody could place.
 */

function escapeCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  let out = s;
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    out = `"${s.replace(/"/g, '""')}"`;
  }
  // Formula injection: a cell beginning with = + - @ is executed by Excel and
  // Sheets. A user-supplied station name must never become a live formula.
  if (/^[=+\-@\t\r]/.test(s)) out = `'${out}`;
  return out;
}

function num(n: number | null | undefined, digits: number): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(digits) : "";
}

function row(...cells: (string | number | null | undefined)[]): string {
  return cells.map(escapeCell).join(",");
}

/**
 * `currency` is required, not defaulted. A default made a forgotten argument
 * silent: one call site omitted it and every exported file said `USD` whatever
 * the user had picked. A compile error is the cheap way to say that.
 */
export function buildCsv(
  rows: DerivedFillUp[],
  displayUnit: UnitSystem,
  currency: string,
): string {
  // An unrecognised code would put a blank in the only column saying what the
  // money is in, which is worse than naming a real currency.
  const money = isSupportedCurrency(currency) ? currency : DEFAULT_CURRENCY;

  const header = row(
    "Date",
    "Odometer",
    "Distance Unit",
    "Distance Since Full Tank",
    "Volume",
    "Volume Unit",
    "Price Per Unit",
    "Price Unit",
    "Currency",
    "Total Cost",
    "Efficiency",
    "Efficiency Unit",
    "Full Tank",
    "Flagged",
    "Station",
    "Fuel Grade",
    "Trip",
    "Notes",
    "Vehicle ID",
  );

  const body = rows.map((d) =>
    row(
      d.fillUp.date,
      num(d.odometer, 1),
      distanceLabel(displayUnit),
      num(d.distance, 1),
      num(d.volume, 3),
      volumeLabel(displayUnit),
      num(d.pricePerUnit, 4),
      priceLabel(displayUnit),
      money,
      num(d.fillUp.totalCost, 2),
      num(d.efficiency, 2),
      d.efficiency === null ? "" : efficiencyLabel(displayUnit),
      d.isFullTank ? "yes" : "partial",
      d.isAnomaly ? "check reading" : "",
      d.fillUp.station ?? "",
      d.fillUp.fuelGrade ?? "",
      d.fillUp.tripId ?? "",
      d.fillUp.notes,
      d.fillUp.vehicleId,
    ),
  );

  // Prepend a BOM so Excel opens UTF-8 station names correctly.
  return "﻿" + [header, ...body].join("\r\n");
}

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
    URL.revokeObjectURL(url);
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
