-- allow-destructive
-- SET-05: requests for access. A new table, so the live code is not affected. One row per email (the same email merges into one request),
-- kept at most 30 days. The email and message live only here (hard rule 6). The audit log also learns the word "decline_request"; the list of
-- allowed actions only grows, so every existing row stays valid (the marker above is only because the check is dropped and added again).
CREATE TABLE access_requests (
  id         bigserial   PRIMARY KEY,
  email      text        NOT NULL UNIQUE CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(btrim(email))),
  message    text        NOT NULL DEFAULT '' CHECK (char_length(message) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN ('invite', 'remove_access', 'restore_access', 'delete_data', 'decline_request'));
