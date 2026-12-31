# Verification

Run everything from the repository root. Tests never use business data:

- **Service tests** (`dotnet test`) run on temporary copies of the anonymised dataset `tests/fixtures/data` (no real employees,
  EPF numbers, contact details or secrets) through a file-based test double — no database.
- **API + browser regression** (`tests/run-regression.mjs`) runs the real API on **Oracle**: it empties the schema of
  `OracleConnectionDev` and loads `tests/fixtures/data` with the migration utility, so it needs `--oracle-test-schema` to confirm
  that schema may be overwritten (a production database is refused by the API's identity check). `--restore <archive>`
  re-imports that data afterwards. Photographs: a new scratch copy of `images/` per run.

| What | Command |
|---|---|
| Build (needed before the regression) | `dotnet build SLIC.Galleries.sln` and `cd frontend; npm run build` |
| Backend automated tests (19) | `dotnet test SLIC.Galleries.sln` |
| Frontend tests | `cd frontend; npm test` |
| Oracle data vs. archive (read-only) | `dotnet run --project database/migration -- validate --data <archive>` |
| API + browser regression (all suites) | `node tests/run-regression.mjs --oracle-test-schema [--restore <archive>]` |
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

`lib/cdp.mjs` is the small Chrome DevTools helper the browser suites share; its `read(table)` returns the current rows of a
table through the migration utility's read-only `export`. Development identities: `tests/fixtures/data/GALLERY_AUTH_DEV.json`.
