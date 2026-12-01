import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// SET-07 part 2: the login page and the no-access page in a real browser at every width and in both themes. They are for signed-out
// people, so there is no sign-in here and nothing is faked: the pages make no call to the API. What the buttons do is proven in
// e2e/stack/signIn.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const PAGES = [
  { path: "/login", heading: "Sign in to your account", button: "Sign in with Google" },
  { path: "/login?unavailable=1", heading: "Sign in to your account", button: "Sign in with Google" },
  { path: "/no-access", heading: "No access", button: "Try another account" },
] as const;

test("[AC-SET-10.2][AC-SET-07.2] the login and no-access pages fit at 360, 768 and 1280 px with nothing scrolling sideways, and make no call to the API", { tag: ["@AC-SET-10.2"] }, async ({ page }) => {
  const api: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url());
  });
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    for (const { path, heading, button } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expect(page.getByRole("link", { name: button })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  expect(api).toEqual([]);
});

test("[AC-SET-10.2][AC-SET-07.2] the button can be reached with the keyboard alone and is big enough to tap", { tag: ["@AC-SET-10.2"] }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const { path, button } of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: button })).toBeVisible(); // wait for the page to be drawn before using the keyboard
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
    expect(focused, path).toBe(button);
    expect((await page.getByRole("link", { name: button }).boundingBox())!.height, path).toBeGreaterThanOrEqual(44);
  }
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-10.2][AC-SET-07.2] axe finds no WCAG problems on the login and no-access pages, in the ${scheme} theme`, { tag: ["@AC-SET-10.2"] }, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    for (const { path, heading } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(result.violations.map((v) => `${scheme} ${path}: ${v.id}: ${v.nodes[0]?.html.slice(0, 90)}`)).toEqual([]);
    }
  });
}
