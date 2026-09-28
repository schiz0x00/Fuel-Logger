import { Stack, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, EmptyState } from "@/components/ui";
import { useTheme } from "@/theme";

/**
 * The screen a broken deep link lands on.
 *
 * It used to paint from `constants/colors.ts` — a second palette that agreed
 * with the theme on nothing — so the one screen a user sees when a link is
 * broken was the one screen that looked like a different app. It is built from
 * the same vocabulary as every other screen now, which also means it follows
 * the user's light/dark setting instead of the OS default.
 */
export default function NotFoundScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <>
      <Stack.Screen options={{ title: "Page not found" }} />
      <View
        style={[
          styles.root,
          {
            backgroundColor: theme.colors.background,
            paddingTop: insets.top + theme.space.xxl,
            paddingBottom: insets.bottom + theme.space.xl,
          },
        ]}
      >
        <EmptyState
          title="That page does not exist"
          message="The link may be out of date, or the screen it pointed at has been renamed."
          action={
            <Button
              label="Go to Dashboard"
              onPress={() => router.replace("/(tabs)")}
              fullWidth={false}
              accessibilityHint="Returns to the main dashboard"
            />
          }
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
});
