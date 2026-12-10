import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { useFonts } from "@expo-google-fonts/inter/useFonts";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { StorageFailure } from "@/components/StorageFailure";
import { FuelProvider, useFuel } from "@/context/FuelContext";
import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { useReminders } from "@/hooks/useReminders";
import { useWidgetSync } from "@/hooks/useWidgetSync";
import { useTheme } from "@/theme";

SplashScreen.preventAutoHideAsync();

function NotificationScheduler() {
  useReminders();
  useWidgetSync();
  return null;
}

/**
 * Gates the first run. Until settings have been read from storage we render
 * nothing rather than flashing the wrong screen, and once we know the user has
 * not onboarded we send them to onboarding instead of showing a dashboard that
 * says "add a vehicle".
 */
function OnboardingGate({ children }: { children: React.ReactNode }) {
  const segments = useSegments();
  const router = useRouter();
  const { loading, hasCompletedOnboarding } = useSettings();

  const inOnboarding = segments[0] === "onboarding";

  useEffect(() => {
    if (loading) return;
    if (!hasCompletedOnboarding && !inOnboarding) {
      router.replace("/onboarding");
      return;
    }
    if (hasCompletedOnboarding && inOnboarding) {
      router.replace("/(tabs)");
    }
  }, [loading, hasCompletedOnboarding, inOnboarding, router]);

  // Only `loading` paints nothing. The children ARE the navigator, and the
  // effect above redirects by asking that navigator to replace the route —
  // so returning null whenever a redirect is needed (to hide the one frame
  // of the wrong screen) unmounts the very thing the redirect goes through:
  // router.replace has nowhere to land, the segments never change, and the
  // app sits on a blank screen for good. Every end-to-end test failed that
  // way when it was tried. The one-frame flash is the lesser fault.
  if (loading) return null;
  return <>{children}</>;
}

function RootNav() {
  const theme = useTheme();
  const fuel = useFuel();
  const settings = useSettings();

  // A failed read blocks the navigator outright: what is on screen is
  // not the user's data, and mounting the onboarding gate here would
  // redirect against the defaults a failed settings load fell back to.
  // Block on `loadFailed` alone, never `!loading && loadFailed`: tapping
  // "Try Again" sets loading, and gating on it lifted the block before the
  // retry's outcome was known, mounting the navigator over the defaults a
  // failed load fell back to. `loadFailed` is false during the first
  // launch's load and is cleared only by a successful load, a replace, or
  // a reset — so during a retry it stays set and the block stays up.
  const storageBlocked = fuel.loadFailed || settings.loadFailed;

  useEffect(() => {
    if (storageBlocked) {
      void SplashScreen.hideAsync();
    }
  }, [storageBlocked]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <StatusBar style={theme.isDark ? "light" : "dark"} />
      {storageBlocked ? (
        <StorageFailure />
      ) : (
        <OnboardingGate>
          <Stack
            screenOptions={{
              // The tabs under a modal form do not re-render while it is open.
              freezeOnBlur: true,
              headerBackTitle: "Back",
              headerStyle: { backgroundColor: theme.colors.background },
              headerTintColor: theme.colors.primary,
              headerTitleStyle: { color: theme.colors.text },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: theme.colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="onboarding"
              options={{ headerShown: false, gestureEnabled: false }}
            />
            <Stack.Screen
              name="log"
              options={{ title: "Fill-Up", presentation: "modal" }}
            />
            <Stack.Screen
              name="vehicle"
              options={{ title: "Vehicle", presentation: "modal" }}
            />
            <Stack.Screen
              name="maintenance"
              options={{ title: "Service", presentation: "modal" }}
            />
            <Stack.Screen name="trip" options={{ title: "Trip", presentation: "modal" }} />
            <Stack.Screen
              name="legal/[doc]"
              options={{ title: "Legal", presentation: "card" }}
            />
          </Stack>
        </OnboardingGate>
      )}
    </View>
  );
}

export default function RootLayout() {
  // On Android release builds the expo-font config plugin embeds these
  // (app.json), and useFonts sees them already registered and loads nothing;
  // Expo Go, iOS and web still load them at runtime.
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  // A missing font must not hold the app at the splash screen forever; the
  // type scale degrades to the system face instead.
  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <SettingsProvider>
          <FuelProvider>
            <NotificationScheduler />
            <GestureHandlerRootView style={{ flex: 1 }}>
              <KeyboardProvider>
                <RootNav />
              </KeyboardProvider>
            </GestureHandlerRootView>
          </FuelProvider>
        </SettingsProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
