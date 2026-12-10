# Architecture

Fuel Logger is one Expo app in a small pnpm workspace. It has no backend:
there is nothing to deploy, nothing to migrate and no API to keep in sync.

```
apps/mobile/     The app
scripts/         The mock-data generator, and the tsx binary the tests run with
docs/            Documentation, and the screenshots the README shows
.github/         CI, the app build workflow, issue and pull request templates
```

## The shape of the app

```
┌──────────────────────────────────────────────────────────────┐
│  app/            screens (expo-router)                       │
│  components/     cards, charts, dialogs, form primitives     │
├──────────────────────────────────────────────────────────────┤
│  context/        FuelContext · SettingsContext               │
│  hooks/          reminders · money · widget sync             │
├──────────────────────────────────────────────────────────────┤
│  utils/          the domain layer: pure functions            │
│  types/          the data model                              │
├──────────────────────────────────────────────────────────────┤
│  utils/storage   the one module that touches the disk        │
└──────────────────────────────────────────────────────────────┘
```

Dependencies point downward only. Screens read from the contexts, the
contexts call the domain layer, and nothing in the domain layer knows that
React, storage or a screen exists.

### The one rule that matters

**`utils/analytics.ts` imports no React, no storage and no context.** It is
pure functions over plain data. That is what lets the test suite run in
plain Node with no simulator, and it is why the fuel-economy mathematics
can be trusted: every figure on every screen can be reproduced from an
array of records in a test.

The arrow once pointed the other way (`utils/co2.ts` imported from
`context/FuelContext`), and the correction is recorded in the comment at the
top of `types/index.ts`.

## Data

### What is stored

Two values, each under its own key, each wrapped in a versioned envelope:

| Key | Holds |
| --- | --- |
| `@fuel_logger/fillups/v2` | Every fill-up, for every vehicle |
| `@fuel_logger/settings/v2` | Vehicles, service reminders and records, trips, units, currency, budget, appearance |

The shapes are in `types/index.ts`. A fill-up stores what was typed (the
odometer reading, the volume, the price) and the unit system it was typed
in. It does not store fuel economy, distance or anything else that can be
derived.

### How it is stored

`utils/storage.ts` is the only module that reads or writes. It sits on
AsyncStorage, which is the device's key-value store on native and
`localStorage` on the web.

- **Writes are debounced and serialised.** Repeated writes to a key within
  400 ms collapse into one, and writes never overlap, so the last edit is
  the one that survives.
- **A removed key cannot be resurrected.** Removing a key bumps its write
  generation, so a write queued before the removal is dropped.
- **Failures are visible.** A failed write, a failed read and a read that
  had to drop records are three different states, and each is shown to the
  user differently, because the consequences differ: stale, not yours, and
  about to become permanent.

### How it is validated

Everything that enters the app — from disk, from a backup, from a CSV — goes
through `utils/dataValidation.ts`. A record that fails validation is
dropped *and reported*: the user is told what was dropped and why, because
the next write makes the loss permanent.

### How figures are derived

```
FillUp[]  ──►  deriveChain()  ──►  DerivedFillUp[]  ──►  computeStats()
                                          │                 summariseStations()
                                          │                 computeForecast()
                                          ▼                 buildWidgetSummary()
                              distance, consumed fuel,
                              economy, price per unit,
                              anomaly and reset flags
```

`deriveChain` walks a vehicle's fill-ups in order and works out, for each
one, what the stored numbers mean: the distance since the last full tank,
the fuel that distance consumed, and whether the reading can be trusted.
Every statistic in the app is computed from that chain, which is how the
dashboard, the statistics screen, the forecast and the widget agree with
one another. [DOMAIN-RULES.md](DOMAIN-RULES.md) lists the rules it follows.

## Screens and navigation

Routing is file-based (expo-router):

| Route | Screen |
| --- | --- |
| `app/(tabs)/index.tsx` | Dashboard |
| `app/(tabs)/history.tsx` | Fill-up history: search, sort, filter, CSV export |
| `app/(tabs)/stats.tsx` | Statistics over a chosen range |
| `app/(tabs)/trips.tsx` | Trips |
| `app/(tabs)/settings.tsx` | Vehicles, units, reminders, budget, import and export |
| `app/log.tsx` | The fill-up form (modal) |
| `app/vehicle.tsx` | Add or edit a vehicle (modal) |
| `app/maintenance.tsx` | Service reminders and history (modal) |
| `app/trip.tsx` | Add or edit a trip (modal) |
| `app/onboarding.tsx` | First launch |
| `app/legal/[doc].tsx` | Privacy policy and terms, shown offline |

The four form screens share one set of primitives in `components/form.tsx`.
A test fails if a screen declares its own copy.

Colours, spacing and type come from `theme/index.ts`. The appearance
preference (light, dark or follow the system) is held by the app and read
through `useTheme`, because the web has no API for overriding the system
scheme.

## Reminders

Fill-up reminders are local notifications, scheduled on the device from the
forecast. `utils/reminderSchedule.ts` decides when and with what text;
`hooks/useReminders.ts` asks for permission and schedules. Permission is
re-read whenever the app returns to the foreground, so a change made in the
system settings is picked up. No push service is involved.

## Widgets

Both platforms draw the same summary, built by one pure function,
`utils/widgetSummary.ts`, from the same derived chain the dashboard reads.

| | Android | iOS |
| --- | --- | --- |
| Library | `react-native-android-widget` | `expo-widgets` (WidgetKit, SwiftUI) |
| Code | `widgets/android/` | `widgets/ios/` |
| Refreshed | When data changes, when the app is foregrounded, and by a background task every four hours | When data changes and when the app is foregrounded |

The Android task handler is registered in `index.ts`, before the router
loads, so the launcher can ask for an update while the app is closed.
Widgets exist only in a native build; Expo Go has neither module.

## Import and export

- **JSON backup** — everything, exactly. `buildBackup` and `parseBackup`
  in `utils/dataValidation.ts`.
- **CSV export** — a vehicle's fill-ups with the derived figures, for a
  spreadsheet. `utils/csv.ts`.
- **CSV import** — `utils/csvImport.ts`, a pure reader that detects the
  delimiter, the decimal separator, the date order and the units, and shows
  how it read the file before anything is written.

The file's content, not its name or the type a file provider claims,
decides which reader gets it (`utils/importSource.ts`).
[DATA-FORMATS.md](DATA-FORMATS.md) documents all three.

## Constraints worth knowing

- **The React Compiler is on, and it fails the build on anything it cannot
  compile.** Some code that typechecks, lints and tests clean is rejected:
  an optional chain nested inside another `??`, for example. Only bundling
  finds it, which is why `pnpm bundle:check` is a CI gate.
- **Hermes will not compile a conditional inside a `try` block.** Resolve
  the condition first, in plain statements.
- **Every number reaches an input through `utils/localeNumber.ts`.**
  `String(47.312)` always prints a period, and a comma-decimal locale reads
  that period back as a thousands separator.
- **`expo-notifications` and `expo-router` are imported by deep path in a
  few places.** That is deliberate: the notifications barrel registers a
  push-token listener as an import side effect, which the app never needs.
  `tests/imports.test.ts` asserts the paths still exist.
- **The native projects are generated.** `ios/` and `android/` are produced
  by `expo prebuild` and are not in the repository; native configuration
  lives in `app.json` and `plugins/`.
- **Some transitive dependencies are pinned** in `pnpm-workspace.yaml` to
  patched releases. A pin outside a parent's declared range installs
  cleanly and fails at the first call, so each says why it is safe and
  `tests/toolchain.test.ts` exercises the parents the way they call it.
