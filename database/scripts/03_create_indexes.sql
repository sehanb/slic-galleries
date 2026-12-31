-- Indexes for the queries the Oracle provider actually runs (Data/Oracle/OracleGalleryData.cs). Primary keys and unique
-- constraints already index their columns; nothing here repeats them. Small reference tables (events, competitions,
-- categories, departments, branches, settings, website content) are read whole and cached by the application.

-- submissions: by event / competition (allowance checks, review queues, public index builds) and by employee (portal)
CREATE INDEX IX_GALLERY_ESUB_EVENT_EPF   ON GALLERY_EVENT_SUBMISSIONS (event_id, epf_no);
CREATE INDEX IX_GALLERY_ESUB_EPF         ON GALLERY_EVENT_SUBMISSIONS (epf_no);
CREATE INDEX IX_GALLERY_ISUB_COMP_EPF    ON GALLERY_INTERNAL_SUBMISSIONS (competition_id, epf_no);
CREATE INDEX IX_GALLERY_ISUB_EPF         ON GALLERY_INTERNAL_SUBMISSIONS (epf_no);
CREATE INDEX IX_GALLERY_OSUB_COMP        ON GALLERY_OPEN_SUBMISSIONS (competition_id);

-- review / judging history of one submission
CREATE INDEX IX_GALLERY_REVIEW_SUB       ON GALLERY_REVIEW_HISTORY (submission_type, submission_id);

-- audit trail: newest first, by administrator, by module + reference
CREATE INDEX IX_GALLERY_AUDIT_CREATED    ON GALLERY_ADMIN_AUDIT (created_at);
CREATE INDEX IX_GALLERY_AUDIT_EPF        ON GALLERY_ADMIN_AUDIT (epf_no, created_at);
CREATE INDEX IX_GALLERY_AUDIT_MODULE     ON GALLERY_ADMIN_AUDIT (module, reference_id);

-- employees: foreign-key columns (also avoids table locks on the parent when a branch / department row changes)
CREATE INDEX IX_GALLERY_EMP_BRANCH       ON GALLERY_EMPLOYEES (branch_id);
CREATE INDEX IX_GALLERY_EMP_DEPT         ON GALLERY_EMPLOYEES (department_id);

-- foreign-key columns of the record tables
CREATE INDEX IX_GALLERY_EVENT_CAT        ON GALLERY_EVENTS (category_id);
CREATE INDEX IX_GALLERY_COMP_CAT         ON GALLERY_COMPETITIONS (category_id);
