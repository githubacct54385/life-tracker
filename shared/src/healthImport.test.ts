import { describe, expect, it } from "vitest";
import { healthWorkoutRowSchema, importWorkoutsRequestSchema, importWorkoutsResultSchema, MAX_HEALTH_IMPORT_BATCH } from "./healthImport";

const row = (over: Record<string, unknown> = {}) => ({ startedAt: "2026-11-05T13:12:33Z", date: "2026-11-05", type: "Run", minutes: 32, ...over });

describe("the Apple Health import rows (HLT-03)", () => {
  it("[AC-HLT-03.6] accepts a good row, with or without milliseconds, and tidies the type", () => {
    expect(healthWorkoutRowSchema.parse(row())).toEqual(row());
    expect(healthWorkoutRowSchema.safeParse(row({ startedAt: "2026-11-05T13:12:33.000Z" })).success).toBe(true);
    expect(healthWorkoutRowSchema.parse(row({ type: "  Yoga " })).type).toBe("Yoga");
  });

  it("[AC-HLT-03.6] refuses minutes of 0, over a day or not whole, an empty or too long type, a day that does not exist, a start that is not a time or is before 2000, and extra fields", () => {
    for (const bad of [row({ minutes: 0 }), row({ minutes: 1441 }), row({ minutes: 1.5 }), row({ type: "" }), row({ type: "x".repeat(41) }), row({ date: "2026-02-30" }), row({ date: "05/11/2026" }), row({ startedAt: "yesterday" }), row({ startedAt: "1999-12-31T23:59:59Z" }), { ...row(), note: "extra" }]) {
      expect(healthWorkoutRowSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(healthWorkoutRowSchema.safeParse(row({ minutes: 1440, date: "2028-02-29" })).success).toBe(true); // a leap day is a real day
  });

  it("[AC-HLT-03.6] takes 1 to 500 rows in a request and nothing more, and no extra fields", () => {
    expect(MAX_HEALTH_IMPORT_BATCH).toBe(500);
    expect(importWorkoutsRequestSchema.safeParse({ rows: [row()] }).success).toBe(true);
    expect(importWorkoutsRequestSchema.safeParse({ rows: Array.from({ length: 500 }, () => row()) }).success).toBe(true);
    expect(importWorkoutsRequestSchema.safeParse({ rows: [] }).success).toBe(false);
    expect(importWorkoutsRequestSchema.safeParse({ rows: Array.from({ length: 501 }, () => row()) }).success).toBe(false);
    expect(importWorkoutsRequestSchema.safeParse({ rows: [row()], other: 1 }).success).toBe(false);
  });

  it("[AC-HLT-03.2] answers with how many workouts were added and how many were already there, as whole numbers from zero", () => {
    expect(importWorkoutsResultSchema.parse({ imported: 3, duplicates: 0 })).toEqual({ imported: 3, duplicates: 0 });
    expect(importWorkoutsResultSchema.safeParse({ imported: -1, duplicates: 0 }).success).toBe(false);
    expect(importWorkoutsResultSchema.safeParse({ imported: 1.5, duplicates: 0 }).success).toBe(false);
  });
});
