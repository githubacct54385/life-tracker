-- HWK-02: the day a mark was recorded, kept apart from the day it is for. A day whose last mark was recorded on a later day was "made up".
-- Additive: a new column with a default, so nothing that already writes marks has to change.
ALTER TABLE homework_marks ADD COLUMN done_on date NOT NULL DEFAULT CURRENT_DATE;
