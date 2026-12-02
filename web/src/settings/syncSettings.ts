import type { Api } from "../api/types";
import { loadPreferences, savePreferences } from "./preferences";

/**
 * Makes this device and the person's account agree about the time zone and weight unit (SET-08, AC-SET-08.9). The theme is not part of this:
 * it stays on each device.
 * - Nothing saved on the account yet (the first time): this device's values are saved to it, so nobody sets anything again.
 * - Values saved on the account: they win and replace this device's. A value the account does not have yet is filled from this device.
 * Returns "applied" when this device's values changed, so the screen can draw again with the right unit and zone.
 */
export async function syncSettings(api: Api): Promise<"uploaded" | "applied" | "same"> {
  const server = await api.getSettings();
  const local = loadPreferences();
  if (server.timeZone === null && server.weightUnit === null) {
    await api.saveSettings({ timeZone: local.timeZone, weightUnit: local.weightUnit });
    return "uploaded";
  }
  const missing: { timeZone?: string; weightUnit?: "lb" | "kg" } = {};
  if (server.timeZone === null) missing.timeZone = local.timeZone;
  if (server.weightUnit === null) missing.weightUnit = local.weightUnit;
  if (Object.keys(missing).length > 0) await api.saveSettings(missing);
  const next = { ...local, timeZone: server.timeZone ?? local.timeZone, weightUnit: server.weightUnit ?? local.weightUnit };
  if (next.timeZone === local.timeZone && next.weightUnit === local.weightUnit) return "same";
  savePreferences(next);
  return "applied";
}
