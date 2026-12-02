import { createMaintenanceService } from "./services/maintenanceService.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
// The workout endpoints end to end: owner check, handler, service, repository, and a real Postgres created from the real migrations.
import { createWeightService } from "./services/weightService.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createApp } from "./app.js";
import { connectFreshAppDatabase, disconnectAppDatabase } from "./repositories/odometerTestDatabase.js";
import { workoutRepository } from "./repositories/workoutRepository.js";
import { clearWorkouts, seedWorkout, seedWorkoutGoal } from "./repositories/workoutTestDatabase.js";
import { createGiftService } from "./services/giftService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { peopleService } from "./services/peopleService.js";

const server = inject("postgres");

describe.skipIf(!server)("/api/workouts (real Postgres)", () => {
  let call: (method: string, url: string, body?: unknown, token?: string | null) => Promise<Response>;

  beforeAll(async () => {
    await connectFreshAppDatabase(server!);
    const issuer = await createTestIssuer();
    const ownerToken = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
    const logger = createLogger(() => {});
    // Friday 2026-11-13, 04:00 in Los Angeles.
    const workouts = createWorkoutService(workoutRepository, { now: () => new Date("2026-11-13T12:00:00Z") });
    const app = createApp({ logger, checkDatabase: async () => true, odometer: createOdometerService(fakeRepo()), gifts: createGiftService(fakeGiftRepo()), workouts, weight: createWeightService(fakeWeightRepo()), maintenance: createMaintenanceService(fakeMaintenanceRepo()), people: peopleService, keys: issuer.keys });
    call = async (method, url, body, token = ownerToken) => {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (token) headers["cf-access-jwt-assertion"] = token;
      if (method !== "GET") headers[REQUEST_GUARD_HEADER] = REQUEST_GUARD_VALUE;
      return app.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS);
    };
  });
  afterAll(disconnectAppDatabase);
  beforeEach(clearWorkouts);

  it("[AC-HLT-02.1][AC-HLT-02.3] saves a manual workout dated today when only type, minutes and note are sent", async () => {
    const res = await call("POST", "/api/workouts", { type: "Run", minutes: 30, note: "easy" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: expect.any(Number), date: "2026-11-13", type: "Run", minutes: 30, reps: null, note: "easy", source: "manual" });
  });

  it("[AC-HLT-02.1] refuses a request that tries to choose a date or a source, and saves nothing", async () => {
    expect((await call("POST", "/api/workouts", { type: "Run", minutes: 30, date: "2026-01-01" })).status).toBe(400);
    expect((await call("POST", "/api/workouts", { type: "Run", minutes: 30, source: "apple_watch" })).status).toBe(400);
    expect(await (await call("GET", "/api/workouts")).json()).toEqual({ workouts: [] });
  });

  it("[AC-HLT-02.2] edits type, minutes and note and keeps the date and source", async () => {
    await seedWorkout("2026-11-06", "Run", 30, "apple_watch");
    const id = (await (await call("GET", "/api/workouts")).json()).workouts[0].id;
    const res = await call("PUT", `/api/workouts/${id}`, { type: "Hike", minutes: 90, note: "long one" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, date: "2026-11-06", type: "Hike", minutes: 90, reps: null, note: "long one", source: "apple_watch" });
  });

  it("[AC-HLT-02.2] deletes a workout, and answers 404 for one that is not there", async () => {
    const id = (await (await call("POST", "/api/workouts", { type: "Yoga", minutes: 20 })).json()).id;
    expect((await call("DELETE", `/api/workouts/${id}`)).status).toBe(204);
    expect((await call("DELETE", `/api/workouts/${id}`)).status).toBe(404);
    expect((await call("PUT", `/api/workouts/${id}`, { type: "Yoga", minutes: 20 })).status).toBe(404);
    expect(await (await call("GET", "/api/workouts")).json()).toEqual({ workouts: [] });
  });

  it("[AC-HLT-02.3] lists newest first and shows each workout's source", async () => {
    await seedWorkout("2026-11-05", "Run", 30, "apple_watch");
    await seedWorkout("2026-11-06", "Yoga", 40, "manual");
    const list = (await (await call("GET", "/api/workouts")).json()).workouts;
    expect(list.map((w: { date: string; source: string }) => [w.date, w.source])).toEqual([["2026-11-06", "manual"], ["2026-11-05", "apple_watch"]]);
  });

  it("[AC-HLT-02.4] saves pushups with a count and no minutes, lists them, and edits the count", async () => {
    const saved = await call("POST", "/api/workouts", { type: "Pushups", reps: 40 });
    expect(saved.status).toBe(201);
    const record = await saved.json();
    expect(record).toEqual({ id: expect.any(Number), date: "2026-11-13", type: "Pushups", minutes: null, reps: 40, note: null, source: "manual" });
    expect((await (await call("GET", "/api/workouts")).json()).workouts[0]).toEqual(record);
    const edited = await call("PUT", `/api/workouts/${record.id}`, { type: "Pushups", reps: 55 });
    expect((await edited.json()).reps).toBe(55);
  });

  it("[AC-HLT-02.4] refuses pushups without a count, a run without minutes, and a count on a timed workout", async () => {
    for (const bad of [{ type: "Pushups" }, { type: "Pushups", reps: 20, minutes: 5 }, { type: "Run" }, { type: "Run", minutes: 30, reps: 20 }, { type: "Pushups", reps: 10_001 }]) {
      expect((await call("POST", "/api/workouts", bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await (await call("GET", "/api/workouts")).json()).toEqual({ workouts: [] });
  });

  it("[AC-HLT-02.4] the database itself refuses a workout with neither minutes nor a count", async () => {
    await expect(seedWorkout("2026-11-06", "Other", null, "manual", null)).rejects.toThrow(/workouts_minutes_or_reps/);
  });

  it("[AC-HLT-05.6] has no goal until one is set, saves a whole number from 1 to 14, and keeps it", async () => {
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

  it("[AC-HLT-05.6] the database itself refuses a goal outside 1 to 14", async () => {
    await expect(seedWorkoutGoal(0)).rejects.toThrow(/workout_goals_per_week_check/);
    await expect(seedWorkoutGoal(15)).rejects.toThrow(/workout_goals_per_week_check/);
  });

  it("[AC-HLT-05.6] answers 401 to the goal routes without the owner's token", async () => {
    expect((await call("GET", "/api/workouts/goal", undefined, null)).status).toBe(401);
    expect((await call("PUT", "/api/workouts/goal", { perWeek: 3 }, null)).status).toBe(401);
  });

  it("[AC-HLT-03.2][AC-HLT-03.6] imports watch workouts over the real unique index: a repeat adds nothing, a different minute count does, and manual workouts are never matched", async () => {
    const row = { startedAt: "2026-11-05T13:12:33Z", date: "2026-11-05", type: "Run", minutes: 32 };
    await call("POST", "/api/workouts", { type: "Run", minutes: 32 }); // a manual workout of the same type and length has no start time
    expect(await (await call("POST", "/api/workouts/import", { rows: [row, { ...row, minutes: 33 }] })).json()).toEqual({ imported: 2, duplicates: 0 });
    expect(await (await call("POST", "/api/workouts/import", { rows: [row, { ...row, type: "Walk" }] })).json()).toEqual({ imported: 1, duplicates: 1 });
    const list = (await (await call("GET", "/api/workouts")).json()) as { workouts: { source: string; date: string; minutes: number }[] };
    expect(list.workouts.filter((w) => w.source === "apple_watch")).toHaveLength(3);
    expect(list.workouts.filter((w) => w.source === "manual")).toHaveLength(1);
    expect(list.workouts.find((w) => w.source === "apple_watch")?.date).toBe("2026-11-05");
  });

  it("[AC-HLT-03.6] a batch of 500 is accepted in one request, and one row that breaks a rule refuses the whole batch", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), date: "2026-01-01", type: "Walk", minutes: 20 }));
    expect(await (await call("POST", "/api/workouts/import", { rows })).json()).toEqual({ imported: 500, duplicates: 0 });
    expect((await call("POST", "/api/workouts/import", { rows: [...rows.slice(0, 2), { ...rows[2], minutes: 0 }] })).status).toBe(400);
  });

  it("[AC-HLT-02.1] answers 401 without the owner's token", async () => {
    expect((await call("GET", "/api/workouts", undefined, null)).status).toBe(401);
  });
});
