import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";

interface Props {
  fillUp: FillUp;
  onDelete: (id: string) => void;
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatCurrency(n: number) {
  return `$${n.toFixed(2)}`;
}

export default function FillUpCard({ fillUp, onDelete }: Props) {
  const colors = useColors();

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
        {fillUp.mpg !== null && (
          <View style={[styles.mpgBadge, { backgroundColor: colors.accent }]}>
            <Text style={[styles.mpgText, { color: colors.accentForeground }]}>
              {fillUp.mpg.toFixed(1)} mpg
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
            mi
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>
            {fillUp.gallons.toFixed(2)}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            gal
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>
            {formatCurrency(fillUp.pricePerGallon)}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            /gal
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.primary }]}>
            {formatCurrency(fillUp.totalCost)}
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
  mpgBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  mpgText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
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
});
