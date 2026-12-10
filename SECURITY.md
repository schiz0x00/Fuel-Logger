# Security

## What there is to attack

Fuel Logger has no server, no account and no network code. Everything it
knows is stored on the device it runs on. That leaves a small surface:

- **Files the app reads.** The JSON and CSV importers parse files a user
  picks, which could have come from anywhere.
- **Files the app writes.** The CSV export guards cells that a spreadsheet
  would otherwise run as formulas.
- **The widget and deep links.** `fuellogger://` links open screens in the
  app.
- **The build.** The dependencies and the workflows in this repository.

## Reporting a problem

Please report it privately through GitHub: the **Security** tab of this
repository → **Report a vulnerability**. That opens a private advisory
only the maintainers can see.

Please do not open a public issue for something that could put someone's
data at risk. Include what you found, how to reproduce it, and the version
or commit you tested. You can expect an acknowledgement within a week.

## Supported versions

The latest release, and `main`.

## Dependencies

Transitive dependencies with a published advisory are pinned to a patched
release in `pnpm-workspace.yaml`, each with the reason the pin is safe. A
few advisories remain open because the fix is a major version the
dependent package does not ask for. They are listed, with what each one
exposes, under "Known advisories" in
[docs/SUBMISSION.md](docs/SUBMISSION.md).

New package versions are not installed until they are a day old
(`minimumReleaseAge`), which keeps a hijacked release out of the lockfile
in the window before it is noticed and pulled.
