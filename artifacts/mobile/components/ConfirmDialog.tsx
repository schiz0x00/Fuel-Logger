import React from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, Txt } from "@/components/ui";
import { useTheme } from "@/theme";

/**
 * A themed confirmation dialog that works on every platform.
 *
 * This is the component the app's own settings screen already used, extracted
 * so every other screen can use it too.
 *
 * It exists because `Alert.alert` is a no-op on React Native Web: the call
 * returns without showing anything and without ever calling `onPress`. Every
 * destructive action in the app was therefore inert in the browser build —
 * "Delete fill-up", "Delete trip", "End trip", and the unsaved-changes guard
 * on the log and trip forms, which meant a half-typed fill-up was lost to
 * navigation with no prompt.
 *
 * It is a modal rather than a native alert for a second reason: it can carry
 * a THIRD action. The vehicle-delete confirmation needs "Archive instead"
 * next to "Delete", and `Alert.alert` has no way to express that on any
 * platform.
 */
export interface ConfirmSpec {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  /** A third action, e.g. the non-destructive alternative to a delete. */
  alternative?: { label: string; onPress: () => void };
}

export interface ActionSpec {
  title: string;
  /** Optional supporting text under the title. */
  message?: string;
  actions: {
    label: string;
    onPress: () => void;
    destructive?: boolean;
  }[];
}

/**
 * A menu of actions, in a themed modal.
 *
 * The trip list's "..." menu had three choices — edit, end, delete — and it
 * was built on `Alert.alert`, which is a no-op on web, so the menu never
 * appeared in the browser build. A modal can carry any number of choices
 * and matches the app on every platform.
 */
export function ActionDialog({
  spec,
  onCancel,
}: {
  spec: ActionSpec | null;
  onCancel: () => void;
}) {
  const theme = useTheme();
  if (!spec) return null;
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
            <ScrollView style={styles.scrollBody} bounces={false}>
              <View style={styles.body}>
                <Txt variant="headline" center>
                  {spec.title}
                </Txt>
                {spec.message ? (
                  <Txt variant="subhead" color="textSecondary" center>
                    {spec.message}
                  </Txt>
                ) : null}
              </View>
              <View
                style={{
                  height: theme.platform.hairlineWidth,
                  backgroundColor: theme.colors.separator,
                }}
              />
              <View style={styles.actionList}>
                {spec.actions.map((action) => (
                  <Button
                    key={action.label}
                    label={action.label}
                    variant={action.destructive ? "destructive" : "secondary"}
                    onPress={action.onPress}
                    fullWidth={false}
                    style={styles.listAction}
                  />
                ))}
              </View>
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
                variant="ghost"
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

export function ConfirmDialog({
  spec,
  onCancel,
}: {
  spec: ConfirmSpec | null;
  onCancel: () => void;
}) {
  const theme = useTheme();
  if (!spec) return null;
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
            <ScrollView style={styles.scrollBody} bounces={false}>
              <View style={styles.body}>
                <Txt variant="headline" center>
                  {spec.title}
                </Txt>
                <Txt variant="subhead" color="textSecondary" center>
                  {spec.message}
                </Txt>
              </View>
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
              {spec.alternative ? (
                <Button
                  label={spec.alternative.label}
                  variant="ghost"
                  onPress={spec.alternative.onPress}
                  fullWidth={false}
                  style={styles.action}
                  accessibilityHint="Keeps the vehicle and everything recorded against it"
                />
              ) : null}
              <Button
                label={spec.confirmLabel}
                variant={spec.destructive ? "destructive" : "primary"}
                onPress={spec.onConfirm}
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
  // The wrap and dialog take the scrim's height as a ceiling and the body
  // absorbs the squeeze, scrolling when it must: without a bound, a short
  // viewport centred the whole dialog past both edges and the actions —
  // outside the scroll, always on screen — were unreachable.
  wrap: { width: "100%", maxWidth: 400, maxHeight: "100%", flexShrink: 1 },
  dialog: { width: "100%", overflow: "hidden", maxHeight: "100%", flexShrink: 1 },
  scrollBody: { flexShrink: 1 },
  body: { padding: 24, gap: 8 },
  actions: { flexDirection: "row", flexWrap: "wrap", padding: 12 },
  action: { marginLeft: 8 },
  actionList: { padding: 12, gap: 8 },
  listAction: { alignSelf: "stretch" },
});
