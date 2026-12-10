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
pnpm --filter @workspace/mobile run dev    # dev server for a development build
pnpm --filter @workspace/mobile run start  # dev server for Expo Go
pnpm run verify       # typecheck + every test
```

There is no `dev` script at the repo root. The mobile `dev` script opens a
development build — `expo-dev-client` is installed, and the widgets cannot
run in Expo Go, so this is the build to test them in. The mobile `start`
scripts use Expo Go instead: install **Expo Go** on a phone and scan the QR
code the dev server prints, or build a native binary with EAS.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm run verify` | Typecheck (below), then run every test file. **This is the gate**, with lint, `expo-doctor` and `bundle:check` alongside it in CI, plus a legal-docs step that regenerates `docs/PRIVACY.md`/`TERMS.md` and fails if the committed copies differ. |
| `pnpm run test` | The tests alone. |
| `pnpm run typecheck` | `tsc --build` over the `lib/` projects, then the `typecheck` script of every `artifacts/` workspace and the `scripts` workspace that declares one — today the mobile app, `api-server`, `mockup-sandbox` and `scripts`. It does not typecheck the whole repo by magic: a workspace with no `typecheck` script is skipped (`--if-present`). |
| `pnpm --filter @workspace/mobile run dev` | Start the Expo dev server for a development build (`expo-dev-client` is installed). |
| `pnpm --filter @workspace/mobile run start` | Start the dev server for Expo Go (`--go`). The `start:usb` / `start:tailscale` variants tunnel it to a phone. |
| `pnpm --filter @workspace/mobile run bundle:check` | Bundle the app for Android and iOS. A CI step, because the React Compiler rejects some code that typecheck, lint and the unit tests accept — only bundling finds it. |
| `pnpm --filter @workspace/mobile run lint` | ESLint, via `expo lint`. |
| `pnpm --filter @workspace/mobile run legal:docs` | Regenerate `PRIVACY.md` and `TERMS.md` from `legal/content.ts`. |
| `pnpm --filter @workspace/mobile run serve` | Serve the Expo Go static deployment in `static-build/` — the directory `scripts/build.js` creates, holding the platform manifests and bundles Expo Go loads (plus the landing page `server/serve.js` answers at `/`). It does **not** serve the web export: for the web build, `pnpm run e2e` exports to `e2e/.web` and serves that itself, or export with `expo export -p web` and serve the default `dist/` with any static server. |
| `pnpm run e2e` | Export the web build and run the Playwright layout suite (`e2e/app.spec.ts`). |
| `pnpm run test:locales` | Run every test file under three locale/time-zone pairs (German in New York, Persian in Tehran, French in Kiritimati). The plain suite runs in UTC on the host locale, where the calendar and decimal-comma tests cannot fail; this gate is where they can. |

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
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-data.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-domain.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-forms.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-follow.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-stats.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass1-tabs.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-app.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-domain.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-forms.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-stats.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass2-tabs.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-domain.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-forms.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-guards.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-stats.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/pass3-tabs.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/toolchain.test.ts
```

They run in **plain Node** — no simulator, no device, no React Native
runtime. That is possible because the domain layer is pure.

`pnpm run verify` is the typecheck plus this suite. `pnpm run test:locales`
runs the same suite under three locale/time-zone pairs, because on the host
locale in UTC the calendar-date and comma-decimal tests cannot fail — a
regression to UTC-midnight parsing or a period-only number parser passes
there and is caught here. CI runs four further
gates beside it: lint, `expo-doctor` (from the locked devDependency, not
whatever `npx` fetches that day),
`pnpm --filter @workspace/mobile run bundle:check`, and `test:locales`. The bundle check is not
redundant with the others: the React Compiler is enabled and refuses some
code that typechecks, lints and tests clean — an optional chain nested
inside another `??`, a conditional inside a `try` — and only bundling the
app for Android and iOS finds it.

| File | What it covers |
| --- | --- |
| `tests/analytics.test.ts` | The fuel-economy mathematics: tank-to-tank accounting, unit conversion, calendar dates, CSV export, settings import. |
| `tests/csvImport.test.ts` | The CSV reader: the app's own export round-trips at the precision it prints (the JSON backup, not the CSV, is the exact path), delimiter and decimal-separator detection, calendar-safe dates, unit detection and conversion, sectioned files, and duplicate skipping. |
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
| `tests/pass1-data.test.ts` | The third pass, data layer: a CSV's decimal separator decided once per file from evidence (a semicolon file with dot decimals is not multiplied by 1000), rejected rows numbered by file line in sectioned files, dependents of a dropped vehicle dropped and reported, and the CSV formula guard round-tripping exactly. |
| `tests/pass1-domain.test.ts` | The third pass, domain: an isolated mistyped odometer (partial included) skipped in lifetime distance, same-day sorting by converted odometer, absurd month counts yielding no date, calendar-day "days since", a sliced range's covered distance, and priceless fill-ups excluded from price averages and the forecast's price. |
| `tests/pass1-forms.test.ts` | The third pass, forms: the fill-up preview's usual/best ignoring flagged readings, an edit seeding its grade from the record, money fields seeding and comparing at stored precision, an implausible service odometer warning, an archived vehicle never becoming active, and a trip's other-cost seed precision. |
| `tests/pass1-follow.test.ts` | The follow-ups: a station or grade whose fill-ups all lack a price is partitioned out of the price figures (`utils/pricedEntries.ts`), so it is shown with no price recorded and never ranked or crowned cheapest. |
| `tests/pass1-stats.test.ts` | The third pass, stats and settings: deleting a vehicle names everything it deletes by kind and count, interior empty cost buckets stay drawn as gaps, stations are ranked by price before any volume limit, why a full tank has no distance, due services ordered across unit systems, and that the screens call the shared helpers these tests pin. |
| `tests/pass1-tabs.test.ts` | The third pass, tab screens: a trip's cost is its fuel plus its typed other costs, deleting a fill-up changes only the figures it truly changes, which fill-up the newest measured reading belongs to, and History's same-day sort order. |
| `tests/pass2-app.test.ts` | The third pass, second audit, app wiring: reminder day counts through `formatNumber`, save handlers refusing a second submission, permission and scheduling re-read on foreground, Start Fresh clearing its error and warning, the onboarding gate rendering its children except while loading, a rename rescheduling under the new name, the awaited notification channel, legal heading roles and hidden decorative glyphs. |
| `tests/pass2-domain.test.ts` | The second audit, domain: the forecast's fuel level, localized day counts, future-dated last tank, trusted usual-fill volume and measured-interval confidence; a removed storage key not resurrected by a queued write, pending writes counted until they settle, joined read warnings, and the deferred web-export URL revoke. |
| `tests/pass2-forms.test.ts` | The second audit, forms: an edit's predecessor pool by position, stored numbers written back untouched in the record's own unit, grade options and personal-best judgement against the whole history, and the preview's first-tank wording. |
| `tests/pass2-stats.test.ts` | The second audit, stats: the dearest station shown at its real rank, station and grade labels pluralising and carrying the trend, and a flagged latest reading not ranked against the average. |
| `tests/pass2-tabs.test.ts` | The second audit, tabs: counts formatted and pluralised so visible and spoken counts agree, and loaded History preferences not overwriting a choice already made. |
| `tests/pass3-domain.test.ts` | The third pass, integrity of the whole, domain: one trusted definition of best economy, `FuelStats` carrying no dead fields and no second CO₂ total (`computeStats` takes no CO₂ factor — `totalCo2Kg` is the only CO₂ path), impossible calendar dates rejected instead of rolled over, one gallon factor for price and volume conversion, a CSV's ambiguous date order following the units the file states, and the lifetime caption's second-fill-up wording. |
| `tests/pass3-forms.test.ts` | The third pass, forms: maintenance due copy (distance and calendar triggers, day thresholds, cost totals) and whether a route id is missing (`utils/routeParams.ts`). |
| `tests/pass3-guards.test.ts` | The third pass, test guards themselves: the mock-data generator emitting the EUR its prices are modelled in (validated back through `parseBackup`), the CSV export rounding a four-decimal volume to its column's 3dp, and the Terms not presenting the in-app documents as third-party websites. |
| `tests/pass3-stats.test.ts` | The third pass, stats: a priceless full tank plots as a gap rather than at 0, the plotted price average over priced entries only, and unpriced stations shown capped with the rest counted. |
| `tests/pass3-tabs.test.ts` | The third pass, tabs: the three-way caption for the newest measured economy reading, and History preferences written only after a successful load (a change made after a failed load retries the load first and writes the merged result). |
| `tests/toolchain.test.ts` | The pinned transitive dependencies still serve their parents: `@expo/plist` reading an Info.plist, `query-string` parsing as expo-router resolves it, `minimatch` expanding a brace pattern, and the Xcode project writer — plus every local plugin `app.json` names existing and exporting a function. |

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
7. **A trip's cost is its fuel plus its other costs.** The cost typed on a
   trip — tolls, parking — is *besides* the fuel assigned to it, never
   instead of it: `$80` of fuel and `$20` of tolls cost `$100`. A trip with
   no fill-ups yet has no fuel figure, but a typed cost is known as soon as
   it is typed, and shows.
8. **A range's distance includes the interval behind its first tank.** A
   sliced range keeps its first tank's economy figure, measured from a full
   tank before the range, and that tank's fuel is in the range's spend — so
   cost per distance divides by `coveredDistance`, the distance the range's
   fuel actually covered, including the part of that first interval that
   lies before a range opening on partial fill-ups. For a whole history
   the first entry has no interval, so lifetime figures are unchanged.
9. **Price statistics ignore fill-ups with no price.** A record with no
   usable price — an imported row with empty money cells — is not a free
   fill-up: it stays out of every price average, while still counting
   toward spend, volume and the fill-up count. A station or grade with no
   priced fill-up at all therefore has no price to show, rank or crown,
   and the forecast's estimated cost comes from priced tanks only.
10. **Lifetime distance skips an isolated mistyped odometer.** A reading
    that both of its neighbours contradict — one mistyped digit on any
    fill-up, a partial included, since a partial carries no economy figure
    for the anomaly detector to judge — is skipped rather than closing a
    segment at the spike. A genuine reset is unaffected: after one, the
    predecessor really is above the successor.
11. **A record whose vehicle is gone goes with it, on the record.**
    Reminders, service records and trips naming a vehicle that is not kept
    are dropped on load and on import — and reported like any other dropped
    record, never kept invisibly in storage. The one exception mirrors the
    rule for fill-ups: when a backup is merged into a device that still has
    that vehicle, they are kept for the merge.
12. **A CSV's decimal separator is decided once per file.** The evidence is
    gathered from every numeric cell before any cell is parsed, so a
    European file's dot-grouped odometers and comma-decimal volumes are not
    read by two different conventions. In order: a separator that cannot be
    grouping (one not followed by exactly three digits) settles it, comma
    before dot; failing that, the volume column does — `45,123` or `45.500`
    in it names its separator as the decimal one, because read the other
    way it is a fill-up of a thousand units; failing that, a semicolon
    delimiter means comma decimals, and any other file is read cell by
    cell.
13. **Rejected CSV rows are numbered by file line.** The number is the
    1-based line the row starts on in the original file, carried through
    sectioned files, so the user can find the row in their file.
14. **"Days since the last fill-up" counts calendar days.** The count is
    between local calendar dates, not elapsed milliseconds floored — a
    fill-up two calendar dates ago is two days, even across a 23-hour
    spring-forward day.
15. **The Stats forecast uses the whole history.** It is a prediction, not a
    range statistic, so a 30-day range holding one fill-up does not report
    "not enough data" over years of history.
16. **An archived vehicle cannot be the active one.** Archiving the active
    vehicle hands the slot to a vehicle that can be shown; requesting an
    archived vehicle as active resolves to one that can, or to none.
17. **An untouched field of an edited fill-up is written back exactly as
    stored, in the record's own unit.** Only a field the user actually
    edited is stored from the parsed display value; a field left alone
    keeps its stored odometer, volume and price — and a wholly untouched
    edit keeps the record's original unit system instead of retagging it
    to the display unit at seed precision.
18. **The forecast says nothing where nothing can be projected.** When the
    last full tank is dated in the future there is no next fill-up date,
    and when the fuel-level arithmetic is impossible (a negative
    remainder) there is no fuel level rather than a confident 0%. Its
    confidence counts measured intervals — trustworthy full-tank readings
    — not fill-ups of any kind.
19. **A removed storage key cannot be written back by an older queued
    write.** Removing a key bumps its write generation, so a write already
    handed to the queue before the removal is dropped instead of
    resurrecting what was just deleted.
20. **Notification permission is re-read whenever the app returns to the
    foreground.** Granting or revoking permission in OS settings is picked
    up on the next foregrounding — the permission state refreshes and the
    scheduling effect re-runs — not only at mount.
21. **The newest measured economy figure is captioned by the tank it
    belongs to.** `latestMeasuredEconomyCaption` compares the newest
    measured entry with both the newest fill-up and the newest full tank:
    its own figure is the last fill-up's, the newest full tank's figure
    beside a newer partial is the last full tank's, and anything older —
    a reset-closing or too-small newest full tank has no figure of its
    own — is only the last measured economy. The dashboard hero and the
    widget caption from the same helper.
22. **"Best economy" has one trusted definition.** `trustedBestEconomy`
    in `utils/analytics.ts` is the one population every copy reads — the
    form preview, the lifetime card and the re-export in
    `utils/formRules.ts` — and a history-flagged tank is never the
    personal best in any of them. `computeStats` likewise carries no
    dead best/worst/median fields and takes no CO₂ factor: `totalCo2Kg`
    is the only CO₂ path.
23. **Impossible calendar dates are rejected, not rolled over.**
    `parseIsoDate` round-trips the components it parsed, so 30 February,
    a thirteenth month or 29 February in a non-leap year read as no date
    rather than as some other day.
24. **A CSV's ambiguous date order follows the units the file states.**
    When every date could be day-first or month-first, the distance unit
    the file's own headers state decides before the device fallback is
    consulted — a metric-stated file is read day-first on an imperial
    device.
25. **The theme preference is held by the app, not only asked of the
    OS.** Choosing Light or Dark under Settings > Appearance used to be
    applied only through `Appearance.setColorScheme`, which
    react-native-web does not have, so on web the choice changed nothing.
    `theme/index.ts` holds the preference itself (`setThemePreference`,
    read by `useTheme` through `useSyncExternalStore`) and
    `SettingsContext` sets it; native still makes the `Appearance` call
    for system-drawn surfaces.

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
edges (recorded in the audit's Remediation status). A third pass — a full
audit of the app as fixed, then of the app in use, then of the integrity of
the whole (pass 3 of 3) — is recorded there too, including the two findings
from its first part that were deliberately not acted on. The roadmap items that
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
  round-trips the app's own export at the precision the export prints (the
  JSON backup is the exact path), detects the delimiter and decides the
  file's decimal separator once per file, from evidence gathered across
  every numeric cell, reads calendar dates without
  constructing a `Date` (with day/month order detection, following the
  units the file states when the dates are ambiguous), detects and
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
  a home screen, light/dark rendering, the tap-through — and the iOS
  widget extension, which has never been compiled (that needs macOS or an
  EAS build). The Android debug build **was** compiled on this machine:
  `expo prebuild --platform android` then `./gradlew assembleDebug
  -PreactNativeArchitectures=x86_64` with JDK 21 produces an APK
  containing the widget receiver, its provider XML and the four Inter
  fonts (see `docs/SUBMISSION.md`). That build predates the last
  dependency changes — the rebuild after `expo-dev-client` was started
  and stopped for lack of memory — and the release variant was not built.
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

- **No Linux-only platform-binary overrides in `pnpm-workspace.yaml`.**
  A leftover from the hosting template once stripped every non-Linux build
  of esbuild, lightningcss, rollup and similar from the install, so a Mac
  could not run the tests; the overrides were removed and the lockfile
  regenerated. `.env` files of every profile are ignored across the whole
  workspace.
- **Runtime packages in `dependencies`.** They used to sit in
  `devDependencies`, which is also correct for Expo (Metro bundles from the
  app package); they moved because `expo prebuild` no longer rewrites
  `package.json`, so nothing needs them hidden there any more.
- **Deep imports of `expo-notifications` and `expo-router`.** Deliberate.
  The notifications barrel registers a global push-token listener as an
  import side effect — ~62 KB the app never runs. `tests/imports.test.ts`
  asserts the paths still exist.
- **`lib/*` and `artifacts/api-server`.** Unused template scaffolding. See
  `lib/README.md`.
- **Two `braces` advisories from `pnpm audit`.** Build-time only, reached
  through Metro, not in the shipped bundle, and no patched version exists
  upstream.
