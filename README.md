# Omnicanal POS - Sistema de Punto de Venta Offline-First

Sistema de Punto de Venta (POS) de escritorio nativo, multiplataforma (Windows, Linux, macOS), multi-tenant, multialmacén/multipunto de venta, con sincronización omnicanal (Shopify, WooCommerce, Meta Commerce).

## Características

- **Electron + TypeScript**: Aplicación de escritorio multiplataforma
- **React + Vite + Tailwind CSS**: Interfaz moderna y responsiva
- **SQLite (better-sqlite3)**: Base de datos local con rendimiento síncrono offline-first
- **Arquitectura segura**: Context Bridge, IPC seguro, separación Main/Preload/Renderer
- **Multi-tenant**: Aislamiento completo por `tenant_id`
- **Multialmacén/Multipunto**: Soporte para Almacén Puro, POS Puro y POS Mixto
- **Sincronización**: Cola `sync_queue` para sincronización asíncrona con APIs externas
- **Importador CSV**: Importación automática del catálogo de Facebook con reglas de stock

## Requisitos del Sistema

- Node.js 18+ (recomendado 20+)
- npm o pnpm
- Windows 10/11, Linux o macOS

## Instalación

### 1. Clonar e instalar dependencias

```bash
npm install
```

### 2. Desarrollo

Para ejecutar en modo desarrollo con recarga en caliente:

```bash
npm run dev
```

### 3. Compilación

#### Compilar para distribución

```bash
npm run build
```

#### Compilar para Windows

```bash
npm run build:win
```

#### Compilar para Linux

```bash
npm run build:linux
```

#### Compilar para macOS

```bash
npm run build:mac
```

### 4. Verificación de tipos

```bash
npm run typecheck
```

### 5. Smoke test del proceso main

```bash
npm run smoke
```

Ejecuta los handlers IPC en un entorno aislado (base de datos temporal) y valida almacenes,
transferencias, canales, ventas y arqueos.


## Configuración Inicial

### Tenant y Almacén por Defecto

- **Tenant**: `eskinboots`
- **Almacén Principal**: Código `main`, tipo `mixed` (POS Mixto con stock local)

### Importación del Catálogo CSV

El importador lee catálogos de Facebook. El parser es compatible con RFC 4180
(respeta comillas y saltos de línea/comas dentro de las descripciones, algo que el
export real incluye).

Soporta dos formatos:

- **Export con variantes** (`catalogo (2).csv`): una fila por talla/color. Las filas se
  agrupan por `item_group_id` en **un solo producto** y se crea una **variante por
  combinación talla/color**. El precio de cada talla se guarda en
  `product_variants.price_override` y es el que usa el POS al cobrar.
- **Export simple** (`catalogo.csv`): una fila por producto, sin variantes.

Reglas de stock aplicadas a cada producto/variante:

- Las existencias se **reparten al azar entre las variantes** del producto (no todas con el mismo stock), con un ~12% de combinaciones agotadas a propósito para poder mostrar la disponibilidad real en el POS.
- Cada producto recibe un **código de barras EAN-13 válido** (generado del SKU) listo para imprimir.
- Se marca `external_type = 'facebook'` y `external_id = item_group_id`

#### Ejecutar importación

Desde la interfaz:

1. Coloca el CSV en la raíz del proyecto (o en `resources/` para el empaquetado)
2. Navega a **Importar CSV** en el menú lateral
3. Escribe el nombre del archivo (por defecto `catalogo (2).csv`) y elige el almacén destino
4. Haz clic en **"Importar CSV con reglas"**

Desde la línea de comandos (actualiza la base de datos real, bajo Electron):

```bash
npm run import:catalog                        # catalogo (2).csv -> almacén main
npm run import:catalog -- "catalogo.csv"      # otro archivo
npm run import:catalog -- "catalogo (2).csv" cedis-01
```

## Estructura del Proyecto

```
omnicanal-pos/
├── src/
│   ├── main/           # Proceso Principal (Node/Electron)
│   │   ├── app/        # Bootstrap y ventanas
│   │   ├── db/         # SQLite, esquema, repositorios e importadores
│   │   ├── ipc/        # Handlers IPC seguros
│   │   └── services/   # Lógica de negocio
│   ├── preload/        # Context Bridge (puente seguro)
│   ├── renderer/       # Proceso Renderizado (React + Vite + Tailwind)
│   └── shared/         # Tipos y constantes compartidos
├── out/               # Archivos compilados
└── dist/              # Paquetes de distribución
```

## Seguridad

- **Context Isolation**: Habilitado (`contextIsolation: true`)
- **Node Integration**: Deshabilitado (`nodeIntegration: false`)
- **Sandbox**: Habilitado para mayor seguridad
- **IPC Whitelist**: Solo canales autorizados expuestos al renderer
- **Filtro por tenant**: Todas las consultas filtran por `tenant_id`

## Esquema de Base de Datos

Tablas principales:
- `tenants` - Multi-tenant
- `warehouses` - Almacenes/Puntos de Venta (warehouse/pos/mixed)
- `products` - Catálogo de productos
- `inventory` - Stock por almacén
- `sales` - Ventas offline-first
- `sale_items` - Líneas de venta
- `stock_transfers` / `transfer_items` - Transferencias entre nodos
- `pos_sessions` - Cajas, turnos y arqueos
- `sales_channels` - Canales Shopify/WooCommerce/Facebook
- `sync_queue` - Cola de sincronización omnicanal

## Uso

1. **Inicio**: Dashboard principal
2. **Punto de Venta**: Realizar ventas 100% offline
3. **Inventario**: Consultar stock por almacén
4. **Historial de ventas / Reportes**: Tickets, filtros por fecha y resumen por método de pago
5. **Cajas y arqueos**: Turnos de cajero, fondo inicial y corte de caja
6. **Almacenes / Nodos**: Alta y edición de nodos (CEDIS, POS puro, mixto)
7. **Transferencias**: Traslados internos con estados (en tránsito, recibido, cancelado)
8. **Canales**: Vinculación de Shopify, WooCommerce y Facebook/Meta
9. **Importar CSV**: Importar catálogo de Facebook
10. **Sincronización**: Gestionar cola de sincronización
11. **Configuración**: Almacén activo y configuración del sistema


## Notas Técnicas

- La base de datos SQLite se guarda en: `%APPDATA%/eskinboots-pos/pos.db` (Windows)
- Las ventas se registran 100% offline y se encolan para sincronización
- Los movimientos de stock respetan el tipo de rol del almacén (mixed/pos/warehouse)
- El importador usa transacciones para garantizar integridad de datos

## Cobro, códigos de barras y exportación

### Cobro en el POS

Al dar clic en **Cobrar** se abre el modal de pago. Se puede cobrar con **una sola forma
 de pago o combinarlas** (efectivo, tarjeta, transferencia y depósito). Cada forma guarda su
importe y, las que no son efectivo, una referencia opcional. El cambio se calcula con el
efectivo que entrega el cliente y, al confirmar, se muestra el **ticket en un modal** para
imprimirlo (la regla `@media print` de `styles/index.css` imprime sólo el ticket).

Detrás:

- Tabla `sale_payments`: una fila por forma de pago de la venta.
- `sales.payment_method` queda con la forma única o `mixed` cuando son varias.
- El arqueo de caja reparte los importes por forma de pago real (efectivo al efectivo,
tarjeta a tarjeta) aunque la venta haya sido mixta.

### Códigos de barras

- Generación **EAN-13 sin dependencias** (`src/shared/lib/barcode.ts`): dígito verificador y
  patrón de barras son algorítmicos. El componente `<Barcode />` los dibuja en SVG.
- El importador asigna un código a cada producto (prefijo `200`); se puede regenerar o
  reasignar con `pos:products:setBarcode`.
- **Lector de códigos de barras**: los lectores USB escriben como un teclado que termina en
  Enter. El hook `useBarcodeScanner` detecta esa ráfaga y agrega el producto al carrito
  (también funciona escribiendo el código en el buscador y presionando Enter).

### Exportación de datos y reportes

`pos:export:saveCsv` abre el diálogo nativo para guardar y escribe el archivo con BOM, así
Excel abre los acentos correctos. Requiere el permiso `reports.export`.

### Interfaz

- Tokens semánticos en `tailwind.config.js` (`surface`, `line`, `ink`, `brand`, `danger`…)
  y base global en `styles/index.css` (foco visible en todos los controles, respeto de
  `prefers-reduced-motion`, scrollbars consistentes).
- Componentes compartidos en `src/renderer/src/components/ui/`: `Button`, `Field` (label +
  error + hint accesibles), `Card`, `Modal` (trampa de foco y Escape), `Table`, `Badge`,
  `EmptyState`, `SkeletonRows`, `Thumb` y `ViewModeToggle`.
- Las tablas de registro pueden mostrarse como **tabla, lista o iconos**, con miniatura de la
  imagen del producto y cifras tabulares.

## Soporte

Para soporte técnico o consultas, contactar al equipo de desarrollo.
