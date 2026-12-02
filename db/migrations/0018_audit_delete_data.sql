-- allow-destructive
-- SET-08 (AC-SET-08.5): the audit log can say "delete_data". The only change is that the list of allowed actions gets one more word, so
-- every row that exists now stays valid and the live code (which never writes the new word) is not affected.
ALTER TABLE admin_audit DROP CONSTRAINT admin_audit_action_check;
ALTER TABLE admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN ('invite', 'remove_access', 'restore_access', 'delete_data'));
