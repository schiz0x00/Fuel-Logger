import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useMemo } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import BudgetCard from "@/components/BudgetCard";
import FillUpCard from "@/components/FillUpCard";
import ForecastCard from "@/components/ForecastCard";
import LifetimeSummaryCard from "@/components/LifetimeSummaryCard";
import MaintenanceDueCard from "@/components/MaintenanceDueCard";
import { useSettings } from "@/context/SettingsContext";
import { useFuel } from "@/context/FuelContext";
import { useColors } from "@/hooks/useColors";
import {
  convertDistance,
  convertVolume,
  distanceLabel,
  efficiencyLabel,
  priceLabel,
  toMpg,
} from "@/utils/units";
import { computeForecast } from "@/utils/forecast";

export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { vehicleFillUps, stats, deleteFillUp } = useFuel();
  const {
    activeVehicle,
    vehicles,
    unitSystem,
    activeVehicleId,
    maintenanceReminders,
    markMaintenanceDone,
    deleteMaintenanceReminder,
    monthlyBudget,
  } = useSettings();

  const avgEfficiencyMpg =
    stats.averageEfficiency !== null
      ? toMpg(stats.averageEfficiency, unitSystem)
      : undefined;

  // Efficiency grade (A–F) — last fill-up vs personal average
  const lastMpg =
    stats.lastEfficiency !== null
      ? toMpg(stats.lastEfficiency, unitSystem)
      : null;
  const gradeDelta =
    lastMpg !== null && avgEfficiencyMpg && avgEfficiencyMpg > 0
      ? lastMpg / avgEfficiencyMpg - 1
      : null;
  const grade =
    gradeDelta === null
      ? null
      : gradeDelta > 0.1
        ? "A"
        : gradeDelta > 0.02
          ? "B"
          : gradeDelta > -0.05
            ? "C"
            : gradeDelta > -0.1
              ? "D"
              : "F";
  const gradeColor =
    grade === "A"
      ? "#16A34A"
      : grade === "B"
        ? "#65A30D"
        : grade === "C"
          ? "#D97706"
          : grade === "D"
            ? "#EA580C"
            : grade === "F"
              ? "#DC2626"
              : null;

  // Annual cost projection (needs ≥3 fill-ups spanning ≥1 month)
  const projectedAnnual = useMemo(() => {
    if (vehicleFillUps.length < 3) return null;
    const sorted = [...vehicleFillUps].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const first = new Date(sorted[0].date);
    const last = new Date(sorted[sorted.length - 1].date);
    const monthsSpanned =
      (last.getFullYear() - first.getFullYear()) * 12 +
      (last.getMonth() - first.getMonth()) +
      1;
    if (monthsSpanned < 1) return null;
    return (stats.totalSpent / monthsSpanned) * 12;
  }, [vehicleFillUps, stats.totalSpent]);

  const lastFillUpDate =
    vehicleFillUps.length > 0
      ? vehicleFillUps.reduce((latest, f) =>
          new Date(f.date) > new Date(latest.date) ? f : latest,
        ).date
      : null;
  const daysSinceLastFillUp =
    lastFillUpDate !== null
      ? Math.floor(
          (Date.now() - new Date(lastFillUpDate).getTime()) /
            (1000 * 60 * 60 * 24),
        )
      : null;

  const recent = [...vehicleFillUps]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 3);

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 + 84 : insets.bottom + 84;

  function handleAdd() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!activeVehicle) {
      router.push("/(tabs)/settings");
      return;
    }
    router.push("/log");
  }

  const effLabel = efficiencyLabel(unitSystem);
  const distLabel = distanceLabel(unitSystem);
  const prLabel = priceLabel(unitSystem);

  const forecast = computeForecast(vehicleFillUps, unitSystem);

  const vehicleReminders = maintenanceReminders.filter(
    (r) => r.vehicleId === activeVehicleId,
  );

  const latestFillUp =
    vehicleFillUps.length > 0
      ? vehicleFillUps.reduce((best, f) =>
          convertDistance(f.odometer, f.unitSystem, unitSystem) >
          convertDistance(best.odometer, best.unitSystem, unitSystem)
            ? f
            : best,
        )
      : null;
  const currentOdometer = latestFillUp
    ? convertDistance(
        latestFillUp.odometer,
        latestFillUp.unitSystem,
        unitSystem,
      )
    : null;
  const currentOdoUnit = unitSystem;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: topPad + 16, paddingBottom: bottomPad + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Vehicle bar */}
        <Pressable
          onPress={() => router.push("/(tabs)/settings")}
          style={({ pressed }) => [
            styles.vehicleBar,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Feather name="truck" size={14} color={colors.primary} />
          <Text
            style={[styles.vehicleName, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {activeVehicle
              ? `${activeVehicle.year} ${activeVehicle.make} ${activeVehicle.model}`
              : vehicles.length === 0
                ? "Add a vehicle to get started"
                : "Select a vehicle in Settings"}
          </Text>
          <Feather
            name="chevron-right"
            size={14}
            color={colors.mutedForeground}
          />
        </Pressable>

        {/* Hero efficiency */}
        <View style={[styles.heroCard, { backgroundColor: colors.primary }]}>
          <Text
            style={[
              styles.heroLabel,
              { color: colors.primaryForeground, opacity: 0.75 },
            ]}
          >
            {unitSystem === "imperial" ? "Current MPG" : "Current Consumption"}
          </Text>
          <Text style={[styles.heroValue, { color: colors.primaryForeground }]}>
            {stats.lastEfficiency !== null
              ? stats.lastEfficiency.toFixed(1)
              : "—"}
          </Text>
          <Text
            style={[
              styles.heroUnit,
              { color: colors.primaryForeground, opacity: 0.75 },
            ]}
          >
            {effLabel}
          </Text>
          {grade !== null && gradeColor !== null && (
            <View
              style={[
                styles.gradeBadge,
                { backgroundColor: gradeColor + "40" },
              ]}
            >
              <Text style={[styles.gradeText, { color: gradeColor }]}>
                Grade {grade}
              </Text>
            </View>
          )}
          {stats.averageEfficiency !== null && (
            <Text
              style={[
                styles.heroSub,
                { color: colors.primaryForeground, opacity: 0.6 },
              ]}
            >
              avg {stats.averageEfficiency.toFixed(1)} {effLabel}
            </Text>
          )}
          {stats.lastEfficiency === null && (
            <Text
              style={[
                styles.heroSub,
                { color: colors.primaryForeground, opacity: 0.6 },
              ]}
            >
              {activeVehicle ? "Log your first fill-up" : "No vehicle selected"}
            </Text>
          )}
          {daysSinceLastFillUp !== null && (
            <Text
              style={[
                styles.heroSub,
                { color: colors.primaryForeground, opacity: 0.5, marginTop: 2 },
              ]}
            >
              {daysSinceLastFillUp === 0
                ? "Last fill-up: today"
                : daysSinceLastFillUp === 1
                  ? "Last fill-up: yesterday"
                  : `Last fill-up: ${daysSinceLastFillUp}d ago`}
            </Text>
          )}
        </View>

        {/* Quick stats */}
        <View style={styles.statsRow}>
          <View
            style={[
              styles.statBox,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              ${stats.totalSpent.toFixed(0)}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              spent
            </Text>
          </View>
          <View
            style={[
              styles.statBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              {stats.fillUpCount}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              fill-ups
            </Text>
          </View>
          <View
            style={[
              styles.statBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.statVal, { color: colors.foreground }]}>
              {stats.avgPricePerUnit !== null
                ? `$${stats.avgPricePerUnit.toFixed(2)}`
                : "—"}
            </Text>
            <Text style={[styles.statLbl, { color: colors.mutedForeground }]}>
              avg{prLabel}
            </Text>
          </View>
        </View>

        {/* Annual projection */}
        {projectedAnnual !== null && (
          <View
            style={[
              styles.projectionCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.projectionLeft}>
              <Feather name="calendar" size={15} color={colors.primary} />
              <Text
                style={[
                  styles.projectionLabel,
                  { color: colors.mutedForeground },
                ]}
              >
                Projected annual spend
              </Text>
            </View>
            <Text
              style={[styles.projectionValue, { color: colors.foreground }]}
            >
              $
              {projectedAnnual.toLocaleString(undefined, {
                maximumFractionDigits: 0,
              })}
            </Text>
          </View>
        )}

        {/* Range estimator */}
        {activeVehicle?.tankSize &&
          stats.averageEfficiency !== null &&
          (() => {
            const ts = activeVehicle.tankSize!;
            const tsu = activeVehicle.tankSizeUnit ?? "imperial";
            const tankInDisplay = convertVolume(ts, tsu, unitSystem);
            const range =
              unitSystem === "imperial"
                ? tankInDisplay * stats.averageEfficiency
                : (tankInDisplay / stats.averageEfficiency) * 100;
            return (
              <View
                style={[
                  styles.projectionCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.projectionLeft}>
                  <Feather
                    name="battery-charging"
                    size={15}
                    color={colors.primary}
                  />
                  <Text
                    style={[
                      styles.projectionLabel,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    Est. full-tank range
                  </Text>
                </View>
                <Text
                  style={[styles.projectionValue, { color: colors.foreground }]}
                >
                  {range.toLocaleString(undefined, {
                    maximumFractionDigits: 0,
                  })}{" "}
                  {distLabel}
                </Text>
              </View>
            );
          })()}

        {/* Lifetime summary */}
        {activeVehicle && vehicleFillUps.length >= 2 && (
          <LifetimeSummaryCard
            fillUps={vehicleFillUps}
            stats={stats}
            unitSystem={unitSystem}
          />
        )}

        {/* Budget */}
        {activeVehicle && monthlyBudget !== null && monthlyBudget > 0 && (
          <BudgetCard
            monthlyBudget={monthlyBudget}
            vehicleFillUps={vehicleFillUps}
          />
        )}

        {/* Forecast */}
        {activeVehicle && (
          <ForecastCard forecast={forecast} unitSystem={unitSystem} />
        )}

        {/* Maintenance */}
        {activeVehicle && (
          <MaintenanceDueCard
            reminders={vehicleReminders}
            currentOdometer={currentOdometer}
            currentOdoUnitSystem={currentOdoUnit}
            unitSystem={unitSystem}
            onMarkDone={(id, odo) => markMaintenanceDone(id, odo)}
            onDelete={(id) => deleteMaintenanceReminder(id)}
          />
        )}

        {/* Recent fill-ups */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            Recent Fill-Ups
          </Text>
          {recent.length === 0 ? (
            <View
              style={[
                styles.empty,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Feather
                name="droplet"
                size={32}
                color={colors.mutedForeground}
              />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {activeVehicle ? "No fill-ups yet" : "No vehicle selected"}
              </Text>
              <Text
                style={[styles.emptyText, { color: colors.mutedForeground }]}
              >
                {activeVehicle
                  ? "Tap + to log your first fill-up"
                  : "Go to Settings to add a vehicle"}
              </Text>
            </View>
          ) : (
            recent.map((f) => (
              <FillUpCard
                key={f.id}
                fillUp={f}
                onDelete={deleteFillUp}
                avgEfficiencyMpg={avgEfficiencyMpg}
                avgPricePerUnit={stats.avgPricePerUnit ?? undefined}
                displayUnitSystem={unitSystem}
              />
            ))
          )}
        </View>
      </ScrollView>

      <Pressable
        onPress={handleAdd}
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: colors.primary,
            bottom:
              Platform.OS === "web" ? 34 + 84 + 16 : insets.bottom + 84 + 16,
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.95 : 1 }],
          },
        ]}
      >
        <Feather name="plus" size={26} color={colors.primaryForeground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, gap: 14 },
  vehicleBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  vehicleName: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  heroCard: {
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
    gap: 2,
  },
  heroLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 4,
  },
  heroValue: {
    fontSize: 52,
    fontFamily: "Inter_700Bold",
    lineHeight: 60,
  },
  heroUnit: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  heroSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 4,
  },
  statsRow: {
    flexDirection: "row",
    gap: 10,
  },
  statBox: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    alignItems: "center",
    gap: 4,
  },
  statVal: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  statLbl: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  section: { gap: 10 },
  sectionTitle: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  gradeBadge: {
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 6,
  },
  gradeText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  projectionCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  projectionLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  projectionLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  projectionValue: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  fab: {
    position: "absolute",
    right: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
});
