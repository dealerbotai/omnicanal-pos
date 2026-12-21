# Genera el instalador NSIS de Windows (Omnicanal.POS.Setup.<version>.exe)
# y el manifiesto latest.yml compatible con omnicanal-desktop-core/src/updater.rs.
param(
  [switch]$SkipSeedDb,
  [switch]$RebuildExe,
  [string]$OutputDir = '',
  [string]$SshKey = '',
  [string]$RemoteHost = '',
  [string]$RemoteDir = '/opt/omnicanal-rust-sync/nsis-build'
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
if (-not $OutputDir) {
  $OutputDir = Join-Path $repoRoot 'release'
}

$exePath = Join-Path $repoRoot 'resources\bin\omnicanal-pos-tauri.exe'
$nsiPath = Join-Path $repoRoot 'src-tauri\installer\omnicanal-pos.nsi'
$iconPath = Join-Path $repoRoot 'src-tauri\icons\icon.ico'
$manualPath = Join-Path $repoRoot 'docs\MANUAL_USUARIO.md'
$seedPath = Join-Path $repoRoot 'resources\seed-database.db'
$pkgPath = Join-Path $repoRoot 'package.json'

if ($RebuildExe -or -not (Test-Path -LiteralPath $exePath)) {
  Write-Host '==> Compilando binario nativo Tauri v2 (npm run build)...' -ForegroundColor Cyan
  Push-Location $repoRoot
  try {
    & npm run build
    if ($LASTEXITCODE -ne 0) {
      throw "npm run build falló con código $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

foreach ($req in @($exePath, $nsiPath, $iconPath, $manualPath, $pkgPath)) {
  if (-not (Test-Path -LiteralPath $req)) {
    throw "Falta archivo requerido para generar el instalador: $req"
  }
}

$includeSeed = if ($SkipSeedDb) { '0' } else { '1' }
if ($includeSeed -eq '1' -and -not (Test-Path -LiteralPath $seedPath)) {
  throw "Falta $seedPath (usa -SkipSeedDb si deseas compilar sin catálogo semilla)."
}

$wv2Path = Join-Path $repoRoot 'resources\bin\MicrosoftEdgeWebview2Setup.exe'
if (-not (Test-Path -LiteralPath $wv2Path) -or (Get-Item -LiteralPath $wv2Path).Length -lt 1000000) {
  Write-Host '==> Descargando MicrosoftEdgeWebview2Setup.exe oficial de Microsoft (~1.9 MB)...' -ForegroundColor Cyan
  New-Item -ItemType Directory -Path (Split-Path -Parent $wv2Path) -Force | Out-Null
  & curl.exe -fL 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -o $wv2Path
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $wv2Path) -or (Get-Item -LiteralPath $wv2Path).Length -lt 1000000) {
    throw "No se pudo descargar MicrosoftEdgeWebview2Setup.exe válido en $wv2Path"
  }
}
if (-not (Get-Command Get-AuthenticodeSignature -ErrorAction SilentlyContinue)) {
  $secMod = Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1'
  if (Test-Path -LiteralPath $secMod) {
    Import-Module -Name $secMod -ErrorAction SilentlyContinue
  }
}
if (Get-Command Get-AuthenticodeSignature -ErrorAction SilentlyContinue) {
  $wv2Sig = Get-AuthenticodeSignature -LiteralPath $wv2Path
  if ($wv2Sig.Status -ne 'Valid') {
    throw "Firma Authenticode inválida en ${wv2Path}: $($wv2Sig.Status)"
  }
} elseif (Get-Command pwsh -ErrorAction SilentlyContinue) {
  $sigStatus = & pwsh -NoProfile -Command "(Get-AuthenticodeSignature -LiteralPath '$($wv2Path.Replace("'","''"))').Status"
  if ($LASTEXITCODE -ne 0 -or "$sigStatus".Trim() -ne 'Valid') {
    throw "Firma Authenticode inválida en ${wv2Path}: $sigStatus"
  }
} else {
  throw "No se pudo verificar la firma Authenticode de $wv2Path"
}
Write-Host "    Bootstrapper WebView2 verificado (firma Microsoft válida, $([Math]::Round((Get-Item -LiteralPath $wv2Path).Length / 1MB, 2)) MB)" -ForegroundColor DarkGray

$pkg = Get-Content -LiteralPath $pkgPath -Raw | ConvertFrom-Json
$version = [string]$pkg.version
if (-not $version) {
  throw 'No se encontró el campo "version" en package.json'
}

New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
$installerName = "Omnicanal.POS.Setup.$version.exe"
$outFile = Join-Path $OutputDir $installerName

# Asegurar UTF-8 con BOM en omnicanal-pos.nsi para que NSIS 3.04 (Unicode True) preserve acentos
$nsiBytes = [System.IO.File]::ReadAllBytes($nsiPath)
if ($nsiBytes.Length -lt 3 -or $nsiBytes[0] -ne 0xEF -or $nsiBytes[1] -ne 0xBB -or $nsiBytes[2] -ne 0xBF) {
  $nsiText = [System.IO.File]::ReadAllText($nsiPath, [System.Text.Encoding]::UTF8)
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText($nsiPath, $nsiText, $utf8Bom)
}

function Find-LocalMakensis {
  $cmd = Get-Command makensis -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
    return $cmd.Source
  }
  $candidates = @(
    'C:\Program Files (x86)\NSIS\makensis.exe',
    'C:\Program Files\NSIS\makensis.exe'
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c) { return $c }
  }
  $ebCache = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis'
  if (Test-Path -LiteralPath $ebCache) {
    $hit = Get-ChildItem -LiteralPath $ebCache -Recurse -Filter 'makensis.exe' -ErrorAction SilentlyContinue |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}

$makensis = Find-LocalMakensis
if ($makensis) {
  Write-Host "==> [1/2] Compilando instalador NSIS localmente con $makensis..." -ForegroundColor Cyan
  if ($includeSeed -eq '1') {
    Write-Host '    Incluyendo catálogo semilla: resources\seed-database.db' -ForegroundColor DarkGray
  } else {
    Write-Host '    Modo ligero (-SkipSeedDb): sin resources\seed-database.db' -ForegroundColor DarkGray
  }
  & $makensis '/V3' `
    "/DAPP_VERSION=$version" `
    "/DREPO_ROOT=$repoRoot" `
    "/DOUT_FILE=$outFile" `
    "/DINCLUDE_SEED_DB=$includeSeed" `
    "/DWEBVIEW2_BOOTSTRAPPER=$wv2Path" `
    $nsiPath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $outFile)) {
    throw "makensis falló con código $LASTEXITCODE"
  }
} else {
  if (-not $RemoteHost) {
    throw 'No se encontró makensis.exe local. Define -RemoteHost o OMNICANAL_BUILD_HOST en .env.local para compilar en VPS.'
  }
  if (-not (Test-Path -LiteralPath $SshKey)) {
    throw "No se encontró makensis.exe local ni la llave SSH en $SshKey"
  }
  Write-Host "==> [1/2] No se encontró makensis local; compilando en VPS ($RemoteHost)..." -ForegroundColor Cyan
  $tmpArchive = Join-Path $env:TEMP 'omni-nsis-src.tar.gz'
  $filesToPack = @(
    'src-tauri/installer/omnicanal-pos.nsi',
    'src-tauri/icons/icon.ico',
    'docs/MANUAL_USUARIO.md',
    'resources/bin/omnicanal-pos-tauri.exe',
    'resources/bin/MicrosoftEdgeWebview2Setup.exe'
  )
  if ($includeSeed -eq '1') {
    $filesToPack += 'resources/seed-database.db'
  }
  Push-Location $repoRoot
  try {
    & "$env:SystemRoot\System32\tar.exe" -czf $tmpArchive @filesToPack
    if ($LASTEXITCODE -ne 0) { throw 'Falló tar.gz de insumos NSIS' }
    & scp -i $SshKey -o BatchMode=yes $tmpArchive "${RemoteHost}:/tmp/omni-nsis-src.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw 'Falló scp hacia VPS' }
    $remoteCmd = "set -euo pipefail; rm -rf $RemoteDir && mkdir -p $RemoteDir && tar -xzf /tmp/omni-nsis-src.tar.gz -C $RemoteDir && rm -f /tmp/omni-nsis-src.tar.gz && cd $RemoteDir && makensis -V3 -DAPP_VERSION=$version -DREPO_ROOT=$RemoteDir -DOUT_FILE='$RemoteDir/$installerName' -DINCLUDE_SEED_DB=$includeSeed -DWEBVIEW2_BOOTSTRAPPER='$RemoteDir/resources/bin/MicrosoftEdgeWebview2Setup.exe' src-tauri/installer/omnicanal-pos.nsi"
    & ssh -i $SshKey -o BatchMode=yes $RemoteHost $remoteCmd
    if ($LASTEXITCODE -ne 0) { throw 'Falló makensis remoto en VPS' }
    & scp -i $SshKey -o BatchMode=yes "${RemoteHost}:${RemoteDir}/${installerName}" $outFile
    if ($LASTEXITCODE -ne 0) { throw 'Falló scp descargando instalador' }
    & ssh -i $SshKey -o BatchMode=yes $RemoteHost "rm -rf $RemoteDir" | Out-Null
  } finally {
    Remove-Item -LiteralPath $tmpArchive -Force -ErrorAction SilentlyContinue
    Pop-Location
  }
}

Write-Host '==> [2/2] Generando manifiesto latest.yml (SHA-512 Base64)...' -ForegroundColor Cyan
$fileInfo = Get-Item -LiteralPath $outFile
$sizeBytes = $fileInfo.Length
$sizeMB = [Math]::Round($sizeBytes / 1MB, 2)

$sha512 = [System.Security.Cryptography.SHA512]::Create()
$stream = [System.IO.File]::OpenRead($outFile)
try {
  $hashBytes = $sha512.ComputeHash($stream)
} finally {
  $stream.Dispose()
  $sha512.Dispose()
}
$sha512Base64 = [System.Convert]::ToBase64String($hashBytes)
$releaseDate = [System.DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")

$latestYml = @"
version: $version
files:
  - url: $installerName
    sha512: $sha512Base64
    size: $sizeBytes
path: $installerName
sha512: $sha512Base64
releaseDate: '$releaseDate'
"@

$latestPath = Join-Path $OutputDir 'latest.yml'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($latestPath, $latestYml.Replace("`r`n", "`n"), $utf8NoBom)

Write-Host "`nInstalador NSIS generado correctamente:" -ForegroundColor Green
Write-Host "  - Ejecutable: $outFile ($sizeMB MB | $sizeBytes bytes)"
Write-Host "  - Manifiesto: $latestPath"
Write-Host "  - SHA-512:    $sha512Base64"
