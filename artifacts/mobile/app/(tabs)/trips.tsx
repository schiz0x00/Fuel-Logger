import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, View } from "react-native";

import { FloatingLayer, useScreenInsets } from "@/components/layout";
import { Button, Card, EmptyState, FAB, FAB_HEIGHT, Icon, SectionHeader, Touchable, Txt } from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import { ActionDialog, type ActionSpec } from "@/components/ConfirmDialog";
import { confirmAction, confirmDestructive } from "@/utils/confirm";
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
import ReadWarningBanner from "@/components/ReadWarningBanner";
import {
  computeTripStats,
  formatTripDateRange,
  tripCostBreakdown,
  type TripCostBreakdown,
  type TripStats,
} from "@/utils/tripStats";
import { formatDayMonthYear, formatDecimal } from "@/utils/intl";

/**
 * A trip is a named run of fill-ups. Spend, volume and fill-up count come
 * straight off the fill-ups carrying the trip's id; economy comes from the
 * same tank-to-tank mathematics as the vehicle-level numbers, counted over
 * the intervals that both start and end inside the trip. So the trip's figures
 * are re-derived on every read, and cannot drift from the history they are
 * part of when a record is edited, deleted or backdated — but the trip's
 * economy deliberately does NOT match the vehicle-level figure for the same
 * records, because the vehicle's includes the leg into the trip's first
 * fill-up and the trip's does not.
 */

type TripView = {
  trip: Trip;
  stats: TripStats;
  /** The span the user declared for the trip, when both ends are recorded. */
  odometerFrom: number | null;
  odometerTo: number | null;
  distance: number | null;
  breakdown: TripCostBreakdown;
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
  return formatDecimal(value);
}

const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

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
  const cost = formatMoney(view.breakdown.total);
  // Spoken in step with the composition note under the figures: the total
  // alone would leave a screen-reader user with the sum but not its parts.
  const composition =
    view.breakdown.fuel === null ||
    view.breakdown.other === null ||
    view.breakdown.fuel === 0 ||
    view.breakdown.other === 0
      ? null
      : `${formatMoney(view.breakdown.fuel)} fuel + ${formatMoney(view.breakdown.other)} other costs`;
  // Intl, not toFixed: "12.3" in a comma-decimal locale reads back as a
  // different number, visually and in the spoken label below.
  const efficiency =
    view.stats.avgEfficiency === null ? "—" : oneDp.format(view.stats.avgEfficiency);
  const count = view.stats.fillUpCount;

  return (
    <View
      style={styles.figureRow}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${formatDecimal(count)} ${count === 1 ? "fill-up" : "fill-ups"}, ${distance} ${distLabel}, ${cost} total${composition === null ? "" : ` (${composition})`}, ${efficiency} ${effLabel}`}
    >
      <View style={styles.figure} accessible={false}>
        <Txt variant="title3" color="text">
          {formatDecimal(count)}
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
      : formatDayMonthYear(new Date(trip.createdAt));

  const duration = stats.days === null ? null : stats.days;
  const otherCost = view.breakdown.other;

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
            style={[
              styles.menuButton,
              {
                // Touchable hands the press area no hitSlop on Android, so the
                // target itself has to clear Material's 48dp minimum; the iOS
                // 44 alone is 4dp short of it.
                minWidth: theme.platform.minTouch,
                minHeight: theme.platform.minTouch,
              },
            ]}
          >
            <Icon name={icon("ellipsis", "more-horizontal")} size={18} color={theme.colors.textSecondary} />
          </Touchable>
        </View>
        <Txt variant="footnote" color="textSecondary" style={styles.cardRange}>
          {range}
          {duration === null ? "" : duration === 0 ? " · same day" : ` · ${formatDecimal(duration)} ${duration === 1 ? "day" : "days"}`}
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
          {otherCost === null ? null : (
            <Txt variant="footnote" color="textSecondary" style={styles.fuelNote}>
              {`${formatMoney(otherCost)} in other costs recorded for this trip.`}
            </Txt>
          )}
        </View>
      ) : (
        <View style={styles.cardFigures}>
          <TripFigures view={view} unitSystem={unitSystem} />
          {view.breakdown.fuel === null ||
          view.breakdown.other === null ||
          view.breakdown.fuel === 0 ||
          view.breakdown.other === 0 ? null : (
            <Txt variant="caption" color="textTertiary" center style={styles.fuelNote}>
              {`${formatMoney(view.breakdown.fuel)} fuel + ${formatMoney(view.breakdown.other)} other costs`}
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
  const { scrollTop, scrollBottom, scrollProps } = useScreenInsets();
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
  const {
    chain,
    allFillUps,
    updateFillUp,
    loading: fuelLoading,
    reload: reloadFuel,
  } = useFuel();

  /**
   * A read that came back corrupt is not the same as an empty log, and the
   * two look identical if the screen only has a spinner and an empty state.
   * Subscribing to the storage status is what lets this say "we could not read
   * your data" instead of quietly showing nothing.
   */
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(getStorageStatus);
  useEffect(() => subscribeToStorageStatus(setStorageStatus), []);

  // The "..." menu on a trip. A themed modal rather than Alert.alert, which
  // is a no-op on web — the menu simply never opened there.
  const [menu, setMenu] = useState<ActionSpec | null>(null);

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
      const span = from !== null && to !== null && to - from >= 0 ? to - from : null;
      const distance = span ?? (stats.totalDistance > 0 ? stats.totalDistance : null);
      // The typed trip cost is BESIDES the fuel assigned to the trip, so the
      // total is the two added — never the typed cost standing in for it.
      const breakdown = tripCostBreakdown({
        fuelCost: stats.totalCost,
        fillUpCount: stats.fillUpCount,
        otherCost: trip.cost ?? null,
      });
      return {
        trip,
        stats,
        odometerFrom: from,
        odometerTo: to,
        distance,
        breakdown,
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
      // confirmAction, not Alert.alert: Alert is a no-op on web, so "End
      // trip" did nothing at all in the browser build.
      confirmAction(
        `End “${trip.name}”?`,
        "This marks the trip complete. Fill-ups are kept.",
        "End Trip",
        () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          endTrip(trip.id);
        },
      );
    },
    [endTrip],
  );

  const handleDelete = useCallback(
    (trip: Trip) => {
      confirmDestructive(
        `Delete “${trip.name}”?`,
        "The trip record is removed. Its fill-ups stay in your history.",
        "Delete",
        () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          // The fill-ups keep their history, but the trip they were
          // labelled with no longer exists. Leaving the reference behind
          // means the record points at a trip that cannot be opened, and
          // the fill-up form -- which offers only trips that still exist --
          // would show the record as belonging to nothing.
          for (const fillUp of allFillUps) {
            if (fillUp.tripId === trip.id) {
              updateFillUp(fillUp.id, { tripId: undefined });
            }
          }
          deleteTrip(trip.id);
        },
      );
    },
    [deleteTrip, allFillUps, updateFillUp],
  );

  const handleMenu = useCallback(
    (trip: Trip) => {
      const isActive = trip.endedAt === undefined;
      // A themed modal, not Alert.alert: the native alert is a no-op on web,
      // so the menu never opened in the browser build.
      setMenu({
        title: trip.name,
        message: isActive ? "This trip is still running." : undefined,
        actions: [
          {
            label: "Edit trip",
            onPress: () => {
              setMenu(null);
              handleEdit(trip);
            },
          },
          ...(isActive
            ? [
                {
                  label: "End trip",
                  onPress: () => {
                    setMenu(null);
                    handleEnd(trip);
                  },
                },
              ]
            : []),
          {
            label: "Delete trip",
            destructive: true,
            onPress: () => {
              setMenu(null);
              handleDelete(trip);
            },
          },
        ],
      });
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

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        {...scrollProps}
        data={items}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={[
          styles.list,
          // The FAB sits `space.lg` above the bottom edge; the last card
          // clears it by the same gap again.
          {
            paddingTop: scrollTop + theme.space.lg,
            paddingBottom: scrollBottom + FAB_HEIGHT + theme.space.lg * 2,
          },
          items.length === 0 ? styles.listEmpty : null,
        ]}
        showsVerticalScrollIndicator={false}
        // Every card is a fixed-height composition, so a plain window is both
        // correct and cheaper than a measurement pass on a long history.
        initialNumToRender={6}
        windowSize={9}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <ReadWarningBanner />
            {/* Only when there is something to be wrong about: with no items the
                full error state below carries the message and the retry. */}
            {readError === null || items.length === 0 ? null : (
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
            )}
          </View>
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
              icon={{ ios: "car", android: "truck" }}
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
        <FloatingLayer>
          <FAB label="Start a new trip" onPress={openNewTrip} bottomOffset={theme.space.lg} />
        </FloatingLayer>
      ) : null}

      <ActionDialog spec={menu} onCancel={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 12 },
  listEmpty: { flexGrow: 1, justifyContent: "center" },
  listHeader: { gap: 12 },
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
  menuButton: { alignItems: "center", justifyContent: "center" },
  cardFigures: { gap: 4 },
  figureRow: { flexDirection: "row", alignItems: "center" },
  figure: { flex: 1, alignItems: "center", gap: 2 },
  figureDivider: { width: 1, height: 28 },
  fuelNote: { marginTop: 2 },
  cardEmpty: { paddingVertical: 4 },
  cardNotes: { paddingTop: 2 },
  cardActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  spacer: { flex: 1 },
});
