-- SLIC General Galleries — Oracle tables (schema SLIC_MARKETING). Target: Oracle 11.2.0.4 or later.
-- One table per GALLERY_*.json file; column names are the JSON property names (docs/database-schema.md has the field mapping).
--
-- Type rules (see database/README.md → "Field mapping rules"):
--   * text            VARCHAR2(n CHAR)  — the database uses BYTE length semantics; CHAR keeps Sinhala / Tamil text safe
--   * booleans        NUMBER(1) 0/1     (CHECK constraints in 02_create_constraints.sql)
--   * JSON values     CLOB              (11g has no IS JSON; the application validates JSON before saving)
--   * dates / times   VARCHAR2(40 CHAR) ISO-8601 text, stored exactly as the application writes it. The application uses
--                     several precisions on purpose (date-only "2026-10-01", Colombo local minute "2027-06-30T23:59",
--                     offset "2026-12-29T08:38:15+05:30", UTC "2026-12-28T04:56:09Z") and compares them as text; converting
--                     them to TIMESTAMP would change their meaning. ISO-8601 text sorts chronologically within one form.
--
-- DDL commits implicitly: review before running. Run with: dotnet run --project database/migration -- ddl --apply

CREATE TABLE GALLERY_REGION_BRANCH (
  branch_id          VARCHAR2(20 CHAR)   NOT NULL,
  branch_code        VARCHAR2(20 CHAR),
  branch_name        VARCHAR2(200 CHAR)  NOT NULL,
  region_name        VARCHAR2(200 CHAR),
  branch_manager     VARCHAR2(20 CHAR),
  regional_manager   VARCHAR2(20 CHAR),
  branch_aliases     CLOB,                               -- JSON array of strings, or NULL
  location           VARCHAR2(200 CHAR),                 -- JSON array [latitude, longitude], or NULL
  is_active          NUMBER(1)           DEFAULT 1 NOT NULL,
  updated_at         VARCHAR2(40 CHAR)
);

CREATE TABLE GALLERY_DEPARTMENTS (
  department_id      VARCHAR2(20 CHAR)   NOT NULL,
  department_name    VARCHAR2(200 CHAR)  NOT NULL,
  is_active          NUMBER(1)           DEFAULT 1 NOT NULL
);

CREATE TABLE GALLERY_CATEGORIES (
  category_id        NUMBER(10)          NOT NULL,
  category_name      VARCHAR2(200 CHAR)  NOT NULL,
  category_color     VARCHAR2(20 CHAR),
  category_icon      VARCHAR2(60 CHAR),
  display_order      NUMBER(10)          DEFAULT 0 NOT NULL,
  is_active          NUMBER(1)           DEFAULT 1 NOT NULL
);

CREATE TABLE GALLERY_SETTINGS (
  setting_key        VARCHAR2(100 CHAR)  NOT NULL,
  setting_value      CLOB,
  updated_by         VARCHAR2(20 CHAR),
  updated_at         VARCHAR2(40 CHAR)
);

CREATE TABLE GALLERY_EMPLOYEES (
  epf_no                 VARCHAR2(20 CHAR)   NOT NULL,     -- text: EPF numbers may have leading zeros
  employee_name          VARCHAR2(300 CHAR)  NOT NULL,
  email                  VARCHAR2(320 CHAR),
  mobile_no              VARCHAR2(30 CHAR),
  branch_id              VARCHAR2(20 CHAR),
  department_id          VARCHAR2(20 CHAR),
  employee_status        VARCHAR2(30 CHAR),
  total_uploaded_photos  NUMBER(10)          DEFAULT 0 NOT NULL,
  last_login_at          VARCHAR2(40 CHAR),
  source_cost_center     VARCHAR2(60 CHAR),
  manual_org_mapping     NUMBER(1)           DEFAULT 0 NOT NULL
);

CREATE TABLE GALLERY_ADMIN_USERS (
  admin_user_id      NUMBER(10)          NOT NULL,
  epf_no             VARCHAR2(20 CHAR)   NOT NULL,
  role               VARCHAR2(60 CHAR),
  permissions_json   CLOB,
  is_active          NUMBER(1)           DEFAULT 1 NOT NULL,
  created_at         VARCHAR2(40 CHAR),
  updated_at         VARCHAR2(40 CHAR)
);

CREATE TABLE GALLERY_EVENTS (
  event_id                     VARCHAR2(100 CHAR)  NOT NULL,
  event_name                   VARCHAR2(300 CHAR)  NOT NULL,
  slug                         VARCHAR2(150 CHAR)  NOT NULL,
  description                  CLOB,
  category_id                  NUMBER(10),
  cover_image_path             VARCHAR2(500 CHAR),
  banner_image_path            VARCHAR2(500 CHAR),
  event_start_date             VARCHAR2(40 CHAR),
  event_end_date               VARCHAR2(40 CHAR),
  submission_start_at          VARCHAR2(40 CHAR),
  submission_end_at            VARCHAR2(40 CHAR),
  participation_settings_json  CLOB,
  submission_settings_json     CLOB,
  approval_settings_json       CLOB,
  appearance_settings_json     CLOB,
  pending_folder_path          VARCHAR2(500 CHAR)  NOT NULL,
  approved_folder_path         VARCHAR2(500 CHAR)  NOT NULL,
  rejected_folder_path         VARCHAR2(500 CHAR)  NOT NULL,
  publish_status               VARCHAR2(30 CHAR)   NOT NULL,
  published_at                 VARCHAR2(40 CHAR),
  created_by                   VARCHAR2(20 CHAR),
  created_at                   VARCHAR2(40 CHAR),
  updated_by                   VARCHAR2(20 CHAR),
  updated_at                   VARCHAR2(40 CHAR),
  publication_version          NUMBER(10)          DEFAULT 0 NOT NULL,  -- added: public cache revision (README → New columns)
  row_seq                      NUMBER(10)                               -- added: creation order (lists show records in this order)
);

CREATE TABLE GALLERY_COMPETITIONS (
  competition_id               VARCHAR2(100 CHAR)  NOT NULL,
  competition_type             VARCHAR2(20 CHAR)   NOT NULL,
  competition_name             VARCHAR2(300 CHAR)  NOT NULL,
  slug                         VARCHAR2(150 CHAR)  NOT NULL,
  description                  CLOB,
  category_id                  NUMBER(10),
  cover_image_path             VARCHAR2(500 CHAR),
  banner_image_path            VARCHAR2(500 CHAR),
  competition_start_date       VARCHAR2(40 CHAR),
  competition_end_date         VARCHAR2(40 CHAR),
  submission_start_at          VARCHAR2(40 CHAR),
  submission_end_at            VARCHAR2(40 CHAR),
  participation_settings_json  CLOB,
  submission_settings_json     CLOB,
  approval_settings_json       CLOB,
  judging_settings_json        CLOB,
  winners_json                 CLOB,               -- references existing approved photographs (submission_id + file_name)
  appearance_settings_json     CLOB,
  pending_folder_path          VARCHAR2(500 CHAR)  NOT NULL,
  approved_folder_path         VARCHAR2(500 CHAR)  NOT NULL,
  rejected_folder_path         VARCHAR2(500 CHAR)  NOT NULL,
  publish_status               VARCHAR2(30 CHAR)   NOT NULL,
  published_at                 VARCHAR2(40 CHAR),
  created_by                   VARCHAR2(20 CHAR),
  created_at                   VARCHAR2(40 CHAR),
  updated_by                   VARCHAR2(20 CHAR),
  updated_at                   VARCHAR2(40 CHAR),
  publication_version          NUMBER(10)          DEFAULT 0 NOT NULL,  -- added: public cache revision
  row_seq                      NUMBER(10)                               -- added: creation order (lists show records in this order)
);

-- Submissions: one row per upload batch; the photographs stay in the three JSON arrays (no per-photograph table).
CREATE TABLE GALLERY_EVENT_SUBMISSIONS (
  submission_id          NUMBER(19)          NOT NULL,
  event_id               VARCHAR2(100 CHAR)  NOT NULL,
  epf_no                 VARCHAR2(20 CHAR),
  branch_id              VARCHAR2(20 CHAR),
  department_id          VARCHAR2(20 CHAR),
  pending_images_json    CLOB,
  approved_images_json   CLOB,
  rejected_images_json   CLOB,
  submitted_at           VARCHAR2(40 CHAR),
  updated_at             VARCHAR2(40 CHAR),
  uploaded_by            VARCHAR2(20 CHAR),
  is_admin_upload        NUMBER(1)           DEFAULT 0 NOT NULL
);

CREATE TABLE GALLERY_INTERNAL_SUBMISSIONS (
  submission_id             NUMBER(19)          NOT NULL,
  competition_id            VARCHAR2(100 CHAR)  NOT NULL,
  epf_no                    VARCHAR2(20 CHAR),
  branch_id                 VARCHAR2(20 CHAR),
  department_id             VARCHAR2(20 CHAR),
  participant_details_json  CLOB,
  pending_images_json       CLOB,
  approved_images_json      CLOB,
  rejected_images_json      CLOB,
  submitted_at              VARCHAR2(40 CHAR),
  updated_at                VARCHAR2(40 CHAR),
  uploaded_by               VARCHAR2(20 CHAR),
  is_admin_upload           NUMBER(1)           DEFAULT 0 NOT NULL
);

CREATE TABLE GALLERY_OPEN_SUBMISSIONS (
  submission_id             NUMBER(19)          NOT NULL,
  competition_id            VARCHAR2(100 CHAR)  NOT NULL,
  participant_name          VARCHAR2(300 CHAR),
  mobile_no                 VARCHAR2(30 CHAR),
  email                     VARCHAR2(320 CHAR),
  participant_details_json  CLOB,
  pending_images_json       CLOB,
  approved_images_json      CLOB,
  rejected_images_json      CLOB,
  submitted_at              VARCHAR2(40 CHAR),
  updated_at                VARCHAR2(40 CHAR),
  uploaded_by               VARCHAR2(20 CHAR),
  is_admin_upload           NUMBER(1)           DEFAULT 0 NOT NULL
);

CREATE TABLE GALLERY_REVIEW_HISTORY (
  review_id          NUMBER(19)          NOT NULL,
  submission_type    VARCHAR2(20 CHAR)   NOT NULL,     -- EVENT / INTERNAL / OPEN
  submission_id      NUMBER(19)          NOT NULL,
  file_name          VARCHAR2(260 CHAR)  NOT NULL,
  review_type        VARCHAR2(30 CHAR)   NOT NULL,
  review_level       NUMBER(5),
  reviewer_id        VARCHAR2(20 CHAR),
  decision           VARCHAR2(40 CHAR)   NOT NULL,
  score              NUMBER(12,4),
  remarks            CLOB,
  reviewed_at        VARCHAR2(40 CHAR)
);

CREATE TABLE GALLERY_ADMIN_AUDIT (
  audit_id           NUMBER(19)          NOT NULL,
  epf_no             VARCHAR2(20 CHAR),
  module             VARCHAR2(40 CHAR)   NOT NULL,
  action             VARCHAR2(60 CHAR)   NOT NULL,
  reference_id       VARCHAR2(150 CHAR),
  description        VARCHAR2(1200 CHAR) NOT NULL,
  changes_json       CLOB,
  created_at         VARCHAR2(40 CHAR)   NOT NULL
);

CREATE TABLE GALLERY_WEBSITE_CONTENT (
  website_content_id        NUMBER(10)          NOT NULL,
  page_key                  VARCHAR2(60 CHAR)   NOT NULL,
  page_title                VARCHAR2(300 CHAR),
  slider_enabled            NUMBER(1)           DEFAULT 0 NOT NULL,
  slider_settings_json      CLOB,
  slider_images_json        CLOB,
  featured_content_json     CLOB,
  section_settings_json     CLOB,
  appearance_settings_json  CLOB,
  updated_by                VARCHAR2(20 CHAR),
  updated_at                VARCHAR2(40 CHAR),
  publication_version       NUMBER(10)          DEFAULT 0 NOT NULL   -- added: public cache revision
);
