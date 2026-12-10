import {
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  lineLimit,
  padding,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { HStack, Text, VStack } from "@expo/ui/swift-ui";
import { createWidget } from "expo-widgets";

import type { WidgetSummary } from "@/utils/widgetSummary";

/**
 * The iOS home-screen widget.
 *
 * Only this function's body is serialised into the widget extension, so
 * everything it uses is declared inside it — the colours are the
 * theme/tokens.ts role values for the current colour scheme, restated as
 * literals because a module-scope constant would be left behind when the
 * body is lifted out. Props arrive as the ready-to-show strings from
 * utils/widgetSummary.ts; the extension formats nothing itself.
 *
 * Name must match the widget name in app.json's expo-widgets plugin.
 */
const fuelEconomyWidget = createWidget<WidgetSummary>(
  "FuelEconomyWidget",
  (props, environment) => {
    'widget';
    const dark = environment.colorScheme === "dark";
    const background = dark ? "#0f172a" : "#ffffff";
    const text = dark ? "#f8fafc" : "#0f172a";
    const secondary = dark ? "#cbd5e1" : "#475569";
    const accent = dark ? "#f97e13" : "#ea6a08";
    const url = props.isEmpty ? "fuellogger://" : "fuellogger://log";
    const isMedium = environment.widgetFamily === "systemMedium";
    return (
      <VStack
        alignment="leading"
        spacing={4}
        modifiers={[
          padding({ all: 14 }),
          containerBackground(background, "widget"),
          widgetURL(url),
          accessibilityLabel(props.accessibilityLabel),
        ]}
      >
        <Text
          modifiers={[
            font({ size: 13, weight: "semibold" }),
            foregroundStyle(secondary),
            lineLimit(1),
          ]}
        >
          {props.vehicleName === "" ? "Fuel Logger" : props.vehicleName}
        </Text>
        <HStack spacing={5} alignment="firstTextBaseline">
          <Text
            modifiers={[
              font({ size: 30, weight: "bold" }),
              foregroundStyle(accent),
              lineLimit(1),
            ]}
          >
            {props.headlineValue}
          </Text>
          <Text modifiers={[font({ size: 15, weight: "medium" }), foregroundStyle(secondary)]}>
            {props.headlineUnit}
          </Text>
        </HStack>
        <Text
          modifiers={[
            font({ size: 13, weight: "medium" }),
            foregroundStyle(text),
            lineLimit(1),
          ]}
        >
          {props.headlineCaption}
        </Text>
        {props.message !== "" ? (
          <Text
            modifiers={[
              font({ size: 13 }),
              foregroundStyle(secondary),
              lineLimit(2),
            ]}
          >
            {props.message}
          </Text>
        ) : null}
        {props.lastFillUpText !== "" ? (
          <Text
            modifiers={[
              font({ size: 12, weight: "medium" }),
              foregroundStyle(secondary),
              lineLimit(1),
            ]}
          >
            {props.lastFillUpText}
          </Text>
        ) : null}
        {isMedium && props.nextFillUpText !== "" ? (
          <Text
            modifiers={[
              font({ size: 12, weight: "medium" }),
              foregroundStyle(text),
              lineLimit(1),
            ]}
          >
            {props.nextFillUpText}
          </Text>
        ) : null}
      </VStack>
    );
  },
);

export default fuelEconomyWidget;
