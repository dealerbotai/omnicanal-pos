import { v4 as uuidv4 } from 'uuid'
import type {
  ISyncOutboxPort,
  IUnitOfWork,
  SyncOutboxEvent,
  TransactionContext
} from '../../../core/persistence/ports/data-provider.port'
import type {
  ISalesRepository,
  PersistCreditPaymentMutation,
  PersistSaleRecord,
  SaleCreditSnapshot,
  SaleCustomerSnapshot,
  SaleInventorySnapshot,
  SaleProductSnapshot,
  SaleVariantSnapshot,
  SaleVoidSnapshot
} from '../../../core/persistence/ports/sales.repository.port'
import type { DataProviderContainer } from '../../../core/persistence/provider-registry'
import type {
  ListRecentSalesParams,
  ListSalesParams,
  SaleDetail,
  SaleSummaryRow,
  SalesSummaryParams,
  SalesSummaryResult
} from '../../../../shared/types/contracts/sales.contract'
import { formatProductDisplayName, round2 } from '../../../../shared/domain/sales'
import {
  createEmptyManufacturingState,
  createMemoryProductionRepository,
  createMemoryTechnicalSheetsRepository,
  type MemoryManufacturingState
} from './memory-production-and-sheets'

export interface MemoryStoreSeed {
  warehouses?: Array<{ id: string; tenantId: string; code: string; name: string }>
  customers?: Array<SaleCustomerSnapshot & { tenantId: string }>
  products?: Array<SaleProductSnapshot & { tenantId: string }>
  variants?: Array<SaleVariantSnapshot & { tenantId: string; productId: string; isActive?: boolean }>
  inventory?: Array<{
    id: string
    tenantId: string
    warehouseId: string
    productId: string
    variantId: string
    quantityOnHand: number
    quantityAvailable: number
  }>
  openSessions?: Array<{ id: string; tenantId: string; warehouseId: string }>
  manufacturing?: Partial<MemoryManufacturingState>
}

interface StoredSale {
  record: PersistSaleRecord
  soldAt: string
  syncStatus: string
  voidedAt: string | null
  voidReason: string | null
}

/**
 * Proveedor de datos alternativo en memoria (`kind: 'memory'`) que implementa exactamente
 * los mismos puertos (`IUnitOfWork`, `ISyncOutboxPort`, `ISalesRepository`) que SQLite.
 * Demuestra empíricamente LSP + DIP: permite cambiar de motor de datos o ejecutar pruebas
 * de negocio ultrarrápidas con soporte real de rollback transaccional sin tocar SQLite.
 */
export function createMemoryDataProvider(seed: MemoryStoreSeed = {}): DataProviderContainer & {
  readonly outboxEvents: SyncOutboxEvent[]
  getInventoryAvailable: (tenantId: string, warehouseId: string, productId: string, variantId?: string | null) => number
} {
  let warehouses = structuredClone(seed.warehouses ?? [])
  let customers = structuredClone(seed.customers ?? [])
  let products = structuredClone(seed.products ?? [])
  let variants = structuredClone(seed.variants ?? [])
  let inventory = structuredClone(seed.inventory ?? [])
  let openSessions = structuredClone(seed.openSessions ?? [])
  let manufacturing = createEmptyManufacturingState(seed.manufacturing)
  let sales: StoredSale[] = []
  let outboxEvents: SyncOutboxEvent[] = []
  let txCounter = 0

  const unitOfWork: IUnitOfWork = {
    provider: 'memory',
    async runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
      const snapshot = structuredClone({
        warehouses,
        customers,
        products,
        variants,
        inventory,
        openSessions,
        manufacturing,
        sales,
        outboxEvents
      })
      const tx: TransactionContext = { provider: 'memory', txId: `mem_tx_${++txCounter}` }
      try {
        return await work(tx)
      } catch (err) {
        warehouses = snapshot.warehouses
        customers = snapshot.customers
        products = snapshot.products
        variants = snapshot.variants
        inventory = snapshot.inventory
        openSessions = snapshot.openSessions
        manufacturing = snapshot.manufacturing
        sales = snapshot.sales
        outboxEvents = snapshot.outboxEvents
        throw err
      }
    }
  }

  const syncOutbox: ISyncOutboxPort = {
    async enqueue(event: SyncOutboxEvent): Promise<void> {
      outboxEvents.push(structuredClone(event))
    }
  }

  const salesRepo: ISalesRepository = {
    async findCustomerForSale(tenantId, customerId) {
      const c = customers.find((x) => x.tenantId === tenantId && x.id === customerId)
      if (!c) return null
      const { tenantId: _t, ...rest } = c
      return structuredClone(rest)
    },

    async getCustomerOpenBalance(tenantId, customerId) {
      return round2(
        sales
          .filter(
            (s) =>
              s.record.tenantId === tenantId &&
              s.record.customerId === customerId &&
              (s.record.status === 'open' || s.record.status === 'partial')
          )
          .reduce((acc, s) => acc + s.record.balanceDue, 0)
      )
    },

    async findProductForSale(tenantId, productId) {
      const p = products.find((x) => x.tenantId === tenantId && x.id === productId)
      if (!p) return null
      const { tenantId: _t, ...rest } = p
      return structuredClone(rest)
    },

    async findVariantForSale(tenantId, productId, variantId) {
      const v = variants.find(
        (x) =>
          x.tenantId === tenantId &&
          x.productId === productId &&
          x.id === variantId &&
          x.isActive !== false
      )
      if (!v) return null
      return {
        id: v.id,
        size: v.size,
        color: v.color,
        sku: v.sku,
        priceOverride: v.priceOverride
      }
    },

    async findInventoryForSale(
      tenantId,
      warehouseId,
      productId,
      variantId
    ): Promise<SaleInventorySnapshot | null> {
      const inv = inventory.find(
        (x) =>
          x.tenantId === tenantId &&
          x.warehouseId === warehouseId &&
          x.productId === productId &&
          x.variantId === (variantId || '')
      )
      return inv ? { id: inv.id, quantityAvailable: inv.quantityAvailable } : null
    },

    async findOpenSessionId(tenantId, warehouseId) {
      const sess = openSessions.find(
        (x) => x.tenantId === tenantId && x.warehouseId === warehouseId
      )
      return sess?.id ?? null
    },

    async nextSaleNumber(tenantId) {
      const tenantSales = sales.filter((s) => s.record.tenantId === tenantId)
      let n = tenantSales.length + 1
      let num = 'V' + String(n).padStart(6, '0')
      while (tenantSales.some((s) => s.record.saleNumber === num)) {
        n++
        num = 'V' + String(n).padStart(6, '0')
      }
      return num
    },

    async insertSaleAggregate(record: PersistSaleRecord) {
      for (const line of record.lines) {
        if (line.trackInventory && line.inventoryId) {
          const inv = inventory.find((x) => x.id === line.inventoryId)
          if (inv) {
            inv.quantityOnHand -= line.qty
            inv.quantityAvailable -= line.qty
          }
        }
      }
      sales.unshift({
        record: structuredClone(record),
        soldAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        syncStatus: 'pending',
        voidedAt: null,
        voidReason: null
      })
    },

    async findSaleForCreditPayment(tenantId, saleId): Promise<SaleCreditSnapshot | null> {
      const found = sales.find((s) => s.record.tenantId === tenantId && s.record.id === saleId)
      if (!found) return null
      return {
        id: found.record.id,
        saleNumber: found.record.saleNumber,
        status: found.voidedAt ? 'void' : found.record.status,
        totalAmount: found.record.totalAmount,
        paidAmount: found.record.paidAmount,
        balanceDue: found.record.balanceDue
      }
    },

    async applyCreditPayment(mutation: PersistCreditPaymentMutation) {
      const found = sales.find(
        (s) => s.record.tenantId === mutation.tenantId && s.record.id === mutation.saleId
      )
      if (!found) return
      found.record.payments.push({
        id: mutation.paymentId || uuidv4(),
        method: mutation.method,
        amount: mutation.applyAmount,
        reference: mutation.reference,
        createdAt: new Date().toISOString()
      })
      found.record.paidAmount = mutation.newPaidAmount
      found.record.balanceDue = mutation.newBalanceDue
      found.record.status = mutation.newStatus
    },

    async findSaleForVoid(tenantId, saleId): Promise<SaleVoidSnapshot | null> {
      const found = sales.find((s) => s.record.tenantId === tenantId && s.record.id === saleId)
      if (!found) return null
      return {
        id: found.record.id,
        warehouseId: found.record.warehouseId,
        status: found.voidedAt ? 'void' : found.record.status
      }
    },

    async voidSaleAndRestoreInventory(params) {
      const found = sales.find(
        (s) => s.record.tenantId === params.tenantId && s.record.id === params.saleId
      )
      if (!found) return
      found.voidedAt = new Date().toISOString()
      found.voidReason = params.reason
      found.record.balanceDue = 0

      for (const line of found.record.lines) {
        const inv = inventory.find(
          (x) =>
            x.tenantId === params.tenantId &&
            x.warehouseId === params.warehouseId &&
            x.productId === line.productId &&
            x.variantId === (line.variantId || '')
        )
        if (inv) {
          inv.quantityOnHand += line.qty
          inv.quantityAvailable += line.qty
        }
      }
    },

    async getById(params): Promise<SaleDetail | null> {
      const found = sales.find(
        (s) => s.record.tenantId === params.tenantId && s.record.id === params.id
      )
      if (!found) return null
      const cust = customers.find(
        (c) => c.tenantId === params.tenantId && c.id === found.record.customerId
      )
      const status = found.voidedAt ? 'void' : found.record.status
      return {
        id: found.record.id,
        saleNumber: found.record.saleNumber,
        status,
        paymentMethod: found.record.paymentMethod,
        subtotal: found.record.subtotal,
        discountPercent: found.record.discountPercent,
        discountAmount: found.record.discountAmount,
        taxAmount: found.record.taxAmount,
        totalAmount: found.record.totalAmount,
        cashReceived: found.record.cashReceived,
        changeAmount: found.record.changeAmount,
        isCredit: found.record.isCredit ? 1 : 0,
        creditDays: found.record.creditDays,
        dueAt: found.record.dueAt,
        paidAmount: found.record.isCredit ? found.record.paidAmount : found.record.totalAmount,
        balanceDue: found.record.isCredit ? found.record.balanceDue : 0,
        customerId: found.record.customerId,
        customerName: cust?.name ?? null,
        customerCode: cust?.code ?? null,
        customerTier: cust?.customerTier ?? 'general',
        syncStatus: found.syncStatus,
        soldAt: found.soldAt,
        voidedAt: found.voidedAt,
        voidReason: found.voidReason,
        items: found.record.lines.map((l) => {
          const prod = products.find((p) => p.id === l.productId)
          const vari = variants.find((v) => v.id === l.variantId)
          const baseName = prod?.name ?? l.name
          return {
            productId: l.productId,
            variantId: l.variantId,
            sku: l.sku,
            name: baseName,
            displayName: formatProductDisplayName(baseName, vari),
            qty: l.qty,
            priceUnit: l.priceUnit,
            discountAmount: l.discountAmount,
            isClearance: l.isClearance,
            lineTotal: l.lineTotal
          }
        }),
        payments: found.record.payments.map((p) => ({
          method: p.method,
          amount: p.amount,
          reference: p.reference,
          createdAt: p.createdAt
        }))
      }
    },

    async listRecent(params: ListRecentSalesParams): Promise<SaleSummaryRow[]> {
      const limit = Math.min(Math.max(params.limit ?? 10, 1), 100)
      return sales
        .filter(
          (s) =>
            s.record.tenantId === params.tenantId &&
            (!params.warehouseId || s.record.warehouseId === params.warehouseId)
        )
        .slice(0, limit)
        .map((s) => toSummaryRow(s, customers, warehouses))
    },

    async list(params: ListSalesParams): Promise<SaleSummaryRow[]> {
      const limit = Math.min(Math.max(params.limit ?? 50, 1), 200)
      const offset = Math.max(params.offset ?? 0, 0)
      return sales
        .filter((s) => {
          if (s.record.tenantId !== params.tenantId) return false
          if (params.warehouseId && s.record.warehouseId !== params.warehouseId) return false
          if (params.customerId && s.record.customerId !== params.customerId) return false
          const status = s.voidedAt ? 'void' : s.record.status
          if (params.status === 'credit' && status !== 'open' && status !== 'partial') return false
          if (params.status && params.status !== 'credit' && status !== params.status) return false
          return true
        })
        .slice(offset, offset + limit)
        .map((s) => toSummaryRow(s, customers, warehouses))
    },

    async summary(params: SalesSummaryParams): Promise<SalesSummaryResult> {
      const filtered = sales.filter(
        (s) =>
          s.record.tenantId === params.tenantId &&
          (!params.warehouseId || s.record.warehouseId === params.warehouseId)
      )
      let paid = 0
      let creditTickets = 0
      let creditPending = 0
      let voided = 0
      let subtotal = 0
      let discountTotal = 0
      let tax = 0
      let total = 0

      for (const s of filtered) {
        const status = s.voidedAt ? 'void' : s.record.status
        if (status === 'void') {
          voided++
          continue
        }
        subtotal = round2(subtotal + s.record.subtotal)
        discountTotal = round2(discountTotal + s.record.discountAmount)
        tax = round2(tax + s.record.taxAmount)
        total = round2(total + s.record.totalAmount)
        if (status === 'paid') paid++
        if (status === 'open' || status === 'partial') {
          creditTickets++
          creditPending = round2(creditPending + s.record.balanceDue)
        }
      }
      const active = paid + creditTickets
      return {
        tickets: filtered.length,
        paid,
        creditTickets,
        creditPending,
        discountTotal,
        voided,
        subtotal,
        tax,
        total,
        ticketAvg: active > 0 ? round2(total / active) : 0,
        byPayment: [],
        byDay: []
      }
    }
  }

  const technicalSheetsRepo = createMemoryTechnicalSheetsRepository(() => manufacturing)
  const productionRepo = createMemoryProductionRepository(() => manufacturing)

  return {
    kind: 'memory',
    unitOfWork,
    syncOutbox,
    sales: salesRepo,
    technicalSheets: technicalSheetsRepo,
    production: productionRepo,
    get outboxEvents() {
      return outboxEvents
    },
    getInventoryAvailable(tenantId, warehouseId, productId, variantId) {
      const inv = inventory.find(
        (x) =>
          x.tenantId === tenantId &&
          x.warehouseId === warehouseId &&
          x.productId === productId &&
          x.variantId === (variantId || '')
      )
      return inv?.quantityAvailable ?? 0
    }
  }
}

function toSummaryRow(
  s: StoredSale,
  customers: Array<SaleCustomerSnapshot & { tenantId: string }>,
  warehouses: Array<{ id: string; tenantId: string; code: string; name: string }>
): SaleSummaryRow {
  const cust = customers.find(
    (c) => c.tenantId === s.record.tenantId && c.id === s.record.customerId
  )
  const wh = warehouses.find(
    (w) => w.tenantId === s.record.tenantId && w.id === s.record.warehouseId
  )
  const status = s.voidedAt ? 'void' : s.record.status
  return {
    id: s.record.id,
    saleNumber: s.record.saleNumber,
    status,
    paymentMethod: s.record.paymentMethod,
    subtotal: s.record.subtotal,
    discountPercent: s.record.discountPercent,
    discountAmount: s.record.discountAmount,
    taxAmount: s.record.taxAmount,
    totalAmount: s.record.totalAmount,
    cashReceived: s.record.cashReceived,
    changeAmount: s.record.changeAmount,
    isCredit: s.record.isCredit ? 1 : 0,
    creditDays: s.record.creditDays,
    dueAt: s.record.dueAt,
    paidAmount: s.record.isCredit ? s.record.paidAmount : s.record.totalAmount,
    balanceDue: s.record.isCredit ? s.record.balanceDue : 0,
    customerId: s.record.customerId,
    customerName: cust?.name ?? null,
    customerCode: cust?.code ?? null,
    customerTier: cust?.customerTier ?? 'general',
    syncStatus: s.syncStatus,
    soldAt: s.soldAt,
    voidedAt: s.voidedAt,
    voidReason: s.voidReason,
    warehouseId: s.record.warehouseId,
    warehouseCode: wh?.code,
    warehouseName: wh?.name
  }
}
