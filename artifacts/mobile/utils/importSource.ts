/**
 * Which kind of file the import sheet is looking at.
 *
 * Pure, like the rest of the domain layer, so the routing can be tested in
 * plain Node. The decision is the first non-space character, after an
 * optional byte-order mark: a backup is JSON ("{" or "["), blank text is
 * empty, and everything else goes to the CSV reader to be judged as a CSV —
 * a CSV header can be almost anything, so "csv" here only means "not
 * recognisably JSON", never "verified spreadsheet".
 */

export type ImportKind = "backup" | "csv" | "empty";

export function detectImportKind(text: string): ImportKind {
  const withoutBom = text.startsWith("﻿") ? text.slice(1) : text;
  const first = withoutBom.trimStart()[0] ?? "";
  // A BOM can also arrive after stray whitespace from an editor, and
  // trimStart does not guarantee it is gone, so a leading BOM left behind is
  // stripped before the emptiness check below it.
  if (first === "﻿") {
    return detectImportKind(withoutBom.trimStart().slice(1));
  }
  if (first === "") return "empty";
  if (first === "{" || first === "[") return "backup";
  return "csv";
}
