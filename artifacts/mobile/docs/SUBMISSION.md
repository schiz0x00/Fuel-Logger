# App Store & Play Store submission checklist

Everything that has to be true before Fuel Logger is accepted first time. Items
marked **ACTION** need a human: they need an Apple/Google account, a real
domain, or a decision only you can make.

---

## 1. Identity — ACTION

| Item | Status |
| --- | --- |
| Bundle identifier / package name set | `app.fuellogger.mobile` in `app.json` — **ACTION: change if you have your own reverse-DNS domain** |
| App name is unique and not taken | "Fuel Logger" — **ACTION: search both stores before submitting** |
| Category | Utilities (iOS), Utilities (Play) |
| Version / build number | `1.0.0` (1) in `app.json`; EAS auto-increments from here |
| Support URL | **ACTION: publish a public page and put its URL in the store listing** |
| Marketing URL | optional; **ACTION** if you want one |
| Copyright line | **ACTION: add your legal entity, e.g. `© 2026 <Your Name>`** |
| Seller name | **ACTION: set in App Store Connect / Play Console** |

## 2. Privacy — done in the app, ACTION for the store forms

| Item | Status |
| --- | --- |
| Privacy policy exists | `docs/PRIVACY.md`, generated from `legal/content.ts` |
| Privacy policy is reachable in-app | Settings → About → Privacy Policy, offline, `/legal/privacy` |
| Privacy policy at a public URL | **ACTION: publish `docs/PRIVACY.md` at a public URL.** Both stores reject a listing whose privacy URL 404s. The in-app copy does not satisfy this. |
| Privacy URL filled in on both stores | **ACTION** |
| Terms of service | `docs/TERMS.md`; in-app at `/legal/terms` |
| Data collection declaration | **No data collected.** Declared as such on both store forms. |
| Account sign-up required? | No account exists, so the App Store's "account deletion" requirement does not apply. |
| ATT prompt | Not required — the app does no tracking and uses no third-party SDKs. |
| Data safety form (Play) | No data collected, no data shared, no encryption in transit (there is no transit), not a kids app. |

### Why the data collection claim is clean
The app has no server, no analytics SDK, no crash reporter, no advertising SDK
and no account system. `@expo/vector-icons`, `react-native-svg`, and the
Expo-provided modules are all first-party to Expo or MIT-licensed and contain
no telemetry. The one thing to verify before submitting is that any module you
add later does not introduce a tracker.

## 3. Permissions — done

| Permission | Status |
| --- | --- |
| iOS notification usage string | Set, and it explains why: "Fuel Logger reminds you when a fill-up is due, based on your own refuelling history." |
| iOS `ITSAppUsesNonExemptEncryption` | `false`. The app uses only standard OS crypto via HTTPS-free local storage, so it qualifies for the simplified export-compliance answer. |
| iOS `UIBackgroundModes` | Empty. The app does no background work. |
| Android permissions | `[]` in `app.json`. `expo-notifications` contributes only what it needs via its config plugin. |
| `SCHEDULE_EXACT_ALARM` | **Removed.** It was declared manually and the app schedules inexact date triggers, so it would have triggered a Play Console restricted-permission review with no benefit. |
| Location | **Not requested, not declared.** `expo-location` has been removed from the app. |
| Camera / photos / contacts / microphone | Not requested, not declared. |
| Storage / files for import | **Not requested, not declared.** Import reads only the one file you choose in the system file picker (a file input on web) — `expo-file-system`'s `File.pickFileAsync` on native, allowing any type so a provider's MIME type cannot grey out a valid export — or text you paste. No broad file access is asked for, and nothing is uploaded; the file is read on the device and shown for review before anything is written. |
| Declared-but-unused native modules | **Removed:** `expo-location`, `expo-image-picker`, `expo-image`, `expo-linear-gradient`, `expo-web-browser`, `expo-system-ui`. Each was dead weight in the binary and in the permission surface. |

## 4. Build — done

| Item | Status |
| --- | --- |
| `eas.json` | Present: `development` (dev client), `preview` (internal, APK for Android), `production` (AAB + IPA, auto-incrementing). |
| Release builds | `eas build --platform all --profile production` |
| Submit | `eas submit --platform all --profile production` |
| `appVersionSource` | `remote`, so CI and local builds agree. |
| Hermes bytecode | Enabled by default; the production export was verified to produce a `.hbc`. |

## 5. Review guidelines — the things that actually cause rejections

- **Sign-in requirement**: none. Do not add an account screen.
- **Demo account**: not applicable; the app works with no sign-in. Have a
  reviewer-ready device with a few months of data loaded, or note in the notes
  that the app is fully usable from empty. **ACTION: seed reviewer notes** with
  the exact taps to reach each screen.
- **Broken/placeholder content**: no placeholder text, no "Lorem ipsum", no
  dead "Coming soon" rows. Every row in Settings does something.
- **Crash-free**: verify on a real device before submitting. **ACTION**
- **Guided tour**: not required; there is no login wall to get past.
- **Subscription**: none, so there is no restore-purchase requirement.
- **Screenshots**: iOS needs 6.9" (1320×2868) or 5.5"; Play needs at least
  two 16:9 or 9:16 phone screenshots. **ACTION: capture.** Real device
  screenshots of the Dashboard, History, Stats and Settings in light and dark.
- **Kids category**: not applicable.

## 6. Known items to verify on a device before submitting

These are not guessable from the source and should be checked on hardware:

1. **The Liquid Glass tab bar** only renders on iOS 26+. Every other iOS
   version and all of Android take the JS-tabs branch. Test both branches.
2. **Notification delivery.** Expo Go cannot verify scheduled notifications on
   Android for SDK 55+. Use a development build.
3. **Backup export/share** on both platforms — this path was silently broken
   until recently and the fix is only verifiable on a device.
4. **Dynamic Type** at the largest accessibility size, especially the History
   rows and the Stats charts.
5. **Import** with a deliberately corrupt backup, to confirm the rejection
   report is shown rather than a silent partial write. The same applies to a
   CSV: the review step should show how the file was read (columns mapped,
   units and date order detected, rows rejected or skipped as duplicates)
   and nothing should be written until you confirm.
6. **First run** on a clean install: onboarding → add vehicle → log a fill-up.
7. **A failed read.** If stored data cannot be read, the app must not fall
   back to an empty history that looks like a user who has logged nothing —
   and must not let a write replace the unreadable payload. It now blocks on
   a storage-failure screen instead of the navigator, offering "Try Again"
   (re-read) and "Start Fresh" (behind a confirmation). Check it on a device
   by filling the device storage and then restoring it: the blocking screen
   appears, ordinary mutations are refused while it is up, and a successful
   retry returns to the real data.
8. **Importing a CSV by file on a real iOS and Android device.** Settings →
   Import → "Choose File" opens the system picker on each platform; pick a
   fuel-history CSV (the app's own export first, then a file from another
   app if you have one), confirm the review step shows how it was read and
   a preview of the records, then confirm and check the fill-ups landed on
   the right vehicle with the right units. Repeat the paste fallback
   (paste the same file's contents) to confirm it routes the same way, and
   re-import the same file to confirm its rows are skipped as duplicates
   rather than doubled. Note the reader's stated limits: it has not been
   verified against real Fuelio/Drivvo/aCar exports, and it reads UTF-8
   text only — a file in another encoding should be rejected in review, not
   silently mangled.
9. **The storage-failure screen** (item 7, on hardware): with storage full
   or the stored payload made unreadable, confirm "Try Again" stays on the
   blocking screen while the retry is in flight and only lifts it when a
   load succeeds, and that "Start Fresh" requires its confirmation before
   anything is deleted.
10. **A calendar-due service reminder on the dashboard.** Create a
    maintenance reminder that is due by date but not by distance (e.g.
    interval 6 months, last service 7 months ago, odometer well short of
    the distance interval), return to the dashboard, and confirm it is
    shown as due/overdue there — the calendar trigger counts, not only the
    odometer. Then log the service and confirm the dashboard clears it.

## 7. Things deliberately not done

- **No analytics.** They are not required, and adding one would turn the
  privacy claim from "we collect nothing" into a redaction exercise.
- **No crash reporting.** A third-party crash reporter is a third-party data
  processor. The app has a local error boundary instead, which flushes any
  pending write before offering a share sheet with the error details — so a
  crash cannot silently discard the edit the user just made, and there is no
  third party in the loop.
- **No ads, no subscription.** There is no monetisation path in the code, so
  there is nothing to disclose or restore.
