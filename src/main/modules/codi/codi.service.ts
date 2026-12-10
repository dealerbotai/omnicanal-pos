/**
 * Caso de uso CobroDirecto (Hackatón México 2026): cobro CoDi vía API de pey.
 *
 * Flujo (el QR se genera ANTES de crear la venta para no registrar ventas
 * pagadas que nunca se cobraron):
 *   1. `createCharge` → pey `POST /codi/qr` (o simulado en modo demo) y guarda
 *      el cobro en `codi_charges` (CREATED, expira en 600 s).
 *   2. `getChargeStatus` → pey `GET /transaction/codi/qr/{id}`; si hay un pago
 *      PAID lo confirma con `GET /transaction/{id}` (regla: PAID +
 *      payableType API_CODI_QR + payableId == codiQrId + base == importe).
 *      Los pagos extra del mismo QR se registran sin crear otra venta.
 *   3. `confirmSale` → crea la venta con el pago CoDi (método 'codi') una sola
 *      vez: reserva atómica del cobro + `createSale` existente + vínculo.
 *
 * Configuración (la llave NUNCA va en código ni se devuelve por IPC):
 *   - `PEY_API_KEY` (env) o llave guardada en ajustes del tenant.
 *   - `PEY_BANK_ACCOUNT_ID` (env) o cuenta guardada en ajustes.
 *   - Sin llave → modo demo (QR y pago simulados, claramente etiquetados).
 */
import { v4 as uuidv4 } from 'uuid'
import { round2 } from '../../../shared/domain/sales'
import type {
  CodiChargeDto,
  CodiChargePaymentDto,
  CodiConfigInfo,
  CodiConnectionTestResult,
  CodiMode,
  ConfirmCodiSaleInput,
  ConfirmLaundryOrderPaymentInput,
  CreateCodiChargeInput,
  GetCodiChargeStatusInput,
  SaveCodiConfigInput,
  SimulateCodiPaymentInput
} from '../../../shared/types/contracts/codi.contract'
import type { CreatedSaleResult, SaleDetail } from '../../../shared/types/contracts/sales.contract'
import type { LaundryOrderRow } from '../../db/repositories/laundry.repo'
import { laundryRepo } from '../../db/repositories/laundry.repo'
import {
  mockPeyClient,
  PEY_QR_EXPIRATION_SECONDS,
  PeyApiError,
  RealPeyClient,
  type PeyClientPort,
  type PeyQrTransaction
} from '../../services/pey/pey-client'
import * as codiRepo from '../../db/repositories/codi.repo'
import { resolveSalesService } from '../sales/sales.service'

const AMOUNT_TOLERANCE = 0.01
const DEFAULT_CONCEPT = 'Venta POS · CobroDirecto'

export interface CodiResolvedConfig {
  apiKey: string
  apiKeySource: 'env' | 'settings' | null
  bankAccountId: string
  bankAccountSource: 'env' | 'settings' | null
  mode: CodiMode
}

export function resolveCodiConfig(tenantId: string): CodiResolvedConfig {
  const envKey = (process.env.PEY_API_KEY || '').trim()
  const envBank = (process.env.PEY_BANK_ACCOUNT_ID || '').trim()
  const stored = codiRepo.readPeyStoredSettings(tenantId)
  const apiKey = envKey || stored.apiKey
  const bankAccountId = envBank || stored.bankAccountId
  return {
    apiKey,
    apiKeySource: envKey ? 'env' : stored.apiKey ? 'settings' : null,
    bankAccountId,
    bankAccountSource: envBank ? 'env' : stored.bankAccountId ? 'settings' : null,
    mode: apiKey ? 'real' : 'demo'
  }
}

function resolvePeyClient(config: CodiResolvedConfig): PeyClientPort {
  return config.mode === 'real' ? new RealPeyClient(config.apiKey) : mockPeyClient
}

function toChargeDto(
  row: codiRepo.CodiChargeRow,
  payments: codiRepo.CodiChargePaymentRow[]
): CodiChargeDto {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    saleId: row.sale_id,
    laundryOrderId: row.laundry_order_id,
    codiQrId: row.codi_qr_id,
    qrString: row.qr_string,
    qrImageBase64: row.qr_image_base64,
    amount: row.amount,
    concept: row.concept,
    numRef: row.num_ref,
    status: row.status,
    mode: row.mode,
    transactionId: row.transaction_id,
    datePaid: row.date_paid,
    errorMessage: row.error_message,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    extraPayments: payments
      .filter((p) => p.is_primary === 0)
      .map(
        (p): CodiChargePaymentDto => ({
          id: p.id,
          transactionId: p.transaction_id,
          amount: p.amount,
          baseAmount: p.base_amount,
          datePaid: p.date_paid,
          isPrimary: false
        })
      )
  }
}

function loadChargeDto(tenantId: string, chargeId: string): CodiChargeDto {
  const row = codiRepo.getChargeById(tenantId, chargeId)
  if (!row) throw new Error('Cobro CoDi no encontrado')
  return toChargeDto(row, codiRepo.listChargePayments(tenantId, chargeId))
}

function conceptFor(input: CreateCodiChargeInput): string {
  const raw = (input.concept || DEFAULT_CONCEPT).trim() || DEFAULT_CONCEPT
  return raw.slice(0, 40)
}

function numRefFor(): string {
  // Últimos 7 dígitos del timestamp (1–7 dígitos, según la spec).
  return String(Date.now()).slice(-7)
}

/**
 * pey entrega `qrImage` como PNG en base64 (format: byte). Algunos proxies
 * devuelven un data URL completo; se normaliza a base64 puro para que el
 * renderer pueda anteponer `data:image/png;base64,` sin duplicar el prefijo.
 */
function normalizeQrImageBase64(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const comma = trimmed.indexOf(',')
  if (trimmed.startsWith('data:') && comma >= 0) return trimmed.slice(comma + 1)
  return trimmed
}

export class CodiApplicationService {
  /** Crea el QR CoDi (pey o simulado) y guarda el cobro. No crea la venta.
   *  Con `laundryOrderId`, el importe es el saldo pendiente de la orden y, si
   *  ya hay un cobro vivo para esa orden, se reanuda (no se genera otro QR). */
  public async createCharge(input: CreateCodiChargeInput): Promise<CodiChargeDto> {
    const tenantId = input.tenantId

    let laundryOrder: LaundryOrderRow | null = null
    if (input.laundryOrderId) {
      laundryOrder = laundryRepo.getOrderById({ tenantId, id: input.laundryOrderId })
      if (!laundryOrder) throw new Error('Orden de lavandería no encontrada')
      if (laundryOrder.status === 'cancelled') throw new Error('La orden está cancelada')
      const balanceDue = round2(Number(laundryOrder.total_amount || 0) - Number(laundryOrder.paid_amount || 0))
      if (!(balanceDue > 0)) throw new Error('La orden ya está pagada')
      // Reanudar el cobro vivo (evita dos QR activos para la misma orden).
      const existing = codiRepo.getChargeByLaundryOrder(tenantId, input.laundryOrderId)
      if (existing) return toChargeDto(existing, codiRepo.listChargePayments(tenantId, existing.id))
    }

    const amount = laundryOrder
      ? round2(Number(laundryOrder.total_amount || 0) - Number(laundryOrder.paid_amount || 0))
      : round2(Number(input.amount) || 0)
    if (!(amount > 0)) throw new Error('El importe del cobro CoDi debe ser mayor a 0')
    const config = resolveCodiConfig(tenantId)
    const client = resolvePeyClient(config)
    const concept = conceptFor({
      ...input,
      concept: input.concept || (laundryOrder ? `${laundryOrder.order_number} · CobroDirecto` : undefined)
    })
    const numRef = numRefFor()
    const expiresAt = new Date(Date.now() + PEY_QR_EXPIRATION_SECONDS * 1000)

    const qr = await client.createQr({
      amount,
      concept,
      expiration: PEY_QR_EXPIRATION_SECONDS,
      numRef,
      generateImage: true,
      bankAccountId: config.bankAccountId || null,
      metadata: { source: 'cobrodirecto', tenant: tenantId }
    })

    const row = codiRepo.insertCharge({
      tenantId,
      codiQrId: qr.id,
      qrString: qr.qrString,
      qrImageBase64: normalizeQrImageBase64(qr.qrImage),
      amount,
      concept,
      numRef,
      mode: config.mode,
      expiresAtIso: expiresAt.toISOString(),
      laundryOrderId: input.laundryOrderId || null
    })
    return toChargeDto(row, [])
  }

  /**
   * Consulta el estado del cobro. En modo real pregunta a pey por las
   * transacciones del QR y confirma el pago antes de marcarlo PAGADO.
   * Un cobro PAGADO se sigue conciliando hasta que expira, porque la spec
   * permite pagar el mismo QR más de una vez antes de expirar.
   */
  public async getChargeStatus(input: GetCodiChargeStatusInput): Promise<CodiChargeDto> {
    const { tenantId, chargeId } = input
    const row = codiRepo.getChargeById(tenantId, chargeId)
    if (!row) throw new Error('Cobro CoDi no encontrado')
    if (row.status === 'ERROR' || row.status === 'EXPIRED') return loadChargeDto(tenantId, chargeId)

    const expired = new Date(row.expires_at).getTime() <= Date.now()
    if (row.status === 'CREATED' && expired) {
      codiRepo.markChargeExpired(tenantId, chargeId)
      return loadChargeDto(tenantId, chargeId)
    }
    if (expired) return loadChargeDto(tenantId, chargeId)

    const config = resolveCodiConfig(tenantId)
    const client = resolvePeyClient(config)
    const items = await client.listQrTransactions(row.codi_qr_id)
    await this.reconcilePaidTransactions(tenantId, row, client, items)
    return loadChargeDto(tenantId, chargeId)
  }

  /**
   * Revisa las transacciones PAID del QR: confirma la primera con
   * `GET /transaction/{id}` y marca el cobro PAGADO; las demás se registran
   * como pagos extra (doble pago del mismo QR) sin crear otra venta.
   */
  private async reconcilePaidTransactions(
    tenantId: string,
    row: codiRepo.CodiChargeRow,
    client: PeyClientPort,
    items: PeyQrTransaction[]
  ): Promise<void> {
    const paid = items
      .filter((t) => t.status === 'PAID')
      .sort((a, b) => (a.datePaid || a.dateCreated || 0) - (b.datePaid || b.dateCreated || 0))
    if (paid.length === 0) return

    let primaryRecorded = false
    for (const item of paid) {
      const confirmed = await this.confirmTransaction(client, row, item)
      if (!confirmed) continue
      const isPrimary = !primaryRecorded
      codiRepo.insertChargePayment({
        tenantId,
        chargeId: row.id,
        transactionId: item.id,
        amount: item.amount,
        baseAmount: item.amountBreakdown?.base ?? null,
        datePaid: item.datePaid ?? null,
        isPrimary
      })
      if (isPrimary) {
        codiRepo.markChargePaid(tenantId, row.id, item.id, item.datePaid ?? Math.floor(Date.now() / 1000))
        primaryRecorded = true
      }
    }
  }

  /**
   * Regla de confirmación (spec v2026-10-20): status PAID + payableType
   * API_CODI_QR + payableId == codiQrId + base == importe del cobro.
   */
  private async confirmTransaction(
    client: PeyClientPort,
    row: codiRepo.CodiChargeRow,
    item: PeyQrTransaction
  ): Promise<boolean> {
    try {
      const txn = await client.getTransaction(item.id)
      const base = txn.amountBreakdown?.base ?? txn.amount
      return (
        txn.status === 'PAID' &&
        txn.payableType === 'API_CODI_QR' &&
        txn.payableId === row.codi_qr_id &&
        Math.abs(round2(base) - round2(row.amount)) <= AMOUNT_TOLERANCE
      )
    } catch (err) {
      console.warn(`[CobroDirecto] No se pudo confirmar la transacción ${item.id}:`, err)
      return false
    }
  }

  /** Solo modo demo: simula que el cliente pagó el QR con su app bancaria.
   *  Se puede simular más de una vez antes de que expire el QR (doble pago). */
  public async simulatePayment(input: SimulateCodiPaymentInput): Promise<CodiChargeDto> {
    const { tenantId, chargeId } = input
    const config = resolveCodiConfig(tenantId)
    if (config.mode !== 'demo') {
      throw new Error('La simulación de pago solo está disponible en modo demo (sin API key de pey)')
    }
    const row = codiRepo.getChargeById(tenantId, chargeId)
    if (!row) throw new Error('Cobro CoDi no encontrado')
    if (row.status === 'ERROR' || row.status === 'EXPIRED') return loadChargeDto(tenantId, chargeId)
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      codiRepo.markChargeExpired(tenantId, chargeId)
      return loadChargeDto(tenantId, chargeId)
    }
    mockPeyClient.simulatePayment(row.codi_qr_id, row.amount)
    return this.getChargeStatus({ tenantId, chargeId })
  }

  /**
   * Crea la venta con el pago CoDi una sola vez. Idempotente: si el cobro ya
   * tiene venta vinculada, devuelve esa venta sin crear otra.
   */
  public async confirmSale(input: ConfirmCodiSaleInput): Promise<CreatedSaleResult> {
    const { tenantId, chargeId } = input
    const charge = codiRepo.getChargeById(tenantId, chargeId)
    if (!charge) throw new Error('Cobro CoDi no encontrado')
    if (charge.status !== 'PAID') {
      throw new Error('El cobro CoDi aún no está pagado')
    }
    if (charge.sale_id) {
      const existing = await resolveSalesService().getSaleById({ tenantId, id: charge.sale_id })
      if (!existing) throw new Error('La venta vinculada al cobro ya no existe')
      return toCreatedSaleResult(existing)
    }

    const claimToken = uuidv4()
    if (!codiRepo.claimChargeForSale(tenantId, chargeId, claimToken)) {
      const reloaded = codiRepo.getChargeById(tenantId, chargeId)
      if (reloaded?.sale_id) {
        const existing = await resolveSalesService().getSaleById({ tenantId, id: reloaded.sale_id })
        if (existing) return toCreatedSaleResult(existing)
      }
      throw new Error('El cobro ya está siendo registrado por otra operación; reintenta en unos segundos')
    }

    try {
      const sale = await resolveSalesService().createSale({
        ...input.sale,
        tenantId,
        isCredit: false,
        paymentMethod: 'codi',
        cashReceived: 0,
        payments: [
          {
            method: 'codi',
            amount: charge.amount,
            reference: `CoDi ${charge.transaction_id || charge.codi_qr_id}`
          }
        ]
      })
      codiRepo.linkChargeToSale(tenantId, chargeId, sale.id)
      return sale
    } catch (err) {
      codiRepo.releaseChargeClaim(tenantId, chargeId, claimToken)
      throw err
    }
  }

  /**
   * CobroDirecto · Lavandería: liquida una orden de servicio (LAV-...) con un
   * cobro CoDi ya confirmado. Idempotente: si el cobro ya liquidó esta orden,
   * devuelve la orden sin tocarla. La orden queda `payment_status='paid'`,
   * `payment_method='codi'` y `paid_amount=total_amount`; la entrega queda
   * liberada (saldo en 0) y se entrega con el paso normal «Entregar y Cobrar»
   * (que estampa `delivered_at`); aquí NO se cambia `status` para no
   * falsificar la entrega de la ropa.
   */
  public async confirmLaundryOrderPayment(
    input: ConfirmLaundryOrderPaymentInput
  ): Promise<LaundryOrderRow> {
    const { tenantId, chargeId, orderId } = input
    const charge = codiRepo.getChargeById(tenantId, chargeId)
    if (!charge) throw new Error('Cobro CoDi no encontrado')
    if (charge.status !== 'PAID') {
      throw new Error('El cobro CoDi aún no está pagado')
    }
    if (charge.sale_id) {
      throw new Error('El cobro CoDi ya está vinculado a una venta del POS')
    }
    if (charge.laundry_order_id && charge.laundry_order_id !== orderId) {
      throw new Error('El cobro CoDi ya está vinculado a otra orden de lavandería')
    }

    const order = laundryRepo.getOrderById({ tenantId, id: orderId })
    if (!order) throw new Error('Orden de lavandería no encontrada')
    // Idempotencia: la orden ya quedó pagada con CoDi con este cobro.
    // (El cobro trae laundry_order_id desde su creación, así que NO basta
    // con que el cobro esté vinculado: hay que comprobar que la orden está
    // pagada, si no el primer cobro devolvería la orden sin pagarla.)
    if (
      order.payment_status === 'paid' &&
      order.payment_method === 'codi' &&
      charge.laundry_order_id === orderId
    ) {
      return order
    }

    const claimToken = uuidv4()
    if (!codiRepo.claimChargeForLaundryOrder(tenantId, chargeId, orderId, claimToken)) {
      const reloaded = codiRepo.getChargeById(tenantId, chargeId)
      if (reloaded?.laundry_order_id === orderId) {
        const already = laundryRepo.getOrderById({ tenantId, id: orderId })
        if (already?.payment_status === 'paid' && already.payment_method === 'codi') {
          return already
        }
      }
      throw new Error('El cobro ya está siendo registrado por otra operación; reintenta en unos segundos')
    }

    try {
      const paid = laundryRepo.applyCodiPayment({ tenantId, orderId })
      codiRepo.linkChargeToLaundryOrder(tenantId, chargeId, orderId)
      return paid
    } catch (err) {
      codiRepo.releaseChargeClaim(tenantId, chargeId, claimToken)
      throw err
    }
  }

  public async getConfig(tenantId: string): Promise<CodiConfigInfo> {
    const config = resolveCodiConfig(tenantId)
    return {
      mode: config.mode,
      hasApiKey: Boolean(config.apiKey),
      apiKeySource: config.apiKeySource,
      bankAccountId: config.bankAccountId || null,
      bankAccountSource: config.bankAccountSource
    }
  }

  public async saveConfig(input: SaveCodiConfigInput): Promise<CodiConfigInfo> {
    codiRepo.savePeyStoredSettings(input.tenantId, {
      apiKey: input.apiKey,
      bankAccountId: input.bankAccountId
    })
    return this.getConfig(input.tenantId)
  }

  /**
   * Prueba la conexión con pey. En modo real genera un QR CoDi con importe 0
   * (la spec permite que el pagador capture el importe): no mueve dinero y
   * valida que la llave tenga el producto CoDi habilitado. No guarda el cobro
   * en `codi_charges`.
   */
  public async testConnection(tenantId: string): Promise<CodiConnectionTestResult> {
    const config = resolveCodiConfig(tenantId)
    if (config.mode === 'demo') {
      return {
        ok: true,
        mode: 'demo',
        message:
          'Modo demo: no hay API key configurada. El QR y el pago son simulados; guarda la llave de pey para operar en modo real.'
      }
    }
    const client = resolvePeyClient(config)
    try {
      await client.createQr({
        amount: 0,
        concept: 'Prueba de conexión CoDi',
        expiration: 360,
        generateImage: false,
        bankAccountId: config.bankAccountId || null
      })
      return {
        ok: true,
        mode: 'real',
        message: 'Conexión correcta: la llave de pey puede generar QR CoDi.'
      }
    } catch (err) {
      const message =
        err instanceof PeyApiError
          ? `${err.message}${
              err.errorType === 'INVALID_STATE'
                ? ' — habilita el producto CoDi para esta llave/cuenta en el portal de pey.'
                : ''
            }`
          : err instanceof Error
            ? err.message
            : String(err)
      return { ok: false, mode: 'real', message }
    }
  }
}

function toCreatedSaleResult(detail: SaleDetail): CreatedSaleResult {
  return {
    id: detail.id,
    saleNumber: detail.saleNumber,
    soldAt: detail.soldAt,
    status: detail.status as CreatedSaleResult['status'],
    paymentMethod: detail.paymentMethod,
    payments: detail.payments,
    subtotal: detail.subtotal,
    discountPercent: detail.discountPercent,
    discountAmount: detail.discountAmount,
    taxAmount: detail.taxAmount,
    totalAmount: detail.totalAmount,
    cashReceived: detail.cashReceived,
    changeAmount: detail.changeAmount,
    isCredit: Boolean(detail.isCredit),
    creditDays: detail.creditDays,
    dueAt: detail.dueAt,
    paidAmount: detail.paidAmount,
    balanceDue: detail.balanceDue,
    customerId: detail.customerId,
    customerName: detail.customerName,
    customerCode: detail.customerCode,
    customerTier: detail.customerTier,
    items: detail.items.map((i) => ({
      productId: i.productId,
      sku: i.sku,
      name: i.displayName,
      qty: i.qty,
      price: i.priceUnit,
      discountAmount: i.discountAmount,
      isClearance: i.isClearance,
      lineTotal: i.lineTotal
    }))
  }
}

export function resolveCodiService(): CodiApplicationService {
  return new CodiApplicationService()
}
