# Servidor Propio en Tailscale (sin Supabase)

Servidor fijo: `100.87.226.30` · Puerto: `4580`

> [!IMPORTANT]
> **El servicio del puerto 4580 para sincronización debe ser PocketBase**, no `omnicanal-server.js`.
> Instálalo con [`server/pocketbase/Instalar-PocketBase-Tailscale.ps1`](../server/pocketbase/Instalar-PocketBase-Tailscale.ps1); crea la tarea `Omnicanal PocketBase Server`, sirve `/api/omnicanal/delta`, `/api/omnicanal/batch-push`, `/api/omnicanal/licenses`, `/app-updates/` y `/botas/`.
> Si `http://100.87.226.30:4580/api/sync/ping` responde `mode: "own_server"`, estás corriendo el servidor viejo y la sincronización fallará con `404` en `/api/omnicanal/delta` y no podrás iniciar sesión en otras terminales.
> Los pasos actualizados están en [`deploy/PASOS-SERVIDOR.txt`](../deploy/PASOS-SERVIDOR.txt).

Ese equipo publica tres cosas por la red privada de Tailscale:

| Servicio | URL | Para qué |
|---|---|---|
| Sincronización de datos | `http://100.87.226.30:4580/api/sync/ping` | Licencias, usuarios, ventas, inventario, etc. (57 tablas) |
| Feed de actualizaciones | `http://100.87.226.30:4580/app-updates/latest.yml` | Auto-updater de Electron |
| Imágenes de catálogo | `http://100.87.226.30:4580/botas/MOD.9239.png` | Fotos de productos |

`100.87.226.30` es una IP **privada de la tailnet**, no una IP pública. Si hay terminales sin cliente Tailscale, publica el mismo servicio con **Tailscale Funnel** y usa la URL `https://<tu-nodo>.<tailnet>.ts.net/` que escribe `C:\OmnicanalPocketBase\FUNNEL-URL.txt`.

Con Funnel activo, configura un token: `/api/sync/*` lo exige; `/app-updates/` y `/botas/` siguen públicos por diseño para que el updater y las fotos funcionen sin credenciales.

Todo el código de Supabase (URL, clave, bucket y MCP) quedó fuera de la aplicación. Los nombres de columnas históricos como `supabase_sync_status` se conservaron solo por compatibilidad con la base de datos local.

---

## 1. Configurar el equipo con Tailscale (`100.87.226.30`)

### 1.1 Verificar Tailscale

En PowerShell, como administrador:

```powershell
tailscale status
tailscale ip -4
```

Debe aparecer `100.87.226.30`. Si no aparece, inicia sesión de nuevo:

```powershell
tailscale login
```

Asegúrate de que Tailscale esté en modo servicio (no " usuario") y con **Allow incoming connections** activado.

### 1.2 Evitar que el equipo se duerma

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /hibernate off
```

Además, en Administrador de dispositivos → Adaptadores de red → interfaz Tailscale → Propiedades → Administración de energía → desmarcar "Permitir que el equipo apague este dispositivo".

### 1.3 Instalar el servidor (PocketBase)

1. Copia las carpetas `deploy` y `server\pocketbase` de este proyecto al equipo (por ejemplo a `C:\OmnicanalSetup`).
2. Abre PowerShell **como administrador** y ejecuta, conservando el token existente:

```powershell
$token = ''
if (Test-Path 'C:\OmnicanalServer\config.json') {
  $token = (Get-Content 'C:\OmnicanalServer\config.json' -Raw | ConvertFrom-Json).token
}
powershell -NoProfile -ExecutionPolicy Bypass `
  -File "C:\OmnicanalSetup\pocketbase\Instalar-PocketBase-Tailscale.ps1" `
  -Token $token
```

3. El script hace todo automáticamente:
   - detiene y elimina las tareas viejas `Omnicanal Tailscale Server` y `Omnicanal Updates Sync`,
   - cierra `omnicanal-server.js` y libera el puerto 4580,
   - instala PocketBase en `C:\OmnicanalPocketBase` (ejecutable, migraciones y hooks),
   - copia `app-updates` y `botas` a `pb_public`,
   - crea la tarea `Omnicanal PocketBase Server` (arranca **al encender el equipo**, como `SYSTEM`, sin login, con reintento automático),
   - abre el puerto 4580 en el firewall,
   - activa Tailscale Funnel y valida que responda `mode: "pocketbase"`.

> **Importante:** no uses `Instalar-Servidor-Tailscale.ps1` para sincronización; ese es el servidor legacy de docs/updates y provoca `404` en `/api/omnicanal/delta`.

> **Reinicio sin intervención:** si el equipo servidor se reinicia, Tailscale en modo servicio se reconecta solo, las reglas de firewall se conservan, Funnel se restaura por haber sido activado con `--bg` y la tarea `Omnicanal PocketBase Server` levanta el puerto 4580 sin que nadie inicie sesión. Para comprobarlo tras un reinicio:
>
> ```powershell
> Get-ScheduledTask -TaskName 'Omnicanal PocketBase Server' | Select-Object State
> Invoke-RestMethod http://100.87.226.30:4580/api/sync/ping
> tailscale funnel status
> ```
>
> Si la tarea no está `Running`, ejecuta `deploy\Verificar-Servidor.cmd -Repair` o vuelve a ejecutar el instalador de PocketBase.

### 1.4 Comprobar que quedó arriba

Desde cualquier otro equipo conectado a Tailscale:

```powershell
Invoke-RestMethod http://100.87.226.30:4580/api/sync/ping
```

Debe responder `ok: true`, `mode: "pocketbase"`, `docsCount` mayor que cero y `licensesCount` con tus empresas.

También puedes abrir en el navegador:

- `http://100.87.226.30:4580/api/sync/ping`
- `http://100.87.226.30:4580/app-updates/latest.yml`
- `http://100.87.226.30:4580/botas/MOD.9239.png`

Logs: `C:\OmnicanalPocketBase\pocketbase.log`. Datos de PocketBase: `C:\OmnicanalPocketBase\pb_data`. URL de Funnel: `C:\OmnicanalPocketBase\FUNNEL-URL.txt`.

### 1.5 Publicar con Tailscale Funnel (terminales sin Tailscale)

Funnel permite que terminales que no tienen instalado Tailscale usen el mismo servidor. Requiere que el nodo tenga MagicDNS, HTTPS y el atributo `funnel` en la política de la tailnet; como Owner/Admin puedes aprobarlo la primera vez desde la consola de Tailscale.

En el servidor, como administrador y en sesión interactiva la primera vez:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy\Configurar-Funnel-Servidor.ps1" -Token "TOKEN_SEGURO"
```

El script ejecuta `tailscale funnel --bg --yes 4580`, reinicia `Omnicanal PocketBase Server` si existe, obtiene el DNS del nodo y escribe `C:\OmnicanalPocketBase\FUNNEL-URL.txt`. Si es la primera activación y Tailscale abre el aviso de aprobación, acéptalo y vuelve a ejecutar el script.

Verificación desde una PC cualquiera:

```powershell
$funnel = (Get-Content 'C:\OmnicanalPocketBase\FUNNEL-URL.txt' -Raw).Trim()
Invoke-WebRequest "$($funnel)api/sync/ping" -Headers @{ 'x-bridge-token' = 'TOKEN_SEGURO' }
Invoke-WebRequest "$($funnel)app-updates/latest.yml"
```

En cada terminal sin Tailscale:

- URL principal: el contenido de `FUNNEL-URL.txt` (termina en `/`).
- Token: el mismo `TOKEN_SEGURO` de `config.json`.

El token viaja en la cabecera `x-bridge-token` o `Authorization: Bearer`. No lo pegues en este documento ni en capturas.

### 1.6 Respaldo por LAN

El instalador ya crea una regla inbound TCP 4580 para la subnet LAN detectada, además de la regla de Tailscale. Si el detector elige otra red, pásala explícitamente:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy\Instalar-Servidor-Tailscale.ps1" -Token "TOKEN_SEGURO" -LanSubnet '192.168.1.0/24'
```

En terminales de la misma LAN, la URL principal puede ser `http://<IP-LAN-del-servidor>:4580`. Para conocerla, ejecuta en el servidor `Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '100.*' }`.

---

## 2. Importante: no dejar el hub de la app en el mismo equipo

Si en el equipo servidor abres la app y la pones como **Hub** en la pantalla de Sincronización, la app intentará ocupar el puerto 4580 y chocará con el servidor. En ese equipo deja el modo **Auto / Sin Puente** (o "Desactivar Puente"). El servidor independiente es el que debe escuchar en 4580 las 24 horas.

En las demás terminales, la URL ya viene fijada en el código (`100.87.226.30:4580`), pero puedes confirmarla en:

**Sincronización → Puente de Datos Local + Tailscale / LAN → Cliente**

- URL principal: `http://100.87.226.30:4580`
- Token: el mismo valor de `config.json` si Funnel o LAN están expuestos; vacío solo en una tailnet estrictamente privada

---

## 3. Publicar una nueva versión

1. En el equipo donde compilas:

```powershell
npm run build:win
```

2. Copia la carpeta `dist` al servidor (por ejemplo a `C:\OmnicanalPocketBase\dist-nueva`).

3. En el servidor, ejecuta `Publicar-Updates.cmd` (o, si prefieres parámetros):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy\Publicar-Updates.ps1" -Source "C:\OmnicanalServer\dist-nueva" -Destination "C:\OmnicanalPocketBase\pb_public\app-updates"
```

El script mantiene `latest.yml` con rutas relativas (`url: Omnicanal POS Setup 0.3.6.exe`), así que el updater las resuelve contra la URL base configurada en cada terminal: Tailscale, Funnel o LAN.

4. Verifica en las terminales: el badge de actualización debe aparecer con la nueva versión. Si no aparece, fuerza "Buscar actualizaciones" desde el sistema.

### Publicación remota sin estar en sitio

El servidor puede bajar automáticamente los assets del último release de GitHub. Una sola vez, en el servidor, ejecuta como administrador `deploy\Instalar-Sync-Updates-Servidor.cmd`. Ejecútalo con `-InstallDir 'C:\OmnicanalPocketBase\pb_public'` para que el worker descargue directo a `pb_public\app-updates` (crea la tarea `Omnicanal Updates Sync` cada 15 min).

Después, desde cualquier lugar, solo publica en `https://github.com/dealerbotai/omnicanal-pos/releases` los tres archivos `latest.yml`, el `.exe` y su `.blockmap`. El servidor los descarga, valida el SHA512 contra `latest.yml`, mantiene las rutas relativas y reemplaza `C:\OmnicanalPocketBase\pb_public\app-updates`. No se necesita Tailscale para publicar, sí para verificar el feed local desde fuera.

Para revisar: `Get-ScheduledTask -TaskName 'Omnicanal Updates Sync'` y `Get-Content 'C:\OmnicanalPocketBase\pb_public\logs\updates-github-sync.log' -Tail 10`.

Para instalar imágenes nuevas, copia los PNG directamente en `C:\OmnicanalPocketBase\pb_public\botas` con el nombre `MOD.XXXX.png`, y luego en Inventario ejecuta "Sincronizar fotos con la carpeta del Servidor Propio".

---

## 4. Trabajar desde casa

Mientras la PC de `100.87.226.30` siga encendida, con Tailscale conectado y el servicio arriba:

- tus terminales con Tailscale sincronizan contra la misma IP privada,
- las terminales sin Tailscale usan la URL de `FUNNEL-URL.txt` con el mismo token,
- las terminales en la misma LAN pueden usar la IP LAN del servidor,
- las actualizaciones se descargan desde el mismo servidor,
- las fotos del catálogo se sirven desde el mismo servidor.

Checklist rápido antes de salir:

```powershell
tailscale status
Invoke-RestMethod http://100.87.226.30:4580/api/sync/ping
Get-ScheduledTask -TaskName 'Omnicanal Tailscale Server' | Select-Object State
tailscale funnel status
Get-NetFirewallRule -DisplayName 'Omnicanal Servidor Propio*' | Select-Object DisplayName,Enabled
```

Los cinco deben estar: conectado, `ok: true`, `Running`, Funnel con `4580 -> 127.0.0.1:4580`, reglas `Enabled = True`.

> Tras un reinicio del servidor no hace falta iniciar sesión: la tarea corre como `SYSTEM` con disparador `AtStartup`, Tailscale vuelve a conectar y Funnel se restaura solo. Si el estado de la tarea no es `Running`, revisa que Tailscale esté en **modo servicio** y vuelve a ejecutar el instalador como administrador.

### Verificación de un clic

En el servidor, ejecuta `deploy\Verificar-Servidor.cmd` (o `powershell -File deploy\Verificar-Servidor.ps1`). Revisa la tarea `Omnicanal PocketBase Server`, el ejecutable y hooks, el ping local (`mode: "pocketbase"`), las rutas `/api/omnicanal/delta` y `/licenses`, el feed de updates, Tailscale, Funnel, firewall, token y ping público. Devuelve `RESULTADO: TODO OK` o el detalle de cada `[FALLA]`.

Si el ping local falla (por ejemplo, Funnel responde `502`), ejecuta `deploy\Verificar-Servidor.cmd -Repair`: intenta iniciar la tarea `Omnicanal PocketBase Server` y, si no arranca, levanta `run-pocketbase.cmd` en segundo plano; después repite las pruebas. Para que el arranque tras reinicio quede permanente, asegúrate de haber reejecutado una vez el instalador de PocketBase.

Para diagnosticar una terminal, ejecuta `deploy\Probar-Cliente.cmd -Url "https://<nodo>.ts.net" -Token "<token>"`: valida TCP, feed, ping protegido y licencias, y distingue entre red, token incorrecto y servidor equivocado.

### Si algo falla desde casa

| Síntoma | Revisar |
|---|---|
| `OFFLINE` en el POS | `tailscale status` en la terminal; debe ver al equipo `100.87.226.30` |
| Ping falla | que la PC servidor no esté en suspensión y que la tarea programada esté `Running` |
| Actualización no aparece | `http://100.87.226.30:4580/app-updates/latest.yml` debe responder 200 |
| Imágenes no cargan | archivo presente en `C:\OmnicanalPocketBase\pb_public\botas` y URL configurada en Inventario |
| Error 401 | token del servidor y token configurado en el cliente deben coincidir |
| Funnel no responde | `tailscale funnel status`, HTTPS/MagicDNS y aprobación inicial de Funnel |
| LAN no responde | `Get-NetFirewallRule -DisplayName 'Omnicanal Servidor Propio LAN*'` y usar la IP LAN correcta |
