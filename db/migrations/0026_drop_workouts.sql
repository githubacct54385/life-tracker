-- allow-destructive
-- Workouts and the weekly workout goal are removed from Life Tracker (the owner tracks workouts in a separate app).
-- This DELETES ALL EXERCISE DATA FOR EVERY PERSON and cannot be undone: every row of `workouts` (manual workouts, pushup counts,
-- and workouts imported from Apple Health) and every row of `workout_goals`, then the two tables themselves. Nothing else
-- references them. Take a Neon backup or branch before this runs (docs/backup-and-restore.md).
-- The live code of the previous release still reads these tables for a moment after the migration; its workout screens fail
-- during that window and the new code does not use them.
DROP TABLE workout_goals;
DROP TABLE workouts;
