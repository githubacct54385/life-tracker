import { getPool } from "../db/connection.js";
import { currentUserId } from "../db/requestUser.js";

/** A person's saved settings. A value that was never saved is null. */
export interface StoredSettings {
  timeZone: string | null;
  weightUnit: "lb" | "kg" | null;
}

/** SQL for a person's settings (SET-08). Always for the person this request is for. No business rules: those live in services/settingsService.ts. */
export interface SettingsRepository {
  get(): Promise<StoredSettings>;
  /** Saves the values given (a value that is left out is kept) and returns all of them. */
  save(patch: { timeZone?: string; weightUnit?: "lb" | "kg" }): Promise<StoredSettings>;
}

interface Row {
  time_zone: string | null;
  weight_unit: "lb" | "kg" | null;
}
const toSettings = (row: Row | undefined): StoredSettings => ({ timeZone: row?.time_zone ?? null, weightUnit: row?.weight_unit ?? null });

export const settingsRepository: SettingsRepository = {
  async get() {
    const result = await getPool().query<Row>("SELECT time_zone, weight_unit FROM user_settings WHERE user_id = $1", [currentUserId()]);
    return toSettings(result.rows[0]);
  },

  async save(patch) {
    const result = await getPool().query<Row>(
      `INSERT INTO user_settings (user_id, time_zone, weight_unit) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET time_zone = COALESCE($2, user_settings.time_zone), weight_unit = COALESCE($3, user_settings.weight_unit), updated_at = now()
       RETURNING time_zone, weight_unit`,
      [currentUserId(), patch.timeZone ?? null, patch.weightUnit ?? null],
    );
    return toSettings(result.rows[0]);
  },
};
