import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { ConfirmDialog, type ConfirmSpec } from "@/components/ConfirmDialog";
import { useScreenInsets } from "@/components/layout";
import { Button, Icon, Txt } from "@/components/ui";
import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { getStorageStatus, subscribeToStorageStatus, type StorageStatus } from "@/utils/storage";
import { useTheme } from "@/theme";

/**
 * The blocking state for a failed read.
 *
 * Rendered instead of the navigator, never underneath it: while a load
 * has failed, what is on screen is not the user's stored data, and every
 * ordinary mutation is refused so nothing can overwrite the still-intact
 * payload. The only ways out are reading it again ("Try Again") or
 * deleting it on purpose ("Start Fresh", behind the same themed
 * confirmation every other destructive action uses).
 */
export function StorageFailure() {
  const theme = useTheme();
  const insets = useScreenInsets();
  const fuel = useFuel();
  const settings = useSettings();
  const [status, setStatus] = useState<StorageStatus>(getStorageStatus);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => subscribeToStorageStatus(setStatus), []);

  // The navigator is not mounted in this state, so the splash-screen
  // handoff in the root layout cannot be relied on to have happened.
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  // Block on `loadFailed` alone: gating on `!loading` lifted the block the
  // moment "Try Again" set loading, before the retry's outcome was known.
  // Keeping the screen up while a retry is in flight is what staying on
  // `loadFailed` — cleared only by a successful load — gives for free.
  const fuelFailed = fuel.loadFailed;
  const settingsFailed = settings.loadFailed;
  const retrying =
    (fuelFailed && fuel.loading) || (settingsFailed && settings.loading);

  const handleTryAgain = useCallback(() => {
    if (fuelFailed) fuel.reload();
    if (settingsFailed) settings.reload();
  }, [fuel, fuelFailed, settings, settingsFailed]);

  const handleStartFresh = useCallback(() => {
    const what =
      fuelFailed && settingsFailed
        ? "fill-up history and settings"
        : fuelFailed
          ? "fill-up history"
          : "settings";
    setConfirm({
      title: "Start Fresh?",
      message: `This permanently deletes the unreadable ${what} stored on this device and starts again from the defaults. There is no way back from inside Fuel Logger.`,
      confirmLabel: "Start Fresh",
      destructive: true,
      onConfirm: () => {
        setConfirm(null);
        setResetting(true);
        setResetError(null);
        // Settled one by one, never as a Promise.all: one removal can
        // succeed while the other rejects, and "nothing has been changed"
        // would then be false about the half that was deleted. Each
        // wrapper turns its own rejection into a result, so the message
        // can name what was deleted and what could not be.
        const attempts: { label: string; run: () => Promise<void> }[] = [];
        if (fuelFailed) {
          attempts.push({ label: "fill-up history", run: () => fuel.resetUnreadable() });
        }
        if (settingsFailed) {
          attempts.push({ label: "settings", run: () => settings.resetUnreadable() });
        }
        const settled = attempts.map((attempt) =>
          attempt.run().then(
            () => ({ label: attempt.label, ok: true as const, reason: "" }),
            (e: unknown) => ({
              label: attempt.label,
              ok: false as const,
              reason:
                e instanceof Error && e.message !== ""
                  ? e.message
                  : "the stored data could not be deleted",
            }),
          ),
        );
        void Promise.all(settled).then((results) => {
          setResetting(false);
          const deleted = results.filter((r) => r.ok).map((r) => r.label);
          const failedResults = results.filter((r) => !r.ok);
          if (failedResults.length === 0) return;
          const failedLabels = failedResults.map((r) => r.label).join(" and ");
          const reasons = [...new Set(failedResults.map((r) => r.reason))].join(" ");
          const deletedPart =
            deleted.length > 0
              ? `Start Fresh deleted your ${deleted.join(" and ")} on this device, but deletion of your ${failedLabels} failed, and the unreadable data is still on this device.`
              : "Start Fresh did not delete the stored data, so nothing has been changed.";
          setResetError(`${deletedPart} ${reasons}`);
        });
      },
    });
  }, [fuel, fuelFailed, settings, settingsFailed]);

  if (!fuelFailed && !settingsFailed) return null;

  const what =
    fuelFailed && settingsFailed
      ? "Your fill-up history and settings"
      : fuelFailed
        ? "Your fill-up history"
        : "Your settings";
  const detail = status.lastReadError;

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + theme.space.xl, paddingBottom: insets.bottom + theme.space.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.badge,
            { backgroundColor: theme.colors.bad, borderRadius: theme.radius.pill },
          ]}
        >
          <Icon
            name={{ ios: "exclamationmark.triangle", android: "alert-triangle" }}
            size={20}
            color={theme.colors.background}
          />
        </View>

        <Txt variant="title2" center accessibilityRole="header">
          Stored data could not be read
        </Txt>
        <Txt variant="subhead" color="textSecondary" center>
          {`${what} on this device could not be read. Nothing has been changed or deleted.`}
        </Txt>

        {detail ? (
          <View
            style={[
              styles.detail,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
              },
            ]}
            accessible
            accessibilityLabel={`Error details. ${detail}`}
          >
            <Text
              style={[
                theme.type.footnote,
                { color: theme.colors.textSecondary, fontFamily: "Inter_500Medium" },
              ]}
              numberOfLines={6}
            >
              {detail}
            </Text>
          </View>
        ) : null}

        {resetError ? (
          <Txt variant="footnote" color="bad" center accessibilityRole="alert">
            {resetError}
          </Txt>
        ) : null}

        <View style={styles.actions}>
          {/* Each action is disabled while the other runs: a retry issued
              during the deletion read raced the removal, and re-reported
              the read error after the reset had cleared it. */}
          <Button
            label="Try Again"
            icon="refresh-cw"
            onPress={handleTryAgain}
            loading={retrying}
            disabled={retrying || resetting}
          />
          <Button
            label="Start Fresh"
            variant="destructive"
            icon="trash-2"
            onPress={handleStartFresh}
            loading={resetting}
            disabled={retrying || resetting}
            accessibilityHint="Deletes the unreadable stored data and starts again from the defaults"
          />
        </View>
      </ScrollView>

      <ConfirmDialog spec={confirm} onCancel={() => setConfirm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 28, gap: 10, alignItems: "center" },
  badge: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  detail: { width: "100%", padding: 14, borderWidth: StyleSheet.hairlineWidth, marginTop: 10 },
  actions: { width: "100%", gap: 10, marginTop: 14 },
});
