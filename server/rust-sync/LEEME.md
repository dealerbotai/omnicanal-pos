# Omnicanal Rust Sync Server (`:4580`)

Reemplazo nativo de alto rendimiento para el motor PocketBase + `omnicanal_sync.pb.js` sobre Tailscale / LAN o VPS Linux.

## Ventajas clave
- **Sharding por `license_key`:** `catalog.db` + `sync_data/shards/<LICENCIA>.db` en SQLite WAL independiente; una empresa nunca bloquea la escritura de otra.
- **Compatibilidad 100% de cable:** Mantiene exactamente `/api/sync/ping`, `/api/omnicanal/licenses`, `/api/omnicanal/delta`, `/api/omnicanal/batch-push`, `/api/omnicanal/reset-license`, SSE `/api/realtime`, `/app-updates/` y `/botas/`.
- **Migración automática sin pérdida (Windows):** `Instalar-RustSync-Tailscale.ps1` importa automáticamente `C:\OmnicanalPocketBase\pb_data\data.db` en el primer arranque conservando todos los `seq`.

## Compilación en el repositorio (Windows)
```powershell
npm run build:rust
```
Genera `server\rust-sync\omnicanal-sync-server.exe`.

## Instalación en el servidor Windows Tailscale (`100.87.226.30`)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server\rust-sync\Instalar-RustSync-Tailscale.ps1 -Token "TU_TOKEN"
```

## Despliegue en VPS Linux (`systemd`)
El script [instalar-rust-sync-linux.sh](./instalar-rust-sync-linux.sh) compila `omnicanal-sync-server` en Linux, ejecuta los tests en `--release`, instala el binario en `/opt/omnicanal-rust-sync/omnicanal-sync-server`, registra `omnicanal-rust-sync.service` y abre el puerto en `ufw`.

```bash
# Sin token (solo pruebas temporales)
FORCE_ENV=1 PORT=4580 TOKEN="" bash /opt/omnicanal-rust-sync/src/server/rust-sync/instalar-rust-sync-linux.sh

# Con token recomendado para producción
FORCE_ENV=1 PORT=4580 TOKEN="TU_TOKEN" bash /opt/omnicanal-rust-sync/src/server/rust-sync/instalar-rust-sync-linux.sh
```

### Operaciones rápidas en Linux
- **Activar o cambiar token:** edita `/etc/omnicanal-rust-sync.env` (`OMNICANAL_SYNC_TOKEN=...`) y reinicia con `systemctl restart omnicanal-rust-sync`.
- **Ver logs en vivo:** `journalctl -u omnicanal-rust-sync -f`
- **Estado del servicio:** `systemctl status omnicanal-rust-sync --no-pager`
