# Carga o instala de forma idempotente el toolchain portable de Rust (x86_64-pc-windows-gnu)
# + WinLibs MinGW-w64 GCC en user-space (%USERPROFILE%\.cargo\), sin requerir Visual Studio ni UAC.
# Uso en cualquier sesión de PowerShell:
#   . .\rust\scripts\use-rust-env.ps1

$ErrorActionPreference = 'Stop'

$cargoRoot = Join-Path $env:USERPROFILE '.cargo'
$cargoBin = Join-Path $cargoRoot 'bin'
$mingwRoot = Join-Path $cargoRoot 'mingw64'
$mingwBin = Join-Path $mingwRoot 'bin'

if (-not (Test-Path -LiteralPath $cargoRoot)) {
  New-Item -ItemType Directory -Path $cargoRoot -Force | Out-Null
}

# Verificar espacio libre mínimo solo si falta instalar toolchain o MinGW-w64
$cargoExe = Join-Path $cargoBin 'cargo.exe'
$gccExe = Join-Path $mingwBin 'gcc.exe'
$rustupHomeDefault = Join-Path $env:USERPROFILE '.rustup'
$gnuToolchainDefault = Join-Path $rustupHomeDefault 'toolchains\stable-x86_64-pc-windows-gnu'
if ((-not (Test-Path -LiteralPath $cargoExe)) -or (-not (Test-Path -LiteralPath $gccExe)) -or (-not (Test-Path -LiteralPath $gnuToolchainDefault))) {
  $driveLetter = $cargoRoot.Substring(0, 1)
  $drive = Get-PSDrive -Name $driveLetter -ErrorAction SilentlyContinue
  if ($drive) {
    $freeGb = [Math]::Round($drive.Free / 1GB, 2)
    if ($freeGb -lt 2.2) {
      throw "Espacio insuficiente en ${driveLetter}:\ (${freeGb} GB libres; se requieren al menos 2.2 GB para instalar Rust + MinGW-w64). Sugerencia: ejecuta 'npm cache clean --force' y vuelve a correr 'npm run build:rust'."
    }
  }
}

# 1. Instalar rustup + toolchain x86_64-pc-windows-gnu si falta cargo.exe
if (-not (Test-Path -LiteralPath $cargoExe)) {
  Write-Host '[rust-env] Descargando rustup-init.exe (x86_64-pc-windows-gnu)...' -ForegroundColor Cyan
  $rustupInit = Join-Path $env:TEMP 'rustup-init.exe'
  & curl.exe -fsSL 'https://win.rustup.rs/x86_64' -o $rustupInit
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $rustupInit)) {
    throw 'No se pudo descargar rustup-init.exe desde https://win.rustup.rs/x86_64'
  }
  Write-Host '[rust-env] Instalando toolchain stable-x86_64-pc-windows-gnu (minimal)...' -ForegroundColor Cyan
  & $rustupInit -y --default-host x86_64-pc-windows-gnu --default-toolchain stable --profile minimal --no-modify-path
  if ($LASTEXITCODE -ne 0) {
    throw "rustup-init.exe falló con código $LASTEXITCODE"
  }
  Remove-Item -LiteralPath $rustupInit -Force -ErrorAction SilentlyContinue
}

# 2. Instalar WinLibs MinGW-w64 GCC UCRT portable si falta gcc.exe
if (-not (Test-Path -LiteralPath $gccExe)) {
  Write-Host '[rust-env] Consultando última versión portable de WinLibs MinGW-w64 GCC...' -ForegroundColor Cyan
  $release = Invoke-RestMethod `
    -Uri 'https://api.github.com/repos/BrechtSanders/winlibs_mingw/releases/latest' `
    -Headers @{ 'User-Agent' = 'omnicanal-rust-bootstrap' }
  $asset = $release.assets |
    Where-Object { $_.name -match '^winlibs-x86_64-posix-seh-gcc-.*ucrt.*\.zip$' -and $_.name -notmatch 'llvm' } |
    Select-Object -First 1

  if (-not $asset -or -not $asset.browser_download_url) {
    throw 'No se encontró un asset zip x86_64 UCRT GCC en winlibs_mingw/releases/latest'
  }

  $zipPath = Join-Path $env:TEMP 'winlibs-mingw64.zip'
  Write-Host "[rust-env] Descargando $($asset.name)..." -ForegroundColor Cyan
  & curl.exe -fL --retry 3 $asset.browser_download_url -o $zipPath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $zipPath)) {
    throw "Falló la descarga de WinLibs MinGW desde $($asset.browser_download_url)"
  }

  Write-Host "[rust-env] Extrayendo MinGW-w64 en $cargoRoot (usando tar.exe)..." -ForegroundColor Cyan
  & "$env:SystemRoot\System32\tar.exe" -xf $zipPath -C $cargoRoot
  if ($LASTEXITCODE -ne 0) {
    throw "tar.exe falló extrayendo $zipPath con código $LASTEXITCODE"
  }
  Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue

  if (-not (Test-Path -LiteralPath $gccExe)) {
    throw "Se extrajo WinLibs pero no se encontró $gccExe"
  }
}

# 3. Asegurar toolchain gnu instalado y activo por defecto
$rustupExe = Join-Path $cargoBin 'rustup.exe'
if (Test-Path -LiteralPath $rustupExe) {
  $env:RUSTUP_HOME = Join-Path $env:USERPROFILE '.rustup'
  $env:CARGO_HOME = $cargoRoot
  $gnuToolchainDir = Join-Path $env:RUSTUP_HOME 'toolchains\stable-x86_64-pc-windows-gnu'
  $prevErrPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if (-not (Test-Path -LiteralPath $gnuToolchainDir)) {
      Write-Host '[rust-env] Instalando toolchain stable-x86_64-pc-windows-gnu (minimal)...' -ForegroundColor Cyan
      & $rustupExe toolchain install stable-x86_64-pc-windows-gnu --profile minimal
      if ($LASTEXITCODE -ne 0) {
        throw "rustup toolchain install falló con código $LASTEXITCODE"
      }
    }
    & $rustupExe default stable-x86_64-pc-windows-gnu | Out-Null
  } finally {
    $ErrorActionPreference = $prevErrPref
  }
}

# 4. Inyectar en PATH de la sesión actual sin duplicar
$currentEntries = ($env:PATH -split ';') | Where-Object { $_ }
$toPrepend = @()
if ($currentEntries -notcontains $cargoBin) { $toPrepend += $cargoBin }
if ($currentEntries -notcontains $mingwBin) { $toPrepend += $mingwBin }
if ($toPrepend.Count -gt 0) {
  $env:PATH = (($toPrepend -join ';') + ';' + $env:PATH)
}

# 5. Persistir en PATH de usuario de Windows sin duplicar entradas
try {
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $userEntries = @()
  if ($userPath) {
    $userEntries = ($userPath -split ';') | Where-Object { $_.Trim() -ne '' }
  }
  $changed = $false
  if ($userEntries -notcontains $cargoBin) {
    $userEntries += $cargoBin
    $changed = $true
  }
  if ($userEntries -notcontains $mingwBin) {
    $userEntries += $mingwBin
    $changed = $true
  }
  if ($changed) {
    [Environment]::SetEnvironmentVariable('Path', ($userEntries -join ';'), 'User')
  }
} catch {
  Write-Warning "[rust-env] No se pudo actualizar PATH de usuario persistente: $($_.Exception.Message)"
}

# 6. Variables estándar para compilación C embebida (libsqlite3-sys / cc crate)
$env:CC = 'gcc'
$env:AR = 'ar'
$env:RUSTC_LINKER = (Join-Path $mingwBin 'gcc.exe')
