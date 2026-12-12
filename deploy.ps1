# WANDOS Tasks deploy helper for Windows (Docker Desktop).
#   .\deploy.ps1            build and start (first run creates .env)
#   .\deploy.ps1 update     rebuild and restart after code changes (takes a backup first)
#   .\deploy.ps1 backup     write a backup zip into .\data\backups
#   .\deploy.ps1 admin      create or reset an admin account
#   .\deploy.ps1 logs       follow the app logs
#   .\deploy.ps1 stop       stop everything
param([string]$Command = "up")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Initialize-Env {
  if ((Test-Path .env) -and (Select-String -Path .env -Pattern "VIKUNJA_" -Quiet) -and -not (Select-String -Path .env -Pattern "APP_PORT" -Quiet)) {
    Move-Item .env .env.vikunja-old
    Write-Host "Moved an old Vikunja .env aside to .env.vikunja-old"
  }
  if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
    Write-Host "Created .env from .env.example (edit it any time, then run .\deploy.ps1 again)."
  }
  New-Item -ItemType Directory -Force data | Out-Null
}

switch ($Command) {
  "up" {
    Initialize-Env
    docker compose up -d --build
    $port = (Select-String -Path .env -Pattern '^APP_PORT=(.*)$').Matches.Groups[1].Value
    if (-not $port) { $port = "8000" }
    Write-Host ""
    Write-Host "WANDOS Tasks is starting on http://localhost:$port"
    Write-Host "No admin yet? The first account you sign up becomes admin."
  }
  "update" {
    try { docker compose exec app python -m app.cli backup } catch {}
    docker compose up -d --build
  }
  "backup" { docker compose exec app python -m app.cli backup }
  "admin" {
    $email = Read-Host "Admin email"
    $username = Read-Host "Username"
    docker compose exec app python -m app.cli create-admin --email $email --username $username
  }
  "logs" { docker compose logs -f app }
  "stop" { docker compose down }
  default { Write-Host "Usage: .\deploy.ps1 [up|update|backup|admin|logs|stop]" }
}
