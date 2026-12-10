/**
 * Generates docs/PRIVACY.md and docs/TERMS.md from legal/content.ts.
 *
 * The in-app legal screen and the published documents come from one source, so
 * the copy a user reads in the app is the copy that is published at the URL the
 * App Store and Play Store review.
 *
 *   pnpm run legal:docs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LEGAL_DOCS, LAST_UPDATED } from "../legal/content.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "..", "..", "docs");

const FILENAMES = {
  privacy: "PRIVACY.md",
  terms: "TERMS.md",
};

function cell(text) {
  return String(text).replace(/\|/g, "\\|");
}

function render(doc) {
  const lines = [`# ${doc.title}`, "", `**Fuel Logger** — last updated ${LAST_UPDATED}`, ""];
  for (const b of doc.blocks) {
    switch (b.kind) {
      case "h2":
        lines.push(`## ${b.text}`, "");
        break;
      case "h3":
        lines.push(`### ${b.text}`, "");
        break;
      case "p":
        lines.push(b.text, "");
        break;
      case "callout":
        lines.push(`> ${b.text}`, "");
        break;
      case "ul":
        for (const item of b.items ?? []) lines.push(`- ${item}`);
        lines.push("");
        break;
      case "ol":
        (b.items ?? []).forEach((item, i) => lines.push(`${i + 1}. ${item}`));
        lines.push("");
        break;
      case "table":
        lines.push(`| ${(b.head ?? []).map(cell).join(" | ")} |`);
        lines.push(`| ${(b.head ?? []).map(() => "---").join(" | ")} |`);
        for (const row of b.rows ?? []) {
          lines.push(`| ${row.map(cell).join(" | ")} |`);
        }
        lines.push("");
        break;
      default:
        break;
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

mkdirSync(outDir, { recursive: true });
for (const [slug, doc] of Object.entries(LEGAL_DOCS)) {
  const path = join(outDir, FILENAMES[slug]);
  writeFileSync(path, render(doc));
  console.log(`wrote ${FILENAMES[slug]}`);
}
