import { z } from "zod";
import { isValidTimeZone } from "./timeZone.js";
import { menuItemsSchema } from "./navItems.js";

// A person's settings that follow them between devices (SET-08, AC-SET-08.9): the time zone and which items sit in the main menu. The theme
// stays on each device. A value that was never saved is null.

export const settingsSchema = z.object({ timeZone: z.string().nullable(), menuItems: menuItemsSchema.nullable() });
export type Settings = z.infer<typeof settingsSchema>;

/** What a person changes: either value or both, at least one. A time zone must be a real one, and the menu is exactly three different items. */
export const saveSettingsRequestSchema = z
  .object({
    timeZone: z.string().refine(isValidTimeZone, "That is not a time zone.").optional(),
    menuItems: menuItemsSchema.optional(),
  })
  .refine((value) => value.timeZone !== undefined || value.menuItems !== undefined, "Nothing to save.");
export type SaveSettingsRequest = z.infer<typeof saveSettingsRequestSchema>;
