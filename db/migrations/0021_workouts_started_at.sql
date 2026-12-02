-- HLT-03: the Apple Health import. A workout read from the watch carries its start time, and re-importing the same export must add nothing
-- (start time, type and whole minutes match). The column is nullable and a manual workout has no start time, so the live code and every
-- existing row are unaffected. The unique rule covers only rows that have a start time.
ALTER TABLE workouts ADD COLUMN started_at timestamptz;
CREATE UNIQUE INDEX workouts_import_key_idx ON workouts (user_id, started_at, workout_type, minutes) WHERE started_at IS NOT NULL;
