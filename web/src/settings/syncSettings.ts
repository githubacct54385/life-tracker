import type { Api } from "../api/types";
import { loadPreferences, savePreferences } from "./preferences";

/**
 * Makes this device and the person's account agree about the time zone (SET-08, AC-SET-08.9). The theme is not part of this:
 * it stays on each device.
 * - Nothing saved on the account yet (the first time): this device's time zone is saved to it, so nobody sets anything again.
 * - A time zone saved on the account wins and replaces this device's.
 * Returns "applied" when this device's value changed, so the screen can draw again with the right zone.
 */
export async function syncSettings(api: Api): Promise<"uploaded" | "applied" | "same"> {
  const server = await api.getSettings();
  const local = loadPreferences();
  if (server.timeZone === null) {
    await api.saveSettings({ timeZone: local.timeZone });
    return "uploaded";
  }
  if (server.timeZone === local.timeZone) return "same";
  savePreferences({ ...local, timeZone: server.timeZone });
  return "applied";
}
