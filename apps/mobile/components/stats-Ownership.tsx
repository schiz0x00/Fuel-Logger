import React, { memo, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, Stat } from "@/components/ui";
import { DecoIcon } from "@/components/stats-Deco";
import { number } from "@/components/stats-utils";
import { useMoney } from "@/hooks/useMoney";
import { co2ToEquivKm, co2ToTrees, formatCo2 } from "@/utils/co2";
import type { OwnershipCost } from "@/utils/analytics";
import { distanceLabel, kmToMiles, type UnitSystem } from "@/utils/units";
import { useTheme } from "@/theme";

/**
 * "What does the car really cost me?"
 *
 * Fuel is only half of what a car costs, and a fuel app that stops at the
 * petrol pump answers the wrong question. This adds the service history to the
 * same denominator — distance driven — so the two are comparable.
 *
 * The split bar is a part-to-whole with two parts and a 2px gap, so the
 * boundary reads as a boundary. Both segments are labelled in text underneath;
 * the colours are reinforcement.
 */
function OwnershipImpl({
  ownership,
  unitSystem,
  maintenanceCount,
  distance,
  co2Kg,
}: {
  ownership: OwnershipCost;
  unitSystem: UnitSystem;
  /** Service records inside the range — a zero here means "not recorded". */
  maintenanceCount: number;
  distance: number;
  /** CO₂ from the same fuel, reported next to the money rather than as a chart. */
  co2Kg: number;
}) {
  const theme = useTheme();
  const { format, formatUnit } = useMoney();
  const dist = distanceLabel(unitSystem);
  const per = `per ${dist}`;

  // The emission factor is per kilometre, so the equivalent distance comes
  // back in kilometres and is converted to the display unit. It used to be
  // printed with a hardcoded "km", so a US user was told their emissions
  // equalled "the same as driving 4,200 km in an average car" while the
  // sentence above them was in miles.
  const equivDistance = useMemo(
    () =>
      unitSystem === "metric"
        ? co2ToEquivKm(co2Kg)
        : kmToMiles(co2ToEquivKm(co2Kg)),
    [co2Kg, unitSystem],
  );

  if (ownership.totalPerDistance === null) {
    return (
      <Card>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={[theme.type.headline, { color: theme.colors.text }]}>
              What does the car really cost me?
            </Text>
            <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
              Fuel plus servicing, per {dist}
            </Text>
          </View>
          <DecoIcon name="tool" size={18} color={theme.colors.textTertiary} />
        </View>
        <Text
          style={[
            theme.type.subhead,
            { color: theme.colors.textSecondary, marginTop: 12 },
          ]}
        >
          {ownership.fuel > 0
            ? `You have spent ${format(ownership.fuel)} on fuel, but there is no distance between two readings yet, so there is nothing to divide it by.`
            : "Log a fill-up with an odometer reading to start this."}
        </Text>
      </Card>
    );
  }

  const fuelShare = ownership.total > 0 ? ownership.fuel / ownership.total : 0;
  const maintShare = ownership.total > 0 ? ownership.maintenance / ownership.total : 0;

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            What does the car really cost me?
          </Text>
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            Fuel plus servicing, per {dist}
          </Text>
        </View>
        <DecoIcon name="tool" size={18} color={theme.colors.textTertiary} />
      </View>

      <View style={styles.barRow}>
        <View
          style={styles.barTrack}
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{
            min: 0,
            max: 100,
            now: Math.round(fuelShare * 100),
          }}
          accessibilityLabel={`Of ${format(ownership.total)} total running cost, ${number(
            Math.round(fuelShare * 100),
          )} percent is fuel and ${number(
            Math.round(maintShare * 100),
          )} percent is servicing.`}
        >
          <View
            style={[
              styles.barSegment,
              {
                flexGrow: Math.max(fuelShare, 0.001),
                backgroundColor: theme.colors.primary,
                borderTopLeftRadius: theme.radius.sm,
                borderBottomLeftRadius: theme.radius.sm,
              },
            ]}
          />
          {maintShare > 0 ? (
            <View
              style={[
                styles.barSegment,
                {
                  flexGrow: maintShare,
                  backgroundColor: theme.colors.info,
                  borderTopRightRadius: theme.radius.sm,
                  borderBottomRightRadius: theme.radius.sm,
                },
              ]}
            />
          ) : null}
        </View>
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View
            style={[styles.swatch, { backgroundColor: theme.colors.primary }]}
          />
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            Fuel {number(Math.round(fuelShare * 100))}%
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View
            style={[styles.swatch, { backgroundColor: theme.colors.info }]}
          />
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            Servicing {number(Math.round(maintShare * 100))}%
          </Text>
        </View>
      </View>

      <View style={styles.stats}>
        <View style={styles.statCell}>
          <Stat
            value={formatUnit(ownership.totalPerDistance)}
            unit={per}
            label="Total"
            size="title3"
          />
        </View>
        <View style={styles.statCell}>
          <Stat
            value={formatUnit(ownership.fuelPerDistance ?? 0)}
            unit={per}
            label="Fuel"
            size="title3"
          />
        </View>
        <View style={styles.statCell}>
          <Stat
            value={formatUnit(ownership.maintenancePerDistance ?? 0)}
            unit={per}
            label="Servicing"
            size="title3"
          />
        </View>
      </View>

      <Text
        style={[theme.type.caption, { color: theme.colors.textTertiary, marginTop: 12 }]}
      >
        {maintenanceCount > 0
          ? `${format(ownership.total)} in total over ${number(distance)} ${dist}, including ${number(maintenanceCount)} service record${
              maintenanceCount === 1 ? "" : "s"
            }.`
          : `No servicing recorded in this range, so this is fuel only. Add what the car costs to keep and it will appear here.`}
      </Text>

      <Text
        style={[theme.type.caption, { color: theme.colors.textTertiary, marginTop: 4 }]}
      >
        {co2Kg > 0
          ? `Burning that fuel put about ${formatCo2(co2Kg)} of CO₂ into the air — roughly ${number(
              co2ToTrees(co2Kg),
              0,
            )} trees' worth for a year, or the same as driving ${number(
              equivDistance,
            )} ${dist} in an average car.`
          : "No emissions estimated yet — log a fill-up to see the equivalent in trees and driving distance."}
      </Text>
    </Card>
  );
}

export const Ownership = memo(OwnershipImpl);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headerText: { flex: 1, gap: 2 },
  barRow: { marginTop: 16 },
  barTrack: {
    flexDirection: "row",
    height: 12,
    gap: 4,
    borderRadius: 8,
    overflow: "hidden",
  },
  barSegment: { height: "100%" },
  legend: { flexDirection: "row", gap: 16, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  stats: { flexDirection: "row", marginTop: 16, gap: 12 },
  statCell: { flex: 1 },
});
