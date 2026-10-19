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
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/regressions.test.ts
../../scripts/node_modules/.bin/tsx --tsconfig tsconfig.json tests/imports.test.ts
```

They run in **plain Node** — no simulator, no device, no React Native
runtime. That is possible because the domain layer is pure.

| File | What it covers |
| --- | --- |
| `tests/analytics.test.ts` | The fuel-economy mathematics: tank-to-tank accounting, unit conversion, calendar dates, CSV export, settings import. |
| `tests/regressions.test.ts` | The defects the 2026 audit found, one test per defect, each naming the failure it pins down. |
| `tests/imports.test.ts` | The deep imports the app depends on still exist in the installed packages. |

## Architecture

```
artifacts/mobile/
  app/          Screens, one directory per tab, expo-router file routing
  components/   Shared UI: the design system, cards, charts, dialogs
  context/      SettingsContext and FuelContext — the only stateful layer
  utils/        The domain layer. Pure functions over plain data.
  hooks/        Cross-cutting behaviour: reminders, money formatting
  theme/        The design tokens and the light/dark palettes
  types/        The domain model
  tests/        The test suite
  docs/         PRIVACY, TERMS, SUBMISSION, and the codebase audit
```

### The one rule that matters

**`utils/analytics.ts` imports no React, no storage and no context.** It is
pure functions over plain data. That is what lets 60 tests run in plain Node
with no simulator, and it is why the fuel-economy mathematics can be trusted.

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

The findings that were defects have been fixed. The roadmap items that were
new features are deliberately not all built — see the roadmap's own
"Deferred" section for what was left out and why.

### What was deliberately not built

Five roadmap items were left out, plus one UX gap that was never on the
roadmap, and the reason is not the same for all of them, so the audit
records it separately for each:

- **A product position, decided on purpose:** a home-screen widget (T-23),
  cloud sync (T-25), and string localisation (T-26). Cloud sync in
  particular reverses the app's strongest competitive claim and needs the
  privacy policy rewritten, so it should be decided by a person rather
  than arrived at by drift.
- **A scope decision worth confirming:** **CSV import (T-18)** — the app
  exports a 21-column CSV and can only import its own JSON, so there is no
  way in for a user migrating from another app. The validation and column
  contracts already exist; only the reader is missing. **This is the first
  thing to build next.** Also the **form extraction (T-11)**, which is half
  done: `Field` is still implemented four times.
- **A file picker for import.** Paste-only today, and the import sheet says
  so. `expo-file-system` is already a dependency.

None of these are correctness defects. They are the cost of having fixed
the defects first.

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
