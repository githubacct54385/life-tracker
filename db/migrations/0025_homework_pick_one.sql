-- HWK-04: a "pick at least one" group of tasks. A task with pick_one set belongs to its plan's group: a day then needs every other task and at
-- least one task of the group (the Choice Board of a school packet: one reading log, and one or more of six categories).
-- Additive: a new column that defaults to false, so every existing task and plan behaves exactly as before.
ALTER TABLE homework_tasks ADD COLUMN pick_one boolean NOT NULL DEFAULT false;
