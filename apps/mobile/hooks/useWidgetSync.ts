import Constants from "expo-constants";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { useFuel } from "@/context/FuelContext";
import { useSettings } from "@/context/SettingsContext";
import { buildWidgetSummary, type WidgetSummary } from "@/utils/widgetSummary";

/**
 * Keeps the home-screen widgets in step with the app.
 *
 * Mounted once beside useReminders, it rebuilds the widget summary whenever
 * the parts it is made from change — the active vehicle's chain, the active
 * vehicle, the unit system or the currency — and pushes it to the platform
 * widget: `requestWidgetUpdate` on Android, a snapshot on iOS. It also
 * re-pushes when the app returns to the foreground, rebuilding the summary
 * with a fresh `now`, so a snapshot left on the home screen is refreshed each
 * time the app is opened rather than only when the data changes — on iOS
 * there is no other refresh, and a date built days ago would otherwise sit
 * there after it stopped being true.
 *
 * Two guards, both deliberate:
 *
 *  - Nothing is pushed while either store is loading or has failed to load.
 *    An empty summary built from the defaults a failed read falls back to
 *    would overwrite a good widget with a lie, which is the same failure
 *    the storage-blocking screen exists to prevent in the app itself.
 *  - Web and Expo Go are no-ops. Neither has the native widget modules:
 *    Expo Go detects via `appOwnership`, NOT `executionEnvironment`,
 *    because the latter reports a development build as StoreClient
 *    alongside Expo Go, and widgets DO exist in a development build.
 *
 * The native packages are lazy-required inside the platform branch so a
 * platform that lacks them never imports them at module scope. A widget
 * failure is swallowed whole: the widget is a picture of the app, and a
 * stale picture must never surface as an error in the app itself.
 */

type AndroidWidgetModule = typeof import("react-native-android-widget");
type AndroidWidgetFile = typeof import("@/widgets/android/FuelEconomyWidget");
type IosWidgetFile = typeof import("@/widgets/ios/FuelEconomyWidget");

async function pushAndroid(summary: WidgetSummary): Promise<void> {
  try {
    const androidWidget = require(
      "react-native-android-widget",
    ) as AndroidWidgetModule;
    const widgetFile = require(
      "@/widgets/android/FuelEconomyWidget",
    ) as AndroidWidgetFile;
    await androidWidget.requestWidgetUpdate({
      widgetName: widgetFile.ANDROID_WIDGET_NAME,
      renderWidget: () => widgetFile.renderFuelEconomyWidget(summary),
      widgetNotFound: () => {},
    });
  } catch {
    // No widget placed, or no native module: the home screen simply keeps
    // its last picture until the next update lands.
  }
}

function pushIos(summary: WidgetSummary): void {
  try {
    const widgetFile = require(
      "@/widgets/ios/FuelEconomyWidget",
    ) as IosWidgetFile;
    widgetFile.default.updateSnapshot(summary);
  } catch {
    // As on Android: a widget failure must never reach the user.
  }
}

export function useWidgetSync(): void {
  const { chain, loading: fuelLoading, loadFailed: fuelLoadFailed } = useFuel();
  const {
    activeVehicle,
    vehicles,
    unitSystem,
    currency,
    loading: settingsLoading,
    loadFailed: settingsLoadFailed,
  } = useSettings();

  useEffect(() => {
    if (Platform.OS === "web") return;
    if (Constants.appOwnership === "expo") return;
    if (fuelLoading || settingsLoading) return;
    if (fuelLoadFailed || settingsLoadFailed) return;

    const push = () => {
      const summary = buildWidgetSummary({
        chain,
        unitSystem,
        currency,
        activeVehicle,
        hasAnyVehicle: vehicles.length > 0,
        now: Date.now(),
      });
      if (Platform.OS === "android") {
        void pushAndroid(summary);
      } else if (Platform.OS === "ios") {
        pushIos(summary);
      }
    };

    push();

    // Rebuilt with a fresh `now` on every return to the foreground. The
    // listener closes over this effect's values and is removed when they
    // change, so it always pushes the current chain — no ref read during
    // render is needed to keep it current.
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") push();
    });
    return () => {
      subscription.remove();
    };
  }, [
    chain,
    activeVehicle,
    vehicles,
    unitSystem,
    currency,
    fuelLoading,
    fuelLoadFailed,
    settingsLoading,
    settingsLoadFailed,
  ]);
}
