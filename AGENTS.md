# AGENTS.md — Omnicanal ERP & POS (admas)

Este archivo define las reglas innegociables de arquitectura, seguridad y negocio que todo agente de IA debe respetar al analizar, diseñar o modificar este repositorio.

## 1. Stack y Arquitectura Core
- **Paradigma:** Local-First / Offline-First. Toda operación transaccional (POS, inventario, cajas, compras, producción, tenería, checador y tickets) ocurre primero contra SQLite local (`pos.db` con `rusqlite` en modo WAL en `%APPDATA%\eskinboots-pos\pos.db`).
- **Stack Principal:** Tauri v2 (`src-tauri/` + Rust `omnicanal-desktop-core`) · React 18 · Vite 8 · TypeScript 5 · SQLite (`rusqlite` bundled WAL) · Tailwind CSS 3 (Tokens Kusanali) · TanStack React Query 5.
- **Arquitectura Modular (Ports & IPC Tauri v2):**
  - Contratos segregados (ISP) en `src/shared/types/contracts/*.contract.ts` (fachada en `src/shared/types/pos-api.ts` y puente automático `window.posApi` en `src/renderer/src/platform/pos-api-bridge.ts`).
  - Lógica de dominio pura en `src/shared/domain/` (frontend) y `rust/crates/omnicanal-core/` (backend).
  - Motor de persistencia y negocio en `rust/crates/omnicanal-desktop-core/src/*.rs` con `rust/schema.sql`.
  - Comandos Tauri v2 (`#[tauri::command]`) en `src-tauri/src/` (`246` comandos registrados con paridad `32/32` familias IPC).
  - Carga diferida (`React.lazy`) en `src/renderer/src/app/router.tsx`.
- **Zero Local Heavy AI:** Prohibido integrar modelos locales pesados (como Ollama). El copiloto `OmniAsistente` (`rust/crates/omnicanal-desktop-core/src/assistant.rs`) usa exclusivamente APIs cloud ligeras (`Groq LPU` / `Gemini` REST) y motor determinista `offline_local` sobre SQLite.

## 2. Sincronización e Infraestructura (Sin Supabase ni PocketBase)
- **Servidor Propio en Rust:** La sincronización multi-terminal (58 tablas vía `sync_queue` / `SYNC_TABLES_ORDERED`), el feed de auto-actualizaciones (`app-updates/latest.yml`) y las imágenes de catálogo (`/botas/`) corren sobre `omnicanal-sync-server` en Rust (`Axum` + SQLite WAL sharded) con cabecera `x-bridge-token`.
- **Sin Supabase ni Electron:** Supabase, PocketBase y Electron fueron retirados del proyecto. No agregues SDKs, URLs, buckets ni llamadas a Supabase, ni dependencias de Electron. Conserva nombres de columnas legadas (ej. `supabase_sync_status`) únicamente por compatibilidad con el esquema SQLite existente.

## 3. Reglas de Oro de Seguridad y Datos
1. **Aislamiento Multitenant Obligatorio (`tenant_id`):** TODA consulta SQL (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) en módulos de `omnicanal-desktop-core` DEBE filtrar explícitamente por `tenant_id = ?`, incluso cuando se busque por `id` primario (salvo ámbitos `superadmin` explícitos).
2. **Control de Acceso (ACL):** Todo comando Tauri (`#[tauri::command]`) debe validar permisos mediante `require_permission(...)` o `require_auth()` antes de ejecutar lógica o tocar SQLite.
3. **Migraciones Idempotentes:** Cualquier cambio en `rust/schema.sql` debe tener su migración segura e idempotente correspondiente en `rust/crates/omnicanal-desktop-core/src/db.rs` (ej. `add_column_if_missing`).
4. **Identificadores Offline-Safe:** Para registros creados sin conexión (tickets, folios), usa UUIDs o sufijos aleatorios en lugar de contadores secuenciales locales que colisionen al sincronizar.

## 4. Reglas de Negocio Innegociables
- **Blindaje de Remates (`is_clearance = 1`):** Si un producto o variante está en remate (`is_clearance = 1` con `clearance_price`), queda **estrictamente prohibido** aplicar cualquier otro descuento adicional (ni tarifa mayorista, ni cupones, ni descuentos por método de pago).
- **Calzado por Medios Puntos:** Las corridas y tallas soportan medios puntos (`0.5`, ej. `10` a `32` formateados como `25½`) y atributos técnicos (`material_upper`, `material_lining`, `material_sole`, `style_code`, `size_range`).
- **Tenería (`±5%` Variación):** Si el consumo químico real de un lote de curtido varía más de `±5%` respecto a la receta (`bakers_percentage`), el lote debe bloquearse en estado `blocked_variance` / `variance_blocked` hasta autorización gerencial.

## 5. Flujo de Trabajo y Verificación
- **Documentación de Referencia:** Consulta los detalles técnicos y funcionales en `docs/` (especificación web, guía de arquitectura y configuración de servidor Tailscale). Si modificas módulos, tablas o flujos, mantén actualizada la documentación en `docs/`.
- **Validación Obligatoria:** Antes de dar por terminada cualquier tarea de código, ejecuta siempre `npm run verify:tauri:parity && npm run typecheck && npm run build:web` (y `npm run build:tauri:remote` para correr las pruebas Rust y recompilar `resources/bin/omnicanal-pos-tauri.exe`).

## 6. Arquitectura Nativa Rust (Continuidad Multi-Agente)
- El workspace nativo en Rust vive en `rust/` (`omnicanal-core`, `omnicanal-print`, `omnicanal-print-cli`, `omnicanal-sync-server`, `omnicanal-desktop-core`) y el shell desktop en `src-tauri/`. El historial vivo de hitos (`M0`–`M8`, completados al 100% con corte definitivo de Electron) reside en `docs/MIGRACION_RUST_CONTINUIDAD.md`.
- Para compilar localmente los binarios CLI/Sync en Windows usa `. .\rust\scripts\use-rust-env.ps1`; para las pruebas Linux de `omnicanal-desktop-core` y cross-compilación de `omnicanal-pos-tauri.exe` usa `npm run build:tauri:remote`.
