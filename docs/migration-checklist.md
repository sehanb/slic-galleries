# React + .NET 8 migration checklist

Baseline: git tag `pre-react-baseline` (the working static application). Work happens on branch `react-dotnet-migration`
(nothing committed, merged or deployed by the migration work). The static implementation (`index.html`, `admin.html`,
`portal.html`, `submit.html`, `js/`, `server/storage-service.mjs`) was removed in Phase 6 after its React / .NET replacement
was verified; it remains available at the tag. `css/` is still used by the React sections.

Status columns (Phases 4–5): **Impl** implemented · **Build** compiles in the production build · **Browser** opened and compared
with the static baseline in a real browser (headless Chrome, scratch instance) · **Tested** functional checks pass · **Done**
all four. ✅ done · 🟡 partly · ⬜ to do.

## Phase 1–2 — foundation and backend

| Item | Status | Notes |
|---|---|---|
| .NET 8 Web API, solution, configuration (`Json` provider) | ✅ | builds; runs on the existing data |
| Typed models for the 13 tables | ✅ | every table reads and writes back byte-for-byte (test) |
| JSON data access: caching, indexes, atomic writes, rollback, single-writer lock | ✅ | tests: concurrent writes, failed unit saves nothing |
| Image storage service (folders, save, move, delete, path safety) | ✅ | |
| Visibility-checked photograph delivery `/media` | ✅ | pending / unpublished → 404 for the public |
| Public API: events, photos (paged, filters incl. region/branch), counts, competitions, entries, winners, website content + sliders | ✅ | |
| Uploads: content validation, eligibility, window, categories, age ranges, limits, branch/department snapshot | ✅ | |
| Approvals: levels, any / all / min reviewers, reject (reason), reopen, delete, review history, winner + slider clean-up | ✅ | |
| Judging rows, winners_json management | ✅ | |
| Records: create (with folders), edit (optimistic version check), publish / unpublish | ✅ | |
| Website Content save (drops non-approved references), custom slider upload | ✅ | |
| Categories, settings, admin users (roles editable), employee directory, dashboard counts | ✅ | |
| Auth: admin / employee / participant sessions, dev password + OTP, CAPTCHA | ✅ | real employee auth, e-mail, SMS services ⬜ (integration points, return 503) |
| React app (Vite), API client, auth context, legacy-link redirects, dev proxy, build into wwwroot | ✅ | |
| Automated tests | ✅ | see Phase 7 |

## Phase 3 — public website ✅

React: `frontend/src/public/` (one lazy-loaded section; imports exactly the stylesheets `index.html` loaded, unchanged from `css/`).

| Page / feature | Status | Notes |
|---|---|---|
| Header (Competitions menu, search), footer, page hero, mobile menu | ✅ | `Layout.jsx` |
| Mobile app shell: bottom navigation, Competitions chooser, Search & Explore sheet, header colour from the title band | ✅ | `MobileShell.jsx`, `Sheet.jsx` |
| Home: collage hero slider (Website Content → HOME) | ✅ | `HomePage.jsx`, `components/Collage.jsx` |
| Events: featured / active / past, year groups, incremental loading, filters, header search | ✅ | `EventsPage.jsx`, `events.js` |
| Event gallery: theme, tabs (all / featured / categories), branch · department · sort, mobile filter sheet | ✅ | `EventGalleryPage.jsx` |
| Gallery: branch / department explorer, region → branch directory, Sri Lanka map, event & year, sort, mobile sheet | ✅ | `GalleryPage.jsx`, `components/BranchMap.jsx` |
| Open / Internal competition landing sliders + latest competitions | ✅ | `Competitions.jsx` |
| Competition directories (year · month · category, search) | ✅ | |
| Competition page: winners wall, all entries (paged), categories | ✅ | |
| Photograph viewer (lightbox) | ✅ | `components/Viewer.jsx` |
| Infinite masonry gallery (server paging, lazy thumbnails, cancelled stale requests) | ✅ | `components/MasonryGallery.jsx` |
| Old links: `index.html#/…`, `portal.html#/…`, `submit.html#/…`, `admin.html#/…`, `/competition/<slug>`, `/competitions/public` | ✅ | `routes/legacy.js` + API fallback for the old page names |

Verified against the static baseline (headings, tile counts, photo counts, layout screenshots) at 1920×1080, 1440×900,
1366×768, 820×1180, 430, 390 and 360 px: no horizontal overflow, no console errors, no `data/*.json` requests, no duplicate
API requests; interactions (panels, map / directory selection, viewer, tabs, mobile sheets, search apply, Back closes sheets)
pass. Backend additions for these pages: photo sorts + seeded shuffle, featured flag, category names, counts per panel,
`/api/public/photos/facets`, richer competition / winner / slide data. Re-verified in Phase 7 (all sizes, no errors).

EOF
node -e "
const fs=require('fs'),f='docs/migration-checklist.md';let d=fs.readFileSync(f,'utf8');
const a=d.indexOf('## Phase 3'),b=d.indexOf('## Phase 4');
d=d.slice(0,a)+fs.readFileSync('C:/Users/32575/AppData/Local/Temp/claude/s/426518895351/scratchpad/p3.md','utf8')+d.slice(b);fs.writeFileSync(f,d)"; sed -n 29,33p docs/migration-checklist.md
## Phase 4 — admin portal ✅

React: `frontend/src/admin/` (lazy-loaded section; imports exactly the stylesheets `admin.html` loaded).

| Page / feature | Impl | Build | Browser | Tested | Done | Notes |
|---|---|---|---|---|---|---|
| Admin login (password + OTP, development mailbox) | ✅ | ✅ | ✅ | ✅ | ✅ | `AdminApp.jsx`, `components/SignInPanel.jsx`; sign-in rate limit verified (too many attempts → 429-style message) |
| Sign-in gate + safe return to the requested page (incl. query string) | ✅ | ✅ | ✅ | ✅ | ✅ | |
| Sidebar shell, phone bottom bar + More sheet | ✅ | ✅ | ✅ | ✅ | ✅ | `Shell.jsx` |
| Dashboard | ✅ | ✅ | ✅ | ✅ | ✅ | `Dashboard.jsx` |
| Events / Open / Internal lists incl. **Archived** tab | ✅ | ✅ | ✅ | ✅ | ✅ | `ListPage.jsx` |
| Settings (users & roles, categories, general) | ✅ | ✅ | ✅ | ✅ | ✅ | `Settings.jsx` |
| Workspace header, tabs, ⋯ menu (open / close submissions now, duplicate, submission page, unpublish, archive / restore, publish) | ✅ | ✅ | ✅ | ✅ | ✅ | `Workspace.jsx`; `ws2.mjs`: close/open submissions, archive → not public + QR "archived" message, restore → UNPUBLISHED, publish again |
| Workspace Overview (stats, needs attention, recent photos, live card, permanent link, QR card) | ✅ | ✅ | ✅ | ✅ | ✅ | matches baseline at 1440 / 390 |
| Workspace Settings (details, participation, period, instructions, categories & limits, enhancement, approval team, judging setup) | ✅ | ✅ | ✅ | ✅ | ✅ | validation + save to `GALLERY_EVENTS.json` verified; reviewer = read-only; slug only editable before first publish |
| Workspace Photos / Entries (approval workspace, full-screen review, approve) | ✅ | ✅ | ✅ | ✅ | ✅ | `Review.jsx`, `FsReviewer.jsx`; approval writes `GALLERY_REVIEW_HISTORY` |
| Appearance (theme / custom colours / header image, older-wording notice, live preview) | ✅ | ✅ | ✅ | ✅ | ✅ | `look.mjs`: choose a theme + heading → saved in `appearance_settings_json` → shown on the public event page (the public page now prefers a saved look over the HOME `event_styles` fallback) |
| Judging & Winners (`CompFlow.jsx`) | ✅ | ✅ | ✅ | ✅ | ✅ | `judge.mjs` (42 checks): 3 rounds, judges per round, unassigned view-only + API 403, duplicates 409, close / reopen with reason, progression, draft not counted, averages / ranks, private remarks, winners (award, rank, order, featured, remove), confirm / reopen (reason) / publish / hide, photos stay in approved folder |
| QR dialog (PNG / SVG, caption, copy link, permanent link) | ✅ | ✅ | ✅ | ✅ | ✅ | dev-address warning shown on localhost |
| Creation wizard (3 steps, events / open / internal) | ✅ | ✅ | ✅ | ✅ | ✅ | `Wizard.jsx`; `wiz.mjs` (26 checks): validation, closing before opening refused, review drawer, autosave in this browser, create as DRAFT with mandatory dates + folders, QR dialog, used address refused, judging saved, draft, reviewer blocked, phone |
| Standalone Approvals pages (events / competitions / one event / all photographs) | ✅ | ✅ | ✅ | ✅ | ✅ | `Approvals.jsx`; `appr.mjs` (25 checks): pending / completed / all, search, Open / Internal switch, stage per competition from `/api/judging`, full-screen review, keyboard A, reject with reason, bulk reopen, older links redirect, phone |
| Upload Media + shared PhotoEditor | ✅ | ✅ | ✅ | ✅ | ✅ | `Upload.jsx`, `components/photo-editor/{engine.js,PhotoEditor.jsx,uploads.js}`; API `/api/admin-uploads/{kind}/{id}` (+ `/allowance`); `upl.mjs` (34 checks): auto enhance on selection, red badges, editor opens from the thumbnail at full working size, sliders, before / after, apply, sync all, restore all, enhance all, limit warning + administrator override with reason, captions, files keep full resolution, `-t` thumbnails, UPLOAD audit rows, open competition approve-on-upload, phone |
| Website Content (HOME / OPEN / INTERNAL) | ✅ | ✅ | ✅ | ✅ | ✅ | `Website.jsx`; preview resolved by the API with the public rules (`POST /api/website-content/{page}/preview`); `web.mjs` (26 checks): settings, wording overrides, order, on / off, picker, promotional upload to `images/website-sliders/`, draft in this browser, publish to `GALLERY_WEBSITE_CONTENT.json`, public API, reviewer view-only, phone |


Fixes made while verifying Phase 4: no false "Unsaved changes" on load (reload race; Appearance mutating the record while
rendering); `/media` falls back to the photograph when a browser-made `-t` thumbnail is missing; internal competitions load
without a failed request; Final Winners rebuilt to the baseline layout (filters, Grid / Ranked list, award checks, override /
incomplete-judging reasons); results confirm / reopen record `results_at / results_by / results_reason`; reopening results
sets `results_public = false`; older competitions with winners and no `results_status` count as **confirmed**; saving a winner
selection makes the results a **draft**; `#cfEnh` ordered after categories on phones (also wrong in the static page);
`addDays` / `nowLocal` use Sri Lanka time (the static page shifted default dates a day early).

Backend added in Phase 4: admin uploads (`AdminUploadsController`; `uploaded_by` in the image JSON; `review_type = UPLOAD`
audit rows), Website Content draft preview, judging results audit fields — no new tables.

## Phase 5 — employee portal and open competition submissions ✅

React: `frontend/src/portal/PortalApp.jsx` (`/employee/*`), `frontend/src/submit/SubmitApp.jsx` (`/submit/*`), shared
`frontend/src/components/submission/Submission.jsx` (workspace, header, gates, success, viewer) and
`frontend/src/components/photo-editor/*` (the one photo editor used by every upload screen).

| Page / feature | Impl | Build | Browser | Tested | Done | Notes |
|---|---|---|---|---|---|---|
| Employee sign-in (password / OTP, keep me signed in, QR destination preview, return to the QR destination) | ✅ | ✅ | ✅ | ✅ | ✅ | matches the static design |
| Dashboard (greeting, activity counts, active events, internal competitions, coming up, notes, recent submissions) | ✅ | ✅ | ✅ | ✅ | ✅ | |
| Events / Internal Competitions lists (tabs, search, allowance, shared allowance note) | ✅ | ✅ | ✅ | ✅ | ✅ | |
| Upload Photographs / Competition Entry workspace (categories, allowance ring, instructions, readiness, submit) | ✅ | ✅ | ✅ | ✅ | ✅ | pixel-identical to the static page apart from the file-size hint |
| Closed / upcoming / archived QR destinations | ✅ | ✅ | ✅ | ✅ | ✅ | archived → "no longer available", never an error |
| My Entries (status tabs, filters sheet, rejection reasons, replacement link, viewer) | ✅ | ✅ | ✅ | ✅ | ✅ | API adds the rejection reason (owner only) |
| Phone chrome (header, bottom navigation, upload sheet, profile sheet) | ✅ | ✅ | ✅ | ✅ | ✅ | |
| Shared photo editor in every upload screen (auto enhance, enhance all, restore, sync, before / after, filmstrip, red badges, thumbnail opens the editor, full resolution) | ✅ | ✅ | ✅ | ✅ | ✅ | engine ported unchanged from `js/photo-editor.js` |
| Open competition: details (child / guardian / age categories), CAPTCHA, one-time code, upload with consents, confirmation, another participant, `/submit` list | ✅ | ✅ | ✅ | ✅ | ✅ | development code clearly marked "no real SMS is sent" |

Backend added in Phase 5: `GET /api/submissions/{kind}/{id}/allowance`, `GET /api/submissions/open/{id}/allowance`,
`GET /api/submissions/open-competitions`; participant limits count per verified contact **and** participant name; default
limits / editor defaults / windows exactly as the admin always showed them (events 20 photographs, competitions 1; events
auto-enhance; a record without any date uses 1 January of its year); `available` uses the effective window.

## Phase 6 — clean-up and performance ✅

| Item | Status |
|---|---|
| Removed `index.html`, `admin.html`, `portal.html`, `submit.html`, `js/` (incl. the old photo editor and direct JSON access), `server/storage-service.mjs`, the static IIS `web.config`, `README.txt`, the duplicate `assets/maps` and the one-off migration scripts | ✅ |
| Kept: `css/` (imported by React), `data/`, `images/`, `emails/` (OTP templates), `tools/source/*.csv`, `tools/validate.mjs` (now with `tools/data-files.js`; checks that `images/` and `data/` are not static) | ✅ |
| Legacy links and printed QR codes still work (`portal.html#/…`, `submit.html#/…`, `admin.html#/…`, `index.html#/…`) | ✅ (verified in `emp.mjs`) |
| Empty scaffolding folders and the "not migrated" admin page removed (unknown admin pages show "Page not found") | ✅ |
| Dependencies: React, React DOM, React Router; dev: Vite + React plugin — nothing unused | ✅ |
| Performance: server-side paging for photographs, `loading="lazy"` thumbnails, small API responses, cached directory / master data, stale public requests cancelled, judging summaries only for the competitions on screen | ✅ |

## Phase 7 — final verification ✅

| Check | Result |
|---|---|
| `dotnet build SLIC.Galleries.sln` / `dotnet test` | build succeeded · **12 / 12** tests pass |
| `npm run build` / `npm test` | build succeeded · 1 / 1 test passes |
| `node tools/validate.mjs` (real data, read-only) | Validation passed |
| Full regression on a fresh scratch copy (`suite.sh`, suites run one after another on the same copy) | **262 / 262 checks pass**, 0 failures; no browser errors except the expected pre-sign-in session checks |
| Every section at 1920×1080, 1440×900, 1366×768, 820×1180, 430, 390, 360 (29 routes × 7 sizes: public, admin, employee, submit) | no horizontal scrolling, no broken images, no console errors |
| Visual comparison with the baseline | admin workspace / wizard / approvals / upload / website content, employee dashboard / events / workspace / login, open competition page — identical layouts (differences listed above are intentional) |
| Original `data/` and `images/` | unchanged by testing — every destructive test ran on a fresh scratch copy |

Test suites (scratch tooling, not part of the repository) and their checks in the final run: `e2e.mjs` (API, 42) · `judge.mjs`
(judging & winners, 42) · `ws2.mjs` (workspace actions, 27) · `wiz.mjs` (creation wizard, 24) · `appr.mjs` (approvals, 23) ·
`upl.mjs` (Upload Media + editor, 33) · `web.mjs` (Website Content, 26) · `emp.mjs` (employee portal + open competition, 39) ·
`look.mjs` (Appearance → public page, 6) · `sweep.mjs` (all sizes). A few checks run only when their data condition applies. The API's sign-in rate limit is restarted between suites (working as designed).

## Not connected (by design in this phase)

Oracle (the `Json` provider is used; `Oracle` refuses to start), the SLIC employee authentication service, e-mail and SMS
delivery (503 outside Development). See `docs/AUTHENTICATION.md` and `docs/deployment.md`.

## Stabilization / UAT preparation ✅

| Item | Result |
|---|---|
| Approved: older competitions with winners = confirmed results (reopen required to change; winners, awards, ranks, order and public visibility kept) | ✅ (`LegacyWinnersAreConfirmed…` test, `e2e`) |
| Approved: default limits 20 photographs (events) / 1 entry (competitions) per configured scope; explicit and category limits kept; nothing deleted | ✅ (`DefaultLimitsApplyOnly…` test) |
| Approved: CAPTCHA for every new code; expiry, attempts, resend countdown | ✅ (`emp.mjs`) |
| Approved: public event pages use a saved Appearance; older events unchanged | ✅ (`look.mjs`) |
| Open competitions: one verified mobile, several children — participant = contact + name compared without case / extra spaces; per-participant category limits block duplicates; similar names stay separate | ✅ (`OneVerifiedMobile…` test) |
| Admin Upload Media on behalf of a branch / department: no employee field, no invented EPF (`epf_no` empty), `uploaded_by` + branch / department kept, limits by branch / department; employees still use their own branch / department | ✅ (`AdministrativeUploadByBranch…` test, `upl.mjs`) |
| Final run | 15 / 15 .NET tests · frontend test · validate · builds · **266 / 266** browser + API checks · 29 routes × 7 sizes clean · `data/` and `images/` unchanged |

## UAT preparation ✅

- Regression scripts are in the repository: `tests/` (`node tests/run-regression.mjs [--sweep]`; see `tests/README.md`).
- `uploaded_by` is recorded once per administrative submission row (photograph-level value kept only for older / mixed records).
- UAT configuration: `Uat` environment, environment variables (single `appsettings.json`), separate data / image copies, test sign-in allowed only in
  Development and Uat (the API refuses to start otherwise) — `docs/uat.md`; business checklist `docs/uat-checklist.md`.
- Verified: 15 / 15 .NET tests · frontend test · validate · builds · **266 / 266** regression checks + 7-size sweep via the
  repository runner · UAT start-up · Production start-up refused with test sign-in on.

## Master data update (departments, branches)

- `GALLERY_DEPARTMENTS` replaced by the 52 SLIC departments, ids `DP001`–`DP052` (text, like `BR001`); `department_id` is now text everywhere (API, schema). Existing references remapped: IT→ICT, Marketing, Human Resources→HR, Finance, Motor Claims, Underwriting, Customer Service→Customer Care Centre, Regional Operations→Distribution - General.
- `GALLERY_REGION_BRANCH` rows have `updated_at`.
- Verified: 15 / 15 .NET tests, validate, builds, 266 / 266 regression checks.

## Oracle migration (development) — 2026-12-29

- [x] Checkpoint: commit `56bf2b5`, clean tree; `data/` + `images/` + manifest (row counts, ids, checksums) backed up outside the repository
- [x] Target verified: SLIC_MARKETING on BEEGEN, Oracle 11.2.0.4, AL32UTF8; privileges CREATE SESSION / TABLE / SEQUENCE
- [x] DDL (`database/scripts`): 14 tables, keys, checks, validated foreign keys (no cascades), indexes, sequences
- [x] Migration utility (`database/migration`): dry run, explicit environment, production confirmation, insert-only, batches, report
- [x] Real data imported and validated (524 rows, every row equal; 182 image references) — `database/reports/validation-*.md`
- [x] Oracle provider (`Data/Oracle/OracleGalleryData.cs`): every contract operation; transactions, row locks, sequences, caches
- [x] Audit trail paged and filtered in the store (`AuditQueryAsync`); manager employee sync as one array-bound MERGE
- [x] Uploads stage files before the transaction; publication_version; row_seq (creation order)
- [x] Public caching: rebuild only on public changes, ETag / 304, photograph revalidation, bounded React cache
- [x] Security headers, HSTS (non-Development), sign-in rate limit, static bundle caching
- [x] JSON ↔ Oracle response comparison (88 / 90 identical; 2 expected differences), functional (25), cache (14), unit tests
- [x] 100,000-photograph volume test — `database/reports/performance-verification.md`
- [ ] Separate production connection string and least-privilege runtime account (DBA)
- [ ] Decision on photograph EXIF (see `database/reports/security-verification.md`)
- [ ] UAT on Oracle (`DataStorage:Provider = Oracle` in the UAT configuration) with the full UAT checklist
- [ ] Production cut-over — explicit approval required (`database/README.md`)

## Production hardening — 2026-12-29 (development-ready; see database/reports/production-readiness.md)

- [x] Environment-driven Oracle connection + database identity check (development ↔ production refused), least-privilege schema switch, health check
- [x] JSON storage removed from the application; data archived (checksums) after Oracle validation; tests on an anonymised dataset
- [x] One image pipeline (always a new JPEG ≤ 2048 px, ≤ 800 KB, no EXIF / GPS) + server enforcement and metadata stripping
- [x] Uploads staged before the transaction; `files` report (orphans, missing, temporary, duplicates, EXIF / GPS)
- [x] Paged admin item API; allowance fingerprint reuse; cold-start single-statement load; per-table cache invalidation
- [x] Security headers, HSTS, sign-in rate limit, request ids, request limits, vulnerable packages fixed
- [x] `tools/publish.ps1` clean package; IIS checklist
- [x] Regression on Oracle: 203 passed / 44 failed vs baseline 198 / 49 — no new failures
- [ ] Admin screens on the paged API (required for large events)
- [ ] Update 44 stale regression checks
- [ ] .NET runtime upgrade; Oracle driver decision for 11.2
- [ ] UAT on a UAT schema; recovery rehearsal; production cut-over approval
