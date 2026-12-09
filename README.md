# Fuel Logger

A fuel and vehicle-cost tracker for iOS, Android and the web. Log a
fill-up in seconds, see real fuel economy over time, and get reminded before
you run dry.

**Your data never leaves your device.** There is no account, no server, no
analytics, no advertising and no third-party SDK. That is enforced by the
architecture, not just promised in a policy: there is no `fetch` call
anywhere in the app.

---

## Quick start

```bash
pnpm install          # pnpm only — the root preinstall rejects npm and yarn
pnpm run dev          # start the Expo dev server
pnpm run verify       # typecheck + every test
```

To run the app on a phone, install **Expo Go** and scan the QR code the dev
server prints, or build a native binary with EAS.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm run verify` | Typecheck every workspace, then run every test file. **This is the gate.** |
| `pnpm run test` | The tests alone. |
| `pnpm run typecheck` | Typecheck every workspace. |
| `pnpm --filter @workspace/mobile run dev` | Start the Expo dev server for the app. |
| `pnpm --filter @workspace/mobile run lint` | ESLint, via `expo lint`. |
| `pnpm --filter @workspace/mobile run legal:docs` | Regenerate `PRIVACY.md` and `TERMS.md` from `legal/content.ts`. |
| `pnpm --filter @workspace/mobile run serve` | Serve the static export, for checking the web build. |

> `docs/PRIVACY.md` and `docs/TERMS.md` are **generated**. Edit
> `artifacts/mobile/legal/content.ts` and run `legal:docs`. Never hand-edit
> them — the next regeneration will silently discard the change.

## Tests

```bash
cd artifacts/mobile
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/analytics.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/csvImport.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/data-fixes.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/domain-fixes.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/form-primitives.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/forms-fixes.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/icons.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/import-flow.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/imports.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/regressions.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/ui-fixes.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/widget-summary.test.ts
```

They run in **plain Node** — no simulator, no device, no React Native
runtime. That is possible because the domain layer is pure.

| File | What it covers |
| --- | --- |
| `tests/analytics.test.ts` | The fuel-economy mathematics: tank-to-tank accounting, unit conversion, calendar dates, CSV export, settings import. |
| `tests/csvImport.test.ts` | The CSV reader: the app's own export round-trips exactly, delimiter and decimal-separator detection, calendar-safe dates, unit detection and conversion, sectioned files, and duplicate skipping. |
| `tests/data-fixes.test.ts` | The second-pass data-layer defects: bad optional fields, settings reconciliation, reminder timing, non-Latin-digit locales, backup validation, and vehicle-removal cleanup in `utils/settingsOps.ts`. |
| `tests/domain-fixes.test.ts` | The second-pass domain defects: lifetime distance across resets, calendar-due reminders, trusted averages, grade and station prices, CO₂ factors, and locale unit guessing. |
| `tests/form-primitives.test.ts` | That the shared form primitives live in `components/form.tsx` and no screen declares its own copy. |
| `tests/forms-fixes.test.ts` | The second-pass form validation defects (`utils/formRules.ts`): a station chip's grade, tank-size input, and impossible or fractional maintenance entries. |
| `tests/icons.test.ts` | Every glyph handed to Feather exists in Feather, so nothing draws as "?" on Android and web. |
| `tests/import-flow.test.ts` | Import source detection — how the sheet tells a JSON backup from a CSV — and the pure export → detect → import → re-import flow. |
| `tests/imports.test.ts` | The deep imports the app depends on still exist in the installed packages. |
| `tests/regressions.test.ts` | The defects the 2026 audit found, one test per defect, each naming the failure it pins down. |
| `tests/ui-fixes.test.ts` | The second-pass display defects (`utils/displayRules.ts`): the current odometer after a reset, forecast tone, budget month, captions, and chart domains. |
| `tests/widget-summary.test.ts` | The home-screen widget's ready-to-show strings (`utils/widgetSummary.ts`): empty and not-enough states, a suspicious latest reading, an odometer reset, and metric and imperial. |

## Architecture

```
artifacts/mobile/
  app/          Screens, one directory per tab, expo-router file routing
  components/   Shared UI: the design system, cards, charts, dialogs, and
                form.tsx — the form primitives (Field, FieldGroup, Checkbox,
                Chip, FormGroup, StackedField, …) the four form screens share
  context/      SettingsContext and FuelContext — the only stateful layer
  utils/        The domain layer. Pure functions over plain data, including
                csvImport (the CSV reader), settingsOps, reminderSchedule,
                displayRules, formRules and importSource. pickTextFile is the
                one exception that touches the platform: it opens the system
                file picker (a file input on web) and hands back text.
  hooks/        Cross-cutting behaviour: reminders, money formatting, widget sync
  widgets/      The home-screen widgets: android/ (react-native-android-widget) and
                ios/ (expo-widgets), both rendering utils/widgetSummary.ts
  theme/        The design tokens and the light/dark palettes
  types/        The domain model
  tests/        The test suite
  docs/         PRIVACY, TERMS, SUBMISSION, and the codebase audit
```

### The one rule that matters

**`utils/analytics.ts` imports no React, no storage and no context.** It is
pure functions over plain data. That is what lets more than two hundred tests
run in plain Node with no simulator, and it is why the fuel-economy
mathematics can be trusted.

The dependency arrow points from framework → domain, never the reverse. It
used to point the other way — `utils/co2.ts` imported from
`context/FuelContext` — and the correction is recorded in the comment at the
top of `types/index.ts`.

### The domain rules

These are the rules the app implements. Each is covered by a test.

1. **Numbers are stored exactly as entered**, tagged with the unit system
   they were entered in. Nothing is normalised on write — converting a
   value the user can see and edit loses information and makes the stored
   record a lie. Conversion happens on read, where the display unit is
   known.
2. **Efficiency is derived, never stored.** It is a property of the gap
   *between* two fill-ups, not of one record. Storing it is what allowed it
   to drift out of date when a record was edited, deleted or backdated.
3. **Tank-to-tank accounting.** Economy is measurable only across an
   interval that starts and ends with a full tank. Partials accumulate and
   are charged to the next full tank.
4. **Dates are calendar dates, not instants.** A stored `2026-01-01` is read
   as local midnight, in the reader's own timezone. `parseIsoDate` and
   `todayIso` are the two halves of that round trip, and they live together
   so they cannot disagree.
5. **An odometer that goes backwards is a reset.** The interval ends there,
   no fuel is charged to it, and the record is flagged with that reason —
   a reset is *correct*, so it is never reported to the user as a bad
   reading.
6. **One definition per named statistic.** `effectivePricePerUnit` is
   computed once, in `deriveChain`, and every price figure in the app reads
   it. The dashboard's average price and the station table's average price
   are the same number.

### Two rules about numbers in fields

- **Every number reaches a numeric input through `utils/localeNumber.ts`.**
  `String(value)` always emits a period, and `parseLocalizedNumber` reads
  that period as a group separator in every comma-decimal locale — so a seed
  of `47.312` comes back as `47312`. Seed with `formatNumber`, parse with
  `parseLocalizedNumber`.
- **Every number in a message goes through `formatNumber` or the
  `Intl` formatters**, for the same reason.

## The audit

`artifacts/mobile/docs/audit.md` is a full audit of the codebase: 29
findings with evidence, a competitive analysis against Fuelio, Drivvo, aCar,
Mileage Tracker, Samsung Digital Vehicle and CarDash, and a prioritised
remediation roadmap.

The findings that were defects have been fixed, and a second audit pass
over the fixes found and fixed a further set of defects at their twins and
edges (recorded in the audit's Remediation status). The roadmap items that
were new features are deliberately not all built — see the roadmap's own
"Deferred" section for what was left out and why.

### What was deliberately not built

Two roadmap items remain unbuilt, and they are product positions rather
than gaps in the work:

- **Cloud sync (T-25)** — a product decision, not an engineering task. A
  backend reverses the app's strongest competitive claim and needs the
  privacy policy rewritten, so it should be decided by a person rather than
  arrived at by drift.
- **String localisation (T-26)** — the app is already international in units
  and currency; the UI is English-only. Worth doing properly, but it is a
  fortnight of work that should follow the corrections rather than precede
  them.

Four items that used to be on this list are now built:

- **CSV import (T-18)** — `utils/csvImport.ts` is a pure reader: it
  round-trips the app's own export, detects the delimiter and each column's
  decimal separator from the file itself, reads calendar dates without
  constructing a `Date` (with day/month order detection), detects and
  converts units, and gives rows deterministic ids so a re-import skips
  duplicates instead of doubling the history. It also reads the sectioned,
  Fuelio-style files that carry several tables in one file. The import sheet
  shows how the file was read — mapped columns, detected units and date
  order, rejected rows — before anything is written. Its limits are worth
  stating plainly: it is tested against the app's own export and against
  synthetic files modelled on other apps' formats, but it has **not** been
  verified against real exports from Fuelio, Drivvo or aCar, and it reads
  UTF-8 text only.
- **A home-screen widget (T-23)** — both platforms render one summary,
  `utils/widgetSummary.ts`: the active vehicle's latest fuel economy (its
  usual instead when the latest reading is flagged suspicious), its last
  fill-up, and the next fill-up — as a calendar date while it is still in
  the future, and as "Fill-up due about now" once it is due or past, since
  a projected date clamped to the day the summary was built would go
  stale on a widget that may sit undrawn for days. Tapping the widget
  opens the fill-up form; the empty state opens the app. Both platforms
  are refreshed when the data changes and again when the app returns to
  the foreground; Android (`react-native-android-widget`,
  `widgets/android/`) is also refreshed by a background task handler
  every four hours, while iOS (`expo-widgets`, `widgets/ios/`) has no
  background refresh and receives only snapshots through
  `hooks/useWidgetSync.ts`. A widget exists only in a development
  or store build — **not in Expo Go**, which has neither native module.
  Both widgets are built by the same pure summary function from the same
  derived chain the dashboard reads, and the Android background handler
  reads storage through the same normalisers the running app uses. What
  was verified: the summary in plain Node (`tests/widget-summary.test.ts`),
  that the widget names in code match `app.json`, that the config values
  `app.json` sets (widget families, sizes, resize mode, update period,
  font files) are ones the installed plugins declare and accept, and
  every symbol the widget files import is declared by the installed
  packages (`tests/imports.test.ts` — names, config values and imported
  symbols, not rendering), that `expo config --type introspect`
  evaluates both config plugins, and that the web build is unaffected.
  What was **not** verified: anything on a device — adding the widget to
  a home screen, light/dark rendering, the tap-through, or the Android
  Gradle build and the iOS widget extension, none of which this machine
  can build.
- **A file picker for import** — `utils/pickTextFile.ts` opens a file input
  on web and `expo-file-system`'s `File.pickFileAsync` on native; pasting
  the file's contents remains as a fallback. The content, not the name or
  type a provider claims, routes the import to the backup reader or the CSV
  reader (`utils/importSource.ts`).
- **The form extraction (T-11)** — `components/form.tsx` now holds the form
  primitives that `app/log.tsx`, `app/trip.tsx`, `app/vehicle.tsx` and
  `app/maintenance.tsx` each used to define, in the two families the screens
  actually use (the sheet family's `Field`/`FieldGroup`/`FieldRow` and the
  grouped family's `FormGroup`/`StackedField`), including the sheet family's
  Cancel/Save bar, `SheetBar` — the one bar `app/log.tsx` and `app/trip.tsx`
  used to define separately, now in `components/form.tsx` and sized by
  `theme.platform.minTouch` (44 on iOS, 48 on Android). The guard in
  `tests/form-primitives.test.ts` covers it alongside the listed primitives,
  so a local copy in a screen fails the suite.

Two findings from the second audit pass were open design questions. Both
are now decided, and the decisions are implemented rather than left to drift:

- The **price chart** and the **average-price statistic** now measure the
  same population, and the statistic is the one that stayed: the chart plots
  full-tank fill-ups in the range, falling back to every fill-up only when
  the range holds no full tank (the fallback `summariseStations` uses), and
  its caption and readout say when partials were left out.
- `components/stats-utils.ts`'s `sliceRange` keeps the behaviour and drops
  the wrong words: a filtered range keeps the first in-range tank's economy
  figure, measured from a full tank before the range, because a tank's
  economy belongs to the day it was filled — a range reports the tanks
  completed in it. The range's economy can therefore include distance driven
  shortly before the range began, while its spend and volume stay exact to
  the range; the comment now says so, and a test pins it.

None of the two unbuilt items are correctness defects. They are the cost
of having fixed the defects first.

## Things that look wrong but are not

- **Runtime packages in `devDependencies`.** Correct for Expo: Metro bundles
  from the app package, and `expo install` puts everything there by default.
- **Deep imports of `expo-notifications` and `expo-router`.** Deliberate.
  The notifications barrel registers a global push-token listener as an
  import side effect — ~62 KB the app never runs. `tests/imports.test.ts`
  asserts the paths still exist.
- **`lib/*` and `artifacts/api-server`.** Unused template scaffolding. See
  `lib/README.md`.
- **Two `braces` advisories from `pnpm audit`.** Build-time only, reached
  through Metro, not in the shipped bundle, and no patched version exists
  upstream.
