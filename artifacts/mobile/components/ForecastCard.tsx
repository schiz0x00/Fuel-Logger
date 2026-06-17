import { Feather } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/useColors";
import { UnitSystem, distanceLabel, volumeLabel } from "@/utils/units";
import {
  ForecastResult,
  formatDate,
  formatDaysUntil,
} from "@/utils/forecast";

interface Props {
  forecast: ForecastResult;
  unitSystem: UnitSystem;
}

export default function ForecastCard({ forecast, unitSystem }: Props) {
  const colors = useColors();
  const distLbl = distanceLabel(unitSystem);
  const volLbl = volumeLabel(unitSystem);

  if (!forecast.hasEnoughData) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.header}>
          <Feather name="trending-up" size={16} color={colors.primary} />
          <Text style={[styles.title, { color: colors.foreground }]}>
            Next Fill-Up Forecast
          </Text>
        </View>
        <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
          Log at least 2 fill-ups to see your forecast.
        </Text>
      </View>
    );
  }

  const urgencyColor =
    forecast.daysUntilNextFillUp !== null && forecast.daysUntilNextFillUp < 2
      ? colors.destructive ?? "#ef4444"
      : forecast.daysUntilNextFillUp !== null && forecast.daysUntilNextFillUp < 5
      ? "#f59e0b"
      : colors.primary;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.header}>
        <Feather name="trending-up" size={16} color={colors.primary} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          Next Fill-Up Forecast
        </Text>
      </View>

      {/* Primary: when + estimated cost */}
      <View style={styles.primaryRow}>
        <View style={styles.primaryBlock}>
          <Text style={[styles.bigLabel, { color: urgencyColor }]}>
            {formatDaysUntil(forecast.daysUntilNextFillUp)}
          </Text>
          {forecast.nextFillUpDate && (
            <Text style={[styles.subLabel, { color: colors.mutedForeground }]}>
              ~{formatDate(forecast.nextFillUpDate)}
            </Text>
          )}
        </View>
        {forecast.estimatedCost !== null && (
          <View style={[styles.costBadge, { backgroundColor: colors.primary + "20" }]}>
            <Text style={[styles.costValue, { color: colors.primary }]}>
              ${forecast.estimatedCost.toFixed(2)}
            </Text>
            <Text style={[styles.costLabel, { color: colors.primary }]}>
              est. cost
            </Text>
          </View>
        )}
      </View>

      {/* Secondary stats row */}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <View style={styles.secondaryRow}>
        {forecast.avgDailyDistance !== null && (
          <View style={styles.stat}>
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              {forecast.avgDailyDistance.toFixed(1)}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              avg {distLbl}/day
            </Text>
          </View>
        )}
        {forecast.avgFillUpIntervalDays !== null && (
          <View style={styles.stat}>
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              {Math.round(forecast.avgFillUpIntervalDays)}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              days/fill-up
            </Text>
          </View>
        )}
        {forecast.estimatedVolume !== null && (
          <View style={styles.stat}>
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              {forecast.estimatedVolume.toFixed(1)}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              avg {volLbl}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
  },
  primaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  primaryBlock: {
    gap: 2,
  },
  bigLabel: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
  },
  subLabel: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  costBadge: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    gap: 2,
  },
  costValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  costLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    opacity: 0.8,
  },
  divider: {
    height: 1,
  },
  secondaryRow: {
    flexDirection: "row",
    justifyContent: "space-around",
  },
  stat: {
    alignItems: "center",
    gap: 3,
  },
  statVal: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  statLbl: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
});
