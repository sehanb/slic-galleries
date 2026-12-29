# Verification

Run everything from the repository root. Destructive tests never touch `data/` or `images/`: the backend tests use a
temporary copy, and the regression runner makes a new scratch copy for every run in the system temp folder.

| What | Command |
|---|---|
| Build (needed before the regression) | `dotnet build SLIC.Galleries.sln` and `cd frontend; npm run build` |
| Backend automated tests (15) | `dotnet test SLIC.Galleries.sln` |
| Frontend tests | `cd frontend; npm test` |
| Data validation (read-only) | `node tools/validate.mjs` |
| API + browser regression (all suites) | `node tests/run-regression.mjs` |
| … plus every page at 7 screen sizes | `node tests/run-regression.mjs --sweep` |
| One or more suites | `node tests/run-regression.mjs e2e` · `node tests/run-regression.mjs judge upl` |
| Keep the scratch copy and screenshots | add `--keep` (the folder is printed) |

The runner starts the API itself (from the build output, Development environment, test sign-in, port 5091 — `--port` to
change) and restarts it between groups because the sign-in rate limit is deliberately strict. Stop any other copy of the
API that uses the port first. It needs Node 20+, the .NET 8 runtime and Chrome; set `CHROME` to use Edge or Chromium.

## Suites

| Folder | Suite | Covers |
|---|---|---|
| `api/` | `e2e` | sign-in, uploads, limits, approvals, folders, winners, public API, media protection |
| `browser/` | `judge` | judging rounds, judges, votes and scores, closing / reopening, winners, results publication |
| | `ws2` | event workspace: approvals, settings validation and save, submissions open / close, QR, archive / restore, permissions |
| | `wiz` | creation wizards (event, open, internal) |
| | `appr` | approval pages, full-screen review, reject with reason, bulk reopen |
| | `upl` | Admin Upload Media by branch / department, photo editor, limits and override, approve on upload |
| | `web` | Website Content sliders, picker, promotional images, publish |
| | `emp` | employee portal, QR links, uploads, My Entries, open competition (CAPTCHA, code, several children) |
| | `look` | Appearance saved in the admin → shown on the public event page |
| | `sweep` | 29 pages × 7 sizes: horizontal scroll, broken images, console errors |

`lib/cdp.mjs` is the small Chrome DevTools helper the browser suites share. Development identities come from the scratch
copy of `data/GALLERY_AUTH_DEV.json` (test-only, never deployed). After the Oracle provider exists, the same suites can run
against it once the runner's scratch copy is replaced by a test schema.
