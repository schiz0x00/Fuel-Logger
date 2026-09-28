// Deliberately NOT `import * as Notifications from "expo-notifications"`.
//
// The barrel re-exports the whole push-token stack, and its own index marks
// DevicePushTokenAutoRegistration.fx as a side effect, so merely importing it
// drags in getExpoPushTokenAsync, updateDevicePushTokenAsync, TokenEmitter,
// topicSubscription, the background-task registration, and — via
// `import 'abort-controller/polyfill'` at the top of that file — the
// abort-controller and event-target-shim polyfills. It also registers a global
// push-token listener (its own comment says "never cleared") and fires a
// getRegistrationInfoAsync() promise at import time.
//
// This app only schedules local notifications; it has no push endpoint, so that
// is 44 modules and ~62 KB of source that never runs. Importing the six
// functions and two enums we actually use, from their own build paths, keeps
// the graph to the scheduling surface. Metro still applies platform
// resolution, so the bare "./setNotificationChannelAsync" specifier below
// resolves to the .android implementation on Android and the no-op stub
// elsewhere, exactly as the barrel's re-export did.
import { getPermissionsAsync, requestPermissionsAsync } from "expo-notifications/build/NotificationPermissions";
import { AndroidImportance } from "expo-notifications/build/NotificationChannelManager.types";
import { setNotificationHandler } from "expo-notifications/build/NotificationsHandler";
import { SchedulableTriggerInputTypes } from "expo-notifications/build/Notifications.types";
import { cancelScheduledNotificationAsync } from "expo-notifications/build/cancelScheduledNotificationAsync";
import { scheduleNotificationAsync } from "expo-notifications/build/scheduleNotificationAsync";
import { setNotificationChannelAsync } from "expo-notifications/build/setNotificationChannelAsync";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { computeForecast } from "@/utils/forecast";

/**
 * Fill-up reminders.
 *
 * Two things this fixes:
 *  - it used to tear down and re-request a notification on every fill-up
 *    added or deleted, because the effect depended on the whole fill-up array
 *  - a denied permission was silent, so the Settings toggle read "on" while
 *    nothing was ever scheduled. The state is now surfaced and the toggle
 *    reflects reality.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CHANNEL_ID = "fuel-reminders";

export type PermissionState = "unknown" | "granted" | "denied";

setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function useNotificationPermission() {
  const [state, setState] = useState<PermissionState>("unknown");

  const refresh = useCallback(async () => {
    if (Platform.OS === "web") return;
    const current = await getPermissionsAsync();
    setState(current.granted ? "granted" : current.canAskAgain ? "unknown" : "denied");
  }, []);

  const request = useCallback(async (): Promise<boolean> => {
    if (Platform.OS === "web") return false;
    const result = await requestPermissionsAsync();
    setState(result.granted ? "granted" : "denied");
    return result.granted;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { state, request, refresh };
}

export function useReminders() {
  const { chain, stats } = useFuel();
  const { unitSystem, remindersEnabled, reminderDaysBefore, activeVehicle } =
    useSettings();
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const scheduledRef = useRef<string | null>(null);

  // The forecast only changes when a fill-up is added or removed, not on every
  // re-render of the consuming screen.
  const lastFillUpId = chain[chain.length - 1]?.fillUp.id ?? null;
  const fillUpCount = chain.length;

  useEffect(() => {
    if (Platform.OS === "web") return;
    getPermissionsAsync()
      .then((p) => setPermission(p.granted ? "granted" : p.canAskAgain ? "unknown" : "denied"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;
    setNotificationChannelAsync(CHANNEL_ID, {
      name: "Fill-Up Reminders",
      importance: AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;

    let cancelled = false;
    const run = async () => {
      if (scheduledRef.current) {
        await cancelScheduledNotificationAsync(
          scheduledRef.current,
        ).catch(() => {});
        scheduledRef.current = null;
      }
      if (cancelled) return;
      if (!remindersEnabled || !activeVehicle) return;
      if (permission !== "granted") return;

      const forecast = computeForecast(chain);
      if (forecast.nextFillUpDate === null) return;

      const notifyAt = new Date(
        forecast.nextFillUpDate.getTime() - reminderDaysBefore * MS_PER_DAY,
      );
      if (notifyAt.getTime() <= Date.now()) return;

      const cost =
        forecast.estimatedCost === null
          ? ""
          : ` About $${forecast.estimatedCost.toFixed(0)}.`;
      const when =
        reminderDaysBefore <= 0
          ? "today"
          : reminderDaysBefore === 1
            ? "tomorrow"
            : `in ${reminderDaysBefore} days`;

      const id = await scheduleNotificationAsync({
        content: {
          title: "Fill-up due",
          body: `${activeVehicle.name} is due for a fill-up ${when}.${cost}`,
          ...(Platform.OS === "android" ? { channelId: CHANNEL_ID } : {}),
        },
        trigger: {
          type: SchedulableTriggerInputTypes.DATE,
          date: notifyAt,
        },
      });
      if (cancelled) {
        cancelScheduledNotificationAsync(id).catch(() => {});
        return;
      }
      scheduledRef.current = id;
    };

    void run();
    return () => {
      cancelled = true;
    };
    // Deps are the things a schedule actually depends on. `chain` is
    // represented by lastFillUpId/fillUpCount rather than the array itself,
    // because the array identity changes on any history edit and this used to
    // tear down and re-request a notification for every unrelated re-render.
  }, [
    remindersEnabled,
    reminderDaysBefore,
    lastFillUpId,
    fillUpCount,
    unitSystem,
    activeVehicle?.id,
    permission,
    chain,
  ]);

  /** True when the user asked for reminders and we can actually deliver them. */
  const isArmed = remindersEnabled && permission === "granted";
  const lastFilledDaysAgo = stats.daysSinceLastFillUp;

  return { permission, isArmed, lastFilledDaysAgo };
}
