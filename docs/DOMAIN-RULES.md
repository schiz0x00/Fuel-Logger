# Domain rules

These are the rules the calculations follow. Each one exists because the
obvious alternative produced a wrong number at some point, and each is
pinned by a test in `apps/mobile/tests/`.

They are implemented in `apps/mobile/utils/`, mostly in `analytics.ts`,
which imports no React, no storage and no context. See
[ARCHITECTURE.md](ARCHITECTURE.md) for why that matters.

## The rules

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
    The fuel level is today's, not the last reading's: the level at the
    last odometer reading, less the fuel for the distance the history's
    daily pace says has been driven in the whole calendar days since. A
    history left unlogged until that projection runs past empty has no
    fuel level either.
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

## Two rules about numbers in fields

- **Every number reaches a numeric input through `utils/localeNumber.ts`.**
  `String(value)` always emits a period, and `parseLocalizedNumber` reads
  that period as a group separator in every comma-decimal locale — so a seed
  of `47.312` comes back as `47312`. Seed with `formatNumber`, parse with
  `parseLocalizedNumber`.
- **Every number in a message goes through `formatNumber` or the
  `Intl` formatters**, for the same reason.
