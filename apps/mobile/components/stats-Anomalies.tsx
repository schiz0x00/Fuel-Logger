import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button, Card } from "@/components/ui";
import { DecoIcon } from "@/components/stats-Deco";
import { longDate, number } from "@/components/stats-utils";
import type { DerivedFillUp } from "@/utils/analytics";
import { isSuspiciousReading } from "@/utils/displayRules";
import { efficiencyLabel, type UnitSystem } from "@/utils/units";
import { useTheme } from "@/theme";

const MAX_SHOWN = 4;

/**
 * "These readings do not add up."
 *
 * The chain flags a fill-up whose implied economy is wildly out of line with
 * this vehicle's own recent history — almost always a mistyped odometer or a
 * missed fill-up. Plotting one of those as data is a lie with a line through
 * it, so the chart marks it and this card names it, in words, with the date.
 *
 * Saying so is also the only honest way to keep it in the chart: the user can
 * decide whether it is a typo or a genuine tank, and either way they learn
 * where to look.
 */
function AnomaliesImpl({
  anomalies,
  unitSystem,
  onReview,
}: {
  anomalies: DerivedFillUp[];
  unitSystem: UnitSystem;
  onReview: () => void;
}) {
  const theme = useTheme();
  // Only history anomalies are "readings that look wrong". A reset is flagged
  // in the same chain but is correct data — counting it here would invite the
  // user to fix a reading that is right — so the count and list are filtered
  // here as well as by the caller.
  const suspicious = anomalies.filter((d) => isSuspiciousReading(d));
  if (suspicious.length === 0) return null;

  const eff = efficiencyLabel(unitSystem);
  const shown = suspicious.slice(-MAX_SHOWN);
  const hidden = suspicious.length - shown.length;

  return (
    <Card style={{ borderColor: theme.colors.warning }}>
      <View style={styles.header}>
        <DecoIcon name="alert-triangle" size={18} color={theme.colors.warning} />
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            {suspicious.length === 1
              ? "1 reading looks wrong"
              : `${number(suspicious.length)} readings look wrong`}
          </Text>
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            The economy figure implied by the odometer on these fill-ups does not
            match your car&rsquo;s history. A dropped digit or a missed fill-up
            does this.
          </Text>
        </View>
      </View>

      <View style={styles.list}>
        {shown.map((d) => (
          <View
            key={d.fillUp.id}
            style={[
              styles.row,
              {
                borderTopWidth: theme.platform.hairlineWidth,
                borderTopColor: theme.colors.separator,
              },
            ]}
          >
            <Text
              style={[theme.type.subhead, { color: theme.colors.text, flex: 1 }]}
              numberOfLines={1}
            >
              {longDate(d.fillUp.date)}
            </Text>
            <Text
              style={[theme.type.footnote, { color: theme.colors.textSecondary }]}
            >
              {d.efficiency === null
                ? "no economy figure"
                : `${number(d.efficiency, 1)} ${eff} shown`}
            </Text>
          </View>
        ))}
        {hidden > 0 ? (
          <Text
            style={[theme.type.caption, { color: theme.colors.textTertiary, marginTop: 8 }]}
          >
            and {number(hidden)} more in this range
          </Text>
        ) : null}
      </View>

      <View style={styles.action}>
        <Button
          label="Open History to fix the odometer"
          variant="secondary"
          icon="edit-3"
          onPress={onReview}
          fullWidth={false}
          accessibilityHint="Opens the fill-up list where you can edit the odometer reading"
        />
      </View>
    </Card>
  );
}

export const Anomalies = memo(AnomaliesImpl);

const styles = StyleSheet.create({
  header: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  headerText: { flex: 1, gap: 4 },
  list: { marginTop: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  action: { marginTop: 12, alignItems: "flex-start" },
});
