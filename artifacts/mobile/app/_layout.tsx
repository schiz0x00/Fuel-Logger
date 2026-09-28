import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { useFonts } from "@expo-google-fonts/inter/useFonts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { FuelProvider } from "@/context/FuelContext";
import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { useReminders } from "@/hooks/useReminders";
import { useTheme } from "@/theme";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Nothing in this app talks to a network. These defaults exist so that a
      // future feature cannot accidentally introduce refetch storms.
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function NotificationScheduler() {
  useReminders();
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

  if (loading) return null;
  return <>{children}</>;
}

function RootNav() {
  const theme = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <StatusBar style={theme.isDark ? "light" : "dark"} />
      <OnboardingGate>
        <Stack
          screenOptions={{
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
    </View>
  );
}

export default function RootLayout() {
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
            <QueryClientProvider client={queryClient}>
              <GestureHandlerRootView style={{ flex: 1 }}>
                <KeyboardProvider>
                  <RootNav />
                </KeyboardProvider>
              </GestureHandlerRootView>
            </QueryClientProvider>
          </FuelProvider>
        </SettingsProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
