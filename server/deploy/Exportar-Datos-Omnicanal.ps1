param(
  [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot),
  [string]$PackageRoot = (Join-Path (Split-Path -Parent $PSScriptRoot) 'backup'),
  [string]$SupabaseUrl = 'https://hclzsiinpxvyurhqkzei.supabase.co',
  [string]$SupabaseKey = $env:SUPABASE_ANON_KEY,
  [string]$Bucket = 'botas',
  [string]$SqliteDir = (Join-Path $env:APPDATA 'eskinboots-pos'),
  [string]$NodePath = '',
  [string]$PublicUrl = 'http://100.87.226.30:4580',
  [switch]$SkipSupabase,
  [switch]$AllowAppOpen
)

$ErrorActionPreference = 'Stop'

function Write-Step($message) {
  Write-Host "`n==> $message" -ForegroundColor Cyan
}

function Rewrite-LatestYaml([string]$text, [string]$feed) {
  return $text `
    -replace 'https://[^/\s]+\.supabase\.co/storage/v1/object/public/app-updates/', '' `
    -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/download/v?[^/\s]+/', '' `
    -replace 'https://github\.com/dealerbotai/omnicanal-pos/releases/latest/download/', '' `
    -replace '(?m)^(url|path):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2' `
    -replace '(?m)^(\s*-\s*url):\s*https?://.+/([^/\r\n]+)\s*$', '$1: $2'
}

$running = Get-Process | Where-Object {
  $_.ProcessName -match 'electron|omnicanal|eskinboots' -and $_.ProcessName -notmatch 'powershell|pwsh'
}
if ($running -and -not $AllowAppOpen) {
  throw "Cierra Omnicanal antes de exportar (procesos: $(($running.ProcessName | Select-Object -Unique) -join ', '))."
}

$node = $NodePath
if (-not $node) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCommand) { throw 'Node.js no está disponible.' }
  $node = $nodeCommand.Source
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$package = Join-Path $PackageRoot "paquete-tailscale-$stamp"
$dirs = @('', 'server', 'deploy', 'db\userData', 'db\project', 'db\schema', 'data', 'botas', 'app-updates', '_updates-source')
foreach ($dir in $dirs) {
  New-Item -ItemType Directory -Force -Path (Join-Path $package $dir) | Out-Null
}

Write-Step "Creando paquete en $package"

foreach ($name in @('omnicanal-server.js', 'migrate-from-supabase.js')) {
  $origin = Join-Path $ProjectRoot "server\$name"
  if (Test-Path -LiteralPath $origin) {
    Copy-Item -LiteralPath $origin -Destination (Join-Path $package "server\$name") -Force
  }
}
$migrateSource = Join-Path $ProjectRoot 'server\migrate-from-supabase.js'
if (Test-Path -LiteralPath $migrateSource) {
  Copy-Item -LiteralPath $migrateSource -Destination (Join-Path $package 'migrate-from-supabase.js') -Force
}

foreach ($name in @('Instalar-Servidor-Tailscale.ps1', 'Instalar-Servidor-Tailscale.cmd', 'Instalar-Desde-Paquete.cmd', 'Publicar-Updates.ps1', 'Publicar-Updates.cmd')) {
  $origin = Join-Path $ProjectRoot "deploy\$name"
  if (Test-Path -LiteralPath $origin) {
    Copy-Item -LiteralPath $origin -Destination (Join-Path $package "deploy\$name") -Force
  }
}

Write-Step 'Copiando SQLite'
foreach ($name in @('pos.db', 'pos.db-wal', 'pos.db-shm')) {
  $origin = Join-Path $SqliteDir $name
  if (Test-Path -LiteralPath $origin) {
    Copy-Item -LiteralPath $origin -Destination (Join-Path $package "db\userData\$name") -Force
  }
}
$projectDb = Join-Path $ProjectRoot 'pos.db'
if (Test-Path -LiteralPath $projectDb) {
  Copy-Item -LiteralPath $projectDb -Destination (Join-Path $package 'db\project\pos.db') -Force
}
foreach ($name in @('schema.sql', 'client.ts')) {
  $origin = Join-Path $ProjectRoot "src\main\db\$name"
  if (Test-Path -LiteralPath $origin) {
    Copy-Item -LiteralPath $origin -Destination (Join-Path $package "db\schema\$name") -Force
  }
}

Write-Step 'Preparando updates de la última versión'
$distDir = Join-Path $ProjectRoot 'dist'
$latestSource = Join-Path $distDir 'latest.yml'
if (Test-Path -LiteralPath $latestSource) {
  $latestText = Get-Content -LiteralPath $latestSource -Raw
  Copy-Item -LiteralPath $latestSource -Destination (Join-Path $package '_updates-source\latest.yml') -Force
  $match = [regex]::Match($latestText, '(?m)^path:\s*(.+)$')
  if ($match.Success) {
    $exeName = $match.Groups[1].Value.Trim()
    $exeSource = Join-Path $distDir $exeName
    if (Test-Path -LiteralPath $exeSource) {
      Copy-Item -LiteralPath $exeSource -Destination (Join-Path $package "_updates-source\$exeName") -Force
      $blockmap = "$exeSource.blockmap"
      if (Test-Path -LiteralPath $blockmap) {
        Copy-Item -LiteralPath $blockmap -Destination (Join-Path $package "_updates-source\$exeName.blockmap") -Force
      }
    }
  }
}

if ($SkipSupabase) {
  Write-Host 'Exportación desde Supabase omitida (-SkipSupabase).' -ForegroundColor Yellow
  $staged = Join-Path $package '_updates-source'
  foreach ($name in @('latest.yml')) {
    $origin = Join-Path $staged $name
    if (Test-Path -LiteralPath $origin) {
      Copy-Item -LiteralPath $origin -Destination (Join-Path $package "app-updates\$name") -Force
    }
  }
  Get-ChildItem -LiteralPath $staged -File | Where-Object { $_.Extension -in @('.exe', '.blockmap') } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $package "app-updates\$($_.Name)") -Force
  }
  $latestTarget = Join-Path $package 'app-updates\latest.yml'
  if (Test-Path -LiteralPath $latestTarget) {
    $text = Get-Content -LiteralPath $latestTarget -Raw
    Set-Content -LiteralPath $latestTarget -Value (Rewrite-LatestYaml $text "$PublicUrl/app-updates/") -Encoding UTF8 -NoNewline
  }
} else {
  if (-not $SupabaseKey) {
    $installer = Join-Path $ProjectRoot 'deploy\Instalar-Servidor-Tailscale.ps1'
    if (Test-Path -LiteralPath $installer) {
      $keyMatch = [regex]::Match((Get-Content -LiteralPath $installer -Raw), '\[string\]\$SupabaseKey\s*=\s*''([^'']+)''')
      if ($keyMatch.Success) { $SupabaseKey = $keyMatch.Groups[1].Value }
    }
  }
  if (-not $SupabaseKey) {
    throw 'Falta la clave de Supabase. Pásala con -SupabaseKey o define SUPABASE_ANON_KEY.'
  }
  Write-Step 'Exportando documentos, imágenes y updates desde Supabase'
  & $node (Join-Path $package 'migrate-from-supabase.js') `
    --supabase-url $SupabaseUrl `
    --supabase-key $SupabaseKey `
    --public-url $PublicUrl `
    --bucket $Bucket `
    --updates-source (Join-Path $package '_updates-source')
}

Write-Step 'Generando manifiesto'
$manifest = @()
Get-ChildItem -LiteralPath $package -Recurse -File | ForEach-Object {
  $relative = $_.FullName.Substring($package.Length + 1)
  $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
  $manifest += [pscustomobject]@{ path = $relative; length = $_.Length; sha256 = $hash }
}
$manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $package 'manifest.json') -Encoding UTF8

@(
  'PAQUETE DE DATOS OMNICANAL PARA LA MAQUINA TAILSCALE',
  '',
  "Creado: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
  "URL publica esperada: $PublicUrl",
  '',
  'Pasos en la maquina con Tailscale:',
  '1) Copia esta carpeta completa (por USB o por Tailscale).',
  '2) Clic derecho en deploy\Instalar-Desde-Paquete.cmd -> Ejecutar como administrador.',
  '3) El script restaura docs, imagenes, updates y backups de SQLite, crea la tarea programada y abre el puerto 4580.',
  '4) Verifica: ' + $PublicUrl + '/api/sync/ping',
  '',
  'No ejecutar el exportador con la app abierta.'
) | Set-Content -LiteralPath (Join-Path $package 'LEEME.txt') -Encoding UTF8

$total = (Get-ChildItem -LiteralPath $package -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host "`nPaquete listo: $package" -ForegroundColor Green
Write-Host "Tamano: $([math]::Round($total / 1GB, 2)) GB" -ForegroundColor Green
