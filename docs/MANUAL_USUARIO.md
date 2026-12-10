# Manual de Usuario Operativo y Base de Conocimiento — Omnicanal ERP & POS (v2026 Enterprise)

> **Propósito:** Guía oficial paso a paso y base de conocimiento funcional (RAG local) para operadores, supervisores y administradores. Cada sección `## Módulo:` está optimizada para lectura directa y consulta instantánea desde `OmniAssistantService`.

---

## Mapa General de Atajos de Teclado, Paleta `Ctrl+K` y los 8 Entornos (Workspaces)

- **Palabras clave RAG:** atajos de teclado, teclas rapidas, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12, ctrl+k, ctrl+b, ctrl+espacio, shift+f2, ctrl+1, ctrl+2, ctrl+3, ctrl+4, ctrl+5, ctrl+6, ctrl+7, ctrl+8, workspaces, areas operativas, menu lateral, buscador global.

El sistema organiza sus módulos en **8 Áreas Operativas (Workspaces)** dentro del menú lateral colapsable (`Ctrl + B`) y en la **Consola Central (`/`)**:

1. **`Ctrl + 1` — Punto de Venta y Cajas (`pos`):** Mostrador POS (`/pos`), Tickets y Créditos (`/sales`), Corte de Turno (`/cash`) y Reportes de Venta (`/reports`). El rol **Cajero (`cashier`)** aterriza directamente en `/pos`.
2. **`Ctrl + 2` — Inventarios y Calzado (`inventory`):** Kardex y Tallas (`/inventory`), Importar Catálogo Excel/CSV (`/import`) y Diseñador Visual de Etiquetas (`/label-designer`).
3. **`Ctrl + 3` — Comercial y Proveedores (`commercial`):** Clientes Mayoristas (`/customers`), Proveedores (`/suppliers`) y Pedidos de Compra Matriciales (`/purchases`).
4. **`Ctrl + 4` — Multialmacén y Sucursales (`logistics`):** Sucursales y Bodegas (`/warehouses`) y Traspasos entre Almacenes (`/transfers`).
5. **`Ctrl + 5` — Configuración y Sistema (`system`):** Identidad y Ajustes (`/config`), Sincronización PocketBase (`/sync`), Usuarios y ACL (`/users`), Canales Omnicanal (`/channels`), Dashboard Multi-Empresa (`/admin-dashboard`), Bitácora de Auditoría (`/audit`), Licencias (`/licenses`) y Centro de Ayuda (`/help`).
6. **`Ctrl + 6` — Producción de Calzado e Insumos (`production`):** Planta de Producción (`/production`), Fichas Técnicas y BOM (`/technical-sheets`) y Tenería y Curtido (`/tannery`).
7. **`Ctrl + 7` — Recursos Humanos y Checador LFT (`checador`):** Recursos Humanos y Nómina (`/hr`) y Checador Biométrico LFT (`/checador`).
8. **`Ctrl + 8` — Lavandería y Autoservicio (`laundry`):** Sala de Lavado, Rentas, Encargos e Insumos (`/laundry`).

### Tabla Maestra de Atajos Globales y de Mostrador

| Atajo de Teclado | Acción / Módulo Destino | Ruta / Contexto | Permiso Requerido |
| :--- | :--- | :--- | :--- |
| **`Ctrl + K`** | Abrir **Paleta Global de Comandos** (ir a módulo, buscar SKU o ejecutar acción) | Global | Sesión activa |
| **`Ctrl + B`** | Contraer o expandir **Menú Lateral (Sidebar)** | Global | Sesión activa |
| **`Ctrl + Espacio`** o **`Shift + F2`** | Mostrar u ocultar **OmniAsistente IA** (texto y voz Push-to-Talk) | Global | Sesión activa |
| **`F1`** | Abrir **Centro de Ayuda y Manual Operativo** | `/help` | `help.view` |
| **`F2`** | Ir a **Caja Registradora (Terminal POS)** | `/pos` | `pos.view` |
| **`F3`** | Ir a **Kardex, Tallas e Inventario** | `/inventory` | `inventory.view` |
| **`F4`** | Ir a **Tickets, Créditos e Historial de Ventas** | `/sales` | `sales.view` |
| **`F5`** | Ir a **Corte de Turno y Arqueo de Caja** | `/cash` | `cash.view` |
| **`F6`** | Ir a **Sucursales y Bodegas (Almacenes)** | `/warehouses` | `warehouses.view` |
| **`F7`** | Ir a **Traspasos entre Almacenes** | `/transfers` | `transfers.view` |
| **`F8`** *(fuera de POS)* | Ir a **Canales Omnicanal** | `/channels` | `channels.view` |
| **`F8`** *(dentro de POS `/pos`)* | Abrir ventana **Cobrar / Otorgar Crédito** del ticket actual | `/pos` | `pos.sale` |
| **`F9`** | Ir a **Sincronización Multi-Sucursal (PocketBase + SQLite)** | `/sync` | `sync.view` |
| **`F10`** | Ir a **Importar Catálogo Excel / CSV** | `/import` | `import.view` |
| **`F11`** | Ir a **Usuarios y Permisos ACL** | `/users` | `users.view` |
| **`F12`** | Ir a **Identidad, Tallas y Ajustes (Configuración)** | `/config` | `config.view` |
| **`Alt + B`** o **`/`** | Enfocar buscador / lector de código de barras en POS | `/pos` | `pos.view` |
| **`Alt + C`** | Enfocar selector de **Cliente** en POS | `/pos` | `pos.view` |
| **`Alt + D`** | Enfocar campo de **Descuento (%)** en POS | `/pos` | `pos.view` |
| **`Alt + Supr`** | Vaciar partidas del ticket actual en POS | `/pos` | `pos.view` |
| **`Flechas` / `Shift + Flechas`** | Mover capa `0.5 mm` / `1.0 mm` en Diseñador de Etiquetas | `/label-designer` | `inventory.view` |
| **`Escape`** | Cerrar modal activo, paleta `Ctrl+K` u ocultar OmniAsistente | Global | Sesión activa |

### Preguntas Frecuentes Operativas (FAQ) — Navegación y Atajos

- **¿Cómo salto rápidamente a cualquier pantalla o busco el precio de un SKU sin usar el ratón?**
  > Presiona **`Ctrl + K`** desde cualquier parte del sistema, escribe el nombre del módulo, el SKU o una acción rápida (como *Sincronizar Datos Ahora* o *Visor Excel*), navega con `↑`/`↓` y pulsa **`Enter`**.
- **¿Cómo gano más espacio horizontal en pantallas pequeñas o en el Punto de Venta?**
  > En `/pos` el menú lateral se contrae automáticamente a modo iconos. En cualquier pantalla puedes alternarlo presionando **`Ctrl + B`** o haciendo clic en el icono de colapsar en la esquina superior izquierda.

---

## Módulo: Onboarding Interactivo por Pantalla (Guía con Spotlight)

- **Ubicación:** botón **`Onboarding`** en la barra superior (junto a `Ayuda`), disponible en todas las pantallas.
- **Permisos requeridos:** Sesión activa.
- **Palabras clave RAG:** onboarding, tutorial, guía interactiva, spotlight, iluminar elemento, como usar pantalla, recorrido guiado, onboarding lavanderia, onboarding pos.

### Pasos Operativos

1. **Iniciar el recorrido:**
   - Pulsa **`Onboarding`** en la barra superior. La pantalla se oscurece y se ilumina únicamente el elemento del paso actual (buscador, tabla, botón de cobro, etc.).
2. **Avanzar o retroceder:**
   - Usa **`Siguiente`** / **`Anterior`**, las flechas **`←`/`→`** o **`Enter`**. El botón **`Saltar`** cierra la guía y **`Finalizar`** en el último paso.
3. **Interacción bloqueada:**
   - Mientras el onboarding está activo, el resto de la pantalla no responde; solo avanzan los botones de la guía. **`Esc`** cierra el recorrido.
4. **Repetir cuando quieras:**
   - Vuelve a pulsar `Onboarding` en cualquier momento; el sistema recuerda que ya viste la guía, pero no la abre solo.

### Preguntas Frecuentes Operativas (FAQ) — Onboarding

- **¿Por qué no puedo hacer clic en la pantalla durante el onboarding?**
  > Es intencional: se bloquea todo para que el operador se concentre en el paso iluminado y no modifique datos por error.
- **¿El onboarding cambia algo en mi operación?**
  > No. Solo resalta elementos y muestra texto; no guarda, cobra ni modifica registros.

---

## Módulo: Consola Central (Launcher) y Tablero Operativo (`/`, `/home`)

- **Ruta:** `/` (Consola Central / Launcher) y `/home` (Resumen Operativo de Tienda)
- **Atajo de teclado:** `Ctrl + K` → *Consola Central*, o clic en el logotipo superior izquierdo del menú lateral.
- **Permisos requeridos:** Sesión autenticada (`home.view` para `/home`). Roles `superadmin` aterrizan en `/licenses`, `cashier` en `/pos` y el resto en `/`.
- **Palabras clave RAG:** inicio, consola central, launcher, menu principal, resumen del dia, ventas de hoy, tablero, cambiar empresa, iniciar sesion, vincular licencia.

### Pasos Operativos

1. **Iniciar sesión en terminal (`/login`):**
   - Ingresa tu **Usuario** y **Contraseña**. El selector *Empresa / Licencia de Terminal* detecta automáticamente tu empresa o permite elegir **Vincular licencia en línea** si estrenas una estación nueva conectada a Tailscale.
2. **Filtrar módulos en la Consola Central (`/`):**
   - Revisa en la franja superior las métricas en vivo (**Ventas de hoy**, **Existencias en almacén**, **Alertas bajo stock** y **Cambios por sincronizar**).
   - Filtra las tarjetas por área (*Ventas y Caja*, *Inventarios*, *Comercial*, *Producción*, *Almacenes*, *RRHH*, *Lavandería*, *Administración*) o escribe en el buscador central.
3. **Ejecutar herramientas directas desde el Launcher:**
   - Haz clic en cualquier tarjeta para abrir su módulo, lanza el **Visor Independiente de Hojas Excel** o invoca al **OmniAsistente IA (`Ctrl + Espacio`)**.

### Preguntas Frecuentes Operativas (FAQ) — Consola Central

- **¿Cómo regreso a la Consola Central desde cualquier módulo?**
  > Haz clic en **Consola Central** en la parte superior del menú lateral izquierdo o presiona **`Ctrl + K`** y pulsa **`Enter`** en la primera opción.
- **¿Cómo sé si mi terminal está sincronizada o trabajando en modo local sin internet?**
  > En la barra superior derecha y en la barra inferior verás el indicador **`Sincronizado`** (verde) cuando hay enlace con PocketBase o **`Modo local`** (ámbar) cuando operas sin red; en ambos casos tus datos se guardan al instante en SQLite local.

---

## Módulo: POS — Terminal Punto de Venta y Cobro Cero-Mouse (`/pos`)

- **Ruta:** `/pos` (Área: *Punto de Venta y Cajas*)
- **Atajo de teclado:** `F2` (ir a POS). Dentro de POS: `F8` (Cobrar), `Alt + B` o `/` (Buscador/Láser), `Alt + C` (Cliente), `Alt + D` (Descuento `%`), `Alt + Supr` (Vaciar ticket).
- **Permisos requeridos:** `pos.view` (consulta), `pos.sale` (cobrar y otorgar crédito), `sales.void` o huella de supervisor (`biometrics.override`) para anular o autorizar descuentos altos.
- **Palabras clave RAG:** pos, caja registradora, punto de venta, cobrar, vender, escanear codigo de barras, lector laser, tallas, variantes, cliente mayorista, descuento, pago mixto, efectivo, tarjeta, transferencia, venta a credito, enganche, pagare, ticket termico, remate.

### Pasos Operativos

1. **Escanear o buscar artículos (`F2` / `Alt + B`):**
   - Escanea directamente la etiqueta **Code-128** o **EAN-13** con el lector USB/inalámbrico (captura global automática sin necesidad de hacer clic en el input) o escribe SKU/modelo y presiona **`Enter`**.
   - Si el calzado maneja corrida, se abre el selector de **Talla y Color** con existencias reales del almacén activo; elige el punto y confirma. Los modelos en liquidación aplican su precio castigado con insignia **`REMATE`**.
2. **Asignar cliente y descuento (`Alt + C` / `Alt + D`):**
   - Alterna entre **Público en General** y **Cliente Mayorista** o elige al cliente acreditado (`Alt + C`) para aplicar automáticamente su porcentaje de descuento pactado.
   - Ajusta el descuento con `Alt + D` o con los botones rápidos (`0%`, `5%`, `8%`, `10%`, `12%`, `15%`, `20%`). Descuentos superiores al tope configurado solicitan autorización de supervisor.
3. **Cobrar de Contado, Pago Mixto u Otorgar Crédito (`F8`):**
   - Presiona **`F8`** o haz clic en **`Cobrar / Otorgar Crédito`**.
   - **Contado / Pago Mixto:** selecciona **Efectivo** (con botones rápidos `Exacto`, `$50`, `$100`, `$200`, `$500`, `$1000` y cálculo de cambio), **Tarjeta**, **Transferencia** o combina varios métodos en un mismo folio.
   - **Otorgar a Crédito:** disponible para clientes con línea de crédito activa; elige el plazo en días (`7`, `15`, `30`, `45`, `60`, `90`), captura un **Abono Inicial** opcional y confirma para imprimir el ticket con pagaré y fecha de vencimiento.

### Preguntas Frecuentes Operativas (FAQ) — POS

- **¿Cómo cobro una venta completa usando únicamente el teclado (Cero-Mouse)?**
  > 1. Pulsa **`F2`** para entrar al POS y escanea los productos (o pulsa **`/`** para escribir el SKU y `Enter`).
  > 2. Si requieres asignar cliente pulsa **`Alt + C`**; si requieres descuento pulsa **`Alt + D`**.
  > 3. Pulsa **`F8`** para abrir la ventana de cobro, captura el efectivo recibido y presiona **`Enter`** para confirmar e imprimir el ticket.
- **¿Por qué el sistema bloquea una venta a crédito indicando límite excedido?**
  > Porque el saldo pendiente del cliente más el nuevo ticket supera su **Límite de Crédito Autorizado**. Registra un enganche mayor en mostrador, liquida abonos previos en **Tickets y Créditos (`F4`)** o amplía su línea en **Clientes (`/customers`)**.

---

## Módulo: Tickets, Créditos e Historial de Ventas (`/sales`)

- **Ruta:** `/sales` (Área: *Punto de Venta y Cajas*)
- **Atajo de teclado:** `F4`
- **Permisos requeridos:** `sales.view` (consulta y reimpresión), `pos.sale` (registrar abonos de crédito), `sales.void` (anular ventas), `reports.export` (exportar CSV).
- **Palabras clave RAG:** ventas, tickets, historial de ventas, cuentas por cobrar, creditos, registrar abono, liquidar saldo, reimprimir ticket, cancelar venta, anular folio, devolucion stock, exportar tickets csv.

### Pasos Operativos

1. **Filtrar folios y cartera por cobrar (`F4`):**
   - Define el rango de fechas (**Desde** / **Hasta**), **Almacén**, **Estado** (`Todos`, `Pagadas`, `Crédito pendiente`, `Anuladas`) o escribe el número de **Folio** (ej. `V-00045`) y haz clic en **`Buscar`**.
2. **Reimprimir un ticket térmico:**
   - Haz clic en **`Ver`** sobre la fila deseada para abrir el desglose de partidas y pagos, y presiona **`Imprimir ticket`** (formato térmico 80 mm / 58 mm con membrete oficial).
3. **Registrar abonos a ventas a crédito:**
   - En folios con saldo pendiente, pulsa **`Registrar Abono`**, indica el monto recibido y el método de pago (`Efectivo`, `Tarjeta`, `Transferencia`) y confirma; el saldo disponible del cliente se libera al instante.
4. **Anular una venta y devolver existencias:**
   - Con permiso `sales.void` (Supervisor/Admin), pulsa **`Anular`** sobre el folio pagado y confirma. El ticket pasa a `Anulada` y todas sus piezas regresan automáticamente al kárdex del almacén de origen.

### Preguntas Frecuentes Operativas (FAQ) — Tickets y Créditos

- **¿Cómo reimprimo un ticket de días anteriores?**
  > Presiona **`F4`**, filtra por fecha o escribe el folio en el buscador, haz clic en **`Ver`** sobre la venta y pulsa **`Imprimir ticket`**.
- **¿Qué sucede con el inventario al cancelar o anular un ticket?**
  > Las unidades exactas de cada modelo y talla se reintegran automáticamente a `quantity_on_hand` y `quantity_available` del almacén donde se efectuó la venta.

---

## Módulo: Corte de Turno, Cajas y Arqueo Ciego (`/cash`)

- **Ruta:** `/cash` (Área: *Punto de Venta y Cajas*)
- **Atajo de teclado:** `F5`
- **Permisos requeridos:** `cash.view` (consulta), `cash.manage` (abrir y cerrar turnos de caja — Admin, Supervisor y Cajero).
- **Palabras clave RAG:** corte de caja, corte de turno, arqueo, arqueo ciego, abrir caja, cerrar caja, fondo fijo, fondo inicial, efectivo esperado, efectivo contado, sobrante, faltante, diferencia de caja.

### Pasos Operativos

1. **Abrir turno de caja al iniciar jornada (`F5`):**
   - Ingresa el **Nombre del cajero** responsable y el **Fondo inicial** en efectivo dentro de la gaveta (ej. `$1,500.00`), y presiona **`Abrir caja`**.
2. **Supervisar el turno activo:**
   - Consulta en vivo el **Fondo inicial**, número de **Tickets**, desglose por forma de pago (**Efectivo**, **Tarjeta**, **Transferencia**) y el **Efectivo esperado en cajón** (`Fondo inicial + Ventas y abonos en efectivo`).
3. **Cerrar turno y realizar arqueo:**
   - Cuenta físicamente billetes y monedas, captura el monto en **Efectivo contado (arqueo)**, revisa la **Diferencia** calculada (`$0.00` cuadre exacto, sobrante o faltante), anota observaciones en **Notas del corte** y pulsa **`Cerrar caja y arquear`**.

### Preguntas Frecuentes Operativas (FAQ) — Corte de Turno

- **¿Qué ventas entran en el cálculo del Efectivo esperado?**
  > Únicamente el **Fondo inicial** más los pagos y enganches cobrados en **Efectivo** durante ese turno; los cobros con tarjeta o transferencia se reportan por separado para conciliación bancaria.
- **¿Dónde consulto los cortes de turnos pasados?**
  > En la tabla inferior **Historial de cajas** dentro de `/cash` (`F5`); haz clic en **`Ver detalle`** sobre cualquier sesión cerrada para auditar su arqueo.

---

## Módulo: Reportes de Venta e Indicadores Ejecutivos (`/reports`)

- **Ruta:** `/reports` (Área: *Punto de Venta y Cajas*)
- **Atajo de teclado:** `Ctrl + 1` → en el menú lateral selecciona **Reportes de Venta** (o `Ctrl + K` → *Reportes de Venta*).
- **Permisos requeridos:** `reports.view` (consulta) y `reports.export` (exportación CSV).
- **Palabras clave RAG:** reportes, estadisticas, margen potencial, valor de inventario, utilidad, top productos mas vendidos, top clientes, compras por proveedor, bajo stock, exportar reporte csv.

### Pasos Operativos

1. **Definir periodo y sucursal:**
   - Selecciona las fechas **Desde** y **Hasta**, elige el **Almacén** (`Todos` o una sucursal específica) y presiona **`Consultar`**.
2. **Revisar KPIs financieros y de inventario:**
   - Inspecciona **Ventas netas**, **Ticket promedio**, **Compras recibidas**, **Valor de inventario a costo**, **Margen potencial**, **SKUs activos** y **Alertas de bajo stock / agotados**.
3. **Exportar sabana contable a Excel/CSV:**
   - Haz clic en **`Exportar reporte`** para guardar el archivo consolidado `reporte-general-YYYY-MM-DD.csv` con ventas por día, métodos de pago, top productos y valuación por almacén.

### Preguntas Frecuentes Operativas (FAQ) — Reportes

- **¿Puedo pedirle este resumen por voz al OmniAsistente?**
  > Sí. Pulsa **`Ctrl + Espacio`** y di o escribe: *"Dame el resumen de ventas y estado del inventario"*.

---

## Módulo: Kardex, Tallas, Inventario y Etiquetas Code-128 (`/inventory`)

- **Ruta:** `/inventory` (Área: *Inventarios y Calzado*)
- **Atajo de teclado:** `F3` (o `Ctrl + 2`)
- **Permisos requeridos:** `inventory.view` (consulta e impresión de etiquetas), `inventory.adjust` (alta/edición de productos, tallas, remates, ajustes `+`/`−` y fotos), `reports.export` (CSV).
- **Palabras clave RAG:** inventario, kardex, tallas, corridas, existencias, stock, nuevo producto, editar producto, ajuste de stock, precio de remate, liquidacion, etiquetas calzado, 50x30 mm, code-128, ean-13, sincronizar fotos botas.

### Pasos Operativos

1. **Buscar existencias y alternar vistas (`F3`):**
   - Selecciona el **Almacén** a consultar, escribe SKU, estilo, color o talla en el buscador y alterna entre vista **Tabla** (con fila de totales fija abajo), **Lista** o **Mosaico**; puedes agrupar filas con el selector **Agrupar por**.
2. **Dar de alta o editar productos, variantes y precios de remate:**
   - Con permiso `inventory.adjust`, usa **`Nuevo producto`** o **`Editar`** para capturar SKU, precios, atributos de calzado (`Línea`, `Estilo`, `Corte`, `Forro`, `Suela`) o activar **En Remate / Liquidación** con precio especial.
   - Usa **`+ variante`** en la fila del modelo para añadir tallas/colores individuales.
3. **Ajustar stock físico e imprimir etiquetas térmicas `50 × 30 mm`:**
   - Usa los botones **`+`** y **`−`** en la columna **Ajustar** para corregir conteos físicos con registro automático en kárdex.
   - Marca las casillas izquierdas de las variantes a etiquetar, pulsa **`Etiquetas (N)`**, genera códigos faltantes si el sistema lo indica y presiona **`Imprimir etiquetas`**.

### Preguntas Frecuentes Operativas (FAQ) — Inventario

- **¿Cómo edito los materiales (Corte, Forro, Estilo) que aparecen impresos en la etiqueta de caja?**
  > En **Inventario (`F3`)**, haz clic en el botón **`Etiqueta`** de la fila del modelo, actualiza Línea, Sub-línea, Estilo, Rango de tallas, Corte, Forro y Código de barras viendo la vista previa `50 × 30 mm` en vivo y pulsa **`Guardar etiqueta`**.
- **¿Cómo sincronizo las fotografías del catálogo de botas desde el servidor?**
  > Haz clic en el botón de sincronización de imágenes del catálogo en la barra superior de Inventario para enlazar fotos por código de modelo desde `/botas/` del servidor PocketBase.

---

## Módulo: Importar Catálogo Excel (`.XLSX` Zapatero) y CSV (`/import`)

- **Ruta:** `/import` (Área: *Inventarios y Calzado*)
- **Atajo de teclado:** `F10`
- **Permisos requeridos:** `import.view` (consulta) e `import.run` (ejecutar importación — Admin y Supervisor).
- **Palabras clave RAG:** importar catalogo, importar excel, xlsx zapatero, 22 columnas, importar csv, codigo madre, serie code-128, pares, numeracion, catalogo facebook, f10.

### Pasos Operativos

1. **Seleccionar archivo `.xlsx` o `.csv` (`F10`):**
   - Elige una plantilla detectada (ej. catálogo Excel zapatero de 22 columnas con `Marca`, `Codigo Madre`, `Estilo`, `Numeracion`, `Corte`, `Forro`, `SuelaMaterial`, `Talla`, `Serie` y `Pares`, o CSV de catálogo web) o indica la ruta del archivo.
2. **Definir almacén destino y ejecutar:**
   - Selecciona el **Almacén destino** donde se cargarán las existencias iniciales y presiona **`Importar Catálogo`**.
3. **Revisar conteo idempotente:**
   - Verifica en el resumen final cuántos modelos maestros, variantes (tallas/series Code-128) y pares fueron **Insertados**, **Actualizados** u **Omitidos** sin duplicar registros.

### Preguntas Frecuentes Operativas (FAQ) — Importar Catálogo

- **¿Qué pasa si importo dos veces el mismo archivo Excel?**
  > El proceso es idempotente: reconoce los SKUs y series existentes, actualiza sus metadatos/existencias y evita crear productos duplicados.

---

## Módulo: Diseñador Visual de Etiquetas y Cruce Dinámico (`/label-designer`)

- **Ruta:** `/label-designer` (Área: *Inventarios y Calzado*)
- **Atajo de teclado:** `Ctrl + K` → *Diseñador Etiquetas*. En el lienzo: `Flechas` (`0.5 mm`), `Shift + Flechas` (`1.0 mm`), `Esc` (deseleccionar).
- **Permisos requeridos:** `inventory.view` (uso e impresión) e `inventory.adjust` (guardar plantillas).
- **Palabras clave RAG:** disenador de etiquetas, plantilla termica, zebra, xprinter, tsc, godex, rollo termico, 2 etiquetas por fila, girar 90 grados, insertar logo, regla milimetrica, cruce de datos, imprimir lote.

### Pasos Operativos

1. **Configurar dimensiones y reglas del lienzo:**
   - Selecciona una plantilla base (`50 × 30 mm` calzado, `Remate`, `Góndola 100 × 50 mm`) o medidas personalizadas. Alterna la regla entre **`mm`** y **`cm`**, muestra/oculta **`Ver Grid`** y activa **`Imán Cuadrícula`** (`0.5 mm`).
2. **Agregar capas, logotipos y rotaciones exactas (`0°`, `90°`, `180°`, `270°`):**
   - Inserta **Texto Fijo**, **Campo Dinámico** (`{{size}}`, `{{style}}`, `{{salePrice}}`), **Código de Barras**, **QR**, **Bloque Invertido** o **Imagen / Logo** (desde archivo, logotipo oficial de la empresa o foto del producto).
   - Al rotar a `90°` o `270°`, el marco selector intercambia ancho y alto automáticamente para pegar elementos a `0 mm` de la orilla sin márgenes fantasma.
3. **Probar muestra e imprimir lote con Cruce de Datos:**
   - Pulsa **`Imprimir Muestra (1 Etiqueta)`** para validar alineación física, o abre **`Cruce de Datos`**, filtra modelos/tallas, indica copias y elige **Rollo Térmico** (`1` o `2 etiquetas por fila` con separación en `mm`) u **Hojas Carta/A4**.

### Preguntas Frecuentes Operativas (FAQ) — Diseñador de Etiquetas

- **¿Cómo imprimo en un rollo térmico de dos columnas (2 etiquetas por fila)?**
  > En el modal de impresión en lote elige **Rollo Térmico**, selecciona **`Etiquetas por fila: 2 etiquetas`**, indica la **`Separación (mm)`** entre columnas y usa en tu impresora el ancho total calculado por el sistema sin activar *Ajustar a página*.

---

## Módulo: Clientes Mayoristas y Líneas de Crédito (`/customers`)

- **Ruta:** `/customers` (Área: *Comercial y Proveedores*)
- **Atajo de teclado:** `Ctrl + 3`
- **Permisos requeridos:** `customers.view` (consulta) y `customers.manage` (alta, edición y baja — Admin, Supervisor y Cajero).
- **Palabras clave RAG:** clientes, clientes mayoristas, distribuidores, linea de credito, limite de credito, dias de credito, descuento fijo cliente, rfc, cartera de clientes.

### Pasos Operativos

1. **Buscar o filtrar clientes (`Ctrl + 3`):**
   - Escribe nombre, código, RFC o teléfono en el buscador; activa **Inactivos** si requieres consultar bajas lógicas.
2. **Registrar cliente con nivel de descuento y crédito:**
   - Haz clic en **`Nuevo cliente`**, captura nombre, RFC, teléfono, dirección, **Nivel / Categoría** (General, Mayorista, Distribuidor), **Descuento predeterminado (`%`)**, **Límite de crédito ($)** y **Días de plazo autorizados**, y pulsa **`Guardar`**.

### Preguntas Frecuentes Operativas (FAQ) — Clientes

- **¿Cómo se aplica el descuento de un cliente mayorista en el POS?**
  > Al seleccionarlo en el POS (`F2` → `Alt + C`), el sistema carga automáticamente su porcentaje de descuento configurado y muestra su crédito disponible.

---

## Módulo: Proveedores (`/suppliers`)

- **Ruta:** `/suppliers` (Área: *Comercial y Proveedores*)
- **Atajo de teclado:** `Ctrl + K` → *Proveedores* (dentro del área `Ctrl + 3`).
- **Permisos requeridos:** `suppliers.view` (consulta) y `suppliers.manage` (alta, edición y desactivación — Admin y Supervisor).
- **Palabras clave RAG:** proveedores, fabricantes, alta proveedor, rfc proveedor, insumos, abastecimiento.

### Pasos Operativos

1. **Administrar padrón de proveedores:**
   - Haz clic en **`Nuevo proveedor`**, registra razón social o marca, ejecutivo de contacto, RFC, teléfono, correo, ciudad y condiciones comerciales, y presiona **`Guardar`**.
2. **Vincular con compras y facturas de insumos:**
   - Los proveedores activos quedan disponibles en **Pedidos de Compra (`/purchases`)**, en **Recepción de Facturas de Insumos (`/production`)** y en las estadísticas de **Reportes (`/reports`)**.

### Preguntas Frecuentes Operativas (FAQ) — Proveedores

- **¿Puedo desactivar un proveedor sin perder el historial de sus pedidos anteriores?**
  > Sí. Usa el botón **`Desactivar`** en su fila; sus órdenes históricas se conservan intactas para auditoría y reportes.

---

## Módulo: Pedidos de Compra Matriciales de Calzado (`/purchases`)

- **Ruta:** `/purchases` (Área: *Comercial y Proveedores*)
- **Atajo de teclado:** `Ctrl + K` → *Pedidos de Compra*
- **Permisos requeridos:** `purchases.view` (consulta e impresión PDF) y `purchases.manage` (captura de corridas, edición, recepción en almacén y cancelación).
- **Palabras clave RAG:** pedidos de compra, ordenes de compra, matriz de calzado, cajas y corridas, tallas 10 a 32, pares por caja, precio con descuento, formato horizontal landscape, recibir pedido en almacen.

### Pasos Operativos

1. **Capturar pedido por cajas y corridas (`10` a `32`):**
   - Pulsa **`Nuevo pedido (Corridas / Cajas)`**, selecciona **Proveedor**, **Almacén destino** y fechas.
   - Autocompleta modelos desde el catálogo o usa los botones rápidos de corrida de 12 pares (`12-14`, `15-17`, `18-21`, `22-26`, `25-28`); el sistema calcula en vivo `Total Pares = Cajas × Pares por Caja`, `Precio C/D` e `Importe Neto`.
2. **Imprimir formato oficial horizontal (`Landscape`):**
   - Selecciona el pedido y pulsa **`Imprimir` / `Formato Impresión / PDF`** para generar la orden reticular en hoja horizontal con membrete y firmas.
3. **Recibir mercancía e inyectar pares por talla al inventario:**
   - Al llegar las cajas físicamente, abre el pedido y presiona **`Recibir pedido e ingresar N pares al inventario`** para sumar cada talla en el almacén destino.

### Preguntas Frecuentes Operativas (FAQ) — Pedidos de Compra

- **¿En qué momento aumenta el stock del almacén con un pedido de compra?**
  > Únicamente cuando un Supervisor o Administrador pulsa **`Recibir pedido e ingresar N pares al inventario`**; los borradores y pedidos enviados aún no alteran existencias.

---

## Módulo: Planta de Producción, Programación Semanal, Tarjetas Viajeras e Insumos (`/production`)

- **Ruta:** `/production` (Área: *Producción de Calzado e Insumos*)
- **Atajo de teclado:** `Ctrl + 6`
- **Permisos requeridos:** `production.view` (consulta) y `production.manage` (captura de pedidos, programación semanal, avance de departamentos, piochas, despacho de insumos y facturas).
- **Palabras clave RAG:** produccion, planta de calzado, pedidos de clientes, medios puntos, programacion semanal, tarjetas viajeras, tarjetas de produccion, avance por departamento, corte, pespunte, montado, adorno, piochas, almacen de insumos, despacho de materiales, facturas proveedores, analitica de planta.

### Pasos Operativos

1. **Capturar Pedidos de Clientes en cuadrícula por medios puntos (`10` a `32`):**
   - En la pestaña **1. Pedidos de Clientes**, pulsa **`+ Capturar Pedido (Hoja Excel)`** (abre modal de pantalla completa), elige cliente, modelo, materiales y digita pares por punto (`12`, `12½`, `25`, `25½`, etc.).
2. **Consolidar Programación Semanal y asignar Folios de Tarjeta Viajera:**
   - En **2. Programación Semanal**, selecciona las partidas pendientes para asignarlas a la semana laboral; cada lote recibe su **Folio de Tarjeta** consecutivo e imprime la hoja semanal o sus **Tarjetas Viajeras** con código de barras.
3. **Registrar Avance por Departamento, Piochas e Impresión de Etiquetas de Rollo:**
   - En **Tarjetas de Producción / Avance**, escanea el código de barras de la tarjeta para avanzar el lote por **Corte → Pespunte → Suajado → Montado → Adorno → Almacén**, gestiona reposiciones (**Piochas**) y emite etiquetas térmicas eligiendo cualquier plantilla del Diseñador (`1 por Par` o `1 por Tarjeta`).
4. **Controlar el Almacén Independiente de Insumos y Despachos:**
   - Registra entradas por facturas de proveedores, ejecuta vales de **Despacho de Materiales** por orden/semana con hoja imprimible y revisa **Analítica de Producción**.

### Preguntas Frecuentes Operativas (FAQ) — Producción

- **¿Cuándo se le asigna número de folio a una Tarjeta Viajera?**
  > Los pedidos recién capturados permanecen como *No Programados* (`pending`); el folio oficial de tarjeta se asigna al programarlos dentro de una **Semana Laboral** en la pestaña *2. Programación Semanal*.
- **¿Cómo elijo qué diseño de etiqueta imprimir para los pares de una semana de producción?**
  > En el modal **`Etiquetas`** de Producción usa el selector superior **Diseño de Etiqueta** para alternar entre el formato estándar `50 × 30 mm` o cualquier diseño personalizado creado en `/label-designer`.

---

## Módulo: Fichas Técnicas, Explosión de Materiales (BOM) y Mano de Obra (`/technical-sheets`)

- **Ruta:** `/technical-sheets` (Área: *Producción de Calzado e Insumos*)
- **Atajo de teclado:** `Ctrl + K` → *Fichas Técnicas & BOM*
- **Permisos requeridos:** `production.view` (consulta e impresión) y `production.manage` (creación y edición de fichas, consumos y mano de obra).
- **Palabras clave RAG:** fichas tecnicas, bom, explosion de materiales, consumo por par, merma, costeo de calzado, mano de obra por par, costos indirectos, hoja de costos, ficha muestras, horma, fotografias de piezas, faltantes de insumos, captura por bloques, copiar ficha, importar excel, libro multihoja.

### Pasos Operativos

1. **Documentar especificaciones por bloques y fotografías del modelo (`Pestaña Especificaciones`):**
   - Crea o selecciona el modelo, registra horma, línea, corrida, etapa (`Desarrollo`, `Muestra`, `Producción Activa`) y navega sin scroll por las 6 sub-pestañas departamentales con contador de avance: **1. Fotos y Muestra**, **2. Corte**, **3. Pespunte y Bordado**, **4. Montado y Acabado**, **5. Adorno y Empaque** y **6. Notas y Otros**.
   - **Copiado y pegado desde portapapeles:** En cada recuadro de fotografía puedes usar el botón **Pegar** o seleccionar la tarjeta y presionar `Ctrl + V` para pegar una imagen optimizada a WebP. Con **Copiar Ficha** copias la ficha completa con la distribución por bloques hacia Excel u otra ficha, y con **Pegar Portapapeles** (`Ctrl + V`) autollenas las cajas desde Excel o texto copiado (compatible con formato por bloques y formato `CAMPO: Valor`).
   - **Importar Excel (`.xlsx` / `.xlsm` / `.xls`) multihoja:** Pulsa **Importar Excel** en la barra superior para seleccionar un libro de una o varias hojas; cada hoja se importa como un modelo independiente (desambiguando modelos con distinto `ESTILO SISTEMA` cuando comparten `ESTILO MUESTRA`) y extrae automáticamente sus imágenes incrustadas (foto principal y referencias adicionales).
2. **Configurar Materiales (BOM), Mano de Obra y Costos Indirectos (`Pestaña BOM y Costos`):**
   - El resumen superior consolidado (`Materiales + Mano de Obra + Indirectos = Costo Total por Par` y lote de 60 pares) permanece fijo arriba y las 3 tablas se separan en sub-pestañas (**1. Materiales (BOM)**, **2. Mano de Obra** y **3. Costos Indirectos**) para evitar desplazamiento vertical.
   - Vincula insumos del catálogo de almacén indicando **Consumo por par** (`dm²`, `m`, `pza`, `par`), **% de Merma** y costo unitario.
   - Agrega fracciones de **Mano de Obra / Destajo** por departamento.
   - Agrega **Costos Indirectos** con **concepto manual** (renta, energía, fletes, mantenimiento) y su costo por par. El resumen calcula `Materiales + Mano de Obra + Indirectos = Costo Total por Par` y el costo estimado por lote de 60 pares.
3. **Imprimir Ficha Técnica Muestras y Hoja de Costos:**
   - **`Imprimir Ficha`** genera la **Ficha Técnica Muestras de 3 hojas**: hoja 1 con datos, corte y pespunte/bordado; hoja 2 con montado, adorno, notas y firmas; hoja 3 con 2 tarjetas de identificación del modelo (`ESTILO`, `HORMA`, `TUBO`, `CHINELA`, `TIPO DE SUELA` y logotipo) más las fotografías adicionales si fueron cargadas.
   - **`Hoja de Costos`** imprime un reporte dedicado con el desglose de materiales, mano de obra, indirectos, total por par y por lote.
4. **Simular Explosión de Materiales (`Pestaña Explosión`):**
   - Ingresa la cantidad de pares a fabricar (ej. `120` pares) para comparar el requerimiento bruto contra el stock actual del Almacén de Insumos y detectar **Faltantes (`déficit`)**.

### Preguntas Frecuentes Operativas (FAQ) — Fichas Técnicas & BOM

- **¿De dónde toma los costos de piel y fracciones la Ficha Técnica?**
  > Se enlaza directamente con el **Catálogo de Materiales de Producción** (incluyendo lotes costeados en Tenería) y con el tabulador de **Fracciones de Destajo**, actualizando el costo por par al vuelo.
- **¿Cómo agrego un costo indirecto?**
  > En la pestaña **Estructura BOM & Costos**, sección **Costos Indirectos**, pulsa **+ Agregar Costo Indirecto**, escribe el **concepto manual** y su **costo por par**. Se suma automáticamente al costo total.
- **¿Dónde sale la imagen principal y las demás fotos?**
  > La imagen principal se imprime en la hoja 1 (recuadro “COPIAR REFERENCIA”). La hoja 3 imprime en 2 columnas las tarjetas de identificación del modelo (`ESTILO`, `HORMA`, `TUBO`, `CHINELA`, `TIPO DE SUELA`) y, debajo, las fotos secundarias únicamente si fueron cargadas.

---

## Módulo: Tenería y Curtido de Pieles (`/tannery`)

- **Ruta:** `/tannery` (Área: *Producción de Calzado e Insumos*)
- **Atajo de teclado:** `Ctrl + K` → *Tenería y Curtido*
- **Permisos requeridos:** `tannery.view` (consulta) y `tannery.manage` (alta de lotes en tambor, dosificación química, autorización de variaciones y salida en `dm²`).
- **Palabras clave RAG:** teneria, curtido, tambores, piel cruda, wet-blue, descarne, recetas quimicas, bloqueo variacion 5%, rendimiento dm2 por kg, costo por dm2.

### Pasos Operativos

1. **Abrir lote en tambor (`Kg`):**
   - Registra el ingreso de **Piel Cruda**, **Wet-Blue** o **Descarne** en kilogramos, número de tambor y receta química maestra asignada.
2. **Dosificar químicos con control de variación (`±5%`):**
   - Captura el consumo real en Kg/Litros; si la desviación supera `±5%` respecto a la fórmula teórica, el lote se marca como **`variance_blocked`** hasta que gerencia autorice la justificación técnica.
3. **Medir salida en `dm²` e inyectar piel costeada a Planta:**
   - Registra los decímetros cuadrados obtenidos por calidad (**1ra, 2da, 3ra y Retazo**). El sistema calcula el rendimiento (`dm² / Kg`) y el **Costo Real por `dm²`**, enviando la piel terminada directo al Almacén de Insumos de Producción.

### Preguntas Frecuentes Operativas (FAQ) — Tenería

- **¿Cómo desbloqueo un tambor detenido por exceso de consumo químico (`> ±5%`)?**
  > Un usuario con rol Administrador o Gerente debe abrir el lote bloqueado, capturar el motivo técnico de la desviación y firmar digitalmente la autorización en el modal de visto bueno.

---

## Módulo: Sucursales, Bodegas y Almacenes (`/warehouses`)

- **Ruta:** `/warehouses` (Área: *Multialmacén y Sucursales*)
- **Atajo de teclado:** `F6` (o `Ctrl + 4`)
- **Permisos requeridos:** `warehouses.view` (consulta y cambio de sucursal activa local) y `warehouses.manage` (alta y edición de nodos).
- **Palabras clave RAG:** almacenes, bodegas, sucursales, cedis, nodos logisticos, cambiar sucursal activa, usar aqui, crear almacen.

### Pasos Operativos

1. **Consultar o dar de alta nodos (`F6`):**
   - Revisa existencias consolidadas por nodo o pulsa **`Nuevo nodo`** para registrar código (`cedis-01`, `suc-centro`), nombre y rol (`Almacén puro / CEDIS`, `POS puro` o `Tienda mixta`).
2. **Cambiar el almacén activo de esta computadora:**
   - Haz clic en **`Usar aquí`** sobre la fila de la sucursal o bodega con la que operará esta terminal; la cabecera superior actualizará el indicador de sucursal inmediatamente.

### Preguntas Frecuentes Operativas (FAQ) — Sucursales y Bodegas

- **¿Cambiar el almacén activo en mi estación afecta a las demás computadoras?**
  > No. La selección de sucursal activa es local para tu estación de trabajo (determina de qué bodega vende tu POS y qué kárdex ves por defecto).

---

## Módulo: Traspasos entre Almacenes (`/transfers`)

- **Ruta:** `/transfers` (Área: *Multialmacén y Sucursales*)
- **Atajo de teclado:** `F7`
- **Permisos requeridos:** `transfers.view` (consulta) y `transfers.manage` (enviar, recibir y cancelar traspasos — Admin y Supervisor).
- **Palabras clave RAG:** traspasos, transferencias, enviar mercancia, en transito, recibir transferencia, cancelar traspaso, mover stock entre sucursales.

### Pasos Operativos

1. **Enviar mercancía en tránsito (`F7`):**
   - Elige almacén **Origen** y **Destino**, busca los modelos/tallas a trasladar, indica cantidades y pulsa **`Crear transferencia`**. Las piezas se descuentan al instante del Origen y el folio queda **`En tránsito`**.
2. **Recibir o cancelar en destino:**
   - Cuando llegue físicamente la mercancía a la sucursal destino, localiza el folio `TR-...` en estado **`En tránsito`** y pulsa **`Recibir`** para sumar el stock al Destino (o **`Cancelar`** para devolverlo íntegro al Origen).

### Preguntas Frecuentes Operativas (FAQ) — Traspasos

- **¿Cómo preparo un traspaso rápido dictándolo al OmniAsistente?**
  > Presiona **`Ctrl + Espacio`**, di o escribe *"Transfiere 5 pares del SKU [código] talla [X] de CEDIS a Sucursal Centro"* y confirma la tarjeta interactiva con un clic.

---

## Módulo: Lavandería, Autoservicio, Renta de Equipos e Insumos (`/laundry`)

- **Ruta:** `/laundry` (Área: *Lavandería y Autoservicio*)
- **Atajo de teclado:** `Ctrl + 8`
- **Permisos requeridos:** `laundry.view` (consulta) y `laundry.manage` (operación de máquinas, encargos, rentas, cobro e insumos).
- **Palabras clave RAG:** lavanderia, autoservicio, lavadoras, secadoras, ciclos de lavado, ordenes por encargo, ropa por kilo, renta de lavadoras a domicilio, venta de jabon y suavizante, ticket lavanderia, teclado tactil, touch.

### Pasos Operativos

1. **Operar Sala de Lavado y Secado en Local (`Equipos en Local`):**
   - Selecciona una bahía/máquina disponible, asigna servicio y cliente, e inicia el ciclo con temporizador en vivo; al concluir el tiempo el sistema emite alerta visual para liberar el equipo.
2. **Recibir Órdenes por Encargo y Rentas a Domicilio:**
   - Captura órdenes por kilo o prenda con fecha promesa y etiqueta/ticket escaneable **Code-128** (`CIC-...`), o controla entregas y recolecciones de equipos en renta.
3. **Cobrar Tickets y Venta de Insumos (`Caja / Insumos`):**
   - Escanea el código de barras de la orden o agrega detergente, suavizante y bolsas para liquidar en efectivo, tarjeta o transferencia y emitir comprobante térmico.
4. **Capturar con pantalla táctil (solo Lavandería):**
   - Al tocar cualquier campo aparece un **teclado en pantalla** con números, letras (incluida Ñ), símbolos, espacio y borrar. En campos numéricos cambia a teclado numérico con decimales.
   - Usa el **botón flotante del teclado** (abajo a la derecha) para activarlo o desactivarlo; la preferencia se recuerda en ese equipo.

### Preguntas Frecuentes Operativas (FAQ) — Lavandería

- **¿Puedo cobrar una orden de lavandería escaneando su ticket impreso?**
  > Sí. En la pestaña de cobro de `/laundry`, escanea el código **Code-128** del comprobante del cliente para cargar automáticamente su saldo pendiente y entregar las prendas.
- **¿Cómo capturo kilos o importes en una pantalla táctil?**
  > Toca el campo y usa el teclado en pantalla. En campos numéricos muestra solo números y punto decimal; el botón flotante permite activarlo o desactivarlo.

---

## Módulo: Recursos Humanos, Nómina Fija LFT, Destajo y Freelancers (`/hr`)

- **Ruta:** `/hr` (Área: *Recursos Humanos y Checador LFT*)
- **Atajo de teclado:** `Ctrl + 7`
- **Permisos requeridos:** `hr.view` (consulta) y `hr.manage` (alta de personal, captura de vales de destajo/incidencias y cierre de pre-nómina).
- **Palabras clave RAG:** recursos humanos, rrhh, nomina fija lft, destajo, pago por par, vales de destajo, esquema mixto, freelancers, honorarios, incidencias, vacaciones, faltas, pre-nomina, recibo de nomina.

### Pasos Operativos

1. **Registrar colaboradores y su esquema de pago (`1. Directorio y Expedientes`):**
   - Pulsa **`+ Nuevo Colaborador`** (folio consecutivo automático `EMP-001` / `FREE-001`), elige entre **Nómina Fija LFT**, **Destajo Puro** (tarifa por par/pieza/lote), **Esquema Mixto** o **Freelancer / Honorarios**.
   - Si el empleado usará el sistema, marca **`Crear también Usuario de Acceso al Sistema`**; su cuenta se replica automáticamente vía PocketBase hacia todas las terminales.
2. **Capturar Vales de Destajo, Entregables e Incidencias (`2. Destajo e Incidencias`):**
   - Registra tickets de producción por pares/lotes terminados, entregables externos, horas extra, bonos, vacaciones o faltas.
3. **Calcular e imprimir Pre-Nómina (`3. Pre-Nómina y Liquidación`):**
   - Genera la corrida semanal o quincenal consolidando sueldo base + destajo + bonos − deducciones por concepto (`Préstamo`, `Uniforme`, `Falta LFT`, `IMSS`, etc.) e imprime los recibos oficiales con membrete y espacio de firma.

### Preguntas Frecuentes Operativas (FAQ) — Recursos Humanos

- **¿El sistema puede liquidar en una misma semana a empleados de sueldo fijo, pespuntadores a destajo y freelancers?**
  > Sí. La corrida de **Pre-Nómina** calcula cada régimen con sus propias reglas y permite filtrar o imprimir recibos individuales con desglose transparente.

---

## Módulo: Checador Biométrico LFT (Art. 132) y Ventana Operativa (`/checador`, `/checador-ventana`)

- **Ruta:** `/checador` y ventana dedicada de kiosco `/checador-ventana` (Área: *Recursos Humanos y Checador LFT*)
- **Atajo de teclado:** `Ctrl + K` → *Checador LFT*
- **Permisos requeridos:** `biometrics.view` (reloj checador), `biometrics.manage` (enrolamiento USB/QR LAN y limpieza de pruebas) y `biometrics.override` (autorización de supervisor en POS).
- **Palabras clave RAG:** checador, reloj checador, biometria, huella digital, articulo 132 lft, entrada, salida, comida, kiosco checador, ventana operativa, vincular celular qr lan, autorizacion supervisor pos.

### Pasos Operativos

1. **Registrar Entradas, Comidas y Salidas (`Reloj Checador`):**
   - Valida exclusivamente a colaboradores activos en **Recursos Humanos (`hr_employees`)** mediante lector USB óptico/capacitivo, smartphone vinculado en red local o código de empleado, generando sello criptográfico `LFT132-HMAC`.
2. **Abrir la Ventana Operativa Independiente (`/checador-ventana`):**
   - Lanza la vista dedicada de kiosco para dejar el reloj checador fijo en un monitor de entrada de planta o tienda sin exponer menús administrativos.
3. **Vincular Smartphone como Lector Biométrico por QR LAN:**
   - En la pestaña **Periféricos Híbridos**, genera el código QR local (`ws://<IP_LAN>:45890`) para usar la huella/FaceID del teléfono del supervisor en autorizaciones de descuentos o cancelaciones de POS.

### Preguntas Frecuentes Operativas (FAQ) — Checador LFT

- **¿Por qué un trabajador no puede checar entrada aunque escriba su código?**
  > Por cumplimiento LFT, el checador solo admite trabajadores dados de alta y activos en el padrón de **Recursos Humanos (`/hr`)**.

---

## Módulo: Sincronización Multi-Sucursal (PocketBase en Tailscale + SQLite Local) (`/sync`)

- **Ruta:** `/sync` (Área: *Configuración y Sistema*)
- **Atajo de teclado:** `F9`
- **Permisos requeridos:** `sync.view` (consulta de estado, secuencia y bitácora) y `sync.run` (probar conexión, guardar URL PocketBase y ejecutar sincronización manual).
- **Palabras clave RAG:** sincronizacion, sincronizar, sincronizo, sync, pocketbase, activar, activo, tailscale, 100.87.226.30, puerto 4580, instancias iguales, sin servidor cliente electron, better-sqlite3, offline-first, delta sync, deltas, realtime sse, pb_sync_outbox, iniciar-pocketbase.cmd, f9.

### Arquitectura de Instancias 100% Idénticas

- **Sin modo Servidor vs Cliente dentro de Electron:** Todas las instalaciones de **Omnicanal ERP & POS** son exactamente iguales. Cada equipo lee y escribe al instante en su propia base local `pos.db` (`better-sqlite3` WAL) y captura cambios fila por fila mediante triggers SQLite en `pb_sync_outbox`.
- **Nodo Central PocketBase en Tailscale (`server/pocketbase/`):** En la máquina que tiene Tailscale (por defecto `http://100.87.226.30:4580`) vive **PocketBase**, encargado de recibir lotes delta (`/api/omnicanal/batch-push`), entregar únicamente filas nuevas con `seq > last_pulled_seq` (`/api/omnicanal/delta`), despertar a las demás terminales al instante por **Realtime SSE (`/api/realtime`)** y servir `/app-updates` y `/botas`.

### Pasos Operativos

1. **Poner en marcha PocketBase en el equipo con Tailscale (una sola vez):**
   - Copia la carpeta `server/pocketbase` a esa computadora y ejecuta `Iniciar-PocketBase.cmd` (o `Instalar-PocketBase-Tailscale.ps1` como Administrador para dejarlo como tarea automática al encender en el puerto `4580`; en Linux ejecuta `./iniciar-pocketbase-linux.sh`).
2. **Verificar o ajustar la URL de enlace en cualquier terminal (`F9`):**
   - Abre **Sincronización (`F9`)**, confirma la **URL Principal de PocketBase (Tailscale)** (ej. `http://100.87.226.30:4580`) y opcionalmente una IP LAN secundaria, pulsa **`Probar conexión`** y haz clic en **`Guardar y sincronizar`**.
3. **Sincronizar deltas o reconciliar catálogo completo:**
   - Los cambios viajan solos en tiempo real (SSE); si deseas forzar un envío inmediato tras volver de un corte de internet pulsa **`Sincronizar deltas`**, o usa **`Resincronizar todo`** para reconciliar todas las tablas desde cero.

### Preguntas Frecuentes Operativas (FAQ) — Sincronización PocketBase

- **¿Qué pasa si se apaga la máquina con Tailscale o se cae el internet en una tienda?**
  > Nada se detiene: cada terminal sigue cobrando, ajustando stock e imprimiendo tickets al 100% sobre su `better-sqlite3` local. Los cambios quedan anotados en `pb_sync_outbox` y se envían solos por delta en cuanto PocketBase vuelve a estar alcanzable.
- **¿La computadora que tiene Tailscale necesita un instalador distinto de Omnicanal?**
  > No. Incluso si abres Omnicanal en la misma PC donde corre PocketBase, usa exactamente la misma aplicación que cualquier otra caja (conectándose automáticamente a `127.0.0.1:4580` o a la IP Tailscale).

---

## Módulo: Canales Omnicanal (Shopify, WooCommerce y Meta Commerce) (`/channels`)

- **Ruta:** `/channels` (Área: *Configuración y Sistema*)
- **Atajo de teclado:** `F8` *(cuando no te encuentras dentro de la pantalla `/pos`)*
- **Permisos requeridos:** `channels.view` (consulta) y `channels.manage` (vincular, pausar y editar tiendas web).
- **Palabras clave RAG:** canales omnicanal, ecommerce, shopify, woocommerce, facebook, meta commerce, token api, almacen destino web.

### Pasos Operativos

1. **Vincular tienda digital:**
   - Pulsa **`Vincular canal`**, selecciona la plataforma (`Shopify`, `WooCommerce` o `Facebook / Meta`), ingresa nombre, URL, **Token / API Key** y el **Almacén destino** que respaldará el stock de ese canal, y haz clic en **`Guardar`**.
2. **Activar o pausar réplica:**
   - Usa **`Activar` / `Desactivar`** en la fila del canal para pausar temporalmente la sincronización sin borrar sus credenciales.

### Preguntas Frecuentes Operativas (FAQ) — Canales Omnicanal

- **¿Por qué la tecla `F8` abre Cobrar cuando estoy en POS y Canales en el resto del sistema?**
  > En `/pos` la tecla `F8` está priorizada para **Cobro Rápido Cero-Mouse** en mostrador; desde cualquier otra pantalla `F8` te lleva a **Canales Omnicanal** (también accesible siempre con `Ctrl + K`).

---

## Módulo: Usuarios, Roles y Permisos Granulares ACL (`/users`)

- **Ruta:** `/users` (Área: *Configuración y Sistema*)
- **Atajo de teclado:** `F11`
- **Permisos requeridos:** `users.view` (consulta) y `users.manage` (exclusivo de **Administrador** y **Superadmin** para crear cuentas, cambiar contraseñas y personalizar permisos ACL).
- **Palabras clave RAG:** usuarios, roles, permisos acl, crear cajero, cambiar contrasena, desactivar usuario, modulos permitidos, sincronizacion de usuarios entre terminales, f11.

### Pasos Operativos

1. **Crear usuario y asignar rol base (`F11`):**
   - Haz clic en **`Nuevo usuario`**, define `@usuario`, nombre completo, contraseña (mínimo 6 caracteres) y elige la plantilla de rol (`Administrador`, `Supervisor`, `Cajero` o `Solo lectura`).
2. **Personalizar módulos y sub-permisos granulares (ACL):**
   - En la matriz de permisos marca o desmarca exactamente qué módulos y qué acciones específicas (`ver`, `ajustar`, `anular`, `exportar`) puede ejecutar ese operador, y pulsa **`Guardar`**.

### Preguntas Frecuentes Operativas (FAQ) — Usuarios y ACL

- **¿Si doy de alta un usuario en la Terminal A, puede iniciar sesión en la Terminal B?**
  > Sí. Las tablas `tenants`, `licenses` y `users` se sincronizan automáticamente con PocketBase en Tailscale; al escribir sus credenciales en la Terminal B, el sistema descarga su perfil y abre la empresa correspondiente.

---

## Módulo: Licencias y Empresas Multi-Tenant (`/licenses`)

- **Ruta:** `/licenses` (Área: *Configuración y Sistema* — exclusivo **Superadmin**)
- **Atajo de teclado:** Aterrizaje automático al iniciar sesión como `superadmin` o vía menú lateral **Empresas y Licencias**.
- **Permisos requeridos:** `licenses.view` / rol `superadmin`.
- **Palabras clave RAG:** licencias, multi-empresa, multitenant, superadmin, nueva empresa, clave de licencia, plan enterprise, modulos contratados, vencimiento de licencia.

### Pasos Operativos

1. **Dar de alta una nueva razón social o empresa (`+ Nueva Empresa`):**
   - Define `Nombre`, `Slug`, `Plan` (`trial`, `starter`, `business`, `enterprise`), fecha de vigencia, límite de usuarios/almacenes, credenciales del administrador inicial y los **Módulos Contratados** (con presets para *POS*, *Calzado* o *Planta + RRHH*).
2. **Sincronizar licencias con el Nodo Central PocketBase:**
   - Revisa el indicador de enlace con el servidor en la barra superior y pulsa **`Sincronizar Servidor`** para publicar altas, suspensiones o renovaciones a todas las sucursales.

### Preguntas Frecuentes Operativas (FAQ) — Licencias

- **¿Cómo activo una empresa recién creada en una computadora remota nueva?**
  > En la pantalla de login (`/login`) de la computadora nueva, elige en *Empresa / Licencia* la opción de vincular licencia en línea, pega la clave `OMNI-...` e ingresa con el usuario administrador creado.

---

## Módulo: Identidad, Logotipo, Tallas, Colores y Configuración (`/config`)

- **Ruta:** `/config` (Área: *Configuración y Sistema*)
- **Atajo de teclado:** `F12`
- **Permisos requeridos:** `config.view` (consulta) y `config.manage` (guardar identidad, catálogos maestros y claves IA — Admin).
- **Palabras clave RAG:** configuracion, logotipo empresa, membretes ticket, rangos de tallas, corridas predefinidas, catalogo de colores, parametros dinamicos, iva, groq api key, gemini api key, f12.

### Las 5 Pestañas de Configuración

1. **Identidad, Logo y Membretes:** sube el logotipo oficial (`PNG/JPG/SVG/WEBP`), nombre comercial, razón social, RFC y leyendas de encabezado/pie para tickets POS, órdenes de compra, tarjetas de producción y recibos de nómina.
2. **Rangos de Tallas y Corridas:** define numeración mínima y máxima (ej. `10` a `32`), soporte de medios puntos (`.5`) y presets de corridas.
3. **Catálogo de Colores Oficiales:** administra nombres, claves cortas y muestra hexadecimal de colores.
4. **Parámetros Cambiantes:** ajusta IVA, tolerancia de retardo LFT, tope de descuento en mostrador sin huella, pares por lote y variables personalizadas.
5. **Almacén Activo y OmniAsistente IA:** fija la sucursal predeterminada de la terminal y registra tu `GROQ_API_KEY` (`gsk_...`) o `GEMINI_API_KEY` (`AIza...`) con 0% consumo de RAM local.

### Preguntas Frecuentes Operativas (FAQ) — Configuración

- **¿El logotipo que subo en Configuración se refleja en las demás terminales y en el Diseñador de Etiquetas?**
  > Sí. Se sincroniza con todas las estaciones de la empresa y queda disponible con un solo clic al insertar imágenes dentro de `/label-designer`.

---

## Módulo: Dashboard Multi-Empresa y Bitácora Forense de Auditoría (`/admin-dashboard`, `/audit`)

- **Ruta:** `/admin-dashboard` y `/audit` (Área: *Configuración y Sistema*)
- **Atajo de teclado:** `Ctrl + K` → *Dashboard Multi-Empresa* o *Bitácora y Auditoría*.
- **Permisos requeridos:** `admin_dashboard.view` y `audit.view` (roles `admin` y `superadmin`).
- **Palabras clave RAG:** dashboard gerencial, multi-empresa, bitacora, auditoria forense, registro de eventos, severidad security, accesos a modulos, quien cancelo una venta.

### Pasos Operativos

1. **Consultar pulso consolidado en `/admin-dashboard`:**
   - Supervisa en una sola pantalla ventas del día y del mes, modelos activos, órdenes de producción de la semana, lotes en tenería (`dm²`), plantilla de RRHH y estado de sincronización.
2. **Auditar eventos y navegación en `/audit`:**
   - Filtra por severidad (`INFO`, `WARN`, `SECURITY`, `ERROR`), módulo, usuario o fechas para inspeccionar inicios de sesión, accesos a pantallas, cancelaciones de tickets, autorizaciones y cambios sensibles.

### Preguntas Frecuentes Operativas (FAQ) — Auditoría

- **¿La bitácora de auditoría vuelve lento el sistema al cambiar de pantalla?**
  > No. Los eventos de navegación se desduplican por ventana de tiempo y almacenan cargas compactas indexadas en SQLite WAL para mantener respuesta instantánea incluso en equipos con 4 GB de RAM.

---

## Módulo: Centro de Ayuda Interactivo y Visor de Hojas Excel (`/help`, `/excel-viewer`)

- **Ruta:** `/help` (`F1`) y ventana independiente `/excel-viewer`
- **Atajo de teclado:** `F1` (Manual completo), botón superior **`? Ayuda`** en cualquier pantalla (ayuda contextual del área actual) o `Ctrl + K` → *Abrir Visor de Hojas Excel*.
- **Permisos requeridos:** `help.view` / sesión activa.
- **Palabras clave RAG:** ayuda, manual interactivo, f1, ayuda contextual, visor excel, abrir archivo xlsx, inspeccionar csv.

### Pasos Operativos

1. **Consultar ayuda contextual sin salir de tu operación:**
   - Haz clic en el botón **`? Ayuda`** de la barra superior derecha para ver los pasos numerados, consejos y atajos exclusivos de la pantalla donde estás parado.
2. **Buscar en el Centro de Ayuda (`/help` — `F1`) o abrir el Visor Excel:**
   - Presiona **`F1`** para filtrar guías por área o palabra clave, o lanza desde `Ctrl + K` / Consola Central el **Visor de Hojas Excel** en ventana flotante para revisar listas de precios `.xlsx`/`.csv` mientras capturas pedidos o inventarios.

### Preguntas Frecuentes Operativas (FAQ) — Ayuda y Visor Excel

- **¿Puedo tener abierto un archivo Excel de mi proveedor al mismo tiempo que capturo en Producción o Compras?**
  > Sí. El **Visor de Hojas Excel** se abre en una ventana independiente de Electron para que consultes o compares columnas sin abandonar tu captura.

---

## Módulo: OmniAsistente IA (Voz Push-to-Talk, Groq LPU, Gemini y RAG Local)

- **Ubicación:** Panel flotante arrastrable (*Drag & Drop*), oculto por defecto para no estorbar en mostrador.
- **Atajo de teclado:** **`Ctrl + Espacio`** o **`Shift + F2`** (mostrar/ocultar) y **`Escape`** (ocultar).
- **Permisos requeridos:** Sesión activa (respeta automáticamente `tenantId`, `warehouseId` y rol del operador).
- **Palabras clave RAG:** omniasistente, asistente ia, aura, ctrl+espacio, shift+f2, nota de voz, microfono, push-to-talk, groq whisper, llama 3.3, gemini, consultar stock voz, borrador transferencia, consultar manual operativo.

### Herramientas Conectadas en Tiempo Real y Pasos de Uso

1. **Desplegar y posicionar (`Ctrl + Espacio`):**
   - Presiona **`Ctrl + Espacio`** desde cualquier módulo; puedes arrastrar la ventana desde su barra superior y recordará su ubicación.
2. **Consultar por Texto, Chips Rápidos o Voz Push-to-Talk:**
   - Pulsa un chip rápido (*Resumen de ventas*, *Existencias por almacén*, *Borrador de traspaso*), escribe tu duda o haz clic en el **Micrófono** (solo audio, nunca cámara) para dictar tu consulta.
   - El copiloto ejecuta 5 herramientas reales sobre SQLite: `consultarStockMultialmacen`, `buscarProductoOSku`, `resumenVentasYReportes`, `prepararBorradorTransferencia` (con confirmación humana en 1 clic) y `consultarManualOperativo` (RAG sobre este manual).
3. **Continuidad Offline sin consumir RAM:**
   - Con internet usa **Groq Cloud LPU** (`Whisper Large v3 Turbo` + `Llama 3.3 70B`) o **Google Gemini 2.5**; sin internet o sin API Key responde al instante con su **Motor Local Determinístico SQLite**.

### Preguntas Frecuentes Operativas (FAQ) — OmniAsistente IA

- **¿El OmniAsistente puede ejecutar traspasos o alterar inventario sin mi permiso?**
  > No. Siempre aplica confirmación humana (*Human-in-the-Loop*): valida existencias, muestra la tarjeta resumen y espera a que presiones **`Confirmar Transferencia`**.


---

## Módulo: Service Desk y Soporte Técnico — Tickets de Fallos, Cambios y Anomalías (`/tickets`)

**Palabras clave:** ticket, soporte, helpdesk, reportar falla, error del sistema, solicitar cambio, nueva área, anomalía, mesa de ayuda, incidencia.
**Permisos:** `tickets.create` (todos los roles: crear y dar seguimiento a tus tickets) y `tickets.manage` (Administrador, Supervisor y Super Administrador: atender todos los tickets).
**Ubicación:** área *Sistema* → **Service Desk**. Siempre está disponible, aunque tu licencia limite otros módulos.

### Tipos de ticket
- **Falla del sistema:** algo no funciona o marca error.
- **Solicitud de cambio:** pedir un ajuste a una pantalla, reporte o proceso.
- **Solicitud de área / módulo:** pedir una nueva área o módulo.
- **Anomalía:** datos o comportamientos raros (cifras que no cuadran, duplicados, etc.).
- **Soporte técnico:** ayuda con impresoras, usuarios, accesos o dudas de uso.

### Pasos Operativos
1. Entra a **Service Desk** y pulsa **Nuevo ticket**.
2. Elige el **tipo** y la **prioridad** (Baja, Media, Alta, Crítica).
3. Escribe un **título** claro (mínimo 4 caracteres), indica el **módulo afectado** y describe qué hacías, qué esperabas y qué pasó.
4. Pulsa **Enviar ticket**. Recibirás un folio (ej. `TK-261203-AB12`).
5. Abre el ticket (clic en la fila) para ver el historial, agregar comentarios o cerrarlo cuando ya no lo necesites. Si estaba resuelto o cerrado puedes **Reabrirlo**.
6. **Quien atiende (`tickets.manage`):** en el panel del ticket cambia el estado (Abierto, En atención, En espera, Resuelto, Cerrado), la prioridad y el responsable, escribe la resolución y usa **Marcar como resuelto**. Las **notas internas** no las ve el solicitante. Los indicadores superiores muestran abiertos, en atención, en espera, críticos y sin asignar.
7. El Super Administrador ve los tickets de **todas las empresas** (la lista indica la empresa); los demás solo los de su empresa.

### Preguntas Frecuentes Operativas (FAQ) — Service Desk
- **¿Cómo reporto una falla del sistema?** Service Desk → Nuevo ticket → tipo *Falla del sistema*, con prioridad y descripción detallada.
- **¿Cómo pido un cambio o una nueva área?** Crea un ticket tipo *Solicitud de cambio* o *Solicitud de área / módulo*.
- **¿Cómo sé si ya atendieron mi ticket?** Ábrelo: verás el estado, quién lo tiene asignado, los comentarios y la resolución.
- **¿Por qué no veo los tickets de mis compañeros?** Sin el permiso `tickets.manage` solo ves los que tú creaste.
- **¿Qué es una nota interna?** Un comentario solo para el equipo de soporte; el solicitante no lo ve.
- **¿Funciona sin internet?** Sí. El ticket se guarda en tu equipo y se sincroniza con la nube cuando hay conexión; el soporte lo verá después de sincronizar.
