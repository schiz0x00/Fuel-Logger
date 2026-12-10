# Data formats

Fuel Logger keeps your records on your device and gives you two ways to
take them out: a JSON backup that holds everything exactly, and a CSV of
fill-ups for a spreadsheet. It reads both back, and it reads CSV files
written by other apps.

## JSON backup

**Settings → Data → Export Full Backup.** This is the exact path: what you
export is what you get back.

```json
{
  "version": 2,
  "exportedAt": "2026-12-10T09:30:00.000Z",
  "fillUps": [
    {
      "id": "…",
      "vehicleId": "…",
      "unitSystem": "metric",
      "date": "2026-12-06",
      "odometer": 62139,
      "volume": 39.83,
      "pricePerUnit": 1.632,
      "totalCost": 65.0,
      "notes": "",
      "station": "Nordring",
      "isPartial": false,
      "fuelGrade": "regular",
      "tripId": "…"
    }
  ],
  "settings": {
    "unitSystem": "metric",
    "currency": "EUR",
    "vehicles": [],
    "activeVehicleId": "…",
    "maintenanceReminders": [],
    "maintenanceRecords": [],
    "trips": [],
    "monthlyBudget": 160,
    "remindersEnabled": false,
    "reminderDaysBefore": 2,
    "colorScheme": "system"
  }
}
```

The full shapes are in [`apps/mobile/types/index.ts`][types]. Three things
are worth knowing if you write or edit one by hand:

- **Numbers are as typed, in the unit named by `unitSystem`.** A fill-up
  with `"unitSystem": "imperial"` has its odometer in miles, its volume in
  US gallons and its price per gallon. Nothing is normalised.
- **`date` is a calendar date**, `YYYY-MM-DD`, with no time and no zone.
- **Fuel economy is not in the file.** It is derived from consecutive
  fill-ups every time it is shown.

### Restoring

**Settings → Data → Import Data.** The file is checked before anything is
written, and the app shows what it found: how many fill-ups and vehicles,
and every record it would reject, with the reason. You then choose to
replace what is on the device or merge into it.

A record that fails validation is dropped and reported, never silently
skipped. A fill-up whose vehicle is not in the backup is reported the same
way, unless that vehicle is already on the device and you are merging.
Only `fillUps` is required; a backup with no `settings` block restores the
fill-ups alone.

## CSV export

**History → CSV.** One row per fill-up for the current vehicle, in the
units and currency you have selected, with the derived figures included:

| Column | |
| --- | --- |
| `Date` | `YYYY-MM-DD` |
| `Odometer`, `Distance Unit` | |
| `Distance Since Full Tank` | Empty for a partial fill |
| `Volume`, `Volume Unit` | |
| `Price Per Unit` | What was actually paid per unit, from the total |
| `Listed Price Per Unit` | The price the pump showed, which differs when you typed the receipt total |
| `Price Unit`, `Currency` | |
| `Total Cost` | |
| `Efficiency`, `Efficiency Unit` | Empty where it cannot be measured |
| `Full Tank` | `yes` or `partial` |
| `Flagged` | `check reading` for a reading that contradicts the history, `odometer reset` for a reset, otherwise empty |
| `Station`, `Fuel Grade`, `Trip`, `Notes` | |
| `Vehicle ID` | |

Cells that begin with `=`, `+`, `-` or `@` are guarded so a spreadsheet
does not run them as formulas, and the guard is removed again on import.

The CSV is rounded to the precision it prints. For an exact copy of your
data, use the JSON backup.

## CSV import

**Settings → Data → Import Data** also accepts a CSV: the app's own export,
or a file from another fuel app. The reader works out how the file is
written instead of asking you:

- **Delimiter** — comma, semicolon or tab.
- **Decimal separator** — decided once for the whole file, from evidence
  across every numeric cell, so a European file's dot-grouped odometers and
  comma-decimal volumes are not read by two different conventions.
- **Dates** — read as calendar dates. When a file's dates could be day-first
  or month-first, the units the file states decide.
- **Units** — detected from the headers and converted.
- **Sectioned files** — files that carry several tables one after another,
  as some apps export.

Before anything is written, the import sheet shows how the file was read:
which column was mapped to what, the units and date order detected, and
every rejected row with the line it starts on in your file.

Imported rows get deterministic ids, so importing the same file twice
skips the duplicates instead of doubling your history.

### Limits

- The reader is tested against the app's own export and against synthetic
  files modelled on other apps' formats. It has **not** been verified
  against real exports from Fuelio, Drivvo or aCar. If a file of yours is
  read wrongly, an issue with a few anonymised rows is the most useful bug
  report this project can receive.
- It reads UTF-8 text only.

## Mock data

`pnpm mock-data` writes `fuel-tracker-backup.json` at the repository root:
several vehicles and years of fill-ups, as a backup you can import to try
the app with a full history. The file is ignored by git.

[types]: ../apps/mobile/types/index.ts
