import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, StyleSheet, View } from "react-native";

import { Button, Card, EmptyState, Icon, SectionHeader, Touchable, Txt } from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import type { Trip } from "@/types";
import {
  convertDistance,
  distanceLabel,
  efficiencyLabel,
  type UnitSystem,
} from "@/utils/units";
import {
  getStorageStatus,
  type StorageStatus,
  subscribeToStorageStatus,
} from "@/utils/storage";
import {
  computeTripStats,
  formatTripDateRange,
  type TripStats,
} from "@/utils/tripStats";

/**
 * A trip is a named run of fill-ups. Its figures come from the same economy
 * mathematics as the vehicle-level numbers, restricted to the fill-ups that
 * carry the trip's id — so a trip can never disagree with the history it is
 * part of, even after a record is edited or backdated.
 */

/** Clearance so the FAB never sits on top of the last card. */
const FAB_CLEARANCE = 96;

type TripView = {
  trip: Trip;
  stats: TripStats;
  /** The span the user declared for the trip, when both ends are recorded. */
  odometerFrom: number | null;
  odometerTo: number | null;
  distance: number | null;
  cost: number | null;
  fuelCost: number | null;
};

type ListItem =
  | { kind: "header"; key: string; title: string }
  | { kind: "trip"; key: string; view: TripView };

function Decorative({ children }: { children: React.ReactNode }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

function useIconName(): (sf: string, feather: string) => string {
  const theme = useTheme();
  return (sf, feather) => (theme.isIOS ? sf : feather);
}

function formatDistanceValue(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

/**
 * Four numbers read as one sentence, so VoiceOver announces them together
 * instead of making the user swipe through four fragments.
 */
function TripFigures({ view, unitSystem }: { view: TripView; unitSystem: UnitSystem }) {
  const theme = useTheme();
  const { format: formatMoney } = useMoney();
  const distLabel = distanceLabel(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);

  const distance = view.distance === null ? "—" : formatDistanceValue(view.distance);
  // The formatter renders an em dash for a null cost, which is the same answer
  // the guard used to give, and it carries the user's currency into the spoken
  // label below — the sentence and the figure cannot disagree.
  const cost = formatMoney(view.cost);
  const efficiency =
    view.stats.avgEfficiency === null ? "—" : view.stats.avgEfficiency.toFixed(1);
  const count = view.stats.fillUpCount;

  return (
    <View
      style={styles.figureRow}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${count} ${count === 1 ? "fill-up" : "fill-ups"}, ${distance} ${distLabel}, ${cost} total, ${efficiency} ${effLabel}`}
    >
      <View style={styles.figure} accessible={false}>
        <Txt variant="title3" color="text">
          {count}
        </Txt>
        <Txt variant="caption" color="textTertiary">
          {count === 1 ? "fill-up" : "fill-ups"}
        </Txt>
      </View>
      <View style={[styles.figureDivider, { backgroundColor: theme.colors.separator }]} />
      <View style={styles.figure} accessible={false}>
        <Txt variant="title3" color="text">
          {distance}
        </Txt>
        <Txt variant="caption" color="textTertiary">
          {distLabel}
        </Txt>
      </View>
      <View style={[styles.figureDivider, { backgroundColor: theme.colors.separator }]} />
      <View style={styles.figure} accessible={false}>
        <Txt variant="title3" color="text">
          {cost}
        </Txt>
        <Txt variant="caption" color="textTertiary">
          spent
        </Txt>
      </View>
      <View style={[styles.figureDivider, { backgroundColor: theme.colors.separator }]} />
      <View style={styles.figure} accessible={false}>
        <Txt variant="title3" color="text">
          {efficiency}
        </Txt>
        <Txt variant="caption" color="textTertiary">
          {effLabel}
        </Txt>
      </View>
    </View>
  );
}

/**
 * Hoisted out of the screen and memoised: when it was defined inside the
 * screen component, React saw a new component identity on every render and
 * remounted every card whenever a single fill-up anywhere in the app changed.
 */
const TripCard = React.memo(function TripCard({
  view,
  unitSystem,
  onEdit,
  onEnd,
  onDelete,
  onMenu,
}: {
  view: TripView;
  unitSystem: UnitSystem;
  onEdit: (trip: Trip) => void;
  onEnd: (trip: Trip) => void;
  onDelete: (trip: Trip) => void;
  onMenu: (trip: Trip) => void;
}) {
  const theme = useTheme();
  const icon = useIconName();
  const { format: formatMoney } = useMoney();
  const { trip, stats } = view;
  const isActive = trip.endedAt === undefined;
  const distLabel = distanceLabel(unitSystem);

  const range =
    stats.startDate !== null
      ? formatTripDateRange(stats.startDate, stats.endDate)
      : new Date(trip.createdAt).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        });

  const duration = stats.days === null ? null : stats.days;

  return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleRow}>
          {isActive ? (
            <Decorative>
              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: theme.colors.selected, borderColor: theme.colors.primary },
                ]}
              >
                <View style={[styles.statusDot, { backgroundColor: theme.colors.primary }]} />
                <Txt variant="micro" style={{ color: theme.colors.primary }}>
                  IN PROGRESS
                </Txt>
              </View>
            </Decorative>
          ) : null}
          <Txt variant="headline" numberOfLines={2} style={styles.cardTitle}>
            {trip.name}
          </Txt>
          <Touchable
            onPress={() => onMenu(trip)}
            haptic="light"
            scaleOnPress={false}
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${trip.name}`}
            style={styles.menuButton}
          >
            <Icon name={icon("ellipsis", "more-horizontal")} size={18} color={theme.colors.textSecondary} />
          </Touchable>
        </View>
        <Txt variant="footnote" color="textSecondary" style={styles.cardRange}>
          {range}
          {duration === null ? "" : duration === 0 ? " · same day" : ` · ${duration} ${duration === 1 ? "day" : "days"}`}
        </Txt>
        {view.odometerFrom === null || view.odometerTo === null ? null : (
          <Txt variant="caption" color="textTertiary">
            Odometer {formatDistanceValue(view.odometerFrom)} → {formatDistanceValue(view.odometerTo)}{" "}
            {distLabel}
          </Txt>
        )}
      </View>

      {stats.fillUpCount === 0 ? (
        <View style={styles.cardEmpty}>
          <Txt variant="footnote" color="textSecondary">
            No fill-ups assigned yet. Select this trip when you log fuel and its distance
            and cost will appear here.
          </Txt>
        </View>
      ) : (
        <View style={styles.cardFigures}>
          <TripFigures view={view} unitSystem={unitSystem} />
          {view.fuelCost === null || view.cost === null || view.fuelCost === view.cost ? null : (
            <Txt variant="caption" color="textTertiary" center style={styles.fuelNote}>
              {`${formatMoney(view.fuelCost)} of ${formatMoney(view.cost)} is fuel; the rest is what you logged for the trip.`}
            </Txt>
          )}
        </View>
      )}

      {trip.notes === undefined || trip.notes === "" ? null : (
        <View style={styles.cardNotes}>
          <Txt variant="caption" color="textSecondary" numberOfLines={3}>
            {trip.notes}
          </Txt>
        </View>
      )}

      <View style={styles.cardActions}>
        {isActive ? (
          <Button
            label="End trip"
            onPress={() => onEnd(trip)}
            variant="secondary"
            icon="check"
            fullWidth={false}
            accessibilityHint={`Marks ${trip.name} as complete`}
          />
        ) : (
          <Button
            label="Edit"
            onPress={() => onEdit(trip)}
            variant="secondary"
            icon="edit-2"
            fullWidth={false}
          />
        )}
        <View style={styles.spacer} />
        <Button
          label="Delete"
          onPress={() => onDelete(trip)}
          variant="ghost"
          icon="trash-2"
          fullWidth={false}
          accessibilityHint={`Deletes the trip ${trip.name}`}
        />
      </View>
    </Card>
  );
});

export default function TripsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const icon = useIconName();
  const {
    trips,
    activeVehicle,
    activeVehicleId,
    endTrip,
    deleteTrip,
    unitSystem,
    loading,
    reload: reloadSettings,
  } = useSettings();
  const { chain, loading: fuelLoading, reload: reloadFuel } = useFuel();

  /**
   * A read that came back corrupt is not the same as an empty log, and the
   * two look identical if the screen only has a spinner and an empty state.
   * Subscribing to the storage status is what lets this say "we could not read
   * your data" instead of quietly showing nothing.
   */
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(getStorageStatus);
  useEffect(() => subscribeToStorageStatus(setStorageStatus), []);

  const retry = useCallback(() => {
    Haptics.selectionAsync();
    reloadSettings();
    reloadFuel();
  }, [reloadSettings, reloadFuel]);

  const items = useMemo<ListItem[]>(() => {
    if (activeVehicleId === null) return [];
    const vehicleTrips = trips
      .filter((t) => t.vehicleId === activeVehicleId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // One pass over the chain, indexed by trip, so a trip's derived subset is
    // a lookup rather than a filter per card.
    const byTrip = new Map<string, typeof chain>();
    for (const entry of chain) {
      const id = entry.fillUp.tripId;
      if (id === undefined) continue;
      const bucket = byTrip.get(id);
      if (bucket === undefined) byTrip.set(id, [entry]);
      else bucket.push(entry);
    }

    const views: TripView[] = vehicleTrips.map((trip) => {
      const subset = byTrip.get(trip.id) ?? [];
      const stats = computeTripStats(subset, unitSystem);
      // Each reading carries the units it was entered in, and a trip can
      // straddle a change of them, so both ends are converted into the current
      // display system before anything is subtracted. Subtracting a kilometre
      // reading from a mile reading produces a number small enough to look real.
      const from =
        trip.startOdometer === undefined
          ? null
          : convertDistance(
              trip.startOdometer,
              trip.startUnitSystem ?? unitSystem,
              unitSystem,
            );
      const to =
        trip.endOdometer === undefined
          ? null
          : convertDistance(
              trip.endOdometer,
              trip.endUnitSystem ?? unitSystem,
              unitSystem,
            );
      const hasBoth = from !== null && to !== null;
      const span = from !== null && to !== null && to - from >= 0 ? to - from : null;
      const distance = span ?? (stats.totalDistance > 0 ? stats.totalDistance : null);
      const fuelCost = stats.totalCost > 0 ? stats.totalCost : null;
      return {
        trip,
        stats,
        odometerFrom: from,
        odometerTo: to,
        distance,
        cost: trip.cost ?? fuelCost,
        fuelCost,
      };
    });

    const out: ListItem[] = [];
    const active = views.filter((v) => v.trip.endedAt === undefined);
    const finished = views.filter((v) => v.trip.endedAt !== undefined);
    if (active.length > 0) {
      out.push({ kind: "header", key: "h-active", title: "In progress" });
      for (const v of active) out.push({ kind: "trip", key: v.trip.id, view: v });
    }
    if (finished.length > 0) {
      out.push({ kind: "header", key: "h-done", title: "Completed" });
      for (const v of finished) out.push({ kind: "trip", key: v.trip.id, view: v });
    }
    return out;
  }, [trips, activeVehicleId, chain, unitSystem]);

  const handleEdit = useCallback(
    (trip: Trip) => {
      Haptics.selectionAsync();
      router.push({ pathname: "/trip", params: { id: trip.id } });
    },
    [router],
  );

  const handleEnd = useCallback(
    (trip: Trip) => {
      Alert.alert(`End “${trip.name}”?`, "This marks the trip complete. Fill-ups are kept.", [
        { text: "Cancel", style: "cancel" },
        {
          text: "End Trip",
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            endTrip(trip.id);
          },
        },
      ]);
    },
    [endTrip],
  );

  const handleDelete = useCallback(
    (trip: Trip) => {
      Alert.alert(
        `Delete “${trip.name}”?`,
        "The trip record is removed. Its fill-ups stay in your history.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              deleteTrip(trip.id);
            },
          },
        ],
      );
    },
    [deleteTrip],
  );

  const handleMenu = useCallback(
    (trip: Trip) => {
      const isActive = trip.endedAt === undefined;
      Alert.alert(trip.name, isActive ? "This trip is still running." : undefined, [
        { text: "Edit trip", onPress: () => handleEdit(trip) },
        ...(isActive ? [{ text: "End trip", onPress: () => handleEnd(trip) }] : []),
        { text: "Delete trip", style: "destructive" as const, onPress: () => handleDelete(trip) },
        { text: "Cancel", style: "cancel" as const },
      ]);
    },
    [handleEdit, handleEnd, handleDelete],
  );

  const openNewTrip = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push("/trip");
  }, [router]);

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      if (item.kind === "header") {
        return <SectionHeader title={item.title} style={styles.sectionHeader} />;
      }
      return (
        <TripCard
          view={item.view}
          unitSystem={unitSystem}
          onEdit={handleEdit}
          onEnd={handleEnd}
          onDelete={handleDelete}
          onMenu={handleMenu}
        />
      );
    },
    [unitSystem, handleEdit, handleEnd, handleDelete, handleMenu],
  );

  const keyExtractor = useCallback((item: ListItem) => item.key, []);

  const busy = loading || fuelLoading;
  const readError = storageStatus.lastReadError;
  const showEmpty = !busy && activeVehicle !== null && items.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: FAB_CLEARANCE + theme.space.lg },
          items.length === 0 ? styles.listEmpty : null,
        ]}
        showsVerticalScrollIndicator={false}
        // Every card is a fixed-height composition, so a plain window is both
        // correct and cheaper than a measurement pass on a long history.
        initialNumToRender={6}
        windowSize={9}
        ListHeaderComponent={
          // Only when there is something to be wrong about: with no items the
          // full error state below carries the message and the retry.
          readError === null || items.length === 0 ? null : (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: theme.colors.fill, borderColor: theme.colors.warning },
              ]}
              accessible
              accessibilityRole="text"
              accessibilityLabel={`Could not read your data. ${readError} These trips may be out of date.`}
            >
              <Txt variant="footnote" style={{ color: theme.colors.text }}>
                {`Could not read your data — ${readError}. What is shown may be out of date.`}
              </Txt>
              <Touchable
                onPress={retry}
                scaleOnPress={false}
                accessibilityRole="button"
                accessibilityLabel="Try reading your data again"
                style={styles.errorRetry}
              >
                <Txt variant="footnote" style={{ color: theme.colors.primary }}>
                  Try Again
                </Txt>
              </Touchable>
            </View>
          )
        }
        ListEmptyComponent={
          readError !== null ? (
            <EmptyState
              icon={icon("exclamationmark.triangle", "alert-triangle")}
              title="Could not read your data"
              message={`${readError} Your trips may still be on this device — try reading them again.`}
              action={
                <Button
                  label="Try Again"
                  onPress={retry}
                  icon="refresh-cw"
                  fullWidth={false}
                />
              }
            />
          ) : busy ? (
            <View style={styles.loading}>
              <ActivityIndicator color={theme.colors.primary} />
              <Txt variant="footnote" color="textTertiary">
                Loading your trips…
              </Txt>
            </View>
          ) : activeVehicle === null ? (
            <EmptyState
              icon="car"
              title="No vehicle selected"
              message="Add and select a vehicle in Settings, then trips will be tracked against it."
            />
          ) : (
            <EmptyState
              icon="map"
              title="No trips yet"
              message="Start a trip, then assign the fill-ups you make while it is running. Distance, cost and economy follow automatically."
              action={
                <Button
                  label="Start a Trip"
                  onPress={openNewTrip}
                  icon="plus"
                  fullWidth={false}
                />
              }
            />
          )
        }
      />

      {activeVehicle !== null && items.length > 0 ? (
        <View style={[styles.fabWrap, { bottom: theme.space.lg }]} pointerEvents="box-none">
          <Touchable
            onPress={openNewTrip}
            haptic="medium"
            scaleOnPress={false}
            accessibilityRole="button"
            accessibilityLabel="Start a new trip"
            style={[
              styles.fab,
              {
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radius.pill,
              },
            ]}
          >
            <Icon name="plus" size={24} color={theme.colors.onPrimary} />
          </Touchable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 12 },
  listEmpty: { flexGrow: 1, justifyContent: "center" },
  sectionHeader: { marginTop: 4 },
  loading: { alignItems: "center", gap: 10, paddingVertical: 48 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorRetry: { paddingVertical: 6, paddingHorizontal: 4 },
  card: { gap: 10 },
  cardHeader: { gap: 4 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1 },
  cardRange: { marginTop: 2 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  menuButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  cardFigures: { gap: 4 },
  figureRow: { flexDirection: "row", alignItems: "center" },
  figure: { flex: 1, alignItems: "center", gap: 2 },
  figureDivider: { width: 1, height: 28 },
  fuelNote: { marginTop: 2 },
  cardEmpty: { paddingVertical: 4 },
  cardNotes: { paddingTop: 2 },
  cardActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  spacer: { flex: 1 },
  fabWrap: { position: "absolute", right: 20 },
  fab: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
});
