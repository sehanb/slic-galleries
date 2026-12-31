# SLIC General Galleries

Corporate photograph galleries for SLIC General: the public website (events, galleries, branch explorer, open and internal
competitions), the Admin Portal, the Employee Upload Portal and open-competition submissions.

The application is **React (Vite)** with an **ASP.NET Core .NET 8 Web API** (migration record: [docs/migration-checklist.md](docs/migration-checklist.md)).
The former static HTML/JavaScript implementation is kept only in git history at the tag `pre-react-baseline`.

All business data is in **Oracle** (schema `SLIC_MARKETING`): tables, migration utility, cut-over, rollback and backup in
[database/README.md](database/README.md). The former JSON files are archived outside the repository.

## Stack

- Frontend: React 18, JavaScript, Vite, React Router; the existing CSS (`css/`); one shared Canvas photo editor
  (`frontend/src/components/photo-editor/`) used by every upload screen — no Web Workers, external services or libraries.
- Backend: ASP.NET Core Web API on .NET 8, C#, System.Text.Json, built-in DI, configuration and logging.
- Data: the 13 `GALLERY_*.json` tables in `data/` (Json provider). Oracle later — not connected in this phase.
- Photographs: files under `images/` (pending / approved / rejected folders per event and competition).

## Prerequisites

- .NET SDK 8 or later (the project targets `net8.0`; the .NET 8 runtime runs it)
- Node.js 20+ and npm

## Run in development

```powershell
# 1. API (JSON mode, development sign-in on) — http://localhost:5080
dotnet run --project backend/SLIC.Galleries.Api

# 2. React — http://localhost:5173 (forwards /api and /media to the API)
cd frontend; npm install; npm run dev
```

Development sign-in uses the made-up identities in `dev/GALLERY_AUTH_DEV.json` (password `Test@2026`; one-time codes are
returned by the API instead of being sent). It works only when `ASPNETCORE_ENVIRONMENT=Development`.

## Configuration

`backend/SLIC.Galleries.Api/appsettings.json`:

| Setting | Default | |
|---|---|---|
| `ConnectionStrings:OracleConnectionDev` / `OracleConnectionProd` | — | never in this file: `appsettings.secrets.local.json` (local, git-ignored) or server environment variables |
| `DataStorage:OracleSchema` | `SLIC_MARKETING` | application schema (a least-privilege runtime account switches to it) |
| `ImageStorage:RootDirectory` | `../../images` | |

## Build and test

```powershell
cd frontend; npm run build; npm test               # build goes to backend/SLIC.Galleries.Api/wwwroot
dotnet build SLIC.Galleries.sln
dotnet test SLIC.Galleries.sln                     # 19 tests: workflows, archive, judging, results, image policy
node tests/run-regression.mjs --oracle-test-schema # API + browser regression on the Oracle test schema (tests/README.md)
powershell -File tools\publish.ps1                 # production package → publish\app (docs/deployment.md)
```

## Main routes

| Route | |
|---|---|
| `/`, `/events`, `/event/{slug}`, `/gallery`, `/open-competitions`, `/internal-competitions`, `/open-competition/{slug}`, `/internal-competition/{slug}` | public website |
| `/admin/*` (dashboard, events, competitions, workspaces, approvals, create wizards, upload media, website content, settings) | Admin Portal |
| `/employee/*` (`/employee/upload?event=…`, `/employee/entry?competition=…`) | Employee Upload Portal |
| `/submit`, `/submit/open-competition/{slug}` | open competition submission (details → CAPTCHA + one-time code → upload) |
| `/api/*`, `/media/*` | Web API and photograph delivery |

Old links (`index.html#/…`, `portal.html#/…`, `submit.html#/…`, `admin.html#/…`, including printed QR codes) are redirected
to these routes.

## Documentation

[Architecture](docs/architecture.md) · [Database schema](docs/database-schema.md) · [Deployment (IIS)](docs/deployment.md) ·
[Authentication](docs/AUTHENTICATION.md) · [UAT environment](docs/uat.md) · [UAT checklist](docs/uat-checklist.md) · [Storage](docs/storage.md) · [Migration checklist](docs/migration-checklist.md)
