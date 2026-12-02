import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// No sign-in token is added anywhere in this file: demo mode must work as a signed-out visitor.
// Cloudflare Access is not in front of the local server. The demo is owner-only behind Access in production (a public bypass would need a custom domain, which the owner chose not to buy).

const widths = [
  { name: "mobile", width: 360, height: 740 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];

for (const { name, width, height } of widths) {
  test(`[AC-DEM-01.1][AC-DEM-01.2][AC-DEM-01.4] /demo at ${name} width shows the ribbon, makes no API request, and does not scroll sideways`, { tag: ["@AC-DEM-01.1", "@AC-DEM-01.2", "@AC-DEM-01.4"] }, async ({ page }) => {
    const apiRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api")) apiRequests.push(request.url());
    });
    await page.setViewportSize({ width, height });
    await page.goto("/demo");
    await expect(page.getByText("Demo, fake data")).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(apiRequests).toEqual([]);
  });
}

const SCREENS = ["/demo", "/demo/giving", "/demo/health", "/demo/car"] as const;

for (const { name, width, height } of widths) {
  test(`[AC-SET-10.3][AC-SET-10.15] the four demo screens at ${name} width show the ribbon, make no API request and do not scroll sideways`, { tag: ["@AC-SET-10.3", "@AC-SET-10.15"] }, async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api") || (url.hostname !== "127.0.0.1" && url.hostname !== "localhost")) requests.push(request.url());
    });
    await page.setViewportSize({ width, height });
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.getByText("Demo, fake data. Nothing here can be changed.")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
    expect(requests).toEqual([]);
  });
}

test("[AC-SET-10.15] the demo menu has exactly Home, Giving, Health and Car, and other addresses lead back to its Home screen", { tag: "@AC-SET-10.15" }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/demo");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Home", "Giving", "Health", "Car"]);
  for (const path of ["/demo/settings", "/demo/groceries", "/demo/login", "/demo/settings/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/demo");
  }
});

test("[AC-SET-10.8][AC-SET-10.10][AC-SET-10.11] Home shows the This week card, and Health shows the weekly workout chart with its goal and the weight and workouts chart, on made-up data", { tag: ["@AC-SET-10.8", "@AC-SET-10.10", "@AC-SET-10.11"] }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/demo");
  await expect(page.getByRole("heading", { name: "This week", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Workouts this week" })).toBeVisible();
  await page.goto("/demo/health");
  await expect(page.getByRole("heading", { name: "Weekly workouts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Weight and workouts" })).toBeVisible();
  await expect(page.getByRole("img", { name: /workouts/i }).first()).toBeVisible();
  await expect(page.getByRole("spinbutton").or(page.getByRole("textbox")).first()).toHaveValue("3"); // the goal line
});

test("[AC-SET-10.12][AC-SET-10.13] Car shows the service gaps chart and the cost charts on made-up services", { tag: ["@AC-SET-10.12", "@AC-SET-10.13"] }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/demo/car/maintenance");
  await expect(page.getByRole("heading", { name: "Gaps between visits" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Costs" })).toBeVisible();
  await expect(page.getByRole("img").first()).toBeVisible();
});

test("[AC-SET-10.14] pressing a save button in the demo shows the note, sends nothing, and changes nothing", { tag: "@AC-SET-10.14" }, async ({ page }) => {
  const api: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api")) api.push(request.url());
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/demo/car/log");
  const before = await page.getByText(/Last reading:/).innerText();
  await page.getByLabel("Odometer reading").fill("99999");
  await page.getByRole("button", { name: "Save reading" }).click();
  await expect(page.getByRole("status").filter({ hasText: "This is a demo with made-up data. Request access to log your own." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Request access" }).first()).toHaveAttribute("href", "/request-access");
  await page.reload();
  expect(await page.getByText(/Last reading:/).innerText()).toBe(before);
  expect(api).toEqual([]);
});

test("[AC-SET-10.14] the note can be dismissed, and the keyboard reaches it", { tag: "@AC-SET-10.14" }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/demo/car/log");
  await page.getByLabel("Odometer reading").fill("60000");
  await page.keyboard.press("Enter");
  const note = page.getByRole("status").filter({ hasText: "This is a demo with made-up data" });
  await expect(note).toBeVisible();
  await note.getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");
  await expect(note).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-10.3][AC-SET-10.14] the four demo screens and the note pass the contrast and accessibility scan in ${scheme} mode`, { tag: ["@AC-SET-10.3", "@AC-SET-10.14"] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" }); // no fades, so the scan never sees a colour half-way
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const path of SCREENS) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
    }
    await page.goto("/demo/car/log");
    await page.getByLabel("Odometer reading").fill("60000");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "made-up data" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
