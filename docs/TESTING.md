# Testing

Six gates. Five run in CI on every push and pull request; the end-to-end
suite needs a browser and is run locally.

| Gate | Command | In CI |
| --- | --- | --- |
| Types and unit tests | `pnpm verify` | yes |
| Locales and time zones | `pnpm test:locales` | yes |
| Lint | `pnpm lint` | yes |
| Expo config | `pnpm --filter @workspace/mobile exec expo-doctor` | yes |
| Native bundle | `pnpm bundle:check` | yes |
| End to end | `pnpm e2e` | no |

CI also regenerates the legal documents and fails if the committed copies
differ from their source.

## Unit tests

```bash
pnpm test                       # every test file
pnpm verify                     # typecheck, then every test file
```

To run one file:

```bash
cd apps/mobile
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/analytics.test.ts
```

The tests run in **plain Node**: no simulator, no device, no React Native
runtime, no test framework. Each file is a script with a twenty-line
harness that prints `ok` or `FAIL` per test and exits non-zero on a
failure. That is possible because the domain layer is pure (see
[ARCHITECTURE.md](ARCHITECTURE.md)).

Most tests are regression tests. Each names the failure it pins down, so a
failing test tells you which defect has come back.

## Locales and time zones

```bash
pnpm test:locales
```

Runs every test file three more times: German in New York, Persian in
Tehran, and French in Kiritimati (UTC+14). On an English machine in UTC the
calendar-date and comma-decimal tests cannot fail, so a regression to
UTC-midnight date parsing or a period-only number parser passes there and
is caught here.

## Native bundle

```bash
pnpm bundle:check
```

Bundles the app for Android and iOS. This is not redundant with the other
gates: the React Compiler is enabled and refuses some code that typechecks,
lints and tests clean, and Hermes refuses a conditional inside a `try`.
Only bundling finds either.

## End to end

```bash
pnpm e2e
```

Exports the web build in development mode and drives it with Playwright in
two phone-sized Chrome windows (a Pixel 7 and a 320×568 small phone). It
needs Google Chrome installed.

The suite walks the app the way a new user does and checks, on every
screen, the layout failures that are easy to ship: controls hidden under
the header or the tab bar, a list whose last row cannot be reached, clipped
tab labels, text running off a small screen, and icons that render as "?".
It also fails on any React render-phase warning in the console.

The web build uses the same JavaScript tab bar and header as Android, so
this covers the Android layout path and every screen's logic. It cannot
cover iOS native tabs and sheets, or real system insets and keyboards. That
needs a device.

## What is not tested

- **Nothing runs on a device or an emulator.** The widgets, notifications,
  the system file picker and the native sheets are verified only as far as
  their inputs: the strings a widget shows, the date a reminder fires.
- **The CSV reader** is tested against the app's own export and against
  synthetic files modelled on other apps' formats, not against real exports
  from those apps.

## What each test file covers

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
| `tests/publishing.test.ts` | The repository as a visitor sees it: the demo history behind the README's screenshots survives the app's own validation and is the same on every run, every relative link and image in the documentation points at a file, and each screenshot the README shows exists in both appearances. |
