import { z } from "zod";
import { isValidTimeZone } from "./timeZone.js";

// A person's settings that follow them between devices (SET-08, AC-SET-08.9): the time zone. The theme stays on each
// device. A value that was never saved is null.

export const settingsSchema = z.object({ timeZone: z.string().nullable() });
export type Settings = z.infer<typeof settingsSchema>;

/** What a person changes. A time zone must be a real one. */
export const saveSettingsRequestSchema = z
  .object({
    timeZone: z.string().refine(isValidTimeZone, "That is not a time zone.").optional(),
  })
  .refine((value) => value.timeZone !== undefined, "Nothing to save.");
export type SaveSettingsRequest = z.infer<typeof saveSettingsRequestSchema>;
