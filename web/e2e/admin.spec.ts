import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { OWNER, signInAs } from "./signIn";

// SET-08: the Admin page in a real browser at every width and in both themes. The API edge is faked with synthetic people. What it does is
// proven in unit tests and in e2e/stack/admin.spec.ts; this checks the page fits, passes the contrast scan, and works from the keyboard.
const WIDTHS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

async function mock(page: Page) {
  const people = [
    { id: 1, email: "an.owner.with.a.rather.long.address@example.test", role: "admin", status: "active", joinedAt: iso(120), lastLoginAt: iso(0) },
    { id: 2, email: "sample.person@example.test", role: "user", status: "active", joinedAt: iso(30), lastLoginAt: iso(2) },
    { id: 3, email: "former.member@example.test", role: "user", status: "removed", joinedAt: iso(60), lastLoginAt: null },
  ];
  const invites = [
    { id: 1, email: "waiting.person@example.test", createdAt: iso(3), expiresAt: iso(-11), state: "open" },
    { id: 2, email: "late.person@example.test", createdAt: iso(30), expiresAt: iso(16), state: "expired" },
  ];
  await page.route("**/api/me", (r) => r.fulfill({ json: { role: "admin", email: "an.owner.with.a.rather.long.address@example.test" } }));
  await page.route("**/api/admin/people", (r) => r.fulfill({ json: { people, invites } }));
  await page.route("**/api/admin/people/*/delete", (r) => r.fulfill({ json: { deleted: true } }));
  await page.route("**/api/admin/invites", (r) => r.fulfill({ status: 201, json: { invite: { id: 9, email: "friend@example.test", createdAt: iso(0), expiresAt: iso(-14), state: "open" } } }));
}

test("[AC-SET-08.8] the Admin page fits at 360, 768 and 1280 px with nothing scrolling sideways, and shows people, invitations and the message to copy", { tag: ["@AC-SET-08.8"] }, async ({ page, context }) => {
  await mock(page);
  await signInAs(context, OWNER);
  for (const { width, height } of WIDTHS) {
    await page.setViewportSize({ width, height });
    await page.goto("/settings/admin");
    await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
    await expect(page.getByRole("region", { name: "People" }).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("region", { name: "Invitations" }).getByRole("listitem")).toHaveCount(2);
    await page.getByLabel("Their Google email").fill("friend@example.test");
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByLabel("Message to send to friend@example.test")).toBeVisible();
    await page.getByRole("button", { name: "Delete data for sample.person@example.test" }).click(); // the typed-email confirmation fits too
    await expect(page.getByRole("form", { name: "Confirm deleting the data of sample.person@example.test" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
  }
});

test("[AC-SET-08.8] every control on the Admin page can be reached and used with the keyboard alone", { tag: ["@AC-SET-08.8"] }, async ({ page, context }) => {
  await mock(page);
  await signInAs(context, OWNER);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/settings/admin");
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  const wanted = ["Their Google email", "Invite", "Remove access for sample.person@example.test", "Restore access for former.member@example.test", "Renew invite for waiting.person@example.test", "Invite again for late.person@example.test", "Delete data for sample.person@example.test", "Delete data for former.member@example.test"];
  const reached = new Set<string>();
  // The Invite button waits for something to be typed, so type first; then Tab through everything from the field.
  await page.getByLabel("Their Google email").fill("friend@example.test");
  await page.getByLabel("Their Google email").focus();
  for (let i = 0; i < 40 && reached.size < wanted.length; i++) {
    const name = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el?.getAttribute("aria-label") ?? (el as HTMLInputElement | null)?.labels?.[0]?.textContent?.trim() ?? el?.textContent?.trim() ?? "";
    });
    if (wanted.includes(name)) reached.add(name);
    await page.keyboard.press("Tab");
  }
  expect([...reached].sort()).toEqual([...wanted].sort());
  // Typing an email and pressing Enter sends the invite, with no mouse.
  await page.getByLabel("Their Google email").fill("friend@example.test");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Invited friend@example.test");
  // Deleting a person's data is also done without a mouse: open the confirmation, type their email, and press the button.
  await page.getByRole("button", { name: "Delete data for sample.person@example.test" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab"); // the confirmation opens right after the button, so the next stop is its field
  await expect(page.getByLabel("Type sample.person@example.test to confirm")).toBeFocused();
  await page.keyboard.type("sample.person@example.test");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Delete data permanently" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Deleted sample.person@example.test's data and account");
  // Each control is big enough to tap.
  for (const name of wanted.slice(1)) expect((await page.getByRole("button", { name }).first().boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
});

for (const scheme of ["light", "dark"] as const) {
  test(`[AC-SET-08.8] axe finds no WCAG problems on the Admin page, in the ${scheme} theme, with the people, invitations and message on screen`, { tag: ["@AC-SET-08.8"] }, async ({ page, context }) => {
    await mock(page);
    await signInAs(context, OWNER);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/settings/admin");
    await page.getByLabel("Their Google email").fill("friend@example.test");
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByLabel("Message to send to friend@example.test")).toBeVisible();
    await page.getByRole("button", { name: "Delete data for sample.person@example.test" }).click(); // with the confirmation open
    await expect(page.getByRole("form", { name: "Confirm deleting the data of sample.person@example.test" })).toBeVisible();
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(result.violations.map((v) => `${scheme}: ${v.id}: ${v.nodes[0]?.html.slice(0, 90)}`)).toEqual([]);
  });
}
