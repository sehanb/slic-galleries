-- Generated identifiers for new rows (11g has no identity columns). Existing identifiers are migrated unchanged; after the
-- import the migration utility moves each sequence above the largest migrated value (migrate --apply → "sequences"), so
-- the START WITH values below only matter for an empty database. NOCACHE ORDER is not needed: gaps are harmless.
-- Submission identifiers keep their per-table ranges (events 1xxx, internal 2xxx, open 3xxx in the current data).

CREATE SEQUENCE SEQ_GALLERY_CATEGORIES            START WITH 1    INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_ADMIN_USERS           START WITH 1    INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_EVENT_SUBMISSIONS     START WITH 1001 INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_INTERNAL_SUBS       START WITH 2001 INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_OPEN_SUBMISSIONS      START WITH 3001 INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_REVIEW_HISTORY        START WITH 1    INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_ADMIN_AUDIT           START WITH 1    INCREMENT BY 1 CACHE 20;
CREATE SEQUENCE SEQ_GALLERY_WEBSITE_CONTENT       START WITH 1    INCREMENT BY 1 CACHE 20;
