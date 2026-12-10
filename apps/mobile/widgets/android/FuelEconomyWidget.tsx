'use no memo';

import { FlexWidget, TextWidget } from "react-native-android-widget";

import type { WidgetSummary } from "@/utils/widgetSummary";

/**
 * The Android home-screen widget.
 *
 * Colours are the theme/tokens.ts role values (light surface/text/secondary/
 * primary, dark surface/text/secondary/primary) declared here as constants:
 * a widget task handler runs outside the app's theme providers, so it cannot
 * read them at render time. Keeping the hexes in step with tokens.ts is a
 * manual, visible duplication — the alternative is a widget that renders
 * unstyled whenever the theme changes.
 */

const LIGHT = {
  background: "#ffffff",
  text: "#0f172a",
  textSecondary: "#475569",
  primary: "#ea6a08",
} as const;

const DARK = {
  background: "#0f172a",
  text: "#f8fafc",
  textSecondary: "#cbd5e1",
  primary: "#f97e13",
} as const;

/** Must match the widget name in app.json's react-native-android-widget plugin. */
export const ANDROID_WIDGET_NAME = "FuelEconomyWidget";

const LOG_URI = "fuellogger://log";

export function FuelEconomyWidget({
  summary,
  dark,
}: {
  summary: WidgetSummary;
  dark: boolean;
}) {
  const colors = dark ? DARK : LIGHT;
  const openLog = !summary.isEmpty;

  return (
    <FlexWidget
      accessibilityLabel={summary.accessibilityLabel}
      clickAction={openLog ? "OPEN_URI" : "OPEN_APP"}
      clickActionData={openLog ? { uri: LOG_URI } : undefined}
      style={{
        width: "match_parent",
        height: "match_parent",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 16,
        borderRadius: 24,
        backgroundColor: colors.background,
      }}
    >
      <FlexWidget style={{ flexDirection: "column" }}>
        <TextWidget
          text={summary.vehicleName === "" ? "Fuel Logger" : summary.vehicleName}
          maxLines={1}
          truncate="END"
          style={{
            fontFamily: "Inter_600SemiBold",
            fontSize: 14,
            color: colors.textSecondary,
          }}
        />
        <FlexWidget
          style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 4 }}
        >
          <TextWidget
            text={summary.headlineValue}
            style={{
              fontFamily: "Inter_700Bold",
              fontSize: 32,
              color: colors.primary,
            }}
          />
          <TextWidget
            text={summary.headlineUnit}
            style={{
              fontFamily: "Inter_500Medium",
              fontSize: 15,
              color: colors.textSecondary,
              marginLeft: 6,
            }}
          />
        </FlexWidget>
        <TextWidget
          text={summary.headlineCaption}
          style={{
            fontFamily: "Inter_500Medium",
            fontSize: 13,
            color: colors.text,
            marginTop: 2,
          }}
        />
        {summary.message !== "" ? (
          <TextWidget
            text={summary.message}
            maxLines={2}
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 13,
              color: colors.textSecondary,
              marginTop: 6,
            }}
          />
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "column", marginTop: 8 }}>
        {summary.lastFillUpText !== "" ? (
          <TextWidget
            text={summary.lastFillUpText}
            maxLines={1}
            truncate="END"
            style={{
              fontFamily: "Inter_400Regular",
              fontSize: 13,
              color: colors.textSecondary,
            }}
          />
        ) : null}
        {summary.nextFillUpText !== "" ? (
          <TextWidget
            text={summary.nextFillUpText}
            maxLines={1}
            truncate="END"
            style={{
              fontFamily: "Inter_500Medium",
              fontSize: 13,
              color: colors.text,
              marginTop: 2,
            }}
          />
        ) : null}
      </FlexWidget>
    </FlexWidget>
  );
}

/** The light/dark pair `renderWidget` expects, for one summary. */
export function renderFuelEconomyWidget(summary: WidgetSummary) {
  return {
    light: <FuelEconomyWidget summary={summary} dark={false} />,
    dark: <FuelEconomyWidget summary={summary} dark={true} />,
  };
}
