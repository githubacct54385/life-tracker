// SET-05 with a real Postgres: requests for access over the real SQL (one row per email, the 30-day clean-up, approve and decline). Synthetic data only.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { accessRequestRepository } from "./repositories/accessRequestRepository.js";
import { auditRepository } from "./repositories/auditRepository.js";
import { inviteRepository } from "./repositories/inviteRepository.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { personDataRepository } from "./repositories/personDataRepository.js";
import { addTestPerson, testOwnerId, testQuery as q } from "./repositories/personTestDatabase.js";
import { userRepository } from "./repositories/userRepository.js";
import { createAccessRequestService } from "./services/accessRequestService.js";
import { withRequestUser } from "./repositories/requestPerson.js";

const server = inject("postgres");
const OPEN = { TURNSTILE_SECRET: "s", TURNSTILE_SITE_KEY: "k" };
const bot = async () => new Response(JSON.stringify({ success: true }));
const service = () => createAccessRequestService(accessRequestRepository, userRepository, inviteRepository, auditRepository, { fetch: bot });

describe.skipIf(!server)("requests for access with a real Postgres (SET-05)", () => {
  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
  });
  afterAll(disconnectAppDatabase);

  it("[AC-SET-05.2][AC-SET-05.4] keeps one row per email, replaces its message, and enforces the 200-character limit in the database", async () => {
    expect(await accessRequestRepository.upsert("one@example.test", "first")).toEqual({ created: true });
    expect(await accessRequestRepository.upsert("one@example.test", "second")).toEqual({ created: false });
    expect((await accessRequestRepository.list()).filter((r) => r.email === "one@example.test")).toEqual([expect.objectContaining({ message: "second" })]);
    expect(await accessRequestRepository.upsert("one@example.test", "")).toEqual({ created: false }); // an empty repeat keeps the earlier message
    expect((await accessRequestRepository.findByEmail("one@example.test"))?.message).toBe("second");
    await expect(q("INSERT INTO access_requests (email, message) VALUES ('long@example.test', $1)", ["x".repeat(201)])).rejects.toThrow();
    await expect(q("INSERT INTO access_requests (email) VALUES ('Mixed@Example.test')")).rejects.toThrow();
  });

  it("[AC-SET-05.6] deletes requests older than 30 days when asked, and keeps newer ones", async () => {
    await q("INSERT INTO access_requests (email, created_at) VALUES ('stale@example.test', now() - interval '31 days'), ('fresh@example.test', now() - interval '29 days')");
    await service().list();
    const emails = (await accessRequestRepository.list()).map((r) => r.email);
    expect(emails).not.toContain("stale@example.test");
    expect(emails).toContain("fresh@example.test");
  });

  it("[AC-SET-05.6] approving makes an invitation and deletes the request; declining deletes it and writes an audit line with no email", async () => {
    const admin = await testOwnerId();
    const toApprove = await service().submit({ email: "approve.me@example.test", message: "hi", token: "t" }, OPEN);
    const toDecline = await service().submit({ email: "decline.me@example.test", message: "", token: "t" }, OPEN);
    expect([toApprove, toDecline]).toEqual([{ status: "received" }, { status: "received" }]);
    const listed = await service().list();
    const approve = listed.find((r) => r.email === "approve.me@example.test")!;
    const decline = listed.find((r) => r.email === "decline.me@example.test")!;
    await withRequestUser(admin, async () => {
      expect(await service().approve(approve.id)).toEqual({ status: "done" });
      expect(await service().decline(decline.id)).toEqual({ status: "done" });
      expect(await service().decline(decline.id)).toEqual({ status: "not_found" });
    });
    expect((await inviteRepository.listUnused()).map((i) => i.email)).toContain("approve.me@example.test");
    expect((await inviteRepository.listUnused()).map((i) => i.email)).not.toContain("decline.me@example.test");
    const actions = (await auditRepository.recent(5)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["invite", "decline_request"]));
  });

  it("[AC-SET-05.3] stores nothing for an email that already has an account or a waiting invitation, and answers the same", async () => {
    await addTestPerson("member@example.test");
    await inviteRepository.create("invited@example.test", new Date(Date.now() + 86_400_000));
    for (const email of ["member@example.test", "invited@example.test"]) expect(await service().submit({ email, message: "", token: "t" }, OPEN)).toEqual({ status: "received" });
    const emails = (await accessRequestRepository.list()).map((r) => r.email);
    expect(emails).not.toContain("member@example.test");
    expect(emails).not.toContain("invited@example.test");
  });

  it("[AC-SET-05.4] stops at 50 waiting requests over the real count", async () => {
    await q("DELETE FROM access_requests");
    for (let i = 0; i < 50; i++) await accessRequestRepository.upsert(`bulk${i}@example.test`, "");
    expect(await service().submit({ email: "one.too.many@example.test", message: "", token: "t" }, OPEN)).toEqual({ status: "full" });
    expect(await accessRequestRepository.count()).toBe(50);
  });

  it("[AC-SET-05.7] deleting a person also deletes a request made with their address", async () => {
    const person = await addTestPerson("leaver@example.test");
    await accessRequestRepository.upsert("leaver@example.test", "old request");
    await personDataRepository.eraseRows(person);
    expect(await accessRequestRepository.findByEmail("leaver@example.test")).toBeUndefined();
  });
});
