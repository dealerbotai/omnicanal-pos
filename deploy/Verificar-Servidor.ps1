param(
  [string]$InstallDir = 'C:\OmnicanalPocketBase',
  [int]$Port = 4580,
  [string]$TailscaleIP = '100.87.226.30',
  [string]$TaskName = 'Omnicanal PocketBase Server',
  [string]$FunnelUrl = '',
  [string]$Token = '',
  [switch]$Repair
)

$ErrorActionPreference = 'Continue'

$script:failures = 0
$script:warnings = 0
$script:results = @()

function Add-Result {
  param(
    [ValidateSet('OK', 'FALLA', 'AVISO')]
    [string]$Status,
    [string]$Check,
    [string]$Detail = ''
  )
  if ($Status -eq 'FALLA') { $script:failures++ }
  if ($Status -eq 'AVISO') { $script:warnings++ }
  $color = switch ($Status) {
    'OK' { 'Green' }
    'AVISO' { 'Yellow' }
    default { 'Red' }
  }
  $tag = switch ($Status) {
    'OK' { '[ OK ]' }
    'AVISO' { '[AVISO]' }
    default { '[FALLA]' }
  }
  Write-Host ("{0} {1}" -f $tag, $Check) -ForegroundColor $color
  if ($Detail) { Write-Host ("        {0}" -f $Detail) -ForegroundColor DarkGray }
  $script:results += [pscustomobject]@{ Status = $Status; Check = $Check; Detail = $Detail }
}

function Get-TokenFromRunner {
  $runner = Join-Path $InstallDir 'run-pocketbase.cmd'
  if (-not (Test-Path -LiteralPath $runner)) { return '' }
  $raw = Get-Content -LiteralPath $runner -Raw
  $m = [regex]::Match($raw, 'OMNICANAL_SYNC_TOKEN=([^"\r\n]*)')
  if ($m.Success) { return $m.Groups[1].Value.Trim() }
  return ''
}

function Test-PocketBasePing {
  param([int]$TimeoutSec = 8)
  try {
    $headers = @{}
    if (-not [string]::IsNullOrWhiteSpace($Token)) { $headers['x-bridge-token'] = $Token }
    $ping = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/api/sync/ping" -f $Port) -Headers $headers -TimeoutSec $TimeoutSec
    return [pscustomobject]@{ Ok = $true; Mode = [string]$ping.mode; Response = $ping; Error = '' }
  } catch {
    return [pscustomobject]@{ Ok = $false; Mode = ''; Response = $null; Error = $_.Exception.Message }
  }
}

function Invoke-ServerRepair {
  Write-Host '        Intentando levantar PocketBase...' -ForegroundColor Yellow

  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($task) {
    try {
      Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
      Write-Host ("        Tarea '{0}' iniciada. Esperando..." -f $TaskName) -ForegroundColor DarkGray
      Start-Sleep -Seconds 5
    } catch {
      Write-Host ("        No se pudo iniciar la tarea: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    }
    $check = Test-PocketBasePing
    if ($check.Ok -and $check.Mode -eq 'pocketbase') { return $check }
  }

  $runner = Join-Path $InstallDir 'run-pocketbase.cmd'
  if (-not (Test-Path -LiteralPath $runner)) {
    Write-Host ("        No se encontro {0}. Ejecuta Instalar-PocketBase-Tailscale.ps1." -f $runner) -ForegroundColor Yellow
    return [pscustomobject]@{ Ok = $false; Mode = ''; Response = $null; Error = 'run-pocketbase.cmd no encontrado.' }
  }

  try {
    Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c "' + $runner + '"') -WorkingDirectory $InstallDir -WindowStyle Hidden -ErrorAction Stop
    Write-Host '        PocketBase iniciado en segundo plano. Esperando...' -ForegroundColor DarkGray
    Start-Sleep -Seconds 5
  } catch {
    Write-Host ("        No se pudo iniciar PocketBase: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    return [pscustomobject]@{ Ok = $false; Mode = ''; Response = $null; Error = $_.Exception.Message }
  }

  return (Test-PocketBasePing)
}

Write-Host ''
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ' VERIFICACION DEL SERVIDOR POCKETBASE' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan

# Token (parametro o run-pocketbase.cmd)
if ([string]::IsNullOrWhiteSpace($Token)) { $Token = Get-TokenFromRunner }
if ([string]::IsNullOrWhiteSpace($Token)) {
  Add-Result 'AVISO' 'Token no configurado' 'PocketBase aceptara peticiones sin token. Configura -Token por seguridad.'
} else {
  Add-Result 'OK' 'Token configurado' 'No se muestra por seguridad.'
}

# Ejecutable y hooks
$exe = Join-Path $InstallDir 'pocketbase.exe'
if (Test-Path -LiteralPath $exe) {
  Add-Result 'OK' 'pocketbase.exe encontrado' $exe
} else {
  Add-Result 'FALLA' 'pocketbase.exe no encontrado' ("Ejecuta Instalar-PocketBase-Tailscale.ps1. Ruta: {0}" -f $exe)
}
$hook = Join-Path $InstallDir 'pb_hooks\omnicanal_sync.pb.js'
if (Test-Path -LiteralPath $hook) {
  Add-Result 'OK' 'Hook de sincronizacion encontrado' $hook
} else {
  Add-Result 'FALLA' 'Hook /api/omnicanal/delta no encontrado' ('Falta ' + $hook)
}

# Tarea programada
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
$taskInfo = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
$taskDetail = ''
if ($task) {
  $taskDetail = "Estado: {0}" -f $task.State
  if ($taskInfo) {
    $taskDetail += " / Ultimo resultado: {0} / Ultima ejecucion: {1}" -f $taskInfo.LastTaskResult, $taskInfo.LastRunTime
  }
}
if ($task) {
  if ($task.State -eq 'Running') {
    Add-Result 'OK' ("Tarea '{0}' en ejecucion" -f $TaskName) $task.State
  } elseif ($Repair) {
    Write-Host '        Tarea no Running. Reiniciando PocketBase bajo la tarea...' -ForegroundColor Yellow
    Get-Process pocketbase -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    try {
      Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
      Start-Sleep -Seconds 5
    } catch {
      Write-Host ("        No se pudo iniciar la tarea: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
    }
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task -and $task.State -eq 'Running') {
      Add-Result 'OK' ("Tarea '{0}' reiniciada y en ejecucion" -f $TaskName) $task.State
    } else {
      Add-Result 'FALLA' ("Tarea '{0}' no esta Running" -f $TaskName) $taskDetail
    }
  } else {
    Add-Result 'FALLA' ("Tarea '{0}' no esta Running" -f $TaskName) ($taskDetail + '. PocketBase puede estar corriendo manualmente; usa -Repair para levantarlo bajo la tarea.')
  }
  $triggerKinds = @()
  foreach ($t in $task.Triggers) {
    if ($t.CimClass) { $triggerKinds += $t.CimClass.CimClassName }
  }
  $triggerText = ($triggerKinds | ForEach-Object { $_ -replace 'MSFT_Task', '' }) -join ', '
  if ($triggerText -match 'BootTrigger') {
    Add-Result 'OK' 'Arranque automatico al encender el equipo' $triggerText
  } else {
    Add-Result 'AVISO' 'La tarea no tiene disparador AtStartup' ("Disparadores: {0}. Reejecuta el instalador de PocketBase." -f $triggerText)
  }
  if ($task.Principal -and $task.Principal.UserId) {
    Add-Result 'OK' 'Usuario de la tarea' $task.Principal.UserId
  }
} else {
  Add-Result 'FALLA' ("Tarea '{0}' no existe" -f $TaskName) 'Ejecuta Instalar-PocketBase-Tailscale.ps1 como administrador.'
}

# Ping local y modo correcto
$localBase = "http://127.0.0.1:$Port"
$local = Test-PocketBasePing
if (-not $local.Ok -and $Repair) {
  $local = Invoke-ServerRepair
}

if ($local.Ok -and $local.Mode -eq 'pocketbase') {
  Add-Result 'OK' 'PocketBase responde en 127.0.0.1' ("mode: {0} / docs: {1} / empresas: {2}" -f $local.Mode, $local.Response.docsCount, $local.Response.licensesCount)
} elseif ($local.Ok -and $local.Mode -eq 'own_server') {
  Add-Result 'FALLA' 'En 4580 esta el servidor viejo omnicanal-server.js' 'Por eso /api/omnicanal/delta da 404 y no puedes iniciar sesion en otra terminal. Deten esa tarea y ejecuta Instalar-PocketBase-Tailscale.ps1.'
} elseif ($local.Ok) {
  Add-Result 'FALLA' 'Responde un servicio desconocido en 4580' ("mode: {0}" -f $local.Mode)
} else {
  Add-Result 'FALLA' 'PocketBase no responde en 127.0.0.1' ($local.Error + ' Usa -Repair o inicia la tarea manualmente.')
}

$headers = @{}
if (-not [string]::IsNullOrWhiteSpace($Token)) { $headers['x-bridge-token'] = $Token }

# Ruta delta (debe existir: 400 por licenseKey faltante, NO 404)
if ($local.Ok -and $local.Mode -eq 'pocketbase') {
  try {
    Invoke-WebRequest -Uri "$localBase/api/omnicanal/delta" -Headers $headers -TimeoutSec 8 -UseBasicParsing | Out-Null
    Add-Result 'OK' 'Ruta /api/omnicanal/delta disponible' 'HTTP 200'
  } catch {
    $code = 0
    try { $code = [int]$_.Exception.Response.StatusCode } catch {}
    if ($code -eq 400) {
      Add-Result 'OK' 'Ruta /api/omnicanal/delta disponible' 'HTTP 400 (licenseKey requerido): correcto'
    } elseif ($code -eq 401) {
      Add-Result 'FALLA' 'Ruta delta responde 401' 'Token distinto entre terminal y servidor.'
    } elseif ($code -eq 404) {
      Add-Result 'FALLA' 'Ruta delta responde 404' 'PocketBase no cargo el hook omnicanal_sync.pb.js.'
    } else {
      Add-Result 'AVISO' 'Ruta delta con respuesta inesperada' ("HTTP {0}: {1}" -f $code, $_.Exception.Message)
    }
  }

  try {
    $lic = Invoke-RestMethod -Uri "$localBase/api/omnicanal/licenses" -Headers $headers -TimeoutSec 8
    Add-Result 'OK' 'Ruta /api/omnicanal/licenses disponible' ("empresas: {0}" -f @($lic.items).Count)
  } catch {
    $code = 0
    try { $code = [int]$_.Exception.Response.StatusCode } catch {}
    Add-Result 'FALLA' 'Ruta de licencias no disponible' ("HTTP {0}: {1}" -f $code, $_.Exception.Message)
  }

  $latestLocal = Join-Path $InstallDir 'pb_public\app-updates\latest.yml'
  if (-not (Test-Path -LiteralPath $latestLocal)) {
    Add-Result 'AVISO' 'Feed de actualizaciones no publicado' ("Falta {0}. Copia app-updates ahi o publica una version." -f $latestLocal)
  } else {
    try {
      $updateResp = Invoke-WebRequest -Uri "$localBase/app-updates/latest.yml" -TimeoutSec 8 -UseBasicParsing
      Add-Result 'OK' 'Feed de actualizaciones responde' ("HTTP {0}" -f $updateResp.StatusCode)
    } catch {
      $code = 0
      try { $code = [int]$_.Exception.Response.StatusCode } catch {}
      Add-Result 'FALLA' 'Feed de actualizaciones no responde' ("HTTP {0}. El archivo existe en {1} pero PocketBase no lo sirve." -f $code, $latestLocal)
    }
  }
} else {
  Add-Result 'AVISO' 'Rutas /api/omnicanal/* no verificadas' 'PocketBase no esta respondiendo.'
}

# Tailscale
$ts = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $ts -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) {
  $ts = Get-Item 'C:\Program Files\Tailscale\tailscale.exe'
}
if ($ts) {
  $tsExe = if ($ts.PSObject.Properties['Source']) { $ts.Source } else { $ts.FullName }
  try {
    $statusRaw = & $tsExe status --json 2>&1 | Out-String
    $status = $statusRaw | ConvertFrom-Json
    $state = [string]$status.BackendState
    if ($state -eq 'Running') {
      Add-Result 'OK' 'Tailscale conectado' ("BackendState: {0}" -f $state)
    } else {
      Add-Result 'FALLA' 'Tailscale no esta conectado' ("BackendState: {0}" -f $state)
    }
    $ips = @()
    if ($status.PSObject.Properties.Name -contains 'Self' -and $status.Self.PSObject.Properties.Name -contains 'TailscaleIPs') {
      $ips = @($status.Self.TailscaleIPs)
    }
    if ($ips.Count -gt 0) {
      Add-Result 'OK' 'IP Tailscale del nodo' ($ips -join ', ')
      if ($ips -notcontains $TailscaleIP) {
        Add-Result 'AVISO' 'La IP Tailscale esperada no coincide' ("esperada: {0} / actual: {1}" -f $TailscaleIP, ($ips -join ', '))
      }
    }
  } catch {
    Add-Result 'FALLA' 'No se pudo leer tailscale status' $_.Exception.Message
  }

  try {
    $funnelOut = & $tsExe funnel status 2>&1 | Out-String
    if ($funnelOut -match [regex]::Escape([string]$Port) -and $funnelOut -match '127\.0\.0\.1') {
      Add-Result 'OK' 'Funnel apunta al puerto local' ("{0} -> 127.0.0.1:{0}" -f $Port)
    } elseif ($LASTEXITCODE -eq 0 -and $funnelOut.Trim()) {
      $funnelDetail = (($funnelOut.Trim() -split "`n" | Select-Object -First 3) -join ' | ')
      Add-Result 'AVISO' 'Funnel activo con salida no reconocida' $funnelDetail
    } else {
      Add-Result 'FALLA' 'Funnel no esta activo' 'Ejecuta Instalar-PocketBase-Tailscale.ps1 o Configurar-Funnel-Servidor.ps1.'
    }
  } catch {
    Add-Result 'AVISO' 'No se pudo consultar Funnel' $_.Exception.Message
  }
} else {
  Add-Result 'FALLA' 'Comando tailscale no encontrado' 'Instala Tailscale y usa modo servicio.'
}

# Firewall
$fwName = "Omnicanal PocketBase ($Port)"
$rule = Get-NetFirewallRule -DisplayName $fwName -ErrorAction SilentlyContinue
if ($rule) {
  if ($rule.Enabled -eq 'True') {
    Add-Result 'OK' ("Regla de firewall activa: {0}" -f $fwName) ''
  } else {
    Add-Result 'FALLA' ("Regla de firewall deshabilitada: {0}" -f $fwName) ''
  }
} else {
  Add-Result 'AVISO' ("Regla de firewall no encontrada: {0}" -f $fwName) 'Reejecuta el instalador de PocketBase como administrador.'
}

# Funnel publico
if ([string]::IsNullOrWhiteSpace($FunnelUrl)) {
  $funnelFile = Join-Path $InstallDir 'FUNNEL-URL.txt'
  if (Test-Path -LiteralPath $funnelFile) {
    $FunnelUrl = (Get-Content -LiteralPath $funnelFile -Raw).Trim()
  }
}
if (-not [string]::IsNullOrWhiteSpace($FunnelUrl)) {
  $base = $FunnelUrl.TrimEnd('/')
  try {
    $publicPing = Invoke-RestMethod -Uri "$base/api/sync/ping" -Headers $headers -TimeoutSec 15
    Add-Result 'OK' 'Ping publico por Funnel' ("ok: {0} / mode: {1}" -f $publicPing.ok, $publicPing.mode)
  } catch {
    $code = 0
    try { $code = [int]$_.Exception.Response.StatusCode } catch {}
    Add-Result 'FALLA' 'Ping publico por Funnel fallo' ("HTTP {0}: {1}" -f $code, $_.Exception.Message)
  }
} else {
  Add-Result 'AVISO' 'Sin URL de Funnel para probar' 'Pasa -FunnelUrl o genera FUNNEL-URL.txt.'
}

# Log
$logPath = Join-Path $InstallDir 'pocketbase.log'
if (Test-Path -LiteralPath $logPath) {
  $lastLine = Get-Content -LiteralPath $logPath -Tail 1 -ErrorAction SilentlyContinue
  Add-Result 'OK' 'pocketbase.log presente' ([string]$lastLine)
} else {
  Add-Result 'AVISO' 'pocketbase.log no encontrado' $logPath
}

Write-Host ''
Write-Host '==============================================' -ForegroundColor Cyan
if ($script:failures -eq 0) {
  Write-Host (" RESULTADO: TODO OK ({0} avisos)" -f $script:warnings) -ForegroundColor Green
} else {
  Write-Host (" RESULTADO: {0} FALLAS, {1} avisos" -f $script:failures, $script:warnings) -ForegroundColor Red
}
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ''

if ($script:failures -gt 0) { exit 1 }
exit 0
