import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { APP_URL, GOOGLE_BASE, signedInContext } from "../googleSignIn";
import { OWNER } from "../signIn";
import { expect, test } from "../support/stack";

// SET-07 part 2, full stack: the login page and the button, the real Worker and a real Postgres, and a pretend Google (support/fakeGoogle.mjs)
// that checks what Google checks. The owner (Cloudflare Access) invites a person; the person is a visitor with no Access token at all.
const FRIEND = "friend@example.test";
const chooseGoogleAccount = (email: string) => fetch(`${GOOGLE_BASE}/__next`, { method: "POST", body: email });

test("[AC-SET-07.1][AC-SET-07.3][AC-SET-07.5][AC-SET-10.2] a signed-out visitor is sent to the login page, signs in with Google through the button, uses the app, and signs out", { tag: "@AC-SET-07.3" }, async ({ page, browser }) => {
  const invited = await page.request.post("/api/admin/invites", { data: { email: FRIEND }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(invited.status()).toBe(201);

  const context = await browser.newContext({ baseURL: APP_URL }); // no Cloudflare Access token: a visitor
  const visitor = await context.newPage();
  // Opening a page of the app while signed out ends up at the login page.
  await visitor.goto("/health");
  await expect(visitor).toHaveURL("/login");
  await expect(visitor.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();
  await expect(visitor.getByRole("navigation")).toHaveCount(0);

  // The button takes them to Google (the pretend one), and back into the app as themselves.
  await chooseGoogleAccount(FRIEND);
  await visitor.getByRole("link", { name: "Sign in with Google" }).click();
  await expect(visitor).toHaveURL("/");
  await visitor.goto("/health/weight");
  await visitor.getByLabel(/^Weight \(/).fill("172.4");
  await visitor.getByRole("button", { name: "Save weight" }).click();
  await expect(visitor.getByRole("status").filter({ hasText: "Saved 172.4 lb" })).toBeVisible();
  expect((await context.cookies()).map((c) => [c.name, c.httpOnly, c.secure, c.sameSite])).toEqual([["lt_session", true, true, "Lax"]]);

  // Sign out ends the session: the app no longer opens, and the login page is where it leads.
  await visitor.goto("/settings");
  await visitor.getByRole("link", { name: "Sign out" }).click();
  await visitor.waitForURL("**/cdn-cgi/access/logout"); // the session is ended first, then the Cloudflare Access sign-out (which is only a page here)
  await visitor.goto("/health");
  await expect(visitor).toHaveURL("/login");
  expect((await visitor.request.get("/api/weight")).status()).toBe(401);
  await context.close();
});

test("[AC-SET-07.2][AC-SET-07.5] a Google account that was not invited reaches the no-access page, gets no session, and sees no data", { tag: "@AC-SET-07.2" }, async ({ browser }) => {
  const context = await browser.newContext({ baseURL: APP_URL });
  const stranger = await context.newPage();
  await stranger.goto("/login");
  await chooseGoogleAccount("stranger@example.test");
  await stranger.getByRole("link", { name: "Sign in with Google" }).click();
  await expect(stranger).toHaveURL("/no-access");
  await expect(stranger.getByRole("heading", { name: "No access" })).toBeVisible();
  await expect(stranger.getByText("This Google account does not have access to Life Tracker.")).toBeVisible();
  expect(await context.cookies()).toEqual([]); // no session, and nothing else kept
  expect((await stranger.request.get("/api/weight")).status()).toBe(401);
  expect((await stranger.request.get("/api/admin/people")).status()).toBe(401);
  // The way back works: the same button, and Google (the pretend one) is asked again.
  await expect(stranger.getByRole("link", { name: "Try another account" })).toHaveAttribute("href", "/api/auth/google/start");
  await context.close();
});

test("[AC-SET-07.10] the owner can sign in with Google with no Cloudflare Access at all, as the same admin, and sees the Admin page", { tag: "@AC-SET-07.10" }, async ({ page, browser }) => {
  // The owner's person row exists already (the first request through Access made it); a window with no Access token signs in as that same address.
  expect((await page.request.get("/api/me")).status()).toBe(200);
  const { context, page: owner } = await signedInContext(browser, OWNER.email);
  await expect(owner).toHaveURL("/");
  await owner.goto("/settings");
  await expect(owner.getByRole("region", { name: "Account" })).toContainText(`Signed in as ${OWNER.email} (owner)`);
  await expect(owner.getByRole("link", { name: "Open Admin" })).toBeVisible();
  expect((await owner.request.get("/api/admin/people")).status()).toBe(200); // by the session alone: there is no Access token in this window
  expect((await context.cookies()).map((c) => c.name)).toEqual(["lt_session"]);
  await context.close();
});
