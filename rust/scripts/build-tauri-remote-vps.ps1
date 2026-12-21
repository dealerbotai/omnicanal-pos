# Cross-compila omnicanal-desktop-core (tests en Linux) y omnicanal-pos-tauri.exe (x86_64-pc-windows-msvc)
# usando un VPS Linux remoto para proteger el espacio libre en C:\.
# Configura OMNICANAL_BUILD_HOST y OMNICANAL_BUILD_SSH_KEY en .env.local (ignorado por Git) o por parámetros.
param(
  [string]$SshKey = '',
  [string]$RemoteHost = '',
  [string]$RemoteDir = '/opt/omnicanal-rust-sync/tauri-build',
  [switch]$CleanRemoteCache
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)

$envLocalPath = Join-Path $repoRoot '.env.local'
if (Test-Path -LiteralPath $envLocalPath) {
  Get-Content -LiteralPath $envLocalPath | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line -match '^([^=]+)=(.*)$') {
      $k = $Matches[1].Trim()
      $v = $Matches[2].Trim().Trim("'", '"')
      if (-not [Environment]::GetEnvironmentVariable($k)) {
        [Environment]::SetEnvironmentVariable($k, $v, 'Process')
      }
    }
  }
}

if (-not $RemoteHost) { $RemoteHost = $env:OMNICANAL_BUILD_HOST }
if (-not $SshKey) {
  $SshKey = if ($env:OMNICANAL_BUILD_SSH_KEY) {
    $env:OMNICANAL_BUILD_SSH_KEY
  } else {
    Join-Path $env:USERPROFILE '.ssh\id_ed25519'
  }
}
if (-not $RemoteHost) {
  throw 'Define -RemoteHost o OMNICANAL_BUILD_HOST en .env.local'
}

if (-not (Test-Path -LiteralPath $SshKey)) {
  throw "No se encontró la llave SSH en $SshKey"
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'out\renderer\index.html'))) {
  throw "Falta out\renderer\index.html. Ejecuta primero 'npm run build:web'."
}

Push-Location $repoRoot
$tmpArchive = Join-Path $env:TEMP 'omni-tauri-src.tar.gz'
try {
  Write-Host "==> [1/3] Empaquetando y subiendo fuente Rust, schema.sql, src-tauri y out/renderer a $RemoteHost..." -ForegroundColor Cyan
  & "$env:SystemRoot\System32\tar.exe" -czf $tmpArchive `
    rust/Cargo.toml rust/Cargo.lock rust/schema.sql rust/crates src-tauri out/renderer
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $tmpArchive)) {
    throw 'Falló empaquetado tar.gz local'
  }
  & scp -i $SshKey -o BatchMode=yes $tmpArchive "${RemoteHost}:/tmp/omni-tauri-src.tar.gz"
  if ($LASTEXITCODE -ne 0) {
    throw "Falló scp hacia $RemoteHost"
  }
  Remove-Item -LiteralPath $tmpArchive -Force -ErrorAction SilentlyContinue
  & ssh -i $SshKey -o BatchMode=yes $RemoteHost "mkdir -p $RemoteDir && rm -rf $RemoteDir/rust/crates $RemoteDir/src-tauri/src $RemoteDir/src-tauri/capabilities $RemoteDir/src-tauri/icons $RemoteDir/src-tauri/installer $RemoteDir/out && tar -xzf /tmp/omni-tauri-src.tar.gz -C $RemoteDir && rm -f /tmp/omni-tauri-src.tar.gz"
  if ($LASTEXITCODE -ne 0) {
    throw "Falló extracción en $RemoteHost"
  }

  $remoteScript = @'
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
if [ -f "$HOME/.cargo/env" ]; then . "$HOME/.cargo/env"; fi

if ! command -v lld-link >/dev/null 2>&1 || ! command -v llvm-lib >/dev/null 2>&1; then
  echo "==> Instalando lld / llvm para cargo-xwin..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq lld llvm clang
fi

if ! command -v cargo-xwin >/dev/null 2>&1; then
  echo "==> Descargando cargo-xwin precompilado (x86_64-unknown-linux-musl)..."
  XWIN_URL="$(curl -fsSL https://api.github.com/repos/rust-cross/cargo-xwin/releases/latest | grep -Eo 'https://[^"]+x86_64-unknown-linux-musl\.tar\.gz' | head -n1)"
  curl -fL "$XWIN_URL" -o /tmp/cargo-xwin.tar.gz
  tar -xzf /tmp/cargo-xwin.tar.gz -C "$HOME/.cargo/bin"
  chmod +x "$HOME/.cargo/bin/cargo-xwin"
  rm -f /tmp/cargo-xwin.tar.gz
fi

if ! rustup target list --installed | grep -q 'x86_64-pc-windows-msvc'; then
  echo "==> Agregando target x86_64-pc-windows-msvc..."
  rustup target add x86_64-pc-windows-msvc
fi

cd "__REMOTE_DIR__"
export CARGO_BUILD_JOBS=2

echo "==> Ejecutando pruebas de omnicanal-desktop-core en Linux..."
cargo test --manifest-path rust/Cargo.toml --release -p omnicanal-desktop-core

echo "==> Cross-compilando omnicanal-pos-tauri.exe (x86_64-pc-windows-msvc)..."
touch src-tauri/build.rs
cargo xwin build --manifest-path src-tauri/Cargo.toml --release --target x86_64-pc-windows-msvc --features custom-protocol

ls -lh src-tauri/target/x86_64-pc-windows-msvc/release/omnicanal-pos-tauri.exe
'@
  $remoteScript = $remoteScript.Replace('__REMOTE_DIR__', $RemoteDir).Replace("`r`n", "`n")

  Write-Host '==> [2/3] Ejecutando pruebas Rust y cross-compilación Tauri v2 en el VPS...' -ForegroundColor Cyan
  $remoteScript | & ssh -i $SshKey -o BatchMode=yes $RemoteHost "tr -d '\r' | bash -s"
  if ($LASTEXITCODE -ne 0) {
    throw "Falló la compilación remota en $RemoteHost"
  }

  $binDir = Join-Path $repoRoot 'resources\bin'
  New-Item -ItemType Directory -Path $binDir -Force | Out-Null
  $localExe = Join-Path $binDir 'omnicanal-pos-tauri.exe'

  Write-Host "==> [3/3] Descargando $localExe y limpiando artefactos temporales en el VPS..." -ForegroundColor Cyan
  & scp -i $SshKey -o BatchMode=yes "${RemoteHost}:${RemoteDir}/src-tauri/target/x86_64-pc-windows-msvc/release/omnicanal-pos-tauri.exe" $localExe
  if ($LASTEXITCODE -ne 0) {
    throw 'Falló scp descargando omnicanal-pos-tauri.exe'
  }

  if ($CleanRemoteCache) {
    & ssh -i $SshKey -o BatchMode=yes $RemoteHost "rm -rf ${RemoteDir}/rust/target ${RemoteDir}/src-tauri/target" | Out-Null
  }
  $mb = [Math]::Round((Get-Item -LiteralPath $localExe).Length / 1MB, 2)
  Write-Host "`nEjecutable Tauri v2 nativo descargado: $localExe ($mb MB)" -ForegroundColor Green
} finally {
  Remove-Item -LiteralPath $tmpArchive -Force -ErrorAction SilentlyContinue
  Pop-Location
}
