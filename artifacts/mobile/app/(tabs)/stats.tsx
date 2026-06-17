import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSettings } from "@/context/SettingsContext";
import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  toMpg,
  fromMpg,
  volumeLabel,
} from "@/utils/units";
import PriceChart from "@/components/PriceChart";

function MpgBar({
  efficiency,
  referenceEfficiency,
  date,
  unitSystem,
}: {
  efficiency: number;
  referenceEfficiency: number;
  date: string;
  unitSystem: ReturnType<typeof useSettings>["unitSystem"];
}) {
  const colors = useColors();
  const higher = isHigherBetter(unitSystem);
  const pct =
    referenceEfficiency > 0 ? efficiency / referenceEfficiency : 0;

  return (
    <View style={styles.barRow}>
      <Text style={[styles.barDate, { color: colors.mutedForeground }]}>
        {new Date(date).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })}
      </Text>
      <View style={[styles.barTrack, { backgroundColor: colors.muted }]}>
        <View
          style={[
            styles.barFill,
            {
              width: `${Math.min(Math.round((higher ? pct : 1 - pct + 0.05) * 100), 100)}%` as `${number}%`,
              backgroundColor: colors.primary,
            },
          ]}
        />
      </View>
      <Text style={[styles.barValue, { color: colors.foreground }]}>
        {efficiency.toFixed(1)}
      </Text>
    </View>
  );
}

function StatItem({
  label,
  value,
  icon,
  colors,
}: {
  label: string;
  value: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View
      style={[
        styles.statItem,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <Feather name={icon} size={16} color={colors.primary} />
      <Text style={[styles.statValue, { color: colors.foreground }]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
        {label}
      </Text>
    </View>
  );
}

export default function StatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { vehicleFillUps, stats } = useFuel();
  const { unitSystem } = useSettings();

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const higher = isHigherBetter(unitSystem);

  const trendEntries = [...vehicleFillUps]
    .filter((f) => f.efficiency !== null)
    .sort((a, b) => a.odometer - b.odometer)
    .slice(-12)
    .map((f) => ({
      ...f,
      displayEfficiency: fromMpg(toMpg(f.efficiency!, f.unitSystem), unitSystem),
    }));

  const maxEff =
    trendEntries.length > 0
      ? Math.max(...trendEntries.map((f) => f.displayEfficiency))
      : 0;
  const minEff =
    trendEntries.length > 0
      ? Math.min(...trendEntries.map((f) => f.displayEfficiency))
      : 0;

  const referenceForBar = higher ? maxEff : minEff > 0 ? minEff : 1;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: topPad + 16,
            paddingBottom:
              Platform.OS === "web" ? 34 + 84 : insets.bottom + 84,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Average efficiency hero */}
        <View
          style={[
            styles.heroCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.heroLabel, { color: colors.mutedForeground }]}>
            {higher ? "Average MPG" : "Avg Consumption"}
          </Text>
          <Text style={[styles.heroValue, { color: colors.primary }]}>
            {stats.averageEfficiency !== null
              ? stats.averageEfficiency.toFixed(1)
              : "—"}
          </Text>
          <Text style={[styles.heroUnit, { color: colors.mutedForeground }]}>
            {effLabel}
          </Text>
          {stats.fillUpCount < 2 && (
            <Text style={[styles.heroHint, { color: colors.mutedForeground }]}>
              Need 2+ fill-ups to calculate
            </Text>
          )}
        </View>

        {/* 2-col grid */}
        <View style={styles.grid}>
          <View style={styles.gridRow}>
            <StatItem
              label={higher ? "Best MPG" : "Best efficiency"}
              value={
                stats.bestEfficiency !== null
                  ? `${stats.bestEfficiency.toFixed(1)}`
                  : "—"
              }
              icon="trending-up"
              colors={colors}
            />
            <StatItem
              label={higher ? "Worst MPG" : "Worst efficiency"}
              value={
                stats.worstEfficiency !== null
                  ? `${stats.worstEfficiency.toFixed(1)}`
                  : "—"
              }
              icon="trending-down"
              colors={colors}
            />
          </View>
          <View style={styles.gridRow}>
            <StatItem
              label="Total Spent"
              value={`$${stats.totalSpent.toFixed(2)}`}
              icon="dollar-sign"
              colors={colors}
            />
            <StatItem
              label={`Total ${distLabel}`}
              value={stats.totalDistance.toLocaleString(undefined, {
                maximumFractionDigits: 0,
              })}
              icon="map"
              colors={colors}
            />
          </View>
          <View style={styles.gridRow}>
            <StatItem
              label={`Total ${volLabel}`}
              value={stats.totalVolume.toFixed(1)}
              icon="droplet"
              colors={colors}
            />
            <StatItem
              label={`Cost / ${distLabel}`}
              value={
                stats.costPerDistance !== null
                  ? `$${stats.costPerDistance.toFixed(3)}`
                  : "—"
              }
              icon="navigation"
              colors={colors}
            />
          </View>
        </View>

        {/* Efficiency trend */}
        {trendEntries.length >= 2 && (
          <View
            style={[
              styles.trendCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.trendHeader}>
              <Text style={[styles.trendTitle, { color: colors.foreground }]}>
                {effLabel} Trend
              </Text>
              <Text
                style={[styles.trendUnit, { color: colors.mutedForeground }]}
              >
                {higher ? "Higher is better" : "Lower is better"}
              </Text>
            </View>
            <View style={styles.bars}>
              {trendEntries.map((f) => (
                <MpgBar
                  key={f.id}
                  efficiency={f.displayEfficiency}
                  referenceEfficiency={referenceForBar}
                  date={f.date}
                  unitSystem={unitSystem}
                />
              ))}
            </View>
          </View>
        )}

        {/* Price chart */}
        {vehicleFillUps.length >= 2 && (
          <PriceChart fillUps={vehicleFillUps} unitSystem={unitSystem} />
        )}

        {stats.fillUpCount === 0 && (
          <View style={styles.empty}>
            <Feather
              name="bar-chart-2"
              size={40}
              color={colors.mutedForeground}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No data yet
            </Text>
            <Text
              style={[styles.emptyText, { color: colors.mutedForeground }]}
            >
              Log fill-ups to see your fuel statistics
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, gap: 16 },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 28,
    alignItems: "center",
    gap: 4,
  },
  heroLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  heroValue: {
    fontSize: 52,
    fontFamily: "Inter_700Bold",
  },
  heroUnit: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  heroHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 4,
  },
  grid: { gap: 10 },
  gridRow: { flexDirection: "row", gap: 10 },
  statItem: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  statValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  statLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  trendCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  trendHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  trendTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  trendUnit: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  bars: { gap: 8 },
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  barDate: {
    width: 48,
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  barValue: {
    width: 36,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textAlign: "right",
  },
  empty: {
    marginTop: 40,
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
});
