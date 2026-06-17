import * as Notifications from "expo-notifications";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { computeForecast } from "@/utils/forecast";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function useReminders() {
  const { vehicleFillUps } = useFuel();
  const { unitSystem, remindersEnabled, reminderDaysBefore, activeVehicle } =
    useSettings();
  const scheduledIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === "web") return;
    if (Platform.OS === "android") {
      Notifications.setNotificationChannelAsync("fuel-reminders", {
        name: "Fill-Up Reminders",
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
      });
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;

    async function sync() {
      if (scheduledIdRef.current) {
        await Notifications.cancelScheduledNotificationAsync(
          scheduledIdRef.current
        ).catch(() => {});
        scheduledIdRef.current = null;
      }

      if (!remindersEnabled || !activeVehicle) return;

      const forecast = computeForecast(vehicleFillUps, unitSystem);
      if (!forecast.nextFillUpDate) return;

      const notifyAt = new Date(
        forecast.nextFillUpDate.getTime() - reminderDaysBefore * MS_PER_DAY
      );
      if (notifyAt <= new Date()) return;

      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== "granted") return;

      const costStr =
        forecast.estimatedCost !== null
          ? ` Est. cost: $${forecast.estimatedCost.toFixed(2)}.`
          : "";
      const whenStr =
        reminderDaysBefore === 1 ? "tomorrow" : `in ${reminderDaysBefore} days`;

      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: "⛽ Fill-Up Reminder",
          body: `${activeVehicle.name} is due for a fill-up ${whenStr}.${costStr}`,
          sound: true,
          ...(Platform.OS === "android" && {
            channelId: "fuel-reminders",
          }),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: notifyAt,
        },
      });

      scheduledIdRef.current = id;
    }

    sync();
  }, [
    remindersEnabled,
    reminderDaysBefore,
    vehicleFillUps,
    unitSystem,
    activeVehicle,
  ]);
}
