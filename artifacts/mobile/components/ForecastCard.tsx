import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, Stat } from "@/components/ui";
import { DecoIcon } from "@/components/stats-Deco";
import { number } from "@/components/stats-utils";
import { useMoney } from "@/hooks/useMoney";
import { distanceLabel, volumeLabel, type UnitSystem } from "@/utils/units";
import { formatDaysUntil, formatShortDate, type ForecastResult } from "@/utils/forecast";
import { forecastTone } from "@/utils/displayRules";
import { useTheme } from "@/theme";

// The tank level is a fraction; the percent formatter rounds it whole and
// gives the sign and digits the user's locale speaks, where a raw
// interpolated count would print Latin digits in every locale.
const PERCENT_0 = new Intl.NumberFormat(undefined, {
  style: "percent",
  maximumFractionDigits: 0,
});

/**
 * "When am I due next, and what will it cost?"
 *
 * The card states its own confidence rather than presenting two data points as
 * a plan. With one interval behind it, a projection is a guess, and the copy
 * says so.
 *
 * Props are unchanged from the version the dashboard renders, so this file can
 * be rebuilt on the design system without touching the screen that uses it.
 */
function ForecastCardImpl({
  forecast,
  unitSystem,
  tankCapacity,
}: {
  forecast: ForecastResult;
  unitSystem: UnitSystem;
  /** The vehicle's tank capacity in display units, or null if unknown. */
  tankCapacity: number | null;
}) {
  const theme = useTheme();
  const money = useMoney();
  const dist = distanceLabel(unitSystem);
  const vol = volumeLabel(unitSystem);

  if (!forecast.hasEnoughData) {
    return (
      <Card>
        <View style={styles.header}>
          <DecoIcon name="trending-up" size={18} color={theme.colors.textTertiary} />
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            When is the next fill-up?
          </Text>
        </View>
        <Text
          style={[
            theme.type.subhead,
            { color: theme.colors.textSecondary, marginTop: 8 },
          ]}
        >
          Log two fill-ups with odometer readings and this projects the next one
          from how you actually drive.
        </Text>
      </Card>
    );
  }

  // An unknown date is neutral, never the "not due" green: with only partial
  // fill-ups logged there is no tank interval to count down from, and the
  // copy below says what is needed rather than implying all is well.
  const tone = forecastTone(forecast.daysUntilNextFillUp);
  const dateUnknown = forecast.daysUntilNextFillUp === null;
  // A null countdown alongside a measured tank interval can only mean the
  // last full tank is dated in the future — the interval itself proves two
  // full tanks exist. Naming the partials case there would blame the wrong
  // records, and the hero already shows no date rather than one before it.
  let headerCaption = "Based on how often you fill up";
  if (dateUnknown && forecast.avgFillUpIntervalDays !== null) {
    headerCaption =
      "The last full tank is dated in the future — no next date can be projected yet";
  } else if (dateUnknown) {
    headerCaption =
      "Full tanks are needed for this estimate — a partial fill-up does not end a tank";
  } else if (forecast.nextFillUpDate) {
    headerCaption = `Around ${formatShortDate(forecast.nextFillUpDate)}`;
  }

  return (
    <Card>
      <View style={styles.header}>
        <DecoIcon name="trending-up" size={18} color={theme.colors.textTertiary} />
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            When is the next fill-up?
          </Text>
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            {headerCaption}
          </Text>
        </View>
      </View>

      <View style={styles.hero}>
        <View style={styles.heroMain}>
          <Stat
            value={formatDaysUntil(forecast.daysUntilNextFillUp)}
            label="Next fill-up"
            tone={tone}
            size="title2"
          />
        </View>
        {forecast.estimatedCost !== null ? (
          <View
            style={[
              styles.badge,
              { backgroundColor: theme.colors.selected, borderRadius: theme.radius.md },
            ]}
          >
            <Text style={[theme.type.title3, { color: theme.colors.primary }]}>
              {money.format(forecast.estimatedCost)}
            </Text>
            <Text style={[theme.type.micro, { color: theme.colors.textSecondary }]}>
              ESTIMATED
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.stats}>
        {forecast.avgDailyDistance !== null ? (
          <View style={styles.statCell}>
            <Stat
              value={number(forecast.avgDailyDistance, 1)}
              unit={dist}
              label="Per day"
              size="callout"
            />
          </View>
        ) : null}
        {forecast.avgFillUpIntervalDays !== null ? (
          <View style={styles.statCell}>
            <Stat
              value={number(forecast.avgFillUpIntervalDays)}
              unit="days"
              label="Between tanks"
              size="callout"
            />
          </View>
        ) : null}
        {forecast.estimatedVolume !== null ? (
          <View style={styles.statCell}>
            <Stat
              value={number(forecast.estimatedVolume, 1)}
              unit={vol}
              label="Usual fill"
              size="callout"
            />
          </View>
        ) : null}
      </View>

      {forecast.fuelLevel !== null && tankCapacity !== null ? (
        <View
          style={[
            styles.tankRow,
            {
              backgroundColor: theme.colors.fill,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <View style={styles.tankText}>
            <Text style={[theme.type.subhead, { color: theme.colors.text }]}>
              {`About ${PERCENT_0.format(forecast.fuelLevel)} of the tank left`}
            </Text>
            <Text
              style={[
                theme.type.caption,
                { color: theme.colors.textSecondary },
              ]}
            >
              {forecast.rangeRemaining !== null
                ? `That is roughly ${number(forecast.rangeRemaining)} ${dist} of range, from a ${number(
                    tankCapacity,
                    1,
                  )} ${vol} tank.`
                : `A full tank is ${number(tankCapacity, 1)} ${vol}.`}
            </Text>
          </View>
        </View>
      ) : null}

      <Text
        style={[
          theme.type.caption,
          { color: theme.colors.textTertiary, marginTop: 12 },
        ]}
      >
        {forecast.confidence === 2
          ? "Projected from your measured full-tank history."
          : "An early estimate — it will firm up as you log more full tanks."}
      </Text>
    </Card>
  );
}

export default memo(ForecastCardImpl);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headerText: { flex: 1, gap: 2 },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    gap: 12,
  },
  heroMain: { flex: 1 },
  badge: { paddingHorizontal: 14, paddingVertical: 10, alignItems: "center", gap: 2 },
  stats: { flexDirection: "row", marginTop: 16, gap: 12 },
  statCell: { flex: 1 },
  tankRow: { marginTop: 16, padding: 12, gap: 2 },
  tankText: { gap: 2 },
});
