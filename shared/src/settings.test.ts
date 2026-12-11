import { describe, expect, it } from "vitest";
import { saveSettingsRequestSchema, settingsSchema } from "./settings";
import { DEFAULT_MENU_ITEMS, MENU_ITEMS, inMenuOrder, menuItemsSchema } from "./navItems";

describe("a person's settings (SET-08)", () => {
  it("[AC-SET-08.9] a setting that was never saved is null", () => {
    expect(settingsSchema.parse({ timeZone: null, menuItems: null })).toEqual({ timeZone: null, menuItems: null });
    expect(settingsSchema.parse({ timeZone: "Europe/London", menuItems: ["giving", "car", "homework"] })).toEqual({ timeZone: "Europe/London", menuItems: ["giving", "car", "homework"] });
  });

  it("[AC-SET-08.9] accepts a real time zone, or a menu, or both", () => {
    expect(saveSettingsRequestSchema.safeParse({ timeZone: "America/Chicago" }).success).toBe(true);
    expect(saveSettingsRequestSchema.safeParse({ menuItems: ["groceries", "car", "homework"] }).success).toBe(true);
    expect(saveSettingsRequestSchema.safeParse({ timeZone: "UTC", menuItems: DEFAULT_MENU_ITEMS }).success).toBe(true);
  });

  it("[AC-SET-08.9] refuses a time zone that is not real, a field that is not a setting, and a request that saves nothing", () => {
    for (const bad of [{}, { timeZone: "Mars/Olympus" }, { timeZone: "" }, { weightUnit: "kg" }, { theme: "dark" }]) {
      expect(saveSettingsRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("[AC-SET-08.10] a menu is exactly three different known items, and the default is one of them", () => {
    expect(menuItemsSchema.safeParse(DEFAULT_MENU_ITEMS).success).toBe(true);
    for (const bad of [[], ["giving"], ["giving", "car"], ["giving", "giving", "car"], MENU_ITEMS, ["giving", "car", "health"], ["giving", "car", "more"]]) {
      expect(menuItemsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("[AC-SET-08.10] puts chosen items in the menu's own order, whatever order they were chosen in", () => {
    expect(inMenuOrder(["homework", "giving", "car"])).toEqual(["giving", "car", "homework"]);
    expect(inMenuOrder(["car", "groceries", "giving"])).toEqual(["giving", "groceries", "car"]);
  });
});
