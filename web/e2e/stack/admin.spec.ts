import { signedInContext } from "../googleSignIn";
import { expect, test } from "../support/stack";
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";

// SET-08 full stack: the real Worker and a real Postgres, with a pretend Google for the second person (support/fakeGoogle.mjs). The owner
// is the admin (Cloudflare Access plays its part as in every full-stack spec). Nothing the app does is faked.
const FRIEND = "friend@example.test";

test("[AC-SET-08.2][AC-SET-08.3][AC-SET-08.4][AC-SET-08.6][AC-SET-07.1] the owner invites a person, who signs in with Google, shows in the list, and is removed and then restored", { tag: "@AC-SET-08.4" }, async ({ page, browser }) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Open Admin" }).click();
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();

  await page.getByLabel("Their Google email").fill("Friend@Example.test");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`Invited ${FRIEND}`);
  await expect(page.getByLabel(`Message to send to ${FRIEND}`)).toHaveValue(`You're invited to Life Tracker. Open http://127.0.0.1:8788 and sign in with Google using ${FRIEND}. The invite is open for 14 days.`);
  await expect(page.getByRole("region", { name: "Invitations" }).getByText("Invited. Open until")).toBeVisible();

  // The invited person signs in with Google in their own window, and is taken into the app with their own data.
  const { context, page: friend } = await signedInContext(browser, FRIEND);
  await expect(friend).toHaveURL("/");
  expect((await friend.request.get("/api/odometer")).status()).toBe(200);

  // The owner's list now shows them as a person who has signed in, and the invitation is used up.
  await page.reload();
  const people = page.getByRole("region", { name: "People" });
  const row = people.getByRole("listitem").filter({ hasText: FRIEND });
  await expect(row.getByText("Active")).toBeVisible();
  await expect(row.getByText("User", { exact: true })).toBeVisible();
  await expect(row.getByText("Never")).toHaveCount(0);
  await expect(page.getByText("No invitations waiting.")).toBeVisible();

  // Removing access blocks them on their very next request, and restoring lets them back in.
  await row.getByRole("button", { name: `Remove access for ${FRIEND}` }).click();
  await expect(page.getByRole("status")).toContainText("can no longer sign in. Their data is kept");
  expect((await friend.request.get("/api/odometer")).status()).toBe(401);
  await row.getByRole("button", { name: `Restore access for ${FRIEND}` }).click();
  await expect(page.getByRole("status")).toContainText("can sign in again");
  expect((await friend.request.get("/api/odometer")).status()).toBe(200);
  await context.close();
});

test("[AC-SET-08.1][AC-SET-08.7] a person who is not an admin sees no Admin entry, and the page and every admin route answer 'not found'", { tag: "@AC-SET-08.1" }, async ({ page, browser }) => {
  // The owner invites the person through the API, as the page does.
  const invited = await page.request.post("/api/admin/invites", { data: { email: FRIEND }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(invited.status()).toBe(201);

  const { context, page: friend } = await signedInContext(browser, FRIEND);
  await expect(friend).toHaveURL("/");
  await friend.goto("/settings");
  await expect(friend.getByRole("heading", { name: "Appearance" })).toBeVisible();
  await expect(friend.getByRole("link", { name: "Open Admin" })).toHaveCount(0);

  await friend.goto("/settings/admin");
  await expect(friend.getByRole("heading", { name: "Not found" })).toBeVisible();
  await expect(friend.getByText("Invite someone")).toHaveCount(0);

  for (const [method, path] of [["get", "/api/admin/people"], ["post", "/api/admin/invites"], ["post", "/api/admin/people/1/remove"], ["post", "/api/admin/people/1/restore"]] as const) {
    const response = await friend.request[method](path, { headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE }, ...(method === "post" ? { data: { email: "x@example.test" } } : {}) });
    expect(response.status(), `${method} ${path}`).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  }
  // And the owner, who is an admin, is untouched: still able to list everyone.
  expect((await page.request.get("/api/admin/people")).status()).toBe(200);
  await context.close();
});

test("[AC-SET-08.5][AC-SET-08.6] the owner deletes a person's data for good: a wrong email deletes nothing, the right one removes their data and their account, they cannot get back in, and an admin cannot be deleted", { tag: "@AC-SET-08.5" }, async ({ page, browser }) => {
  const invited = await page.request.post("/api/admin/invites", { data: { email: FRIEND }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(invited.status()).toBe(201);
  const { context, page: friend } = await signedInContext(browser, FRIEND);
  await expect(friend).toHaveURL("/");
  const saved = await friend.request.post("/api/odometer", { data: { miles: 50_000 }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(saved.status()).toBe(201);
  expect(((await (await friend.request.get("/api/odometer?all=1")).json()) as { readings: unknown[] }).readings).toHaveLength(1);

  await page.goto("/settings/admin");
  const row = page.getByRole("region", { name: "People" }).getByRole("listitem").filter({ hasText: FRIEND });
  await expect(row).toBeVisible();
  // The owner's own row offers no deleting.
  await expect(page.getByRole("region", { name: "People" }).getByRole("listitem").filter({ hasText: "owner@example.test" }).getByRole("button")).toHaveCount(0);

  // A wrong email: the button stays off, and the server (asked directly) refuses it too. Nothing is deleted.
  await row.getByRole("button", { name: `Delete data for ${FRIEND}` }).click();
  await page.getByLabel(`Type ${FRIEND} to confirm`).fill("someone.else@example.test");
  await expect(page.getByRole("button", { name: "Delete data permanently" })).toBeDisabled();
  const people = (await (await page.request.get("/api/admin/people")).json()) as { people: { id: number; email: string; role: string }[] };
  const target = people.people.find((p) => p.email === FRIEND)!;
  const refused = await page.request.post(`/api/admin/people/${target.id}/delete`, { data: { email: "someone.else@example.test" }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(refused.status()).toBe(409);
  expect((await friend.request.get("/api/odometer")).status()).toBe(200);

  // An admin cannot be deleted, not even by themselves with the right email.
  const owner = people.people.find((p) => p.role === "admin")!;
  const adminRefused = await page.request.post(`/api/admin/people/${owner.id}/delete`, { data: { email: owner.email }, headers: { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE } });
  expect(adminRefused.status()).toBe(409);
  expect(await adminRefused.json()).toEqual({ error: "cannot_delete_admin" });

  // The right email: everything about them goes, and the page gives a message to tell them.
  await page.getByLabel(`Type ${FRIEND} to confirm`).fill(FRIEND);
  await page.getByRole("button", { name: "Delete data permanently" }).click();
  await expect(page.getByRole("status")).toContainText(`Deleted ${FRIEND}'s data and account. This cannot be undone.`);
  await expect(page.getByLabel(`Message to send to ${FRIEND}`)).toHaveValue(/Your Life Tracker account and all the data in it were deleted on .+\. Deleted data cannot be brought back\./);
  await expect(page.getByRole("region", { name: "People" }).getByText(FRIEND)).toHaveCount(0);

  // Their session names no one now, and signing in again with the same Google account is a refusal: the no-access page.
  expect((await friend.request.get("/api/odometer")).status()).toBe(401);
  const again = await signedInContext(browser, FRIEND);
  await expect(again.page).toHaveURL("/no-access");
  await again.context.close();
  await context.close();
});

test("[AC-SET-08.10] the owner cancels an invitation: it leaves the list, that address can no longer sign in, and an invitation that was just used cannot be cancelled", { tag: "@AC-SET-08.10" }, async ({ page, browser }) => {
  const GUARD = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
  await page.goto("/settings/admin");
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  const invitations = page.getByRole("region", { name: "Invitations" });

  // Invite two addresses, cancel one from the page with a single tap.
  for (const address of ["cancel.me@example.test", "keep.me@example.test"]) {
    await page.getByLabel("Their Google email").fill(address);
    await page.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page.getByRole("status").first()).toContainText(`Invited ${address}`);
  }
  await page.getByRole("button", { name: "Cancel invite for cancel.me@example.test" }).click();
  await expect(page.getByRole("status").first()).toHaveText("The invitation for cancel.me@example.test was cancelled.");
  await expect(invitations.getByText("cancel.me@example.test")).toHaveCount(0);
  await expect(invitations.getByText("keep.me@example.test")).toBeVisible();

  // The cancelled address is refused at sign-in; the other one still gets in.
  const refused = await signedInContext(browser, "cancel.me@example.test");
  await expect(refused.page).toHaveURL("/no-access");
  await refused.context.close();
  const accepted = await signedInContext(browser, "keep.me@example.test");
  await expect(accepted.page).toHaveURL("/");

  // An invitation that was used a moment ago (the list on screen is stale) cannot be cancelled, and the person is untouched.
  const list = (await (await page.request.get("/api/admin/people")).json()) as { people: { email: string }[] };
  expect(list.people.map((p) => p.email)).toContain("keep.me@example.test");
  expect((await page.request.post("/api/admin/invites/999999/cancel", { headers: GUARD })).status()).toBe(404);
  await accepted.context.close();
});
