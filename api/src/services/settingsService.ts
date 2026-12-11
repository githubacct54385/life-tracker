// A person's settings that follow them between devices (SET-08, AC-SET-08.9). The caller has already validated the shape (a real time zone, three different menu items).
import type { Settings, SaveSettingsRequest } from "@life-tracker/shared";
import { settingsRepository, type SettingsRepository } from "../repositories/settingsRepository.js";

export interface SettingsService {
  get(): Promise<Settings>;
  save(patch: SaveSettingsRequest): Promise<Settings>;
}

export function createSettingsService(repo: SettingsRepository): SettingsService {
  return { get: () => repo.get(), save: (patch) => repo.save(patch) };
}

export const settingsService = createSettingsService(settingsRepository);
