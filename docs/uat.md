# Business UAT environment (JSON mode)

> There is one settings file, `appsettings.json`. UAT differences are set as environment variables on the UAT server
> (`ASPNETCORE_ENVIRONMENT=Uat`, `DataStorage__JsonDirectory`, `ImageStorage__RootDirectory`, `Auth__DevelopmentSignIn`).

The UAT build is the normal application run in a separate **`Uat`** environment with its **own copy** of the data and
photographs. Nothing is sent by e-mail or SMS, Oracle is not used, and the test sign-in identities work only there.

| Setting | UAT value | Where |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Uat` | IIS application pool / `web.config` environment variable |
| `DataStorage:Provider` | `Json` (Oracle is not implemented and is never contacted) | `appsettings.json` |
| `DataStorage:JsonDirectory` | the UAT copy, e.g. `D:\SLIC-Galleries-UAT\data` | `DataStorage__JsonDirectory` environment variable |
| `ImageStorage:RootDirectory` | the UAT copy, e.g. `D:\SLIC-Galleries-UAT\images` | `ImageStorage__RootDirectory` environment variable |
| `Auth:DevelopmentSignIn` | `true` — test identities from the UAT copy of `GALLERY_AUTH_DEV.json`, one-time codes shown on screen | `Auth__DevelopmentSignIn` environment variable |
| E-mail / SMS | not connected — no message is ever sent; the screens say "Development code — no real SMS is sent" | — |

## Safeguards built in

- Test sign-in works only in the `Development` and `Uat` environments. If `Auth:DevelopmentSignIn` is `true` in any other
  environment (for example `Production`), **the API refuses to start**.
- At start-up in `Uat` the API logs where its data and images are and whether test sign-in is on.
- The UAT data and images are a copy: the original `data/` and `images/` folders are never pointed at by UAT.

## Preparing a UAT copy

```powershell
# once per UAT round (fresh copy of the current business data and photographs)
robocopy data   D:\SLIC-Galleries-UAT\data   /E
robocopy images D:\SLIC-Galleries-UAT\images /E

cd frontend; npm ci; npm run build; cd ..
dotnet publish backend/SLIC.Galleries.Api -c Release -o D:\SLIC-Galleries-UAT\app

# local trial run (no IIS)
$env:ASPNETCORE_ENVIRONMENT = 'Uat'; dotnet D:\SLIC-Galleries-UAT\app\SLIC.Galleries.Api.dll --urls http://localhost:5100
```

Check `GET /api/health` → `{"status":"ok","provider":"Json"}` and `node tools/validate.mjs` against the UAT copy (it is
read-only). To reset UAT, stop the site and copy the folders again.

## Required network restrictions (UAT server)

Because anyone who reaches a UAT site can sign in with the test identities:

1. **Internal network only** — no public DNS name, no internet-facing binding; block the site at the perimeter firewall.
2. Restrict IIS to the UAT testers' networks (IIS *IP Address and Domain Restrictions*, deny all others) or require the
   corporate VPN.
3. HTTPS with an internal certificate; separate application pool and service identity with **Modify** only on the UAT
   `data` and `images` folders.
4. Do not copy UAT data, images or `GALLERY_AUTH_DEV.json` to production. Production uses `ASPNETCORE_ENVIRONMENT=Production`
   with `Auth:DevelopmentSignIn=false` (the default).

No server deployment is made by the migration work; deploying UAT needs authorisation.
