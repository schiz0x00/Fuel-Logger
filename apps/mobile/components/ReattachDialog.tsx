import React from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, Card, Touchable } from "@/components/ui";
import { useTheme } from "@/theme";
import { fillUpCountLabel } from "@/utils/displayRules";
import type { Vehicle } from "@/types";

/**
 * "Which vehicle do these fill-ups belong to?"
 *
 * The recovery path for records stranded by an earlier version of the app,
 * which could delete a vehicle without touching the history it owned. Those
 * fill-ups are still on the device — they are simply unreachable, because
 * every screen filters by vehicle and the vehicle they point at does not
 * exist.
 *
 * The app used to tell the user to "import a backup to reconnect them",
 * which was not a recovery at all: importing REPLACED the entire history, so
 * it reconnected nothing and destroyed everything else in the process. This
 * is the honest version — it moves the records, and it does not touch
 * anything else.
 */
export function ReattachDialog({
  visible,
  count,
  vehicles,
  onPick,
  onCancel,
}: {
  visible: boolean;
  /** How many fill-ups would move. */
  count: number;
  vehicles: Vehicle[];
  onPick: (vehicleId: string) => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  if (!visible) return null;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <View style={[styles.scrim, { backgroundColor: theme.colors.scrim }]}>
        <View style={styles.wrap} pointerEvents="box-none">
          <Card padded={false} style={styles.dialog}>
            <View style={styles.body}>
              <Text style={[theme.type.headline, { color: theme.colors.text }]}>
                Reattach {fillUpCountLabel(count)}
              </Text>
              <Text
                style={[
                  theme.type.subhead,
                  { color: theme.colors.textSecondary },
                ]}
              >
                These records are on this device but belong to a vehicle that no
                longer exists, so no screen can show them. Choose the vehicle
                they belong to and they will reappear.
              </Text>
            </View>
            <View
              style={{
                height: theme.platform.hairlineWidth,
                backgroundColor: theme.colors.separator,
              }}
            />
            <ScrollView style={styles.list} bounces={false}>
              {vehicles.length === 0 ? (
                // No vehicle is offered rather than an empty list: only
                // non-archived vehicles are passed in, because records moved
                // onto an archived vehicle would stay invisible while this
                // dialog promises they reappear. Say what to do instead.
                <View style={styles.option}>
                  <Text
                    style={[
                      theme.type.subhead,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    There is no vehicle to attach these to yet. Restore an
                    archived vehicle, or add a new one, and then reattach
                    these fill-ups to it.
                  </Text>
                </View>
              ) : null}
              {vehicles.map((vehicle) => (
                <Touchable
                  key={vehicle.id}
                  onPress={() => onPick(vehicle.id)}
                  scaleOnPress={false}
                  accessibilityRole="button"
                  accessibilityLabel={`Attach to ${vehicle.name}`}
                  accessibilityHint="Moves these fill-ups onto this vehicle"
                  style={[
                    styles.option,
                    {
                      borderTopWidth: theme.platform.hairlineWidth,
                      borderTopColor: theme.colors.separator,
                    },
                  ]}
                >
                  <Text
                    style={[theme.type.body, { color: theme.colors.text }]}
                    numberOfLines={1}
                  >
                    {vehicle.name}
                  </Text>
                  {vehicle.make || vehicle.model ? (
                    <Text
                      style={[
                        theme.type.caption,
                        { color: theme.colors.textTertiary },
                      ]}
                    >
                      {[vehicle.make, vehicle.model, vehicle.year]
                        .filter(Boolean)
                        .join(" ")}
                    </Text>
                  ) : null}
                </Touchable>
              ))}
            </ScrollView>
            <View
              style={{
                height: theme.platform.hairlineWidth,
                backgroundColor: theme.colors.separator,
              }}
            />
            <View style={styles.actions}>
              <Button
                label="Cancel"
                variant="secondary"
                onPress={onCancel}
                fullWidth={false}
                style={styles.action}
              />
            </View>
          </Card>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  // The wrap and dialog take the scrim's height as a ceiling and the list
  // absorbs the squeeze: without a bound, a short web window centred the
  // whole column past both edges and Cancel fell below the fold, unreachable.
  wrap: { width: "100%", maxWidth: 420, maxHeight: "100%", flexShrink: 1 },
  dialog: { width: "100%", overflow: "hidden", maxHeight: "100%", flexShrink: 1 },
  body: { padding: 20, gap: 8 },
  list: { maxHeight: 280, flexShrink: 1 },
  option: { paddingHorizontal: 20, paddingVertical: 14, gap: 2 },
  actions: { flexDirection: "row", justifyContent: "flex-end", padding: 12 },
  action: { marginLeft: 8 },
});
