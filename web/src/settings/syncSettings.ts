import type { Api } from "../api/types";
import { inMenuOrder, type SaveSettingsRequest } from "@life-tracker/shared";
import { loadPreferences, savePreferences } from "./preferences";

const sameItems = (a: readonly string[] | null, b: readonly string[] | null) => (a === null || b === null ? a === b : a.length === b.length && a.every((item, i) => item === b[i]));

/**
 * Makes this device and the person's account agree about the time zone and the menu choice (SET-08, AC-SET-08.9, AC-SET-08.10). The theme is
 * not part of this: it stays on each device.
 * - Nothing saved on the account yet (the first time): this device's values are saved to it, so nobody sets anything again. A menu that was
 *   never chosen on this device is not saved, so the account keeps "never chose".
 * - Values saved on the account: they win and replace this device's.
 * Returns "applied" when this device's values changed, so the screen can draw again with the right zone and menu.
 */
export async function syncSettings(api: Api): Promise<"uploaded" | "applied" | "same"> {
  const server = await api.getSettings();
  const local = loadPreferences();
  const missing: SaveSettingsRequest = {};
  if (server.timeZone === null) missing.timeZone = local.timeZone;
  if (server.menuItems === null && local.menuItems !== null) missing.menuItems = local.menuItems;
  const uploaded = Object.keys(missing).length > 0;
  if (uploaded) await api.saveSettings(missing);
  const next = {
    ...local,
    timeZone: server.timeZone ?? local.timeZone,
    menuItems: server.menuItems === null ? local.menuItems : inMenuOrder(server.menuItems),
  };
  if (next.timeZone === local.timeZone && sameItems(next.menuItems, local.menuItems)) return uploaded ? "uploaded" : "same";
  savePreferences(next);
  return "applied";
}
