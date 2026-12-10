/**
 * The single source of truth for the app's legal text.
 *
 * The same content is rendered in-app (so the terms are always available, even
 * offline, and so the Privacy Policy button never dead-ends) and generated
 * into docs/PRIVACY.md and docs/TERMS.md, which are what get published at the
 * public URLs the stores require. One source, so the two cannot drift.
 *
 * Run `pnpm run legal:docs` from artifacts/mobile to regenerate the markdown.
 */

export const LAST_UPDATED = "10 December 2026";
export const CONTACT_PRIVACY = "privacy@fuel-logger.app";
export const CONTACT_LEGAL = "legal@fuel-logger.app";

export interface DocBlock {
  kind: "p" | "h2" | "h3" | "ul" | "ol" | "table" | "callout";
  text?: string;
  items?: string[];
  head?: string[];
  rows?: string[][];
}

export interface LegalDoc {
  slug: "privacy" | "terms";
  title: string;
  blocks: DocBlock[];
}

const PRIVACY: LegalDoc = {
  slug: "privacy",
  title: "Privacy Policy",
  blocks: [
    { kind: "h2", text: "The short version" },
    {
      kind: "p",
      text: "Fuel Logger does not have a server. Your data never leaves your device unless you explicitly export it, with one exception: a device backup you have turned on yourself, described below, which we neither send nor can read. We could not show you your data if we wanted to, because we do not have it.",
    },
    {
      kind: "p",
      text: "We collect nothing. We do not run analytics, we do not track you, we do not use advertising or third-party SDKs, and we do not require an account.",
    },
    { kind: "h2", text: "What the app stores" },
    {
      kind: "p",
      text: "Everything is stored on your device only. It is kept in the app's private storage area, apart from the home-screen widget summary described below, which also stays on your device.",
    },
    {
      kind: "table",
      head: ["Data", "Why", "Where it lives"],
      rows: [
        [
          "Fill-up records (date, odometer, volume, price, cost, station, fuel grade, notes)",
          "The core function of the app",
          "On device",
        ],
        [
          "Vehicles (name, make, model, year, fuel type, tank size)",
          "Fuel economy depends on which vehicle you are tracking",
          "On device",
        ],
        [
          "Maintenance reminders and service history (name, date, odometer, cost, vendor, notes)",
          "Service scheduling",
          "On device",
        ],
        [
          "Trips (name, dates, odometer readings, cost, notes)",
          "Grouping fill-ups by journey",
          "On device",
        ],
        [
          "Preferences (units, theme, monthly budget)",
          "Settings you chose",
          "On device",
        ],
        ["Local notifications you scheduled", "Fill-up reminders", "On device"],
      ],
    },
    {
      kind: "p",
      text: "If you add the optional home-screen widget, it shows a summary of your data — your latest fuel economy, last fill-up and next expected fill-up — on your own device, and nothing leaves your device for it. The summary is visible on your home screen to anyone who can see it, without opening the app. On iPhone, the summary — not the full history — is kept in a storage area shared only between Fuel Logger and its own widget. On Android, the widget reads the app's own storage in the background a few times a day to stay current.",
    },
    { kind: "h2", text: "What leaves your device" },
    {
      kind: "p",
      text: "Only when you ask it to:",
    },
    {
      kind: "ul",
      items: [
        "Export writes a CSV or JSON file in the app's own storage and hands it to the system share sheet, so you choose where it goes; in a web browser the file is instead downloaded by the browser to wherever it saves downloads. From there it goes wherever you send it.",
        "Import reads only the one file you choose. You pick a backup (.json) or CSV file in the system's file picker, or paste its text into the app. The app reads only that file, on your device, and nothing is uploaded. What it contains is shown to you for review before anything is written.",
        "Device backup: if you have your phone's own backup turned on — iCloud Backup or an encrypted computer backup on iPhone, or Google's backup on Android — that backup can include the app's data, like any other app's, under your Apple or Google account and settings. Fuel Logger does not send it there and cannot read it, and restoring such a backup restores the history.",
        "Deleting the app removes all of the above from this device, except any copy already included in a device backup you have turned on, which remains there under your account and settings until you remove it there. There is nothing on a server to delete; afterwards, only an export or a restored device backup can bring the history back.",
      ],
    },
    {
      kind: "p",
      text: "We cannot see, access, recover, or transfer your data. If your device is lost or damaged, your data is lost with it unless you have exported a backup, or it was included in a device backup you can restore. This is a real limitation, and it is the trade-off for the app having no server and no account.",
    },
    { kind: "h2", text: "Permissions the app asks for, and why" },
    {
      kind: "table",
      head: ["Permission", "Why", "When it is requested"],
      rows: [
        [
          "Notifications",
          "To remind you when a fill-up is due, based on your own refuelling history",
          "Only when you turn reminders on",
        ],
      ],
    },
    {
      kind: "p",
      text: "Notifications is the only permission this app asks you for. It requests no storage permission and no general access to your files: on a phone, an exported file is written to the app's own storage and read back only by the apps you hand it to through the share sheet, and in a web browser the file is downloaded by the browser to wherever it saves downloads; an imported file is one you choose yourself in the system's file picker (or paste its text into the app). The app reads only that file, on your device, and nothing is uploaded.",
    },
    {
      kind: "p",
      text: "The Android package also declares some permissions without asking you anything, because the libraries it is built from declare them. Internet access and network state come with the app framework and its notification library — the app makes no network requests. Run at startup and keep the device awake briefly let a scheduled reminder survive a restart, and vibrate supports the reminder alert. A set of launcher badge permissions from the notification library is declared too, and the app does not use them. The app declares no storage, location, camera, contacts or microphone permission: the framework's default storage and \"draw over other apps\" permissions are removed in the build configuration.",
    },
    {
      kind: "p",
      text: "The app requests no location access, no camera access, no contacts, no microphone, and no background location. It does not read your vehicle's data through OBD, and it does not connect to any manufacturer.",
    },
    {
      kind: "p",
      text: "Notification permission can be declined. The app will still work; you simply will not get reminders.",
    },
    { kind: "h2", text: "Third parties" },
    {
      kind: "p",
      text: "None. Fuel Logger contains no third-party analytics, advertising, attribution or crash-reporting SDKs. No data is sold, rented or shared, because none is collected.",
    },
    {
      kind: "p",
      text: "Your device's operating system may collect diagnostic data about the app itself (crash logs, performance). That is controlled by Apple and Google under their own policies, not by us, and we do not have access to it.",
    },
    { kind: "h2", text: "Children" },
    {
      kind: "p",
      text: "Fuel Logger is not directed at children under 13 and does not knowingly collect personal information from them. Since we collect no personal information from anyone, this applies equally to all users.",
    },
    { kind: "h2", text: "Security" },
    {
      kind: "p",
      text: "All data is stored in the operating system's private app sandbox, apart from the home-screen widget summary described above. On iOS this is protected by the app's bundle identifier; on Android by the app's signing key. We recommend protecting your device with a screen lock, particularly if your fill-up history is sensitive to you.",
    },
    {
      kind: "callout",
      text: "Exported backups are unencrypted. A CSV or JSON file you export is readable by anything that can read that file. Store it accordingly.",
    },
    { kind: "h2", text: "Your rights" },
    {
      kind: "p",
      text: "Because we hold no data about you, there is nothing for us to disclose, correct, export on request, or delete on request. Your rights are exercised directly on your device: view your data in the app, edit it, export it, or delete the app.",
    },
    {
      kind: "p",
      text: `If you have a question about privacy, contact us at ${CONTACT_PRIVACY}.`,
    },
    { kind: "h2", text: "Changes" },
    {
      kind: "p",
      text: "If this policy changes materially, we will update the date at the top and describe the change in the app's release notes. Because the app has no server and no account, we cannot email you about it.",
    },
  ],
};

const TERMS: LegalDoc = {
  slug: "terms",
  title: "Terms of Service",
  blocks: [
    {
      kind: "p",
      text: 'These terms govern your use of Fuel Logger (the "App"). By using the App you agree to them. If you do not agree, do not use the App.',
    },
    { kind: "h2", text: "1. The licence" },
    {
      kind: "p",
      text: "We grant you a personal, non-exclusive, non-transferable, revocable licence to use the App on devices you own or control, for your own personal or internal business use.",
    },
    {
      kind: "p",
      text: "You may not: reverse engineer, decompile or disassemble the App except to the extent expressly permitted by law; redistribute, sublicence, rent, lease or sell the App; remove or obscure any proprietary notice; or use the App in a way that violates applicable law.",
    },
    { kind: "h2", text: "2. Your data" },
    {
      kind: "p",
      text: "You retain all rights to the data you enter. It stays on your device. See the Privacy Policy for detail.",
    },
    {
      kind: "p",
      text: "You are solely responsible for the accuracy of the data you enter, for maintaining your own backups, and for keeping your exported files secure. We are not responsible for lost data, and because the App has no server, we have no copy and cannot restore it for you.",
    },
    { kind: "h2", text: "3. The App is a tool, not advice" },
    {
      kind: "p",
      text: "The App computes estimates from the data you provide. Nothing it displays is financial, tax, legal, mechanical, safety or medical advice.",
    },
    {
      kind: "ul",
      items: [
        "Fuel economy figures are estimates. They depend on the odometer and volume readings you enter, on how consistently you record full tanks, and on the accuracy of those readings. Treat them as a useful indicator, not a measurement.",
        "Cost figures are estimates and exclude, unless you enter them, fuel price changes you did not record, and anything not tracked by the App.",
        "CO2 figures are estimates derived from published emission factors applied to the fuel volume you enter. They are not an emissions inventory.",
        "Maintenance reminders are a calendar, not a mechanic. The App cannot inspect your vehicle. A reminder that says a service is due means the distance or time you configured has elapsed. It does not mean your vehicle needs anything, and missing one does not mean it is unsafe.",
      ],
    },
    {
      kind: "p",
      text: "Always follow your vehicle manufacturer's maintenance schedule and the advice of a qualified professional. If your vehicle makes an unusual noise, a warning light appears, or it behaves unexpectedly, stop driving and have it inspected.",
    },
    { kind: "h2", text: "4. No warranty" },
    {
      kind: "p",
      text: 'The App is provided "as is", without warranty of any kind, express or implied, including but not limited to warranties of merchantability, fitness for a particular purpose, accuracy, and non-infringement.',
    },
    {
      kind: "p",
      text: "We do not warrant that the App will be uninterrupted, error-free, or free of harmful components, that calculations will be correct in every case, or that the App will function on every device or operating system version.",
    },
    { kind: "h2", text: "5. Limitation of liability" },
    {
      kind: "p",
      text: "To the maximum extent permitted by law, in no event shall we be liable for any direct, indirect, incidental, special, consequential or exemplary damages, including loss of data, loss of profits, loss of business, or any other loss, arising out of or in connection with the App or its use, whether in contract, tort (including negligence), strict liability, or otherwise, even if we have been advised of the possibility of such damages.",
    },
    {
      kind: "p",
      text: "Some jurisdictions do not allow the exclusion of certain warranties or liabilities, so parts of this section may not apply to you.",
    },
    { kind: "h2", text: "6. Third-party content and services" },
    {
      kind: "p",
      text: "The App contains no links to third-party websites and opens none. The Privacy Policy and these Terms are screens inside the App itself, available offline, not third-party websites. The App's only outbound link opens your device's own system settings.",
    },
    { kind: "h2", text: "7. Termination" },
    {
      kind: "p",
      text: "You may stop using the App at any time. This licence ends automatically if you breach these terms. We may suspend or terminate your use of the App if we reasonably believe you are using it to break the law or to harm others.",
    },
    { kind: "h2", text: "8. Indemnity" },
    {
      kind: "p",
      text: "To the extent permitted by law, you agree to indemnify and hold harmless the authors and copyright holders of the App from and against any claims, demands, losses, expenses, liabilities and damages arising from your use of the App or your breach of these terms.",
    },
    { kind: "h2", text: "9. Changes" },
    {
      kind: "p",
      text: "We may update these terms. The date at the top reflects the last change. Because the App has no account system, we cannot notify you directly; the version shipped in the app's release notes will describe any material change.",
    },
    { kind: "h2", text: "10. Contact" },
    { kind: "p", text: `Questions about these terms: ${CONTACT_LEGAL}` },
  ],
};

export const LEGAL_DOCS: Record<LegalDoc["slug"], LegalDoc> = {
  privacy: PRIVACY,
  terms: TERMS,
};
