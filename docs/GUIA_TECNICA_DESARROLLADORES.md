# Guía Técnica de Arquitectura y Desarrollo — Omnicanal ERP & POS

> **Audiencia:** Ingenieros de software, arquitectos y colaboradores técnicos que mantengan, extiendan o auditen el código fuente de **Omnicanal ERP & POS**.
> **Stack Principal:** Electron 33 (`electron-vite`) · React 18 · TypeScript 5 · SQLite (`better-sqlite3` en modo WAL) · Tailwind CSS 3 · TanStack React Query 5 · Multi-Proveedor Cloud IA (`Groq Cloud LPU` + `@google/genai`).

---

## Tabla de Contenidos

1. [Visión General de la Arquitectura (3 Procesos + Offline-First)](#1-visión-general-de-la-arquitectura-3-procesos--offline-first)
2. [Regla de Oro de Aislamiento Multitenant (`tenant_id`) y Esquema SQLite](#2-regla-de-oro-de-aislamiento-multitenant-tenant_id-y-esquema-sqlite)
3. [Receta Paso a Paso: Cómo Agregar un Nuevo Módulo de Principio a Fin](#3-receta-paso-a-paso-cómo-agregar-un-nuevo-módulo-de-principio-a-fin)
4. [Control de Acceso Basado en Roles (ACL) y Seguridad](#4-control-de-acceso-basado-en-roles-acl-y-seguridad)
5. [Sistema de Diseño Enterprise ERP y Librería UI](#5-sistema-de-diseño-enterprise-erp-y-librería-ui)
6. [Arquitectura del Copiloto Multimodal OmniAsistente (Multi-Proveedor Cloud + Offline-First)](#6-arquitectura-del-copiloto-multimodal-omniasistente-multi-proveedor-cloud--offline-first)
7. [Motor Especializado de Calzado: Lector Nativo `.xlsx`, Pedidos Matriciales e Impresión Oficial](#7-motor-especializado-de-calzado-lector-nativo-xlsx-pedidos-matriciales-e-impresión-oficial)
8. [Comandos de Desarrollo, Verificación y Empaquetado](#8-comandos-de-desarrollo-verificación-y-empaquetado)
12. [Arquitectura Modular SOLID y Abstracción de Proveedores de Datos (Puertos y Adaptadores)](#12-arquitectura-modular-solid-y-abstracción-de-proveedores-de-datos-puertos-y-adaptadores)

---

## 1. Visión General de la Arquitectura (3 Procesos + Offline-First)

**Omnicanal ERP & POS** está diseñado bajo el paradigma **Local-First / Offline-First**. Toda la operación crítica de mostrador (cobros, inventario multialmacén, sesiones de caja, recepciones de compras, transferencias entre sucursales y consultas del asistente) ocurre **primero contra la base de datos SQLite local (`pos.db`)** alojada en el directorio `userData` del sistema operativo, garantizando latencia sub-milisegundo y tolerancia total a caídas de internet.

### 1.1 Mapa de Directorios del Proyecto

```text
omnicanal/
├── src/
│   ├── main/                       # Proceso Principal (Node.js + Electron Main)
│   │   ├── main.ts                 # Bootstrap de BrowserWindow y ciclo de vida
│   │   ├── assistant/              # Copiloto Multimodal (Groq LPU + Gemini 2.5 + Fallback Local)
│   │   │   └── omni-assistant.service.ts
│   │   ├── db/
│   │   │   ├── client.ts           # Singleton better-sqlite3, PRAGMAs WAL, migraciones y seed
│   │   │   ├── schema.sql          # DDL declarativo de las 15 tablas del ERP/POS
│   │   │   ├── seed-references.ts  # Semilla idempotente de catálogo Excel (.xlsx) y Pedido No. 1 (Nova Kids)
│   │   │   ├── importers/          # Lector nativo .xlsx (zlib.inflateRawSync) y CSV zapatero/FB
│   │   │   │   └── csv-fb-importer.ts
│   │   │   └── repositories/       # Capa de acceso a datos (*.repo.ts) aislada por tenant_id
│   │   ├── ipc/                    # Handlers ipcMain (*.handler.ts) y registry.ts
│   │   ├── security/               # Sesión activa, hashing scrypt y guardias requirePermission
│   │   └── services/               # Motores de sincronización (sync-engine)
│   ├── preload/                    # Puente Aislado (Context Isolation)
│   │   └── index.ts                # Expone window.posApi (y alias window.api) vía contextBridge
│   ├── shared/                     # Contratos Compartidos (Main <-> Preload <-> Renderer)
│   │   ├── ipc-channels.ts         # Diccionario inmutable IPC_CHANNELS
│   │   ├── auth/permissions.ts     # Catálogo de permisos y matriz ROLES (admin/supervisor/cashier/viewer)
│   │   └── types/pos-api.ts        # Interfaz TypeScript PosApi y DTOs compartidos
│   └── renderer/                   # Interfaz Gráfica (React 18 + Vite + Tailwind CSS)
│       └── src/
│           ├── app/                # AppLayout, AuthProvider, guards.tsx, router.tsx
│           ├── components/         # Librería UI (components/ui/*), OmniAssistantFab, purchases/PurchaseOrderPrintSheet.tsx
│           ├── hooks/              # Hooks compartidos (useTenantContext, etc.)
│           ├── pages/              # Vistas de los módulos ERP & POS (*Page.tsx)
│           └── styles/index.css    # Variables CSS de identidad cromática y reglas de impresión
├── referencias/                    # Catálogo oficial .xlsx y PDF de referencia (Ped_Nova Kids 26 001 17 03 26.pdf)
├── scripts/                        # Smoke tests y utilidades CLI (smoke-main.cjs, import-catalog.cjs)
├── tailwind.config.js              # Tokens de diseño (surface, ink, line, brand, estados)
└── package.json                    # Scripts de compilación electron-vite y electron-builder
```

### 1.2 Diagrama de Arquitectura de Procesos e IPC

```mermaid
flowchart TB
  subgraph Renderer["Proceso Renderer (Chromium Sandbox — React 18)"]
    UI["Páginas ERP / POS\n(src/renderer/src/pages/*.tsx)"]
    Design["Librería UI & Tokens\n(src/renderer/src/components/ui/*)"]
    RQ["TanStack React Query + Estado Local"]
    UI --> Design
    UI --> RQ
  end

  subgraph Preload["Proceso Preload (Context Isolation)"]
    Bridge["contextBridge.exposeInMainWorld('posApi')\n(src/preload/index.ts)"]
  end

  subgraph Shared["Contratos Compartidos (src/shared/)"]
    Channels["IPC_CHANNELS\n(ipc-channels.ts)"]
    Types["type PosApi\n(types/pos-api.ts)"]
    Perms["PERMISSIONS & ROLES\n(auth/permissions.ts)"]
  end

  subgraph Main["Proceso Main (Node.js + Electron — src/main/)"]
    Handlers["Handlers IPC\n(src/main/ipc/*.handler.ts)"]
    ACL["Guardia de Seguridad\nrequireAuth() / requirePermission()"]
    Repos["Repositorios Transaccionales\n(src/main/db/repositories/*.repo.ts)"]
    Assistant["OmniAsistente Service\n(src/main/assistant/omni-assistant.service.ts)"]
    Sync["Sync Engine & XLSX/CSV Importer\n(src/main/db/importers/* & services/*)"]
    SQLite[("SQLite Local (pos.db)\nPRAGMA journal_mode = WAL\nPRAGMA foreign_keys = ON")]
  end

  subgraph Cloud["Servicios Externos Ligeros (0% CPU/RAM Local)"]
    Groq["Groq Cloud LPU\n(Whisper v3 Turbo + Llama 3.3 70B / 3.1 8B)"]
    Gemini["Google Gemini 2.5 API\n(@google/genai — Flash / Pro)"]
    ChannelsExt["Shopify / WooCommerce / Facebook"]
  end

  RQ -- "window.posApi.<modulo>.<metodo>()" --> Bridge
  Bridge -- "ipcRenderer.invoke(channel, payload)" --> Handlers
  Bridge -.-> Channels
  Bridge -.-> Types
  Handlers --> ACL
  ACL -.-> Perms
  Handlers --> Repos
  Handlers --> Assistant
  Handlers --> Sync
  Repos -- "Consultas parametrizadas\ncon tenant_id" --> SQLite
  Assistant -- "Function Calling / Fallback Local" --> Repos
  Assistant -- "HTTPS (Groq LPU)" --> Groq
  Assistant -- "HTTPS (Gemini API)" --> Gemini
  Sync -- "Cola asíncrona (sync_queue)" --> ChannelsExt
```

### 1.3 Configuración del Motor SQLite (`src/main/db/client.ts`)

Al arrancar la aplicación, `getDb()` inicializa el archivo `pos.db` en `app.getPath('userData')` aplicando directivas `PRAGMA` esenciales y límites de caché adaptativos a la RAM disponible en el equipo, seguidas de `runMigrations(db)` (con caché de columnas `migrationColCache` sobre `PRAGMA table_info` e índices compuestos `(tenant_id, ...)`), `seedDefaults(db)` y `seedReferenceCatalogAndOrder(db)`:

```sql
PRAGMA foreign_keys = ON;     -- Garantiza integridad referencial estricta
PRAGMA journal_mode = WAL;    -- Write-Ahead Logging: lecturas concurrentes sin bloqueo de escrituras
PRAGMA synchronous = NORMAL;  -- Balance óptimo entre durabilidad en disco y velocidad de commit
PRAGMA temp_store = MEMORY;   -- Tablas e índices temporales en RAM
PRAGMA busy_timeout = 5000;   -- Espera hasta 5s antes de arrojar SQLITE_BUSY
-- cache_size y mmap_size ajustados dinámicamente en client.ts según os.totalmem()
```

### 1.4 Ventanas sin barra de título y semáforo estilo macOS

Todas las `BrowserWindow` (`src/main/app/window.ts`: principal, Visor Excel y kiosco del Checador) usan `titleBarStyle: 'hiddenInset'` en macOS (semáforo nativo) y `frame: false` en Windows/Linux. En Windows/Linux los tres puntos se dibujan en el renderer con `TrafficLights` (`src/renderer/src/components/ui/TrafficLights.tsx`) montado en las cabeceras (AppLayout, Login, Visor Excel y Ventana Operativa), mientras que en macOS el componente solo reserva el espacio para no encimarse con los controles nativos.

- Los canales viven en `IPC_CHANNELS.windowControls` (`state`, `minimize`, `toggleMaximize`, `close`, `stateChanged`) y se registran en `src/main/ipc/window.handler.ts` sin ACL para que funcionen también en `/login`.
- Cualquier franja arrastrable se marca con `data-window-drag="true"`; los controles interactivos (button, a, input, select, textarea, kbd, `[role="button"]`) reciben `-webkit-app-region: no-drag` por CSS en `styles/index.css`.
- El punto verde alterna maximizar/restaurar y, si la ventana está en pantalla completa (kiosco), la abandona; el rojo cierra la ventana. El estado se sincroniza por el evento `pos:window:state-changed`.

---

## 2. Regla de Oro de Aislamiento Multitenant (`tenant_id`) y Esquema SQLite

### 2.1 La Regla de Oro Innegociable

> [!IMPORTANT]
> **Toda tabla de negocio en SQLite posee la columna `tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT`, y toda consulta SQL (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) en `src/main/db/repositories/*.repo.ts` DEBE filtrar explícitamente por `tenant_id`.**

Incluso cuando una búsqueda filtra por clave primaria (`id = ?`), siempre debe componerse con `AND tenant_id = ?`:

```typescript
// ✅ CORRECTO: Aislamiento multitenant garantizado en lectura y escritura
const row = db
  .prepare(`${BASE_SELECT} WHERE c.tenant_id = ? AND c.id = ?`)
  .get(params.tenantId, params.id)

db.prepare(
  `UPDATE customers
   SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
   WHERE tenant_id = ? AND id = ?`
).run(params.tenantId, params.id)

// ❌ PROHIBIDO: Consultar o mutar únicamente por ID sin validar tenant_id
const row = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(params.id)
```

### 2.2 Convenciones de Esquema y Versionado en SQLite

1. **Claves Primarias UUID / Textuales:** Todas las tablas usan `id TEXT PRIMARY KEY` generadas con `uuidv4()` en la capa de repositorio.
2. **Fechas en UTC ISO-8601:** Las columnas de auditoría (`created_at`, `updated_at`, `sold_at`, `opened_at`) usan siempre `datetime('now','utc')`.
3. **Control de Concurrencia Optimista (`version`):** Las entidades mutables incluyen `version INTEGER NOT NULL DEFAULT 1`, incrementándose (`version = version + 1`) en cada `UPDATE`.
4. **Variantes en Inventario (`variant_id`):** En la tabla `inventory`, cuando un producto no tiene talla/color, `variant_id` almacena la cadena vacía `''` (no `NULL`) para que la restricción `UNIQUE (tenant_id, warehouse_id, product_id, variant_id)` funcione de forma determinista en SQLite.
5. **Columnas Especializadas de Calzado en `products`:** La tabla `products` incluye `label_line` (marca/línea), `label_subline` (tipo/sublínea), `style_code` (estilo), `size_range` (corrida, ej. `12 - 14`, `18 - 21`), `material_upper` (corte), `material_lining` (forro), **`material_sole` (suela)**, `model_code` y `internal_code` (código madre).
6. **Migraciones Idempotentes:** Toda alteración estructural sobre bases existentes se registra tanto en `src/main/db/schema.sql` (para instalaciones limpias) como en `runMigrations(db)` dentro de `src/main/db/client.ts` mediante el helper `addColumnIfMissing(db, tabla, columna, tipo)` (por ejemplo, `addColumnIfMissing(db, 'products', 'material_sole', 'TEXT')`).

### 2.3 Diagrama Entidad-Relación (Tablas Principales en `schema.sql`)

```mermaid
erDiagram
  TENANTS ||--o{ WAREHOUSES : "posee"
  TENANTS ||--o{ USERS : "autentica"
  TENANTS ||--o{ PRODUCTS : "cataloga"
  TENANTS ||--o{ CUSTOMERS : "registra"
  TENANTS ||--o{ SUPPLIERS : "contrata"
  TENANTS ||--o{ SALES_CHANNELS : "conecta"
  TENANTS ||--o{ SYNC_QUEUE : "encola"

  PRODUCTS ||--o{ PRODUCT_VARIANTS : "desglosa (talla/color)"
  WAREHOUSES ||--o{ INVENTORY : "almacena"
  PRODUCTS ||--o{ INVENTORY : "existencias"

  WAREHOUSES ||--o{ POS_SESSIONS : "abre/cierra turno"
  POS_SESSIONS ||--o{ SALES : "agrupa ventas"
  CUSTOMERS ||--o{ SALES : "compra"
  SALES ||--|{ SALE_ITEMS : "contiene líneas"
  SALES ||--|{ SALE_PAYMENTS : "registra cobros"

  WAREHOUSES ||--o{ STOCK_TRANSFERS : "origen / destino"
  STOCK_TRANSFERS ||--|{ TRANSFER_ITEMS : "traslada"

  SUPPLIERS ||--o{ PURCHASE_ORDERS : "abastece"
  WAREHOUSES ||--o{ PURCHASE_ORDERS : "recibe stock"
  PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : "detalla"
```

### 2.4 Catálogo de las 15 Tablas de `src/main/db/schema.sql`

| Tabla | Propósito | Restricción Única Multitenant (`UNIQUE`) | Repositorio Asociado |
| :--- | :--- | :--- | :--- |
| `tenants` | Raíz de aislamiento multitenant y `settings` JSON (ej. API Keys Groq/Gemini). | `slug`, `external_id` | `client.ts` / `omni-assistant.service.ts` |
| `warehouses` | Almacenes y sucursales (`role_type`: `'warehouse'`, `'pos'`, `'mixed'`). | `(tenant_id, code)` | `warehouses.repo.ts` |
| `users` | Operadores del sistema con hash `scrypt` y rol ACL. | `(tenant_id, username)` | `users.repo.ts` |
| `products` | Catálogo maestro (SKU, código de barras, costos, precios y metadatos de calzado: `style_code`, `size_range`, `material_upper`, `material_lining`, `material_sole`, `internal_code`). | `(tenant_id, sku)` | `products.repo.ts` |
| `product_variants` | Variantes por talla (`size`) y color (`color`) con `price_override` opcional. | `(product_id, IFNULL(size,''), IFNULL(color,''))` | `variants.repo.ts` |
| `inventory` | Existencias por almacén, producto y variante (`quantity_on_hand`, `quantity_available`). | `(tenant_id, warehouse_id, product_id, variant_id)` | `inventory.repo.ts` |
| `pos_sessions` | Cortes y turnos de caja (fondo inicial, efectivo esperado vs contado, diferencia). | Índice `(tenant_id, warehouse_id, status)` | `sessions.repo.ts` |
| `sales` | Encabezado de tickets de venta (`status`: `'paid'`, `'void'`, etc., y `sync_status`). | `(tenant_id, sale_number)` | `sales.repo.ts` |
| `sale_items` | Líneas de cada ticket de venta (cantidad, precio unitario, variante, descuento). | `(sale_id, line_number)` | `sales.repo.ts` |
| `sale_payments` | Desglose de pagos simples o mixtos (`'cash'`, `'card'`, `'transfer'`, `'deposit'`, `'other'`). | Índice `(tenant_id, method)` | `sales.repo.ts` |
| `stock_transfers` | Traspasos de mercancía entre almacenes (`'transit'`, `'received'`, `'cancelled'`). | `(tenant_id, transfer_number)` | `transfers.repo.ts` |
| `transfer_items` | Renglones de productos/variantes enviados en una transferencia. | FK `transfer_id` | `transfers.repo.ts` |
| `customers` | Directorio de clientes (`'individual'` / `'business'`, RFC `tax_id`, límite de crédito). | Índice `(tenant_id, is_active)` | `customers.repo.ts` |
| `suppliers` | Directorio de proveedores para abastecimiento de mercancía. | Índice `(tenant_id, is_active)` | `suppliers.repo.ts` |
| `purchase_orders` / `purchase_order_items` | Órdenes de compra y corridas matriciales de calzado (`PurchaseItemShoeMeta` en `notes`); al pasar a `'received'` incrementan el stock por variante en el almacén destino. | `(tenant_id, order_number)` | `purchases.repo.ts` |
| `sales_channels` / `sync_queue` | Canales e-commerce (`shopify`, `woocommerce`, `facebook`) y cola de sincronización asíncrona. | `(tenant_id, platform, name)` | `channels.repo.ts` / `sync.repo.ts` |
| `label_templates` | Diseños visuales de etiquetas de código de barras y cruce dinámico de datos. | Índice `(tenant_id, name)` | `label-templates.repo.ts` |
| `laundry_machines` / `laundry_rentals` | Flotilla de lavadoras para renta a domicilio, folios de contrato y control de entregas/recolecciones. | `(tenant_id, code)` / `(tenant_id, rental_number)` | `laundry.repo.ts` |
| `laundry_services_catalog` / `laundry_orders` / `laundry_order_items` | Catálogo de servicios por kilo/prenda y órdenes de servicio de lavandería con talón de entrega. | `(tenant_id, order_number)` | `laundry.repo.ts` |

---

## 3. Receta Paso a Paso: Cómo Agregar un Nuevo Módulo de Principio a Fin

Cada funcionalidad en **Omnicanal ERP & POS** atraviesa exactamente **6 capas conectadas y tipadas**. A continuación se muestra el flujo de extremo a extremo y el código exacto que debes escribir en cada capa.

```mermaid
sequenceDiagram
  autonumber
  participant Page as 6. Página React<br/>(src/renderer/src/pages/)
  participant Preload as 5. Preload & Tipos<br/>(preload/index.ts + pos-api.ts)
  participant Channel as 3. Canal IPC<br/>(src/shared/ipc-channels.ts)
  participant Handler as 4. Handler IPC + ACL<br/>(src/main/ipc/*.handler.ts)
  participant Repo as 2. Repositorio SQLite<br/>(src/main/db/repositories/)
  participant DB as 1. Esquema SQLite<br/>(schema.sql + client.ts)

  Page->>Preload: window.posApi.customers.save(payload)
  Preload->>Channel: Lee constante IPC_CHANNELS.customers.save
  Preload->>Handler: ipcRenderer.invoke('pos:customers:save', payload)
  Handler->>Handler: requirePermission('customers.manage')
  Handler->>Repo: saveCustomer(payload)
  Repo->>DB: Transacción SQLite (WHERE tenant_id = ?)
  DB-->>Repo: Fila actualizada
  Repo-->>Handler: Customer DTO
  Handler-->>Preload: Promesa resuelta
  Preload-->>Page: Actualiza UI / React Query
```

### Paso 1: Esquema SQL y Migración (`src/main/db/schema.sql` y `src/main/db/client.ts`)

1. Declara la tabla con `CREATE TABLE IF NOT EXISTS` e índices compuestos encabezados por `tenant_id` en `src/main/db/schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'individual' CHECK (type IN ('individual','business')),
  tax_id TEXT,
  email TEXT,
  phone TEXT,
  credit_limit REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
  version INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers(tenant_id, is_active);
```

2. Si agregas una columna nueva a una tabla ya existente, regístrala también en `runMigrations` dentro de `src/main/db/client.ts`:

```typescript
addColumnIfMissing(db, 'customers', 'loyalty_points', 'INTEGER NOT NULL DEFAULT 0')
```

### Paso 2: Repositorio Transaccional (`src/main/db/repositories/<modulo>.repo.ts`)

Crea el archivo en `src/main/db/repositories/`. Usa alias `camelCase` en tus `SELECT` para entregar objetos listos al frontend y envuelve las escrituras compuestas en `db.transaction(() => { ... })`:

```typescript
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'

const BASE_SELECT = `
  SELECT c.id, c.tenant_id as tenantId, c.code, c.name, c.type,
         c.tax_id as taxId, c.email, c.phone, c.credit_limit as creditLimit,
         c.is_active as isActive, c.created_at as createdAt, c.updated_at as updatedAt
  FROM customers c
`

export function listCustomers(params: { tenantId: string; q?: string; limit?: number; offset?: number }) {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 300)
  const offset = Math.max(params.offset ?? 0, 0)
  const where: string[] = ['c.tenant_id = ?', 'c.is_active = 1']
  const args: unknown[] = [params.tenantId]

  if (params.q?.trim()) {
    where.push('(c.name LIKE ? OR IFNULL(c.code, \'\') LIKE ?)')
    args.push(`%${params.q.trim()}%`, `%${params.q.trim()}%`)
  }
  args.push(limit, offset)

  return db
    .prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.name ASC LIMIT ? OFFSET ?`)
    .all(...args)
}
```

### Paso 3: Canal IPC y Permisos (`src/shared/ipc-channels.ts` y `src/shared/auth/permissions.ts`)

1. Agrega las claves del canal con el prefijo `pos:<modulo>:<accion>` en `src/shared/ipc-channels.ts`:

```typescript
export const IPC_CHANNELS = {
  // ...
  customers: {
    list: 'pos:customers:list',
    getById: 'pos:customers:getById',
    save: 'pos:customers:save',
    remove: 'pos:customers:remove'
  }
} as const
```

2. Declara los permisos `<modulo>.view` y `<modulo>.manage` en `src/shared/auth/permissions.ts` y asígnalos a los roles correspondientes en `ROLES`.

### Paso 4: Handler IPC con Guardia ACL (`src/main/ipc/<modulo>.handler.ts` y `registry.ts`)

1. Crea el handler en `src/main/ipc/` invocando **siempre** `requirePermission(...)` en la primera línea de cada `ipcMain.handle`:

```typescript
import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { listCustomers, getCustomerById, saveCustomer, removeCustomer } from '../db/repositories/customers.repo'
import { requirePermission } from '../security/auth'

export function registerCustomerHandlers() {
  ipcMain.handle(IPC_CHANNELS.customers.list, async (_e, params) => {
    requirePermission('customers.view')
    return listCustomers(params)
  })
  ipcMain.handle(IPC_CHANNELS.customers.save, async (_e, params) => {
    requirePermission('customers.manage')
    return saveCustomer(params)
  })
}
```

2. Registra `registerCustomerHandlers()` dentro de `registerIpcHandlers()` en `src/main/ipc/registry.ts`.

### Paso 5: Contrato Tipado y Puente Preload (`src/shared/types/pos-api.ts` y `src/preload/index.ts`)

1. Añade la firma de tipos en `PosApi` dentro de `src/shared/types/pos-api.ts`:

```typescript
export type PosApi = {
  // ...
  customers: {
    list: (params: { tenantId: string; q?: string; limit?: number; offset?: number }) => Promise<any[]>
    save: (params: { tenantId: string; id?: string; name: string }) => Promise<any>
  }
}
```

2. Conecta las llamadas a `ipcRenderer.invoke` en `src/preload/index.ts`:

```typescript
  customers: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.list, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.save, params)
  },
```

> [!TIP]
> Gracias a que `posApi` está tipado como `const posApi: PosApi = { ... }` en `src/preload/index.ts`, ejecutar `npm run typecheck` detectará cualquier discrepancia entre `pos-api.ts` y `preload/index.ts` en tiempo de compilación.

### Paso 6: Página React y Rutas (`src/renderer/src/pages/` y `src/renderer/src/app/router.tsx`)

1. Construye la vista en `src/renderer/src/pages/<Modulo>Page.tsx` utilizando los componentes estandarizados de `src/renderer/src/components/ui/`.
2. Registra la ruta protegida por `<RequirePermission>` en `src/renderer/src/app/router.tsx`:

```tsx
{ path: 'customers', element: guard('customers.view', <CustomersPage />) }
```

3. Añade el acceso en el registro de navegación (`src/renderer/src/app/navigation.ts`, consumido por la paleta `Ctrl+K`) y en el lanzador principal (`src/renderer/src/pages/LauncherPage.tsx`).

---

## 4. Control de Acceso Basado en Roles (ACL) y Seguridad

La seguridad se aplica en **doble capa**:
1. **Capa Backend (Autoritativa):** En `src/main/security/auth.ts`, `requireAuth()` y `requirePermission(permission)` validan la sesión en memoria del proceso Main antes de tocar SQLite. Las contraseñas se almacenan con `scrypt` + salt aleatorio en `src/main/security/passwords.ts`.
2. **Capa Frontend (UX):** En `src/renderer/src/app/guards.tsx`, los componentes `<RequireAuth>` y `<RequirePermission permission="...">` protegen las rutas de React Router, y el hook `useAuth()` permite ocultar botones de mutación si el operador solo tiene permisos de lectura.

### Matriz de Roles y Permisos (`src/shared/auth/permissions.ts`)

| Dominio | Permisos (`Permission`) | `superadmin` | `admin` | `supervisor` | `cashier` | `viewer` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Inicio / Dashboard** | `home.view` | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Punto de Venta (POS)** | `pos.view`, `pos.sale` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ |
| **Inventario y Catálogo** | `inventory.view`, `inventory.adjust` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ |
| **Ventas / Tickets** | `sales.view`, `sales.void` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ |
| **Turnos de Caja** | `cash.view`, `cash.manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ |
| **Almacenes / Sucursales** | `warehouses.view`, `warehouses.manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ |
| **Transferencias Stock** | `transfers.view`, `transfers.manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ |
| **Clientes / Proveedores** | `customers.view/manage`, `suppliers.view/manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ (Cli) / ❌ (Prov) | ✅ / ❌ |
| **Compras (OC)** | `purchases.view`, `purchases.manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ |
| **Canales / Sync / CSV** | `channels.*`, `sync.*`, `import.*` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | Solo `.view` | Solo `.view` |
| **Lavanderías & Rentas** | `laundry.view`, `laundry.manage` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | Solo `.view` |
| **Reportes y Exportación** | `reports.view`, `reports.export` | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ | ✅ / ✅ |
| **Configuración y Usuarios** | `config.view/manage`, `users.view/manage` | ✅ / ✅ | ✅ / ✅ | Solo `.view` | `config.view` | Solo `.view` |
| **Licencias & Multitenant** | `licenses.view/manage`, `tenants.manage` | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | ❌ / ❌ | ❌ / ❌ |

### 4.1 Super Administrador Global y Administrador de Licencias (`/licenses`)

El rol `superadmin` está diseñado para el control maestro de la plataforma:
- **Credenciales Maestras Iniciales:** `superadmin` / `omnipass321` (asignado al tenant del sistema `system`).
- **Aterrizaje Automático:** Al autenticarse, el router redirige directamente a la consola `/licenses` (`LicenseManagerPage.tsx`).
- **Control de Módulos por Empresa (`allowed_modules`):** Permite activar o suspender selectivamente el acceso a los 18 módulos del ERP (`SYSTEM_MODULES`), restringiendo las opciones en el Launcher y en el menú de navegación para cada empresa y sus respectivos operadores.
- **Conexión al Servidor Propio (Tailscale):** Verificación de latencia (Ping) y sincronización de licencias mediante `sync_bridge_config` y `src/main/services/local-sync-hub.service.ts`; el archivo `supabase-license.service.ts` se conserva solo por compatibilidad de nombres, sin depender de Supabase Cloud.

---

## 5. Sistema de Diseño Enterprise ERP y Librería UI (Kusanali Integration)

El sistema visual está basado en **Kusanali Operations CRM** y **Odoo Enterprise**, priorizando alta densidad informativa, arquitectura de líneas finas, contraste legible tanto en modo claro como en modo oscuro (Dark Slate), navegación por teclado y diferenciación inmediata de contextos operativos.

### 5.1 Tokens Kusanali en `src/renderer/src/styles/kusanali.css` e `index.css`

Los tokens de color y superficie están centralizados e integrados en `src/renderer/src/styles/index.css` con variables CSS sobre canales RGB con soporte de opacidad Tailwind:

| Contexto / Token | Modo Claro (Kusanali Pure) | Modo Oscuro (Kusanali Dark Slate) | Uso y Propósito |
| :--- | :--- | :--- | :--- |
| **Superficie Default** (`--surface-default`) | `#ffffff` | `#1e293b` (Slate-800) | Tarjetas (`Card`), modales, dropdowns y tablas. |
| **Superficie Muted** (`--surface-muted`) | `#f8fafc` | `#0f172a` (Slate-900) | Encabezados de tabla, barras secundarias, fondos de input solo lectura. |
| **Superficie Sunken** (`--surface-sunken`) | `#f1f5f9` | `#0f172a` | Lienzo principal del ERP (fluido y nítido, sin patrones ruidosos). |
| **Borde Default** (`--line-default`) | `#e2e8f0` | `#334155` | Delimitadores de tarjetas, paneles y divisores finos. |
| **Borde Fuerte** (`--line-strong`) | `#cbd5e1` | `#475569` | Bordes de inputs, selects y separadores clave. |
| **Acento Kusanali** (`--brand-600`) | `#0d9488` (Teal-600) | `#2dd4bf` (Teal-400) | Color primario, focus rings, botones principales y resaltados. |
| **Acento Secundario** (`--brand-soft`) | `#f0fdfa` (Teal-50) | `rgba(45, 212, 191, 0.1)` | Chips, tags y badges activos. |

### 5.2 Radios y Sombras en `tailwind.config.js`

- **Radios Kusanali:**
  - `rounded-card`: `10px` (Tarjetas de métricas, paneles contenedores).
  - `rounded-btn`: `8px` (Botones de acción, enlaces interactivos).
  - `rounded-control`: `8px` (Inputs de texto, selects y áreas de formulario).
  - `rounded-[14px]`: Ventanas modales y diálogos superpuestos.
- **Sombras arquitectónicas:**
  - `shadow-sm`: `0 1px 2px rgba(0, 0, 0, 0.04)` (Tarjetas y botones secundarios).
  - `shadow-md`: `0 4px 6px -1px rgba(0, 0, 0, 0.06), 0 2px 4px -2px rgba(0, 0, 0, 0.05)` (Hover en tarjetas y botones principales).
  - `shadow-pop`: `0 10px 25px -5px rgba(0, 0, 0, 0.1)` (Modales y popovers flotantes).
  - `shadow-accent`: `0 4px 12px rgba(13, 148, 136, 0.3)` (Glow sutil en botones primarios y activos).

### 5.3 Librería de Componentes (`src/renderer/src/components/ui/`)

Todos los componentes base se exportan desde el barril `src/renderer/src/components/ui/index.ts`:

| Archivo | Componentes Exportados | Uso Estándar y Estilo Kusanali |
| :--- | :--- | :--- |
| `Button.tsx` | `Button` (`variant`: `'primary' \| 'secondary' \| 'ghost' \| 'subtle' \| 'danger' \| 'success'`, `size`: `'sm' \| 'md' \| 'lg' \| 'icon'`) | Botones ergonómicos con elevación al hover (`hover:-translate-y-0.5`), glow acentuado y estados accesibles `aria-busy` / `disabled`. |
| `Card.tsx` | `PageHeader`, `Card`, `CardHeader`, `CardBody`, `CardFooter`, `CardMetric`, `CardKpi` | Tarjetas con radio de 10px; incluye `CardMetric` (métrica con delta porcentual ↑/↓) y `CardKpi` (con anclaje cromático lateral `border-l-4`). |
| `Field.tsx` | `Field`, `Label`, `Input`, `Select`, `Textarea` | Controles de formulario con radio de 8px (`rounded-control`), foco accesible con anillo Teal (`ring-brand-500/20`), validación y mensajes de error. |
| `Table.tsx` | `Table`, `THead`, `TBody`, `TR`, `TH`, `TD`, `TDMoney` | Tablas de datos con cabecera en mayúsculas espaciadas, filas hoverables con soporte opcional de deslizamiento `clickable` (`hover:translate-x-[2px]`) y celdas numéricas alineadas. |
| `Feedback.tsx` | `Badge`, `StatusBadge`, `Chip`, `Alert`, `EmptyState`, `Spinner`, `Skeleton`, `SkeletonRows` | `Chip` en cápsula (`rounded-full`), `Badge` con punto de estado y micro-hover `scale-105`, `Alert` estructurada con acento lateral de 3px. |
| `Modal.tsx` | `Modal` | Diálogos modales con radio de 14px, fondo backdrop desenfocado `bg-slate-950/50 backdrop-blur-xs`, trampa de foco y cierre accesible por `Escape`. |
| `Thumb.tsx` | `Thumb` | Miniatura de producto con fallback automático de ícono cuando no hay `imageUrl`. |
| `ViewModeToggle.tsx` | `ViewModeToggle`, `useViewMode` | Selector persistente en `localStorage` para alternar vistas `'table' \| 'cards' \| 'compact'`. |

---

## 6. Arquitectura del Copiloto Multimodal OmniAsistente (Multi-Proveedor Cloud + Offline-First)

El **OmniAsistente** (`src/main/assistant/omni-assistant.service.ts` + `src/renderer/src/components/OmniAssistantFab.tsx`) es un copiloto operativo multimodal (Voz Push-to-Talk + Texto) diseñado bajo una **Arquitectura Multi-Proveedor Cloud Ligera (`groq` | `gemini` | `offline_local`)**.

> [!IMPORTANT]
> **Decisión Arquitectónica — 0% Consumo de CPU/RAM de IA Local (Por qué se descartó Ollama):**
> Las terminales de Punto de Venta (POS) suelen operar sobre mini-PCs o equipos de mostrador con hardware modesto (4 GB – 8 GB de RAM, sin GPU dedicada). Ejecutar modelos LLM locales como Ollama consumiría varios gigabytes de RAM y saturaría la CPU, degradando la velocidad de cobro y de SQLite. Por ello, **Omnicanal ERP & POS** delega la inferencia neuronal a **APIs Cloud ultraligeras (Groq Cloud LPU y Google Gemini)** con **0% de huella de memoria/CPU local**, y mantiene un **Motor Determinista Offline-First (`offline_local`)** directo sobre SQLite para operar sin internet.

### 6.1 Los 3 Motores de Ejecución (`mode: 'groq' | 'gemini' | 'offline_local'`)

1. **Proveedor `groq` (Groq Cloud LPU — Inferencia Ultrarrápida):**
   - **STT (Voz Push-to-Talk):** Envía el audio capturado (`audio/webm`, `ogg` o `m4a`) mediante `FormData` al endpoint `https://api.groq.com/openai/v1/audio/transcriptions` utilizando el modelo **`whisper-large-v3-turbo`** (`language: 'es'`, `response_format: 'json'`) en `transcribeWithGroqWhisper()`.
   - **Razonamiento + Function Calling:** Invoca `https://api.groq.com/openai/v1/chat/completions` con los modelos **`llama-3.3-70b-versatile`** (por defecto) o **`llama-3.1-8b-instant`**, convirtiendo automáticamente las declaraciones de herramientas al formato OpenAI Tool Calling (`buildGroqTools()`, `tool_choice: 'auto'`) y ejecutando hasta 3 rondas encadenadas contra SQLite local.
   - **Autodetección de API Key:** Si el administrador ingresa una clave con prefijo `gsk_` en `saveAssistantConfig()` o define `GROQ_API_KEY`, el sistema activa automáticamente el proveedor `groq`.
2. **Proveedor `gemini` (Google Gemini Multimodal Nativo):**
   - Usa el SDK oficial `@google/genai` con los modelos **`gemini-2.5-flash`** o **`gemini-2.5-pro`**.
   - **Audio Nativo (`inlineData`):** Inyecta el audio Base64 directamente en la llamada multimodal de `ai.models.generateContent(...)`, transcribiendo el habla en la primera línea (`[Transcripción]: ...`) y ejecutando `functionCalls` en un solo paso.
3. **Fallback Automático (`offline_local` — Motor Determinista sobre SQLite):**
   - Si no hay conexión a internet, la cuota de red falla o no existe ninguna API Key configurada (`GEMINI_API_KEY` / `GROQ_API_KEY`), `runOmniAssistant()` conmuta sin fricción a `runOfflineLocalAssistant()`.
   - Resuelve consultas de stock, reportes de ventas, borradores de transferencias y búsquedas en el manual de usuario directamente contra los repositorios SQLite del tenant.

### 6.2 Diagrama de Flujo Multimodal Multi-Proveedor

```mermaid
flowchart TD
  User(["Operador (Voz Push-to-Talk o Texto)"]) --> Fab["OmniAssistantFab.tsx\n(MediaRecorder WebM/Opus -> Base64)"]
  Fab -- "pos:assistant:askAudio / askText" --> Handler["assistant.handler.ts\nrequireAuth()"]
  Handler --> Service["runOmniAssistant()\n(omni-assistant.service.ts)"]

  Service --> ProviderCheck{"Selector de Proveedor\n(tenants.settings / ENV)"}

  ProviderCheck -- "provider = 'groq'\n(gsk_... / GROQ_API_KEY)" --> GroqSTT["Groq Whisper STT\nPOST /openai/v1/audio/transcriptions\n(whisper-large-v3-turbo)"]
  GroqSTT --> GroqLLM["Groq Chat + Tool Calling\nPOST /openai/v1/chat/completions\n(llama-3.3-70b-versatile / llama-3.1-8b-instant)"]

  ProviderCheck -- "provider = 'gemini'\n(GEMINI_API_KEY)" --> GeminiCall["GoogleGenAI (@google/genai)\ngemini-2.5-flash / gemini-2.5-pro\n(Audio inlineData + Tools)"]

  ProviderCheck -- "Sin API Key o Sin Red" --> Offline["runOfflineLocalAssistant()\nMotor Determinista Regex + SQLite"]
  GroqLLM -- "Error de red / HTTP" --> Offline
  GeminiCall -- "Error de red / Cuota" --> Offline

  GroqLLM -- "tool_calls (hasta 3 pasos)" --> Loop["Ejecutor de Herramientas Local\nexecuteToolCall(tenantId, warehouseId, fnName, args)"]
  GeminiCall -- "functionCalls (hasta 3 pasos)" --> Loop

  Loop --> Tool1["1. consultarStockMultialmacen / consultarStockAlmacenes\n(inventory.repo + warehouses.repo)"]
  Loop --> Tool2["2. buscarProductoOSku / listarAlmacenesActivos\n(products.repo + variants.repo + warehouses.repo)"]
  Loop --> Tool3["3. prepararBorradorTransferencia / prepararTransferenciaStock\n(Genera AssistantPendingAction)"]
  Loop --> Tool4["4. resumenVentasYReportes / consultarResumenVentas\n(reports.repo + transfers.repo)"]
  Loop --> Tool5["5. consultarManualOperativo\n(docs/MANUAL_USUARIO.md)"]

  Tool1 & Tool2 & Tool3 & Tool4 --> SQLite[("SQLite Local (pos.db)\nFiltrado por tenant_id")]
  Tool5 --> Docs[("docs/MANUAL_USUARIO.md")]
  SQLite & Docs --> Loop

  Loop -- "Resultado JSON" --> GroqLLM
  Loop -- "functionResponse" --> GeminiCall

  GroqLLM --> Response["OmniAssistantResponse\n{ mode: 'groq' | 'gemini' | 'offline_local',\ntranscription, reply, highlights, pendingAction }"]
  GeminiCall --> Response
  Offline --> Response
  Response --> UI["Tarjeta en OmniAssistantFab\n(Botón 'Confirmar Transferencia' si hay pendingAction)"]
```

### 6.3 Catálogo de las 5 Herramientas Conectadas a SQLite y Documentación

Tanto **Groq (`llama-3.3-70b-versatile` / `llama-3.1-8b-instant`)** como **Gemini (`gemini-2.5-flash` / `gemini-2.5-pro`)** y el **Fallback Local (`offline_local`)** comparten el mismo despachador `executeToolCall()` con aislamiento estricto por `tenantId`:

| # | Herramienta (Declaración / Capacidad) | Repositorios / Fuente Local | Propósito Operativo |
| :-: | :--- | :--- | :--- |
| **1** | `consultarStockMultialmacen` *(Stock y Almacenes Activos — `consultarStockAlmacenes` / `listarAlmacenesActivos`)* | `inventory.repo.ts`, `warehouses.repo.ts` | Consulta existencias (`quantityAvailable`, `quantityOnHand`, talla, color y precio) en todos los almacenes activos del tenant o en una sucursal específica, devolviendo además la lista de `almacenesActivos`. |
| **2** | `buscarProductoOSku` *(Catálogo y Variantes)* | `products.repo.ts`, `variants.repo.ts` | Busca productos por nombre, SKU o código de barras e hidrata todas sus variantes de talla y color con existencias en el almacén activo. |
| **3** | `prepararBorradorTransferencia` *(`prepararTransferenciaStock` — Human-in-the-Loop)* | `inventory.repo.ts`, `warehouses.repo.ts`, `products.repo.ts` | Valida origen, destino y stock real para construir un `AssistantPendingAction` (`type: 'create_transfer'`). Nunca muta la base sin confirmación explícita del operador en UI. |
| **4** | `resumenVentasYReportes` *(`consultarResumenVentas`)* | `reports.repo.ts`, `transfers.repo.ts` | Devuelve KPIs de ventas pagadas, ticket promedio, valor de inventario a costo/venta, alertas de bajo stock, top productos y transferencias en tránsito. |
| **5** | `consultarManualOperativo` *(Asistencia sobre Documentación)* | `docs/MANUAL_USUARIO.md` | Indexa y puntúa en tiempo real las secciones de `docs/MANUAL_USUARIO.md` para responder dudas operativas (atajos `F2`/`F4`/`F9`, cortes de caja, impresión de etiquetas Code-128, etc.). |

### 6.4 Cómo Agregar una Nueva Herramienta al OmniAsistente

Gracias al adaptador automático `buildGroqTools()`, **solo necesitas declarar la herramienta una vez** en `OMNICANAL_TOOLS` y quedará disponible simultáneamente para **Gemini** y **Groq**:

1. **Declara el esquema de la función** en el arreglo `OMNICANAL_TOOLS` dentro de `src/main/assistant/omni-assistant.service.ts`:

```typescript
{
  name: 'consultarPedidosCompraPendientes',
  description: 'Lista las órdenes de compra a proveedor en estado ordered o draft del tenant activo.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      proveedor: {
        type: Type.STRING,
        description: 'Opcional. Nombre o código del proveedor a filtrar.'
      }
    }
  }
}
```

2. **Implementa la rama de ejecución** dentro de `executeToolCall(tenantId, activeWarehouseId, name, args)` en el mismo archivo, invocando siempre el repositorio con `tenantId`:

```typescript
if (name === 'consultarPedidosCompraPendientes') {
  const orders = listPurchaseOrders({
    tenantId,
    status: 'ordered',
    q: args.proveedor ? String(args.proveedor) : undefined,
    limit: 10
  })
  return {
    result: { totalPendientes: orders.length, ordenes: orders },
    highlights: [{ label: 'OC Pendientes', value: `${orders.length}` }]
  }
}
```

3. **Agrega el mapeo de intención** en los ciclos de `tool_calls` (Groq) y `functionCalls` (Gemini) y, opcionalmente, añade una expresión regular en `runOfflineLocalAssistant()` para mantener paridad en modo sin internet.

---

## 7. Motor Especializado de Calzado: Lector Nativo `.xlsx`, Pedidos Matriciales e Impresión Oficial

Para soportar la operación real de zapaterías y comercializadoras de calzado (como **Zapatería La Vencedora** / **EskinBoots**) sin inflar el bundle de Electron con librerías pesadas de terceros, el proyecto incorpora un subsistema nativo de importación Excel, modelado matricial por corrida (`10` a `32`) e impresión horizontal de órdenes de compra.

```mermaid
flowchart LR
  subgraph Input["Fuentes de Datos (referencias/)"]
    XLSX["Catálogo Excel (.xlsx)\nMarca, Código Madre, Modelo,\nSerie, Estilo, Corte, Suela, Numeración"]
    PDFRef["Formato Oficial de Pedido\n(Ped_Nova Kids 26 001 17 03 26.pdf)"]
  end

  subgraph MainShoe["Proceso Main (src/main/db/)"]
    Zip["parseXlsxFile() + readZipEntries()\nzlib.inflateRawSync (0 dependencias)"]
    Imp["importCsvFb()\n(importers/csv-fb-importer.ts)"]
    Seed["seedReferenceCatalogAndOrder()\n(seed-references.ts)"]
    PurRepo["savePurchase() / receivePurchase()\n(repositories/purchases.repo.ts)"]
    DB[("SQLite (pos.db)\nproducts.material_sole\nproduct_variants (talla/color)\npurchase_order_items (shoeMeta)")]
  end

  subgraph PrintUI["Proceso Renderer (src/renderer/src/components/purchases/)"]
    Matrix["buildMatrixRowsFromOrder()\nAgrupa partidas en corridas (10..32)"]
    Sheet["PurchaseOrderPrintSheet.tsx\nHoja Horizontal (@page size: landscape)"]
  end

  XLSX --> Zip --> Imp --> DB
  PDFRef -. "Especificación exacta" .-> Seed
  Seed --> Imp
  Seed --> PurRepo --> DB
  DB --> Matrix --> Sheet
```

### 7.1 Lector Nativo `.xlsx` en Memoria sin Dependencias Externas (`src/main/db/importers/csv-fb-importer.ts`)

En lugar de depender de paquetes externos pesados o vulnerables (`xlsx` / `exceljs`), `csv-fb-importer.ts` implementa un parser OpenXML nativo en memoria utilizando únicamente el módulo `zlib` integrado en Node.js:

1. **Descompresión ZIP en Memoria (`readZipEntries(buf: Buffer)`):**
   - Localiza la firma **End of Central Directory (`0x06054b50`)** al final del `Buffer`.
   - Recorre las cabeceras del Directorio Central (`0x02014b50`) y las cabeceras locales (`0x04034b50`).
   - Extrae entradas almacenadas sin compresión (`method === 0`) o comprimidas con Deflate (`method === 8`) invocando **`zlib.inflateRawSync(compData)`**.
2. **Reconstrucción de Hoja de Cálculo (`parseXlsxFile(filePath: Buffer | string): string[][]`):**
   - Parsea el diccionario compartido `xl/sharedStrings.xml` decodificando entidades XML (`decodeXmlEntities`).
   - Lee la primera hoja `xl/worksheets/sheet1.xml`, convierte referencias de columna alfabéticas (`A`, `B`, ..., `AA`) a índices base 0 (`colLettersToIndex`) y resuelve celdas de tipo `s` (shared string), `inlineStr` o valores numéricos directos.
3. **Detección e Importación de Catálogo Zapatero (`importCsvFb`):**
   - Detecta automáticamente si el encabezado corresponde a un catálogo de calzado (`Marca`, `Codigo Madre`, `Modelo - o Sub Codigo`, `Serie`, `Talla`, `Pares`, `Genero`, `Tipo`, `Estilo`, `Linea`, `ColorCor`, `Corte`, `Forro`, `SuelaNombre`, `SuelaMaterial`, `ColorSue`, `Numeracion`).
   - Agrupa las filas por modelo/subcódigo (`MOD-<subCodigo>`), inserta o actualiza el producto maestro en `products` poblando `label_line`, `label_subline`, `style_code`, `size_range`, `material_upper`, `material_lining` y **`material_sole`**, y genera automáticamente las filas de `product_variants` (por talla y color, conservando la `Serie` como SKU de variante) junto con su stock inicial en `inventory`.

### 7.2 Semilla Idempotente de Referencia (`src/main/db/seed-references.ts`)

Durante el arranque de `getDb()` (`src/main/db/client.ts`), tras ejecutar las migraciones y el seed base, se invoca `seedReferenceCatalogAndOrder(db)`:

- Crea (si no existe) la sucursal `R-04` (**Sucursal R-04 — Zapatería La Vencedora**, Teziutlán, Pue.) y actualiza los datos fiscales/dirección del almacén principal (`main` en León, Gto.).
- Si la base aún no contiene productos con `external_type = 'excel_catalog'`, importa automáticamente el archivo `.xlsx` ubicado en `referencias/Ejemplo Catálogo de Productos.xlsx`.
- Registra los proveedores oficiales **Código `952` — Ivan Ruiz Esquivel (Nova Kids)** y **Código `101` — Calzado HGros S.A. de C.V.**.
- Si no existe el **Pedido No. `1`**, siembra las **18 corridas (648 pares totales, $51,000.00 MXN)** idénticas al documento oficial `referencias/Ped_Nova Kids 26 001 17 03 26.pdf` (estilos `201`, `928`, `955`, `011`, `037` y `770` en numeraciones `12 - 14`, `15 - 17` y `18 - 21`).

### 7.3 Estructura Matricial de Pedidos de Calzado y Auto-Creación de Variantes (`src/main/db/repositories/purchases.repo.ts`)

En la industria del calzado, los pedidos a proveedor se capturan por **corridas y cajas** (por ejemplo: 2 cajas del estilo `201`, con `4` pares por caja en tallas `12`, `13` y `14`, Precio S/D `$75.00`, Descuento por par `$5.00`, Precio C/D `$70.00`).

1. **Metadatos por Partida (`PurchaseItemShoeMeta`):**
   Cada elemento de `PurchaseInput.items` puede incluir el objeto `shoeMeta`, el cual se serializa en `purchase_order_items.notes` para reconstruir con fidelidad la corrida original:

```typescript
export type PurchaseItemShoeMeta = {
  rowKey?: string       // Identificador del renglón matricial (ej. 'row-1')
  marca?: string        // Ej. 'Nova Kids'
  tipo?: string         // Ej. 'Huarache'
  estilo?: string       // Ej. '201'
  color?: string        // Ej. 'Tira Lona/Spiderman'
  corte?: string        // Ej. 'Azteca/Negro'
  suela?: string        // Ej. 'Ranil' (mapeado a products.material_sole)
  cajas?: number        // Cantidad de cajas pedidas en la corrida
  size?: string         // Talla específica de la partida ('10'..'32')
  pairsPerBox?: number  // Pares por caja para esa talla
  precioSD?: number     // Precio sin descuento
  descPorPar?: number   // Descuento en $ por par
  precioCD?: number     // Precio con descuento (precioSD - descPorPar)
  sizeRange?: string    // Rango de la corrida (ej. '12 - 14', '15 - 17', '18 - 21')
}
```

2. **Alta Automática de Producto y Variantes al Guardar el Pedido (`savePurchase`):**
   - Si el operador captura un renglón matricial nuevo sin `productId` previo, `savePurchase()` genera un SKU determinista (`MARCA-ESTILO-COLOR-CORRIDA`), da de alta el producto en `products` (incluyendo `material_upper`, `material_sole`, `style_code` y `size_range`) y marca `has_variants = 1`.
   - Para cada talla (`targetSize`) y color (`targetColor`) de la corrida, busca la variante en `product_variants`; si no existe, **la crea automáticamente dentro de la misma transacción SQLite** antes de insertar la fila en `purchase_order_items`.
   - Al ejecutar `receivePurchase({ tenantId, id })`, cada partida incrementa directamente el stock de su `(warehouse_id, product_id, variant_id)` en `inventory` y actualiza `cost_price`.

### 7.4 Hoja de Impresión Oficial Horizontal (`src/renderer/src/components/purchases/PurchaseOrderPrintSheet.tsx`)

El componente `PurchaseOrderPrintSheet` reproduce con precisión milimétrica el formato impreso de orden de compra de **Zapatería La Vencedora** (`referencias/Ped_Nova Kids 26 001 17 03 26.pdf`):

- **Reconstrucción Matricial (`buildMatrixRowsFromOrder(order)`):** Agrupa las partidas individuales (`order.items`) por `rowKey` (o por combinación `producto + color + cajas + precioSD + descPorPar + corrida`), poblando el diccionario `tallas['10'..'32']` con los pares por caja, sumando `totalPares` y calculando `importe = totalPares * precioCD`.
- **Separadores Automáticos de Corrida y Relleno de Retícula:** Inserta automáticamente una fila separadora en blanco cuando cambia `sizeRange` o `precioSD` entre bloques de corridas y rellena la tabla hasta un mínimo de `24` renglones (`MIN_GRID_ROWS = 24`) para mantener la retícula física del formato.
- **Impresión Horizontal Aislada (`@media print`):** Configura `@page { size: landscape; margin: 6mm; }`, oculta el resto del DOM mediante `.po-print-modal-root` y renderiza las 23 columnas de tallas (`SIZES_10_TO_32`: del `10` al `32`), el encabezado con sello *Confianza*, datos de **Teziutlán, Pue.** y **León, Gto.**, recuadro del proveedor, folio del pedido, observaciones de entrega y gran total de pares e importe.

---

## 8. Comandos de Desarrollo, Verificación y Empaquetado

Ejecuta estos comandos desde la raíz del proyecto (`C:\Users\gela6\2026\omnicanal`):

| Comando | Descripción |
| :--- | :--- |
| `npm run dev` | Inicia `electron-vite dev` con Hot Module Replacement (HMR) en el Renderer y recarga del proceso Main. |
| `npm run typecheck` | Ejecuta `tsc --noEmit` tanto para `tsconfig.web.json` (Renderer) como para `tsconfig.node.json` (Main, Preload y Shared). **Obligatorio antes de cualquier commit.** |
| `npm run prebuild` | Compila los artefactos de producción de `main`, `preload` y `renderer` dentro del directorio `out/`. |
| `npm run smoke` | Compila el proyecto y ejecuta `scripts/smoke-main.cjs` para validar inicialización de SQLite, migraciones y repositorios. |
| `npm run import:catalog` | Ejecuta `scripts/import-catalog.cjs` para importar catálogos masivos `.xlsx` / `.csv` hacia SQLite local. |
| `npm run build:win` | Genera el instalador ejecutable para Windows mediante `electron-builder --win`. |
| `npm run build:linux` / `build:mac` | Genera los paquetes de distribución para Linux o macOS. |

---

## 9. Arquitectura del Módulo Checador: Biometría y Control de Acceso Híbrido (BAL + WebSocket LAN)

El módulo **Checador (`/checador`)** implementa cumplimiento laboral conforme al **Artículo 132, Fracción XXXIV de la Ley Federal del Trabajo (LFT)** y autorizaciones operativas críticas en el POS (**Supervisor Overrides**) mediante una arquitectura híbrida Offline-First:

- **Capa de Abstracción Biométrica (`src/main/services/biometric/biometric-abstraction.service.ts`):**
  Unifica en el proceso principal de Electron (`Main`) las lecturas provenientes del **Lector Físico USB/Serial** (`usb-scanner.driver.ts`) y del **Servidor WebSocket Móvil LAN** (`lan-ws.server.ts`), emitiendo eventos normalizados `BiometricEvent` hacia React por el canal IPC `pos:biometric:event`.
- **Servidor Híbrido HTTP + WebSocket RFC 6455 (`src/main/services/biometric/lan-ws.server.ts`):**
  Escucha en la red local LAN (`0.0.0.0:45890`) sin dependencias externas nativas frágiles, sirve la PWA móvil de emparejamiento en `GET /pair`, valida tokens QR efímeros y transmite desafíos de autorización (`OVERRIDE_CHALLENGE`) en tiempo real a los teléfonos de supervisores.
- **Tablas Multitenant SQLite (`src/main/db/schema.sql` & `src/main/db/repositories/biometric.repo.ts`):**
  - `biometric_profiles`: Plantillas biométricas cifradas (`AES-256-GCM`), hashes SHA-256, horarios LFT y topes de descuento autorizables por empleado.
  - `biometric_devices`: Lectores USB y smartphones vinculados con tokens de sesión locales firmados (`HMAC-SHA256`).
  - `biometric_logs`: Bitácora inmutable de asistencias (`ATTENDANCE_CHECKIN`) y autorizaciones (`POS_OVERRIDE`) con sello digital probatorio y réplica en `sync_queue`.

---

## 10. Arquitectura de Recursos Humanos (Nómina, Destajo y Freelancers), Auth Multi-Terminal y Configuración Corporativa

### 10.1 Módulo de Recursos Humanos (`/hr`)
- **Tablas SQLite Multitenant (`src/main/db/schema.sql`):**
  - `hr_departments`: Departamentos operativos con centro de costo.
  - `hr_employees`: Expedientes con soporte nativo para 4 esquemas salariales mediante `contract_type` (`'indeterminado'`, `'temporal'`, `'prueba'`, `'destajo'`, `'mixto'`, `'freelance'`, `'honorarios'`), `daily_salary`, `piece_rate` y `piece_unit`.
  - `hr_incidents`: Registro de vales de producción a destajo (`piecework`), entregables freelance (`freelance_fee`), bonos, horas extra, vacaciones y faltas.
  - `hr_payrolls`: Pre-nómina y liquidación consolidada con desglose JSON por trabajador y por esquema (`nominaCount`, `destajoCount`, `mixtoCount`, `freelanceCount`).
- **Repositorio e IPC (`src/main/db/repositories/hr.repo.ts`, `src/main/ipc/hr.handler.ts`):**
  - Soporta creación simultánea de cuenta de usuario en `users` (`createSystemUser`) al registrar un empleado, encolando ambos registros en `sync_queue` y disparando `syncTenantWithSupabase`.

### 10.2 Sincronización Multi-Terminal de Usuarios y Tenants (`Terminal X` → `Terminal Y`)
- **Auto-Descubrimiento en Arranque (`syncAllActiveTenantsWithSupabase` en `src/main/services/cloud-sync.service.ts`):**
  - Al iniciar el proceso `Main`, consulta las licencias remotas en Supabase (`sync_records` con `table_name = 'licenses'`), hidrata los `tenants` faltantes en SQLite local y descarga sus usuarios y catálogos.
- **Descubrimiento Just-in-Time en Login (`loginWithCloudSupport` en `src/main/ipc/auth.handler.ts`):**
  - Si un usuario creado en una **Terminal X** inicia sesión en una **Terminal Y**, el handler verifica y sincroniza las tablas de autenticación desde Supabase antes de validar el hash `scrypt`, asociando la sesión al `tenant_id` donde fue dado de alta.

### 10.3 ACL Granular (`src/shared/auth/permissions.ts`)
- Define `MODULE_PERMISSIONS_DETAIL` con permisos granulares por módulo.
- Las columnas `users.allowed_modules` y `users.custom_permissions` permiten personalizar tanto los módulos visibles como los permisos puntuales desde Superadmin (`LicenseManagerPage.tsx`) y Admin (`UsersPage.tsx`).

### 10.4 Identidad Corporativa (`CompanyConfig`), Diseñador de Etiquetas y ErrorBoundary
- **Repositorio de Configuración Corporativa (`src/main/db/repositories/company-config.repo.ts`):**
  - Persiste en `tenants.settings` (y sincroniza vía registro `:meta` en Supabase) el logotipo (`logoDataUrl`), membretes (`headerLine1..3`, `footerLine1..2`), rangos de tallas (`minSize`, `maxSize`, `PresetSizeRuns`), catálogo de colores (`colorsCatalog`) y parámetros dinámicos (`dynamicParams`).
- **Diseñador de Etiquetas (`LabelRenderer.tsx`, `LabelCanvas.tsx`, `LabelDesignerPage.tsx`):**
  - Soporta elementos `type: 'image'` y corrige la rotación `90°`/`270°` intercambiando `width` y `height` en `rotateActiveElement` y renderizando el contenido rotado centrado en `(el.height × el.width)` para coincidir 1:1 con el selector y permitir ajuste a `0 mm` de cualquier borde.
  - Incluye botón de "Muestra (1 Etiqueta)" para validar la salida física sin configurar lotes de impresión.
- **Protección de Rutas (`RouteErrorBoundary` en `src/renderer/src/app/router.tsx`):**
  - Todas las rutas definen `errorElement={<RouteErrorBoundary />}` para capturar cualquier excepción de renderizado con una pantalla corporativa de recuperación.

---

## 11. Arquitectura de Tenería y Curtido de Pieles, Auditoría Forense y Panel Gerencial Multi-Empresa

### 11.1 Módulo de Tenería y Curtido (`/tannery`)
- **Tablas Multitenant (`src/main/db/schema.sql` y `supabase/migrations/20261106_tannery_and_audit.sql`):**
  - `tannery_chemicals`: Catálogo de insumos y sales clasificadas por etapa (`pelambre`, `desencalado`, `piquelado`, `curtido_cromo`, `recurtido`, `engrase`, `anilina`, `acabado`).
  - `tannery_recipes` & `tannery_recipe_items`: Recetas maestras calculadas mediante porcentaje panadero (`bakers_percentage`) con base en el peso en Kg de piel cruda / wet-blue ingresado al tambor.
  - `tannery_batches`: Lotes de curtido con seguimiento de tambor (`drum_number`), peso de entrada (`input_kg`), costos acumulados y estado del ciclo (`raw_entry`, `in_process`, `variance_blocked`, `finished`, `cancelled`).
  - `tannery_batch_consumptions`: Consumos químicos reales vs teóricos con cálculo automático de variación porcentual. Si la variación excede `±5%`, el lote se bloquea automáticamente en estado `variance_blocked` hasta que un gerente o superadmin autorice la justificación formal.
  - `tannery_outputs`: Clasificación de piel medida en decímetros cuadrados ($dm^2$) por calidades (1ra, 2da, 3ra, retazo), calibre, color y acabado.
- **Cálculo de Costo y Rendimiento Industrial (`src/main/db/repositories/tannery.repo.ts`):**
  - $\text{Costo Total Lote} = \text{Costo Piel Cruda} + \text{Químicos Consumidos} + \text{Mano de Obra Directa} + \text{Gastos Indirectos (CIF)}$.
  - $\text{Rendimiento} = \frac{\text{Total } dm^2 \text{ obtenidos}}{\text{Total } kg \text{ ingresados}}$.
  - $\text{Costo Unitario Real} = \frac{\text{Costo Total Lote}}{\text{Total } dm^2 \text{ obtenidos}}$.
- **Inyección Automática al Almacén de Corte de Calzado:**
  - Al registrar la salida de piel, el repositorio invoca `saveProductionMaterial` con `category: 'corte'`, unidad `'dm2'` y el costo real unitario calculado, permitiendo que la manufactura de calzado absorba el costo exacto de la piel terminada.

### 11.2 Sistema de Bitácora y Auditoría Asíncrona de Alto Rendimiento (`/audit`)
- **Acceso Restringido:** Protegido por permiso `audit.view` y restringido estrictamente a roles `superadmin` y `admin`.
- **Buffer en Memoria sin Bloqueo (`src/main/db/repositories/audit.repo.ts`):**
  - Implementa una cola en memoria (`auditQueue`) que procesa los eventos mediante un temporizador de `250ms` o al alcanzar 8 elementos con `setImmediate`.
  - Los eventos se persisten en una sola transacción atómica de SQLite WAL (`flushAuditQueue`), logrando **cero impacto de latencia** en las respuestas IPC y en la interfaz.
  - Las consultas `listAuditLogs` y `getAuditStats`, así como el cierre de la aplicación (`before-quit` en `main.ts`), vacían el buffer de forma síncrona garantizando consistencia absoluta.
- **Intercepción Global de Acciones Mutantes (`src/main/ipc/registry.ts`):**
  - Todas las operaciones que modifican estado (`save`, `create`, `adjust`, `void`, `delete`, `receive`, `cancel`, `updateStage`, etc.) se auditan automáticamente registrando módulo, acción, usuario en sesión, parámetros saneados (`sanitizeForAudit`) y estatus (`success` o `failed` con mensaje de error).
- **Rastreo Automático de Navegación y Accesos a Módulo (`src/renderer/src/app/AppLayout.tsx`):**
  - Escucha cambios de ruta con `location.pathname` (con filtro anti-rebote de 8s) y registra eventos `ACCESO_MODULO` hacia cada pantalla (`/pos`, `/production`, `/tannery`, `/inventory`, `/hr`, etc.).
- **Auditoría de Autenticación (`src/main/ipc/auth.handler.ts`):**
  - Registra inicios de sesión exitosos (`INFO`), accesos denegados o fallidos (`SECURITY` con estatus `blocked`) y cierres de sesión (`LOGOUT`).

### 11.3 Panel Gerencial Multi-Empresa (`/admin-dashboard`)
- **Consolidación Ejecutiva Multi-Tenant (`src/main/db/repositories/admin-dashboard.repo.ts`):**
  - Presenta un panel holístico para superadministradores y directivos que sintetiza en una sola vista:
    1. Ventas de mostrador del día y acumuladas del mes por razón social.
    2. Existencias y alertas de inventario crítico.
    3. Órdenes de producción activas y pares de calzado programados.
    4. Lotes en tambores de tenería y decímetros cuadrados ($dm^2$) terminados.
    5. Plantilla de personal registrada en RH y estado del checador.
    6. Cola de sincronización pendiente y latencia de réplica con Supabase.

### 11.4 Reconfiguración del Reloj Checador LFT
- **Limpieza de Asistencia:** Handler `biometric.clearLogs` que elimina marcas previas y semillas de prueba.
- **Validación Estricta RH:** `recordBiometricEvent` y `listBiometricLogs` resuelven la identidad mediante `hr_employees` (código de empleado y credencial de recursos humanos), garantizando que solo los colaboradores dados de alta formalmente en el módulo de personal puedan checar asistencia o ser consultados en los reportes LFT.

### 11.5 Desacoplamiento de Navegación y Captura Matricial Modal
- **Despeje de Barra Superior Corporativa (`src/renderer/src/app/AppLayout.tsx`):**
  - Se eliminó el selector horizontal de áreas de la barra superior `TIER 1` para erradicar el hacinamiento visual.
  - La navegación primaria hacia todas las áreas y módulos del sistema se centraliza en el **Launcher (`/`)**.
  - La barra superior mantiene de forma limpia el acceso al Launcher, la marca del cliente, el breadcrumb del área activa y los controles de telemetría (estado Online/Offline, selector de almacén activo, manual contextual, alternador de tema claro/oscuro y perfil de usuario).
- **Captura Matricial de Pedidos en Modal (`src/renderer/src/pages/ProductionPage.tsx` y `Modal.tsx`):**
  - Se extendió el componente `Modal` con el tamaño `full: 'max-w-[97vw]'`.
  - La hoja de captura de pedidos estilo Excel de la pestaña de producción se encapsuló en un diálogo modal accesible (`showExcelOrderCapture`).
  - La tabla maestra de pedidos y la vista de detalle permanecen libres de obstrucción visual y conservan su posición fija en la pantalla principal.

### 11.6 Corridas por Medios Puntos y Captura Numérica de Alta Legibilidad
- **Avance por Medios Puntos (`SIZES_HALF_STEPS_10_TO_32` y `formatShoeSize`):**
  - Definido en [`src/renderer/src/components/purchases/PurchaseOrderPrintSheet.tsx`](file:///C:/Users/gela6/2026/omnicanal/src/renderer/src/components/purchases/PurchaseOrderPrintSheet.tsx) y consumido por [`ProductionPage.tsx`](file:///C:/Users/gela6/2026/omnicanal/src/renderer/src/pages/ProductionPage.tsx) y [`ProductionCardPrintSheet.tsx`](file:///C:/Users/gela6/2026/omnicanal/src/renderer/src/components/production/ProductionCardPrintSheet.tsx).
  - Genera secuencias numéricas con paso `0.5` (`10` a `32`) y formatea etiquetas con nomenclatura estándar de calzado (`12½`, `25½`, etc.).
  - Las bandas de puntos (`SIZE_BANDS`) y presets de corrida (`CORRIDA_PRESETS`) contemplan medios puntos completos.
- **Supresión Global de Spinners Numéricos (`src/renderer/src/styles/index.css`):**
  - Se configuró `-webkit-appearance: none` y `appearance: textfield` sobre `input[type='number']` y clase `.no-spinner`, complementado con `inputMode="numeric"` y sanitización regex `[^0-9]`.
- **Estilo de Celda `.erp-size-input`:**
  - Diseñado con tipografía monospace de 13px, peso 900 y alto contraste cromático (`bg-amber-100 text-slate-950` en modo claro y `bg-amber-950 text-amber-300` en modo oscuro) para una lectura inmediata y descanso visual del capturista.

### 11.7 Selector Dinámico de Diseños de Etiquetas en Producción
- **Integración con Repositorio de Plantillas (`window.posApi.labels.templatesList`):**
  - En [`src/renderer/src/pages/ProductionPage.tsx`](file:///C:/Users/gela6/2026/omnicanal/src/renderer/src/pages/ProductionPage.tsx), el modal de emisión de etiquetas (`cardLabelsModalOpen`) consulta las plantillas disponibles del tenant (`label_templates`) en la base de datos local SQLite.
  - Ofrece un selector en tiempo real que permite alternar entre el formato nativo integrado (**`ShoeLabel` 50 × 30 mm**) y cualquier plantilla configurada con el **Diseñador de Etiquetas** (`LabelTemplateRecord`).
  - El diseño seleccionado se renderiza dinámicamente utilizando [`LabelRenderer.tsx`](file:///C:/Users/gela6/2026/omnicanal/src/renderer/src/components/labels/LabelRenderer.tsx), mapeando los atributos de la tarjeta viajera (`marca`, `estilo`, `modelo`, `color`, `materialCorte`, `materialForro`, `materialSuela`, `talla`, `corrida`, `folio`, `barcode`, `orderFolio`, `customerName`).
  - Inyecta reglas de impresión nativa `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }` adaptadas a impresoras térmicas de rollo continuo (Zebra, Xprinter) y almacena la preferencia del usuario en `localStorage`.

### 11.8 Tarjetas Viajeras de Producción, Folios Correlativos e Impresión en Rollo Térmico Directo
- **Correspondencia 1:1 entre Hoja Semanal de Planta y Tarjetas de Producción:**
  - Cada hoja del Excel de programación representa una **Semana Laboral de Producción** (`production_schedules`).
  - **Cada fila de la hoja representa una Tarjeta Viajera de Producción** (`production_cards`), la cual representa a un **lote físico** de calzado con su propio desglose de puntos/tallas, modelo, piel y color, contenido en su correspondiente **Pedido de Cliente** (`production_orders`).
  - La columna **`FOLIO`** del Excel es explícitamente el **Número de Tarjeta Viajera** (`production_cards.folio`), por ejemplo `302`, `303`, `304`...
- **Gestión de Pedidos Pendientes sin Folio:**
  - Siguiendo la regla de planta ("el folio se asigna al programarse, si no tiene es que no está programado aún"), los renglones sin número de tarjeta se almacenan en `production_orders` con `status: 'pending'` y `schedule_id: NULL` (sin emitir tarjeta viajera en `production_cards`).
  - Al programarse posteriormente en una semana laboral (`assignOrdersToSchedule`), el sistema asigna el folio correlativo de la secuencia del talonario.
- **Unicidad de Tarjetas en SQLite:**
  - La tabla `production_cards` implementa la restricción `CONSTRAINT uq_prod_cards_schedule_folio UNIQUE (tenant_id, schedule_id, folio)` y la migración automática `rebuildProductionCardsIfOldConstraint` en [`src/main/db/client.ts`](file:///C:/Users/gela6/2026/omnicanal/src/main/db/client.ts), lo que permite que la numeración correlativa del talonario (1..1000) pueda reiniciarse entre diferentes ciclos o temporadas anuales sin generar colisión en la base de datos.
- **Modo Permanente de Impresión en Rollo Térmico Directo:**
  - La emisión de etiquetas está fija y optimizada permanentemente para **Rollo Térmico Continuo** (impresoras Zebra, TSC, Xprinter, Godex).
  - Reglas de estilo `@media print`:
    - `@page { size: Wmm Hmm !important; margin: 0mm !important; }`
    - `page-break-after: always !important; break-after: page !important;`
    - Avance forzado de 1 etiqueta por golpe térmico, suprimiendo márgenes blancos o desfases de cabezal.

### 11.10 Consolidado de Manufactura Barranca Boots: CxP Facturas/Remisiones, Destajos LFT, Avances y Piochas
- **Esquema Multitenant de Manufactura Especializada:**
  - **`production_supplier_invoices`:** Registro y Cuentas por Pagar de insumos de fábrica (`invoice_number`, `invoice_type`: `'factura'` / `'remision'`, `supplier_name`, `amount`, `subtotal`, `iva`, `retention`, `invoice_date`, `due_date`, `status`, `notes`).
  - **`production_piecework_rates`:** Tabulador maestro LFT de tarifas por par (`fraction_code`, `fraction_name`, `department`, `model_type`, `rate_per_pair`, `notes`).
  - **`production_piecework_logs`:** Registro semanal de liquidación de destajo por operario (`employee_id`, `employee_name`, `week_number`, `year`, `fraction_code`, `fraction_name`, `pairs_completed`, `rate_per_pair`, `total_amount`, `paid_at`).
  - **`production_department_progress`:** Monitoreo diario de producción por departamentos de planta (`date`, `department`, `order_folio`, `model`, `target_pairs`, `completed_pairs`, `supervisor_name`, `notes`).
  - **`production_piochas`:** Control de calidad, piochas y mermas en calzado (`date`, `order_folio`, `model`, `pairs_affected`, `department_fault`, `reason`, `action_taken`, `cost_impact`, `status`).
- **Canales IPC y Repositorio (`src/main/db/repositories/production.repo.ts`):**
  - `pos:production:supplierInvoices:list`, `pos:production:supplierInvoices:save`
  - `pos:production:pieceworkRates:list`, `pos:production:pieceworkLogs:list`
  - `pos:production:departmentProgress:list`
  - `pos:production:piochas:list`, `pos:production:piochas:save`
- **Módulos y Pantallas Integradas:**
  - `SupplierInvoicesSubTab.tsx` (Facturas y Remisiones CxP de Proveedores: sumatorias por proveedor de Cargos, Abonado y Saldo en encabezado/subtotal alineado y `<tfoot>` general, antigüedad de saldos `0–30`/`31–60`/`61–90`/`+90` días, concentración Top 5 acreedores y botón **Imprimir Saldos** que abre `SupplierPayablesPrintSheet.tsx` con el estado de cuentas por pagar agrupado por proveedor —resumen, detalle opcional de comprobantes, gran total y firmas— listo para imprimir/PDF).
  - `PieceworkTab.tsx` (Pestaña 5 en Recursos Humanos - Destajos por Fracción y Tabulador LFT).
  - `DepartmentProgressSubTab.tsx` (Pestaña "Etapas Planta" en Módulo de Producción).
  - `PiochasSubTab.tsx` (Pestaña "Calidad & Piochas" en Módulo de Producción).

---

## 12. Arquitectura Modular SOLID y Abstracción de Proveedores de Datos (Puertos y Adaptadores)

Para evitar que un cambio en un módulo rompa otro y permitir cambiar o combinar proveedores de persistencia (`SQLite`, `PostgreSQL / Servidor Propio`, `HTTP API` o `Memory`) o nuevos marketplaces sin reescribir la lógica de negocio ni la interfaz de usuario, **el 100% de los 28 dominios y controladores IPC del sistema** sigue una arquitectura **Clean / Hexagonal (Ports & Adapters + Strategy)** complementada con *code-splitting* por ruta (`React.lazy`).

### 12.1 Mapa de Capas Desacopladas

```mermaid
flowchart LR
  UI["Renderer (PosPage.tsx)"] --> Domain["Dominio Puro Compartido\n(src/shared/domain/sales/*)"]
  UI --> Contract["Contrato Segregado ISP\n(src/shared/types/contracts/sales.contract.ts)"]
  Handler["Handler IPC Declarativo\n(registerModularIpcHandler)"] --> Service["Caso de Uso / Aplicación\n(SalesApplicationService)"]
  Service --> Domain
  Service --> Ports["Puertos Asíncronos DIP\n(IUnitOfWork + ISalesRepository + ISyncOutboxPort)"]
  Sqlite["Adaptador SQLite\n(SqliteSalesRepository)"] -. implementa .-> Ports
  Memory["Adaptador En Memoria\n(createMemoryDataProvider)"] -. implementa .-> Ports
  Remote["Adaptador Remoto Futuro\n(PostgreSQL / HTTP API)"] -. implementa .-> Ports
```

### 12.2 Ubicación de las Piezas Base

1. **Contratos Segregados (`ISP`) y Tipado Fuerte:** `src/shared/types/contracts/` contiene los 7 contratos de dominio (`sales`, `commercial`, `channels-and-reports`, `production`, `technical-sheets`, `operations`, `platform`) con DTOs concretos (sin retornos `Promise<any>`) y `PosRealtimeEventPayloadMap` / `PosRealtimeOnFn` para canales en tiempo real. `src/shared/types/pos-api.ts` actúa únicamente como fachada de composición retrocompatible para `window.posApi`.
2. **Dominio Puro Compartido (`SRP`):** `src/shared/domain/` (`sales/`, `production/`, `technical-sheets/`). Funciones deterministas sin SQL ni Electron compartidas por React y Node (precios y blindaje estricto de remates `is_clearance = 1` en `resolveEffectiveUnitPrice`, corridas por medios puntos, consolidación de lotes y talonario `0..999`, costeo de BOM + mano de obra + costos indirectos y explosión de materiales).
3. **Puertos y Contenedor de Proveedores de Datos (`DIP` / `LSP`):**
   - `src/main/core/persistence/ports/`: Puertos asíncronos (`IUnitOfWork`, `ISyncOutboxPort`, `ISalesRepository`, `IProductionRepository`, `ITechnicalSheetsRepository`, `ICommercialRepository`, `IChannelsAndReportsRepository`, `IOperationsRepository`, `IPlatformRepository` incluyendo `ITicketsRepositoryPort`) sin tipos de `better-sqlite3`.
   - `src/main/core/persistence/provider-registry.ts`: Registro central idempotente (`hasDataProvider`, `registerDataProvider`, `setActiveDataProvider`, `getDataProvider`, `resolveDomainRepository`) que preserva la instancia singleton de `DataProviderContainer` y el mutex de `SqliteUnitOfWork` entre llamadas IPC.
4. **Conectores Enchufables de Canales (`OCP` / `Strategy`):** `src/main/modules/channels/channel-connector.port.ts` (`IChannelConnector` + `registerChannelConnector`). Permite añadir conectores de e-commerce (`woocommerce`, `mercadolibre`, `shopify`, `facebook`, `tiktok_shop`, `amazon`) sin cadenas `if/else`.
5. **Adaptadores de Persistencia y Rendimiento SQLite (`LSP` / `OCP`):**
   - `src/main/db/providers/sqlite/`: Adaptadores concretos para los dominios sobre `better-sqlite3`, con aislamiento `tenant_id = ?`, consultas agrupadas `WHERE ... IN (...)` sin N+1, folios offline-safe (`V000001-XXXX`) e índices compuestos por `(tenant_id, ...)`.
   - `src/main/db/providers/memory/`: Adaptador en memoria (`createMemoryDataProvider`) con *rollback* transaccional para pruebas sin SQLite.
6. **Casos de Uso, Raíz IPC Limpia, ACL y Code-Splitting UI (`SRP` / `OCP`):**
   - `src/main/modules/`: Servicios de aplicación (`sales`, `commercial`, `channels`, `production`, `technical-sheets`, `operations`, `platform`) desacoplados de adaptadores SQLite concretos.
   - `src/main/core/ipc/create-ipc-handler.ts` y `src/main/ipc/*.handler.ts`: Los handlers declaran explícitamente permisos (`admin_dashboard.view`, `audit.view`, `production.manage`, `biometrics.manage`, `requireSession`), auditoría, *tombstones* y saneamiento de datos pre-login (`licenses.list`), sin *monkey-patching* sobre `ipcMain.handle`.
   - `src/renderer/src/`: Carga diferida (`React.lazy` + `Suspense`) en `router.tsx`, sub-tabs de `ProductionPage.tsx` y overlays de `AppLayout.tsx`, CSS sin `background-attachment: fixed` ni `backdrop-filter` anidados en `apple-workspace.css`, `CURRENCY_FMT` singleton en `helpers.ts`, hidratación bajo demanda + WebP en `TechnicalSheetsPage.tsx` y timers condicionales / `useDeferredValue` / memos estables en tablas y POS.

### 12.3 Cómo Conectar un Nuevo Proveedor de Datos (ej. PostgreSQL o API HTTP)

1. Implementar `IUnitOfWork`, `ISyncOutboxPort` y los puertos de repositorio (`ISalesRepository`, etc.) en `src/main/db/providers/<nuevo-proveedor>/`.
2. Registrar la fábrica al inicializar la aplicación:
   ```ts
   registerDataProvider('postgres', () => createPostgresDataProvider(pgPool))
   setActiveDataProvider('postgres')
   ```
3. Ni `SalesApplicationService`, ni `sales.handler.ts`, ni las pantallas en `src/renderer/` requieren modificaciones.









---

## 13. Service Desk / Helpdesk de Tickets (`/tickets`)

Módulo global de soporte: reporte de fallas, solicitudes de cambio o de área, anomalías y soporte técnico.

### 13.1 Piezas
| Capa | Archivo |
|---|---|
| Tablas | `src/main/db/schema.sql` → `support_tickets`, `support_ticket_comments` (comentarios y eventos de historial, `kind = 'comment' \| 'event'`) |
| Puerto / Adaptador | `ITicketsRepositoryPort` en `IPlatformRepository` (`src/main/core/persistence/ports/platform.repository.port.ts` → `sqlite-platform.repository.ts`) + `PlatformApplicationService` |
| Repositorio | `src/main/db/repositories/tickets.repo.ts` |
| IPC | `src/main/ipc/tickets.handler.ts` (canales `pos:tickets:*` en `ipc-channels.ts`), registrado en `registry.ts` |
| Contrato | `TicketsApiContract` y tipos `SupportTicket*` en `src/shared/types/contracts/platform.contract.ts` |
| UI | `src/renderer/src/pages/TicketsPage.tsx` (ruta `/tickets`, workspace *system*) |

### 13.2 Permisos y visibilidad
- `tickets.create`: todos los roles; ve y comenta solo los tickets que creó, y puede cerrarlos/reabrirlos.
- `tickets.manage`: admin, supervisor y superadmin; ve todos los tickets del tenant, asigna, cambia estado/prioridad, resuelve, escribe notas internas y consulta `stats` y `agents`.
- Superadmin: ámbito global (`tenantId = null` en el repositorio), ve tickets de todas las empresas presentes en su base local.
- `hasModule('tickets')` siempre devuelve `true` (`AuthProvider.tsx`): no se restringe por licencia.
- Las notas internas (`is_internal = 1`) se filtran en `listTicketComments` para quien no tiene `tickets.manage`.

### 13.3 Sincronización
- `support_tickets` y `support_ticket_comments` están en `SYNC_TABLES_ORDERED` (`src/main/db/sync-tables.ts`): los triggers de outbox se instalan solos y el sync genérico los sube/baja. Los handlers llaman a `scheduleTenantCloudSync` tras cada mutación.
- El folio es `TK-AAMMDD-XXXX` con sufijo aleatorio para evitar colisiones entre terminales offline (no usar contadores).
- Los tickets del tenant `system` no se sincronizan (regla de los triggers); un superadmin con sesión `system` crea sus tickets en el tenant resuelto por `resolveTenantId`.
- Los handlers usan la política `mutation` de `registerModularIpcHandler` para mantener bitácora y programación automática de sincronización (`scheduleTenantCloudSync`), además del historial propio (`kind = 'event'`).
- Los comentarios son inmutables (solo `created_at`); los tickets resuelven conflictos por `updated_at`.

---

## 14. Costos indirectos, Ficha Muestras y Hoja de Costos

### 14.1 Modelo y persistencia
- Contrato: `TechnicalSheetIndirectCostItem { id, concept, costPerPair, notes? }` en `src/shared/types/contracts/technical-sheets.contract.ts`; `TechnicalSheetRow.indirectCostItems` / `totalIndirectCostPerPair` y `SaveTechnicalSheetInput.indirectCostItems`.
- Dominio: `calculateTechnicalSheetCosting(bom, labor, indirect)` devuelve `totalIndirectCostPerPair` y suma los tres totales en `totalCombinedCostPerPair` (`src/shared/domain/technical-sheets/bom-calculator.ts`).
- SQLite: columnas `indirect_cost_items_json` y `total_indirect_cost_per_pair` en `product_technical_sheets` (`schema.sql` + `addColumnIfMissing` en `client.ts`).
- Adaptadores: `PersistTechnicalSheetRecord` incluye `indirectCostItems` y `totalIndirectCostPerPair`; el repositorio SQLite y el proveedor en memoria los serializan/mapean.

### 14.2 Impresión
- `TechnicalSheetMuestrasPrintSheet.tsx`: formato carta de **3 hojas** (Diseño & Desarrollo). Hoja 1: referencia + campos + CORTE + PESPUNTE/BORDADO. Hoja 2: MONTADO/ADORNO + notas + firmas. Hoja 3: 2 tarjetas rectangulares de identificación del modelo (`ESTILO`, `HORMA`, `TUBO`, `CHINELA`, `TIPO DE SUELA` + logotipo en esquina inferior derecha via `SampleIdentificationCards`) y fotografías secundarias debajo únicamente si están cargadas.
- `TechnicalSheetPrintSheet.tsx` conserva el modo **`mode="costs"`** para la **Hoja de Costos** (BOM, mano de obra, indirectos, total par/lote).
- En `TechnicalSheetsPage.tsx`: botón **“Imprimir Ficha”** abre Muestras (3 hojas) y **“Hoja de Costos”** abre el modo costs.

### 14.3 Captura por bloques, portapapeles e importación Excel multi-hoja
- **Plantilla de bloques compartida:** `src/shared/domain/technical-sheets/sheet-template.ts` define la distribución única para captura UI, exportación al portapapeles y lectura Excel (`TEMPLATE_HEADER_ROWS`, `TEMPLATE_CORTE_ROWS`, `TEMPLATE_PESPUNTE_ROWS`, `TEMPLATE_BORDADO_ROWS`, `TEMPLATE_MONTADO_ROWS`, `TEMPLATE_ADORNO_ROWS`, `TEMPLATE_NOTES_ROWS`, `TEMPLATE_EXTRA_ROWS`), junto con `buildTemplateClipboardText`, `workbookRowsToClipboardText` y `mergeSpecsPatch`.
- **Parser de portapapeles:** `src/shared/domain/technical-sheets/clipboard-parser.ts` (`parseTechnicalSheetClipboard`, `parseClipboardTsvGrid`, `normalizeClipboardLabel`) interpreta tablas TSV de Excel (incluyendo bloques departamentales, cajas verticales acotadas por columna como `GRABADO DE SUELA` / `SERIGRAFIA` / `COMENTARIOS`, `SINTETICO FONDO` → `corte.piel_fondo`, proveedores/comentarios de corte y comillas desbalanceadas) o pares `CAMPO: Valor` para mapearlos a `TechnicalSheetSpecifications` y encabezados.
- **Lector multi-hoja OOXML e imágenes:** `src/main/modules/technical-sheets/workbook-reader.ts` (`readTechnicalSheetsWorkbook`) itera todas las hojas no vacías del libro `.xlsx` / `.xlsm` / `.xls`, serializa cada hoja con `workbookRowsToClipboardText` y extrae del contenedor CFB/ZIP las relaciones `xl/workbook.xml` → `xl/worksheets/_rels/*.rels` → `xl/drawings/drawing*.xml` → `xl/media/*` (ignorando formas colapsadas `cx="0"`/`cy="0"`), devolviendo la foto de `COPIAR REFERENCIA` en `images.finished` y hasta 6 vistas adicionales en `images.other`.
- **Canales IPC:**
  - `pos:technicalSheets:parseWorkbook` (`src/main/ipc/technical-sheets.handler.ts`, `permission: 'production.manage'`, expuesto en `window.posApi.technicalSheets.parseWorkbook`).
  - `pos:system:readClipboard` (`src/main/ipc/system.handler.ts`, `requireSession: true`, expuesto en `window.posApi.system.readClipboard`): lee texto e imagen (`electron.clipboard.readImage()`) desde el proceso principal, optimizándose a WebP en el renderer vía `optimizeDataUrlToWebP` (`src/renderer/src/lib/image-optimizer.ts`).

---

## 15. Teclado táctil de Lavandería

- Componente: `src/renderer/src/components/laundry/LaundryTouchKeyboard.tsx`, montado **solo** dentro de `LaundryPage` (`data-accent="laundry"`).
- Detección: `navigator.maxTouchPoints` o `matchMedia('(pointer: coarse)')`; preferencia persistida en `localStorage` (`omnicanal.laundry.touchKeyboard`) y botón flotante para activar/desactivar.
- Comportamiento: escucha `focusin`/`focusout` en `document`; panel fijo `z-[70]` con teclas ≥46 px, QWERTY español (Ñ), símbolos, shift, espacio, borrar y enter. En campos numéricos usa layout numérico.
- Inyección: setter nativo del prototipo (`HTMLInputElement`/`HTMLTextAreaElement`) + evento `input` para que React actualice el estado. Respeta `selectionStart/End`.
- Decimales en `type="number"`: al enfocar se cambia temporalmente a `type="text"` con `inputMode="decimal"` y se restaura al ocultar/desmontar.
- El bloqueo de interacción del onboarding y los modales quedan por encima del contenido; el teclado se oculta con Esc o al salir del módulo.

---

## 16. Onboarding interactivo por pantalla (spotlight)

- Datos: `src/renderer/src/components/help/tour-data.ts` (`SCREEN_TOURS` por `routePrefix`, `GLOBAL_STEPS`, `findScreenTour`). Cada paso es `{ target, title, body }` y apunta a un atributo `data-tour="…"`.
- UI: `src/renderer/src/components/help/ScreenOnboardingTour.tsx`:
  - Overlay `z-[90]` que oscurece todo; el elemento objetivo se ilumina con un “hueco” (`boxShadow: 0 0 0 100vmax rgba(2,6,23,.78)` + anillo cyan).
  - Tarjeta con progreso y **Anterior / Siguiente / Saltar / Finalizar**; teclado `Esc`, `←`, `→`, `Enter`; foco en la tarjeta.
  - **Bloqueo total**: el overlay captura clics; solo avanzan los botones del tour.
  - Si un `data-tour` específico no existe, el paso ilumina `data-tour="page-content"` como respaldo.
  - Marca visto en `localStorage` (`omni.onboarding.seen.<ruta>`), sin auto-apertura.
- Integración: `AppLayout.tsx` expone el botón **Onboarding** y las anclas globales `global-launcher`, `global-topbar`, `global-search`, `global-warehouse`, `global-network`, `global-help`, `global-onboarding` y `page-content`.
- Anclas específicas existentes: POS (`pos-search`, `pos-customer`, `pos-discount`, `pos-pay`), Inventario (`inventory-filters`, `inventory-table`, `inventory-labels`), Sync (`sync-url`, `sync-token`, `sync-test`, `sync-run`, `sync-reset`), Fichas Técnicas (`ts-model`, `ts-tabs`, `ts-bom`, `ts-indirect`, `ts-summary`, `ts-print`, `ts-costs`) y Lavandería (`laundry-orders`, `laundry-machines`, `laundry-checkout`, `laundry-supplies`, `laundry-keyboard`).

---

## 17. Motor Nativo en Rust: Impresión Directa RAW, Servidor Sync Sharded y Puente Tauri v2

Para escalar la sincronización multi-sucursal, reducir consumo de RAM y habilitar impresión térmica directa sin pasar por diálogo HTML/PDF del navegador, el repositorio incorpora un workspace nativo en `rust/` documentado paso a paso en [MIGRACION_RUST_CONTINUIDAD.md](./MIGRACION_RUST_CONTINUIDAD.md).

### 17.1 Crates en `rust/`
- `rust/crates/omnicanal-core`: lista ordenada de las 58 tablas de sincronización (`SYNC_TABLES_ORDERED`), `stable_json` (serialización determinista compatible con `omnicanal_sync.pb.js`), `doc_id_to_uuid` y reglas de dominio puras (medios puntos `25½`, blindaje de remates `is_clearance = 1` y tolerancia `±5%` en tenería).
- `rust/crates/omnicanal-print` + `rust/crates/omnicanal-print-cli`: motor RAW sobre **Win32 Spooler (`winspool.dll`: `OpenPrinterW`/`WritePrinter`)** y **TCP `:9100`**, con compiladores `ESC/POS` (tickets 58/80 mm, CP1252, `[REMATE]`, Code-128, corte y cajón RJ11), `ZPL II` y `TSPL2`.
- `rust/crates/omnicanal-sync-server`: servidor `Axum` + `Tokio` + SQLite WAL **sharded por `license_key`** (`catalog.db` + `shards/<LICENCIA>.db`), SSE `/api/realtime`, compresión HTTP y migrador `--import-pb-data` desde `pb_data/data.db` de PocketBase, con instalador Tailscale en `server/rust-sync/Instalar-RustSync-Tailscale.ps1`.

### 17.2 Integración IPC (`directPrint`) y Shell Nativo Tauri v2 (Paridad Completa `M5`–`M8`)
- **Canales IPC:** `pos:directPrint:*` en `src/shared/ipc-channels.ts`, contrato `DirectPrintApiContract` en `src/shared/types/contracts/channels-and-reports.contract.ts`, handler con ACL en `src/main/ipc/direct-print.handler.ts` y servicio `src/main/services/native-print.service.ts` (usa `omnicanal-print-cli.exe` cuando está compilado y mantiene fallback TCP/Preview en Node/TS).
- **Backend unificado `omnicanal-desktop-core` + `src-tauri/`:** Implementa la paridad completa **32/32 familias IPC** (**245/245** canales invoke + `pos_window_startDragging` = **246 comandos Tauri** y evento `pos:window:state-changed`), diálogos nativos sin plugins extra (`native_dialogs.rs`), lectura `.xlsx`/`.csv` (`excel.rs`), auto-updater sobre el servidor propio (`updater.rs`), servidor LAN biométrico WS `:45890..=45900` (`biometric.rs`) y OmniAsistente cloud ligero + motor determinista `offline_local` (`assistant.rs`).
- **Puente Tauri v2:** `src/renderer/src/platform/pos-api-bridge.ts` (`getPosApi`, `installPosApiBridge`, `isTauriRuntime`, `channelToTauriCommand`) inyecta `window.posApi` en Tauri permitiendo reutilizar el 100% del frontend React, mientras Electron (`npm run dev`) sigue operativo en paralelo para desarrollo local.
- **Compilación y validación:** `npm run build:rust` (binarios Fase 1), `npm run verify:tauri:parity` (valida `scripts/verify-tauri-ipc-parity.cjs`), `npm run build:tauri:remote` (tests en Linux + cross-compilación `resources/bin/omnicanal-pos-tauri.exe` vía `cargo-xwin`) y `npm run start:tauri`.
