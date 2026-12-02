import { describe, expect, it } from "vitest";
import { saveSettingsRequestSchema, settingsSchema, weightUnitSchema } from "./settings";

describe("a person's settings (SET-08)", () => {
  it("[AC-SET-08.9] has a weight unit of lb or kg, and a setting that was never saved is null", () => {
    expect(weightUnitSchema.options).toEqual(["lb", "kg"]);
    expect(settingsSchema.parse({ timeZone: null, weightUnit: null })).toEqual({ timeZone: null, weightUnit: null });
    expect(settingsSchema.parse({ timeZone: "Europe/London", weightUnit: "kg" })).toEqual({ timeZone: "Europe/London", weightUnit: "kg" });
    expect(settingsSchema.safeParse({ timeZone: null, weightUnit: "stone" }).success).toBe(false);
  });

  it("[AC-SET-08.9] accepts a real time zone, a unit, or both, and nothing else", () => {
    expect(saveSettingsRequestSchema.safeParse({ timeZone: "America/Chicago" }).success).toBe(true);
    expect(saveSettingsRequestSchema.safeParse({ weightUnit: "kg" }).success).toBe(true);
    expect(saveSettingsRequestSchema.safeParse({ timeZone: "UTC", weightUnit: "lb" }).success).toBe(true);
  });

  it("[AC-SET-08.9] refuses a time zone that is not real, an unknown unit, and a request that saves nothing", () => {
    for (const bad of [{}, { timeZone: "Mars/Olympus" }, { timeZone: "" }, { weightUnit: "stone" }, { theme: "dark" }]) {
      expect(saveSettingsRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
