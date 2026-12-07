param(
  [string]$InstallDir = 'C:\OmnicanalServer',
  [string]$DocsJson = '',
  [string]$TaskName = 'Omnicanal Tailscale Server',
  [int]$Port = 4580,
  [switch]$SkipDocs
)

$ErrorActionPreference = 'Stop'

function Write-Step {
  param([string]$Message)
  Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Find-DocsJson {
  param([string]$Root)

  $name = 'docs-local-20261123-161540.json'
  $candidates = @(
    (Join-Path $Root "restore-docs\$name"),
    (Join-Path $Root 'restore-docs\docs.json'),
    (Join-Path $Root $name),
    (Join-Path $Root "backup\$name"),
    (Join-Path $Root "server\backup\$name"),
    (Join-Path $Root 'server\data\docs.json'),
    'C:\OmnicanalSetup\restore-docs\' + $name,
    'C:\OmnicanalSetup\backup\' + $name,
    'C:\Users\gela6\2026\omnicanal\backup\' + $name
  )

  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) {
      return $candidate
    }
  }

  return ''
}

Write-Step 'Verificando instalación'
if (-not (Test-Path -LiteralPath $InstallDir)) {
  throw "No existe $InstallDir"
}
$serverScript = Join-Path $InstallDir 'omnicanal-server.js'
if (-not (Test-Path -LiteralPath $serverScript)) {
  throw "No se encontró $serverScript"
}
$configPath = Join-Path $InstallDir 'config.json'
if (-not (Test-Path -LiteralPath $configPath)) {
  throw "No se encontró $configPath"
}

$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$token = [string]$config.token
$baseUrl = [string]$config.publicUrl
if ([string]::IsNullOrWhiteSpace($baseUrl)) {
  $baseUrl = "http://100.87.226.30:$Port"
}
$baseUrl = $baseUrl.TrimEnd('/')
Write-Host "Servidor: $baseUrl"

if (-not $SkipDocs) {
  Write-Step 'Restaurando documentos'
  $docsPath = $DocsJson
  if ([string]::IsNullOrWhiteSpace($docsPath)) {
    $docsPath = Find-DocsJson -Root $InstallDir
  }
  if ([string]::IsNullOrWhiteSpace($docsPath)) {
    throw "No se encontró docs-local-20261123-161540.json. Cópialo a C:\OmnicanalServer\restore-docs\ y vuelve a ejecutar, o pásalo con -DocsJson `"Ruta\archivo.json`""
  }
  if (-not (Test-Path -LiteralPath $docsPath)) {
    throw "No existe el archivo de documentos: $docsPath"
  }

  $importer = Join-Path $InstallDir 'deploy\Importar-Docs-Locales.ps1'
  if (-not (Test-Path -LiteralPath $importer)) {
    $importer = Join-Path $PSScriptRoot 'Importar-Docs-Locales.ps1'
  }
  if (-not (Test-Path -LiteralPath $importer)) {
    throw "No se encontró Importar-Docs-Locales.ps1"
  }

  Write-Host "Usando: $docsPath"
  & powershell -NoProfile -ExecutionPolicy Bypass -File $importer -DocsJson $docsPath -DocsPath (Join-Path $InstallDir 'data\docs.json') -TaskName $TaskName
  if ($LASTEXITCODE -ne 0) {
    throw "Importar-Docs-Locales.ps1 terminó con código $LASTEXITCODE"
  }
}

Write-Step 'Asegurando que el servicio esté arriba'
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $task) {
  throw "No existe la tarea programada '$TaskName'"
}
if ($task.State -ne 'Running') {
  Start-ScheduledTask -TaskName $TaskName
  Start-Sleep -Seconds 3
  $task = Get-ScheduledTask -TaskName $TaskName
}
Write-Host "Tarea: $($task.State)"

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  throw "El puerto $Port no está escuchando"
}
Write-Host "Puerto ${Port}: escuchando"

Write-Step 'Verificando endpoints'
$headers = @{}
if (-not [string]::IsNullOrWhiteSpace($token)) {
  $headers['x-bridge-token'] = $token
}

$ping = Invoke-RestMethod "$baseUrl/api/sync/ping" -Headers $headers
Write-Host ("Ping: ok=$($ping.ok) mode=$($ping.mode) docsCount=$($ping.docsCount)")
if (-not $ping.ok) {
  throw 'El ping respondió ok=false'
}
if ([int]$ping.docsCount -lt 1) {
  throw 'docsCount es 0: no se restauraron los documentos'
}

$feed = Invoke-WebRequest "$baseUrl/app-updates/latest.yml" -UseBasicParsing
$version = ([string]$feed.Content -split "`n" | Where-Object { $_ -match '^version:' } | Select-Object -First 1)
Write-Host "Feed updates: HTTP $($feed.StatusCode) · $version"

$sampleImage = "$baseUrl/botas/MOD.9239.png"
try {
  $image = Invoke-WebRequest $sampleImage -Method Head -UseBasicParsing
  Write-Host "Imagen ejemplo: HTTP $($image.StatusCode)"
} catch {
  Write-Host 'Imagen ejemplo: no disponible (copia los PNG a C:\OmnicanalServer\botas cuando los tengas)' -ForegroundColor Yellow
}

$imageCount = @(Get-ChildItem -LiteralPath (Join-Path $InstallDir 'botas') -File -ErrorAction SilentlyContinue).Count
Write-Host "Imágenes en botas: $imageCount"

$rules = Get-NetFirewallRule -DisplayName "Omnicanal Servidor Propio*" -ErrorAction SilentlyContinue | Select-Object DisplayName, Enabled
$rulesText = ($rules | ForEach-Object { "$($_.DisplayName)=$($_.Enabled)" }) -join '; '

$report = @(
  'Omnicanal · verificación final del servidor propio',
  "Fecha: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
  "URL: $baseUrl",
  "Ping: ok=$($ping.ok) mode=$($ping.mode) docsCount=$($ping.docsCount)",
  "Feed: HTTP $($feed.StatusCode) · $version",
  "Imágenes botas: $imageCount",
  "Tarea: $($task.State)",
  "Puerto $Port : escuchando",
  "Firewall: $rulesText",
  "Log: $InstallDir\server.log"
) -join "`r`n"
$reportPath = Join-Path $InstallDir 'VERIFICACION-FINAL.txt'
Set-Content -LiteralPath $reportPath -Value $report -Encoding UTF8

Write-Step 'Listo'
Write-Host "Reporte: $reportPath" -ForegroundColor Green
