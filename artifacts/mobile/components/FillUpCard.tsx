import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  UnitSystem,
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  toMpg,
  volumeLabel,
} from "@/utils/units";
import { fillUpCo2Kg, formatCo2 } from "@/utils/co2";

const L_PER_GAL = 3.78541;

interface Props {
  fillUp: FillUp;
  onDelete: (id: string) => void;
  /** kg CO₂ per litre for the vehicle's fuel type */
  emissionFactor?: number;
  /** Vehicle's average efficiency in MPG — used to colour the badge */
  avgEfficiencyMpg?: number;
  /** Vehicle's average price per unit in the display unit system */
  avgPricePerUnit?: number;
  /** Current display unit system — for price normalisation */
  displayUnitSystem?: UnitSystem;
}

function formatDate(iso: string) {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "—";
  return t.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function FillUpCard({
  fillUp,
  onDelete,
  emissionFactor,
  avgEfficiencyMpg,
  avgPricePerUnit,
  displayUnitSystem,
}: Props) {
  const colors = useColors();
  const u = fillUp.unitSystem;

  function handleLongPress() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert("Delete Fill-Up", "Remove this fill-up entry?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => onDelete(fillUp.id),
      },
    ]);
  }

  // Efficiency delta vs vehicle average
  const fillUpMpg =
    fillUp.efficiency !== null ? toMpg(fillUp.efficiency, u) : null;
  const effDelta =
    fillUpMpg !== null && avgEfficiencyMpg && avgEfficiencyMpg > 0
      ? (fillUpMpg - avgEfficiencyMpg) / avgEfficiencyMpg
      : null;

  let effBadgeBg = colors.accent;
  let effBadgeText = colors.accentForeground;
  let effPrefix = "";
  if (effDelta !== null) {
    if (effDelta > 0.05) {
      effBadgeBg = "#16A34A22";
      effBadgeText = "#16A34A";
      effPrefix = "▲ ";
    } else if (effDelta < -0.05) {
      effBadgeBg = "#DC262622";
      effBadgeText = "#DC2626";
      effPrefix = "▼ ";
    }
  }

  // Price delta vs vehicle average
  const priceNormalized =
    displayUnitSystem === undefined || fillUp.unitSystem === displayUnitSystem
      ? fillUp.pricePerUnit
      : fillUp.unitSystem === "imperial"
        ? fillUp.pricePerUnit / L_PER_GAL
        : fillUp.pricePerUnit * L_PER_GAL;

  const priceDelta =
    avgPricePerUnit && avgPricePerUnit > 0
      ? (priceNormalized - avgPricePerUnit) / avgPricePerUnit
      : null;

  const priceIndicator =
    priceDelta !== null
      ? priceDelta > 0.05
        ? { arrow: "▲", color: "#DC2626" }
        : priceDelta < -0.05
          ? { arrow: "▼", color: "#16A34A" }
          : null
      : null;

  return (
    <Pressable
      onLongPress={handleLongPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.dateRow}>
          <Feather name="droplet" size={14} color={colors.primary} />
          <View>
            <Text style={[styles.date, { color: colors.mutedForeground }]}>
              {formatDate(fillUp.date)}
            </Text>
            {fillUp.station ? (
              <Text style={[styles.station, { color: colors.mutedForeground }]}>
                {fillUp.station}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.badgeGroup}>
          {fillUp.isPartial && (
            <View style={[styles.badge, { backgroundColor: colors.muted }]}>
              <Text
                style={[styles.badgeText, { color: colors.mutedForeground }]}
              >
                Partial
              </Text>
            </View>
          )}
          {fillUp.fuelGrade && (
            <View style={[styles.badge, { backgroundColor: colors.accent }]}>
              <Text
                style={[styles.badgeText, { color: colors.accentForeground }]}
              >
                {fillUp.fuelGrade.charAt(0).toUpperCase() +
                  fillUp.fuelGrade.slice(1)}
              </Text>
            </View>
          )}
          {fillUp.efficiency !== null && (
            <View style={[styles.badge, { backgroundColor: effBadgeBg }]}>
              <Text style={[styles.badgeText, { color: effBadgeText }]}>
                {effPrefix}
                {fillUp.efficiency.toFixed(1)} {efficiencyLabel(u)}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>
            {fillUp.odometer.toLocaleString()}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            {distanceLabel(u)}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>
            {fillUp.volume.toFixed(2)}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            {volumeLabel(u)}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <View style={styles.priceRow}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              ${fillUp.pricePerUnit.toFixed(2)}
            </Text>
            {priceIndicator && (
              <Text
                style={[styles.priceArrow, { color: priceIndicator.color }]}
              >
                {priceIndicator.arrow}
              </Text>
            )}
          </View>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            {priceLabel(u)}
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.primary }]}>
            ${fillUp.totalCost.toFixed(2)}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            total
          </Text>
        </View>
      </View>

      {(fillUp.notes ?? "").length > 0 && (
        <Text
          numberOfLines={1}
          style={[styles.notes, { color: colors.mutedForeground }]}
        >
          {fillUp.notes}
        </Text>
      )}

      <View style={styles.co2Row}>
        <Text style={[styles.co2Text, { color: colors.mutedForeground }]}>
          🌿 {formatCo2(fillUpCo2Kg(fillUp, emissionFactor))} CO₂
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    marginBottom: 10,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  date: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  station: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  badgeGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
    flexWrap: "wrap",
    justifyContent: "flex-end",
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  stat: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  priceArrow: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  statValue: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  statLabel: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  divider: {
    width: 1,
    height: 28,
    marginHorizontal: 4,
  },
  notes: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
  },
  co2Row: {
    flexDirection: "row",
    alignItems: "center",
  },
  co2Text: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
});
