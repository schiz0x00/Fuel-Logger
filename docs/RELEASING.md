# Building and releasing

There are two ways to turn this repository into an app you can install:
the **Build apps** workflow on GitHub Actions, which needs no account
beyond GitHub, and **EAS Build**, which is what you want for TestFlight,
the App Store and Google Play.

## The Build apps workflow

[`.github/workflows/build.yml`](../.github/workflows/build.yml) builds an
Android `.apk` and an iOS `.ipa` from source.

**By hand.** Actions → Build apps → Run workflow. Choose both platforms or
one. The files appear as artifacts on the run's summary page.

**By tag.** Push a tag that matches the version in `apps/mobile/app.json`:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The workflow builds both apps and attaches them to a **draft** GitHub
Release for that tag, with generated notes. Read it, edit it, publish it. A
tag that does not match the app version fails before anything is built.

### Android

The `.apk` is a release build, minified, for `arm64-v8a` and `armeabi-v7a`
(every phone made in the last decade). To include an emulator
architecture, run the workflow by hand and set the architectures to, for
example, `arm64-v8a,x86_64`.

**Signing.** With no secrets set, the `.apk` is signed with the debug key
that ships with every React Native project. It installs, but that key is
public: the signature proves nothing about who built the file, and Google
Play will not accept it. To sign with your own key, create one once:

```bash
keytool -genkeypair -v \
  -keystore release.keystore -alias fuellogger \
  -keyalg RSA -keysize 4096 -validity 10000
```

then add four repository secrets (Settings → Secrets and variables →
Actions):

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore password |
| `ANDROID_KEY_ALIAS` | `fuellogger`, or the alias you chose |
| `ANDROID_KEY_PASSWORD` | The key password |

Keep the keystore somewhere safe and out of the repository. An app
installed from one key cannot be updated by a build signed with another,
so losing it means your users reinstall. The run's summary says which key
signed the file.

### iOS

The `.ipa` is **unsigned**, and an iPhone will not install an unsigned
app. It is the input to a signing step:

- **Your own Apple ID**, through a sideloading tool such as AltStore or
  Sideloadly, which signs the file for your own devices. A free Apple ID's
  signature lasts seven days and cannot grant the App Group the widget
  uses, so expect the app to work and the widget not to.
- **A paid Apple Developer account**, for TestFlight and the App Store.
  Use EAS Build for this (below); it manages the certificate and the two
  provisioning profiles, one for the app and one for the widget extension.

The workflow does not sign because that needs your Apple Developer
certificate and profiles, and there is no general way to provide them.

### What has and has not been run

- **Android: run.** The workflow has built a release `.apk` on GitHub's
  runner: 54 MB, `arm64-v8a` and `armeabi-v7a`, with a signature that
  verifies. It takes about 13 minutes on a public repository's runner (37
  on a private repository's two-core one).
  The step that re-signs with your own key has not run, because no signing
  secrets are set, and the file has not been installed on a phone.
- **iOS: run.** The workflow has archived the app with Xcode 26 on a
  `macos-26` runner in 20 minutes, the first time this project was ever
  compiled for iOS. The 16 MB `.ipa` contains the app
  (`app.fuellogger.mobile`, iOS 16.4 and later) and its WidgetKit
  extension, and is unsigned by design. It has not been signed, installed
  or opened on an iPhone or a simulator. If a later run fails, the build
  log is uploaded as an artifact named `xcodebuild-log`.
- **The release job: run.** Pushing `v1.0.0` built both apps and attached
  them to a draft release, which is how that release was made.

## EAS Build

[`apps/mobile/eas.json`](../apps/mobile/eas.json) defines three profiles:

| Profile | Produces |
| --- | --- |
| `development` | A development client, for working on the app and the widgets |
| `preview` | An installable `.apk` and an internal iOS build |
| `production` | An `.aab` for Google Play and an `.ipa` for the App Store |

```bash
cd apps/mobile
npx eas-cli login
npx eas-cli build --profile production --platform all
npx eas-cli submit --profile production --platform all
```

[SUBMISSION.md](SUBMISSION.md) is the checklist to go through before a
store submission: identity, privacy forms, permissions and the things that
get an app rejected.

## Building on your own machine

```bash
cd apps/mobile
pnpm exec expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

This needs JDK 17 and the Android SDK. `plugins/withGradleHeap.js` raises
Gradle's heap to 4 GB, because the default 2 GB runs out during dexing. For
iOS, `pnpm exec expo run:ios` on a Mac with Xcode.

The generated `android/` and `ios/` folders are ignored by git. Change
native configuration in `app.json` or a config plugin, never in those
folders.

## The web build

```bash
pnpm --filter @workspace/mobile exec expo export -p web
```

writes a static site to `apps/mobile/dist`. Serve it from any static host
that sends `index.html` for unknown paths. Data is kept in the browser's
`localStorage`.

## Cutting a version

1. Set `expo.version` in `apps/mobile/app.json`. For a store build also
   raise `ios.buildNumber` and `android.versionCode`, unless EAS is
   incrementing them for you.
2. Add the version to [CHANGELOG.md](../CHANGELOG.md).
3. If the legal text changed, edit `apps/mobile/legal/content.ts` and run
   `pnpm legal:docs`. `docs/PRIVACY.md` and `docs/TERMS.md` are generated;
   CI fails if they are stale.
4. If a screen changed, refresh the screenshots (below).
5. Run the gates: `pnpm verify && pnpm test:locales && pnpm lint && pnpm bundle:check && pnpm e2e`.
6. Tag and push.

## Screenshots

```bash
pnpm screenshots
```

exports the production web build, seeds it with the generated demo history
in `apps/mobile/scripts/demo-data.mjs`, and captures every screen in light
and dark into `docs/screenshots/`. It also composes the README's hero
images and `social-preview.png`. It needs Google Chrome.

The demo history is dated backwards from the day you run it, so the
figures stay plausible and the images change a little each time.

GitHub has no API for a repository's social preview. To use
`docs/screenshots/social-preview.png`, upload it under Settings → General →
Social preview.
