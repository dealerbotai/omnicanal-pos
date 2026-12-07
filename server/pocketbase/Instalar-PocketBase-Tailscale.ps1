param(
  [string]$SourceDir = $PSScriptRoot,
  [string]$InstallDir = 'C:\OmnicanalPocketBase',
  [int]$Port = 4580,
  [string]$Token = '',
  [string]$TaskName = 'Omnicanal PocketBase Server',
  [switch]$NoFunnel,
  [switch]$NoToken
)

$ErrorActionPreference = 'Stop'
if ($NoToken) { $Token = '' }

# Auto-elevar a Administrador si se abrió con doble clic normal
# (necesario para cerrar el proceso viejo de Node que corría con RunLevel Highest y borrar sus tareas)
$currentPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $currentPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Solicitando permisos de Administrador para liberar el puerto $Port y limpiar el servidor anterior..." -ForegroundColor Yellow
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
  if ($NoFunnel) { $elevatedArgs += '-NoFunnel' }
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $elevatedArgs
  exit 0
}

function Write-Step([string]$msg) {
  Write-Host "`n==> $msg" -ForegroundColor Cyan
}

Write-Step "Preparando directorio de PocketBase en $InstallDir"
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_migrations') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_hooks') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_public\app-updates') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_public\botas') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir 'pb_data') -Force | Out-Null

# 1. Detener y eliminar tareas antiguas (servidor Node anterior con RunLevel Highest y sync cada 15 min)
Write-Step "Eliminando tareas programadas del servidor anterior (si existen)"
foreach ($oldTask in @('Omnicanal Updates Sync', 'Omnicanal Tailscale Server', $TaskName)) {
  $t = Get-ScheduledTask -TaskName $oldTask -ErrorAction SilentlyContinue
  if ($t) {
    Stop-ScheduledTask -TaskName $oldTask -ErrorAction SilentlyContinue
    if ($oldTask -ne $TaskName) {
      Unregister-ScheduledTask -TaskName $oldTask -Confirm:$false -ErrorAction SilentlyContinue
      Write-Host "  [Eliminada] Tarea antigua: $oldTask" -ForegroundColor DarkYellow
    }
  }
}

# 2. Cerrar procesos previos de omnicanal-server.js o pocketbase.exe que ocupen el puerto
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'omnicanal-server\.js' } |
  ForEach-Object {
    Write-Host "  [Cerrando] omnicanal-server.js antiguo (PID $($_.ProcessId))" -ForegroundColor Yellow
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }

$existingConns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
foreach ($conn in $existingConns) {
  if ($conn.OwningProcess -gt 4) {
    Write-Step "Liberando puerto $Port (PID $($conn.OwningProcess))"
    & taskkill.exe /F /PID $conn.OwningProcess 2>$null | Out-Null
    Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
  }
}
Start-Sleep -Seconds 2

$stillBusy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($stillBusy) {
  throw "El puerto $Port sigue ocupado por PID $($stillBusy.OwningProcess). Ejecuta como Administrador."
}

# 3. Copiar ejecutable, migraciones y hooks (si se corre desde otra carpeta)
if ((Resolve-Path $SourceDir).Path -ne (Resolve-Path $InstallDir).Path) {
  Copy-Item -Path (Join-Path $SourceDir 'pocketbase.exe') -Destination (Join-Path $InstallDir 'pocketbase.exe') -Force
  Copy-Item -Path (Join-Path $SourceDir 'pb_migrations\*') -Destination (Join-Path $InstallDir 'pb_migrations') -Recurse -Force
  Copy-Item -Path (Join-Path $SourceDir 'pb_hooks\*') -Destination (Join-Path $InstallDir 'pb_hooks') -Recurse -Force
}

# 4. Preservar imágenes de botas y paquetes de actualización previos si existen
$candidateRoots = @('C:\OmnicanalServer', (Split-Path -Parent $SourceDir)) |
  Where-Object { $_ -and (Test-Path -LiteralPath $_) } |
  Select-Object -Unique
$appUpdateSources = @()
$botasSources = @()
foreach ($root in $candidateRoots) {
  $appUpdateSources += Get-ChildItem -LiteralPath $root -Directory -Recurse -Depth 3 -Filter 'app-updates' -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty FullName
  $botasSources += Get-ChildItem -LiteralPath $root -Directory -Recurse -Depth 3 -Filter 'botas' -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty FullName
}

foreach ($src in ($appUpdateSources | Select-Object -Unique)) {
  if ($src -like "$InstallDir*") { continue }
  Write-Host "  Copiando updates desde $src"
  Copy-Item -Path (Join-Path $src '*') -Destination (Join-Path $InstallDir 'pb_public\app-updates') -Recurse -Force -ErrorAction SilentlyContinue
}
foreach ($src in ($botasSources | Select-Object -Unique)) {
  if ($src -like "$InstallDir*") { continue }
  Write-Host "  Copiando imagenes desde $src"
  Copy-Item -Path (Join-Path $src '*') -Destination (Join-Path $InstallDir 'pb_public\botas') -Recurse -Force -ErrorAction SilentlyContinue
}

if (Test-Path (Join-Path $InstallDir 'pb_public\app-updates\latest.yml')) {
  Write-Host '  Feed de actualizaciones copiado a pb_public\app-updates.' -ForegroundColor Green
} else {
  Write-Host '  Aviso: no se encontro latest.yml; el feed /app-updates/latest.yml dara 404 hasta publicar updates.' -ForegroundColor Yellow
}

# 5. Generar lanzador silencioso para inicio automático con Windows
$runnerCmd = Join-Path $InstallDir 'run-pocketbase.cmd'
@"
@echo off
cd /d "$InstallDir"
set "OMNICANAL_SYNC_TOKEN=$Token"
"$InstallDir\pocketbase.exe" serve --http=0.0.0.0:$Port --dir="$InstallDir\pb_data" --migrationsDir="$InstallDir\pb_migrations" --hooksDir="$InstallDir\pb_hooks" --publicDir="$InstallDir\pb_public" >> "$InstallDir\pocketbase.log" 2>&1
"@ | Set-Content -Path $runnerCmd -Encoding ASCII

if ([string]::IsNullOrWhiteSpace($Token)) {
  Write-Host ''
  Write-Host 'ADVERTENCIA: PocketBase quedara SIN TOKEN.' -ForegroundColor Red
  Write-Host 'Con Funnel activo, cualquiera que conozca la URL publica podra leer/ESCRIBIR datos,' -ForegroundColor Red
  Write-Host 'listar licencias y ejecutar reset-license. Usalo solo en una red privada de confianza.' -ForegroundColor Red
  Write-Host 'Si necesitas conexion sin escribir token pero con proteccion, configura un token fijo' -ForegroundColor Yellow
  Write-Host 'y precargalo una sola vez en cada terminal.' -ForegroundColor Yellow
}

# 6. Regla de Firewall Windows
try {
  New-NetFirewallRule -DisplayName "Omnicanal PocketBase ($Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -ErrorAction SilentlyContinue | Out-Null
} catch {}

# 7. Registrar Tarea Programada al inicio del sistema con privilegios altos
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$runnerCmd`"" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew
$existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existingTask -and $existingTask.State -eq 'Running') {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
}
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Host "Tarea automática '$TaskName' registrada al arranque de Windows (usuario SYSTEM, sin login)." -ForegroundColor Green

# 8. Iniciar PocketBase mediante la tarea programada (queda Running y escribe pocketbase.log)
Write-Step "Iniciando PocketBase en 0.0.0.0:$Port mediante la tarea $TaskName"
$env:OMNICANAL_SYNC_TOKEN = $Token
try {
  Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
  Start-Sleep -Seconds 2
  $startedTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($startedTask -and $startedTask.State -eq 'Running') {
    Write-Host "Tarea '$TaskName' en ejecucion (PocketBase bajo SYSTEM)." -ForegroundColor Green
  } else {
    Write-Host "La tarea no quedo Running; iniciando proceso directo como respaldo..." -ForegroundColor Yellow
    Start-Process -FilePath (Join-Path $InstallDir 'pocketbase.exe') -ArgumentList @(
      'serve',
      "--http=0.0.0.0:$Port",
      "--dir=$InstallDir\pb_data",
      "--migrationsDir=$InstallDir\pb_migrations",
      "--hooksDir=$InstallDir\pb_hooks",
      "--publicDir=$InstallDir\pb_public"
    ) -WorkingDirectory $InstallDir -WindowStyle Hidden
  }
} catch {
  Write-Host "No se pudo iniciar la tarea ($($_.Exception.Message)); iniciando proceso directo..." -ForegroundColor Yellow
  Start-Process -FilePath (Join-Path $InstallDir 'pocketbase.exe') -ArgumentList @(
    'serve',
    "--http=0.0.0.0:$Port",
    "--dir=$InstallDir\pb_data",
    "--migrationsDir=$InstallDir\pb_migrations",
    "--hooksDir=$InstallDir\pb_hooks",
    "--publicDir=$InstallDir\pb_public"
  ) -WorkingDirectory $InstallDir -WindowStyle Hidden
}

# 9. Detectar Tailscale CLI, IP privada y activar Tailscale Funnel (acceso sin instalar Tailscale en terminales)
$tsIp = ''
$funnelUrl = ''
$tsCmd = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $tsCmd -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) {
  $tsCmd = Get-Item 'C:\Program Files\Tailscale\tailscale.exe'
}
$tsExe = if ($tsCmd) { if ($tsCmd.PSObject.Properties['Source']) { $tsCmd.Source } else { $tsCmd.FullName } } else { '' }

if ($tsExe) {
  try {
    $tsOut = & $tsExe ip -4 2>$null
    if ($tsOut) { $tsIp = ($tsOut | Select-Object -First 1).Trim() }
  } catch {}

  if (-not $NoFunnel) {
    Write-Step "Activando Tailscale Funnel hacia 127.0.0.1:$Port"
    try {
      & $tsExe funnel --bg --yes $Port 2>&1 | Out-Null
      $statusRaw = & $tsExe status --json 2>$null | Out-String
      if ($statusRaw) {
        $statusObj = $statusRaw | ConvertFrom-Json
        $dnsName = [string]$statusObj.Self.DNSName
        $dnsName = $dnsName.Trim().TrimEnd('.')
        if ($dnsName) {
          $funnelUrl = "https://$dnsName"
          Set-Content -LiteralPath (Join-Path $InstallDir 'FUNNEL-URL.txt') -Value $funnelUrl -Encoding UTF8
        }
      }
    } catch {
      Write-Host "Aviso: No se pudo activar Tailscale Funnel automáticamente ($($_.Exception.Message))." -ForegroundColor Yellow
    }
  }
}

$lanIp = ''
try {
  $lanIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.|100\.)' } |
    Select-Object -First 1 -ExpandProperty IPAddress
} catch {}

# 10. Validar estrictamente que quien responde en el puerto es PocketBase (mode == 'pocketbase')
$pingUrl = "http://127.0.0.1:$Port/api/sync/ping"
$headers = @{}
if ($Token) { $headers['x-bridge-token'] = $Token }

$ready = $false
for ($i = 1; $i -le 20; $i++) {
  try {
    $res = Invoke-RestMethod -Uri $pingUrl -Headers $headers -TimeoutSec 2
    if ($res.ok -and $res.mode -eq 'pocketbase') {
      $ready = $true
      Write-Host "`n============================================================" -ForegroundColor Green
      Write-Host " POCKETBASE ACTIVO Y SINCRONIZADO ($($res.engine))" -ForegroundColor Green
      Write-Host "============================================================" -ForegroundColor Green
      if ($funnelUrl) {
        Write-Host " URL Internet (SIN instalar Tailscale)    : $funnelUrl" -ForegroundColor Green
      }
      if ($tsIp) {
        Write-Host " URL Red Privada Tailscale                : http://${tsIp}:$Port" -ForegroundColor Cyan
        Write-Host " Panel Admin Web de PocketBase            : http://${tsIp}:$Port/_/" -ForegroundColor DarkCyan
      } else {
        Write-Host " URL Local                                : http://127.0.0.1:$Port" -ForegroundColor Cyan
        Write-Host " Panel Admin Web de PocketBase            : http://127.0.0.1:$Port/_/" -ForegroundColor DarkCyan
      }
      if ($lanIp) {
        Write-Host " URL Misma Red Wi-Fi / LAN                : http://${lanIp}:$Port" -ForegroundColor Yellow
      }
      Write-Host " Registros almacenados                    : $($res.docsCount)"
      Write-Host " Empresas registradas                     : $($res.licensesCount)"
      break
    } elseif ($res.mode -eq 'own_server') {
      Write-Host "Detectado omnicanal-server.js antiguo aún en puerto $Port; reintentando cierre..." -ForegroundColor Yellow
    }
  } catch {}
  Start-Sleep -Milliseconds 700
}

if (-not $ready) {
  throw "PocketBase no respondió en $pingUrl (revisa $InstallDir\pocketbase.log)."
}
