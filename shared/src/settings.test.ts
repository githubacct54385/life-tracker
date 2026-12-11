import { describe, expect, it } from "vitest";
import { saveSettingsRequestSchema, settingsSchema } from "./settings";

describe("a person's settings (SET-08)", () => {
  it("[AC-SET-08.9] a setting that was never saved is null", () => {
    expect(settingsSchema.parse({ timeZone: null })).toEqual({ timeZone: null });
    expect(settingsSchema.parse({ timeZone: "Europe/London" })).toEqual({ timeZone: "Europe/London" });
  });

  it("[AC-SET-08.9] accepts a real time zone, and nothing else", () => {
    expect(saveSettingsRequestSchema.safeParse({ timeZone: "America/Chicago" }).success).toBe(true);
  });

  it("[AC-SET-08.9] refuses a time zone that is not real, a field that is not a setting, and a request that saves nothing", () => {
    for (const bad of [{}, { timeZone: "Mars/Olympus" }, { timeZone: "" }, { weightUnit: "kg" }, { theme: "dark" }]) {
      expect(saveSettingsRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
