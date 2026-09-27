import { Feather } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSettings } from "@/context/SettingsContext";
import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  convertDistance,
  convertEfficiency,
  convertVolume,
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  toMpg,
  volumeLabel,
} from "@/utils/units";
import Co2Chart from "@/components/Co2Chart";
import EfficiencyChart from "@/components/EfficiencyChart";
import MonthlyCostChart from "@/components/MonthlyCostChart";
import PriceChart from "@/components/PriceChart";
import {
  totalCo2Kg,
  formatCo2,
  co2ToTrees,
  co2ToEquivKm,
  getEmissionFactor,
} from "@/utils/co2";

type Period = "10" | "30d" | "90d" | "all";

const PERIODS: { key: Period; label: string }[] = [
  { key: "10", label: "Last 10" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "all", label: "All time" },
];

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
  const { unitSystem, activeVehicle } = useSettings();
  const [period, setPeriod] = useState<Period>("all");

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const higher = isHigherBetter(unitSystem);
  const emFactor = getEmissionFactor(activeVehicle?.fuelType);

  // Filter fill-ups based on selected period
  const filteredFillUps = useMemo(() => {
    if (period === "all") return vehicleFillUps;
    if (period === "10") {
      return [...vehicleFillUps]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 10);
    }
    const days = period === "30d" ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return vehicleFillUps.filter((f) => new Date(f.date).getTime() >= cutoff);
  }, [vehicleFillUps, period]);

  // Compute stats for filtered set
  const fStats = useMemo(() => {
    const effs = filteredFillUps
      .filter((f) => f.efficiency !== null)
      .map((f) => fromMpg(toMpg(f.efficiency!, f.unitSystem), unitSystem));

    const avgEff =
      effs.length > 0 ? effs.reduce((a, b) => a + b, 0) / effs.length : null;
    const bestEff =
      effs.length > 0 ? (higher ? Math.max(...effs) : Math.min(...effs)) : null;
    const worstEff =
      effs.length > 0 ? (higher ? Math.min(...effs) : Math.max(...effs)) : null;

    const totalSpent = filteredFillUps.reduce((s, f) => s + f.totalCost, 0);
    const totalVol = filteredFillUps.reduce(
      (s, f) => s + convertVolume(f.volume, f.unitSystem, unitSystem),
      0,
    );
    const odos = filteredFillUps.map((f) =>
      convertDistance(f.odometer, f.unitSystem, unitSystem),
    );
    const totalDist =
      odos.length >= 2 ? Math.max(...odos) - Math.min(...odos) : 0;
    const costPerDist = totalDist > 0 ? totalSpent / totalDist : null;

    return {
      avgEff,
      bestEff,
      worstEff,
      totalSpent,
      totalVol,
      totalDist,
      costPerDist,
    };
  }, [filteredFillUps, unitSystem, higher]);

  // Use filtered or all-time depending on period
  const displayStats =
    period === "all"
      ? {
          avgEff: stats.averageEfficiency,
          bestEff: stats.bestEfficiency,
          worstEff: stats.worstEfficiency,
          totalSpent: stats.totalSpent,
          totalVol: stats.totalVolume,
          totalDist: stats.totalDistance,
          costPerDist: stats.costPerDistance,
          fillUpCount: stats.fillUpCount,
        }
      : {
          ...fStats,
          fillUpCount: filteredFillUps.length,
        };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: topPad + 16,
            paddingBottom: Platform.OS === "web" ? 34 + 84 : insets.bottom + 84,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Period filter chips */}
        <View style={styles.periodRow}>
          {PERIODS.map((p) => {
            const active = period === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPeriod(p.key)}
                style={({ pressed }) => [
                  styles.periodChip,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.periodChipText,
                    {
                      color: active
                        ? colors.primaryForeground
                        : colors.foreground,
                    },
                  ]}
                >
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
          {period !== "all" && (
            <Text
              style={[styles.periodCount, { color: colors.mutedForeground }]}
            >
              {filteredFillUps.length} fill-up
              {filteredFillUps.length !== 1 ? "s" : ""}
            </Text>
          )}
        </View>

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
            {displayStats.avgEff !== null
              ? displayStats.avgEff.toFixed(1)
              : "—"}
          </Text>
          <Text style={[styles.heroUnit, { color: colors.mutedForeground }]}>
            {effLabel}
          </Text>
          {displayStats.fillUpCount < 2 && (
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
                displayStats.bestEff !== null
                  ? `${displayStats.bestEff.toFixed(1)}`
                  : "—"
              }
              icon="trending-up"
              colors={colors}
            />
            <StatItem
              label={higher ? "Worst MPG" : "Worst efficiency"}
              value={
                displayStats.worstEff !== null
                  ? `${displayStats.worstEff.toFixed(1)}`
                  : "—"
              }
              icon="trending-down"
              colors={colors}
            />
          </View>
          <View style={styles.gridRow}>
            <StatItem
              label="Total Spent"
              value={`$${displayStats.totalSpent.toFixed(2)}`}
              icon="dollar-sign"
              colors={colors}
            />
            <StatItem
              label={`Total ${distLabel}`}
              value={displayStats.totalDist.toLocaleString(undefined, {
                maximumFractionDigits: 0,
              })}
              icon="map"
              colors={colors}
            />
          </View>
          <View style={styles.gridRow}>
            <StatItem
              label={`Total ${volLabel}`}
              value={displayStats.totalVol.toFixed(1)}
              icon="droplet"
              colors={colors}
            />
            <StatItem
              label={`Cost / ${distLabel}`}
              value={
                displayStats.costPerDist !== null
                  ? `$${displayStats.costPerDist.toFixed(3)}`
                  : "—"
              }
              icon="navigation"
              colors={colors}
            />
          </View>
        </View>

        {/* CO₂ emissions summary */}
        {filteredFillUps.length > 0 &&
          (() => {
            const totalKg = totalCo2Kg(filteredFillUps, emFactor);
            const avgKg = totalKg / filteredFillUps.length;
            const trees = co2ToTrees(totalKg);
            const equivKm = co2ToEquivKm(totalKg);
            return (
              <View
                style={[
                  styles.co2Card,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.co2Header}>
                  <View style={styles.co2TitleRow}>
                    <View
                      style={[styles.co2Icon, { backgroundColor: "#16A34A22" }]}
                    >
                      <Text style={styles.co2Leaf}>🌿</Text>
                    </View>
                    <Text
                      style={[styles.co2Title, { color: colors.foreground }]}
                    >
                      CO₂ Emissions
                    </Text>
                  </View>
                  <Text
                    style={[styles.co2Hint, { color: colors.mutedForeground }]}
                  >
                    {activeVehicle
                      ? ((
                          {
                            gasoline: "gasoline",
                            diesel: "diesel",
                            e85: "E85",
                            hybrid: "hybrid",
                          } as Record<string, string>
                        )[activeVehicle.fuelType] ?? "gasoline")
                      : "gasoline"}{" "}
                    estimate
                  </Text>
                </View>

                <View style={styles.co2Row}>
                  <View style={styles.co2Stat}>
                    <Text style={[styles.co2BigVal, { color: "#16A34A" }]}>
                      {formatCo2(totalKg)}
                    </Text>
                    <Text
                      style={[
                        styles.co2StatLbl,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      total emitted
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.co2Divider,
                      { backgroundColor: colors.border },
                    ]}
                  />
                  <View style={styles.co2Stat}>
                    <Text
                      style={[styles.co2BigVal, { color: colors.foreground }]}
                    >
                      {formatCo2(avgKg)}
                    </Text>
                    <Text
                      style={[
                        styles.co2StatLbl,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      per fill-up
                    </Text>
                  </View>
                </View>

                <View
                  style={[styles.co2Footer, { borderTopColor: colors.border }]}
                >
                  <Text
                    style={[
                      styles.co2FooterText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    ≈ {trees.toLocaleString()} trees/yr to offset ·{" "}
                    {equivKm.toLocaleString()} km in avg car
                  </Text>
                </View>
              </View>
            );
          })()}

        {/* Efficiency trend chart */}
        <EfficiencyChart fillUps={filteredFillUps} unitSystem={unitSystem} />

        {/* CO₂ per fill-up chart */}
        <Co2Chart fillUps={filteredFillUps} emissionFactor={emFactor} />

        {/* Price chart */}
        {filteredFillUps.length >= 2 && (
          <PriceChart fillUps={filteredFillUps} unitSystem={unitSystem} />
        )}

        {/* Monthly cost chart — always uses all fill-ups (not filtered) for context */}
        <MonthlyCostChart fillUps={vehicleFillUps} />

        {/* Fill-up frequency patterns */}
        {vehicleFillUps.length >= 2 &&
          (() => {
            const sorted = [...vehicleFillUps].sort(
              (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
            );
            // Avg days between fill-ups
            let totalGap = 0;
            for (let i = 1; i < sorted.length; i++) {
              totalGap +=
                (new Date(sorted[i].date).getTime() -
                  new Date(sorted[i - 1].date).getTime()) /
                (1000 * 60 * 60 * 24);
            }
            const avgDays = totalGap / (sorted.length - 1);

            // Most active day of week
            const dayCounts: Record<number, number> = {};
            for (const f of vehicleFillUps) {
              const d = new Date(f.date).getDay();
              dayCounts[d] = (dayCounts[d] ?? 0) + 1;
            }
            const peakDay = Object.entries(dayCounts).sort(
              ([, a], [, b]) => b - a,
            )[0];
            const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
            const peakDayName = peakDay ? dayNames[Number(peakDay[0])] : "—";

            // Fill-ups per month average
            const firstDate = new Date(sorted[0].date);
            const lastDate = new Date(sorted[sorted.length - 1].date);
            const monthsSpanned =
              (lastDate.getFullYear() - firstDate.getFullYear()) * 12 +
              (lastDate.getMonth() - firstDate.getMonth()) +
              1;
            const fillUpsPerMonth =
              monthsSpanned > 0
                ? vehicleFillUps.length / monthsSpanned
                : vehicleFillUps.length;

            return (
              <View
                style={[
                  styles.patternCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text
                  style={[styles.patternTitle, { color: colors.foreground }]}
                >
                  Fill-up Patterns
                </Text>
                <View style={styles.patternGrid}>
                  <View style={styles.patternItem}>
                    <Feather name="clock" size={16} color={colors.primary} />
                    <Text
                      style={[styles.patternVal, { color: colors.foreground }]}
                    >
                      {avgDays.toFixed(1)}d
                    </Text>
                    <Text
                      style={[
                        styles.patternLbl,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      avg gap
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.patternDivider,
                      { backgroundColor: colors.border },
                    ]}
                  />
                  <View style={styles.patternItem}>
                    <Feather name="calendar" size={16} color={colors.primary} />
                    <Text
                      style={[styles.patternVal, { color: colors.foreground }]}
                    >
                      {peakDayName}
                    </Text>
                    <Text
                      style={[
                        styles.patternLbl,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      busiest day
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.patternDivider,
                      { backgroundColor: colors.border },
                    ]}
                  />
                  <View style={styles.patternItem}>
                    <Feather name="repeat" size={16} color={colors.primary} />
                    <Text
                      style={[styles.patternVal, { color: colors.foreground }]}
                    >
                      {fillUpsPerMonth.toFixed(1)}
                    </Text>
                    <Text
                      style={[
                        styles.patternLbl,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      /month
                    </Text>
                  </View>
                </View>
              </View>
            );
          })()}

        {vehicleFillUps.length === 0 && (
          <View style={styles.empty}>
            <Feather
              name="bar-chart-2"
              size={40}
              color={colors.mutedForeground}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No data yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Log fill-ups to see your fuel statistics
            </Text>
          </View>
        )}

        {period !== "all" &&
          filteredFillUps.length === 0 &&
          vehicleFillUps.length > 0 && (
            <View style={styles.empty}>
              <Feather
                name="calendar"
                size={40}
                color={colors.mutedForeground}
              />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No fill-ups in this period
              </Text>
              <Text
                style={[styles.emptyText, { color: colors.mutedForeground }]}
              >
                Try a wider time range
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
  periodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  periodChip: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  periodChipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  periodCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginLeft: 4,
  },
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
  co2Card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  co2Header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  co2TitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  co2Icon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  co2Leaf: {
    fontSize: 15,
  },
  co2Title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  co2Hint: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  co2Row: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 0,
  },
  co2Stat: {
    flex: 1,
    alignItems: "center",
    gap: 4,
  },
  co2Divider: {
    width: 1,
    marginVertical: 4,
  },
  co2BigVal: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
  },
  co2StatLbl: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  co2Footer: {
    borderTopWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  co2FooterText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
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
  patternCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  patternTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  patternGrid: {
    flexDirection: "row",
    alignItems: "center",
  },
  patternItem: {
    flex: 1,
    alignItems: "center",
    gap: 4,
  },
  patternDivider: {
    width: 1,
    height: 40,
    marginHorizontal: 8,
  },
  patternVal: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  patternLbl: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
});
