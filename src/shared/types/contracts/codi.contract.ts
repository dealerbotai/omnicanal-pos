/**
 * Contrato segregado de CobroDirecto (Hackatón México 2026): cobro CoDi vía API de pey.
 * El QR se genera ANTES de crear la venta; la venta solo se registra cuando el
 * pago está confirmado. Ver `docs/cobrodirecto.md`.
 */

import type { CreateSaleInput, CreatedSaleResult } from './sales.contract'
import type { LaundryOrder } from './operations.contract'

export type CodiChargeStatus = 'CREATED' | 'PAID' | 'EXPIRED' | 'ERROR'

/** 'demo' = sin API key: QR simulado y pago simulado desde la UI. 'real' = API de pey. */
export type CodiMode = 'demo' | 'real'

export interface CodiChargeDto {
  id: string
  tenantId: string
  saleId: string | null
  /** Orden de servicio de lavandería (LAV-...) que liquida este cobro; null en el POS. */
  laundryOrderId: string | null
  codiQrId: string
  qrString: string
  /** PNG base64 sin prefijo data: (null en modo demo o si pey no la generó). */
  qrImageBase64: string | null
  amount: number
  concept: string
  numRef: string
  status: CodiChargeStatus
  mode: CodiMode
  transactionId: string | null
  datePaid: number | null
  errorMessage: string | null
  /** ISO con zona; el QR expira 600 s después de su creación. */
  expiresAt: string
  createdAt: string
  /** Pagos extra del mismo QR (la spec permite pagar un QR más de una vez). */
  extraPayments: CodiChargePaymentDto[]
}

export interface CodiChargePaymentDto {
  id: string
  transactionId: string
  amount: number
  baseAmount: number | null
  datePaid: number | null
  isPrimary: boolean
}

export interface CreateCodiChargeInput {
  tenantId: string
  /** Importe en MXN (> 0). Con `laundryOrderId` se ignora: es el saldo pendiente de la orden. */
  amount: number
  /** Concepto que ve el pagador (máx. 40 caracteres; se recorta). */
  concept?: string
  /** Orden de servicio de lavandería (LAV-...) que liquidará este cobro. */
  laundryOrderId?: string | null
}

export interface GetCodiChargeStatusInput {
  tenantId: string
  chargeId: string
}

export interface SimulateCodiPaymentInput {
  tenantId: string
  chargeId: string
}

export interface ConfirmCodiSaleInput {
  tenantId: string
  chargeId: string
  /** Igual que CreateSaleInput, sin payments: el pago CoDi lo pone el servidor. */
  sale: Omit<CreateSaleInput, 'payments' | 'paymentMethod' | 'isCredit' | 'cashReceived'>
}

export interface ConfirmLaundryOrderPaymentInput {
  tenantId: string
  chargeId: string
  /** Id de la orden de servicio de lavandería (LAV-...) a liquidar. */
  orderId: string
}

export interface CodiConfigInfo {
  /** 'demo' cuando no hay API key configurada (ni env ni ajustes). */
  mode: CodiMode
  hasApiKey: boolean
  /** 'env' | 'settings' | null: de dónde salió la llave (nunca se devuelve la llave). */
  apiKeySource: 'env' | 'settings' | null
  bankAccountId: string | null
  bankAccountSource: 'env' | 'settings' | null
}

export interface SaveCodiConfigInput {
  tenantId: string
  /** Vacío = borrar la llave guardada en ajustes (no toca la de env). */
  apiKey?: string | null
  bankAccountId?: string | null
}

export interface CodiConnectionTestResult {
  ok: boolean
  mode: CodiMode
  message: string
}

export interface CodiApiContract {
  createCharge: (params: CreateCodiChargeInput) => Promise<CodiChargeDto>
  getChargeStatus: (params: GetCodiChargeStatusInput) => Promise<CodiChargeDto>
  /** Solo en modo demo: simula que el cliente pagó el QR con su app bancaria. */
  simulatePayment: (params: SimulateCodiPaymentInput) => Promise<CodiChargeDto>
  /** Crea la venta con el pago CoDi una sola vez (idempotente por cobro). */
  confirmSale: (params: ConfirmCodiSaleInput) => Promise<CreatedSaleResult>
  /** Liquida una orden de lavandería con el pago CoDi ya confirmado (idempotente por cobro). */
  confirmLaundryOrder: (params: ConfirmLaundryOrderPaymentInput) => Promise<LaundryOrder>
  getConfig: (params?: { tenantId?: string }) => Promise<CodiConfigInfo>
  saveConfig: (params: SaveCodiConfigInput) => Promise<CodiConfigInfo>
  /** Verifica la llave: en modo real intenta generar un QR CoDi (importe 0, sin dinero). */
  testConnection: (params?: { tenantId?: string }) => Promise<CodiConnectionTestResult>
}
