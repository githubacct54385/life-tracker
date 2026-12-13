-- PAS-01: passes. A pass is a membership or season pass the person pays for (a monthly indoor playground, a yearly theme park pass). It has a
-- name, a billing (monthly or yearly), a start date, an optional end date, and an optional link to the pass it renewed. People on the pass
-- each have a tier, a price and an optional walk-up price. Visits are days someone went, charges are what the card was charged (only the ones the
-- person typed in or edited: a monthly pass is assumed to carry on, and that is worked out when it is read), and expenses are parking, food and so on.
-- Money is whole cents typed in by the person, never read from a bank (ADR-0034). All tables are new, so the live code is not affected.
-- Every row carries its person (user_id), and every table is listed in api/src/db/personTables.ts so deleting a person's data removes them.
-- Nothing here names a person: a "person on the pass" is a label the user types, and the page asks for a nickname.
CREATE TABLE passes (
  id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         bigint      NOT NULL REFERENCES users (id),
  name            text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  billing         text        NOT NULL CHECK (billing IN ('monthly', 'yearly')),
  start_date      date        NOT NULL,
  end_date        date,
  renewed_from_id bigint      REFERENCES passes (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

-- Listing one person's passes, newest first.
CREATE INDEX passes_user_idx ON passes (user_id, start_date DESC, id);

CREATE TABLE pass_people (
  id            bigint   GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pass_id       bigint   NOT NULL REFERENCES passes (id) ON DELETE CASCADE,
  user_id       bigint   NOT NULL REFERENCES users (id),
  position      smallint NOT NULL CHECK (position >= 0),
  name          text     NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  tier          text     NOT NULL CHECK (char_length(tier) <= 40),
  price_cents   integer  NOT NULL CHECK (price_cents BETWEEN 0 AND 10000000),
  walk_up_cents integer  CHECK (walk_up_cents IS NULL OR walk_up_cents BETWEEN 0 AND 10000000)
);
CREATE INDEX pass_people_pass_idx ON pass_people (pass_id, position);

-- One visit per pass per day.
CREATE TABLE pass_visits (
  pass_id bigint NOT NULL REFERENCES passes (id) ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users (id),
  day     date   NOT NULL,
  PRIMARY KEY (pass_id, day)
);

-- Who went on a visit.
CREATE TABLE pass_visit_people (
  pass_id   bigint NOT NULL,
  user_id   bigint NOT NULL REFERENCES users (id),
  day       date   NOT NULL,
  person_id bigint NOT NULL REFERENCES pass_people (id) ON DELETE CASCADE,
  PRIMARY KEY (pass_id, day, person_id),
  FOREIGN KEY (pass_id, day) REFERENCES pass_visits (pass_id, day) ON DELETE CASCADE
);

-- A charge the person typed in or changed. `period` counts from 0 (the first charge); one row per period.
CREATE TABLE pass_charges (
  pass_id      bigint      NOT NULL REFERENCES passes (id) ON DELETE CASCADE,
  user_id      bigint      NOT NULL REFERENCES users (id),
  period       integer     NOT NULL CHECK (period BETWEEN 0 AND 600),
  charged_on   date        NOT NULL,
  amount_cents integer     NOT NULL CHECK (amount_cents BETWEEN 0 AND 10000000),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pass_id, period)
);

-- Parking, food and other costs: tied to a visit day, or to the pass as a whole (visit_day is null).
CREATE TABLE pass_expenses (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pass_id      bigint      NOT NULL REFERENCES passes (id) ON DELETE CASCADE,
  user_id      bigint      NOT NULL REFERENCES users (id),
  label        text        NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  amount_cents integer     NOT NULL CHECK (amount_cents BETWEEN 0 AND 10000000),
  spent_on     date        NOT NULL,
  visit_day    date,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pass_expenses_pass_idx ON pass_expenses (pass_id, spent_on);
