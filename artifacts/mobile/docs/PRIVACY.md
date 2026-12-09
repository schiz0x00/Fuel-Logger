# Privacy Policy

**Fuel Logger** — last updated 10 December 2026

## The short version

Fuel Logger does not have a server. Your data never leaves your device unless you explicitly export it, with one exception: a device backup you have turned on yourself, described below, which we neither send nor can read. We could not show you your data if we wanted to, because we do not have it.

We collect nothing. We do not run analytics, we do not track you, we do not use advertising or third-party SDKs, and we do not require an account.

## What the app stores

Everything is stored on your device only. It is kept in the app's private storage area, apart from the home-screen widget summary described below, which also stays on your device.

| Data | Why | Where it lives |
| --- | --- | --- |
| Fill-up records (date, odometer, volume, price, cost, station, fuel grade, notes) | The core function of the app | On device |
| Vehicles (name, make, model, year, fuel type, tank size) | Fuel economy depends on which vehicle you are tracking | On device |
| Maintenance reminders and service history (name, date, odometer, cost, vendor, notes) | Service scheduling | On device |
| Trips (name, dates, odometer readings, cost, notes) | Grouping fill-ups by journey | On device |
| Preferences (units, theme, monthly budget) | Settings you chose | On device |
| Local notifications you scheduled | Fill-up reminders | On device |

If you add the optional home-screen widget, it shows a summary of your data — your latest fuel economy, last fill-up and next expected fill-up — on your own device, and nothing leaves your device for it. The summary is visible on your home screen to anyone who can see it, without opening the app. On iPhone, the summary — not the full history — is kept in a storage area shared only between Fuel Logger and its own widget. On Android, the widget reads the app's own storage in the background a few times a day to stay current.

## What leaves your device

Only when you ask it to:

- Export writes a CSV or JSON file in the app's own storage and hands it to the system share sheet, so you choose where it goes; in a web browser the file is instead downloaded by the browser to wherever it saves downloads. From there it goes wherever you send it.
- Import reads only the one file you choose. You pick a backup (.json) or CSV file in the system's file picker, or paste its text into the app. The app reads only that file, on your device, and nothing is uploaded. What it contains is shown to you for review before anything is written.
- Device backup: if you have your phone's own backup turned on — iCloud Backup or an encrypted computer backup on iPhone, or Google's backup on Android — that backup can include the app's data, like any other app's, under your Apple or Google account and settings. Fuel Logger does not send it there and cannot read it, and restoring such a backup restores the history.
- Deleting the app removes all of the above from this device, except any copy already included in a device backup you have turned on, which remains there under your account and settings until you remove it there. There is nothing on a server to delete; afterwards, only an export or a restored device backup can bring the history back.

We cannot see, access, recover, or transfer your data. If your device is lost or damaged, your data is lost with it unless you have exported a backup, or it was included in a device backup you can restore. This is a real limitation, and it is the trade-off for the app having no server and no account.

## Permissions the app asks for, and why

| Permission | Why | When it is requested |
| --- | --- | --- |
| Notifications | To remind you when a fill-up is due, based on your own refuelling history | Only when you turn reminders on |

Notifications is the only permission this app asks you for. It requests no storage permission and no general access to your files: on a phone, an exported file is written to the app's own storage and read back only by the apps you hand it to through the share sheet, and in a web browser the file is downloaded by the browser to wherever it saves downloads; an imported file is one you choose yourself in the system's file picker (or paste its text into the app). The app reads only that file, on your device, and nothing is uploaded.

The Android package also declares some permissions without asking you anything, because the libraries it is built from declare them. Internet access and network state come with the app framework and its notification library — the app makes no network requests. Run at startup and keep the device awake briefly let a scheduled reminder survive a restart, and vibrate supports the reminder alert. A set of launcher badge permissions from the notification library is declared too, and the app does not use them. The app declares no storage, location, camera, contacts or microphone permission: the framework's default storage and "draw over other apps" permissions are removed in the build configuration.

The app requests no location access, no camera access, no contacts, no microphone, and no background location. It does not read your vehicle's data through OBD, and it does not connect to any manufacturer.

Notification permission can be declined. The app will still work; you simply will not get reminders.

## Third parties

None. Fuel Logger contains no third-party analytics, advertising, attribution or crash-reporting SDKs. No data is sold, rented or shared, because none is collected.

Your device's operating system may collect diagnostic data about the app itself (crash logs, performance). That is controlled by Apple and Google under their own policies, not by us, and we do not have access to it.

## Children

Fuel Logger is not directed at children under 13 and does not knowingly collect personal information from them. Since we collect no personal information from anyone, this applies equally to all users.

## Security

All data is stored in the operating system's private app sandbox, apart from the home-screen widget summary described above. On iOS this is protected by the app's bundle identifier; on Android by the app's signing key. We recommend protecting your device with a screen lock, particularly if your fill-up history is sensitive to you.

> Exported backups are unencrypted. A CSV or JSON file you export is readable by anything that can read that file. Store it accordingly.

## Your rights

Because we hold no data about you, there is nothing for us to disclose, correct, export on request, or delete on request. Your rights are exercised directly on your device: view your data in the app, edit it, export it, or delete the app.

If you have a question about privacy, contact us at privacy@fuel-logger.app.

## Changes

If this policy changes materially, we will update the date at the top and describe the change in the app's release notes. Because the app has no server and no account, we cannot email you about it.
