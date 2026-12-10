import { useLocalSearchParams } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { useScreenInsets } from "@/components/layout";
import { Button, EmptyState, Txt } from "@/components/ui";
import { useDismiss } from "@/hooks/useDismiss";
import { LEGAL_DOCS, LAST_UPDATED, type LegalDoc } from "@/legal/content";
import { useTheme } from "@/theme";

/**
 * In-app Privacy Policy and Terms.
 *
 * Both stores require a public URL, and those URLs are generated from
 * legal/content.ts (see scripts/build-legal-docs.ts) — but the app also has to
 * be able to show them offline, from the Settings screen, without a dead link
 * on a plane or a dead website. This renders the same source.
 */

export default function LegalScreen() {
  const theme = useTheme();
  const dismiss = useDismiss();
  const { scrollTop, scrollBottom } = useScreenInsets();
  const { doc } = useLocalSearchParams<{ doc?: string }>();

  // An unknown doc must not silently show the Privacy document: a reader
  // following a Terms link would be reading (and agreeing to) the wrong text.
  if (doc !== "privacy" && doc !== "terms") {
    return (
      <View
        style={[styles.notFound, { backgroundColor: theme.colors.background }]}
      >
        <EmptyState
          icon="alert-circle"
          title="Document not found"
          message="This legal document does not exist."
          action={<Button label="Go back" onPress={() => dismiss()} fullWidth={false} />}
        />
      </View>
    );
  }

  const key = doc;
  const document: LegalDoc = LEGAL_DOCS[key];

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: scrollTop + theme.space.lg, paddingBottom: scrollBottom + theme.space.xxl },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <Text
        style={[theme.type.title1, { color: theme.colors.text }]}
        accessibilityRole="header"
      >
        {document.title}
      </Text>
      <Text style={[theme.type.footnote, { color: theme.colors.textTertiary }]}>
        Last updated {LAST_UPDATED}
      </Text>

      <View style={{ height: theme.space.xl }} />

      {document.blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </ScrollView>
  );
}

function Block({ block }: { block: LegalDoc["blocks"][number] }) {
  const theme = useTheme();

  switch (block.kind) {
    case "h2":
      return (
        <View style={{ marginTop: theme.space.xl, marginBottom: theme.space.sm }}>
          <Text
            style={[theme.type.headline, { color: theme.colors.text }]}
            accessibilityRole="header"
          >
            {block.text}
          </Text>
        </View>
      );

    case "h3":
      return (
        <View style={{ marginTop: theme.space.lg, marginBottom: theme.space.xs }}>
          <Txt variant="callout" accessibilityRole="header">{block.text}</Txt>
        </View>
      );

    case "callout":
      return (
        <View
          style={[
            styles.callout,
            {
              backgroundColor: theme.colors.selected,
              borderRadius: theme.radius.md,
              marginBottom: theme.space.md,
            },
          ]}
        >
          <Text style={[theme.type.subhead, { color: theme.colors.text }]}>
            {block.text}
          </Text>
        </View>
      );

    case "ul":
      return (
        <View style={{ gap: theme.space.sm, marginBottom: theme.space.md }}>
          {(block.items ?? []).map((item, i) => (
            <View key={i} style={styles.bulletRow}>
              <Text
                style={[
                  theme.type.body,
                  { color: theme.colors.textSecondary, marginRight: theme.space.sm },
                ]}
              >
                •
              </Text>
              <Text
                style={[
                  theme.type.body,
                  { color: theme.colors.textSecondary, flex: 1 },
                ]}
              >
                {item}
              </Text>
            </View>
          ))}
        </View>
      );

    case "ol":
      return (
        <View style={{ gap: theme.space.sm, marginBottom: theme.space.md }}>
          {(block.items ?? []).map((item, i) => (
            <View key={i} style={styles.bulletRow}>
              <Text
                style={[
                  theme.type.body,
                  { color: theme.colors.textSecondary, marginRight: theme.space.sm, minWidth: 18 },
                ]}
              >
                {i + 1}.
              </Text>
              <Text
                style={[
                  theme.type.body,
                  { color: theme.colors.textSecondary, flex: 1 },
                ]}
              >
                {item}
              </Text>
            </View>
          ))}
        </View>
      );

    case "table":
      return (
        <View
          style={[
            styles.table,
            {
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
              marginBottom: theme.space.md,
            },
          ]}
        >
          <View
            style={[
              styles.tableRow,
              { backgroundColor: theme.colors.fill, borderBottomColor: theme.colors.border },
            ]}
          >
            {(block.head ?? []).map((h) => (
              <Text
                key={h}
                style={[
                  theme.type.micro,
                  styles.cell,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {h.toUpperCase()}
              </Text>
            ))}
          </View>
          {(block.rows ?? []).map((row, ri) => (
            <View
              key={ri}
              style={[
                styles.tableRow,
                { borderBottomColor: theme.colors.border },
                ri === (block.rows?.length ?? 0) - 1 && { borderBottomWidth: 0 },
              ]}
            >
              {row.map((cell, ci) => (
                <Text
                  key={ci}
                  style={[
                    theme.type.footnote,
                    styles.cell,
                    { color: theme.colors.text },
                  ]}
                >
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      );

    default:
      return (
        <Text
          style={[
            theme.type.body,
            { color: theme.colors.textSecondary, marginBottom: theme.space.md },
          ]}
        >
          {block.text}
        </Text>
      );
  }
}

const styles = StyleSheet.create({
  notFound: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  content: { paddingHorizontal: 20 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start" },
  callout: { padding: 14 },
  table: { borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cell: { flex: 1, marginRight: 8 },
});
