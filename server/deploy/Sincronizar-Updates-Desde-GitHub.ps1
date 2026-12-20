param(
  [string]$Repo = 'dealerbotai/omnicanal-pos',
  [string]$Tag = 'latest',
  [string]$Destination = 'C:\OmnicanalServer\app-updates',
  [string]$PublicUrl = 'http://100.87.226.30:4580',
  [string]$LogPath = 'C:\OmnicanalServer\logs\updates-github-sync.log'
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Write-Log {
  param([string]$Message)
  $line = '[{0}] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Message
  Write-Host $line
  Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
}

function Get-FirstMatch {
  param([string]$Text, [string]$Pattern)
  foreach ($line in ($Text -split '\r?\n')) {
    if ($line -match $Pattern) { return $Matches[1] }
  }
  return ''
}

function Download-File {
  param([string]$Url, [string]$OutFile)
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      Invoke-WebRequest -Uri $Url -OutFile $OutFile -UseBasicParsing -TimeoutSec 300 -MaximumRedirection 10
      return
    } catch {
      if ($attempt -eq 3) { throw }
      Start-Sleep -Seconds (3 * $attempt)
    }
  }
}

$logDir = Split-Path -Parent $LogPath
if ($logDir -and -not (Test-Path -LiteralPath $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

$feed = "$($PublicUrl.TrimEnd('/'))/app-updates/"
$base = "https://github.com/$Repo/releases/$Tag/download"
$staging = Join-Path $Destination ('.staging-' + [guid]::NewGuid().ToString('N').Substring(0, 8))

New-Item -ItemType Directory -Path $Destination -Force | Out-Null
New-Item -ItemType Directory -Path $staging -Force | Out-Null

try {
  $latestPath = Join-Path $staging 'latest.yml'
  Download-File "$base/latest.yml" $latestPath
  $text = Get-Content -LiteralPath $latestPath -Raw

  $version = (Get-FirstMatch $text '^version:\s*(.+)$').Trim()
  $exeUrl = (Get-FirstMatch $text '^\s*-\s*url:\s*(.+)$').Trim().Trim("'", '"')
  $sha512 = (Get-FirstMatch $text '^sha512:\s*(\S+)').Trim()
  $sizeRaw = (Get-FirstMatch $text '^\s*size:\s*(\d+)').Trim()

  if (-not $version -or -not $exeUrl -or -not $sha512 -or -not $sizeRaw) {
    throw 'Invalid latest.yml: version, url, sha512 or size missing.'
  }

  $assetName = [IO.Path]::GetFileName($exeUrl)
  $blockName = "$assetName.blockmap"
  $expectedSize = [int64]$sizeRaw

  $currentLatest = Join-Path $Destination 'latest.yml'
  $currentExe = Join-Path $Destination $assetName
  if ((Test-Path -LiteralPath $currentLatest) -and (Test-Path -LiteralPath $currentExe)) {
    $curText = Get-Content -LiteralPath $currentLatest -Raw
    $curVer = (Get-FirstMatch $curText '^version:\s*(.+)$').Trim()
    $curSha = (Get-FirstMatch $curText '^sha512:\s*(\S+)').Trim()
    if ($curVer -eq $version -and $curSha -eq $sha512 -and (Get-Item -LiteralPath $currentExe).Length -eq $expectedSize) {
      Write-Log "Feed already up to date ($version - $assetName)."
      return
    }
  }

  $exePath = Join-Path $staging $assetName
  $blockPath = Join-Path $staging $blockName

  Download-File "$base/$assetName" $exePath
  try {
    Download-File "$base/$blockName" $blockPath
  } catch {
    Write-Log "Sin archivo opcional $blockName (instalador NSIS compacto)."
  }

  $actualSize = (Get-Item -LiteralPath $exePath).Length
  if ($actualSize -ne $expectedSize) {
    throw "Size mismatch for $assetName. Expected $expectedSize, got $actualSize."
  }

  $sha = [Security.Cryptography.SHA512]::Create()
  $stream = [IO.File]::OpenRead($exePath)
  try { $hashBytes = $sha.ComputeHash($stream) }
  finally { $stream.Dispose(); $sha.Dispose() }
  $actualHash = [Convert]::ToBase64String($hashBytes)
  if ($actualHash -ne $sha512) {
    throw "SHA512 mismatch for $assetName."
  }

  $rewritten = [regex]::Replace(
    $text,
    '(?m)^(\s*(?:-\s*)?(?:url|path):)\s*.+$',
    ('${1} ' + $assetName)
  )
  $utf8NoBom = New-Object Text.UTF8Encoding($false)
  [IO.File]::WriteAllText((Join-Path $staging 'latest.yml'), $rewritten, $utf8NoBom)

  Move-Item -LiteralPath $exePath -Destination (Join-Path $Destination $assetName) -Force
  if (Test-Path -LiteralPath $blockPath) {
    Move-Item -LiteralPath $blockPath -Destination (Join-Path $Destination $blockName) -Force
  }
  Move-Item -LiteralPath (Join-Path $staging 'latest.yml') -Destination (Join-Path $Destination 'latest.yml') -Force

  Write-Log "Feed updated to version $version ($assetName)."
  Write-Log "Verify with any base URL: $PublicUrl/app-updates/latest.yml (asset URLs are relative)"
} catch {
  Write-Log ("ERROR: " + $_.Exception.Message)
  throw
} finally {
  if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
  }
}
