import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import type { Page } from "@playwright/test";
import { APP_URL, microsoftContext, signedInContext } from "../googleSignIn";
import { expect, test } from "../support/stack";

// SET-11 full stack: the real Worker and a real Postgres, with a pretend Microsoft and a pretend Google (support/fakeGoogle.mjs) that check what the
// real ones check. The owner (Cloudflare Access) invites people; each person is a visitor with no Access token at all. Nothing the app does is faked.
const GUARD = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
const WORK_TENANT = "11111111-2222-3333-4444-555555555555";

const people = async (owner: Page) => ((await (await owner.request.get("/api/admin/people")).json()) as { people: { id: number; email: string }[] }).people;
const invite = async (owner: Page, email: string) => expect((await owner.request.post("/api/admin/invites", { data: { email }, headers: GUARD })).status()).toBe(201);

test("[AC-SET-11.1][AC-SET-11.3][AC-SET-11.5][AC-SET-11.9] a person with a Microsoft account signs in from the login page and uses the app, and the retry loop works every time: delete their data, invite again, sign in again", { tag: "@AC-SET-11.3" }, async ({ page, browser }) => {
  const ADDRESS = "ms.person@example.test";
  // The login page offers both ways in, with nothing else added.
  const visitor = await (await browser.newContext({ baseURL: APP_URL })).newPage();
  await visitor.goto("/login");
  await expect(visitor.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Sign in with Microsoft" })).toHaveAttribute("href", "/api/auth/microsoft/start");
  await expect(visitor.getByRole("link")).toHaveCount(3); // Google, Microsoft, and the way back to the homepage
  await visitor.context().close();

  for (let round = 1; round <= 2; round++) {
    await invite(page, ADDRESS);
    // Microsoft writes the address in capitals: it still matches the invitation. The button takes them to Microsoft (the pretend one) and back into the app.
    await fetch("http://127.0.0.1:9097/__next-ms", { method: "POST", body: JSON.stringify({ email: ADDRESS.toUpperCase() }) });
    const context = await browser.newContext({ baseURL: APP_URL });
    const person = await context.newPage();
    await person.goto("/login");
    await person.getByRole("link", { name: "Sign in with Microsoft" }).click();
    await expect(person).toHaveURL("/");
    await expect(person.getByRole("navigation", { name: "Main" })).toBeVisible();
    await person.goto("/car/log");
    await person.getByLabel("Odometer reading").fill(`5${round}000`);
    await person.getByRole("button", { name: "Save reading" }).click();
    await expect(person.getByRole("status").filter({ hasText: `Saved 5${round},000 mi` })).toBeVisible();
    // Settings says who they are signed in as: their own address in lower case (Microsoft wrote capitals), and no "(owner)".
    await person.goto("/settings");
    await expect(person.getByRole("region", { name: "Account" })).toContainText(`Signed in as ${ADDRESS}`);
    await expect(person.getByRole("region", { name: "Account" })).not.toContainText("(owner)");
    expect((await context.cookies()).map((c) => [c.name, c.httpOnly, c.secure, c.sameSite])).toEqual([["lt_session", true, true, "Lax"]]);

    // The owner sees one person with that address, then deletes their data for good, which ends their session.
    const row = (await people(page)).filter((p) => p.email === ADDRESS);
    expect(row).toHaveLength(1);
    expect((await page.request.post(`/api/admin/people/${row[0]!.id}/delete`, { data: { email: ADDRESS }, headers: GUARD })).status()).toBe(200);
    expect((await person.request.get("/api/odometer")).status()).toBe(401);
    expect((await people(page)).some((p) => p.email === ADDRESS)).toBe(false);
    await context.close();
  }
});

test("[AC-SET-11.2][AC-SET-11.3] a work or school account, a token with no email, and an address nobody invited all end at 'No access' with the same words, and nothing is created", { tag: "@AC-SET-11.2" }, async ({ page, browser }) => {
  await invite(page, "ms.invited.work@example.test");
  const refused = [
    { email: "ms.invited.work@example.test", tid: WORK_TENANT }, // invited, but a work account
    { omitEmail: true }, // no email in the token
    { email: "ms.nobody.invited@example.test" }, // a personal account nobody invited
  ];
  const seen: string[] = [];
  for (const account of refused) {
    const { context, page: attempt } = await microsoftContext(browser, account);
    await expect(attempt).toHaveURL("/no-access");
    seen.push(await attempt.getByRole("main").innerText());
    expect((await context.cookies()).some((c) => c.name === "lt_session")).toBe(false);
    expect((await attempt.request.get("/api/odometer")).status()).toBe(401);
    await context.close();
  }
  expect(new Set(seen).size).toBe(1); // the same words for every reason
  const emails = (await people(page)).map((p) => p.email);
  expect(emails).not.toContain("ms.nobody.invited@example.test");
  expect(emails).not.toContain("ms.invited.work@example.test"); // the invitation is still waiting, nobody was made
});

test("[AC-SET-11.4] the same address through Google and through Microsoft is one person, with one row in the Admin list", { tag: "@AC-SET-11.4" }, async ({ page, browser }) => {
  const ADDRESS = "both.ways@example.test";
  await invite(page, ADDRESS);
  const byGoogle = await signedInContext(browser, ADDRESS);
  await expect(byGoogle.page).toHaveURL("/");
  expect((await byGoogle.page.request.post("/api/odometer", { data: { miles: 50_300 }, headers: GUARD })).status()).toBe(201);
  const byMicrosoft = await microsoftContext(browser, { email: ADDRESS });
  await expect(byMicrosoft.page).toHaveURL("/");
  // The Microsoft session sees what the Google session saved: it is the same person.
  const readings = (await (await byMicrosoft.page.request.get("/api/odometer?all=1")).json()) as { readings: { miles: number }[] };
  expect(readings.readings.map((r) => r.miles)).toContain(50_300);
  expect((await people(page)).filter((p) => p.email === ADDRESS)).toHaveLength(1);
  await byGoogle.context.close();
  await byMicrosoft.context.close();
});
