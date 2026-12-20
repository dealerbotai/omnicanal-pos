# Compila el workspace Rust en modo --release (perfil compacto) y copia los binarios finales
# a resources/bin/ (Electron) y server/rust-sync/ (servidor Tailscale).
param(
  [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rustDir = Split-Path -Parent $scriptDir
$repoRoot = Split-Path -Parent $rustDir

. (Join-Path $scriptDir 'use-rust-env.ps1')

$manifestPath = Join-Path $rustDir 'Cargo.toml'
$env:CARGO_BUILD_JOBS = '2'

if (-not $SkipTests) {
  Write-Host '==> Ejecutando pruebas Rust (--release --workspace)...' -ForegroundColor Cyan
  & cargo test --manifest-path $manifestPath --release --workspace
  if ($LASTEXITCODE -ne 0) {
    throw "cargo test --release falló con código $LASTEXITCODE"
  }
}

Write-Host '==> Compilando workspace Rust en modo release...' -ForegroundColor Cyan
& cargo build --manifest-path $manifestPath --release --workspace
if ($LASTEXITCODE -ne 0) {
  throw "cargo build --release falló con código $LASTEXITCODE"
}

$releaseDir = Join-Path $rustDir 'target\release'
$binStageDir = Join-Path $repoRoot 'resources\bin'
$serverStageDir = Join-Path $repoRoot 'server\rust-sync'

New-Item -ItemType Directory -Path $binStageDir -Force | Out-Null
New-Item -ItemType Directory -Path $serverStageDir -Force | Out-Null

$printSrc = Join-Path $releaseDir 'omnicanal-print-cli.exe'
$printDst = Join-Path $binStageDir 'omnicanal-print-cli.exe'
$syncSrc = Join-Path $releaseDir 'omnicanal-sync-server.exe'
$syncDst = Join-Path $serverStageDir 'omnicanal-sync-server.exe'

Copy-Item -LiteralPath $printSrc -Destination $printDst -Force
Copy-Item -LiteralPath $syncSrc -Destination $syncDst -Force

$printMb = [Math]::Round((Get-Item -LiteralPath $printDst).Length / 1MB, 2)
$syncMb = [Math]::Round((Get-Item -LiteralPath $syncDst).Length / 1MB, 2)

$driveLetter = $rustDir.Substring(0, 1)
$driveAfter = Get-PSDrive -Name $driveLetter -ErrorAction SilentlyContinue
if ($driveAfter -and (($driveAfter.Free / 1GB) -lt 2.0)) {
  Write-Host '==> Ejecutando cargo clean para devolver espacio al disco (< 2.0 GB libres)...' -ForegroundColor DarkYellow
  & cargo clean --manifest-path $manifestPath
}

Write-Host "`nBinarios nativos generados correctamente:" -ForegroundColor Green
Write-Host "  - $printDst ($printMb MB)"
Write-Host "  - $syncDst ($syncMb MB)"
