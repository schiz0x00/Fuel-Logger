# Changelog

Notable changes to Fuel Logger. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [1.0.0] — 2026-12-10

The first complete version.

### The app

- Fill-up logging with a live preview of the economy the fill-up will
  record, full and partial fills, stations, fuel grades and notes.
- Fuel economy measured tank to tank, with odometer resets recognised and
  suspicious readings flagged instead of averaged in.
- Several vehicles, each with its own history, tank size and fuel type.
- Statistics over 30 days, 3 months, 6 months, a year or all time: economy,
  price and running-cost charts, station and grade comparisons, the cost of
  the car including servicing, and a CO₂ estimate.
- A forecast of the next fill-up and its cost.
- Service reminders by distance, by months or both, with a service history.
- Trips, with fuel and other costs.
- A monthly fuel budget.
- Fill-up reminders as local notifications.
- Home-screen widgets for Android and iOS.
- Metric and imperial units, 22 currencies, locale-aware number entry.
- Light and dark appearance, following the system or chosen in the app.
- JSON backup and restore, CSV export, and CSV import including files in
  other fuel apps' formats.
- Privacy policy and terms shown in the app, offline.

### The project

- A pure domain layer with more than five hundred unit tests in plain Node,
  also run under German, Persian and French locales in three time zones.
- End-to-end tests against the web build in two phone sizes.
- CI: typecheck, tests, locale runs, lint, `expo-doctor`, a legal-documents
  check and a native bundle check.
- A workflow that builds an Android `.apk` and an unsigned iOS `.ipa`, and
  attaches them to a release when a version is tagged.
- Three full audits of the codebase, recorded with every finding and its
  resolution in [docs/AUDIT.md](docs/AUDIT.md).

### Known limits

- Built for Android and iOS by the build workflow, but not yet run on a
  physical device or a simulator on either.
- The fuel level on the forecast card is an estimate for today, projected
  from the last reading at the history's daily pace.
- The CSV reader has not been verified against real exports from other
  apps.
- English only.

[Unreleased]: https://github.com/schiz0x00/Fuel-Logger/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/schiz0x00/Fuel-Logger/releases/tag/v1.0.0
