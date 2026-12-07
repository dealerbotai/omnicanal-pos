import type { SaleItemInput, SalePayment, SalePaymentInput } from '../../types/contracts/sales.contract'
import { isValidPaymentMethod } from './payment-methods'

/**
 * Reglas puras de negocio para Ventas, Precios, Remates, Impuestos y Crédito (SRP / DIP).
 * Cero dependencias de SQLite, Electron o React: 100% deterministas y testeables en memoria.
 */

export const round2 = (n: number): number => Math.round(n * 100) / 100

export function clampDiscountPercent(raw?: number | null): number {
  return Math.max(0, Math.min(100, round2(Number(raw ?? 0) || 0)))
}

export function buildCartLineKey(productId: string, variantId?: string | null): string {
  return `${productId}::${variantId || ''}`
}

export function formatVariantLabel(variant: { size?: string | null; color?: string | null }): string {
  return [variant.size && `T${variant.size}`, variant.color].filter(Boolean).join(' ')
}

export function formatProductDisplayName(
  productName: string,
  variant?: { size?: string | null; color?: string | null } | null
): string {
  if (!variant) return productName
  const label = formatVariantLabel(variant)
  return label ? `${productName} · ${label}` : productName
}

export function aggregateSaleItems(
  items: SaleItemInput[]
): Array<{ productId: string; variantId: string | null; qty: number; explicitPriceUnit?: number }> {
  if (!items || items.length === 0) {
    throw new Error('La venta no tiene productos')
  }

  const agg = new Map<
    string,
    { productId: string; variantId: string | null; qty: number; explicitPriceUnit?: number }
  >()

  for (const it of items) {
    if (!it.productId || !(it.qty > 0)) {
      throw new Error('Cantidad inválida en el carrito')
    }
    const key = buildCartLineKey(it.productId, it.variantId)
    const prev = agg.get(key)
    if (prev) {
      prev.qty += it.qty
      if (prev.explicitPriceUnit == null && it.priceUnit != null) {
        prev.explicitPriceUnit = it.priceUnit
      }
    } else {
      agg.set(key, {
        productId: it.productId,
        variantId: it.variantId || null,
        qty: it.qty,
        explicitPriceUnit: it.priceUnit
      })
    }
  }

  return Array.from(agg.values())
}

export function resolveEffectiveUnitPrice(params: {
  explicitPriceUnit?: number | null
  isClearance?: boolean | number | null
  clearancePrice?: number | null
  variantPriceOverride?: number | null
  baseSalePrice?: number | null
  requirePositiveClearance?: boolean
}): number {
  if (params.explicitPriceUnit != null) {
    return Number(params.explicitPriceUnit)
  }
  const isClearance = Boolean(params.isClearance)
  if (isClearance && params.clearancePrice != null) {
    const cp = Number(params.clearancePrice)
    if (!params.requirePositiveClearance || cp > 0) {
      return cp
    }
  }
  if (params.variantPriceOverride != null) {
    return Number(params.variantPriceOverride)
  }
  return Number(params.baseSalePrice || 0)
}

export interface CalculatedLineAmounts {
  grossSubtotal: number
  discountAmount: number
  netSubtotal: number
  taxAmount: number
  lineTotal: number
}

/**
 * Calcula importes de una línea respetando la regla innegociable de negocio:
 * los artículos en REMATE / LIQUIDACIÓN no reciben descuentos adicionales.
 */
export function calculateSaleLineAmounts(params: {
  qty: number
  unitPrice: number
  taxRate?: number | null
  discountPercent?: number | null
  isClearance?: boolean | number | null
}): CalculatedLineAmounts {
  const discountPct = clampDiscountPercent(params.discountPercent)
  const taxRate = Number(params.taxRate || 0)
  const grossSubtotal = round2(params.qty * params.unitPrice)
  const discountAmount = params.isClearance ? 0 : round2((grossSubtotal * discountPct) / 100)
  const netSubtotal = round2(grossSubtotal - discountAmount)
  const taxAmount = round2((netSubtotal * taxRate) / 100)
  const lineTotal = round2(netSubtotal + taxAmount)

  return {
    grossSubtotal,
    discountAmount,
    netSubtotal,
    taxAmount,
    lineTotal
  }
}

export interface CartSummaryTotals {
  grossSubtotal: number
  discountAmount: number
  netSubtotal: number
  taxAmount: number
  total: number
  itemCount: number
  hasClearanceItems: boolean
}

export function calculateCartSummary(
  lines: ReadonlyArray<{
    qty: number
    price: number
    taxRate: number
    isClearance?: boolean | number | null
  }>,
  discountPercent: number
): CartSummaryTotals {
  let grossSubtotal = 0
  let discountAmount = 0
  let taxAmount = 0
  let itemCount = 0
  let hasClearanceItems = false

  for (const line of lines) {
    const calc = calculateSaleLineAmounts({
      qty: line.qty,
      unitPrice: line.price,
      taxRate: line.taxRate,
      discountPercent,
      isClearance: line.isClearance
    })
    grossSubtotal = round2(grossSubtotal + calc.grossSubtotal)
    discountAmount = round2(discountAmount + calc.discountAmount)
    taxAmount = round2(taxAmount + calc.taxAmount)
    itemCount += line.qty
    if (line.isClearance) hasClearanceItems = true
  }

  const netSubtotal = round2(grossSubtotal - discountAmount)
  const total = round2(netSubtotal + taxAmount)

  return {
    grossSubtotal,
    discountAmount,
    netSubtotal,
    taxAmount,
    total,
    itemCount,
    hasClearanceItems
  }
}

export function normalizeCashSalePayments(params: {
  rawPayments?: SalePaymentInput[]
  fallbackMethod?: string
  total: number
}): SalePayment[] {
  const list = (params.rawPayments || [])
    .filter((p) => p && p.method && Number(p.amount) > 0)
    .map((p) => ({
      method: String(p.method),
      amount: round2(Number(p.amount)),
      reference: p.reference ? String(p.reference) : null
    }))

  if (list.length === 0) {
    const method = params.fallbackMethod || 'cash'
    if (!isValidPaymentMethod(method)) {
      throw new Error(`Forma de pago no válida: ${method}`)
    }
    return [{ method, amount: params.total, reference: null }]
  }

  for (const p of list) {
    if (!isValidPaymentMethod(p.method)) {
      throw new Error(`Forma de pago no válida: ${p.method}`)
    }
  }

  const paid = round2(list.reduce((s, p) => s + p.amount, 0))
  if (paid < round2(params.total - 0.01)) {
    throw new Error(`El pago está incompleto: faltan ${round2(params.total - paid)}`)
  }

  return list
}

export interface EvaluatedSalePaymentPlan {
  payments: SalePayment[]
  status: 'paid' | 'open' | 'partial'
  paymentMethod: string
  cashTendered: number
  change: number
  paidAmount: number
  balanceDue: number
  creditDays: number
  dueAt: string | null
}

export function evaluateCashCheckoutPlan(params: {
  rawPayments?: SalePaymentInput[]
  fallbackMethod?: string
  cashReceived?: number
  total: number
}): EvaluatedSalePaymentPlan {
  const payments = normalizeCashSalePayments({
    rawPayments: params.rawPayments,
    fallbackMethod: params.fallbackMethod,
    total: params.total
  })
  const cashApplied = round2(
    payments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0)
  )
  const tendered = Number(params.cashReceived ?? 0)
  const cashTendered = round2(tendered > 0 ? tendered : cashApplied)
  const change = Math.max(0, round2(cashTendered - params.total))
  const paymentMethod = payments.length === 1 ? payments[0].method : 'mixed'

  return {
    payments,
    status: 'paid',
    paymentMethod,
    cashTendered,
    change,
    paidAmount: params.total,
    balanceDue: 0,
    creditDays: 0,
    dueAt: null
  }
}

export function evaluateCreditCheckoutPlan(params: {
  customer: {
    id: string
    name: string
    creditLimit: number
    creditDays: number
  } | null
  currentOpenBalance: number
  rawPayments?: SalePaymentInput[]
  cashReceived?: number
  creditDaysInput?: number
  total: number
  now?: Date
}): EvaluatedSalePaymentPlan {
  if (!params.customer) {
    throw new Error('Debes seleccionar un cliente registrado para otorgar una venta a crédito.')
  }

  const rawPayments = (params.rawPayments || [])
    .filter((p) => p && p.method && Number(p.amount) > 0)
    .map((p) => ({
      method: String(p.method),
      amount: Math.min(params.total, round2(Number(p.amount))),
      reference: p.reference ? String(p.reference) : null
    }))

  for (const p of rawPayments) {
    if (!isValidPaymentMethod(p.method)) {
      throw new Error(`Forma de pago no válida para abono inicial: ${p.method}`)
    }
  }

  const paidAmount = Math.min(params.total, round2(rawPayments.reduce((s, p) => s + p.amount, 0)))
  const balanceDue = round2(Math.max(0, params.total - paidAmount))

  if (balanceDue > 0.009) {
    const limit = Number(params.customer.creditLimit) || 0
    if (limit <= 0) {
      throw new Error(
        `El cliente "${params.customer.name}" no tiene línea de crédito autorizada (límite $0.00). Configura su límite en el módulo Clientes.`
      )
    }
    const currentBalance = Number(params.currentOpenBalance) || 0
    const availableCredit = round2(Math.max(0, limit - currentBalance))
    if (balanceDue > availableCredit + 0.01) {
      throw new Error(
        `Límite de crédito excedido para "${params.customer.name}". Disponible: $${availableCredit.toFixed(2)}, saldo solicitado a crédito: $${balanceDue.toFixed(2)}.`
      )
    }
  }

  const creditDays = Math.max(1, Math.trunc(Number(params.creditDaysInput || params.customer.creditDays || 30)))
  const dueDate = new Date(params.now ? params.now.getTime() : Date.now())
  dueDate.setDate(dueDate.getDate() + creditDays)
  const dueAt = dueDate.toISOString().slice(0, 10)

  const status: 'paid' | 'open' | 'partial' =
    balanceDue <= 0.009 ? 'paid' : paidAmount > 0 ? 'partial' : 'open'
  const paymentMethod =
    balanceDue > 0.009 ? 'credit' : rawPayments.length === 1 ? rawPayments[0].method : 'mixed'

  const cashApplied = round2(
    rawPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0)
  )
  const tendered = Number(params.cashReceived ?? 0)
  const cashTendered = round2(tendered > 0 ? tendered : cashApplied)
  const change =
    cashApplied > 0 && cashTendered > cashApplied ? round2(cashTendered - cashApplied) : 0

  return {
    payments: rawPayments,
    status,
    paymentMethod,
    cashTendered,
    change,
    paidAmount,
    balanceDue,
    creditDays,
    dueAt
  }
}

export function evaluateCreditAbatement(params: {
  saleStatus: string
  totalAmount: number
  currentPaidAmount: number
  currentBalanceDue: number
  method: string
  rawAmount: number
}): {
  method: string
  applyAmount: number
  newPaidAmount: number
  newBalanceDue: number
  newStatus: 'paid' | 'partial'
} {
  const method = String(params.method || 'cash')
  if (!isValidPaymentMethod(method)) {
    throw new Error(`Forma de pago no válida: ${method}`)
  }
  const amount = round2(Number(params.rawAmount) || 0)
  if (amount <= 0) {
    throw new Error('El importe del abono debe ser mayor a $0.00')
  }
  if (params.saleStatus === 'void') {
    throw new Error('No se puede abonar a una venta anulada')
  }
  const currentBalance = round2(Number(params.currentBalanceDue) || 0)
  if (currentBalance <= 0.009) {
    throw new Error('Esta venta ya se encuentra liquidada en su totalidad')
  }

  const applyAmount = Math.min(currentBalance, amount)
  const newPaidAmount = round2((Number(params.currentPaidAmount) || 0) + applyAmount)
  const newBalanceDue = round2(Math.max(0, Number(params.totalAmount) - newPaidAmount))
  const newStatus: 'paid' | 'partial' = newBalanceDue <= 0.009 ? 'paid' : 'partial'

  return {
    method,
    applyAmount,
    newPaidAmount,
    newBalanceDue,
    newStatus
  }
}
