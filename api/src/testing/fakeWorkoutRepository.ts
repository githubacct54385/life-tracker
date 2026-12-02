// In-memory stand-in for the workout repository, for service and handler unit tests. Synthetic data only.
import type { StoredWorkout, WorkoutRepository } from "../repositories/workoutRepository.js";

export function fakeWorkoutRepo(seed: Array<Omit<StoredWorkout, "id">> = []): WorkoutRepository & { rows: StoredWorkout[] } {
  let nextId = 1;
  let goal: number | null = null;
  const imported = new Set<string>(); // the same key as the unique index: start time, type and minutes
  const rows: StoredWorkout[] = seed.map((w) => ({ id: nextId++, ...w }));
  const newestFirst = () => [...rows].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  return {
    rows,
    async list(limit) {
      return newestFirst().slice(0, limit);
    },
    async insert(workout) {
      const row = { id: nextId++, ...workout };
      rows.push(row);
      return { ...row };
    },
    async update(id, fields) {
      const row = rows.find((r) => r.id === id);
      if (row) Object.assign(row, fields);
      return row && { ...row };
    },
    async importMany(batch) {
      let added = 0;
      for (const row of batch) {
        const key = `${row.startedAt}|${row.type}|${row.minutes}`;
        if (imported.has(key)) continue;
        imported.add(key);
        rows.push({ id: nextId++, date: row.date, type: row.type, minutes: row.minutes, reps: null, note: null, source: "apple_watch" });
        added++;
      }
      return added;
    },
    async remove(id) {
      const index = rows.findIndex((r) => r.id === id);
      if (index >= 0) rows.splice(index, 1);
      return index >= 0;
    },
    async getGoal() {
      return goal;
    },
    async setGoal(perWeek) {
      goal = perWeek;
      return goal;
    },
  };
}
