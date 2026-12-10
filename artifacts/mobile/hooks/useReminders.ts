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
//
// PINNED TO expo-notifications 57.0.23. These paths are not covered by
// semver, so an upgrade can move or remove them without a major version
// bump. The test in tests/imports.test.ts asserts that every one of them
// still exists, so a restructure breaks the build rather than the app.
import { getPermissionsAsync, requestPermissionsAsync } from "expo-notifications/build/NotificationPermissions";
import { AndroidImportance } from "expo-notifications/build/NotificationChannelManager.types";
import { setNotificationHandler } from "expo-notifications/build/NotificationsHandler";
import { SchedulableTriggerInputTypes } from "expo-notifications/build/Notifications.types";
import { cancelScheduledNotificationAsync } from "expo-notifications/build/cancelScheduledNotificationAsync";
import { getAllScheduledNotificationsAsync } from "expo-notifications/build/getAllScheduledNotificationsAsync";
import { scheduleNotificationAsync } from "expo-notifications/build/scheduleNotificationAsync";
import { setNotificationChannelAsync } from "expo-notifications/build/setNotificationChannelAsync";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { moneyFormatter } from "@/hooks/useMoney";
import { computeForecast } from "@/utils/forecast";
import { buildFillUpReminderBody, reminderFireDate } from "@/utils/reminderSchedule";

/**
 * Fill-up reminders.
 *
 * Three things this fixes:
 *  - it used to tear down and re-request a notification on every fill-up
 *    added or deleted, because the effect depended on the whole fill-up array
 *  - a denied permission was silent, so the Settings toggle read "on" while
 *    nothing was ever scheduled. The state is now surfaced and the toggle
 *    reflects reality.
 *  - the permission is read once per scheduling run rather than once per mount,
 *    because the request happens in a *different* hook instance (the Settings
 *    screen's `useNotificationPermission`). A copy fetched at launch stayed
 *    stale forever, so reminders never armed until a cold restart.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CHANNEL_ID = "fuel-reminders";

// The channel promise, cached so the scheduling run awaits one creation
// instead of racing it. A rejection clears the cache, so the next run
// retries creation rather than awaiting a failure forever.
let notificationChannelPromise: Promise<void> | null = null;

function ensureNotificationChannel(): Promise<void> {
  if (notificationChannelPromise === null) {
    notificationChannelPromise = setNotificationChannelAsync(CHANNEL_ID, {
      name: "Fill-Up Reminders",
      importance: AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
    }).then(
      () => undefined,
      () => {
        notificationChannelPromise = null;
      },
    );
  }
  return notificationChannelPromise;
}

/**
 * Cancels every notification this app has left armed.
 *
 * The app schedules exactly one notification at a time -- the fill-up
 * reminder. Anything still in the OS's scheduled list is a leftover from a
 * previous launch, because the in-process ref cannot see across process
 * boundaries.
 *
 * A failed read is not an error the user can act on, and it must not stop
 * the new reminder from being scheduled -- so it is swallowed and the
 * scheduling continues. The worst case of a swallowed failure is one extra
 * notification, which is the state this fix exists to prevent, not a crash.
 */
async function cancelStaleNotifications(): Promise<void> {
  try {
    const scheduled = await getAllScheduledNotificationsAsync();
    for (const notification of scheduled) {
      await cancelScheduledNotificationAsync(notification.identifier).catch(
        () => {},
      );
    }
  } catch {
    // The OS would not tell us what is armed. Carry on and schedule the new
    // one; the old ones will still fire, which is no worse than before.
  }
}

export type PermissionState = "unknown" | "granted" | "denied";

setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * The one place an OS permission is turned into app vocabulary. Both hooks
 * below go through it, so the mapping cannot drift between them.
 *
 * Never rejects: the caller treats an unreadable permission as "not granted",
 * which is the safe direction — nothing is scheduled rather than something
 * scheduled that can never be delivered.
 */
function readPermission(): Promise<PermissionState> {
  if (Platform.OS === "web") return Promise.resolve("unknown");
  return getPermissionsAsync()
    .then((p) =>
      p.granted ? "granted" : p.canAskAgain ? "unknown" : "denied",
    )
    .catch(() => "denied" as PermissionState);
}

export function useNotificationPermission() {
  const [state, setState] = useState<PermissionState>("unknown");

  const refresh = useCallback(async () => {
    setState(await readPermission());
  }, []);

  const request = useCallback(async (): Promise<boolean> => {
    if (Platform.OS === "web") return false;
    const result = await requestPermissionsAsync();
    setState(result.granted ? "granted" : "denied");
    return result.granted;
  }, []);

  useEffect(() => {
    refresh();
    // A permission changed in the OS settings app is only visible when the
    // app comes back to the foreground: tabs stay mounted, so mount alone
    // left the switch reading the pre-round-trip state for the session.
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void refresh();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refresh]);

  return { state, request, refresh };
}

export function useReminders() {
  const { chain, stats, loading: fuelLoading, loadFailed: fuelLoadFailed } = useFuel();
  const {
    unitSystem,
    remindersEnabled,
    reminderDaysBefore,
    activeVehicle,
    currency,
    loading: settingsLoading,
    loadFailed: settingsLoadFailed,
  } = useSettings();
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const scheduledRef = useRef<string | null>(null);
  // Bumped on every return to the foreground, so the scheduling effect
  // re-runs — and re-reads the permission inside its run — after a round
  // trip through the OS settings, where the permission can change with
  // none of the effect's data deps moving.
  const [foregroundToken, setForegroundToken] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        setForegroundToken((token) => token + 1);
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  // The forecast only changes when a fill-up is added or removed, not on every
  // re-render of the consuming screen.
  const lastFillUpId = chain[chain.length - 1]?.fillUp.id ?? null;
  const fillUpCount = chain.length;

  useEffect(() => {
    // Nothing is touched while either store is loading or failed to load:
    // on a cold start the defaults would cancel the notification a previous
    // launch armed, and after a failed read nothing would re-arm it.
    if (fuelLoading || settingsLoading || fuelLoadFailed || settingsLoadFailed) return;
    if (Platform.OS === "web") return;

    let cancelled = false;
    const run = async () => {
      if (scheduledRef.current) {
        await cancelScheduledNotificationAsync(
          scheduledRef.current,
        ).catch(() => {});
        scheduledRef.current = null;
      }
      // Cancel anything still armed that this hook did not schedule.
      //
      // The ref above only knows about the notification scheduled during
      // THIS process's lifetime, so on a fresh launch it is null and the
      // cancellation is skipped — and the notification scheduled by the
      // previous launch is still armed. After N cold starts the user has N
      // "Fill-up due" notifications firing at the same moment.
      //
      // So the scheduled list is read from the OS and everything in it is
      // cancelled before the new one is armed. The deep-import discipline
      // above is kept: this is the scheduling surface, not the push-token
      // barrel.
      await cancelStaleNotifications();
      if (cancelled) return;
      if (!remindersEnabled || !activeVehicle) return;

      // Re-read the permission every run instead of trusting a copy fetched
      // on mount. The user grants it from Settings, in a different hook
      // instance, so a cached value here never saw the grant and reminders
      // stayed unscheduled until a cold restart remounted the layout.
      const granted = await readPermission();
      if (cancelled) return;
      setPermission(granted);
      if (granted !== "granted") return;

      const forecast = computeForecast(chain);
      if (forecast.nextFillUpDate === null) return;

      const notifyAt = new Date(
        forecast.nextFillUpDate.getTime() - reminderDaysBefore * MS_PER_DAY,
      );
      // A lead time that has already passed must not schedule nothing
      // for this cycle: fire on the due date itself while it is still
      // ahead. Clamping to now would re-notify on every cold start,
      // because this effect re-runs on each one.
      const fireAt = reminderFireDate(notifyAt, forecast.nextFillUpDate, Date.now());
      if (fireAt === null) return;
      const clampedToDue =
        fireAt.getTime() === forecast.nextFillUpDate.getTime() &&
        notifyAt.getTime() < fireAt.getTime();

      // Notifications fire outside React, so this uses the plain formatter
      // rather than useMoney — and it means a user on EUR or JPY is not told
      // their next fill-up costs "About $54".
      const money = moneyFormatter(currency);
      const cost =
        forecast.estimatedCost === null
          ? ""
          : ` About ${money.formatCompact(forecast.estimatedCost)}.`;

      // On Android a notification scheduled against a channel that does
      // not exist yet is stored but never delivered, so the channel is
      // awaited inside the run — after every early return above, and
      // before the schedule — instead of being created fire-and-forget
      // in a sibling effect that races the first schedule on cold start.
      await ensureNotificationChannel();
      if (cancelled) return;

      const id = await scheduleNotificationAsync({
        content: {
          title: "Fill-up due",
          body: buildFillUpReminderBody({
            vehicleName: activeVehicle.name,
            reminderDaysBefore,
            clampedToDue,
            costSuffix: cost,
          }),
          ...(Platform.OS === "android" ? { channelId: CHANNEL_ID } : {}),
        },
        trigger: {
          type: SchedulableTriggerInputTypes.DATE,
          date: fireAt,
        },
      }).catch(() => null);
      // A failed schedule was armed nowhere: it must not escape as an
      // unhandled rejection, and recording it would leave the UI reading
      // armed over nothing in the OS.
      if (id === null) return;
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
    // Deps are the things a schedule actually depends on. `permission` is
    // deliberately absent: it is read from the OS inside `run`, not watched as
    // state, and depending on the copy we just set would re-arm the effect on
    // its own write. `currency` is in because the body text carries an amount.
  }, [
    remindersEnabled,
    reminderDaysBefore,
    lastFillUpId,
    fillUpCount,
    unitSystem,
    activeVehicle?.id,
    // The body names the vehicle, and a rename keeps the same id — without
    // the name in the deps the armed notification fires days later under
    // the old name.
    activeVehicle?.name,
    currency,
    foregroundToken,
    chain,
    fuelLoading,
    fuelLoadFailed,
    settingsLoading,
    settingsLoadFailed,
  ]);

  /** True when the user asked for reminders and we can actually deliver them. */
  const isArmed = remindersEnabled && permission === "granted";
  const lastFilledDaysAgo = stats.daysSinceLastFillUp;

  return { permission, isArmed, lastFilledDaysAgo };
}
