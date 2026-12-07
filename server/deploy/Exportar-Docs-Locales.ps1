param(
  [string]$DbPath = '',
  [string]$OutDir = '',
  [string]$Tenants = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $DbPath) {
  $DbPath = Join-Path $env:APPDATA 'eskinboots-pos\pos.db'
}
if (-not $OutDir) {
  $OutDir = Join-Path $root 'backup'
}
$script = Join-Path $PSScriptRoot '..\scripts\export_sync_docs.py'
$pyArgs = @('--db', $DbPath, '--out-dir', $OutDir)
if ($Tenants) {
  $pyArgs += @('--tenants', $Tenants)
}
& python $script @pyArgs
if ($LASTEXITCODE -ne 0) {
  throw ('export_sync_docs.py terminó con código ' + $LASTEXITCODE)
}
