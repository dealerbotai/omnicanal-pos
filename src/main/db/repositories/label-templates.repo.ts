import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import type {
  LabelElement,
  DynamicQueryConfig,
  LabelTemplateRecord,
  DynamicLabelQueryResultRow
} from '@shared/types/labels.types'

export type { LabelElement, DynamicQueryConfig, LabelTemplateRecord, DynamicLabelQueryResultRow }


/** Plantillas predeterminadas de fábrica con diseño profesional para calzado y retail */
export function getDefaultPresetTemplates(tenantId: string): Omit<LabelTemplateRecord, 'createdAt' | 'updatedAt'>[] {
  return [
    {
      id: `preset-calzado-50x30-${tenantId}`,
      tenantId,
      name: 'Calzado Eskinboots Oficial (50 × 30 mm)',
      description: 'Plantilla técnica estándar para calzado: estilo destacado, corrida de tallas, materiales de piel, talla grande, código de barras Code-128 y bloque negro vertical.',
      widthMm: 50,
      heightMm: 30,
      orientation: 'landscape',
      isDefault: 1,
      elementsJson: JSON.stringify([
        // Bloque negro vertical a la derecha para código interno
        {
          id: 'el-inv-1',
          type: 'inverted_block',
          name: 'Bloque Código Interno',
          x: 43.5,
          y: 0.5,
          width: 6,
          height: 29,
          backgroundColor: '#000000',
          borderRadius: 0.6,
          field: 'internalCode',
          staticText: '12815',
          fontFamily: 'Impact',
          fontSize: 9,
          fontWeight: 'bold',
          textAlign: 'center',
          invertedTextColor: '#ffffff',
          rotation: 90
        },
        // Línea técnica y sublínea (arriba izquierda)
        {
          id: 'el-txt-line',
          type: 'text',
          name: 'Línea de Calzado',
          x: 1.5,
          y: 1,
          width: 25,
          height: 3.5,
          field: 'labelLine',
          staticText: 'PIEL CANELA',
          fontFamily: 'Arial',
          fontSize: 7.5,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#000000'
        },
        {
          id: 'el-txt-subline',
          type: 'text',
          name: 'Sublínea / Modelo',
          x: 1.5,
          y: 4.5,
          width: 25,
          height: 3.2,
          field: 'labelSubline',
          staticText: 'DESCANSO CASUAL',
          fontFamily: 'Arial',
          fontSize: 6.5,
          fontWeight: 'normal',
          textAlign: 'left',
          color: '#333333'
        },
        // Código de Estilo destacado
        {
          id: 'el-txt-style',
          type: 'text',
          name: 'Código Estilo',
          x: 27,
          y: 1,
          width: 15,
          height: 6,
          field: 'styleCode',
          staticText: '3954',
          fontFamily: 'Impact',
          fontSize: 14,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#000000'
        },
        // Línea divisoria superior
        {
          id: 'el-line-1',
          type: 'line',
          name: 'Separador Superior',
          x: 1.5,
          y: 8,
          width: 40.5,
          height: 0.3,
          borderColor: '#000000',
          borderWidth: 0.3
        },
        // Materiales
        {
          id: 'el-txt-mat-upper',
          type: 'text',
          name: 'Material Corte',
          x: 1.5,
          y: 9,
          width: 24,
          height: 2.8,
          field: 'materialUpper',
          prefix: 'Corte: ',
          staticText: 'C/ Piel Borrego',
          fontFamily: 'Arial',
          fontSize: 5.5,
          textAlign: 'left',
          color: '#111111'
        },
        {
          id: 'el-txt-mat-lining',
          type: 'text',
          name: 'Material Forro',
          x: 1.5,
          y: 11.8,
          width: 24,
          height: 2.8,
          field: 'materialLining',
          prefix: 'Forro: ',
          staticText: 'S/ PU Transpirable',
          fontFamily: 'Arial',
          fontSize: 5.5,
          textAlign: 'left',
          color: '#111111'
        },
        {
          id: 'el-txt-color',
          type: 'text',
          name: 'Color',
          x: 1.5,
          y: 14.6,
          width: 24,
          height: 3,
          field: 'color',
          prefix: 'Color: ',
          staticText: 'NEGRO',
          fontFamily: 'Arial',
          fontSize: 6,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#000000'
        },
        // Talla Gigante (centro-derecha)
        {
          id: 'el-txt-size',
          type: 'text',
          name: 'Talla Destacada',
          x: 27,
          y: 9.5,
          width: 15,
          height: 9,
          field: 'size',
          prefix: 'T: ',
          staticText: '27.5',
          fontFamily: 'Impact',
          fontSize: 18,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#000000'
        },
        // Código de Barras (inferior)
        {
          id: 'el-bar-1',
          type: 'barcode',
          name: 'Código de Barras Code-128',
          x: 1.5,
          y: 19.5,
          width: 40.5,
          height: 7,
          field: 'barcode',
          staticText: '1C2779R8S4',
          barcodeType: 'code128',
          showHumanReadable: true,
          color: '#000000'
        },
        // Precio o modelo pequeño abajo
        {
          id: 'el-txt-model',
          type: 'text',
          name: 'Modelo Técnico',
          x: 1.5,
          y: 27.2,
          width: 22,
          height: 2.3,
          field: 'modelCode',
          staticText: '1C2779-019',
          fontFamily: 'Courier New',
          fontSize: 5,
          textAlign: 'left',
          color: '#444444'
        },
        {
          id: 'el-txt-price',
          type: 'text',
          name: 'Precio de Venta',
          x: 24,
          y: 26.8,
          width: 18,
          height: 2.7,
          field: 'effectivePrice',
          prefix: '$ ',
          suffix: ' MXN',
          staticText: '1,299.00',
          fontFamily: 'Arial',
          fontSize: 6.5,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#000000'
        }
      ]),
      queryConfigJson: JSON.stringify({
        warehouseId: 'all',
        clearanceFilter: 'all',
        stockFilter: 'all',
        sortBy: 'name_asc',
        limit: 100
      })
    },
    {
      id: `preset-remate-50x30-${tenantId}`,
      tenantId,
      name: 'Etiqueta de Remate / Liquidación (50 × 30 mm)',
      description: 'Especial para productos castigados con badge destacado [REMATE], precio anterior tachado, precio final en grande y código de barras.',
      widthMm: 50,
      heightMm: 30,
      orientation: 'landscape',
      isDefault: 0,
      elementsJson: JSON.stringify([
        // Badge REMATE rojo superior
        {
          id: 'el-badge-rem',
          type: 'badge',
          name: 'Cinta Remate',
          x: 1.5,
          y: 1,
          width: 22,
          height: 5,
          staticText: '★ REMATE FINAL ★',
          badgeTone: 'danger',
          fontFamily: 'Arial',
          fontSize: 7.5,
          fontWeight: 'bold',
          textAlign: 'center',
          color: '#ffffff',
          backgroundColor: '#dc2626',
          borderRadius: 0.8
        },
        // SKU y Talla
        {
          id: 'el-txt-sku',
          type: 'text',
          name: 'SKU y Talla',
          x: 25,
          y: 1.2,
          width: 23.5,
          height: 4.5,
          field: 'sku',
          staticText: 'BOT-3954-T27',
          fontFamily: 'Courier New',
          fontSize: 7,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#111111'
        },
        // Nombre del Producto
        {
          id: 'el-txt-pname',
          type: 'text',
          name: 'Nombre del Producto',
          x: 1.5,
          y: 7,
          width: 47,
          height: 3.5,
          field: 'productName',
          staticText: 'Bota Casual Piel Canela',
          fontFamily: 'Arial',
          fontSize: 7.5,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#000000'
        },
        // Precio Regular (Tachado en visual)
        {
          id: 'el-txt-orig-price',
          type: 'text',
          name: 'Precio Antes',
          x: 1.5,
          y: 11.5,
          width: 22,
          height: 3.5,
          field: 'salePrice',
          prefix: 'Antes: $',
          staticText: '1,399.00',
          fontFamily: 'Arial',
          fontSize: 7,
          textAlign: 'left',
          color: '#666666'
        },
        // Precio Castigado de Remate (GIGANTE)
        {
          id: 'el-txt-rem-price',
          type: 'text',
          name: 'Precio Liquidación',
          x: 24,
          y: 11,
          width: 24.5,
          height: 7.5,
          field: 'effectivePrice',
          prefix: '$',
          suffix: '',
          staticText: '499.00',
          fontFamily: 'Impact',
          fontSize: 16,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#dc2626'
        },
        // Código de barras
        {
          id: 'el-rem-barcode',
          type: 'barcode',
          name: 'Código de Barras',
          x: 2,
          y: 19.5,
          width: 46,
          height: 8.5,
          field: 'barcode',
          staticText: 'REM200984712',
          barcodeType: 'code128',
          showHumanReadable: true,
          color: '#000000'
        }
      ]),
      queryConfigJson: JSON.stringify({
        warehouseId: 'all',
        clearanceFilter: 'clearance_only',
        stockFilter: 'all',
        sortBy: 'price_asc',
        limit: 100
      })
    },
    {
      id: `preset-gondola-100x50-${tenantId}`,
      tenantId,
      name: 'Góndola y Exhibidor de Tienda (100 × 50 mm)',
      description: 'Etiqueta grande para estantería, repisa o caja máster con tipografía amplia para lectura rápida de clientes.',
      widthMm: 100,
      heightMm: 50,
      orientation: 'landscape',
      isDefault: 0,
      elementsJson: JSON.stringify([
        // Recuadro exterior
        {
          id: 'el-rect-border',
          type: 'rect',
          name: 'Marco Exterior',
          x: 1.5,
          y: 1.5,
          width: 97,
          height: 47,
          borderColor: '#000000',
          borderWidth: 0.6,
          borderRadius: 1.5,
          backgroundColor: '#ffffff'
        },
        // Marca
        {
          id: 'el-brand-header',
          type: 'text',
          name: 'Marca Cabecera',
          x: 4,
          y: 3.5,
          width: 40,
          height: 4.5,
          staticText: 'ESKINBOOTS · CALZADO FINO',
          fontFamily: 'Arial',
          fontSize: 7.5,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#444444'
        },
        // Nombre del modelo en grande
        {
          id: 'el-prod-name-big',
          type: 'text',
          name: 'Nombre de Calzado',
          x: 4,
          y: 9,
          width: 58,
          height: 8,
          field: 'productName',
          staticText: 'Bota Chelsea Canela',
          fontFamily: 'Arial',
          fontSize: 14,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#000000'
        },
        // Tallas y Color
        {
          id: 'el-info-details',
          type: 'text',
          name: 'Talla y Color',
          x: 4,
          y: 18,
          width: 58,
          height: 5,
          field: 'size',
          prefix: 'Talla: ',
          staticText: '27.0 · Piel Canela',
          fontFamily: 'Arial',
          fontSize: 9.5,
          fontWeight: 'normal',
          textAlign: 'left',
          color: '#222222'
        },
        // SKU y Almacén
        {
          id: 'el-sku-loc',
          type: 'text',
          name: 'SKU y Sucursal',
          x: 4,
          y: 24,
          width: 58,
          height: 4,
          field: 'sku',
          prefix: 'SKU: ',
          staticText: 'BOT-CHE-CAN-27',
          fontFamily: 'Courier New',
          fontSize: 7.5,
          textAlign: 'left',
          color: '#555555'
        },
        // Precio Gigante a la derecha
        {
          id: 'el-price-box',
          type: 'rect',
          name: 'Caja de Precio',
          x: 64,
          y: 4,
          width: 32,
          height: 22,
          backgroundColor: '#f8fafc',
          borderColor: '#cbd5e1',
          borderWidth: 0.4,
          borderRadius: 1
        },
        {
          id: 'el-price-label',
          type: 'text',
          name: 'Etiqueta Precio',
          x: 66,
          y: 5.5,
          width: 28,
          height: 3,
          staticText: 'PRECIO CONTADO',
          fontFamily: 'Arial',
          fontSize: 6,
          fontWeight: 'bold',
          textAlign: 'center',
          color: '#64748b'
        },
        {
          id: 'el-price-val',
          type: 'text',
          name: 'Valor Precio',
          x: 65,
          y: 10,
          width: 30,
          height: 12,
          field: 'effectivePrice',
          prefix: '$',
          staticText: '1,299',
          fontFamily: 'Impact',
          fontSize: 22,
          fontWeight: 'bold',
          textAlign: 'center',
          color: '#0f172a'
        },
        // Código de barras largo inferior
        {
          id: 'el-bar-big',
          type: 'barcode',
          name: 'Código de Barras EAN / 128',
          x: 4,
          y: 30,
          width: 92,
          height: 16,
          field: 'barcode',
          staticText: '2001928347192',
          barcodeType: 'code128',
          showHumanReadable: true,
          color: '#000000'
        }
      ]),
      queryConfigJson: JSON.stringify({
        warehouseId: 'all',
        clearanceFilter: 'all',
        stockFilter: 'in_stock',
        sortBy: 'name_asc',
        limit: 100
      })
    },
    {
      id: `preset-mini-38x25-${tenantId}`,
      tenantId,
      name: 'Joyería / Accesorios Mini (38 × 25 mm)',
      description: 'Etiqueta compacta para artículos pequeños, carteras, cinturones o calzado infantil.',
      widthMm: 38,
      heightMm: 25,
      orientation: 'landscape',
      isDefault: 0,
      elementsJson: JSON.stringify([
        {
          id: 'el-mini-sku',
          type: 'text',
          name: 'SKU Mini',
          x: 1,
          y: 1,
          width: 22,
          height: 3,
          field: 'sku',
          staticText: 'CIN-PIEL-N36',
          fontFamily: 'Courier New',
          fontSize: 6.5,
          fontWeight: 'bold',
          textAlign: 'left',
          color: '#000000'
        },
        {
          id: 'el-mini-price',
          type: 'text',
          name: 'Precio Mini',
          x: 23,
          y: 1,
          width: 14,
          height: 4,
          field: 'effectivePrice',
          prefix: '$',
          staticText: '350',
          fontFamily: 'Impact',
          fontSize: 9,
          fontWeight: 'bold',
          textAlign: 'right',
          color: '#000000'
        },
        {
          id: 'el-mini-name',
          type: 'text',
          name: 'Nombre Corto',
          x: 1,
          y: 4.8,
          width: 36,
          height: 3,
          field: 'productName',
          staticText: 'Cinturón Piel Vacuno',
          fontFamily: 'Arial',
          fontSize: 6,
          textAlign: 'left',
          color: '#333333'
        },
        {
          id: 'el-mini-bar',
          type: 'barcode',
          name: 'Barcode Mini',
          x: 1,
          y: 8.5,
          width: 36,
          height: 15,
          field: 'barcode',
          staticText: '200847192831',
          barcodeType: 'code128',
          showHumanReadable: true,
          color: '#000000'
        }
      ]),
      queryConfigJson: JSON.stringify({
        warehouseId: 'all',
        clearanceFilter: 'all',
        stockFilter: 'all',
        sortBy: 'sku_asc',
        limit: 100
      })
    }
  ]
}

export function listLabelTemplates(params: { tenantId: string }): LabelTemplateRecord[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, tenant_id as tenantId, name, description, width_mm as widthMm, height_mm as heightMm,
              orientation, is_default as isDefault, elements_json as elementsJson,
              query_config_json as queryConfigJson, created_at as createdAt, updated_at as updatedAt
       FROM label_templates
       WHERE tenant_id=?
       ORDER BY is_default DESC, name ASC`
    )
    .all(params.tenantId) as LabelTemplateRecord[]

  if (rows.length === 0 && params.tenantId === 'eskinboots') {
    // Si no existen plantillas aún para eskinboots, inicializamos los 4 presets oficiales
    const presets = getDefaultPresetTemplates(params.tenantId)
    const insertStmt = db.prepare(
      `INSERT INTO label_templates (id, tenant_id, name, description, width_mm, height_mm, orientation, is_default, elements_json, query_config_json, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )
    for (const p of presets) {
      insertStmt.run(
        p.id,
        p.tenantId,
        p.name,
        p.description,
        p.widthMm,
        p.heightMm,
        p.orientation,
        p.isDefault,
        p.elementsJson,
        p.queryConfigJson
      )
    }
    return listLabelTemplates(params)
  }

  return rows
}

export function getLabelTemplateById(params: { tenantId: string; id: string }): LabelTemplateRecord | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT id, tenant_id as tenantId, name, description, width_mm as widthMm, height_mm as heightMm,
              orientation, is_default as isDefault, elements_json as elementsJson,
              query_config_json as queryConfigJson, created_at as createdAt, updated_at as updatedAt
       FROM label_templates
       WHERE tenant_id=? AND id=?`
    )
    .get(params.tenantId, params.id) as LabelTemplateRecord | undefined
  return row || null
}

export function saveLabelTemplate(params: {
  tenantId: string
  id?: string | null
  name: string
  description?: string | null
  widthMm: number
  heightMm: number
  orientation?: 'landscape' | 'portrait'
  isDefault?: boolean | number
  elementsJson: string
  queryConfigJson: string
}): LabelTemplateRecord {
  const db = getDb()
  const id = params.id && params.id.trim() ? params.id : uuidv4()
  const orientation = params.orientation || 'landscape'
  const isDefault = params.isDefault ? 1 : 0

  if (isDefault) {
    // Solo puede haber un default por tenant
    db.prepare('UPDATE label_templates SET is_default=0 WHERE tenant_id=?').run(params.tenantId)
  }

  const exists = db.prepare('SELECT id FROM label_templates WHERE tenant_id=? AND id=?').get(params.tenantId, id)
  if (exists) {
    db.prepare(
      `UPDATE label_templates
       SET name=?, description=?, width_mm=?, height_mm=?, orientation=?, is_default=?,
           elements_json=?, query_config_json=?, updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=?`
    ).run(
      params.name,
      params.description ?? null,
      params.widthMm,
      params.heightMm,
      orientation,
      isDefault,
      params.elementsJson,
      params.queryConfigJson,
      params.tenantId,
      id
    )
  } else {
    db.prepare(
      `INSERT INTO label_templates (id, tenant_id, name, description, width_mm, height_mm, orientation, is_default, elements_json, query_config_json, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run(
      id,
      params.tenantId,
      params.name,
      params.description ?? null,
      params.widthMm,
      params.heightMm,
      orientation,
      isDefault,
      params.elementsJson,
      params.queryConfigJson
    )
  }

  const updated = getLabelTemplateById({ tenantId: params.tenantId, id })
  if (!updated) throw new Error('Error al guardar la plantilla de etiqueta')
  return updated
}

export function removeLabelTemplate(params: { tenantId: string; id: string }): { ok: boolean } {
  const db = getDb()
  db.prepare('DELETE FROM label_templates WHERE tenant_id=? AND id=?').run(params.tenantId, params.id)
  return { ok: true }
}

/**
 * Motor de Cruce Dinámico por Clics (Visual Query Engine):
 * Cruza de forma segura productos, variantes, inventario y almacenes sin escribir una sola línea de SQL.
 */
export function executeDynamicLabelQuery(params: {
  tenantId: string
  config: DynamicQueryConfig
}): DynamicLabelQueryResultRow[] {
  const db = getDb()
  const cfg = params.config || {}
  const whereClauses: string[] = ['p.tenant_id = ?', 'p.is_active = 1']
  const args: any[] = [params.tenantId]

  // Filtro de Almacén
  const whId = cfg.warehouseId && cfg.warehouseId !== 'all' ? cfg.warehouseId : null

  // Filtro de Remate
  if (cfg.clearanceFilter === 'clearance_only') {
    whereClauses.push('IFNULL(p.is_clearance, 0) = 1')
  } else if (cfg.clearanceFilter === 'regular_only') {
    whereClauses.push('IFNULL(p.is_clearance, 0) = 0')
  }

  // Filtro de Búsqueda de Texto
  if (cfg.searchQuery && cfg.searchQuery.trim()) {
    const q = `%${cfg.searchQuery.trim()}%`
    whereClauses.push(
      '(p.name LIKE ? OR p.sku LIKE ? OR IFNULL(v.sku,"") LIKE ? OR IFNULL(p.barcode,"") LIKE ? OR IFNULL(p.style_code,"") LIKE ? OR IFNULL(p.model_code,"") LIKE ? OR IFNULL(p.internal_code,"") LIKE ? OR IFNULL(v.size,"") LIKE ? OR IFNULL(v.color,"") LIKE ?)'
    )
    args.push(q, q, q, q, q, q, q, q, q)
  }

  // Filtro de Talla
  if (cfg.size && cfg.size !== 'all') {
    whereClauses.push('v.size = ?')
    args.push(cfg.size)
  }

  // Filtro de Color
  if (cfg.color && cfg.color !== 'all') {
    whereClauses.push('v.color = ?')
    args.push(cfg.color)
  }

  // Filtro de Precio
  if (cfg.minPrice != null && cfg.minPrice >= 0) {
    whereClauses.push('COALESCE(CASE WHEN p.is_clearance=1 AND p.clearance_price > 0 THEN p.clearance_price ELSE v.price_override END, p.sale_price) >= ?')
    args.push(cfg.minPrice)
  }
  if (cfg.maxPrice != null && cfg.maxPrice > 0) {
    whereClauses.push('COALESCE(CASE WHEN p.is_clearance=1 AND p.clearance_price > 0 THEN p.clearance_price ELSE v.price_override END, p.sale_price) <= ?')
    args.push(cfg.maxPrice)
  }

  // Filtro de Existencias (Stock)
  if (cfg.stockFilter === 'in_stock') {
    whereClauses.push('IFNULL(i.quantity_available, 0) > 0')
  } else if (cfg.stockFilter === 'out_of_stock') {
    whereClauses.push('IFNULL(i.quantity_available, 0) <= 0')
  }

  // Ordenamiento
  let orderBy = 'p.name ASC, v.size ASC'
  if (cfg.sortBy === 'name_desc') orderBy = 'p.name DESC, v.size ASC'
  else if (cfg.sortBy === 'sku_asc') orderBy = 'COALESCE(v.sku, p.sku) ASC'
  else if (cfg.sortBy === 'size_asc') orderBy = 'v.size ASC, p.name ASC'
  else if (cfg.sortBy === 'price_asc') orderBy = 'effectivePrice ASC'
  else if (cfg.sortBy === 'price_desc') orderBy = 'effectivePrice DESC'
  else if (cfg.sortBy === 'stock_desc') orderBy = 'quantityAvailable DESC'

  const limit = Math.min(Math.max(cfg.limit || 200, 1), 500)

  const invJoin = whId
    ? `LEFT JOIN inventory i ON i.tenant_id = p.tenant_id AND i.product_id = p.id AND IFNULL(i.variant_id, '') = IFNULL(v.id, '') AND i.warehouse_id = ?`
    : `LEFT JOIN (
         SELECT tenant_id, product_id, variant_id,
                warehouse_id,
                SUM(quantity_on_hand) as quantity_on_hand,
                SUM(quantity_available) as quantity_available
         FROM inventory
         GROUP BY tenant_id, product_id, variant_id
       ) i ON i.tenant_id = p.tenant_id AND i.product_id = p.id AND IFNULL(i.variant_id, '') = IFNULL(v.id, '')`

  const whJoin = whId
    ? `LEFT JOIN warehouses w ON w.id = ?`
    : `LEFT JOIN warehouses w ON w.id = i.warehouse_id`

  const joinArgs: any[] = []
  if (whId) {
    joinArgs.push(whId, whId)
  }

  const querySql = `
    SELECT
      (p.id || '::' || IFNULL(v.id, '')) as rowKey,
      p.id as productId,
      v.id as variantId,
      p.name as productName,
      COALESCE(v.sku, p.sku) as sku,
      p.barcode as barcode,
      v.size as size,
      v.color as color,
      p.sale_price as salePrice,
      p.clearance_price as clearancePrice,
      CASE
        WHEN IFNULL(p.is_clearance, 0) = 1 AND p.clearance_price IS NOT NULL AND p.clearance_price > 0 THEN p.clearance_price
        WHEN v.price_override IS NOT NULL AND v.price_override > 0 THEN v.price_override
        ELSE p.sale_price
      END as effectivePrice,
      IFNULL(p.is_clearance, 0) as isClearance,
      IFNULL(i.quantity_on_hand, 0) as quantityOnHand,
      IFNULL(i.quantity_available, 0) as quantityAvailable,
      w.id as warehouseId,
      w.code as warehouseCode,
      w.name as warehouseName,
      p.label_line as labelLine,
      p.label_subline as labelSubline,
      p.style_code as styleCode,
      p.size_range as sizeRange,
      p.material_upper as materialUpper,
      p.material_lining as materialLining,
      p.material_sole as materialSole,
      p.model_code as modelCode,
      p.internal_code as internalCode,
      p.image_url as imageUrl
    FROM products p
    LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active = 1
    ${invJoin}
    ${whJoin}
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT ?
  `

  const allArgs = [...joinArgs, ...args, limit]
  return db.prepare(querySql).all(...allArgs) as DynamicLabelQueryResultRow[]
}
