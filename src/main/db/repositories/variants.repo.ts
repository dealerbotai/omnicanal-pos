import { v4 as uuidv4 } from 'uuid'
import type { ProductVariantRow } from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

export function listVariants(params: {
  tenantId: string
  productId: string
  warehouseId?: string
}): ProductVariantRow[] {
  const db = getDb()
  const stockCols = params.warehouseId
    ? `(SELECT IFNULL(SUM(i.quantity_available),0) FROM inventory i WHERE i.tenant_id=v.tenant_id AND i.product_id=v.product_id AND i.variant_id=v.id AND i.warehouse_id=?) as quantityAvailable,
       (SELECT IFNULL(SUM(i.quantity_on_hand),0) FROM inventory i WHERE i.tenant_id=v.tenant_id AND i.product_id=v.product_id AND i.variant_id=v.id AND i.warehouse_id=?) as quantityOnHand`
    : 'NULL as quantityAvailable, NULL as quantityOnHand'
  const args: unknown[] = []
  if (params.warehouseId) args.push(params.warehouseId, params.warehouseId)
  args.push(params.tenantId, params.productId)
  return db
    .prepare(
      `SELECT v.id, v.product_id as productId, v.size, v.color, v.sku, v.price_override as priceOverride,
              v.image_url as imageUrl,
              v.is_active as isActive, ${stockCols}
       FROM product_variants v
       WHERE v.tenant_id = ? AND v.product_id = ? AND v.is_active = 1
       ORDER BY CAST(v.size AS REAL) ASC, v.color ASC`
    )
    .all(...args) as ProductVariantRow[]
}

export function variantSku(productSku: string, size: string | null, color: string | null) {
  const parts = [productSku]
  if (size) parts.push(size.replace(/\s+/g, ''))
  if (color) parts.push(color.replace(/\s+/g, '').toUpperCase().slice(0, 3))
  return parts.join('-')
}

export function saveVariant(params: {
  tenantId: string
  productId: string
  size?: string | null
  color?: string | null
  sku?: string | null
  price?: number | null
}) {
  const db = getDb()
  const product = db
    .prepare('SELECT id, sku, name, has_variants FROM products WHERE tenant_id=? AND id=? AND is_active=1')
    .get(params.tenantId, params.productId) as any
  if (!product) throw new Error('Producto no encontrado')

  const size = (params.size || '').trim() || null
  const color = (params.color || '').trim() || null
  if (!size && !color) throw new Error('Indica al menos talla o color')

  const existing = db
    .prepare(
      "SELECT id FROM product_variants WHERE tenant_id=? AND product_id=? AND IFNULL(size,'')=? AND IFNULL(color,'')=?"
    )
    .get(params.tenantId, params.productId, size || '', color || '') as { id: string } | undefined

  if (existing) {
    if (!product.has_variants) {
      db.prepare(
        "UPDATE products SET has_variants=1, updated_at=datetime('now','utc'), version=version+1 WHERE tenant_id=? AND id=?"
      ).run(params.tenantId, params.productId)
    }
    return existing.id
  }

  const id = uuidv4()
  const sku = params.sku?.trim() || variantSku(product.sku, size, color)
  const price = params.price != null && !isNaN(Number(params.price)) ? Number(params.price) : null
  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO product_variants (id, tenant_id, product_id, size, color, sku, price_override, is_active, created_at, updated_at, version)
       VALUES (?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
    ).run(id, params.tenantId, params.productId, size, color, sku, price)
    if (!product.has_variants) {
      db.prepare(
        "UPDATE products SET has_variants=1, updated_at=datetime('now','utc'), version=version+1 WHERE tenant_id=? AND id=?"
      ).run(params.tenantId, params.productId)
    }
    const activeWarehouses = db
      .prepare('SELECT id FROM warehouses WHERE tenant_id=? AND is_active=1')
      .all(params.tenantId) as { id: string }[]
    const insInv = db.prepare(
      `INSERT OR IGNORE INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_reserved, quantity_available, min_stock, max_stock, reorder_point, created_at, updated_at, version)
       VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), 1)`
    )
    for (const wh of activeWarehouses) {
      insInv.run(uuidv4(), params.tenantId, wh.id, params.productId, id)
    }
  })
  run()
  return id
}

export function removeVariant(params: { tenantId: string; id: string }) {
  const db = getDb()
  const row = db
    .prepare('SELECT id, product_id as productId FROM product_variants WHERE tenant_id=? AND id=? AND is_active=1')
    .get(params.tenantId, params.id) as any
  if (!row) throw new Error('Variante no encontrada')
  db.prepare(
    "UPDATE product_variants SET is_active=0, updated_at=datetime('now','utc'), version=version+1 WHERE tenant_id=? AND id=?"
  ).run(params.tenantId, params.id)
  const remaining = db
    .prepare('SELECT COUNT(*) as c FROM product_variants WHERE tenant_id=? AND product_id=? AND is_active=1')
    .get(params.tenantId, row.productId) as any
  if ((remaining?.c || 0) === 0) {
    db.prepare(
      "UPDATE products SET has_variants=0, updated_at=datetime('now','utc'), version=version+1 WHERE tenant_id=? AND id=?"
    ).run(params.tenantId, row.productId)
  }
  return { ok: true, id: params.id }
}
