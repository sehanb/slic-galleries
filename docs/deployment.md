# Deployment (Windows Server, IIS)

The React build is served by the .NET 8 API from its `wwwroot`, so one IIS site hosts both: `/api/*` and `/media/*` are the
API, every other path is the React app (with `index.html` as the fallback for client-side routes).

## Build

```powershell
cd frontend;  npm ci;  npm run build          # → backend/SLIC.Galleries.Api/wwwroot
cd ..;  dotnet publish backend/SLIC.Galleries.Api -c Release -o publish
```

## Server folders — keep data and photographs outside the application folder

```
D:\Sites\slic-galleries\app\      ← the contents of publish\ (replaced on every deployment)
D:\Sites\slic-galleries\data\     ← GALLERY_*.json (never replaced by a deployment)
D:\Sites\slic-galleries\images\   ← photographs and site images (never replaced by a deployment)
```

Set the locations in `app\appsettings.Production.json` (or environment variables `DataStorage__JsonDirectory`,
`ImageStorage__RootDirectory`):

```json
{
  "DataStorage": { "Provider": "Json", "JsonDirectory": "D:\\Sites\\slic-galleries\\data" },
  "ImageStorage": { "RootDirectory": "D:\\Sites\\slic-galleries\\images" },
  "Auth": { "DevelopmentSignIn": false }
}
```

Do **not** copy `GALLERY_AUTH_DEV.json` to the server. Development sign-in is ignored outside the Development environment anyway.

## IIS

1. Install the **ASP.NET Core 8 Hosting Bundle**.
2. Create the site with its physical path at `app\`; application pool: *No Managed Code*, one worker process (the JSON
   provider is single-instance).
3. Give the application pool identity **Modify** on `data\` and `images\`, **Read** on `app\`.
4. HTTPS binding (the session cookies are marked Secure when the request is HTTPS).
5. Request size: uploads are limited by the API (`RequestSizeLimit`); if IIS rejects large uploads first, raise
   `requestFiltering/requestLimits/maxAllowedContentLength` in `app\web.config` (e.g. 419430400 for 400 MB).

`dotnet publish` writes the `web.config` that runs the API through the ASP.NET Core Module. No URL-rewrite rules are needed:
the API itself returns `index.html` for React routes and keeps `/api` and `/media` out of that fallback. The `data` and `images`
folders are not static folders — photographs are only delivered through `/media`, which checks visibility.

Old static links keep working after deployment: `portal.html`, `admin.html` and `submit.html` are answered with the React
app, which redirects their `#/…` routes (event / competition QR codes already printed included); `index.html#/…` links are
handled the same way. There is no separate static site and no IIS `web.config` of the old prototype to copy.

## Not connected in this phase

The SLIC employee authentication service, e-mail and SMS delivery and Oracle are **not connected**. With
`Auth:DevelopmentSignIn = false` (Production), password and one-time-code sign-in return 503 until those services are
integrated; nothing is simulated in production. The development one-time code panel ("Development code — no real SMS is
sent") appears only when the API runs in the Development environment.

## After deploying — checks

1. `GET /api/health` → `{"status":"ok","provider":"Json"}`.
2. `node tools/validate.mjs` (run against the server's `data\` and `images\` copy, read-only) → "Validation passed".
3. Open `/`, `/admin`, `/employee`, `/submit` and one old QR link (e.g. `/portal.html#/upload?event=<id>`).

## Configuration summary

| Setting | Purpose |
|---|---|
| `DataStorage:Provider` | `Json` (Oracle later) |
| `DataStorage:JsonDirectory` | folder with the `GALLERY_*.json` tables |
| `ImageStorage:RootDirectory` | the `images` folder |
| `ImageStorage:MaxUploadBytes`, `MaxImageSide` | upload limits |
| `Auth:*` | session lengths, one-time code length / lifetime / attempts |
| `ConnectionStrings:OracleDb` | future Oracle connection — set on the server (environment variable or protected configuration), never in source |

## Future Oracle connection

When the Oracle provider exists (see `docs/architecture.md`): create the tables from `docs/database-schema.md` with the DBA, load
the JSON rows, set `ConnectionStrings__OracleDb` on the server, and switch `DataStorage:Provider` to `Oracle`.
