import type { PaymentMethodCode } from '../../types/contracts/sales.contract'

/**
 * Fuente única de verdad (SRP / OCP) para métodos de pago y etiquetas legibles.
 * Compartida entre proceso principal (validaciones) y renderer (UI / reportes).
 */
export const PAYMENT_METHODS: readonly PaymentMethodCode[] = [
  'cash',
  'card',
  'transfer',
  'deposit',
  'other',
  'codi'
] as const

export const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  deposit: 'Depósito',
  other: 'Otro',
  codi: 'CoDi',
  mixed: 'Pago mixto',
  credit: 'Crédito'
}

export function isValidPaymentMethod(method: string): method is PaymentMethodCode {
  return (PAYMENT_METHODS as readonly string[]).includes(method)
}

export function paymentLabel(method?: string | null): string {
  if (!method) return '—'
  return PAYMENT_LABELS[method] || method
}

export function resolveSalePaymentLabel(sale: {
  isCredit?: boolean | number | null
  paymentMethod?: string | null
}): string {
  if (sale.isCredit) return PAYMENT_LABELS.credit
  return paymentLabel(sale.paymentMethod || 'cash')
}
