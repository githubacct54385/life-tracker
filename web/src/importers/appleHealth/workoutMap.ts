import type { HealthWorkoutRow } from "@life-tracker/shared";
import { MAX_WORKOUT_MINUTES } from "@life-tracker/shared";
import type { RawWorkout } from "./workoutScanner";

// Turns what the watch wrote into a row the API accepts (HLT-03). Known activity types become the app's own; anything else is "Other".

const TYPES: Record<string, string> = {
  HKWorkoutActivityTypeRunning: "Run",
  HKWorkoutActivityTypeWalking: "Walk",
  HKWorkoutActivityTypeCycling: "Cycle",
  HKWorkoutActivityTypeSwimming: "Swim",
  HKWorkoutActivityTypeTraditionalStrengthTraining: "Strength",
  HKWorkoutActivityTypeFunctionalStrengthTraining: "Strength",
  HKWorkoutActivityTypeYoga: "Yoga",
  HKWorkoutActivityTypeHiking: "Hike",
};

export const appTypeOf = (activity: string | undefined): string => (activity ? TYPES[activity] ?? "Other" : "Other");

/** "2026-11-05 07:12:33 -0600" as the instant it started (UTC) and the day as the watch wrote it. Undefined for anything else. */
function startOf(value: string | undefined): { startedAt: string; date: string } | undefined {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const instant = new Date(`${match[1]}T${match[2]}${match[3]}${match[4]}:${match[5]}`);
  return Number.isNaN(instant.getTime()) ? undefined : { startedAt: instant.toISOString(), date: match[1]! };
}

const UNIT_TO_MINUTES: Record<string, number> = { min: 1, sec: 1 / 60, s: 1 / 60, hr: 60, h: 60 };

/** The whole minutes of a workout (rounded), or undefined when the length is missing, zero or longer than a day. */
function minutesOf(duration: string | undefined, unit: string | undefined): number | undefined {
  const value = Number(duration);
  const factor = UNIT_TO_MINUTES[unit ?? "min"];
  if (!duration || !Number.isFinite(value) || factor === undefined) return undefined;
  const minutes = Math.round(value * factor);
  return minutes >= 1 && minutes <= MAX_WORKOUT_MINUTES ? minutes : undefined;
}

/** A row for the API, or undefined when the workout cannot be used (no readable start, or a length of nothing or over a day). */
export function toHealthRow(raw: RawWorkout): HealthWorkoutRow | undefined {
  const start = startOf(raw.startDate);
  const minutes = minutesOf(raw.duration, raw.durationUnit);
  if (!start || minutes === undefined) return undefined;
  return { ...start, type: appTypeOf(raw.workoutActivityType), minutes };
}
