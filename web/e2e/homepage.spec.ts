import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// SET-10: the public homepage and the login page in a real browser at every width and in both themes. The API edge is faked: the visitor is
// signed out (the "who is signed in?" check answers 401). What each button leads to is proven in unit tests and e2e/stack/homepage.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const asVisitor = (page: Page) => page.route("**/api/me", (r) => r.fulfill({ status: 401, json: { error: "unauthorized" } }));

test("[AC-SET-10.6] the homepage and the login page fit at 360, 768 and 1280 px with nothing scrolling sideways, and their buttons are big enough to tap", { tag: "@AC-SET-10.6" }, async ({ page }) => {
  await asVisitor(page);
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Try the demo" })).toBeVisible();
    expect(await overflow(page), `homepage at ${width}px`).toBeLessThanOrEqual(0);
    for (const name of ["Try the demo", "Sign in", "Request access"]) expect((await page.getByRole("link", { name, exact: true }).boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
    await page.goto("/login");
    await expect(page.getByRole("link", { name: "Back to the homepage" })).toBeVisible();
    expect(await overflow(page), `login at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test("[AC-SET-10.6] the homepage can be used with the keyboard alone, in reading order", { tag: "@AC-SET-10.6" }, async ({ page }) => {
  await asVisitor(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Try the demo" })).toBeVisible(); // the page appears once the "who is signed in?" check has answered
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Try the demo" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Request access" })).toBeFocused();
  await page.getByRole("link", { name: "Sign in", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/login");
  await page.getByRole("link", { name: "Back to the homepage" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Life Tracker" })).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-10.6] the homepage and the login page pass the contrast and accessibility scan in ${scheme} mode`, { tag: "@AC-SET-10.6" }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" }); // no fades, so the scan never sees a colour half-way
    await asVisitor(page);
    for (const [path, heading] of [["/", "Life Tracker"], ["/login", "Sign in to your account"]] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
    }
  });
}
