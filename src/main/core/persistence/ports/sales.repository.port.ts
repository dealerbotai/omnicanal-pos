import type {
  ListRecentSalesParams,
  ListSalesParams,
  SaleDetail,
  SalePayment,
  SaleSummaryRow,
  SalesSummaryParams,
  SalesSummaryResult
} from '../../../../shared/types/contracts/sales.contract'
import type { TransactionContext } from './data-provider.port'

/**
 * Instantáneas tipadas que lee/escribe el repositorio de Ventas (sin `any` ni SQL expuesto).
 */
export interface SaleCustomerSnapshot {
  id: string
  code: string | null
  name: string
  customerTier: string
  discountPercent: number
  creditLimit: number
  creditDays: number
}

export interface SaleProductSnapshot {
  id: string
  sku: string
  name: string
  salePrice: number
  costPrice: number
  taxRate: number
  trackInventory: boolean
  hasVariants: boolean
  isClearance: boolean
  clearancePrice: number | null
}

export interface SaleVariantSnapshot {
  id: string
  size: string | null
  color: string | null
  sku: string | null
  priceOverride: number | null
}

export interface SaleInventorySnapshot {
  id: string
  quantityAvailable: number
}

export interface PersistSaleLineRecord {
  id: string
  productId: string
  variantId: string | null
  sku: string
  name: string
  lineNumber: number
  qty: number
  priceUnit: number
  costUnit: number
  discountAmount: number
  isClearance: number
  taxRate: number
  taxAmount: number
  lineSubtotal: number
  lineTotal: number
  trackInventory: boolean
  inventoryId: string | null
}

export interface PersistSalePaymentRecord extends SalePayment {
  id: string
}

export interface PersistSaleRecord {
  id: string
  tenantId: string
  warehouseId: string
  posSessionId: string | null
  saleNumber: string
  status: 'paid' | 'open' | 'partial'
  paymentMethod: string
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
  notes: string | null
  lines: PersistSaleLineRecord[]
  payments: PersistSalePaymentRecord[]
}

export interface SaleCreditSnapshot {
  id: string
  saleNumber: string
  status: string
  totalAmount: number
  paidAmount: number
  balanceDue: number
}

export interface PersistCreditPaymentMutation {
  paymentId: string
  tenantId: string
  saleId: string
  method: string
  applyAmount: number
  reference: string | null
  newPaidAmount: number
  newBalanceDue: number
  newStatus: 'paid' | 'partial'
}

export interface SaleVoidSnapshot {
  id: string
  warehouseId: string
  status: string
}

/**
 * Puerto de Repositorio de Ventas (DIP / ISP / LSP).
 * Cualquier motor de persistencia (SQLite, PostgreSQL/Supabase, HTTP API, Memoria)
 * implementa esta interfaz para que `SalesApplicationService` funcione sin cambios.
 */
export interface ISalesRepository {
  findCustomerForSale(
    tenantId: string,
    customerId: string,
    tx?: TransactionContext
  ): Promise<SaleCustomerSnapshot | null>

  getCustomerOpenBalance(
    tenantId: string,
    customerId: string,
    tx?: TransactionContext
  ): Promise<number>

  findProductForSale(
    tenantId: string,
    productId: string,
    tx?: TransactionContext
  ): Promise<SaleProductSnapshot | null>

  findVariantForSale(
    tenantId: string,
    productId: string,
    variantId: string,
    tx?: TransactionContext
  ): Promise<SaleVariantSnapshot | null>

  findInventoryForSale(
    tenantId: string,
    warehouseId: string,
    productId: string,
    variantId: string | null,
    tx?: TransactionContext
  ): Promise<SaleInventorySnapshot | null>

  findOpenSessionId(
    tenantId: string,
    warehouseId: string,
    tx?: TransactionContext
  ): Promise<string | null>

  nextSaleNumber(tenantId: string, tx?: TransactionContext): Promise<string>

  insertSaleAggregate(record: PersistSaleRecord, tx?: TransactionContext): Promise<void>

  findSaleForCreditPayment(
    tenantId: string,
    saleId: string,
    tx?: TransactionContext
  ): Promise<SaleCreditSnapshot | null>

  applyCreditPayment(
    mutation: PersistCreditPaymentMutation,
    tx?: TransactionContext
  ): Promise<void>

  findSaleForVoid(
    tenantId: string,
    saleId: string,
    tx?: TransactionContext
  ): Promise<SaleVoidSnapshot | null>

  voidSaleAndRestoreInventory(
    params: { tenantId: string; saleId: string; warehouseId: string; reason: string | null },
    tx?: TransactionContext
  ): Promise<void>

  getById(params: { tenantId: string; id: string }): Promise<SaleDetail | null>

  listRecent(params: ListRecentSalesParams): Promise<SaleSummaryRow[]>

  list(params: ListSalesParams): Promise<SaleSummaryRow[]>

  summary(params: SalesSummaryParams): Promise<SalesSummaryResult>
}
