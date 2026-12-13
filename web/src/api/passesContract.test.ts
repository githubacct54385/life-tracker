import { describe, expect, it } from "vitest";
import { createDemoApi } from "../demo/demoApi";
import { createClient } from "./client";

// Synthetic only. The demo's "today" is Sunday 2026-12-13.
const NOW = () => new Date(2026, 11, 13, 12, 0, 0);
const PERSON = { id: 21, name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 };
const PASS = { id: 7, name: "Theme park", billing: "yearly", startDate: "2026-12-01", endDate: null, renewedFromId: null, people: [PERSON] };
const DETAIL = {
  pass: PASS,
  visits: [{ day: "2026-12-12", personIds: [21] }],
  charges: [{ period: 0, chargedOn: "2026-12-01", amountCents: 18900, assumed: true, upcoming: false }],
  expenses: [{ id: 3, label: "Parking", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" }],
};
const REQUEST = { name: "Theme park", billing: "yearly" as const, startDate: "2026-12-01", endDate: null, renewedFromId: null, people: [{ name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 }] };

type Sent = { method?: string; url: string; guard: string | null; body?: string };
function network(sent: Sent[]): typeof fetch {
  return (async (input: string, init?: RequestInit) => {
    sent.push({ method: init?.method, url: input, guard: new Headers(init?.headers).get("x-life-tracker"), body: init?.body as string | undefined });
    const key = `${init?.method} ${input}`;
    const body = init?.body ? JSON.parse(init.body as string) : {};
    if (key === "GET /api/passes") return Response.json({ passes: [{ ...PASS, active: true, renewsOn: "2027-12-01", renewsSoon: false, visits: 1, paidCents: 18900, costPerVisitCents: 18900 }] });
    if (key === "POST /api/passes") {
      if (body.name === "Bad link") return Response.json({ error: "invalid_renewal" }, { status: 400 });
      if (body.name === "Full") return Response.json({ error: "pass_limit" }, { status: 409 });
      if (body.name === "Broken") return Response.json({ error: "invalid_request" }, { status: 400 });
      return Response.json(DETAIL, { status: 201 });
    }
    if (key === "GET /api/passes/7") return Response.json(DETAIL);
    if (key === "PUT /api/passes/7") return body.endDate === "2026-12-02" ? Response.json({ error: "visits_outside_dates" }, { status: 409 }) : Response.json(DETAIL);
    if (key === "DELETE /api/passes/7") return new Response(null, { status: 204 });
    if (key === "PUT /api/passes/7/visits/2026-12-12") return new Response(null, { status: 204 });
    if (key === "PUT /api/passes/7/visits/2026-12-20") return Response.json({ error: "outside_dates" }, { status: 400 });
    if (key === "PUT /api/passes/7/visits/2026-12-11") return Response.json({ error: "unknown_person" }, { status: 400 });
    if (key === "DELETE /api/passes/7/visits/2026-12-12") return new Response(null, { status: 204 });
    if (key === "PUT /api/passes/7/charges/0") return new Response(null, { status: 204 });
    if (key === "DELETE /api/passes/7/charges/0") return new Response(null, { status: 204 });
    if (key === "POST /api/passes/7/expenses") {
      if (body.label === "Lunch") return Response.json({ error: "no_such_visit" }, { status: 400 });
      if (body.label === "Ninth") return Response.json({ error: "expense_limit" }, { status: 409 });
      return Response.json(DETAIL.expenses[0], { status: 201 });
    }
    if (key === "DELETE /api/passes/7/expenses/3") return new Response(null, { status: 204 });
    return Response.json({ error: "not_found" }, { status: 404 });
  }) as typeof fetch;
}

describe("client.ts passes requests", () => {
  it("[AC-PAS-01.1] reads refusals as answers, sends the guard header on every write, and fails on an unknown pass", async () => {
    const sent: Sent[] = [];
    const api = createClient(network(sent));
    expect((await api.listPasses()).passes[0]).toMatchObject({ name: "Theme park", costPerVisitCents: 18900 });
    expect(await api.createPass(REQUEST)).toMatchObject({ status: "saved", detail: { pass: { id: 7 } } });
    expect(await api.createPass({ ...REQUEST, name: "Bad link" })).toEqual({ status: "invalid_renewal" });
    expect(await api.createPass({ ...REQUEST, name: "Full" })).toEqual({ status: "pass_limit" });
    await expect(api.createPass({ ...REQUEST, name: "Broken" })).rejects.toThrow();
    expect((await api.getPass(7)).charges).toHaveLength(1);
    await expect(api.getPass(8)).rejects.toThrow();
    expect(await api.updatePass(7, REQUEST)).toMatchObject({ status: "saved" });
    expect(await api.updatePass(7, { ...REQUEST, endDate: "2026-12-02" })).toEqual({ status: "visits_outside_dates" });
    await expect(api.deletePass(7)).resolves.toBeUndefined();
    await expect(api.deletePass(8)).rejects.toThrow();
    const writes = sent.filter((s) => s.method && s.method !== "GET");
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((s) => s.guard !== null)).toBe(true);
  });

  it("[AC-PAS-01.4][AC-PAS-01.8] sends visits, charges and expenses to the right addresses and reads their refusals", async () => {
    const sent: Sent[] = [];
    const api = createClient(network(sent));
    expect(await api.setPassVisit(7, "2026-12-12", [21])).toBe("ok");
    expect(await api.setPassVisit(7, "2026-12-20", [21])).toBe("outside_dates");
    expect(await api.setPassVisit(7, "2026-12-11", [99])).toBe("unknown_person");
    await api.removePassVisit(7, "2026-12-12");
    await api.setPassCharge(7, 0, { chargedOn: "2026-12-01", amountCents: 19900 });
    await api.resetPassCharge(7, 0);
    const expense = { label: "Parking", amountCents: 2500, spentOn: "2026-12-12", visitDay: "2026-12-12" };
    expect(await api.addPassExpense(7, expense)).toMatchObject({ status: "added", expense: { id: 3 } });
    expect(await api.addPassExpense(7, { ...expense, label: "Lunch" })).toEqual({ status: "no_such_visit" });
    expect(await api.addPassExpense(7, { ...expense, label: "Ninth" })).toEqual({ status: "expense_limit" });
    await api.removePassExpense(7, 3);
    expect(sent.find((s) => s.url === "/api/passes/7/charges/0" && s.method === "PUT")?.body).toBe(JSON.stringify({ chargedOn: "2026-12-01", amountCents: 19900 }));
    expect(sent.find((s) => s.url === "/api/passes/7/visits/2026-12-12" && s.method === "PUT")?.body).toBe(JSON.stringify({ personIds: [21] }));
  });
});

describe("the demo data layer answers passes like the server (AC-PAS-01.11)", () => {
  it("[AC-PAS-01.11] has made-up passes, takes visits and refuses the same days the server refuses", async () => {
    const api = createDemoApi({ now: NOW });
    const list = (await api.listPasses()).passes;
    expect(list.map((p) => [p.name, p.active])).toEqual([["Indoor playground", true], ["Theme park 2026", true], ["Zoo 2025", false]]);
    expect(await api.setPassVisit(2, "2026-12-14", [2])).toBe("outside_dates");
    expect(await api.setPassVisit(2, "2026-11-30", [2])).toBe("outside_dates");
    expect(await api.setPassVisit(2, "2026-12-10", [99])).toBe("unknown_person");
    expect(await api.setPassVisit(2, "2026-12-10", [2])).toBe("ok");
    expect((await api.getPass(2)).visits.map((v) => v.day)).toEqual(["2026-12-06", "2026-12-10", "2026-12-12"]);
    expect(await api.addPassExpense(2, { label: "Lunch", amountCents: 100, spentOn: "2026-12-09", visitDay: "2026-12-09" })).toEqual({ status: "no_such_visit" });
    await expect(api.getPass(99)).rejects.toThrow();
    expect(await api.createPass({ ...REQUEST, renewedFromId: 99 })).toEqual({ status: "invalid_renewal" });
    expect(await api.updatePass(2, { ...REQUEST, startDate: "2026-12-08", people: [{ id: 2, name: "Me", tier: "Adult Gold", priceCents: 18900, walkUpCents: 6200 }] })).toEqual({ status: "visits_outside_dates" });
  });
});
