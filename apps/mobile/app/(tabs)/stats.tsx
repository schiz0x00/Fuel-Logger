import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useScreenInsets } from "@/components/layout";
import { Anomalies } from "@/components/stats-Anomalies";
import { iconName } from "@/components/stats-Deco";
import { Card, EmptyState, Stat, Touchable } from "@/components/ui";
import ForecastCard from "@/components/ForecastCard";
import { CostBars } from "@/components/stats-CostBars";
import { Ownership } from "@/components/stats-Ownership";
import { RangeControl } from "@/components/stats-RangeControl";
import { SeriesChart } from "@/components/stats-SeriesChart";
import { Stations } from "@/components/stats-Stations";
import { Grades } from "@/components/stats-Grades";
import { DataQuality } from "@/components/stats-DataQuality";
import ReadWarningBanner from "@/components/ReadWarningBanner";
import {
  type RangeKey,
  type SeriesPoint,
  bucketByYear,
  costBarWindow,
  describeMissingDistance,
  describeTrend,
  latestTrustedEfficiency,
  monthsSpanned,
  number,
  plottedPriceAverage,
  plottedPriceValue,
  priceSeriesSelection,
  rangeCutoffDate,
  rangeOption,
  selectIndices,
  shortDate,
  sliceRange,
  trimEmptyBuckets,
} from "@/components/stats-utils";
import { formatNumber } from "@/utils/localeNumber";
import { useFuel } from "@/context/FuelContext";
import { type BarDatum, formatTick } from "@/components/charts";
import {
  bucketByMonth,
  computeStats,
  computeOwnership,
  type DerivedFillUp,
  findDuplicateFillUps,
  isFutureDated,
  stationPriceHistory,
  stationPriceTrend,
  summariseGrades,
  summariseStations,
} from "@/utils/analytics";
import { computeForecast } from "@/utils/forecast";
import { isSameLocalDay, isSuspiciousReading } from "@/utils/displayRules";
import { useSettings } from "@/context/SettingsContext";
import { useMoney } from "@/hooks/useMoney";
import {
  convertVolume,
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  volumeLabel,
} from "@/utils/units";
import { totalCo2Kg } from "@/utils/co2";
import { useTheme } from "@/theme";

/** Stable identity, so passing "nothing" does not defeat the chart's memo. */
const NO_ANOMALIES = new Set<number>();

/**
 * Points drawn per series. Above this the line is denser than the phone is
 * wide, and every point is a native view.
 */
const MAX_SERIES_POINTS = 60;

/** Monthly buckets stop being legible well before this. */
const YEARS_BEFORE_BUCKETS_BY_YEAR = 18;

function StatCell({ children }: { children: React.ReactNode }) {
  return <View style={styles.cell}>{children}</View>;
}

/**
 * Where the anomalies fall in a *plotted* series, not in the chain.
 *
 * The chart marks points by their index in the array it was handed, and the
 * arrays handed over are strided subsets of the chain — so a chain index would
 * mark whichever unrelated point happens to sit at that position, or, once the
 * thinning kicks in, nothing at all. The real anomaly, 700 records in, is
 * plotted as point 34.
 */
function anomalyPointsIn(
  indices: readonly number[],
  chain: DerivedFillUp[],
): Set<number> {
  const set = new Set<number>();
  indices.forEach((chainIndex, plottedIndex) => {
    // Suspicious only: a reset is flagged in the chain but is correct data,
    // so it is never marked as a point that should not be trusted.
    const entry = chain[chainIndex];
    if (entry && isSuspiciousReading(entry)) set.add(plottedIndex);
  });
  return set;
}

/** "18 readings", or an honest note when some of them could not be measured. */
function describeSeries(points: SeriesPoint[], unit: string): string {
  const measured = points.filter((p) => p.value !== null).length;
  if (points.length === 0) return "Nothing in this range";
  if (measured === 0) return `No ${unit} readings in this range`;
  if (measured < points.length) {
    return `${number(measured)} of ${number(points.length)} shown have a reading`;
  }
  return `${number(measured)} reading${measured === 1 ? "" : "s"}`;
}

export default function StatsScreen() {
  const theme = useTheme();
  const { top, scrollTop, scrollBottom, scrollProps } = useScreenInsets();
  const router = useRouter();

  const { chain, stats, loading } = useFuel();
  const {
    unitSystem,
    kgPerLitre,
    activeVehicle,
    activeVehicleId,
    maintenanceRecords,
  } = useSettings();

  // Every price on this screen goes through these, so switching currency in
  // Settings re-renders all of it in the user's own currency rather than the
  // dollar the app used to assume.
  const { format, formatCompact, formatUnit } = useMoney();

  const [range, setRange] = useState<RangeKey>("1y");
  // One stable instant per render pass: a range boundary that moved between
  // two renders of the same screen would put a fill-up in one chart and out
  // of the next. Refreshed when the screen regains focus, though — tab
  // screens stay mounted, so a mount-only instant left the next day's
  // fill-up "dated in the future" and every range a day stale.
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      // Only a new local day replaces the instant: on the same day every
      // answer is unchanged, and a fresh timestamp would invalidate every
      // memo below for nothing.
      const candidate = Date.now();
      setNow((prev) => (isSameLocalDay(prev, candidate) ? prev : candidate));
    }, []),
  );

  const eff = efficiencyLabel(unitSystem);
  const dist = distanceLabel(unitSystem);
  const vol = volumeLabel(unitSystem);
  const higherIsBetter = isHigherBetter(unitSystem);
  const rangeTitle = rangeOption(range).title;
  const rangePhrase = rangeOption(range).full.toLowerCase();

  // ── The one derivation everything else reads from ────────────────────────
  const rangeChain = useMemo(
    () => sliceRange(chain, range, now),
    [chain, range, now],
  );

  const rangeStats = useMemo(
    () => computeStats(rangeChain, unitSystem, now),
    [rangeChain, unitSystem, now],
  );

  // Emissions are a function of litres burned, and `rangeStats.totalVolume` is
  // already in the display unit system — so it is converted to litres here,
  // exactly once, and never read as litres directly. Converting it a second
  // time from each record's *stored* system is the same figure off by 3.79x
  // for anyone who logged gallons and then switched the app to metric, which
  // is a plausible-looking wrong number rather than an obvious one.
  //
  // totalCo2Kg, not a second copy of the calculation: it sums the litres
  // each record already carries, which is the figure the emission factor
  // applies to. The version it replaces re-derived litres from the
  // display-unit volume at the call site -- the same calculation, one step
  // away from the double-conversion bug the litres field exists to prevent.
  const co2Kg = useMemo(
    () => totalCo2Kg(rangeChain, kgPerLitre),
    [rangeChain, kgPerLitre],
  );

  const stations = useMemo(
    // No limit, because the ranking that matters is by unit price and the
    // library's cut is by volume: truncating to any number of the biggest
    // stations first would quietly drop the cheap station the user is
    // being told to find, whenever it ranks below the cut by volume. The
    // card caps what it renders instead: a handful of priced stations, and
    // a capped few of the unpriced ones with the rest counted.
    () => summariseStations(rangeChain, Number.POSITIVE_INFINITY),
    [rangeChain],
  );

  /**
   * The vehicle's tank capacity, in display units.
   *
   * `tankSize` is stored with its own unit tag, exactly like an odometer
   * reading, so it has to be converted rather than read. Until now it was
   * captured, validated, stored, exported and never read at all.
   */
  const tankCapacity = useMemo(() => {
    if (activeVehicle?.tankSize === undefined) return null;
    return convertVolume(
      activeVehicle.tankSize,
      activeVehicle.tankSizeUnit ?? unitSystem,
      unitSystem,
    );
  }, [activeVehicle, unitSystem]);

  /**
   * The price trend of each station in the range.
   *
   * A station's average says what it costs; its trend says whether that is
   * getting worse. Both are worth knowing when the question is "where should
   * I fill up?", and the data is already collected.
   */
  const stationTrends = useMemo(() => {
    const map = new Map<string, ReturnType<typeof stationPriceTrend>>();
    for (const station of stations) {
      map.set(station.station, stationPriceTrend(stationPriceHistory(rangeChain, station.station)));
    }
    return map;
  }, [stations, rangeChain]);

  const trendFor = useCallback(
    (station: string) => stationTrends.get(station) ?? null,
    [stationTrends],
  );

  // The fuel-grade rollup. It was implemented and tested from the start
  // and displayed nowhere -- the grade was captured on every fill-up,
  // grouped, priced, and then thrown away.
  const grades = useMemo(() => summariseGrades(rangeChain), [rangeChain]);

  const rangeRecords = useMemo(() => {
    const days = rangeOption(range).days;
    const owned = maintenanceRecords.filter(
      (r) => r.vehicleId === activeVehicleId,
    );
    if (days === null) return owned;
    // The SAME calendar-day cutoff the fill-ups are filtered by. These two
    // populations are added together by the ownership card, so they have to
    // mean the same range — a fill-up dated on the boundary day was excluded
    // while a service dated on it was included, and the card then divided
    // one population by the other.
    const cutoff = rangeCutoffDate(days, now);
    return owned.filter((r) => r.date >= cutoff);
  }, [maintenanceRecords, activeVehicleId, range, now]);

  const ownership = useMemo(
    () => computeOwnership(rangeChain, rangeRecords),
    [rangeChain, rangeRecords],
  );

  // A forecast is a prediction, not a range statistic: it is computed from
  // the full history even when the screen is showing a slice, so a 30-day
  // range holding one fill-up does not report "log two fill-ups" over
  // years of history.
  const forecast = useMemo(
    () => computeForecast(chain, now, tankCapacity),
    [chain, now, tankCapacity],
  );

  // Suspicious readings only. A reset is flagged in the chain with its own
  // reason and is correct data; counting it under "readings look wrong" and
  // inviting the user to fix it would be a lie about a right reading.
  const anomalies = useMemo(
    () => rangeChain.filter((d) => isSuspiciousReading(d)),
    [rangeChain],
  );

  // Fill-ups that look like the same entry recorded twice, and ones dated
  // in the future. Neither is deleted automatically -- the user decides.
  const duplicates = useMemo(
    () => findDuplicateFillUps(rangeChain),
    [rangeChain],
  );

  // The record id rides along: two fill-ups dated the same future day must
  // not collide on a date-only list key.
  const futureDated = useMemo(
    () =>
      rangeChain
        .filter((d) => isFutureDated(d.fillUp.date, now))
        .map((d) => ({ id: d.fillUp.id, date: d.fillUp.date })),
    [rangeChain, now],
  );

  const anomalyIndices = useMemo(() => {
    const set = new Set<number>();
    rangeChain.forEach((d, i) => {
      if (isSuspiciousReading(d)) set.add(i);
    });
    return set;
  }, [rangeChain]);

  // ── Series ───────────────────────────────────────────────────────────────

  const economyIndices = useMemo(
    () => selectIndices(rangeChain.length, MAX_SERIES_POINTS, anomalyIndices),
    [rangeChain, anomalyIndices],
  );

  const economyAnomalies = useMemo(
    () => anomalyPointsIn(economyIndices, rangeChain),
    [economyIndices, rangeChain],
  );

  const economyPoints = useMemo<SeriesPoint[]>(
    () =>
      economyIndices.map((i) => {
        const d = rangeChain[i];
        return {
          label: shortDate(d.fillUp.date),
          value: d.efficiency,
          valueText:
            d.efficiency === null
              ? "No reading for this tank"
              : `${number(d.efficiency, 1)} ${eff}`,
          detail:
            d.distance === null
              ? "Nothing to measure against yet"
              : `${number(d.distance)} ${dist} on ${number(d.consumed, 1)} ${vol}`,
          date: d.fillUp.date,
        };
      }),
    [economyIndices, rangeChain, eff, dist, vol],
  );

  // The price chart plots the population its average averages: full tanks,
  // falling back to every fill-up only when the range holds no full tank.
  // Plotting partials against an average that ignores them drew a line
  // sitting persistently off its own dashed reference.
  const pricePopulation = useMemo(() => priceSeriesSelection(rangeChain), [rangeChain]);

  // Thinning priorities are positions in the plotted population, not chain
  // indices — a chain index handed to the stride would keep whichever
  // population slot happens to share that number.
  const pricePriority = useMemo(() => {
    const positionByChainIndex = new Map(
      pricePopulation.indices.map((chainIndex, position) => [chainIndex, position]),
    );
    const set = new Set<number>();
    for (const chainIndex of anomalyIndices) {
      const position = positionByChainIndex.get(chainIndex);
      if (position !== undefined) set.add(position);
    }
    return set;
  }, [pricePopulation, anomalyIndices]);

  const pricePositions = useMemo(
    () =>
      selectIndices(pricePopulation.indices.length, MAX_SERIES_POINTS, pricePriority),
    [pricePopulation, pricePriority],
  );

  // Chain indices again, so each plotted point reads the record it stands for.
  const priceIndices = useMemo(
    () => pricePositions.map((position) => pricePopulation.indices[position]),
    [pricePositions, pricePopulation],
  );

  // The anomalies are the priority set here too, because the cost chart below
  // plots this same thinning and has to be able to mark them: an anomaly that
  // the stride skipped is an anomaly the user cannot see was ever flagged.
  const costIndices = useMemo(
    () => selectIndices(rangeChain.length, MAX_SERIES_POINTS, anomalyIndices),
    [rangeChain, anomalyIndices],
  );

  const costAnomalies = useMemo(
    () => anomalyPointsIn(costIndices, rangeChain),
    [costIndices, rangeChain],
  );

  const pricePoints = useMemo<SeriesPoint[]>(
    () =>
      priceIndices.map((i) => {
        const d = rangeChain[i];
        const cost = Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0;
        // The price actually paid at this tank — the full tanks the selection
        // above kept, or every fill-up when the range holds no full tank. A
        // tank with no usable price (0, or not a number) is a gap, not a
        // point at zero: the average beside the line already excludes it.
        const price = plottedPriceValue(d);
        return {
          label: shortDate(d.fillUp.date),
          value: price,
          valueText: price === null ? "No price recorded" : `${formatUnit(price)} per ${vol}`,
          detail: `${number(d.volume, 1)} ${vol} · ${format(cost)} paid`,
          date: d.fillUp.date,
        };
      }),
    [priceIndices, rangeChain, vol, formatUnit, format],
  );

  /**
   * The money charged to each tank-to-tank interval, accumulated over the WHOLE
   * chain and then indexed at the range's offset.
   *
   * `distance` on a full tank is the odometer span since the previous full
   * tank, so it covers the fuel bought by that tank *and* by every partial in
   * between — which is exactly the set `consumed` sums. Charging only the full
   * tank's own cost against that distance understates every tank the user
   * topped up before.
   *
   * The accumulation deliberately starts outside the range. `rangeChain` is a
   * slice of a chain derived over the whole vehicle, so the first in-range full
   * tank's distance is measured from a full tank that fell outside it; seeding
   * `pending` at the slice boundary would drop the cost of the top-ups between
   * those two tanks while keeping their distance in the denominator. Partials
   * carry no distance, so they get no interval and the series shows a gap there,
   * as it already did.
   */
  const chainIntervalCost = useMemo(() => {
    const costs: (number | null)[] = [];
    let pending = 0;
    for (const d of chain) {
      pending += Number.isFinite(d.fillUp.totalCost) ? d.fillUp.totalCost : 0;
      if (d.isFullTank) {
        costs.push(pending);
        pending = 0;
      } else {
        costs.push(null);
      }
    }
    return costs;
  }, [chain]);

  // `sliceRange` is an order-preserving filter, so what it returns is always a
  // suffix of `chain` and the number dropped is exactly where it starts.
  const intervalCost = useMemo(
    () => chainIntervalCost.slice(chain.length - rangeChain.length),
    [chainIntervalCost, chain, rangeChain],
  );

  const distanceCostPoints = useMemo<SeriesPoint[]>(() => {
    // Where the range starts in the whole chain, so a point can be
    // explained against the history it was derived from: only the whole
    // chain knows whether a tank is its first full tank.
    const offset = chain.length - rangeChain.length;
    return costIndices.map((i) => {
      const d = rangeChain[i];
      const interval = intervalCost[i];
      const cost = interval === null || interval === undefined ? 0 : interval;
      const perDistance =
        d.distance !== null && d.distance > 0 ? cost / d.distance : null;
      return {
        label: shortDate(d.fillUp.date),
        value: perDistance,
        valueText:
          perDistance === null
            ? "No distance for this tank"
            : `${formatUnit(perDistance)} per ${dist}`,
        detail:
          d.distance === null
            ? d.isFullTank
              ? describeMissingDistance(chain, offset + i)
              : "A partial fill does not end an interval"
            : `${format(cost)} of fuel over ${number(d.distance)} ${dist}`,
        date: d.fillUp.date,
      };
    });
  }, [costIndices, rangeChain, intervalCost, chain, dist, formatUnit, format]);

  // ── Cost buckets ─────────────────────────────────────────────────────────

  const costBars = useMemo(() => {
    let data: BarDatum[];
    let unitWord: string;

    if (range === "all") {
      const months = monthsSpanned(rangeChain);
      if (months > YEARS_BEFORE_BUCKETS_BY_YEAR) {
        const years = trimEmptyBuckets(bucketByYear(rangeChain));
        data = years.map((y) => ({ label: y.label, value: y.cost }));
        unitWord = "year";
      } else {
        // Anchored at the newest record and sized to the span, so an old-only
        // history still bars every record instead of drawing empty buckets
        // for the months ending today.
        const window = costBarWindow(rangeChain, range, now);
        data = trimEmptyBuckets(bucketByMonth(rangeChain, window.count, window.anchor)).map(
          (b) => ({ label: b.label, value: b.cost }),
        );
        unitWord = "month";
      }
    } else {
      // Anchored at the later of now and the newest in-range record, sized to
      // cover the range and the span to its oldest record — a future-dated
      // record is in the spend total, so it must be in a bar too.
      const window = costBarWindow(rangeChain, range, now);
      data = trimEmptyBuckets(bucketByMonth(rangeChain, window.count, window.anchor)).map(
        (b) => ({ label: b.label, value: b.cost }),
      );
      unitWord = "month";
    }

    return {
      data,
      unitWord,
      captionValue: `${formatNumber(data.length)} ${unitWord}${data.length === 1 ? "" : "s"} shown`,
    };
  }, [range, rangeChain, now]);

  // ── Copy ─────────────────────────────────────────────────────────────────

  // A flagged newest measured reading is not ranked against the average:
  // latestTrustedEfficiency withholds it, and the caption falls back to the
  // plain count of readings below.
  const trend = useMemo(
    () =>
      describeTrend(
        latestTrustedEfficiency(rangeChain),
        stats.averageEfficiency,
        eff,
        higherIsBetter,
      ),
    [rangeChain, stats.averageEfficiency, eff, higherIsBetter],
  );

  const thinned = economyIndices.length < rangeChain.length;
  const economyCaption =
    trend === null
      ? `${rangePhrase} · ${describeSeries(economyPoints, eff)}`
      : `${rangePhrase} · ${trend.glyph} ${trend.text}`;

  // Each chart says when it was thinned, in terms of its own population: the
  // price chart's is the full tanks it kept, the cost chart's every record.
  const priceThinned = pricePositions.length < pricePopulation.indices.length;
  const priceShownNote = priceThinned
    ? ` · showing ${number(pricePositions.length)} of ${number(pricePopulation.indices.length)}`
    : "";
  const partialsLeftOut =
    pricePopulation.omittedPartials > 0
      ? ` · ${number(pricePopulation.omittedPartials)} partial fill-up${
          pricePopulation.omittedPartials === 1 ? "" : "s"
        } left out`
      : "";
  const costThinned = costIndices.length < rangeChain.length;
  const costShownNote = ` · showing ${number(costIndices.length)} of ${number(rangeChain.length)}`;

  // The dashed lifetime-average line exists only when there is an average to
  // draw; announcing it over a "—" value described a line that is not there.
  const priceCaption =
    stats.avgPricePerUnit === null
      ? `${rangePhrase} · no lifetime average yet${priceShownNote}${partialsLeftOut}`
      : `${rangePhrase} · dashed line is your lifetime average of ${formatUnit(
          stats.avgPricePerUnit,
        )}${priceShownNote}${partialsLeftOut}`;

  // Every average on this screen comes out of the one computeStats call above.
  // None of them is recomputed from the plotted points: an arithmetic mean of
  // per-tank ratios is a different number, and showing both would be drift.
  // The one exception is the price fallback below, where the range average is
  // null by construction (no full tank in range) yet priced partials are
  // plotted — there the readout averages the plotted population itself,
  // volume-weighted, rather than reporting no data over visible prices. The
  // Average price tile reads this same `priceAverageValue`, so the tile and
  // the readout cannot disagree exactly where the fallback applies.
  const economyAverage =
    rangeStats.averageEfficiency === null
      ? null
      : `${number(rangeStats.averageEfficiency, 1)} ${eff} average`;

  const plottedEntries = useMemo(
    () => pricePopulation.indices.map((i) => rangeChain[i]),
    [pricePopulation, rangeChain],
  );
  const fallbackPriceAverage = useMemo(
    () => plottedPriceAverage(plottedEntries),
    [plottedEntries],
  );
  const priceAverageValue =
    rangeStats.avgPricePerUnit === null
      ? fallbackPriceAverage
      : rangeStats.avgPricePerUnit;

  const priceAverage =
    priceAverageValue === null
      ? null
      : `${formatUnit(priceAverageValue)} average per ${vol}`;

  const distanceCostAverage =
    rangeStats.costPerDistance === null
      ? null
      : `${formatUnit(rangeStats.costPerDistance)} average per ${dist}`;

  const openHistory = useCallback(() => {
    router.push("/(tabs)/history");
  }, [router]);

  const showAllTime = useCallback(() => {
    setRange("all");
  }, []);

  // ── Render ───────────────────────────────────────────────────────────────


  if (loading && chain.length === 0) {
    return (
      <View
        style={[
          styles.container,
          styles.center,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <ActivityIndicator color={theme.colors.textTertiary} />
      </View>
    );
  }

  if (chain.length === 0) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <View style={[styles.fullBleed, { paddingTop: top }]}>
          <ReadWarningBanner />
          <EmptyState
            icon={iconName("bar-chart-2")}
            title={activeVehicle ? "Nothing to chart yet" : "No vehicle selected"}
            message={
              activeVehicle
                ? "Log your first fill-up with an odometer reading. Two full tanks is the point at which fuel economy becomes a real number rather than a guess."
                : "Add a vehicle and log a fill-up or two, and this screen will answer what your car really costs you to run."
            }
          />
          <View style={styles.emptyActions}>
            <Touchable
              onPress={() => router.push(activeVehicle ? "/log" : "/(tabs)/settings")}
              scaleOnPress={false}
              accessibilityRole="button"
              accessibilityLabel={activeVehicle ? "Log your first fill-up" : "Add a vehicle"}
              style={{
                borderRadius: theme.platform.controlRadius,
                minHeight: theme.platform.minTouch,
                paddingHorizontal: theme.space.xl,
                justifyContent: "center",
              }}
            >
              <Text style={[theme.type.callout, { color: theme.colors.primary }]}>
                {activeVehicle ? "Log your first fill-up" : "Add a vehicle"}
              </Text>
            </Touchable>
          </View>
        </View>
      </View>
    );
  }

  if (rangeChain.length === 0) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <ScrollView
          {...scrollProps}
          contentContainerStyle={[
            styles.scroll,
            {
              paddingTop: scrollTop + theme.space.md,
              paddingBottom: scrollBottom + theme.space.xxxl,
            },
          ]}
        >
          <ReadWarningBanner />
          <RangeControl
            value={range}
            onChange={setRange}
            summary="No fill-ups in this range"
          />
          <Card style={styles.fullBleedCard}>
            <EmptyState
              icon="calendar"
              title={`Nothing in the ${rangePhrase}`}
              message={`You have ${number(chain.length)} fill-up${
                chain.length === 1 ? "" : "s"
              } on record, but none of them fall inside this range. Widen it, or log the fill-ups you are missing.`}
              action={
                <Touchable
                  onPress={showAllTime}
                  scaleOnPress={false}
                  accessibilityRole="button"
                  accessibilityLabel="Show all time"
                  style={{
                    borderRadius: theme.platform.controlRadius,
                    minHeight: theme.platform.minTouch,
                    paddingHorizontal: theme.space.xl,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={[theme.type.callout, { color: theme.colors.primary }]}
                  >
                    Show all time
                  </Text>
                </Touchable>
              }
            />
          </Card>
        </ScrollView>
      </View>
    );
  }

  const rangeSummary = `${number(rangeChain.length)} fill-up${
    rangeChain.length === 1 ? "" : "s"
  } · ${rangeTitle}`;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <ScrollView
        {...scrollProps}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: scrollTop + theme.space.md,
            paddingBottom: scrollBottom + theme.space.xxxl,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ReadWarningBanner />
        <RangeControl value={range} onChange={setRange} summary={rangeSummary} />

        <Card>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            {rangeTitle}
          </Text>
          <View style={styles.grid}>
            <StatCell>
              <Stat
                value={
                  rangeStats.averageEfficiency === null
                    ? "—"
                    : number(rangeStats.averageEfficiency, 1)
                }
                unit={eff}
                label="Average economy"
                size="title3"
                caption={
                  rangeStats.averageEfficiency === null
                    ? "Needs two full tanks"
                    : trend === null
                      ? undefined
                      : trend.direction === "flat"
                        ? "Holding steady"
                        : `${trend.glyph} ${trend.improving ? "Improving" : "Worsening"}`
                }
                tone={trend === null ? "neutral" : trend.improving ? "good" : "bad"}
              />
            </StatCell>
            <StatCell>
              <Stat
                value={formatCompact(rangeStats.totalSpent)}
                label="Fuel spend"
                size="title3"
                caption={`${number(rangeStats.totalVolume, 1)} ${vol}`}
              />
            </StatCell>
            <StatCell>
              <Stat
                value={number(rangeStats.totalDistance)}
                unit={dist}
                label="Distance"
                size="title3"
                caption={`${number(rangeChain.length)} fill-up${
                  rangeChain.length === 1 ? "" : "s"
                }`}
              />
            </StatCell>
            <StatCell>
              <Stat
                value={formatUnit(rangeStats.costPerDistance)}
                unit={`per ${dist}`}
                label="Cost to run"
                size="title3"
                caption="Fuel only"
              />
            </StatCell>
            <StatCell>
              <Stat
                value={formatUnit(priceAverageValue)}
                unit={`per ${vol}`}
                label="Average price"
                size="title3"
              />
            </StatCell>
            <StatCell>
              <Stat
                value={
                  rangeStats.avgFillIntervalDays === null
                    ? "—"
                    : number(rangeStats.avgFillIntervalDays)
                }
                unit="days"
                label="Between tanks"
                size="title3"
              />
            </StatCell>
          </View>
        </Card>

        <Anomalies
          anomalies={anomalies}
          unitSystem={unitSystem}
          onReview={openHistory}
        />

        <DataQuality
          duplicates={duplicates}
          futureDated={futureDated}
          onReview={openHistory}
        />

        <SeriesChart
          title="Is my fuel economy getting worse?"
          caption={`${economyCaption}${
            thinned
              ? ` · showing ${number(economyIndices.length)} of ${number(rangeChain.length)}`
              : ""
          }`}
          points={economyPoints}
          color={theme.colors.primary}
          unit={eff}
          reference={
            stats.averageEfficiency === null
              ? null
              : {
                  value: stats.averageEfficiency,
                  label: `lifetime avg ${number(stats.averageEfficiency, 1)}`,
                }
          }
          anomalies={economyAnomalies}
          readingsLabel={describeSeries(economyPoints, eff)}
          averageText={economyAverage}
          emptyMessage="Fuel economy needs two full tanks to measure between. Log the next fill-up and the line starts here."
          // Miles per gallon is not money, so it keeps the chart's own
          // formatter. Saying so explicitly rather than inheriting a default
          // is what stops a future money series from borrowing the wrong one.
          formatValue={formatTick}
        />

        <CostBars
          title="What does a fill-up cost me?"
          caption={`Total spend by ${costBars.unitWord} · ${rangePhrase}`}
          data={costBars.data}
          captionValue={costBars.captionValue}
          emptyMessage="No spend recorded in this range."
        />

        <SeriesChart
          title="What do I pay per unit of fuel?"
          caption={priceCaption}
          points={pricePoints}
          color={theme.series[1]}
          unit={`per ${vol}`}
          reference={
            stats.avgPricePerUnit === null
              ? null
              : {
                  value: stats.avgPricePerUnit,
                  label: `avg ${formatUnit(stats.avgPricePerUnit)}`,
                }
          }
          anomalies={NO_ANOMALIES}
          readingsLabel={`${describeSeries(pricePoints, "price readings")}${partialsLeftOut}`}
          averageText={priceAverage}
          emptyMessage="Log a fill-up with the price per unit to see what you have been paying."
          // A price per unit: the same formatter as valueText above, so the
          // chart's own axis and tooltip cannot disagree with the readout.
          formatValue={formatUnit}
        />

        <SeriesChart
          title={`How much do I spend per ${dist}?`}
          caption={`What each full tank and the top-ups before it cost, over the distance between full tanks · ${rangePhrase}${
            costThinned ? costShownNote : ""
          }`}
          points={distanceCostPoints}
          color={theme.series[2]}
          unit={`per ${dist}`}
          // A ratio of totals — the same relationship this screen already
          // accepts on the economy chart, where the dashed line is a
          // distance-weighted mean rather than a mean of the plotted points.
          // The plotted intervals are disjoint and cover the same spend, so
          // the two agree the way a weighted mean agrees with its parts.
          reference={
            stats.costPerDistance === null
              ? null
              : {
                  value: stats.costPerDistance,
                  label: `lifetime avg ${formatUnit(stats.costPerDistance)}`,
                }
          }
          // Flagged here, unlike the price chart: this series divides by the
          // odometer gap, so a bad odometer reading does corrupt it.
          anomalies={costAnomalies}
          readingsLabel={describeSeries(distanceCostPoints, "cost readings")}
          averageText={distanceCostAverage}
          emptyMessage="This needs a full tank followed by another one, so there is a distance to divide the cost by."
          // Cost per unit of distance — money, same as above.
          formatValue={formatUnit}
        />

        <Grades grades={grades} unitSystem={unitSystem} />

        <Stations
          stations={stations}
          unitSystem={unitSystem}
          totalVolume={rangeStats.totalVolume}
          trendFor={trendFor}
        />

        <Ownership
          ownership={ownership}
          unitSystem={unitSystem}
          maintenanceCount={rangeRecords.length}
          distance={rangeStats.totalDistance}
          co2Kg={co2Kg}
        />

        <ForecastCard
          forecast={forecast}
          unitSystem={unitSystem}
          tankCapacity={tankCapacity}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  scroll: {
    paddingHorizontal: 16,
    gap: 16,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 16 },
  cell: { width: "50%", paddingVertical: 8, paddingRight: 8 },
  fullBleed: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  fullBleedCard: { marginTop: 16 },
  emptyActions: { alignItems: "center" },
});
