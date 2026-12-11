import { expect, test } from "@playwright/test";
import { OWNER, signInAs } from "./signIn";

// SET-02 polish: navigation icons, tab titles, loading placeholders and tappable tiles in a real browser.
// The API edge is faked with synthetic data (the end-to-end server has no database).
test("[AC-SET-02.8] each screen sets its own tab title and every navigation item shows an icon", { tag: "@AC-SET-02.8" }, async ({ page, context }) => {
  await signInAs(context, OWNER);
  for (const [path, title] of [["/", "Life Tracker"], ["/giving", "Giving · Life Tracker"], ["/groceries", "Groceries · Life Tracker"], ["/car", "Car · Life Tracker"], ["/settings", "Settings · Life Tracker"]] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
  }
  const icons = page.locator('nav[aria-label="Main"] a svg');
  await expect(icons.first()).toBeVisible();
  expect(await icons.count()).toBeGreaterThanOrEqual(5);
});

test("[AC-SET-02.9] a slow screen shows placeholder bars, not bare text", { tag: "@AC-SET-02.9" }, async ({ page, context }) => {
  const readings = [{ id: 2, date: new Date().toISOString().slice(0, 10), miles: 48_402 }, { id: 1, date: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10), miles: 48_190 }];
  await page.route("**/api/odometer?all=1", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return route.fulfill({ json: { readings } });
  });
  await page.route("**/api/**", (route) => (route.request().url().includes("/api/odometer") ? route.fallback() : route.fulfill({ json: { readings: [], gifts: [], contributions: [], entries: [] } })));
  await signInAs(context, OWNER);
  await page.goto("/");
  await expect(page.locator('section[aria-labelledby="tile-miles"] .lt-skeleton').first()).toBeVisible();
  await expect(page.locator('section[aria-labelledby="tile-miles"]').getByText("212 miles", { exact: true })).toBeVisible();
});

test("[AC-SET-02.10] tapping anywhere on a dashboard tile opens its screen", { tag: "@AC-SET-02.10" }, async ({ page, context }) => {
  await page.route("**/api/**", (route) => route.fulfill({ json: { gifts: [], contributions: [], entries: [], readings: [{ id: 2, date: new Date().toISOString().slice(0, 10), miles: 48_402 }, { id: 1, date: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10), miles: 48_190 }] } }));
  await signInAs(context, OWNER);
  await page.goto("/");
  const number = await page.locator('section[aria-labelledby="tile-miles"]').getByText("212 miles", { exact: true }).boundingBox();
  await page.mouse.click(number!.x + number!.width / 2, number!.y + number!.height / 2); // a tap on the number, not the title
  await expect(page).toHaveURL(/\/car\/stats$/);
});
