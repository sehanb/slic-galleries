# SLIC General Galleries — production deployment package (Windows PowerShell 5.1+). Run from the repository root:
#   powershell -ExecutionPolicy Bypass -File tools\publish.ps1
# Output: publish\app (copy to the IIS site folder). The package contains only the runtime: the API, the built React site
# and appsettings.json WITHOUT secrets. It never contains photographs, business data, development identities, local settings,
# test data or node_modules. Connection strings and API keys are configured on the
# server (application-pool environment variables) — see docs/deployment.md.
param([switch]$SkipInstall)   # -SkipInstall: use the existing node_modules (local checks); the build server uses npm ci
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
$root = $root.Substring(0, 1).ToUpper() + $root.Substring(1)   # Vite on Windows needs a consistent drive-letter case
$out = Join-Path $root 'publish\app'
if (Test-Path $out) { Remove-Item -Recurse -Force $out }

Push-Location (Join-Path $root 'frontend')
try { if (-not $SkipInstall) { npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' } }; npm run build; if ($LASTEXITCODE) { throw 'frontend build failed' } } finally { Pop-Location }

dotnet publish (Join-Path $root 'backend\SLIC.Galleries.Api\SLIC.Galleries.Api.csproj') -c Release -o $out /p:DebugType=None /p:DebugSymbols=false
if ($LASTEXITCODE) { throw 'dotnet publish failed' }
Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $out 'appsettings.Development.json')

# refuse a package that contains anything that must not be deployed
$forbidden = Get-ChildItem -Recurse -File $out | Where-Object {
  $_.Name -like 'appsettings.*.local.json' -or $_.Name -like 'GALLERY_*.json' -or $_.Name -eq 'launchSettings.json' -or
  $_.Extension -eq '.pdb' -or $_.FullName -match '\\node_modules\\' -or $_.FullName -match '\\(images|data|dev|tests)\\'
}
if ($forbidden) { $forbidden | ForEach-Object { Write-Host "NOT ALLOWED: $($_.FullName)" }; throw 'The package contains files that must not be deployed.' }
$cfg = Get-Content (Join-Path $out 'appsettings.json') -Raw
if ($cfg -match 'Password=[^;"]+' -or $cfg -match '"DevelopmentCommonPassword"\s*:\s*"[^"]+"') { throw 'appsettings.json contains a password — remove it (configure it on the server).' }

$files = Get-ChildItem -Recurse -File $out
"Package: $out  ($($files.Count) files, {0:N1} MB)" -f (($files | Measure-Object Length -Sum).Sum / 1MB)
