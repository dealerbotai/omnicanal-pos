import { v4 as uuidv4 } from 'uuid'
import type {
  CustomerDetail,
  CustomerRow
} from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

export type CustomerTier = 'general' | 'wholesale'

export type CustomerInput = {
  tenantId: string
  id?: string
  code?: string | null
  name: string
  type?: 'individual' | 'business'
  customerTier?: CustomerTier
  discountPercent?: number
  taxId?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  city?: string | null
  creditLimit?: number
  creditDays?: number
  notes?: string | null
  isActive?: boolean
}

export type CreditConfig = {
  creditTerms: number[]
  defaultCreditDays: number
  generalDiscountPercent: number
  wholesaleDiscountPercent: number
}

const DEFAULT_CREDIT_CONFIG: CreditConfig = {
  creditTerms: [7, 15, 30, 45, 60, 90],
  defaultCreditDays: 30,
  generalDiscountPercent: 0,
  wholesaleDiscountPercent: 10
}

const BASE_SELECT = `SELECT c.id, c.tenant_id as tenantId, c.code, c.name, c.type,
        IFNULL(c.customer_tier, 'general') as customerTier,
        IFNULL(c.discount_percent, 0) as discountPercent,
        c.tax_id as taxId, c.email, c.phone, c.address, c.city,
        IFNULL(c.credit_limit, 0) as creditLimit,
        IFNULL(c.credit_days, 0) as creditDays,
        c.notes, c.is_active as isActive,
        c.created_at as createdAt, c.updated_at as updatedAt,
        COALESCE((
          SELECT ROUND(SUM(s.balance_due), 2)
          FROM sales s
          WHERE s.tenant_id = c.tenant_id
            AND s.customer_id = c.id
            AND s.status IN ('open', 'partial')
        ), 0) as creditBalance,
        COALESCE((
          SELECT COUNT(*)
          FROM sales s
          WHERE s.tenant_id = c.tenant_id
            AND s.customer_id = c.id
            AND s.status IN ('open', 'partial')
        ), 0) as openCreditSales,
        COALESCE((
          SELECT ROUND(SUM(s.total_amount), 2)
          FROM sales s
          WHERE s.tenant_id = c.tenant_id
            AND s.customer_id = c.id
            AND s.status IN ('paid', 'open', 'partial')
        ), 0) as totalSales,
        COALESCE((
          SELECT COUNT(*)
          FROM sales s
          WHERE s.tenant_id = c.tenant_id
            AND s.customer_id = c.id
            AND s.status IN ('paid', 'open', 'partial')
        ), 0) as salesCount
 FROM customers c`

function enrichCustomerRow(row: any) {
  if (!row) return null
  const creditLimit = Number(row.creditLimit) || 0
  const creditBalance = Number(row.creditBalance) || 0
  return {
    ...row,
    creditLimit,
    creditBalance,
    availableCredit: Math.max(0, Math.round((creditLimit - creditBalance) * 100) / 100)
  }
}

export function listCustomers(params: {
  tenantId: string
  q?: string
  customerTier?: string
  includeInactive?: boolean
  limit?: number
  offset?: number
}): CustomerRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 150, 1), 300)
  const offset = Math.max(params.offset ?? 0, 0)
  const where: string[] = ['c.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (!params.includeInactive) where.push('c.is_active = 1')
  if (params.customerTier === 'general' || params.customerTier === 'wholesale') {
    where.push("IFNULL(c.customer_tier, 'general') = ?")
    args.push(params.customerTier)
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push(
      "(c.name LIKE ? OR IFNULL(c.email,'') LIKE ? OR IFNULL(c.phone,'') LIKE ? OR IFNULL(c.tax_id,'') LIKE ? OR IFNULL(c.code,'') LIKE ?)"
    )
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }
  args.push(limit, offset)
  const rows = db
    .prepare(
      `${BASE_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN c.code = '0001' THEN 0 ELSE 1 END ASC, c.name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...args) as any[]
  return rows.map(enrichCustomerRow)
}

export function getCustomerById(params: { tenantId: string; id: string }): CustomerDetail | null {
  const db = getDb()
  const row = db.prepare(`${BASE_SELECT} WHERE c.tenant_id=? AND c.id=?`).get(params.tenantId, params.id) as any
  if (!row) return null
  const enriched = enrichCustomerRow(row)
  const recentSales = db
    .prepare(
      `SELECT s.id,
              s.sale_number as saleNumber,
              s.status,
              s.payment_method as paymentMethod,
              s.subtotal,
              IFNULL(s.discount_percent, 0) as discountPercent,
              s.discount_amount as discountAmount,
              s.tax_amount as taxAmount,
              s.total_amount as totalAmount,
              IFNULL(s.is_credit, 0) as isCredit,
              IFNULL(s.credit_days, 0) as creditDays,
              s.due_at as dueAt,
              IFNULL(s.paid_amount, s.total_amount) as paidAmount,
              IFNULL(s.balance_due, 0) as balanceDue,
              s.sold_at as soldAt
       FROM sales s
       WHERE s.tenant_id = ? AND s.customer_id = ?
       ORDER BY s.sold_at DESC
       LIMIT 30`
    )
    .all(params.tenantId, params.id)
  return {
    ...enriched,
    recentSales
  }
}

function nextCustomerCode(db: any, tenantId: string) {
  const row = db.prepare('SELECT COUNT(*) as c FROM customers WHERE tenant_id=?').get(tenantId) as any
  let n = (row?.c || 0) + 1
  let code = String(n).padStart(4, '0')
  while (db.prepare('SELECT 1 FROM customers WHERE tenant_id=? AND code=?').get(tenantId, code)) {
    n++
    code = String(n).padStart(4, '0')
  }
  return code
}

export function saveCustomer(input: CustomerInput) {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!name) throw new Error('El nombre del cliente es obligatorio')
  const type = input.type === 'business' ? 'business' : 'individual'
  const customerTier: CustomerTier = input.customerTier === 'wholesale' ? 'wholesale' : 'general'
  const discountPercent = Math.max(0, Math.min(100, Math.round((Number(input.discountPercent) || 0) * 100) / 100))
  const creditLimit = Math.max(0, Math.round((Number(input.creditLimit) || 0) * 100) / 100)
  const creditDays = Math.max(0, Math.trunc(Number(input.creditDays) || 0))
  const customCode = (input.code || '').trim() || null

  const run = db.transaction(() => {
    let id = input.id
    if (id) {
      const exists = db.prepare('SELECT id, code FROM customers WHERE tenant_id=? AND id=?').get(input.tenantId, id) as any
      if (!exists) throw new Error('Cliente no encontrado')
      const code = customCode || exists.code || nextCustomerCode(db, input.tenantId)
      db.prepare(
        `UPDATE customers SET code=?, name=?, type=?, customer_tier=?, discount_percent=?,
         tax_id=?, email=?, phone=?, address=?, city=?,
         credit_limit=?, credit_days=?, notes=?, is_active=?,
         updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      ).run(
        code,
        name,
        type,
        customerTier,
        discountPercent,
        input.taxId || null,
        input.email || null,
        input.phone || null,
        input.address || null,
        input.city || null,
        creditLimit,
        creditDays,
        input.notes || null,
        input.isActive === false ? 0 : 1,
        id,
        input.tenantId
      )
    } else {
      id = uuidv4()
      const code = customCode || nextCustomerCode(db, input.tenantId)
      db.prepare(
        `INSERT INTO customers (id, tenant_id, code, name, type, customer_tier, discount_percent,
           tax_id, email, phone, address, city, credit_limit, credit_days, notes, is_active,
           created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        id,
        input.tenantId,
        code,
        name,
        type,
        customerTier,
        discountPercent,
        input.taxId || null,
        input.email || null,
        input.phone || null,
        input.address || null,
        input.city || null,
        creditLimit,
        creditDays,
        input.notes || null,
        input.isActive === false ? 0 : 1
      )
    }
    return id as string
  })

  const id = run()
  return getCustomerById({ tenantId: input.tenantId, id })!
}

export function removeCustomer(params: { tenantId: string; id: string }) {
  const db = getDb()
  const res = db
    .prepare(
      `UPDATE customers SET is_active=0, updated_at=datetime('now','utc'), version=version+1
       WHERE tenant_id=? AND id=?`
    )
    .run(params.tenantId, params.id)
  if (res.changes === 0) throw new Error('Cliente no encontrado')
  return { ok: true, id: params.id }
}

export function getCreditConfig(params: { tenantId: string }): CreditConfig {
  const db = getDb()
  const row = db.prepare('SELECT settings FROM tenants WHERE id=?').get(params.tenantId) as
    | { settings: string | null }
    | undefined
  let parsed: Record<string, any> = {}
  if (row?.settings) {
    try {
      parsed = JSON.parse(row.settings)
    } catch {
      parsed = {}
    }
  }
  const cfg = parsed.creditConfig || {}
  const termsRaw: unknown[] = Array.isArray(cfg.creditTerms) ? cfg.creditTerms : DEFAULT_CREDIT_CONFIG.creditTerms
  const creditTerms: number[] = Array.from(
    new Set<number>(
      termsRaw
        .map((n: unknown) => Math.trunc(Number(n)))
        .filter((n: number) => Number.isFinite(n) && n > 0 && n <= 365)
    )
  ).sort((a, b) => a - b)

  const finalTerms = creditTerms.length > 0 ? creditTerms : DEFAULT_CREDIT_CONFIG.creditTerms
  const defaultCreditDays = finalTerms.includes(Number(cfg.defaultCreditDays))
    ? Number(cfg.defaultCreditDays)
    : finalTerms.includes(30)
      ? 30
      : finalTerms[0]

  return {
    creditTerms: finalTerms,
    defaultCreditDays,
    generalDiscountPercent: Math.max(0, Math.min(100, Number(cfg.generalDiscountPercent ?? 0) || 0)),
    wholesaleDiscountPercent: Math.max(0, Math.min(100, Number(cfg.wholesaleDiscountPercent ?? 10) || 0))
  }
}

export function saveCreditConfig(params: {
  tenantId: string
  creditTerms: number[]
  defaultCreditDays?: number
  generalDiscountPercent?: number
  wholesaleDiscountPercent?: number
}): CreditConfig {
  const db = getDb()
  const row = db.prepare('SELECT settings FROM tenants WHERE id=?').get(params.tenantId) as
    | { settings: string | null }
    | undefined
  let parsed: Record<string, any> = {}
  if (row?.settings) {
    try {
      parsed = JSON.parse(row.settings)
    } catch {
      parsed = {}
    }
  }

  const creditTerms = Array.from(
    new Set(
      (params.creditTerms || [])
        .map((n) => Math.trunc(Number(n)))
        .filter((n) => Number.isFinite(n) && n > 0 && n <= 365)
    )
  ).sort((a, b) => a - b)

  if (creditTerms.length === 0) {
    throw new Error('Debes configurar al menos un plazo de crédito en días (ej. 15, 30, 60).')
  }

  const defaultCreditDays = creditTerms.includes(Number(params.defaultCreditDays))
    ? Number(params.defaultCreditDays)
    : creditTerms[0]

  const generalDiscountPercent = Math.max(0, Math.min(100, Math.round((Number(params.generalDiscountPercent) || 0) * 100) / 100))
  const wholesaleDiscountPercent = Math.max(
    0,
    Math.min(100, Math.round((Number(params.wholesaleDiscountPercent ?? 10) || 0) * 100) / 100)
  )

  parsed.creditConfig = {
    creditTerms,
    defaultCreditDays,
    generalDiscountPercent,
    wholesaleDiscountPercent
  }

  db.prepare("UPDATE tenants SET settings=?, updated_at=datetime('now','utc') WHERE id=?").run(
    JSON.stringify(parsed),
    params.tenantId
  )

  return getCreditConfig({ tenantId: params.tenantId })
}
