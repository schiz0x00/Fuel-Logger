import React, { memo, useCallback, useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { Icon, InsetGroup, SectionHeader, Touchable, Txt } from "@/components/ui";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import type { DerivedFillUp, FuelStats } from "@/utils/analytics";
import { bestEconomyCaption, fillUpCountLabel } from "@/utils/displayRules";
import {
  distanceLabel,
  efficiencyLabel,
  isHigherBetter,
  type UnitSystem,
  volumeLabel,
} from "@/utils/units";

/**
 * The all-time picture, kept deliberately quiet.
 *
 * The dashboard has exactly one thing to be loud about — how the vehicle is
 * doing right now. This is the context that sits underneath it, so it uses
 * footnote-sized figures in an inset list and gets out of the way.
 *
 * Every figure is grouped into one accessible element with one sentence, so a
 * screen reader hears "3,140 miles driven" rather than three disconnected
 * number fragments.
 */

export interface LifetimeSummaryCardProps {
  /** The active vehicle's derived chain, oldest first, in display units. */
  chain: DerivedFillUp[];
  stats: FuelStats;
  unitSystem: UnitSystem;
  /** Opens the full statistics screen. Omit to hide the footer. */
  onViewAll?: () => void;
}

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const oneDp = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const chevronGlyph = Platform.select({
  ios: "chevron.right",
  default: "chevron-right",
});

interface Measure {
  value: string;
  caption: string;
}

function MeasureRow({ measure }: { measure: Measure }) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityRole="summary"
      accessibilityLabel={`${measure.value}. ${measure.caption}`}
      style={[
        styles.measure,
        {
          gap: theme.space.xs,
          paddingHorizontal: theme.space.lg,
          paddingTop: theme.space.lg,
          paddingBottom: theme.space.lg,
        },
      ]}
    >
      <Txt variant="subhead">{measure.value}</Txt>
      <Txt variant="caption" color="textSecondary">
        {measure.caption}
      </Txt>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.hairline,
          {
            backgroundColor: theme.colors.separator,
            height: theme.platform.hairlineWidth,
            marginTop: theme.space.md,
          },
        ]}
      />
    </View>
  );
}

function LifetimeSummaryCardComponent({
  chain,
  stats,
  unitSystem,
  onViewAll,
}: LifetimeSummaryCardProps) {
  const theme = useTheme();
  const money = useMoney();

  const distLabel = distanceLabel(unitSystem);
  const volLabel = volumeLabel(unitSystem);
  const effLabel = efficiencyLabel(unitSystem);
  const higherIsBetter = isHigherBetter(unitSystem);

  const hasAnything =
    chain.length > 0 || stats.totalSpent > 0 || stats.totalDistance > 0;

  // The "best" economy is the best *for this vehicle*, which is the highest
  // MPG and the lowest L/100km. It is worked out here rather than taken from
  // `stats`, because `computeStats` takes a plain Math.max and would report
  // the worst tank in the history as the best one for every metric user.
  //
  // Flagged anomalies are excluded for the same reason the dashboard's
  // `trustedAverageEfficiency` excludes them, and for the same reason
  // FillUpCard refuses to compare one: a dropped odometer digit yields an
  // economy figure that is computable and entirely wrong, and a "best" taken
  // over all readings is exactly the record a typo would set.
  const best = useMemo(() => {
    let bestValue: number | null = null;
    let measured = 0;
    for (const d of chain) {
      if (d.efficiency === null || d.isAnomaly) continue;
      measured += 1;
      if (bestValue === null) {
        bestValue = d.efficiency;
        continue;
      }
      const better = higherIsBetter ? d.efficiency > bestValue : d.efficiency < bestValue;
      if (better) bestValue = d.efficiency;
    }
    return { value: bestValue, measured };
  }, [chain, higherIsBetter]);

  // Hooks must all run before the early return below: on a fresh install the
  // chain is empty and the card returns null, so a hook declared after the
  // branch would mount only on the second render and React would throw
  // "Rendered more hooks than during the previous render".
  const handleViewAll = useCallback(() => {
    if (onViewAll) onViewAll();
  }, [onViewAll]);

  if (!hasAnything) return null;

  const spendText = money.formatCompact(stats.totalSpent);
  const distanceText = `${whole.format(stats.totalDistance)} ${distLabel}`;
  const volumeText = `${whole.format(stats.totalVolume)} ${volLabel}`;

  // The card is only reachable with at least one fill-up — `stats` is computed
  // from this same chain, so an empty chain yields all zeros and `hasAnything`
  // has already returned null. There is no "no fill-ups yet" state to describe.
  const spendMeasure: Measure = {
    value: spendText,
    caption: `spent over ${fillUpCountLabel(stats.fillUpCount)}`,
  };

  // Distance is the gap between the first odometer reading and the last, so it
  // is zero after a single fill-up and rounds to zero for two that are closer
  // together than a display unit. "0 mi driven" is a bare zero that reads as
  // a fact about the car, so until there is a journey to report, the row shows
  // the fuel that genuinely has been logged and says why distance is absent.
  const distanceMeasure: Measure =
    stats.totalDistance > 0
      ? {
          value: distanceText,
          caption: `driven, on ${volumeText} of fuel`,
        }
      : {
          value: volumeText,
          caption: "of fuel so far — distance appears at your second fill-up",
        };

  const bestMeasure: Measure = {
    value:
      best.value === null
        ? "Not enough data yet"
        : `${oneDp.format(best.value)} ${effLabel}`,
    // "Needed" only when there is no value: beside a real figure from one
    // measured tank it contradicts the number it sits under.
    caption: bestEconomyCaption(best.value, best.measured),
  };

  const costMeasure: Measure = {
    value:
      stats.costPerDistance === null
        ? "Not enough data yet"
        : `${money.formatUnit(stats.costPerDistance)} per ${distLabel}`,
    caption: "what the fuel cost you to drive",
  };

  return (
    <View>
      <SectionHeader title="All time" />
      <InsetGroup>
        <MeasureRow measure={spendMeasure} />
        <MeasureRow measure={distanceMeasure} />
        <MeasureRow measure={bestMeasure} />
        <MeasureRow measure={costMeasure} />

        {onViewAll ? (
          <Touchable
            onPress={handleViewAll}
            scaleOnPress={false}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="Full statistics"
            accessibilityHint="Opens the statistics screen with economy, price and cost trends"
            style={[
              styles.footer,
              {
                minHeight: theme.platform.minTouch,
                borderTopColor: theme.colors.separator,
                borderTopWidth: theme.platform.hairlineWidth,
                paddingHorizontal: theme.space.lg,
                paddingVertical: theme.space.md,
              },
            ]}
          >
            <Txt variant="subhead" color="primary" style={styles.footerLabel}>
              Full statistics
            </Txt>
            <Icon name={chevronGlyph} size={16} color={theme.colors.textTertiary} />
          </Touchable>
        ) : null}
      </InsetGroup>
    </View>
  );
}

/**
 * Spacing comes from `theme.space` at the render site, not from this sheet, so
 * a row here cannot drift out of step with the inset lists it sits next to.
 */
const styles = StyleSheet.create({
  measure: {},
  hairline: { width: "100%" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  footerLabel: { flexShrink: 1 },
});

/**
 * Memoised on a shallow compare. The dashboard re-renders whenever the derived
 * chain is rebuilt; this card takes plain props and does no context reads, so
 * a memo hit is a genuine no-op.
 */
const LifetimeSummaryCard = memo(LifetimeSummaryCardComponent);

export default LifetimeSummaryCard;
