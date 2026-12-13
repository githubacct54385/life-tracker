// The passes endpoints end to end against a real Postgres built from the real migrations (PAS-01).
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE, TIME_ZONE_HEADER, type PassDetail, type PassSummary, type SavePassRequest } from "@life-tracker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { passesRepository } from "./repositories/passesRepository.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { addTestPerson, asPerson, testOwnerId, testQuery } from "./repositories/personTestDatabase.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPassesService } from "./services/passesService.js";
import { peopleService } from "./services/peopleService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";

const server = inject("postgres");

// Synthetic passes only. "Now" is Sunday 2026-12-13, midday in Los Angeles.
const NOW = new Date("2026-12-13T20:00:00Z");
const LA = "America/Los_Angeles";
const PARK = {
  name: "Theme park 2026",
  billing: "yearly",
  startDate: "2026-12-01",
  endDate: null,
  renewedFromId: null,
  people: [
    { name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 },
    { name: "Kid", tier: "Kid Silver", priceCents: 12900, walkUpCents: null },
  ],
} satisfies SavePassRequest;
const PLAYGROUND = { name: "Indoor playground", billing: "monthly", startDate: "2026-07-03", endDate: null, renewedFromId: null, people: [{ name: "Kid", tier: "Kid", priceCents: 4500, walkUpCents: 1200 }] } satisfies SavePassRequest;

describe.skipIf(!server)("/api/passes (real Postgres)", () => {
  let call: (method: string, url: string, body?: unknown) => Promise<Response>;
  let otherId = 0;
  let other: ReturnType<typeof createPassesService>;

  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
    otherId = await addTestPerson("someone-else@example.test");
    other = createPassesService(asPerson(passesRepository, () => otherId), { now: () => NOW });
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    const app = createApp({
      logger: createLogger(() => {}),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      passes: createPassesService(passesRepository, { now: () => NOW }),
      people: peopleService,
      keys: issuer.keys,
    });
    call = (method, url, body) => {
      const headers: Record<string, string> = { "content-type": "application/json", "cf-access-jwt-assertion": ownerToken, [TIME_ZONE_HEADER]: LA };
      if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return Promise.resolve(app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS));
    };
  });
  afterAll(disconnectAppDatabase);

  const make = async (pass: object = PARK) => (await (await call("POST", "/api/passes", pass)).json()) as PassDetail;
  const get = async (id: number) => (await (await call("GET", `/api/passes/${id}`)).json()) as PassDetail;

  it("[AC-PAS-01.1][AC-PAS-01.4][AC-PAS-01.5][AC-PAS-01.8] make a pass, record visits, add expenses, and the list works out cost per visit, with dates kept exactly as written", async () => {
    const { pass } = await make();
    const [me, kid] = pass.people;
    expect(pass).toMatchObject({ name: "Theme park 2026", billing: "yearly", startDate: "2026-12-01", endDate: null });
    expect(pass.people.map((p) => [p.tier, p.priceCents, p.walkUpCents])).toEqual([["Adult Gold", 18900, 6200], ["Kid Silver", 12900, null]]);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: [me!.id, kid!.id] })).status).toBe(204);
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: [me!.id, kid!.id] })).status).toBe(204); // twice: still one
    expect((await call("PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: [me!.id] })).status).toBe(204);
    expect((await get(pass.id)).visits).toEqual([{ day: "2026-12-05", personIds: [me!.id, kid!.id] }, { day: "2026-12-12", personIds: [me!.id] }]);
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-12`, { personIds: [kid!.id] }); // changing who went replaces the day
    expect((await get(pass.id)).visits[1]).toEqual({ day: "2026-12-12", personIds: [kid!.id] });
    expect((await call("POST", `/api/passes/${pass.id}/expenses`, { label: "Parking", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" })).status).toBe(201);
    expect((await call("POST", `/api/passes/${pass.id}/expenses`, { label: "Lunch", amountCents: 100, spentOn: "2026-12-06", visitDay: "2026-12-06" })).status).toBe(400);
    const detail = await get(pass.id);
    expect(detail.expenses).toMatchObject([{ label: "Parking", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" }]);
    const summary = ((await (await call("GET", "/api/passes")).json()) as { passes: PassSummary[] }).passes.find((p) => p.id === pass.id)!;
    expect(summary).toMatchObject({ visits: 2, paidCents: 31800, costPerVisitCents: 15900, active: true, renewsOn: "2027-12-01", renewsSoon: false });
    expect((await call("DELETE", `/api/passes/${pass.id}/expenses/${detail.expenses[0]!.id}`)).status).toBe(204);
    expect((await call("DELETE", `/api/passes/${pass.id}/visits/2026-12-12`)).status).toBe(204);
    expect((await get(pass.id)).visits).toHaveLength(1);
  });

  it("[AC-PAS-01.2][AC-PAS-01.3] a monthly pass is assumed to carry on, a typed charge is stored with its card date, and resetting brings the assumed one back", async () => {
    const { pass } = await make(PLAYGROUND);
    expect((await get(pass.id)).charges.filter((c) => !c.upcoming)).toHaveLength(6);
    expect((await call("PUT", `/api/passes/${pass.id}/charges/3`, { chargedOn: "2026-10-05", amountCents: 5000 })).status).toBe(204);
    expect((await call("PUT", `/api/passes/${pass.id}/charges/3`, { chargedOn: "2026-10-06", amountCents: 5000 })).status).toBe(204); // twice: still one row
    const charges = (await get(pass.id)).charges;
    expect(charges[3]).toMatchObject({ chargedOn: "2026-10-06", amountCents: 5000, assumed: false });
    expect(charges[5]).toMatchObject({ amountCents: 5000, assumed: true });
    expect((await testQuery("SELECT count(*)::int AS n FROM pass_charges WHERE pass_id = $1", [pass.id])).rows[0].n).toBe(1);
    expect((await call("DELETE", `/api/passes/${pass.id}/charges/3`)).status).toBe(204);
    expect((await call("DELETE", `/api/passes/${pass.id}/charges/3`)).status).toBe(404);
    const ended = await call("PUT", `/api/passes/${pass.id}`, { ...PLAYGROUND, endDate: "2026-10-20", people: pass.people });
    expect(((await ended.json()) as PassDetail).charges.map((c) => c.chargedOn)).toEqual(["2026-07-03", "2026-08-03", "2026-09-03", "2026-10-03"]);
  });

  it("[AC-PAS-01.1] editing keeps a person's visits, removing a person takes theirs, and a visit nobody is left on goes", async () => {
    const { pass } = await make();
    const [me, kid] = pass.people;
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-05`, { personIds: [kid!.id] });
    await call("PUT", `/api/passes/${pass.id}/visits/2026-12-06`, { personIds: [me!.id, kid!.id] });
    expect((await call("PUT", `/api/passes/${pass.id}`, { ...PARK, startDate: "2026-12-06", people: pass.people })).status).toBe(409);
    const edited = await call("PUT", `/api/passes/${pass.id}`, { ...PARK, people: [{ ...me, tier: "Adult Platinum" }, { name: "Baby", tier: "", priceCents: 0, walkUpCents: null }] });
    expect(edited.status).toBe(200);
    const detail = (await edited.json()) as PassDetail;
    expect(detail.pass.people.map((p) => [p.name, p.tier])).toEqual([["Me", "Adult Platinum"], ["Baby", ""]]);
    expect(detail.pass.people[0]!.id).toBe(me!.id);
    expect(detail.visits).toEqual([{ day: "2026-12-06", personIds: [me!.id] }]);
  });

  it("[AC-PAS-01.1] deleting a pass removes everything under it, and a pass that renewed it keeps going without the link", async () => {
    const first = await make({ ...PARK, name: "Theme park 2025", startDate: "2025-12-01", endDate: "2026-11-30" });
    const renewed = await make({ ...PARK, renewedFromId: first.pass.id });
    expect(renewed.pass.renewedFromId).toBe(first.pass.id);
    await call("PUT", `/api/passes/${first.pass.id}/visits/2026-01-10`, { personIds: [first.pass.people[0]!.id] });
    await call("POST", `/api/passes/${first.pass.id}/expenses`, { label: "Parking", amountCents: 100, spentOn: "2026-01-10", visitDay: null });
    await call("PUT", `/api/passes/${first.pass.id}/charges/0`, { chargedOn: "2025-12-01", amountCents: 100 });
    expect((await call("DELETE", `/api/passes/${first.pass.id}`)).status).toBe(204);
    expect((await call("GET", `/api/passes/${first.pass.id}`)).status).toBe(404);
    for (const table of ["pass_people", "pass_visits", "pass_visit_people", "pass_charges", "pass_expenses"]) {
      expect((await testQuery(`SELECT count(*)::int AS n FROM ${table} WHERE pass_id = $1`, [first.pass.id])).rows[0].n, table).toBe(0);
    }
    expect((await get(renewed.pass.id)).pass.renewedFromId).toBeNull();
  });

  it("[AC-PAS-01.10] another person cannot see, change or link to a pass, and gets not found, like a pass that does not exist", async () => {
    const { pass } = await make();
    const personId = pass.people[0]!.id;
    expect(await other.getPass(pass.id)).toBeUndefined();
    expect((await other.listPasses()).map((p) => p.id)).not.toContain(pass.id);
    expect(await other.updatePass(pass.id, PARK)).toEqual({ status: "not_found" });
    expect(await other.setVisit(pass.id, "2026-12-12", { personIds: [personId] })).toBe("not_found");
    expect(await other.setCharge(pass.id, 0, { chargedOn: "2026-12-01", amountCents: 1 })).toBe("not_found");
    expect(await other.addExpense(pass.id, { label: "Parking", amountCents: 1, spentOn: "2026-12-12", visitDay: null })).toEqual({ status: "not_found" });
    expect(await other.createPass({ ...PARK, renewedFromId: pass.id })).toEqual({ status: "invalid_renewal" });
    expect(await other.deletePass(pass.id)).toBe(false);
    expect((await get(pass.id)).pass.name).toBe("Theme park 2026");
  });

  it("[AC-PAS-01.1] the database refuses what the service would never send: an end before the start, a negative price, a visit for a person on another pass", async () => {
    const { pass } = await make();
    const stranger = (await make({ ...PARK, name: "Other pass" })).pass.people[0]!.id;
    await expect(testQuery("UPDATE passes SET end_date = '2026-01-01' WHERE id = $1", [pass.id])).rejects.toThrow();
    await expect(testQuery("UPDATE pass_people SET price_cents = -1 WHERE id = $1", [pass.people[0]!.id])).rejects.toThrow();
    const owner = await testOwnerId();
    expect(await createPassesService(asPerson(passesRepository, () => owner), { now: () => NOW }).setVisit(pass.id, "2026-12-12", { personIds: [stranger] })).toBe("unknown_person");
  });
});
