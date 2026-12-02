// The workout endpoints with an in-memory repository, so they run without Docker (the same cases run against Postgres in workoutApi.int.test.ts).
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createGiftService } from "./services/giftService";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService";
import { createWeightService } from "./services/weightService";
import { createWorkoutService } from "./services/workoutService";
import { createLogger } from "./telemetry/logger";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens";
import { fakeGiftRepo } from "./testing/fakeGiftRepository";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository";
import { fakePeople } from "./testing/fakePeople.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository";

describe("/api/workouts", () => {
  let call: (method: string, url: string, body?: unknown, token?: string | null) => Promise<Response>;
  let logged: string[];

  beforeEach(async () => {
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    logged = [];
    const app = createApp({
      logger: createLogger((_level, line) => logged.push(line)),
      checkDatabase: async () => true,
      odometer: createOdometerService(fakeRepo()),
      gifts: createGiftService(fakeGiftRepo()),
      workouts: createWorkoutService(fakeWorkoutRepo(), { now: () => new Date("2026-11-13T12:00:00Z") }),
      weight: createWeightService(fakeWeightRepo()),
      maintenance: createMaintenanceService(fakeMaintenanceRepo()),
      people: fakePeople(),
      keys: issuer.keys,
    });
    call = async (method, url, body, token = ownerToken) => {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (token) headers["cf-access-jwt-assertion"] = token;
      if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS);
    };
  });

  it("[AC-HLT-02.1][AC-HLT-02.3] saves a workout dated by the server, lists it, edits it and deletes it", async () => {
    const created = await call("POST", "/api/workouts", { type: "Run", minutes: 30, note: "easy" });
    expect(created.status).toBe(201);
    const saved = await created.json();
    expect(saved).toEqual({ id: expect.any(Number), date: "2026-11-13", type: "Run", minutes: 30, reps: null, note: "easy", source: "manual" });
    expect((await (await call("GET", "/api/workouts")).json()).workouts).toHaveLength(1);
    expect(logged.join("\n")).toContain("workouts.list");

    const edited = await call("PUT", `/api/workouts/${saved.id}`, { type: "Walk", minutes: 45 });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({ id: saved.id, date: "2026-11-13", type: "Walk", minutes: 45 });
    expect((await call("DELETE", `/api/workouts/${saved.id}`)).status).toBe(204);
    expect((await (await call("GET", "/api/workouts")).json()).workouts).toEqual([]);
  });

  it("[AC-HLT-02.1] refuses a workout that tries to choose a date, and a bad id, and answers not found for a workout that is not there", async () => {
    expect((await call("POST", "/api/workouts", { type: "Run", minutes: 30, date: "2020-01-01" })).status).toBe(400);
    expect((await call("PUT", "/api/workouts/abc", { type: "Run", minutes: 30 })).status).toBe(400);
    expect((await call("PUT", "/api/workouts/999", { type: "Run", minutes: 30 })).status).toBe(404);
    expect((await call("PUT", "/api/workouts/999", { type: "Run" })).status).toBe(400);
    expect((await call("DELETE", "/api/workouts/abc")).status).toBe(400);
    expect((await call("DELETE", "/api/workouts/999")).status).toBe(404);
  });

  it("[AC-HLT-05.6] has no goal until one is set, saves a whole number from 1 to 14 and keeps it, and a new goal replaces the old one", async () => {
    expect(await (await call("GET", "/api/workouts/goal")).json()).toEqual({ perWeek: null });
    const saved = await call("PUT", "/api/workouts/goal", { perWeek: 4 });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ perWeek: 4 });
    expect(await (await call("GET", "/api/workouts/goal")).json()).toEqual({ perWeek: 4 });
    expect(await (await call("PUT", "/api/workouts/goal", { perWeek: 14 })).json()).toEqual({ perWeek: 14 });
    expect(await (await call("GET", "/api/workouts/goal")).json()).toEqual({ perWeek: 14 });
  });

  it("[AC-HLT-05.6] refuses a goal that is not a whole number from 1 to 14, and keeps the old one", async () => {
    await call("PUT", "/api/workouts/goal", { perWeek: 3 });
    for (const bad of [{ perWeek: 0 }, { perWeek: 15 }, { perWeek: 2.5 }, { perWeek: "3" }, { perWeek: 3, extra: 1 }, {}, undefined]) {
      expect((await call("PUT", "/api/workouts/goal", bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await (await call("GET", "/api/workouts/goal")).json()).toEqual({ perWeek: 3 });
  });

  it("[AC-HLT-05.6] the goal route is not read as a workout id, so it never reaches a workout", async () => {
    expect((await call("PUT", "/api/workouts/goal", { type: "Run", minutes: 30 })).status).toBe(400);
    expect((await (await call("GET", "/api/workouts")).json()).workouts).toEqual([]);
  });

  it("[AC-HLT-05.6] answers 401 to every workout route without the owner's token", async () => {
    for (const [method, url] of [["GET", "/api/workouts"], ["GET", "/api/workouts/goal"], ["PUT", "/api/workouts/goal"], ["POST", "/api/workouts"]] as const) {
      expect((await call(method, url, method === "GET" ? undefined : {}, null)).status, `${method} ${url}`).toBe(401);
    }
  });

  const row = (over: Record<string, unknown> = {}) => ({ startedAt: "2026-11-05T13:12:33Z", date: "2026-11-05", type: "Run", minutes: 32, ...over });

  it("[AC-HLT-03.2][AC-HLT-03.4] imports workout rows as watch workouts, and sending the same rows again adds nothing", async () => {
    const first = await call("POST", "/api/workouts/import", { rows: [row(), row({ startedAt: "2026-11-06T01:00:00Z", date: "2026-11-05", type: "Yoga", minutes: 40 })] });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ imported: 2, duplicates: 0 });
    const again = await call("POST", "/api/workouts/import", { rows: [row(), row({ minutes: 33 })] }); // one repeat, one different duration
    expect(await again.json()).toEqual({ imported: 1, duplicates: 1 });
    const repeatInOne = await call("POST", "/api/workouts/import", { rows: [row({ type: "Walk" }), row({ type: "Walk" })] });
    expect(await repeatInOne.json()).toEqual({ imported: 1, duplicates: 1 });
    const list = (await (await call("GET", "/api/workouts")).json()) as { workouts: { source: string; date: string }[] };
    expect(list.workouts.filter((w) => w.source === "apple_watch")).toHaveLength(4);
    expect(list.workouts.find((w) => w.date === "2026-11-05")).toBeDefined(); // the day as the watch wrote it
  });

  it("[AC-HLT-03.6] refuses rows that are not valid, too many rows, extra fields, and a body that is not JSON, and saves nothing", async () => {
    const bad: unknown[] = [
      { rows: [] },
      { rows: [row({ minutes: 0 })] },
      { rows: [row({ minutes: 1441 })] },
      { rows: [row({ minutes: 1.5 })] },
      { rows: [row({ type: "" })] },
      { rows: [row({ type: "x".repeat(41) })] },
      { rows: [row({ date: "2026-02-30" })] },
      { rows: [row({ startedAt: "yesterday" })] },
      { rows: [row({ startedAt: "1999-01-01T00:00:00Z" })] },
      { rows: [{ ...row(), note: "extra" }] },
      { rows: Array.from({ length: 501 }, (_, i) => row({ startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() })) },
      { rows: [row()], other: 1 },
      "text",
    ];
    for (const body of bad) expect((await call("POST", "/api/workouts/import", body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
    expect(((await (await call("GET", "/api/workouts")).json()) as { workouts: unknown[] }).workouts).toHaveLength(0);
  });

  it("[AC-HLT-03.4][AC-HLT-03.6] answers 401 without the owner's token, and logs only a count", async () => {
    expect((await call("POST", "/api/workouts/import", { rows: [row()] }, null)).status).toBe(401);
    await call("POST", "/api/workouts/import", { rows: [row()] });
    const log = logged.join("\n");
    expect(log).toContain("workouts.import");
    expect(log).not.toContain("Run");
    expect(log).not.toContain("2026-11-05T13");
  });
});
