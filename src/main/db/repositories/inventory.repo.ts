import crypto from 'crypto'
import type {
  InventorySkuRow,
  InventoryStockRow
} from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

export function setInventory(p: {
  id: string
  tenantId: string
  warehouseId: string
  productId: string
  variantId?: string | null
  qty: number
}) {
  const db = getDb()
  const variantId = p.variantId || ''
  const row = db
    .prepare(
      'SELECT id, quantity_on_hand FROM inventory WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?'
    )
    .get(p.tenantId, p.warehouseId, p.productId, variantId) as
    | { id: string; quantity_on_hand: number }
    | undefined
  if (row) {
    const newQty = p.qty >= 0 ? p.qty : 0
    db.prepare(
      `UPDATE inventory SET quantity_on_hand=?, quantity_available=?, updated_at=datetime('now','utc'), version=version+1
       WHERE id=? AND tenant_id=?`
    ).run(newQty, newQty, row.id, p.tenantId)
    return row.id
  }
  db.prepare(
    `INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_reserved, quantity_available, min_stock, max_stock, reorder_point, created_at, updated_at, version)
     VALUES (?,?,?,?,?,?,?,?,0,0,0,datetime('now','utc'),datetime('now','utc'),1)`
  ).run(p.id, p.tenantId, p.warehouseId, p.productId, variantId, p.qty, 0, p.qty)
  return p.id
}

export function listByWarehouse(params: {
  tenantId: string
  warehouseId: string
  q?: string
  limit?: number
  offset?: number
}): InventoryStockRow[] {
  const db = getDb()
  const { tenantId, warehouseId, q = '', limit = 50, offset = 0 } = params
  const like = `%${q}%`
  return db
    .prepare(
      `SELECT i.id as inventoryId, i.tenant_id as tenantId, i.warehouse_id as warehouseId, i.product_id as productId,
              i.variant_id as variantId,
              CASE WHEN i.variant_id='' THEN p.sku ELSE p.sku || ' · ' || v.sku END as sku,
              p.barcode, p.name as productName,
              i.quantity_on_hand as quantityOnHand, i.quantity_reserved as quantityReserved,
              i.quantity_available as quantityAvailable, i.min_stock as minStock,
              p.is_active as isActive, p.track_inventory as trackInventory,
              p.has_variants as hasVariants, COALESCE(v.image_url, p.image_url) as imageUrl,
              p.sale_price as salePrice, p.cost_price as costPrice, p.description as description,
              p.tax_rate as taxRate, i.location as location, v.price_override as priceOverride,
              IFNULL(p.is_clearance, 0) as isClearance, p.clearance_price as clearancePrice,
              v.sku as variantSku, v.size, v.color,
              p.label_line as labelLine, p.label_subline as labelSubline, p.style_code as styleCode,
              p.size_range as sizeRange, p.material_upper as materialUpper, p.material_lining as materialLining,
              p.material_sole as materialSole,
              p.model_code as modelCode, p.internal_code as internalCode
       FROM inventory i
       JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
       LEFT JOIN product_variants v ON v.id = i.variant_id
       WHERE i.tenant_id = ? AND i.warehouse_id = ?
         AND (p.sku LIKE ? OR p.name LIKE ? OR IFNULL(v.sku,'') LIKE ? OR IFNULL(v.size,'') LIKE ? OR IFNULL(p.style_code,'') LIKE ? OR IFNULL(p.internal_code,'') LIKE ?)
       ORDER BY p.name ASC, CAST(IFNULL(v.size,'0') AS REAL) ASC, IFNULL(v.color,'')
       LIMIT ? OFFSET ?`
    )
    .all(tenantId, warehouseId, like, like, like, like, like, like, limit, offset) as InventoryStockRow[]
}

export function getInventoryBySku(params: {
  tenantId: string
  warehouseId: string
  sku: string
}): InventorySkuRow | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT i.id as inventoryId, p.sku, p.name as productName, i.quantity_available as quantityAvailable
       FROM inventory i JOIN products p ON p.id=i.product_id
       WHERE i.tenant_id=? AND i.warehouse_id=? AND p.sku=?`
    )
    .get(params.tenantId, params.warehouseId, params.sku) as InventorySkuRow | undefined
  return row || null
}

export function adjustInventoryStock(params: {
  tenantId: string
  warehouseId: string
  productId: string
  variantId?: string | null
  delta: number
}): { ok: boolean; newQty: number } {
  const db = getDb()
  const variantId = params.variantId || ''
  const row = db
    .prepare(
      'SELECT id, quantity_on_hand FROM inventory WHERE tenant_id=? AND warehouse_id=? AND product_id=? AND variant_id=?'
    )
    .get(params.tenantId, params.warehouseId, params.productId, variantId) as
    | { id: string; quantity_on_hand: number }
    | undefined

  if (!row) {
    const newQty = Math.max(0, Number(params.delta || 0))
    db.prepare(
      `INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_reserved, quantity_available, min_stock, max_stock, reorder_point, created_at, updated_at, version)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), 1)`
    ).run(
      crypto.randomUUID(),
      params.tenantId,
      params.warehouseId,
      params.productId,
      variantId,
      newQty,
      newQty
    )
    return { ok: true, newQty }
  }

  const qty = (row.quantity_on_hand || 0) + params.delta
  const newQty = qty >= 0 ? qty : 0
  db.prepare(
    `UPDATE inventory SET quantity_on_hand=?, quantity_available=?, updated_at=datetime('now','utc'), version=version+1 WHERE id=? AND tenant_id=?`
  ).run(newQty, newQty, row.id, params.tenantId)
  return { ok: true, newQty }
}
