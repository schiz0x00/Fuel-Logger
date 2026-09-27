import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { FillUp } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";

interface Props {
  monthlyBudget: number;
  vehicleFillUps: FillUp[];
}

export default function BudgetCard({ monthlyBudget, vehicleFillUps }: Props) {
  const colors = useColors();
  const router = useRouter();

  const now = new Date();
  const thisMonthFillUps = vehicleFillUps.filter((f) => {
    const d = new Date(f.date);
    return (
      d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    );
  });
  const spent = thisMonthFillUps.reduce(
    (s, f) => (Number.isFinite(f.totalCost) ? s + f.totalCost : s),
    0,
  );
  const budget = Number.isFinite(monthlyBudget) ? monthlyBudget : null;
  const remaining = budget !== null ? budget - spent : null;
  const pct = budget !== null && budget > 0 ? Math.min(spent / budget, 1) : 0;

  const overAmount = budget !== null && spent > budget ? spent - budget : null;
  const isOver = overAmount !== null;
  const isClose = remaining !== null && !isOver && pct >= 0.8;

  const barColor = isOver
    ? colors.destructive
    : isClose
      ? "#F59E0B"
      : "#22C55E";

  const monthName = now.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Feather name="dollar-sign" size={15} color={colors.primary} />
          <Text style={[styles.title, { color: colors.foreground }]}>
            Monthly Budget
          </Text>
        </View>
        <Pressable onPress={() => router.push("/(tabs)/settings")} hitSlop={8}>
          <Feather name="settings" size={14} color={colors.mutedForeground} />
        </Pressable>
      </View>

      <Text style={[styles.month, { color: colors.mutedForeground }]}>
        {monthName}
      </Text>

      {/* Progress bar */}
      <View style={[styles.track, { backgroundColor: colors.muted }]}>
        <View
          style={[
            styles.fill,
            { width: `${pct * 100}%` as any, backgroundColor: barColor },
          ]}
        />
      </View>

      {/* Numbers row */}
      <View style={styles.row}>
        <View style={styles.col}>
          <Text style={[styles.amount, { color: colors.foreground }]}>
            ${spent.toFixed(2)}
          </Text>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>
            spent
          </Text>
        </View>
        <View style={styles.separator} />
        <View style={styles.col}>
          <Text style={[styles.amount, { color: colors.foreground }]}>
            ${budget !== null ? budget.toFixed(2) : "—"}
          </Text>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>
            budget
          </Text>
        </View>
        <View style={styles.separator} />
        <View style={styles.col}>
          <Text style={[styles.amount, { color: barColor }]}>
            {isOver ? "−" : "+"}$
            {remaining !== null ? Math.abs(remaining).toFixed(2) : "—"}
          </Text>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>
            {isOver ? "over" : "remaining"}
          </Text>
        </View>
      </View>

      {/* Status banner */}
      {(isOver || isClose) && (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: isOver ? colors.destructive + "20" : "#F59E0B20",
              borderColor: isOver ? colors.destructive + "40" : "#F59E0B40",
            },
          ]}
        >
          <Feather
            name={isOver ? "alert-circle" : "alert-triangle"}
            size={13}
            color={isOver ? colors.destructive : "#F59E0B"}
          />
          <Text
            style={[
              styles.bannerText,
              { color: isOver ? colors.destructive : "#F59E0B" },
            ]}
          >
            {overAmount !== null
              ? `$${Math.abs(overAmount).toFixed(2)} over budget this month`
              : `${Math.round((1 - pct) * 100)}% remaining — approaching limit`}
          </Text>
        </View>
      )}

      {/* Empty month note */}
      {thisMonthFillUps.length === 0 && (
        <Text style={[styles.noData, { color: colors.mutedForeground }]}>
          No fill-ups logged this month yet.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  month: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: -4 },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  fill: {
    height: 8,
    borderRadius: 4,
    minWidth: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
  },
  col: { flex: 1, alignItems: "center", gap: 2 },
  separator: {
    width: 1,
    height: 32,
    backgroundColor: "#00000015",
  },
  amount: { fontSize: 15, fontFamily: "Inter_700Bold" },
  label: { fontSize: 11, fontFamily: "Inter_400Regular" },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  bannerText: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1 },
  noData: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
});
