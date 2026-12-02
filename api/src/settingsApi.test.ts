// SET-08 (AC-SET-08.9): a person's settings through the whole API, with an in-memory store. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createSettingsService } from "./services/settingsService.js";
import { createWeightService } from "./services/weightService.js";
import { createWorkoutService } from "./services/workoutService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import { fakeWeightRepo } from "./testing/fakeWeightRepository.js";
import { fakeWorkoutRepo } from "./testing/fakeWorkoutRepository.js";
import type { SettingsRepository, StoredSettings } from "./repositories/settingsRepository.js";

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
let token: string;
beforeAll(async () => {
  issuer = await createTestIssuer();
  token = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
});

function setup() {
  const lines: string[] = [];
  let state: StoredSettings = { timeZone: null, weightUnit: null };
  const repo: SettingsRepository = {
    get: async () => ({ ...state }),
    save: async (patch) => (state = { timeZone: patch.timeZone ?? state.timeZone, weightUnit: patch.weightUnit ?? state.weightUnit }),
  };
  const app = createApp({
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
    workouts: createWorkoutService(fakeWorkoutRepo()),
    weight: createWeightService(fakeWeightRepo()),
    maintenance: createMaintenanceService(fakeMaintenanceRepo()),
    people: createPeopleService(fakeUsers()),
    settings: createSettingsService(repo),
    keys: issuer.keys,
  });
  const call = (method: string, body?: unknown, signedIn = true) => {
    const headers: Record<string, string> = { [REQUEST_GUARD_HEADER]: REQUEST_GUARD_VALUE };
    if (signedIn) headers["cf-access-jwt-assertion"] = token;
    if (body !== undefined) headers["content-type"] = "application/json";
    return Promise.resolve(app.request("/api/me/settings", { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, TEST_SETTINGS));
  };
  return { call, lines };
}

describe("a person's settings (SET-08.9)", () => {
  it("[AC-SET-08.9] starts empty, saves the time zone and weight unit, and keeps a value that a later save leaves out", async () => {
    const { call } = setup();
    expect(await (await call("GET")).json()).toEqual({ timeZone: null, weightUnit: null });
    expect(await (await call("PUT", { timeZone: "America/Chicago", weightUnit: "kg" })).json()).toEqual({ timeZone: "America/Chicago", weightUnit: "kg" });
    expect(await (await call("PUT", { weightUnit: "lb" })).json()).toEqual({ timeZone: "America/Chicago", weightUnit: "lb" });
    expect(await (await call("GET")).json()).toEqual({ timeZone: "America/Chicago", weightUnit: "lb" });
  });

  it("[AC-SET-08.9] refuses a time zone that is not real, a unit that is not lb or kg, and a save of nothing, and keeps what was saved", async () => {
    const { call } = setup();
    await call("PUT", { timeZone: "Europe/London", weightUnit: "kg" });
    for (const body of [{ timeZone: "Mars/Olympus" }, { timeZone: "" }, { weightUnit: "stone" }, {}, { theme: "dark" }, "text"]) expect((await call("PUT", body)).status, JSON.stringify(body)).toBe(400);
    expect(await (await call("GET")).json()).toEqual({ timeZone: "Europe/London", weightUnit: "kg" });
  });

  it("[AC-SET-08.9] answers nothing to someone who is not signed in", async () => {
    const { call } = setup();
    expect((await call("GET", undefined, false)).status).toBe(401);
    expect((await call("PUT", { weightUnit: "kg" }, false)).status).toBe(401);
  });

  it("[AC-SET-08.9] logs that settings were saved, with no value and no address", async () => {
    const { call, lines } = setup();
    await call("PUT", { timeZone: "America/Chicago", weightUnit: "kg" });
    const log = lines.join("\n");
    expect(log).toContain("account.save_settings");
    expect(log).not.toContain("Chicago");
    expect(log).not.toContain(TEST_SETTINGS.OWNER_EMAIL!);
  });
});
