import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { loadPreferences, savePreferences } from "./preferences";
import { syncSettings } from "./syncSettings";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

const device = (timeZone: string, weightUnit: "lb" | "kg") => savePreferences({ theme: "dark", timeZone, weightUnit });
const account = (settings: { timeZone: string | null; weightUnit: "lb" | "kg" | null }): Api => ({ ...createDemoApi(), getSettings: async () => settings, saveSettings: vi.fn(async (patch) => ({ timeZone: patch.timeZone ?? settings.timeZone, weightUnit: patch.weightUnit ?? settings.weightUnit })) });

describe("settings that follow a person between devices (SET-08)", () => {
  it("[AC-SET-08.9] the first time, this device's time zone and unit are saved to the account, and nothing on the device changes", async () => {
    device("America/Chicago", "kg");
    const api = account({ timeZone: null, weightUnit: null });
    expect(await syncSettings(api)).toBe("uploaded");
    expect(api.saveSettings).toHaveBeenCalledWith({ timeZone: "America/Chicago", weightUnit: "kg" });
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "America/Chicago", weightUnit: "kg" });
  });

  it("[AC-SET-08.9] values saved on the account replace this device's, and the theme is left alone", async () => {
    device("America/Chicago", "lb");
    const api = account({ timeZone: "Europe/London", weightUnit: "kg" });
    expect(await syncSettings(api)).toBe("applied");
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "Europe/London", weightUnit: "kg" });
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.9] says nothing changed when the device already agrees, and fills in a value the account does not have yet", async () => {
    device("Europe/London", "kg");
    const same = account({ timeZone: "Europe/London", weightUnit: "kg" });
    expect(await syncSettings(same)).toBe("same");
    const partial = account({ timeZone: "Europe/London", weightUnit: null });
    expect(await syncSettings(partial)).toBe("same");
    expect(partial.saveSettings).toHaveBeenCalledWith({ weightUnit: "kg" });
  });

  it("[AC-SET-08.9] leaves this device's values alone when the account cannot be reached", async () => {
    device("America/Chicago", "lb");
    const api: Api = { ...createDemoApi(), getSettings: async () => Promise.reject(new Error("down")) };
    await expect(syncSettings(api)).rejects.toThrow();
    expect(loadPreferences()).toMatchObject({ timeZone: "America/Chicago", weightUnit: "lb" });
  });
});
