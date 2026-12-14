-- ADR-0034: Passes joins the items a person can place in the main menu, so a person now picks three of five (Giving, Groceries, Car, Homework, Passes).
-- This replaces the check on user_settings.menu_items with a wider one (the same rule with 'passes' added). Every value stored today still passes it,
-- nothing is deleted, and the code live during a Release only ever writes the four old ids, which the new check also allows. The drop is marked
-- because the hygiene check flags any DROP CONSTRAINT; it removes no data.
-- allow-destructive (see above)
ALTER TABLE user_settings DROP CONSTRAINT user_settings_menu_items_check;
ALTER TABLE user_settings
  ADD CONSTRAINT user_settings_menu_items_check
  CHECK (menu_items IS NULL OR (cardinality(menu_items) = 3 AND menu_items <@ ARRAY['giving', 'groceries', 'car', 'homework', 'passes']::text[]));
