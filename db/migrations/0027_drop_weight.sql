-- allow-destructive
-- Health and weight tracking are removed from Life Tracker.
-- This DELETES ALL WEIGHT DATA FOR EVERY PERSON and cannot be undone: every row of `weight_entries`, then the table itself,
-- and every person's saved weight unit (the `weight_unit` column of `user_settings`; their time zone is kept). Nothing else
-- references them. Take a Neon backup or branch before this runs (docs/backup-and-restore.md).
-- The live code of the previous release still reads these for a moment after the migration; its weight screens fail during
-- that window and the new code does not use them.
DROP TABLE weight_entries;
ALTER TABLE user_settings DROP COLUMN weight_unit;
