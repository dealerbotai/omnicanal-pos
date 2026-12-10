import type Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import type { TransactionContext } from '../../../core/persistence/ports/data-provider.port'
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
import type {
  ListRecentSalesParams,
  ListSalesParams,
  SaleDetail,
  SaleDetailItem,
  SalePayment,
  SaleSummaryRow,
  SalesByDayItem,
  SalesByPaymentItem,
  SalesSummaryParams,
  SalesSummaryResult
} from '../../../../shared/types/contracts/sales.contract'
import { isSqliteTx } from './sqlite-unit-of-work'

interface RawProductRow {
  id: string
  sku: string
  name: string
  sale_price: number | null
  cost_price: number | null
  tax_rate: number | null
  track_inventory: number | null
  has_variants: number | null
  isClearance: number
  clearancePrice: number | null
}

interface RawSummaryTotalsRow {
  tickets: number
  total: number
  subtotal: number
  discountTotal: number
  tax: number
  creditPending: number
  creditTickets: number
  voided: number
  paid: number
}

/**
 * Adaptador concreto de `ISalesRepository` para SQLite (`better-sqlite3`).
 * Responsabilidad única (SRP): acceso SQL tipado con aislamiento multitenant (`tenant_id`).
 * Cero lógica de negocio, descuentos o validaciones de crédito.
 */
export class SqliteSalesRepository implements ISalesRepository {
  constructor(private readonly resolveDb: () => Database.Database) {}

  private db(tx?: TransactionContext): Database.Database {
    return isSqliteTx(tx) ? tx.db : this.resolveDb()
  }

  public async findCustomerForSale(
    tenantId: string,
    customerId: string,
    tx?: TransactionContext
  ): Promise<SaleCustomerSnapshot | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id, code, name,
                IFNULL(customer_tier, 'general') as customerTier,
                IFNULL(discount_percent, 0) as discountPercent,
                IFNULL(credit_limit, 0) as creditLimit,
                IFNULL(credit_days, 0) as creditDays
         FROM customers
         WHERE tenant_id=? AND id=?`
      )
      .get(tenantId, customerId) as SaleCustomerSnapshot | undefined
    return row ?? null
  }

  public async getCustomerOpenBalance(
    tenantId: string,
    customerId: string,
    tx?: TransactionContext
  ): Promise<number> {
    const row = this.db(tx)
      .prepare(
        `SELECT COALESCE(ROUND(SUM(balance_due), 2), 0) as currentBalance
         FROM sales
         WHERE tenant_id=? AND customer_id=? AND status IN ('open', 'partial')`
      )
      .get(tenantId, customerId) as { currentBalance: number } | undefined
    return Number(row?.currentBalance) || 0
  }

  public async findProductForSale(
    tenantId: string,
    productId: string,
    tx?: TransactionContext
  ): Promise<SaleProductSnapshot | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id, sku, name, sale_price, cost_price, tax_rate, track_inventory, has_variants,
                IFNULL(is_clearance, 0) as isClearance, clearance_price as clearancePrice
         FROM products
         WHERE tenant_id=? AND id=?`
      )
      .get(tenantId, productId) as RawProductRow | undefined

    if (!row) return null
    return {
      id: row.id,
      sku: row.sku,
      name: row.name,
      salePrice: Number(row.sale_price ?? 0),
      costPrice: Number(row.cost_price ?? 0),
      taxRate: Number(row.tax_rate ?? 0),
      trackInventory: Boolean(row.track_inventory),
      hasVariants: Boolean(row.has_variants),
      isClearance: Boolean(row.isClearance),
      clearancePrice: row.clearancePrice != null ? Number(row.clearancePrice) : null
    }
  }

  public async findVariantForSale(
    tenantId: string,
    productId: string,
    variantId: string,
    tx?: TransactionContext
  ): Promise<SaleVariantSnapshot | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id, size, color, sku, price_override as priceOverride
         FROM product_variants
         WHERE tenant_id=? AND id=? AND product_id=? AND is_active=1`
      )
      .get(tenantId, variantId, productId) as SaleVariantSnapshot | undefined
    return row ?? null
  }

  public async findInventoryForSale(
    tenantId: string,
    warehouseId: string,
    productId: string,
    variantId: string | null,
    tx?: TransactionContext
  ): Promise<SaleInventorySnapshot | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id, IFNULL(quantity_available, 0) as quantityAvailable
         FROM inventory
         WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?`
      )
      .get(tenantId, warehouseId, productId, variantId || '') as SaleInventorySnapshot | undefined
    return row ?? null
  }

  public async findOpenSessionId(
    tenantId: string,
    warehouseId: string,
    tx?: TransactionContext
  ): Promise<string | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id FROM pos_sessions
         WHERE tenant_id=? AND warehouse_id=? AND status='open'
         ORDER BY opened_at DESC LIMIT 1`
      )
      .get(tenantId, warehouseId) as { id: string } | undefined
    return row?.id ?? null
  }

  public async nextSaleNumber(tenantId: string, tx?: TransactionContext): Promise<string> {
    const db = this.db(tx)
    const countRow = db
      .prepare('SELECT COUNT(*) as c FROM sales WHERE tenant_id=?')
      .get(tenantId) as { c: number } | undefined
    let n = (countRow?.c || 0) + 1
    let num = `V${String(n).padStart(6, '0')}-${uuidv4().slice(0, 4).toUpperCase()}`
    const existsStmt = db.prepare('SELECT 1 FROM sales WHERE tenant_id=? AND sale_number=?')
    while (existsStmt.get(tenantId, num)) {
      n++
      num = `V${String(n).padStart(6, '0')}-${uuidv4().slice(0, 4).toUpperCase()}`
    }
    return num
  }

  public async insertSaleAggregate(
    record: PersistSaleRecord,
    tx?: TransactionContext
  ): Promise<void> {
    const db = this.db(tx)

    db.prepare(
      `INSERT INTO sales (
         id, tenant_id, warehouse_id, pos_session_id, sale_number, status, payment_method,
         subtotal, discount_percent, discount_amount, tax_amount, total_amount,
         cash_received, change_amount, is_credit, credit_days, due_at, paid_amount, balance_due,
         customer_id, notes, created_at, updated_at
       )
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run(
      record.id,
      record.tenantId,
      record.warehouseId,
      record.posSessionId,
      record.saleNumber,
      record.status,
      record.paymentMethod,
      record.subtotal,
      record.discountPercent,
      record.discountAmount,
      record.taxAmount,
      record.totalAmount,
      record.cashReceived,
      record.changeAmount,
      record.isCredit ? 1 : 0,
      record.creditDays,
      record.dueAt,
      record.paidAmount,
      record.balanceDue,
      record.customerId,
      record.notes
    )

    const insertItem = db.prepare(
      `INSERT INTO sale_items (
         id, tenant_id, sale_id, product_id, variant_id, line_number, quantity,
         price_unit, cost_unit, discount_amount, is_clearance, tax_rate, tax_amount, line_subtotal, line_total,
         created_at, updated_at
       )
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )
    const decInv = db.prepare(
      `UPDATE inventory
       SET quantity_on_hand = quantity_on_hand - ?,
           quantity_available = quantity_available - ?,
           updated_at = datetime('now','utc'),
           version = version + 1
       WHERE id = ? AND tenant_id = ?`
    )

    for (const line of record.lines) {
      insertItem.run(
        line.id,
        record.tenantId,
        record.id,
        line.productId,
        line.variantId,
        line.lineNumber,
        line.qty,
        line.priceUnit,
        line.costUnit,
        line.discountAmount,
        line.isClearance,
        line.taxRate,
        line.taxAmount,
        line.lineSubtotal,
        line.lineTotal
      )
      if (line.trackInventory && line.inventoryId) {
        decInv.run(line.qty, line.qty, line.inventoryId, record.tenantId)
      }
    }

    const insertPayment = db.prepare(
      `INSERT INTO sale_payments (id, tenant_id, sale_id, method, amount, reference, created_at)
       VALUES (?,?,?,?,?,?,datetime('now','utc'))`
    )
    for (const payment of record.payments) {
      insertPayment.run(
        payment.id,
        record.tenantId,
        record.id,
        payment.method,
        payment.amount,
        payment.reference
      )
    }
  }

  public async findSaleForCreditPayment(
    tenantId: string,
    saleId: string,
    tx?: TransactionContext
  ): Promise<SaleCreditSnapshot | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT id, sale_number as saleNumber, status, total_amount as totalAmount,
                IFNULL(paid_amount, 0) as paidAmount, IFNULL(balance_due, 0) as balanceDue
         FROM sales
         WHERE tenant_id=? AND id=?`
      )
      .get(tenantId, saleId) as SaleCreditSnapshot | undefined
    return row ?? null
  }

  public async applyCreditPayment(
    mutation: PersistCreditPaymentMutation,
    tx?: TransactionContext
  ): Promise<void> {
    const db = this.db(tx)
    db.prepare(
      `INSERT INTO sale_payments (id, tenant_id, sale_id, method, amount, reference, created_at)
       VALUES (?,?,?,?,?,?,datetime('now','utc'))`
    ).run(
      mutation.paymentId,
      mutation.tenantId,
      mutation.saleId,
      mutation.method,
      mutation.applyAmount,
      mutation.reference
    )

    db.prepare(
      `UPDATE sales
       SET paid_amount = ?,
           balance_due = ?,
           status = ?,
           updated_at = datetime('now','utc'),
           version = version + 1
       WHERE id = ? AND tenant_id = ?`
    ).run(
      mutation.newPaidAmount,
      mutation.newBalanceDue,
      mutation.newStatus,
      mutation.saleId,
      mutation.tenantId
    )
  }

  public async findSaleForVoid(
    tenantId: string,
    saleId: string,
    tx?: TransactionContext
  ): Promise<SaleVoidSnapshot | null> {
    const row = this.db(tx)
      .prepare(
        'SELECT id, warehouse_id as warehouseId, status FROM sales WHERE tenant_id=? AND id=?'
      )
      .get(tenantId, saleId) as SaleVoidSnapshot | undefined
    return row ?? null
  }

  public async voidSaleAndRestoreInventory(
    params: { tenantId: string; saleId: string; warehouseId: string; reason: string | null },
    tx?: TransactionContext
  ): Promise<void> {
    const db = this.db(tx)
    db.prepare(
      `UPDATE sales
       SET status = 'void',
           balance_due = 0,
           voided_at = datetime('now','utc'),
           void_reason = ?,
           updated_at = datetime('now','utc'),
           version = version + 1
       WHERE id = ? AND tenant_id = ?`
    ).run(params.reason, params.saleId, params.tenantId)

    const items = db
      .prepare(
        "SELECT product_id as productId, IFNULL(variant_id,'') as variantId, quantity FROM sale_items WHERE sale_id=? AND tenant_id=?"
      )
      .all(params.saleId, params.tenantId) as Array<{ productId: string; variantId: string; quantity: number }>

    const incInv = db.prepare(
      `UPDATE inventory
       SET quantity_on_hand = quantity_on_hand + ?,
           quantity_available = quantity_available + ?,
           updated_at = datetime('now','utc'),
           version = version + 1
       WHERE tenant_id = ? AND warehouse_id = ? AND product_id = ? AND variant_id = ?`
    )

    for (const it of items) {
      incInv.run(
        it.quantity,
        it.quantity,
        params.tenantId,
        params.warehouseId,
        it.productId,
        it.variantId
      )
    }
  }

  public async getById(params: { tenantId: string; id: string }): Promise<SaleDetail | null> {
    const db = this.db()
    const sale = db
      .prepare(
        `SELECT s.id,
                s.sale_number as saleNumber,
                s.status,
                s.payment_method as paymentMethod,
                s.subtotal,
                IFNULL(s.discount_percent, 0) as discountPercent,
                IFNULL(s.discount_amount, 0) as discountAmount,
                s.tax_amount as taxAmount,
                s.total_amount as totalAmount,
                s.cash_received as cashReceived,
                s.change_amount as changeAmount,
                IFNULL(s.is_credit, 0) as isCredit,
                IFNULL(s.credit_days, 0) as creditDays,
                s.due_at as dueAt,
                CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END as paidAmount,
                CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END as balanceDue,
                s.customer_id as customerId,
                c.name as customerName,
                c.code as customerCode,
                IFNULL(c.customer_tier, 'general') as customerTier,
                s.sync_status as syncStatus,
                s.sold_at as soldAt,
                s.voided_at as voidedAt,
                s.void_reason as voidReason
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.tenant_id=? AND s.id=?`
      )
      .get(params.tenantId, params.id) as Omit<SaleDetail, 'items' | 'payments'> | undefined

    if (!sale) return null

    const items = db
      .prepare(
        `SELECT si.product_id as productId, si.variant_id as variantId, p.sku, p.name,
                TRIM(p.name || CASE WHEN si.variant_id IS NOT NULL AND si.variant_id<>'' THEN
                     ' · ' || TRIM(IFNULL('T'||NULLIF(v.size,''), '') || ' ' || IFNULL(v.color,'')) ELSE '' END) as displayName,
                si.quantity as qty, si.price_unit as priceUnit,
                IFNULL(si.discount_amount, 0) as discountAmount,
                IFNULL(si.is_clearance, 0) as isClearance,
                si.line_total as lineTotal
         FROM sale_items si JOIN products p ON p.id = si.product_id
         LEFT JOIN product_variants v ON v.id = si.variant_id
         WHERE si.sale_id=? AND si.tenant_id=? ORDER BY si.line_number ASC`
      )
      .all(params.id, params.tenantId) as SaleDetailItem[]

    const payments = db
      .prepare(
        'SELECT method, amount, reference, created_at as createdAt FROM sale_payments WHERE sale_id=? AND tenant_id=? ORDER BY created_at ASC'
      )
      .all(params.id, params.tenantId) as SalePayment[]

    return { ...sale, items, payments }
  }

  public async listRecent(params: ListRecentSalesParams): Promise<SaleSummaryRow[]> {
    const db = this.db()
    const limit = Math.min(Math.max(params.limit ?? 10, 1), 100)
    const base = `SELECT s.id,
                         s.sale_number as saleNumber,
                         s.status,
                         s.payment_method as paymentMethod,
                         s.subtotal,
                         IFNULL(s.discount_percent, 0) as discountPercent,
                         IFNULL(s.discount_amount, 0) as discountAmount,
                         s.total_amount as totalAmount,
                         IFNULL(s.is_credit, 0) as isCredit,
                         IFNULL(s.credit_days, 0) as creditDays,
                         s.due_at as dueAt,
                         CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END as paidAmount,
                         CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END as balanceDue,
                         s.customer_id as customerId,
                         c.name as customerName,
                         c.code as customerCode,
                         IFNULL(c.customer_tier, 'general') as customerTier,
                         s.sync_status as syncStatus,
                         s.sold_at as soldAt
                  FROM sales s
                  LEFT JOIN customers c ON c.id = s.customer_id`

    if (params.warehouseId) {
      return db
        .prepare(`${base} WHERE s.tenant_id=? AND s.warehouse_id=? ORDER BY s.sold_at DESC LIMIT ?`)
        .all(params.tenantId, params.warehouseId, limit) as SaleSummaryRow[]
    }
    return db
      .prepare(`${base} WHERE s.tenant_id=? ORDER BY s.sold_at DESC LIMIT ?`)
      .all(params.tenantId, limit) as SaleSummaryRow[]
  }

  public async list(params: ListSalesParams): Promise<SaleSummaryRow[]> {
    const db = this.db()
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200)
    const offset = Math.max(params.offset ?? 0, 0)
    const where: string[] = ['s.tenant_id = ?']
    const args: unknown[] = [params.tenantId]

    if (params.warehouseId) {
      where.push('s.warehouse_id = ?')
      args.push(params.warehouseId)
    }
    if (params.customerId) {
      where.push('s.customer_id = ?')
      args.push(params.customerId)
    }
    if (params.from) {
      where.push('s.sold_at >= ?')
      args.push(params.from)
    }
    if (params.to) {
      where.push("s.sold_at < datetime(?, '+1 day')")
      args.push(params.to)
    }
    if (params.status) {
      if (params.status === 'credit') {
        where.push("s.status IN ('open', 'partial')")
      } else {
        where.push('s.status = ?')
        args.push(params.status)
      }
    }
    const q = (params.q || '').trim()
    if (q) {
      where.push(
        "(s.sale_number LIKE ? OR IFNULL(s.payment_method, '') LIKE ? OR IFNULL(c.name, '') LIKE ? OR IFNULL(c.code, '') LIKE ?)"
      )
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
    }

    const sql = `SELECT s.id,
          s.sale_number as saleNumber,
          s.status,
          s.payment_method as paymentMethod,
          s.subtotal,
          IFNULL(s.discount_percent, 0) as discountPercent,
          IFNULL(s.discount_amount, 0) as discountAmount,
          s.tax_amount as taxAmount,
          s.total_amount as totalAmount,
          s.cash_received as cashReceived,
          s.change_amount as changeAmount,
          IFNULL(s.is_credit, 0) as isCredit,
          IFNULL(s.credit_days, 0) as creditDays,
          s.due_at as dueAt,
          CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END as paidAmount,
          CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END as balanceDue,
          s.customer_id as customerId,
          c.name as customerName,
          c.code as customerCode,
          IFNULL(c.customer_tier, 'general') as customerTier,
          s.sold_at as soldAt,
          s.voided_at as voidedAt,
          s.void_reason as voidReason,
          s.sync_status as syncStatus,
          s.warehouse_id as warehouseId,
          w.code as warehouseCode,
          w.name as warehouseName
     FROM sales s
     JOIN warehouses w ON w.id = s.warehouse_id
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.sold_at DESC
     LIMIT ? OFFSET ?`

    args.push(limit, offset)
    return db.prepare(sql).all(...args) as SaleSummaryRow[]
  }

  public async summary(params: SalesSummaryParams): Promise<SalesSummaryResult> {
    const db = this.db()
    const where: string[] = ['s.tenant_id = ?']
    const args: unknown[] = [params.tenantId]
    if (params.warehouseId) {
      where.push('s.warehouse_id = ?')
      args.push(params.warehouseId)
    }
    if (params.from) {
      where.push('s.sold_at >= ?')
      args.push(params.from)
    }
    if (params.to) {
      where.push("s.sold_at < datetime(?, '+1 day')")
      args.push(params.to)
    }
    const clause = where.join(' AND ')

    const totals = db
      .prepare(
        `SELECT COUNT(*) as tickets,
                IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.total_amount ELSE 0 END),0) as total,
                IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.subtotal ELSE 0 END),0) as subtotal,
                IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN IFNULL(s.discount_amount,0) ELSE 0 END),0) as discountTotal,
                IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.tax_amount ELSE 0 END),0) as tax,
                IFNULL(SUM(CASE WHEN s.status IN ('open','partial') THEN IFNULL(s.balance_due,0) ELSE 0 END),0) as creditPending,
                IFNULL(SUM(CASE WHEN s.status IN ('open','partial') THEN 1 ELSE 0 END),0) as creditTickets,
                IFNULL(SUM(CASE WHEN s.status='void' THEN 1 ELSE 0 END),0) as voided,
                IFNULL(SUM(CASE WHEN s.status='paid' THEN 1 ELSE 0 END),0) as paid
         FROM sales s WHERE ${clause}`
      )
      .get(...args) as RawSummaryTotalsRow | undefined

    const byPayment = db
      .prepare(
        `SELECT IFNULL(s.payment_method,'other') as method, COUNT(*) as tickets,
                IFNULL(SUM(s.total_amount),0) as total
         FROM sales s WHERE ${clause} AND s.status IN ('paid','open','partial')
         GROUP BY IFNULL(s.payment_method,'other') ORDER BY total DESC`
      )
      .all(...args) as SalesByPaymentItem[]

    const byDay = db
      .prepare(
        `SELECT date(s.sold_at) as day, COUNT(*) as tickets, IFNULL(SUM(s.total_amount),0) as total
         FROM sales s WHERE ${clause} AND s.status IN ('paid','open','partial')
         GROUP BY date(s.sold_at) ORDER BY day DESC LIMIT 30`
      )
      .all(...args) as SalesByDayItem[]

    const activeTickets = (totals?.paid ?? 0) + (totals?.creditTickets ?? 0)
    const ticketAvg =
      activeTickets > 0 && totals
        ? Math.round((totals.total / activeTickets) * 100) / 100
        : 0

    return {
      tickets: totals?.tickets ?? 0,
      paid: totals?.paid ?? 0,
      creditTickets: totals?.creditTickets ?? 0,
      creditPending: totals?.creditPending ?? 0,
      discountTotal: totals?.discountTotal ?? 0,
      voided: totals?.voided ?? 0,
      subtotal: totals?.subtotal ?? 0,
      tax: totals?.tax ?? 0,
      total: totals?.total ?? 0,
      ticketAvg,
      byPayment,
      byDay
    }
  }
}
