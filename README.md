<div align="center">

<img src="apps/mobile/assets/images/icon.png" alt="" width="96" height="96">

# Fuel Logger

**Know what your car really costs.**
A fuel, cost and service tracker for Android, iOS and the web that keeps
every record on your own device.

[![CI](https://github.com/schiz0x00/Fuel-Logger/actions/workflows/ci.yml/badge.svg)](https://github.com/schiz0x00/Fuel-Logger/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-ea6a08.svg)](LICENSE)
![Expo SDK 57](https://img.shields.io/badge/Expo_SDK-57-1b1f23.svg?logo=expo&logoColor=white)
![React Native 0.86](https://img.shields.io/badge/React_Native-0.86-1b1f23.svg?logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-1b1f23.svg?logo=typescript&logoColor=3178c6)
![No network requests](https://img.shields.io/badge/network_requests-none-2e7d32.svg)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
  <img src="docs/screenshots/hero-light.png" alt="Three screens of Fuel Logger: the fill-up history, the dashboard with the latest fuel economy, and the statistics for the last year." width="880">
</picture>

</div>

## What it does

Log a fill-up in a few seconds. Fuel Logger works out the rest: your real
fuel economy measured tank to tank, what each kilometre or mile costs, which
station is quietly charging you more, and when the next fill-up and the next
service are due.

- **Fuel economy you can trust.** Economy is measured between two full
  tanks. A partial fill is charged to the next full tank instead of
  producing a nonsense figure, an odometer that goes backwards is treated as
  a reset, and a reading that contradicts your history is flagged instead of
  dragging your average.
- **The whole cost of the car.** Fuel spend, cost per distance, a monthly
  budget, and service costs alongside fuel: one figure for what the car
  costs to run.
- **Every vehicle you own.** Separate histories, tank sizes and fuel types
  per vehicle; switch between them from the dashboard.
- **Service reminders.** Due by distance, by months, or whichever comes
  first, with a service history and what each job cost.
- **Trips.** Group fill-ups into a trip and add tolls and parking to see
  what the journey cost.
- **Statistics that answer questions.** *Is my fuel economy getting worse?
  What do I pay per unit? Which station is cheapest? What does the car
  really cost me?* Over 30 days, 3 months, 6 months, a year or all time.
- **A forecast.** When the next fill-up is likely and roughly what it will
  cost, from your own measured history.
- **Home-screen widgets** for Android and iOS showing the latest economy
  and the next fill-up.
- **Your units and your money.** Metric or imperial, 22 currencies, and
  number entry that follows your locale's decimal separator.
- **Your data stays yours.** Export everything as a JSON backup or a CSV,
  and import either back, including CSV files from other fuel apps.

## Screens

<table>
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/log-dark.png">
        <img src="docs/screenshots/log-light.png" alt="The fill-up form with the economy this fill-up will record." width="200">
      </picture>
      <br><sub><b>Log a fill-up</b><br>The result before you save</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/stats-prices-dark.png">
        <img src="docs/screenshots/stats-prices-light.png" alt="Charts of fuel price and cost per kilometre over a year." width="200">
      </picture>
      <br><sub><b>Prices and running cost</b><br>Against your lifetime average</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/stats-cost-dark.png">
        <img src="docs/screenshots/stats-cost-light.png" alt="A comparison of stations by price and the total cost per kilometre including servicing." width="200">
      </picture>
      <br><sub><b>Stations and true cost</b><br>Fuel plus servicing</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/trips-dark.png">
        <img src="docs/screenshots/trips-light.png" alt="Two trips with their distance, fuel and other costs." width="200">
      </picture>
      <br><sub><b>Trips</b><br>Fuel plus tolls and parking</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/service-dark.png">
        <img src="docs/screenshots/service-light.png" alt="Upcoming services with the distance remaining, and the service history." width="200">
      </picture>
      <br><sub><b>Service</b><br>Due by distance or date</sub>
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-dark.png">
        <img src="docs/screenshots/history-light.png" alt="The fill-up history grouped by month, with search, sort and filters." width="200">
      </picture>
      <br><sub><b>History</b><br>Search, filter, export</sub>
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-dark.png">
        <img src="docs/screenshots/settings-light.png" alt="Settings: vehicles, units and currency." width="200">
      </picture>
      <br><sub><b>Settings</b><br>Vehicles, units, currency</sub>
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/onboarding-dark.png">
        <img src="docs/screenshots/onboarding-light.png" alt="The first screen a new user sees." width="200">
      </picture>
      <br><sub><b>First launch</b><br>No account to create</sub>
    </td>
  </tr>
</table>

<sub>The images follow your GitHub theme. They are captured from the web
build with generated demo data by <code>pnpm screenshots</code>; nothing in
them is anyone's real history.</sub>

## Private by construction

There is no account, no server, no analytics, no advertising and no
third-party tracking SDK. That is a property of the code, not only a promise
in a policy: **the app contains no network request at all.** Everything is
stored on the device through one module, [`utils/storage.ts`][storage].

Two things can still carry your data off the device, and both are yours to
control: an export you choose to share, and your phone's own device backup.
The [privacy policy](docs/PRIVACY.md) says exactly that, in plain language.

## Get the app

| | |
| --- | --- |
| **Android** | The [Build apps][build] workflow produces an installable `.apk`. Tagged versions attach it to a [release][releases]. |
| **iOS** | The same workflow produces an **unsigned** `.ipa`, which has to be signed with your own Apple ID before an iPhone will install it. For TestFlight and the App Store, use EAS Build. |
| **Web** | `pnpm --filter @workspace/mobile exec expo export -p web` writes a static site to `apps/mobile/dist`. |

[docs/RELEASING.md](docs/RELEASING.md) covers each of these, including how
to sign the Android build with your own key.

## Run it from source

You need Node 24 and [pnpm](https://pnpm.io) 12.

```bash
pnpm install
pnpm start        # Expo Go: scan the QR code with your phone
pnpm dev          # a development build (needed for the widgets)
pnpm verify       # typecheck and every unit test
```

The widgets need a native build, which Expo Go does not provide.
[CONTRIBUTING.md](CONTRIBUTING.md) has the full set of commands.

## How it is built

```
apps/mobile/
  app/          Screens, with expo-router file routing
  components/   Shared UI: cards, charts, dialogs, form primitives
  context/      FuelContext and SettingsContext, the only stateful layer
  utils/        The domain layer: pure functions over plain data
  hooks/        Reminders, money formatting, widget sync
  widgets/      Home-screen widgets for Android and iOS
  theme/        Design tokens and the light and dark palettes
  tests/        Unit tests, run in plain Node
  e2e/          Playwright tests against the web build
docs/           Everything written down
scripts/        The mock-data generator
```

One rule shapes everything else: **the domain layer imports no React, no
storage and no context.** Fuel economy, forecasting, CSV parsing and backup
validation are pure functions over plain data, which is why more than five
hundred tests run in plain Node in a few seconds, with no simulator and no
device.

A few of the rules those functions implement:

- Numbers are stored exactly as you typed them, tagged with the unit they
  were typed in. Conversion happens when a value is displayed.
- Fuel economy is never stored. It is derived from the gap between two
  fill-ups, so editing or deleting a record cannot leave a stale figure
  behind.
- A date is a calendar date, not an instant. A fill-up on 1 January stays
  on 1 January in every time zone.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the design, and
[docs/DOMAIN-RULES.md](docs/DOMAIN-RULES.md) lists every rule with the
reason for it.

## Quality gates

| Gate | Command | What it catches |
| --- | --- | --- |
| Types and unit tests | `pnpm verify` | The domain rules, with a test for each defect ever found |
| Locales and time zones | `pnpm test:locales` | Comma decimals, non-Latin digits, calendar dates across zones |
| Lint | `pnpm lint` | ESLint with the Expo rule set |
| Native bundle | `pnpm bundle:check` | Code the React Compiler or Hermes rejects that TypeScript accepts |
| End to end | `pnpm e2e` | Layout and behaviour in a phone-sized browser |
| Config | `pnpm --filter @workspace/mobile exec expo-doctor` | Expo config and SDK version drift |

All but the end-to-end suite run in [CI][ci] on every push.
[docs/TESTING.md](docs/TESTING.md) describes each one.

## Documentation

| | |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | How the app is put together and why |
| [Domain rules](docs/DOMAIN-RULES.md) | Every rule the calculations follow |
| [Data formats](docs/DATA-FORMATS.md) | The JSON backup and the CSV export and import |
| [Testing](docs/TESTING.md) | The gates, and what each test file covers |
| [Releasing](docs/RELEASING.md) | Building the `.apk` and `.ipa`, signing, screenshots |
| [Store submission](docs/SUBMISSION.md) | The checklist for the App Store and Google Play |
| [Audit](docs/AUDIT.md) | A full audit of the codebase and how each finding was resolved |
| [Privacy policy](docs/PRIVACY.md) · [Terms](docs/TERMS.md) | The same text the app shows |
| [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) | |

## Status

Version 1.0.0 is feature-complete and has not been released to a store.
What has and has not been verified, stated plainly:

- **Verified:** the unit suite, the locale runs, lint, the Android and iOS
  JavaScript bundles, and the end-to-end suite against the web build. The
  build workflow produces a release `.apk` and an unsigned `.ipa` that
  contains the app and its widget extension.
- **Not yet verified:** the app has not been run on a physical phone or a
  simulator, on either platform. Compiling is not running: the widgets,
  notifications and native sheets in particular are untested on a device.

Two things are deliberately not built: **cloud sync**, because a server
would undo the one promise the app is built around, and **translations**.
The app handles units, currencies and number formats internationally, but
its text is English only.

## License

[MIT](LICENSE).

[storage]: apps/mobile/utils/storage.ts
[build]: https://github.com/schiz0x00/Fuel-Logger/actions/workflows/build.yml
[ci]: https://github.com/schiz0x00/Fuel-Logger/actions/workflows/ci.yml
[releases]: https://github.com/schiz0x00/Fuel-Logger/releases
