import type { MenuItem } from "@life-tracker/shared";
import { getPool } from "../db/connection.js";
import { currentUserId } from "../db/requestUser.js";

/** A person's saved settings. A value that was never saved is null. */
export interface StoredSettings {
  timeZone: string | null;
  menuItems: MenuItem[] | null;
}

/** SQL for a person's settings (SET-08). Always for the person this request is for. No business rules: those live in services/settingsService.ts. */
export interface SettingsRepository {
  get(): Promise<StoredSettings>;
  /** Saves the values given (a value that is left out is kept) and returns all of them. */
  save(patch: { timeZone?: string; menuItems?: MenuItem[] }): Promise<StoredSettings>;
}

interface Row {
  time_zone: string | null;
  menu_items: MenuItem[] | null;
}
const toSettings = (row: Row | undefined): StoredSettings => ({ timeZone: row?.time_zone ?? null, menuItems: row?.menu_items ?? null });

export const settingsRepository: SettingsRepository = {
  async get() {
    const result = await getPool().query<Row>("SELECT time_zone, menu_items FROM user_settings WHERE user_id = $1", [currentUserId()]);
    return toSettings(result.rows[0]);
  },

  async save(patch) {
    const result = await getPool().query<Row>(
      `INSERT INTO user_settings (user_id, time_zone, menu_items) VALUES ($1, $2, $3::text[])
       ON CONFLICT (user_id) DO UPDATE SET time_zone = COALESCE($2, user_settings.time_zone), menu_items = COALESCE($3::text[], user_settings.menu_items), updated_at = now()
       RETURNING time_zone, menu_items`,
      [currentUserId(), patch.timeZone ?? null, patch.menuItems ?? null],
    );
    return toSettings(result.rows[0]);
  },
};
