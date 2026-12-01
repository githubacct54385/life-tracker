-- SET-07 (ADR-0026): invitations. A new table, so the live code is not affected. An invite is for one Google email (stored lower-case),
-- is used once, and expires. Signing in with that verified email creates the person and marks the invite used, in one step.
-- Until the Admin page exists (SET-08) an invite is made with a script; the Admin page adds a screen on top of the same table.
CREATE TABLE invites (
  id         bigserial   PRIMARY KEY,
  email      text        NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(btrim(email))),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  CHECK (expires_at > created_at)
);
-- One open invite per email. A used one stays as a record and does not block a new invite.
CREATE UNIQUE INDEX invites_open_email_idx ON invites (email) WHERE used_at IS NULL;
