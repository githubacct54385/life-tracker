-- SET-08 (ADR-0026): a record of what admins do. A new table, so the live code is not affected. It says who did what and when, by user id.
-- It never holds an email, a note or any of a person's data: an invitation is recorded without the address (the person does not exist yet).
-- If a person's data is deleted later (SET-08, SET-09) their rows here lose the pointer to them (target_id becomes empty) and stay as a record.
CREATE TABLE admin_audit (
  id         bigserial   PRIMARY KEY,
  admin_id   bigint      NOT NULL REFERENCES users (id),
  action     text        NOT NULL CHECK (action IN ('invite', 'remove_access', 'restore_access')),
  target_id  bigint      REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_created_idx ON admin_audit (created_at DESC, id DESC);
