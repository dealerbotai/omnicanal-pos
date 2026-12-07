# AGENTS.md — Omnicanal ERP & POS (admas)

Este archivo define las reglas innegociables de arquitectura, seguridad y negocio que todo agente de IA debe respetar al analizar, diseñar o modificar este repositorio.

## 1. Stack y Arquitectura Core
- **Paradigma:** Local-First / Offline-First. Toda operación transaccional (POS, inventario, cajas, compras, producción, tenería, checador y tickets) ocurre primero contra SQLite local (`pos.db` con `better-sqlite3` en modo WAL) en `app.getPath('userData')`.
- **Stack Principal:** Electron 33 (`electron-vite`) · React 18 · TypeScript 5 · SQLite (`better-sqlite3`) · Tailwind CSS 3 (Tokens Kusanali) · TanStack React Query 5.
- **Arquitectura Modular SOLID (Ports & Adapters):**
  - Contratos segregados (ISP) en `src/shared/types/contracts/*.contract.ts` (fachada en `pos-api.ts`).
  - Lógica de dominio pura sin SQL ni Electron en `src/shared/domain/`.
  - Puertos de persistencia en `src/main/core/persistence/ports/` y adaptadores SQLite en `src/main/db/providers/sqlite/`.
  - Handlers IPC declarativos con `registerModularIpcHandler` en `src/main/ipc/*.handler.ts`.
  - Carga diferida (`React.lazy`) en `src/renderer/src/app/router.tsx`.
- **Zero Local Heavy AI:** Prohibido integrar modelos locales pesados (como Ollama). El copiloto `OmniAsistente` usa exclusivamente APIs cloud ligeras (`Groq LPU` / `Gemini`) y motor determinista `offline_local` sobre SQLite.

## 2. Sincronización e Infraestructura (Sin Supabase)
- **Servidor Propio:** La sincronización multi-terminal (57 tablas vía `sync_queue` / `SYNC_TABLES_ORDERED`), el feed de auto-actualizaciones (`app-updates/latest.yml`) y las imágenes de catálogo (`/botas/`) corren sobre el servidor propio en Tailscale (`100.87.226.30:4580` o URL de Tailscale Funnel con cabecera `x-bridge-token`) y PocketBase.
- **Sin Supabase:** Supabase fue eliminado del proyecto. No agregues SDKs, URLs, buckets ni llamadas a Supabase. Conserva nombres de columnas legadas (ej. `supabase_sync_status`) únicamente por compatibilidad con el esquema SQLite existente.

## 3. Reglas de Oro de Seguridad y Datos
1. **Aislamiento Multitenant Obligatorio (`tenant_id`):** TODA consulta SQL (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) en repositorios y adaptadores DEBE filtrar explícitamente por `tenant_id = ?`, incluso cuando se busque por `id` primario.
2. **Control de Acceso (ACL):** Todo handler IPC debe validar permisos mediante `requirePermission(...)` o `requireAuth()` antes de ejecutar lógica o tocar SQLite.
3. **Migraciones Idempotentes:** Cualquier cambio en `src/main/db/schema.sql` debe tener su migración segura e idempotente correspondiente en `runMigrations(db)` dentro de `src/main/db/client.ts` (ej. `addColumnIfMissing`).
4. **Identificadores Offline-Safe:** Para registros creados sin conexión (tickets, folios), usa UUIDs o sufijos aleatorios en lugar de contadores secuenciales locales que colisionen al sincronizar.

## 4. Reglas de Negocio Innegociables
- **Blindaje de Remates (`is_clearance = 1`):** Si un producto o variante está en remate (`is_clearance = 1` con `clearance_price`), queda **estrictamente prohibido** aplicar cualquier otro descuento adicional (ni tarifa mayorista, ni cupones, ni descuentos por método de pago).
- **Calzado por Medios Puntos:** Las corridas y tallas soportan medios puntos (`0.5`, ej. `10` a `32` formateados como `25½`) y atributos técnicos (`material_upper`, `material_lining`, `material_sole`, `style_code`, `size_range`).
- **Tenería (`±5%` Variación):** Si el consumo químico real de un lote de curtido varía más de `±5%` respecto a la receta (`bakers_percentage`), el lote debe bloquearse en estado `variance_blocked` hasta autorización gerencial.

## 5. Flujo de Trabajo y Verificación
- **Documentación de Referencia:** Consulta los detalles técnicos y funcionales en `docs/` (especificación web, guía de arquitectura y configuración de servidor Tailscale). Si modificas módulos, tablas o flujos, mantén actualizada la documentación en `docs/`.
- **Validación Obligatoria:** Antes de dar por terminada cualquier tarea de código, ejecuta siempre `npm run typecheck` (y `npm run smoke` si modificaste el esquema SQLite, migraciones o repositorios).
