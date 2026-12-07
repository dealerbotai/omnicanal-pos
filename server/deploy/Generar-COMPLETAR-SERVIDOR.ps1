param(
  [string]$SourceDir = $PSScriptRoot,
  [string]$DocsJson = 'C:\Users\gela6\2026\omnicanal\backup\docs-local-20261123-161540.json',
  [string]$Output = 'C:\Users\gela6\2026\omnicanal\server\deploy\COMPLETAR-SERVIDOR.ps1'
)

$ErrorActionPreference = 'Stop'

$finalizerPath = Join-Path $SourceDir 'Finalizar-Instalacion-Servidor.ps1'
if (-not (Test-Path -LiteralPath $finalizerPath)) {
  throw "No se encontró $finalizerPath"
}
if (-not (Test-Path -LiteralPath $DocsJson)) {
  throw "No se encontró $DocsJson"
}

$finalizer = Get-Content -LiteralPath $finalizerPath -Raw -Encoding UTF8
$finalizer = [regex]::Replace($finalizer, '(?ms)^param\(.*?^\)\r?\n', '')
if ($finalizer -match '(?m)^param\(') {
  throw 'No se pudo quitar el bloque param del finalizador'
}

$bytes = [IO.File]::ReadAllBytes($DocsJson)
$base64 = [Convert]::ToBase64String($bytes)
$builder = [System.Text.StringBuilder]::new()
for ($i = 0; $i -lt $base64.Length; $i += 120) {
  [void]$builder.AppendLine($base64.Substring($i, [Math]::Min(120, $base64.Length - $i)))
}
$lines = $builder.ToString()

$prefix = @"
`$ErrorActionPreference = 'Stop'

`$PayloadBase64 = @'
$lines'@

`$InstallDir = 'C:\OmnicanalServer'
`$TaskName = 'Omnicanal Tailscale Server'
`$Port = 4580

`$restoreDir = Join-Path `$InstallDir 'restore-docs'
New-Item -ItemType Directory -Path `$restoreDir -Force | Out-Null
`$DocsJson = Join-Path `$restoreDir 'docs-local-20261123-161540.json'
[IO.File]::WriteAllBytes(`$DocsJson, [Convert]::FromBase64String((`$PayloadBase64 -join '')))
Write-Host (`"``n==> Documentos preparados: `$DocsJson`"`) -ForegroundColor Cyan

"@

$combined = $prefix + $finalizer
Set-Content -LiteralPath $Output -Value $combined -Encoding UTF8
$size = (Get-Item -LiteralPath $Output).Length
Write-Host "Generado: $Output"
Write-Host "Tamaño: $([Math]::Round($size / 1MB, 1)) MB"
