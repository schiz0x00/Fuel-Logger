import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, EmptyState } from "@/components/ui";
import { DecoIcon, iconName } from "@/components/stats-Deco";
import {
  number,
  pricedEntryAccessibilityLabel,
  rankedRowsWithLast,
  shownWithOverflow,
} from "@/components/stats-utils";
import { useMoney } from "@/hooks/useMoney";
import type { StationPriceTrend, StationSummary } from "@/utils/analytics";
import { hasPrice, partitionPricedEntries } from "@/utils/pricedEntries";
import { volumeLabel, type UnitSystem } from "@/utils/units";
import { useTheme } from "@/theme";

/**
 * "Where do I fill up?"
 *
 * The station field is captured on every fill-up and then never used again;
 * this is the payoff. It is a comparison, not a chart — two stations differing
 * by $0.09 a gallon is a sentence, not a shape.
 *
 * Every judgement is spelled out in words ("Cheapest", "Most expensive",
 * "$0.09 more per gallon") with a glyph beside it as reinforcement. A red/green
 * pair as the sole signal is unreadable for roughly one man in twelve, and this
 * list is read while standing in a forecourt.
 */
function StationsImpl({
  stations,
  unitSystem,
  totalVolume,
  trendFor,
}: {
  stations: StationSummary[];
  unitSystem: UnitSystem;
  /** Volume in range, used to turn a per-unit gap into money. */
  totalVolume: number;
  /**
   * The price trend of a station, or null when it has no history to judge.
   *
   * A station's average says what it costs. Its trend says whether that is
   * getting worse -- which is the question a user is really asking when
   * they compare two stations, because a station that is climbing will pass
   * the other one in a few months.
   */
  trendFor: (station: string) => StationPriceTrend | null;
}) {
  const theme = useTheme();
  const { formatCompact, formatUnit } = useMoney();
  const vol = volumeLabel(unitSystem);
  const unitWord = unitSystem === "imperial" ? "gallon" : "litre";

  if (stations.length === 0) {
    return (
      <Card>
        <Text
          style={[
            theme.type.headline,
            { color: theme.colors.text, marginBottom: 4 },
          ]}
        >
          Where do I fill up?
        </Text>
        <EmptyState
          icon={iconName("map-pin")}
          title="No station names yet"
          message={`Add the station when you log a fill-up and this compares what each one charges you per ${vol}.`}
        />
      </Card>
    );
  }

  // A station whose fill-ups all lack a price reports an average of 0, which
  // is no price at all — ranking it would crown it the cheapest for having
  // no price recorded. It is listed below the priced stations, without a
  // price, and the verdict is between priced stations only.
  const { priced, unpriced } = partitionPricedEntries(stations);
  const ranked = [...priced].sort((a, b) => a.avgPricePerUnit - b.avgPricePerUnit);
  const cheapest = ranked[0];
  const dearest = ranked[ranked.length - 1];
  const gap =
    cheapest === dearest ? 0 : dearest.avgPricePerUnit - cheapest.avgPricePerUnit;
  const potential = Math.max(0, gap * totalVolume);
  // The dearest station is appended after the top five, at its real rank:
  // the verdict below names it, so a list that cut it would announce a
  // comparison against a station nowhere on the card.
  // The unpriced block is capped like the anomalies card's list: a priceless
  // import can name dozens of stations, and rendering every one buried the
  // priced comparison under rows that all say the same thing. The first few
  // stay named; the rest are owed one counted line below the list.
  const unpricedOverflow = shownWithOverflow(unpriced, 4);
  const displayRows = [
    ...rankedRowsWithLast(ranked, 5).map(({ item: station, rank }) => ({
      station,
      rank,
      priced: true,
    })),
    ...unpricedOverflow.shown.map((station) => ({
      station,
      rank: -1,
      priced: false,
    })),
  ];

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            Where do I fill up?
          </Text>
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            {ranked.length === 0
              ? "No price recorded at these stations yet"
              : ranked.length > 5
                ? `${number(ranked.length)} stations compared, cheapest first`
                : "Average unit price by station, cheapest first"}
          </Text>
        </View>
        <DecoIcon name="map-pin" size={18} color={theme.colors.textTertiary} />
      </View>

      <View style={styles.list}>
        {displayRows.map((row, i) => {
          const station = row.station;
          const stationPriced = hasPrice(station);
          const isCheapest = stationPriced && row.rank === 0;
          const isDearest =
            stationPriced && row.rank === ranked.length - 1 && ranked.length > 1;
          const trend = stationPriced ? trendFor(station.station) : null;
          // Only a TREND is reported. A difference that is no larger than the
          // variation in the history is noise, and calling it a rise would be
          // inventing a story about the user's money.
          const trendText =
            trend === null
              ? null
              : !trend.isTrend
                ? "price steady"
                : trend.change > 0
                  ? `${formatUnit(trend.change)} pricier than before`
                  : `${formatUnit(Math.abs(trend.change))} cheaper than before`;
          const volumeText =
            isCheapest || isDearest
              ? null
              : `${number(station.totalVolume, 1)} ${vol} bought`;
          const priceRangeText =
            stationPriced && station.count > 1
              ? `Price range ${formatUnit(station.lowestPrice)} to ${formatUnit(station.highestPrice)}`
              : null;
          return (
            <View
              key={station.station}
              style={[
                styles.stationRow,
                {
                  borderTopWidth: i === 0 ? 0 : theme.platform.hairlineWidth,
                  borderTopColor: theme.colors.separator,
                },
              ]}
            >
              <View style={styles.stationName}>
                <Text
                  style={[theme.type.body, { color: theme.colors.text }]}
                  numberOfLines={1}
                >
                  {station.station}
                </Text>
                <Text
                  style={[theme.type.caption, { color: theme.colors.textTertiary }]}
                >
                  {number(station.count)} fill-up{station.count === 1 ? "" : "s"}
                </Text>
              </View>
              <View
                style={styles.stationValue}
                accessible
                accessibilityRole="text"
                accessibilityLabel={pricedEntryAccessibilityLabel({
                  name: station.station,
                  priceText: stationPriced
                    ? formatUnit(station.avgPricePerUnit)
                    : null,
                  unitWord,
                  count: station.count,
                  kind: isCheapest ? "cheapest" : isDearest ? "dearest" : null,
                  priceRangeText,
                  volumeText,
                  trendText,
                })}
              >
                <Text
                  style={[theme.type.callout, { color: theme.colors.text }]}
                >
                  {stationPriced
                    ? formatUnit(station.avgPricePerUnit)
                    : "no price recorded"}
                </Text>
                <Text
                  style={[
                    theme.type.micro,
                    {
                      color: isCheapest
                        ? theme.colors.good
                        : isDearest
                          ? theme.colors.warning
                          : theme.colors.textTertiary,
                    },
                  ]}
                >
                  {isCheapest
                    ? "▼ cheapest"
                    : isDearest
                      ? "▲ highest"
                      : `${number(station.totalVolume, 1)} ${vol} bought`}
                </Text>
                {stationPriced && station.count > 1 ? (
                  <Text
                    style={[
                      theme.type.micro,
                      { color: theme.colors.textTertiary },
                    ]}
                  >
                    {`${formatUnit(station.lowestPrice)}–${formatUnit(
                      station.highestPrice,
                    )} range`}
                  </Text>
                ) : null}
                {trendText !== null ? (
                  <Text
                    style={[
                      theme.type.micro,
                      {
                        color:
                          trend === null || !trend.isTrend
                            ? theme.colors.textTertiary
                            : trend.change > 0
                              ? theme.colors.warning
                              : theme.colors.good,
                      },
                    ]}
                  >
                    {trendText}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
        {unpricedOverflow.hiddenCount > 0 ? (
          <Text
            style={[theme.type.caption, { color: theme.colors.textTertiary, marginTop: 8 }]}
          >
            and {number(unpricedOverflow.hiddenCount)} more with no price recorded
          </Text>
        ) : null}
      </View>

      {gap > 0 ? (
        <View
          style={[
            styles.verdict,
            { backgroundColor: theme.colors.fill, borderRadius: theme.radius.md },
          ]}
        >
          <Text
            style={[theme.type.subhead, { color: theme.colors.text }]}
          >
            {cheapest.station} charges {formatUnit(gap)} less per {vol} than{" "}
            {dearest.station}.
          </Text>
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            {totalVolume > 0
              ? `Had all ${number(totalVolume, 1)} ${vol} of this range been bought at the dearer price, that is ${formatCompact(
                  potential,
                )} more.`
              : "Switching the bulk of your fill-ups to the cheaper one would put that difference back in your pocket."}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export const Stations = memo(StationsImpl);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headerText: { flex: 1, gap: 2 },
  list: { marginTop: 12 },
  stationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  stationName: { flex: 1, gap: 1 },
  stationValue: { alignItems: "flex-end", gap: 1 },
  verdict: { marginTop: 12, padding: 12, gap: 4 },
});
