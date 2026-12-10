import React, { memo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button, Card } from "@/components/ui";
import { DecoIcon } from "@/components/stats-Deco";
import { longDate, number } from "@/components/stats-utils";
import type { DuplicateFillUp } from "@/utils/analytics";
import { useTheme } from "@/theme";

/**
 * "These entries look like they were recorded twice."
 *
 * A double-tapped Save, or a backup that was imported twice, leaves two
 * identical records behind. They do not break the tank-to-tank accounting —
 * a zero-mile interval is correctly ignored — but they DO both count toward
 * spend and volume, so the user is charged twice on paper.
 *
 * Nothing is deleted automatically, because there is no way to be sure: a
 * user who genuinely filled twice on the same day, at the same odometer, for
 * the same volume, has done something rare but not impossible. So this names
 * them and lets the user decide.
 */
function DataQualityImpl({
  duplicates,
  futureDated,
  onReview,
}: {
  duplicates: DuplicateFillUp[];
  /** Fill-ups dated after today, carrying their record id. */
  futureDated: { id: string; date: string }[];
  onReview: () => void;
}) {
  const theme = useTheme();
  if (duplicates.length === 0 && futureDated.length === 0) return null;

  return (
    <Card style={{ borderColor: theme.colors.warning }}>
      <View style={styles.header}>
        <DecoIcon name="alert-triangle" size={18} color={theme.colors.warning} />
        <View style={styles.headerText}>
          <Text style={[theme.type.headline, { color: theme.colors.text }]}>
            {duplicates.length > 0 && futureDated.length > 0
              ? "Some entries need a look"
              : duplicates.length > 0
                ? `${number(duplicates.length)} ${
                    duplicates.length === 1 ? "entry looks" : "entries look"
                  } recorded twice`
                : `${number(futureDated.length)} ${
                    futureDated.length === 1 ? "entry is" : "entries are"
                  } dated in the future`}
          </Text>
          <Text
            style={[theme.type.caption, { color: theme.colors.textSecondary }]}
          >
            {duplicates.length > 0
              ? "The same odometer reading and volume on the same day. They both count toward your spend — check whether you saved one of them twice."
              : "A fill-up dated after today cannot be measured against, and it shifts the fill-up forecast. If you meant a different day, it can be edited."}
          </Text>
        </View>
      </View>

      {duplicates.length > 0 ? (
        <View style={styles.list}>
          {duplicates.slice(0, 4).map((d) => (
            <View
              key={d.id}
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
                {longDate(d.date)}
              </Text>
              <Text
                style={[
                  theme.type.footnote,
                  { color: theme.colors.textSecondary },
                ]}
              >
                recorded twice
              </Text>
            </View>
          ))}
          {duplicates.length > 4 ? (
            <Text
              style={[
                theme.type.caption,
                { color: theme.colors.textTertiary, marginTop: 8 },
              ]}
            >
              and {number(duplicates.length - 4)} more in this range
            </Text>
          ) : null}
        </View>
      ) : null}

      {futureDated.length > 0 ? (
        <View style={styles.list}>
          {futureDated.slice(0, 4).map(({ id, date }) => (
            <View
              key={id}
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
                {longDate(date)}
              </Text>
              <Text
                style={[
                  theme.type.footnote,
                  { color: theme.colors.textSecondary },
                ]}
              >
                dated in the future
              </Text>
            </View>
          ))}
          {futureDated.length > 4 ? (
            <Text
              style={[
                theme.type.caption,
                { color: theme.colors.textTertiary, marginTop: 8 },
              ]}
            >
              and {number(futureDated.length - 4)} more in this range
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.action}>
        <Button
          label="Open History to review these"
          variant="secondary"
          icon="edit-3"
          onPress={onReview}
          fullWidth={false}
          accessibilityHint="Opens the fill-up list where you can edit or remove these entries"
        />
      </View>
    </Card>
  );
}

export const DataQuality = memo(DataQualityImpl);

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
