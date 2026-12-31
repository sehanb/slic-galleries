-- Columns added after the first development build of the tables (idempotent: a column that already exists — e.g. created by
-- 01_create_tables.sql on a fresh database — is reported as present and skipped).
ALTER TABLE GALLERY_EVENTS ADD (row_seq NUMBER(10));
ALTER TABLE GALLERY_COMPETITIONS ADD (row_seq NUMBER(10));
