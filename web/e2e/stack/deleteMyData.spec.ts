import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { signedInContext } from "../googleSignIn";
import { expect, test } from "../support/stack";

// SET-09 full stack: the real Worker and a real Postgres, with a pretend Google (support/fakeGoogle.mjs) for the person. The owner (Cloudflare
// Access) invites them. Nothing the app does is faked.
const FRIEND = "friend@example.test";
const guard = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
const today = () => new Date().toISOString().slice(0, 10);

test("[AC-SET-09.1][AC-SET-09.2][AC-SET-09.4][AC-SET-09.5][AC-SET-09.9] a person deletes all their own data: a wrong email deletes nothing, the right one ends their session on the 'Data deleted' page, and signing in again is refused", { tag: "@AC-SET-09.2" }, async ({ page, browser }) => {
  expect((await page.request.post("/api/admin/invites", { data: { email: FRIEND }, headers: guard })).status()).toBe(201);
  const { context, page: friend } = await signedInContext(browser, FRIEND);
  await expect(friend).toHaveURL("/");
  expect((await friend.request.post("/api/odometer", { data: { miles: 50_000 }, headers: guard })).status()).toBe(201);
  expect((await friend.request.post("/api/groceries", { data: { id: "11111111-1111-4111-8111-111111111111", name: "Milk", quantity: "", note: "", section: "Dairy and eggs" }, headers: guard })).status()).toBeLessThan(300);
  expect(((await (await friend.request.get("/api/groceries")).json()) as { items: unknown[] }).items).toHaveLength(1);

  await friend.goto("/settings");
  await friend.getByRole("button", { name: "Delete my data", exact: true }).click();
  const form = friend.getByRole("form", { name: "Confirm deleting all my data" });
  await expect(form).toContainText("cannot be undone");
  await expect(form.getByRole("link", { name: "Read the privacy note" })).toHaveAttribute("href", "/privacy");

  // Another person's email: refused, and nothing is deleted.
  await form.getByLabel("Type your Google email to confirm").fill("someone.else@example.test");
  await form.getByRole("button", { name: "Delete my data permanently" }).click();
  await expect(friend.getByRole("alert")).toHaveText("That is not the email of this account. Nothing was deleted.");
  expect((await friend.request.get("/api/odometer")).status()).toBe(200);

  // Their own email: everything goes, they are signed out, and the page says when.
  await form.getByLabel("Type your Google email to confirm").fill(FRIEND);
  await form.getByRole("button", { name: "Delete my data permanently" }).click();
  await expect(friend).toHaveURL(new RegExp(`/data-deleted\\?on=${today()}$`));
  await expect(friend.getByRole("heading", { name: "Data deleted" })).toBeVisible();
  await expect(friend.getByRole("status")).toContainText("This cannot be undone.");
  await expect(friend.getByRole("navigation")).toHaveCount(0);
  expect((await context.cookies()).find((c) => c.name === "lt_session")).toBeUndefined();
  expect((await friend.request.get("/api/odometer")).status()).toBe(401);

  // Signing in again with the same Google account is a refusal: no invitation and no account.
  await friend.getByRole("link", { name: "Go to the login page" }).click();
  await expect(friend).toHaveURL("/login");
  const again = await signedInContext(browser, FRIEND);
  await expect(again.page).toHaveURL("/no-access");
  await again.context.close();
  await context.close();

  // The owner's side: the person is gone from the Admin list.
  const people = (await (await page.request.get("/api/admin/people")).json()) as { people: { email: string }[] };
  expect(people.people.map((p) => p.email)).not.toContain(FRIEND);
});

test("[AC-SET-09.6][AC-SET-09.5] an admin has no 'Delete my data' button, and the server refuses it with a clear reason", { tag: "@AC-SET-09.6" }, async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Admin" })).toBeVisible(); // the role is known: this is an admin
  await expect(page.getByRole("button", { name: "Delete my data" })).toHaveCount(0);
  const refused = await page.request.post("/api/me/delete", { data: { email: "owner@example.test" }, headers: guard });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: "cannot_delete_admin" });
  expect((await page.request.get("/api/admin/people")).status()).toBe(200); // still there
});
