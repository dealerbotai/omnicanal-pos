param(
  [string]$InstallDir = 'C:\OmnicanalServer',
  [int]$Port = 4580,
  [string]$Token = '',
  [string]$TaskName = 'Omnicanal PocketBase Server',
  [switch]$AllowNoToken
)

$ErrorActionPreference = 'Stop'

function Write-Step($message) {
  Write-Host "`n==> $message" -ForegroundColor Cyan
}

Write-Step 'Verificando Tailscale'
$tailscale = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $tailscale) {
  throw 'No se encontró el comando tailscale en este equipo. Instala Tailscale y vuelve a ejecutar el script.'
}
& $tailscale.Source version

Write-Step "Preparando $InstallDir"
if (-not (Test-Path -LiteralPath $InstallDir)) {
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
}
$configPath = Join-Path $InstallDir 'config.json'
$config = [pscustomobject]@{}
if (Test-Path -LiteralPath $configPath) {
  $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
}
if (-not $config) { $config = [pscustomobject]@{} }
if (-not [string]::IsNullOrWhiteSpace($Token)) {
  $config | Add-Member -MemberType NoteProperty -Name 'token' -Value $Token.Trim() -Force
}
$effectiveToken = ''
if ($config.PSObject.Properties.Name -contains 'token') {
  $effectiveToken = [string]$config.token
}
if ([string]::IsNullOrWhiteSpace($effectiveToken) -and -not $AllowNoToken) {
  throw 'Funnel expone el servidor a internet: configura un token con -Token o con el parámetro Token del instalador. Usa -AllowNoToken solo si aceptas el riesgo.'
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json), $utf8NoBom)

Write-Step "Reiniciando $TaskName para aplicar config.json"
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($task) {
  try { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue } catch {}
  Start-ScheduledTask -TaskName $TaskName
  Start-Sleep -Seconds 2
} else {
  Write-Host "No existe la tarea $TaskName; verifica que el servidor esté corriendo antes de continuar." -ForegroundColor Yellow
}

Write-Step "Configurando Tailscale Funnel hacia 127.0.0.1:$Port"
$funnelOutput = & $tailscale.Source funnel --bg --yes $Port 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
  Write-Host $funnelOutput -ForegroundColor Yellow
  throw 'No se pudo activar Funnel. Si es la primera vez, ejecuta este script desde una sesión interactiva y aprueba el aviso de habilitación de Funnel en Tailscale. También verifica MagicDNS, HTTPS y el atributo funnel en la política de la tailnet.'
}
Write-Host $funnelOutput

Write-Step 'Obteniendo la URL pública'
$statusRaw = & $tailscale.Source status --json 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
  throw "No se pudo leer 'tailscale status --json': $statusRaw"
}
$status = $statusRaw | ConvertFrom-Json
$dnsName = ''
if ($status.PSObject.Properties.Name -contains 'Self' -and $status.Self.PSObject.Properties.Name -contains 'DNSName') {
  $dnsName = [string]$status.Self.DNSName
}
$dnsName = $dnsName.Trim().TrimEnd('.')
if (-not $dnsName) {
  throw 'No se obtuvo el DNS name del nodo. Revisa que Tailscale esté conectado.'
}
$funnelUrl = "https://$dnsName/"
Set-Content -LiteralPath (Join-Path $InstallDir 'FUNNEL-URL.txt') -Value $funnelUrl -Encoding UTF8

$urlFile = Join-Path $InstallDir 'URL-SERVIDOR.txt'
$lines = @()
if (Test-Path -LiteralPath $urlFile) {
  $lines = @(Get-Content -LiteralPath $urlFile)
}
$lines = @(
  ''
  'URL pública con Tailscale Funnel (para nodos sin cliente Tailscale)',
  '',
  $funnelUrl,
  '',
  'En cada terminal pon esta URL como principal y el mismo token en Sincronización -> Cliente.',
  "Ping: $funnelUrl" + 'api/sync/ping',
  "Feed de updates: $funnelUrl" + 'app-updates/',
  "Imágenes: $funnelUrl" + 'botas/'
)
$lines | Add-Content -LiteralPath $urlFile -Encoding UTF8

Write-Step 'Instalación terminada'
$privateIp = '100.87.226.30'
if ($status.Self.PSObject.Properties.Name -contains 'TailscaleIPs' -and @($status.Self.TailscaleIPs).Count -gt 0) {
  $privateIp = $status.Self.TailscaleIPs[0]
}
Write-Host "Funnel: $funnelUrl" -ForegroundColor Green
Write-Host "URL Tailscale privada: http://$($privateIp):$Port" -ForegroundColor Green
Write-Host "Token en config.json: $(if ([string]::IsNullOrWhiteSpace($effectiveToken)) { 'desactivado' } else { 'activo' })" -ForegroundColor Green
Write-Host "Archivo para las terminales: $urlFile" -ForegroundColor Green
