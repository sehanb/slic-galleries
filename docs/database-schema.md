# SLIC General Galleries — database schema

Each file in `data/` is one future Oracle table, named `GALLERY_<NAME>` so Gallery tables stand apart from other applications in the
shared database: `data/GALLERY_EVENTS.json` becomes table `GALLERY_EVENTS`. Property names and column names are identical and in
`snake_case`. The file names are defined once, in `js/data/data-files.js`. Every file holds a JSON array of rows; there are 13 tables. Dates are `YYYY-MM-DD`, timestamps are ISO 8601 with the
Sri Lanka offset (`2026-12-22T10:30:00+05:30`), a missing optional value is `null`, an empty photograph collection is `[]`, and
storage paths are relative (`images/events/christmas-2026/approved`).

`tools/validate.mjs` checks that every row in every file has exactly the columns listed here, so the two cannot drift apart.

**JSON columns** (`*_json`) map to Oracle's native `JSON` type on Oracle 21c or later. On 19c, use `CLOB` with an
`IS JSON` check constraint. They hold variable-length configuration and photograph collections only. Anything that is filtered,
joined or sorted on is a normal column.

**Photographs are not rows.** A submission row holds its photographs in three JSON arrays (`pending_images_json`,
`approved_images_json`, `rejected_images_json`), and the physical file sits in the matching folder of the parent event or
competition. Only the file name is stored; the full path is `<parent>.<status>_folder_path + '/' + file_name`. A thumbnail
`<name>-t.jpg` sits next to each photograph.

Not tables: `data/GALLERY_AUTH_DEV.json` (development-only sign-in test identities: no production credentials, never deployed, never a database table) and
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
| `judging_settings_json` | JSON | NOT NULL | `{ "award_groups": [ { "id", "title" } ] }` plus rounds and judges |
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
| `department_id` | NUMBER(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id` |
| `employee_status` | VARCHAR2(20) | NOT NULL | `ACTIVE` or `INACTIVE` |

The prototype directory had no EPF numbers. Its six sample people are keyed `SAMPLE-<initials>` until the HR master replaces this
table; no EPF numbers were invented. Passwords are never stored here. They belong to the employee authentication service.

### `GALLERY_REGION_BRANCH`

One row per branch, from the official master list (`region branches.xls`, rebuilt with `node tools/migrate-branches.mjs`).
A region is the group of branches sharing a `region_id`; there is no separate regions table. The official structure is
143 branches in 16 operational regions (Miscellaneous, code 100, is excluded). Head Office is not an operational branch.
All pages read this table through one utility, `js/data/org.js` (`ORG`).

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `branch_id` | VARCHAR2(20) | NOT NULL | **PK**. Existing ids (`BR001`…) preserved for matched branches; new branches continue the sequence. |
| `branch_code` | VARCHAR2(20) | NULL | Official branch code, kept as text. Unique. `null` only on inactive legacy rows. |
| `branch_name` | VARCHAR2(120) | NOT NULL | Official branch name. |
| `region_id` | NUMBER(3) | NULL | Official operational region (1–16), the same for every branch of a region. |
| `region_name` | VARCHAR2(120) | NULL | Official region name. |
| `latitude` | NUMBER(9,6) | NULL | `null` until verified coordinates are added. |
| `longitude` | NUMBER(9,6) | NULL | |
| `location_verified` | NUMBER(1) | NOT NULL | 1 when the coordinates match the published branch directions; only these are mapped. |
| `is_active` | NUMBER(1) | NOT NULL | 0 = legacy row kept only so historical records still resolve (no code, no region; never listed). |

### `GALLERY_DEPARTMENTS`

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `department_id` | NUMBER(10) | NOT NULL | **PK** |
| `department_name` | VARCHAR2(120) | NOT NULL | Unique |
| `department_short_name` | VARCHAR2(60) | NOT NULL | Short label used by the gallery filters. |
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
| `role` | VARCHAR2(30) | NOT NULL | Primary role: `admin`, `manager`, `reviewer` or `publisher` |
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
| `epf_no` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no`. `null` only for imported photographs whose uploader was never recorded. |
| `branch_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_REGION_BRANCH.branch_id`, the employee's branch **at the time of submission** (not updated on transfer) |
| `department_id` | NUMBER(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id`, at the time of submission |
| `pending_images_json` | JSON | NOT NULL | Photographs awaiting approval at any level |
| `approved_images_json` | JSON | NOT NULL | Fully approved photographs |
| `rejected_images_json` | JSON | NOT NULL | Finally rejected photographs |
| `submitted_at` | TIMESTAMP WITH TIME ZONE | NULL | `null` only for imported batches |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

### `GALLERY_INTERNAL_SUBMISSIONS`

Same structure as `GALLERY_EVENT_SUBMISSIONS`, for internal competitions.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `submission_id` | NUMBER(12) | NOT NULL | **PK** |
| `competition_id` | VARCHAR2(80) | NOT NULL | **FK** → `GALLERY_COMPETITIONS.competition_id` (type `INTERNAL`) |
| `epf_no` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `branch_id` | VARCHAR2(20) | NULL | **FK** → `GALLERY_REGION_BRANCH.branch_id` |
| `department_id` | NUMBER(10) | NULL | **FK** → `GALLERY_DEPARTMENTS.department_id` |
| `participant_details_json` | JSON | NOT NULL | The displayed entrant when it is not simply the employee: `entrant_name`, `entrant_type` (`branch`, `department`, `team`), `members`, `region`. `{}` otherwise. |
| `pending_images_json` | JSON | NOT NULL | |
| `approved_images_json` | JSON | NOT NULL | |
| `rejected_images_json` | JSON | NOT NULL | |
| `submitted_at` | TIMESTAMP WITH TIME ZONE | NULL | |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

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

### `GALLERY_REVIEW_HISTORY`

One row per real approval or judging action. Rows are written only when someone reviews or judges; nothing is created on upload.
Approval levels and judging rounds share the table (`review_type` + `review_level`). Never sent to the public site.

| Column | Oracle type | Null | Key / notes |
|---|---|---|---|
| `review_id` | NUMBER(12) | NOT NULL | **PK** |
| `submission_type` | VARCHAR2(10) | NOT NULL | `EVENT`, `OPEN` or `INTERNAL`: which submission table `submission_id` belongs to |
| `submission_id` | NUMBER(12) | NOT NULL | The submission row (checked together with `submission_type`) |
| `file_name` | VARCHAR2(200) | NOT NULL | The photograph inside that submission |
| `review_type` | VARCHAR2(10) | NOT NULL | `APPROVAL` or `JUDGING` |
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
| `settings_id` | NUMBER(10) | NOT NULL | **PK** (always 1) |
| `show_department_filter` | NUMBER(1) | NOT NULL | |
| `show_category_filter` | NUMBER(1) | NOT NULL | |
| `updated_by` | VARCHAR2(20) | NULL | **FK** → `GALLERY_EMPLOYEES.epf_no` |
| `updated_at` | TIMESTAMP WITH TIME ZONE | NULL | |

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
