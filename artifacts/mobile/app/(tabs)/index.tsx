import * as Haptics from "expo-haptics";
import { Stack, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import BudgetCard from "@/components/BudgetCard";
import FillUpCard from "@/components/FillUpCard";
import LifetimeSummaryCard from "@/components/LifetimeSummaryCard";
import MaintenanceDueCard from "@/components/MaintenanceDueCard";
import { FloatingLayer, useScreenInsets } from "@/components/layout";
import {
  Button,
  Card,
  EmptyState,
  FAB,
  FAB_HEIGHT,
  Icon,
  InsetGroup,
  SectionHeader,
  Stat,
  Touchable,
  Txt,
  type IconName,
} from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import {
  getStorageStatus,
  subscribeToStorageStatus,
  type StorageStatus,
} from "@/utils/storage";
import { parseIsoDate, todayIso, trustedAverageEfficiency } from "@/utils/analytics";
import ReadWarningBanner from "@/components/ReadWarningBanner";
import {
  fillUpCountLabel,
  isFutureCalendarDate,
  isSuspiciousReading,
  latestMeasuredIsAtNewestFillUp,
  latestOdometer,
} from "@/utils/displayRules";
import type { DerivedFillUp } from "@/utils/analytics";
import { useMoney } from "@/hooks/useMoney";
import { useSettings } from "@/context/SettingsContext";
import { useTheme } from "@/theme";
import type { MaintenanceReminder, Vehicle } from "@/types";
import {
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  type UnitSystem,
} from "@/utils/units";

/**
 * The dashboard.
 *
 * The rule this screen is built around: exactly one number is allowed to be
 * large. Fuel economy answers the question a person opens the app to ask, so
 * it is the hero; everything else — spend, price, distance, service — is set
 * at footnote size underneath it. The previous version stacked five figures in
 * coloured boxes under a solid amber slab, which left nothing outranking
 * anything else and the eye nowhere to land first.
 *
 * Two more rules, both learned the hard way:
 *
 * - No card appears unless it has something to say. The budget row exists only
 *   when a budget is set; the service card exists only when something is due.
 *   "Nothing to report" is not a fact about the car, and a row that always
 *   says it is a row the user learns to skip past — including the week it
 *   matters.
 *
 * - Nothing renders a bare zero. "Not enough data yet" is the honest answer
 *   during a first week, and it is a different sentence from "0.0 mpg".
 */

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const dateLong = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * This screen draws its own bar — a vehicle name that cross-fades into a
 * large title, which is not something a navigator header can do. The tab
 * layout still configures a native header titled "Dashboard" for every tab, so
 * without this the two are stacked: an opaque app bar on top of the custom bar
 * on Android, and the native large title drawn straight over the vehicle name
 * on iOS. Hidden here rather than in `_layout` so the other tabs keep theirs.
 */
const HIDE_NAVIGATOR_HEADER = { headerShown: false } as const;

/** Closer than this to the average, a reading is not above or below it. */
const MEANINGFUL_DELTA = 0.05;
/** Scroll distance over which the large title collapses. */
const COLLAPSE_DISTANCE = 32;

const carGlyph = { ios: "car", android: "truck" };
const clockGlyph = "clock";
const plusGlyph = "plus";
const chevronDownGlyph = Platform.select({
  ios: "chevron.down",
  default: "chevron-down",
});
const closeGlyph = Platform.select({ ios: "xmark", default: "x" });
const checkGlyph = Platform.select({ ios: "checkmark", default: "check" });
const toolGlyph = Platform.select({ ios: "wrench.adjustable", default: "tool" });
const fuelGlyph = Platform.select({ ios: "fuelpump", default: "droplet" });
const arrowUpGlyph = Platform.select({ ios: "arrow.up", default: "arrow-up" });
const arrowDownGlyph = Platform.select({
  ios: "arrow.down",
  default: "arrow-down",
});
const arrowRightGlyph = Platform.select({
  ios: "arrow.right",
  default: "arrow-right",
});
const alertGlyph = Platform.select({
  ios: "exclamationmark.triangle",
  default: "alert-triangle",
});

/** Newest entry carrying an economy reading, plus whether it looks wrong. */
function latestMeasured(chain: DerivedFillUp[]) {
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const entry = chain[i];
    if (entry.efficiency !== null) {
      // Suspicious, not merely flagged: an odometer reset is flagged too, and
      // it is correct data that must never be reported as a bad reading.
      return { efficiency: entry.efficiency, isSuspicious: isSuspiciousReading(entry) };
    }
  }
  return null;
}

export default function DashboardScreen() {
  const theme = useTheme();
  const { top } = useScreenInsets();
  const router = useRouter();
  const { loading: fuelLoading } = useFuel();
  const {
    activeVehicle,
    vehicles,
    archivedVehicles,
    loading: settingsLoading,
  } = useSettings();

  const loading = fuelLoading || settingsLoading;

  const openAddVehicle = useCallback(() => {
    router.push("/vehicle");
  }, [router]);

  const openSettings = useCallback(() => {
    router.push("/(tabs)/settings");
  }, [router]);

  // Every hook above runs before any branch below, so the Rules of Hooks hold
  // whatever state the app happens to be in on this frame. Both contexts
  // expose a loading flag and this is the one screen that actually reads them:
  // without it the app flashes its empty state for a frame on every launch.
  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <Stack.Screen options={HIDE_NAVIGATOR_HEADER} />
        <LoadingScreen topInset={top} />
      </View>
    );
  }

  if (!activeVehicle) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
        <Stack.Screen options={HIDE_NAVIGATOR_HEADER} />
        <FirstRun
          topInset={top}
          hasVehicles={vehicles.length > 0}
          archivedCount={archivedVehicles.length}
          onAddVehicle={openAddVehicle}
          onManage={openSettings}
        />
      </View>
    );
  }

  // Keyed on the vehicle so switching vehicles remounts the body rather than
  // reconciling one vehicle's scroll position and comparison baseline into
  // another's.
  return (
    <>
      <Stack.Screen options={HIDE_NAVIGATOR_HEADER} />
      <DashboardBody key={activeVehicle.id} />
    </>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */

function DashboardBody() {
  const theme = useTheme();
  const { top: topInset, scrollBottom, scrollProps } = useScreenInsets();
  const router = useRouter();
  const { chain, stats, deleteFillUp, reload: reloadFuel } = useFuel();
  const {
    activeVehicle,
    activeVehicles,
    archivedVehicles,
    unitSystem,
    activeVehicleId,
    maintenanceReminders,
    monthlyBudget,
    completeMaintenance,
    deleteMaintenanceReminder,
    setActiveVehicleId,
  } = useSettings();

  const [pickerOpen, setPickerOpen] = useState(false);

  // A failed READ is different from a failed WRITE. A failed write leaves the
  // screen merely stale; a failed read means what is on screen is not the
  // user's data at all. Without this the dashboard showed an empty history
  // with no indication that anything was wrong — indistinguishable from a
  // user who has not logged a fill-up yet, and with no way back.
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(getStorageStatus);
  useEffect(() => subscribeToStorageStatus(setStorageStatus), []);
  const readError = storageStatus.lastReadError;

  const retryRead = useCallback(() => {
    Haptics.selectionAsync();
    reloadFuel();
  }, [reloadFuel]);

  // The Android FAB floats `space.lg` above the tab bar and is FAB_HEIGHT
  // tall, so the scroll content has to reserve that much plus a gap — or the
  // FAB sits on top of the last row of the list, which is the one thing a
  // floating action button must never do.
  const fabClearance = theme.isAndroid
    ? FAB_HEIGHT + theme.space.lg * 2
    : 0;

  // ── Navigation ────────────────────────────────────────────────────────────

  const openLog = useCallback(() => router.push("/log"), [router]);
  const openEdit = useCallback(
    (id: string) => router.push({ pathname: "/log", params: { id } }),
    [router],
  );
  const openHistory = useCallback(
    () => router.push("/(tabs)/history"),
    [router],
  );
  const openStats = useCallback(() => router.push("/(tabs)/stats"), [router]);
  const openMaintenance = useCallback(
    () => router.push("/maintenance"),
    [router],
  );
  const openSettings = useCallback(
    () => router.push("/(tabs)/settings"),
    [router],
  );
  const openAddVehicle = useCallback(() => router.push("/vehicle"), [router]);

  const openPicker = useCallback(() => setPickerOpen(true), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  const handleSelectVehicle = useCallback(
    (id: string) => setActiveVehicleId(id),
    [setActiveVehicleId],
  );

  const handleLogService = useCallback(
    (reminder: MaintenanceReminder, odometer: number) => {
      completeMaintenance(reminder, {
        date: todayIso(),
        odometer,
      });
    },
    [completeMaintenance],
  );

  // ── Derived once, never recomputed per row ────────────────────────────────

  /** The last three fill-ups, newest first, straight off the derived chain. */
  const recent = useMemo(() => chain.slice(-3).reverse(), [chain]);

  /**
   * The "usual", offered only once it is a real average, and only over readings
   * the pipeline is willing to stand behind. Measured outside the hero so the
   * rule lives in one place and the row cards are handed the same number the
   * hero ranks against rather than a raw reading.
   */
  const usual = useMemo(
    () => trustedAverageEfficiency(chain, unitSystem),
    [chain, unitSystem],
  );

  /**
   * The newest entry that actually carries an economy reading, and whether
   * the pipeline flagged it. Taken off the chain rather than off
   * `stats.lastEfficiency` because the hero also has to know whether to
   * *trust* the number: a reading the pipeline called an anomaly must not be
   * ranked against the user's usual here while the row directly below it says
   * "CHECK READING" and refuses to compare.
   */
  // No manual useMemo: the React Compiler already memoizes this, and an
  // explicit one here cannot be preserved through compilation.
  const latestReading = latestMeasured(chain);

  /**
   * Latest odometer in the display unit system, for the service intervals.
   * The chronologically last reading, as maintenance.tsx reads it: the
   * largest reading ever recorded survives an odometer replacement forever,
   * and every interval measured from it — including the one "Log service"
   * stores — is wrong by the whole reset.
   */
  const currentOdometer = useMemo(() => latestOdometer(chain), [chain]);

  const vehicleReminders = useMemo(
    () => maintenanceReminders.filter((r) => r.vehicleId === activeVehicleId),
    [maintenanceReminders, activeVehicleId],
  );

  // ── Collapsing large title ────────────────────────────────────────────────
  // The scroll handler writes a shared value and the animated styles read it,
  // so scrolling re-renders nothing. Only worth doing because fontSize cannot
  // be animated on the native driver.

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const largeTitleStyle = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, scrollY.value / COLLAPSE_DISTANCE));
    return { opacity: 1 - t, transform: [{ translateY: -t * 16 }] };
  });

  // The bar's inline title and the in-content large title cross-fade over the
  // same range, so the name is never on screen twice at rest and never absent
  // once scrolled — which is what a large title is supposed to do.
  const inlineTitleStyle = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, scrollY.value / COLLAPSE_DISTANCE));
    return { opacity: t };
  });

  const hairlineStyle = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, scrollY.value / COLLAPSE_DISTANCE));
    return { opacity: t };
  });

  // The parent only mounts this once a vehicle exists, but the context type
  // cannot say so, and a cast would hide a real null if that ever changes.
  // Every hook above has already run, so returning here breaks nothing.
  if (!activeVehicle) return null;
  const vehicle: Vehicle = activeVehicle;

  // iOS collapses a large title into an inline one. Android gets a Material
  // top app bar, which is a fixed-height bar and not a collapsing title —
  // same information, each in its own platform's language.
  const showLargeTitle = theme.isIOS;
  const subtitle = vehicleSubtitle(vehicle);
  const hairlineWidth = theme.platform.hairlineWidth;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <View
        style={[
          styles.bar,
          {
            gap: theme.space.xs,
            paddingTop: topInset + theme.space.sm,
            paddingBottom: theme.space.md,
            backgroundColor: theme.colors.background,
          },
        ]}
      >
        <View style={[styles.barRow, { gap: theme.space.md }]}>
          {/* Wrapped rather than made into an animated Text so the shared Txt
              still owns the type scale; the wrapper is what fades. */}
          <Animated.View
            style={[styles.barTitle, showLargeTitle ? inlineTitleStyle : null]}
          >
            <Txt
              variant={showLargeTitle ? "body" : "title3"}
              numberOfLines={1}
            >
              {vehicle.name}
            </Txt>
          </Animated.View>
          <SwitcherButton
            label={
              activeVehicles.length > 1
                ? `Switch vehicle. Showing ${vehicle.name}.`
                : `Change vehicle. Showing ${vehicle.name}.`
            }
            hint="Opens the vehicle picker"
            onPress={openPicker}
          />
        </View>
        {subtitle ? (
          <Txt variant="footnote" color="textSecondary" numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.hairline,
            {
              height: hairlineWidth,
              backgroundColor: theme.colors.border,
              marginTop: theme.space.sm,
            },
            hairlineStyle,
          ]}
        />
      </View>

      <Animated.ScrollView
        {...scrollProps}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingHorizontal: theme.space.lg,
            paddingBottom: scrollBottom + fabClearance + theme.space.xxxl,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {readError === null ? null : (
          // A failed read is stated plainly, with a way back. The screen below
          // may be showing an empty history that is not empty at all.
          <View
            style={[
              styles.readErrorBanner,
              {
                backgroundColor: theme.colors.fill,
                borderColor: theme.colors.warning,
              },
            ]}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`Could not read your fill-up history. ${readError} What is shown may be out of date.`}
          >
            <Txt variant="footnote" style={{ color: theme.colors.text }}>
              {`Could not read your history — ${readError}. What is shown may be out of date.`}
            </Txt>
            <Touchable
              onPress={retryRead}
              scaleOnPress={false}
              accessibilityRole="button"
              accessibilityLabel="Try reading your history again"
              style={styles.readErrorRetry}
            >
              <Txt variant="footnote" style={{ color: theme.colors.primary }}>
                Try Again
              </Txt>
            </Touchable>
          </View>
        )}

        <ReadWarningBanner />

        {showLargeTitle ? (
          // Hidden from VoiceOver: the bar's title above carries the same name
          // and is always in the accessibility tree, so exposing both would
          // read the vehicle name twice on every focus.
          <Animated.View
            style={largeTitleStyle}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Txt variant="title1" numberOfLines={2}>
              {vehicle.name}
            </Txt>
          </Animated.View>
        ) : null}

        <Hero
          unitSystem={unitSystem}
          efficiency={latestReading ? latestReading.efficiency : null}
          readingIsAtLatestFillUp={
            latestReading !== null && latestMeasuredIsAtNewestFillUp(chain)
          }
          isSuspicious={latestReading ? latestReading.isSuspicious : false}
          usual={usual}
          daysSinceLastFillUp={stats.daysSinceLastFillUp}
          latestFillUpDate={stats.lastFillUpDate}
          hasAnyFillUps={chain.length > 0}
        />

        <QuickActions
          onLogFillUp={openLog}
          onLogService={openMaintenance}
          onHistory={openHistory}
        />

        <SecondaryStats
          unitSystem={unitSystem}
          fillUpCount={stats.fillUpCount}
          totalSpent={stats.totalSpent}
          avgPricePerUnit={stats.avgPricePerUnit}
          costPerDistance={stats.costPerDistance}
          totalDistance={stats.totalDistance}
        />

        <MaintenanceDueCard
          reminders={vehicleReminders}
          currentOdometer={currentOdometer}
          currentOdometerUnit={unitSystem}
          onLogService={handleLogService}
          onDelete={deleteMaintenanceReminder}
          onViewAll={openMaintenance}
        />

        {monthlyBudget !== null && monthlyBudget > 0 ? (
          <BudgetCard
            monthlyBudget={monthlyBudget}
            chain={chain}
            onEdit={openSettings}
          />
        ) : null}

        <View>
          <SectionHeader
            title="Recent fill-ups"
            action={
              chain.length > 0 ? (
                <Touchable
                  onPress={openHistory}
                  scaleOnPress={false}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="View all fill-ups"
                  accessibilityHint="Opens the full history"
                  style={{
                    minHeight: theme.platform.minTouch,
                    justifyContent: "center",
                  }}
                >
                  <Txt variant="callout" color="primary">
                    See all
                  </Txt>
                </Touchable>
              ) : null
            }
          />
          {chain.length > 0 ? (
            <InsetGroup>
              {recent.map((entry, index) => (
                <FillUpCard
                  key={entry.fillUp.id}
                  entry={entry}
                  first={index === 0}
                  unitSystem={unitSystem}
                  onDelete={deleteFillUp}
                  onEdit={openEdit}
                  averageEfficiency={usual}
                />
              ))}
            </InsetGroup>
          ) : (
            <Card>
              <EmptyState
                icon={fuelGlyph}
                title="No fill-ups yet"
                message="Log your first fill-up and this list — and your fuel economy — starts building from there."
                action={
                  <Button
                    label="Log a fill-up"
                    icon={plusGlyph}
                    fullWidth={false}
                    onPress={openLog}
                    accessibilityHint="Opens the fill-up form"
                  />
                }
              />
            </Card>
          )}
        </View>

        <LifetimeSummaryCard
          chain={chain}
          stats={stats}
          unitSystem={unitSystem}
          onViewAll={openStats}
        />
      </Animated.ScrollView>

      {/* Material's floating action button. iOS puts the same job on the
          quick-action row, which is where an iOS user looks for it. */}
      {theme.isAndroid ? (
        <FloatingLayer>
          <FAB
            label="Log a fill-up"
            icon={plusGlyph}
            onPress={openLog}
            bottomOffset={theme.space.lg}
          />
        </FloatingLayer>
      ) : null}

      <VehiclePicker
        visible={pickerOpen}
        vehicles={activeVehicles}
        archived={archivedVehicles}
        activeId={activeVehicleId}
        onSelect={handleSelectVehicle}
        onDismiss={closePicker}
        onAddVehicle={openAddVehicle}
        onManage={openSettings}
      />
    </View>
  );
}

/* ── Header ──────────────────────────────────────────────────────────────── */

function SwitcherButton({
  label,
  hint,
  onPress,
}: {
  label: string;
  hint: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[
        styles.switcher,
        {
          minHeight: theme.platform.minTouch,
          minWidth: theme.platform.minTouch,
          borderRadius: theme.radius.sm,
          backgroundColor: theme.colors.fill,
        },
      ]}
    >
      <Icon name={carGlyph} size={17} color={theme.colors.text} />
      <Icon name={chevronDownGlyph} size={12} color={theme.colors.textSecondary} />
    </Touchable>
  );
}

function vehicleSubtitle(vehicle: Vehicle): string | null {
  const parts = [vehicle.year, vehicle.make, vehicle.model].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  return parts.length > 0 ? parts.join(" ") : null;
}

/* ── Hero ────────────────────────────────────────────────────────────────── */

function Hero({
  unitSystem,
  efficiency,
  readingIsAtLatestFillUp,
  isSuspicious,
  usual,
  daysSinceLastFillUp,
  latestFillUpDate,
  hasAnyFillUps,
}: {
  unitSystem: UnitSystem;
  /** The newest economy reading in the chain, or null if there is not one yet. */
  efficiency: number | null;
  /**
   * Whether that reading belongs to the newest fill-up. When the newest
   * fill-up is a partial, the reading is scanned back from an older full
   * tank, and the caption names that tank instead of the partial beside it.
   */
  readingIsAtLatestFillUp: boolean;
  /** That reading looks wrong against the vehicle's history. Never rank by it. */
  isSuspicious: boolean;
  usual: number | null;
  daysSinceLastFillUp: number | null;
  /** The latest fill-up's stored date, named when it is dated in the future. */
  latestFillUpDate: string | null;
  hasAnyFillUps: boolean;
}) {
  const theme = useTheme();
  const effLabel = efficiencyLabel(unitSystem);
  const higherIsBetter = isHigherBetter(unitSystem);

  const hasReading = efficiency !== null;
  // An anomaly is reported, never scored. FillUpCard refuses to compare one
  // for the same reason, and two adjacent components disagreeing about the
  // same reading is worse than either of them being cautious.
  const canCompare =
    hasReading &&
    !isSuspicious &&
    usual !== null &&
    usual > 0 &&
    Math.abs((efficiency as number) - usual) >= MEANINGFUL_DELTA;

  const diff = canCompare ? (efficiency as number) - (usual as number) : 0;

  // The arrow points the way the *number* moved — up for a bigger MPG, down
  // for a smaller L/100km — because that is what the sentence says. The
  // colour carries the judgement, so a metric user reads "0.4 below your
  // usual" in green and knows lower is better for them without being told.
  const tone = !canCompare
    ? isSuspicious && hasReading
      ? theme.colors.warning
      : theme.colors.textSecondary
    : diff > 0 === higherIsBetter
      ? theme.colors.good
      : theme.colors.bad;

  const deltaGlyph = !canCompare
    ? isSuspicious && hasReading
      ? alertGlyph
      : arrowRightGlyph
    : diff > 0
      ? arrowUpGlyph
      : arrowDownGlyph;

  // Three sentences, not two: a comparison, "level with your usual", and
  // "we cannot compare this yet". Which one is showing decides what is said
  // out loud, so the two are derived from the same branch.
  const deltaText = canCompare
    ? `${oneDp.format(Math.abs(diff))} ${
        diff > 0 ? "above" : "below"
      } your usual`
    : isSuspicious && hasReading
      ? "Check this reading"
      : hasReading && usual !== null
        ? "Level with your usual"
        : null;

  const valueText = hasReading ? oneDp.format(efficiency as number) : "—";

  // A future-dated latest fill-up has a known date and no days-since figure;
  // saying "date unknown" for it would be wrong in the plainest way, so the
  // formatted date is named instead.
  const latestDate = latestFillUpDate !== null ? parseIsoDate(latestFillUpDate) : null;
  const futureText =
    latestFillUpDate !== null &&
    latestDate !== null &&
    isFutureCalendarDate(latestFillUpDate, todayIso())
      ? `Last fill-up dated ${dateLong.format(latestDate)}, in the future`
      : null;

  const when =
    daysSinceLastFillUp === null
      ? futureText !== null
        ? futureText
        : hasAnyFillUps
          ? "Last fill-up date unknown"
          : "Nothing logged yet"
      : daysSinceLastFillUp === 0
        ? "Filled up today"
        : daysSinceLastFillUp === 1
          ? "Filled up yesterday"
          : `Filled up ${whole.format(daysSinceLastFillUp)} days ago`;

  const usualSuffix =
    usual === null
      ? ""
      : ` · usual ${oneDp.format(usual)} ${effLabel}`;

  // The usual is the baseline every delta is measured against, so it belongs
  // in the spoken sentence. Leaving it only in the visually hidden caption made
  // VoiceOver say "3.4 below your usual" without ever saying what the usual
  // was, which is the one number the comparison is meaningless without.
  const usualSpoken =
    usual === null ? "" : ` Your usual is ${oneDp.format(usual)} ${effLabel}.`;

  const comparisonSpoken = canCompare
    ? `${deltaText}.`
    : isSuspicious && hasReading
      ? "That reading is flagged as a possible typo, so it is not compared with your usual."
      : usual !== null
        ? "Level with your usual."
        : "Not enough measured fill-ups yet to compare with a usual.";

  const economyCaption =
    hasReading && !readingIsAtLatestFillUp
      ? "Last full tank economy"
      : "Last fill-up economy";

  const spoken = hasReading
    ? `${economyCaption} ${oneDp.format(
        efficiency as number,
      )} ${effLabel}. ${comparisonSpoken} ${when}.${usualSpoken}`
    : `No fuel economy reading yet. ${
        hasAnyFillUps
          ? "Two full tanks are needed before economy can be measured."
          : "Log two full tanks to see your fuel economy."
      }`;

  return (
    <Card
      style={[
        styles.hero,
        { gap: theme.space.xs, paddingVertical: theme.space.xl },
      ]}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={spoken}
    >
      <Txt variant="micro" color="textTertiary" style={styles.heroLabel}>
        {economyCaption.toUpperCase()}
      </Txt>

      <View
        style={[styles.heroValueRow, { gap: theme.space.sm }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Txt variant="display" color="primary" style={styles.heroValue}>
          {valueText}
        </Txt>
        <Txt variant="title3" color="textSecondary" style={styles.heroUnit}>
          {effLabel}
        </Txt>
      </View>

      {deltaText ? (
        <View
          style={[
            styles.heroDelta,
            {
              gap: theme.space.xs,
              marginTop: theme.space.xs,
              marginBottom: theme.space.xs,
            },
          ]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Icon name={deltaGlyph} size={15} color={tone} />
          <Txt variant="subhead" style={{ color: tone }}>
            {deltaText}
          </Txt>
        </View>
      ) : (
        <Txt
          variant="subhead"
          color="textSecondary"
          style={[styles.heroDelta, { marginTop: theme.space.xs }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {hasReading
            ? "Building a history"
            : hasAnyFillUps
              ? "Economy needs two full tanks to measure"
              : "Log two full tanks to see your economy"}
        </Txt>
      )}

      <Txt
        variant="caption"
        color="textTertiary"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {`${when}${usualSuffix}`}
      </Txt>
    </Card>
  );
}

/* ── Quick actions ───────────────────────────────────────────────────────── */

function QuickActions({
  onLogFillUp,
  onLogService,
  onHistory,
}: {
  onLogFillUp: () => void;
  onLogService: () => void;
  onHistory: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.actions, { gap: theme.space.md }]}>
      <QuickAction
        label="Log fill-up"
        glyph={plusGlyph}
        onPress={onLogFillUp}
        primary
        hint="Opens the fill-up form"
      />
      <QuickAction
        label="Service"
        glyph={toolGlyph}
        onPress={onLogService}
        hint="Opens the service tracker to log a service or schedule one"
      />
      <QuickAction
        label="History"
        glyph={clockGlyph}
        onPress={onHistory}
        hint="Opens your full fill-up history"
      />
    </View>
  );
}

function QuickAction({
  label,
  glyph,
  onPress,
  hint,
  primary = false,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
  hint: string;
  primary?: boolean;
}) {
  const theme = useTheme();
  const background = primary ? theme.colors.primary : theme.colors.surface;
  const foreground = primary ? theme.colors.onPrimary : theme.colors.text;

  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="light"
      // Pressing the primary tile must darken the brand, not repaint it
      // neutral grey.
      pressedBackgroundColor={primary ? theme.colors.primaryPressed : undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[
        styles.action,
        {
          minHeight: theme.platform.minTouch + 20,
          backgroundColor: background,
          borderColor: primary ? theme.colors.primary : theme.colors.border,
          borderWidth: primary ? 0 : theme.platform.hairlineWidth,
          borderRadius: theme.radius.md,
          gap: theme.space.sm,
          paddingHorizontal: theme.space.sm,
          paddingVertical: theme.space.md,
        },
      ]}
    >
      <Icon name={glyph} size={19} color={foreground} />
      <Txt variant="caption" style={{ color: foreground, textAlign: "center" }}>
        {label}
      </Txt>
    </Touchable>
  );
}

/* ── Secondary numbers ───────────────────────────────────────────────────── */

function SecondaryStats({
  unitSystem,
  fillUpCount,
  totalSpent,
  avgPricePerUnit,
  costPerDistance,
  totalDistance,
}: {
  unitSystem: UnitSystem;
  fillUpCount: number;
  totalSpent: number;
  avgPricePerUnit: number | null;
  costPerDistance: number | null;
  totalDistance: number;
}) {
  const theme = useTheme();
  const money = useMoney();
  const distLabel = distanceLabel(unitSystem);

  // A tile is omitted rather than filled with a zero. Three boxes reading
  // "0" say the car has never moved; two tiles say what is actually known.
  const tiles: { key: string; value: string; label: string; caption: string }[] = [];

  if (fillUpCount > 0) {
    tiles.push({
      key: "spent",
      value: money.formatCompact(totalSpent),
      label: "Spent",
      caption: `over ${fillUpCountLabel(fillUpCount)}`,
    });
  }
  if (avgPricePerUnit !== null) {
    tiles.push({
      key: "price",
      value: money.formatUnit(avgPricePerUnit),
      label: unitSystem === "imperial" ? "Per gallon" : "Per litre",
      caption: "average unit price",
    });
  }
  if (costPerDistance !== null) {
    tiles.push({
      key: "cost",
      value: money.formatUnit(costPerDistance),
      label: `Per ${distLabel}`,
      caption: "fuel cost to drive",
    });
  } else if (totalDistance > 0) {
    tiles.push({
      key: "distance",
      value: `${whole.format(totalDistance)} ${distLabel}`,
      label: "Driven",
      caption: "since the first fill-up",
    });
  }

  if (tiles.length === 0) return null;

  return (
    <View style={[styles.secondary, { gap: theme.space.sm }]}>
      {tiles.map((tile) => (
        <View key={tile.key} style={styles.secondaryTile}>
          <Stat
            value={tile.value}
            label={tile.label}
            caption={tile.caption}
            size="headline"
            align="center"
          />
        </View>
      ))}
    </View>
  );
}

/* ── Vehicle picker ──────────────────────────────────────────────────────── */

function VehiclePicker({
  visible,
  vehicles,
  archived,
  activeId,
  onSelect,
  onDismiss,
  onAddVehicle,
  onManage,
}: {
  visible: boolean;
  vehicles: Vehicle[];
  archived: Vehicle[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDismiss: () => void;
  onAddVehicle: () => void;
  onManage: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const choose = useCallback(
    (id: string) => {
      onDismiss();
      onSelect(id);
    },
    [onDismiss, onSelect],
  );

  const addVehicle = useCallback(() => {
    onDismiss();
    onAddVehicle();
  }, [onAddVehicle, onDismiss]);

  const manage = useCallback(() => {
    onDismiss();
    onManage();
  }, [onDismiss, onManage]);

  const hairline = theme.platform.hairlineWidth;
  const divider = {
    borderTopWidth: hairline,
    borderTopColor: theme.colors.separator,
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <View style={styles.sheetHost}>
        <Pressable
          style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close the vehicle picker"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderTopLeftRadius: theme.radius.xl,
              borderTopRightRadius: theme.radius.xl,
              paddingTop: theme.space.sm,
              paddingBottom: insets.bottom + theme.space.lg,
              // Ceiling for the sheet: the vehicle ScrollView below shrinks
              // to fit under it instead of the earliest rows being pushed
              // off the top of a short screen, unreachable.
              maxHeight: "100%",
            },
          ]}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.grabber,
              {
                backgroundColor: theme.colors.borderStrong,
                marginBottom: theme.space.xs,
              },
            ]}
          />

          <View
          style={[
            styles.sheetHeader,
            { paddingHorizontal: theme.space.lg, paddingBottom: theme.space.sm },
          ]}
        >
            <Txt variant="title3">Switch vehicle</Txt>
            <Touchable
              onPress={onDismiss}
              scaleOnPress={false}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="Close the vehicle picker"
              style={{
                minHeight: theme.platform.minTouch,
                minWidth: theme.platform.minTouch,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name={closeGlyph} size={18} color={theme.colors.textSecondary} />
            </Touchable>
          </View>

          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {vehicles.map((item, index) => (
              <PickerRow
                key={item.id}
                divider={index === 0 ? null : divider}
                onPress={() => choose(item.id)}
                glyph={carGlyph}
                glyphColor={theme.colors.textSecondary}
                label={item.name}
                subtitle={vehicleSubtitle(item)}
                selected={item.id === activeId}
                spokenLabel={vehicleLabel(item, item.id === activeId)}
              />
            ))}
          </ScrollView>

          <PickerRow
            divider={vehicles.length === 0 ? null : divider}
            onPress={addVehicle}
            glyph={plusGlyph}
            glyphColor={theme.colors.primary}
            label="Add another vehicle"
            primary
          />

          {vehicles.length > 1 || archived.length > 0 ? (
            <PickerRow
              divider={divider}
              onPress={manage}
              glyph={carGlyph}
              glyphColor={theme.colors.textSecondary}
              label="Manage vehicles"
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function PickerRow({
  divider,
  onPress,
  glyph,
  glyphColor,
  label,
  subtitle,
  primary = false,
  selected = false,
  spokenLabel,
}: {
  divider: { borderTopWidth: number; borderTopColor: string } | null;
  onPress: () => void;
  glyph: IconName;
  glyphColor: string;
  label: string;
  subtitle?: string | null;
  primary?: boolean;
  selected?: boolean;
  spokenLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Touchable
      onPress={onPress}
      scaleOnPress={false}
      haptic="selection"
      accessibilityRole="button"
      accessibilityState={selected ? { selected: true } : undefined}
      accessibilityLabel={spokenLabel ?? label}
      style={[
        styles.pickerRow,
        {
          gap: theme.space.md,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.lg,
        },
        ...(divider ? [divider] : []),
      ]}
    >
      <Icon name={glyph} size={18} color={glyphColor} />
      <View style={styles.pickerText}>
        <Txt
          variant="body"
          numberOfLines={1}
          color={primary ? "primary" : "text"}
        >
          {label}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" color="textSecondary" numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {selected ? (
        <Icon name={checkGlyph} size={18} color={theme.colors.primary} />
      ) : null}
    </Touchable>
  );
}

function vehicleLabel(vehicle: Vehicle, selected: boolean): string {
  const detail = vehicleSubtitle(vehicle);
  const suffix = selected ? ", currently selected" : "";
  return detail ? `${vehicle.name}, ${detail}${suffix}` : `${vehicle.name}${suffix}`;
}

/* ── First run ───────────────────────────────────────────────────────────── */

function FirstRun({
  topInset,
  hasVehicles,
  archivedCount,
  onAddVehicle,
  onManage,
}: {
  topInset: number;
  hasVehicles: boolean;
  archivedCount: number;
  onAddVehicle: () => void;
  onManage: () => void;
}) {
  const theme = useTheme();
  return (
    // A ScrollView whose content still centres when it fits (flexGrow below)
    // and scrolls when it does not: a plain centred View pushed the only way
    // forward — the buttons — off the bottom on a short screen at a large
    // font scale, with nothing to scroll. The read-warning banner rides at
    // the top of the same scroll content: this branch is reached precisely
    // when the only vehicle may have been dropped by an incomplete read,
    // and a first-run screen must not imply an empty device.
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[
        styles.firstRun,
        {
          gap: theme.space.md,
          paddingTop: topInset + theme.space.xl,
          paddingHorizontal: theme.space.xl,
          paddingBottom: theme.space.xxxl,
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <ReadWarningBanner style={{ alignSelf: "stretch" }} />
      <View
        style={[
          styles.firstRunMark,
          {
          backgroundColor: theme.colors.primary,
          borderRadius: theme.radius.xl,
          marginBottom: theme.space.sm,
        },
        ]}
      >
        <Icon name={carGlyph} size={38} color={theme.colors.onPrimary} />
      </View>

      <Txt variant="title1" center style={styles.firstRunTitle}>
        {hasVehicles ? "Choose a vehicle" : "Fuel Logger"}
      </Txt>

      <Txt variant="body" color="textSecondary" center style={styles.firstRunBody}>
        {hasVehicles
          ? archivedCount > 0
            ? "Every vehicle you own is archived, so there is nothing to log to yet. Bring one back, or add another, to start tracking fuel."
            : "Pick the vehicle you want to log, or add a new one."
          : "Track fuel, cost and service for every vehicle you own. Log a fill-up in seconds, see real fuel economy measured across the gaps between full tanks, and get reminded before a service falls due. Everything stays on your device."}
      </Txt>

      <View
        style={[
          styles.firstRunActions,
          { gap: theme.space.md, marginTop: theme.space.lg },
        ]}
      >
        <Button
          label={hasVehicles ? "Add a vehicle" : "Add your first vehicle"}
          icon={plusGlyph}
          onPress={onAddVehicle}
          accessibilityHint="Opens the vehicle form"
        />
        {hasVehicles ? (
          <Button
            label="Manage vehicles"
            variant="ghost"
            onPress={onManage}
            accessibilityHint="Opens settings, where archived vehicles can be restored"
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

/* ── Loading ─────────────────────────────────────────────────────────────── */

function LoadingScreen({ topInset }: { topInset: number }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.background }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading your fuel log"
      accessibilityState={{ busy: true }}
    >
      <View style={{ paddingTop: topInset + theme.space.xl, gap: 12, alignItems: "center" }}>
        <ActivityIndicator color={theme.colors.primary} />
        <Txt variant="subhead" color="textSecondary">
          Loading your fuel log
        </Txt>
      </View>
    </View>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */

/**
 * Structure only. Every gap, pad and inset is applied from `theme.space` at
 * the render site above, which is what keeps the rhythm on this screen equal
 * to the rhythm in the cards it is composed of.
 */
const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { gap: 20 },
  readErrorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  readErrorRetry: { paddingVertical: 4, paddingHorizontal: 2 },
  bar: { paddingHorizontal: 16 },
  barRow: { flexDirection: "row", alignItems: "center" },
  barTitle: { flexShrink: 1, justifyContent: "center" },
  hairline: { width: "100%" },
  switcher: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  hero: {},
  heroLabel: { marginBottom: 4 },
  heroValueRow: { flexDirection: "row", alignItems: "baseline" },
  heroValue: { flexShrink: 1 },
  heroUnit: { marginBottom: 6 },
  heroDelta: { flexDirection: "row", alignItems: "center" },
  actions: { flexDirection: "row" },
  action: { flex: 1, alignItems: "center", justifyContent: "center" },
  secondary: { flexDirection: "row" },
  secondaryTile: { flex: 1 },
  sheetHost: { flex: 1, justifyContent: "flex-end" },
  scrim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {},
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pickerRow: { flexDirection: "row", alignItems: "center" },
  pickerText: { flex: 1 },
  firstRun: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  firstRunMark: {
    width: 84,
    height: 84,
    alignItems: "center",
    justifyContent: "center",
  },
  firstRunTitle: { textAlign: "center" },
  firstRunBody: { maxWidth: 420 },
  firstRunActions: { alignSelf: "stretch" },
});
