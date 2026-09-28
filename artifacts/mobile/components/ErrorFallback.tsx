import Constants from "expo-constants";
import React, { useCallback, useState } from "react";
import { Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Icon, Txt } from "@/components/ui";
import { errorMessage, flushWrites } from "@/utils/storage";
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
  const [shareError, setShareError] = useState<string | null>(null);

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

  // This is the one place in the app where a floating promise is a crash
  // inside the crash screen: an unhandled rejection on RN 0.86 is routed to
  // the nearest error boundary, which is this component's own parent, so a
  // share sheet with nothing to present would take away the screen the user
  // needs in order to recover. `flushWrites` already swallows its own errors;
  // `Share.share` does not.
  const handleCopy = useCallback(async () => {
    setSaved(false);
    setShareError(null);
    try {
      // Persist anything still sitting in the write queue before anything
      // else, so a crash cannot silently discard the edit the user just made.
      await flushWrites();
      // Share rather than Clipboard: it needs no extra dependency, and it lets
      // the user paste the details into a bug report wherever they file it.
      const result = await Share.share({ message: details() });
      setSaved(result.action === Share.sharedAction);
    } catch (e) {
      setShareError(errorMessage(e, "Could not share the details."));
    }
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
          <Icon
            name={{ ios: "exclamationmark.triangle", android: "alert-triangle" }}
            size={20}
            color={theme.colors.background}
          />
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
          {shareError ? (
            <Txt
              variant="footnote"
              color="bad"
              center
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              {shareError}
            </Txt>
          ) : null}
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
