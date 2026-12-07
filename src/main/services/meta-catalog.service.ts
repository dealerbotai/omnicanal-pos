import { getDb } from '../db/client'

export type MetaCatalogItemPreview = {
  id: string
  title: string
  price: string
  salePrice: string
  availability: string
  size: string
  color: string
  material: string
  itemGroupId: string
}

export type MetaCatalogGenerateResult = {
  csv: string
  rowCount: number
  previewRows: MetaCatalogItemPreview[]
  filename: string
}

/**
 * Generador de Feed de Catálogo Oficial para Meta Commerce (Facebook & Instagram Shopping).
 * Cumple con la especificación estricta de Meta Commerce Manager para calzado, calzado deportivo y moda.
 */
export function generateMetaCatalogCsv(params: {
  tenantId: string
  warehouseId?: string | null
  storeBaseUrl?: string | null
  brandName?: string | null
  currency?: string | null
}): MetaCatalogGenerateResult {
  const db = getDb()
  const baseUrl = (params.storeBaseUrl || 'https://eskinboots.com').replace(/\/+$/, '')
  const brand = params.brandName || 'Eskinboots'
  const currency = params.currency || 'MXN'

  // Consulta de productos activos con sus variantes e inventario
  let query = `
    SELECT 
      p.id as productId,
      p.name as productName,
      p.sku as productSku,
      p.barcode as productBarcode,
      p.description as productDescription,
      p.sale_price as salePrice,
      p.is_clearance as isClearance,
      p.clearance_price as clearancePrice,
      p.style_code as styleCode,
      p.model_code as modelCode,
      p.material_upper as materialUpper,
      p.image_url as imageUrl,
      v.id as variantId,
      v.sku as variantSku,
      v.size as variantSize,
      v.color as variantColor,
      v.price_override as variantPriceOverride,
      IFNULL(inv.quantity_available, 0) as quantityAvailable
    FROM products p
    LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active = 1
    LEFT JOIN (
      SELECT product_id, variant_id, SUM(quantity_available) as quantity_available
      FROM inventory
      WHERE tenant_id = ?
  `
  const args: any[] = [params.tenantId]

  if (params.warehouseId && params.warehouseId !== 'all') {
    query += ` AND warehouse_id = ?`
    args.push(params.warehouseId)
  }

  query += `
      GROUP BY product_id, variant_id
    ) inv ON inv.product_id = p.id AND (inv.variant_id = IFNULL(v.id, '') OR inv.variant_id = '')
    WHERE p.tenant_id = ? AND p.is_active = 1
    ORDER BY p.name ASC, v.size ASC
  `
  args.push(params.tenantId)

  const rows = db.prepare(query).all(...args) as any[]

  // Encabezados estándar de Meta Commerce Manager
  const headers = [
    'id',
    'title',
    'description',
    'availability',
    'condition',
    'price',
    'sale_price',
    'link',
    'image_link',
    'brand',
    'google_product_category',
    'fb_product_category',
    'size',
    'color',
    'gender',
    'age_group',
    'material',
    'item_group_id'
  ]

  const csvRows: string[] = [headers.join(',')]
  const previewRows: MetaCatalogItemPreview[] = []

  function escapeCsv(val: any): string {
    if (val == null) return ''
    const str = String(val).replace(/"/g, '""').trim()
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str}"`
    }
    return str
  }

  for (const r of rows) {
    const id = r.variantSku || (r.variantSize ? `${r.productSku}-${r.variantSize}` : r.productSku)
    const itemGroupId = r.productSku || r.productId

    // Título descriptivo con talla y color si aplica
    let title = r.productName
    if (r.variantColor && r.variantSize) {
      title = `${r.productName} - Color ${r.variantColor} - Talla ${r.variantSize}`
    } else if (r.variantSize) {
      title = `${r.productName} - Talla ${r.variantSize}`
    }

    const description = r.productDescription || `${r.productName}. Fabricado con materiales de calidad ${r.materialUpper || '100% piel legítima'}. Estilo ${r.styleCode || r.productSku}.`
    const availability = (r.quantityAvailable > 0) ? 'in stock' : 'out of stock'
    const condition = 'new'

    // Precios: regular y precio de remate castigado
    const basePrice = Number(r.variantPriceOverride || r.salePrice || 0)
    const priceStr = `${basePrice.toFixed(2)} ${currency}`

    let salePriceStr = ''
    if (Number(r.isClearance) === 1 && r.clearancePrice != null) {
      salePriceStr = `${Number(r.clearancePrice).toFixed(2)} ${currency}`
    }

    // Enlaces de producto e imagen
    const productSlug = (r.productSku || r.productId).toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const link = `${baseUrl}/productos/${productSlug}`
    const imageLink = r.imageUrl || `${baseUrl}/images/products/${productSlug}.jpg`

    const size = r.variantSize || ''
    const color = r.variantColor || 'Único'
    const material = r.materialUpper || 'Piel Vacuno'
    const googleCategory = '187' // Apparel & Accessories > Shoes
    const fbCategory = '1604' // Calzado

    const rowValues = [
      escapeCsv(id),
      escapeCsv(title),
      escapeCsv(description),
      escapeCsv(availability),
      escapeCsv(condition),
      escapeCsv(priceStr),
      escapeCsv(salePriceStr),
      escapeCsv(link),
      escapeCsv(imageLink),
      escapeCsv(brand),
      escapeCsv(googleCategory),
      escapeCsv(fbCategory),
      escapeCsv(size),
      escapeCsv(color),
      escapeCsv('unisex'),
      escapeCsv('adult'),
      escapeCsv(material),
      escapeCsv(itemGroupId)
    ]

    csvRows.push(rowValues.join(','))

    if (previewRows.length < 15) {
      previewRows.push({
        id,
        title,
        price: priceStr,
        salePrice: salePriceStr,
        availability,
        size,
        color,
        material,
        itemGroupId
      })
    }
  }

  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `catalogo-meta-commerce-${dateStr}.csv`

  return {
    csv: csvRows.join('\r\n'),
    rowCount: rows.length,
    previewRows,
    filename
  }
}
