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
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function row(...cells: (string | number | null | undefined)[]): string {
  return cells.map(escapeCell).join(",");
}

export function buildCsv(fillUps: FillUp[]): string {
  const sorted = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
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
    "Vehicle ID"
  );

  const dataRows = sorted.map((f) =>
    row(
      f.date,
      f.odometer,
      distanceLabel(f.unitSystem),
      f.volume.toFixed(3),
      volumeLabel(f.unitSystem),
      f.pricePerUnit.toFixed(3),
      priceLabel(f.unitSystem),
      f.totalCost.toFixed(2),
      f.efficiency !== null ? f.efficiency.toFixed(2) : "",
      f.efficiency !== null ? efficiencyLabel(f.unitSystem) : "",
      fillUpCo2Kg(f).toFixed(2),
      f.notes,
      f.vehicleId
    )
  );

  return [header, ...dataRows].join("\r\n");
}

export async function shareCsv(
  fillUps: FillUp[],
  filename = "fuel-history.csv"
): Promise<void> {
  const csv = buildCsv(fillUps);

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

  const FileSystem = await import("expo-file-system");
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
