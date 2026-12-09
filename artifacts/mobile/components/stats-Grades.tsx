import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, EmptyState } from "@/components/ui";
import { DecoIcon, iconName } from "@/components/stats-Deco";
import { number } from "@/components/stats-utils";
import { useMoney } from "@/hooks/useMoney";
import type { FuelGrade } from "@/types";
import { hasPrice, partitionPricedEntries } from "@/utils/pricedEntries";
import { volumeLabel, type UnitSystem } from "@/utils/units";
import { useTheme } from "@/theme";

/**
 * "Which grade am I paying more for?"
 *
 * The fuel grade was captured on every fill-up since the beginning, and the
 * rollup that groups fill-ups by grade has been implemented and tested since
 * then — but no screen displayed it. The data was collected, grouped,
 * priced, and then thrown away.
 *
 * It is worth showing, because the answer is actionable in a way the
 * station card is not: a driver who puts regular in and premium in by
 * habit, and finds out premium costs 40 cents more a gallon, can change
 * what they put in. The station card tells you where to go; this tells you
 * what to ask for.
 *
 * As everywhere else in this app, every judgement is in words. The cheapest
 * grade is named, and the gap is given as money per unit, not as a colour.
 */

const GRADE_LABEL: Record<FuelGrade, string> = {
  regular: "Regular",
  midgrade: "Mid-grade",
  premium: "Premium",
  diesel: "Diesel",
  e85: "E85",
};

export interface GradeSummary {
  grade: FuelGrade;
  count: number;
  totalVolume: number;
  avgPricePerUnit: number;
}

function GradesImpl({
  grades,
  unitSystem,
}: {
  grades: GradeSummary[];
  unitSystem: UnitSystem;
}) {
  const theme = useTheme();
  const { formatUnit } = useMoney();
  const vol = volumeLabel(unitSystem);

  if (grades.length === 0) {
    return (
      <Card>
        <Text
          style={[
            theme.type.headline,
            { color: theme.colors.text, marginBottom: 4 },
          ]}
        >
          Which grade costs you more?
        </Text>
        <EmptyState
          icon={iconName("droplet")}
          title="No grades recorded yet"
          message={`Choose the grade when you log a fill-up and this compares what each one costs you per ${vol}.`}
        />
      </Card>
    );
  }

  // A grade whose fill-ups all lack a price reports an average of 0, which
  // is no price at all — ranking it would crown it the cheapest for having
  // no price recorded. It is listed below the priced grades, without a
  // price, and the verdict is between priced grades only.
  const { priced, unpriced } = partitionPricedEntries(grades);
  const ranked = [...priced].sort((a, b) => a.avgPricePerUnit - b.avgPricePerUnit);
  const cheapest = ranked[0];
  const dearest = ranked[ranked.length - 1];
  const gap =
    cheapest === dearest ? 0 : dearest.avgPricePerUnit - cheapest.avgPricePerUnit;
  const displayRows = [
    ...ranked.map((grade, rank) => ({ grade, rank, priced: true })),
    ...unpriced.map((grade) => ({ grade, rank: -1, priced: false })),
  ];

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            Which grade costs you more?
          </Text>
          <Text style={[theme.type.caption, { color: theme.colors.textSecondary }]}>
            {ranked.length === 0
              ? "No price recorded for these grades yet"
              : "Average unit price by grade, cheapest first"}
          </Text>
        </View>
        <DecoIcon name={iconName("droplet")} size={18} color={theme.colors.textTertiary} />
      </View>

      <View style={styles.list}>
        {displayRows.map((row, i) => {
          const grade = row.grade;
          const gradePriced = hasPrice(grade);
          const isCheapest = gradePriced && row.rank === 0;
          const isDearest =
            gradePriced && row.rank === ranked.length - 1 && ranked.length > 1;
          return (
            <View
              key={grade.grade}
              style={[
                styles.gradeRow,
                {
                  borderTopWidth: i === 0 ? 0 : theme.platform.hairlineWidth,
                  borderTopColor: theme.colors.separator,
                },
              ]}
            >
              <View style={styles.gradeName}>
                <Text
                  style={[theme.type.body, { color: theme.colors.text }]}
                  numberOfLines={1}
                >
                  {GRADE_LABEL[grade.grade]}
                </Text>
                <Text
                  style={[theme.type.caption, { color: theme.colors.textTertiary }]}
                >
                  {number(grade.count)} fill-up{grade.count === 1 ? "" : "s"} ·{" "}
                  {number(grade.totalVolume, 1)} {vol}
                </Text>
              </View>
              <View
                style={styles.gradeValue}
                accessible
                accessibilityRole="text"
                accessibilityLabel={
                  gradePriced
                    ? `${GRADE_LABEL[grade.grade]}: ${formatUnit(
                        grade.avgPricePerUnit,
                      )} per ${vol} across ${grade.count} fill-ups.${
                        isCheapest ? " Cheapest." : isDearest ? " Most expensive." : ""
                      }`
                    : `${GRADE_LABEL[grade.grade]}: no price recorded across ${number(
                        grade.count,
                      )} fill-up${grade.count === 1 ? "" : "s"}.`
                }
              >
                <Text
                  style={[theme.type.callout, { color: theme.colors.text }]}
                >
                  {gradePriced ? formatUnit(grade.avgPricePerUnit) : "no price recorded"}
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
                      : gradePriced
                        ? `per ${vol}`
                        : `${number(grade.totalVolume, 1)} ${vol} bought`}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {gap > 0 ? (
        <View
          style={[
            styles.verdict,
            { backgroundColor: theme.colors.fill, borderRadius: theme.radius.md },
          ]}
        >
          <Text style={[theme.type.subhead, { color: theme.colors.text }]}>
            {`${GRADE_LABEL[dearest.grade]} costs ${formatUnit(gap)} more per ${vol} than ${
              GRADE_LABEL[cheapest.grade]
            }.`}
          </Text>
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            {`You have filled with ${GRADE_LABEL[dearest.grade]} ${
              number(
                dearest.totalVolume,
                1,
              )
            } ${vol} of the fuel in this range. At the cheaper grade that would have been ${formatUnit(
              dearest.totalVolume * gap,
            )} less.`}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export const Grades = memo(GradesImpl);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headerText: { flex: 1, gap: 2 },
  list: { marginTop: 12 },
  gradeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  gradeName: { flex: 1, gap: 1 },
  gradeValue: { alignItems: "flex-end", gap: 1 },
  verdict: { marginTop: 12, padding: 12, gap: 4 },
});
