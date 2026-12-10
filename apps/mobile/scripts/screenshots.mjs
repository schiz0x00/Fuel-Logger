// Captures the screenshots the README shows, from the real app.
//
//   pnpm --filter @workspace/mobile run screenshots
//
// It serves the production web export, seeds the browser's storage with the
// demo history in scripts/demo-data.mjs, and photographs each screen in a
// phone-sized Chrome, once in light and once in dark. It then lays those
// captures out in phone frames to make the README's hero images and the
// repository's social preview.
//
// These are the web build's screens. The web build shares its layout with
// Android (the JavaScript tab bar and Material header); iOS draws native
// tabs and sheets, which this cannot photograph.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildDemoData } from "./demo-data.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const repo = resolve(project, "../..");
const exportDir = join(project, ".expo/screenshots-web");
const shotsDir = join(repo, "docs/screenshots");
const PORT = 8791;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 844 };
const SCHEMES = ["light", "dark"];

/** An input by its accessibility label, in the screen on top. */
const field = (page, label) =>
  page.locator(`input[aria-label="${label}"], textarea[aria-label="${label}"]`).last();

/** Brings a section's heading to just under the header. */
async function scrollToText(page, text, offset = 84) {
  // Section titles are drawn in capitals, so the match ignores case.
  const whole = new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  const top = await page.getByText(whole).first().evaluate((el) => el.getBoundingClientRect().top);
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await page.mouse.wheel(0, top - offset);
}

const SHOTS = [
  { name: "dashboard", route: "/" },
  { name: "history", route: "/history" },
  { name: "stats", route: "/stats" },
  {
    name: "stats-prices",
    route: "/stats",
    prepare: (page) => scrollToText(page, "What do I pay per unit of fuel?"),
  },
  {
    name: "stats-cost",
    route: "/stats",
    prepare: (page) => scrollToText(page, "What does the car really cost me?", 430),
  },
  { name: "trips", route: "/trips" },
  {
    name: "log",
    route: "/log",
    prepare: async (page, { lastOdometer }) => {
      await field(page, "Odometer").fill(String(lastOdometer + 612));
      await field(page, "Volume").fill("37.4");
      await field(page, "Price per unit, €").fill("1.699");
      await field(page, "Station").fill("Nordring");
      await page.locator("body").click({ position: { x: 195, y: 60 } });
      await scrollToText(page, "READING", 70);
    },
  },
  {
    name: "service",
    route: "/maintenance",
    prepare: (page) => scrollToText(page, "Upcoming for Golf", 110),
  },
  { name: "settings", route: "/settings" },
  { name: "onboarding", route: "/", empty: true },
];

function serve() {
  const server = spawn(process.execPath, [join(project, "e2e/serve.mjs"), exportDir, String(PORT)], {
    stdio: "inherit",
  });
  return server;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(ORIGIN);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Nothing answered on ${ORIGIN}. Was the web build exported?`);
}

async function capture(browser) {
  const today = new Date();
  for (const scheme of SCHEMES) {
    const data = buildDemoData(today, scheme);
    const fillUps = JSON.parse(data["@fuel_logger/fillups/v2"]).data;
    const lastOdometer = Math.max(...fillUps.filter((f) => f.vehicleId === "golf").map((f) => f.odometer));

    for (const shot of SHOTS) {
      // A context per shot: every screen starts from the same stored
      // history, whatever the one before it typed or saved.
      const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        locale: "en-GB",
        colorScheme: scheme,
      });
      if (!shot.empty) {
        await context.addInitScript((entries) => {
          for (const [key, value] of Object.entries(entries)) {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
          }
        }, data);
      }
      const page = await context.newPage();
      const problems = [];
      page.on("pageerror", (error) => problems.push(error.message));
      await page.goto(ORIGIN + shot.route);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(900);
      if (shot.prepare) await shot.prepare(page, { lastOdometer });
      // Entrance animations and the scroll both have to come to rest.
      await page.waitForTimeout(900);
      if (/Something went wrong/.test(await page.locator("body").innerText())) {
        problems.push("the error screen is showing");
      }
      if (problems.length > 0) throw new Error(`${shot.name} (${scheme}): ${problems.join("; ")}`);
      await page.screenshot({ path: join(shotsDir, `${shot.name}-${scheme}.png`) });
      await context.close();
      console.log(`captured ${shot.name}-${scheme}.png`);
    }
  }
}

const image = (name) =>
  `data:image/png;base64,${readFileSync(join(shotsDir, name)).toString("base64")}`;

/** One phone: a plain rounded frame around a capture. No brand's hardware. */
function phone(name, scheme, { width, lift = 0 }) {
  const bezel = scheme === "dark" ? "#05070b" : "#101623";
  const rim = scheme === "dark" ? "#2a3344" : "#c9d1de";
  return `
    <div class="phone" style="width:${width}px;transform:translateY(${lift}px);background:${bezel};box-shadow:0 0 0 1.5px ${rim}, 0 34px 60px -28px rgba(8,12,22,.5), 0 14px 28px -16px rgba(8,12,22,.3);">
      <img src="${image(`${name}-${scheme}.png`)}" alt="" />
    </div>`;
}

/** The app's own typeface, so the card's words match the screens beside them. */
const font = (weight, file) => {
  const data = readFileSync(join(project, "node_modules/@expo-google-fonts/inter", file)).toString("base64");
  return `@font-face { font-family: "Inter"; font-weight: ${weight}; src: url(data:font/ttf;base64,${data}) format("truetype"); }`;
};

// The frame's corners are kept tight: the web build has no bottom inset, so
// a rounder corner would cut into the first and last tab labels.
const PAGE_STYLE = `
  ${font(400, "400Regular/Inter_400Regular.ttf")}
  ${font(700, "700Bold/Inter_700Bold.ttf")}
  * { box-sizing: border-box; margin: 0; }
  html, body { background: transparent; }
  body { font-family: "Inter", system-ui, sans-serif; }
  .phone { padding: 8px; border-radius: 30px; flex: none; }
  .phone img { display: block; width: 100%; border-radius: 22px; }
  .row { display: flex; justify-content: center; align-items: flex-start; gap: 44px; }
`;

function heroPage(scheme) {
  // No backdrop: the image is transparent, so it sits on GitHub's own
  // page colour in either theme.
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE}
    .stage { width: 1280px; padding: 40px 40px 72px; }
  </style></head><body><div class="stage"><div class="row">
    ${phone("history", scheme, { width: 330, lift: 46 })}
    ${phone("dashboard", scheme, { width: 360 })}
    ${phone("stats", scheme, { width: 330, lift: 46 })}
  </div></div></body></html>`;
}

function socialPage(icon) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_STYLE}
    .card { width: 1280px; height: 640px; overflow: hidden; position: relative; color: #f4f6fb;
      background: radial-gradient(70% 90% at 78% 40%, rgba(234,106,8,.30), transparent 70%), #0f1117; }
    .copy { position: absolute; left: 84px; top: 150px; width: 520px; }
    .copy img { width: 104px; height: 104px; border-radius: 24px; display: block; }
    .copy h1 { font-size: 72px; line-height: 1.05; letter-spacing: -0.03em; margin-top: 34px; font-weight: 700; }
    .copy p { font-size: 27px; line-height: 1.4; margin-top: 20px; color: #aab4c6; }
    .phones { position: absolute; left: 640px; top: 70px; display: flex; gap: 32px; }
  </style></head><body><div class="card">
    <div class="copy">
      <img src="data:image/png;base64,${icon}" alt="" />
      <h1>Fuel Logger</h1>
      <p>Fuel, cost and service tracking that never leaves your device.</p>
    </div>
    <div class="phones">
      ${phone("dashboard", "dark", { width: 290 })}
      ${phone("stats", "dark", { width: 290, lift: 80 })}
    </div>
  </div></body></html>`;
}

async function compose(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  for (const scheme of SCHEMES) {
    await page.setContent(heroPage(scheme), { waitUntil: "load" });
    await page.locator(".stage").screenshot({ path: join(shotsDir, `hero-${scheme}.png`), omitBackground: true });
    console.log(`composed hero-${scheme}.png`);
  }
  await context.close();

  // GitHub's social preview is 1280x640, shown at that size.
  const social = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const card = await social.newPage();
  const icon = readFileSync(join(project, "assets/images/icon.png")).toString("base64");
  await card.setContent(socialPage(icon), { waitUntil: "load" });
  await card.locator(".card").screenshot({ path: join(shotsDir, "social-preview.png") });
  console.log("composed social-preview.png");
  await social.close();
}

mkdirSync(shotsDir, { recursive: true });
const server = serve();
let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ channel: "chrome" });
  await capture(browser);
  await compose(browser);
} finally {
  if (browser) await browser.close();
  server.kill();
}
