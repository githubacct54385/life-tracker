// SET-08 (AC-SET-08.9): a person's settings through the whole API, with an in-memory store. Synthetic data only.
import { REQUEST_GUARD_HEADER, REQUEST_GUARD_VALUE } from "@life-tracker/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createGiftService } from "./services/giftService.js";
import { createMaintenanceService } from "./services/maintenanceService.js";
import { createOdometerService } from "./services/odometerService.js";
import { createPeopleService } from "./services/peopleService.js";
import { createSettingsService } from "./services/settingsService.js";
import { createLogger } from "./telemetry/logger.js";
import { createTestIssuer, TEST_SETTINGS } from "./testing/accessTokens.js";
import { fakeGiftRepo } from "./testing/fakeGiftRepository.js";
import { fakeMaintenanceRepo } from "./testing/fakeMaintenanceRepository.js";
import { fakeRepo } from "./testing/fakeOdometerRepository.js";
import { fakeUsers } from "./testing/fakeUsers.js";
import type { SettingsRepository, StoredSettings } from "./repositories/settingsRepository.js";

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
let token: string;
beforeAll(async () => {
  issuer = await createTestIssuer();
  token = await issuer.sign(TEST_SETTINGS.OWNER_EMAIL);
});

function setup() {
  const lines: string[] = [];
  let state: StoredSettings = { timeZone: null, menuItems: null };
  const repo: SettingsRepository = {
    get: async () => ({ ...state }),
    save: async (patch) => (state = { timeZone: patch.timeZone ?? state.timeZone, menuItems: patch.menuItems ?? state.menuItems }),
  };
  const app = createApp({
    logger: createLogger((_level: string, line: string) => lines.push(line)),
    checkDatabase: async () => true,
    odometer: createOdometerService(fakeRepo()),
    gifts: createGiftService(fakeGiftRepo()),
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
  it("[AC-SET-08.9] starts empty and saves the time zone, and a later save changes it", async () => {
    const { call } = setup();
    expect(await (await call("GET")).json()).toEqual({ timeZone: null, menuItems: null });
    expect(await (await call("PUT", { timeZone: "America/Chicago" })).json()).toEqual({ timeZone: "America/Chicago", menuItems: null });
    expect(await (await call("PUT", { timeZone: "Europe/London" })).json()).toEqual({ timeZone: "Europe/London", menuItems: null });
    expect(await (await call("GET")).json()).toEqual({ timeZone: "Europe/London", menuItems: null });
  });

  it("[AC-SET-08.11] saves the three menu items, and a save of one value keeps the other", async () => {
    const { call } = setup();
    expect(await (await call("PUT", { menuItems: ["giving", "car", "homework"] })).json()).toEqual({ timeZone: null, menuItems: ["giving", "car", "homework"] });
    expect(await (await call("PUT", { timeZone: "Asia/Tokyo" })).json()).toEqual({ timeZone: "Asia/Tokyo", menuItems: ["giving", "car", "homework"] });
    expect(await (await call("GET")).json()).toEqual({ timeZone: "Asia/Tokyo", menuItems: ["giving", "car", "homework"] });
  });

  it("[AC-SET-08.11] refuses a menu that is not exactly three different known items, and keeps what was saved", async () => {
    const { call } = setup();
    await call("PUT", { menuItems: ["giving", "groceries", "car"] });
    for (const menuItems of [[], ["giving"], ["giving", "car"], ["giving", "giving", "car"], ["giving", "car", "groceries", "homework"], ["giving", "car", "health"], ["giving", "car", "home"], "giving"]) {
      expect((await call("PUT", { menuItems })).status, JSON.stringify(menuItems)).toBe(400);
    }
    expect(await (await call("GET")).json()).toEqual({ timeZone: null, menuItems: ["giving", "groceries", "car"] });
  });

  it("[AC-SET-08.9] refuses a time zone that is not real, a field that is not a setting, and a save of nothing, and keeps what was saved", async () => {
    const { call } = setup();
    await call("PUT", { timeZone: "Europe/London" });
    for (const body of [{ timeZone: "Mars/Olympus" }, { timeZone: "" }, { weightUnit: "kg" }, {}, { theme: "dark" }, "text"]) expect((await call("PUT", body)).status, JSON.stringify(body)).toBe(400);
    expect(await (await call("GET")).json()).toEqual({ timeZone: "Europe/London", menuItems: null });
  });

  it("[AC-SET-08.9] answers nothing to someone who is not signed in", async () => {
    const { call } = setup();
    expect((await call("GET", undefined, false)).status).toBe(401);
    expect((await call("PUT", { timeZone: "Europe/London" }, false)).status).toBe(401);
  });

  it("[AC-SET-08.9] logs that settings were saved, with no value and no address", async () => {
    const { call, lines } = setup();
    await call("PUT", { timeZone: "America/Chicago" });
    const log = lines.join("\n");
    expect(log).toContain("account.save_settings");
    expect(log).not.toContain("Chicago");
    expect(log).not.toContain(TEST_SETTINGS.OWNER_EMAIL!);
  });
});
