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

## Data provider

`appsettings.json` → `DataStorage:Provider`:

- `Json` (implemented): the files in `DataStorage:JsonDirectory`.
- `Oracle`: **not implemented yet** — the API refuses to start with this value. No Oracle connection is attempted anywhere.

### JSON provider

- Each table is read once and cached until its file changes; submissions are indexed by parent, id and EPF number.
- Writes run one unit of work at a time (a process-wide lock). Changed tables are written to a temporary file and then
  replace the original. If a later table fails, the earlier ones are restored; file moves made in the unit are undone
  (`OnFailure`). Anything that cannot be restored is written to `recovery.log` next to the data.
- Suitable for one API instance (one IIS application pool worker). Not for a web farm.

### Future Oracle integration

Add `Data/Oracle/OracleGalleryData.cs` implementing `IGalleryData` with Oracle.ManagedDataAccess.Core and plain parameterised
SQL (no Entity Framework, no automatic schema changes), register it for `Provider = Oracle`, and read the connection string
named by `Oracle:ConnectionStringName` from secure configuration (environment variable or IIS configuration — never source).
`WriteAsync` becomes one `OracleTransaction`. Tables, columns and indexes: `docs/database-schema.md`. Services, controllers and
React do not change.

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
environment with `Auth:DevelopmentSignIn`, which uses the made-up identities in `data/GALLERY_AUTH_DEV.json` and returns the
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
