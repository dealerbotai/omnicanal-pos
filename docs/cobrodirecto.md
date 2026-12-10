# CobroDirecto — Pago CoDi vía API de pey

Módulo del Hackatón México 2026: cobra en mostrador con un QR CoDi y registra la
venta solo cuando el pago queda confirmado. El cliente paga con su app bancaria
(SPEI/CoDi); el POS no toca efectivo ni terminal.

## Flujo (charge-first)

1. En el POS, al cobrar, el cajero elige **CoDi** como método de pago.
2. El proceso main llama a `POST https://api.pey.mx/codi/qr` con importe (MXN),
   concepto (máx. 40 caracteres) y expiración de **600 s**. El cobro se guarda
   en la tabla `codi_charges` (con `tenant_id`) con estado `CREATED`.
3. El modal muestra el QR (`qrImage` base64 o `qrString`), importe, concepto y
   un contador de 10 minutos.
4. El renderer consulta `pos:codi:getChargeStatus` cada 4 s. El main pregunta a
   pey por las transacciones del QR (`GET /transaction/codi/qr/{id}`) y confirma
   cada pago con `GET /transaction/{id}` bajo la regla completa:
   `status === PAID` + `payableType === API_CODI_QR` + `payableId === codiQrId`
   + `amountBreakdown.base === importe` (±0,01).
5. Al confirmarse, el cajero pulsa **«Registrar venta y liberar ticket»**: la
   venta se crea con el pago CoDi (`sale_payments.method = 'codi'`,
   `sales.payment_method = 'codi'`) y se abre el ticket como con cualquier venta.

## Modo demo y modo real

- **Sin API key de pey → modo demo** (etiquetado en la UI y en Configuración).
  El QR es simulado y el botón «Simular pago recibido» permite demostrar el
  flujo completo sin llave y sin dinero real.
- **Con API key → modo real.** La llave se configura en
  **Configuración → Cobro CoDi · CobroDirecto** (se guarda en `tenants.settings`
  como `peyApiKey`) o con las variables de entorno `PEY_API_KEY` y
  `PEY_BANK_ACCOUNT_ID` (el entorno tiene prioridad). La llave nunca se muestra
  en la UI ni se escribe en el log de auditoría.
- **Probar conexión:** el botón `Probar conexión` de esa tarjeta llama a
  `pos:codi:testConnection`. En modo real genera un QR CoDi con importe `0`
  (la spec permite que el pagador capture el importe; no mueve dinero ni guarda
  el cobro) para validar la llave. Si pey responde `INVALID_STATE`
  ("API key does not have CoDi enabled"), hay que habilitar el producto CoDi
  para esa llave/cuenta en el portal de pey: sin eso el modo real no puede
  mostrar el QR.

## Idempotencia y doble pago

- Un cobro solo puede vincularse a una venta: `confirmSale` reclama el cobro
  con una transacción atómica (`sale_claim`); si ya está vinculado, devuelve la
  misma venta sin crear otra.
- Lo mismo para una orden de lavandería: `confirmLaundryOrder` reclama el
  cobro con `sale_claim` (el cobro ya trae `laundry_order_id` desde su
  creación, así que el reclamo admite esa vinculación) y `applyCodiPayment`
  no hace nada si la orden ya está pagada con CoDi; confirmar dos veces
  devuelve la misma orden sin duplicar el pago.
- Un QR puede pagarse más de una vez antes de expirar (la spec de pey lo
  permite). Cada pago queda registrado en `codi_charge_payments`; el primero es
  el pago principal de la venta y los siguientes quedan como pagos extra
  visibles en el modal, sin duplicar la venta.

## Lavandería (órdenes de servicio LAV-...)

El mismo módulo CoDi liquida órdenes de servicio de lavandería, reutilizando
`CodiApplicationService` y el cliente pey (no hay lógica de pey duplicada):

1. En el detalle de la orden (pestaña Órdenes), si tiene saldo pendiente, el
   botón **«Cobrar con CoDi»** genera el QR por el saldo pendiente de la orden
   (importe MXN, concepto `LAV-AAAA-0001 · CobroDirecto`, expiración 600 s).
   El cobro se guarda en `codi_charges` con `laundry_order_id`.
2. El modal es el mismo `CodiPaymentModal` (con el botón
   «Registrar pago y liberar entrega»): QR, importe, folio, contador de
   10 minutos y polling cada 4 s con la misma regla de confirmación
   (`PAID` + `API_CODI_QR` + `payableId` + importe exacto ±0,01).
3. Al confirmarse, `confirmLaundryOrder` liquida la orden:
   `payment_status='paid'`, `payment_method='codi'`,
   `paid_amount=total_amount` (y las ventas de insumos de la orden quedan
   liquidadas igual, como en el cobro manual de tickets). Idempotente por
   cobro (reclamo atómico) y por orden.
4. **Entrega liberada:** en este sistema no existe un bloqueo de entrega
   separado: la entrega es un paso propio del operador (`status` →
   `'delivered'`, que estampa `delivered_at`). Al quedar el saldo en 0, la
   entrega ya no tiene cobro pendiente y se entrega con el botón normal
   «Entregar y Cobrar» sin cobrar nada más. El pago CoDi NO cambia `status`
   por sí solo: marcar `'delivered'` sin haber entregado la ropa falsificaría
   la entrega.
5. Como máximo un cobro vivo (CREATED/PAID) por orden (índice único parcial
   `uq_codi_charges_tenant_order_live`); si el QR expiró, la orden puede
   generar uno nuevo. Si ya hay un cobro vivo, el botón reanuda ese QR.
6. `'codi'` se añadió a los métodos de pago de lavandería (rentas, ciclos,
   insumos, cobro de tickets y cambio de método) y al resumen de métodos del
   reporteador; en el arqueo cae en el grupo propio `codi`.

## Webhook (fase 2, opcional)

El webhook firmado de pey **no** es necesario para la demo: la confirmación es
por polling. La tabla `codi_webhook_events` ya existe para deduplicar eventos
por `webhook-id` cuando se implemente (requiere URL pública HTTPS + túnel y la
verificación HMAC-SHA256 con el secreto `whsec_...`). Ver
`~/workspace/hackaton-mexico-2026/integracion-pey.md`.

## Tablas nuevas (migración idempotente en `runMigrations`)

- `codi_charges`: un cobro por QR (`tenant_id`, `codi_qr_id`, `qr_string`,
  `qr_image`, `amount`, `concept`, `status`, `expires_at`, `sale_id`,
  `sale_claim`, `transaction_id`, `laundry_order_id` — la orden LAV-... que
  liquida, si aplica).
- `codi_charge_payments`: pagos recibidos por QR (clave única por
  `transaction_id`); el primero es principal, el resto extra.
- `codi_webhook_events`: eventos de webhook recibidos (fase 2).

Además, `sale_payments.method` ahora acepta `'codi'`. En lavandería,
`laundry_rentals.payment_method` y `laundry_supply_sales.payment_method` también
aceptan `'codi'` (migración idempotente `ensureLaundryPaymentMethodsAcceptCodi`
en `runMigrations`, que reconstruye las tablas conservando filas). Sin esa
migración, liquidar una orden con CoDi y ventas de insumos fallaba con
`CHECK constraint failed`.

## Canales IPC (`pos:codi:*`)

- `createCharge` — permiso `pos.sale`.
- `getChargeStatus` — permiso `pos.sale`.
- `simulatePayment` — permiso `pos.sale`; solo en modo demo.
- `confirmSale` — permiso `pos.sale`.
- `confirmLaundryOrder` — permiso `laundry.manage`; liquida la orden LAV-...
  con el pago CoDi confirmado.
- `getConfig` / `saveConfig` — permiso `config.view` (la llave nunca se
  devuelve ni se audita).
- `testConnection` — permiso `config.view`; valida la llave generando un QR
  CoDi de importe `0` (no mueve dinero, no guarda cobro).

## Limitaciones conocidas (v1)

- En el arqueo de caja, los pagos CoDi caen en el grupo `other` (el arqueo
  sigue cuadrando: solo el efectivo cuenta para `expectedCash`). No existe
  columna `codi_total` en `pos_sessions`.
- Sin llave de pey, el modo real no se ha probado contra la API de producción
  (solo existe producción; pey no ofrece sandbox).
