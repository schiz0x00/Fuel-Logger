import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React from "react";
import {
  Alert,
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
  distanceLabel,
  efficiencyLabel,
  volumeLabel,
} from "@/utils/units";
import {
  computeTripStats,
  formatTripDateRange,
} from "@/utils/tripStats";

export default function TripsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { trips, activeVehicleId, activeVehicle, endTrip, deleteTrip, unitSystem } =
    useSettings();
  const { fillUpsForTrip } = useFuel();

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 + 84 : insets.bottom + 84;

  const vehicleTrips = [...trips]
    .filter((t) => t.vehicleId === activeVehicleId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const activeTrips = vehicleTrips.filter((t) => !t.endedAt);
  const finishedTrips = vehicleTrips.filter((t) => !!t.endedAt);

  const distLabel = distanceLabel(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);

  function handleDelete(id: string, name: string) {
    Alert.alert(`Delete "${name}"?`, "This removes the trip record. Fill-ups are kept.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          deleteTrip(id);
        },
      },
    ]);
  }

  function handleEnd(id: string, name: string) {
    Alert.alert(`End "${name}"?`, "This marks the trip as complete.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "End Trip",
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          endTrip(id);
        },
      },
    ]);
  }

  function TripCard({
    tripId,
    name,
    createdAt,
    endedAt,
  }: {
    tripId: string;
    name: string;
    createdAt: string;
    endedAt?: string;
  }) {
    const fillUps = fillUpsForTrip(tripId);
    const stats = computeTripStats(fillUps, unitSystem);
    const isActive = !endedAt;

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: isActive ? colors.primary : colors.border,
            borderWidth: isActive ? 1.5 : 1,
          },
        ]}
      >
        {/* Header */}
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleRow}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isActive ? colors.primary : colors.mutedForeground },
              ]}
            />
            <Text style={[styles.cardTitle, { color: colors.foreground }]} numberOfLines={1}>
              {name}
            </Text>
            {isActive && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>
                  In Progress
                </Text>
              </View>
            )}
          </View>
          <Text style={[styles.cardDate, { color: colors.mutedForeground }]}>
            {stats.startDate
              ? formatTripDateRange(stats.startDate, stats.endDate)
              : new Date(createdAt).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
          </Text>
        </View>

        {/* Stats grid */}
        {fillUps.length === 0 ? (
          <Text style={[styles.noFillUps, { color: colors.mutedForeground }]}>
            No fill-ups assigned yet — select this trip when logging fuel.
          </Text>
        ) : (
          <View style={styles.statsGrid}>
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: colors.foreground }]}>
                {fillUps.length}
              </Text>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                fill-ups
              </Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: colors.foreground }]}>
                {stats.totalDistance >= 1
                  ? Math.round(stats.totalDistance).toLocaleString()
                  : "—"}
              </Text>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                {distLabel}
              </Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: colors.foreground }]}>
                ${stats.totalCost.toFixed(2)}
              </Text>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                total cost
              </Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
            <View style={styles.statItem}>
              <Text style={[styles.statValue, { color: colors.foreground }]}>
                {stats.avgEfficiency !== null ? stats.avgEfficiency : "—"}
              </Text>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                {effLabel}
              </Text>
            </View>
          </View>
        )}

        {/* Actions */}
        <View style={[styles.cardActions, { borderTopColor: colors.border }]}>
          {isActive && (
            <Pressable
              onPress={() => handleEnd(tripId, name)}
              style={({ pressed }) => [
                styles.actionBtn,
                { backgroundColor: colors.muted, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Feather name="check-square" size={14} color={colors.foreground} />
              <Text style={[styles.actionText, { color: colors.foreground }]}>
                End Trip
              </Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => handleDelete(tripId, name)}
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: colors.muted, opacity: pressed ? 0.7 : 1, marginLeft: "auto" },
            ]}
          >
            <Feather name="trash-2" size={14} color={colors.destructive} />
            <Text style={[styles.actionText, { color: colors.destructive }]}>Delete</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: topPad + 16, paddingBottom: bottomPad + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Page title */}
        <View style={styles.pageHeader}>
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>Trips</Text>
          {activeVehicle && (
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push("/trip");
              }}
              style={({ pressed }) => [
                styles.newTripBtn,
                { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Feather name="plus" size={15} color={colors.primaryForeground} />
              <Text style={[styles.newTripText, { color: colors.primaryForeground }]}>
                New Trip
              </Text>
            </Pressable>
          )}
        </View>

        {!activeVehicle ? (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="map" size={40} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No vehicle selected
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Add a vehicle in Settings to start tracking trips.
            </Text>
          </View>
        ) : vehicleTrips.length === 0 ? (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="map" size={40} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No trips yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Start a trip, then assign fill-ups to it when you log fuel.
            </Text>
            <Pressable
              onPress={() => router.push("/trip")}
              style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
            >
              <Feather name="play" size={15} color={colors.primaryForeground} />
              <Text style={[styles.emptyBtnText, { color: colors.primaryForeground }]}>
                Start a Trip
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            {activeTrips.length > 0 && (
              <>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  IN PROGRESS
                </Text>
                {activeTrips.map((t) => (
                  <TripCard
                    key={t.id}
                    tripId={t.id}
                    name={t.name}
                    createdAt={t.createdAt}
                    endedAt={t.endedAt}
                  />
                ))}
              </>
            )}
            {finishedTrips.length > 0 && (
              <>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  COMPLETED
                </Text>
                {finishedTrips.map((t) => (
                  <TripCard
                    key={t.id}
                    tripId={t.id}
                    name={t.name}
                    createdAt={t.createdAt}
                    endedAt={t.endedAt}
                  />
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* FAB */}
      {activeVehicle && vehicleTrips.length > 0 && (
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/trip");
          }}
          style={({ pressed }) => [
            styles.fab,
            { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1, bottom: bottomPad },
          ]}
        >
          <Feather name="plus" size={24} color={colors.primaryForeground} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  pageHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  pageTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  newTripBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  newTripText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    marginTop: 4,
  },
  card: {
    borderRadius: 16,
    overflow: "hidden",
  },
  cardHeader: { padding: 16, gap: 4 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  cardTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", flex: 1 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  badgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  cardDate: { fontSize: 12, fontFamily: "Inter_400Regular", marginLeft: 16 },
  noFillUps: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingHorizontal: 16,
    paddingBottom: 14,
    lineHeight: 18,
  },
  statsGrid: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 0,
  },
  statItem: { flex: 1, alignItems: "center", gap: 2 },
  statDivider: { width: 1, marginVertical: 4 },
  statValue: { fontSize: 15, fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
  cardActions: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    padding: 10,
    gap: 8,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  actionText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  empty: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 4,
  },
  emptyBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  fab: {
    position: "absolute",
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
    boxShadow: "0px 2px 8px rgba(0,0,0,0.2)",
  },
});
