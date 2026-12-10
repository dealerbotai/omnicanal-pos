import { v4 as uuidv4 } from 'uuid'
import type {
  PurchaseOrderDetail,
  PurchaseOrderRow
} from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'
import { enqueueSync } from './sync.repo'

import { variantSku } from './variants.repo'
import { ean13FromSku } from '../../../shared/lib/barcode'

export type PurchaseItemShoeMeta = {
  rowKey?: string
  marca?: string
  tipo?: string
  estilo?: string
  color?: string
  corte?: string
  suela?: string
  cajas?: number
  size?: string
  pairsPerBox?: number
  precioSD?: number
  descPorPar?: number
  precioCD?: number
  sizeRange?: string
}

export type PurchaseItemInput = {
  productId?: string
  variantId?: string | null
  size?: string | null
  color?: string | null
  quantity: number
  unitCost?: number
  discountAmount?: number
  taxRate?: number
  packSize?: number | null
  description?: string | null
  notes?: string | null
  shoeMeta?: PurchaseItemShoeMeta | null
}

export type PurchaseInput = {
  tenantId: string
  id?: string
  orderNumber?: string | null
  supplierId?: string | null
  warehouseId: string
  status?: 'draft' | 'ordered'
  expectedAt?: string | null
  notes?: string | null
  meta?: string | null
  items: PurchaseItemInput[]
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

const ORDER_SELECT = `SELECT po.id, po.tenant_id as tenantId, po.order_number as orderNumber,
        po.supplier_id as supplierId, s.name as supplierName, s.code as supplierCode,
        s.email as supplierEmail, s.phone as supplierPhone, s.address as supplierAddress, s.city as supplierCity,
        po.warehouse_id as warehouseId, w.code as warehouseCode, w.name as warehouseName,
        w.address as warehouseAddress, w.phone as warehousePhone, w.email as warehouseEmail,
        po.status, po.currency, po.subtotal, po.discount_amount as discountAmount,
        po.tax_amount as taxAmount, po.total_amount as totalAmount,
        po.expected_at as expectedAt, po.received_at as receivedAt, po.cancelled_at as cancelledAt,
        po.notes, po.meta, po.sync_status as syncStatus, po.created_at as createdAt, po.updated_at as updatedAt
 FROM purchase_orders po
 LEFT JOIN suppliers s ON s.id = po.supplier_id
 JOIN warehouses w ON w.id = po.warehouse_id`

const ITEM_SELECT = `SELECT poi.id, poi.product_id as productId, poi.variant_id as variantId,
        CASE WHEN poi.product_id IS NULL THEN NULL
             WHEN poi.variant_id IS NULL OR poi.variant_id='' THEN p.sku ELSE v.sku END as sku,
        p.name as productName, v.size, v.color,
        p.label_line as labelLine, p.label_subline as labelSubline, p.style_code as styleCode,
        p.size_range as sizeRange, p.material_upper as materialUpper, p.material_lining as materialLining,
        p.material_sole as materialSole, p.internal_code as internalCode, p.model_code as modelCode,
        p.meta as productMeta,
        poi.line_number as lineNumber, poi.description, poi.pack_size as packSize,
        poi.quantity, poi.quantity_received as quantityReceived, poi.unit_cost as unitCost,
        poi.discount_amount as discountAmount, poi.tax_rate as taxRate, poi.tax_amount as taxAmount,
        poi.line_subtotal as lineSubtotal, poi.line_total as lineTotal, poi.notes
 FROM purchase_order_items poi
 LEFT JOIN products p ON p.id = poi.product_id
 LEFT JOIN product_variants v ON v.id = poi.variant_id
 WHERE poi.purchase_order_id=? ORDER BY poi.line_number ASC`

function attachItems(db: any, order: any) {
  if (!order) return null
  order.items = db.prepare(ITEM_SELECT).all(order.id)
  return order
}

export function listPurchases(params: {
  tenantId: string
  supplierId?: string
  warehouseId?: string
  status?: string
  from?: string
  to?: string
  q?: string
  limit?: number
  offset?: number
}): PurchaseOrderRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 300)
  const offset = Math.max(params.offset ?? 0, 0)
  const where: string[] = ['po.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (params.supplierId) {
    where.push('po.supplier_id = ?')
    args.push(params.supplierId)
  }
  if (params.warehouseId) {
    where.push('po.warehouse_id = ?')
    args.push(params.warehouseId)
  }
  if (params.status) {
    where.push('po.status = ?')
    args.push(params.status)
  }
  if (params.from) {
    where.push('po.created_at >= ?')
    args.push(params.from)
  }
  if (params.to) {
    where.push("po.created_at < datetime(?, '+1 day')")
    args.push(params.to)
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push('(po.order_number LIKE ? OR IFNULL(s.name,\'\') LIKE ?)')
    args.push(`%${q}%`, `%${q}%`)
  }
  args.push(limit, offset)
  return db
    .prepare(
      `${ORDER_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY po.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args) as PurchaseOrderRow[]
}

export function getPurchase(params: { tenantId: string; id: string }): PurchaseOrderDetail | null {
  const db = getDb()
  const order = db.prepare(`${ORDER_SELECT} WHERE po.tenant_id=? AND po.id=?`).get(params.tenantId, params.id)
  return attachItems(db, order) as PurchaseOrderDetail | null
}

function nextOrderNumber(db: any, tenantId: string) {
  const row = db.prepare('SELECT COUNT(*) as c FROM purchase_orders WHERE tenant_id=?').get(tenantId) as any
  let n = (row?.c || 0) + 1
  let num = 'OC' + String(n).padStart(6, '0')
  while (db.prepare('SELECT 1 FROM purchase_orders WHERE tenant_id=? AND order_number=?').get(tenantId, num)) {
    n++
    num = 'OC' + String(n).padStart(6, '0')
  }
  return num
}

export function savePurchase(input: PurchaseInput) {
  const db = getDb()
  if (!input.warehouseId) throw new Error('Selecciona el almacén de destino')
  const items = (input.items || []).filter(
    (i) => (i.productId || i.shoeMeta?.estilo || i.shoeMeta?.marca) && round2(i.quantity) > 0
  )
  if (items.length === 0) throw new Error('El pedido no tiene productos ni tallas con cantidad mayor a cero')

  const run = db.transaction(() => {
    const prodStmt = db.prepare(
      'SELECT id, sku, name, cost_price, sale_price, tax_rate, track_inventory, has_variants, label_line, label_subline, style_code, size_range, material_upper, material_sole FROM products WHERE tenant_id=? AND id=? AND is_active=1'
    )
    const prodBySkuStmt = db.prepare(
      'SELECT id, sku, name, cost_price, sale_price, tax_rate, track_inventory, has_variants, label_line, label_subline, style_code, size_range, material_upper, material_sole FROM products WHERE tenant_id=? AND sku=?'
    )
    const variantStmt = db.prepare(
      'SELECT id, size, color, sku FROM product_variants WHERE tenant_id=? AND id=? AND product_id=? AND is_active=1'
    )
    const findVariantBySizeColor = db.prepare(
      "SELECT id, size, color, sku FROM product_variants WHERE tenant_id=? AND product_id=? AND IFNULL(size,'')=? AND IFNULL(color,'')=?"
    )
    const insertVariantStmt = db.prepare(
      `INSERT INTO product_variants (id, tenant_id, product_id, size, color, sku, price_override, is_active, created_at, updated_at, version)
       VALUES (?,?,?,?,?,?,NULL,1,datetime('now','utc'),datetime('now','utc'),1)`
    )
    const insertProductStmt = db.prepare(
      `INSERT INTO products (id, tenant_id, sku, barcode, name, description, cost_price, sale_price, tax_rate,
         track_inventory, is_serialized, is_active, has_variants,
         label_line, label_subline, style_code, size_range, material_upper, material_sole, meta,
         created_at, updated_at, version)
       VALUES (?,?,?,?,?,?,?,?,0,1,0,1,1,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
    )

    type Line = {
      productId: string
      variantId: string | null
      sku: string
      description: string
      packSize: number | null
      quantity: number
      unitCost: number
      discountAmount: number
      taxRate: number
      taxAmount: number
      lineSubtotal: number
      lineTotal: number
      notes: string | null
    }
    const lines: Line[] = []
    let subtotal = 0
    let discountTotal = 0
    let taxTotal = 0

    for (const it of items) {
      let p = it.productId ? (prodStmt.get(input.tenantId, it.productId) as any) : null

      // Si no viene productId pero sí datos del modelo de calzado (Marca + Estilo + Color + Corrida), lo buscamos o damos de alta automáticamente
      if (!p && it.shoeMeta) {
        const sm = it.shoeMeta
        const cleanPart = (s?: string) =>
          (s || '')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '')
            .slice(0, 8)
        const autoSku =
          [cleanPart(sm.marca || 'CALZ'), cleanPart(sm.estilo || '000'), cleanPart(sm.color || 'STD'), cleanPart(sm.sizeRange || '')]
            .filter(Boolean)
            .join('-') || `MOD-${Date.now()}`
        p = prodBySkuStmt.get(input.tenantId, autoSku) as any
        if (!p) {
          const newPid = uuidv4()
          const prodName = [
            sm.marca,
            sm.tipo,
            sm.estilo && `Est. ${sm.estilo}`,
            sm.color,
            sm.sizeRange && `(${sm.sizeRange})`
          ]
            .filter(Boolean)
            .join(' ')
          const unitCostGuess = round2(it.unitCost ?? sm.precioSD ?? 0)
          const salePriceGuess = unitCostGuess > 0 ? round2(unitCostGuess * 1.8) : 299
          insertProductStmt.run(
            newPid,
            input.tenantId,
            autoSku,
            ean13FromSku(autoSku),
            prodName || autoSku,
            `Corte: ${sm.corte || '—'} · Suela: ${sm.suela || '—'}`,
            unitCostGuess,
            salePriceGuess,
            sm.marca || null,
            sm.tipo || null,
            sm.estilo || null,
            sm.sizeRange || null,
            sm.corte || null,
            sm.suela || null,
            JSON.stringify({
              marca: sm.marca,
              tipo: sm.tipo,
              estilo: sm.estilo,
              colorCor: sm.color,
              corte: sm.corte,
              suelaMaterial: sm.suela,
              numeracion: sm.sizeRange
            })
          )
          p = prodStmt.get(input.tenantId, newPid) as any
        }
      }

      if (!p) throw new Error(`Producto no encontrado (${it.productId || 'sin ID'})`)

      let variant: any = null
      let variantLabel = ''
      const targetSize = (it.size ?? it.shoeMeta?.size ?? '').toString().trim()
      const targetColor = (it.color ?? it.shoeMeta?.color ?? '').toString().trim()

      if (it.variantId) {
        variant = variantStmt.get(input.tenantId, it.variantId, p.id) as any
        if (!variant) throw new Error(`Variante no encontrada para ${p.name}`)
        variantLabel = [variant.size && `T${variant.size}`, variant.color].filter(Boolean).join(' ')
      } else if (targetSize || targetColor) {
        variant = findVariantBySizeColor.get(input.tenantId, p.id, targetSize, targetColor) as any
        if (!variant) {
          // También buscar por talla sola si el producto ya tiene variantes con ese color implícito
          const bySizeOnly = db
            .prepare("SELECT id, size, color, sku FROM product_variants WHERE tenant_id=? AND product_id=? AND IFNULL(size,'')=? LIMIT 1")
            .get(input.tenantId, p.id, targetSize) as any
          if (bySizeOnly && (!targetColor || !bySizeOnly.color || bySizeOnly.color.toLowerCase() === targetColor.toLowerCase())) {
            variant = bySizeOnly
          } else {
            const newVarId = uuidv4()
            const vSku = variantSku(p.sku, targetSize || null, targetColor || null)
            insertVariantStmt.run(newVarId, input.tenantId, p.id, targetSize || null, targetColor || null, vSku)
            db.prepare('UPDATE products SET has_variants=1 WHERE tenant_id=? AND id=?').run(input.tenantId, p.id)
            variant = { id: newVarId, size: targetSize || null, color: targetColor || null, sku: vSku }
          }
        }
        variantLabel = [variant.size && `T${variant.size}`, variant.color].filter(Boolean).join(' ')
      } else if (p.has_variants) {
        throw new Error(`Selecciona talla y color de ${p.name}`)
      }

      const description =
        (it.description || '').trim() || (variantLabel ? `${p.name} · ${variantLabel}` : p.name)
      const quantity = round2(it.quantity)
      const unitCost = round2(it.unitCost != null ? it.unitCost : p.cost_price || 0)
      const gross = round2(quantity * unitCost)
      const discount = Math.min(round2(it.discountAmount || 0), gross)
      const lineSubtotal = round2(gross - discount)
      const taxRate = Number(it.taxRate != null ? it.taxRate : p.tax_rate || 0)
      const tax = round2((lineSubtotal * taxRate) / 100)
      const lineTotal = round2(lineSubtotal + tax)
      subtotal = round2(subtotal + gross)
      discountTotal = round2(discountTotal + discount)
      taxTotal = round2(taxTotal + tax)

      const itemNotes = it.shoeMeta ? JSON.stringify(it.shoeMeta) : it.notes || null

      lines.push({
        productId: p.id,
        variantId: variant ? variant.id : null,
        sku: variant ? variant.sku : p.sku,
        description,
        packSize: it.packSize != null ? Number(it.packSize) : it.shoeMeta?.cajas != null ? Number(it.shoeMeta.cajas) : null,
        quantity,
        unitCost,
        discountAmount: discount,
        taxRate,
        taxAmount: tax,
        lineSubtotal,
        lineTotal,
        notes: itemNotes
      })
    }

    const totalAmount = round2(subtotal - discountTotal + taxTotal)

    let orderId = input.id
    let orderNumber: string
    const status = input.status === 'draft' ? 'draft' : 'ordered'

    if (orderId) {
      const existing = db
        .prepare('SELECT id, order_number as orderNumber, status FROM purchase_orders WHERE tenant_id=? AND id=?')
        .get(input.tenantId, orderId) as any
      if (!existing) throw new Error('Pedido no encontrado')
      if (existing.status === 'received' || existing.status === 'cancelled') {
        throw new Error('No se puede editar un pedido recibido o cancelado')
      }
      orderNumber = existing.orderNumber
      db.prepare(
        `UPDATE purchase_orders SET supplier_id=?, warehouse_id=?, status=?, subtotal=?, discount_amount=?,
         tax_amount=?, total_amount=?, expected_at=?, notes=?, meta=COALESCE(?, meta), updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      ).run(
        input.supplierId || null,
        input.warehouseId,
        status,
        subtotal,
        discountTotal,
        taxTotal,
        totalAmount,
        input.expectedAt || null,
        input.notes || null,
        input.meta || null,
        orderId,
        input.tenantId
      )
      db.prepare('DELETE FROM purchase_order_items WHERE tenant_id=? AND purchase_order_id=?').run(input.tenantId, orderId)
    } else {
      orderId = uuidv4()
      orderNumber = (input.orderNumber || '').trim() || nextOrderNumber(db, input.tenantId)
      db.prepare(
        `INSERT INTO purchase_orders (id, tenant_id, order_number, supplier_id, warehouse_id, status,
           subtotal, discount_amount, tax_amount, total_amount, expected_at, notes, meta, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        orderId,
        input.tenantId,
        orderNumber,
        input.supplierId || null,
        input.warehouseId,
        status,
        subtotal,
        discountTotal,
        taxTotal,
        totalAmount,
        input.expectedAt || null,
        input.notes || null,
        input.meta || null
      )
    }

    const insertItem = db.prepare(
      `INSERT INTO purchase_order_items (id, tenant_id, purchase_order_id, product_id, variant_id, line_number,
         description, pack_size, quantity, unit_cost, discount_amount, tax_rate, tax_amount, line_subtotal, line_total, notes,
         created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )
    let n = 1
    for (const l of lines) {
      insertItem.run(
        uuidv4(),
        input.tenantId,
        orderId,
        l.productId,
        l.variantId,
        n++,
        l.description,
        l.packSize,
        l.quantity,
        l.unitCost,
        l.discountAmount,
        l.taxRate,
        l.taxAmount,
        l.lineSubtotal,
        l.lineTotal,
        l.notes
      )
    }

    enqueueSync(db, {
      tenantId: input.tenantId,
      entityType: 'purchase',
      entityId: orderId,
      operation: input.id ? 'update' : 'create',
      payload: { purchaseId: orderId, orderNumber, totalAmount }
    })

    return orderId as string
  })

  const id = run()
  return getPurchase({ tenantId: input.tenantId, id })!
}

function movePurchase(params: { tenantId: string; id: string }, next: 'received' | 'cancelled') {
  const db = getDb()
  const run = db.transaction(() => {
    const po = db
      .prepare('SELECT id, status, warehouse_id as warehouseId, order_number as orderNumber FROM purchase_orders WHERE tenant_id=? AND id=?')
      .get(params.tenantId, params.id) as any
    if (!po) throw new Error('Pedido no encontrado')
    if (po.status === 'received') throw new Error('El pedido ya fue recibido')
    if (po.status === 'cancelled') throw new Error('El pedido ya está cancelado')

    if (next === 'received') {
      const items = db
        .prepare(
          `SELECT poi.product_id as productId, IFNULL(poi.variant_id,'') as variantId, poi.quantity,
                  poi.unit_cost as unitCost
           FROM purchase_order_items poi WHERE poi.tenant_id=? AND poi.purchase_order_id=?`
        )
        .all(params.tenantId, po.id) as any[]

      const invStmt = db.prepare(
        'SELECT id FROM inventory WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?'
      )
      const incInv = db.prepare(
        `UPDATE inventory SET quantity_on_hand = quantity_on_hand + ?, quantity_available = quantity_available + ?,
         last_movement_at=datetime('now','utc'), updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      )
      const insInv = db.prepare(
        `INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand,
           quantity_reserved, quantity_available, min_stock, max_stock, reorder_point, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,0,?,0,0,0,datetime('now','utc'),datetime('now','utc'),1)`
      )
      const updCost = db.prepare(
        `UPDATE products SET cost_price=?, updated_at=datetime('now','utc'), version=version+1
         WHERE tenant_id=? AND id=? AND ? > 0`
      )
      const trackStmt = db.prepare('SELECT track_inventory as track FROM products WHERE tenant_id=? AND id=?')

      for (const it of items) {
        const track = trackStmt.get(params.tenantId, it.productId) as any
        if (track && track.track) {
          const row = invStmt.get(params.tenantId, po.warehouseId, it.productId, it.variantId) as any
          if (row) incInv.run(it.quantity, it.quantity, row.id, params.tenantId)
          else insInv.run(uuidv4(), params.tenantId, po.warehouseId, it.productId, it.variantId, it.quantity, it.quantity)
        }
        updCost.run(it.unitCost || 0, params.tenantId, it.productId, it.unitCost || 0)
      }

      db.prepare(
        `UPDATE purchase_order_items SET quantity_received = quantity, updated_at=datetime('now','utc')
         WHERE tenant_id=? AND purchase_order_id=?`
      ).run(params.tenantId, po.id)
      db.prepare(
        `UPDATE purchase_orders SET status='received', received_at=datetime('now','utc'),
         updated_at=datetime('now','utc'), version=version+1 WHERE id=? AND tenant_id=?`
      ).run(po.id, params.tenantId)
    } else {
      db.prepare(
        `UPDATE purchase_orders SET status='cancelled', cancelled_at=datetime('now','utc'),
         updated_at=datetime('now','utc'), version=version+1 WHERE id=? AND tenant_id=?`
      ).run(po.id, params.tenantId)
    }

    enqueueSync(db, {
      tenantId: params.tenantId,
      entityType: 'purchase',
      entityId: po.id,
      operation: 'update',
      payload: { purchaseId: po.id, status: next }
    })

    return { ok: true, id: po.id, status: next }
  })

  run()
  return getPurchase({ tenantId: params.tenantId, id: params.id })!
}

export function receivePurchase(params: { tenantId: string; id: string }) {
  return movePurchase(params, 'received')
}

export function cancelPurchase(params: { tenantId: string; id: string }) {
  return movePurchase(params, 'cancelled')
}
