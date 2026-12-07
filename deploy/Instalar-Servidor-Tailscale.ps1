param(
  [string]$InstallDir = 'C:\OmnicanalServer',
  [int]$Port = 4580,
  [string]$Token = '',
  [string]$UpdatesSource = '',
  [switch]$SkipMigration,
  [string]$PackagePath = '',
  [string]$TaskName = 'Omnicanal Tailscale Server',
  [string[]]$LanSubnet = @(),
  [switch]$ForceLegacy
)

$ErrorActionPreference = 'Stop'

if (-not $ForceLegacy) {
  $pbExe = 'C:\OmnicanalPocketBase\pocketbase.exe'
  $pbTask = Get-ScheduledTask -TaskName 'Omnicanal PocketBase Server' -ErrorAction SilentlyContinue
  if ((Test-Path -LiteralPath $pbExe) -or $pbTask) {
    throw @'
Este instalador es del servidor LEGACY omnicanal-server.js y NO debe usarse
cuando PocketBase ya esta instalado: volveria a ocupar el puerto 4580 y la
sincronizacion fallaria con 404 en /api/omnicanal/delta.

Para sincronizacion usa:
  server\pocketbase\Instalar-PocketBase-Tailscale.ps1

Si de verdad necesitas reinstalar el servidor legacy de docs/updates,
vuelve a ejecutar agregando -ForceLegacy.
'@
  }
}

function Write-Step($message) {
  Write-Host "`n==> $message" -ForegroundColor Cyan
}

function Get-TailscaleIPv4 {
  $cli = Get-Command tailscale -ErrorAction SilentlyContinue
  if ($cli) {
    try {
      $output = & $cli.Source ip -4 2>$null
      foreach ($line in $output) {
        $candidate = ($line -split '\s+')[0]
        if ($candidate -match '^\d+\.\d+\.\d+\.\d+$') { return $candidate }
      }
    } catch {}
  }
  try {
    $candidate = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object {
        $parts = $_.IPAddress.Split('.')
        $parts.Count -eq 4 -and $parts[0] -eq '100' -and
        [int]$parts[1] -ge 64 -and [int]$parts[1] -le 127
      } |
      Select-Object -First 1 -ExpandProperty IPAddress
    if ($candidate) { return $candidate }
  } catch {}
  return $null
}

function Get-LanSubnetCidrs {
  $result = @()
  $routes = Get-NetRoute -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' -and $_.NextHop -ne '0.0.0.0' }
  $indexes = @($routes | Select-Object -ExpandProperty InterfaceIndex -Unique)
  foreach ($index in $indexes) {
    $adapter = Get-NetAdapter -InterfaceIndex $index -ErrorAction SilentlyContinue
    if ($adapter -and ($adapter.Name -match 'Tailscale' -or $adapter.InterfaceDescription -match 'Tailscale')) {
      continue
    }
    $ipInfo = Get-NetIPAddress -InterfaceIndex $index -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -ne '127.0.0.1' } |
      Select-Object -First 1
    if (-not $ipInfo) { continue }
    $bytes = [System.Net.IPAddress]::Parse($ipInfo.IPAddress).GetAddressBytes()
    [Array]::Reverse($bytes)
    $value = [BitConverter]::ToUInt32($bytes, 0)
    $prefix = [int]$ipInfo.PrefixLength
    if ($prefix -le 0) { continue }
    $mask = [uint32]([uint32]::MaxValue -shl (32 - $prefix))
    $networkValue = [uint32]($value -band $mask)
    $networkBytes = [BitConverter]::GetBytes($networkValue)
    [Array]::Reverse($networkBytes)
    $cidr = ([System.Net.IPAddress]::new($networkBytes).ToString()) + "/$prefix"
    if ($result -notcontains $cidr) { $result += $cidr }
  }
  if ($result.Count -eq 0) {
    $result = @('192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12')
  }
  return $result
}

Write-Step 'Verificando Node.js'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  Write-Host 'Node.js no está instalado. Intentando instalar la versión LTS con winget...' -ForegroundColor Yellow
  winget install --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  $env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
}
if (-not $nodeCommand) {
  throw 'Node.js no está disponible. Instálalo desde https://nodejs.org y vuelve a ejecutar este script.'
}
$nodePath = $nodeCommand.Source
Write-Host "Node.js: $nodePath"

Write-Step 'Detectando IP de Tailscale'
$tailscaleIp = Get-TailscaleIPv4
if (-not $tailscaleIp) {
  Write-Host 'No se detectó IP local de Tailscale. Usando la IP conocida del servidor: 100.87.226.30' -ForegroundColor Yellow
  $tailscaleIp = '100.87.226.30'
}
if ($tailscaleIp -ne '100.87.226.30') {
  Write-Host "ATENCIÓN: esta máquina tiene la IP Tailscale $tailscaleIp, no 100.87.226.30." -ForegroundColor Yellow
}
$publicUrl = "http://$($tailscaleIp):$Port"
Write-Host "URL pública: $publicUrl"

Write-Step "Preparando $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir 'data') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir 'app-updates') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir 'botas') | Out-Null

$parentRoot = Split-Path -Parent $PSScriptRoot
$sourceServerCandidates = @(
  (Join-Path $parentRoot 'server'),
  $parentRoot
)
if ($PackagePath) {
  $sourceServerCandidates = @(
    (Join-Path $PackagePath 'server'),
    $PackagePath
  )
}
$sourceServer = $sourceServerCandidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'omnicanal-server.js') } | Select-Object -First 1
if (-not $sourceServer) {
  throw "No se encontró omnicanal-server.js en: $($sourceServerCandidates -join ', ')"
}
foreach ($name in @('omnicanal-server.js')) {
  $origin = Join-Path $sourceServer $name
  if (-not (Test-Path -LiteralPath $origin)) { throw "No se encontró $origin" }
  Copy-Item -LiteralPath $origin -Destination (Join-Path $InstallDir $name) -Force
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$config = [ordered]@{
  port = $Port
  token = $Token
  publicUrl = $publicUrl
}
[System.IO.File]::WriteAllText((Join-Path $InstallDir 'config.json'), ($config | ConvertTo-Json), $utf8NoBom)
if ([string]::IsNullOrWhiteSpace($Token)) {
  Write-Host 'ATENCIÓN: token vacío. Antes de activar Funnel, vuelve a ejecutar con -Token o usa Configurar-Funnel-Servidor.ps1.' -ForegroundColor Yellow
} else {
  Write-Host 'Token activo. El mismo valor debe pegarse en cada terminal en Sincronización -> Cliente.' -ForegroundColor Green
}

if ($PackagePath) {
  Write-Step "Restaurando datos desde $PackagePath"
  if (-not (Test-Path -LiteralPath $PackagePath)) { throw "No se encontró el paquete: $PackagePath" }
  $manifestPath = Join-Path $PackagePath 'manifest.json'
  if (Test-Path -LiteralPath $manifestPath) {
    $parsedManifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $manifest = @($parsedManifest | ForEach-Object { $_ })
    foreach ($entry in $manifest) {
      $relPath = [string]$entry.path
      if ([string]::IsNullOrWhiteSpace($relPath)) { continue }
      $file = Join-Path $PackagePath $relPath
      if (-not (Test-Path -LiteralPath $file)) { throw "Falta archivo del paquete: $relPath" }
      $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
      if ($actual -ne $entry.sha256) { throw "El hash no coincide: $relPath" }
    }
    Write-Host ('Integridad verificada (' + $manifest.Count + ' archivos).')
  } else {
    Write-Host 'El paquete no trae manifest.json; se omite la verificación de hashes.' -ForegroundColor Yellow
  }

  $docsSource = Join-Path $PackagePath 'data\docs.json'
  $docsDest = Join-Path $InstallDir 'data\docs.json'
  if (Test-Path -LiteralPath $docsSource) {
    $srcLen = (Get-Item -LiteralPath $docsSource).Length
    $dstExists = Test-Path -LiteralPath $docsDest
    $dstLen = if ($dstExists) { (Get-Item -LiteralPath $docsDest).Length } else { 0 }
    if ($dstExists -and $dstLen -gt 10 -and $srcLen -le 10) {
      Write-Host 'Se conserva data\docs.json existente en el servidor (el paquete trae docs.json vacío).' -ForegroundColor Yellow
    } else {
      if ($dstExists -and $dstLen -gt 10) {
        $bakName = 'docs.json.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
        Copy-Item -LiteralPath $docsDest -Destination (Join-Path $InstallDir "data\$bakName") -Force
      }
      Copy-Item -LiteralPath $docsSource -Destination $docsDest -Force
      Write-Host 'Documentos de sincronización restaurados.'
    }
  } else {
    Write-Host 'El paquete no trae data\docs.json.' -ForegroundColor Yellow
  }

  foreach ($folder in @('botas', 'app-updates')) {
    $folderSource = Join-Path $PackagePath $folder
    if (Test-Path -LiteralPath $folderSource) {
      $folderTarget = Join-Path $InstallDir $folder
      New-Item -ItemType Directory -Force -Path $folderTarget | Out-Null
      Copy-Item -Path (Join-Path $folderSource '*') -Destination $folderTarget -Recurse -Force
      Write-Host "$folder restaurado."
    }
  }

  $dbBackup = Join-Path $InstallDir 'db-backup'
  $dbSource = Join-Path $PackagePath 'db'
  if (Test-Path -LiteralPath $dbSource) {
    New-Item -ItemType Directory -Force -Path $dbBackup | Out-Null
    Copy-Item -Path (Join-Path $dbSource '*') -Destination $dbBackup -Recurse -Force
    Write-Host "Backups de SQLite guardados en $dbBackup"
  }

  $latestTarget = Join-Path $InstallDir 'app-updates\latest.yml'
  if (Test-Path -LiteralPath $latestTarget) {
    $latestText = Get-Content -LiteralPath $latestTarget -Raw
    $latestText = $latestText `
      -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/download/v?[^/\s]+/', '' `
      -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/latest/download/', '' `
      -replace '(?m)^(url|path):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2' `
      -replace '(?m)^(\s*-\s*url):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2'
    Set-Content -LiteralPath $latestTarget -Value $latestText -Encoding UTF8 -NoNewline
  }

}

Write-Host 'Servidor propio listo: usa los datos restaurados o existentes, sin dependencias externas.' -ForegroundColor Green

Write-Step 'Configurando inicio automático'
$serverScript = Join-Path $InstallDir 'omnicanal-server.js'
$action = New-ScheduledTaskAction -Execute $nodePath -Argument "`"$serverScript`"" -WorkingDirectory $InstallDir
$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -AtLogOn)
)
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -RestartCount 3 `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries
try {
  $existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existingTask -and $existingTask.State -eq 'Running') {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
  }
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Tarea programada '$TaskName' registrada para arrancar con el equipo y al iniciar sesión (usuario SYSTEM)."
} catch {
  Write-Host "No se pudo crear la tarea programada: $($_.Exception.Message)" -ForegroundColor Yellow
  Write-Host 'Iniciando el servidor en segundo plano de todas formas...' -ForegroundColor Yellow
  Start-Process -FilePath $nodePath -ArgumentList "`"$serverScript`"" -WorkingDirectory $InstallDir -WindowStyle Hidden
}

Write-Step 'Abriendo el puerto en el firewall de Windows'
try {
  $ruleName = "Omnicanal Servidor Propio ($Port)"
  $existingRule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
  if (-not $existingRule) {
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress '100.64.0.0/10' | Out-Null
    Write-Host "Regla de firewall creada solo para la red Tailscale (100.64.0.0/10)."
  } else {
    Write-Host 'La regla de firewall ya existe.'
  }
} catch {
  Write-Host "No se pudo crear la regla de firewall (requiere administrador): $($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Step 'Abriendo el puerto en la LAN local'
try {
  $lanRuleName = "Omnicanal Servidor Propio LAN ($Port)"
  if ($LanSubnet.Count -gt 0) {
    $lanSubnets = @($LanSubnet)
  } else {
    $lanSubnets = @(Get-LanSubnetCidrs)
  }
  $existingLanRule = Get-NetFirewallRule -DisplayName $lanRuleName -ErrorAction SilentlyContinue
  if (-not $existingLanRule) {
    New-NetFirewallRule -DisplayName $lanRuleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress $lanSubnets | Out-Null
  } else {
    Set-NetFirewallRule -DisplayName $lanRuleName -RemoteAddress $lanSubnets
  }
  Write-Host "Regla LAN creada/actualizada para: $($lanSubnets -join ', ')"
} catch {
  Write-Host "No se pudo crear la regla de firewall LAN (requiere administrador): $($_.Exception.Message)" -ForegroundColor Yellow
}

$urlFile = Join-Path $InstallDir 'URL-SERVIDOR.txt'
@(
  'URL del Servidor Propio Omnicanal (Tailscale)',
  '',
  $publicUrl,
  '',
  'Cópiala en cada terminal: Sincronización -> Puente de Datos -> Cliente -> URL principal',
  'Para terminales sin Tailscale: ejecuta Configurar-Funnel-Servidor.ps1 y usa la URL de FUNNEL-URL.txt',
  "Feed de updates: $publicUrl/app-updates/",
  "Imágenes: $publicUrl/botas/"
) | Set-Content -LiteralPath $urlFile -Encoding UTF8

Write-Step 'Instalación terminada'
Write-Host "URL del servidor: $publicUrl" -ForegroundColor Green
Write-Host "Estado: $publicUrl/api/sync/ping" -ForegroundColor Green
Write-Host "Archivo con los datos para las terminales: $urlFile" -ForegroundColor Green
Write-Host ('Log del servidor: ' + (Join-Path $InstallDir 'server.log')) -ForegroundColor Green
