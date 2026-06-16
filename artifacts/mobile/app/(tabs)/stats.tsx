import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";

function MpgBar({
  mpg,
  maxMpg,
  date,
}: {
  mpg: number;
  maxMpg: number;
  date: string;
}) {
  const colors = useColors();
  const pct = maxMpg > 0 ? mpg / maxMpg : 0;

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
              width: `${Math.round(pct * 100)}%` as `${number}%`,
              backgroundColor: colors.primary,
            },
          ]}
        />
      </View>
      <Text style={[styles.barValue, { color: colors.foreground }]}>
        {mpg.toFixed(1)}
      </Text>
    </View>
  );
}

export default function StatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { fillUps, stats } = useFuel();

  const mpgEntries = [...fillUps]
    .filter((f) => f.mpg !== null)
    .sort((a, b) => a.odometer - b.odometer)
    .slice(-12);

  const maxMpg =
    mpgEntries.length > 0 ? Math.max(...mpgEntries.map((f) => f.mpg!)) : 0;

  const topPad = Platform.OS === "web" ? 67 : insets.top;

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
        {/* Average MPG hero */}
        <View
          style={[styles.heroCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.heroLabel, { color: colors.mutedForeground }]}>
            Average MPG
          </Text>
          <Text style={[styles.heroValue, { color: colors.primary }]}>
            {stats.averageMpg !== null ? stats.averageMpg.toFixed(1) : "—"}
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
              label="Best MPG"
              value={stats.bestMpg !== null ? stats.bestMpg.toFixed(1) : "—"}
              icon="trending-up"
              colors={colors}
            />
            <StatItem
              label="Worst MPG"
              value={stats.worstMpg !== null ? stats.worstMpg.toFixed(1) : "—"}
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
              label="Total Miles"
              value={stats.totalMiles.toLocaleString()}
              icon="map"
              colors={colors}
            />
          </View>
          <View style={styles.gridRow}>
            <StatItem
              label="Total Gallons"
              value={stats.totalGallons.toFixed(1)}
              icon="droplet"
              colors={colors}
            />
            <StatItem
              label="Cost / Mile"
              value={
                stats.costPerMile !== null
                  ? `$${stats.costPerMile.toFixed(3)}`
                  : "—"
              }
              icon="navigation"
              colors={colors}
            />
          </View>
        </View>

        {/* MPG Trend */}
        {mpgEntries.length >= 2 && (
          <View
            style={[
              styles.trendCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.trendTitle, { color: colors.foreground }]}>
              MPG Trend
            </Text>
            <View style={styles.bars}>
              {mpgEntries.map((f) => (
                <MpgBar
                  key={f.id}
                  mpg={f.mpg!}
                  maxMpg={maxMpg}
                  date={f.date}
                />
              ))}
            </View>
          </View>
        )}

        {stats.fillUpCount === 0 && (
          <View style={styles.empty}>
            <Feather name="bar-chart-2" size={40} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No data yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Log fill-ups to see your fuel statistics
            </Text>
          </View>
        )}
      </ScrollView>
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

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, gap: 16 },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 28,
    alignItems: "center",
    gap: 6,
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
  heroHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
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
  trendTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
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
