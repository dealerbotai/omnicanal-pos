/**
 * Contrato segregado del dominio de Ventas y Cobranza POS (ISP).
 * Permite que los consumidores dependan únicamente de las operaciones y tipos
 * de Ventas sin acoplarse al resto de módulos del ERP.
 */

export type PaymentMethodCode = 'cash' | 'card' | 'transfer' | 'deposit' | 'other' | 'codi'
export type SalePaymentMethodSummary = PaymentMethodCode | 'mixed' | 'credit'
export type SaleStatus = 'paid' | 'open' | 'partial' | 'void'

export interface SaleItemInput {
  productId: string
  qty: number
  priceUnit?: number
  variantId?: string | null
}

export interface SalePaymentInput {
  method: string
  amount: number
  reference?: string | null
}

export interface SalePayment {
  method: string
  amount: number
  reference: string | null
  createdAt?: string
}

export interface CreateSaleInput {
  tenantId: string
  warehouseId: string
  customerId?: string | null
  discountPercent?: number
  isCredit?: boolean
  creditDays?: number
  paymentMethod?: string
  payments?: SalePaymentInput[]
  cashReceived?: number
  notes?: string | null
  items: SaleItemInput[]
}

export interface CreatedSaleItemSummary {
  productId: string
  sku: string
  name: string
  qty: number
  price: number
  discountAmount: number
  isClearance: number
  lineTotal: number
}

export interface CreatedSaleResult {
  id: string
  saleNumber: string
  soldAt?: string | null
  status: Exclude<SaleStatus, 'void'>
  paymentMethod: string
  payments: SalePayment[]
  subtotal: number
  discountPercent: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  cashReceived: number
  changeAmount: number
  isCredit: boolean
  creditDays: number
  dueAt: string | null
  paidAmount: number
  balanceDue: number
  customerId: string | null
  customerName: string | null
  customerCode: string | null
  customerTier: string
  items: CreatedSaleItemSummary[]
}

export interface SaleDetailItem {
  productId: string
  variantId: string | null
  sku: string
  name: string
  displayName: string
  qty: number
  priceUnit: number
  discountAmount: number
  isClearance: number
  lineTotal: number
}

export interface SaleSummaryRow {
  id: string
  saleNumber: string
  status: SaleStatus | string
  paymentMethod: string
  subtotal: number
  discountPercent: number
  discountAmount: number
  taxAmount?: number
  totalAmount: number
  cashReceived?: number
  changeAmount?: number
  isCredit: number
  creditDays: number
  dueAt: string | null
  paidAmount: number
  balanceDue: number
  customerId: string | null
  customerName: string | null
  customerCode: string | null
  customerTier: string
  syncStatus: string
  soldAt: string
  voidedAt?: string | null
  voidReason?: string | null
  warehouseId?: string
  warehouseCode?: string
  warehouseName?: string
}

export interface SaleDetail extends SaleSummaryRow {
  taxAmount: number
  cashReceived: number
  changeAmount: number
  voidedAt: string | null
  voidReason: string | null
  items: SaleDetailItem[]
  payments: SalePayment[]
}

export interface ListRecentSalesParams {
  tenantId: string
  warehouseId?: string
  limit?: number
}

export interface ListSalesParams {
  tenantId: string
  warehouseId?: string
  customerId?: string
  from?: string
  to?: string
  status?: string
  q?: string
  limit?: number
  offset?: number
}

export interface VoidSaleParams {
  tenantId: string
  id: string
  reason?: string
}

export interface VoidSaleResult {
  ok: boolean
  id: string
}

export interface SalesSummaryParams {
  tenantId: string
  warehouseId?: string
  from?: string
  to?: string
}

export interface SalesByPaymentItem {
  method: string
  tickets: number
  total: number
}

export interface SalesByDayItem {
  day: string
  tickets: number
  total: number
}

export interface SalesSummaryResult {
  tickets: number
  paid: number
  creditTickets: number
  creditPending: number
  discountTotal: number
  voided: number
  subtotal: number
  tax: number
  total: number
  ticketAvg: number
  byPayment: SalesByPaymentItem[]
  byDay: SalesByDayItem[]
}

export interface RegisterCreditPaymentParams {
  tenantId: string
  saleId: string
  method: string
  amount: number
  reference?: string | null
}

export interface SalesApiContract {
  create: (payload: CreateSaleInput) => Promise<CreatedSaleResult>
  getById: (params: { tenantId: string; id: string }) => Promise<SaleDetail | null>
  listRecent: (params: ListRecentSalesParams) => Promise<SaleSummaryRow[]>
  void: (params: VoidSaleParams) => Promise<VoidSaleResult>
  list: (params: ListSalesParams) => Promise<SaleSummaryRow[]>
  summary: (params: SalesSummaryParams) => Promise<SalesSummaryResult>
  payCredit: (params: RegisterCreditPaymentParams) => Promise<SaleDetail | null>
}
