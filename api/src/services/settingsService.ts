// A person's settings that follow them between devices (SET-08, AC-SET-08.9). The caller has already validated the shape (a real time zone, lb or kg).
import { settingsRepository, type SettingsRepository } from "../repositories/settingsRepository.js";

export interface SettingsService {
  get(): Promise<{ timeZone: string | null; weightUnit: "lb" | "kg" | null }>;
  save(patch: { timeZone?: string; weightUnit?: "lb" | "kg" }): Promise<{ timeZone: string | null; weightUnit: "lb" | "kg" | null }>;
}

export function createSettingsService(repo: SettingsRepository): SettingsService {
  return { get: () => repo.get(), save: (patch) => repo.save(patch) };
}

export const settingsService = createSettingsService(settingsRepository);
