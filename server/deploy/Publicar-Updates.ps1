param(
  [string]$Source = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'release'),
  [string]$Destination = 'C:\OmnicanalServer\app-updates',
  [string]$PublicUrl = 'http://100.87.226.30:4580'
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $Source)) { throw "No se encontró la carpeta de build: $Source" }
New-Item -ItemType Directory -Force -Path $Destination | Out-Null

$names = Get-ChildItem -LiteralPath $Source -File | Where-Object {
  $_.Name -eq 'latest.yml' -or $_.Extension -eq '.exe' -or $_.Extension -eq '.blockmap'
}

foreach ($file in $names) {
  Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $Destination $file.Name) -Force
}

$latestPath = Join-Path $Destination 'latest.yml'
if (Test-Path -LiteralPath $latestPath) {
  $text = Get-Content -LiteralPath $latestPath -Raw
  $text = $text -replace 'https://[^/\s]+\.supabase\.co/storage/v1/object/public/app-updates/', ''
  $text = $text -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/download/v?[^/\s]+/', ''
  $text = $text -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/latest/download/', ''
  $text = $text -replace '(?m)^(url|path):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2'
  $text = $text -replace '(?m)^(\s*-\s*url):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2'
  Set-Content -LiteralPath $latestPath -Value $text -Encoding UTF8 -NoNewline
}

Write-Host "Updates publicados en: $Destination" -ForegroundColor Green
Write-Host "Archivos: $($names.Count)" -ForegroundColor Green
Write-Host "Verificar: $PublicUrl/app-updates/latest.yml" -ForegroundColor Green
