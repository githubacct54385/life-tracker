import { z } from "zod";
import { isValidTimeZone } from "./timeZone.js";

// A person's settings that follow them between devices (SET-08, AC-SET-08.9): the time zone and the weight unit. The theme stays on each
// device, and the weekly workout goal already has its own route. A value that was never saved is null.

export const weightUnitSchema = z.enum(["lb", "kg"]);

export const settingsSchema = z.object({ timeZone: z.string().nullable(), weightUnit: weightUnitSchema.nullable() });
export type Settings = z.infer<typeof settingsSchema>;

/** What a person changes: either value or both, at least one. A time zone must be a real one. */
export const saveSettingsRequestSchema = z
  .object({
    timeZone: z.string().refine(isValidTimeZone, "That is not a time zone.").optional(),
    weightUnit: weightUnitSchema.optional(),
  })
  .refine((value) => value.timeZone !== undefined || value.weightUnit !== undefined, "Nothing to save.");
export type SaveSettingsRequest = z.infer<typeof saveSettingsRequestSchema>;
