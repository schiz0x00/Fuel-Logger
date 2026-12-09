import { expect, test, type Page } from "@playwright/test";

/**
 * Walks the app the way a new user does and checks, on every screen, the
 * layout failures the safe-area refactor was about: controls hidden under the
 * header or tab bar, the last row of a list unreachable, clipped tab labels,
 * text running off the side of a small screen, and icons that render as "?".
 */

/**
 * Waits until local storage holds `text`. Writes are queued, and the tests
 * reload the page with `goto`, which would otherwise drop the last one —
 * something a user cannot do between two taps.
 */
async function persisted(page: Page, text: string) {
  await expect
    .poll(() =>
      page.evaluate(
        (t) => Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes(t)),
        text,
      ),
    )
    .toBe(true);
}

/**
 * React's render-phase warnings ("Cannot update a component while rendering
 * a different component") only reach the console, so every test fails on
 * one instead of letting it pass silently.
 */
const reactErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  reactErrors.set(page, errors);
  page.on("console", (m) => {
    if (m.type() === "error" && /Cannot update a component|Maximum update depth|Each child in a list/.test(m.text())) {
      errors.push(m.text().slice(0, 200));
    }
  });
});
test.afterEach(({ page }) => {
  expect(reactErrors.get(page)).toEqual([]);
});

async function onboard(page: Page, nickname = "Daily driver with a long name") {
  await page.goto("/");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Vehicle nickname").fill(nickname);
  await page.getByRole("button", { name: /Start tracking/ }).click();
  await expect(page.getByRole("tab", { name: "Dashboard" })).toBeVisible();
  await persisted(page, '"hasCompletedOnboarding":true');
}

async function openTab(page: Page, name: string) {
  await page.getByRole("tab", { name }).click();
  await expect(page).toHaveURL(name === "Dashboard" ? /\/$/ : new RegExp(`/${name.toLowerCase()}$`));
  // Let the screen's entrance animation settle before measuring it.
  await page.waitForTimeout(600);
}

/** An input by its accessibility label, in the screen on top. */
function field(page: Page, label: string) {
  return page.locator(`input[aria-label="${label}"], textarea[aria-label="${label}"]`).last();
}

async function logFillUp(page: Page, odometer: number) {
  await page.goto("/log");
  await field(page, "Odometer").fill(String(odometer));
  await field(page, "Volume").fill("11.4");
  await field(page, "Price per unit, $").fill("3.42");
  await field(page, "Station").fill("Shell Station on a Very Long Avenue Name");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).not.toHaveURL(/\/log$/);
  await persisted(page, String(odometer));
}

/** Every layout invariant that must hold on any screen at rest. */
async function layoutIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const issues: string[] = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Screens the navigator keeps mounted behind the active one are
    // aria-hidden; they are not on screen as far as the user is concerned.
    const visible = (e: Element) => {
      if (e.closest('[aria-hidden="true"]')) return false;
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.opacity !== "0";
    };
    const describe = (e: Element) =>
      (e.getAttribute("aria-label") || (e as HTMLElement).innerText || e.tagName)
        .slice(0, 40)
        .replace(/\n/g, " ");

    if (/Something went wrong/.test(document.body.innerText)) issues.push("error screen shown");

    const leaves = [...document.querySelectorAll("div, span, h1, h2, h3")].filter(
      (e) => e.childElementCount === 0 && (e as HTMLElement).innerText?.trim() && visible(e),
    );

    for (const e of leaves) {
      if ((e as HTMLElement).innerText.trim() === "?" && /feather/i.test(getComputedStyle(e).fontFamily)) {
        issues.push(`unknown Feather glyph near "${describe(e.parentElement!.parentElement!)}"`);
      }
    }

    const inHorizontalScroller = (e: Element) => {
      for (let p = e.parentElement; p; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if ((ox === "auto" || ox === "scroll") && p.scrollWidth > p.clientWidth) return true;
      }
      return false;
    };
    for (const e of leaves) {
      const r = e.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && !inHorizontalScroller(e)) {
        issues.push(`"${describe(e)}" runs off the screen (${Math.round(r.left)}–${Math.round(r.right)} of ${vw})`);
      }
    }

    const tablist = document.querySelector('[role="tablist"] a[role="tab"]')?.parentElement;
    if (tablist) {
      const bar = tablist.getBoundingClientRect();
      if (bar.bottom > vh + 1) issues.push(`tab bar ends below the screen (${bar.bottom} > ${vh})`);
      for (const tab of tablist.querySelectorAll('[role="tab"]')) {
        for (const label of tab.querySelectorAll("div, span")) {
          if (label.childElementCount || !(label as HTMLElement).innerText?.trim()) continue;
          const r = label.getBoundingClientRect();
          if (label.scrollHeight > label.clientHeight + 1 || r.bottom > bar.bottom + 1) {
            issues.push(`tab label "${describe(label)}" is clipped`);
          }
        }
      }
    }

    // A control whose centre is on screen must be the thing a tap there hits.
    for (const b of document.querySelectorAll('[role="button"], button, a[role="tab"], input')) {
      if (!visible(b)) continue;
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || x > vw || y < 0 || y > vh) continue;
      // A row cut off by the edge of its own list is scrolled, not hidden.
      let clipped = false;
      for (let p = b.parentElement; p; p = p.parentElement) {
        if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowY)) {
          const c = p.getBoundingClientRect();
          if (y < c.top || y > c.bottom) clipped = true;
        }
      }
      if (clipped) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && !b.contains(hit) && !hit.contains(b)) {
        const where = hit.closest('[aria-hidden="true"]') ? " (in a hidden screen)" : "";
        issues.push(`"${describe(b)}" is covered by "${describe(hit)}"${where} at ${Math.round(x)},${Math.round(y)}`);
      }
    }
    return issues;
  });
}

/**
 * Dismisses the React Native LogBox banner if the dev export has raised one.
 *
 * LogBox is dev-harness UI pinned over the app — it exists only in this
 * `--dev` export, never in a shipped build — so leaving it up measures the
 * harness covering the tab bar, not the app covering it. Populated Stats
 * charts raise "Unknown event handler property" warnings on web, which is
 * what brings the banner up; the banner is dismissed, the warnings are not
 * hidden from any other test's console-error guard.
 */
async function dismissLogBox(page: Page) {
  // The close control is a <button> nested in the banner <button>, so a
  // click on its centre hit-tests back to the banner and opens the details
  // instead of dismissing it. Hide the banner's fixed root directly: this
  // removes only the harness overlay, and only in this test page.
  // LogBox renders into its own portal root appended to <body>, outside
  // the app root, and that root is what elementFromPoint meets over the
  // tab bar. Hide body-level overlay roots (positioned, and not the app
  // root); the app's own modals live inside the app root, so they are
  // untouched. The banner only mounts once the charts have measured,
  // which the warm-up layout pass in the caller has just forced.
  await page.evaluate(() => {
    for (const el of document.body.children) {
      if (el.tagName !== "DIV" || el.id === "root") continue;
      const pos = getComputedStyle(el).position;
      if (pos === "absolute" || pos === "fixed") {
        (el as HTMLElement).style.display = "none";
      }
    }
  });
  await page.waitForTimeout(300);
}

/** Scrolls every vertical scroller on the page to its end. */
async function scrollToEnd(page: Page) {
  await page.evaluate(() => {
    for (const e of document.querySelectorAll("div")) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === "auto" || oy === "scroll") && e.scrollHeight > e.clientHeight) e.scrollTop = e.scrollHeight;
    }
  });
  await page.waitForTimeout(400);
}

/** The top edge of whatever is pinned over the bottom of the screen. */
async function bottomChromeTop(page: Page, floating: string[] = []) {
  return page.evaluate((labels) => {
    // The tab bar, not a segmented control that is also a tablist.
    const bar = document.querySelector('a[role="tab"]')?.parentElement;
    const tops = [bar?.getBoundingClientRect().top ?? innerHeight];
    for (const label of labels) {
      // Only controls pinned over the content, not a same-named row in it.
      const scrolls = (e: Element) => {
        for (let p = e.parentElement; p; p = p.parentElement) {
          if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return true;
        }
        return false;
      };
      for (const fab of document.querySelectorAll(`[aria-label="${label}"]`)) {
        if (!fab.closest('[aria-hidden="true"]') && !scrolls(fab)) tops.push(fab.getBoundingClientRect().top);
      }
    }
    return Math.min(...tops);
  }, floating);
}

test.describe("first run", () => {
  test("onboarding lands on the dashboard with nothing obscured", async ({ page }) => {
    await page.goto("/");
    expect(await layoutIssues(page)).toEqual([]);
    await page.getByRole("button", { name: "Get started" }).click();
    expect(await layoutIssues(page)).toEqual([]);
    await page.getByRole("button", { name: "Continue" }).click();
    expect(await layoutIssues(page)).toEqual([]);
    await page.getByLabel("Vehicle nickname").fill("Daily driver with a long name");
    await page.getByRole("button", { name: /Start tracking/ }).click();
    await expect(page.getByRole("tab", { name: "Dashboard" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Showing Daily driver/ })).toBeVisible();
    expect(await layoutIssues(page)).toEqual([]);
  });
});

test.describe("every tab", () => {
  for (const tab of ["Dashboard", "History", "Stats", "Trips", "Settings"]) {
    test(`${tab} renders inside the safe layout, at rest and scrolled to the end`, async ({ page }) => {
      await onboard(page);
      await openTab(page, tab);
      expect(await layoutIssues(page)).toEqual([]);
      await scrollToEnd(page);
      // Scrolled, the header legitimately covers content that has moved under
      // it, so only the bottom edge is checked here.
      const issues = (await layoutIssues(page)).filter((i) => !/is covered by/.test(i));
      expect(issues).toEqual([]);
    });
  }
});

test.describe("logging", () => {
  test("a fill-up saves and appears in history", async ({ page }) => {
    await onboard(page);
    await page.goto("/log");
    expect(await layoutIssues(page)).toEqual([]);
    await logFillUp(page, 40000);
    await openTab(page, "History");
    await expect(page.getByText("1 fill-up").first()).toBeVisible();
    await expect(page.getByText(/Shell Station/).first()).toBeVisible();
  });

  test("the last fill-up in a long history scrolls clear of the tab bar", async ({ page }) => {
    test.slow();
    await onboard(page);
    for (let i = 0; i < 9; i++) await logFillUp(page, 40000 + i * 320);
    await openTab(page, "History");
    await scrollToEnd(page);
    const lastRowBottom = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("div")].filter(
        (e) => e.childElementCount === 0 && /Shell Station/.test(e.innerText),
      );
      return Math.max(...rows.map((r) => r.getBoundingClientRect().bottom));
    });
    expect(lastRowBottom).toBeLessThanOrEqual(await bottomChromeTop(page, ["Log a fill-up", "Log Fill-Up"]));
  });
});

test.describe("other screens", () => {
  test("settings' last group scrolls clear of the bottom chrome", async ({ page }) => {
    await onboard(page);
    await openTab(page, "Settings");
    await scrollToEnd(page);
    const footer = page.getByText(/legal@fuel-logger\.app/);
    await expect(footer).toBeVisible();
    const box = (await footer.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(await bottomChromeTop(page, ["Add Vehicle"]));
  });

  test("a new trip opens from the trips tab", async ({ page }) => {
    await onboard(page);
    await openTab(page, "Trips");
    const start = page.getByRole("button", { name: /Start a (new trip|Trip)/ }).last();
    await expect(start).toBeVisible();
    await start.click();
    await expect(page).toHaveURL(/\/trip/);
    await page.waitForTimeout(600);
    expect(await layoutIssues(page)).toEqual([]);
  });

  test("vehicle and maintenance forms reach their last field", async ({ page }) => {
    await onboard(page);
    for (const route of ["/vehicle", "/maintenance"]) {
      await page.goto(route);
      await page.waitForTimeout(800);
      expect(await layoutIssues(page), route).toEqual([]);
      await scrollToEnd(page);
      const issues = (await layoutIssues(page)).filter((i) => !/is covered by/.test(i));
      expect(issues, route).toEqual([]);
    }
  });

  for (const doc of ["privacy", "terms"]) {
    test(`the ${doc} document renders below its header`, async ({ page }) => {
      await onboard(page);
      await page.goto(`/legal/${doc}`);
      await page.waitForTimeout(800);
      expect(await layoutIssues(page)).toEqual([]);
    });
  }

  test("an unknown route shows the not-found screen", async ({ page }) => {
    await onboard(page);
    await page.goto("/no-such-screen");
    await expect(page.getByRole("button").first()).toBeVisible();
    expect(await layoutIssues(page)).toEqual([]);
  });
});

test.describe("importing", () => {
  test("a pasted CSV is reviewed, added, and appears in history", async ({ page }) => {
    await onboard(page);
    await openTab(page, "Settings");
    await page.getByRole("button", { name: "Import Data" }).click();
    await expect(field(page, "Pasted file contents")).toBeVisible();

    const csv = [
      "Date,Odometer,Volume,Total Cost,Station",
      "2026-01-01,40000,40,60,Imported Station",
      "2026-01-15,40400,38,57,Imported Station",
      "2026-02-01,40800,39,58.5,Imported Station",
      "",
    ].join("\n");
    await field(page, "Pasted file contents").fill(csv);
    await page.getByRole("button", { name: "Review File" }).click();

    // The review says how the file was read before anything is written.
    await expect(page.getByText("How this file was read")).toBeVisible();
    await expect(page.getByText(/Imported Station/).first()).toBeVisible();
    await page.getByRole("button", { name: "Add 3 Fill-Ups" }).click();

    await expect(page.getByText("Added 3 fill-ups.")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    await openTab(page, "History");
    await expect(page.getByText("3 fill-ups").first()).toBeVisible();
    await expect(page.getByText(/Imported Station/).first()).toBeVisible();
  });

  test("a CSV naming a known second vehicle is reviewed as going to that vehicle", async ({ page }) => {
    // The device knows two vehicles and the first is active. Rows carrying
    // the second vehicle's ID keep it (parseFuelCsv only re-homes unknown
    // vehicles), so the review must name the second vehicle as the
    // destination — saying the active vehicle would send the user's
    // other car's history to the wrong place on screen.
    const vehicle = (id: string, name: string) => ({
      id,
      name,
      make: "",
      model: "",
      year: "",
      fuelType: "gasoline",
      archived: false,
    });
    const settings = {
      unitSystem: "imperial",
      currency: "USD",
      vehicles: [vehicle("v-first", "First Vehicle"), vehicle("v-second", "Second Vehicle")],
      activeVehicleId: "v-first",
      remindersEnabled: false,
      reminderDaysBefore: 2,
      maintenanceReminders: [],
      maintenanceRecords: [],
      trips: [],
      monthlyBudget: null,
      colorScheme: "system",
      hasCompletedOnboarding: true,
      odometerReminderEnabled: false,
    };
    await seedStorage(
      page,
      SETTINGS_KEY,
      JSON.stringify({ v: 2, savedAt: Date.now(), data: settings }),
    );

    await expect(page.getByRole("button", { name: /Showing First Vehicle/ })).toBeVisible();
    await openTab(page, "Settings");
    await page.getByRole("button", { name: "Import Data" }).click();
    await expect(field(page, "Pasted file contents")).toBeVisible();

    const csv = [
      "Date,Odometer,Volume,Total Cost,Vehicle ID",
      "2026-01-01,40000,40,60,v-second",
      "2026-01-15,40400,38,57,v-second",
      "",
    ].join("\n");
    await field(page, "Pasted file contents").fill(csv);
    await page.getByRole("button", { name: "Review File" }).click();

    await expect(page.getByText("How this file was read")).toBeVisible();
    await expect(page.getByText(/Fill-ups go to:.*Second Vehicle \(2 fill-ups\)/)).toBeVisible();
    await expect(page.getByText(/Fill-ups go to:.*First Vehicle/)).toHaveCount(0);
  });
});

test.describe("with data", () => {
  test("Dashboard and Stats pass the layout checks at rest and scrolled, with fill-ups logged", async ({ page }) => {
    await onboard(page);
    await openTab(page, "Settings");
    await page.getByRole("button", { name: "Import Data" }).click();
    await expect(field(page, "Pasted file contents")).toBeVisible();

    // A handful of fill-ups across two priced stations and one station with
    // no price recorded, so the populated Dashboard and Stats (station and
    // grade cards included) are measured, not their empty states.
    const csv = [
      "Date,Odometer,Volume,Price Per Unit,Total Cost,Station,Fuel Grade",
      "2026-01-01,40000,40,1.5,60,Imported Station,regular",
      "2026-01-15,40400,38,1.5,57,Imported Station,regular",
      "2026-02-01,40800,39,1.55,60.45,Imported Station,premium",
      "2026-02-15,41200,40,1.6,64,Other Station,premium",
      "2026-03-01,41600,38,1.6,60.8,Other Station,regular",
      "2026-03-15,42000,41,1.66,68.06,Other Station,diesel",
      "2026-03-20,42300,20,,,Quiet Station,regular",
      "",
    ].join("\n");
    await field(page, "Pasted file contents").fill(csv);
    await page.getByRole("button", { name: "Review File" }).click();
    await expect(page.getByText("How this file was read")).toBeVisible();
    await page.getByRole("button", { name: "Add 7 Fill-Ups" }).click();
    await expect(page.getByText("Added 7 fill-ups.")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    await openTab(page, "History");
    await expect(page.getByText("7 fill-ups").first()).toBeVisible();

    for (const tab of ["Dashboard", "Stats"]) {
      await openTab(page, tab);
      // Measuring forces the charts to lay out, which is what raises the
      // LogBox warnings; settle that first, dismiss the harness banner,
      // then measure for real below.
      await layoutIssues(page);
      await dismissLogBox(page);
      // The Dashboard's recent fill-ups carry Edit/Delete swipe actions
      // under the card surface, revealed by swiping the card — the card
      // itself is the button (tap opens the editor, long-press deletes),
      // so a tile under it is covered by design, not by a layout fault.
      // Every other covered control on the screen still fails here.
      const atRest = (await layoutIssues(page)).filter(
        (i) => !(tab === "Dashboard" && /^"(Edit|Delete)" is covered by/.test(i)),
      );
      expect(atRest, tab).toEqual([]);
      await scrollToEnd(page);
      // Scrolled, the header legitimately covers content that has moved
      // under it, so only the bottom edge is checked here.
      const issues = (await layoutIssues(page)).filter((i) => !/is covered by/.test(i));
      expect(issues, tab).toEqual([]);
    }
  });
});

// AsyncStorage on web is window.localStorage, under the keys in
// utils/storage.ts. Seeding there and reloading is how a corrupt or
// pre-existing store is arranged before the app reads it.
const FILL_UPS_KEY = "@fuel_logger/fillups/v2";
const SETTINGS_KEY = "@fuel_logger/settings/v2";

async function seedStorage(page: Page, key: string, value: string) {
  await page.goto("/");
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [key, value] as const,
  );
  await page.goto("/");
}

test.describe("corrupt storage and missing records", () => {
  test("unreadable stored history blocks the app until Start Fresh is confirmed", async ({ page }) => {
    const corrupt = "this is not json {{{";
    await seedStorage(page, FILL_UPS_KEY, corrupt);

    await expect(page.getByText("Stored data could not be read")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Dashboard" })).toHaveCount(0);

    // Retrying re-reads the same corrupt text, so the screen stays.
    await page.getByRole("button", { name: "Try Again" }).click();
    await page.waitForTimeout(800);
    await expect(page.getByText("Stored data could not be read")).toBeVisible();

    await page.getByRole("button", { name: "Start Fresh" }).first().click();
    await expect(page.getByText("Start Fresh?")).toBeVisible();
    // The dialog's confirm button carries the same label as the row that
    // opened it; it is the last of the two.
    await page.getByRole("button", { name: "Start Fresh" }).last().click();

    const usable = page
      .getByRole("button", { name: "Get started" })
      .or(page.getByRole("tab", { name: "Dashboard" }));
    await expect(usable.first()).toBeVisible();
    await expect
      .poll(() => page.evaluate((k) => localStorage.getItem(k), FILL_UPS_KEY))
      .not.toBe(corrupt);
  });

  test("unknown vehicle and trip ids show not-found screens, not blank forms", async ({ page }) => {
    await onboard(page);

    await page.goto("/vehicle?id=does-not-exist");
    await expect(page.getByText("Vehicle not found")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Add Vehicle|Save Changes)$/ })).toHaveCount(0);

    await page.goto("/trip?id=does-not-exist");
    await expect(page.getByText("Trip not found")).toBeVisible();
  });

  test("archiving the active vehicle makes the other vehicle active", async ({ page }) => {
    const vehicle = (id: string, name: string) => ({
      id,
      name,
      make: "",
      model: "",
      year: "",
      fuelType: "gasoline",
      archived: false,
    });
    const settings = {
      unitSystem: "imperial",
      currency: "USD",
      vehicles: [vehicle("v-first", "First Vehicle"), vehicle("v-second", "Second Vehicle")],
      activeVehicleId: "v-first",
      remindersEnabled: false,
      reminderDaysBefore: 2,
      maintenanceReminders: [],
      maintenanceRecords: [],
      trips: [],
      monthlyBudget: null,
      colorScheme: "system",
      hasCompletedOnboarding: true,
      odometerReminderEnabled: false,
    };
    await seedStorage(
      page,
      SETTINGS_KEY,
      JSON.stringify({ v: 2, savedAt: Date.now(), data: settings }),
    );

    await expect(page.getByRole("button", { name: /Showing First Vehicle/ })).toBeVisible();

    await page.goto("/vehicle?id=v-first");
    await page.getByRole("button", { name: "Archive this vehicle" }).click();

    await expect(page.getByRole("button", { name: /Showing Second Vehicle/ })).toBeVisible();
  });

  test("deleting a vehicle from its own screen never shows Vehicle not found", async ({ page }) => {
    const vehicle = (id: string, name: string) => ({
      id,
      name,
      make: "",
      model: "",
      year: "",
      fuelType: "gasoline",
      archived: false,
    });
    const settings = {
      unitSystem: "imperial",
      currency: "USD",
      vehicles: [vehicle("v-first", "First Vehicle"), vehicle("v-second", "Second Vehicle")],
      activeVehicleId: "v-first",
      remindersEnabled: false,
      reminderDaysBefore: 2,
      maintenanceReminders: [],
      maintenanceRecords: [],
      trips: [],
      monthlyBudget: null,
      colorScheme: "system",
      hasCompletedOnboarding: true,
      odometerReminderEnabled: false,
    };
    await seedStorage(
      page,
      SETTINGS_KEY,
      JSON.stringify({ v: 2, savedAt: Date.now(), data: settings }),
    );

    await expect(page.getByRole("button", { name: /Showing First Vehicle/ })).toBeVisible();

    await page.goto("/vehicle?id=v-first");
    await page.getByRole("button", { name: "Delete this vehicle" }).click();
    await expect(page.getByRole("button", { name: "Archive instead" })).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).last().click();

    // While the sheet closes the deleted vehicle must not resolve to the
    // not-found screen, and afterwards the app lands on the dashboard
    // showing the remaining vehicle.
    await expect(page.getByText("Vehicle not found")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Showing Second Vehicle/ })).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.getByText("Vehicle not found")).toHaveCount(0);
  });
});
