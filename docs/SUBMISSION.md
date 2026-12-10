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
| Category | Not set in `app.json` — the SDK 57 config has no such field. **ACTION at submission: choose Utilities in App Store Connect and in the Play Console** |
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
| iOS `UIBackgroundModes` | Empty. The app does no background work on iOS; the widget is redrawn only from a snapshot the app hands it while it is open. |
| iOS `NSSupportsLiveActivities` | `true`, and **not by this app's choice**: the `expo-widgets` plugin writes it into `Info.plist` whenever it is installed and always adds a Live Activity to the widget bundle. Fuel Logger starts no Live Activity. If a reviewer asks, that is the answer; `NSSupportsLiveActivitiesFrequentUpdates` is `false` and no push entitlement is requested for it (`ExpoWidgets_EnablePushNotifications` is `false`). |
| iOS App Group | `group.app.fuellogger.mobile`, added by the `expo-widgets` plugin to the app and to its widget extension so the app can hand the widget its summary. Nothing else is shared through it. |
| Android widget | `react-native-android-widget` declares one non-exported widget receiver and a `BIND_REMOTEVIEWS`-protected service. No permission is added. The widget's background handler reads the app's own storage when the launcher asks for an update (every four hours at most). |
| Android permissions | `permissions` is `[]` in `app.json`, and `blockedPermissions` removes `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` and `SYSTEM_ALERT_WINDOW`, which the framework's manifest template adds regardless of `permissions`. The merged RELEASE manifest (produced with Gradle's `processReleaseMainManifest`) declares exactly: `INTERNET`, `ACCESS_NETWORK_STATE`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`, `POST_NOTIFICATIONS`, `WAKE_LOCK`, `FOREGROUND_SERVICE`, `com.google.android.c2dm.permission.RECEIVE`, the Play install-referrer bind permission, the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, and the launcher badge/shortcut permissions that `expo-notifications`' badge library declares (`com.android.launcher.*`, Samsung, HTC, Sony, Huawei, Oppo and others). Used by the app: `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK` and `VIBRATE`. The rest are declared by libraries and unused by the app. `INTERNET` is declared although the app makes no network request, so the Play data-safety answers stand, but a reviewer may ask; removing `INTERNET` from the release build is possible but was not done because it cannot be tested here on a device. |
| Android backup | `allowBackup` is left at its default (`true`), so Android's device backup can include the app's data; the privacy policy now says so. Setting `"allowBackup": false` in `app.json`'s android block would stop that, at the price that a phone migration loses the history unless the user exported first. This is a product decision recorded as made that way. |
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
| Android native build | Verified locally: `expo prebuild --platform android` then `./gradlew assembleDebug -PreactNativeArchitectures=x86_64` with JDK 21 produces an APK containing the widget receiver, its provider XML and the four Inter fonts. The release variant (R8, signing) and running it on a device or emulator were **not** done here. That build predates the changes below: the rebuild after `expo-dev-client` and the patch-version raises was started and then stopped by the machine for lack of memory, so those two changes have **not** been through a native Android build. Bundling for both platforms (`bundle:check`) and `expo-doctor` pass with them. |
| Gradle heap | `plugins/withGradleHeap.js` sets `org.gradle.jvmargs` to 4 GB. With the template's 2 GB the build fails at `:app:mergeExtDexDebug` with `D8: java.lang.OutOfMemoryError` once `@expo/ui` (Jetpack Compose) is in the dependency graph. |
| iOS native project | `expo prebuild --platform ios` generates the app and the `ExpoWidgetsTarget` extension, and the Build apps workflow compiles and archives both with Xcode 26 on a GitHub `macos-26` runner, unsigned. It has **never been signed, installed or run**: that needs an Apple Developer account, through EAS Build or your own signing. |
| Dependency overrides | `pnpm-workspace.yaml` pins patched transitive dependencies. Each pin must stay inside the range its parent asks for: `@xmldom/xmldom` 0.9 under `@expo/plist` made iOS prebuild fail at the Info.plist step, and `decode-uri-component` 0.5 under `query-string` made `queryString.parse` throw. Both are now pinned to the patched release of the line the parent asks for. A third override was wrong — `brace-expansion` 2.x under `minimatch` 10, which calls a named export 2.x lacks, so every brace glob pattern threw — and is fixed. `tests/toolchain.test.ts` exercises each such parent. |
| Known advisories | `pnpm audit` reports eight, none critical, after every in-range patched release was pinned (it reported 69, 12 critical, before): `zod` 3, `minimatch` 10, `decode-uri-component` 0.2 and `css-what` 6. Each needs a major version its dependents do not ask for; `docs/AUDIT.md` (third pass, pass 3) says why the first three are left and what each exposes. The three `css-what` advisories were published after that pass: it is reached only through `react-native-svg`'s CSS-in-SVG parser (`SvgCss`, `SvgXml`), which this app never calls — its charts are drawn from components, and no SVG text or selector from outside the app is ever parsed — and the fix is `css-what` 8, two majors past the `^6.1.0` that `css-select` asks for. Re-run `pnpm audit` before submitting. |
| Runtime dependencies | Moved from `devDependencies` to `dependencies` (Expo prebuild no longer rewrites `package.json`); nine Expo packages raised to the patch versions SDK 57 expects. `expo-doctor` is a locked devDependency and passes 21/21 checks locally, and CI runs that locked copy. |
| Bundle check | `pnpm --filter @workspace/mobile run bundle:check` bundles the app for Android and iOS and is a CI step, because the React Compiler rejects some code that typecheck, lint and the unit tests accept. |
| Development build | `expo-dev-client` is installed so the `development` profile in `eas.json` (`developmentClient: true`) can build — the widgets cannot run in Expo Go, so this is the build to test them in. The `channel` entries were removed from `eas.json` because the app has no `expo-updates` and no update mechanism. |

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
11. **The home-screen widget, on both platforms, in a development or
    store build** (it does not exist in Expo Go — neither native module is
    in Expo Go, and the widget code is guarded so the app still starts
    there). On iOS the `expo-widgets` plugin adds a widget-extension
    target (`ExpoWidgetsTarget`, bundle identifier
    `app.fuellogger.mobile.ExpoWidgetsTarget`) sharing the App Group
    `group.app.fuellogger.mobile`: the provisioning profile for the app
    **and** for the extension must carry that App Group capability, or
    the extension build and the snapshot handoff both fail — check this
    in App Store Connect / the developer portal before the first test
    build, not at submission. Then, on each platform: add the Fuel Logger
    widget to the home screen (small and medium on iOS, the 3×2 cell —
    resizable to 4×2 — on Android) and confirm it shows the active
    vehicle's latest economy, last fill-up and next expected fill-up as a
    calendar date; log a fill-up in the app and confirm the widget
    updates without being removed and re-added; tap the widget and
    confirm the fill-up form opens (with nothing logged yet, confirm it
    opens the app instead); switch the device between light and dark and
    confirm both renderings are legible; finally remove the widget and
    confirm the app still runs normally.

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
