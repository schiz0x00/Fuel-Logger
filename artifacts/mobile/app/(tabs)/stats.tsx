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
  volumeLabel,
} from "@/utils/units";
import Co2Chart from "@/components/Co2Chart";
import EfficiencyChart from "@/components/EfficiencyChart";
import PriceChart from "@/components/PriceChart";
import { totalCo2Kg, formatCo2, co2ToTrees, co2ToEquivKm, getEmissionFactor } from "@/utils/co2";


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

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const higher = isHigherBetter(unitSystem);
  const emFactor = getEmissionFactor(activeVehicle?.fuelType);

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

        {/* CO₂ emissions summary */}
        {vehicleFillUps.length > 0 && (() => {
          const totalKg = totalCo2Kg(vehicleFillUps, emFactor);
          const avgKg = totalKg / vehicleFillUps.length;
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
                  <View style={[styles.co2Icon, { backgroundColor: "#16A34A22" }]}>
                    <Text style={styles.co2Leaf}>🌿</Text>
                  </View>
                  <Text style={[styles.co2Title, { color: colors.foreground }]}>
                    CO₂ Emissions
                  </Text>
                </View>
                <Text style={[styles.co2Hint, { color: colors.mutedForeground }]}>
                  {(() => {
                    const opt = activeVehicle ? { gasoline: "gasoline", diesel: "diesel", e85: "E85", hybrid: "hybrid" }[activeVehicle.fuelType] : "gasoline";
                    return `${opt} estimate`;
                  })()}
                </Text>
              </View>

              <View style={styles.co2Row}>
                <View style={styles.co2Stat}>
                  <Text style={[styles.co2BigVal, { color: "#16A34A" }]}>
                    {formatCo2(totalKg)}
                  </Text>
                  <Text style={[styles.co2StatLbl, { color: colors.mutedForeground }]}>
                    total emitted
                  </Text>
                </View>
                <View style={[styles.co2Divider, { backgroundColor: colors.border }]} />
                <View style={styles.co2Stat}>
                  <Text style={[styles.co2BigVal, { color: colors.foreground }]}>
                    {formatCo2(avgKg)}
                  </Text>
                  <Text style={[styles.co2StatLbl, { color: colors.mutedForeground }]}>
                    per fill-up
                  </Text>
                </View>
              </View>

              <View style={[styles.co2Footer, { borderTopColor: colors.border }]}>
                <Text style={[styles.co2FooterText, { color: colors.mutedForeground }]}>
                  ≈ {trees.toLocaleString()} trees/yr to offset · {equivKm.toLocaleString()} km in avg car
                </Text>
              </View>
            </View>
          );
        })()}

        {/* Efficiency trend chart */}
        <EfficiencyChart fillUps={vehicleFillUps} unitSystem={unitSystem} />

        {/* CO₂ per fill-up chart */}
        <Co2Chart fillUps={vehicleFillUps} emissionFactor={emFactor} />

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
});
