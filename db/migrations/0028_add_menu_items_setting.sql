-- ADR-0033: a person chooses which three of Giving, Groceries, Car and Homework sit in the main menu. Stored with the person's other
-- settings. Null means they never chose, and the app shows the default (Giving, Groceries, Car). Additive: one new nullable column, so
-- the code that is live during a Release is not affected and nothing is deleted.
ALTER TABLE user_settings
  ADD COLUMN menu_items text[]
  CHECK (menu_items IS NULL OR (cardinality(menu_items) = 3 AND menu_items <@ ARRAY['giving', 'groceries', 'car', 'homework']::text[]));
