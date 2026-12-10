# Contributing

Thanks for looking. This is a small project with strong opinions about
correctness, and the fastest way to get a change in is to know them first.

## Setting up

You need Node 24 and pnpm 12. The repository pins the pnpm version in
`package.json`, so a recent pnpm or Corepack will pick the right one.

```bash
pnpm install
pnpm start      # Expo Go
```

npm and yarn are rejected by a preinstall check. New package versions must
be at least a day old before pnpm will install them (`minimumReleaseAge` in
`pnpm-workspace.yaml`); that is a supply-chain defence, please leave it on.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm start` | Dev server for Expo Go. `start:usb` and `start:tailscale` in `apps/mobile` reach a phone over USB or a tailnet. |
| `pnpm dev` | Dev server for a development build. Needed for the widgets, which Expo Go cannot run. |
| `pnpm verify` | Typecheck, then every unit test. Run this before every commit. |
| `pnpm test` | The unit tests alone. |
| `pnpm test:locales` | The unit tests under three other locales and time zones. |
| `pnpm lint` | ESLint. |
| `pnpm bundle:check` | Bundle for Android and iOS. Catches what the React Compiler and Hermes reject. |
| `pnpm e2e` | Export the web build and run the Playwright suite. Needs Google Chrome. |
| `pnpm screenshots` | Recapture the README's screenshots. |
| `pnpm legal:docs` | Regenerate `docs/PRIVACY.md` and `docs/TERMS.md`. |
| `pnpm mock-data` | Write a large demo backup you can import. |

[docs/TESTING.md](docs/TESTING.md) explains what each gate is for.

## What a good change looks like

**A fix comes with the test that would have caught it.** Name the test
after the failure, not the function: *"a partial fill is not ranked against
the average"*, not *"test computeStats"*. Look at any file in
`apps/mobile/tests/` for the style.

**Logic lives in `utils/`, not in a screen.** If a screen needs to decide
something — which caption to show, whether a reading is trustworthy — that
decision is a pure function in `utils/` with a test, and the screen calls
it. The domain layer imports no React, no storage and no context; please
keep it that way. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the
reasoning.

**A change to how a figure is calculated says which rule it changes.**
[docs/DOMAIN-RULES.md](docs/DOMAIN-RULES.md) lists the rules. If your change
alters one or adds one, update that file in the same pull request.

## Things that will bite you

- **The React Compiler is strict.** It is enabled, and anything it cannot
  compile fails the bundle. An optional chain nested inside another `??` is
  one such shape. If `pnpm verify` passes and `pnpm bundle:check` fails,
  rewrite the expression as plain statements.
- **Hermes will not compile a conditional inside a `try` block.**
- **Never `String(number)` into an input, and never `parseFloat` out of
  one.** Use `formatNumber` and `parseLocalizedNumber` from
  `utils/localeNumber.ts`, or a comma-decimal locale will read `47.312` as
  `47312`.
- **Dates are calendar dates.** Use `parseIsoDate` and `todayIso` from
  `utils/analytics.ts`. `new Date("2026-01-01")` is midnight UTC, which is
  the previous day in half the world.
- **`docs/PRIVACY.md` and `docs/TERMS.md` are generated.** Edit
  `apps/mobile/legal/content.ts` and run `pnpm legal:docs`.
- **`ios/` and `android/` are generated** by `expo prebuild` and ignored by
  git. Native configuration goes in `app.json` or `apps/mobile/plugins/`.
- **Anything that adds a network request changes what the app is.** The
  privacy policy says there are none. A change that adds one needs that
  conversation first.

## Commits and pull requests

Commit messages follow the pattern already in the history: a type, an
optional scope, and a summary of what is different for the user or the
reader.

```
fix(mobile): a priceless fill-up no longer drags the average price to zero
test: guards that check the line that matters
docs: the release guide
```

Before opening a pull request, run `pnpm verify`, `pnpm test:locales`,
`pnpm lint` and `pnpm bundle:check`. CI runs the same four. If the change
touches a screen, run `pnpm e2e` too, and say in the pull request what you
tested on a device, or that you did not.

## Reporting a bug

Open an issue with what you did, what you expected and what happened. For
a wrong number, the fill-ups that produce it are worth more than a
description: export a backup, cut it down to the few records involved, and
remove anything you would rather not share.

For a security problem, see [SECURITY.md](SECURITY.md).
