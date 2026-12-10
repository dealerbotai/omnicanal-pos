import { v4 as uuidv4 } from 'uuid'
import type { StockTransferRow } from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'
import { enqueueSync } from './sync.repo'

export type TransferItemInput = { productId: string; qty: number; variantId?: string | null }

const roundQty = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000

function nextTransferNumber(db: any, tenantId: string) {
  const row = db.prepare('SELECT COUNT(*) as c FROM stock_transfers WHERE tenant_id=?').get(tenantId) as any
  let n = (row?.c || 0) + 1
  let num = 'T' + String(n).padStart(6, '0')
  while (db.prepare('SELECT 1 FROM stock_transfers WHERE tenant_id=? AND transfer_number=?').get(tenantId, num)) {
    n++
    num = 'T' + String(n).padStart(6, '0')
  }
  return num
}

export function listTransfers(params: {
  tenantId: string
  status?: string
  limit?: number
}): StockTransferRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200)
  const base = `SELECT t.id, t.transfer_number as transferNumber, t.status,
        t.from_warehouse_id as fromWarehouseId, fw.code as fromCode, fw.name as fromName,
        t.to_warehouse_id as toWarehouseId, tw.code as toCode, tw.name as toName,
        t.notes, t.created_at as createdAt, t.received_at as receivedAt, t.cancelled_at as cancelledAt
   FROM stock_transfers t
   JOIN warehouses fw ON fw.id = t.from_warehouse_id
   JOIN warehouses tw ON tw.id = t.to_warehouse_id`
  const rows = params.status
    ? (db
        .prepare(`${base} WHERE t.tenant_id=? AND t.status=? ORDER BY t.created_at DESC LIMIT ?`)
        .all(params.tenantId, params.status, limit) as any[])
    : (db
        .prepare(`${base} WHERE t.tenant_id=? ORDER BY t.created_at DESC LIMIT ?`)
        .all(params.tenantId, limit) as any[])

  const itemsStmt = db.prepare(
    `SELECT ti.product_id as productId, ti.variant_id as variantId,
            CASE WHEN ti.variant_id IS NULL OR ti.variant_id='' THEN p.sku ELSE v.sku END as sku,
            p.name, ti.quantity, v.size, v.color
     FROM transfer_items ti JOIN products p ON p.id = ti.product_id
     LEFT JOIN product_variants v ON v.id = ti.variant_id
     WHERE ti.transfer_id=? ORDER BY p.name ASC`
  )
  for (const r of rows) r.items = itemsStmt.all(r.id)
  return rows
}

export function getTransfer(params: { tenantId: string; id: string }): StockTransferRow | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT t.id, t.transfer_number as transferNumber, t.status,
              t.from_warehouse_id as fromWarehouseId, fw.code as fromCode, fw.name as fromName,
              t.to_warehouse_id as toWarehouseId, tw.code as toCode, tw.name as toName,
              t.notes, t.created_at as createdAt, t.received_at as receivedAt, t.cancelled_at as cancelledAt
       FROM stock_transfers t
       JOIN warehouses fw ON fw.id = t.from_warehouse_id
       JOIN warehouses tw ON tw.id = t.to_warehouse_id
       WHERE t.tenant_id=? AND t.id=?`
    )
    .get(params.tenantId, params.id) as any
  if (!row) return null
  row.items = db
    .prepare(
      `SELECT ti.product_id as productId, ti.variant_id as variantId,
              CASE WHEN ti.variant_id IS NULL OR ti.variant_id='' THEN p.sku ELSE v.sku END as sku,
              p.name, ti.quantity, v.size, v.color
       FROM transfer_items ti JOIN products p ON p.id = ti.product_id
       LEFT JOIN product_variants v ON v.id = ti.variant_id
       WHERE ti.transfer_id=? ORDER BY p.name ASC`
    )
    .all(row.id)
  return row
}

export function createTransfer(input: {
  tenantId: string
  fromWarehouseId: string
  toWarehouseId: string
  items: TransferItemInput[]
  notes?: string | null
}) {
  const db = getDb()
  const items = (input.items || []).filter((i) => i.productId && roundQty(i.qty) > 0)
  if (items.length === 0) throw new Error('La transferencia no tiene productos')
  if (!input.fromWarehouseId || !input.toWarehouseId) throw new Error('Selecciona origen y destino')
  if (input.fromWarehouseId === input.toWarehouseId) throw new Error('El origen y el destino deben ser distintos')

  const whStmt = db.prepare('SELECT id, code, name FROM warehouses WHERE tenant_id=? AND id=? AND is_active=1')
  const from = whStmt.get(input.tenantId, input.fromWarehouseId) as any
  const to = whStmt.get(input.tenantId, input.toWarehouseId) as any
  if (!from) throw new Error('Almacén de origen inválido')
  if (!to) throw new Error('Almacén de destino inválido')

  const run = db.transaction(() => {
    const transferId = uuidv4()
    const number = nextTransferNumber(db, input.tenantId)
    type Line = { productId: string; variantId: string | null; qty: number }
    const agg = new Map<string, Line>()
    for (const it of items) {
      const key = `${it.productId}::${it.variantId || ''}`
      const prev = agg.get(key)
      if (prev) prev.qty += roundQty(it.qty)
      else agg.set(key, { productId: it.productId, variantId: it.variantId || null, qty: roundQty(it.qty) })
    }

    const prodStmt = db.prepare(
      'SELECT id, sku, name, track_inventory, has_variants FROM products WHERE tenant_id=? AND id=? AND is_active=1'
    )
    const invStmt = db.prepare(
      'SELECT id, quantity_available FROM inventory WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?'
    )
    const updInv = db.prepare(
      `UPDATE inventory SET quantity_on_hand = quantity_on_hand - ?, quantity_available = quantity_available - ?,
       last_movement_at=datetime('now','utc'), updated_at=datetime('now','utc'), version=version+1
       WHERE id=? AND tenant_id=?`
    )
    const details: string[] = []

    for (const line of agg.values()) {
      const p = prodStmt.get(input.tenantId, line.productId) as any
      if (!p) throw new Error(`Producto no encontrado (${line.productId})`)
      let variant: any = null
      let variantLabel = ''
      if (line.variantId) {
        variant = db
          .prepare('SELECT id, size, color, sku FROM product_variants WHERE tenant_id=? AND id=? AND product_id=? AND is_active=1')
          .get(input.tenantId, line.variantId, line.productId) as any
        if (!variant) throw new Error(`Variante no encontrada para ${p.name}`)
        variantLabel = [variant.size && `T${variant.size}`, variant.color].filter(Boolean).join(' ')
      } else if (p.has_variants) {
        throw new Error(`Selecciona talla y color de ${p.name}`)
      }
      const displayName = variantLabel ? `${p.name} · ${variantLabel}` : p.name
      const inv = invStmt.get(input.tenantId, input.fromWarehouseId, line.productId, line.variantId || '') as any
      if (p.track_inventory) {
        if (!inv) throw new Error(`Sin inventario de ${displayName} en ${from.name}`)
        if ((inv.quantity_available || 0) < line.qty) {
          throw new Error(`Stock insuficiente de ${displayName} en ${from.name} (disponible: ${inv.quantity_available || 0})`)
        }
        updInv.run(line.qty, line.qty, inv.id, input.tenantId)
      }
      details.push(`${variant ? variant.sku : p.sku} x${line.qty}`)
    }

    db.prepare(
      `INSERT INTO stock_transfers (id, tenant_id, transfer_number, from_warehouse_id, to_warehouse_id, status, notes, created_at, updated_at)
       VALUES (?,?,?,?,?,'transit',?,datetime('now','utc'),datetime('now','utc'))`
    ).run(transferId, input.tenantId, number, input.fromWarehouseId, input.toWarehouseId, input.notes || null)

    const insertItem = db.prepare(
      `INSERT INTO transfer_items (id, tenant_id, transfer_id, product_id, variant_id, quantity, created_at, updated_at)
       VALUES (?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )
    for (const line of agg.values()) {
      insertItem.run(uuidv4(), input.tenantId, transferId, line.productId, line.variantId, line.qty)
    }

    enqueueSync(db, {
      tenantId: input.tenantId,
      entityType: 'transfer',
      entityId: transferId,
      operation: 'create',
      payload: { transferId, number, from: from.code, to: to.code, items: details.join(', ') }
    })

    return { id: transferId, transferNumber: number, status: 'transit' as const }
  })

  const created = run()
  return getTransfer({ tenantId: input.tenantId, id: created.id })!
}

function moveTransfer(params: { tenantId: string; id: string }, next: 'received' | 'cancelled') {
  const db = getDb()
  const run = db.transaction(() => {
    const t = db
      .prepare('SELECT id, status, from_warehouse_id as fromW, to_warehouse_id as toW FROM stock_transfers WHERE tenant_id=? AND id=?')
      .get(params.tenantId, params.id) as any
    if (!t) throw new Error('Transferencia no encontrada')
    if (t.status !== 'transit') {
      throw new Error(t.status === 'received' ? 'La transferencia ya fue recibida' : 'La transferencia ya está cancelada')
    }

    const items = db
      .prepare(
        "SELECT product_id as productId, IFNULL(variant_id,'') as variantId, quantity FROM transfer_items WHERE transfer_id=? AND tenant_id=?"
      )
      .all(t.id, params.tenantId) as any[]

    if (next === 'received') {
      const invStmt = db.prepare(
        'SELECT id FROM inventory WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?'
      )
      const incInv = db.prepare(
        `UPDATE inventory SET quantity_on_hand = quantity_on_hand + ?, quantity_available = quantity_available + ?,
         last_movement_at=datetime('now','utc'), updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      )
      const insInv = db.prepare(
        `INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_reserved, quantity_available, min_stock, max_stock, reorder_point, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,0,?,0,0,0,datetime('now','utc'),datetime('now','utc'),1)`
      )
      for (const it of items) {
        const row = invStmt.get(params.tenantId, t.toW, it.productId, it.variantId) as any
        if (row) incInv.run(it.quantity, it.quantity, row.id, params.tenantId)
        else insInv.run(uuidv4(), params.tenantId, t.toW, it.productId, it.variantId, it.quantity, it.quantity)
      }
      db.prepare(
        `UPDATE stock_transfers SET status='received', received_at=datetime('now','utc'),
         updated_at=datetime('now','utc'), version=version+1 WHERE id=? AND tenant_id=?`
      ).run(t.id, params.tenantId)
    } else {
      const incInv = db.prepare(
        `UPDATE inventory SET quantity_on_hand = quantity_on_hand + ?, quantity_available = quantity_available + ?,
         last_movement_at=datetime('now','utc'), updated_at=datetime('now','utc'), version=version+1
         WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?`
      )
      for (const it of items) {
        incInv.run(it.quantity, it.quantity, params.tenantId, t.fromW, it.productId, it.variantId)
      }
      db.prepare(
        `UPDATE stock_transfers SET status='cancelled', cancelled_at=datetime('now','utc'),
         updated_at=datetime('now','utc'), version=version+1 WHERE id=? AND tenant_id=?`
      ).run(t.id, params.tenantId)
    }

    enqueueSync(db, {
      tenantId: params.tenantId,
      entityType: 'transfer',
      entityId: t.id,
      operation: 'update',
      payload: { transferId: t.id, status: next }
    })

    return { ok: true, id: t.id, status: next }
  })

  run()
  return getTransfer({ tenantId: params.tenantId, id: params.id })!
}

export function receiveTransfer(params: { tenantId: string; id: string }) {
  return moveTransfer(params, 'received')
}

export function cancelTransfer(params: { tenantId: string; id: string }) {
  return moveTransfer(params, 'cancelled')
}
