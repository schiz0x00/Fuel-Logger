import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  volumeLabel,
} from "@/utils/units";
import { fillUpCo2Kg, formatCo2 } from "@/utils/co2";

interface Props {
  fillUp: FillUp;
  onDelete: (id: string) => void;
  /** kg CO₂ per litre for the vehicle that made this fill-up */
  emissionFactor?: number;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function FillUpCard({ fillUp, onDelete, emissionFactor }: Props) {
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
          <Text style={[styles.date, { color: colors.mutedForeground }]}>
            {formatDate(fillUp.date)}
          </Text>
        </View>
        {fillUp.efficiency !== null && (
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.badgeText, { color: colors.accentForeground }]}>
              {fillUp.efficiency.toFixed(1)} {efficiencyLabel(u)}
            </Text>
          </View>
        )}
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
          <Text style={[styles.statValue, { color: colors.foreground }]}>
            ${fillUp.pricePerUnit.toFixed(2)}
          </Text>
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

      {fillUp.notes.length > 0 && (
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
