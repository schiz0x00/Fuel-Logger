import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * The app entry point.
 *
 * Shaped the way it is because ES imports are hoisted: an `import` at the
 * bottom of this file would still evaluate before the registration below,
 * so both the widget handler and the router entry are loaded with
 * `require()` calls whose order is the order they are written in — handler
 * first, then expo-router.
 *
 * The Android widget handler is registered only on Android, and never in
 * Expo Go, where the native module does not exist and evaluating the
 * package could crash startup. `appOwnership` is the Expo Go test;
 * `executionEnvironment` would also match a development build, where the
 * widget module is present and must be registered.
 *
 * Registration is wrapped so a missing native module degrades to "no
 * background widget updates" instead of killing startup: a development
 * build compiled before the widget package was added, served the new JS,
 * would otherwise throw here — before the router entry below ever loads —
 * and the app would never start. No conditional inside the try, per the
 * Hermes rule in utils/storage.ts; the platform guard stays outside it.
 *
 * On web the guard is false and only the router entry loads, exactly as
 * before this file existed.
 */
if (Platform.OS === "android" && Constants.appOwnership !== "expo") {
  try {
    const { registerWidgetTaskHandlerForFuelLogger } = require("./widgets/android/widgetTaskHandler") as typeof import("./widgets/android/widgetTaskHandler");
    registerWidgetTaskHandlerForFuelLogger();
  } catch {
    // No native widget module: the app still starts and runs, it just
    // never gets background widget updates until rebuilt with the package.
  }
}

require("expo-router/entry");
