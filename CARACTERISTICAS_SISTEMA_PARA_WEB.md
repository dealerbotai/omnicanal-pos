# Especificación Técnica y Funcional del Sistema Omnicanal ERP & POS
### Documento Oficial de Características y Reglas de Negocio para el Equipo de Desarrollo Web y E-Commerce

> **Destinatario:** Equipo de Desarrollo Web / E-Commerce (Frontend, Backend, Integraciones Shopify/WooCommerce/Meta)  
> **Sistema Fuente:** Omnicanal ERP & POS (Desktop Local-First + Sincronización Cloud)  
> **Especialidad:** Retail de Calzado, Moda y Accesorios de Piel (Eskinboots y Multimarca)  
> **Versión:** 2.4 Enterprise Omnicanal  
> **Fecha de Emisión:** Octubre 2026  

---

## 1. Visión General del Sistema y Propósito de Integración

**Omnicanal ERP & POS** es el núcleo transaccional y operativo de la empresa. Gestiona la venta en sucursales físicas (mostrador), compras a fabricantes de calzado, recepción en CEDIS, control matricial de inventario por tallas y colores, diseño e impresión de etiquetas con código de barras y transferencias logísticas entre almacenes.

El objetivo de este documento es proporcionarle al **desarrollador de la página web / tienda en línea** el mapa completo de:
1. **Las características y capacidades del sistema.**
2. **El modelo de datos exacto** (productos, variantes, tallas, precios y existencias).
3. **Las reglas de negocio estrictas** que la web debe respetar (política de remates blindados, precios diferenciados mayorista vs público general, crédito a plazos).
4. **La arquitectura de sincronización** para conectar la tienda online (Shopify, WooCommerce, Catálogo de Meta/Facebook e Instagram Shopping) con el inventario físico en tiempo real.

---

## 2. Mapa de Módulos y Características del ERP / POS

El sistema está organizado en **Espacios de Trabajo (Workspaces)** modulares para evitar sobrecarga visual y garantizar velocidad operativa:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       OMNICANAL ERP & POS CORE                              │
├─────────────────┬─────────────────┬─────────────────┬───────────────────────┤
│ 1. POS MOSTRADOR│ 2. INVENTARIO   │ 3. COMPRAS &    │ 4. PEDIDOS &          │
│    & CAJA       │    & MULTIALMACÉN│   PROVEEDORES   │    COTIZACIONES       │
├─────────────────┼─────────────────┼─────────────────┼───────────────────────┤
│ 5. ETIQUETAS    │ 6. REMATES &    │ 7. OMNIASISTENTE│ 8. SYNC ENGINE        │
│    LABEL MATRIX │    LIQUIDACIÓN  │    IA MULTIMODAL│    (WEB & COMMERCE)   │
└─────────────────┴─────────────────┴─────────────────┴───────────────────────┘
```

### 2.1 Módulo 1: POS Mostrador (Punto de Venta de Alta Velocidad)
- **Operación Local-First:** Funciona sin internet; todas las ventas se registran en milisegundos en la base local SQLite (`pos.db`) y se encolan para sincronización.
- **Búsqueda Inteligente:** Búsqueda reactiva por código de barras escaneado (Code 128 / EAN-13), SKU, nombre de calzado, talla o estilo.
- **Sesiones de Caja:** Control estricto de apertura de turno, fondo inicial, arqueos ciegos, cortes parciales (X) y corte final de turno (Z).
- **Múltiples Formas de Pago:** Efectivo con cálculo de cambio, Tarjeta bancaria (terminal física), Transferencia SPEI, Venta a Crédito y Pagos Mixtos.

### 2.2 Módulo 2: Política de Descuentos y Clientes (Mayorista vs Público General)
- **Segmentación de Clientes:**
  - `Público en General`: Precio de lista regular con promociones estándar.
  - `Cliente Mayorista`: Aplica un porcentaje de descuento automático parametrizable a nivel global o por cliente (ej. 15% a 25%).
- **Gestión de Crédito en Mostrador:**
  - Habilitación de venta a crédito por cliente calificado.
  - Plazos de crédito configurables: `15 días`, `30 días`, `45 días` o `60 días`.
  - Control de saldo deudor, límite de crédito y registro de abonos parciales.

### 2.3 Módulo 3: Motor de Remates y Liquidaciones (Clearance Engine)
> [!IMPORTANT]
> **REGLA DE ORO DE NEGOCIO (OBLIGATORIA PARA LA WEB):**  
> Cuando un producto o variante es marcado como **Remate** (`is_clearance = 1`) y se le asigna su **Precio Castigado** (`clearance_price`):
> 1. El precio mostrado al cliente es el precio castigado.
> 2. **ESTÁ ESTRICTAMENTE PROHIBIDO APLICAR CUALQUIER OTRO DESCUENTO** sobre un producto en remate. Si una venta tiene descuento de mayorista, cupón de bienvenida, descuento por forma de pago o promoción comercial, el ítem en remate **no se descuenta**, cobrándose exactamente a su precio de remate ya castigado.
> 3. En la web debe mostrarse con el badge distintivo `🔥 REMATE / LIQUIDACIÓN` y su precio regular tachado.

### 2.4 Módulo 4: Red Logística Multialmacén (Multi-Warehouse)
El sistema permite modelar la red de tiendas y bodegas con roles específicos:
1. **Almacén Puro (CEDIS / Bodega Central):** Recepción masiva de fábricas de calzado, almacenamiento por pasillos y despacho de transferencias. No realiza ventas directas al público.
2. **Punto de Venta Puro (Showroom / Tienda sin bodega grande):** Despacha consultando inventario en tiempo real o solicitando traspasos al CEDIS.
3. **Punto de Venta Mixto (Tienda Tradicional):** Cuenta con stock local exhibido y caja de cobro simultánea.
4. **Transferencias Internas:** Sistema formal de órdenes de traspaso entre sucursales (`draft` -> `in_transit` -> `received`) con validación de código de barras.

### 2.5 Módulo 5: Diseñador de Etiquetas Profesional (Tipo Label Matrix / Zebra Designer)
- **Lienzo Milimétrico WYSIWYG:** Calibración en milímetros para rollos térmicos industriales (50x30 mm calzado, 70x35 mm estándar, 100x50 mm estantería, 38x25 mm joyería).
- **Panel de Capas Estilo Photoshop:**
  - **Bloqueo (Candado):** Las capas bloqueadas ignoran clics en el lienzo (`pointer-events: none`), permitiendo seleccionar elementos pequeños sin tocar accidentalmente fondos o marcos.
  - **Control de Visibilidad (Ojo):** Apaga o enciende elementos en pantalla y en la impresión.
  - **Miniatura Gráfica en Vivo:** Cada capa muestra un thumbnail vectorial SVG con su contenido real en la lista de capas.
  - **Alineación Rápida y Teclas de Flecha:** Centrado horizontal y vertical en 1 clic; ajuste milimétrico fino (*Nudge*) con flechas (`0.5 mm` o `1 mm` con Shift).
- **Elementos Soportados:**
  - Código de barras vectorial Code-128 y EAN-13 (sin distorsión).
  - Códigos QR 2D para enlaces a la web o ficha de producto.
  - Textos dinámicos enlazados al catálogo (nombre, precio, talla, material).
  - Bloques negros invertidos verticales para código interno de calzado.
  - Badges de remate y recuadros decorativos.
- **Motor de Cruce Dinámico por Clics (Sin SQL):** Filtra existencias por sucursal, estado de remate y emite lotes térmicos continuos respetando saltos de página CSS `@media print`.

### 2.6 Módulo 6: Motor Especializado en Calzado (Footwear Engine)
El sistema no trata al calzado como un artículo genérico; modela la estructura técnica zapatera:
- **Tallas y Corridas:** Escalas mexicanas para dama, caballero e infantil (ej. `22.0` al `30.0` con medios puntos).
- **Materiales Técnicos:**
  - `Corte (Upper):` Piel Vacuno, Piel Nobuk, Gamuza, Sintético, Textil.
  - `Forro (Lining):` Piel Cerdo, Textil transpirable, Malla sintética.
  - `Suela (Sole):` Ranil, Cuero natural, Hule antiderrapante, Poliuretano, TR.
- **Códigos de Identificación:** Código de Estilo (ej. `3954`), Código de Modelo-Color (ej. `1C2779-019`), Código Interno y Código de Barras maestro.
- **Importador de Excel (.xlsx) Nativo:** Interpreta hojas de cálculo con matrices de tallas para compras automáticas.

### 2.7 Módulo 7: Compras y Proveedores (Purchase Orders)
- Gestión de fabricantes y proveedores de calzado (León, Gto., importación, etc.).
- Generación de órdenes de compra matriciales por corrida de tallas con cálculo de subtotal, IVA y precio de costo.
- Impresión en PDF con formato oficial (ej. Hoja membretada Nova Kids).
- Recepción de compras: ingresa stock automáticamente al almacén seleccionado aumentando el inventario disponible.

### 2.8 Módulo 8: OmniAsistente Copiloto IA (Multimodal Voice & Text)
- Asistente de inteligencia artificial integrado en el punto de venta.
- Funciona con **Groq Cloud LPU** (modelo `llama-3.3-70b-versatile` ultra-rápido < 800ms) y **Google Gemini 2.5**, con transcripción nativa de audio (`whisper-large-v3`).
- Permite a los encargados de tienda consultar existencias por voz o redactar solicitudes de traspaso entre bodegas conversacionalmente.

---

## 3. Modelo de Datos para la Web (Esquema y JSON)

A continuación se detalla la estructura exacta de datos que el sistema maneja y que la página web debe mapear o sincronizar:

### 3.1 Estructura del Producto Maestro (`Product`)

```typescript
export interface Product {
  id: string                     // UUID único del producto
  tenantId: string               // ID de la empresa (Aislamiento multitenant)
  name: string                   // Ej. "Bota Chelsea Suela Track Piel Canela"
  sku: string                    // Código SKU base (ej. "BOT-CHE-CAN")
  barcode: string | null         // Código de barras maestro EAN-13 o Code-128
  description: string | null     // Descripción detallada para ficha web
  
  // Precios y Políticas Comerciales
  salePrice: number              // Precio regular de lista (ej. 1499.00 MXN)
  wholesalePrice?: number | null // Precio preferencial para mayoristas (ej. 1199.00 MXN)
  costPrice?: number | null      // Costo de compra (privado, no exponer en web)
  
  // Reglas de Remate / Liquidación
  isClearance: 0 | 1             // 1 = Producto en Remate, 0 = Línea Regular
  clearancePrice: number | null  // Precio castigado neto (ej. 799.00 MXN). NULO si no es remate
  
  // Atributos Técnicos de Calzado
  styleCode: string | null       // Código de estilo destacado (ej. "3954")
  modelCode: string | null       // Modelo fabricante (ej. "CHELSEA-TRK-01")
  internalCode: string | null    // Código interno de bodega (ej. "12815")
  labelLine: string | null       // Línea (ej. "Dama Confort Piel")
  labelSubline: string | null    // Sublínea / Colección (ej. "Otoño - Invierno")
  sizeRange: string | null       // Corrida de tallas (ej. "23.0 - 27.0")
  materialUpper: string | null   // Material del Corte (ej. "100% Piel Vacuno")
  materialLining: string | null  // Material del Forro (ej. "Piel Porcino Transpirable")
  materialSole: string | null    // Suela (ej. "Ranil Antiderrapante")
  
  imageUrl: string | null        // URL de la fotografía principal
  imagesGallery?: string[]       // URLs de fotos complementarias
  isActive: boolean              // Visibilidad comercial
  createdAt: string              // ISO 8601
  updatedAt: string              // ISO 8601
}
```

### 3.2 Estructura de Variantes por Talla y Color (`ProductVariant`)

Cada calzado se comercializa mediante sus variantes de talla y color:

```typescript
export interface ProductVariant {
  id: string                     // UUID de la variante
  productId: string              // Relación con el producto padre
  sku: string                    // SKU de la variante (ej. "BOT-CHE-CAN-255")
  barcode: string | null         // Código de barras específico de la caja
  size: string                   // Talla (ej. "25.5")
  color: string                  // Color (ej. "Miel / Canela")
  priceAdjustment: number        // Ajuste de precio sobre el base (+/-)
  weightKg?: number              // Peso para cotización de paquetería web
}
```

### 3.3 Estructura de Inventario Distribuido (`InventoryStock`)

El inventario se controla por cada almacén o sucursal:

```typescript
export interface InventoryStock {
  id: string
  warehouseId: string            // ID de la sucursal o almacén
  warehouseCode: string          // Ej. "SUC-CENTRO", "CEDIS-LEON", "WEB-STORE"
  warehouseName: string          // Ej. "Sucursal Centro Histórico"
  warehouseType: 'warehouse' | 'pos' | 'mixed'
  productId: string
  variantId: string | null       // Variante de talla específica
  quantityOnHand: number         // Existencia física real en anaquel
  quantityReserved: number       // Apartados o pedidos web por despachar
  quantityAvailable: number      // Existencia vendible = onHand - reserved
}
```

---

## 4. Guía para el Desarrollador Web (Frontend y E-Commerce)

Para que la página web y tienda online reflejen con exactitud la identidad y la operación de la empresa, se deben considerar los siguientes puntos:

### 4.1 Cálculo del Precio Efectivo en la Web
El frontend de la tienda web debe calcular el precio mostrado aplicando este algoritmo estricto:

```javascript
// Algoritmo para frontend web (JavaScript / TypeScript / PHP)
function getWebDisplayPrice(product, customerType = 'public') {
  // 1. REGLA PRIORITARIA: Si es remate, el precio está castigado y no admite descuentos
  if (product.isClearance === 1 && product.clearancePrice != null) {
    return {
      price: product.clearancePrice,
      originalPrice: product.salePrice,
      isClearance: true,
      allowsDiscountCodes: false,      // Bloquear ingreso de cupones para este ítem
      badge: '🔥 REMATE / LIQUIDACIÓN'
    };
  }

  // 2. Si el cliente tiene cuenta Mayorista aprobada en la web
  if (customerType === 'wholesale') {
    const wholesalePrice = product.wholesalePrice || (product.salePrice * 0.80); // 20% default
    return {
      price: wholesalePrice,
      originalPrice: product.salePrice,
      isClearance: false,
      allowsDiscountCodes: true,
      badge: 'PRECIO MAYORISTA'
    };
  }

  // 3. Precio regular al público general
  return {
    price: product.salePrice,
    originalPrice: null,
    isClearance: false,
    allowsDiscountCodes: true,
    badge: null
  };
}
```

### 4.2 Desglose de Ficha Técnica de Calzado en la Web
Los compradores de calzado buscan información sobre materiales para validar calidad. En la página de producto (`Product Detail Page`) se debe incluir una pestaña o acordeón **"Especificaciones Técnicas y Materiales"**:
- **Corte:** `product.materialUpper` (ej. Piel Vacuno 100% natural flor entera).
- **Forro:** `product.materialLining` (ej. Cerdo suave antitranspirante).
- **Suela:** `product.materialSole` (ej. Ranil flexible ultra-ligera).
- **Estilo / Modelo:** `product.styleCode` y `product.modelCode`.
- **Selector de Tallas con Stock en Tiempo Real:** El selector de tallas debe mostrar deshabilitadas las tallas cuya `quantityAvailable <= 0` en el almacén asignado a la web.

### 4.3 Sincronización de Pedidos Web hacia el ERP
Cuando un usuario completa un pedido en la tienda web, la API o Webhook debe enviar la orden con la siguiente estructura JSON al ERP:

```json
{
  "tenantId": "default-tenant",
  "orderNumber": "WEB-2026-1048",
  "channel": "shopify",
  "warehouseId": "warehouse-cedis-leon",
  "customer": {
    "name": "María González López",
    "email": "maria.gonzalez@example.com",
    "phone": "4771234567",
    "customerType": "public",
    "shippingAddress": "Av. Insurgentes 450, Col. Centro, León, Gto. CP 37000"
  },
  "items": [
    {
      "productId": "prod-chelsea-canela-01",
      "variantId": "var-chelsea-can-talla-255",
      "sku": "BOT-CHE-CAN-255",
      "name": "Bota Chelsea Suela Track Piel Canela - Talla 25.5",
      "size": "25.5",
      "color": "Canela",
      "quantity": 1,
      "unitPrice": 1499.00,
      "isClearance": 0,
      "subtotal": 1499.00
    },
    {
      "productId": "prod-mocasines-negro-liq",
      "variantId": "var-moc-neg-240",
      "sku": "MOC-PIEL-NEG-240",
      "name": "Mocasín Clásico Piel Negro - Talla 24.0 (Remate)",
      "size": "24.0",
      "color": "Negro",
      "quantity": 1,
      "unitPrice": 599.00,
      "isClearance": 1,
      "subtotal": 599.00
    }
  ],
  "payment": {
    "method": "stripe_card",
    "status": "paid",
    "reference": "ch_3N82jK2eZvKYlo2C"
  },
  "financials": {
    "subtotal": 2098.00,
    "discountTotal": 0.00,
    "shippingFee": 150.00,
    "total": 2248.00
  },
  "notes": "Entregar en horario de oficina. Tocar interfono 4."
}
```

---

## 5. Canales de Comercio Electrónico Soportados

El sistema Omnicanal ERP cuenta con adaptadores nativos para las siguientes plataformas:

| Plataforma | Tipo de Integración | Frecuencia / Método |
| :--- | :--- | :--- |
| **Shopify** | API REST Admin / GraphQL | Sync bidireccional vía Webhooks de pedidos y actualización de stock |
| **WooCommerce** | REST API v3 con llaves HMAC | Actualización de inventario por Webhooks y sincronización en cola |
| **Meta Commerce (Facebook & Instagram)** | Catálogo de Datos CSV / Graph API | Feed automático con formato de catálogo zapatero para tiendas en Instagram |
| **Venta por WhatsApp (Chat Commerce)** | Enlace dinámico directo | Botón web preconfigurado con mensaje: `Hola, me interesa el modelo [Estilo] en talla [Talla]` |

---

## 6. Checklist de Implementación para el Diseñador / Desarrollador Web

Para garantizar que la web quede 100% homologada con el sistema físico, favor de verificar:

- [ ] **Badge de Remates:** Las ofertas de liquidación tienen el badge visual `🔥 REMATE` y deshabilitan cualquier cupón adicional en el carrito.
- [ ] **Selector de Tallas con Medios Puntos:** Soporte visual fluido para medios puntos (`24`, `24.5`, `25`, `25.5`, etc.).
- [ ] **Ficha de Materiales:** La página de producto muestra con claridad Corte de piel, Forro y Suela.
- [ ] **Precios Mayoristas:** Módulo de registro para clientes mayoristas con acceso a precios preferenciales previa validación.
- [ ] **Respaldo de Existencias:** El carrito no permite procesar tallas agotadas en el almacén digital.
- [ ] **Diseño Responsivo:** Visualización perfecta en dispositivos móviles, ya que más del 80% de compradores de calzado ordenan por smartphone.

---

## 7. Speech y Guion de Grabación de Pantalla para Redes Sociales (Video Demo)

Este guion está optimizado para **pasarse a voz con Inteligencia Artificial (Text-to-Speech / Gemini / ElevenLabs)** y utilizarse como guía de grabación de pantalla (*screencast*). Incluye dos formatos: **Formato Corto de Alto Impacto (60s)** para Reels/TikTok/Shorts, y **Formato Extendido (2-3 min)** para demostración comercial en YouTube o página web.

---

### 7.1 Formato Corto (60 Segundos) — Reels, TikTok, YouTube Shorts

> **Tono de voz en off:** Dinámico, seguro, profesional, moderno y enérgico (estilo Tech Review / Presentación de Producto SaaS).  
> **Música de fondo sugerida:** Synthwave tecnológico sutil, lo-fi beat moderno o música corporativa ágil de ritmo constante.

| Tiempo | Lo que muestras en Pantalla (Acción de Grabación) | Speech / Locución (Texto para pasar a Voz) |
| :--- | :--- | :--- |
| **00:00 - 00:08** | **[Gancho]** Iniciar en la pantalla principal del POS mostrando la interfaz oscura moderna y el logo de Omnicanal POS. Pasar rápidamente el cursor por el menú. | *"¿Vendes calzado o retail y llevar el control entre tus tiendas físicas y tu tienda en línea sigue siendo una pesadilla? Te presento el nuevo Omnicanal ERP y POS."* |
| **00:08 - 00:18** | **[Punto de Venta]** Escanear o hacer clic en 2 pares de zapatos (ej. Bota Chelsea). En pantalla se agregan al carrito al instante en menos de 1 segundo. | *"Diseñado para cobrar a la velocidad de la luz. Búsqueda instantánea por código de barras, modelo, color y tallas con medios puntos. Todo funciona en modo local, ¡incluso si se te va el internet!"* |
| **00:18 - 00:28** | **[Precios & Créditos]** Cambiar el tipo de cliente de 'Público General' a 'Cliente Mayorista'. Mostrar cómo el precio descuenta automáticamente el 20%, y seleccionar venta a crédito a 30 días. | *"Maneja precios diferenciados para clientes mayoristas con un solo clic, y autoriza créditos a 15, 30 o 45 días con control total de saldos."* |
| **00:28 - 00:38** | **[Remates Blindados]** Agregar un zapato con el badge rojo `🔥 REMATE`. Mostrar cómo su precio castigado se respeta y queda blindado contra descuentos extras. | *"¿Mercancía estancada? Nuestro motor de remates te permite liquidar modelos con precios castigados blindados, asegurando que ningún descuento extra se aplique por error."* |
| **00:38 - 00:48** | **[Diseñador Label Matrix]** Cambiar a la pestaña de 'Diseño de Etiquetas'. Mostrar el lienzo milimétrico, el panel de capas estilo Photoshop con bloqueo, visibilidad y las miniaturas en vivo. | *"Olvídate de programas externos para imprimir etiquetas. Incluye un diseñador visual tipo Label Matrix: reglas en milímetros, capas estilo Photoshop y cruce dinámico de datos sin saber una sola línea de SQL."* |
| **00:48 - 00:54** | **[OmniAsistente IA]** Abrir el botón flotante del OmniAsistente y mostrar una respuesta de stock generada en milisegundos con Groq y Gemini. | *"Y como copiloto, un asistente con inteligencia artificial que te dice tus existencias en bodega central por voz al instante."* |
| **00:54 - 01:00** | **[Llamado a la Acción]** Mostrar la pantalla de impresión masiva con rollos térmicos y el dashboard consolidado. | *"Todo conectado en tiempo real con tu página web y redes sociales. El control total de tu negocio zapatero, en un solo lugar. ¡Pruébalo hoy!"* |

---

### 7.2 Formato Completo (2 a 3 Minutos) — Demo Exhaustiva de Producto (YouTube / Web)

> **Estructura recomendada:** Introducción al dolor de la industria zapatera -> Recorrido por los 5 pilares clave -> Integración Web -> Cierre.

#### Bloque 1: El Reto del Calzado y la Omnicanalidad (00:00 - 00:35)
- **Pantalla:** Abrir la aplicación Electron en pantalla completa. Mostrar la transición fluida desde el Launcher hacia el espacio de trabajo de Mostrador.
- **Speech (Texto para Voz):**
  > *"Administrar un negocio de calzado y moda es uno de los retos logísticos más complejos del comercio. Manejar corridas de tallas con medios puntos, múltiples colores por modelo, materiales de piel, clientes que piden mayoreo y una tienda online que descuenta el mismo inventario que tus sucursales físicas suele terminar en errores de stock, clientes molestos y horas perdidas en hojas de cálculo.  
  > Para resolver esto creamos Omnicanal ERP & POS, la plataforma integral que unifica el mostrador físico, las bodegas mayoristas y el comercio digital en una arquitectura Offline-First de alta velocidad."*

#### Bloque 2: Mostrador Veloz, Clientes Mayoristas y Créditos (00:35 - 01:15)
- **Pantalla:** 
  1. Agregar 3 productos usando el buscador rápido: `BOT-CHE-CAN` (Bota Chelsea Talla 26.0).
  2. Seleccionar cliente "Distribuidora de Calzado del Bajío (Mayorista)". Mostrar cómo la columna de precio unitario pasa automáticamente de $1,499 a $1,199.
  3. En la sección de pago, seleccionar opción "Crédito a 30 días" mostrando la fecha de vencimiento calculada automáticamente.
- **Speech (Texto para Voz):**
  > *"En el mostrador, cada segundo cuenta. Nuestra interfaz está diseñada para operar con lector de código de barras o búsqueda instantánea por estilo y talla.  
  > Si atiendes tanto a público general como a mayoristas, el sistema detecta al cliente y aplica su tarifa preferencial de forma automática. Además, puedes otorgar ventas a crédito con plazos configurables a 15, 30, 45 o 60 días, llevando el control de saldos pendientes sin necesidad de libretas ni sistemas externos."*

#### Bloque 3: Liquidaciones y Remates Blindados (01:15 - 01:45)
- **Pantalla:**
  1. Ir a la ventana de gestión de productos y marcar un mocasín con la casilla "Remate / Liquidación".
  2. Asignar precio castigado de $599.00 (sobre precio de lista de $1,199.00).
  3. Regresar al POS, agregar este mocasín a una venta mayorista y resaltar visualmente que el sistema mantiene los $599 netos sin permitir descuentos sobre descuentos.
- **Speech (Texto para Voz):**
  > *"Todos los negocios tienen pares únicos o estilos rezagados que necesitan liberar espacio. Con nuestro Motor de Remates, marcas el artículo como liquidación y fijas su precio castigado.  
  > Y aquí está la regla de oro: el sistema blinda automáticamente estos productos. Aunque la venta tenga descuento por cliente mayorista o cupones de promoción, el producto en remate no se descuenta dos veces, protegiendo tus márgenes hasta el último centavo."*

#### Bloque 4: Diseñador de Etiquetas Label Matrix e Impresión Térmica (01:45 - 02:25)
- **Pantalla:**
  1. Entrar al módulo "Diseñador de Etiquetas".
  2. Mostrar el lienzo milimétrico 50x30 mm con sus reglas X e Y alineadas a la esquina superior izquierda.
  3. En el panel lateral izquierdo, mostrar el panel de capas tipo Photoshop: encender y apagar la visibilidad con el ojo, presionar el candado para bloquear una capa y señalar cómo el clic en el lienzo traspasa los fondos.
  4. Mostrar las miniaturas vectoriales en cada fila de capa.
  5. Ajustar un texto con las flechas del teclado (*nudge*) de 0.5 mm en 0.5 mm.
  6. Abrir la ventana de "Cruce de Datos", filtrar por sucursal con 1 clic y abrir la vista previa de impresión continua en rollo térmico.
- **Speech (Texto para Voz):**
  > *"Uno de los módulos favoritos de nuestros clientes es el Diseñador de Etiquetas integrado, con la potencia de un software como Label Matrix o Zebra Designer directamente en el sistema.  
  > Trabajas en milímetros exactos, con un panel de capas estilo Photoshop: puedes bloquear capas para seleccionar con total precisión sin mover fondos por accidente, controlar visibilidad, ajustar textos milimétricamente con las flechas del teclado y previsualizar miniaturas en vivo.  
  > Y lo mejor: su motor de cruce dinámico te permite seleccionar existencias reales de bodega con un par de clics y mandar a imprimir cientos de etiquetas a tu impresora térmica Zebra o Xprinter, sin tener que saber una sola línea de código SQL."*

#### Bloque 5: Copiloto con IA y Conexión Web en Tiempo Real (02:25 - 03:00)
- **Pantalla:**
  1. Presionar el micrófono o escribir en el OmniAsistente: *"¿Cuántas botas de piel color canela tenemos en existencia en todas las tiendas?"*.
  2. Mostrar la respuesta instantánea en pantalla con las tarjetas de desglose por sucursal.
  3. Mostrar el panel de sincronización con Shopify/WooCommerce indicando "Sincronizado".
- **Speech (Texto para Voz):**
  > *"Para cerrar el círculo, cuentas con el OmniAsistente: un copiloto de inteligencia artificial multimodal ultra-rápido que te responde por voz o texto cuántas piezas te quedan de cualquier modelo en cualquier sucursal al instante.  
  > Todo esto sincronizado bidireccionalmente con tu tienda en línea Shopify, WooCommerce y catálogos de Instagram Shopping.  
  > La tecnología que las grandes cadenas de retail usan, ahora al alcance de tu marca. Conoce Omnicanal ERP y revoluciona tu forma de vender."*

---

### 7.3 Recomendaciones Técnicas para la Grabación de Pantalla con Gemini

1. **Resolución de Pantalla:** Graba en `1920 × 1080 (Full HD)` o `2560 × 1440 (2K)` con escala de pantalla en Windows al `100%` para que las fuentes y reglas milimétricas del diseñador se vean ultra-nítidas.
2. **Movimiento del Puntero:** Mueve el ratón con pausas de 1 segundo sobre cada elemento clave (ej. cuando muestres el ojo de visibilidad o el candado de bloqueo de capas).
3. **Generación de Audio con IA:** 
   - Copia los bloques de texto de la columna `Speech / Locución` en tu generador de voz favorito (Gemini Live Audio, ElevenLabs, OpenAI Voice o CapCut).
   - Voz recomendada: Tono masculino o femenino cálido, entusiasta, con acento neutro latinoamericano y ritmo de 140 a 160 palabras por minuto.
4. **Edición Rápida:** Alinea la narración de audio con los cortes de pantalla marcados en la tabla de tiempos. Agrega zoom sutil (*punch-in*) de 115% en el momento de mostrar el lector de código de barras y el panel de capas.

---

> **Archivo de consulta:** Documento actualizado en [`C:\Users\gela6\2026\omnicanal\CARACTERISTICAS_SISTEMA_PARA_WEB.md`](file:///C:/Users/gela6/2026/omnicanal/CARACTERISTICAS_SISTEMA_PARA_WEB.md).

