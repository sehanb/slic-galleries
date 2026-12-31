# Photograph storage and data files

## Folders

```
images/
  events/<slug>/pending|approved|rejected                  event photographs
  open-competitions/<slug>/pending|approved|rejected       open competition entries (winners stay in approved)
  internal-competitions/<slug>/pending|approved|rejected   internal competition entries (winners stay in approved)
  website-sliders/home|open-competitions|internal-competitions   promotional slider images uploaded in Website Content
  covers/  banners/  branding/                             site assets, never submissions
(business data: Oracle GALLERY_ tables — database/README.md; development sign-in identities: dev/GALLERY_AUTH_DEV.json, never deployed)
```

- **Folder names:** `<slug>` is permanent. Renaming an event or competition never moves its folder.
- **Approval levels:** a photograph stays in `pending` until its last approval level is done. The waiting level is the
  photograph's `approval_level`; every decision is a `GALLERY_REVIEW_HISTORY` row. There are no folders per level.
- **One copy:** a photograph is in exactly one folder, matching the array it is listed in. Winners are references in
  `GALLERY_COMPETITIONS.winners_json`, and slider photographs are references in `GALLERY_WEBSITE_CONTENT.slider_images_json`.
  Neither is ever a copy. Archiving a record moves nothing.
- **Thumbnails:** uploads made in the browser also save a small `<name>-t.<ext>` beside the photograph; when one is missing,
  `/media` serves the photograph itself.

## Where each kind of information lives

| Information | Stored in |
|---|---|
| The photograph file | the status folder of its event or competition |
| File name, caption, submission category, size, waiting level, administrative uploader | the photograph object in the submission row |
| Who submitted it; branch and department at that time; participant details | the submission row |
| Approval decisions, rejection reasons, judging votes / scores / remarks, administrative-upload audit | `GALLERY_REVIEW_HISTORY` (administrators only) |
| Judging configuration, round state, results status | `GALLERY_COMPETITIONS.judging_settings_json` |
| Awards and their display order | `GALLERY_COMPETITIONS.winners_json` |
| Slides and slider photographs of Home, Open Competitions and Internal Competitions | `GALLERY_WEBSITE_CONTENT` |

## What the public can see

The site shows only approved photographs, and only for published (not archived) events and competitions. Winners are shown
only while the competition's results are confirmed and public. Slider references to photographs that are no longer approved
or published are skipped.

Photographs are delivered only through `/media/<path>` (`MediaController`): site assets and approved photographs of
published records to anyone; pending, rejected, unpublished and archived photographs only to signed-in administrators, and an
employee's own submissions to that employee. Neither `images/` nor `data/` is a static folder, and the API returns only the
fields each page needs — no EPF numbers, contacts, review history, judges' scores or remarks in public responses.

Caching: published photographs are sent `public, no-cache, must-revalidate` with an ETag / Last-Modified of the file — the
browser keeps the bytes and revalidates; visibility is checked first, so a withdrawn photograph returns 404 (never 304), and an
edited or replaced photograph (same name, new content) gets a new ETag. Private photographs: `private, no-store`. Photographs
already downloaded, screenshots or copies kept by visitors cannot be withdrawn remotely. With the Oracle provider the business
data is in Oracle and the photographs stay here; back up both together (`database/README.md`).

## Who changes files and data

Only the .NET API changes files, submission rows, review history, winners or website content: `ImageStorage` for files and
`IGalleryData.WriteAsync` for the tables (one unit of work at a time, atomic JSON writes, earlier tables and file moves
restored when a later step fails, anything that cannot be undone written to `recovery.log`). A change based on an outdated
`updated_at` is refused with 409. The browser never writes to `data/` or `images/`; it optimises and enhances photographs on
the device and uploads the result.

| API | Does |
|---|---|
| `POST /api/submissions/{event or internal}/{id}`, `POST /api/submissions/open/{id}` | employee and verified-participant uploads to **pending** (window, eligibility and limits checked for every file) |
| `POST /api/admin-uploads/{kind}/{id}` | Upload Media: administrative upload on behalf of a branch / department (no employee is selected and no EPF is invented; `epf_no` stays empty) (allowed after the deadline; limit override only by a System Administrator with a reason; optional approve-on-upload); `uploaded_by` on the photograph and an `UPLOAD` review row |
| `POST /api/reviews/decision` | approve (next level, or approved at the last), reject (reason), reopen; removes winner and slider references when a photograph leaves approved |
| `POST /api/reviews/judge`, `/api/judging/*` | judging votes and scores, closing and reopening rounds, confirming / reopening / publishing results |
| `PUT /api/records/competitions/{id}/winners` | replaces `winners_json` (approved photographs only, no award or ranked place twice, locked while results are confirmed) |
| `PUT /api/website-content/{page}`, `POST …/images`, `POST …/preview` | Website Content rows, promotional images in `images/website-sliders/<page>/`, draft preview |
| `POST /api/records/{kind}` | a new event or competition (DRAFT, mandatory submission dates) and its three status folders |
| `POST /api/records/{kind}/{id}/archive`, `…/restore` | archive (nothing moved or deleted) and restore (to UNPUBLISHED) |

```
dotnet run --project database/migration -- files   # REPORT ONLY: orphaned / missing / temporary / duplicate files, legacy size, EXIF / GPS
```
