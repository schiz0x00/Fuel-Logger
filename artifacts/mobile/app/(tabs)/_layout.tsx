import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Tabs } from "expo-router/js-tabs";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import React from "react";
import { Platform } from "react-native";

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

type TabSpec = {
  name: string;
  title: string;
  ios: string;
  android: string;
  iosSelected?: string;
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
    <NativeTabs>
      {TABS.map((t) => (
        <NativeTabs.Trigger key={t.name} name={t.name}>
          <NativeTabs.Trigger.Icon
            sf={{ default: t.ios as never, selected: (t.iosSelected ?? t.ios) as never }}
          />
          <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}

function ClassicTabLayout() {
  const theme = useTheme();
  const isIOS = Platform.OS === "ios";

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textTertiary,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopWidth: theme.platform.hairlineWidth,
          borderTopColor: theme.colors.border,
          elevation: 0,
        },
        tabBarLabelStyle: { fontFamily: "Inter_500Medium", fontSize: 11 },
        tabBarItemStyle: { minHeight: theme.platform.minTouch },
        tabBarHideOnKeyboard: true,
        // No large title here: bottom tabs have no header of their own, so the
        // native large-title options are not valid keys for this navigator.
        // Screens that want a collapsing large title draw it themselves and
        // hide this header (see `app/(tabs)/index.tsx`); the rest keep the
        // compact top app bar below, which is the Material convention on
        // Android and a plain inline title on iOS.
        headerTransparent: isIOS,
        headerShadowVisible: !isIOS,
        headerStyle: {
          backgroundColor: isIOS ? "transparent" : theme.colors.surface,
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
  );
}

export default function TabLayout() {
  // isLiquidGlassAvailable() is false on Android and on older iOS, so this
  // fork is the mechanism, not an accident.
  if (isLiquidGlassAvailable()) return <NativeTabLayout />;
  return <ClassicTabLayout />;
}
