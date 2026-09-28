import { Feather } from "@expo/vector-icons";
import Constants from "expo-constants";
import React, { useCallback, useState } from "react";
import { Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Txt } from "@/components/ui";
import { flushWrites } from "@/utils/storage";
import { useTheme } from "@/theme";

export interface ErrorFallbackProps {
  error: Error;
  resetError: () => void;
}

/**
 * The crash screen.
 *
 * There is no crash-reporting service, deliberately: adding one would make the
 * app a third-party data processor and undo the privacy claim. So the useful
 * thing this can do is make the error copyable by the user, and — importantly
 * — flush any debounced writes before they are lost, because a crash is exactly
 * when a pending save would otherwise evaporate silently.
 */
export function ErrorFallback({ error, resetError }: ErrorFallbackProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(false);

  const details = useCallback(() => {
    return [
      `Fuel Logger`,
      `Version: ${Constants.expoConfig?.version ?? "unknown"}`,
      `Platform: ${Platform.OS} ${Platform.Version}`,
      `Message: ${error.message}`,
      error.stack ? `Stack:\n${error.stack}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }, [error]);

  const handleCopy = useCallback(async () => {
    // Persist anything still sitting in the write queue before anything else,
    // so a crash cannot silently discard the edit the user just made.
    await flushWrites();
    // Share rather than Clipboard: it needs no extra dependency, and it lets
    // the user paste the details into a bug report wherever they file it.
    const result = await Share.share({ message: details() });
    setSaved(result.action === Share.sharedAction);
  }, [details]);

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.colors.background, paddingTop: insets.top },
      ]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + theme.space.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.badge,
            { backgroundColor: theme.colors.bad, borderRadius: theme.radius.pill },
          ]}
        >
          <Feather name="alert-triangle" size={20} color="#ffffff" />
        </View>

        <Txt variant="title2" center>
          Something went wrong
        </Txt>
        <Txt variant="subhead" color="textSecondary" center>
          Your saved data is safe. Nothing has been lost.
        </Txt>

        <View
          style={[
            styles.detail,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
          ]}
          accessible
          accessibilityLabel={`Error details. ${error.message}`}
        >
          <Text
            style={[
              theme.type.footnote,
              { color: theme.colors.textSecondary, fontFamily: "Inter_500Medium" },
            ]}
            numberOfLines={6}
          >
            {error.message}
          </Text>
        </View>

        <View style={styles.actions}>
          <Button label="Try again" icon="refresh-cw" onPress={resetError} />
          <Button
            label={saved ? "Shared" : "Share details"}
            variant="secondary"
            icon={saved ? "check" : "share-2"}
            onPress={handleCopy}
            accessibilityHint="Saves anything pending, then shares the error details"
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 28, paddingTop: 64, gap: 10, alignItems: "center" },
  badge: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  detail: { width: "100%", padding: 14, borderWidth: StyleSheet.hairlineWidth, marginTop: 10 },
  actions: { width: "100%", gap: 10, marginTop: 14 },
});
