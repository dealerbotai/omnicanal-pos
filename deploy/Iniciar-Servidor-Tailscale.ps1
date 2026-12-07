param(
  [string]$InstallDir = 'C:\OmnicanalServer',
  [string]$TaskName = 'Omnicanal Tailscale Server',
  [int]$Port = 4580,
  [string]$Url = '',
  [string]$PackagePath = '',
  [switch]$Install,
  [string]$Token = ''
)

$ErrorActionPreference = 'Stop'
if (-not [string]::IsNullOrWhiteSpace($PackagePath)) {
  $PackagePath = $PackagePath.Trim().Trim('"').TrimEnd('\')
}

function Write-Step {
  param([string]$Message)
  Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Find-ExistingFile {
  param([string[]]$Candidates)
  foreach ($candidate in $Candidates) {
    if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path -LiteralPath $candidate)) {
      return $candidate
    }
  }
  return ''
}

function Test-PortListening {
  param([int]$P)
  try {
    return [bool](Get-NetTCPConnection -LocalPort $P -State Listen -ErrorAction SilentlyContinue)
  } catch {
    return $false
  }
}

$parentRoot = Split-Path -Parent $PSScriptRoot
$searchRoots = @()
foreach ($root in @($PSScriptRoot, $parentRoot, (Join-Path $PSScriptRoot 'deploy'), (Join-Path $parentRoot 'deploy'), 'C:\OmnicanalSetup', 'C:\OmnicanalSetup\deploy', 'C:\OmnicanalServer\deploy')) {
  if (-not [string]::IsNullOrWhiteSpace($root) -and -not ($searchRoots -contains $root)) {
    $searchRoots += $root
  }
}
if (-not [string]::IsNullOrWhiteSpace($PackagePath)) {
  $searchRoots = @($PackagePath) + $searchRoots
}

$installer = Find-ExistingFile -Candidates ($searchRoots | ForEach-Object { Join-Path $_ 'Instalar-Servidor-Tailscale.ps1' })
$packageRoot = $PackagePath
if ([string]::IsNullOrWhiteSpace($packageRoot)) {
  foreach ($root in $searchRoots) {
    if (Test-Path -LiteralPath (Join-Path $root 'server\omnicanal-server.js')) {
      $packageRoot = $root
      break
    }
  }
}

$stagingRoot = ''
if ([string]::IsNullOrWhiteSpace($packageRoot)) {
  $directServer = Find-ExistingFile -Candidates ($searchRoots | ForEach-Object { Join-Path $_ 'omnicanal-server.js' })
  if (-not [string]::IsNullOrWhiteSpace($directServer)) {
    $stagingRoot = Join-Path $env:TEMP ('omnicanal-package-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path (Join-Path $stagingRoot 'server') -Force | Out-Null
    Copy-Item -LiteralPath $directServer -Destination (Join-Path $stagingRoot 'server\omnicanal-server.js') -Force
    $packageRoot = $stagingRoot
  }
}

if ($Install) {
  if ([string]::IsNullOrWhiteSpace($installer)) {
    throw 'No se encontro Instalar-Servidor-Tailscale.ps1. Copia la carpeta deploy y la carpeta server al equipo, o ejecuta este cmd desde la carpeta del proyecto.'
  }
  $installArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $installer, '-InstallDir', $InstallDir, '-Port', "$Port")
  if (-not [string]::IsNullOrWhiteSpace($packageRoot)) { $installArgs += @('-PackagePath', $packageRoot) }
  if (-not [string]::IsNullOrWhiteSpace($Token)) { $installArgs += @('-Token', $Token) }
  Write-Step 'Instalando el servidor'
  & powershell @installArgs
  $exitCode = $LASTEXITCODE
  if (-not [string]::IsNullOrWhiteSpace($stagingRoot)) {
    Remove-Item -LiteralPath $stagingRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
  if ($exitCode -ne 0) { throw "La instalacion termino con codigo $exitCode" }
}

$config = @{}
$configPath = Join-Path $InstallDir 'config.json'
if (Test-Path -LiteralPath $configPath) {
  try { $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json } catch { $config = @{} }
}

$healthBase = $Url
if ([string]::IsNullOrWhiteSpace($healthBase)) { $healthBase = [string]$config.publicUrl }
if ([string]::IsNullOrWhiteSpace($healthBase)) { $healthBase = "http://100.87.226.30:$Port" }
$healthUrl = $healthBase.TrimEnd('/') + '/api/sync/ping'

$headers = @{}
if (-not [string]::IsNullOrWhiteSpace([string]$config.token)) {
  $headers['x-bridge-token'] = [string]$config.token
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  $nodeCandidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Nodejs\node.exe')
  )
  foreach ($candidate in $nodeCandidates) {
    if (Test-Path -LiteralPath $candidate) {
      $nodeCommand = [pscustomobject]@{ Source = $candidate }
      break
    }
  }
}
if (-not $nodeCommand) { throw 'Node.js no encontrado en PATH. Instala Node.js LTS o ejecuta el instalador.' }
$nodePath = $nodeCommand.Source

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
$listening = Test-PortListening -P $Port

if ($task -and -not $listening) {
  Write-Step 'Iniciando tarea programada'
  try {
    Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
  } catch {
    Write-Host "No se pudo iniciar la tarea: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host 'Se intentara iniciar el proceso directamente.' -ForegroundColor Yellow
  }
  Start-Sleep -Seconds 2
  $listening = Test-PortListening -P $Port
}

if (-not $listening) {
  $serverScript = Join-Path $InstallDir 'omnicanal-server.js'
  if (-not (Test-Path -LiteralPath $serverScript)) {
    $serverScript = Find-ExistingFile -Candidates ($searchRoots | ForEach-Object { Join-Path $_ 'omnicanal-server.js' })
  }
  if ([string]::IsNullOrWhiteSpace($serverScript)) {
    throw 'No se encontro omnicanal-server.js. Copia la carpeta server al equipo o ejecuta el cmd con -Install desde la carpeta del proyecto.'
  }
  Write-Step "Iniciando $serverScript"
  Start-Process -FilePath $nodePath -ArgumentList "`"$serverScript`"" -WorkingDirectory (Split-Path -Parent $serverScript) -WindowStyle Hidden
}

Write-Step "Verificando $healthUrl"
$ok = $false
for ($i = 1; $i -le 15; $i++) {
  try {
    $ping = Invoke-RestMethod -Uri $healthUrl -Headers $headers -TimeoutSec 3 -ErrorAction Stop
    if ($ping.ok -eq $true) {
      Write-Host "Servidor OK: modo=$($ping.mode), docs=$($ping.docsCount), puerto=$($ping.port)" -ForegroundColor Green
      $ok = $true
      break
    }
  } catch {
  }
  Start-Sleep -Milliseconds 700
}

if (-not $ok) {
  $logPath = Join-Path $InstallDir 'server.log'
  if (Test-Path -LiteralPath $logPath) {
    Write-Host "`n--- server.log ---" -ForegroundColor Yellow
    Get-Content -LiteralPath $logPath -Tail 30
  }
  throw "No respondio $healthUrl"
}
