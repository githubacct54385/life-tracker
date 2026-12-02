import { z } from "zod";
import { MAX_WORKOUT_MINUTES, MAX_WORKOUT_TYPE_LENGTH } from "./workoutLog.js";

// The Apple Health import (HLT-03, ADR-0009). The export ZIP is opened in the browser; only these validated workout rows reach the API.
// The file itself never arrives and is never stored (hard rule 5).

/** The most rows one request may carry. A bigger import is sent in several requests, each in its own transaction and safe to repeat (docs/workers-limits.md). */
export const MAX_HEALTH_IMPORT_BATCH = 500;

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    const check = new Date(Date.UTC(y, m - 1, d));
    return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
  }, "Not a calendar date");

/** One workout from the watch. `startedAt` is the instant it started (UTC); `date` is the calendar day as the watch wrote it, so no time zone is guessed. */
export const healthWorkoutRowSchema = z
  .object({
    startedAt: z.string().datetime().refine((value) => Date.parse(value) >= Date.UTC(2000, 0, 1), "Too early to be a real workout"),
    date: calendarDate,
    type: z.string().trim().min(1).max(MAX_WORKOUT_TYPE_LENGTH),
    minutes: z.number().int().min(1).max(MAX_WORKOUT_MINUTES),
  })
  .strict();
export type HealthWorkoutRow = z.infer<typeof healthWorkoutRowSchema>;

/** Body of POST /api/workouts/import. The server validates every row again (never trust the browser). */
export const importWorkoutsRequestSchema = z.object({ rows: z.array(healthWorkoutRowSchema).min(1).max(MAX_HEALTH_IMPORT_BATCH) }).strict();
export type ImportWorkoutsRequest = z.infer<typeof importWorkoutsRequestSchema>;

export const importWorkoutsResultSchema = z.object({
  /** Workouts added. */
  imported: z.number().int().min(0),
  /** Rows skipped because a workout with the same start time, type and minutes already existed (or repeated in the request). */
  duplicates: z.number().int().min(0),
});
export type ImportWorkoutsResult = z.infer<typeof importWorkoutsResultSchema>;
