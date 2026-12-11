// A person's settings that follow them between devices (SET-08, AC-SET-08.9). The caller has already validated the shape (a real time zone).
import { settingsRepository, type SettingsRepository } from "../repositories/settingsRepository.js";

export interface SettingsService {
  get(): Promise<{ timeZone: string | null }>;
  save(patch: { timeZone?: string }): Promise<{ timeZone: string | null }>;
}

export function createSettingsService(repo: SettingsRepository): SettingsService {
  return { get: () => repo.get(), save: (patch) => repo.save(patch) };
}

export const settingsService = createSettingsService(settingsRepository);
