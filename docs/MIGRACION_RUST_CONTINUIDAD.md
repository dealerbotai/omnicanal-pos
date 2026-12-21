# Migración Progresiva a Rust — Documento Maestro de Continuidad Multi-Agente

> **Propósito:** Fuente única de verdad para que cualquier agente de IA o ingeniero pueda retomar exactamente donde se quedó el proceso de migración de **Omnicanal ERP & POS** hacia ejecución nativa en Rust (`omnicanal-sync-server`, `omnicanal-print` y futura migración a Tauri v2), sin perder contexto si se agotan los tokens o cambia de sesión.

---

## 1. Protocolo de Retoma Rápida para Agentes (Checklist de 4 Pasos)

Si estás retomando este proyecto en una nueva sesión o tras un corte de tokens:

1. **Ubicar el hito actual:** Lee la **Tabla de Estado de Hitos (`M0`–`M8`)** en la Sección 2 de este mismo documento y localiza el primer hito marcado como `[~]` (en progreso) o `[ ]` (pendiente).
2. **Cargar el entorno Rust portable:** En cada nueva sesión de PowerShell (las variables de entorno no persisten entre comandos), ejecuta:
   ```powershell
   . .\rust\scripts\use-rust-env.ps1
   ```
   *(Este script es idempotente: instala en user-space `~/.cargo/` si falta algo y configura `PATH`, `CC=gcc` y `AR=ar` para `x86_64-pc-windows-gnu` sin requerir Visual Studio ni elevación UAC).*
3. **Verificar la línea base del último hito `[x]`:**
   - Si `M2`/`M3` están `[x]`: `cargo test --manifest-path rust/Cargo.toml --release --workspace`
   - Si `M4` está `[x]`: `npm run typecheck && npm run smoke:rust`
4. **Ejecutar el siguiente hito y actualizar el checkpoint:**
   - Respeta todas las reglas innegociables de [`AGENTS.md`](../AGENTS.md) (`tenant_id = ?`, ACL, blindaje `is_clearance = 1`, medios puntos `25½`, tenería `±5%`).
   - **Inmediatamente después** de verificar cada hito, edita la tabla de la Sección 2 marcando `[x]`, anotando fecha y artefactos generados antes de pasar al siguiente hito.

---

## 2. Tabla de Estado de Hitos (`M0` a `M8`)

| Hito | Fase | Estado | Alcance y Artefactos Clave | Criterio de Verificación | Fecha / Notas |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **M0** | Fase 1 | `[x]` | Sistema de continuidad multi-agente: `docs/MIGRACION_RUST_CONTINUIDAD.md`, sección 6 en `AGENTS.md` y reglas en `.gitignore`. | Archivos creados y enlazados en `AGENTS.md`. | 2026-12-17 — Checkpoint inicial creado. |
| **M1** | Fase 1 | `[x]` | Toolchain portable user-space en Windows (`rustup` `stable-x86_64-pc-windows-gnu` `rustc 1.100.1` + WinLibs MinGW-w64 `gcc 16.2.0` en `~/.cargo/`) + `rust/scripts/use-rust-env.ps1` y `rust/scripts/build-and-stage.ps1` (`--release` compacto). | `. .\rust\scripts\use-rust-env.ps1; rustc --version; cargo --version; gcc --version` | 2026-12-17 — `rustc 1.100.1` + `gcc 16.2.0` instalados y activos. |
| **M2** | Fase 1 | `[x]` | Workspace `rust/Cargo.toml` + `omnicanal-core` (58 tablas sync, `stable_json`, `doc_id_to_uuid`, reglas dominio) + `omnicanal-print` (FFI Win32 RAW Spooler sin `windows-sys`, TCP `:9100`, `ESC/POS`, `ZPL II`, `TSPL2`) + `resources/bin/omnicanal-print-cli.exe` (`1.18 MB`). | `cargo test --manifest-path rust/Cargo.toml --release -p omnicanal-core -p omnicanal-print` + `.\resources\bin\omnicanal-print-cli.exe --list-printers` | 2026-12-17 — 9/9 tests (`6` core + `3` print) OK; enumeración Win32 Spooler (`4` impresoras) verificada. |
| **M3** | Fase 1 | `[x]` | `server/rust-sync/omnicanal-sync-server.exe` (`4.94 MB`, `Axum` + `Tokio` + SQLite WAL **sharded por `license_key`**, SSE `/api/realtime`, compresión HTTP, `--import-pb-data`, `tests/sync_protocol.rs`) + `server/rust-sync/Instalar-RustSync-Tailscale.ps1`. | `cargo test --manifest-path rust/Cargo.toml --release -p omnicanal-sync-server` | 2026-12-17 — 2/2 tests integración (`full_sync_protocol_*` + `imports_simulated_pocketbase_sqlite_db`) OK. |
| **M4** | Fase 1 | `[x]` | Integración TS/Electron: `directPrint` (`channels-and-reports.contract.ts`, `ipc-channels.ts`, `preload/index.ts`, `direct-print.handler.ts`, `native-print.service.ts`), reconocimiento `engine` Rust en `local-sync-hub.service.ts`, puente Tauri v2 `src/renderer/src/platform/pos-api-bridge.ts`, `npm run build:rust`, `npm run smoke:rust` (`scripts/smoke-rust-phase1.cjs`) y `docs/GUIA_TECNICA_DESARROLLADORES.md`. | `npm run typecheck && npm run smoke:rust` | 2026-12-17 — `typecheck` OK, `electron-vite build` OK, `smoke:rust` `11/11` checks OK (`rust_native_winspool` + `Omnicanal Rust Sync Engine` `26,280` docs). |
| **M5** | Fase 2 (Ola 1) | `[x]` | `rust/crates/omnicanal-desktop-core` + `src-tauri/` (Tauri v2) + auto-bridge `installPosApiBridge` en `src/renderer/src/platform/pos-api-bridge.ts` + `createHashRouter` + `rust/scripts/build-tauri-remote-vps.ps1` (`npm run build:tauri:remote` vía `cargo-xwin`). Comandos nativos: `auth`, `system`, `windowControls`, `licenses`, `sync`, `directPrint`, `ownServer`. | `npm run typecheck && npm run build:tauri:remote` + arranque de `resources/bin/omnicanal-pos-tauri.exe` | 2026-12-17 — `3/3` tests `omnicanal-desktop-core` OK; `omnicanal-pos-tauri.exe` (`11.41 MB`) compilado vía `cargo-xwin`; arranque estable en Windows (`WorkingSet64 = 22.64 MB`). |
| **M6** | Fase 2 (Ola 2) | `[x]` | Portados a `omnicanal-desktop-core` y `src-tauri/src/main.rs` (+54 comandos Tauri; **92** activos): `inventory`, `products` (con medios puntos `0.5` y variantes), `warehouses`, `transfers`, `sessions`, `sales` (con blindaje `is_clearance = 1` + crédito + anulación), `customers`, `suppliers`, `purchases` (auto-alta calzado + EAN-13), `codi` (`api.pey.mx` + modo `demo`). Sync interno `run_sync_internal` sin bloqueo para rol `cashier`. | `npm run typecheck && npm run build:tauri:remote` + arranque de `resources/bin/omnicanal-pos-tauri.exe` | 2026-12-18 — `4/4` tests `omnicanal-desktop-core` (`desktop_core` + `m6_commercial_pos_*`) y `2/2` tests `passwords` OK en Linux; `omnicanal-pos-tauri.exe` (`13.62 MB`) compilado vía `cargo-xwin`; arranque estable en Windows (`HasExited=False`, `WorkingSet64 = 20.34 MB`). |
| **M7** | Fase 2 (Ola 3) | `[x]` | Portados a `omnicanal-desktop-core` y `src-tauri/src/main.rs` (+126 comandos Tauri industriales; **218** activos = `38 + 54 + 126`): `tannery`, `labels`, `hr`, `biometric` (+ servidor LAN `:45890..=45900` + ventana `checador-kiosk`), `technical_sheets` (+ `.xlsx` `parse_workbook`), `production` y `laundry`, más bridge de eventos Tauri en `pos-api-bridge.ts`. | `npm run typecheck && npx electron-vite build && npm run build:tauri:remote` + arranque `resources/bin/omnicanal-pos-tauri.exe` | 2026-12-18 — `5/5` tests `omnicanal-desktop-core` (`2` unit + `3` integración `desktop_core`) OK en Linux; `omnicanal-pos-tauri.exe` (`19.96 MB`) compilado vía `cargo-xwin`; arranque estable en Windows (`HasExited=False`, `WorkingSet64 = 20.89 MB`). |
| **M7a** | Fase 2 (Ola 3) | `[x]` | Portados a Rust: `tannery.rs` (`±5%` `blocked_variance`, aprobación y auto-sync `dm2` -> `production_materials`) y `labels.rs` (4 presets `eskinboots`, motor Query Visual y parser `.qdf` binario). | Tests Tenería `±5%` + Etiquetas QDF OK. | 2026-12-18 — `12 + 6` comandos Tauri activos y validados en `m7_tannery_variance_block_*`. |
| **M7b** | Fase 2 (Ola 3) | `[x]` | Portados a Rust: `hr.rs` (LFT, nóminas, usuarios sistema `scrypt`) y `biometric.rs` (`BiometricRuntimeState`, BAL USB, servidor HTTP/PWA/WebSocket RFC-6455 `:45890..=45900`, firmas `LFT132-HMAC-*` / `OVR-HMAC-*`, kiosk `/checador-ventana`). | Tests RR.HH. + Biometría HMAC/LAN OK. | 2026-12-18 — `14 + 16` comandos Tauri activos y validados en `m7_tannery_variance_block_*`. |
| **M7c** | Fase 2 (Ola 3) | `[x]` | Portados a Rust: `technical_sheets.rs` (costeo BOM/MO/indirectos, `FT-MDL-001`, explosión, `parse_workbook` `.xlsx` ZIP/XML) y `production.rs` (35 comandos planta/semanas/OTs/tarjetas/MRP/vales/CxP/destajos/piochas). | Tests Fichas Técnicas + Producción OK. | 2026-12-18 — `7 + 35` comandos Tauri activos y validados en `m7_tannery_variance_block_*`. |
| **M7d** | Fase 2 (Ola 3) | `[x]` | Portado a Rust: `laundry.rs` (35 comandos máquinas, rentas, ciclos en tienda, órdenes `LAV-*`, insumos, tickets por código de barras y cancelaciones parciales/totales). | Tests Lavandería ciclos/tickets OK. | 2026-12-18 — `35` comandos Tauri activos y validados en `m7_tannery_variance_block_*`. |
| **M8** | Fase 2 (Ola 4) | `[x]` | Portados a `omnicanal-desktop-core` (`channels.rs`, `import.rs`, `export.rs`, `reports.rs`, `audit.rs`, `admin_dashboard.rs`, `tickets.rs`, `assistant.rs`, `updater.rs`, `excel.rs`, `native_dialogs.rs`) y `src-tauri/src/` (`m8_channels.rs`, `m8_platform.rs`, `m8_assistant.rs`, `m8_system.rs`, evento `pos:window:state-changed`), paridad **32/32 familias IPC** (**245/245** canales invoke + `pos_window_startDragging` = **246 comandos Tauri**), `custom-protocol` habilitado, esquema reubicado en `rust/schema.sql`, retiro definitivo de Electron / PocketBase / Supabase (`src/main`, `src/preload`, `electron*`), migración a Vite puro (`vite.config.ts`, `tsconfig.json`), poda de `node_modules` (`635.98 MB` -> `131.35 MB`), `scripts/verify-tauri-ipc-parity.cjs` e instalador nativo NSIS (`src-tauri/installer/omnicanal-pos.nsi` + `rust/scripts/build-nsis-installer.ps1`, `npm run build:installer`). | `npm run verify:tauri:parity && npm run typecheck && npm run build:web && npm run build:tauri:remote && npm run build:installer` + instalación silenciosa `/S /SMOKE` | 2026-12-20 — Corte definitivo de Electron completado (`100%` paridad `0` stubs); **`11/11` tests** `omnicanal-desktop-core` OK; `omnicanal-pos-tauri.exe` (`22.83 MB`) e instalador NSIS **`release/Omnicanal.POS.Setup.0.4.1.exe` (`v0.4.1`, LZMA sólido + WebView2 Bootstrapper embebido + modo USB Offline + `seed-database.db` + `MANUAL_USUARIO.md` + `latest.yml` SHA-512)** verificados con instalación silenciosa y arranque (`HasExited=False`, `WorkingSet64 = 23.64 MB`). |

---

## 3. Especificación Exacta del Protocolo de Red `:4580` (Compatibilidad 100% con Terminales v0.3.5 / v0.3.6)

El servidor `omnicanal-sync-server.exe` **debe mantener compatibilidad de cable al 100%** con el cliente existente en `src/main/services/cloud-sync.service.ts` y `src/main/services/local-sync-hub.service.ts` para que las sucursales actuales operen sin cambios obligatorios.

### 3.1 Autenticación de Token
- Si `--token` / `OMNICANAL_SYNC_TOKEN` está configurado (no vacío), todas las rutas `/api/sync/*`, `/api/omnicanal/*` y `/api/realtime` deben validar la cabecera `x-bridge-token`, `x_bridge_token` o `Authorization: Bearer <token>`.
- Ante token ausente o inválido: responder **HTTP `401`** con `{ "ok": false, "error": "Token de acceso inválido." }`.
- Las rutas públicas `/app-updates/*`, `/botas/*` y `/api/health` **no** exigen token (necesario para Tailscale Funnel, auto-updater e imágenes de catálogo).

### 3.2 Trampa Crítica de Compatibilidad en `/api/sync/ping`
> [!CAUTION]
> En `src/main/services/local-sync-hub.service.ts` (línea ~342), terminales anteriores (v0.3.5 / v0.3.6) comprueban `json?.mode === 'pocketbase'`. Si el servidor devolviera otro valor en `mode`, las cajas viejas caerían al modo `'legacy'` y dejarían de usar `/api/omnicanal/delta` y `/api/omnicanal/batch-push`.
>
> **Regla obligatoria:** `GET /api/sync/ping` **SIEMPRE debe devolver `"mode": "pocketbase"`**, acompañado de `"engine": "Omnicanal Rust Sync Engine (Sharded SQLite WAL)"` y `"nativeRust": true`.

### 3.3 Endpoints del Protocolo
1. `GET /api/sync/ping`:
   ```json
   {
     "ok": true,
     "mode": "pocketbase",
     "engine": "Omnicanal Rust Sync Engine (Sharded SQLite WAL)",
     "nativeRust": true,
     "hostname": "SERVIDOR",
     "docsCount": 0,
     "licensesCount": 0,
     "lastUpdatedAt": "2026-12-17T00:00:00.000Z"
   }
   ```
2. `GET /api/health` (público): `{ "code": 200, "message": "API is healthy.", "engine": "Omnicanal Rust Sync Engine" }`.
3. `GET /api/omnicanal/licenses?licenseKey=&slug=`:
   - Devuelve `{ "ok": true, "items": [{ "licenseKey", "canonicalTenantId", "slug", "lastSeq", "updatedAt", "tenant" }] }`.
4. `GET /api/omnicanal/delta?licenseKey=<KEY>&afterSeq=0&limit=500` (`limit` acotado a `1..=1000`):
   - Lee hasta `limit + 1` filas de `omnicanal_records` con `seq > afterSeq` ordenadas por `seq ASC`.
   - Devuelve `{ "ok": true, "licenseMeta", "remoteLastSeq", "nextSeq", "hasMore", "items": [{ "tableName", "recordId", "isDeleted", "seq", "updatedAt", "row" }] }`.
5. `POST /api/omnicanal/batch-push`:
   - Cuerpo hasta 64 MB: `{ "licenseKey", "canonicalTenantId", "tenant", "items": [{ "tableName", "recordId", "isDeleted", "updatedAt", "row" }] }`.
   - Normaliza `row` con `omnicanal_core::stable_json` (orden lexicográfico recursivo de claves, idéntico a `stableJson` de `omnicanal_sync.pb.js`).
   - Si ya existe `sync_key = "<LICENSE>::<TABLE>::<ID>"` con mismo `is_deleted` y mismo `row_json`, **no** incrementa `seq`.
   - Si cambió o es nuevo, incrementa `seq += 1`, hace `UPSERT`, actualiza `catalog.db` y emite evento SSE `omnicanal_licenses`.
   - Devuelve `{ "ok": true, "licenseKey", "savedCount", "lastSeq" }`.
6. `POST /api/omnicanal/reset-license`:
   - Borra registros del shard de `licenseKey` (y metadata en `catalog.db` si `deleteLicenseMeta == true`, o reinicia `last_seq = 0`), emite SSE y devuelve `{ "ok": true, "deletedCount" }`.
7. `GET /api/realtime` y `POST /api/realtime` (SSE):
   - `GET /api/realtime` envía primero `id: <clientId>\nevent: PB_CONNECT\ndata: {"clientId":"<clientId>"}\n\n` y mantiene heartbeat cada 20s.
   - `POST /api/realtime` recibe `{ "clientId", "subscriptions": [...] }` y responde `204 No Content`.
   - Al actualizar una licencia, envía `event: omnicanal_licenses\ndata: {"action":"update","record":{"license_key":...,"canonical_tenant_id":...,"slug":...,"last_seq":...,"updated_at_iso":...}}\n\n`.

### 3.4 Despliegue en Linux / VPS Temporal (`systemd`)
- **Instalador reutilizable:** [`server/rust-sync/instalar-rust-sync-linux.sh`](../server/rust-sync/instalar-rust-sync-linux.sh) (instala toolchain si falta, ejecuta tests `--release`, compila `/opt/omnicanal-rust-sync/omnicanal-sync-server`, escribe `/etc/omnicanal-rust-sync.env`, habilita `omnicanal-rust-sync.service` y abre el puerto en `ufw`).
- **Nodo temporal activo (2026-12-17):** `http://<VPS_LINUX_TEMPORAL>:4580` (sin token por ahora para pruebas fuera de oficina; `DEFAULT_OWN_SERVER_URL` en el código fuente no se alteró).
- **Operación en el VPS:**
  - Activar token cuando pase a producción: editar `/etc/omnicanal-rust-sync.env` (`OMNICANAL_SYNC_TOKEN=TU_TOKEN`) y ejecutar `systemctl restart omnicanal-rust-sync`.
  - Ver logs / estado: `journalctl -u omnicanal-rust-sync -f` y `systemctl status omnicanal-rust-sync --no-pager`.
  - Migrar datos al servidor de oficina al regresar: copiar `/opt/omnicanal-rust-sync/sync_data/` (`catalog.db` + `shards/*.db`) hacia `C:\OmnicanalRustSync\sync_data\` con el servicio detenido.

---

## 4. Mapa Completo de los 32 Módulos IPC hacia Rust / Tauri v2

Fuente actual: `src/main/ipc/registry.ts` y `src/shared/ipc-channels.ts`. Convención de comandos Tauri en Fase 2: reemplazar `:` por `_` (ej. `pos:sales:create` → `pos_sales_create` usando `src/renderer/src/platform/pos-api-bridge.ts`).

| # | Módulo IPC (`src/main/ipc/*.handler.ts`) | Namespace `PosApi` | Permisos Principales (`src/shared/auth/permissions.ts`) | Hito Destino |
| :-: | :--- | :--- | :--- | :---: |
| 1 | `direct-print.handler.ts` | `directPrint` | `pos.view`, `pos.sale`, `inventory.view` | **M4** (CLI) / **M5** (nativo) |
| 2 | `auth.handler.ts` | `auth` | Público (`login`), `requireAuth()`, `users.view`, `users.manage` | **M5** |
| 3 | `system.handler.ts` | `system` | `requireAuth()`, `config.view`, `config.manage` | **M5** |
| 4 | `window.handler.ts` | `windowControls` | Ventana nativa | **M5** |
| 5 | `licenses.handler.ts` | `licenses` | `licenses.view`, `licenses.manage`, `tenants.manage` | **M5** |
| 6 | `sync.handler.ts` | `sync` | `sync.view`, `sync.run` | **M5** |
| 7 | `products.handler.ts` | `products` | `inventory.view`, `inventory.adjust` | **M6** |
| 8 | `inventory.handler.ts` | `inventory` | `inventory.view`, `inventory.adjust` | **M6** |
| 9 | `warehouses.handler.ts` | `warehouses` | `warehouses.view`, `warehouses.manage` | **M6** |
| 10 | `transfers.handler.ts` | `transfers` | `transfers.view`, `transfers.manage` | **M6** |
| 11 | `sessions.handler.ts` | `sessions` | `cash.view`, `cash.manage` | **M6** |
| 12 | `sales.handler.ts` | `sales` | `pos.sale`, `sales.view`, `sales.void` | **M6** |
| 13 | `customers.handler.ts` | `customers` | `customers.view`, `customers.manage` | **M6** |
| 14 | `suppliers.handler.ts` | `suppliers` | `suppliers.view`, `suppliers.manage` | **M6** |
| 15 | `purchases.handler.ts` | `purchases` | `purchases.view`, `purchases.manage` | **M6** |
| 16 | `codi.handler.ts` | `codi` | `pos.sale`, `config.manage` | **M6** |
| 17 | `production.handler.ts` | `production` | `production.view`, `production.manage` | **M7** |
| 18 | `technical-sheets.handler.ts` | `technicalSheets` | `production.view`, `production.manage` | **M7** |
| 19 | `tannery.handler.ts` | `tannery` | `tannery.view`, `tannery.manage` | **M7** |
| 20 | `laundry.handler.ts` | `laundry` | `laundry.view`, `laundry.manage` | **M7** |
| 21 | `hr.handler.ts` | `hr` | `hr.view`, `hr.manage` | **M7** |
| 22 | `biometric.handler.ts` | `biometric` | `biometrics.view`, `biometrics.manage`, `biometrics.override` | **M7** |
| 23 | `labels.handler.ts` | `labels` | `inventory.view`, `inventory.adjust` | **M7** |
| 24 | `channels.handler.ts` | `channels` | `channels.view`, `channels.manage` | **M8** |
| 25 | `import.handler.ts` | `import` | `import.run` | **M8** |
| 26 | `export.handler.ts` | `exportData` | `reports.export` | **M8** |
| 27 | `reports.handler.ts` | `reports` | `reports.view` | **M8** |
| 28 | `audit.handler.ts` | `audit` | `audit.view` | **M8** |
| 29 | `admin-dashboard.handler.ts` | `adminDashboard` | `admin_dashboard.view` | **M8** |
| 30 | `tickets.handler.ts` | `tickets` | `tickets.create`, `tickets.manage` | **M8** |
| 31 | `assistant.handler.ts` | `assistant` | `requireAuth()`, `config.manage` | **M8** |
| 32 | `updater.handler.ts` | `updater` | `requireAuth()` | **M8** |

*(Nota: Además existe `ownServer.getConfig` en `src/preload/index.ts` / `system.handler.ts` que en Tauri se sirve vía comando `pos_ownServer_getConfig`).*

---

## 5. Invariantes Innegociables al Portar a Rust

1. **Aislamiento Multitenant (`tenant_id = ?`):** Toda query SQL en repositorios Rust debe filtrar explícitamente por `tenant_id = ?` (salvo `system` en consultas globales autorizadas para superadmin).
2. **Control de Acceso (ACL):** Todo comando Tauri debe pasar por un guardia equivalente a `require_auth` / `require_permission` leyendo la sesión activa en memoria antes de tocar SQLite.
3. **Blindaje de Remates (`is_clearance = 1`):** Prohibido aplicar descuentos adicionales (tarifa mayorista, cupón o método de pago) a ítems con `is_clearance = 1`.
4. **Calzado por Medios Puntos:** Soportar incrementos `0.5` formateados como `25½` (`omnicanal_core::domain::format_footwear_size`).
5. **Tenería (`±5%`):** Bloquear en estado `variance_blocked` si el consumo real químico difiere más de `±5%` respecto a la receta hasta aprobación gerencial (`omnicanal_core::domain::evaluate_tannery_variance`).
6. **Compatibilidad `pos.db`:** En Windows, el archivo local histórico vive en `%APPDATA%\eskinboots-pos\pos.db` (`app.setPath('userData', ...)` en `src/main/main.ts` línea 16). Tauri v2 deberá respetar exactamente esa ruta para no perder datos al migrar terminales.
