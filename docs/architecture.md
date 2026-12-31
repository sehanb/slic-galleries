# Architecture

One React app and one ASP.NET Core (.NET 8) Web API. Business data is in the 13 `GALLERY_` tables (JSON files now, Oracle
later); photographs are files in the `images/` folder tree.

```
Browser (React, Vite build)          ASP.NET Core Web API (.NET 8)                       Storage
  pages / components   ── /api/* ──▶  Controllers ─▶ Services ─▶ IGalleryData ────────▶  data/GALLERY_*.json   (Json provider)
  photo editor (Canvas)                                │            (Data/Json)          Oracle GALLERY_* tables (future)
  /media/* <img> tags  ── /media/* ─▶  MediaController └▶ ImageStorage ─────────────────▶  images/<kind>/<id>/{pending,approved,rejected}
```

## Responsibilities

| Part | Does | Does not |
|---|---|---|
| React (`frontend/`) | Pages, interaction, client-side photo optimisation and enhancement (Canvas), calling the API | Read data files, keep business data in `localStorage`, decide permissions |
| Controllers (`Controllers/`) | Map HTTP to a service call; authentication scheme per portal | Business rules, file access |
| Services (`Services/`) | All rules: eligibility, submission windows, limits, approvals, judging, winners, publishing, website content, visibility | Know whether data is JSON or Oracle |
| `IGalleryData` (`Data/Contracts`) | Reads by the questions the app asks, and one unit of work for every change | — |
| `JsonGalleryData` (`Data/Json`) | The JSON provider (below) | Run on more than one server |
| `ImageStorage` (`Services/ImageStorage.cs`) | Every file operation: folders, saving, moving between status folders, deleting, path safety, folder listings | — |

## Data

All business data is in Oracle — the `GALLERY_` tables in `SLIC_MARKETING` (`database/README.md`). There is no other store and
no fallback: if Oracle is unavailable the API answers 503. The services use one contract, `IGalleryData` (Data/Contracts),
implemented by `Data/Oracle/OracleGalleryData.cs`. The former JSON files are archived outside the repository (migration source
and rollback copy); the automated service tests use a file-based test double over an anonymised dataset (`tests/fixtures/data`).

### Oracle provider (Data/Oracle)

- **Which database:** Production mode uses `OracleConnectionProd`, Development mode `OracleConnectionDev`; Production mode also
  switches sign-in to AD. Nothing else differs. On the first connection the API logs the database it reached. A least-privilege runtime account sets `CURRENT_SCHEMA` to `DataStorage:OracleSchema`.

- `OracleConnectionFactory` picks `OracleConnectionDev` (Development mode) or `OracleConnectionProd` (Production mode) and adds
  bounded pool settings (`DataStorage:OracleMinPoolSize / OracleMaxPoolSize / OracleConnectionTimeoutSeconds /
  OracleStatementCacheSize`). Connections are opened per operation and disposed straight away.
- `OracleMap` maps each model to its table (column = JSON property name); the migration utility uses the same map.
- All SQL is parameterised (`BindByName`), with explicit column lists; no table or column name comes from a request.
- Reads: the small reference tables are cached whole (shared read-only snapshots, cleared after this application's commits and
  after at most 60 s); submissions are read per event / competition (indexed) and cached per parent — a write clears only the
  parents it touched; single submissions, an employee's submissions and review history are single indexed queries; the audit
  trail is filtered, counted and paged in SQL (`AuditQueryAsync`). Identical concurrent cache loads share one query.
- Writes: `WriteAsync` = one connection + one transaction. Reading an event / competition or a submission inside a unit of
  work locks the row (`SELECT … FOR UPDATE`), so allowance checks and saves of simultaneous uploads, edits and removals are
  serialised by the database. New identifiers come from `SEQ_GALLERY_*`. Stale admin edits are refused through the existing
  `expect_updated_at` check. Undo steps (file moves) run if the transaction fails; caches are cleared after the commit.
- `publication_version` (events, competitions, website content) goes up in the same transaction when public content can
  change; `row_seq` keeps the creation order of events and competitions.

### Public caching

- **Server:** `PublicService` keeps one index of visible photographs (published records, approved and on disk). It is rebuilt
  only after a commit that touched a public table (records, submissions, website content, categories, branches, departments,
  settings) — not after sign-ins, audit rows or review history. One rebuild at a time; a burst of visitors waits for it;
  an index built from data that changed meanwhile is never kept.
- **HTTP (public JSON):** `[PublicCache]` → `Cache-Control: public, no-cache` and an ETag of (public content generation, URL);
  an unchanged revisit gets 304 without touching the database. Unpublishing moves the generation, so the next request is fresh.
- **HTTP (photographs):** published photographs `public, no-cache, must-revalidate` with an ETag / Last-Modified of the file;
  visibility is checked before any 304, so a withdrawn photograph returns 404. Pending / rejected / private photographs:
  `private, no-store`. Never "immutable" (photographs can be withdrawn); built JS / CSS keep their long-lived caching.
- **React:** `public/data.js` shares one in-memory, bounded cache of public responses; entries are revalidated after 3 minutes
  (cheap 304s). Nothing public or private is written to localStorage. Employee / admin responses are never in this cache.

## Images and the approval workflow

- Paths are stored relative (`images/events/xmas/pending`); `ImageStorage:RootDirectory` says where `images/` is on disk.
- An upload is validated by its real content (JPEG / PNG / WebP signature, size, pixel dimensions), saved as
  `<submission_id>_<nnn>.<ext>` in **pending**, and added to the submission row's `pending_images_json` at `approval_level` 1.
- Approve: each level needs its approvals (any / all assigned reviewers / a minimum); intermediate levels stay in pending; the
  last level moves the file to **approved**. Reject (reason required) moves it to **rejected**; Reopen returns it to pending.
  Each decision is a `GALLERY_REVIEW_HISTORY` row. A photograph leaving approved also leaves `winners_json` and the sliders.
- `/media/<path>` delivers photographs: site assets and approved photographs of published records to anyone; pending,
  rejected and unpublished photographs only to signed-in administrators (and employees for their own submissions).

## Authentication

Separate HttpOnly cookies for the admin portal, the employee portal and verified open-competition participants (CAPTCHA + one-time
code; a 2-hour participant session; limits count per verified contact **and** participant name). The SLIC
employee authentication, e-mail and SMS services are **not connected yet**: those calls return 503, except in the Development
environment with `Auth:DevelopmentSignIn`, which uses the made-up identities in `dev/GALLERY_AUTH_DEV.json` and returns the
one-time code in the response instead of sending it.

## Frontend sections

The React app loads one section per area, each with only the stylesheets its static page used (`css/`):

| Section | Folder | Routes |
|---|---|---|
| Public website | `frontend/src/public/` | `/`, `/events`, `/event/{slug}`, `/gallery`, `/open-competitions`, `/internal-competitions`, … |
| Admin Portal | `frontend/src/admin/` | `/admin/*` |
| Employee Upload Portal | `frontend/src/portal/` | `/employee/*` |
| Open competition submissions | `frontend/src/submit/` | `/submit/*` |

Shared components: `components/photo-editor/` (the Canvas engine `engine.js`, the full-screen `PhotoEditor`, the photograph card
and bulk toolbar, `uploads.js` for file checks, previews and per-file upload with progress) and `components/submission/`
(the participant upload workspace, header, closed / upcoming / archived screens, success screen, viewer) — used by Admin
Upload Media, the employee portal and the open-competition page alike. `routes/legacy.js` turns old static links
(`index.html#/…`, `portal.html#/…`, `submit.html#/…`, `admin.html#/…`, printed QR codes) into the React routes.

## Image policy (one pipeline for every upload)

`frontend/src/components/photo-editor/policy.js` holds the limits for every photograph uploaded from the application (employee,
internal and open competition uploads, Admin Upload Media, replacing / editing submitted photographs, covers, website images):
each accepted photograph is decoded (browser applies the camera orientation), adjusted / cropped in the shared editor when
allowed, resized once from the original to at most **2048 px**, and **always re-encoded as a new JPEG** — quality 0.85 lowered
step by step to reach **≤ 500 KB**, dimensions reduced (not below 1280 px) only if still above **800 KB**, otherwise a clear
message. The original file — and its EXIF / GPS — is never uploaded. Photographs are processed one at a time and uploaded as
multipart binary (never Base64). The API enforces the same policy independently (`ImageStorage.CheckPhoto`: JPEG only,
≤ 800 KB, ≤ 2048 px, ≤ 4.2 MP, ≤ 10 per request) and rewrites every stored JPEG without metadata segments
(`Helpers/JpegSanitizer.cs`: EXIF / GPS / XMP / comments / trailing data removed, marker structure checked). That filter does
not decode the picture data — see `database/reports/security-verification.md`. Existing photographs are not changed; the
`files` report (database/README.md) lists legacy files above the limits or with metadata.

## Admin item lists

`GET /api/records/{kind}/{id}/items/page` returns one page (≤ 100, default 50) of a record's photographs, filtered (status,
category, region, branch, department, text, date) and sorted on the server, with counts per status and `has_more`. The full
list endpoint (`…/items`) is still used by the current admin screens; moving those screens to the paged endpoint is open
(database/reports/production-readiness.md).

## Photo enhancement (browser only)

Optimisation and enhancement are separate. Optimisation happens once per photograph: decoded once, fixed working size of at
most 2560 px on the long edge (never upscaled, never cropped), a sharp 1024 px card preview. Enhancement (exposure,
brightness, contrast, highlights, shadows, vibrance, saturation, warmth) is calculated per photograph from a 128 px analysis
copy and always applied to the untouched working pixels; export is one high-quality resize plus one JPEG encode (92 %), or the
original file when nothing needs to change. Everything runs on the main thread with the Canvas 2D API — no Web Workers, no
external APIs, no server-side processing. The browser also uploads a small `-t` thumbnail; `/media` falls back to the
photograph when a thumbnail is missing.

## Archive, judging and results (rules in the API)

- **Archive** (`publish_status = 'ARCHIVED'`): removed from every public page, slider and winners list; submissions refused
  (also for administrators); all photographs, submissions, review history, settings, slug and QR identifiers kept; restore →
  `UNPUBLISHED` (publishing again is an explicit action). Old QR links show an "archived" message.
- **Judging**: configuration in `GALLERY_COMPETITIONS.judging_settings_json` (rounds with judges and decision rules, criteria,
  winner rules — see `docs/database-schema.md`); every vote and score is a `GALLERY_REVIEW_HISTORY` row (`review_type =
  JUDGING`, `review_level` = round). The latest decision of a judge counts; identical repeats are refused; earlier rows stay as
  the audit trail. Totals, averages, completion, shortlists, progression and ranks are calculated on request — never stored.
- **Winners** are `winners_json` (array order = display order); winning photographs stay in their approved folders. Results
  are a draft until confirmed (administrator, or a manager when configured), can be reopened with a reason (which also hides
  them), and are public only when confirmed **and** published. Judges' scores and remarks never appear in public responses.

## Submission windows (effective dates)

`RecordRules.Window` gives every screen and API the same dates: the stored `submission_start_at` / `submission_end_at`
when present (never changed automatically); otherwise, for older records only, events open at 09:00 on the event date for
30 days (17:00), competitions open 45 days before the date and close 5 days before; a record without any date uses 1 January
of its year. New events and competitions must have both dates (the API refuses to create one without them). Times are Sri
Lanka time (UTC+5:30); the browser formats "now" in the same time zone.
