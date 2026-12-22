# Photograph storage and data files

## Folders

```
images/
  events/<slug>/pending|approved|rejected                  event photographs
  open-competitions/<slug>/pending|approved|rejected       open competition entries (winners stay in approved)
  internal-competitions/<slug>/pending|approved|rejected   internal competition entries (winners stay in approved)
  website-sliders/home|open-competitions|internal-competitions   promotional slider images uploaded in Website Content
  covers/  banners/  branding/                             site assets, never submissions
assets/maps/sri-lanka-provinces.geojson                    map geometry
data/GALLERY_<NAME>.json                                   13 tables (future Oracle tables GALLERY_<NAME>; names in js/data/data-files.js)
                                                           + GALLERY_AUTH_DEV.json, development-only sign-in, never deployed
```

- **Folder names:** `<slug>` is permanent. Renaming an event or competition never moves its folder.
- **Approval levels:** a photograph stays in `pending` until its last approval level is done. The waiting level is the
  photograph's `approval_level`; every decision is a `GALLERY_REVIEW_HISTORY` row. There are no folders per level.
- **One copy:** a photograph is in exactly one folder, matching the array it is listed in. Winners are references in
  `GALLERY_COMPETITIONS.winners_json`, and slider photographs are references in `GALLERY_WEBSITE_CONTENT.slider_images_json`. Neither is ever
  a copy.

## Where each kind of information lives

| Information | Stored in |
|---|---|
| The photograph file | the status folder of its event or competition |
| File name, caption, submission category, size, waiting level | the photograph object in the submission row |
| Who submitted it; branch and department at that time; participant details | the submission row |
| Approval decisions, rejection reasons, judging scores and remarks | `GALLERY_REVIEW_HISTORY` (administrators only) |
| Awards and their display order | `GALLERY_COMPETITIONS.winners_json` |
| Slides and slider photographs of Home, Open Competitions and Internal Competitions | `GALLERY_WEBSITE_CONTENT` |

## What the public can see

The site shows only approved photographs, and only for published events and competitions. Winners are shown only while
the competition's results are public (`judging_settings_json.results_public` is not `false`). Slider references to
photographs that are no longer approved or published are skipped.

| Where it runs | Folder protection | How the site finds photographs |
|---|---|---|
| Storage service | Blocks pending, rejected and unpublished approved folders, and `data/GALLERY_REVIEW_HISTORY.json` | Cached folder listings and small paged API answers (below) |
| IIS (`web.config`) | Blocks pending and rejected folders, `backup/`, `tools/`, `server/` and `GALLERY_REVIEW_HISTORY.json` | No folder listing, so the seed submission rows stand in for it (`DB.mode === 'seed'`) |

On IIS, unpublished approved folders are reachable by anyone who guesses the address. Production must put the folder rules
behind the API. The prototype pages still read the other tables directly, including submission rows with EPF numbers and open
participants' contacts. The production API must return only the fields each page needs.

## Storage service

`server/storage-service.mjs` is the only code that changes files, submission rows, review history, winners or website content.

| Operation | What it does |
|---|---|
| `GET approved` (`?id=&offset=&limit=`) | Approved file names per published folder, or one record's photographs, newest first, up to 100 at a time. |
| `GET winners?id=` | A competition's `winners_json`, resolved to approved paths. Results must be public. |
| `GET slider?page=` | A page's slides, each with only as many photograph paths as its collage shows. |
| `GET reviews?type=&submission_id=` | The review history of one submission (administrators only). |
| `upload` | Saves to pending, adds a lightweight photograph object, and enforces the upload limit. |
| `decision` | Approves (next level, or approved at the last), rejects (reason required) or reopens to pending, adds a `GALLERY_REVIEW_HISTORY` row, and removes the photograph's winner entries and slider references when it leaves approved. |
| `delete` | Removes the file and its JSON object, with the same winner and slider clean-up. |
| `judge` | Adds a `JUDGING` row (score or shortlist) for an approved photograph. |
| `winners` | Replaces `winners_json`. Only approved photographs of the competition are accepted, a photograph cannot hold the same award twice, and no ranked place can be given twice. |
| `content` | Saves one `GALLERY_WEBSITE_CONTENT` row. References that are no longer approved are dropped and reported. |
| `slider-upload` | Saves a promotional image to `images/website-sliders/<page>/`. |
| `folders` | Creates the three status folders for a new event or competition. |

Writes run one at a time and every JSON write is atomic. An operation that changes several tables puts the earlier ones back
if a later write fails, and undoes a file move if saving fails. Anything it cannot undo is written to `server/recovery.log`.
Requests can send what they saw (`expect`, `expect_updated_at`), and a change based on an outdated state is refused with 409.
`updated_at` has millisecond precision and always moves forward, so two saves in the same second are still told apart.
Listings, winners and sliders are cached, cleared by every write, and refreshed after 60 seconds to catch changes made outside
the service.

The browser never writes to `data/` or `images/`. In this prototype, admin and portal actions, including Website Content drafts,
are saved in the browser. When the storage service is running and the administrator is authorised, Website Content also publishes
through `content` and uploads promotional images through `slider-upload`.

```
STORAGE_ADMIN_TOKEN=<secret> node server/storage-service.mjs 8080   # serve the site and the storage API
node tools/validate.mjs                                             # folders ↔ JSON ↔ schema check
node tools/migrate.mjs [--remove-legacy]                            # stage 1 (done): old albums → folders and tables
node tools/migrate-content.mjs [--remove-legacy]                    # stage 2: lightweight photographs, winners_json, review_history, website_content
```

`STORAGE_ADMIN_TOKEN` stands in for the real administrator session. The .NET API must check the signed-in administrator and
their role instead.
