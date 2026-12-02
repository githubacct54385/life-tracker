import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { OWNER, signInAs } from "./signIn";

// SET-09: the "Delete my data" box in Settings, the "Data deleted" page and the Privacy page in a real browser at every width and in both
// themes. The API edge is faked. What deleting does is proven in unit tests and in e2e/stack/deleteMyData.spec.ts.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const PAGES = [
  { path: "/data-deleted?on=2026-12-02", heading: "Data deleted" },
  { path: "/privacy", heading: "Privacy" },
] as const;

async function asOrdinaryPerson(page: Page) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { role: "user", email: "an.invited.person.with.a.rather.long.address@example.test" } }));
  await page.route("**/api/me/delete", (r) => r.fulfill({ status: 409, json: { error: "confirmation_mismatch" } }));
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("[AC-SET-09.8] the Delete my data box fits at 360, 768 and 1280 px with nothing scrolling sideways, even with a refusal showing", { tag: ["@AC-SET-09.8"] }, async ({ page, context }) => {
  await asOrdinaryPerson(page);
  await signInAs(context, OWNER);
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    await page.goto("/settings");
    await page.getByRole("button", { name: "Delete my data", exact: true }).click();
    await page.getByLabel("Type your Google email to confirm").fill("someone.with.a.fairly.long.address@example.test");
    await page.getByRole("button", { name: "Delete my data permanently" }).click();
    await expect(page.getByRole("alert")).toContainText("Nothing was deleted");
    expect(await overflow(page), `${width}px`).toBeLessThanOrEqual(0);
  }
});

test("[AC-SET-09.8] the Data deleted and Privacy pages fit at every width, make no call to the API, and their buttons are big enough to tap", { tag: ["@AC-SET-09.8"] }, async ({ page }) => {
  const api: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) api.push(request.url());
  });
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    for (const { path, heading } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      expect(await overflow(page), `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  await page.goto("/data-deleted?on=2026-12-02");
  await expect(page.getByRole("status")).toHaveText("Your data was deleted on Dec 2, 2026. This cannot be undone.");
  expect((await page.getByRole("link", { name: "Go to the login page" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(api).toEqual([]);
});

test("[AC-SET-09.8] the whole delete flow can be done with the keyboard alone", { tag: ["@AC-SET-09.8"] }, async ({ page, context }) => {
  await asOrdinaryPerson(page);
  await signInAs(context, OWNER);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/settings");
  const open = page.getByRole("button", { name: "Delete my data", exact: true });
  await expect(open).toBeVisible();
  await open.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab"); // the privacy link inside the box
  await expect(page.getByRole("link", { name: "Read the privacy note" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Type your Google email to confirm")).toBeFocused();
  await page.keyboard.type("someone@example.test");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Delete my data permanently" })).toBeFocused();
  expect((await page.getByRole("button", { name: "Delete my data permanently" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-09.8] axe finds no WCAG problems on the Delete my data box, the Data deleted page and the Privacy page, in the ${scheme} theme`, { tag: ["@AC-SET-09.8"] }, async ({ page, context }) => {
    await asOrdinaryPerson(page);
    await signInAs(context, OWNER);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const scan = async (label: string) => {
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(result.violations.map((v) => `${scheme} ${label}: ${v.id}: ${v.nodes[0]?.html.slice(0, 90)}`)).toEqual([]);
    };
    await page.goto("/settings");
    await page.getByRole("button", { name: "Delete my data", exact: true }).click();
    await page.getByLabel("Type your Google email to confirm").fill("someone@example.test");
    await page.getByRole("button", { name: "Delete my data permanently" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await scan("settings");
    for (const { path, heading } of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await scan(path);
    }
  });
}
