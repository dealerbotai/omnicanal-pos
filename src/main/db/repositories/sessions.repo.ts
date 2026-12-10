import { v4 as uuidv4 } from 'uuid'
import type {
  PosCashSessionDetail,
  PosCashSessionRow
} from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

const BASE_SELECT = `SELECT s.id, s.warehouse_id as warehouseId, w.code as warehouseCode, w.name as warehouseName,
        s.cashier_name as cashierName, s.status, s.opening_float as openingFloat,
        s.cash_total as cashTotal, s.card_total as cardTotal, s.transfer_total as transferTotal, s.other_total as otherTotal,
        s.sales_count as salesCount, s.sales_total as salesTotal, s.expected_cash as expectedCash,
        s.counted_cash as countedCash, s.difference as difference, s.notes,
        s.opened_at as openedAt, s.closed_at as closedAt
 FROM pos_sessions s
 JOIN warehouses w ON w.id = s.warehouse_id`

export function listSessions(params: {
  tenantId: string
  warehouseId?: string
  limit?: number
}): PosCashSessionRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 30, 1), 200)
  if (params.warehouseId) {
    return db
      .prepare(`${BASE_SELECT} WHERE s.tenant_id=? AND s.warehouse_id=? ORDER BY s.opened_at DESC LIMIT ?`)
      .all(params.tenantId, params.warehouseId, limit) as PosCashSessionRow[]
  }
  return db
    .prepare(`${BASE_SELECT} WHERE s.tenant_id=? ORDER BY s.opened_at DESC LIMIT ?`)
    .all(params.tenantId, limit) as PosCashSessionRow[]
}

export function getOpenSession(params: {
  tenantId: string
  warehouseId: string
}): PosCashSessionRow | null {
  const db = getDb()
  const row = db
    .prepare(`${BASE_SELECT} WHERE s.tenant_id=? AND s.warehouse_id=? AND s.status='open' ORDER BY s.opened_at DESC LIMIT 1`)
    .get(params.tenantId, params.warehouseId)
  return (row as PosCashSessionRow | undefined) || null
}

export function getSessionDetail(params: {
  tenantId: string
  id: string
}): PosCashSessionDetail | null {
  const db = getDb()
  const session = db.prepare(`${BASE_SELECT} WHERE s.tenant_id=? AND s.id=?`).get(params.tenantId, params.id) as any
  if (!session) return null
  session.sales = db
    .prepare(
      `SELECT id, sale_number as saleNumber, status, payment_method as paymentMethod, subtotal, tax_amount as taxAmount,
              total_amount as totalAmount, sold_at as soldAt
       FROM sales
       WHERE tenant_id=? AND pos_session_id=?
       ORDER BY sold_at DESC LIMIT 200`
    )
    .all(params.tenantId, session.id)
  return session
}

export function openSession(params: {
  tenantId: string
  warehouseId: string
  cashierName: string
  openingFloat: number
}) {
  const db = getDb()
  const cashier = (params.cashierName || '').trim()
  if (!cashier) throw new Error('Indica el nombre del cajero')
  if (!params.warehouseId) throw new Error('Selecciona el almacén/punto de venta')

  const wh = db
    .prepare('SELECT id, code FROM warehouses WHERE tenant_id=? AND id=? AND is_active=1')
    .get(params.tenantId, params.warehouseId) as any
  if (!wh) throw new Error('Punto de venta inválido')
  if (getOpenSession({ tenantId: params.tenantId, warehouseId: params.warehouseId })) {
    throw new Error('Ya hay una caja abierta en este punto de venta')
  }

  const id = uuidv4()
  db.prepare(
    `INSERT INTO pos_sessions (id, tenant_id, warehouse_id, cashier_name, status, opening_float, opened_at, created_at, updated_at)
     VALUES (?,?,?,?, 'open', ?, datetime('now','utc'), datetime('now','utc'), datetime('now','utc'))`
  ).run(id, params.tenantId, params.warehouseId, cashier, round2(params.openingFloat))

  return getSessionDetail({ tenantId: params.tenantId, id })!
}

export function closeSession(params: { tenantId: string; id: string; countedCash: number; notes?: string | null }) {
  const db = getDb()
  const run = db.transaction(() => {
    const s = db
      .prepare(
        `SELECT id, warehouse_id as warehouseId, status, opening_float as openingFloat, opened_at as openedAt
         FROM pos_sessions WHERE tenant_id=? AND id=?`
      )
      .get(params.tenantId, params.id) as any
    if (!s) throw new Error('Caja no encontrada')
    if (s.status !== 'open') throw new Error('La caja ya está cerrada')

    // Los importes se reparten por forma de pago real (sale_payments), así un
    // cobro compuesto suma a Efectivo y a Tarjeta en la parte que corresponde.
    const payRows = db
      .prepare(
        `SELECT sp.method as method, sp.amount as amount
         FROM sale_payments sp
         JOIN sales sa ON sa.id = sp.sale_id
         WHERE sa.tenant_id=? AND sa.pos_session_id=? AND sa.status='paid'`
      )
      .all(params.tenantId, s.id) as any[]

    let cash = 0
    let card = 0
    let transfer = 0
    let other = 0

    if (payRows.length > 0) {
      for (const r of payRows) {
        const amount = round2(r.amount)
        if (r.method === 'cash') cash += amount
        else if (r.method === 'card') card += amount
        else if (r.method === 'transfer' || r.method === 'deposit') transfer += amount
        else other += amount
      }
    } else {
      // Ventas anteriores a sale_payments: se usa el método único de la venta.
      const rows = db
        .prepare(
          `SELECT payment_method as paymentMethod, total_amount as totalAmount FROM sales
           WHERE tenant_id=? AND pos_session_id=? AND status='paid'`
        )
        .all(params.tenantId, s.id) as any[]
      for (const r of rows) {
        const amount = r.totalAmount || 0
        if (r.paymentMethod === 'cash') cash += amount
        else if (r.paymentMethod === 'card') card += amount
        else if (r.paymentMethod === 'transfer') transfer += amount
        else other += amount
      }
    }

    const totals = db
      .prepare(
        `SELECT COUNT(*) as c, IFNULL(SUM(total_amount),0) as t FROM sales
         WHERE tenant_id=? AND pos_session_id=? AND status='paid'`
      )
      .get(params.tenantId, s.id) as any
    const count = totals?.c || 0
    const total = round2(totals?.t)

    const expectedCash = round2((s.openingFloat || 0) + cash)
    const counted = round2(params.countedCash)
    const difference = round2(counted - expectedCash)

    db.prepare(
      `UPDATE pos_sessions SET status='closed', closed_at=datetime('now','utc'), cash_total=?, card_total=?,
       transfer_total=?, other_total=?, sales_count=?, sales_total=?, expected_cash=?, counted_cash=?, difference=?,
       notes=?, updated_at=datetime('now','utc'), version=version+1
       WHERE id=? AND tenant_id=?`
    ).run(
      round2(cash),
      round2(card),
      round2(transfer),
      round2(other),
      count,
      round2(total),
      expectedCash,
      counted,
      difference,
      params.notes || null,
      s.id,
      params.tenantId
    )

    return { ok: true, id: s.id, expectedCash, countedCash: counted, difference, salesCount: count, salesTotal: round2(total) }
  })

  run()
  return getSessionDetail({ tenantId: params.tenantId, id: params.id })!
}
