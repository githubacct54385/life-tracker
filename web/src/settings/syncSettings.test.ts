import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@life-tracker/shared";
import type { Api } from "../api/types";
import { createDemoApi } from "../demo/demoApi";
import { loadPreferences, savePreferences } from "./preferences";
import { syncSettings } from "./syncSettings";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

const device = (timeZone: string, menuItems: Settings["menuItems"] = null) => savePreferences({ theme: "dark", timeZone, menuItems });
const account = (settings: Settings): Api => ({ ...createDemoApi(), getSettings: async () => settings, saveSettings: vi.fn(async (patch) => ({ timeZone: patch.timeZone ?? settings.timeZone, menuItems: patch.menuItems ?? settings.menuItems })) });

describe("settings that follow a person between devices (SET-08)", () => {
  it("[AC-SET-08.9] the first time, this device's time zone is saved to the account, and nothing on the device changes", async () => {
    device("America/Chicago");
    const api = account({ timeZone: null, menuItems: null });
    expect(await syncSettings(api)).toBe("uploaded");
    expect(api.saveSettings).toHaveBeenCalledWith({ timeZone: "America/Chicago" }); // a menu that was never chosen is not saved
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "America/Chicago", menuItems: null });
  });

  it("[AC-SET-08.9] a time zone saved on the account replaces this device's, and the theme is left alone", async () => {
    device("America/Chicago");
    const api = account({ timeZone: "Europe/London", menuItems: null });
    expect(await syncSettings(api)).toBe("applied");
    expect(loadPreferences()).toMatchObject({ theme: "dark", timeZone: "Europe/London" });
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.9] says nothing changed when the device already agrees", async () => {
    device("Europe/London");
    const same = account({ timeZone: "Europe/London", menuItems: null });
    expect(await syncSettings(same)).toBe("same");
    expect(same.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.11] a menu chosen on this device is saved to an account that has none, and a menu on the account replaces this device's", async () => {
    device("Europe/London", ["giving", "car", "homework"]);
    const empty = account({ timeZone: "Europe/London", menuItems: null });
    expect(await syncSettings(empty)).toBe("uploaded");
    expect(empty.saveSettings).toHaveBeenCalledWith({ menuItems: ["giving", "car", "homework"] });
    const saved = account({ timeZone: "Europe/London", menuItems: ["groceries", "car", "homework"] });
    expect(await syncSettings(saved)).toBe("applied");
    expect(loadPreferences().menuItems).toEqual(["groceries", "car", "homework"]);
    expect(saved.saveSettings).not.toHaveBeenCalled();
  });

  it("[AC-SET-08.11] a menu that is not three different known items in saved preferences counts as no choice", () => {
    localStorage.setItem("life-tracker.preferences", JSON.stringify({ theme: "system", timeZone: "UTC", menuItems: ["giving", "giving", "car"] }));
    expect(loadPreferences().menuItems).toBeNull();
    localStorage.setItem("life-tracker.preferences", JSON.stringify({ theme: "system", timeZone: "UTC", menuItems: ["car", "giving", "homework"] }));
    expect(loadPreferences().menuItems).toEqual(["giving", "car", "homework"]);
  });

  it("[AC-SET-08.9] leaves this device's values alone when the account cannot be reached", async () => {
    device("America/Chicago");
    const api: Api = { ...createDemoApi(), getSettings: async () => Promise.reject(new Error("down")) };
    await expect(syncSettings(api)).rejects.toThrow();
    expect(loadPreferences()).toMatchObject({ timeZone: "America/Chicago" });
  });
});
