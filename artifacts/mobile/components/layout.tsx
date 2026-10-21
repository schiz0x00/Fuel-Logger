/**
 * Who pays for which system inset.
 *
 * Every screen used to work out its own clearance — `insets.top + 52` for a
 * header it guessed at, `+ 84` for a tab bar it guessed at, `67` for a browser
 * that has no status bar — and each guess was wrong on at least one of the
 * three tab-bar configurations this app ships. The rules now live here:
 *
 * - A navigator header that is shown owns the top inset. So does an iOS sheet,
 *   which is presented below the status bar.
 * - A tab bar owns the bottom inset. The JS tab bar is laid out beside the
 *   scene, so the scene simply ends above it; the iOS 26 native tab bar floats
 *   over the scene, and the system insets the screen's scroll view for it
 *   (`contentInsetAdjustmentBehavior="automatic"`).
 * - Otherwise the screen owns the inset, and applies it once: on its own bar
 *   if it draws one, or on its scroll content if it does not.
 * - A React Native `Modal` is its own window and outside all of this; sheets
 *   rendered in one read `useSafeAreaInsets()` directly.
 */
import React, { createContext, useContext } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { SafeAreaView as NativeSafeAreaView } from "react-native-screens/experimental";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Which tab bar the enclosing tab navigator draws; null outside the tabs. */
export type TabChrome = "native" | "js";

const TabChromeContext = createContext<TabChrome | null>(null);

export const TabChromeProvider = TabChromeContext.Provider;

export interface ScreenInsets {
  /** Padding for a bar the screen draws itself, fixed at the top. */
  top: number;
  /** Padding for a bar the screen draws itself, fixed at the bottom. */
  bottom: number;
  /** Top padding for the screen's primary scroll content. */
  scrollTop: number;
  /** Bottom padding for the screen's primary scroll content. */
  scrollBottom: number;
  /** Spread onto the screen's primary scroll view. */
  scrollProps: { contentInsetAdjustmentBehavior: "automatic" | "never" };
}

export function useScreenInsets({
  presentation = "screen",
}: {
  /** "sheet" for a stack screen presented as a sheet on iOS. */
  presentation?: "screen" | "sheet";
} = {}): ScreenInsets {
  const insets = useSafeAreaInsets();
  const chrome = useContext(TabChromeContext);
  const headerHeight = useContext(HeaderHeightContext) ?? 0;

  const topOwnedElsewhere =
    headerHeight > 0 || (presentation === "sheet" && Platform.OS === "ios");
  const top = topOwnedElsewhere ? 0 : insets.top;
  const bottom = chrome === null ? insets.bottom : 0;
  const automatic = chrome === "native";

  return {
    top,
    bottom,
    scrollTop: automatic ? 0 : top,
    scrollBottom: automatic ? 0 : bottom,
    scrollProps: {
      contentInsetAdjustmentBehavior: automatic ? "automatic" : "never",
    },
  };
}

/**
 * The area floating controls (FABs, pinned pills) are positioned in: the
 * screen minus whatever system or navigator chrome covers its bottom edge.
 * Children position themselves absolutely inside it.
 */
export function FloatingLayer({ children }: { children: React.ReactNode }) {
  const chrome = useContext(TabChromeContext);
  const insets = useSafeAreaInsets();

  if (chrome === "native") {
    // The native tab bar floats over the scene and its height is not exposed
    // to JS; the native safe-area view measures it instead of us guessing.
    return (
      <NativeSafeAreaView
        edges={{ bottom: true, left: true, right: true }}
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
      >
        <View pointerEvents="box-none" style={styles.fill}>
          {children}
        </View>
      </NativeSafeAreaView>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.layer,
        {
          bottom: chrome === "js" ? 0 : insets.bottom,
          left: insets.left,
          right: insets.right,
        },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  layer: { position: "absolute", top: 0 },
});
