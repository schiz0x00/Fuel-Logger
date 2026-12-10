# Fuel Logger — Codebase Audit & Competitive Analysis

A read-only audit of the entire Fuel Logger codebase, conducted against
`apps/mobile` at commit `cb12905`. No code was modified in the course of
the audit; the working tree was clean before and after.

> **Reading this today.** The audit is kept as a record. Two things about
> the repository have changed since it was written, and the text below was
> left describing them as they were: the app has moved from
> `artifacts/mobile` to `apps/mobile` (paths below use the new location),
> and the unused template workspaces it discusses in F-25 — `lib/*`,
> `artifacts/api-server` and `artifacts/mockup-sandbox` — have been
> removed from the repository. For how the code is organised now, read
> [ARCHITECTURE.md](ARCHITECTURE.md).

**Scope:** every `.ts`/`.tsx` file in `apps/mobile` (23,142 lines across
68 files), plus the root workspace configuration, `app.json`, `eas.json`, the
TypeScript/ESLint/Babel/Metro configs, the legal and submission docs, the
static server, and the unused `lib/*` and `artifacts/api-server` workspaces.

**Method:** static reading, execution of the existing test suite, typecheck,
lint, a production bundle export, `expo-doctor`, `pnpm audit`, and nine
purpose-written probe scripts that exercised specific suspected defects in
`utils/analytics.ts` and `utils/dataValidation.ts` directly.

**Not verified:** anything requiring a physical device, a backend, or a store
account. Those are called out explicitly where they occur.

---

## Remediation status

> **This document records the audit as it was written, against commit
> `cb12905`.** The findings below are preserved verbatim, including the
> line numbers they cited, because a finding is only useful if it is
> checkable. What has changed since is recorded here and in the commit
> history — every fix carries the reason it existed and the failure mode it
> produced, in the same style as the repository's own history.

**All 29 findings have been addressed.** The confirmed defects are fixed and
covered by regression tests; the three findings that were confirmed *not* to
be defects (F-21, F-22, F-29) are recorded as such so they are not
re-flagged; and the ambiguous rules in §D have been given explicit,
documented definitions.

**One finding needed a second pass.** F-02 was originally fixed in
`computeStats` only, and the fix was not carried across to
`utils/forecast.ts`, which computed its own copy of the same statistic. The
app then showed "14 days" and "9 days" for the same "Between tanks"
figure, and the fill-up reminder — built from the smaller one — fired five
days early. The countdown also ran from the last record of any kind, so a
top-up reset it. Both are fixed: one definition now lives in
`utils/analytics.ts` and both consumers read it, and the countdown runs
from the last full tank. Two regression tests assert it, including one that
asserts the two screens agree. See commit `260cd71`.

**One finding was only half fixed, in the same way.** F-04's cascade — a
vehicle deletion must delete its fill-ups with it — was added to the
Settings screen. The *vehicle* screen also offers "delete this vehicle",
and that one still stranded the records and told the user the only way back
was restoring a backup, which replaces the whole history and reconnects
nothing. Two of the audit's findings had the same shape: a fix applied to
one of the places a problem could be reached from, and not the others. The
vehicle screen now cascades and says what actually happens, and
`tests/imports.test.ts` asserts the cascade at every call site — it was
verified to fail when the cascade is removed.

| Finding | Status | Where |
| --- | --- | --- |
| **F-01** price statistics disagreed | **Fixed** — one `effectivePricePerUnit`, computed once in `deriveChain` | `utils/analytics.ts` |
| **F-02** fill interval measured the wrong population | **Fixed, then fixed again** — the first fix reached `computeStats` only; the forecast kept its own copy and the app showed two different "Between tanks" numbers. One shared definition now. | `utils/analytics.ts`, `utils/forecast.ts` |
| **F-03** range label meant two things | **Fixed** — one calendar-day cutoff for both populations | `components/stats-utils.ts` |
| **F-04** vehicle delete orphaned fill-ups | **Fixed, then fixed again** — the cascade was added to the Settings screen only; the vehicle screen still stranded the records. Both cascade now, and a test asserts it at every call site. | `context/FuelContext.tsx`, `app/(tabs)/settings.tsx`, `app/vehicle.tsx` |
| **F-05** one bad field removed a vehicle | **Fixed** — a bad optional field is dropped, the vehicle is kept, and dropped vehicles are reported | `utils/dataValidation.ts` |
| **F-06** odometer rollover and reset | **Fixed** — detected, the interval ends there, and the reason is recorded separately | `utils/analytics.ts` |
| **F-07** two forms bypassed the locale parser | **Fixed** — and the same violation was found and fixed in three more forms | `app/trip.tsx`, `app/vehicle.tsx`, `app/maintenance.tsx`, `app/(tabs)/settings.tsx` |
| **F-08** twelve confirmations did nothing on web | **Fixed** — one `ConfirmDialog` and one `utils/confirm.ts`, used everywhere | `components/ConfirmDialog.tsx`, `utils/confirm.ts` |
| **F-09** reminders accumulated | **Fixed** — the OS's scheduled list is read and cleared | `hooks/useReminders.ts` |
| **F-10** two definitions of "your usual" | **Fixed** — one shared helper | `utils/analytics.ts` |
| **F-11** station average outside its own range | **Fixed** — with F-01 | `utils/analytics.ts` |
| **F-12** import replaced instead of merging | **Fixed** — Merge added alongside Replace | `app/(tabs)/settings.tsx`, `context/FuelContext.tsx` |
| **F-13** fill-up could reference a missing vehicle | **Fixed** — checked at import and reported | `utils/dataValidation.ts` |
| **F-14** `tankSize` was never read | **Fixed** — it drives a capacity warning and the fuel level | `app/log.tsx`, `utils/forecast.ts` |
| **F-15** invalid `ios.category` | **Fixed** — and a second masked schema error with it | `app.json` |
| **F-16** seven packages behind SDK 57 | **Fixed** — `expo install --fix` | `package.json` |
| **F-17** UTC-derived range cutoff | **Fixed** — with F-03 | `components/stats-utils.ts` |
| **F-18** onboarding captured a stale unit system | **Fixed** — read live until the user chooses | `app/onboarding.tsx` |
| **F-19** dead second palette | **Fixed** — three files deleted | — |
| **F-20** unused exported helpers | **Fixed** — the two traps deleted, CO₂ routed through one function | `utils/units.ts`, `utils/co2.ts` |
| **F-21** `react-native-screens` / `expo-linking` "unused" | **Not a defect** — they are `expo-router` peer dependencies, required at runtime by the navigator | — |
| **F-22** runtime packages in `devDependencies` | **Not a defect** — correct for Expo | — |
| **F-23** `summariseGrades` displayed nowhere | **Fixed** — it is a card on the Stats screen | `components/stats-Grades.tsx` |
| **F-24** unused `QueryClientProvider` | **Accepted** — forward-looking scaffolding, deliberately kept | — |
| **F-25** unused workspaces | **Fixed** — the dead dependency and project reference removed, and later the unused workspaces themselves (`lib/*`, `artifacts/api-server`, `artifacts/mockup-sandbox`) deleted from the repository | `lib/README.md` |
| **F-26** CO₂ line hardcoded `km` | **Fixed** — converted to the display unit and labelled from it | `components/stats-Ownership.tsx` |
| **F-27** no CI, no README | **Fixed** — a CI gate and a README | `.github/workflows/ci.yml`, `README.md` |
| **F-28** unpinned deep imports | **Fixed** — each pin is documented and a test asserts the paths still exist | `tests/imports.test.ts` |
| **F-29** two `braces` advisories | **Not a defect** — build-time only, no patched version exists upstream | — |

### The rules §D said were missing

- **Odometer rollover and reset** — now detected, with their own reason, so
  they are not reported to the user as bad readings.
- **Duplicate fill-ups** — a soft detector, surfaced as a warning, never an
  automatic deletion. A double-tapped Save inflates spend, and the user is
  the only one who can tell a duplicate from a genuine second fill.
- **A fill-up larger than the tank** — now warned about, using the tank size
  the app already collected.
- **Future-dated fill-ups** — now surfaced as a warning. They are accepted
  rather than rejected: a user crossing a date line has a legitimate reason.
- **`totalVolume` vs `measuredFuel`** — both are now named and exposed as
  `totalVolume` and `measuredVolume`, and the difference is documented.

### The roadmap items that were not built, and why

§J listed twenty-six tasks. Every confirmed defect is fixed, every rule §D
said was missing now has an explicit definition, and the cheap
differentiators shipped. **Two of §J's tasks were deliberately not
built**, along with nothing else from the earlier list: the three scope
decisions recorded below as not built at the time — T-18, the form
extraction (T-11), and the import file picker — have since been built, and
are recorded here as built so the earlier reasoning is not mistaken for the
current state.

An earlier version of this section said three. That was wrong, and it was
wrong in the direction that flatters: **T-18 (CSV import) and the real
half of T-11 (the form extraction) were also not built**, and both were
recorded below with the rest. The distinction that matters is not "was it
built" — it is *why not*, because three of these are deliberate product
positions. The other three are no longer in either category: they are
built, and are recorded under "Built since" below.

**Deliberately not built — a product position, not a gap in the work:**

- **T-25, cloud sync.** A product decision, not an engineering task. A
  backend reverses the app's strongest competitive claim and requires the
  privacy policy to be rewritten. It should be decided deliberately, by a
  person, rather than arrived at by drift.
- **T-26, string localisation.** The app is already international in units
  and currency; the UI is English-only. Worth doing, and worth doing
  properly, but it is a fortnight of work that should follow the
  corrections rather than precede them.

**Built since — the scope decisions that were confirmed and done:**

- **T-23, a home-screen widget — built.** Both platforms render one
  summary, `utils/widgetSummary.ts`, built by the same pure summary
  function from the same derived chain the dashboard reads: the active
  vehicle's latest fuel economy (its usual when the latest reading is
  flagged suspicious), its last fill-up, and the next fill-up — as a
  calendar date while it is still in the future, and as "Fill-up due
  about now" once it is due or past, since a date clamped to the day the
  summary was built would go stale on a widget that may sit undrawn for
  days. Both platforms are refreshed when the data changes and again
  when the app returns to the foreground. Android
  (`widgets/android/`, `react-native-android-widget`) is also refreshed
  every four hours by a background task handler that re-derives the
  summary from storage through the same normalisers the running app
  uses; iOS (`widgets/ios/`, `expo-widgets`) has no background refresh
  and receives a snapshot through `hooks/useWidgetSync.ts`, and a tap
  opens the fill-up form (`fuellogger://log`) through the installed
  `@expo/ui` `widgetURL` modifier. It exists only in a development or
  store build, not in Expo Go. How it is tested:
  `tests/widget-summary.test.ts` covers the summary in plain Node, and
  `tests/imports.test.ts` checks that the widget names in code match
  `app.json`, that the config values `app.json` sets (widget families,
  sizes, resize mode, update period, font files) are ones the installed
  plugins declare and accept, and that every symbol the widget files
  import is declared by the installed packages — names, config values
  and imported symbols, not rendering. The limits are part of the
  record: `expo config --type introspect` evaluates both config plugins
  (iOS: the `ExpoWidgetsTarget` extension and the
  `group.app.fuellogger.mobile` App Group; Android: the
  `.widget.FuelEconomyWidget` receiver). The Android debug build was
  compiled locally — `expo prebuild --platform android` then
  `./gradlew assembleDebug -PreactNativeArchitectures=x86_64` with JDK 21
  produces an APK containing the widget receiver, its provider XML and the
  four Inter fonts (see `docs/SUBMISSION.md` §4) — but that build predates
  the last dependency changes, the release variant was not built, the iOS
  extension has never been compiled, and nothing has been verified on a
  device: placement, light/dark rendering and tap-through still need
  hardware.
- **T-18, CSV import — built.** `utils/csvImport.ts` is a pure reader
  (`parseCsvTable`, `parseFuelCsv`) that round-trips the app's own 20-column
  export at the precision it prints, detects the delimiter and decides the
  file's decimal separator once per file, from evidence gathered across
  every numeric cell, rather than from the device locale, reads calendar dates
  without constructing a `Date` (day/month order is detected from the file),
  detects and converts stated units, gives rows deterministic ids, and skips
  rows that duplicate the existing history or repeat within the file. It
  also splits sectioned, Fuelio-style files that carry several tables in one
  file, and takes only the fill-up table. It is wired into the import sheet
  in `app/(tabs)/settings.tsx`, where a review step shows how the file was
  read — mapped and ignored columns, delimiter, unit sources and date order,
  counts, rejected rows and a preview — before anything is written; a CSV
  only ever merges, never replaces. How it is tested:
  `tests/csvImport.test.ts` (the round trip, detection, sectioned files and
  duplicate skipping) and `tests/import-flow.test.ts` (routing by content,
  and the export → detect → import → re-import flow). The limits are part of
  the record: it is tested against the app's own export and against
  synthetic files modelled on other apps' formats, it has **not** been
  verified against real exports from Fuelio, Drivvo or aCar, and it reads
  UTF-8 text only.
- **T-11, the form extraction — built.** `components/form.tsx` now holds the
  form primitives: the sheet family (`Field`, `FieldGroup`, `FieldRow`,
  `FieldLabel`, `Note`, `Checkbox`, `Chip`, `InlineAction`, `Decorative`)
  used by `app/log.tsx` and `app/trip.tsx`, and the grouped family
  (`FormGroup`, `ActionRow`, `StackedField`, `Glyph`, and the `sym` /
  `groupSurface` helpers) used by `app/vehicle.tsx` and
  `app/maintenance.tsx`. The sheet family's Cancel/Save bar is there too:
  `SheetBar` was defined separately in `app/log.tsx` and `app/trip.tsx`,
  differing only in the buttons' minimum height (a static 44 in one, the
  theme's platform minimum in the other), and is now the one shared bar,
  sized by `theme.platform.minTouch` — 44 on iOS, 48 on Android. How it is
  tested: `tests/form-primitives.test.ts` reads the four screens' source and
  fails if any of them declares a local copy of a listed primitive again,
  `SheetBar` included.
- **The file picker for import — built.** `utils/pickTextFile.ts` opens a
  file input on web and `expo-file-system`'s `File.pickFileAsync` (any
  MIME type, refused above 25 MB before any read) on native; pasting the
  file's contents into the import sheet remains as a fallback. The picked
  text is routed by its content — `utils/importSource.ts` decides backup or
  CSV — and shown for review before anything is written. The privacy text
  was updated to match (`legal/content.ts`). How it is tested: the routing
  and review flow are covered by `tests/import-flow.test.ts`; the picker
  itself is platform code with no Node test, and the native picker has not
  been verified on a device (see "Second pass" below).

**Also not done, and not recommended:**

- Live fuel-price APIs and station maps — a commercial feed and a
  third-party SDK, which contradicts the privacy positioning.
- OBD-II integration — a large native surface and a different product.
- SQLite migration — no demonstrated need at this scale.
- A rewrite — the evidence does not support one, and every confirmed defect
  turned out to be a local change to already well-factored code.

**What that leaves on the table, stated plainly:** the app still has no
cloud sync and no localised UI strings — the two
deliberate product positions above — and the CSV reader's limits (no real
exports from other apps yet, UTF-8 text only) are the honest cost of the
import path that now exists. The import sheet no longer needs a paste, and
the form field is no longer implemented four times. None of the remaining
items are correctness defects. They are the cost of having fixed the
defects first.

### Second pass

A second pass over the fixes found a further set of defects — not new
features missing, and not the findings above re-opened, but the same shapes
the first audit had already named, recurring at places the first fixes had
not reached. Three patterns account for most of the table below.

The first is the one this document made familiar: **a fix applied at one
call site and not its twins.** F-02's fix reached `computeStats` and not the
forecast; F-04's cascade reached Settings and not the vehicle screen. The
second pass found the same shape in the unknown-id CREATE forms (S-C9: the
vehicle, trip and maintenance screens each opened a create form for an id
that existed but was not theirs), in vehicle deletion leaving its trips,
reminders and service records behind in storage (S-B13, where the fill-ups
had been cascaded and the rest had not), and in validation that existed on
one form and not another (tank size on `app/vehicle.tsx`, dates and month
intervals on `app/maintenance.tsx`).

The second is **a rule that existed in two places, or in one place with an
edge the other place did not share.** "Your usual" had been unified, but the
current odometer was still the maximum reading ever recorded rather than the
latest (S-D1); station summaries split case variants that the price history
merged (S-A9); grade prices bypassed `effectivePricePerUnit` (S-A7); and
numbers reached messages through `toFixed`/`String` at the edges of screens
that elsewhere went through the locale formatter (S-C5, S-D4, S-A10).

The third is the read path being **trusted more than the write path**. The
write side had validation, per-key error reporting and a debounced queue;
the load side could fail and then be overwritten by the next write, records
could be dropped while loading without being reported, and a web tab could
close with a debounced write unflushed (S-B1, S-B2, S-B4). The load path now
blocks instead of trusting: `components/StorageFailure.tsx` replaces the
navigator while a load has failed, mutating nothing until the data can be
read again or is deleted on purpose.

Most of the pure logic behind the screen fixes was extracted into small
modules so it could be pinned in plain Node — `utils/settingsOps.ts`,
`utils/reminderSchedule.ts`, `utils/displayRules.ts`, `utils/formRules.ts`
and `utils/importSource.ts` — and each fixed item below carries a regression
test in the new files (`tests/data-fixes.test.ts`, `tests/domain-fixes.test.ts`,
`tests/forms-fixes.test.ts`, `tests/ui-fixes.test.ts`) where the logic is
pure. The fixes that are only reachable through a screen (a dialog that
offers the wrong vehicles, a chip that does not apply a grade) are recorded
with their screen; the source-reading guards (`tests/imports.test.ts`,
`tests/icons.test.ts`, `tests/form-primitives.test.ts`) cover the structural
ones. IDs keep the second pass's own letters, prefixed "S-".

| ID | What was wrong | Where it was fixed |
| --- | --- | --- |
| S-C1 | An invalid Total blocked Save with no visible error | `app/log.tsx` |
| S-C2 | The total-override acknowledgement survived editing the total itself | `app/log.tsx` |
| S-C3 | Tapping a station chip did not apply that station's known grade | `utils/formRules.ts` (`soleGradeForStation`), `app/log.tsx` |
| S-C4 | Editing another vehicle's fill-up previewed and validated against the active vehicle | `app/log.tsx` |
| S-C5 | A number in an error message bypassed the locale formatter | `app/log.tsx` |
| S-C6 | A non-numeric tank size silently erased the stored tank size | `utils/formRules.ts` (`tankSizeInputInvalid`), `app/vehicle.tsx` |
| S-C7 | Delete Vehicle could run before the fill-up history had loaded | `app/vehicle.tsx` |
| S-C8 | Typed edits in the vehicle form were discarded silently | `app/vehicle.tsx` |
| S-C9 | A present-but-unknown id opened a CREATE form | `app/vehicle.tsx`, `app/trip.tsx`, `app/maintenance.tsx` |
| S-C10 | Impossible maintenance dates were accepted | `utils/formRules.ts` (`maintenanceDateError`), `app/maintenance.tsx` |
| S-C11 | Fractional month intervals were accepted | `utils/formRules.ts` (`intervalMonthsError`), `app/maintenance.tsx` |
| S-C12 | A service-history record could not be deleted on web | `app/maintenance.tsx` (shared `confirmDestructive`) |
| S-C13 | The service-date hint's "Reads as …" branch was unreachable | `app/maintenance.tsx` |
| S-C14 | "REMOVE REMINDER" deleted on a single tap | `app/maintenance.tsx` |
| S-C15 | The no-active-vehicle state had no way out on screen | `app/trip.tsx` |
| S-C16 | An unknown legal doc param silently showed the Privacy document | `app/legal/[doc].tsx` |
| S-D1 | The dashboard's "current odometer" was the maximum reading ever recorded | `utils/displayRules.ts` (`latestOdometer`), `app/(tabs)/index.tsx` |
| S-D2 | An odometer reset was shown to the user as a wrong reading | `utils/displayRules.ts` (`isOdometerResetReading`, `isSuspiciousReading`) |
| S-D3 | An unknown next fill-up date was drawn in the "good" tone | `utils/displayRules.ts` (`forecastTone`), `components/ForecastCard.tsx` |
| S-D4 | Trip economy was formatted with `toFixed(1)` | `app/(tabs)/trips.tsx` |
| S-D5 | The budget spent figure went stale across a month boundary | `utils/displayRules.ts` (`currentMonthKey`), `components/BudgetCard.tsx` |
| S-D6 | The lifetime caption contradicted the value after exactly one measured tank | `utils/displayRules.ts` (`bestEconomyCaption`), `components/LifetimeSummaryCard.tsx` |
| S-D7 | A future-dated latest fill-up was described wrongly | `utils/displayRules.ts` (`isFutureCalendarDate`), `app/(tabs)/index.tsx` |
| S-D8 | The history CSV export could be started twice concurrently | `app/(tabs)/history.tsx` |
| S-D9 | The cost-by-month chart could be empty while the spend stat beside it was not | `components/stats-utils.ts` (`costBarWindow`), `app/(tabs)/stats.tsx` |
| S-D10 | "Now" on Stats was frozen at mount | `app/(tabs)/stats.tsx` (`isSameLocalDay` refresh) |
| S-D11 | The lifetime-average reference line silently disappeared | `utils/displayRules.ts` (`chartDomain`), `components/charts.tsx` |
| S-D12 | A "?" glyph on Android and web in the grades card | `components/stats-Grades.tsx` |
| S-D13 | The Reattach dialog offered archived vehicles | `components/ReattachDialog.tsx`, `app/(tabs)/settings.tsx` |
| S-D14 | The stored budget was rounded on remount | `utils/displayRules.ts` (`budgetSeedDigits`), `app/(tabs)/settings.tsx` |
| S-D15 | The dashboard did not surface the new read warning | `app/(tabs)/index.tsx`, `utils/storage.ts` (`reportReadWarning`) |
| S-D16 | "Export Fill-Up History" exported only the active vehicle without saying so | `app/(tabs)/settings.tsx` |
| S-D17 | Future-dated entries were cut off at four with no "and N more" | `components/stats-DataQuality.tsx` |
| S-B1 | A failed READ was followed by writes that destroyed the data the read could not hand back | `utils/storage.ts`, `context/FuelContext.tsx`, `context/SettingsContext.tsx`, `components/StorageFailure.tsx`, `app/_layout.tsx` |
| S-B2 | The web build never flushed debounced writes when the tab closed | `utils/storage.ts` (`pagehide` / visibility flush) |
| S-B3 | One bad OPTIONAL vehicle field still deleted the whole vehicle | `utils/dataValidation.ts` (normalisation with report) |
| S-B4 | Records dropped while LOADING were dropped silently | `utils/dataValidation.ts`, `context/FuelContext.tsx`, `context/SettingsContext.tsx` |
| S-B5 | Imported settings could keep an `activeVehicleId` naming no vehicle | `utils/dataValidation.ts` |
| S-B6 | Numbers did not round-trip in locales with non-Latin digits or separators | `utils/localeNumber.ts` |
| S-B7 | A reminder whose lead time had already passed was never scheduled | `utils/reminderSchedule.ts` (`reminderFireDate`) |
| S-B8 | Dates outside fill-ups were not validated | `utils/dataValidation.ts` |
| S-B9 | `parseBackup` judged fill-ups against the BACKUP's vehicles only | `utils/dataValidation.ts` (`parseBackup`) |
| S-B10 | Duplicate ids inside one payload were all kept | `utils/dataValidation.ts` |
| S-B11 | A successful write to one key cleared the error of a failed write to the other | `utils/storage.ts` (per-key write failures) |
| S-B12 | The CSV formula guard missed leading whitespace | `utils/csv.ts` |
| S-B13 | Deleting a vehicle left its trips, reminders and service records in storage forever | `utils/settingsOps.ts` (`removeVehicle`) |
| S-B14 | Archiving the active vehicle left it active | `utils/settingsOps.ts` (`setVehicleArchivedIn`) |
| S-B15 | Merging a backup into a brand-new device kept the device's default units and currency | `utils/settingsOps.ts` (`mergeSettings`) |
| S-A1 | Lifetime distance was wrong or zero after an odometer reset/rollover | `utils/analytics.ts` (`trackedDistance`) |
| S-A3 | The calendar trigger of a maintenance reminder was ignored by the dashboard | `utils/analytics.ts` (`evaluateReminders`) |
| S-A4 | `trustedAverageFillDistance` doubled the gap across an anomalous tank and lost the gap after a reset | `utils/analytics.ts` (`trustedAverageFillDistance`) |
| S-A5 | The fuel-level estimate trusted an anomalous last interval | `utils/forecast.ts` |
| S-A6 | A future-dated latest fill-up reported "0 days since" | `utils/analytics.ts` |
| S-A7 | `summariseGrades` bypassed `effectivePricePerUnit` | `utils/analytics.ts` (`summariseGrades`) |
| S-A8 | Metric best/worst efficiency were swapped | `utils/analytics.ts` (`computeStats`) |
| S-A9 | Station summaries split case variants that `stationPriceHistory` merges | `utils/analytics.ts` (`summariseStations`) |
| S-A10 | `describeTrend` printed the baseline with `toFixed` | `components/stats-utils.ts` (`describeTrend`) |
| S-A11 | Hybrid CO₂ factor | `utils/co2.ts` (`getEmissionFactor`) |
| S-A12 | `guessUnitSystemFromLocale` read only the LAST subtag | `utils/units.ts` (`guessUnitSystemFromLocale`) |

**Two design questions, now decided.** Two findings from this pass were
left as decisions rather than fixed, and both have since been decided and
implemented. First, the price chart and the average-price statistic now
describe the same population, and the statistic is the one that stayed:
the chart plots full-tank fill-ups in the range — falling back to every
fill-up only when the range holds no full tank, the fallback
`summariseStations` uses — and says in its caption and readout when partial
fill-ups were left out. Second, the behaviour was the rule and the words
were wrong: `components/stats-utils.ts`'s `sliceRange` filters the
already-derived chain, so the first full tank inside a range keeps its
economy figure, measured from a full tank before the range — a tank's
economy belongs to the day it was filled, and a range reports the tanks
completed in it. Its commentary now states the consequence honestly (the
range's economy can include distance driven shortly before the range
began, while its spend and volume are exact to the range), and a regression
test in `tests/ui-fixes.test.ts` pins it. Both decisions are recorded here
and in the README.

**Not verified on a device in this pass.** The native file picker
(`File.pickFileAsync` on iOS and Android), the storage-failure screen on a
real device, notification scheduling, and the iOS/Android layout of the
changed screens still need hardware: the automated end-to-end suite covers
the web build only. The same applies to the CSV reader against real exports
from other apps (see T-18 above).

### Third pass - full audit, pass 1 of 3 (correctness)

A third pass re-read the whole codebase for correctness only — the same
shapes as before, at the twins and edges the second pass had not reached:
a statistic fixed in one population and not its slice, a record kind the
anomaly detector cannot judge because it has no economy figure, a number
formatted at the edge of a screen that elsewhere goes through the locale
formatter. The pure logic behind the screen fixes was extracted into
small modules (`utils/vehicleDelete.ts`, `utils/dueOrder.ts` and the
helpers in `utils/displayRules.ts`, `utils/formRules.ts` and
`components/stats-utils.ts`) so each defect could be pinned in plain
Node. IDs keep the third pass's own letters, prefixed by area: A domain,
B data layer, C tab screens, D stats and settings, E forms.

| ID | What was wrong | Pinned by |
| --- | --- | --- |
| A1 | An isolated mistyped odometer — on a partial, or a full tank too early to flag — inflated lifetime distance by the whole spike, because a partial has no economy figure for the anomaly detector to judge | `pass1-domain`: "a partial fill-up with a mistyped odometer spike is skipped in trackedDistance"; "a genuine odometer reset still closes a segment in trackedDistance" |
| A2 | Same-day fill-ups sorted by raw odometer across unit systems, so 1,609.34 km sorted after 1,001 mi | `pass1-domain`: "sortFillUps compares same-day odometers in one unit, not raw numbers" |
| A3 | An absurd month count built an Invalid Date, which surfaced downstream as a nonsense due date | `pass1-domain`: "addMonths returns null for an absurd month count instead of an Invalid Date"; "a reminder with an absurd calendar interval reports no due date or day count" |
| A4 | "Days since the last fill-up" floored elapsed milliseconds, reading a fill-up two calendar dates ago as one day across a spring-forward, and "0 days" half an hour after midnight for yesterday's fill | `pass1-domain`: "daysSinceLastFillUp is 1 for yesterday's fill-up half an hour after midnight"; "counts calendar days either side of a spring-forward change" |
| A5 | CO₂ was formatted with `toFixed`, so comma-decimal locales got a period | `pass1-domain`: "formatCo2 goes through formatNumber so comma-decimal locales get a comma" |
| A6 | A sliced range's cost per distance divided its spend by less distance than its fuel covered, because the first tank's interval began before the range | `pass1-domain`: "a sliced range divides spend by the distance its tanks' fuel covered"; "the full chain's distance and cost per distance are unchanged by coveredDistance" |
| A7 | A fill-up with no usable price dragged station and grade averages toward zero (and reported a lowest price of zero), because zero was averaged as if it were a price paid | `pass1-domain`: "computeStats excludes a zero-price fill-up from the average price only"; "summariseStations does not report a zero lowest price for a priceless fill-up"; "summariseGrades does not dilute the grade average with a zero-price fill-up" |
| A8 | The forecast's price average included a zero-price full tank, dragging the estimated cost of the next fill, and reported a price when no tank was priced | `pass1-domain`: "computeForecast excludes a zero-price full tank from the price average only"; "computeForecast reports no price and no estimated cost when no tank is priced" |
| B1 | A CSV's decimal separator was decided per column, so a semicolon file with dot decimals multiplied every value by 1000, and a tab file read `45,123` as 45123 litres | `pass1-data`: "a semicolon file with dot decimals does not multiply every value by 1000"; "a tab file reads 45,123 as 45.123 litres"; "a semicolon file with 12.345 odometers and 45,5 volumes still reads both as before" |
| B2 | A rejected row in a sectioned file was reported by its row within its table, a number that exists nowhere in the user's file | `pass1-data`: "a bad row in a sectioned file is reported by its file line, not its table row" |
| B3 | Reminders, service records and trips for a dropped vehicle were kept invisibly in storage, counted and re-exported forever | `pass1-data`: "a backup's dependents of a dropped vehicle are dropped and reported"; "a healthy backup keeps every dependent and reports nothing dropped" |
| B4 | The CSV formula guard's undoing was asymmetric: a station genuinely named `'=x` came back as the formula-shaped `=x` | `pass1-data`: "round-trip preserves '=x instead of stripping it to a formula" (and `=x`, `''=x`, `' -5'`) |
| B5 | The first fix for B1 made every file with no evidence and a non-comma delimiter comma-decimal, so a US tab file of `1.599` prices and `45.500` volumes lost its decimal points. Found by the independent review of this pass. The volume column now settles an otherwise undecided file, and only a semicolon falls back to comma decimals | `pass1-data`: "a US tab file whose decimals all have exactly three digits reads its dots as decimals"; "a tab file with 45,123 volumes and 12.345 odometers reads the comma as the decimal"; "a semicolon file with 12.345 odometers and integer volumes still reads 12345" |
| B6 | The first fix for B3 also discarded, during a merge, the trips, reminders and service records of a vehicle that is on the device but not in the backup, while fill-ups for the same vehicle were kept. Found by the same review | `pass1-data`: "a backup's dependents of a device-only vehicle are kept apart, not dropped"; "a backup with no device vehicles drops device-only dependents as before" |
| A9 | The first fix for A6 still lost the part of the first measured interval that lies before a range opening on partial fill-ups (700 for 800), and its own test pinned the wrong number. Found by the same review | `pass1-domain`: "a slice starting on a partial adds the part of its first measured interval before the slice"; "a slice with an odometer reset before its first measured entry adds no lead-in" |
| C1 | A trip's total showed the typed other cost alone beside its fuel — `$80` of fuel and `$20` of tolls read as a `$20` trip | `pass1-tabs`: "both: the total is fuel plus the typed cost, not the typed cost alone" |
| C3 | The figures a fill-up deletion changes were not the figures it truly changes: a trailing or pre-first partial changes nothing, and a mid-chain record changes exactly its successor | `pass1-tabs`: "a mid-chain partial changes exactly the next full tank's figure"; "a trailing partial changes no other figure"; "a middle full tank changes only the next tank" |
| C4 | The newest measured economy reading was captioned as the newest fill-up's, even when the newest fill-up was a partial with no figure of its own | `pass1-tabs`: "a chain ending in a partial reports the newest measured reading is older"; `widget-summary`: "a chain ending in a partial captions the measured figure as the last full tank's" |
| C5 | Newest-first sorting put the morning fill above the evening one on the same day | `pass1-tabs`: "same-day ties break by odometer in the sort's own direction" |
| C6 | Rows with no reading sorted ahead of real ones under a sentinel, instead of last | `pass1-tabs`: "a real efficiency above the old sentinel still sorts before a missing reading" |
| D1 | Deleting a vehicle named only its fill-ups, so a vehicle with trips, reminders and service records but no fill-ups was confirmed as affecting "nothing else" | `pass1-stats`: "no fill-ups but trips, reminders and records: every kind is named"; "nothing attached: the message says nothing else is affected" |
| D2 | Trimming empty cost buckets dropped the interior gap too, drawing January and June as neighbours | `pass1-stats`: "trimming drops leading and trailing empties but keeps the gap between"; "monthly buckets drawn for January and June keep the months between" |
| D3 | Stations were truncated to the highest-volume few before ranking by price, so the cheapest station could be cut before it was ever compared | `pass1-stats`: "with 51 stations the cheapest is not cut by a volume limit" |
| D4 | Every full tank with no distance was explained as the first tank, including the tank that closed a reset and the unmeasurable span | `pass1-stats`: "a tank that closed an odometer reset is measured from the reset"; "a span too small to measure is not called the first tank or a reset" |
| D6 | Due services were ordered by raw remaining distance across unit systems, and a calendar-overdue item ranked by its distance instead of its deadline | `pass1-stats`: "a mixed-unit pair is compared after converting to one unit"; "calendar-triggered items rank by days until due, not by distance" |
| D7 | The screens could regress to the pre-fix calls (a finite station limit, an inline due-service sort) without any unit test noticing, because the helpers were pinned but their callers were not | `pass1-stats`: "stats.tsx calls summariseStations without a finite numeric limit"; "MaintenanceDueCard.tsx sorts with compareDueServices" |
| E1 | The fill-up form's preview of "your usual" and "best" trusted flagged readings, so one implausible tank displaced both | `pass1-forms`: "a flagged 80 mpg tank among 30s neither raises the usual nor becomes the best" |
| E2 | Editing a gradeless fill-up on a diesel vehicle seeded the grade from the vehicle, so a save wrote a grade the record never had | `pass1-forms`: "editing a gradeless fill-up on a diesel vehicle seeds 'any', not diesel" |
| E3 | Money fields seeded at a rounded precision and compared dirty against the raw value, so an untouched imported total could be written back rounded | `pass1-forms`: "an imported total with more decimals opens clean against its seed"; "an untouched total is written back exactly as stored, not as seeded" |
| E4 | A service odometer far below the vehicle's readings — a dropped digit — was accepted silently | `pass1-forms`: "a dropped digit below the previous service reading warns"; "an odometer below the previous service warns even with no fill-up reading" |
| E5 | An archived vehicle could be made active through the settings setter, and everything then ran on the hidden vehicle until a cold start switched back | `pass1-forms`: "requesting an archived vehicle resolves to a vehicle that can be active"; "with every vehicle archived there is no active vehicle to fall back to" |
| E7 | A trip's other costs seeded at the currency's precision rather than the stored value's, so an untouched cost was written back rounded | `pass1-forms`: "a stored cost of 10.999 seeds at three decimals and reads back exact"; "an untouched trip cost is written back exactly as stored" |
| — | A reset (correct data) was flagged in the CSV export's Flagged column as a reading to check | `analytics`: "the Flagged column says 'odometer reset' for a reset and 'check reading' only for a history anomaly" |
| — | A widget forecast due later today printed today's date, which goes stale on a widget that may sit undrawn for days | `widget-summary`: "a forecast due later today is due about now, not a date that is already today" |
| — | The vehicle-delete cascade was asserted at the Settings call site only, with nothing guarding the other screen that deletes a vehicle | `imports`: "every screen that deletes a vehicle deletes its fill-ups too" |
| Build | Two dependency overrides were already known-wrong shapes (a pin outside its parent's range breaks the parent at runtime, not at install), and a third was wrong the same way: `brace-expansion` 2.x under `minimatch` 10, which calls a named export 2.x lacks, so every brace glob threw | `toolchain`: "minimatch, as @expo/fingerprint resolves it, can expand a brace pattern"; "@expo/plist can read an Info.plist (iOS prebuild depends on it)"; "query-string, as expo-router resolves it, can parse an encoded query"; "the Xcode project writer can still mint ids and read plists" |
| Build | Runtime packages sat in `devDependencies` under a prebuild that no longer rewrites `package.json`; nine Expo packages lagged the patch versions SDK 57 expects; `expo-doctor` was fetched unpinned by `npx`; `eas.json` carried `channel` entries for an update mechanism the app does not have; and `expo-dev-client` was absent, so the `development` profile could not build the only build the widgets run in | `docs/SUBMISSION.md` (§§3–4); `bundle:check` is a CI step because the React Compiler rejects some code that typecheck, lint and the unit tests accept — only bundling for Android and iOS finds it |

**Follow-ups from today's fixes** (the same pass, at its twins): the vehicle
screen's delete dialog and delete-row subtitle now use the shared counted
description (`utils/vehicleDelete.ts`, pinned by `pass1-stats` D1) instead
of claiming trips, reminders and service history are deleted whether or
not the vehicle has any; a station or grade whose fill-ups all lack a
price is shown with no price recorded and left out of the price ranking
and verdict rather than crowned cheapest at 0 (`utils/pricedEntries.ts`,
pinned by `pass1-follow`); and a trip with a typed cost but no fill-ups
shows that cost beside the empty state (`app/(tabs)/trips.tsx`, UI-only).
The mock-data generator now emits servicing as `maintenanceRecords`
instead of zero-volume partial fill-ups, and tags each fill-up only with
its own vehicle's trips.

**Two findings deliberately not acted on.**

- *"window.confirm is called unbound on web."* Not a defect. `confirm` is
  an operation of the global object, and calling such an operation
  without a receiver still uses the global object as its receiver — which
  is why `const f = alert; f()` works. `utils/confirm.ts` extracts
  `host.confirm` and calls it the same way, and it works on web for the
  same reason.
- *"The backup schema accepts a zero-volume fill-up that the CSV reader
  rejects."* Left as is. The schema also guards the load path, and
  tightening it would silently drop a record already stored on someone's
  device — which is worse than keeping a fill-up that bought nothing.

### Third pass - full audit, pass 2 of 3 (behaviour in use)

The second half of the third pass re-read the app as fixed, in use: the
forecast and storage edges the first half had not reached, counts spoken
differently from how they were shown, forms judging an edit against the
wrong history, and screens whose buttons re-ran a settled action. The
pure logic behind the screen fixes was pinned in plain Node in the
`pass2-*` test files. IDs keep the pass's own letters: A domain and
storage, B tab screens and components, C stats and settings, D forms,
E app wiring. Rows marked UI-only changed a screen or component with no
pure helper behind it to pin.

| ID | What was wrong | Pinned by |
| --- | --- | --- |
| A1 | An impossible fuel-level remainder clamped to a confident 0% | `pass2-domain`: "a negative remainder reports no fuel level instead of a confident 0%" |
| A2 | `formatDaysUntil` interpolated raw day counts | `pass2-domain`: "formatDaysUntil uses localized digits in days, weeks and months" |
| A3 | A last full tank dated in the future still got a next-fill-up date before it | `pass2-domain`: "a last full tank dated after today yields no days-until and no date"; `widget-summary`: "a future-dated last full tank shows no next fill-up line" |
| A4 | The usual-fill volume average trusted a history-flagged tank | `pass2-domain`: "a history-flagged tank's volume stays out of the usual-fill average" |
| A5 | Forecast confidence counted fill-ups, partials included, instead of measured intervals | `pass2-domain`: "eight partials around two full tanks do not claim full confidence"; "three measured intervals are a history; two are still early" |
| A6 | The widget told a user with vehicles but none active to add one | `widget-summary`: "vehicles exist but none is active says to choose one, not to add one" |
| A7 | `removeStorageKey` did not cancel a write already flushed to the queue, so a deleted key could be resurrected | `pass2-domain`: "removeStorageKey invalidates writes already handed to the queue" (structural) |
| A8 | Settings said "All changes saved" while flushed writes were still in flight | `pass2-domain`: "pendingWrites counts down as each flushed write settles, not at hand-off" (structural) |
| A9 | Only the first key's read warning was published when both stores had one | `pass2-domain`: "both stores' read warnings are published together, in key order" (structural) |
| A10 | Web export revoked its blob URL in the same task as the click, cancelling the download in some browsers | `pass2-domain`: "the web export defers revoking the blob URL past the click" (structural) |
| B1 | The History sort/filter checkmarks were not announced as selected, and the Filter button did not say a filter was active | UI-only |
| B2 | The first-run dashboard and the vehicle picker sheet overflowed a short viewport with no way to scroll | UI-only |
| B3 | Counts in visible and spoken text were interpolated raw in History, the dashboard, Trips and the chart labels — Latin digits, no grouping, fixed plurals — and the forecast's tank percentage likewise | `pass2-tabs`: "a single fill-up keeps the singular"; "a large count is grouped by the locale formatter"; "the History shown-count agrees with the visible toolbar count". The percentage was finished in `components/ForecastCard.tsx` with an Intl percent formatter (UI-only) |
| B4 | The History search clear control and Cancel were below the minimum touch size | UI-only |
| B5 | Saved History preferences landing after an early tap silently overwrote the tap | `pass2-tabs`: "preferences the user touched before the load landed are kept, not overwritten" |
| B6 | A priceless fill-up's card announced a $0.000 price | UI-only |
| B7 | The budget month was read fresh in render, so it could go stale across a month boundary | UI-only |
| B8 | The storage-failure screen's buttons stayed enabled while a retry/reset was running | UI-only |
| B9 | The reattach dialog's list could clip Cancel on a short viewport | UI-only |
| B10 | The read-warning banner, which appears after load, was not a live region | UI-only |
| B11 | The dashboard's no-vehicle state did not surface the read warning | UI-only |
| B12 | The **bar** chart's bars carried an `onPress` on an SVG group, which on web react-native-svg turns into six responder props on a DOM element that React rejects as unknown event handlers, raising "Unknown event handler property" on web and a LogBox banner over the tab bar. This row first blamed the line chart's responder props; that diagnosis was wrong | UI-only — the bars' touch targets are now React Native `Pressable` columns laid over the plot (`components/charts.tsx`); the e2e console guard fails every test on that warning with no exception, the test's dev-overlay workaround was deleted, and the populated-layout e2e test now also taps a bar and checks its value appears (see below) |
| C1 | The reminders switch showed the armed state while permission was still unknown | UI-only |
| C2 | Settings' CSV and backup exports had no in-flight guard and shared one filename, so a double-tap raced itself | UI-only |
| C3 | The storage-health "saved at" instant froze at mount | UI-only |
| C4 | A CSV destination archived vehicle was not named as archived in the import review | UI-only |
| C5 | The price caption described a lifetime average line that was not drawn when no tank was priced | UI-only |
| C6 | The average-economy caption keyed off the fill-up count, contradicting a real one-tank figure | UI-only |
| C7 | With more than five priced stations the dearest — named by the verdict — was sliced out of the rows shown | `pass2-stats`: "more than five stations: the dearest is appended with its real rank" |
| C8 | Station and grade accessibility labels hardcoded the plural, printed counts raw, and dropped the visible trend line | `pass2-stats`: "a single fill-up is announced in the singular"; "the visible price trend is part of the label"; "cheapest and price range survive in the label, in order" |
| C9 | Raw counts across Settings, Stats and the station/anomaly cards | UI-only (station/grade counts pinned by C8) |
| C10 | Future-dated rows on Stats were keyed by date, colliding on the same day | UI-only |
| C11 | The `summariseStations` wiring guard could be bypassed by a named-constant limit or a nested call | `pass1-stats`: "stats.tsx calls summariseStations without a finite numeric limit" (balanced-parentheses argument parse) |
| C12 | The Stats trend caption ranked a flagged latest reading against the user's average | `pass2-stats`: "a suspicious latest measured reading yields no figure for the trend" (plus scan-back, older-suspicious, reset and empty cases) |
| C13 | Stats' empty and empty-range states did not surface the read warning | UI-only |
| D1 | Editing an earlier same-day fill-up pooled its successor as a predecessor, blocking or misjudging the edit | `pass2-forms`: "editing the earlier of two same-day fill-ups is not blocked by its successor"; "a backdated entry before every record has no predecessor" |
| D2 | The maintenance form seeded its odometers against an unloaded chain on a cold open | UI-only |
| D3 | The maintenance forms had no dirty guard, so typed edits could be discarded silently | UI-only |
| D4 | Save handlers could run twice on a double-tap | UI-only |
| D5 | A linked trip that had ended or been deleted vanished from the fill-up form without a word | UI-only |
| D6 | A recorded grade outside the vehicle's choices had no tab to select, so the form disagreed with itself | `pass2-forms`: "a premium grade on a diesel vehicle appears as an option" |
| D7 | "New personal best" was judged against predecessors only, so an edited earlier tank could claim a later tank's record | `pass2-forms`: "a later, better tank stops an edited earlier tank claiming the record" |
| D8 | The fill-up preview called a first tank what was only an unestablished usual | `pass2-forms`: "no average but a predecessor full tank is not the first tank" |
| D9 | `Field` dropped its hint for assistive technology where `StackedField` kept it | UI-only |
| D10 | Form placeholders and raw counts bypassed `formatNumber` | UI-only |
| D11 | The maintenance service form's focus chain pointed at the wrong fields | UI-only |
| D12 | A station chip did not apply the tapped station's known grade on blur | UI-only |
| D13 | Switching the maintenance form to log a service left the scroll position down the reminder form | UI-only |
| D14 | The station hint quoted an average price for a station with no priced fill-up | UI-only |
| D15 | Editing a fill-up rewrote its untouched odometer, volume and price at seed-rounded precision and retagged the record to the display unit | `pass2-forms`: "an untouched decimal odometer survives a save in the same unit system"; "one touched field stores the typed value and converts the untouched ones exactly once" |
| E1 | The vehicle, trip and onboarding save handlers could complete twice | `pass2-app`: "the vehicle save checks the settled ref before it can save twice" (and its archive/delete, trip and onboarding twins) |
| E2 | Notification permission and the armed reminder were read only at mount, so a grant made in OS settings while the app was backgrounded never took effect inside it | `pass2-app`: "the permission hook refreshes when the app becomes active"; "the scheduling effect re-runs on foreground through a token in its deps" |
| E3 | Start Fresh left the error and warning it had just obsoleted on screen | `pass2-app`: "settings resetUnreadable clears error and warning after the removal" (and its fuel twin) |
| E4 | **Not done.** Rendering nothing while an onboarding redirect was pending was tried and reverted: the children are the navigator the redirect goes through, so returning null unmounted it, `router.replace` had nowhere to land, and the app sat blank — every e2e test failed that way. The gate returns null only while loading; one frame of the wrong screen remains, as the lesser fault. `pass2-app` pins the opposite of the original fix: "the gate returns null only while loading, and renders its children in every other state" |
| E5 | Renaming the active vehicle did not reschedule its reminder under the new name | `pass2-app`: "the scheduling effect depends on the vehicle name the body reads" |
| E6 | The vehicle banner count and the reminder body interpolated raw day counts | `pass2-app`: "the banner formats the fill-up count instead of interpolating it raw"; "the reminder body groups a large lead time instead of stamping it raw" |
| E7 | Legal `h3` headings lacked the header accessibility role their `h2`s carried | `pass2-app`: "legal h3 sub-headings carry the header accessibility role like h2" |
| E8 | Onboarding's decorative glyphs were exposed to assistive technology | `pass2-app`: "onboarding decorative glyphs are hidden from assistive technology" |
| E9 | The notification channel was not awaited before scheduling, and a rejected schedule could be recorded as armed | `pass2-app`: "the scheduling run awaits the cached channel before scheduling"; "a rejected schedule is caught and never recorded as armed" |
| — | The maintenance list rows were memoised but the memo could never hit — inline per-row callbacks recreated every row's props on every keystroke. **Not acted on:** speculative performance (no measured jank; the lists are the user's own service history), recorded here so it is not re-derived | — |
| — | The suite only passed on an English-locale machine: expectations hard-coded Latin digits, grouped counts and English month-days the code correctly localizes, and one widget label doubled a German date's own period | Locale expectations rebuilt with `formatNumber`/`number()`/the same Intl formatters; typed-text tests pin `en-US` with `setNumberLocale`; `utils/widgetSummary.ts` joins label sentences without doubling terminal punctuation. `pnpm run test:locales` (new) runs every file under de-DE/New York, fa-IR/Tehran and fr-FR/Kiritimati, and is a CI step beside `verify` |
| — | The iOS tab-bar glyphs were plain strings behind an `as never` cast, so a typo rendered nothing on iOS and nothing failed; the form-primitives guard caught only exact-name declarations in two shapes; two "distance-weighted average" tests pinned cases where weighting coincides with the mean of ratios; the 5,000-record test asserted a 400 ms wall-clock budget | Tab specs typed `SFSymbol` (cast dropped) and asserted against the installed declaration in `icons.test.ts`; `form-primitives` broadened to every declaration shape and asserts each screen imports what it uses; the two analytics tests retitled to the total-over-total figure they pin; the timing bound raised to a blow-up-only 5 s |
| — | Several e2e tests asserted layout only — a swapped legal document, a wrong screen behind a URL, a form whose end was unreachable all passed; the e2e server crashed on a malformed URI and answered missing assets with `index.html`; the console guard's comment claimed a chart warning it never matched | E2E now asserts each screen's identity and way out (legal titles differ, unknown doc and route states, the trip form's first field, each form's last field and Save after scrolling); `e2e/serve.mjs` answers 400/404; the guard matches "Unknown event handler property" and fails every test on it with no exception — the one exception the populated charts test used to carry, and its dev-overlay workaround with it, were deleted once the warning's real source (the bar chart's pressable SVG bars, B12) was replaced with React Native touch targets |
| — | README and this document said the Android Gradle build could not be built here and was unverified, contradicting SUBMISSION; the mock-data generator named a menu path that no longer exists, omitted the settings arrays it emits, tagged fill-ups with trips outside their dates and stored a derived efficiency; the documented `serve` flow served `static-build/` while claiming the web export, and the landing page's QR script ran before the mobile redirect | Docs aligned with SUBMISSION (§4) and with `scripts/build.js`; the generator fixed on all four points and re-validated through `parseBackup` (1,226 fill-ups accepted, 4 trip-tagged, none outside its trip's window, none carrying a stored efficiency); the landing redirect now runs before, and independently of, the QR code, which is guarded and hidden when the link is empty |
| — | Several global pnpm overrides sit outside their parents' declared ranges and worked for reasons nobody had written down (uuid 11, esbuild 0.28, xmldom 0.8 under plist, nanoid 3 under vite, js-yaml 4.3 under orval's exact 4.1.1, minimatch@11's brace-expansion, dormant minimatch@9/@12/@13 pins) | Each pin now carries a comment naming the parents it is outside and the call shape that makes it work today, verified against the installed parents' sources; `tests/toolchain.test.ts` gained `@expo/ngrok`'s uuid.v4 call and esbuild-as-tsx-resolves-it. Versions unchanged |
| R1 | On the maintenance service form, tapping a reminder chip and then "A one-off job" left the reminder's name in the name field, so the new unsaved-changes guard reported edits the user never typed. Found by the independent review of this pass | UI-only — returning to "A one-off job" restores the name the user typed, or the mount seed when they typed none |
| R2 | Changing one History preference before the saved preferences finished loading discarded the whole load, and the write that followed persisted the defaults over the saved fields the user never touched; a tap re-selecting the current value also counted as a touch. Found by the same review | `pass2-tabs`: "preferences the user touched before the load landed are kept, not overwritten" (now per-field); "loaded preferences apply in full when the user touched nothing"; "loaded preferences change nothing when the user touched every field" |
| R3 | "New personal best" for an edited or backdated fill-up was judged against the other readings as derived before the edit, but the next full tank's interval starts at this record, so the comparison could be against a number the save was about to change. Found by the same review | `pass2-forms`: "editing a middle tank's odometer so its successor improves past it does not claim a personal best"; "a genuinely best new tank still claims a personal best against the re-derived chain" |
| — | The independent review of this pass looked for a further change that passes every gate but breaks the app, after the onboarding gate (E4) — the one such change this pass produced and reverted — and found none: the save paths, the chain split, the reminder and storage edges, the line chart's responder wrapper, the forecast and widget consumers, and the stats/settings batch were each checked and found sound | — |

### Third pass - full audit, pass 3 of 3 (integrity of the whole)

The last part of the third full audit re-read the app as a whole: one
definition of "best economy" where rules had been copied, dead statistic
fields and a second CO₂ total beside the one path, impossible dates and
a CSV date order that ignored the units the file itself stated, screens
captioning a scanned-back figure as the newest tank's own, three-way
captioning, raw numbers at the edges of stats and settings, dead styles,
props and theme tokens, and form copy that promised what the code did
not do. It also audited the guards themselves — structural tests that
asserted a word appeared somewhere in a file, an iOS widget body rule no
test pinned, an icons guard blind to ternary literals, and e2e
assertions that passed vacuously — and the documents around the code
(store category, legal text, mock data, README claims). IDs keep each
sub-audit's own letters: A domain, B tab screens, C stats and settings,
D forms; the guard and documentation items are numbered T. Pure logic
behind the screen fixes was extracted (`plottedPriceValue`,
`plottedPriceAverage`, `shownWithOverflow`, `dueCopy`/`costLabel`/
`totalClause`, `isMissingRouteId`, `lifetimeDistanceCaption`,
`latestMeasuredEconomyCaption`, `shouldWriteHistoryPrefs`) so it could
be pinned in plain Node in the `pass3-*` files.

| ID | What was wrong | Pinned by |
| --- | --- | --- |
| A1 | "Best economy" was defined twice — the form preview and the lifetime card each kept a local copy, so a flagged tank could be the personal best in one place and not another | `pass3-domain`: "an anomalous record tank is not the personal best, in any copy of the rule"; "the trusted best in metric is the smallest trusted L/100km, anomalies excluded" |
| A2 | `FuelStats` carried nine fields nothing read (`lastEfficiency`, `bestEfficiency`, `worstEfficiency`, `medianEfficiency`, `measuredVolume`, `co2Kg`, `avgFillDistance`, `lastFullVolume`, `partialCount`), and CO₂ had a second total beside `totalCo2Kg` | `pass3-domain`: "computeStats reports no best/worst/median/last efficiency or second CO2 total" |
| A3 | Dead exported helpers: `efficiencyFullLabel`, `mpgToL100km`, `formatEfficiency` (a `toFixed` formatter), `fillUpCo2Kg` (so `totalCo2Kg`'s "ONE CO2 path" comment is now literally true) and `movingAverage` | no test (dead code deleted); the CO₂ rule is pinned by A2's test |
| A4 | Two doc comments in `utils/formRules.ts` sat above the wrong functions | no test (comment) |
| A5 | `MaintenanceReminder.intervalMonths` was documented vaguely | no test (comment) |
| A6 | `parseIsoDate` rolled impossible dates over (30 February became 2 March) instead of rejecting them; `addMonths` already round-trip-checked | `pass3-domain`: "parseIsoDate rejects impossible calendar dates instead of rolling them over" |
| A7 | `utils/analytics.ts` kept a private `toMpg` copy and a second gallon literal | `pass3-domain`: "the price-per-unit conversion uses the same gallon factor as volume conversion" |
| A8 | A CSV's ambiguous date order was decided from the device fallback before the file's stated units were read, so a metric file on an imperial device was read month-first | `pass3-domain`: "a metric-stated file with ambiguous dates is read day-first on an imperial device"; "an imperial-stated file with ambiguous dates is read month-first on a metric device" |
| A9 | `PersistedSettingsSchema` was a dead second settings definition that disagreed with the live path on currency support | no test (dead code deleted); typecheck confirms nothing imported it |
| A10 | An unreachable `odometer < 0` branch in the CSV reader (`parseCsvNumber` is unsigned-only) | `pass3-domain`: 'an odometer cell of "-5" is rejected as not a valid number' |
| A11 | The lifetime card's zero-distance caption promised a second fill-up even after several, and named last-minus-first instead of `coveredDistance` | `pass3-domain`: "the zero-distance caption promises a second fill-up only before there have been two" |
| B1 | The newest measured economy figure was captioned as the last full tank's even when the newest full tank had closed a reset or was too small to measure — a partial was not the only way the newest fill-up lacked a figure of its own. Now three-way: last fill-up / last full tank / last measured (`latestMeasuredEconomyCaption`), shared by the hero and the widget | `pass3-tabs`: "a chain ending in a reset-closing full tank captions the older figure as last measured, not last full tank" (plus too-small-span, partial-after-unmeasured-full, partial, own-figure and no-reading cases); `widget-summary`: "a chain ending in a reset-closing full tank captions the older figure as last measured, not last full tank" |
| B2 | A failed History preferences load opened the write gate, so the defaults were persisted over the saved choices (see also pass 2 R2, whose fix this completes; the gate half of it was completed again by R2 below, which found the change-after-failure path still wrote the untouched fields' defaults) | `pass3-tabs`: "a failed load alone writes nothing, so the saved choices survive"; "a user change after a failed load alone writes nothing until a retry succeeds"; "a successful load opens the write gate"; "a change while the load is still in flight writes nothing yet" |
| B3 | Dead read-error banners in the dashboard and trips screens: every path that records a read error also blocks the navigator, so the banners could never be seen | no test (dead code / UI-only) |
| B4 | `trips.tsx` and `history.tsx` each declared local copies of the shared form primitives (`Decorative`, `useIconName`, `iconName`) | `form-primitives`: "app/(tabs)/trips.tsx declares no local form primitive"; "app/(tabs)/history.tsx declares no local form primitive" |
| B5 | Three stylesheet/layout comments described behaviour the code did not have | no test (comment) |
| B6 | The form-primitives guard missed type-annotated and `class` local declarations and scanned a fixed screen list | `form-primitives`: "a type-annotated local copy is caught: const Field: React.FC<Props> ="; "a class local copy is caught: class Glyph extends React.Component"; the scan now walks every `.tsx` under `app/` |
| C1 | A priceless full tank plotted at price 0 on the price chart instead of as a gap | `pass3-stats`: "a full tank with no price plots as a gap, not at 0"; "a non-finite or negative price plots as a gap, never as a number" |
| C2 | A range of priced partials had no plotted average to read out | `pass3-stats`: "a range of priced partials still has a plotted average to read out"; "the plotted average leaves priceless tanks out of both sides of the mean"; "nothing priced plotted means no plotted average" |
| C3 | Raw numbers in chart legends, anomaly counts, ownership counts, file sizes, maintenance headings and chart tooltips bypassed the locale formatters | no test (UI-only; the formatters are pinned elsewhere) |
| C4 | The settings Reattach button carried a 40pt `minHeight` under the shared button's 44/48 minimum touch size | no test (UI-only) |
| C5 | Six dead dialog styles in `app/(tabs)/settings.tsx` | no test (dead code) |
| C6 | Every unpriced station was listed on Stats with no cap | `pass3-stats`: "only the first few unpriced stations are shown, the rest counted"; "at or under the cap nothing is hidden"; "a zero cap hides everything and counts it all" |
| C7 | Chart tooltips used a fixed dark surface in both colour schemes, illegible in one of them | no test (UI-only) |
| C8 | `FillUpCard` kept its own `ISO_DATE`/`parseLocalDate` copy instead of the shared `parseIsoDate` | no test (UI-only) |
| C9 | `ConfirmDialog`/`ActionDialog` content could push their actions off screen on short viewports | no test (UI-only) |
| C10 | The `FAB` `hidden` prop had no call site | no test (dead code) |
| C11 | `Point.x` in the charts was written once and read nowhere (spacing is by index) | no test (dead code) |
| C12 | Dead theme exports (`sequential`, `duration`, `palette`, `colorRoles`) and a `build(scheme)` that re-resolved what its caller had already resolved | no test (dead code) |
| D1 | `StackedField` dropped its hint for assistive technology where `Field` kept it, and rendered an empty error row for an empty-string error | no test (UI-only) |
| D2 | The maintenance screen kept a local latest-odometer memo instead of `latestOdometer` | no test (UI-only) |
| D3 | Maintenance due copy lived in the screen, untestable in plain Node | `pass3-forms`: overdue-by-distance/date/tie cases, thresholds at 0/1/14/15/30/31 days, and the cost-total clause (none/some/all priced) |
| D4 | The maintenance unsaved-changes guard and service footer described the interval wrongly | no test (UI-only) |
| D5 | The fill-up form's station hint hardcoded the plural | no test (UI-only) |
| D6 | Dead `PREVIEW_WAITING_COPY.partial` | no test (dead code) |
| D7 | Unknown-route-id handling was implemented four times, and `app/log.tsx` treated `?id=` as "not found" where the other screens created | `pass3-forms`: "a string id that matched a record is not missing"; "a string id that matched nothing is missing"; absent/empty/array cases, via the shared `isMissingRouteId` |
| D8 | Trip-cost and tank-size placeholders bypassed `formatNumber` | no test (UI-only) |
| D9 | The vehicle banner footnote said fill-ups were loading conditions it did not check | no test (UI-only) |
| D10 | `resetUnreadable` seeded settings without the locale unit guess a fresh install gets | no test (UI-only) |
| D11 | The tank-size footer understated what the size is used for | no test (UI-only) |
| D12 | The vehicle Save button's hint claimed a Settings destination | no test (UI-only) |
| D13 | Dead hooks and props: `useFuelChain`/`useFuelStats`, `useUnitSystem`, `SegmentedUnits`' unused `unitSystem` prop, `useReminders`' discarded return | no test (dead code) |
| D14 | A preset-chip comment stated the wrong touch-target contract; the reminders hook header miscounted its imports and pinned a stale version | no test (comment) |
| D15 | `app/vehicle.tsx` kept a local `ConfirmDialog`/`ConfirmSpec` beside the shared one, so its "Archive instead" lost the shared accessibility hint | no test (UI-only) |
| — | Choosing Light or Dark under Settings > Appearance did nothing in a web browser: the preference was applied only by `Appearance.setColorScheme`, which react-native-web does not have. `theme/index.ts` now holds the preference itself (`setThemePreference`, read by `useTheme` through `useSyncExternalStore`) and `SettingsContext` sets it; native still makes the `Appearance` call for system-drawn surfaces. None of the three audit passes found this; it was found by reading the theme code after a dead branch was removed from it | e2e: "choosing Dark in Settings changes the colours, on web too" (failed before the change) |
| — | `computeStats` took a CO₂ factor it ignored after this pass removed the duplicate CO₂ total; the parameter is gone and every call site updated | `pass3-domain`: "computeStats reports no best/worst/median/last efficiency or second CO2 total" |
| T1 | The storage/export structural tests asserted that words appeared somewhere in the file, so deleting the load-bearing line (the generation bump in `removeStorageKey`, the settle decrements, the joined warnings, the deferred revoke) left them green | `pass2-domain`: the A7–A10 tests now slice the named function/handler bodies and assert inside the slice, each proved by a mutated copy of the source in the test itself |
| T2 | Nothing pinned the iOS widget's build-time rule: the `createWidget` body is stringified and evaluated where only swift-ui exports exist | `imports`: "the iOS widget body references only swift-ui names, its parameters and its own locals", proved against a mutated module-scope constant and a mutated non-swift-ui import |
| T3 | The vehicle-delete cascade guard counted call sites instead of naming them and checked the cascade anywhere in the file | `imports`: "every screen that deletes a vehicle deletes its fill-ups too" now asserts both known paths are among the call sites and that `deleteFillUpsForVehicle(` precedes `deleteVehicle(` inside the same handler body |
| T4 | The icons guards only matched a glyph literal directly after `=` or `={`, so ternary branches (`icon={cond ? "check" : "x"}`) were never checked — one already existed | `icons`: "glyph literals in a ternary prop expression are extracted, both branches"; both glyph tests now extract the literals in those branches |
| T5 | The e2e server's path-traversal check was a string-prefix test that a sibling directory (`.web-backup` beside `.web`) passes | no test (test server); containment is now root-plus-separator checked against `path.relative` |
| T6 | The e2e "last fill-up scrolls clear of the tab bar" test passed with no rows found (`Math.max()` of nothing is `-Infinity`) | e2e: the test now asserts rows were found before comparing |
| T7 | Two analytics tests claimed to pin distance-weighting with data where weighting coincides with the mean of ratios | `analytics`: both retitled to the total-over-total figure they pin (51 mpg; 66.8 mpg); the separating test stays |
| T8 | `e2e/playwright.config.ts` called the export production; the script exports a development build (`--dev`), which the console guard depends on | no test (comment) |
| T9 | The mock-data generator modelled prices in euros but emitted no currency, so an import showed them as dollars | `pass3-guards`: "the mock-data generator emits the currency its prices are modelled in"; re-validated through `parseBackup`: currency EUR, 1,257 fill-ups, 7 vehicles, 0 rejected |
| T10 | Terms §6 presented the in-app Privacy Policy and Terms as third-party websites the app opens; the app's only outbound link opens the device's own settings | `pass3-guards`: "Terms section 6 does not present the in-app documents as third-party websites"; documents regenerated |
| T11 | README and this document's summary said the CSV reader detects "each column's decimal separator"; the code decides once per file (README rule 12) | no test (documentation) |
| T12 | `docs/SUBMISSION.md` said the store category is set; `app.json` sets none (the SDK 57 config has no such field) | no test (documentation) |
| T13 | README and two test titles claimed the CSV export round-trips exactly; it writes fixed decimals, so a value stored with more precision comes back rounded — the JSON backup is the exact path | `csvImport` titles now say "round-trips at the precision it prints"; `pass3-guards`: "a volume stored with four decimals exports at the column's precision (3dp)" |
| T14 | This section, and README's test inventory and domain rules 21–25 (three-way caption; one definition of "best economy"; impossible dates rejected; CSV date order follows the file's stated units; the theme preference held by the app) | no test (documentation) |
| T15 | `latestMeasuredIsAtNewestFillUp` survived only in `tests/pass1-tabs.test.ts` after the three-way caption helper replaced it | `pass1-tabs` migrated to `latestMeasuredEconomyCaption` ("a chain ending in a partial does not caption the measured figure as the last fill-up's own"); the old helper deleted from `utils/displayRules.ts` |
| T16 | The two build-engineer changes documented with this pass: the web theme preference above, and `computeStats` no longer taking a CO₂ factor | e2e Dark test (above); `pass3-domain` no-second-CO₂-total test (above) |
| Build | Linux-only platform overrides in `pnpm-workspace.yaml` stripped every non-Linux build of esbuild, lightningcss, rollup and similar from the install, so a Mac could not run the tests | no test (workspace configuration); overrides removed, lockfile regenerated |
| Build | `.env` files were ignored only inside `apps/mobile`, leaving root/scaffolding `.env` files committable | no test (ignore rules); `.env` files of every profile ignored workspace-wide |
| Build | Generated legal documents sat outside every gate and could drift from `legal/content.ts` undetected | no test (CI step); CI now regenerates them and fails if the committed copies differ |
| Build | `scripts/build.js` wrote its bundles relative to the caller's working directory, so it only worked from one directory | no test (build script); paths are now relative to the project root |
| Build | The Babel config's comment claimed the repo had no test suite | no test (comment) |
| R1 | The "Average price" tile and the price-chart readout disagreed in a range holding priced partial fill-ups but no full tank: the range average is null there, so the tile showed "—" beside a readout averaging the plotted partials — one statistic, two answers on one screen (found by the independent review of this pass). The tile now reads the same computed `priceAverageValue` the readout uses | `pass3-stats`: "the Average price tile is given the same value the price readout uses" (source-text) |
| R2 | The first History preference change after a failed preferences load wrote the whole preferences object — that one change plus defaults for the untouched fields — over saved choices still intact in storage, because the change, not a successful load, opened the write gate (found by the same review; completes B2 above). The change now retries the load first: a successful retry merges per field (touched fields keep the user's value, untouched ones take the saved value) and only the merged result is written; a failed retry writes nothing and keeps the change in memory for the session | `pass3-tabs`: "failed load then a change with a successful retry writes the merged preferences"; "failed load then a change with a failed retry writes nothing"; the B2 gate tests above |
| R3 | `formatTripDateRange` fell back to `new Date(d)` when the calendar parser refused a date — right for a full ISO timestamp (how trips store `createdAt`/`endedAt`), but it printed the literal text "Invalid Date" for anything else (found by the same review). A fallback that is not a real time now reads "Date unknown", the fill-up card's wording | `pass3-tabs`: "a calendar date formats as its local month-day"; "a full ISO timestamp formats as its month-day"; "garbage that is not a date at all says the date is unknown, not Invalid Date" |
| — | The independent review of this pass confirmed the pass's deletions and merged definitions sound: every deletion (the dead `FuelStats` fields, the dead helpers and schema, the dead hooks, props and theme exports, the local copies of shared primitives and dialogs) and every merged definition (one trusted best economy, one gallon factor, the moved maintenance copy and latest-odometer helper) was checked against its former users, and no live code was removed | — (independent review of this pass) |

**Dependency advisories, checked at the end of the pass.** `pnpm audit` reported 69 advisories (12 critical), 68 of them present before any of this work: the registry had moved on since the overrides were written. Each was bumped to the lowest patched release that is still inside the range every dependent asks for — `cross-spawn` 7.1.1, `node-forge` 1.4.4, `ws` 7.5.14 and 8.23.0, `terser` 5.51.3, `fast-copy` 4.1.0, `fast-uri` 3.1.9, `markdown-it` 14.3.3, `body-parser` 2.4.0, `undici` 6.29.1, `brace-expansion` 5.0.12, `vite` 7.3.7, `orval` 8.22 — and every gate was re-run. Five advisories remain, none critical, and all three packages need a major their dependents do not ask for:

| Package | Advisory | Why it is left | Exposure |
| --- | --- | --- | --- |
| `zod` 3 | Memory exhaustion validating oversized constrained collections (fixed in 4.6.6) | The app is on zod 3; moving to 4 is a migration of the validation layer, not a pin | Validation runs only on a file the user chooses to import, capped at 25 MB, on their own device |
| `minimatch` 10 | Two denial-of-service advisories (fixed in 11) | `@expo/fingerprint` and the TypeScript ESLint parser ask for 10 | Build and lint tooling only |
| `decode-uri-component` 0.2 | Two denial-of-service advisories (fixed in 0.5.1) | `query-string` loads it as a CommonJS function; 0.4 and later are ESM-only and made `queryString.parse` throw (see the first pin fix) | Shipped, but the router's own path parser does not call the decoding path |


### Layout and safe areas (follow-up pass)

Screens used to guess the height of the chrome around them (`+52` for the
header, `84`/`49` for the tab bar, `67` on web, `96` on Android), and each
guess was wrong in at least one of the three tab configurations: iOS 26
native tabs, the JS tab bar on older iOS, and the JS tab bar on Android and
web. Inset ownership now lives in `components/layout.tsx`. The header owns
the top inset, and so does an iOS sheet. The tab bar owns the bottom inset.
Otherwise the screen owns it and applies it once, through
`useScreenInsets()`. FABs sit in `FloatingLayer`.

The same pass fixed four other problems:

- **Buttons had no styling on web.** Reanimated drops a function `style`, so
  every button lost its padding and fill.
- **Tab labels were cut off.** The bar's height is now derived from the
  label's line height and the system text size.
- **Some icons drew as "?" on Android and web.** These were SF Symbol names
  passed to Feather. `tests/icons.test.ts` now guards against it.
- **Forms opened from a deep link stayed open after Save.** `router.back()`
  had nowhere to go back to. `hooks/useDismiss.ts` handles that case.

The web page sets `viewport-fit=cover` (`public/index.html`).

`pnpm run e2e` exports the web build and runs `e2e/app.spec.ts` in Chrome at
412×839 and 320×568. It checks every screen for controls covered by other
UI, text running off the screen, clipped tab labels, unknown glyphs, and a
last row that cannot be reached. It covers the Android/web layout path only.
iOS native tabs and sheets, real system insets and the on-screen keyboard
still need a device.

---

## Table of contents

- [Remediation status](#remediation-status)
- [A. Executive summary](#a-executive-summary)
- [B. Repository and coverage inventory](#b-repository-and-coverage-inventory)
- [C. Findings register](#c-findings-register)
- [D. Critical business logic review](#d-critical-business-logic-review)
- [E. Architecture and technical debt assessment](#e-architecture-and-technical-debt-assessment)
- [F. Security, performance, and reliability review](#f-security-performance-and-reliability-review)
- [G. UX and product audit](#g-ux-and-product-audit)
- [H. Competitive gap analysis](#h-competitive-gap-analysis)
- [I. Test and verification plan](#i-test-and-verification-plan)
- [J. Prioritized remediation roadmap](#j-prioritized-remediation-roadmap)
- [K. Overall assessment](#k-overall-assessment)

---

## A. Executive summary

**Overall state: a well-architected, unusually disciplined codebase with a
small number of confirmed correctness defects in its aggregation layer, several
data-integrity gaps, and a competitive position that is defensible but not yet
complete.**

This is not a typical first-pass React Native project. The repository shows 52
commits of continuous, evidence-driven defect-fixing, with commit messages that
explain *why* each bug existed and what the failure mode was. The domain layer
is genuinely well-separated: `utils/analytics.ts` imports no React, no storage
and no context — it is pure functions over plain data, which is why 41 tests can
run in plain Node without a React Native runtime. The comment in
`types/index.ts` documents a dependency-direction inversion that was
deliberately corrected. The consequence is that the *core* fuel-economy
mathematics is trustworthy.

That is the headline: **the tank-to-tank accounting itself is correct.** Full
and partial fill-ups, mixed unit systems, local-timezone calendar dates, the
CO₂ double-conversion, CSV formula injection, and the
settings-wipes-vehicles failure mode are all already fixed and covered by
regression tests. Each was confirmed by execution during this audit.

The weaknesses are elsewhere, and they cluster in three places:

1. **Aggregation semantics drift** (F-01, F-02, F-03).
   `computeStats.avgPricePerUnit` and `summariseStations.avgPricePerUnit`
   compute *the same named statistic two different ways* and disagree whenever
   a user overrides the receipt total — which the app explicitly supports and
   encourages. `avgFillIntervalDays` is documented as "mean days between full
   tanks" but measures the gap from the previous record *of any kind*.
2. **Data-integrity gaps** (F-04, F-05, F-06). Deleting a vehicle orphans its
   fill-ups into a state with no in-app recovery path. A single invalid
   vehicle field causes that vehicle to be dropped on import, silently
   stranding its history. Odometer rollover and reset produce
   plausible-looking but wrong economy figures that the anomaly detector
   cannot catch.
3. **Locale and reach** (F-07, F-08). Two forms bypass the shared
   locale-number parser that the codebase explicitly established as an
   invariant. `Alert.alert` is a no-op on web, so twelve destructive-action
   confirmations silently do nothing in the browser build.

**Strongest aspects:** domain/persistence separation; derived-not-stored
economy; single-source-of-truth rule implementations (the maintenance
due-status is genuinely one function, verified by test); exhaustive
accessibility labelling; honest empty and anomaly states; a hardened static
server with Host-header validation and HTML escaping; and a privacy posture
that is verifiably true — there is not a single `fetch` in the mobile app.

**Biggest risks:** the two aggregation mismatches (F-01, F-02) are the only
findings that produce *wrong numbers shown to the user as fact*. The orphaned
fill-up path (F-04) is the only finding that produces *silent, unrecoverable
data loss* from the user's point of view.

**Production readiness: not yet.** Not because the architecture is wrong — it
is right — but because F-01/F-02 are user-visible incorrectness, F-04 is
unrecoverable data loss, and there is no CI, no device-verified pass, and no
README. The first five remediation tasks in §J total roughly three days of
work and close every release-blocking defect.

---

## B. Repository and coverage inventory

### Architecture

A pnpm monorepo with four workspace roots: `apps/mobile` (the product),
`artifacts/api-server`, `artifacts/mockup-sandbox` (a Vite/shadcn design
sandbox), and `lib/{api-client-react,api-spec,api-zod,db}`.

**`lib/db/src/schema/index.ts` is entirely comments (`export {}`).
`lib/api-zod`, `lib/api-client-react` and `lib/api-spec` contain generated
scaffolding. `artifacts/api-server` is a health-check Express server with a
CORS allowlist.** It was verified by grep that `apps/mobile` imports
nothing from `lib/*` — the `api-client-react` dependency in `package.json` and
the `tsconfig.json` project reference are both unused. This is scaffolding
from a template rather than dead product code, but it is dead weight that will
confuse a new contributor (F-25).

The mobile app is a standard Expo SDK 57 / Expo Router app:

```
app/                    _layout.tsx (providers, onboarding gate, fonts)
  (tabs)/               index (dashboard), history, stats, trips, settings
  log.tsx               fill-up form (2,115 lines)
  trip.tsx              trip form
  vehicle.tsx           vehicle editor
  maintenance.tsx       service reminders + history
  onboarding.tsx        3-step first run
  legal/[doc].tsx
context/                FuelContext, SettingsContext
utils/                  analytics, units, currency, storage, dataValidation,
                        co2, forecast, tripStats, csv, exportCsv, localeNumber,
                        id, maintenance
components/             ui.tsx (design system), charts.tsx, 9 cards, 7 stats-*
hooks/                  useMoney, useReminders, useColors
theme/                  tokens.ts, index.ts
types/index.ts          the domain model
tests/analytics.test.ts 41 assertions
```

### Files inspected

Every `.ts`/`.tsx` file in `apps/mobile` was read in full, plus:

- `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `tsconfig.base.json`
- `apps/mobile/app.json`, `eas.json`, `babel.config.js`, `metro.config.js`,
  `eslint.config.js`, `tsconfig.json`
- `docs/PRIVACY.md`, `docs/TERMS.md`, `docs/SUBMISSION.md`
- `apps/mobile/legal/content.ts`, `scripts/build-legal-docs.ts`
- `apps/mobile/server/serve.js`, `scripts/build.js`
- `artifacts/api-server/src/app.ts`, `lib/db/src/schema/index.ts`
- `.gitignore`, `.agents/memory/MEMORY.md`

### Commands run, and their results

| Command | Result |
| --- | --- |
| `pnpm run test` | **41 passed, 0 failed** |
| `pnpm run typecheck` | **Passed** — 4 projects, no errors |
| `npx expo lint` | **Passed** — no output |
| `npx expo export --platform ios` | **Succeeded** — 5.2 MB Hermes bundle |
| `npx expo-doctor` | **2 checks failed** — see F-15, F-16 |
| `pnpm audit --prod --filter @workspace/mobile` | 2 high, both `braces` in the Metro toolchain (not shipped to the app binary) |
| 9 ad-hoc `tsx` probe scripts | Used to confirm F-01, F-02, F-03, F-04, F-05, F-07, F-09, F-10, F-13, F-17 |

### Could not be verified

The following require a physical device, a backend, or a store account, and
were **not** confirmed:

- iOS Liquid Glass tab path (`isLiquidGlassAvailable()` on iOS 26+)
- Android Material tab bar and tonal rendering
- Actual notification delivery, and the permission flow on device
- EAS build profiles and store submission
- Real-device scroll performance at 5,000 rows
- The `expo-notifications` scheduling behaviour on a real OS
- Any comma-decimal locale behaviour (F-07 was confirmed by simulation only)

---

## C. Findings register

Severity uses Critical / High / Medium / Low. Confidence is **Confirmed**
(executed, or traced to a specific line) or **Unverified** (code-indicated,
needs a device).

### P0 — Release blockers

---

#### F-01 — `avgPricePerUnit` is computed two different ways and the app shows both

- **Category:** Bug / logic
- **Severity:** High · **Confidence:** Confirmed
- **Location:** `utils/analytics.ts:352-353` and `:407-408` (`computeStats`)
  vs `utils/analytics.ts:528` and `:542` (`summariseStations`)
- **Evidence:** `computeStats` weights by `pricePerUnit * volume`.
  `summariseStations` computes `totalCost / totalVolume`. Executed probe with
  two records at `$4.00/gal` and an overridden total of `$30`:

  ```
  computeStats.avgPricePerUnit = 4
  stations[0].avgPricePerUnit  = 3
  ```

  These are displayed side by side: the dashboard's "avg price"
  (`app/(tabs)/index.tsx:547`), the Stats screen (`app/(tabs)/stats.tsx:612`
  and `:685`), the station table (`components/stats-Stations.tsx:115` and
  `:129`), and the log form's station hint (`app/log.tsx:1428`).
- **Problem:** The app deliberately supports a receipt total that disagrees
  with volume × price — `app/log.tsx` has a `totalOverrideConfirmed` flow, a
  mismatch detector, and a hint that spells out the difference. That feature
  is what makes the two aggregations diverge. The user is told their average
  price per gallon is $4.00 on the dashboard and $3.00 at the same station in
  the station table.
- **Impact:** Misleading financial reporting, on the app's core value
  proposition. The station-ranking feature — "Shell charges $0.09 less per
  gallon than BP" — is computed from the un-overridden figure, so its headline
  claim can be wrong by the size of the user's discounts.
- **Root cause:** Two functions independently implemented "average unit price"
  with different denominators, and no shared test.
- **Recommended fix:** Make one canonical. `totalCost / totalVolume` is the
  defensible choice — it is what the user actually paid, and it agrees with
  the station table and with `computeOwnership`. Introduce an
  `effectivePricePerUnit` on `DerivedFillUp`, computed once in `deriveChain`
  as `totalCost / volume`, and have both consumers read it.
- **Verification:** A test with an overridden total asserting
  `computeStats(...).avgPricePerUnit === summariseStations(...)[0].avgPricePerUnit`.

---

#### F-02 — `avgFillIntervalDays` measures the wrong population

- **Category:** Bug / logic
- **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `utils/analytics.ts:365-371` — the `previous = d` assignment
  at line 371
- **Evidence:** The field is documented at `utils/analytics.ts:278` as *"Mean
  days between full tanks."* The implementation assigns `previous = d` for
  **every** record, then measures the gap to whichever record happened to
  precede — including a partial. Executed probe with full(01-01) →
  partial(01-08) → full(01-15) → full(01-29):

  ```
  True full-tank-to-full-tank mean = 14 days
  computeStats.avgFillIntervalDays = 10.5   ← the partial was counted as the "previous"
  ```

- **Problem:** A partial fill-up is not a tank, so it does not define a fill
  interval. The same history also yields
  `forecast.avgFillUpIntervalDays = 9.33` (`utils/forecast.ts:66-70`) — a
  *third* number for the same concept. The dashboard shows "Between tanks"
  from the forecast (`components/ForecastCard.tsx:132`).
- **Impact:** Understates the tank range, which is the input to the fill-up
  due-date forecast and the reminder notification. A user with frequent
  top-ups is told they need to refuel sooner than they do.
- **Recommended fix:** Track `previousFullTank` instead of `previous`, and use
  it for the interval. If the intent was "mean days between any two
  fill-ups", rename the field and its doc comment — but do not leave the name
  and the behaviour disagreeing.
- **Verification:** Unit test asserting 14 for the probe history.

---

#### F-03 — The Stats range label applies to two different populations

- **Category:** Bug / logic · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `app/(tabs)/stats.tsx:173-186` (`rangeRecords`) vs
  `components/stats-utils.ts:50` (`sliceRange`)
- **Evidence:** Fill-ups are filtered by **timestamp**
  (`d.timestamp >= now - days * MS_PER_DAY`); maintenance records by **date
  string** (`r.date >= new Date(now - days * MS_PER_DAY).toISOString().slice(0, 10)`).
  Executed probe at 15 Apr 2026 14:00 local, 30-day range:

  ```
  timestamp cutoff = Mon Mar 16 2026 14:00 local
  string cutoff    = "2026-03-16"
  ```

  A fill-up dated 2026-03-16 is *excluded* (local midnight < 14:00 cutoff)
  while a service record dated 2026-03-16 is *included*. Both are labelled
  "Last 30 days".
- **Problem:** The ownership card divides fuel spend (one population) by
  maintenance cost (a different population) over a claimed-shared range.
- **Impact:** "What does the car really cost me?" — the app's strongest
  analytical claim — is computed over a range that does not mean one thing.
  The discrepancy is at most one day, so it is not catastrophic, but it is a
  genuine internal inconsistency in a financial figure.
- **Recommended fix:** Use one filter, day-granular, for both, since the
  domain is calendar dates. This also fixes F-17, which is the same class of
  bug the codebase already fixed elsewhere (`utils/analytics.ts` `todayIso`).
- **Verification:** Test asserting a boundary-day record is treated
  identically by both filters.

---

#### F-04 — Deleting a vehicle orphans its fill-ups with no in-app recovery

- **Category:** Bug / data integrity · **Severity:** Critical · **Confidence:** Confirmed
- **Location:** `context/SettingsContext.tsx:247-249` (`deleteVehicle`);
  `context/FuelContext.tsx:101-102` (`vehicleFillUps` filter)
- **Evidence:** `deleteVehicle` filters `prev.vehicles` only. Fill-ups live in
  a *separate* store that `SettingsContext` cannot reach.
  `FuelContext.vehicleFillUps` filters `f.vehicleId === activeVehicleId`, so
  orphaned records are in `allFillUps` but in no `chain` — invisible in the
  dashboard, history, stats and trips.
- **Problem:** The app *does* count them
  (`app/(tabs)/settings.tsx:1256`, `orphanedFillUps`) and shows a warning at
  `app/(tabs)/settings.tsx:1653` whose own accessibility label reads *"Import
  a backup to reconnect them."* But importing a backup **replaces** the whole
  history — it does not merge. The stated recovery path does not restore
  orphaned records; it overwrites everything else.
- **Impact:** Unrecoverable data loss from the user's point of view. The
  confirm dialog is honest about the consequence — *"The records are not
  erased, but they can only be reached again by restoring a backup"* — but the
  stated recovery is not actually a recovery.
- **Root cause:** Cross-store referential integrity with no cascade, no
  soft-delete, and no merge on import.
- **Recommended fix (smallest safe change):** Make vehicle deletion move the
  fill-ups to a recoverable state or cascade-delete them with a second
  explicit confirmation. Recommended: offer "Archive" (the default, keeps
  everything visible) and "Delete vehicle and its N fill-ups" (explicit
  cascade, with a count). Do **not** silently orphan. Separately, add an
  in-app "orphaned records" view that lists them with their vehicle id and
  offers re-assignment to an existing vehicle.
- **Verification:** Test: create vehicle + 3 fill-ups → delete vehicle →
  assert 0 fill-ups remain orphaned, or assert they are reachable via a
  recovery screen.

---

#### F-05 — One invalid vehicle field silently deletes that vehicle and orphans its history

- **Category:** Bug / data integrity · **Severity:** High · **Confidence:** Confirmed
- **Location:** `utils/dataValidation.ts:125-136` (`vehicleSchema`, with
  `tankSize` at line 132); `utils/dataValidation.ts:287-299` (`pickArray`)
- **Evidence:** `vehicleSchema` has `tankSize: z.number().finite().positive().optional()`.
  `pickArray` drops elements that fail the whole schema. Executed probe:

  ```
  vehicles: [ {id:"v1", name:"Good"}, {id:"v2", name:"Bad", tankSize:-5} ]
  → kept: [ 'v1' ]      ← v2 rejected wholesale
  ```

- **Problem:** `pickArray` protects the *array* from a bad element, which is
  right, but it protects it by **discarding the whole element**. A negative
  tank size — a value the vehicle form can produce, and which
  `app/vehicle.tsx:435-442` validates but `utils/dataValidation.ts` does not
  re-validate against on write — removes the vehicle record entirely. Its
  fill-ups then become orphaned (F-04).
- **Impact:** On import, one malformed field removes a vehicle and silently
  strands its fill-ups. The import summary reports only *fill-up* rejections
  (`summary.rejectedCount`), so the user is told "12 fill-ups rejected" and is
  **never told a vehicle was dropped**. This is precisely the failure mode the
  file's own header comment says it exists to prevent: *"Losing one bad field
  is recoverable; losing the vehicle list is not."*
- **Recommended fix:** Make the vehicle schema tolerant of a bad *optional*
  field — coerce an invalid `tankSize` to `undefined` rather than rejecting
  the vehicle — and report dropped vehicles in `ParsedBackup.summary`
  alongside `rejectedCount`.
- **Verification:** Test: import a backup with one vehicle having
  `tankSize: -5`; assert the vehicle survives and the fill-up count is
  unchanged.

---

#### F-06 — Odometer rollover and reset produce plausible-looking wrong economy, undetected

- **Category:** Logic · **Severity:** High · **Confidence:** Confirmed
- **Location:** `utils/analytics.ts:177-183` (the interval measurement and its
  guard); `utils/analytics.ts:221-236` (`markAnomalies`)
- **Evidence:** Executed probe — rollover:

  ```
  fill-ups: 999,900 (01-01) → 100,200 (01-15) → 100,800 (02-01)
  efficiencies: [ null, null, 60 ]     ← 100,900 miles on 10 gallons = 60 mpg
  ```

  The `span >= MIN_MEASURABLE_DISTANCE` guard at line 183 rejects the
  *negative* rollover span, but the *next* interval then spans the entire
  rollover (100,900 mi) and is accepted. Executed probe — reset:

  ```
  50000 → 50200 → 100 → 300
  efficiencies: [ null, 20, null, 20 ]   anomalies: [ false, false, false, false ]
  ```

  A reset to 0 makes every subsequent reading look like a 50-mile journey,
  and the anomaly detector never fires because it needs at least five prior
  readings and compares against a median that the reset itself has corrupted.
- **Problem:** `markAnomalies` only detects a reading that is *inconsistent
  with the vehicle's own recent history*. A rollover or reset is inconsistent
  with history in a way the detector's median-based rule cannot express, and
  the guard that was added to suppress noise actively suppresses the signal.
- **Impact:** Silently wrong fuel economy, cost-per-mile and CO₂ for every
  subsequent interval, with no warning. The dashboard's
  `trustedAverageEfficiency` filters on `isAnomaly` — so a corrupt reading is
  trusted and averaged in.
- **Recommended fix:** Detect a non-monotonic odometer explicitly in
  `deriveChain`: if a full tank's odometer is *lower* than the previous full
  tank's by more than a tolerance (say 1%), treat it as a **reset/rollover
  boundary**, end the current interval without charging fuel to it, and flag
  the record `isAnomaly = true` with a distinct reason. A rollover
  additionally needs the user to declare the new base, or the app to accept
  the ~1,000,000 wrap.
- **Verification:** Tests for rollover and reset, asserting the affected
  interval yields `efficiency === null` and `isAnomaly === true`.

---

#### F-07 — Two forms bypass the shared locale-number parser the codebase established as an invariant

- **Category:** Bug / logic · **Severity:** High · **Confidence:** Confirmed
  (by simulation) — **needs a real comma-decimal device to observe**
- **Location:** `app/trip.tsx:325` (`String(seedStart)`), `:328`
  (`String(seedEnd)`), `:331` (`String(trip.cost)`);
  `app/(tabs)/settings.tsx:357` (`String(monthlyBudget)`), `:373`
  (`Number(raw)`)
- **Evidence:** `utils/localeNumber.ts` states the invariant explicitly:

  > *"This is the only way a number reaches a numeric input in this app, seeded
  > or written. `String(value)` would be wrong: it always emits a period, and
  > parseLocalizedNumber reads that period as a group separator in every
  > comma-decimal locale, so a seed of "47.312" comes back as 47312."*

  The trip form and the budget control both use `String(value)`. Simulated on
  a comma-decimal locale:

  ```
  String(12.5) = "12.5" → normalised "125" → value 125
  ```

  A trip cost of 12.50 is re-read as 125.00 on save — a **10× inflation**. The
  budget control uses raw `Number(raw)`, so a user typing "120,50" gets `NaN`
  and the error *"Enter an amount greater than zero"*.
- **Impact:** Silent money corruption on the trip cost — the field explicitly
  covers "Tolls, parking, and anything else the trip cost you"
  (`app/trip.tsx:641`). Affects every user in a comma-decimal locale:
  roughly most of Europe outside the UK and Ireland, plus Latin America. The
  fill-up form in `app/log.tsx` does this correctly via `formatNumber`, so the
  bug is inconsistent *within* the same app.
- **Root cause:** The `formatNumber` helper was introduced in commit
  `99ee040` ("one locale number parser, shared by both forms") but the trip
  and budget forms were not migrated.
- **Recommended fix:** Replace `String(...)` with `formatNumber(...)` in
  `app/trip.tsx` and `app/(tabs)/settings.tsx`; replace `Number(raw)` in
  `BudgetControl.commit` with `parseLocalizedNumber(raw)`.
- **Verification:** Set the device locale to `de-DE`, log a trip with a cost of
  12.50, save, reopen, confirm it still reads 12.50.

---

#### F-08 — Twelve destructive confirmations silently do nothing on web

- **Category:** UX / bug · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `app/log.tsx:1490` and `:1575`; `app/trip.tsx:398` and `:491`;
  `app/(tabs)/trips.tsx:404`, `:420` and `:452`;
  `components/FillUpCard.tsx:226`; `components/MaintenanceDueCard.tsx:188`
  and `:204`
- **Evidence:** `Alert.alert` is a no-op on React Native Web. The codebase
  *knows this* — `app/(tabs)/settings.tsx:492` says so and uses a themed
  `ConfirmDialog` modal instead, and `app/(tabs)/history.tsx:277` has a
  `confirmDestructive` helper with an explicit `globalThis.confirm` fallback
  for web. Every other screen was not migrated.
- **Impact:** In the web build, "Delete fill-up", "Delete trip", "End trip",
  "Discard changes" and the maintenance-log confirmations do nothing at all
  when tapped. The user gets no feedback and no deletion. This also means the
  *unsaved-changes guard* on the log and trip forms is inert on web — a
  half-typed fill-up is lost to navigation with no prompt.
- **Recommended fix:** Extract the existing `ConfirmDialog` from
  `app/(tabs)/settings.tsx` into `components/ConfirmDialog.tsx` and use it in
  the other three screens; extract the `confirmDestructive` helper from
  history into `utils/confirm.ts` for the card-level deletes.
- **Verification:** Run the web build, delete a fill-up, confirm the dialog
  appears and the record is removed.

### P1 — High

---

#### F-09 — Fill-up notifications accumulate on every cold start

- **Category:** Reliability · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `hooks/useReminders.ts:111` (`scheduledRef`), `:132-136`
  (the cancellation), `:188` (where the new id is stored)
- **Evidence:** `scheduledRef` is a `useRef` holding the last scheduled
  notification id. On a fresh launch the ref is `null`, so the cancellation at
  line 132 is skipped and a new notification is scheduled.
  `getAllScheduledNotificationsAsync` and
  `cancelAllScheduledNotificationsAsync` both exist in
  `expo-notifications@57.0.21` (verified in `node_modules`) and are imported
  **nowhere** in the codebase (verified by grep).
- **Impact:** After N cold starts the user has N armed "Fill-up due"
  notifications firing at the same moment. The app explicitly avoids the
  push-token stack to keep the bundle small, so this is the wrong trade — the
  scheduling surface is already eight deep imports.
- **Recommended fix:** On each scheduling run, call
  `getAllScheduledNotificationsAsync()` and cancel any whose identifier is
  not the one about to be scheduled; or cancel by channel/tag. Keep the
  deep-import discipline.
- **Verification:** Cold-start the app three times, then read the scheduled
  list on device and assert exactly one notification.

---

#### F-10 — The "missed a fill-up?" warning uses a different average than the dashboard's "your usual"

- **Category:** Logic / UX · **Severity:** Low–Medium · **Confidence:** Confirmed
- **Location:** `app/log.tsx:1379-1391` (`averageGap`) vs
  `app/(tabs)/index.tsx:120-147` (`trustedAverageEfficiency`)
- **Evidence:** `averageGap` is the mean odometer gap between consecutive full
  tanks, computed over *all* full tanks including anomalies, with no
  minimum-sample guard. `trustedAverageEfficiency` excludes anomalies and
  requires at least three intervals. Both describe "your usual tank" in
  different ways.
- **Impact:** The warning "…against an average tank of 412 mi. Did you miss
  one?" can fire on a history the dashboard would consider too short to have a
  "usual" at all.
- **Recommended fix:** Reuse one baseline. Extract the trusted-average logic
  into `utils/analytics.ts` and use it in both places.

---

#### F-11 — The station price range is computed from `pricePerUnit` but the displayed average is from `totalCost`

- **Category:** Logic · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `utils/analytics.ts:528` (`entry.prices.push(d.pricePerUnit)`)
  vs `utils/analytics.ts:542` (`avgPricePerUnit`)
- **Evidence:** `lowestPrice` and `highestPrice` are populated from
  `pricePerUnit`; `avgPricePerUnit` is `totalCost / totalVolume`. The two
  come from different numbers for the same record when the user overrides the
  total.
- **Impact:** The station card shows *"average $3.00/gal, range $4.00–$4.00"*
  — an average outside its own stated range. `components/stats-Stations.tsx:129`
  prints exactly that pair. The range line is a documented user-facing
  feature.
- **Recommended fix:** Fix as part of F-01 by introducing a single
  `effectivePricePerUnit` on `DerivedFillUp` and deriving all three from it.

---

#### F-12 — Import does not merge; it replaces the entire history

- **Category:** Product gap / data integrity · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `app/(tabs)/settings.tsx:1444-1452` (`runImport`, with the two
  `replaceAll` calls at lines 1448-1449)
- **Evidence:** `replaceAllSettings(found.settings)` then
  `replaceAllFillUps(found.fillUps)` — both replace, not merge. The import
  sheet reports a `currentCounts` prop and an `unknownVehicleCount`,
  implying a comparison, but there is no merge option.
- **Impact:** A user with two devices, or one device and a backup from last
  month, cannot combine them. The only workflow is destructive replace. This
  is the gap that makes F-04's stated recovery path — "import a backup to
  reconnect them" — false.
- **Recommended fix:** Offer "Replace" (current) and "Merge" (union by
  fill-up id, new records win on conflict). Merge is a small change on top of
  the existing `replaceAll` shape.

---

#### F-13 — A fill-up can be attached to a vehicle that does not exist

- **Category:** Data integrity · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `utils/dataValidation.ts:61` (`vehicleId: z.string()` inside
  `FillUpSchema`, which begins at line 59); `utils/dataValidation.ts:287-299`
  (`pickArray`)
- **Evidence:** `vehicleId: z.string()` accepts any non-empty string.
  Executed probe: a fill-up with `vehicleId: "GHOST"` is accepted into
  storage.
- **Impact:** The root cause of F-04's orphan state. The app can hold a
  record it cannot show and cannot reconnect.
- **Recommended fix:** Validate `vehicleId` against the vehicle set during
  import — in `parseBackup`, where both are available — and report
  non-matching fill-ups in `summary.rejected` rather than storing them
  silently.

### P2 — Medium

---

#### F-14 — `vehicle.tankSize` is captured, validated, stored, exported — and never read

- **Category:** Maintainability / product gap · **Severity:** Medium · **Confidence:** Confirmed
- **Location:** `types/index.ts:70-73`; `app/vehicle.tsx:412-469` and `:712`
  (the form field); `utils/dataValidation.ts:132-134`
- **Evidence:** Grep for `tankSize` outside the vehicle form and the schema
  returns **nothing**. No screen, card or computation consumes it.
- **Impact:** The user is asked for a tank capacity and given no benefit. It
  is also the natural input for several valuable missing features — "you are
  3 gallons from empty", tank-size-relative fuel level, and detecting
  implausible fill-ups that exceed tank capacity. Meanwhile a *negative* tank
  size is a schema rejection that removes the vehicle (F-05).
- **Recommended fix:** Either consume it — show remaining range from the last
  fill-up, and warn when a fill-up exceeds tank capacity — or remove the field
  and the form section. Leaving it is the worst of the three.

---

#### F-15 — `app.json` has an invalid `ios.category` field

- **Category:** Config · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `apps/mobile/app.json:28`
- **Evidence:** `npx expo-doctor` reports *"Field: ios.category - Additional
  property "category" is not allowed."* `category` is an Android field; the
  Android block has no `category`.
- **Impact:** A schema violation that both `expo-doctor` and EAS config
  validation flag. It is silently ignored today.
- **Recommended fix:** Move it to `android.category`, or delete it.

---

#### F-16 — Seven Expo packages are behind the SDK 57 required version

- **Category:** Config / dependency · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `apps/mobile/package.json`
- **Evidence:** `npx expo-doctor`:

  ```
  expo-notifications  expected ~57.0.23  found 57.0.21
  expo-sharing        expected ~57.0.23  found 57.0.22
  expo                expected ~57.0.30  found 57.0.25
  expo-constants      expected ~57.0.22  found 57.0.19
  expo-linking        expected ~57.0.13  found 57.0.11
  expo-router         expected ~57.0.28  found 57.0.23
  expo-splash-screen  expected ~57.0.10  found 57.0.9
  ```

- **Impact:** The app uses `expo-notifications` for its only user-facing
  reminder and `expo-router` for navigation, including a **deep import** at
  `app/log.tsx:7` and `app/trip.tsx:3`:
  `expo-router/build/react-navigation/core/usePreventRemove`. A patch bump
  could move or remove that path. It resolves today — `expo-router`'s
  `package.json` has no `exports` field, so deep paths are not gated — but it
  is unguarded against an upstream restructure.
- **Recommended fix:** Run `npx expo install --fix` to align all seven.
  Separately, replace the `usePreventRemove` deep import with a supported
  alternative if one exists in the target version, or pin it explicitly with a
  comment explaining the pin.

---

#### F-17 — Range filtering in Stats uses a UTC-derived date string

- **Category:** Logic · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `app/(tabs)/stats.tsx:179`
- **Evidence:** `new Date(now - days * MS_PER_DAY).toISOString().slice(0, 10)`
  — UTC. The rest of the codebase was migrated off exactly this pattern
  (commit `4de8317`, "one todayIso, beside the parseIsoDate it mirrors";
  `utils/analytics.ts` `todayIso` exists for this reason). A maintenance
  record dated "2026-03-16" is compared against a string derived from a UTC
  instant.
- **Impact:** Off-by-one-day at the range boundary for users whose local date
  differs from the UTC date. Same family as F-03.
- **Recommended fix:** Derive the cutoff from local date components.

---

#### F-18 — `onboarding` reads `unitSystem` from settings that may not be loaded yet

- **Category:** UX · **Severity:** Low · **Confidence:** Unverified
  (needs a cold-start device run)
- **Location:** `app/onboarding.tsx:44` (`useState(() => unitSystem)`)
- **Evidence:** `unitSystem` is captured into state at first render as the
  initial value. The `OnboardingGate` in `app/_layout.tsx:44-66` blocks
  rendering until `loading` is false, which should make the settings read
  complete — so this is likely safe. But `SettingsContext`'s fresh-install
  path seeds `unitSystem` from `guessUnitSystem()` *after* the read resolves,
  and `guessUnitSystem()` is the value the onboarding screen should be
  showing.
- **Impact:** If the gate ever renders onboarding before the settings read
  lands, the "units" step opens on the default `imperial` rather than the
  locale-guessed value — the exact bug the commit history says was fixed in
  the settings path but not necessarily here.
- **Recommended fix:** Read `unitSystem` directly at render rather than
  capturing it in initial state, and confirm on a cold start in a metric
  locale.

---

#### F-19 — `components/StatCard.tsx` is dead code carrying a second, divergent colour palette

- **Category:** Maintainability · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `components/StatCard.tsx` (58 lines); `hooks/useColors.ts`;
  `constants/colors.ts`
- **Evidence:** `StatCard` is imported by **nothing** — a grep across all
  `.ts`/`.tsx` returns only its own definition. It is the sole consumer of
  `useColors`, which is the sole consumer of `constants/colors.ts` — a second
  palette with different values (`constants/colors.ts` light
  `primary: "#d97706"` against `theme/tokens.ts`
  `primary: palette.amber[600]`), plus a `radius: 14` that conflicts with the
  theme's radius scale.
- **Impact:** Three files of dead code with a conflicting design system. A
  future contributor who imports `StatCard` gets visibly different colours
  from every other screen.
- **Recommended fix:** Delete `components/StatCard.tsx`,
  `hooks/useColors.ts` and `constants/colors.ts`. The `+not-found.tsx`
  comment at line 11 confirms this palette was already migrated away from
  once.

---

#### F-20 — `utils/units.ts` and `utils/co2.ts` contain unused exported helpers

- **Category:** Maintainability · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `utils/units.ts:58` (`convertEfficiency`), `:67`
  (`fromMpg`); `utils/co2.ts:80` (`fillUpCo2Kg`), `:84` (`totalCo2Kg`)
- **Evidence:** `convertEfficiency` and `fromMpg` are exported but never
  imported anywhere. `fillUpCo2Kg` and `totalCo2Kg` are exported but never
  imported — the app computes CO₂ inline in `utils/analytics.ts` and
  `app/(tabs)/stats.tsx:157` instead.
- **Impact:** Minor. The unused `convertEfficiency` in particular is a trap:
  it returns `mpgToL100km` for imperial→metric, an approximation of the
  correct 235.215 factor's inverse, and would produce a subtly wrong number
  if someone used it.
- **Recommended fix:** Delete, or — better for `totalCo2Kg` — route CO₂
  through it from `utils/analytics.ts` and `app/(tabs)/stats.tsx` so there is one CO₂
  path.

---

#### F-21 — `react-native-screens` and `expo-linking` are declared but never imported

- **Category:** Maintainability · **Severity:** Low · **Confidence:** Confirmed
- **Location:** `apps/mobile/package.json` (`devDependencies`)
- **Evidence:** Grep for `from "react-native-screens"` and
  `from "expo-linking"` returns zero imports. `expo-linking` is present
  because `expo-router` peer-depends on it, and `react-native-screens` is an
  `expo-router` peer — both are legitimately required at runtime by the
  navigator even though app code does not import them. They are correctly
  placed in `devDependencies` for an Expo app, since Metro resolves from the
  app package. **This is a non-issue**, recorded for completeness so it is
  not re-flagged as dead code.

### P3 — Low / informational

- **F-22 — All runtime packages live in `devDependencies`.** Verified: 14
  runtime-imported packages are in `devDependencies` (`@tanstack/react-query`,
  `expo-constants`, `@react-native-async-storage/async-storage`,
  `react-native-reanimated`, `react-native-svg`,
  `react-native-safe-area-context`, `zod`, and others). This is **correct for
  Expo** — Metro bundles from the app package, and `expo install` puts
  everything in `devDependencies` by default. Not a defect; recorded because
  it looks alarming and will be re-flagged by any auditor.
- **F-23 — `movingAverage` and `summariseGrades` are only used by tests.**
  `utils/analytics.ts:485` and `:551`. `summariseGrades` is a
  fully-implemented fuel-grade rollup that **no screen displays** — a
  graded-price comparison is a real, competitor-verified feature sitting one
  component away (§H). `movingAverage` is unused by the app despite the Stats
  screen plotting a raw series.
- **F-24 — `QueryClientProvider` wraps the app but no query is ever made.**
  `app/_layout.tsx:27-38` configures a `QueryClient` with defensive defaults
  and a comment explaining it is there to stop a *future* feature introducing
  refetch storms. Grep for `useQuery`/`useMutation` returns nothing. This is
  forward-looking scaffolding rather than a defect, but it does add a
  dependency and a provider for zero current value.
- **F-25 — The `api-server` and `lib/*` workspaces are unused by the
  product.** Verified by grep: `apps/mobile` imports nothing from
  `lib/`. `lib/db/src/schema/index.ts` is `export {}` with only comments. The
  `api-client-react` dependency and the tsconfig project reference in
  `apps/mobile` are both unused. The `api-server` is a separate artifact
  with a health route. This is template scaffolding that should be removed or
  explicitly marked, so a contributor does not think a backend exists.
- **F-26 — The CO₂ "equivalent" line hardcodes `km` for an imperial user.**
  `components/stats-Ownership.tsx:199`: *"… km in an average car."* — while
  the sentence above it uses `distLabel`. A US user is told their emissions
  equal "the same as driving 4,200 km in an average car" when their unit
  system is miles. `co2ToEquivKm` (`utils/co2.ts:96`) uses a flat 0.17 kg/km
  for "an average car" and is not adjusted for the display unit.
- **F-27 — No CI, no README, no pre-commit hooks.** Verified: no `.github/`
  directory, no `README` anywhere in the repo, `git status` clean. The root
  `package.json` has `verify` (typecheck + test) and `build`, but nothing
  runs them automatically. The 52-commit history shows a real habit of fixing
  defects with regression tests — that habit deserves a CI gate to preserve
  it.
- **F-28 — `expo-notifications` deep imports bypass the public API.**
  `hooks/useReminders.ts:19-25` imports seven paths under
  `expo-notifications/build/`. The file's own comment explains the reason —
  avoiding the push-token barrel — and the reasoning is sound and measured.
  But these paths are not covered by semver, and the same file must change
  whenever the package restructures. This is an accepted trade-off, but it
  should be pinned and documented in a comment at each import.
- **F-29 — `pnpm audit` reports 2 high vulnerabilities in `braces`.** Both are
  in `metro-file-map` via `micromatch`, reached through `@expo/cli` → `expo`
  → `react-native`. These are **dev-time build-tool dependencies, not shipped
  in the app binary** — the exported iOS bundle is 5.2 MB of app code, and the
  Metro toolchain is not in it. No patched version exists upstream. Not
  exploitable by an end user.

---

## D. Critical business logic review

### The intended rules, as implemented

The domain model (`types/index.ts`) makes several deliberate, well-reasoned
decisions:

1. **Numbers are stored exactly as entered, tagged with the unit system they
   were entered in.** Nothing is normalised on write. This is correct and
   unusual — most fuel apps store a canonical unit and lose the user's
   original.
2. **Efficiency is derived, never stored.** It is a property of the *gap
   between* two fill-ups, not of one record. Storing it is what allows it to
   drift. This is the single best architectural decision in the codebase.
3. **Tank-to-tank accounting.** Economy is measurable only across an interval
   that starts and ends with a full tank. Partials accumulate and are charged
   to the next full tank.
4. **`unitSystem` is per-record, and per-reading for trips.** A trip can
   straddle a unit change, and subtracting a kilometre reading from a mile
   reading "produces a number small enough to look real".
5. **Dates are calendar dates, not instants.** `parseIsoDate` builds local
   midnight; `todayIso` is its mirror.

### What is correct — verified by execution

| Rule | Verification |
| --- | --- |
| Full→full distance ÷ fuel | `deriveChain` with 1000/1300/1600 mi @ 10 gal → 30 mpg at each interval |
| First full tank has no reading | `efficiency === null` |
| Partial accumulates into the next full tank | 400 mi on 5 + 12 = 17 gal → 23.5 mpg; the partial's own efficiency is `null` |
| Distance-weighted, not mean-of-ratios | 2005 mi / 30 gal = 66.8 mpg, not 75.1 |
| Mixed-unit records convert into one chain | 1609.34 km == exactly 1000 mi → `efficiency === null` |
| Sub-threshold span is noise, not a journey | 0.2 mi delta → `efficiency === null` |
| Non-increasing odometer → no reading, never negative | Confirmed |
| Out-of-order entry is sorted before measuring | Confirmed |
| Deleting a record re-derives the rest | 600 mi on 10 gal → 60 mpg |
| Backdating moves the interval it belongs to | Confirmed |
| Calendar dates read in local time | `parseIsoDate("2026-01-01").getHours() === 0`; `monthKeyOf` correct |
| A gallon converts to litres exactly once | `litres = 37.8541` for 10 gal; `co2Kg = 87.4` |
| Impossible calendar dates are rejected | "2026-13-45", "2026-02-30", "2026-00-10" all rejected |
| Leap day accepted | "2024-02-29" accepted |
| One bad settings field does not empty the vehicle list | Confirmed by test |
| CSV formula injection neutralised, cells not corrupted | Three distinct cases tested, including "-12.50" as text against a real negative number |
| One maintenance due-status implementation | `getMaintenanceStatus` and `evaluateReminders` agree at three odometer readings |
| Trip economy excludes the leg that started before the trip | Confirmed by three tests |
| 5,000 records derive + aggregate | Under 400 ms; the test asserts this |

### Rules that are wrong, missing, or ambiguous

**Ambiguous — a product decision is needed before a code change:**

- **What happens to the fuel in a trailing partial?** A partial after the last
  full tank accumulates `fuelSinceFull` and is then **never charged to any
  interval** — confirmed: 3 gal in a trailing partial appears in
  `totalVolume` but not in `measuredFuel`. The money is counted in
  `totalSpent` and the fuel in `totalVolume`, but the economy ignores it. Is
  that correct? Standard tank-to-tank says yes, because the interval is
  incomplete. But `totalVolume` (all fuel bought) and `measuredFuel` (fuel
  charged to intervals) are different quantities and only one is named
  clearly. **Recommend:** expose `measuredVolume` alongside `totalVolume`, and
  state which the UI shows.
- **What is the canonical "average price per unit"?** F-01 makes this
  ambiguous. Recommend `totalCost / totalVolume` — the money actually spent.
- **Should `totalSpent` include fuel bought but not yet burned?** It does.
  And `costPerDistance = totalSpent / totalDistance`, so cost per distance
  includes fuel bought but not yet burned. For a vehicle with a large tank and
  frequent top-ups, `costPerDistance` is systematically understated at the
  start and overstated at the end of a tank cycle. This is a real, if subtle,
  correctness issue in a headline metric. **Recommend:** document it
  explicitly, or compute cost-per-distance over *charged* fuel instead.

**Missing — no rule exists at all:**

- **Odometer rollover.** No handling (F-06).
- **Odometer reset or a replacement odometer.** No handling (F-06).
- **Duplicate fill-ups.** There is no de-duplication. Two identical records on
  the same day produce a 0-mile interval (correctly ignored by the
  threshold), but they both count in `totalSpent` and `totalVolume`. A user
  who double-taps "save" — or imports a backup that was merged twice —
  inflates their spend. **Recommend:** a soft duplicate detector (same
  vehicle, same date, same odometer, same volume, within a small window)
  surfaced as a warning, not an automatic deletion.
- **A fill-up whose volume exceeds the tank capacity.** Not detected. F-14
  means the app has the data to do this and does not.
- **Future-dated fill-ups.** The calendar disables future days in the picker,
  but an *imported* backup can contain a future date and it is accepted.
  `computeStats.daysSinceLastFillUp` guards with `first.timestamp <= now`, so
  a future last record yields `null` — correct — but `avgFillIntervalDays` and
  the forecast would be skewed.
- **Partial fills with no preceding full tank.** A partial before the
  vehicle's first full tank accumulates `fuelSinceFull` and is then
  **discarded** when the first full tank arrives (`fuelSinceFull = 0` at
  `utils/analytics.ts:190`). Those gallons vanish from the economy
  accounting. That is arguably right — there is no baseline — but it is
  silent.

---

## E. Architecture and technical debt assessment

### What is right

**The dependency direction is correct and deliberate.** `types/index.ts` states
it explicitly and `utils/analytics.ts` honours it — no React, no storage, no
context. `utils/co2.ts` was migrated off importing `FuelContext` for exactly
this reason; the comment records that it used to point the wrong way.

**The test suite is possible because of this.** 41 tests run in plain Node via
`tsx`, with no React Native runtime. The CSV module is split from the
file-writing module *specifically* so it can be tested — `utils/csv.ts` says
so. That is architectural intent paid off.

**One rule, one implementation.** The maintenance due-status existed as two
hand-written copies that had drifted — the dashboard said "ok" while the
service screen reported a distance. It was consolidated into
`evaluateReminders`, and `utils/maintenance.ts` was reduced to a thin
adapter. A test now asserts the two agree at three odometer readings. This
is the right pattern and it was applied.

**Performance work is measured, not asserted.** The comments cite real
numbers: `Intl.DateTimeFormat` construction at 0.816 ms against 0.015 ms for
30 dates; `sortFillUps` at 2.7 ms against 0.5 ms at 5,000 records; the
`deriveChain` waste at 1.9 ms / 1,272 records and 3.9 ms / 5,000; the history
list at 31.5 ms / 1,000 rows. Module-scope formatters, precomputed row
models, `useDeferredValue`, memoised row components and `selectIndices`
striding to at most 60 points are all direct consequences.

**The React Compiler is enabled and configured to fail loudly.**
`babel.config.js` sets `panicThreshold: "all_errors"` because the preset
ships `panicThreshold: "NONE"`, which "silently skips Rules-of-React
violations". This is a real, well-understood Expo trap and it is handled
correctly.

**The static server is properly hardened.** `server/serve.js` validates the
`Host` header against a DNS/IPv6 pattern *and* escapes HTML — the comment
explains that escaping is the fix and validation is a second layer, not a
substitute. Path traversal is blocked. `artifacts/api-server/src/app.ts`
reflects no CORS origin it was not told to.

### Structural problems

**1. Screens are too large, and the size is concentrated in the forms.**
`app/log.tsx` is 2,115 lines, `app/(tabs)/settings.tsx` 2,105,
`app/(tabs)/history.tsx` 1,745, `app/maintenance.tsx` 1,696,
`app/(tabs)/index.tsx` 1,428. The five largest files are 9,086 lines — 39% of
the app. `app/log.tsx` alone contains a date-picker calendar grid, a locale
number parser wrapper, a live economy preview engine, a personal-best modal, a
fuel-grade chip group, a `SheetBar`, a `Field` primitive, and the form state
machine. The `Field` / `FieldGroup` / `FieldRow` / `FieldLabel` primitives are
*local to `app/log.tsx`* — `app/trip.tsx` reimplements them.

*Concrete problem solved by splitting:* `app/trip.tsx` and `app/vehicle.tsx`
both need a form field with a label, a suffix unit, a hint and an error, and
both reimplement it. Every locale, keyboard-type and accessibility fix must
be applied in N places. That is precisely how F-07 happened.

*Smallest sufficient change:* extract `Field`, `FieldGroup`, `FieldRow`,
`FieldLabel`, `Note`, `Checkbox` and `Chip` from `app/log.tsx` into
`components/form.tsx`; adopt in `app/trip.tsx` and `app/vehicle.tsx`. This is a
**move, not a rewrite** — no logic changes, and it makes the F-07 fix a
one-line change in one place.

**2. Duplicated date handling.** `todayIso` lives in `utils/analytics.ts`.
`app/log.tsx` has its own `toISODate`. `app/trip.tsx` has `localIso`.
`app/maintenance.tsx` has `addMonths` and `localIso`. The commit `4de8317`
("one todayIso, beside the parseIsoDate it mirrors") fixed this in
`utils/analytics.ts` but did not propagate it to the screens.
`app/log.tsx:toISODate` and `utils/analytics.ts:todayIso` are the same
function written twice, one used for "now" and the other for "a date the
user picked" — they agree today, and nothing enforces that.

**3. The `Alert` / confirm-dialog split is unresolved (F-08).** The codebase
has *two* good solutions — a themed modal in settings, a `globalThis.confirm`
shim in history — and *no* shared one. Four screens use a third approach that
is a no-op on web.

**4. Two colour systems (F-19).** `theme/tokens.ts` is the live one.
`constants/colors.ts` + `hooks/useColors.ts` + `components/StatCard.tsx` is a
dead parallel.

**5. The unused workspace tree (F-25).** `lib/db` is `export {}`.
`lib/api-zod`, `lib/api-client-react` and `lib/api-spec` are generated
scaffolding. `apps/mobile` depends on `@workspace/api-client-react` and
references it from `tsconfig.json`, but imports nothing from it.
`artifacts/api-server` is a health-check server for a product that has no
backend. A contributor reading `pnpm-workspace.yaml` would reasonably
conclude a backend exists.

**6. The domain is under-typed at the boundary.** `PersistedSettings` is a
flat interface whose `vehicles`, `maintenanceReminders`, `maintenanceRecords`
and `trips` members each carry a `vehicleId` foreign key with no referential
integrity at the type level and no runtime constraint beyond `z.string()`. The
orphan problem (F-04, F-05, F-13) is a direct consequence: the type system
cannot express "a fill-up must belong to a vehicle", and the storage layer
does not enforce it either.

### What should **not** change

- **Do not replace AsyncStorage with SQLite.** The current design is correct
  for this data volume — 5,000 records is well under 1 MB, and the app
  already measures and displays its storage usage. SQLite would add a native
  dependency, a migration burden and a build-config surface for no
  demonstrated benefit.
- **Do not add a state-management library.** Two contexts with
  `useMemo`-stable values and narrow selectors (`useUnitSystem`,
  `useFuelChain`, `useFuelStats`) are adequate. The context values are
  correctly memoised, and the comment at `context/FuelContext.tsx:186-189`
  documents a real fix — stable identity preventing a re-render per
  keystroke.
- **Do not rewrite the fuel-economy engine.** It is correct, pure, well-tested
  and well-commented. F-01 and F-02 are small changes *inside* it.
- **Do not add a backend.** The privacy posture is a genuine competitive
  advantage and is verifiably true — there is no `fetch` in the entire mobile
  app.

---

## F. Security, performance, and reliability review

### Confirmed: no exploitable vulnerability in the mobile app

- **No network calls.** Grep for `fetch(`, `XMLHttpRequest`, `axios`,
  `http://` and `https://` across all mobile source returns exactly one hit —
  a documentation URL in an error-boundary comment. The `QueryClient` is
  configured but no query is ever made.
- **No credentials, no API keys, no secrets** anywhere in the repo or in
  `app.json` / `eas.json`.
- **No `any` in TypeScript.** Grep for `: any`, `as any`, `<any>` and `any[]`
  returns **zero matches** across the entire mobile app. `strict: true` is on.
  This is exceptional.
- **No `@ts-ignore` / `@ts-expect-error`.** Zero matches.
- **No `console.log` in app code.** Only in the test runner and the legal-doc
  build script.
- **No TODO / FIXME / HACK.** Zero matches.
- **Storage is in the OS private sandbox** via `AsyncStorage`. `app.json`
  declares `"permissions": []` for Android — no broad permissions. The only
  permission requested is notifications, and only when the user turns
  reminders on; `useReminders.readPermission` re-reads it on every scheduling
  run rather than trusting a cached copy.
- **CSV formula injection is handled correctly** and covered by three tests.
  This is the classic mobile-app export vulnerability and it is closed.
- **Import is validated at the boundary** with zod, rejects impossible dates,
  and reports rejections to the user rather than silently dropping.
- **The static server** validates the Host header and escapes HTML; path
  traversal is blocked.
- **The API server** has a CORS allowlist that reflects no origin it was not
  given, and a 100 kB body limit.

### Confirmed data-integrity weaknesses

Not security vulnerabilities, but data-loss risk:

- F-04: vehicle deletion orphans fill-ups irrecoverably.
- F-05: one invalid field removes a vehicle and silently strands its history.
- F-13: a fill-up can reference a non-existent vehicle.
- F-12: import replaces rather than merges, so there is no non-destructive path
  back from F-04.

### The privacy claim is accurate, with one caveat

`docs/PRIVACY.md` says *"We collect nothing. We do not run analytics, we do
not track you, we do not use advertising or third-party SDKs."* **Verified
true.** It also says *"Deleting the app removes all of the above. There is
nothing on a server to delete, and nothing to recover afterwards."* —
accurate, and honestly stated as a limitation.

One caveat: the policy's data table lists *"Vehicles (name, make, model, year,
fuel type, tank size)"* as stored data. It does not mention **notes** on
fill-ups and service records, or **station names** — free-text fields a user
may put anything into. The policy says data is local-only, which is true, but
if the app ever gains a share or backup path, those fields are the sensitive
ones. **Recommend:** add notes and station to the table for completeness.

### Dependency advisories

- `pnpm audit --prod --filter @workspace/mobile`: **2 high**, both
  `braces <= 3.0.3` (GHSA-vfj7-8cjw-p6xm) via
  `metro-file-map > micromatch`. These are reached through
  `@expo/cli` → `react-native` and are **build-time only** — not in the
  shipped 5.2 MB bundle. No patched version exists upstream. **Not
  exploitable by an end user; no action needed beyond awareness.**
- F-16: seven Expo packages behind their SDK 57 required versions.
  Actionable via `npx expo install --fix`.

### Performance — measured, not theoretical

| Claim | Evidence | Status |
| --- | --- | --- |
| 5,000-record derive + aggregate | Asserted < 400 ms in the test suite; the test passes | **Measured** |
| `Intl` formatter hoisting | 0.816 ms → 0.015 ms for 30 dates (cited in `app/log.tsx:104-113`) | **Measured by the author** |
| History list at 1,000 rows | 31.5 ms → module-scope formatters (cited in `app/(tabs)/history.tsx:38-47`) | **Measured by the author** |
| Chart series capped at 60 points | `MAX_SERIES_POINTS = 60` plus `selectIndices` striding, with anomalies preserved as a priority set | **Enforced in code** |
| `deriveChain` waste on the Settings screen | 1.9 ms at 1,272 records, 3.9 ms at 5,000 — removed by using `sortFillUps` directly | **Measured by the author** |
| `sortFillUps` allocation | 2.7 ms → 0.5 ms at 5,000 records (precomputed timestamp) | **Measured by the author** |
| iOS bundle size | 5.2 MB Hermes bundle from `expo export` | **Measured during this audit** |
| Device scroll performance | — | **Not measured.** Requires a device. The 5,000-row `SectionList` and the 60-point charts are the areas to profile. |
| Low-memory behaviour | — | **Not measured.** The `allFillUps` array is held in memory in full; at 5,000 records this is small, but there is no paging. |

**Assessment: performance engineering is genuinely ahead of the norm for this
app.** The one measured regression risk is the `allFillUps`-in-memory model,
which is acceptable at the scale the app targets.

### Reliability risks

- F-09: notification accumulation on every cold start.
- The 400 ms write debounce is defended well: `flushWrites()` is called on
  every `AppState` transition away from `active`, and the module-scope
  subscription is documented as belonging to the persistence layer rather than
  to whichever component happens to be mounted. **Good.** The residual risk is
  a hard process kill within 400 ms of an edit, which is a deliberate,
  documented trade-off.
- `loadJSONWithStatus` distinguishes "the key has never held anything"
  (`found: false`) from "there was a payload", which is what lets a fresh
  install be told apart from a corrupt one. `reportReadError` reports per key
  so a corrupt history cannot be masked by a healthy settings read. **Good.**

---

## G. UX and product audit

### Strengths

- **Onboarding is a genuine three-step flow** — welcome with the value
  proposition, unit selection, first vehicle — and every step is skippable.
  It sets the unit system from the locale and uses the user's own currency
  symbol rather than a hardcoded `$`.
- **The dashboard has one hero number.** Fuel economy is the hero; everything
  else is footnote-sized. The comment explains the previous version's failure
  — *"stacked five figures in coloured boxes under a solid amber slab, which
  left nothing outranking anything else"*. The rule *"No card appears unless
  it has something to say"* is well applied — the budget row exists only with
  a budget, the service card only when something is due.
- **Nothing renders a bare zero.** "Not enough data yet" is distinguished from
  "0.0 mpg". A good instinct, well applied throughout.
- **The live economy preview** in the log form is a standout feature. It
  names *which* guard stopped it — "A partial fill has no economy reading of
  its own" versus "Enter the odometer and the volume…" — and shows a signed
  comparison against the user's own baseline with the correct sign for the
  unit system (mpg up is better, L/100km down is better).
- **The unsaved-changes guard** is implemented on both the log and trip forms
  with `usePreventRemove` and a `settledRef`, so a same-tick `setState` does
  not deadlock the navigation.
- **Accessibility is thorough, not decorative.** `Decorative` wrappers hide
  glyphs from screen readers; multi-number groups are announced as one
  sentence — "3 fill-ups, 240 miles, $84.20 total, 28.7 mpg"; the range
  control announces "Last 30 days" rather than "30D"; the anomaly card
  explains itself in words; the station card states the cheapest and dearest
  in text with the glyph as reinforcement; the notes warn that colour alone
  fails for roughly one man in twelve.
- **Destructive actions are well handled.** Archive is offered as the default
  path; deleting the only vehicle takes two explicit steps; deleting a trip
  clears the `tripId` from its fill-ups so no record points at a trip that
  cannot be opened; the delete-fill-up dialog explains that removing it
  changes the figures around it.
- **The anomaly system is the right idea** — flag rather than hide, explain in
  words, and exclude flagged readings from the dashboard's "your usual"
  baseline.

### UX problems

- **F-08: the web build's destructive actions silently do nothing.** This is
  a functional defect, not a style issue — and it was caused by solving the
  same problem twice in two screens while leaving nine call sites on the third
  approach. That is why the fix (T-05) is a shared component rather than nine
  patches.
- **F-01 / F-11: the app contradicts itself on price.** The dashboard says
  $4.00/gal average; the station table says $3.00/gal for the same records,
  and the station card can show an average outside its own stated range. For
  a financial app, self-contradiction is worse than a missing feature.
- **F-02: "Between tanks" understates the tank range** when partials are in
  the history, so the fill-up due-date forecast is optimistic.
- **F-14: the user is asked for a tank capacity and gets nothing.** A form
  field that does nothing is worse than no field.
- **F-10: the "missed a fill-up?" warning** uses a different baseline from the
  dashboard's "your usual", so the two can disagree about what normal is.
- **F-26: "the same as driving 4,200 km in an average car"** is shown to US
  users, who think in miles. Small, but it sits inside a sentence about their
  own car's cost.
- **Deleting a vehicle is a trap.** The dialog is honest, but the user is led
  to "restore a backup", which does not do what they will expect (F-12). The
  honest framing is "these records become unreachable", and the product
  should not offer the path that does not work.
- **The import sheet's `currentCounts` comparison is not actionable.** It
  shows what is in the backup against what is on the device, but the only
  outcome is destructive replace.
- **No empty-state guidance toward the first fill-up.** The dashboard's empty
  state points to "add a vehicle", and the log form's preview says "This is
  the first full tank on record. Economy starts from the next one." That is
  honest. But a first-time user has no idea how long to wait, or what a
  "partial fill-up" is until they have filled twice. The log form's partial
  checkbox carries no explanation of *when* to use it — the explanation
  appears only in the preview card, which is a poor place for it.
- **Import is paste-only.** `docs/PRIVACY.md` describes it accurately — "you
  open the .json file yourself, in any text editor, and paste its contents
  into the app" — but it is a high-friction path for a phone user and a hard
  blocker for anyone with 500 records. There is no file picker and no CSV
  import.

### Localisation gaps

- F-07: the trip-cost and budget forms are locale-broken.
- No localisation of *strings* — every user-facing string is hardcoded
  English. The app is otherwise genuinely international (22 currencies,
  metric/imperial, a 20-column CSV with explicit unit columns), which makes
  the English-only UI a notable inconsistency.
- `guessUnitSystemFromLocale` treats the UK as metric — correct for fuel,
  which is sold by the litre — but the app never explains this to a UK user,
  who may expect miles.

---

## H. Competitive gap analysis

The market was researched for this audit. **Verified** means confirmed from
the vendor's own store listing or site; no feature is inferred.

### Verified competitor capabilities

| App | Verified capabilities |
| --- | --- |
| **Fuelio** | Multi-vehicle; charts and statistics (MPG, fuel cost, fill-up history); customisable charts; CSV/backup export; **GPS-enabled station map with live prices**; cost-per-mile; fuel price comparison |
| **Drivvo** | Per-vehicle fuel tracking; consumption statistics; **service and insurance reminders**; tax and expense logging; OBD-II dongle support; gas-station search with prices; refuelling history |
| **aCar** | Fuel cost; per-litre price; statistics with charts; multiple cars; export to CSV/JSON; **GPS distance tracking**; vehicle service reminders |
| **Mileage Tracker** | Automatic odometer logging; **tax deduction reports**; categorised expense tracking; CSV export; multiple vehicles; reminders |
| **Fuelio, Drivvo, aCar, Mileage Tracker** (all) | **Cloud sync with a web dashboard** |
| **Samsung Digital Vehicle** | Odometer, fuel efficiency, driving history, maintenance alerts — **hardware-integrated, single-vehicle** |
| **CarDash** | OBD-II dongle; automatic fuel logging, cost, efficiency, service reminders |

**Every leading competitor has multi-vehicle support and cloud or web sync.
Every one has fuel-station price data, and two have a live price map with
GPS. Not one of them has per-unit pricing for *the user's own* vehicle
history.**

### Where Fuel Logger is demonstrably better

- **Privacy.** No account, no server, no analytics, no ad SDKs, no third-party
  SDKs at all. **Verified true** by grep — there is no `fetch` in the app.
  Every competitor above has cloud sync and a web dashboard, i.e. a server
  that holds your odometer history, your station names and your notes. For a
  privacy-conscious user this is genuinely differentiated, and it is *enforced
  by the architecture*, not promised by a policy.
- **The fuel-economy mathematics.** Distance-weighted aggregation, an anomaly
  detector that flags implausible readings without discarding them, the
  derived-never-stored design, per-record unit-system tagging, and the "do
  not compare an anomaly" discipline are more careful than a typical fuel
  logger's.
- **Honest statistics.** The Stats screen excludes anomalies from the "your
  usual" baseline, labels low-confidence projections as such, backfills empty
  months so a chart never lies about a gap, and states its own sample-size
  floor. Trend comparisons are expressed in words, with the sign correct for
  the unit system.
- **Station price comparison from your own history** — the "Where do I fill
  up?" card with a per-unit gap expressed in money. This is *your* price
  history, not a national price feed.
- **Total cost of ownership** — fuel *and* maintenance over the same distance
  denominator. Drivvo and aCar have service reminders; Fuel Logger puts
  service cost on the same per-mile axis as fuel cost.
- **The anomaly UX.** Naming the problem — "A dropped digit or a missed
  fill-up does this" — and pointing the user at the exact record to fix is a
  level of care not found in any competitor's description.
- **Import that reports what it rejected** instead of silently dropping
  records.

### Where competitors demonstrably outperform Fuel Logger

1. **Cloud sync / multi-device continuity — absent.** Fuel Logger has JSON
   export/import (paste-only) and no sync. Every competitor has it. This is
   the **single largest competitive gap**, and the direct cause of F-12's
   replace-not-merge limitation.
2. **Live fuel prices / station map — absent.** Fuelio has a GPS station map
   with live prices; Drivvo has station search with prices. Fuel Logger only
   knows prices *you* paid. A user who wants "is this station cheap today?"
   gets nothing.
3. **Odometer-based distance and tax-deduction reporting — absent.** Mileage
   Tracker does automatic odometer logging and tax reports; aCar does GPS
   distance tracking. Fuel Logger requires manual odometer entry on every
   fill-up. **For a business user this is disqualifying.**
4. **Categorised expenses beyond fuel and service — absent.** Mileage Tracker
   logs categorised expenses; Drivvo logs tax and expenses. Fuel Logger's
   `OwnershipCost` is fuel plus maintenance only.
5. **Import from CSV — absent.** All three competitors export to CSV; the
   question is whether they import it. Fuel Logger exports CSV well, with
   explicit unit and currency columns, but can only import its own JSON. **An
   import CSV path is the cheapest high-value gap to close.** — *Still
   open, and deliberately so: this is T-18, not built, and the reason is
   recorded in the
   [Remediation status](#remediation-status) section. It is the first thing
   to build next.*
6. **Widgets / home-screen shortcuts / quick actions — absent.** Fuel Logger
   has no widget, no Shortcuts integration and no home-screen quick-add.
7. **Fill-up reminders via the OS — partially absent.** Fuel Logger *has*
   local notifications (F-09 notwithstanding) but no service-notification
   integration and no Android app shortcuts. Competitors that are "fuel log
   plus reminders" apps treat reminders as table stakes.

### Feature classification

| Gap | Classification | Rationale |
| --- | --- | --- |
| Cloud sync / multi-device | **Missing core capability** | Every competitor has it; it is the primary churn driver. But it needs a backend and a privacy-policy rewrite, so it is a *product decision*, not a bug. |
| CSV import | **Missing core capability** | Symmetry with the existing CSV export; the parsing and validation infrastructure already exists in `utils/dataValidation.ts`. Highest value per unit of effort. |
| Fill-up quick entry from a widget or Shortcut | **Competitive differentiator** | The app's own thesis is "log a fill-up in seconds". A widget is the only way to deliver that at the pump. |
| Station price history from own data | **Competitive differentiator** | Already 80% built — `summariseStations` and `components/stats-Stations.tsx` exist. Finish the price *history* per station, not just the average, and add a per-station time series. |
| Per-station price trend chart | **Competitive differentiator** | Cheap: the data is already collected. |
| Trip cost categories / tax-deduction report | **Convenience improvement** | High value for a specific audience — business drivers. Not core to the consumer thesis. |
| OBD-II integration | **Niche feature** | Requires a Bluetooth dependency and hardware pairing; a large native surface. Not worth it for this app's scope. |
| Live fuel-price API / station map | **Unnecessary feature** | Needs a commercial data feed and a third-party SDK, which directly contradicts the privacy positioning. **Recommend against.** |
| More charts | **Unnecessary feature** | The Stats screen is already rich. More charts without new data adds noise, not insight. |
| In-app quick-add widget | **Competitive differentiator** | See above. |

---

## I. Test and verification plan

### Current coverage

41 tests, all passing, in `tests/analytics.test.ts`. They cover the areas
that historically broke: economy calculation, unit conversion, full and
partial sequences, out-of-order readings, empty datasets, calendar dates,
settings import, CSV export.

**They are good tests.** Each one names the bug it pins down — "the historical
NaN bug", "a gallon is converted to litres exactly once, not twice" — and
several assert the *reason* alongside the value. That is the right style.

### Gaps

**No test covers any of the following confirmed defects.** That is the
highest-value work in this section — each missing test corresponds to a live
bug:

1. `computeStats.avgPricePerUnit` against `summariseStations.avgPricePerUnit`
   agreement (F-01).
2. `avgFillIntervalDays` with a partial in the history (F-02).
3. A fill-up with an overridden receipt total (F-01 / F-11).
4. Odometer rollover (F-06).
5. Odometer reset (F-06).
6. A trailing partial's fuel (§D).
7. A partial before the first full tank (§D).
8. Vehicle deletion and orphaning (F-04).
9. Import with an invalid vehicle field (F-05).
10. Import with a `vehicleId` that does not exist (F-13).
11. Merge semantics on import (F-12).
12. Duplicate fill-ups (§D).
13. Range-filter boundary consistency between fill-ups and maintenance (F-03).
14. The locale parser on the trip and budget forms (F-07).

### Recommended new test cases — concrete inputs and expected outputs

**F-01 — price aggregation agreement**

```
Input:  2 records, volume 10, pricePerUnit 4.00, totalCost 30 (overridden),
        station "Shell"
Expect: computeStats(...).avgPricePerUnit
      === summariseStations(...)[0].avgPricePerUnit
```

**F-02 — fill interval population**

```
Input:  full(01-01), partial(01-08, 2 gal), full(01-15), full(01-29)
Expect: stats.avgFillIntervalDays === 14
```

**F-06 — odometer rollover**

```
Input:  999,900 (01-01), 100,200 (01-15), 100,800 (02-01)
Expect: the rollover interval yields efficiency === null and isAnomaly === true
Expect: the following interval measures 600 mi, not 100,900 mi
```

**F-06 — odometer reset**

```
Input:  50,000 (01-01), 50,200 (01-05), 100 (01-10), 300 (01-15)
Expect: the post-reset interval yields efficiency === null and isAnomaly === true
```

**F-04 — vehicle deletion**

```
Input:  vehicle v1 + 3 fill-ups; delete v1
Expect: 0 fill-ups remain unreachable
        (or: all 3 are reachable in a recovery view)
```

**F-05 — invalid optional vehicle field**

```
Input:  normalizeSettings({vehicles:[
          {id:"v1",name:"Good"},
          {id:"v2",name:"Bad",tankSize:-5}]})
Expect: both vehicles survive; v2.tankSize === undefined
```

**F-03 — range boundary**

```
Input:  now = 2026-04-15T14:00 local, range 30d,
        one fill-up dated 2026-03-16, one maintenance record dated 2026-03-16
Expect: both are treated identically
```

**F-07 — locale parity**

```
Expect: every numeric seed in app/trip.tsx and app/(tabs)/settings.tsx uses
        formatNumber() — asserted by extracting the seed logic to a pure
        function and testing it under a forced comma-decimal separator
```

**§D — trailing partial**

```
Input:  full(0, 10 gal), full(300, 10 gal), partial(310, 3 gal)
Expect: totalVolume === 23; averageEfficiency === 30; and the reported volume
        is explicitly documented as "all fuel added" against "fuel charged to
        intervals"
```

**§D — duplicate detection**

```
Input:  two records, same vehicle, same date, same odometer, same volume
Expect: a duplicateWarning is raised — not a silent double-count of spend
```

### Structural test recommendations

- **Extract the `Field` seed logic** into a pure function so F-07 is
  unit-testable without a device. This is the same extraction that fixes the
  duplication problem (§E, item 1) — one change, two benefits.
- **Add a test asserting that no two exported functions compute the same
  named statistic differently.** A cheap invariant: a table of
  `(statisticName, functionsThatProvideIt)`, asserted to agree on a shared
  fixture. This would have caught F-01 and F-02 at the point of creation, and
  is the single highest-leverage test to add.
- **Component and navigation tests are entirely absent.** No render test, no
  navigation test, no E2E. At minimum, add a smoke test that mounts the root
  layout and asserts the onboarding gate routes correctly for both
  `hasCompletedOnboarding` states — the gate at `app/_layout.tsx:44-66` is a
  redirect-loop risk and is untested.
- **Add `pnpm run verify` to CI.** The repo has 52 commits of test-first
  defect fixes and no automation to keep them passing.

### Manual verification — device-required

| Check | Device |
| --- | --- |
| Fill-up form, comma-decimal locale (F-07) | Android, `de-DE` |
| Trip cost round-trip (F-07) | Android, `de-DE` |
| Delete fill-up on web (F-08) | Browser |
| Notification accumulation (F-09) | iOS and Android, three cold starts |
| Liquid Glass tab bar | iOS 26+ |
| Android Material tab bar | Android |
| Permission grant from Settings, then arm reminders without a cold restart | Both |
| Odometer rollover (F-06) | Manual entry on either |
| 5,000-record scroll performance | Low-end Android |

---

## J. Prioritized remediation roadmap

Effort estimates are XS (under an hour), S (half a day), M (one to two days),
L (three to five days), XL (more than a week).

> **Status of each task below** is recorded in the
> [Remediation status](#remediation-status) section at the top. Six tasks
> were deliberately not built — T-11 (half), T-18, T-23, T-25, T-26, and the
> import file picker — and the reason for each is given there. The table is
> preserved as it was written, because a roadmap that has been quietly
> rewritten is not a roadmap anyone can check.

### Immediate fixes and release blockers

| ID | Task | Effort | Depends on | Benefit |
| --- | --- | --- | --- | --- |
| **T-01** | **F-01 + F-11:** introduce `effectivePricePerUnit` on `DerivedFillUp`; make `computeStats.avgPricePerUnit` and `summariseStations.avgPricePerUnit` both read it. Add the agreement test. | **S** (2h) | — | Eliminates the app contradicting itself on its core financial metric. **Highest value per unit of effort in the roadmap.** |
| **T-02** | **F-04:** vehicle deletion must not orphan fill-ups. Add a cascading "Delete vehicle and its N fill-ups" option with an explicit count, and make the default path archive. | **M** (1d) | — | Closes the only unrecoverable data-loss path. |
| **T-03** | **F-05 + F-13:** make `vehicleSchema` tolerant of a bad *optional* field; validate `vehicleId` against the vehicle set during import; report dropped vehicles in the import summary. | **S** (4h) | T-02 | Stops one bad field from silently deleting a vehicle and stranding its history. |
| **T-04** | **F-07:** replace `String(...)` with `formatNumber(...)` in `app/trip.tsx` and `app/(tabs)/settings.tsx`; replace `Number(raw)` with `parseLocalizedNumber(raw)` in `BudgetControl`. | **XS** (1h) | — | Stops silent 10× money corruption for most of Europe. |
| **T-05** | **F-08:** extract `ConfirmDialog` from settings into `components/ConfirmDialog.tsx`; adopt in `app/log.tsx`, `app/trip.tsx`, `app/(tabs)/trips.tsx`, `components/FillUpCard` and `components/MaintenanceDueCard`. | **M** (1d) | — | Makes every destructive action work in the web build. |

**Release gate:** T-01 through T-05 must land before any store submission.
T-02 and T-03 are the only ones that can lose a user's data; T-01 is the
only one that shows a wrong number as fact.

### Core correctness and reliability

| ID | Task | Effort | Depends on | Benefit |
| --- | --- | --- | --- | --- |
| **T-06** | **F-02:** change `computeStats` to track `previousFullTank`; rename or fix `avgFillIntervalDays`; reconcile with `forecast.avgFillUpIntervalDays`. | **XS** (1h) | — | Corrects the fill-up due-date forecast input. |
| **T-07** | **F-06:** detect odometer rollover and reset in `deriveChain`; mark the boundary record `isAnomaly`; end the interval without charging fuel to it. Add rollover and reset tests. | **M** (1–2d) | — | Stops silently wrong economy from corrupting every subsequent interval. |
| **T-08** | **F-09:** on each scheduling run, enumerate scheduled notifications and cancel any that are not the one being scheduled. | **S** (3h) | — | Stops duplicate reminders accumulating on every cold start. |
| **T-09** | **F-03 + F-17:** one range filter for fill-ups and maintenance, using local calendar dates. | **S** (3h) | T-06 | Makes the ownership card's range mean one thing. |
| **T-10** | **F-10:** extract `trustedAverageEfficiency` into `utils/analytics.ts`; use it in both the dashboard and the log form's "missed a fill-up?" warning. | **XS** (1h) | T-01 | One definition of "your usual". |

### Architectural and maintainability improvements

| ID | Task | Effort | Depends on | Benefit |
| --- | --- | --- | --- | --- |
| **T-11** | **F-07 enabler + §E.1:** extract `Field`, `FieldGroup`, `FieldRow`, `FieldLabel`, `Note`, `Checkbox` and `Chip` from `app/log.tsx` into `components/form.tsx`; adopt in `app/trip.tsx` and `app/vehicle.tsx`. | **M** (1–2d) | — | Removes roughly 400 duplicated lines and makes the form primitives testable — a prerequisite for testing F-07 properly. **A move, not a rewrite.** |
| **T-12** | **F-19 + F-20:** delete `components/StatCard.tsx`, `hooks/useColors.ts` and `constants/colors.ts`; delete `convertEfficiency`, `fromMpg`, `fillUpCo2Kg` and `totalCo2Kg`, or route CO₂ through `totalCo2Kg`. | **XS** (1h) | — | Removes a second, conflicting design system. |
| **T-13** | **F-25:** remove the unused `@workspace/api-client-react` dependency and tsconfig reference from `apps/mobile`; either remove the empty `lib/*` workspaces or add a README stating they are unused scaffolding. | **S** (2h) | — | Stops a contributor thinking a backend exists. |
| **T-14** | **F-27:** add CI (`.github/workflows/ci.yml`) running `pnpm run verify` — typecheck plus tests — and `expo lint` on every push; add a root `README.md` covering the architecture, the domain rules and how to run the tests. | **S** (3h) | — | Preserves the repo's demonstrated habit of regression-testing every fix. |
| **T-15** | **F-28:** add a comment at each `expo-notifications` deep import stating the pin and why; add a test that asserts the imported paths exist. | **XS** (30m) | — | Makes the deliberate trade-off legible and breaks loudly if upstream restructures. |

### UX and product-completeness improvements

| ID | Task | Effort | Depends on | Benefit |
| --- | --- | --- | --- | --- |
| **T-16** | **F-14:** consume `tankSize` — show estimated range remaining from the last fill-up, and warn when a fill-up exceeds tank capacity. | **M** (1d) | T-11 | Makes an existing form field meaningful; adds a plausibility check. |
| **T-17** | **F-12 + §H:** add **merge** on import alongside replace, unioning by fill-up id. | **M** (1–2d) | T-03 | The only non-destructive path back from orphaned records, and it unblocks the CSV-import feature. |
| **T-18** | **§H:** add **CSV import** alongside the existing JSON path, reusing `utils/dataValidation.ts` and the CSV column contract `utils/csv.ts` already defines. | **M** (2d) | T-17 | Closes the largest competitive gap that does not require a backend. |
| **T-19** | **F-26:** replace the hardcoded `km` in the CO₂ equivalent line with `distLabel`; make `co2ToEquivKm` unit-aware. | **XS** (30m) | — | Removes a wrong-unit statement for imperial users. |
| **T-20** | **§G:** explain the "partial fill-up" concept *at the point of use* — a one-line helper under the checkbox — not only in the preview card. | **S** (2h) | — | First-time users do not know when a partial applies. |
| **T-21** | **§G:** add a lightweight "what happens next" line on the first full tank — "log your next fill-up and your economy appears here". | **XS** (1h) | — | Reduces the dead-feeling first week. |

### Competitive differentiation and longer-term opportunities

| ID | Task | Effort | Depends on | Benefit |
| --- | --- | --- | --- | --- |
| **T-22** | **§H:** per-station **price history** — a time series, not just an average — and a "cheapest station this month" insight. The data is already collected and `summariseStations` already computes it. | **M** (2d) | T-01 | A genuine differentiator no competitor has in this form — *your* price history per station. |
| **T-23** | **§H:** a **home-screen widget** for quick fill-up entry. | **L** (3–5d) | T-16, native build config | The only way to deliver the app's own thesis — "log in seconds" — at the pump. |
| **T-24** | **§H:** surface the fuel-grade price comparison. `summariseGrades` is **already implemented and tested but displayed nowhere** (F-23). This is a one-component feature. | **S** (4h) | T-01 | Cheap differentiator; the data path is done. |
| **T-25** | **§H:** decide the cloud-sync question explicitly. Either build it — and rewrite the privacy policy — or state the local-only, export/import model as a permanent positioning. **This is a product decision, not an engineering task.** | **Decision** | — | Avoids the roadmap drifting toward a backend by accident. |
| **T-26** | **§G:** string localisation infrastructure (`i18n`) if international reach matters. The app is already international in units and currency; the UI is English-only. | **L** (1–2w) | — | Consistency with the existing internationalisation. **Defer until after T-01…T-18.** |

### Deferred — explicitly not recommended now

- **Live fuel-price API / station map** — requires a commercial feed and a
  third-party SDK, directly contradicting the privacy positioning.
  **Recommend against.**
- **OBD-II integration** — large native surface, hardware pairing, a very
  different product. Not for this scope.
- **SQLite migration** — no demonstrated need; 5,000 records is well within
  AsyncStorage's envelope, and the app already measures and displays its
  storage usage.
- **More charts** — the Stats screen is already rich; more charts over the
  same data adds noise.
- **A rewrite** — the evidence does not support one. The domain layer is
  correct, the architecture is right, the tests exist. Every confirmed defect
  above is a small, local change to code that is already well-factored.

### Quick wins against risky refactors

**Quick wins — do first, all at or under a day:** T-01, T-04, T-06, T-10,
T-12, T-15, T-19, T-24. Eight of these are XS or S, and together they close
the majority of the *confirmed* defects.

**Highest-impact changes:** T-01 (self-contradicting prices), T-02 and T-03
(data loss), T-07 (silent economy corruption), T-18 (the largest competitive
gap that needs no backend).

**Risky refactors — sequence carefully, do not batch:** T-11 (form extraction
touches four large files; do it in one commit with no logic changes), and
T-17 / T-18 (import semantics is the highest-risk data path in the app).

---

## K. Overall assessment

### Technical quality — strong

Strict TypeScript with **zero `any`** and **zero unsafe assertions** across
23,142 lines. `expo lint` and `tsc --noEmit` both pass clean. The dependency
direction is correct and explicitly documented. The domain layer is genuinely
pure. The React Compiler is enabled with a configuration that fails loudly
rather than silently skipping violations. This is a codebase written by someone
who understands the failure modes, not one that merely type-checks.

**The deduction:** the measure of a codebase is not how many `any`s it has, but
whether its hard parts are isolated and testable. Here they are —
`utils/analytics.ts` imports no React and runs in plain Node under `tsx`. The
41 passing tests are the proof. The defects in §C are *arithmetic* defects
inside a well-structured module, and they are the cheapest kind of bug to
fix. F-01 is a two-line change in a file that already has a test suite. The
alternative codebase, where the same defect lived in a screen component,
would be a much larger problem. That the finding is cheap is itself evidence
of the architecture working.

### Business logic correctness — strong, with two real exceptions

The fuel-economy engine is correct: full and partial accounting, mixed units,
local-timezone dates, distance-weighted aggregation and the anomaly detector
are all verified by execution. The CO₂ double-conversion bug, the UTC-date bug
and the settings-wipes-vehicles bug are all already fixed and covered.

But **F-01 and F-02 mean the app can show two contradictory numbers for the
same concept, and can misstate what "between tanks" means.** A fuel-logging
app whose numbers disagree with each other loses the trust that is the entire
basis of its value. These are not cosmetic. This is the weakest dimension of
the codebase, and it is a meaningful weakness given it is otherwise the
strongest.

### Data integrity — adequate, with a known gap

Excellent foundations: derived-never-stored economy, zod validation at every
import boundary, per-key read-error reporting, per-record unit tags,
impossible-date rejection, versioned storage envelopes with a migration seam,
and a debounced serialised write queue that flushes on backgrounding.

But **F-04 (orphaned fill-ups with no recovery), F-05 (a bad optional field
deletes a vehicle) and F-13 (no referential integrity)** are real. The type
system cannot express "a fill-up must belong to a vehicle" — `vehicleId` is a
bare `z.string()` — and nothing enforces it at runtime. The app is *aware* of
the orphan state: it counts and displays it, but offers no way out, and the
recovery it names does not work.

### Security and privacy — excellent

No exploitable vulnerability found. No network calls, no credentials, no `any`,
no `console.log`, no TODOs, no broad permissions, and notifications requested
only on opt-in. The privacy policy is **verifiably true** rather than
aspirational — it was checked. CSV formula injection, the classic mobile
export vulnerability, is handled correctly and tested three ways. The static
server validates the Host header *and* escapes HTML. The API server's CORS
reflects no origin it was not configured with. The two `pnpm audit` highs are
build-time-only, in the Metro toolchain, with no patched version upstream —
not a user-facing risk.

**This is a genuine and defensible competitive advantage, and it is enforced
by architecture, not by policy text.**

### UX quality — good, with one embarrassing gap

The information hierarchy, honesty about uncertainty, accessibility labelling
and destructive-action design are all above the norm for a mobile utility. The
live economy preview is a genuinely good idea executed well.

**F-08 — destructive actions silently doing nothing on web — is a functional
defect, not a style issue**, and it was caused by solving the same problem
twice in two screens while leaving nine call sites on the third approach.
That is a maintainability finding with a UX consequence, which is why the fix
(T-05) is a shared component rather than nine patches.

### Testability and maintainability — good, with a coverage gap

The pure-domain split is exemplary and the tests are unusually good — each
names the bug it pins down. But **no test covers any of the 14 confirmed
defects**, and the coverage concentrates entirely on the domain layer. There
are no component, navigation or E2E tests, and the onboarding redirect gate is
untested. The largest files hold 39% of the code, and two screens reimplement
a form field that a third screen already has. There is no CI to keep any of
this green.

### Production readiness — not yet, but close

The blocker is not architectural. It is four things: F-01/F-02 (wrong numbers
shown as fact), F-04 (unrecoverable data loss), F-08 (broken destructive
actions in a shipped build), and the absence of CI plus a README. **None of
these requires a redesign.** The roadmap's first five tasks (T-01…T-05)
total roughly three days of work and close every release-blocking defect. The
Expo Doctor version drift (F-16) and the `app.json` schema error (F-15) are
30-minute fixes that should also land before submission.

One caveat on this audit's own verification: device testing, comma-decimal
locale testing and real-notification testing were not possible. **F-07, F-08,
F-09 and F-18 are the findings most likely to change with device testing**,
and F-18 in particular is flagged as unverified because the code reading
suggests it is safe.

### Competitive positioning — defensible, with one structural gap

Against Fuelio, Drivvo, aCar and Mileage Tracker, Fuel Logger wins on
**privacy** (verifiably better — no server, no account, no SDKs), on
**statistical honesty** (anomaly detection, confidence labelling, correct
distance-weighted aggregation — none of which was found described in a
competitor), and on **total cost of ownership** (fuel and service on one
per-mile axis).

It loses on the three things that drive retention: **cloud sync**, **fuel
price data**, and **automatic or tax-deductible distance tracking**. And it is
behind on the cheap, high-value table stakes: CSV import, widgets, and
per-station price history — the last of which is 80% built and sitting in
`summariseStations`.

**The most valuable competitive work is therefore the cheapest:** CSV import
(T-18, using infrastructure that already exists), per-station price history
(T-22, data already collected), and the fuel-grade rollup that is already
implemented and tested but displayed nowhere (T-24, roughly four hours).
Cloud sync is the one gap that requires a real decision — a backend would
reverse the app's strongest competitive advantage, so T-25 is a product
decision that should be made deliberately rather than by drift.

### Most important next steps

1. **T-01** — make the app's price statistics agree with each other.
   Smallest change, largest trust impact.
2. **T-02 + T-03** — stop losing user data. The only P0 in the report.
3. **T-04 + T-05** — fix the locale money bug and the web destructive
   actions.
4. **T-07** — detect odometer rollover and reset.
5. **T-14** — put `pnpm run verify` in CI and write the README, so the
   52-commit habit of regression-testing every fix survives.
6. **T-17 + T-18** — merge-on-import and CSV import, which closes the largest
   competitive gap without a backend and simultaneously provides the recovery
   path F-04 needs. **T-17 is done; T-18 is not, and is the first thing to
   build next.**
7. **T-25** — decide, deliberately, whether cloud sync is in or out. It is the
   only remaining decision that changes the product's shape.

> **Where this leaves the roadmap.** Steps 1–5 are done, and step 6 is half
> done: the merge is in, the CSV reader is not. Step 7 is a decision for a
> person, not a task. The full picture — including the tasks that were
> deliberately left out and why — is in the
> [Remediation status](#remediation-status) section.
