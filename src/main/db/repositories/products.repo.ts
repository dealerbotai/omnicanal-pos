import type { CatalogProductRow } from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'
import { getOwnServerUrls } from '../../services/own-server.config'

export function upsertProduct(p: {
  id: string
  tenantId: string
  sku: string
  barcode: string | null
  name: string
  description: string | null
  costPrice: number
  salePrice: number
  externalId: string | null
  externalType: string | null
  meta: string | null
  imageUrl?: string | null
  hasVariants?: boolean
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
}) {
  const db = getDb()
  const exists = db.prepare('SELECT id FROM products WHERE tenant_id=? AND sku=?').get(p.tenantId, p.sku) as
    | { id: string }
    | undefined
  if (exists) {
    db.prepare(
      `UPDATE products SET name=?, description=?, cost_price=?, sale_price=?, barcode=?, external_id=?, external_type=?, meta=?,
        image_url=COALESCE(?, image_url), has_variants=COALESCE(?, has_variants),
        label_line=COALESCE(?, label_line), label_subline=COALESCE(?, label_subline),
        style_code=COALESCE(?, style_code), size_range=COALESCE(?, size_range),
        material_upper=COALESCE(?, material_upper), material_lining=COALESCE(?, material_lining),
        material_sole=COALESCE(?, material_sole), model_code=COALESCE(?, model_code),
        internal_code=COALESCE(?, internal_code),
        updated_at=datetime('now','utc'), version=version+1
       WHERE id=? AND tenant_id=?`
    ).run(
      p.name,
      p.description,
      p.costPrice,
      p.salePrice,
      p.barcode,
      p.externalId,
      p.externalType,
      p.meta,
      p.imageUrl ?? null,
      p.hasVariants == null ? null : p.hasVariants ? 1 : 0,
      p.labelLine ?? null,
      p.labelSubline ?? null,
      p.styleCode ?? null,
      p.sizeRange ?? null,
      p.materialUpper ?? null,
      p.materialLining ?? null,
      p.materialSole ?? null,
      p.modelCode ?? null,
      p.internalCode ?? null,
      exists.id,
      p.tenantId
    )
    return exists.id
  }
  db.prepare(
    `INSERT INTO products (id, tenant_id, sku, barcode, name, description, cost_price, sale_price, tax_rate, track_inventory, is_serialized, is_active, has_variants, image_url,
       label_line, label_subline, style_code, size_range, material_upper, material_lining, material_sole, model_code, internal_code,
       external_id, external_type, meta, created_at, updated_at, version)
     VALUES (?,?,?,?,?,?,?,?,0,1,0,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
  ).run(
    p.id,
    p.tenantId,
    p.sku,
    p.barcode,
    p.name,
    p.description,
    p.costPrice,
    p.salePrice,
    p.hasVariants ? 1 : 0,
    p.imageUrl ?? null,
    p.labelLine ?? null,
    p.labelSubline ?? null,
    p.styleCode ?? null,
    p.sizeRange ?? null,
    p.materialUpper ?? null,
    p.materialLining ?? null,
    p.materialSole ?? null,
    p.modelCode ?? null,
    p.internalCode ?? null,
    p.externalId,
    p.externalType,
    p.meta
  )
  return p.id
}

const PRODUCT_COLS = `p.id, p.sku, p.barcode, p.name, p.sale_price as salePrice, p.cost_price as costPrice,
  p.tax_rate as taxRate, p.track_inventory as trackInventory, p.has_variants as hasVariants, p.image_url as imageUrl,
  p.label_line as labelLine, p.label_subline as labelSubline, p.style_code as styleCode, p.size_range as sizeRange,
  p.material_upper as materialUpper, p.material_lining as materialLining, p.material_sole as materialSole,
  p.model_code as modelCode, p.internal_code as internalCode,
  IFNULL(p.is_clearance, 0) as isClearance, p.clearance_price as clearancePrice, p.meta`

export function listProducts(params: {
  tenantId: string
  q?: string
  warehouseId?: string
  limit?: number
  offset?: number
}): CatalogProductRow[] {
  const db = getDb()
  const q = (params.q || '').trim()
  const like = `%${q}%`
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200)
  const offset = Math.max(params.offset ?? 0, 0)
  const qtyCols = params.warehouseId
    ? `(SELECT IFNULL(SUM(i.quantity_on_hand),0) FROM inventory i WHERE i.tenant_id=p.tenant_id AND i.product_id=p.id AND i.warehouse_id=?) as quantityOnHand,
       (SELECT IFNULL(SUM(i.quantity_available),0) FROM inventory i WHERE i.tenant_id=p.tenant_id AND i.product_id=p.id AND i.warehouse_id=?) as quantityAvailable`
    : 'NULL as quantityOnHand, NULL as quantityAvailable'
  const where = q
    ? `p.tenant_id = ? AND p.is_active = 1 AND (p.sku LIKE ? OR p.name LIKE ? OR IFNULL(p.barcode,'') LIKE ? OR IFNULL(p.style_code,'') LIKE ? OR IFNULL(p.internal_code,'') LIKE ?)`
    : 'p.tenant_id = ? AND p.is_active = 1'
  const args: unknown[] = []
  if (params.warehouseId) args.push(params.warehouseId, params.warehouseId)
  args.push(params.tenantId)
  if (q) args.push(like, like, like, like, like)
  args.push(limit, offset)
  return db
    .prepare(
      `SELECT ${PRODUCT_COLS}, ${qtyCols}
       FROM products p
       WHERE ${where}
       ORDER BY p.name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...args) as CatalogProductRow[]
}

export function getProductById(params: { tenantId: string; id: string; warehouseId?: string }) {
  const db = getDb()
  const qtyCols = params.warehouseId
    ? `(SELECT IFNULL(SUM(i.quantity_on_hand),0) FROM inventory i WHERE i.tenant_id=p.tenant_id AND i.product_id=p.id AND i.warehouse_id=?) as quantityOnHand,
       (SELECT IFNULL(SUM(i.quantity_available),0) FROM inventory i WHERE i.tenant_id=p.tenant_id AND i.product_id=p.id AND i.warehouse_id=?) as quantityAvailable`
    : 'NULL as quantityOnHand, NULL as quantityAvailable'
  const args: unknown[] = []
  if (params.warehouseId) args.push(params.warehouseId, params.warehouseId)
  args.push(params.tenantId, params.id)
  const row = db
    .prepare(
      `SELECT ${PRODUCT_COLS}, ${qtyCols}
       FROM products p
       WHERE p.tenant_id = ? AND p.id = ?`
    )
    .get(...args)
  return (row as any) || null
}

/** Guarda (o genera) el código de barras de un producto para imprimir etiquetas. */
export function setProductBarcode(params: { tenantId: string; productId: string; barcode: string }) {
  const db = getDb()
  const clean = (params.barcode || '').trim()
  if (!/^[A-Za-z0-9-]{3,40}$/.test(clean)) {
    throw new Error('El código debe tener de 3 a 40 caracteres (letras, números o guiones)')
  }
  const dupe = db
    .prepare('SELECT id FROM products WHERE tenant_id=? AND barcode=? AND id<>?')
    .get(params.tenantId, clean, params.productId) as { id: string } | undefined
  if (dupe) throw new Error('Ese código de barras ya está asignado a otro producto')
  const res = db
    .prepare(
      `UPDATE products SET barcode=?, updated_at=datetime('now','utc'), version=version+1
       WHERE tenant_id=? AND id=?`
    )
    .run(clean, params.tenantId, params.productId)
  if (res.changes === 0) throw new Error('Producto no encontrado')
  return { ok: true, productId: params.productId, barcode: clean }
}

/** Campos que se imprimen en la etiqueta de calzado (nivel producto). */
export type ProductLabelInput = {
  tenantId: string
  productId: string
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
  barcode?: string | null
}

/** Guarda los datos de la plantilla de etiqueta (línea, materiales, códigos...). */
export function saveProductLabel(p: ProductLabelInput) {
  const db = getDb()
  const clean = (v?: string | null): string | null => {
    const s = (v ?? '').toString().trim()
    return s ? s : null
  }
  const res = db
    .prepare(
      `UPDATE products SET label_line=?, label_subline=?, style_code=?, size_range=?,
         material_upper=?, material_lining=?, material_sole=COALESCE(?, material_sole), model_code=?, internal_code=?,
         barcode=COALESCE(?, barcode),
         updated_at=datetime('now','utc'), version=version+1
       WHERE tenant_id=? AND id=?`
    )
    .run(
      clean(p.labelLine),
      clean(p.labelSubline),
      clean(p.styleCode),
      clean(p.sizeRange),
      clean(p.materialUpper),
      clean(p.materialLining),
      clean(p.materialSole),
      clean(p.modelCode),
      clean(p.internalCode),
      p.barcode === undefined ? null : clean(p.barcode),
      p.tenantId,
      p.productId
    )
  if (res.changes === 0) throw new Error('Producto no encontrado')
  return { ok: true, productId: p.productId }
}

/** Configura o quita un producto en estado de Remate / Rebaja con precio castigado. */
export function toggleProductClearance(params: {
  tenantId: string
  productId: string
  isClearance: boolean
  clearancePrice?: number | null
}) {
  const db = getDb()
  const isClearance = params.isClearance ? 1 : 0
  const price = params.clearancePrice != null && Number(params.clearancePrice) > 0 ? Number(params.clearancePrice) : null

  const res = db
    .prepare(
      `UPDATE products
       SET is_clearance = ?,
           clearance_price = CASE WHEN ? = 1 THEN COALESCE(?, clearance_price, sale_price) ELSE NULL END,
           updated_at = datetime('now','utc'),
           version = version + 1
       WHERE tenant_id = ? AND id = ?`
    )
    .run(isClearance, isClearance, price, params.tenantId, params.productId)

  if (res.changes === 0) throw new Error('Producto no encontrado')
  return getProductById({ tenantId: params.tenantId, id: params.productId })
}

/**
 * Actualiza exhaustivamente las características generales, técnicas y comerciales de un producto
 * incluyendo imágenes, precios, códigos de barra y especificaciones de calzado / insumos.
 */
export function updateProductDetails(params: {
  tenantId: string
  productId: string
  name?: string
  description?: string | null
  sku?: string
  barcode?: string | null
  salePrice?: number
  costPrice?: number
  taxRate?: number
  imageUrl?: string | null
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
  location?: string | null
  warehouseId?: string
}) {
  const db = getDb()
  const clean = (v?: string | null): string | null => {
    if (v === undefined) return null
    const s = (v ?? '').toString().trim()
    return s ? s : null
  }

  // Verificar producto existente
  const existing = db
    .prepare('SELECT id, sku, name, sale_price, cost_price, barcode, image_url FROM products WHERE tenant_id = ? AND id = ?')
    .get(params.tenantId, params.productId) as any
  if (!existing) throw new Error('Producto no encontrado')

  // Si cambia SKU, verificar unicidad
  if (params.sku && params.sku.trim() !== existing.sku) {
    const dup = db
      .prepare('SELECT id FROM products WHERE tenant_id = ? AND sku = ? AND id <> ?')
      .get(params.tenantId, params.sku.trim(), params.productId)
    if (dup) throw new Error(`El SKU "${params.sku.trim()}" ya está registrado en otro producto`)
  }

  db.prepare(
    `UPDATE products
     SET name = COALESCE(?, name),
         description = CASE WHEN ? = 1 THEN ? ELSE description END,
         sku = COALESCE(?, sku),
         barcode = CASE WHEN ? = 1 THEN ? ELSE barcode END,
         sale_price = COALESCE(?, sale_price),
         cost_price = COALESCE(?, cost_price),
         tax_rate = COALESCE(?, tax_rate),
         image_url = CASE WHEN ? = 1 THEN ? ELSE image_url END,
         label_line = CASE WHEN ? = 1 THEN ? ELSE label_line END,
         label_subline = CASE WHEN ? = 1 THEN ? ELSE label_subline END,
         style_code = CASE WHEN ? = 1 THEN ? ELSE style_code END,
         size_range = CASE WHEN ? = 1 THEN ? ELSE size_range END,
         material_upper = CASE WHEN ? = 1 THEN ? ELSE material_upper END,
         material_lining = CASE WHEN ? = 1 THEN ? ELSE material_lining END,
         material_sole = CASE WHEN ? = 1 THEN ? ELSE material_sole END,
         model_code = CASE WHEN ? = 1 THEN ? ELSE model_code END,
         internal_code = CASE WHEN ? = 1 THEN ? ELSE internal_code END,
         updated_at = datetime('now','utc'),
         version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(
    clean(params.name),
    params.description !== undefined ? 1 : 0,
    clean(params.description),
    clean(params.sku),
    params.barcode !== undefined ? 1 : 0,
    clean(params.barcode),
    params.salePrice != null ? Number(params.salePrice) : null,
    params.costPrice != null ? Number(params.costPrice) : null,
    params.taxRate != null ? Number(params.taxRate) : null,
    params.imageUrl !== undefined ? 1 : 0,
    clean(params.imageUrl),
    params.labelLine !== undefined ? 1 : 0,
    clean(params.labelLine),
    params.labelSubline !== undefined ? 1 : 0,
    clean(params.labelSubline),
    params.styleCode !== undefined ? 1 : 0,
    clean(params.styleCode),
    params.sizeRange !== undefined ? 1 : 0,
    clean(params.sizeRange),
    params.materialUpper !== undefined ? 1 : 0,
    clean(params.materialUpper),
    params.materialLining !== undefined ? 1 : 0,
    clean(params.materialLining),
    params.materialSole !== undefined ? 1 : 0,
    clean(params.materialSole),
    params.modelCode !== undefined ? 1 : 0,
    clean(params.modelCode),
    params.internalCode !== undefined ? 1 : 0,
    clean(params.internalCode),
    params.tenantId,
    params.productId
  )

  // Si se envió ubicación de almacén
  if (params.location !== undefined && params.warehouseId) {
    db.prepare(
      `UPDATE inventory
       SET location = ?,
           last_movement_at = datetime('now','utc')
       WHERE tenant_id = ? AND product_id = ? AND warehouse_id = ?`
    ).run(clean(params.location), params.tenantId, params.productId, params.warehouseId)
  }

  return {
    ok: true,
    productId: params.productId,
    product: getProductById({ tenantId: params.tenantId, id: params.productId, warehouseId: params.warehouseId })
  }
}

/**
 * Sincroniza en lote las URLs de imágenes de los productos con el bucket del Servidor Propio
 * emparejando por SKU / Código de Modelo (ej: MOD.9239.png).
 */
export function syncBucketImages(params: {
  tenantId: string
  bucketBaseUrl?: string
}) {
  const db = getDb()
  const base = (
    params.bucketBaseUrl ||
    getOwnServerUrls().bucketBaseUrl ||
    'http://100.87.226.30:4580/botas/'
  ).trim()
  const slashBase = base.endsWith('/') ? base : `${base}/`

  const products = db
    .prepare('SELECT id, sku, name, model_code, style_code, image_url FROM products WHERE tenant_id = ?')
    .all(params.tenantId) as any[]

  let matchedCount = 0

  const updateStmt = db.prepare(
    `UPDATE products
     SET image_url = ?,
         updated_at = datetime('now','utc'),
         version = version + 1
     WHERE tenant_id = ? AND id = ?`
  )

  const transaction = db.transaction((rows: any[]) => {
    for (const p of rows) {
      const sku = (p.sku || '').trim()
      const name = (p.name || '').trim()
      const mCode = (p.model_code || '').trim()
      let candidateFile: string | null = null

      if (sku.startsWith('MOD.') || sku.startsWith('MOD-')) {
        candidateFile = `${sku}.png`
      } else if (mCode) {
        candidateFile = mCode.startsWith('MOD.') ? `${mCode}.png` : `MOD.${mCode}.png`
      } else {
        const match =
          name.match(/MOD\.?\s*(\d+)/i) ||
          sku.match(/(\d{4})/) ||
          name.match(/(\d{4})/)
        if (match) {
          candidateFile = `MOD.${match[1]}.png`
        }
      }

      if (candidateFile) {
        const fullUrl = `${slashBase}${candidateFile}`
        updateStmt.run(fullUrl, params.tenantId, p.id)
        matchedCount++
      }
    }
  })

  transaction(products)

  return {
    ok: true,
    matchedCount,
    totalCount: products.length,
    bucketBaseUrl: slashBase,
    message: `Se sincronizaron con éxito ${matchedCount} de ${products.length} productos con las imágenes del bucket.`
  }
}
