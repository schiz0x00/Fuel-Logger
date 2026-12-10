import type { SFSymbol } from "expo-symbols";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Tabs } from "expo-router/js-tabs";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import React from "react";
import { Platform, Text, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TabChromeProvider } from "@/components/layout";
import { Icon } from "@/components/ui";
import { useTheme } from "@/theme";

/**
 * Tab navigation.
 *
 * iOS 26 gets the real Liquid Glass tab bar, which is the whole point of using
 * it: a native, translucent, system-managed bar rather than a lookalike.
 * Everything else gets JS tabs configured the way that platform expects.
 *
 * iOS uses SF Symbols and large titles. Android uses Material iconography and a
 * compact top app bar — deliberately not an iOS layout with different glyphs.
 */

// The iOS glyphs are typed as SF Symbol names — the same union
// components/ui.tsx derives for its map — so a typo'd name fails the build
// here instead of rendering nothing on iOS, which is all an unknown SF
// Symbol ever does.
type TabSpec = {
  name: string;
  title: string;
  ios: SFSymbol;
  android: string;
  iosSelected?: SFSymbol;
};

const TABS: TabSpec[] = [
  { name: "index", title: "Dashboard", ios: "house", iosSelected: "house.fill", android: "home" },
  {
    name: "history",
    title: "History",
    ios: "clock",
    iosSelected: "clock.fill",
    android: "list",
  },
  {
    name: "stats",
    title: "Stats",
    ios: "chart.bar",
    iosSelected: "chart.bar.fill",
    android: "bar-chart-2",
  },
  { name: "trips", title: "Trips", ios: "map", iosSelected: "map.fill", android: "map" },
  {
    name: "settings",
    title: "Settings",
    ios: "gearshape",
    iosSelected: "gearshape.fill",
    android: "settings",
  },
];

function NativeTabLayout() {
  return (
    <TabChromeProvider value="native">
      <NativeTabs>
        {TABS.map((t) => (
          <NativeTabs.Trigger key={t.name} name={t.name}>
            <NativeTabs.Trigger.Icon
              sf={{ default: t.ios, selected: t.iosSelected ?? t.ios }}
            />
            <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    </TabChromeProvider>
  );
}

/**
 * The library's default bar is 49pt, sized for a 10pt system label. An Inter
 * 11/14 label under the 28pt icon box needs 52 plus the item padding, so the
 * default clipped every label's descenders. The bar sets its own height and
 * still owns the bottom inset on top of it. Only the label grows with the
 * system text size, so only its line scales — a fixed bar cut the labels off
 * again at the larger accessibility sizes.
 */
const TAB_BAR_FIXED_HEIGHT = 42;
const TAB_LABEL_LINE_HEIGHT = 14;
const TAB_LABEL_MAX_SCALE = 2;

function ClassicTabLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const isIOS = Platform.OS === "ios";
  const labelScale = Math.min(fontScale, TAB_LABEL_MAX_SCALE);
  const barHeight = Math.ceil(TAB_BAR_FIXED_HEIGHT + TAB_LABEL_LINE_HEIGHT * labelScale);

  return (
    <TabChromeProvider value="js">
      <Tabs
        screenOptions={{
          // A hidden tab stays mounted, and without this it re-rendered on
          // every context change — logging one fill-up re-rendered all five
          // tabs. Frozen tabs catch up when they are shown again.
          freezeOnBlur: true,
          tabBarActiveTintColor: theme.colors.primary,
          tabBarInactiveTintColor: theme.colors.textTertiary,
          tabBarStyle: {
            backgroundColor: theme.colors.surface,
            borderTopWidth: theme.platform.hairlineWidth,
            borderTopColor: theme.colors.border,
            elevation: 0,
            height: barHeight + insets.bottom,
          },
          // Labels stop growing where the bar stops growing.
          tabBarLabel: ({ color, children }) => (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
              style={{
                color,
                fontFamily: "Inter_500Medium",
                fontSize: 11,
                lineHeight: TAB_LABEL_LINE_HEIGHT,
              }}
            >
              {children}
            </Text>
          ),
          tabBarItemStyle: { minHeight: theme.platform.minTouch },
          tabBarHideOnKeyboard: true,
          // No large title here: bottom tabs have no header of their own, so the
          // native large-title options are not valid keys for this navigator.
          // Screens that want a collapsing large title draw it themselves and
          // hide this header (see `app/(tabs)/index.tsx`); the rest keep the
          // compact top app bar below, which is the Material convention on
          // Android and a plain inline title on iOS.
          // Opaque on both platforms, so the header owns the top inset. A
          // transparent bar left every screen guessing its height, and let
          // scrolled content run underneath the title. On iOS it takes the
          // screen's background, so at rest it looks the same.
          headerShadowVisible: !isIOS,
          headerStyle: {
            backgroundColor: isIOS ? theme.colors.background : theme.colors.surface,
          },
          headerTitleStyle: {
            color: theme.colors.text,
            fontFamily: "Inter_600SemiBold",
            fontSize: isIOS ? 17 : 20,
          },
          headerTitleAlign: "left",
          sceneStyle: { backgroundColor: theme.colors.background },
        }}
      >
        {TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            options={{
              title: t.title,
              headerTitle: t.title,
              tabBarIcon: ({ color, focused }) => (
                <Icon
                  name={isIOS ? (focused ? t.iosSelected ?? t.ios : t.ios) : t.android}
                  size={isIOS ? 25 : 22}
                  color={color}
                  weight={focused ? "semibold" : "regular"}
                />
              ),
              tabBarAccessibilityLabel: t.title,
            }}
          />
        ))}
      </Tabs>
    </TabChromeProvider>
  );
}

export default function TabLayout() {
  // isLiquidGlassAvailable() is false on Android and on older iOS, so this
  // fork is the mechanism, not an accident.
  if (isLiquidGlassAvailable()) return <NativeTabLayout />;
  return <ClassicTabLayout />;
}
