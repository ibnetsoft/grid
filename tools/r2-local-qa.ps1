param([string]$SupabaseCli = "supabase")
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$config = Get-Content supabase/config.toml -Raw
if ($config -notmatch '(?m)^project_id = "air-grid-p01-r1-local"$' -or $config -notmatch '(?m)^port = 55431$') { throw "Wrong local project configuration" }
docker version --format '{{.Server.Version}}'
if ($LASTEXITCODE -ne 0) { throw "Docker server unavailable" }
# Require the operator to start the dedicated CLI project. Never link, push, reset or stop a shared stack.
$localStatus = & $SupabaseCli status -o env 2>$null
if ($LASTEXITCODE -ne 0) { throw "Start the dedicated local Supabase project first" }
$vars = @{}
foreach ($line in $localStatus) { if ($line -match '^([A-Z_]+)="?([^"]*)"?$') { $vars[$Matches[1]] = $Matches[2] } }
if ($vars.API_URL -ne 'http://127.0.0.1:55431') { throw "Unexpected local API URL" }
$key = $vars.PUBLISHABLE_KEY
if (-not $key) { $key = $vars.ANON_KEY }
if (-not $key) { throw "Local publishable/anon key unavailable" }
$env:AIR_GRID_LOCAL_SUPABASE_URL = $vars.API_URL
$env:AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY = $key
$env:AIR_GRID_MODE = 'MOCK'
$env:AIR_GRID_R2_QA_BUILD = '1'
$env:NEXT_TELEMETRY_DISABLED = '1'
try {
  & $SupabaseCli migration list --local
  if ($LASTEXITCODE -ne 0) { throw "Local migration verification failed" }
  & $SupabaseCli db lint --local --fail-on error
  if ($LASTEXITCODE -ne 0) { throw "Local DB lint failed" }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "Build failed" }
  node tests/supabase-local-e2e.mjs
  if ($LASTEXITCODE -ne 0) { throw "Direct Auth/RLS E2E failed" }
  node tests/r2-supabase-app.cjs
  if ($LASTEXITCODE -ne 0) { throw "BFF/restart E2E failed" }
} finally {
  Remove-Item Env:AIR_GRID_LOCAL_SUPABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY -ErrorAction SilentlyContinue
}

