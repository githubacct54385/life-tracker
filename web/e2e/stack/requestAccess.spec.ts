import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { expect, test } from "../support/stack";
import { fakeTurnstile } from "../requestAccessSupport";

// SET-05 full stack: the real Worker and a real Postgres. A signed-out visitor asks for access through the page, the owner (Cloudflare Access)
// sees the request, approves it, and the person is then invited. The bot check is a pretend Turnstile (support/fakeGoogle.mjs) that says yes
// only to one token; the page loads a pretend Turnstile script. Nothing the app does is faked.
const guard = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };

test("[AC-SET-05.1][AC-SET-05.2][AC-SET-05.3][AC-SET-05.6] a visitor asks for access, the owner approves it into an invitation, and a wrong bot check or a second ask changes nothing", { tag: "@AC-SET-05.6" }, async ({ page, browser }) => {
  const visitor = await browser.newContext({ baseURL: "http://127.0.0.1:8788" });
  const ask = await visitor.newPage();
  await fakeTurnstile(ask, "e2e-human");
  await ask.goto("/no-access");
  await ask.getByRole("link", { name: "Request access" }).click();
  await expect(ask).toHaveURL("/request-access");
  await ask.getByLabel("Your email").fill("Asker@Example.test");
  await ask.getByLabel(/Message/).fill("A friend sent me the link.");
  await ask.getByRole("button", { name: "Send request" }).click();
  await expect(ask.getByRole("status")).toContainText("Thank you.");

  // The same thing again, and an address that already has access (the owner), give the same answer.
  for (const email of ["asker@example.test", "owner@example.test"]) {
    const again = await ask.request.post("/api/access-requests", { data: { email, message: "", token: "e2e-human" }, headers: guard });
    expect(again.status(), email).toBe(202);
    expect(await again.json()).toEqual({ received: true });
  }
  // A token the check does not accept stores nothing.
  const bad = await ask.request.post("/api/access-requests", { data: { email: "bot@example.test", message: "", token: "nope" }, headers: guard });
  expect(bad.status()).toBe(400);
  await visitor.close();

  // The owner sees exactly one request, and the visitor could not read it.
  const list = (await (await page.request.get("/api/admin/requests")).json()) as { requests: { id: number; email: string; message: string }[] };
  expect(list.requests.map((r) => r.email)).toEqual(["asker@example.test"]);
  expect(list.requests[0]!.message).toBe("A friend sent me the link.");
  await page.goto("/settings");
  await expect(page.getByText("1 request for access waiting")).toBeVisible();
  await page.goto("/settings/admin");
  await page.getByRole("button", { name: "Approve the request from asker@example.test" }).click();
  await expect(page.getByRole("status").first()).toContainText("Approved asker@example.test");
  const people = (await (await page.request.get("/api/admin/people")).json()) as { invites: { email: string }[] };
  expect(people.invites.map((i) => i.email)).toContain("asker@example.test");
  expect(((await (await page.request.get("/api/admin/requests")).json()) as { requests: unknown[] }).requests).toEqual([]);
});

test("[AC-SET-05.5][AC-SET-10.5] a signed-out visitor can reach only the request routes, and the admin routes refuse them", { tag: ["@AC-SET-05.5", "@AC-SET-10.5"] }, async ({ browser }) => {
  const visitor = await browser.newContext({ baseURL: "http://127.0.0.1:8788" });
  const api = visitor.request;
  expect((await api.get("/api/access-requests/form")).status()).toBe(200);
  for (const path of ["/api/admin/requests", "/api/admin/people", "/api/me", "/api/odometer"]) expect((await api.get(path)).status(), path).toBe(401);
  expect((await api.post("/api/admin/requests/1/approve", { headers: guard })).status()).toBe(401);
  expect((await api.post("/api/access-requests", { data: { email: "x@example.test", message: "", token: "e2e-human" } })).status()).toBe(403); // no custom header
  await visitor.close();
});

test("[AC-SET-05.4] the request is refused with 429 once 50 are waiting", { tag: "@AC-SET-05.4" }, async ({ page }) => {
  const before = ((await (await page.request.get("/api/admin/requests")).json()) as { requests: unknown[] }).requests.length;
  for (let i = before; i < 50; i++) expect((await page.request.post("/api/access-requests", { data: { email: `bulk${i}@example.test`, message: "", token: "e2e-human" }, headers: guard })).status()).toBe(202);
  const full = await page.request.post("/api/access-requests", { data: { email: "one.too.many@example.test", message: "", token: "e2e-human" }, headers: guard });
  expect(full.status()).toBe(429);
  const list = ((await (await page.request.get("/api/admin/requests")).json()) as { requests: { id: number }[] }).requests;
  expect(list).toHaveLength(50);
  for (const r of list) await page.request.post(`/api/admin/requests/${r.id}/decline`, { headers: guard }); // leave nothing behind for the other tests
});
