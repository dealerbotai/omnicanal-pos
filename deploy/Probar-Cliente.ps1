param(
  [string]$Url = 'https://desktop-d7sa38d.tailc35b6f.ts.net',
  [string]$Token = '',
  [int]$TimeoutSec = 15
)

$ErrorActionPreference = 'Continue'

function Write-Tag {
  param([string]$Tag, [string]$Color, [string]$Text, [string]$Detail = '')
  Write-Host ("[{0}] {1}" -f $Tag, $Text) -ForegroundColor $Color
  if ($Detail) { Write-Host ("       {0}" -f $Detail) -ForegroundColor DarkGray }
}

$base = ($Url | Out-String).Trim()
$base = $base.TrimEnd('/')
if ([string]::IsNullOrWhiteSpace($base)) {
  Write-Tag 'FALLA' 'Red' 'URL vacia.'
  exit 1
}

Write-Host ''
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ' PROBADOR DE CONEXION DEL CLIENTE OMNICANAL' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host (" URL   : {0}" -f $base) -ForegroundColor DarkGray
Write-Host (" Token : {0}" -f $(if ([string]::IsNullOrWhiteSpace($Token)) { '(vacio)' } else { '(configurado, no se muestra)' })) -ForegroundColor DarkGray

$uri = $null
try { $uri = [Uri]$base } catch {}
if (-not $uri) {
  Write-Tag 'FALLA' 'Red' 'URL invalida.' 'Ejemplo: https://desktop-d7sa38d.tailc35b6f.ts.net'
  exit 1
}

$port = $uri.Port
if ($port -le 0) { $port = if ($uri.Scheme -eq 'https') { 443 } else { 80 } }

# 1. TCP
$tcpOk = $false
try {
  $client = New-Object System.Net.Sockets.TcpClient
  $iar = $client.BeginConnect($uri.Host, $port, $null, $null)
  $tcpOk = $iar.AsyncWaitHandle.WaitOne([TimeSpan]::FromSeconds(8)) -and $client.Connected
  $client.Close()
} catch { $tcpOk = $false }
if ($tcpOk) {
  Write-Tag 'OK' 'Green' ("TCP {0}:{1} accesible" -f $uri.Host, $port)
} else {
  Write-Tag 'FALLA' 'Red' ("No hay conexion TCP a {0}:{1}" -f $uri.Host, $port) 'Revisa internet/Tailscale y que la URL sea la correcta (sin /api).'
}

# 2. Feed publico
try {
  $r = Invoke-WebRequest -Uri "$base/app-updates/latest.yml" -TimeoutSec $TimeoutSec -UseBasicParsing
  Write-Tag 'OK' 'Green' ("Feed publico responde HTTP {0}" -f $r.StatusCode)
} catch {
  $c = 0; try { $c = [int]$_.Exception.Response.StatusCode } catch {}
  Write-Tag 'AVISO' 'Yellow' ("Feed publico HTTP {0}" -f $c) 'No bloquea la sincronizacion; indica si falta publicar updates.'
}

# 3. Ping protegido
$headers = @{}
if (-not [string]::IsNullOrWhiteSpace($Token)) { $headers['x-bridge-token'] = $Token }
try {
  $ping = Invoke-RestMethod -Uri "$base/api/sync/ping" -Headers $headers -TimeoutSec $TimeoutSec
  if ($ping.mode -eq 'pocketbase') {
    Write-Tag 'OK' 'Green' 'Conectado a PocketBase' ("docs: {0} / empresas: {1}" -f $ping.docsCount, $ping.licensesCount)
  } else {
    Write-Tag 'FALLA' 'Red' ("Servidor incorrecto: mode = {0}" -f $ping.mode) 'En el puerto 4580 debe correr PocketBase, no omnicanal-server.js.'
  }
} catch {
  $c = 0; try { $c = [int]$_.Exception.Response.StatusCode } catch {}
  if ($c -eq 401) {
    Write-Tag 'FALLA' 'Red' 'Token rechazado (HTTP 401)' 'El token de esta terminal no coincide con el del servidor. Copia el token exacto de run-pocketbase.cmd.'
  } elseif ($c -eq 404) {
    Write-Tag 'FALLA' 'Red' 'Ruta /api/sync/ping no existe (HTTP 404)' 'La URL apunta a otro servicio o falta configuracion. Usa la URL de PocketBase sin /api.'
  } else {
    Write-Tag 'FALLA' 'Red' ("No se pudo conectar (HTTP {0})" -f $c) $_.Exception.Message
  }
}

# 4. Licencias
if (-not [string]::IsNullOrWhiteSpace($Token)) {
  try {
    $lic = Invoke-RestMethod -Uri "$base/api/omnicanal/licenses" -Headers $headers -TimeoutSec $TimeoutSec
    Write-Tag 'OK' 'Green' ("Licencias disponibles: {0}" -f @($lic.items).Count)
  } catch {
    $c = 0; try { $c = [int]$_.Exception.Response.StatusCode } catch {}
    Write-Tag 'AVISO' 'Yellow' ("No se pudieron leer licencias (HTTP {0})" -f $c) 'Revisa el token o los hooks de PocketBase.'
  }
}

Write-Host ''
Write-Host 'Sugerencias:' -ForegroundColor Cyan
Write-Host ' - Si NO tienes Tailscale en esta PC, usa la URL de Funnel: https://desktop-d7sa38d.tailc35b6f.ts.net'
Write-Host ' - Si SI tienes Tailscale, puedes usar: http://100.87.226.30:4580'
Write-Host ' - La URL debe ir SIN /api al final.'
Write-Host ' - Si da 401, el token es distinto: usa el de C:\OmnicanalPocketBase\run-pocketbase.cmd en el servidor.'
Write-Host ''
