-- HWK-01: homework plans. A plan has a name, a start and a due date, and a weekday pattern (one bit per weekday, bit 0 is Sunday). It has its own
-- daily tasks (each a typed title or one pick from a choice board), dates the parent switched off (breaks), and a mark for each task and day.
-- All four are new tables, so the live code is not affected and there is nothing to fill in. Every row carries its person (user_id), and
-- every table is listed in api/src/db/personTables.ts, so "Delete my data" and the admin's "Delete data" remove them (AC-HWK-01.7).
-- Nothing here names a child: a plan's name is whatever the parent types, and the page asks them not to use a full name.
CREATE TABLE homework_plans (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint      NOT NULL REFERENCES users (id),
  name         text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  start_date   date        NOT NULL,
  due_date     date        NOT NULL,
  weekday_mask smallint    NOT NULL CHECK (weekday_mask BETWEEN 1 AND 127),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date >= start_date),
  CHECK (due_date - start_date <= 365) -- at most 366 days, the first and the last both counted
);

-- Listing one person's plans, newest due date first.
CREATE INDEX homework_plans_user_idx ON homework_plans (user_id, due_date DESC, id);

CREATE TABLE homework_tasks (
  id       bigint   GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id  bigint   NOT NULL REFERENCES homework_plans (id) ON DELETE CASCADE,
  user_id  bigint   NOT NULL REFERENCES users (id),
  position smallint NOT NULL CHECK (position >= 0),
  title    text     NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  kind     text     NOT NULL CHECK (kind IN ('title', 'choice')),
  options  text[],
  -- A title task has no options; a choice board has two to twelve.
  CHECK ((kind = 'title' AND options IS NULL) OR (kind = 'choice' AND options IS NOT NULL AND cardinality(options) BETWEEN 2 AND 12)),
  -- Two tasks of one plan never share a position. Checked at the end of a statement or transaction, so reordering can move them around.
  CONSTRAINT homework_tasks_position_key UNIQUE (plan_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- A date the parent switched off for a plan (a break). Only dates the plan's pattern covers can be switched off; the service checks that.
CREATE TABLE homework_off_days (
  plan_id bigint NOT NULL REFERENCES homework_plans (id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users (id),
  day     date   NOT NULL,
  PRIMARY KEY (plan_id, day)
);

-- What was typed or picked for one task on one day. One mark per task per day, so two quick taps make one row.
CREATE TABLE homework_marks (
  task_id    bigint      NOT NULL REFERENCES homework_tasks (id) ON DELETE CASCADE,
  plan_id    bigint      NOT NULL REFERENCES homework_plans (id) ON DELETE CASCADE,
  user_id    bigint      NOT NULL REFERENCES users (id),
  day        date        NOT NULL,
  value      text        NOT NULL CHECK (char_length(value) BETWEEN 1 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, day)
);

-- Reading every mark of a plan, and checking whether a day has any.
CREATE INDEX homework_marks_plan_day_idx ON homework_marks (plan_id, day);
