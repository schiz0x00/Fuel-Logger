import { defineConfig, devices } from "@playwright/test";

const PORT = 8790;

/**
 * End-to-end tests against the DEVELOPMENT web export, in a phone-sized Chrome.
 *
 * `pnpm run e2e` exports with `--dev`, and that must stay: the suite's
 * console guard fails on React development warnings (unknown event-handler
 * properties and their kin), which a production build strips — so the guard
 * is only meaningful because the export is not production. Do not "fix"
 * the script to a production export without replacing the guard.
 *
 * Web uses the same JS tab bar and Material header as Android, so these cover
 * the Android layout path and every screen's logic; they cannot cover iOS
 * native tabs or sheets, or real system insets and keyboards — that is what
 * the on-device pass is for.
 *
 * Uses the installed Chrome (`channel: "chrome"`) rather than a downloaded
 * browser. `pnpm run e2e` exports the app first.
 */
export default defineConfig({
  testDir: ".",
  outputDir: "./.results",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"], channel: "chrome" } },
    {
      name: "small-phone",
      use: {
        ...devices["Pixel 7"],
        channel: "chrome",
        viewport: { width: 320, height: 568 },
      },
    },
  ],
  webServer: {
    command: `node serve.mjs ./.web ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
