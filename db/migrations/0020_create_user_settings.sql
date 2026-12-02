-- SET-08 (AC-SET-08.9): a person's settings, kept on the server so they follow the person between devices. One row per person, and a
-- value that was never set is null (the screen then uses what this device already has). A new table, so the live code is not affected.
-- The theme is not here: it stays on each device.
CREATE TABLE user_settings (
  user_id     bigint      PRIMARY KEY REFERENCES users (id),
  time_zone   text        CHECK (time_zone IS NULL OR char_length(time_zone) BETWEEN 1 AND 64),
  weight_unit text        CHECK (weight_unit IS NULL OR weight_unit IN ('lb', 'kg')),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
