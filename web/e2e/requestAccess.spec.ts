import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { OWNER, signInAs } from "./signIn";
import { fakeTurnstile } from "./requestAccessSupport";

// SET-05: the request-access page and the Admin list of requests in a real browser at every width and in both themes. The API edge is faked.
// What a request does is proven in unit tests and in e2e/stack/requestAccess.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function open(page: Page) {
  await fakeTurnstile(page, "pass");
  await page.route("**/api/access-requests/form", (r) => r.fulfill({ json: { available: true, siteKey: "k" } }));
  await page.route("**/api/access-requests", (r) => r.fulfill({ status: 202, json: { received: true } }));
}

test("[AC-SET-05.8] the request page fits at 360, 768 and 1280 px, with and without the answer showing, and its controls are big enough to tap", { tag: "@AC-SET-05.8" }, async ({ page }) => {
  await open(page);
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    await page.goto("/request-access");
    await expect(page.getByRole("heading", { name: "Request access", exact: true })).toBeVisible();
    expect(await overflow(page), `form at ${width}px`).toBeLessThanOrEqual(0);
    expect((await page.getByRole("button", { name: "Send request" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByLabel("Your email").fill("a.visitor.with.a.fairly.long.address@example.test");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByRole("status")).toContainText("Thank you.");
    expect(await overflow(page), `answer at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test("[AC-SET-05.8] the whole request can be made with the keyboard alone", { tag: "@AC-SET-05.8" }, async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/request-access");
  await page.getByLabel("Your email").focus();
  await page.keyboard.type("someone@example.test");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(/Message/)).toBeFocused();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send request" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Thank you.");
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-05.8] the request page and the Admin requests pass the contrast and accessibility scan in ${scheme} mode`, { tag: "@AC-SET-05.8" }, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" }); // no fades, so the scan never sees a colour half-way
    await open(page);
    await page.goto("/request-access");
    await expect(page.getByLabel("Your email")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.route("**/api/admin/requests", (r) => r.fulfill({ json: { requests: [{ id: 1, email: "curious.visitor@example.test", message: "A friend told me about this.", createdAt: "2026-12-01T10:00:00.000Z" }] } }));
    await signInAs(context, OWNER);
    await page.goto("/settings/admin");
    await expect(page.getByRole("heading", { name: "Requests for access" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
