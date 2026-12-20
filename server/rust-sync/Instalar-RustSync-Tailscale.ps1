param(
  [string]$SourceDir = $PSScriptRoot,
  [string]$InstallDir = 'C:\OmnicanalRustSync',
  [int]$Port = 4580,
  [string]$Token = '',
  [string]$TaskName = 'Omnicanal Rust Sync Server',
  [switch]$NoToken
)

$ErrorActionPreference = 'Stop'
if ($NoToken) { $Token = '' }

$currentPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $currentPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Solicitando permisos de Administrador para instalar el servidor Rust en el puerto $Port..." -ForegroundColor Yellow
  $elevatedArgs = @(
    '-NoExit',
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', "`"$PSCommandPath`"",
    '-SourceDir', "`"$SourceDir`"",
    '-InstallDir', "`"$InstallDir`"",
    '-Port', "$Port"
  )
  if ($Token) { $elevatedArgs += @('-Token', "`"$Token`"") }
  if ($NoToken) { $elevatedArgs += '-NoToken' }
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $elevatedArgs
  exit 0
}

function Write-Step([string]$msg) {
  Write-Host "`n==> $msg" -ForegroundColor Cyan
}

$exeSource = Join-Path $SourceDir 'omnicanal-sync-server.exe'
if (-not (Test-Path -LiteralPath $exeSource)) {
  throw "No se encontró $exeSource. Ejecuta primero 'npm run build:rust' en el repositorio."
}

Write-Step "Preparando directorio en $InstallDir"
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'sync_data') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_public\app-updates') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_public\botas') -Force | Out-Null

Write-Step 'Deteniendo servicios previos en el puerto 4580 (PocketBase / Node legacy)'
foreach ($oldTask in @('Omnicanal PocketBase Server', 'Omnicanal Tailscale Server', 'Omnicanal Updates Sync', $TaskName)) {
  $t = Get-ScheduledTask -TaskName $oldTask -ErrorAction SilentlyContinue
  if ($t) {
    Stop-ScheduledTask -TaskName $oldTask -ErrorAction SilentlyContinue
    if ($oldTask -ne $TaskName) {
      Disable-ScheduledTask -TaskName $oldTask -ErrorAction SilentlyContinue | Out-Null
      Write-Host "  [Deshabilitada] Tarea previa: $oldTask" -ForegroundColor DarkYellow
    }
  }
}

$existingConns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
foreach ($conn in $existingConns) {
  if ($conn.OwningProcess -gt 4) {
    & taskkill.exe /F /PID $conn.OwningProcess 2>$null | Out-Null
    Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
  }
}
Start-Sleep -Seconds 2

$exeDest = Join-Path $InstallDir 'omnicanal-sync-server.exe'
if ((Resolve-Path $SourceDir).Path -ne (Resolve-Path $InstallDir).Path) {
  Copy-Item -LiteralPath $exeSource -Destination $exeDest -Force
}

# Preservar archivos estáticos (/app-updates y /botas) desde PocketBase si existen
$pbDir = 'C:\OmnicanalPocketBase'
if (Test-Path -LiteralPath (Join-Path $pbDir 'pb_public\app-updates')) {
  Write-Step 'Copiando feed /app-updates desde C:\OmnicanalPocketBase\pb_public'
  Copy-Item -Path (Join-Path $pbDir 'pb_public\app-updates\*') -Destination (Join-Path $InstallDir 'pb_public\app-updates') -Recurse -Force -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath (Join-Path $pbDir 'pb_public\botas')) {
  Write-Step 'Copiando imágenes /botas desde C:\OmnicanalPocketBase\pb_public'
  Copy-Item -Path (Join-Path $pbDir 'pb_public\botas\*') -Destination (Join-Path $InstallDir 'pb_public\botas') -Recurse -Force -ErrorAction SilentlyContinue
}

# Migración automática desde PocketBase data.db si aún no existe catalog.db
$pbDataDb = Join-Path $pbDir 'pb_data\data.db'
$rustCatalogDb = Join-Path $InstallDir 'sync_data\catalog.db'
if ((Test-Path -LiteralPath $pbDataDb) -and -not (Test-Path -LiteralPath $rustCatalogDb)) {
  Write-Step "Migrando historial PocketBase -> Rust Sharded SQLite desde $pbDataDb"
  & $exeDest --data-dir (Join-Path $InstallDir 'sync_data') --import-pb-data $pbDataDb --import-only
  if ($LASTEXITCODE -ne 0) {
    throw "Falló la migración inicial desde $pbDataDb"
  }
}

Write-Step 'Creando script lanzador y tarea programada SYSTEM'
$runnerCmd = Join-Path $InstallDir 'run-sync-server.cmd'
$cmdLines = @(
  '@echo off',
  "cd /d `"$InstallDir`"",
  "set OMNICANAL_SYNC_TOKEN=$Token",
  "`"$exeDest`" --bind 0.0.0.0:$Port --data-dir `"$InstallDir\sync_data`" --public-dir `"$InstallDir\pb_public`""
)
Set-Content -LiteralPath $runnerCmd -Value ($cmdLines -join "`r`n") -Encoding ASCII

$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$runnerCmd`"" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

if (-not (Get-NetFirewallRule -DisplayName 'Omnicanal Rust Sync 4580' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'Omnicanal Rust Sync 4580' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
}

Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 2

$headers = @{}
if ($Token) { $headers['x-bridge-token'] = $Token }
$ping = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/sync/ping" -Headers $headers -TimeoutSec 5
Write-Host "`nServidor Rust activo:" -ForegroundColor Green
$ping | ConvertTo-Json -Depth 4
