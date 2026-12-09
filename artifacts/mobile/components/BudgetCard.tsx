import React, { useCallback, useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { Icon, Touchable, Txt } from "@/components/ui";
import { useMoney } from "@/hooks/useMoney";
import { useTheme } from "@/theme";
import { type DerivedFillUp, bucketByMonth } from "@/utils/analytics";
import { currentMonthKey } from "@/utils/displayRules";

/**
 * The monthly budget, as one slim row rather than a card.
 *
 * Spend against a budget is a glance, not a destination. The previous version
 * spent a full bordered panel on a progress bar, three money columns and a
 * status banner, which pushed every other fact on the screen below the fold.
 * A bar, two numbers, and a way to change the budget is the whole idea.
 *
 * Note on the layout: the status is carried by the words "over" and "left",
 * not by the colour of the bar. Colour alone fails for a colour-blind user,
 * fails in greyscale, and fails entirely in a screen reader.
 */

export interface BudgetCardProps {
  monthlyBudget: number;
  /** The active vehicle's derived chain, already in the display unit system. */
  chain: DerivedFillUp[];
  /** Opens the budget setting. Omit to hide the control. */
  onEdit?: () => void;
}

const monthLabel = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});

/** At this share of the budget the month is worth a second look. */
const NEAR_BUDGET_AT = 0.8;

const gearGlyph = Platform.select({ ios: "gearshape", default: "settings" });

function BudgetCardComponent({ monthlyBudget, chain, onEdit }: BudgetCardProps) {
  const theme = useTheme();
  const money = useMoney();

  // One bucket, one month. bucketByMonth already backfills the missing
  // months, so an empty month is an honest zero rather than a hole.
  //
  // The current month is a dependency, computed fresh each render: keyed on
  // the chain alone, a screen left open over midnight at month end showed the
  // new month's label over last month's spend.
  const monthKey = currentMonthKey(new Date().getTime());
  const thisMonth = useMemo(() => {
    const [year, month] = monthKey.split("-").map(Number);
    const anchor = new Date(year, (month ?? 1) - 1, 1).getTime();
    return bucketByMonth(chain, 1, anchor)[0];
  }, [chain, monthKey]);
  const spent = thisMonth ? thisMonth.cost : 0;
  const loggedCount = thisMonth ? thisMonth.count : 0;

  const budget =
    Number.isFinite(monthlyBudget) && monthlyBudget > 0 ? monthlyBudget : null;

  const handleEdit = useCallback(() => {
    if (onEdit) onEdit();
  }, [onEdit]);

  if (budget === null) return null;

  const ratio = Math.max(0, spent / budget);
  const clamped = Math.min(ratio, 1);
  const remaining = budget - spent;
  const over = spent > budget;
  const near = !over && ratio >= NEAR_BUDGET_AT;

  const tone = over
    ? theme.colors.bad
    : near
      ? theme.colors.warning
      : theme.colors.good;

  const spentText = money.format(spent);
  const budgetText = money.format(budget);
  const statusText = over
    ? `${money.format(Math.abs(remaining))} over`
    : `${money.format(remaining)} left`;

  const period = monthLabel.format(new Date());
  const detail =
    loggedCount === 0
      ? "Nothing logged yet this month"
      : `${spentText} of ${budgetText} · ${statusText}`;

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderWidth: theme.platform.hairlineWidth,
          borderRadius: theme.radius.md,
          gap: theme.space.md,
          paddingVertical: theme.space.lg,
          paddingHorizontal: theme.space.lg,
        },
      ]}
    >
      {/* The figures are one group with one label. The gear is a sibling, not
          a child, so VoiceOver can still reach it. */}
      <View
        style={[styles.heading, { gap: theme.space.xs }]}
        accessible
        accessibilityRole="summary"
      >
        <Txt variant="subhead" numberOfLines={1}>
          {period} budget
        </Txt>
        <Txt
          variant="caption"
          color={over ? "bad" : near ? "warning" : "textSecondary"}
          numberOfLines={2}
        >
          {detail}
        </Txt>
        <View
          style={[
            styles.track,
            { backgroundColor: theme.colors.fill, marginTop: theme.space.xs },
          ]}
        >
          <View
            style={[styles.fill, { width: `${clamped * 100}%`, backgroundColor: tone }]}
          />
        </View>
      </View>

      {onEdit ? (
        <Touchable
          onPress={handleEdit}
          scaleOnPress={false}
          haptic="light"
          accessibilityRole="button"
          accessibilityLabel="Change monthly budget"
          accessibilityHint="Opens settings where you can edit your monthly fuel budget"
          style={[
            styles.gear,
            { minHeight: theme.platform.minTouch, minWidth: theme.platform.minTouch },
          ]}
        >
          <Icon name={gearGlyph} size={18} color={theme.colors.textSecondary} />
        </Touchable>
      ) : null}
    </View>
  );
}

/**
 * Spacing comes from `theme.space` at the render site rather than from here,
 * so a row cannot be laid out one way here and another way on a screen that
 * re-uses the component.
 */
const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  heading: { flex: 1 },
  gear: { alignItems: "center", justifyContent: "center" },
  track: { height: 3, borderRadius: 2, overflow: "hidden" },
  fill: { height: 3, borderRadius: 2 },
});

export default BudgetCardComponent;
