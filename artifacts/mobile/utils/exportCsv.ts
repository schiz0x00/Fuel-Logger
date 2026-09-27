import { Platform } from "react-native";

import { FillUp } from "@/context/FuelContext";
import {
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  volumeLabel,
} from "@/utils/units";
import { fillUpCo2Kg } from "@/utils/co2";

function escapeCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  let out = s;
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    out = `"${s.replace(/"/g, '""')}"`;
  }
  if (/^[=+\-@]/.test(s)) {
    out = "'" + out;
  }
  return out;
}

function finiteNum(n: number | null | undefined, digits: number): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(digits) : "";
}

function row(...cells: (string | number | null | undefined)[]): string {
  return cells.map(escapeCell).join(",");
}

export function buildCsv(fillUps: FillUp[], kgPerLitre = 2.31): string {
  const sorted = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );

  const header = row(
    "Date",
    "Odometer",
    "Distance Unit",
    "Volume",
    "Volume Unit",
    "Price Per Unit",
    "Price Unit",
    "Total Cost ($)",
    "Efficiency",
    "Efficiency Unit",
    "CO2 (kg)",
    "Notes",
    "Vehicle ID",
  );

  const dataRows = sorted.map((f) =>
    row(
      f.date,
      f.odometer,
      distanceLabel(f.unitSystem),
      finiteNum(f.volume, 3),
      volumeLabel(f.unitSystem),
      finiteNum(f.pricePerUnit, 3),
      priceLabel(f.unitSystem),
      finiteNum(f.totalCost, 2),
      finiteNum(f.efficiency ?? undefined, 2),
      f.efficiency !== null ? efficiencyLabel(f.unitSystem) : "",
      finiteNum(fillUpCo2Kg(f, kgPerLitre), 2),
      f.notes,
      f.vehicleId,
    ),
  );

  return [header, ...dataRows].join("\r\n");
}

export async function shareCsv(
  fillUps: FillUp[],
  filename = "fuel-history.csv",
  kgPerLitre = 2.31,
): Promise<void> {
  const csv = buildCsv(fillUps, kgPerLitre);

  if (Platform.OS === "web") {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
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

  const FileSystem = await import("expo-file-system/legacy");
  const Sharing = await import("expo-sharing");

  const path = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(path, csv, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Sharing is not available on this device.");
  }

  await Sharing.shareAsync(path, {
    mimeType: "text/csv",
    dialogTitle: "Export Fill-Up History",
    UTI: "public.comma-separated-values-text",
  });
}
