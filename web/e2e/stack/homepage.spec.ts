import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { signedInContext } from "../googleSignIn";
import { expect, test } from "../support/stack";

// SET-10 full stack: the real Worker and a real Postgres. A visitor with no session sees the homepage at the main address and is sent to the
// login page from an app page; a signed-in person sees the app at the main address. Nothing the app does is faked.
test("[AC-SET-10.1][AC-SET-10.4] a visitor sees the homepage with no data and no app navigation, and the buttons lead where they say", { tag: "@AC-SET-10.1" }, async ({ browser }) => {
  const visitor = await browser.newContext({ baseURL: "http://127.0.0.1:8788" });
  const page = await visitor.newPage();
  const api: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) api.push(path);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Life Tracker", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page).toHaveURL("/"); // not sent to the login page
  expect(api).toEqual(["/api/me"]); // the one "who is signed in?" question, and nothing else
  await expect(page.getByRole("link", { name: "Try the demo" })).toHaveAttribute("href", "/demo");
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/login");
  await page.getByRole("link", { name: "Back to the homepage" }).click();
  await expect(page.getByRole("link", { name: "Request access" })).toBeVisible();
  await page.getByRole("link", { name: "Request access" }).click();
  await expect(page).toHaveURL("/request-access");
  await visitor.close();
});

test("[AC-SET-10.4] a visitor who opens an app page is taken to the login page", { tag: "@AC-SET-10.4" }, async ({ browser }) => {
  const visitor = await browser.newContext({ baseURL: "http://127.0.0.1:8788" });
  const page = await visitor.newPage();
  await page.goto("/car");
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();
  await visitor.close();
});

test("[AC-SET-10.4] a signed-in person at the main address sees the app, not the homepage", { tag: "@AC-SET-10.4" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Try the demo" })).toHaveCount(0);
});

test("[AC-SET-10.4] a person signed in with Google sees the app at the main address too", { tag: "@AC-SET-10.4" }, async ({ browser, page }) => {
  expect((await page.request.post("/api/admin/invites", { data: { email: "homepage.person@example.test" }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } })).status()).toBe(201);
  const { context, page: person } = await signedInContext(browser, "homepage.person@example.test");
  await person.goto("/");
  await expect(person.getByRole("navigation", { name: "Main" })).toBeVisible();
  await context.close();
});
