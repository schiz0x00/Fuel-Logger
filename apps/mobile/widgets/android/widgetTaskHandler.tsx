'use no memo';

import { registerWidgetTaskHandler } from "react-native-android-widget";

import {
  DEFAULT_SETTINGS,
  normalizeFillUps,
  normalizeSettings,
} from "@/utils/dataValidation";
import { deriveChain } from "@/utils/analytics";
import { loadJSON, loadJSONWithStatus, StorageKeys } from "@/utils/storage";
import { guessUnitSystemFromLocale, type UnitSystem } from "@/utils/units";
import {
  buildWidgetSummary,
  type WidgetSummary,
} from "@/utils/widgetSummary";

import { renderFuelEconomyWidget } from "./FuelEconomyWidget";

/**
 * The background half of the Android widget.
 *
 * The OS wakes this handler when the widget is added, resized or its update
 * period expires — while the app itself is not running — so it reads storage
 * directly, through the same loaders and normalisers the contexts use, and
 * derives the active vehicle's chain exactly as the running app would.
 * Anything it cannot read renders a neutral "Open Fuel Logger" state: a
 * blank or crashed widget would be worse than an honest one that invites a
 * tap, and a handler that throws leaves the last frame frozen in place.
 */

const NEUTRAL_SUMMARY: WidgetSummary = {
  vehicleName: "Fuel Logger",
  headlineValue: "—",
  headlineUnit: "",
  headlineCaption: "Fuel Logger",
  message: "Open Fuel Logger",
  lastFillUpText: "",
  nextFillUpText: "",
  isEmpty: true,
  hasVehicle: false,
  accessibilityLabel: "Fuel Logger. Open Fuel Logger.",
};

/**
 * The unit system a fresh install starts from, guessed from the device
 * locale — the same pure guess SettingsContext seeds with when it finds no
 * stored settings. Without it, a metric-locale user who places the widget
 * before first opening the app would be shown "mpg", the DEFAULT_SETTINGS
 * value, instead of the units the app is about to start with.
 */
function guessUnitSystem(): UnitSystem {
  let guessed: UnitSystem = "metric";
  try {
    guessed = guessUnitSystemFromLocale(
      Intl.DateTimeFormat().resolvedOptions().locale,
    );
  } catch {
    guessed = "metric";
  }
  return guessed;
}

async function loadSummary(): Promise<WidgetSummary> {
  const fillUps = await loadJSON(StorageKeys.fillUps, normalizeFillUps, []);
  const settingsResult = await loadJSONWithStatus(
    StorageKeys.settings,
    normalizeSettings,
    DEFAULT_SETTINGS,
  );
  const settings = settingsResult.found
    ? settingsResult.value
    : { ...settingsResult.value, unitSystem: guessUnitSystem() };
  const activeVehicle =
    settings.vehicles.find((v) => v.id === settings.activeVehicleId) ?? null;
  const vehicleFillUps =
    activeVehicle === null
      ? []
      : fillUps.filter((f) => f.vehicleId === activeVehicle.id);
  const chain = deriveChain(vehicleFillUps, settings.unitSystem);
  return buildWidgetSummary({
    chain,
    unitSystem: settings.unitSystem,
    currency: settings.currency,
    activeVehicle,
    hasAnyVehicle: settings.vehicles.length > 0,
    now: Date.now(),
  });
}

export function registerWidgetTaskHandlerForFuelLogger(): void {
  registerWidgetTaskHandler(async ({ renderWidget, widgetAction }) => {
    if (
      widgetAction !== "WIDGET_ADDED" &&
      widgetAction !== "WIDGET_UPDATE" &&
      widgetAction !== "WIDGET_RESIZED"
    ) {
      return;
    }
    // No conditional inside the try: Hermes V1 cannot compile one there
    // (see utils/storage.ts), so the fallback is resolved outside it.
    let loaded: WidgetSummary | null = null;
    try {
      loaded = await loadSummary();
    } catch {
      loaded = null;
    }
    const summary = loaded ?? NEUTRAL_SUMMARY;
    renderWidget(renderFuelEconomyWidget(summary));
  });
}
