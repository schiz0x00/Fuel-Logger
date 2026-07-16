import { Feather } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { FillUp } from "@/context/FuelContext";
import { FuelStats } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  UnitSystem,
  distanceLabel,
  efficiencyLabel,
  fromMpg,
  isHigherBetter,
  toMpg,
  volumeLabel,
} from "@/utils/units";

interface Props {
  fillUps: FillUp[];
  stats: FuelStats;
  unitSystem: UnitSystem;
}

interface SummaryItem {
  icon: React.ComponentProps<typeof Feather>["name"];
  value: string;
  label: string;
  accent?: boolean;
}

function Item({ icon, value, label, accent, colors }: SummaryItem & { colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.item, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Feather name={icon} size={14} color={accent ? colors.primary : colors.mutedForeground} />
      <Text style={[styles.itemValue, { color: accent ? colors.primary : colors.foreground }]}>
        {value}
      </Text>
      <Text style={[styles.itemLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

export default function LifetimeSummaryCard({ fillUps, stats, unitSystem }: Props) {
  const colors = useColors();

  if (fillUps.length === 0) return null;

  const higher = isHigherBetter(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);

  // Avg days between fill-ups
  const sortedByDate = [...fillUps].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const gaps = sortedByDate.slice(1).map((f, i) => {
    const diffMs = new Date(f.date).getTime() - new Date(sortedByDate[i].date).getTime();
    return diffMs / (1000 * 60 * 60 * 24);
  });
  const avgDays =
    gaps.length > 0
      ? gaps.reduce((a, b) => a + b, 0) / gaps.length
      : null;

  // Best efficiency across all fill-ups (displayed in current unit)
  const efficiencies = fillUps
    .filter((f) => f.efficiency !== null)
    .map((f) => fromMpg(toMpg(f.efficiency!, f.unitSystem), unitSystem));
  const bestEff =
    efficiencies.length > 0
      ? higher
        ? Math.max(...efficiencies)
        : Math.min(...efficiencies)
      : null;

  // Fill-up streak: consecutive months (calendar month) with at least 1 fill-up
  const monthsWithFillUp = new Set(
    fillUps.map((f) => {
      const d = new Date(f.date);
      return `${d.getFullYear()}-${d.getMonth()}`;
    })
  );
  const now = new Date();
  let streak = 0;
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    if (monthsWithFillUp.has(key)) streak++;
    else break;
  }

  const items: SummaryItem[] = [
    {
      icon: "map-pin",
      value: stats.totalDistance > 0
        ? stats.totalDistance.toLocaleString(undefined, { maximumFractionDigits: 0 })
        : "—",
      label: `total ${distLabel}`,
    },
    {
      icon: "droplet",
      value: stats.totalVolume > 0 ? `${stats.totalVolume.toFixed(0)} ${volLabel}` : "—",
      label: "total fuel",
    },
    {
      icon: higher ? "trending-up" : "trending-down",
      value: bestEff !== null ? `${bestEff.toFixed(1)}` : "—",
      label: `best ${effLabel}`,
      accent: true,
    },
    {
      icon: "calendar",
      value: avgDays !== null ? `${Math.round(avgDays)}d` : "—",
      label: "avg between fill-ups",
    },
    {
      icon: "dollar-sign",
      value: stats.costPerDistance !== null
        ? `$${stats.costPerDistance.toFixed(3)}`
        : "—",
      label: `cost/${distLabel}`,
    },
    {
      icon: "award",
      value: streak > 0 ? `${streak} mo` : "—",
      label: "logging streak",
      accent: streak >= 3,
    },
  ];

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Feather name="bar-chart-2" size={14} color={colors.mutedForeground} />
        <Text style={[styles.title, { color: colors.mutedForeground }]}>
          ALL-TIME SUMMARY
        </Text>
      </View>
      <View style={styles.grid}>
        {items.map((item) => (
          <Item key={item.label} {...item} colors={colors} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  item: {
    width: "31%",
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 4,
    alignItems: "flex-start",
  },
  itemValue: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  itemLabel: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    lineHeight: 13,
  },
});
