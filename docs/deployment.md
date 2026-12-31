# Deployment (Windows Server, IIS)

One IIS site runs the .NET 8 API, which also serves the React build from its `wwwroot`: `/api/*` and `/media/*` are the API,
every other path is the React app (`index.html` is the fallback for client-side routes). All business data is in Oracle
(`database/README.md`); photographs are files in an `images` folder outside the application. No other server software is
needed (no Redis, image service or cache plug-in).

## Build the package

```powershell
powershell -ExecutionPolicy Bypass -File tools\publish.ps1      # → publish\app
```

The script runs `npm ci` + the React build, `dotnet publish -c Release` without debug symbols, and **refuses** a package that
contains local / secret settings, `GALLERY_*.json` files (business data or development identities), `launchSettings.json`,
`.pdb` files, `node_modules`, `images`, `data`, `dev` or `tests` folders, or a password in `appsettings.json`. Verified on
2026-12-29: 109 files, 19.1 MB.

## Server folders

```
D:\Sites\slic-galleries\app\      ← publish\app (replaced on every deployment)
D:\Sites\slic-galleries\images\   ← photographs and site images (never replaced by a deployment; backed up with Oracle)
```

## Configuration on the server (never in the package)

Set as **environment variables of the application pool** (IIS Configuration Editor → `system.applicationHost/applicationPools`
→ environmentVariables) or protected configuration — never in files inside `app\`:

| Variable | Value |
|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` (UAT: `Uat`) |
| `ApplicationSettings__Mode` | `Production` (UAT: `Development`) — must match the environment (checked at start-up) |
| `ConnectionStrings__OracleConnectionProd` | the runtime account's connection string (production) |
| `DataStorage__OracleSchema` | `SLIC_MARKETING` (a separate runtime account switches its session to it) |
| `ImageStorage__RootDirectory` | `D:\Sites\slic-galleries\images` |
| `EmployeeAuthentication__*` | AD / Employee Details API settings and key (docs/AUTHENTICATION.md) |
| `Auth__DevelopmentSignIn` | `false` (refused outside Development / UAT anyway) |

Optional: `DataStorage__OracleMaxPoolSize` (default 20 — agree with the DBA), `Logging__LogLevel__Default` (`Warning` in production).

## IIS checklist

1. Install the **ASP.NET Core 8 Hosting Bundle** and keep it patched. .NET 8 support ends on 2026-11-10 (before this
   phase): plan the move to a supported .NET version — see `database/reports/production-readiness.md`.
2. Site physical path `app\`; application pool *No Managed Code*, **one worker process** (no web garden: caches, locks and
   one-time codes are per process).
3. Application pool identity (a dedicated virtual account): **Read & execute** on `app\`, **Modify** on `images\` only; no access
   to other folders. Network access to the Oracle listener.
4. **HTTPS** binding with the corporate certificate; HTTP redirected to HTTPS. The API sends HSTS outside Development.
5. Request limits: the published `web.config` sets `maxAllowedContentLength` = 12 MB (≤ 10 photographs of ≤ 800 KB per request),
   removes the `Server` / `X-Powered-By` headers and disables directory browsing. The API's own per-endpoint limits are lower.
6. Logging: `stdoutLogEnabled="false"` (no unbounded log files). The API logs to the **Windows Event Log** (size-limited by
   Windows); set `Logging__LogLevel__Default=Warning`. Every response carries `X-Request-Id`; a 500 answer shows the same id so a
   reported error can be found in the log. The admin audit trail stays in Oracle.
7. Health check: `GET /api/health` → `200 {"status":"ok","database":"ok"}`, `503` when Oracle is unreachable (no details).
8. Disk: `images\` grows by ≤ 0.8 MB per photograph (+ a small thumbnail); monitor free space. Staged uploads are removed
   automatically; `files` (below) reports anything left over.

Old static links keep working: `portal.html`, `admin.html`, `submit.html` and `index.html#/…` are answered by the React app,
which redirects their `#/…` routes (printed QR codes included).

## Backup and recovery

Oracle backups (RMAN / Data Pump of `SLIC_MARKETING`, by the DBA) do **not** contain photographs. Back up `images\` at the same
time and label both with the same recovery point; restore both to that point. Keep the application-pool configuration in the
secrets store. A restore must be rehearsed on a non-production server before go-live (not yet done — readiness report).
Backups contain personal data: restricted access, approved retention.

## After deploying — checks

1. `GET /api/health` → `{"status":"ok","database":"ok"}`.
2. The Event Log shows "Oracle (OracleConnectionProd): database …, service <identity>" and no "Database connection refused".
3. Open `/`, `/admin`, `/employee`, `/submit` and one old QR link (e.g. `/portal.html#/upload?event=<id>`).
4. From an admin workstation: `dotnet run --project database/migration -- files --images <server images folder>` (report only).
