/**
 * Tests for the deep imports the app depends on.
 *
 * Run with:
 *   pnpm --filter @workspace/scripts exec tsx artifacts/mobile/tests/imports.test.ts
 *
 * `expo-notifications` and `expo-router` are imported through their own
 * build paths rather than their package roots:
 *
 *  - the notifications barrel re-exports the whole push-token stack and
 *    registers a global listener as an import side effect, which is ~62 KB of
 *    source the app never runs;
 *  - `usePreventRemove` is not re-exported from expo-router's root at all.
 *
 * Neither package's package.json has an "exports" field, so these paths are
 * NOT gated by semver: a patch release can move or remove them. That is a
 * deliberate trade-off, and this file is the thing that makes it safe — an
 * upstream restructure fails the build instead of the app.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${e instanceof Error ? e.message : String(e)}`);
  }
}

const require = createRequire(import.meta.url);

/** The app's source root, so the checks below read the real screens. */
const APP_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");

/** The directory a package resolves to, from its own package.json. */
function packageDir(name: string): string {
  const manifest = require.resolve(`${name}/package.json`);
  return dirname(manifest);
}

/**
 * Asserts that a deep import path still exists in the installed package.
 *
 * The check is on the FILESYSTEM rather than on a successful import, because
 * the app's own bundler resolves these with platform-specific extensions
 * (".android.js" and the no-op stub) that plain Node cannot pick. The
 * extension-less form is what Metro looks for, so its presence is what
 * matters.
 */
function assertDeepImportExists(packageName: string, deepPath: string): void {
  const base = packageDir(packageName);
  const target = resolve(base, deepPath);
  const candidates = [
    target,
    `${target}.js`,
    `${target}.ts`,
    `${target}.d.ts`,
    join(target, "index.js"),
    join(target, "index.ts"),
  ];
  assert.ok(
    candidates.some((candidate) => existsSync(candidate)),
    `${packageName}/${deepPath} no longer exists in ${base}`,
  );
}

function asRecord(value: unknown, what: string): Record<string, unknown> {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${what} is not an object`,
  );
  return value as Record<string, unknown>;
}

function readAppJson(): Record<string, unknown> {
  return asRecord(
    JSON.parse(readFileSync(resolve(APP_ROOT, "app.json"), "utf8")) as unknown,
    "app.json",
  ).expo as Record<string, unknown>;
}

function readPackageJson(): Record<string, unknown> {
  return asRecord(
    JSON.parse(readFileSync(resolve(APP_ROOT, "package.json"), "utf8")) as unknown,
    "package.json",
  );
}

/** Options of a config plugin entry, whether written bare or as [name, options]. */
function pluginOptions(plugins: unknown[], name: string): Record<string, unknown> {
  for (const entry of plugins) {
    if (entry === name) return {};
    if (Array.isArray(entry) && entry[0] === name) {
      return asRecord(entry[1] ?? {}, `the ${name} plugin options`);
    }
  }
  assert.fail(`${name} is not in app.json's plugins`);
}

function widgetsOf(options: Record<string, unknown>, plugin: string): Record<string, unknown>[] {
  const widgets = options.widgets;
  assert.ok(Array.isArray(widgets), `${plugin} declares no widgets list`);
  return widgets.map((w) => asRecord(w, `a ${plugin} widget`));
}

/** The names in a `import { ... } from "module"` list in source text, aliases resolved to the imported name. */
function parseNamedImports(source: string, moduleName: string): string[] {
  const escaped = moduleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*["']${escaped}["']`,
    "g",
  );
  const names: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    for (const part of match[1].split(",")) {
      const trimmed = part.trim().replace(/^type\s+/, "");
      if (trimmed === "") continue;
      names.push(trimmed.split(/\s+as\s+/)[0].trim());
    }
  }
  return names;
}

function collectDeclarationFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectDeclarationFiles(full, out);
    else if (entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/** Every name exported by the .d.ts files under a directory, re-exports followed by walking the tree. */
function declaredNamesUnder(
  dir: string,
  excludeDir?: string,
): Set<string> {
  const names = new Set<string>();
  for (const file of collectDeclarationFiles(dir)) {
    if (excludeDir !== undefined && file.startsWith(excludeDir)) continue;
    const text = readFileSync(file, "utf8");
    const declRe =
      /export\s+(?:declare\s+)?(?:const|function|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g;
    let m: RegExpExecArray | null;
    while ((m = declRe.exec(text)) !== null) names.add(m[1]);
    const listRe = /export\s*\{([^}]*)\}/g;
    while ((m = listRe.exec(text)) !== null) {
      for (const part of m[1].split(",")) {
        const trimmed = part.trim().replace(/^type\s+/, "");
        if (trimmed === "") continue;
        names.add(trimmed.split(/\s+as\s+/)[0].trim());
      }
    }
  }
  return names;
}

console.log("\nexpo-notifications — the scheduling surface, imported by path");

test("every deep import the reminders hook uses still exists", () => {
  const paths = [
    "build/NotificationPermissions",
    "build/NotificationChannelManager.types",
    "build/NotificationsHandler",
    "build/Notifications.types",
    "build/cancelScheduledNotificationAsync",
    "build/scheduleNotificationAsync",
    "build/setNotificationChannelAsync",
    "build/getAllScheduledNotificationsAsync",
  ];
  for (const path of paths) {
    assertDeepImportExists("expo-notifications", path);
  }
});

console.log("\nexpo-router — the unsaved-changes guard, imported by path");

test("the usePreventRemove deep import still exists", () => {
  assertDeepImportExists(
    "expo-router",
    "build/react-navigation/core/usePreventRemove",
  );
});

console.log("\nexpo-file-system — the import picker, declared on the File class");

test("expo-file-system still declares pickFileAsync for picking an import file", () => {
  // utils/pickTextFile.ts calls File.pickFileAsync({ mimeTypes: ["*/*"] })
  // through a dynamic import on native. It is a public static, not a deep
  // import, but an upstream removal or rename would otherwise fail only on a
  // device, at the moment a user tries to import. Reading the declaration is
  // what makes that a build failure instead.
  const declarations = readFileSync(
    resolve(packageDir("expo-file-system"), "build/File.d.ts"),
    "utf8",
  );
  assert.ok(
    declarations.includes("static pickFileAsync"),
    "expo-file-system no longer declares File.pickFileAsync",
  );
  assert.ok(
    declarations.includes("PickSingleFileOptions"),
    "expo-file-system no longer declares the single-file picker options",
  );
});

/**
 * A destructive action that must cascade, asserted at the source level.
 *
 * Deleting a vehicle has to delete its fill-ups with it. A vehicle and its
 * history live in two different stores, and the vehicle is the foreign key
 * for the history, so deleting one without the other leaves records in
 * storage that no screen can show and that nothing in the app can reach.
 *
 * There are TWO places that offer "delete this vehicle" — the Settings
 * screen and the vehicle screen — and the cascade was added to only one of
 * them. The other told the user the only way back was restoring a backup,
 * which replaces the whole history and reconnects nothing.
 *
 * The cascade lives in a React context, so it cannot be exercised in plain
 * Node the way the domain layer can. Reading the source is the next best
 * thing: it cannot prove the behaviour, but it does fail loudly the moment a
 * third call site is added without the cascade, which is the failure that
 * actually happened.
 *
 * So the scan walks the tree instead of reading a hard-coded list of files:
 * a list (with a `continue` for a file that no longer contains the literal)
 * passed silently when a third call site appeared, or a known one was
 * renamed — the opposite of what this guard claims. Comments are stripped
 * first, so a commented-out call neither counts as a call site nor hides a
 * missing cascade behind a commented-out cascade.
 */
console.log(
  "\nvehicle deletion — every call site must cascade to the fill-ups",
);

const VEHICLE_DELETE_CALL_SITES = [
  "app/(tabs)/settings.tsx",
  "app/vehicle.tsx",
];

/** Source with // and /* ... *\/ comments blanked, string contents kept. */
function stripSourceComments(source: string): string {
  let out = "";
  let state: "code" | "line" | "block" | "single" | "double" | "template" = "code";
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = i + 1 < source.length ? source[i + 1] : "";
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        i++;
      } else if (ch === "/" && next === "*") {
        state = "block";
        i++;
      } else if (ch === "'") {
        state = "single";
        out += ch;
      } else if (ch === '"') {
        state = "double";
        out += ch;
      } else if (ch === "`") {
        state = "template";
        out += ch;
      } else {
        out += ch;
      }
    } else if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += ch;
      }
    } else if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        i++;
      } else if (ch === "\n") {
        out += ch;
      }
    } else {
      out += ch;
      if (ch === "\\") {
        if (i + 1 < source.length) {
          out += source[i + 1];
          i++;
        }
      } else if (
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch === "`")
      ) {
        state = "code";
      }
    }
  }
  return out;
}

function collectAppSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectAppSourceFiles(full, out);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

/**
 * Whether the source CALLS deleteVehicle. Definitions are excluded
 * precisely, not by file name: a `function deleteVehicle(` declaration is
 * skipped, and the context's own definitions never match the call shape at
 * all — the interface member is `deleteVehicle: (id: string) => void` (a
 * colon, not a parenthesis, follows the name) and the implementation is a
 * `useCallback` assigned to a const.
 */
function callsDeleteVehicle(code: string): boolean {
  const callRe = /\bdeleteVehicle\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = callRe.exec(code)) !== null) {
    const before = code.slice(0, match.index).trimEnd();
    if (/\bfunction$/.test(before)) continue;
    return true;
  }
  return false;
}

/** The text from the `{` at `open` to its matching `}`, string contents skipped. */
function braceSlice(text: string, open: number): string {
  let depth = 0;
  let state: "code" | "single" | "double" | "template" = "code";
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (state === "code") {
      if (ch === "'") state = "single";
      else if (ch === '"') state = "double";
      else if (ch === "`") state = "template";
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) return text.slice(open, i + 1);
      }
    } else if (ch === "\\") {
      i++;
    } else if (
      (state === "single" && ch === "'") ||
      (state === "double" && ch === '"') ||
      (state === "template" && ch === "`")
    ) {
      state = "code";
    }
  }
  assert.fail("brace block never closes");
  throw new Error("brace block never closes");
}

/**
 * The handler body enclosing `at`: from the nearest arrow-function body
 * opened before it to that body's matching close. A cascade elsewhere in
 * the file — another handler, after an early return — cannot satisfy a
 * check made inside this slice.
 */
function enclosingHandler(code: string, at: number): string {
  const arrowAt = code.lastIndexOf("=> {", at);
  assert.ok(arrowAt !== -1, "the deleteVehicle call is not inside an arrow handler");
  const open = code.indexOf("{", arrowAt);
  return braceSlice(code, open);
}

test("every screen that deletes a vehicle deletes its fill-ups too", () => {
  const files = ["app", "components", "hooks", "context"].flatMap((root) =>
    collectAppSourceFiles(resolve(APP_ROOT, root)),
  );
  assert.ok(files.length > 0, "the scan found no source files to look through");
  const callSites: string[] = [];
  for (const file of files) {
    const code = stripSourceComments(readFileSync(file, "utf8"));
    if (!callsDeleteVehicle(code)) continue;
    const shown = file.slice(APP_ROOT.length + 1);
    // The cascade must sit in the same handler as the deleteVehicle call,
    // before it: a cascade call that survives somewhere unrelated in the
    // file would strand the fill-ups again while passing a file-wide check.
    const callAt = code.search(/\bdeleteVehicle\s*\(/);
    const handler = enclosingHandler(code, callAt);
    const cascadeAt = handler.search(/\bdeleteFillUpsForVehicle\s*\(/);
    assert.ok(
      cascadeAt !== -1,
      `${shown} deletes a vehicle without cascading to its fill-ups in the same handler, which strands them`,
    );
    assert.ok(
      cascadeAt < handler.search(/\bdeleteVehicle\s*\(/),
      `${shown} cascades only after deleteVehicle runs in the same handler`,
    );
    callSites.push(shown);
  }
  // The scan must not be able to pass vacuously: the two known call sites
  // (Settings and the vehicle screen) have to be among what it found, by
  // path, so a third site added without the cascade fails in the loop
  // above, and a rename that drops a known site fails here — a count
  // would still pass if a known site vanished and another file took its
  // place.
  for (const known of VEHICLE_DELETE_CALL_SITES) {
    assert.ok(
      callSites.includes(known),
      `${known} no longer calls deleteVehicle (found: ${callSites.join(", ") || "none"})`,
    );
  }
});

test("no screen promises a backup restore that the app cannot deliver", () => {
  // The old recovery text was factually wrong: importing a backup REPLACES
  // the history, so it cannot restore records that are merely unreachable.
  // The app now has a real recovery — reattach the stranded records to a
  // vehicle — and the text must not point at the one that does not work.
  for (const file of VEHICLE_DELETE_CALL_SITES) {
    const source = readFileSync(resolve(APP_ROOT, file), "utf8");
    // Only the text the user is shown, not the comments that explain why.
    const shownToUser = source
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n");
    assert.ok(
      !/restoring a backup/.test(shownToUser),
      `${file} still tells the user a backup restore is the way back`,
    );
  }
});

console.log("\nhome-screen widgets — the APIs the feature calls, declared upstream");

test("expo-widgets still declares createWidget and snapshot updates", () => {
  // widgets/ios/FuelEconomyWidget.tsx builds the widget with createWidget
  // and hooks/useWidgetSync.ts pushes to it with updateSnapshot. Both are
  // called from app code, so a rename upstream must fail here rather than
  // on a device.
  const declarations = readFileSync(
    resolve(packageDir("expo-widgets"), "build/Widgets.d.ts"),
    "utf8",
  );
  assert.ok(declarations.includes("declare function createWidget"), "createWidget is gone");
  assert.ok(declarations.includes("updateSnapshot"), "updateSnapshot is gone");
});

test("@expo/ui still declares the widgetURL tap-through modifier", () => {
  // The iOS widget opens fuellogger://log through this modifier; without
  // it a tap would open the app at whatever screen it last showed.
  const declarations = readFileSync(
    resolve(packageDir("@expo/ui"), "build/swift-ui/modifiers/widgets.d.ts"),
    "utf8",
  );
  assert.ok(declarations.includes("widgetURL"), "widgetURL is gone");
});

test("react-native-android-widget still declares its handler, update and primitives", () => {
  // widgets/android/widgetTaskHandler.tsx registers the task handler,
  // hooks/useWidgetSync.ts refreshes through requestWidgetUpdate, and the
  // widget itself is FlexWidget/TextWidget with an OPEN_URI deep link.
  const base = packageDir("react-native-android-widget");
  const read = (path: string) => readFileSync(resolve(base, path), "utf8");
  assert.ok(
    read("lib/typescript/api/register-widget-task-handler.d.ts").includes(
      "registerWidgetTaskHandler",
    ),
    "registerWidgetTaskHandler is gone",
  );
  assert.ok(
    read("lib/typescript/api/request-widget-update.d.ts").includes("requestWidgetUpdate"),
    "requestWidgetUpdate is gone",
  );
  assert.ok(
    read("lib/typescript/widgets/FlexWidget.d.ts").includes("FlexWidget"),
    "FlexWidget is gone",
  );
  assert.ok(
    read("lib/typescript/widgets/TextWidget.d.ts").includes("TextWidget"),
    "TextWidget is gone",
  );
  assert.ok(
    read("lib/typescript/widgets/utils/click-action.d.ts").includes("OPEN_URI"),
    "the OPEN_URI click action is gone",
  );
});

test("both widget config plugins still declare the options app.json sets", () => {
  // app.json passes supportedFamilies to expo-widgets and
  // updatePeriodMillis / targetCellWidth to react-native-android-widget.
  // A plugin that stopped accepting one would drop it silently at
  // prebuild, so the declaration is asserted here — and, since a declared
  // option with a value the plugin no longer accepts is dropped just as
  // silently, the actual values in app.json are asserted against the
  // installed plugins' own declared families and unions.
  const iosPlugin = readFileSync(
    resolve(packageDir("expo-widgets"), "plugin/build/types/WidgetConfig.type.d.ts"),
    "utf8",
  );
  assert.ok(iosPlugin.includes("supportedFamilies"), "supportedFamilies is gone");
  const androidPluginText = readFileSync(
    resolve(
      packageDir("react-native-android-widget"),
      "lib/typescript/config-plugin.type.d.ts",
    ),
    "utf8",
  );
  assert.ok(androidPluginText.includes("updatePeriodMillis"), "updatePeriodMillis is gone");
  assert.ok(androidPluginText.includes("targetCellWidth"), "targetCellWidth is gone");

  const expo = readAppJson();
  const plugins = expo.plugins;
  assert.ok(Array.isArray(plugins), "app.json declares no plugins");

  // iOS: exactly one widget named FuelEconomyWidget, and every family it
  // asks for is one the installed plugin declares.
  const iosOptions = pluginOptions(plugins, "expo-widgets");
  const iosWidgets = widgetsOf(iosOptions, "expo-widgets");
  const iosNamed = iosWidgets.filter((w) => w.name === "FuelEconomyWidget");
  assert.equal(iosNamed.length, 1, "expo-widgets must declare exactly one FuelEconomyWidget");
  const familyTypes = readFileSync(
    resolve(packageDir("expo-widgets"), "plugin/build/types/WidgetFamily.type.d.ts"),
    "utf8",
  );
  const families = new Set<string>();
  const familyRe = /readonly\s+\w+:\s*"([^"]+)"/g;
  let familyMatch: RegExpExecArray | null;
  while ((familyMatch = familyRe.exec(familyTypes)) !== null) {
    families.add(familyMatch[1]);
  }
  assert.ok(families.size > 0, "no widget families parsed from the installed plugin types");
  const iosConfig = asRecord(iosNamed[0].ios, "the iOS widget's ios config");
  const supported = iosConfig.supportedFamilies;
  assert.ok(
    Array.isArray(supported) && supported.length > 0,
    "the iOS widget declares no supportedFamilies",
  );
  for (const family of supported) {
    assert.ok(
      typeof family === "string" && families.has(family),
      `supportedFamilies entry ${String(family)} is not a family the installed expo-widgets plugin declares`,
    );
  }

  // Android: one widget under the SAME name, dp sizes, a resizeMode from
  // the installed union, an update period at or above the plugin's
  // 30-minute floor, and font paths that exist on disk.
  const androidOptions = pluginOptions(plugins, "react-native-android-widget");
  const androidWidgets = widgetsOf(androidOptions, "react-native-android-widget");
  const androidNamed = androidWidgets.filter((w) => w.name === iosNamed[0].name);
  assert.equal(
    androidNamed.length,
    1,
    "react-native-android-widget must declare exactly one widget with the iOS widget's name",
  );
  const androidWidget = androidNamed[0];
  for (const key of ["minWidth", "minHeight"] as const) {
    const value = androidWidget[key];
    assert.ok(
      typeof value === "string" && /^\d+dp$/.test(value),
      `${key} ${String(value)} is not a <number>dp size`,
    );
  }
  const resizeDecl = /resizeMode\?:\s*([^;]+);/.exec(androidPluginText);
  assert.ok(resizeDecl !== null, "no resizeMode union in the installed Android plugin types");
  const resizeModes = new Set<string>();
  const quoteRe = /'([^']+)'/g;
  let quoteMatch: RegExpExecArray | null;
  while ((quoteMatch = quoteRe.exec(resizeDecl[1])) !== null) {
    resizeModes.add(quoteMatch[1]);
  }
  assert.ok(
    typeof androidWidget.resizeMode === "string" &&
      resizeModes.has(androidWidget.resizeMode),
    `resizeMode ${String(androidWidget.resizeMode)} is not in the installed plugin's union`,
  );
  const period = androidWidget.updatePeriodMillis;
  assert.ok(
    typeof period === "number" && period >= 30 * 60 * 1000,
    `updatePeriodMillis ${String(period)} is below the plugin's 30-minute floor`,
  );
  const fonts = androidOptions.fonts;
  assert.ok(Array.isArray(fonts) && fonts.length > 0, "the Android widget declares no fonts");
  for (const font of fonts) {
    assert.ok(
      typeof font === "string" && existsSync(resolve(APP_ROOT, font)),
      `Android widget font ${String(font)} does not exist on disk`,
    );
  }
});

console.log("\nhome-screen widgets — app.json, sources and entry point agree");

test("the widget names in code equal the names app.json declares", () => {
  // The names are read out of the source text, not imported: both widget
  // files need react-native, which plain Node has not got. A rename on
  // either side alone would register a widget the home screen never
  // shows, with no error anywhere.
  const expo = readAppJson();
  const plugins = expo.plugins;
  assert.ok(Array.isArray(plugins), "app.json declares no plugins");
  const iosName = widgetsOf(pluginOptions(plugins, "expo-widgets"), "expo-widgets")[0]
    .name;
  const androidName = widgetsOf(
    pluginOptions(plugins, "react-native-android-widget"),
    "react-native-android-widget",
  )[0].name;

  const iosSource = readFileSync(
    resolve(APP_ROOT, "widgets/ios/FuelEconomyWidget.tsx"),
    "utf8",
  );
  const iosCreate = /createWidget(?:<[^>]*>)?\(\s*["']([^"']+)["']/.exec(iosSource);
  assert.ok(iosCreate !== null, "the iOS widget never calls createWidget with a name");
  assert.equal(iosCreate[1], iosName);

  const androidSource = readFileSync(
    resolve(APP_ROOT, "widgets/android/FuelEconomyWidget.tsx"),
    "utf8",
  );
  const androidConst = /ANDROID_WIDGET_NAME\s*=\s*["']([^"']+)["']/.exec(androidSource);
  assert.ok(androidConst !== null, "ANDROID_WIDGET_NAME is not declared in the Android widget");
  assert.equal(androidConst[1], androidName);
});

test("every @expo/ui symbol the iOS widget imports is declared by the installed package", () => {
  // Parsed out of the source and checked against the installed .d.ts
  // files, the way the expo-file-system picker check above works: a
  // rename upstream must fail here rather than in the iOS extension,
  // which cannot even be compiled on this machine.
  const iosSource = readFileSync(
    resolve(APP_ROOT, "widgets/ios/FuelEconomyWidget.tsx"),
    "utf8",
  );
  const uiDir = packageDir("@expo/ui");
  const components = declaredNamesUnder(
    resolve(uiDir, "build/swift-ui"),
    resolve(uiDir, "build/swift-ui/modifiers"),
  );
  for (const name of parseNamedImports(iosSource, "@expo/ui/swift-ui")) {
    assert.ok(
      components.has(name),
      `@expo/ui/swift-ui no longer declares ${name}, which the iOS widget imports`,
    );
  }
  const modifiers = declaredNamesUnder(resolve(uiDir, "build/swift-ui/modifiers"));
  for (const name of parseNamedImports(iosSource, "@expo/ui/swift-ui/modifiers")) {
    assert.ok(
      modifiers.has(name),
      `@expo/ui/swift-ui/modifiers no longer declares ${name}, which the iOS widget imports`,
    );
  }
});

/**
 * Names a createWidget body may reference besides its own locals: only the
 * exports of @expo/ui/swift-ui and .../modifiers exist where the body is
 * evaluated, so a module-scope constant or any other import used inside it
 * breaks the iOS extension build — the one build this machine cannot run.
 */
const WIDGET_BODY_GLOBALS = new Set([
  "true", "false", "null", "undefined", "this", "NaN", "Infinity",
  "Math", "JSON", "Number", "String", "Boolean", "Array", "Object",
  "Date", "RegExp", "parseInt", "parseFloat", "isNaN", "isFinite",
  "encodeURIComponent", "decodeURIComponent",
]);
const WIDGET_BODY_KEYWORDS = new Set([
  "const", "let", "var", "return", "if", "else", "new", "typeof",
  "function", "for", "of", "in", "while", "do", "switch", "case",
  "break", "continue", "try", "catch", "finally", "throw",
]);

/** Local names bound by `import { ... } from "module"`, aliases resolved. */
function localImportNames(source: string, moduleName: string): string[] {
  const escaped = moduleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*["']${escaped}["']`,
    "g",
  );
  const names: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    for (const part of match[1].split(",")) {
      const trimmed = part.trim().replace(/^type\s+/, "");
      if (trimmed === "") continue;
      const pieces = trimmed.split(/\s+as\s+/);
      names.push(pieces[pieces.length - 1].trim());
    }
  }
  return names;
}

/** String contents blanked (length preserved), so literals yield no identifiers. */
function blankStrings(text: string): string {
  let out = "";
  let state: "code" | "single" | "double" | "template" = "code";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (state === "code") {
      if (ch === "'") state = "single";
      else if (ch === '"') state = "double";
      else if (ch === "`") state = "template";
      out += ch;
    } else {
      const closes =
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch === "`");
      if (ch === "\\") {
        out += " ";
        if (i + 1 < text.length) {
          out += text[i + 1] === "\n" ? "\n" : " ";
          i++;
        }
      } else {
        out += ch === "\n" ? "\n" : closes ? ch : " ";
        if (closes) state = "code";
      }
    }
  }
  return out;
}

/**
 * Identifiers referenced by the createWidget callback body that are not
 * allowed there: a parameter, a local declared inside the body, a property
 * name (after a dot), an object key, a JSX attribute name, a JS global or
 * keyword, or a name imported from one of the two swift-ui modules.
 */
function widgetBodyViolations(sourceText: string): string[] {
  const widgetAt = sourceText.indexOf("createWidget");
  assert.ok(widgetAt !== -1, "the widget source never calls createWidget");
  const arrow = /\(\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\)\s*=>\s*\{/.exec(
    sourceText.slice(widgetAt),
  );
  assert.ok(arrow !== null, "the createWidget callback parameters are not found");
  const params = [arrow[1], arrow[2]];
  const open = widgetAt + arrow.index + arrow[0].length - 1;
  const body = blankStrings(stripSourceComments(braceSlice(sourceText, open)));

  const allowed = new Set<string>([
    ...params,
    ...WIDGET_BODY_GLOBALS,
    ...WIDGET_BODY_KEYWORDS,
    ...localImportNames(sourceText, "@expo/ui/swift-ui"),
    ...localImportNames(sourceText, "@expo/ui/swift-ui/modifiers"),
  ]);
  for (const m of body.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g)) {
    allowed.add(m[1]);
  }
  for (const m of body.matchAll(/\b(?:const|let|var)\s+[[{]([^}\]]*)[}\]]/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/[:=]/)[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) allowed.add(name);
    }
  }

  const violations: string[] = [];
  for (const m of body.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const name = m[0];
    if (allowed.has(name)) continue;
    const before = body.slice(0, m.index).trimEnd();
    if (before.endsWith(".")) continue; // a property name
    const after = body.slice(m.index + name.length).trimStart();
    const prevToken = before.slice(-1);
    if (after.startsWith(":") && (prevToken === "{" || prevToken === ",")) continue; // object key
    if (after.startsWith("=") && !after.startsWith("==") && !after.startsWith("=>")) continue; // JSX attribute / assignment target
    if (!violations.includes(name)) violations.push(name);
  }
  return violations;
}

test("the iOS widget body references only swift-ui names, its parameters and its own locals", () => {
  const iosSource = readFileSync(
    resolve(APP_ROOT, "widgets/ios/FuelEconomyWidget.tsx"),
    "utf8",
  );
  assert.deepEqual(
    widgetBodyViolations(iosSource),
    [],
    "the createWidget body is evaluated where only swift-ui exports exist",
  );

  // A module-scope constant used in the body is left behind when the body
  // is lifted into the extension — the file's own header warns against it.
  const withModuleConstant =
    'const moduleAccent = "#000000";\n' +
    iosSource.replace("foregroundStyle(secondary)", "foregroundStyle(moduleAccent)");
  assert.deepEqual(
    widgetBodyViolations(withModuleConstant),
    ["moduleAccent"],
    "a module-scope constant used in the body must be caught",
  );

  // An imported non-swift-ui function is likewise absent in the extension.
  const withForeignImport =
    'import { formatNumber } from "@/utils/localeNumber";\n' +
    iosSource.replace(
      "{props.headlineValue}",
      "{formatNumber(props.headlineValue)}",
    );
  assert.deepEqual(
    widgetBodyViolations(withForeignImport),
    ["formatNumber"],
    "a non-swift-ui import used in the body must be caught",
  );
});

test("every react-native-android-widget symbol the Android widget files import is declared upstream", () => {
  const declared = declaredNamesUnder(
    resolve(packageDir("react-native-android-widget"), "lib/typescript"),
  );
  for (const file of [
    "widgets/android/widgetTaskHandler.tsx",
    "widgets/android/FuelEconomyWidget.tsx",
  ]) {
    const source = readFileSync(resolve(APP_ROOT, file), "utf8");
    for (const name of parseNamedImports(source, "react-native-android-widget")) {
      assert.ok(
        declared.has(name),
        `react-native-android-widget no longer declares ${name}, which ${file} imports`,
      );
    }
  }
});

test("package.json points at index.ts, which registers the widget before the router entry", () => {
  // If "main" moved, the widget registration in index.ts would silently
  // stop running. If the router entry loaded first, the registration
  // after it would never be reached either — ES imports are hoisted, but
  // these are require() calls, so their written order is the run order.
  assert.equal(readPackageJson().main, "./index.ts");
  const entry = readFileSync(resolve(APP_ROOT, "index.ts"), "utf8");
  const widgetAt = entry.search(/require\(\s*["'][^"']*widgetTaskHandler["']\s*\)/);
  const routerAt = entry.search(/require\(\s*["']expo-router\/entry["']\s*\)/);
  assert.ok(widgetAt >= 0, "index.ts never requires the Android widget task handler");
  assert.ok(routerAt >= 0, "index.ts never requires expo-router/entry");
  assert.ok(
    widgetAt < routerAt,
    "index.ts requires expo-router/entry before registering the widget task handler",
  );
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
