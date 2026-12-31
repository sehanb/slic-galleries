# SLIC General Galleries — database schema

Each file in `data/` is one future Oracle table, named `GALLERY_<NAME>` so Gallery tables stand apart from other applications in the
shared database: the former file `GALLERY_EVENTS.json` became table `GALLERY_EVENTS`. Property names and column names are identical and in
`snake_case`. The file names are defined once in the API (`backend/SLIC.Galleries.Api/Data/Json/JsonTables.cs`; `tools/data-files.js` for the validator). Every file holds a JSON array of rows; there are 14 tables. Dates are `YYYY-MM-DD`, timestamps are ISO 8601 with the
Sri Lanka offset (`2026-12-22T10:30:00+05:30`), a missing optional value is `null`, an empty photograph collection is `[]`, and
storage paths are relative (`images/events/christmas-2026/approved`).

The Oracle tables (`database/scripts`) have exactly these columns plus the two documented in `database/README.md`.

**Oracle.** The tables exist as `database/scripts/*.sql` for the installed Oracle 11.2.0.4: JSON columns are `CLOB` (11g has no
`IS JSON`; the application validates JSON), booleans `NUMBER(1)`, dates ISO-8601 text, identifiers from `SEQ_GALLERY_*`
sequences. Field mapping rules and the two Oracle-only columns (`publication_version`, `row_seq`): `database/README.md`.
JSON columns hold variable-length configuration and photograph collections only. Anything that is filtered, joined or sorted on
is a normal column.

**Photographs are not rows.** A submission row holds its photographs in three JSON arrays (`pending_images_json`,
`approved_images_json`, `rejected_images_json`), and the physical file sits in the matching folder of the parent event or
competition. Only the file name is stored; the full path is `<parent>.<status>_folder_path + '/' + file_name`. A thumbnail
`<name>-t.jpg` sits next to each photograph.

Not tables: `dev/GALLERY_AUTH_DEV.json` (development-only sign-in test identities: no production credentials, never deployed, never a database table) and
`assets/maps/sri-lanka-provinces.geojson` (map geometry).

---

### `GALLERY_EVENTS`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `event_id` | VARCHAR2(80) | NOT NULL | **PK**. Existing event key, preserved (used in public URLs `#/event?id=`). |
| `event_name` | VARCHAR2(200) | NOT NULL | |
| `slug` | VARCHAR2(120) | NOT NULL | Unique. Permanent storage folder name; never changes when the name changes. |
| `description` | VARCHAR2(1000) | NULL | |
| `category_id` | NUMBER(10) | NULL | **FK** → `GALLERY_CATEGORIES.category_id` |
| `cover_image_path` | VARCHAR2(400) | NULL | Relative path to the cover image. |
| `banner_image_path` | VARCHAR2(400) | NULL | Relative path under `images/banners`. |
| `event_start_date` | DATE | NULL | |
| `event_end_date` | DATE | NULL | |
| `submission_start_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `submission_end_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `participation_settings_json` | JSON | NOT NULL | Eligibility, audiences, limits. `{}` when not configured. |
| `submission_settings_json` | JSON | NOT NULL | Upload categories, instructions, file rules, and photo enhancement: `photo_enhancement_enabled`, `auto_enhance_default`, `manual_editing_enabled` (events: all `true`). |
| `approval_settings_json` | JSON | NOT NULL | Approval levels and reviewers. |
| `appearance_settings_json` | JSON | NOT NULL | See below. |
| `pending_folder_path` | VARCHAR2(400) | NOT NULL | `images/events/<slug>/pending` |
| `approved_folder_path` | VARCHAR2(400) | NOT NULL | `images/events/<slug>/approved` |
| `rejected_folder_path` | VARCHAR2(400) | NOT NULL | `images/events/<slug>/rejected` |
| `publish_status` | VARCHAR2(20) | NOT NULL | `DRAFT`, `PUBLISHED` or `UNPUBLISHED` |
| `published_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `created_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `created_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

`appearance_settings_json`:
```json
{ "year": 2026, "date_caption": "DECEMBER 2026", "date_label": null, "venue": null,
  "listing": { "visibility": "public", "featured": false, "priority": 3, "title": "Christmas Celebrations 2026", "cover": null } }
```

### `GALLERY_COMPETITIONS`

One table for both types; `competition_type` tells them apart.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `competition_id` | VARCHAR2(80) | NOT NULL | **PK**. Existing id, preserved (public URLs and QR submission links). |
| `competition_type` | VARCHAR2(10) | NOT NULL | `OPEN` or `INTERNAL` |
| `competition_name` | VARCHAR2(200) | NOT NULL | |
| `slug` | VARCHAR2(120) | NOT NULL | Unique. Permanent storage folder name. |
| `description` | VARCHAR2(1000) | NULL | |
| `category_id` | NUMBER(10) | NULL | **FK** → `GALLERY_CATEGORIES.category_id` |
| `cover_image_path` | VARCHAR2(400) | NULL | |
| `banner_image_path` | VARCHAR2(400) | NULL | |
| `competition_start_date` | DATE | NULL | |
| `competition_end_date` | DATE | NULL | |
| `submission_start_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `submission_end_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `participation_settings_json` | JSON | NOT NULL | |
| `submission_settings_json` | JSON | NOT NULL | `{ "categories": [ { "id", "name", "type", "age_min", "age_max", "order" } ] }` (submission categories and age groups), plus `photo_enhancement_enabled`, `auto_enhance_default`, `manual_editing_enabled` (art and photography competitions: all `false`, so the original file is kept). Editing happens in the browser; only the final photograph is stored, and no edit settings are saved per photograph. |
| `approval_settings_json` | JSON | NOT NULL | |
| `judging_settings_json` | JSON | NOT NULL | Judging configuration, round state and results (see [judging_settings_json](#judging_settings_json)). `{}` when not configured. |
| `winners_json` | JSON | NOT NULL | The winning photographs, in display order (see [winners_json](#winners_json)). `[]` when there are no winners. |
| `appearance_settings_json` | JSON | NOT NULL | `short`, `year`, `date_label`, `gallery_url`, `presentation`, `display`, `theme`, `labels`, `stats`, `show_entries`, `show_entry_info`. Slider photographs live in `GALLERY_WEBSITE_CONTENT`. |
| `pending_folder_path` | VARCHAR2(400) | NOT NULL | `images/open-competitions/<slug>/pending` or `images/internal-competitions/<slug>/pending` |
| `approved_folder_path` | VARCHAR2(400) | NOT NULL | |
| `rejected_folder_path` | VARCHAR2(400) | NOT NULL | |
| `publish_status` | VARCHAR2(20) | NOT NULL | `DRAFT`, `PUBLISHED` or `UNPUBLISHED` |
| `published_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `created_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `created_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

### `GALLERY_EMPLOYEES`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `epf_no` | VARCHAR2(20) | NOT NULL | **PK**. Always a string (leading zeros kept). |
| `employee_name` | VARCHAR2(200) | NOT NULL | |
| `email` | VARCHAR2(254) | NULL | |
| `mobile_no` | VARCHAR2(20) | NULL | |
| `branch_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_REGION_BRANCH.branch_id` |
| `department_id` | VARCHAR2(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id` |
| `employee_status` | VARCHAR2(20) | NOT NULL | `ACTIVE` or `INACTIVE`. Kept in step with the Employee Details API at every password sign-in (see docs/AUTHENTICATION.md); inactive employees cannot sign in |
| `total_uploaded_photos` | NUMBER(10) | NOT NULL | Photographs the employee has uploaded (pending, approved and rejected; administrative uploads not counted), default 0 |
| `last_login_at` | TIMESTAMP WITH TIME ZONE | NULL | Last sign-in to the Admin or Employee portal |
| `source_cost_center` | VARCHAR2(100) | NULL | The cost centre the Employee Details API last returned |
| `manual_org_mapping` | NUMBER(1) | NOT NULL | 1 = branch / department chosen by a System Administrator because the cost centre could not be matched (kept while `source_cost_center` stays the same; a changed cost centre is matched again) |

The prototype directory had no EPF numbers. Its six sample people are keyed `SAMPLE-<initials>` until the HR master replaces this
table; no EPF numbers were invented. Passwords are never stored here. They belong to the employee authentication service.

### `GALLERY_REGION_BRANCH`

One row per branch, from the official master list (`region branches.xls`; the conversion script is kept in git history at the tag `pre-react-baseline`).
A region is the group of branches sharing a `region_name`; there is no separate regions table. The official structure is
143 branches in 16 operational regions (Miscellaneous, code 100, is excluded). Head Office is not an operational branch.
All pages read this table through the API (`OrganisationService`: `/api/regions`, `/api/branches`).

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `branch_id` | VARCHAR2(20) | NOT NULL | **PK**. Existing ids (`BR001`…) preserved for matched branches; new branches continue the sequence. |
| `branch_code` | VARCHAR2(20) | NULL | Official branch code, kept as text. Unique. `null` only on inactive legacy rows. |
| `branch_name` | VARCHAR2(120) | NOT NULL | Official branch name. |
| `region_name` | VARCHAR2(120) | NULL | Official operational region (16 regions); identifies the region everywhere (filters, eligibility). Empty for common branches such as Head Office. |
| `branch_manager` | VARCHAR2(20) | NULL | Branch manager EPF from the corporate branch directory (Settings → Branches & Regions → Sync). NULL = not assigned (the 99999 placeholder is stored as NULL). Not a foreign key |
| `regional_manager` | VARCHAR2(20) | NULL | Regional manager EPF, as above |
| `branch_aliases` | JSON | NULL | Confirmed alternative names used by HR cost centres (e.g. ["Melsiripura"] for Malsiripura). Maintained in Settings → Branches & Regions, kept by the sync, must not identify another branch or a department |
| `location` | JSON | NULL | Branch map position as `[latitude, longitude]` (WGS84, inside Sri Lanka). Initial values: the verified branch coordinates. Kept by the sync and never overwritten; a branch without one (e.g. new from the corporate directory) gets the average position of the located branches in its region at the next sync. NULL = not on the map (still in every list and filter) |
| `is_active` | NUMBER(1) | NOT NULL | 0 = legacy row kept only so historical records still resolve (no code, no region; never listed). |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | Last change of the branch master row |

### `GALLERY_DEPARTMENTS`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `department_id` | VARCHAR2(10) | NOT NULL | **PK**, `DP001`, `DP002`, … (same style as `BR001` branch ids) |
| `department_name` | VARCHAR2(120) | NOT NULL | Unique |
| `is_active` | NUMBER(1) | NOT NULL | |

### `GALLERY_CATEGORIES`

Main categories of events and competitions. Competition submission categories and age groups stay in `GALLERY_COMPETITIONS.submission_settings_json`.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `category_id` | NUMBER(10) | NOT NULL | **PK** |
| `category_name` | VARCHAR2(120) | NOT NULL | Unique (case-insensitive) |
| `category_color` | VARCHAR2(7) | NOT NULL | `#RRGGBB` |
| `category_icon` | VARCHAR2(40) | NOT NULL | Icon key |
| `display_order` | NUMBER(5) | NOT NULL | |
| `is_active` | NUMBER(1) | NOT NULL | Categories in use are deactivated, never deleted. |

### `GALLERY_ADMIN_USERS`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `admin_user_id` | NUMBER(10) | NOT NULL | **PK** |
| `epf_no` | VARCHAR2(20) | NOT NULL | **FK** → `GALLERY_EMPLOYEES.epf_no`, unique. Contact details come from `GALLERY_EMPLOYEES`. |
| `role` | VARCHAR2(30) | NOT NULL | Primary role: `super_admin` (sees API settings and other super admins; only a super admin can add one), `admin`, `manager`, `reviewer` or `publisher` |
| `permissions_json` | JSON | NOT NULL | `{ "roles": ["admin", "manager", "publisher"] }`, the full role list used by the permission rules |
| `is_active` | NUMBER(1) | NOT NULL | |
| `created_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

### `GALLERY_EVENT_SUBMISSIONS`

One row per submission batch, which can hold several photographs. An employee can have several rows for the same event.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `submission_id` | NUMBER(12) | NOT NULL | **PK** |
| `event_id` | VARCHAR2(80) | NOT NULL | **FK** → `GALLERY_EVENTS.event_id` |
| `epf_no` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no`. `null` for imported photographs whose uploader was never recorded, and for administrative uploads made on behalf of a branch / department (then `branch_id` / `department_id` hold the selection and each photograph carries `uploaded_by`). |
| `branch_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_REGION_BRANCH.branch_id`, the employee's branch **at the time of submission** (not updated on transfer) |
| `department_id` | VARCHAR2(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id`, at the time of submission |
| `pending_images_json` | JSON | NOT NULL | Photographs awaiting approval at any level |
| `approved_images_json` | JSON | NOT NULL | Fully approved photographs |
| `rejected_images_json` | JSON | NOT NULL | Finally rejected photographs |
| `submitted_at` | TIMESTAMP WITH TIME ZONE | NULL | `null` only for imported batches |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `uploaded_by` | VARCHAR2(20) | NULL | Administrative upload (Admin → Upload Media): EPF number of the administrator who uploaded this batch. Absent for self-service submissions. |
| `is_admin_upload` | NUMBER(1) | NOT NULL | 1 = uploaded by an administrator (Admin → Upload Media; event and internal rows then hold the selected `branch_id` / `department_id` and may have no `epf_no`); 0 = self-service submission. |

### `GALLERY_INTERNAL_SUBMISSIONS`

Same structure as `GALLERY_EVENT_SUBMISSIONS`, for internal competitions.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `submission_id` | NUMBER(12) | NOT NULL | **PK** |
| `competition_id` | VARCHAR2(80) | NOT NULL | **FK** → `GALLERY_COMPETITIONS.competition_id` (type `INTERNAL`) |
| `epf_no` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no`; `null` for an administrative upload on behalf of a branch / department |
| `branch_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_REGION_BRANCH.branch_id` |
| `department_id` | VARCHAR2(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id` |
| `participant_details_json` | JSON | NOT NULL | The displayed entrant when it is not simply the employee: `entrant_name`, `entrant_type` (`branch`, `department`, `team`), `members`, `region`. `{}` otherwise. |
| `pending_images_json` | JSON | NOT NULL | |
| `approved_images_json` | JSON | NOT NULL | |
| `rejected_images_json` | JSON | NOT NULL | |
| `submitted_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `uploaded_by` | VARCHAR2(20) | NULL | Administrative upload (Admin → Upload Media): EPF number of the administrator who uploaded this batch. Absent for self-service submissions. |
| `is_admin_upload` | NUMBER(1) | NOT NULL | 1 = uploaded by an administrator (Admin → Upload Media; event and internal rows then hold the selected `branch_id` / `department_id` and may have no `epf_no`); 0 = self-service submission. |

### `GALLERY_OPEN_SUBMISSIONS`

Public participants: no EPF, branch or department. One verified contact can enter several participants (e.g. one per child).
OTP codes and CAPTCHA tokens are never stored here.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `submission_id` | NUMBER(12) | NOT NULL | **PK** |
| `competition_id` | VARCHAR2(80) | NOT NULL | **FK** → `GALLERY_COMPETITIONS.competition_id` (type `OPEN`) |
| `participant_name` | VARCHAR2(200) | NULL | |
| `mobile_no` | VARCHAR2(20) | NULL | Verified number (`+947XXXXXXXX`). `null` for imported entries. |
| `email` | VARCHAR2(254) | NULL | |
| `participant_details_json` | JSON | NOT NULL | Competition-specific details (age, school, guardian …); team entries add `entrant_type` and `members` |
| `pending_images_json` | JSON | NOT NULL | |
| `approved_images_json` | JSON | NOT NULL | |
| `rejected_images_json` | JSON | NOT NULL | |
| `submitted_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `uploaded_by` | VARCHAR2(20) | NULL | Administrative upload (Admin → Upload Media): EPF number of the administrator who uploaded this batch. Absent for self-service submissions. |
| `is_admin_upload` | NUMBER(1) | NOT NULL | 1 = uploaded by an administrator (Admin → Upload Media; event and internal rows then hold the selected `branch_id` / `department_id` and may have no `epf_no`); 0 = self-service submission. |

### `GALLERY_REVIEW_HISTORY`

One row per real approval or judging action. Rows are written only when someone reviews or judges; nothing is created on upload.
Approval levels and judging rounds share the table (`review_type` + `review_level`). Never sent to the public site.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `review_id` | NUMBER(12) | NOT NULL | **PK** |
| `submission_type` | VARCHAR2(10) | NOT NULL | `EVENT`, `OPEN` or `INTERNAL`: which submission table `submission_id` belongs to |
| `submission_id` | NUMBER(12) | NOT NULL | The submission row (checked together with `submission_type`) |
| `file_name` | VARCHAR2(200) | NOT NULL | The photograph inside that submission |
| `review_type` | VARCHAR2(10) | NOT NULL | `APPROVAL`, `JUDGING` or `UPLOAD` (an administrative upload: `reviewer_id` = the administrator, `decision` = `UPLOADED`, `remarks` = JSON `{ source, late, override_reason }`) |
| `review_level` | NUMBER(3) | NULL | Approval level, or judging round |
| `reviewer_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `decision` | VARCHAR2(20) | NOT NULL | `APPROVED`, `REJECTED`, `REOPENED`, `SCORED`, `SHORTLISTED`, `NOT_SHORTLISTED` |
| `score` | NUMBER(7,2) | NULL | Judging only |
| `remarks` | VARCHAR2(1000) | NULL | Rejection reason or judge's remark |
| `reviewed_at` | TIMESTAMP WITH TIME ZONE | NULL | `null` only for migrated history that had no time |

Index on (`submission_type`, `submission_id`). The completed approval levels of a pending photograph are its `APPROVED` rows
since its last `REOPENED` row; `approval_level` in the pending array is the level now waiting.

### `GALLERY_WEBSITE_CONTENT`

One row per public page that has a slider: `HOME`, `OPEN_COMPETITIONS`, `INTERNAL_COMPETITIONS`. It stores references to events,
competitions and photographs, never copies of their details.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `website_content_id` | NUMBER(10) | NOT NULL | **PK** |
| `page_key` | VARCHAR2(30) | NOT NULL | Unique. `HOME`, `OPEN_COMPETITIONS` or `INTERNAL_COMPETITIONS` |
| `page_title` | VARCHAR2(100) | NOT NULL | |
| `slider_enabled` | NUMBER(1) | NOT NULL | |
| `slider_settings_json` | JSON | NOT NULL | `mode` (`AUTO` / `MANUAL`), `layout` (`COLLAGE`), `interval_ms`, `max_photos` (per slide, 1–9), `selection` (`LATEST` / `RANDOM`), `include_approved`, `include_winners`; HOME adds `include_competitions` |
| `slider_images_json` | JSON | NOT NULL | Manually chosen photographs in display order (below). Not used in `AUTO` mode. |
| `featured_content_json` | JSON | NOT NULL | `{ "slides": [ … ] }`: the events and competitions shown, in order |
| `section_settings_json` | JSON | NOT NULL | Page section visibility |
| `appearance_settings_json` | JSON | NOT NULL | HOME: `event_styles`, the home slide styling per event (`label`, `eyebrow`, `pre`, `hi`, `post`, `bg`, `eye`, `title`, `hi_c`, `sub`, `btn`, `btn_bg`, `btn_fg`) |
| `updated_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

**Slide** (`featured_content_json.slides[]`): `slide_id`, `source_type` (`EVENT`, `OPEN_COMPETITION`, `INTERNAL_COMPETITION`),
`source_id` (event or competition id), `enabled`, and optional overrides `label`, `eyebrow`, `title`, `sub`, `action`, `layout`
(photographs in the collage), `duration` (ms), `start`, `end`, `award_labels`.

**Slider photograph** (`slider_images_json[]`), resolved to `<source>.approved_folder_path + '/' + file_name`:

```json
{ "source_type": "EVENT", "source_id": "xmas", "file_name": "xm-tree.jpg" }
{ "source_type": "OPEN_COMPETITION", "source_id": "island-lens-2025", "file_name": "tr-2.jpg", "selected_as": "WINNER" }
{ "source_type": "CUSTOM", "slide_id": "sc-ann", "file_name": "competition-promotion.webp" }
```

`CUSTOM` files live in `images/website-sliders/<home|open-competitions|internal-competitions>/` and appear on the slide named by
`slide_id`. `selected_as: "WINNER"` drops the photograph when it stops being a winner. A photograph that is no longer approved, or
whose event or competition is no longer published, is left out automatically.

### `GALLERY_SETTINGS`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `setting_key` | VARCHAR2(100) | NOT NULL | **PK** — `showCategoryFilter`, `showDepartmentFilter` ("true" / "false"), `employeDetailsApiKey` (Super Administrators only; never sent to the public site) |
| `setting_value` | VARCHAR2(4000) | NULL | |
| `updated_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

### `GALLERY_ADMIN_AUDIT`

Append-only history of administrative actions (sign-in, events / competitions, approvals, judging, winners, website content,
users, settings, exports). Written by the API only (`Services/AuditService.cs`), in the same unit of work / transaction as the
change it describes. Readable and exportable by Super Administrators only; there is no edit, delete or clear. Detailed approval and
judging history stays in `GALLERY_REVIEW_HISTORY`; a bulk action is ONE row with counts and submission ids. Never holds photographs,
full records, passwords, OTP codes, tokens, API keys or HR details; secret settings are recorded as `"changed"` only. No automatic
deletion until a retention policy is agreed.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `audit_id` | NUMBER(15) | NOT NULL | **PK**, ascending |
| `epf_no` | VARCHAR2(20) | NULL | The administrator (from the verified session). NULL for a failed sign-in whose identity is not verified. Not a foreign key: history outlives employee rows |
| `module` | VARCHAR2(40) | NOT NULL | `AUTH`, `EVENTS`, `OPEN_COMPETITIONS`, `INTERNAL_COMPETITIONS`, `APPROVALS`, `UPLOADS`, `JUDGING`, `WINNERS`, `WEBSITE`, `USERS`, `SETTINGS`, `AUDIT` |
| `action` | VARCHAR2(40) | NOT NULL | e.g. `CREATE`, `UPDATE`, `PUBLISH`, `BULK_APPROVE`, `UPDATE_ROLES`, `ADMIN_LOGIN_FAILED`, `AUDIT_EXPORT` |
| `reference_id` | VARCHAR2(100) | NULL | Event / competition id, employee EPF, category id or page key |
| `description` | VARCHAR2(300) | NOT NULL | Short human-readable summary |
| `changes_json` | JSON | NULL | Allow-listed `{ field: { old, new } }` or summary counts. Oracle 21c+: JSON; 19c: CLOB with an IS JSON check |
| `created_at` | TIMESTAMP WITH TIME ZONE | NOT NULL | Server time, UTC (`…Z`); shown in Asia/Colombo |

---

## Photograph objects (inside the `*_images_json` columns)

A photograph object holds only what belongs to the photograph itself. The submitter is on the submission row, approval and judging
are in `GALLERY_REVIEW_HISTORY`, and awards are in `GALLERY_COMPETITIONS.winners_json`. Optional fields that have no value are left out (no `null`,
no `false`, no empty arrays); the three arrays themselves are always present, even when empty.

```json
{ "file_name": "1001_002.jpg", "caption": "Christmas celebration", "width": 1100, "height": 825 }
{ "file_name": "3001_001.jpg", "category_id": "a2", "caption": "Stop, Look, Listen", "width": 1100, "height": 825 }
{ "file_name": "1001_003.jpg", "approval_level": 2 }
{ "file_name": "1001_004.jpg" }
```

| Field | Notes |
|---|---|
| `file_name` | Required. Unique and permanent within the parent's folders. New uploads are named `<submission_id>_<nnn>.<ext>`; imported photographs keep their original names. |
| `category_id` | Only when the event or competition uses submission categories: the `id` of an entry in its `submission_settings_json.categories`. |
| `caption` | Only when there is one. |
| `width`, `height` | Pixel size. The public masonry gallery uses it to reserve space before the image loads. |
| `approval_level` | Pending only: the approval level now waiting. |
| `uploaded_by` | Only when one photograph's uploader differs from its batch (older administrative uploads recorded it here). New uploads record the uploader once, in the row's `uploaded_by`. |

## `winners_json`

```json
[ { "submission_id": 3001, "file_name": "kd-paint.jpg", "category_id": "a2", "award_name": "First Place", "award_rank": 1, "award_group": "top" },
  { "submission_id": 2001, "file_name": "vs-lamp.jpg", "award_name": "Overall Winner", "award_rank": 1, "award_group": "overall", "is_featured": true } ]
```

| Field | Notes |
|---|---|
| `submission_id`, `file_name` | Required. The photograph in `GALLERY_OPEN_SUBMISSIONS` or `GALLERY_INTERNAL_SUBMISSIONS` (chosen by `competition_type`). It is always in the approved folder. |
| `award_name` | Required. |
| `category_id` | The submission category the award belongs to, when categories are used. |
| `award_rank` | Official rank, when the competition ranks its winners. |
| `award_group` | An `id` from `judging_settings_json.award_groups` (e.g. Highly Commended). |
| `is_featured` | Shown first on the winners wall. |

The array position is the display order. One photograph may hold several different awards, and an unranked award (e.g. Merit
Award) may go to several photographs; a photograph cannot hold the same award twice, and a ranked place (`award_name` +
`award_rank` + `category_id`) cannot be given twice. Rejecting, deleting or reopening a winning photograph removes its winner entries.

## Counts

No count columns are stored. Every count comes from the arrays:

- **Submitted:** pending + approved + rejected.
- **Pending, approved, rejected:** the length of that array.
- **Per employee, branch or department:** filter the submission rows by `epf_no`, `branch_id` or `department_id`.
- **Per category:** count photograph objects by `category_id`.

## Sample rows

```json
{ "event_id": "xmas", "event_name": "Christmas Celebrations", "slug": "christmas-2026", "category_id": 9,
  "pending_folder_path": "images/events/christmas-2026/pending", "approved_folder_path": "images/events/christmas-2026/approved",
  "rejected_folder_path": "images/events/christmas-2026/rejected", "publish_status": "PUBLISHED", "...": "…" }
```

```json
{ "submission_id": 3001, "competition_id": "road-safety-art-2026", "participant_name": "Nethmi P.", "mobile_no": null, "email": null,
  "participant_details_json": {}, "pending_images_json": [], "rejected_images_json": [],
  "approved_images_json": [ { "file_name": "kd-paint.jpg", "category_id": "a2", "caption": "Stop, Look, Listen", "width": 1100, "height": 825 } ],
  "submitted_at": null, "updated_at": null }
```

```json
{ "review_id": 1, "submission_type": "EVENT", "submission_id": 1001, "file_name": "1001_001.jpg", "review_type": "APPROVAL", "review_level": 1,
  "reviewer_id": "000123", "decision": "APPROVED", "score": null, "remarks": null, "reviewed_at": "2026-12-22T10:30:00+05:30" }
```

## `judging_settings_json`

Configuration of the competition's judging plus the state the API keeps. Votes and scores are never stored here — each is a
`GALLERY_REVIEW_HISTORY` row (`review_type = JUDGING`, `review_level` = round number; `decision` `SHORTLISTED` /
`NOT_SHORTLISTED` / `SCORED` / `SCORE_DRAFT`; `score` the total; `remarks` JSON `{ marks, comment }` — private). The latest
row of a judge for a photograph and round counts; an identical repeat is refused; earlier rows stay as the audit trail.
Totals, averages, completion, shortlists, progression and ranks are calculated on request and never stored per photograph.

```json
{ "enabled": true, "method": "combined", "round_count": 2,
  "rounds": [ { "round_no": 1, "round_name": "Shortlisting", "kind": "selection", "judge_ids": ["SAMPLE-DF"], "decision_rule": "MAJORITY", "minimum_votes": 2 },
              { "round_no": 2, "round_name": "Final Judging", "kind": "scoring", "judge_ids": ["SAMPLE-DF"], "scoring_enabled": true, "maximum_score": 20 } ],
  "criteria": [ { "id": "k1", "name": "Composition", "max": 10 } ],
  "winner_mode": "ranked", "winners_count": 3, "exclusive": true, "confirm_by": "admin", "award_titles": ["First Place"],
  "award_groups": [ { "id": "hc", "title": "Highly Commended" } ],
  "stage_state": { "1": { "closed": true, "at": "2026-12-24T09:32:01+05:30", "by": "SAMPLE-RS" } },
  "advanced": { "1": ["3001:3001_001.jpg"] },
  "results_status": "confirmed", "results_public": true, "results_at": "2026-12-24T09:40:00+05:30", "results_by": "SAMPLE-RS", "results_reason": null }
```

| Key | Meaning |
|---|---|
| `method` | `direct` (choose winners), `rounds` (selection only), `points` (scoring only), `combined` (selection, then scoring) |
| `rounds[]` | `round_no`, `round_name`, `kind` (`selection` / `scoring`), `judge_ids` (EPF numbers; empty = any judge), `decision_rule` (`MANUAL` the administrator decides · `MAJORITY` · `MINIMUM` with `minimum_votes`), `maximum_score` |
| `criteria[]` | scoring criteria with their `max` marks (optionally per category `cat`; `weight` when `weighted`) |
| `winner_mode`, `winners_count`, `exclusive` | ranked or equal recognition; winners allowed per category; an award only once per category |
| `confirm_by` | who confirms the results: `admin` (System Administrator) or `manager` |
| `stage_state`, `advanced` | written by the API when a round is closed or reopened (the reopening reason is kept); the entries that advanced from a selection round |
| `results_status` | `none` · `draft` (a saved winner selection) · `confirmed`. Missing on an older competition with winners = `confirmed`. Confirmed winners cannot change until the results are reopened |
| `results_public` | winners are shown publicly only when the results are confirmed **and** this is not `false`; reopening the results sets it to `false` |
| `results_at`, `results_by`, `results_reason` | who confirmed / reopened the results, and why (overriding the score ranking or confirming with incomplete judging needs a reason; reopening always does) |

Winners (`winners_json`) keep the array order as display order and only refer to photographs in the approved folder —
there are no winner folders or copies.

## Settings keys enforced by the API

The settings columns stay flexible JSON, but these keys are read and enforced by the .NET services
(`backend/SLIC.Galleries.Api/Services/RecordRules.cs`). Missing keys use the defaults shown.

| Column | Key | Meaning (default) |
|---|---|---|
| `participation_settings_json` | `aud` | Who may take part: `all` (default), `branches` (official branches only), `regions`, `selbranches`, `depts`, `ho` (Head Office), `people` |
| | `regions` | region names when `aud` = `regions` |
| | `branch_list` | `branch_id` values when `aud` = `selbranches` |
| | `dept_list` | department names or ids when `aud` = `depts` |
| | `people` | EPF numbers or names when `aud` = `people` |
| | `online` | `false` switches online submissions off (`true`) |
| | `max` | photographs per unit in general upload mode (`0` or `null` = no limit; **missing** = the default the admin has always shown: 20 for events, 1 for competitions) |
| | `scope` | what a limit counts per: `employee` (default), `branch`, `department`, `participant` (open competitions: the verified mobile / e-mail **and** the participant's name — compared without case or extra spaces — so one parent can enter each child; category limits then apply per participant) |
| | `reviewers`, `judges` | assigned EPF numbers (or names); empty = any reviewer / judge |
| | `approval` | `{ "mode": "any" \| "all" \| "min", "min": 2 }` — approvals needed at each level (`any`) |
| `submission_settings_json` | `categories` | `[{ id, name, max, min, required, note, age_min, age_max, archived }]` — upload categories and their limits |
| | `upload_mode` | `category` or `general` (`category` when categories exist) |
| | `photo_enhancement_enabled`, `auto_enhance_default`, `manual_editing_enabled` | photo editor options for the upload screens (`true`; automatic enhancement defaults to `true` for events and `false` for competitions) |
| `approval_settings_json` | `levels` | number of approval levels (`1`) |
| `judging_settings_json` | `results_status` | `none` · `draft` · `confirmed`; missing on an older competition with winners = `confirmed` |
| | `results_public` | `false` hides winners from the public site (`true`); winners are public only when confirmed **and** public |

Limits count pending and approved photographs; rejected and deleted ones give the place back.

## Recommended indexes (Oracle)

| Table | Index | Used by |
|---|---|---|
| `GALLERY_EVENTS` | unique (`slug`), (`publish_status`) | public pages, published listings |
| `GALLERY_COMPETITIONS` | unique (`slug`), (`competition_type`, `publish_status`) | competition pages |
| `GALLERY_EVENT_SUBMISSIONS` | (`event_id`, `submission_id`), (`epf_no`), (`branch_id`) | galleries, approval queues, My Submissions, branch filters |
| `GALLERY_INTERNAL_SUBMISSIONS` | (`competition_id`, `submission_id`), (`epf_no`), (`branch_id`) | entries, queues, My Submissions |
| `GALLERY_OPEN_SUBMISSIONS` | (`competition_id`, `submission_id`), (`mobile_no`), (`email`) | entries, participant limits |
| `GALLERY_REVIEW_HISTORY` | (`submission_type`, `submission_id`) | review history of one submission |
| `GALLERY_REGION_BRANCH` | unique (`branch_code`), (`region_name`) | region filters |
| `GALLERY_EMPLOYEES` | (`branch_id`), (`department_id`) | eligibility, directory |
| `GALLERY_ADMIN_USERS` | unique (`epf_no`) | sign-in roles |
| `GALLERY_ADMIN_AUDIT` | (`created_at`), (`epf_no`, `created_at`), (`module`, `reference_id`) | audit trail: newest first, per administrator, per record |
