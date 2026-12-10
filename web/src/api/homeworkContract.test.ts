import { describe, expect, it, vi } from "vitest";
import { createDemoApi, DEMO_WRITES } from "../demo/demoApi";
import { createClient } from "./client";
import type { Api } from "./types";

// Synthetic only. 2026-12-07 is a Monday; the demo's "today" is Wednesday 2026-12-09.
const NOW = () => new Date(2026, 11, 9, 12, 0, 0);
const PLAN = { id: 7, name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5] };
const TASKS = [
  { id: 11, kind: "title", title: "Book log", options: null, pickOne: false },
  { id: 12, kind: "choice", title: "Choice board", options: ["Reading", "Writing"], pickOne: true },
];
const DETAIL = { plan: PLAN, tasks: TASKS, offDays: [], marks: [{ taskId: 11, day: "2026-12-08", value: "A made-up book", doneOn: "2026-12-09" }] };

type Sent = { method?: string; url: string; guard: string | null; body?: string };
function network(sent: Sent[]): typeof fetch {
  return (async (input: string, init?: RequestInit) => {
    sent.push({ method: init?.method, url: input, guard: new Headers(init?.headers).get("x-life-tracker"), body: init?.body as string | undefined });
    const key = `${init?.method} ${input}`;
    const body = init?.body ? JSON.parse(init.body as string) : {};
    if (key === "GET /api/homework/plans") return Response.json({ plans: [{ ...PLAN, finished: false, done: 1, madeUp: 0, owed: 2 }] });
    if (key === "POST /api/homework/plans/7/copy") {
      if (body.name === "Bad") return Response.json({ error: "invalid_plan", reason: "bad_dates" }, { status: 400 });
      if (body.name === "Full") return Response.json({ error: "plan_limit" }, { status: 409 });
      return Response.json({ ...DETAIL, plan: { ...PLAN, id: 8, name: body.name }, marks: [] }, { status: 201 });
    }
    if (key === "DELETE /api/homework/plans/7") return new Response(null, { status: 204 });
    if (key === "POST /api/homework/plans") {
      if (body.name === "Bad") return Response.json({ error: "invalid_plan", reason: "bad_dates" }, { status: 400 });
      if (body.name === "Full") return Response.json({ error: "plan_limit" }, { status: 409 });
      return Response.json(DETAIL, { status: 201 });
    }
    if (key === "GET /api/homework/plans/7") return Response.json(DETAIL);
    if (key === "PUT /api/homework/plans/7") return Response.json({ ...PLAN, name: body.name });
    if (key === "POST /api/homework/plans/7/tasks") return body.title === "Ninth" ? Response.json({ error: "task_limit" }, { status: 409 }) : Response.json(TASKS[0], { status: 201 });
    if (key === "PUT /api/homework/plans/7/tasks/11") return Response.json({ ...TASKS[0], title: body.title });
    if (key === "DELETE /api/homework/plans/7/tasks/11") return Response.json({ error: "task_has_marks" }, { status: 409 });
    if (key === "DELETE /api/homework/plans/7/tasks/12") return new Response(null, { status: 204 });
    if (key === "POST /api/homework/plans/7/tasks/reorder") return Response.json({ tasks: [TASKS[1], TASKS[0]] });
    if (key === "PUT /api/homework/plans/7/off-days/2026-12-11") return new Response(null, { status: 204 });
    if (key === "PUT /api/homework/plans/7/off-days/2026-12-08") return Response.json({ error: "day_has_marks" }, { status: 409 });
    if (key === "DELETE /api/homework/plans/7/off-days/2026-12-11") return new Response(null, { status: 204 });
    if (key === "PUT /api/homework/plans/7/marks") {
      if (body.value === "Painting") return Response.json({ error: "bad_choice" }, { status: 400 });
      if (body.day === "2026-12-10") return Response.json({ error: "future_day" }, { status: 409 });
      return Response.json({ mark: body.value === "" ? null : { taskId: body.taskId, day: body.day, value: body.value, doneOn: "2026-12-09" } });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  }) as typeof fetch;
}

describe("client.ts homework requests", () => {
  it("[AC-HWK-01.8] reads refusals as answers, sends the guard header on every write, and fails on an unknown plan", async () => {
    const sent: Sent[] = [];
    const api = createClient(network(sent));
    expect((await api.listHomeworkPlans()).plans).toHaveLength(1);
    expect(await api.createHomeworkPlan({ name: "Winter packet", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1], tasks: [{ kind: "title", title: "Book log" }] })).toMatchObject({ status: "created" });
    const make = (name: string) => api.createHomeworkPlan({ name, startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1], tasks: [{ kind: "title", title: "T" }] });
    expect(await make("Bad")).toEqual({ status: "invalid_plan" });
    expect(await make("Full")).toEqual({ status: "plan_limit" });
    expect((await api.listHomeworkPlans()).plans[0]).toMatchObject({ finished: false, done: 1, madeUp: 0, owed: 2 });
    const copy = (name: string) => api.copyHomeworkPlan(7, { name, startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1] });
    expect(await copy("Spring packet")).toMatchObject({ status: "created", detail: { plan: { id: 8, name: "Spring packet" }, marks: [] } });
    expect(await copy("Bad")).toEqual({ status: "invalid_plan" });
    expect(await copy("Full")).toEqual({ status: "plan_limit" });
    await expect(api.copyHomeworkPlan(9, { name: "Elsewhere", startDate: "2027-01-04", dueDate: "2027-01-15", weekdays: [1] })).rejects.toThrow(); // not found
    await expect(api.deleteHomeworkPlan(7)).resolves.toBeUndefined();
    await expect(api.deleteHomeworkPlan(9)).rejects.toThrow();
    expect((await api.getHomeworkPlan(7)).tasks).toHaveLength(2);
    await expect(api.getHomeworkPlan(8)).rejects.toThrow();
    expect((await api.renameHomeworkPlan(7, "New name")).name).toBe("New name");
    expect(await api.addHomeworkTask(7, { kind: "title", title: "Ninth" })).toEqual({ status: "task_limit" });
    expect(await api.addHomeworkTask(7, { kind: "title", title: "Extra" })).toMatchObject({ status: "added" });
    expect((await api.renameHomeworkTask(7, 11, "Reading log")).title).toBe("Reading log");
    expect(await api.removeHomeworkTask(7, 11)).toBe("task_has_marks");
    expect(await api.removeHomeworkTask(7, 12)).toBe("removed");
    expect((await api.reorderHomeworkTasks(7, [12, 11])).map((t) => t.id)).toEqual([12, 11]);
    expect(await api.setHomeworkOffDay(7, "2026-12-11", true)).toBe("ok");
    expect(await api.setHomeworkOffDay(7, "2026-12-08", true)).toBe("day_has_marks");
    expect(await api.setHomeworkOffDay(7, "2026-12-11", false)).toBe("ok");
    expect(await api.setHomeworkMark(7, { taskId: 11, day: "2026-12-08", value: "A made-up book" })).toEqual({ status: "ok", mark: { taskId: 11, day: "2026-12-08", value: "A made-up book", doneOn: "2026-12-09" } });
    expect(await api.setHomeworkMark(7, { taskId: 11, day: "2026-12-08", value: "" })).toEqual({ status: "ok", mark: null });
    expect(await api.setHomeworkMark(7, { taskId: 12, day: "2026-12-08", value: "Painting" })).toEqual({ status: "bad_choice" });
    expect(await api.setHomeworkMark(7, { taskId: 11, day: "2026-12-10", value: "x" })).toEqual({ status: "future_day" });
    const writes = sent.filter((s) => s.method !== "GET");
    expect(writes.length).toBeGreaterThan(10);
    expect(writes.every((w) => w.guard !== null)).toBe(true);
  });
});

describe("demo homework behaviour", () => {
  it("[AC-HWK-01.8][AC-HWK-03.5] starts with a current and a finished made-up plan that have marks, and never calls the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const api = createDemoApi({ now: NOW });
    const { plans } = await api.listHomeworkPlans();
    expect(plans.map((p) => [p.name, p.finished])).toEqual([["Winter packet", false], ["Fall reading packet", true]]);
    expect(plans[1]).toMatchObject({ done: 7, madeUp: 1, owed: 2 });
    const detail = await api.getHomeworkPlan(plans[0]!.id);
    expect(detail.tasks.length).toBeGreaterThan(1);
    expect(detail.marks.length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("[AC-HWK-01.2][AC-HWK-01.3][AC-HWK-01.5][AC-HWK-01.6] applies the same rules as the server", async () => {
    const api = createDemoApi({ now: NOW });
    const base = { name: "Mine", startDate: "2026-12-07", dueDate: "2026-12-18", weekdays: [1, 2, 3, 4, 5], tasks: [{ kind: "title" as const, title: "Log" }, { kind: "choice" as const, title: "Board", options: ["A", "B"] }] };
    expect(await api.createHomeworkPlan({ ...base, dueDate: "2026-12-01" })).toEqual({ status: "invalid_plan" });
    expect(await api.createHomeworkPlan({ ...base, startDate: "2026-12-12", dueDate: "2026-12-13", weekdays: [1] })).toEqual({ status: "invalid_plan" }); // Saturday and Sunday, Monday only
    const made = await api.createHomeworkPlan(base);
    if (made.status !== "created") throw new Error("not created");
    const id = made.detail.plan.id;
    const [log, board] = made.detail.tasks;
    expect(await api.setHomeworkOffDay(id, "2026-12-12", true)).toBe("not_a_plan_day"); // a Saturday
    expect(await api.setHomeworkMark(id, { taskId: log!.id, day: "2026-12-10", value: "x" })).toEqual({ status: "future_day" });
    expect(await api.setHomeworkMark(id, { taskId: board!.id, day: "2026-12-08", value: "C" })).toEqual({ status: "bad_choice" });
    expect(await api.setHomeworkMark(id, { taskId: board!.id, day: "2026-12-08", value: "A" })).toMatchObject({ status: "ok" });
    expect(await api.setHomeworkOffDay(id, "2026-12-08", true)).toBe("day_has_marks");
    expect(await api.removeHomeworkTask(id, board!.id)).toBe("task_has_marks");
    expect(await api.setHomeworkMark(id, { taskId: board!.id, day: "2026-12-08", value: "" })).toEqual({ status: "ok", mark: null });
    expect(await api.removeHomeworkTask(id, board!.id)).toBe("removed");
    expect(await api.removeHomeworkTask(id, log!.id)).toBe("last_task");
  });

  it("[AC-HWK-01.8] the public demo shows the made-up plan, and every homework write is listed as a demo write", async () => {
    expect((await createDemoApi({ now: NOW, rolling: true }).listHomeworkPlans()).plans).toHaveLength(2);
    const writes: Array<keyof Api> = ["createHomeworkPlan", "copyHomeworkPlan", "deleteHomeworkPlan", "renameHomeworkPlan", "addHomeworkTask", "renameHomeworkTask", "removeHomeworkTask", "reorderHomeworkTasks", "setHomeworkOffDay", "setHomeworkMark"];
    for (const name of writes) expect(DEMO_WRITES as readonly string[]).toContain(name);
  });
});

describe("demo copy and delete (HWK-03)", () => {
  const dates = { name: "Spring packet", startDate: "2026-12-14", dueDate: "2026-12-25", weekdays: [1, 2, 3, 4, 5] };

  it("[AC-HWK-03.1] copies the tasks and options without marks or breaks, and refuses bad dates", async () => {
    const api = createDemoApi({ now: NOW });
    const made = await api.copyHomeworkPlan(1, dates);
    if (made.status !== "created") throw new Error(made.status);
    expect(made.detail.tasks.map((t) => [t.title, t.options])).toEqual([["Book log", null], ["Choice board", ["Reading", "Writing", "Math"]]]);
    expect([made.detail.marks, made.detail.offDays]).toEqual([[], []]);
    expect(made.detail.tasks.map((t) => t.id)).not.toContain(1);
    expect((await api.getHomeworkPlan(1)).marks.length).toBeGreaterThan(0);
    expect(await api.copyHomeworkPlan(1, { ...dates, startDate: "2026-12-25", dueDate: "2026-12-14" })).toEqual({ status: "invalid_plan" });
    expect((await api.listHomeworkPlans()).plans).toHaveLength(3);
  });

  it("[AC-HWK-03.2] a plan that is not there is not found, and nothing is created", async () => {
    const api = createDemoApi({ now: NOW });
    await expect(api.copyHomeworkPlan(99, dates)).rejects.toThrow(/not found/i);
    expect((await api.listHomeworkPlans()).plans).toHaveLength(2);
  });

  it("[AC-HWK-03.4] deleting removes the plan and leaves the others, and a second delete is not found", async () => {
    const api = createDemoApi({ now: NOW });
    await api.deleteHomeworkPlan(2);
    expect((await api.listHomeworkPlans()).plans.map((p) => p.name)).toEqual(["Winter packet"]);
    await expect(api.getHomeworkPlan(2)).rejects.toThrow();
    await expect(api.deleteHomeworkPlan(2)).rejects.toThrow(/not found/i);
  });

  it("[AC-HWK-03.5] in the public demo copying and deleting change nothing", async () => {
    const api = createDemoApi({ now: NOW, readOnly: true });
    await expect(api.copyHomeworkPlan(1, dates)).rejects.toThrow();
    await expect(api.deleteHomeworkPlan(1)).rejects.toThrow();
    expect((await api.listHomeworkPlans()).plans).toHaveLength(2);
  });
});
