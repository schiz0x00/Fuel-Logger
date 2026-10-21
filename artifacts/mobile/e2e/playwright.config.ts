import { defineConfig, devices } from "@playwright/test";

const PORT = 8790;

/**
 * End-to-end tests against the production web export, in a phone-sized Chrome.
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
