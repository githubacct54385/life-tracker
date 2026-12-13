// The passes endpoints with an in-memory repository, so they run without Docker.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, TIME_ZONE_HEADER, type PassDetail, type PassSummary } from "@life-tracker/shared";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createGiftService } from "./services/giftService";
import { createMaintenanceService } from "./services/maintenanceService";
import { createOdometerService } from "./services/odometerService";
import { createPassesService } from "./services/passesService";
import { createLogger } from "./telemetry/logger";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens";
import { fakeGiftRepo } from "./testing/fakeGiftRepository";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository";
import { fakePassesRepo } from "./testing/fakePassesRepository";
import { fakePeople } from "./testing/fakePeople.js";
import { fakeRepo } from "./testing/fakeOdometerRepository";

// Synthetic passes only. "Now" is Sunday 2026-12-13, midday in Los Angeles.
const NOW = new Date("2026-12-13T20:00:00Z");
const LA = "America/Los_Angeles";
const SEAWORLD = {
  name: "Theme park 2026",
  billing: "yearly",
  startDate: "2026-12-01",
  endDate: null,
  renewedFromId: null,
  people: [
    { name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 },
    { name: "Kid", tier: "Kid Silver", priceCents: 12900, walkUpCents: 5200 },
  ],
};
const PLAYGROUND = { name: "Indoor playground", billing: "monthly", startDate: "2026-07-03", endDate: null, renewedFromId: null, people: [{ name: "Kid", tier: "Kid", priceCents: 4500, walkUpCents: 1200 }] };

describe("/api/passes", () => {
  let call: (method: string, url: string, body?: unknown, extra?: { token?: string | null; guard?: boolean }) => Promise<Response>;
  let repo: ReturnType<typeof fakePassesRepo>;
  let token: string;

  beforeAll(async () => {
    const issuer = await createTestIssuer();
    token = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    repo = fakePassesRepo();
    const app = createApp({
      logger: createLogger(() => undefined),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      passes: createPassesService(repo, { now: () => NOW }),
      people: fakePeople(),
      keys: issuer.keys,
    });
    call = async (method, url, body, { token: who = token, guard = true } = {}) => {
      const headers: Record<string, string> = { "content-type": "application/json", [TIME_ZONE_HEADER]: LA };
      if (who) headers["cf-access-jwt-assertion"] = who;
      if (method !== "GET" && guard) headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS);
    };
  });

  beforeEach(() => {
    repo.as(1);
    repo.reset();
  });

  const make = async (pass: object = SEAWORLD) => (await (await call("POST", "/api/passes", pass)).json()) as PassDetail;
  const get = async (id: number) => (await (await call("GET", `/api/passes/${id}`)).json()) as PassDetail;

  it("[AC-PAS-01.1] makes a pass with a tier and price for each person, and the list and the page show it", async () => {
    expect((await (await call("GET", "/api/passes")).json()).passes).toEqual([]);
    const created = await call("POST", "/api/passes", { ...SEAWORLD, name: "  Theme park 2026 " });
    expect(created.status).toBe(201);
    const detail = (await created.json()) as PassDetail;
    expect(detail.pass.name).toBe("Theme park 2026");
    expect(detail.pass.people.map((p) => [p.name, p.tier, p.priceCents, p.walkUpCents])).toEqual([["Me", "Adult Gold", 18900, 6200], ["Kid", "Kid Silver", 12900, 5200]]);
    expect(detail.charges).toEqual([{ period: 0, chargedOn: "2026-12-01", amountCents: 31800, assumed: true, upcoming: false }]);
    const list = ((await (await call("GET", "/api/passes")).json()) as { passes: PassSummary[] }).passes;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Theme park 2026", active: true, visits: 0, paidCents: 31800, costPerVisitCents: null });
  });

  it("[AC-PAS-01.1] refuses a pass with no people, an end before the start, or a bad link to an earlier pass", async () => {
    expect((await call("POST", "/api/passes", { ...SEAWORLD, people: [] })).status).toBe(400);
    expect((await call("POST", "/api/passes", { ...SEAWORLD, endDate: "2026-11-01" })).status).toBe(400);
    expect((await call("POST", "/api/passes", { ...SEAWORLD, renewedFromId: 99 })).status).toBe(400);
    expect((await (await call("GET", "/api/passes")).json()).passes).toEqual([]);
  });

  it("[AC-PAS-01.1] a pass can say which earlier pass it renewed", async () => {
    const first = await make({ ...SEAWORLD, name: "Theme park 2025", startDate: "2025-12-01", endDate: "2026-11-30" });
    const renewed = await make({ ...SEAWORLD, renewedFromId: first.pass.id });
    expect(renewed.pass.renewedFromId).toBe(first.pass.id);
    expect((await call("PUT", `/api/passes/${first.pass.id}`, { ...SEAWORLD, renewedFromId: first.pass.id })).status).toBe(400);
  });

  it("[AC-PAS-01.2][AC-PAS-01.3] a monthly pass is assumed to carry on, a typed charge changes it and the months after, and resetting brings the assumed one back", async () => {
    const { pass } = await make(PLAYGROUND);
    let detail = await get(pass.id);
    expect(detail.charges.filter((c) => !c.upcoming)).toHaveLength(6);
    expect(detail.charges.find((c) => c.upcoming)).toMatchObject({ chargedOn: "2027-01-03", amountCents: 4500 });
    expect((await call("PUT", `/api/passes/${pass.id}/charges/3`, { chargedOn: "2026-10-05", amountCents: 5000 })).status).toBe(204);
    detail = await get(pass.id);
    expect(detail.charges[3]).toMatchObject({ chargedOn: "2026-10-05", amountCents: 5000, assumed: false });
    expect(detail.charges[5]).toMatchObject({ amountCents: 5000, assumed: true });
    expect((await call("PUT", `/api/passes/${pass.id}/charges/40`, { chargedOn: "2030-01-01", amountCents: 5000 })).status).toBe(404);
    expect((await call("DELETE", `/api/passes/${pass.id}/charges/3`)).status).toBe(204);
    expect((await get(pass.id)).charges[3]).toMatchObject({ chargedOn: "2026-10-03", amountCents: 4500, assumed: true });
  });

  it("[AC-PAS-01.2] ending a pass stops the assumed charges", async () => {
    const { pass } = await make(PLAYGROUND);
    const ended = await call("PUT", `/api/passes/${pass.id}`, { ...PLAYGROUND, endDate: "2026-10-20", people: pass.people });
    expect(ended.status).toBe(200);
    const detail = (await ended.json()) as PassDetail;
    expect(detail.charges.map((c) => c.chargedOn)).toEqual(["2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03"]);
    const summary = ((await (await call("GET", "/api/passes")).json()) as { passes: PassSummary[] }).passes[0]!;
    expect(summary).toMatchObject({ active: false, renewsSoon: false, renewsOn: null, paidCents: 4 * 4500 });
  });

  it("[AC-PAS-01.4] records a visit today or backfilled, who went, and refuses a future day, a day before the start, and someone not on the pass", async () => {
    const { pass } = await make();
    const [me, kid] = pass.people;
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-13`, { personIds: [me!.id, kid!.id] })).status).toBe(204);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: [me!.id] })).status).toBe(204);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-14`, { personIds: [me!.id] })).status).toBe(400);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-11-30`, { personIds: [me!.id] })).status).toBe(400);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-06`, { personIds: [999] })).status).toBe(400);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-06`, { personIds: [] })).status).toBe(400);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-02-30`, { personIds: [me!.id] })).status).toBe(400);
    expect((await get(pass.id)).visits).toEqual([
      { day: "2026-12-05", personIds: [me!.id] },
      { day: "2026-12-13", personIds: [me!.id, kid!.id] },
    ]);
    // Changing who went replaces the day; removing the visit clears it.
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-13`, { personIds: [kid!.id] });
    expect((await get(pass.id)).visits[1]).toEqual({ day: "2026-12-13", personIds: [kid!.id] });
    expect((await call("DELETE", `/api/passes/${pass.id}/visits/2026-12-13`)).status).toBe(204);
    expect((await call("DELETE", `/api/passes/${pass.id}/visits/2026-12-13`)).status).toBe(404);
  });

  it("[AC-PAS-01.5] the list shows cost per visit as visits are added", async () => {
    const { pass } = await make();
    const ids = pass.people.map((p) => p.id);
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: ids });
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: ids });
    expect(((await (await call("GET", "/api/passes")).json()) as { passes: PassSummary[] }).passes[0]).toMatchObject({ visits: 2, costPerVisitCents: 15900 });
  });

  it("[AC-PAS-01.7] the list says renews soon when a pass is within 14 days of renewing, and puts active passes before ended ones", async () => {
    await make({ ...SEAWORLD, name: "Old pass", startDate: "2025-01-10", endDate: "2025-12-31" });
    await make({ ...PLAYGROUND, startDate: "2026-07-20" });
    await make();
    const list = ((await (await call("GET", "/api/passes")).json()) as { passes: PassSummary[] }).passes;
    expect(list.map((p) => [p.name, p.active, p.renewsSoon])).toEqual([["Indoor playground", true, true], ["Theme park 2026", true, false], ["Old pass", false, false]]);
    expect(list[0]!.renewsOn).toBe("2026-12-20");
  });

  it("[AC-PAS-01.8] adds an expense to a visit or to the pass, refuses one for a day with no visit, and removes it", async () => {
    const { pass } = await make();
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: [pass.people[0]!.id] });
    const parking = await call("POST", `/api/passes/${pass.id}/expenses`, { label: " Parking ", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" });
    expect(parking.status).toBe(201);
    expect((await call("POST", `/api/passes/${pass.id}/expenses`, { label: "Souvenir", amountCents: 1400, spentOn: "2026-12-01", visitDay: null })).status).toBe(201);
    expect((await call("POST", `/api/passes/${pass.id}/expenses`, { label: "Lunch", amountCents: 100, spentOn: "2026-12-11", visitDay: "2026-12-11" })).status).toBe(400);
    const expenses = (await get(pass.id)).expenses;
    expect(expenses.map((e) => [e.label, e.amountCents, e.visitDay])).toEqual([["Souvenir", 1400, null], ["Parking", 2500, "2026-12-12"]]);
    expect((await call("DELETE", `/api/passes/${pass.id}/expenses/${expenses[0]!.id}`)).status).toBe(204);
    expect((await get(pass.id)).expenses).toHaveLength(1);
  });

  it("[AC-PAS-01.1] editing keeps a person's visits, removing a person removes theirs, and dates cannot move past a visit", async () => {
    const { pass } = await make();
    const [me, kid] = pass.people;
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: [me!.id] });
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: [me!.id, kid!.id] });
    const later = await call("PUT", `/api/passes/${pass.id}`, { ...SEAWORLD, startDate: "2026-12-10", people: pass.people });
    expect(later.status).toBe(409);
    const edited = await call("PUT", `/api/passes/${pass.id}`, { ...SEAWORLD, people: [{ ...me, tier: "Adult Platinum" }] });
    expect(edited.status).toBe(200);
    const detail = (await edited.json()) as PassDetail;
    expect(detail.pass.people).toHaveLength(1);
    expect(detail.pass.people[0]).toMatchObject({ id: me!.id, tier: "Adult Platinum" });
    expect(detail.visits).toEqual([{ day: "2026-12-05", personIds: [me!.id] }, { day: "2026-12-12", personIds: [me!.id] }]);
  });

  it("[AC-PAS-01.1] deleting a pass removes it with its visits and charges, and the pass that renewed it keeps going", async () => {
    const first = await make({ ...SEAWORLD, name: "Theme park 2025", startDate: "2025-12-01", endDate: "2026-11-30" });
    const renewed = await make({ ...SEAWORLD, renewedFromId: first.pass.id });
    expect((await call("DELETE", `/api/passes/${first.pass.id}`)).status).toBe(204);
    expect((await call("GET", `/api/passes/${first.pass.id}`)).status).toBe(404);
    expect((await get(renewed.pass.id)).pass.renewedFromId).toBeNull();
  });

  it("[AC-PAS-01.10] another person's pass answers not found everywhere, and their list is empty", async () => {
    const { pass } = await make();
    const personId = pass.people[0]!.id;
    repo.as(2);
    expect((await (await call("GET", "/api/passes")).json()).passes).toEqual([]);
    for (const [method, url, body] of [
      ["GET", `/api/passes/${pass.id}`],
      ["PUT", `/api/passes/${pass.id}`, SEAWORLD],
      ["DELETE", `/api/passes/${pass.id}`],
      ["PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: [personId] }],
      ["DELETE", `/api/passes/${pass.id}/visits/2026-12-12`],
      ["PUT", `/api/passes/${pass.id}/charges/0`, { chargedOn: "2026-12-01", amountCents: 1 }],
      ["DELETE", `/api/passes/${pass.id}/charges/0`],
      ["POST", `/api/passes/${pass.id}/expenses`, { label: "Parking", amountCents: 1, spentOn: "2026-12-12", visitDay: null }],
      ["DELETE", `/api/passes/${pass.id}/expenses/1`],
    ] as [string, string, unknown?][]) {
      expect([method, url, (await call(method, url, body)).status]).toEqual([method, url, 404]);
    }
    expect((await call("POST", "/api/passes", { ...SEAWORLD, renewedFromId: pass.id })).status).toBe(400);
    repo.as(1);
    expect((await get(pass.id)).pass.name).toBe("Theme park 2026");
  });

  it("[AC-PAS-01.10] refuses a missing sign-in, a write without the request header, and a bad id", async () => {
    expect((await call("GET", "/api/passes", undefined, { token: null })).status).toBe(401);
    expect((await call("POST", "/api/passes", SEAWORLD, { guard: false })).status).toBe(403);
    expect((await call("GET", "/api/passes/abc")).status).toBe(400);
    expect((await call("GET", "/api/passes/0")).status).toBe(400);
    expect((await call("GET", "/api/passes/999")).status).toBe(404);
  });
});
