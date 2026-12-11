import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { loadPreferences, savePreferences } from "./preferences";
import { syncSettings } from "./syncSettings";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

const device = (timeZone: string) => savePreferences({ theme: "dark", timeZone });
const account = (settings: { timeZone: string | null }): Api => ({ ...createDemoApi(), getSettings: async () => settings, saveSettings: vi.fn(async (patch) => ({ timeZone: patch.timeZone ?? settings.timeZone })) });

describe("settings that follow a person between devices (SET-08)", () => {
  it("[AC-SET-08.9] the first time, this device's time zone is saved to the account, and nothing on the device changes", async () => {
    device("America/Chicago");
    const api = account({ timeZone: null });
    expect(await syncSettings(api)).toBe("uploaded");
    expect(api.saveSettings).toHaveBeenCalledWith({ timeZone: "America/Chicago" });
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "America/Chicago" });
  });

  it("[AC-SET-08.9] a time zone saved on the account replaces this device's, and the theme is left alone", async () => {
    device("America/Chicago");
    const api = account({ timeZone: "Europe/London" });
    expect(await syncSettings(api)).toBe("applied");
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "Europe/London" });
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.9] says nothing changed when the device already agrees", async () => {
    device("Europe/London");
    const same = account({ timeZone: "Europe/London" });
    expect(await syncSettings(same)).toBe("same");
    expect(same.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.9] leaves this device's values alone when the account cannot be reached", async () => {
    device("America/Chicago");
    const api: Api = { ...createDemoApi(), getSettings: async () => Promise.reject(new Error("down")) };
    await expect(syncSettings(api)).rejects.toThrow();
    expect(loadPreferences()).toMatchObject({ timeZone: "America/Chicago" });
  });
});
