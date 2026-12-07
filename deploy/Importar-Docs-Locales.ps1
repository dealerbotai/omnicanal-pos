param(
  [Parameter(Mandatory = $true)]
  [string]$DocsJson,
  [string]$DocsPath = 'C:\OmnicanalServer\data\docs.json',
  [string]$TaskName = 'Omnicanal Tailscale Server',
  [switch]$NoRestart
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $DocsJson)) {
  throw ('No existe el archivo de documentos: ' + $DocsJson)
}
$existing = @{}
if (Test-Path -LiteralPath $DocsPath) {
  $rawExisting = Get-Content -LiteralPath $DocsPath -Raw -Encoding UTF8
  if ($rawExisting.Trim()) {
    $parsedExisting = $rawExisting | ConvertFrom-Json
    foreach ($property in $parsedExisting.PSObject.Properties) {
      $existing[$property.Name] = $property.Value
    }
  }
}
$rawIncoming = Get-Content -LiteralPath $DocsJson -Raw -Encoding UTF8
$incoming = $rawIncoming | ConvertFrom-Json
$added = 0
$replaced = 0
$skipped = 0
foreach ($property in $incoming.PSObject.Properties) {
  $uuid = $property.Name
  $newDoc = $property.Value
  $oldDoc = $null
  if ($existing.ContainsKey($uuid)) {
    $oldDoc = $existing[$uuid]
  }
  $shouldWrite = $true
  if ($null -ne $oldDoc) {
    $oldTs = [string]$oldDoc.updated_at
    $newTs = [string]$newDoc.updated_at
    if ($oldTs -ge $newTs) {
      $shouldWrite = $false
    }
  }
  if (-not $shouldWrite) {
    $skipped += 1
    continue
  }
  $docId = [string]$newDoc.doc_id
  foreach ($key in @($existing.Keys)) {
    if ($key -ne $uuid -and [string]$existing[$key].doc_id -eq $docId) {
      $existing.Remove($key)
    }
  }
  $existing[$uuid] = $newDoc
  if ($null -ne $oldDoc) {
    $replaced += 1
  } else {
    $added += 1
  }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (Test-Path -LiteralPath $DocsPath) {
  Copy-Item -LiteralPath $DocsPath -Destination ($DocsPath + '.bak-' + $stamp) -Force
}
$json = $existing | ConvertTo-Json -Depth 100
$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($DocsPath, $json, $encoding)
Write-Host ('Docs: +' + $added + ' nuevos, ' + $replaced + ' reemplazados, ' + $skipped + ' omitidos por fecha')
if (-not $NoRestart) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-ScheduledTask -TaskName $TaskName
  Write-Host ('Servidor reiniciado: ' + $TaskName)
}
