// Business rules for manually logged workouts (HLT-02). A manual workout is dated when it is saved (AC-HLT-02.1),
// so the caller never supplies a date. Nothing here touches SQL.
import { isValidTimeZone, type HealthWorkoutRow, type ImportWorkoutsResult, type SaveWorkoutRequest } from "@life-tracker/shared";
import { workoutRepository, type StoredWorkout, type WorkoutRepository } from "../repositories/workoutRepository.js";
import { calendarDateIn, DEFAULT_OWNER_TIME_ZONE } from "./odometerService.js";

export interface WorkoutService {
  list(limit?: number): Promise<StoredWorkout[]>;
  /** A new manual workout, dated now. */
  log(input: SaveWorkoutRequest, timeZone?: string): Promise<StoredWorkout>;
  /** Changes type, duration or count, and note. Keeps the date and the source. Undefined when it does not exist. */
  edit(id: number, input: SaveWorkoutRequest): Promise<StoredWorkout | undefined>;
  /** Adds workouts the browser read from an Apple Health export (HLT-03). Rows already there are counted as duplicates, never added twice. */
  importFromHealth(rows: readonly HealthWorkoutRow[]): Promise<ImportWorkoutsResult>;
  /** Removes a workout for good. False when it does not exist. */
  remove(id: number): Promise<boolean>;
  /** The weekly goal (workouts per week), or null when none is set. */
  goal(): Promise<number | null>;
  /** Sets the weekly goal. The caller has already checked it is a whole number from 1 to 14. */
  setGoal(perWeek: number): Promise<number>;
}

export interface WorkoutServiceOptions {
  now?: () => Date;
  timeZone?: string;
}

const noteOrNull = (note: string | undefined) => (note === undefined || note.trim() === "" ? null : note.trim());

export function createWorkoutService(repo: WorkoutRepository, options: WorkoutServiceOptions = {}): WorkoutService {
  const now = options.now ?? (() => new Date());
  const timeZone = options.timeZone ?? DEFAULT_OWNER_TIME_ZONE;

  return {
    list: (limit = 100) => repo.list(limit),

    log: ({ type, minutes, reps, note }, requestZone) =>
      repo.insert({ date: calendarDateIn(isValidTimeZone(requestZone) ? requestZone : timeZone, now()), type, minutes: minutes ?? null, reps: reps ?? null, note: noteOrNull(note), source: "manual" }),

    edit: (id, { type, minutes, reps, note }) => repo.update(id, { type, minutes: minutes ?? null, reps: reps ?? null, note: noteOrNull(note) }),

    importFromHealth: async (rows) => {
      const imported = await repo.importMany(rows);
      return { imported, duplicates: rows.length - imported };
    },

    remove: (id) => repo.remove(id),

    goal: () => repo.getGoal(),

    setGoal: (perWeek) => repo.setGoal(perWeek),
  };
}

export const workoutService = createWorkoutService(workoutRepository);
