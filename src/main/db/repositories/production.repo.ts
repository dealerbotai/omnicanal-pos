import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { calculateSupplierInvoiceNet, statusFromBalance } from '../../services/supplier-invoice-netting'
import {
  buildModelConsolidationKey as buildSharedModelKey,
  parseTallasJson,
  resolveNextCardTalonarioFolio
} from '../../../shared/domain/production'
import type {
  CreateProductionMaterialDispatchInput,
  ProductionAnalyticsReport,
  ProductionCardRow,
  ProductionCustomerBreakdownItem,
  ProductionDepartmentStage,
  ProductionMaterialCategory,
  ProductionMaterialDispatchItemRow,
  ProductionMaterialDispatchRow,
  ProductionMaterialPurchaseItemRow,
  ProductionMaterialPurchaseRow,
  ProductionMaterialRequirementItem,
  ProductionMaterialRequirementsReport,
  ProductionMaterialRow,
  ProductionMaterialSupplierRow,
  ProductionMaterialUnit,
  ProductionOrderDetail,
  ProductionOrderItemRow,
  ProductionOrderRow,
  ProductionOrderStatus,
  ProductionScheduleDetail,
  ProductionScheduleRow,
  ProductionStatsSummary,
  ProductionWorkOrderRow,
  SaveProductionMaterialInput,
  SaveProductionMaterialPurchaseInput,
  SaveProductionMaterialSupplierInput,
  SaveProductionOrderInput,
  SaveProductionScheduleInput,
  ProductionSupplierInvoiceRow,
  SaveProductionSupplierInvoiceInput,
  ProductionPieceworkRateRow,
  ProductionPieceworkLogRow,
  ProductionDepartmentProgressRow,
  ProductionPiochaRow,
  SaveProductionPiochaInput
} from '../../../shared/types/pos-api'

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

const nettedSupplierInvoiceTenants = new Set<string>()

function parseTallas(jsonStr?: string | null): Record<string, number> {
  return parseTallasJson(jsonStr)
}

function parseCustomersBreakdown(jsonStr?: string | null): ProductionCustomerBreakdownItem[] {
  if (!jsonStr) return []
  try {
    const arr = JSON.parse(jsonStr)
    if (!Array.isArray(arr)) return []
    return arr
  } catch {
    return []
  }
}

function buildModelConsolidationKey(item: {
  marca?: string
  estilo?: string
  modelo?: string
  color?: string
  material_corte?: string
  material_forro?: string
  material_suela?: string
}): string {
  return buildSharedModelKey({
    marca: item.marca,
    estilo: item.estilo,
    modelo: item.modelo,
    color: item.color,
    materialCorte: item.material_corte,
    materialForro: item.material_forro,
    materialSuela: item.material_suela
  })
}

function nextOrderFolio(db: any, tenantId: string): string {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM production_orders WHERE tenant_id = ?')
    .get(tenantId) as any
  let n = (row?.c || 0) + 1
  let folio = `PED-PROD-${String(n).padStart(4, '0')}`
  while (
    db
      .prepare('SELECT 1 FROM production_orders WHERE tenant_id = ? AND order_folio = ?')
      .get(tenantId, folio)
  ) {
    n++
    folio = `PED-PROD-${String(n).padStart(4, '0')}`
  }
  return folio
}

function nextWorkOrderFolio(db: any, tenantId: string, weekNumber: number, year: number): string {
  const yrShort = String(year).slice(-2)
  const wkStr = String(weekNumber).padStart(2, '0')
  const prefix = `OP-${yrShort}S${wkStr}-`
  const row = db
    .prepare(
      'SELECT COUNT(*) as c FROM production_work_orders WHERE tenant_id = ? AND work_order_folio LIKE ?'
    )
    .get(tenantId, `${prefix}%`) as any
  let n = (row?.c || 0) + 1
  let folio = `${prefix}${String(n).padStart(3, '0')}`
  while (
    db
      .prepare(
        'SELECT 1 FROM production_work_orders WHERE tenant_id = ? AND work_order_folio = ?'
      )
      .get(tenantId, folio)
  ) {
    n++
    folio = `${prefix}${String(n).padStart(3, '0')}`
  }
  return folio
}

function nextCardFolio(db: any, tenantId: string, scheduleId?: string): string {
  // En planta de calzado, los talonarios físicos de foliajes van del 0 al 999.
  // Se pueden repetir a lo largo de las semanas, pero nunca duplicados en la misma semana de producción.
  const occupiedInWeek = new Set<number>()
  if (scheduleId) {
    const rows = db
      .prepare(
        "SELECT CAST(folio AS INTEGER) as fNum FROM production_cards WHERE tenant_id = ? AND schedule_id = ? AND folio GLOB '[0-9]*'"
      )
      .all(tenantId, scheduleId) as Array<{ fNum: number }>
    for (const r of rows) {
      if (r.fNum >= 0 && r.fNum <= 999) {
        occupiedInWeek.add(r.fNum)
      }
    }
  }

  const lastRow = db
    .prepare(
      "SELECT CAST(folio AS INTEGER) as fNum FROM production_cards WHERE tenant_id = ? AND folio GLOB '[0-9]*' ORDER BY created_at DESC LIMIT 1"
    )
    .get(tenantId) as { fNum: number } | undefined

  return resolveNextCardTalonarioFolio(occupiedInWeek, lastRow?.fNum)
}

interface CardLinkInfo {
  cardId: string
  cardFolio: string
  cardStage: string
  itemScheduleId: string | null
  itemWeekCode: string | null
}

interface TenantCardLookup {
  cardsByOrderId: Map<string, Set<string>>
  cardByOrderItemId: Map<string, CardLinkInfo>
}

function buildTenantCardLookup(db: any, tenantId: string): TenantCardLookup {
  const cardsByOrderId = new Map<string, Set<string>>()
  const cardByOrderItemId = new Map<string, CardLinkInfo>()

  const addOrderCard = (orderId: string | null | undefined, cardId: string) => {
    if (!orderId) return
    let set = cardsByOrderId.get(orderId)
    if (!set) {
      set = new Set<string>()
      cardsByOrderId.set(orderId, set)
    }
    set.add(cardId)
  }

  const cardRows = db
    .prepare(
      `SELECT
         c.id,
         c.folio,
         c.current_stage as currentStage,
         c.schedule_id as scheduleId,
         s.week_code as weekCode,
         c.production_order_id as productionOrderId,
         c.order_item_id as orderItemId,
         c.customers_breakdown_json as customersBreakdownJson
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.tenant_id = c.tenant_id AND s.id = c.schedule_id
       WHERE c.tenant_id = ?`
    )
    .all(tenantId) as Array<{
    id: string
    folio: string
    currentStage: string
    scheduleId: string | null
    weekCode: string | null
    productionOrderId: string | null
    orderItemId: string | null
    customersBreakdownJson: string | null
  }>

  for (const c of cardRows) {
    const linkInfo: CardLinkInfo = {
      cardId: c.id,
      cardFolio: c.folio,
      cardStage: c.currentStage,
      itemScheduleId: c.scheduleId || null,
      itemWeekCode: c.weekCode || null
    }

    addOrderCard(c.productionOrderId, c.id)
    if (c.orderItemId && !cardByOrderItemId.has(c.orderItemId)) {
      cardByOrderItemId.set(c.orderItemId, linkInfo)
    }

    if (c.customersBreakdownJson && c.customersBreakdownJson !== '[]') {
      const breakdown = parseCustomersBreakdown(c.customersBreakdownJson)
      for (const entry of breakdown) {
        addOrderCard(entry.orderId, c.id)
        if (entry.orderItemId && !cardByOrderItemId.has(entry.orderItemId)) {
          cardByOrderItemId.set(entry.orderItemId, linkInfo)
        }
      }
    }
  }

  return { cardsByOrderId, cardByOrderItemId }
}

const ORDER_BASE_SELECT = `
  SELECT
    o.id,
    o.tenant_id as tenantId,
    o.order_folio as orderFolio,
    o.customer_id as customerId,
    o.customer_name as customerName,
    o.customer_city as customerCity,
    o.customer_phone as customerPhone,
    o.schedule_id as scheduleId,
    s.week_code as scheduleCode,
    s.label as scheduleLabel,
    o.priority,
    o.status,
    o.total_lotes as totalLotes,
    o.total_pairs as totalPairs,
    o.total_amount as totalAmount,
    o.promised_date as promisedDate,
    o.notes,
    0 as cardsCount,
    o.created_at as createdAt,
    o.updated_at as updatedAt
  FROM production_orders o
  LEFT JOIN production_schedules s ON s.id = o.schedule_id AND s.tenant_id = o.tenant_id
`

function loadOrderItems(
  db: any,
  tenantId: string,
  orderId: string,
  prebuiltLookup?: TenantCardLookup
): ProductionOrderItemRow[] {
  const lookup = prebuiltLookup ?? buildTenantCardLookup(db, tenantId)
  const rows = db
    .prepare(
      `SELECT
         i.id,
         i.tenant_id as tenantId,
         i.production_order_id as productionOrderId,
         i.line_number as lineNumber,
         i.product_id as productId,
         i.marca,
         i.modelo,
         i.estilo,
         i.color,
         i.material_corte as materialCorte,
         i.material_forro as materialForro,
         i.material_suela as materialSuela,
         i.horma,
         i.corrida,
         i.lotes_count as lotesCount,
         i.tallas_json as tallasJson,
         i.pairs_per_lote as pairsPerLote,
         i.total_pairs as totalPairs,
         i.unit_price as unitPrice,
         i.subtotal,
         i.notes
       FROM production_order_items i
       WHERE i.tenant_id = ? AND i.production_order_id = ?
       ORDER BY i.line_number ASC`
    )
    .all(tenantId, orderId) as any[]

  return rows.map((r) => {
    const linked = lookup.cardByOrderItemId.get(r.id)
    return {
      ...r,
      tallas: parseTallas(r.tallasJson),
      cardId: linked?.cardId || null,
      cardFolio: linked?.cardFolio || null,
      cardStage: linked?.cardStage || null,
      itemScheduleId: linked?.itemScheduleId || null,
      itemWeekCode: linked?.itemWeekCode || null
    }
  })
}

export function listProductionOrders(params: {
  tenantId: string
  customerId?: string
  scheduleId?: string
  status?: string
  q?: string
  limit?: number
}): ProductionOrderRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 150, 1), 300)
  const where: string[] = ['o.tenant_id = ?']
  const args: unknown[] = [params.tenantId]

  if (params.customerId) {
    where.push('o.customer_id = ?')
    args.push(params.customerId)
  }
  if (params.scheduleId === 'unscheduled') {
    where.push('o.schedule_id IS NULL')
  } else if (params.scheduleId) {
    where.push('o.schedule_id = ?')
    args.push(params.scheduleId)
  }
  if (params.status) {
    where.push('o.status = ?')
    args.push(params.status)
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push(
      `(o.order_folio LIKE ? OR o.customer_name LIKE ? OR EXISTS (
        SELECT 1 FROM production_order_items i
        WHERE i.production_order_id = o.id AND i.tenant_id = o.tenant_id
          AND (i.estilo LIKE ? OR i.modelo LIKE ? OR i.material_corte LIKE ? OR i.material_suela LIKE ?)
      ))`
    )
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }
  args.push(limit)

  const orders = db
    .prepare(
      `${ORDER_BASE_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY
         CASE o.priority WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END ASC,
         o.created_at DESC
       LIMIT ?`
    )
    .all(...args) as ProductionOrderRow[]

  if (orders.length === 0) return orders
  const lookup = buildTenantCardLookup(db, params.tenantId)
  for (const o of orders) {
    o.cardsCount = lookup.cardsByOrderId.get(o.id)?.size ?? 0
  }
  return orders
}

export function getProductionOrderById(params: {
  tenantId: string
  id: string
}): ProductionOrderDetail | null {
  const db = getDb()
  const order = db
    .prepare(`${ORDER_BASE_SELECT} WHERE o.tenant_id = ? AND o.id = ?`)
    .get(params.tenantId, params.id) as ProductionOrderRow | undefined
  if (!order) return null
  const lookup = buildTenantCardLookup(db, params.tenantId)
  order.cardsCount = lookup.cardsByOrderId.get(order.id)?.size ?? 0
  const items = loadOrderItems(db, params.tenantId, order.id, lookup)
  return {
    ...order,
    items
  }
}

/**
 * CONSOLIDADOR DE ÓRDENES DE PRODUCCIÓN Y TARJETAS VIAJERAS POR LÍNEA DE MODELO:
 *
 * Regla de negocio:
 * 1. Cuando uno o varios Pedidos de Clientes pasan a estatus "programado" (`scheduled`),
 *    se convierten o integran en una **Orden de Producción** (`production_work_orders`).
 * 2. Una Orden de Producción puede tener partidas de diferentes pedidos y diferentes clientes.
 * 3. **Una Tarjeta de Producción (`production_cards`) corresponde a UNA SOLA línea de modelo**
 *    (Marca + Estilo/Modelo + Color + Materiales), la cual puede acumular diferentes puntos
 *    (tallas 10 a 32) del mismo modelo provenientes de uno o múltiples pedidos/clientes.
 */
function buildOrSyncWorkOrderAndConsolidatedCards(
  db: any,
  tenantId: string,
  scheduleId: string,
  targetOrderIds: string[],
  customWorkOrderTitle?: string | null,
  customNotes?: string | null,
  targetItemIds?: string[],
  manualCardFolios?: Record<string, string>,
  manualCardFolio?: string
): string | null {
  if (!scheduleId || (targetOrderIds.length === 0 && (!targetItemIds || targetItemIds.length === 0))) {
    return null
  }

  const schedule = db
    .prepare(
      'SELECT id, week_code, year, week_number, label FROM production_schedules WHERE tenant_id = ? AND id = ?'
    )
    .get(tenantId, scheduleId) as any
  if (!schedule) return null

  let orderItems: any[] = []
  if (targetItemIds && targetItemIds.length > 0) {
    const itemPlaceholders = targetItemIds.map(() => '?').join(',')
    orderItems = db
      .prepare(
        `SELECT i.*, o.order_folio, o.customer_id, o.customer_name, o.customer_city, o.priority, o.promised_date, o.notes as order_notes
         FROM production_order_items i
         JOIN production_orders o ON o.id = i.production_order_id AND o.tenant_id = i.tenant_id
         WHERE i.tenant_id = ? AND i.id IN (${itemPlaceholders})
         ORDER BY o.created_at ASC, i.line_number ASC`
      )
      .all(tenantId, ...targetItemIds) as any[]
  } else if (targetOrderIds && targetOrderIds.length > 0) {
    const placeholders = targetOrderIds.map(() => '?').join(',')
    orderItems = db
      .prepare(
        `SELECT i.*, o.order_folio, o.customer_id, o.customer_name, o.customer_city, o.priority, o.promised_date, o.notes as order_notes
         FROM production_order_items i
         JOIN production_orders o ON o.id = i.production_order_id AND o.tenant_id = i.tenant_id
         WHERE i.tenant_id = ? AND i.production_order_id IN (${placeholders})
         ORDER BY o.created_at ASC, i.line_number ASC`
      )
      .all(tenantId, ...targetOrderIds) as any[]
  }

  if (orderItems.length === 0) return null

  const distinctOrderIds = Array.from(new Set(orderItems.map((it) => it.production_order_id)))
  const orders = db
    .prepare(
      `SELECT id, order_folio, customer_id, customer_name, customer_city, priority, promised_date, total_lotes, total_pairs, notes
       FROM production_orders
       WHERE tenant_id = ? AND id IN (${distinctOrderIds.map(() => '?').join(',')})`
    )
    .all(tenantId, ...distinctOrderIds) as any[]

  if (orders.length === 0) return null

  // Agrupar todas las partidas de los pedidos por línea de Modelo (Marca + Estilo + Color + Materiales)
  type ConsolidatedModelGroup = {
    modelKey: string
    firstOrderId: string
    firstOrderFolio: string
    firstOrderItemId: string
    marca: string
    modelo: string
    estilo: string
    color: string
    materialCorte: string
    materialForro: string
    materialSuela: string
    horma: string
    corridasSet: Set<string>
    totalLotes: number
    totalPairs: number
    aggregatedTallas: Record<string, number> // talla -> total de pares a producir de esa talla en este modelo
    customersBreakdown: ProductionCustomerBreakdownItem[]
    orderFoliosSet: Set<string>
    customersNamesSet: Set<string>
    customersCitiesSet: Set<string>
    highestPriority: 'normal' | 'alta' | 'urgente'
    earliestPromisedDate: string | null
    notesList: string[]
  }

  const groupsMap = new Map<string, ConsolidatedModelGroup>()

  const priorityRank = (p?: string) => (p === 'urgente' ? 3 : p === 'alta' ? 2 : 1)

  for (const row of orderItems) {
    const modelKey = buildModelConsolidationKey(row)
    const rowTallas = parseTallas(row.tallas_json)
    const lotes = Math.max(1, Number(row.lotes_count) || 1)

    // Pares totales por punto (talla) aportados por esta partida = paresPorLoteEnTalla * lotes
    const itemPairsBySize: Record<string, number> = {}
    let itemTotalPairs = 0
    for (const [sz, qtyPerLote] of Object.entries(rowTallas)) {
      const totalForSize = Math.round((Number(qtyPerLote) || 0) * lotes)
      if (totalForSize > 0) {
        itemPairsBySize[sz] = totalForSize
        itemTotalPairs += totalForSize
      }
    }
    if (itemTotalPairs === 0) {
      itemTotalPairs = Number(row.total_pairs) || 0
    }

    let grp = groupsMap.get(modelKey)
    if (!grp) {
      grp = {
        modelKey,
        firstOrderId: row.production_order_id,
        firstOrderFolio: row.order_folio,
        firstOrderItemId: row.id,
        marca: row.marca,
        modelo: row.modelo,
        estilo: row.estilo,
        color: row.color,
        materialCorte: row.material_corte,
        materialForro: row.material_forro,
        materialSuela: row.material_suela,
        horma: row.horma || 'Estándar',
        corridasSet: new Set<string>(),
        totalLotes: 0,
        totalPairs: 0,
        aggregatedTallas: {},
        customersBreakdown: [],
        orderFoliosSet: new Set<string>(),
        customersNamesSet: new Set<string>(),
        customersCitiesSet: new Set<string>(),
        highestPriority: (row.priority as any) || 'normal',
        earliestPromisedDate: row.promised_date || null,
        notesList: []
      }
      groupsMap.set(modelKey, grp)
    }

    if (row.corrida) grp.corridasSet.add(row.corrida)
    grp.totalLotes += lotes
    grp.totalPairs += itemTotalPairs
    for (const [sz, pairsQty] of Object.entries(itemPairsBySize)) {
      grp.aggregatedTallas[sz] = (grp.aggregatedTallas[sz] || 0) + pairsQty
    }

    grp.orderFoliosSet.add(row.order_folio)
    if (row.customer_name) grp.customersNamesSet.add(row.customer_name)
    if (row.customer_city) grp.customersCitiesSet.add(row.customer_city)

    if (priorityRank(row.priority) > priorityRank(grp.highestPriority)) {
      grp.highestPriority = row.priority
    }
    if (
      row.promised_date &&
      (!grp.earliestPromisedDate || row.promised_date < grp.earliestPromisedDate)
    ) {
      grp.earliestPromisedDate = row.promised_date
    }
    if (row.notes && !grp.notesList.includes(row.notes)) {
      grp.notesList.push(row.notes)
    }

    grp.customersBreakdown.push({
      orderId: row.production_order_id,
      orderFolio: row.order_folio,
      orderItemId: row.id,
      customerId: row.customer_id || null,
      customerName: row.customer_name,
      customerCity: row.customer_city || null,
      lotesCount: lotes,
      tallas: itemPairsBySize,
      totalPairs: itemTotalPairs
    })
  }

  // Crear o reutilizar la Orden de Producción (`production_work_orders`)
  const uniqueCustomerNames = Array.from(new Set(orders.map((o) => o.customer_name)))
  const sourceOrdersPayload = orders.map((o) => ({
    orderId: o.id,
    orderFolio: o.order_folio,
    customerName: o.customer_name,
    totalPairs: o.total_pairs
  }))
  const workOrderTotalLotes = Array.from(groupsMap.values()).reduce(
    (acc, g) => acc + g.totalLotes,
    0
  )
  const workOrderTotalPairs = Array.from(groupsMap.values()).reduce(
    (acc, g) => acc + g.totalPairs,
    0
  )

  const workOrderId = uuidv4()
  const workOrderFolio = nextWorkOrderFolio(db, tenantId, schedule.week_number, schedule.year)
  const defaultTitle =
    orders.length > 1
      ? `Orden Consolidada (${orders.length} Pedidos · ${uniqueCustomerNames.length} Clientes)`
      : `Orden de Producción · ${orders[0].order_folio} (${orders[0].customer_name})`

  db.prepare(
    `INSERT INTO production_work_orders (
       id, tenant_id, work_order_folio, schedule_id, title, status,
       customers_count, customers_summary, source_orders_json,
       models_count, total_lotes, total_pairs, notes,
       created_at, updated_at, version
     ) VALUES (?,?,?,?,?,'scheduled',?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
  ).run(
    workOrderId,
    tenantId,
    workOrderFolio,
    scheduleId,
    (customWorkOrderTitle || '').trim() || defaultTitle,
    uniqueCustomerNames.length,
    uniqueCustomerNames.join(' · '),
    JSON.stringify(sourceOrdersPayload),
    groupsMap.size,
    workOrderTotalLotes,
    workOrderTotalPairs,
    customNotes || orders.map((o) => o.notes).filter(Boolean).join(' | ') || null
  )

  // Generar exactamente UNA Tarjeta de Producción por cada Línea de Modelo Consolidado
  const insertCardStmt = db.prepare(
    `INSERT INTO production_cards (
       id, tenant_id, folio, barcode, schedule_id, work_order_id, work_order_folio,
       production_order_id, order_item_id, model_key,
       customer_id, customer_name, customer_city, customers_breakdown_json, source_orders_folios,
       priority, marca, modelo, estilo, color,
       material_corte, material_forro, material_suela, horma, corrida,
       lotes_count, tallas_json, total_pairs,
       current_stage, stage_history_json, printed_count, promised_date, notes,
       created_at, updated_at, version
     ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'programado',?,0,?,?,datetime('now','utc'),datetime('now','utc'),1)`
  )

  let manualCardIndex = 0
  for (const grp of groupsMap.values()) {
    // Si ya había tarjetas previas sueltas de estos order_item_id o pedidos en esta semana, las reemplazamos por la tarjeta consolidada de la Orden de Producción
    for (const bd of grp.customersBreakdown) {
      db.prepare(
        'DELETE FROM production_cards WHERE tenant_id = ? AND (order_item_id = ? OR (production_order_id = ? AND model_key = ?)) AND current_stage = ?'
      ).run(tenantId, bd.orderItemId, bd.orderId, grp.modelKey, 'programado')
    }

    const cardId = uuidv4()

    // Determinación del folio (soporte para folio de tarjeta de manera manual):
    let folio = ''
    // 1. Revisar si alguna partida de este grupo tiene folio manual asignado
    for (const bd of grp.customersBreakdown) {
      if (manualCardFolios && manualCardFolios[bd.orderItemId]) {
        folio = String(manualCardFolios[bd.orderItemId]).trim()
        break
      }
    }
    // 2. Revisar si el modelo consolidado tiene folio manual asignado
    if (!folio && manualCardFolios && manualCardFolios[grp.modelKey]) {
      folio = String(manualCardFolios[grp.modelKey]).trim()
    }
    // 3. Revisar folio manual base global (si es numérico, auto-incrementar en tarjetas múltiples acotado a 0..999)
    if (!folio && manualCardFolio && manualCardFolio.trim()) {
      const baseTrimmed = manualCardFolio.trim()
      const baseNum = parseInt(baseTrimmed, 10)
      if (!isNaN(baseNum)) {
        const cycled = ((baseNum + manualCardIndex) % 1000)
        folio = String(cycled)
      } else {
        folio = manualCardIndex === 0 ? baseTrimmed : `${baseTrimmed}${manualCardIndex + 1}`
      }
    }
    manualCardIndex++

    // 4. Si no se especificó folio manual, generar el siguiente según talonario (0..999)
    if (!folio) {
      folio = nextCardFolio(db, tenantId, schedule.id)
    }

    // Evitar colisiones de clave UNIQUE (tenant_id, schedule_id, folio) en 0..999 sin guiones
    const existingInWeek = db
      .prepare(
        'SELECT id FROM production_cards WHERE tenant_id = ? AND schedule_id = ? AND folio = ?'
      )
      .get(tenantId, schedule.id, folio) as { id: string } | undefined
    if (existingInWeek && existingInWeek.id !== cardId) {
      let candidate = (parseInt(folio, 10) || 0) + 1
      if (candidate > 999) candidate = 1
      while (
        db
          .prepare(
            'SELECT 1 FROM production_cards WHERE tenant_id = ? AND schedule_id = ? AND folio = ?'
          )
          .get(tenantId, schedule.id, String(candidate))
      ) {
        candidate = candidate >= 999 ? 1 : candidate + 1
      }
      folio = String(candidate)
    }

    const barcode = folio.replace(/[^A-Z0-9]/g, '') || `TJ${Date.now().toString().slice(-6)}`

    const sortedSizes = Object.keys(grp.aggregatedTallas)
      .map((s) => Number(s))
      .filter((n) => !isNaN(n))
      .sort((a, b) => a - b)

    const corridaDisplay =
      sortedSizes.length > 1
        ? `${sortedSizes[0]} - ${sortedSizes[sortedSizes.length - 1]}`
        : Array.from(grp.corridasSet).join(' / ') || '15 - 21'

    const customerNamesArr = Array.from(grp.customersNamesSet)
    const customerDisplay =
      customerNamesArr.length > 1
        ? `Varios Clientes (${customerNamesArr.length}): ${customerNamesArr.join(', ')}`
        : customerNamesArr[0] || 'Cliente General'

    const customerCitiesArr = Array.from(grp.customersCitiesSet)
    const foliosDisplay = Array.from(grp.orderFoliosSet).join(', ')

    const history = JSON.stringify([
      {
        stage: 'programado',
        timestamp: new Date().toISOString(),
        note: `Generada en Orden de Producción ${workOrderFolio} (${schedule.week_code}) · Pedidos: ${foliosDisplay}`
      }
    ])

    insertCardStmt.run(
      cardId,
      tenantId,
      folio,
      barcode,
      schedule.id,
      workOrderId,
      workOrderFolio,
      grp.firstOrderId,
      grp.firstOrderItemId,
      grp.modelKey,
      grp.customersBreakdown.length === 1 ? grp.customersBreakdown[0].customerId : null,
      customerDisplay,
      customerCitiesArr.join(' · ') || null,
      JSON.stringify(grp.customersBreakdown),
      foliosDisplay,
      grp.highestPriority,
      grp.marca,
      grp.modelo,
      grp.estilo,
      grp.color,
      grp.materialCorte,
      grp.materialForro,
      grp.materialSuela,
      grp.horma,
      corridaDisplay,
      grp.totalLotes,
      JSON.stringify(grp.aggregatedTallas),
      grp.totalPairs,
      history,
      grp.earliestPromisedDate,
      grp.notesList.join(' · ') || null
    )
  }

  return workOrderId
}

export function saveProductionOrder(input: SaveProductionOrderInput): ProductionOrderDetail {
  const db = getDb()
  const customerName = (input.customerName || '').trim()
  if (!customerName) {
    throw new Error('Selecciona o escribe el nombre del cliente que solicita el pedido.')
  }

  const validItems = (input.items || []).filter((it) => {
    const pairs = Object.values(it.tallas || {}).reduce((acc, v) => acc + (Number(v) || 0), 0)
    return (it.estilo || it.modelo) && pairs > 0 && (Number(it.lotesCount) || 0) > 0
  })

  if (validItems.length === 0) {
    throw new Error(
      'Agrega al menos un modelo con materiales y puntos (tallas) mayores a cero para registrar el pedido.'
    )
  }

  const run = db.transaction(() => {
    let orderId = input.id
    let orderFolio = (input.orderFolio || '').trim()

    let totalLotes = 0
    let totalPairs = 0
    let totalAmount = 0

    const preparedItems = validItems.map((it, idx) => {
      const lotesCount = Math.max(1, Math.round(Number(it.lotesCount) || 1))
      const cleanTallas: Record<string, number> = {}
      let pairsPerLote = 0
      for (const [sz, qty] of Object.entries(it.tallas || {})) {
        const n = Math.max(0, Math.round(Number(qty) || 0))
        if (n > 0) {
          cleanTallas[sz] = n
          pairsPerLote += n
        }
      }
      const linePairs = lotesCount * pairsPerLote
      const unitPrice = round2(it.unitPrice ?? 0)
      const subtotal = round2(linePairs * unitPrice)

      totalLotes += lotesCount
      totalPairs += linePairs
      totalAmount = round2(totalAmount + subtotal)

      return {
        lineNumber: idx + 1,
        productId: it.productId || null,
        marca: (it.marca || 'Nova Kids').trim(),
        modelo: (it.modelo || `Huarache Est. ${it.estilo}`).trim(),
        estilo: (it.estilo || 'S/E').trim(),
        color: (it.color || 'Estándar').trim(),
        materialCorte: (it.materialCorte || 'Sintético').trim(),
        materialForro: (it.materialForro || 'Sintético').trim(),
        materialSuela: (it.materialSuela || 'Ranil').trim(),
        horma: (it.horma || 'Estándar').trim(),
        corrida: (it.corrida || '15 - 17').trim(),
        lotesCount,
        tallasJson: JSON.stringify(cleanTallas),
        pairsPerLote,
        totalPairs: linePairs,
        unitPrice,
        subtotal,
        notes: it.notes?.trim() || null
      }
    })

    const scheduleId = input.scheduleId || null
    const status: ProductionOrderStatus =
      input.status || (scheduleId ? 'scheduled' : 'pending')

    if (orderId) {
      const existing = db
        .prepare('SELECT id, order_folio FROM production_orders WHERE tenant_id = ? AND id = ?')
        .get(input.tenantId, orderId) as any
      if (!existing) throw new Error('Pedido de producción no encontrado.')
      orderFolio = orderFolio || existing.order_folio

      db.prepare(
        `UPDATE production_orders SET
           order_folio = ?, customer_id = ?, customer_name = ?, customer_city = ?, customer_phone = ?,
           schedule_id = ?, priority = ?, status = ?, total_lotes = ?, total_pairs = ?, total_amount = ?,
           promised_date = ?, notes = ?, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(
        orderFolio,
        input.customerId || null,
        customerName,
        input.customerCity || null,
        input.customerPhone || null,
        scheduleId,
        input.priority || 'normal',
        status,
        totalLotes,
        totalPairs,
        totalAmount,
        input.promisedDate || null,
        input.notes || null,
        input.tenantId,
        orderId
      )

      db.prepare('DELETE FROM production_cards WHERE tenant_id = ? AND production_order_id = ?').run(
        input.tenantId,
        orderId
      )
      db.prepare(
        'DELETE FROM production_order_items WHERE tenant_id = ? AND production_order_id = ?'
      ).run(input.tenantId, orderId)
    } else {
      orderId = uuidv4()
      orderFolio = orderFolio || nextOrderFolio(db, input.tenantId)
      db.prepare(
        `INSERT INTO production_orders (
           id, tenant_id, order_folio, customer_id, customer_name, customer_city, customer_phone,
           schedule_id, priority, status, total_lotes, total_pairs, total_amount,
           promised_date, notes, created_at, updated_at, version
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        orderId,
        input.tenantId,
        orderFolio,
        input.customerId || null,
        customerName,
        input.customerCity || null,
        input.customerPhone || null,
        scheduleId,
        input.priority || 'normal',
        status,
        totalLotes,
        totalPairs,
        totalAmount,
        input.promisedDate || null,
        input.notes || null
      )
    }

    const insertItemStmt = db.prepare(
      `INSERT INTO production_order_items (
         id, tenant_id, production_order_id, line_number, product_id,
         marca, modelo, estilo, color, material_corte, material_forro, material_suela,
         horma, corrida, lotes_count, tallas_json, pairs_per_lote, total_pairs,
         unit_price, subtotal, notes, created_at, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )

    for (const p of preparedItems) {
      insertItemStmt.run(
        uuidv4(),
        input.tenantId,
        orderId,
        p.lineNumber,
        p.productId,
        p.marca,
        p.modelo,
        p.estilo,
        p.color,
        p.materialCorte,
        p.materialForro,
        p.materialSuela,
        p.horma,
        p.corrida,
        p.lotesCount,
        p.tallasJson,
        p.pairsPerLote,
        p.totalPairs,
        p.unitPrice,
        p.subtotal,
        p.notes
      )
    }

    if (scheduleId && input.generateCards !== false) {
      buildOrSyncWorkOrderAndConsolidatedCards(db, input.tenantId, scheduleId, [orderId])
    }

    return orderId!
  })

  const savedId = run()
  return getProductionOrderById({ tenantId: input.tenantId, id: savedId })!
}

export function updateProductionOrderStatus(params: {
  tenantId: string
  id: string
  status: ProductionOrderStatus
}): ProductionOrderDetail {
  const db = getDb()
  db.prepare(
    `UPDATE production_orders
     SET status = ?, updated_at = datetime('now','utc'), version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(params.status, params.tenantId, params.id)
  const updated = getProductionOrderById({ tenantId: params.tenantId, id: params.id })
  if (!updated) throw new Error('Pedido de producción no encontrado.')
  return updated
}

export function deleteProductionOrder(params: {
  tenantId: string
  id: string
}): { ok: boolean } {
  const db = getDb()
  db.prepare('DELETE FROM production_orders WHERE tenant_id = ? AND id = ?').run(
    params.tenantId,
    params.id
  )
  return { ok: true }
}

const SCHEDULE_SELECT = `
  SELECT
    s.id,
    s.tenant_id as tenantId,
    s.week_code as weekCode,
    s.year,
    s.week_number as weekNumber,
    s.label,
    s.start_date as startDate,
    s.end_date as endDate,
    s.capacity_pairs as capacityPairs,
    COALESCE(
      NULLIF((
        SELECT SUM(o.total_pairs) FROM production_orders o
        WHERE o.tenant_id = s.tenant_id AND o.schedule_id = s.id AND o.status != 'cancelled'
      ), 0),
      (
        SELECT SUM(c.total_pairs) FROM production_cards c
        WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id
      ),
      0
    ) as scheduledPairs,
    COALESCE((
      SELECT SUM(c.total_pairs) FROM production_cards c
      WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id AND c.current_stage = 'terminado'
    ), 0) as completedPairs,
    (SELECT COUNT(*) FROM production_orders o WHERE o.tenant_id = s.tenant_id AND o.schedule_id = s.id AND o.status != 'cancelled') as ordersCount,
    (SELECT COUNT(*) FROM production_cards c WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id) as cardsCount,
    s.status,
    s.supervisor_name as supervisorName,
    s.notes,
    s.created_at as createdAt,
    s.updated_at as updatedAt
  FROM production_schedules s
`

export function listProductionSchedules(params: {
  tenantId: string
  status?: string
  year?: number
}): ProductionScheduleRow[] {
  const db = getDb()
  const where: string[] = ['s.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (params.status) {
    where.push('s.status = ?')
    args.push(params.status)
  }
  if (params.year) {
    where.push('s.year = ?')
    args.push(params.year)
  }

  return db
    .prepare(
      `${SCHEDULE_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY s.year DESC, s.week_number DESC`
    )
    .all(...args) as ProductionScheduleRow[]
}

export function listProductionWorkOrders(params: {
  tenantId: string
  scheduleId?: string
  q?: string
}): ProductionWorkOrderRow[] {
  const db = getDb()
  const where: string[] = ['w.tenant_id = ?']
  const args: unknown[] = [params.tenantId]

  if (params.scheduleId) {
    where.push('w.schedule_id = ?')
    args.push(params.scheduleId)
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push(
      `(w.work_order_folio LIKE ? OR w.title LIKE ? OR w.customers_summary LIKE ? OR w.source_orders_json LIKE ?)`
    )
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }

  const rows = db
    .prepare(
      `SELECT
         w.id,
         w.tenant_id as tenantId,
         w.work_order_folio as workOrderFolio,
         w.schedule_id as scheduleId,
         s.week_code as weekCode,
         s.label as weekLabel,
         w.title,
         w.status,
         w.customers_count as customersCount,
         w.customers_summary as customersSummary,
         w.source_orders_json as sourceOrdersJson,
         w.models_count as modelsCount,
         (SELECT COUNT(*) FROM production_cards c WHERE c.tenant_id = w.tenant_id AND c.work_order_id = w.id) as cardsCount,
         w.total_lotes as totalLotes,
         w.total_pairs as totalPairs,
         w.notes,
         w.created_at as createdAt,
         w.updated_at as updatedAt
       FROM production_work_orders w
       JOIN production_schedules s ON s.id = w.schedule_id AND s.tenant_id = w.tenant_id
       WHERE ${where.join(' AND ')}
       ORDER BY w.created_at DESC`
    )
    .all(...args) as any[]

  return rows.map((r) => {
    let sourceOrders: any[] = []
    try {
      sourceOrders = JSON.parse(r.sourceOrdersJson || '[]')
    } catch {
      sourceOrders = []
    }
    const cards = listProductionCards({
      tenantId: params.tenantId,
      scheduleId: r.scheduleId,
      workOrderId: r.id
    })
    return {
      ...r,
      sourceOrders,
      cards
    }
  })
}

export function getProductionScheduleById(params: {
  tenantId: string
  id: string
}): ProductionScheduleDetail | null {
  const db = getDb()
  const schedule = db
    .prepare(`${SCHEDULE_SELECT} WHERE s.tenant_id = ? AND s.id = ?`)
    .get(params.tenantId, params.id) as ProductionScheduleRow | undefined
  if (!schedule) return null

  const orderRows = listProductionOrders({
    tenantId: params.tenantId,
    scheduleId: schedule.id,
    limit: 200
  })
  const prebuiltLookup = buildTenantCardLookup(db, params.tenantId)
  const orders: ProductionOrderDetail[] = orderRows.map((o) => ({
    ...o,
    items: loadOrderItems(db, params.tenantId, o.id, prebuiltLookup)
  }))

  const workOrders = listProductionWorkOrders({
    tenantId: params.tenantId,
    scheduleId: schedule.id
  })

  const cards = listProductionCards({
    tenantId: params.tenantId,
    scheduleId: schedule.id
  })

  return {
    ...schedule,
    orders,
    workOrders,
    cards
  }
}

export function saveProductionSchedule(
  input: SaveProductionScheduleInput
): ProductionScheduleDetail {
  const db = getDb()
  const weekCode = (input.weekCode || '').trim().toUpperCase()
  const label = (input.label || '').trim()
  if (!weekCode || !label) {
    throw new Error('Completa la clave y el nombre de la semana laboral.')
  }

  let id = input.id
  if (id) {
    db.prepare(
      `UPDATE production_schedules SET
         week_code = ?, year = ?, week_number = ?, label = ?,
         start_date = ?, end_date = ?, capacity_pairs = ?, status = ?,
         supervisor_name = ?, notes = ?, updated_at = datetime('now','utc'), version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      weekCode,
      Number(input.year) || 2026,
      Number(input.weekNumber) || 1,
      label,
      input.startDate,
      input.endDate,
      Math.max(100, Number(input.capacityPairs) || 1200),
      input.status || 'open',
      input.supervisorName || null,
      input.notes || null,
      input.tenantId,
      id
    )
  } else {
    const existing = db
      .prepare('SELECT id FROM production_schedules WHERE tenant_id = ? AND week_code = ?')
      .get(input.tenantId, weekCode) as { id: string } | undefined
    if (existing) {
      id = existing.id
      db.prepare(
        `UPDATE production_schedules SET
           year = ?, week_number = ?, label = ?, start_date = ?, end_date = ?,
           capacity_pairs = ?, status = ?, supervisor_name = ?, notes = ?,
           updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(
        Number(input.year) || 2026,
        Number(input.weekNumber) || 1,
        label,
        input.startDate,
        input.endDate,
        Math.max(100, Number(input.capacityPairs) || 1200),
        input.status || 'open',
        input.supervisorName || null,
        input.notes || null,
        input.tenantId,
        id
      )
    } else {
      id = uuidv4()
      db.prepare(
        `INSERT INTO production_schedules (
           id, tenant_id, week_code, year, week_number, label,
           start_date, end_date, capacity_pairs, status, supervisor_name, notes,
           created_at, updated_at, version
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        id,
        input.tenantId,
        weekCode,
        Number(input.year) || 2026,
        Number(input.weekNumber) || 1,
        label,
        input.startDate,
        input.endDate,
        Math.max(100, Number(input.capacityPairs) || 1200),
        input.status || 'open',
        input.supervisorName || null,
        input.notes || null
      )
    }
  }

  return getProductionScheduleById({ tenantId: input.tenantId, id: id! })!
}

export function assignOrdersToSchedule(params: {
  tenantId: string
  scheduleId: string
  orderIds?: string[]
  itemIds?: string[]
  workOrderTitle?: string | null
  notes?: string | null
  itemNotes?: Record<string, string>
  generateCards?: boolean
  manualCardFolios?: Record<string, string>
  manualCardFolio?: string
}): ProductionScheduleDetail {
  const db = getDb()
  const schedule = db
    .prepare('SELECT id FROM production_schedules WHERE tenant_id = ? AND id = ?')
    .get(params.tenantId, params.scheduleId)
  if (!schedule) {
    throw new Error('La semana laboral seleccionada no existe.')
  }

  const cleanOrderIds = Array.from(new Set((params.orderIds || []).filter(Boolean)))
  const cleanItemIds = Array.from(new Set((params.itemIds || []).filter(Boolean)))

  if (cleanOrderIds.length === 0 && cleanItemIds.length === 0) {
    throw new Error(
      'Selecciona al menos una partida de calzado o pedido para programar y asignar su tarjeta de producción.'
    )
  }

  const run = db.transaction(() => {
    // Si se enviaron notas u observaciones para planta a nivel partida, persistirlas
    if (params.itemNotes && Object.keys(params.itemNotes).length > 0) {
      const updateItemNoteStmt = db.prepare(
        `UPDATE production_order_items SET notes = ?, updated_at = datetime('now','utc') WHERE tenant_id = ? AND id = ?`
      )
      const updateCardNoteStmt = db.prepare(
        `UPDATE production_cards SET notes = ?, updated_at = datetime('now','utc') WHERE tenant_id = ? AND (order_item_id = ? OR customers_breakdown_json LIKE ?)`
      )
      for (const [itemId, noteVal] of Object.entries(params.itemNotes)) {
        if (noteVal !== undefined) {
          const cleanNote = String(noteVal).trim() || null
          updateItemNoteStmt.run(cleanNote, params.tenantId, itemId)
          updateCardNoteStmt.run(cleanNote, params.tenantId, itemId, `%${itemId}%`)
        }
      }
    }

    if (cleanItemIds.length > 0) {
      const distinctOrders = db
        .prepare(
          `SELECT DISTINCT production_order_id FROM production_order_items WHERE tenant_id = ? AND id IN (${cleanItemIds.map(() => '?').join(',')})`
        )
        .all(params.tenantId, ...cleanItemIds) as { production_order_id: string }[]

      const updateOrderStmt = db.prepare(
        `UPDATE production_orders SET
           schedule_id = ?,
           status = CASE WHEN status = 'pending' THEN 'scheduled' ELSE status END,
           updated_at = datetime('now','utc'),
           version = version + 1
         WHERE tenant_id = ? AND id = ?`
      )

      for (const row of distinctOrders) {
        updateOrderStmt.run(params.scheduleId, params.tenantId, row.production_order_id)
      }
    } else {
      const updateOrderStmt = db.prepare(
        `UPDATE production_orders SET
           schedule_id = ?,
           status = CASE WHEN status = 'pending' THEN 'scheduled' ELSE status END,
           updated_at = datetime('now','utc'),
           version = version + 1
         WHERE tenant_id = ? AND id = ?`
      )

      for (const orderId of cleanOrderIds) {
        updateOrderStmt.run(params.scheduleId, params.tenantId, orderId)
      }
    }

    if (params.generateCards !== false) {
      buildOrSyncWorkOrderAndConsolidatedCards(
        db,
        params.tenantId,
        params.scheduleId,
        cleanOrderIds,
        params.workOrderTitle,
        params.notes,
        cleanItemIds,
        params.manualCardFolios,
        params.manualCardFolio
      )
    }

    // Recalcular y actualizar estatus (pending, partially_scheduled o scheduled) para cada pedido afectado
    const touchedOrderIds = new Set<string>(cleanOrderIds)
    if (cleanItemIds.length > 0) {
      const distinctOrders = db
        .prepare(
          `SELECT DISTINCT production_order_id FROM production_order_items WHERE tenant_id = ? AND id IN (${cleanItemIds.map(() => '?').join(',')})`
        )
        .all(params.tenantId, ...cleanItemIds) as { production_order_id: string }[]
      for (const r of distinctOrders) touchedOrderIds.add(r.production_order_id)
    }

    const cardLookup = buildTenantCardLookup(db, params.tenantId)
    for (const orderId of touchedOrderIds) {
      const orderItemRows = db
        .prepare('SELECT id FROM production_order_items WHERE tenant_id = ? AND production_order_id = ?')
        .all(params.tenantId, orderId) as Array<{ id: string }>
      const totalItems = orderItemRows.length
      let schedItems = 0
      for (const it of orderItemRows) {
        if (cardLookup.cardByOrderItemId.has(it.id)) schedItems++
      }

      const newSt = schedItems >= totalItems && totalItems > 0 ? 'scheduled' : (schedItems > 0 ? 'partially_scheduled' : 'pending')

      db.prepare(
        `UPDATE production_orders SET
           schedule_id = ?,
           status = CASE WHEN status IN ('pending','partially_scheduled','scheduled') THEN ? ELSE status END,
           updated_at = datetime('now','utc'),
           version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(params.scheduleId, newSt, params.tenantId, orderId)
    }

    db.prepare(
      `UPDATE production_schedules SET
         status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END,
         updated_at = datetime('now','utc')
       WHERE tenant_id = ? AND id = ?`
    ).run(params.tenantId, params.scheduleId)
  })

  run()
  return getProductionScheduleById({ tenantId: params.tenantId, id: params.scheduleId })!
}

const CARD_SELECT = `
  SELECT
    c.id,
    c.tenant_id as tenantId,
    c.folio,
    c.barcode,
    c.schedule_id as scheduleId,
    s.week_code as weekCode,
    s.label as weekLabel,
    s.start_date as weekStartDate,
    s.end_date as weekEndDate,
    c.work_order_id as workOrderId,
    c.work_order_folio as workOrderFolio,
    c.production_order_id as productionOrderId,
    o.order_folio as orderFolio,
    c.order_item_id as orderItemId,
    c.model_key as modelKey,
    c.customer_id as customerId,
    c.customer_name as customerName,
    c.customer_city as customerCity,
    c.customers_breakdown_json as customersBreakdownJson,
    c.source_orders_folios as sourceOrdersFolios,
    c.priority,
    c.marca,
    c.modelo,
    c.estilo,
    c.color,
    c.material_corte as materialCorte,
    c.material_forro as materialForro,
    c.material_suela as materialSuela,
    c.horma,
    c.corrida,
    c.lotes_count as lotesCount,
    c.tallas_json as tallasJson,
    c.total_pairs as totalPairs,
    c.current_stage as currentStage,
    c.stage_history_json as stageHistoryJson,
    c.printed_count as printedCount,
    c.last_printed_at as lastPrintedAt,
    c.promised_date as promisedDate,
    c.notes,
    c.created_at as createdAt,
    c.updated_at as updatedAt
  FROM production_cards c
  JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
  LEFT JOIN production_orders o ON o.id = c.production_order_id AND o.tenant_id = c.tenant_id
`

export function listProductionCards(params: {
  tenantId: string
  scheduleId?: string
  workOrderId?: string
  orderId?: string
  stage?: ProductionDepartmentStage
  orderBy?: 'folio_asc' | 'date_desc'
  q?: string
}): ProductionCardRow[] {
  const db = getDb()
  const where: string[] = ['c.tenant_id = ?']
  const args: unknown[] = [params.tenantId]

  if (params.scheduleId) {
    where.push('c.schedule_id = ?')
    args.push(params.scheduleId)
  }
  if (params.workOrderId) {
    where.push('c.work_order_id = ?')
    args.push(params.workOrderId)
  }
  if (params.orderId) {
    where.push('(c.production_order_id = ? OR c.customers_breakdown_json LIKE ?)')
    args.push(params.orderId, `%${params.orderId}%`)
  }
  if (params.stage) {
    where.push('c.current_stage = ?')
    args.push(params.stage)
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push(
      `(c.folio LIKE ? OR IFNULL(c.work_order_folio,'') LIKE ? OR c.customer_name LIKE ? OR c.estilo LIKE ? OR c.modelo LIKE ? OR c.material_corte LIKE ? OR c.material_suela LIKE ? OR IFNULL(c.source_orders_folios, o.order_folio) LIKE ?)`
    )
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }

  const orderSql =
    params.orderBy === 'date_desc'
      ? 'ORDER BY datetime(c.created_at) DESC, CAST(c.folio AS INTEGER) DESC'
      : 'ORDER BY CAST(c.folio AS INTEGER) ASC, c.folio ASC'

  const rows = db
    .prepare(
      `${CARD_SELECT}
       WHERE ${where.join(' AND ')}
       ${orderSql}`
    )
    .all(...args) as any[]

  return rows.map((r) => ({
    ...r,
    tallas: parseTallas(r.tallasJson),
    customersBreakdown: parseCustomersBreakdown(r.customersBreakdownJson)
  }))
}

export function updateProductionCardStage(params: {
  tenantId: string
  id: string
  stage: ProductionDepartmentStage
  notes?: string | null
}): ProductionCardRow {
  const db = getDb()
  const existing = db
    .prepare(
      'SELECT id, work_order_id, production_order_id, customers_breakdown_json, stage_history_json FROM production_cards WHERE tenant_id = ? AND id = ?'
    )
    .get(params.tenantId, params.id) as any
  if (!existing) throw new Error('Tarjeta de producción no encontrada.')

  let history: any[] = []
  try {
    history = JSON.parse(existing.stage_history_json || '[]')
  } catch {
    history = []
  }
  history.push({
    stage: params.stage,
    timestamp: new Date().toISOString(),
    note: params.notes || `Avance a departamento: ${params.stage}`
  })

  const breakdown = parseCustomersBreakdown(existing.customers_breakdown_json)
  const affectedOrderIds = Array.from(
    new Set([existing.production_order_id, ...breakdown.map((b) => b.orderId)].filter(Boolean))
  )

  const run = db.transaction(() => {
    db.prepare(
      `UPDATE production_cards SET
         current_stage = ?,
         stage_history_json = ?,
         updated_at = datetime('now','utc'),
         version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(params.stage, JSON.stringify(history), params.tenantId, params.id)

    // Actualizar estado de la Orden de Producción (`production_work_orders`) si existe
    if (existing.work_order_id) {
      const woCards = db
        .prepare(
          'SELECT current_stage FROM production_cards WHERE tenant_id = ? AND work_order_id = ?'
        )
        .all(params.tenantId, existing.work_order_id) as { current_stage: string }[]
      if (woCards.length > 0) {
        const allDone = woCards.every((c) => c.current_stage === 'terminado')
        const anyStarted = woCards.some((c) => c.current_stage !== 'programado')
        const woStatus = allDone ? 'completed' : anyStarted ? 'in_production' : 'scheduled'
        db.prepare(
          `UPDATE production_work_orders SET status = ?, updated_at = datetime('now','utc') WHERE tenant_id = ? AND id = ?`
        ).run(woStatus, params.tenantId, existing.work_order_id)
      }
    }

    // Actualizar estado de los pedidos de cliente asociados
    for (const ordId of affectedOrderIds) {
      const orderCards = db
        .prepare(
          `SELECT current_stage FROM production_cards
           WHERE tenant_id = ? AND (production_order_id = ? OR customers_breakdown_json LIKE ?)`
        )
        .all(params.tenantId, ordId, `%${ordId}%`) as { current_stage: string }[]

      if (orderCards.length > 0) {
        const allCompleted = orderCards.every((c) => c.current_stage === 'terminado')
        const anyStarted = orderCards.some((c) => c.current_stage !== 'programado')
        const nextOrderStatus: ProductionOrderStatus = allCompleted
          ? 'completed'
          : anyStarted
            ? 'in_production'
            : 'scheduled'

        db.prepare(
          `UPDATE production_orders SET
             status = ?,
             updated_at = datetime('now','utc')
           WHERE tenant_id = ? AND id = ?`
        ).run(nextOrderStatus, params.tenantId, ordId)
      }
    }
  })

  run()

  const row = db
    .prepare(`${CARD_SELECT} WHERE c.tenant_id = ? AND c.id = ?`)
    .get(params.tenantId, params.id) as any
  return {
    ...row,
    tallas: parseTallas(row.tallasJson),
    customersBreakdown: parseCustomersBreakdown(row.customersBreakdownJson)
  }
}

export function updateProductionCardSpecs(params: {
  tenantId: string
  cardId: string
  modelo?: string
  materialCorte?: string
  color?: string
}): { card: ProductionCardRow; updatedOrderItem: boolean } {
  const db = getDb()
  const existing = db
    .prepare(
      'SELECT id, order_item_id, customers_breakdown_json, modelo, material_corte, color FROM production_cards WHERE tenant_id = ? AND id = ?'
    )
    .get(params.tenantId, params.cardId) as any
  if (!existing) throw new Error('Tarjeta de producción no encontrada.')

  const newModelo = params.modelo !== undefined ? params.modelo.trim() : existing.modelo
  const newCorte = params.materialCorte !== undefined ? params.materialCorte.trim() : existing.material_corte
  const newColor = params.color !== undefined ? params.color.trim() : existing.color

  let updatedOrderItem = false

  const run = db.transaction(() => {
    db.prepare(
      `UPDATE production_cards
       SET modelo = ?, material_corte = ?, color = ?, updated_at = datetime('now','utc')
       WHERE tenant_id = ? AND id = ?`
    ).run(newModelo, newCorte, newColor, params.tenantId, params.cardId)

    const itemIds = new Set<string>()
    if (existing.order_item_id) itemIds.add(existing.order_item_id)
    if (existing.customers_breakdown_json) {
      try {
        const bd = JSON.parse(existing.customers_breakdown_json)
        for (const it of bd) {
          if (it.orderItemId) itemIds.add(it.orderItemId)
        }
      } catch {
        // ignore
      }
    }

    const updateItemStmt = db.prepare(
      `UPDATE production_order_items
       SET modelo = ?, material_corte = ?, color = ?, updated_at = datetime('now','utc')
       WHERE tenant_id = ? AND id = ?`
    )

    for (const itemId of itemIds) {
      updateItemStmt.run(newModelo, newCorte, newColor, params.tenantId, itemId)
      updatedOrderItem = true
    }
  })

  run()

  const row = db
    .prepare(`${CARD_SELECT} WHERE c.tenant_id = ? AND c.id = ?`)
    .get(params.tenantId, params.cardId) as any
  return {
    card: {
      ...row,
      tallas: parseTallas(row.tallasJson),
      customersBreakdown: parseCustomersBreakdown(row.customersBreakdownJson)
    },
    updatedOrderItem
  }
}

export function markProductionCardsPrinted(params: {
  tenantId: string
  cardIds: string[]
}): { ok: boolean; count: number } {
  const db = getDb()
  const ids = params.cardIds || []
  if (ids.length === 0) return { ok: true, count: 0 }

  const stmt = db.prepare(
    `UPDATE production_cards SET
       printed_count = printed_count + 1,
       last_printed_at = datetime('now','utc'),
       updated_at = datetime('now','utc')
     WHERE tenant_id = ? AND id = ?`
  )
  const run = db.transaction(() => {
    for (const id of ids) {
      stmt.run(params.tenantId, id)
    }
  })
  run()
  return { ok: true, count: ids.length }
}

export function getProductionStats(params: {
  tenantId: string
  scheduleId?: string
}): ProductionStatsSummary {
  const db = getDb()
  const pendingRow = db
    .prepare(
      `SELECT COUNT(*) as c, COALESCE(SUM(total_pairs), 0) as pairs
       FROM production_orders
       WHERE tenant_id = ? AND (schedule_id IS NULL OR status = 'pending')`
    )
    .get(params.tenantId) as any

  const schedRow = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM production_schedules
       WHERE tenant_id = ? AND status IN ('open','in_progress')`
    )
    .get(params.tenantId) as any

  const woWhere = ['tenant_id = ?', "status != 'cancelled'"]
  const woArgs: unknown[] = [params.tenantId]
  if (params.scheduleId) {
    woWhere.push('schedule_id = ?')
    woArgs.push(params.scheduleId)
  }
  const woRow = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM production_work_orders
       WHERE ${woWhere.join(' AND ')}`
    )
    .get(...woArgs) as any

  const stageWhere = ['tenant_id = ?']
  const stageArgs: unknown[] = [params.tenantId]
  if (params.scheduleId) {
    stageWhere.push('schedule_id = ?')
    stageArgs.push(params.scheduleId)
  }
  const stageRows = db
    .prepare(
      `SELECT current_stage as stage, COUNT(*) as cards, COALESCE(SUM(total_pairs), 0) as pairs
       FROM production_cards
       WHERE ${stageWhere.join(' AND ')}
       GROUP BY current_stage`
    )
    .all(...stageArgs) as { stage: ProductionDepartmentStage; cards: number; pairs: number }[]

  const stages: ProductionDepartmentStage[] = [
    'programado',
    'corte',
    'pespunte',
    'montado',
    'ensuelado',
    'adorno_empaque',
    'terminado'
  ]
  const byStage: Record<ProductionDepartmentStage, { cards: number; pairs: number }> = {
    programado: { cards: 0, pairs: 0 },
    corte: { cards: 0, pairs: 0 },
    pespunte: { cards: 0, pairs: 0 },
    montado: { cards: 0, pairs: 0 },
    ensuelado: { cards: 0, pairs: 0 },
    adorno_empaque: { cards: 0, pairs: 0 },
    terminado: { cards: 0, pairs: 0 }
  }

  let totalCardsActive = 0
  let scheduledPairsThisWeek = 0
  let cardsCompletedCount = 0

  for (const st of stages) {
    const found = stageRows.find((r) => r.stage === st)
    if (found) {
      byStage[st] = { cards: found.cards, pairs: found.pairs }
      scheduledPairsThisWeek += found.pairs
      if (st === 'terminado') {
        cardsCompletedCount += found.cards
      } else {
        totalCardsActive += found.cards
      }
    }
  }

  const lowStockRow = db
    .prepare(
      `SELECT COUNT(*) as c FROM production_materials
       WHERE tenant_id = ? AND is_active = 1 AND stock_on_hand <= reorder_point`
    )
    .get(params.tenantId) as any

  const reqReport = calculateProductionMaterialRequirements({ tenantId: params.tenantId })

  return {
    pendingOrdersCount: pendingRow?.c || 0,
    pendingPairsTotal: pendingRow?.pairs || 0,
    activeSchedulesCount: schedRow?.c || 0,
    workOrdersCount: woRow?.c || 0,
    scheduledPairsThisWeek,
    totalCardsActive,
    cardsCompletedCount,
    lowStockMaterialsCount: lowStockRow?.c || 0,
    shortageMaterialsCount: reqReport.shortagesCount,
    byStage
  }
}

// ============================================================================
// SUBSISTEMA INDEPENDIENTE: ALMACÉN DE INSUMOS DE PRODUCCIÓN (PROVEEDORES PROPIOS,
// INVENTARIO DE MATERIA PRIMA, ÓRDENES DE COMPRA, RECEPCIÓN Y EXPLOSIÓN DE INSUMOS)
// ============================================================================

export function listProductionMaterialSuppliers(params: {
  tenantId: string
  q?: string
}): ProductionMaterialSupplierRow[] {
  const db = getDb()
  const where: string[] = ['tenant_id = ?', 'is_active = 1']
  const args: unknown[] = [params.tenantId]
  const q = (params.q || '').trim()
  if (q) {
    where.push('(code LIKE ? OR name LIKE ? OR specialty LIKE ? OR IFNULL(contact_name,\'\') LIKE ?)')
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }
  return db
    .prepare(
      `SELECT
         id,
         tenant_id as tenantId,
         code,
         name,
         specialty,
         contact_name as contactName,
         phone,
         email,
         address,
         city,
         lead_time_days as leadTimeDays,
         payment_terms as paymentTerms,
         notes,
         is_active as isActive,
         created_at as createdAt,
         updated_at as updatedAt
       FROM production_material_suppliers
       WHERE ${where.join(' AND ')}
       ORDER BY name ASC`
    )
    .all(...args) as ProductionMaterialSupplierRow[]
}

export function saveProductionMaterialSupplier(
  input: SaveProductionMaterialSupplierInput
): ProductionMaterialSupplierRow {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!name) throw new Error('Ingresa el nombre del proveedor de insumos.')

  let id = input.id
  let code = (input.code || '').trim().toUpperCase()
  if (!code) {
    const cRow = db
      .prepare('SELECT COUNT(*) as c FROM production_material_suppliers WHERE tenant_id = ?')
      .get(input.tenantId) as any
    code = `PROV-INS-${String((cRow?.c || 0) + 1).padStart(3, '0')}`
  }

  if (id) {
    db.prepare(
      `UPDATE production_material_suppliers SET
         code = ?, name = ?, specialty = ?, contact_name = ?, phone = ?, email = ?,
         address = ?, city = ?, lead_time_days = ?, payment_terms = ?, notes = ?,
         updated_at = datetime('now','utc'), version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      code,
      name,
      input.specialty || 'Pieles, Sintéticos y Suelas',
      input.contactName || null,
      input.phone || null,
      input.email || null,
      input.address || null,
      input.city || 'León, Gto.',
      Math.max(1, Number(input.leadTimeDays) || 3),
      input.paymentTerms || 'Contado / 15 días',
      input.notes || null,
      input.tenantId,
      id
    )
  } else {
    id = uuidv4()
    db.prepare(
      `INSERT INTO production_material_suppliers (
         id, tenant_id, code, name, specialty, contact_name, phone, email,
         address, city, lead_time_days, payment_terms, notes, is_active,
         created_at, updated_at, version
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
    ).run(
      id,
      input.tenantId,
      code,
      name,
      input.specialty || 'Pieles, Sintéticos y Suelas',
      input.contactName || null,
      input.phone || null,
      input.email || null,
      input.address || null,
      input.city || 'León, Gto.',
      Math.max(1, Number(input.leadTimeDays) || 3),
      input.paymentTerms || 'Contado / 15 días',
      input.notes || null
    )
  }

  return db
    .prepare(
      `SELECT
         id, tenant_id as tenantId, code, name, specialty,
         contact_name as contactName, phone, email, address, city,
         lead_time_days as leadTimeDays, payment_terms as paymentTerms,
         notes, is_active as isActive, created_at as createdAt, updated_at as updatedAt
       FROM production_material_suppliers
       WHERE tenant_id = ? AND id = ?`
    )
    .get(input.tenantId, id) as ProductionMaterialSupplierRow
}

const MATERIAL_SELECT = `
  SELECT
    m.id,
    m.tenant_id as tenantId,
    m.code,
    m.name,
    m.category,
    m.unit,
    m.color,
    m.size_range as sizeRange,
    m.stock_on_hand as stockOnHand,
    m.stock_reserved as stockReserved,
    MAX(0, m.stock_on_hand - m.stock_reserved) as stockAvailable,
    m.min_stock as minStock,
    m.reorder_point as reorderPoint,
    m.cost_unit as costUnit,
    m.yield_per_pair as yieldPerPair,
    m.default_supplier_id as defaultSupplierId,
    s.name as defaultSupplierName,
    s.phone as defaultSupplierPhone,
    m.warehouse_location as warehouseLocation,
    m.notes,
    m.is_active as isActive,
    m.created_at as createdAt,
    m.updated_at as updatedAt
  FROM production_materials m
  LEFT JOIN production_material_suppliers s ON s.id = m.default_supplier_id AND s.tenant_id = m.tenant_id
`

export function listProductionMaterials(params: {
  tenantId: string
  category?: string
  q?: string
  onlyLowStock?: boolean
}): ProductionMaterialRow[] {
  const db = getDb()
  const where: string[] = ['m.tenant_id = ?', 'm.is_active = 1']
  const args: unknown[] = [params.tenantId]

  if (params.category) {
    where.push('m.category = ?')
    args.push(params.category)
  }
  if (params.onlyLowStock) {
    where.push('m.stock_on_hand <= m.reorder_point')
  }
  const q = (params.q || '').trim()
  if (q) {
    where.push('(m.code LIKE ? OR m.name LIKE ? OR IFNULL(m.color,\'\') LIKE ? OR IFNULL(s.name,\'\') LIKE ?)')
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }

  const rows = db
    .prepare(
      `${MATERIAL_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY
         CASE m.category
           WHEN 'corte' THEN 1
           WHEN 'forro' THEN 2
           WHEN 'suela' THEN 3
           WHEN 'planta' THEN 4
           WHEN 'pegamento_quimico' THEN 5
           WHEN 'herraje_adorno' THEN 6
           ELSE 7
         END ASC,
         m.name ASC`
    )
    .all(...args) as any[]

  return rows.map((r) => ({
    ...r,
    isLowStock: Number(r.stockOnHand) <= Number(r.reorderPoint)
  }))
}

export function saveProductionMaterial(input: SaveProductionMaterialInput): ProductionMaterialRow {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!name) throw new Error('Ingresa el nombre del insumo o material.')

  let id = input.id
  let code = (input.code || '').trim().toUpperCase()
  if (!code) {
    const cRow = db
      .prepare('SELECT COUNT(*) as c FROM production_materials WHERE tenant_id = ?')
      .get(input.tenantId) as any
    code = `INS-${String((cRow?.c || 0) + 1).padStart(4, '0')}`
  }

  const stockOnHand = round2(input.stockOnHand ?? 0)
  const minStock = round2(input.minStock ?? 20)
  const reorderPoint = round2(input.reorderPoint ?? Math.max(minStock * 1.5, 40))
  const costUnit = round2(input.costUnit ?? 0)
  const yieldPerPair = Math.max(0.01, round2(input.yieldPerPair ?? 1))

  if (id) {
    db.prepare(
      `UPDATE production_materials SET
         code = ?, name = ?, category = ?, unit = ?, color = ?, size_range = ?,
         stock_on_hand = ?, min_stock = ?, reorder_point = ?, cost_unit = ?, yield_per_pair = ?,
         default_supplier_id = ?, warehouse_location = ?, notes = ?,
         updated_at = datetime('now','utc'), version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      code,
      name,
      input.category || 'corte',
      input.unit || 'dm2',
      input.color || null,
      input.sizeRange || null,
      stockOnHand,
      minStock,
      reorderPoint,
      costUnit,
      yieldPerPair,
      input.defaultSupplierId || null,
      input.warehouseLocation || 'Almacén Insumos · Pasillo A',
      input.notes || null,
      input.tenantId,
      id
    )
  } else {
    id = uuidv4()
    db.prepare(
      `INSERT INTO production_materials (
         id, tenant_id, code, name, category, unit, color, size_range,
         stock_on_hand, stock_reserved, min_stock, reorder_point, cost_unit, yield_per_pair,
         default_supplier_id, warehouse_location, notes, is_active,
         created_at, updated_at, version
       ) VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
    ).run(
      id,
      input.tenantId,
      code,
      name,
      input.category || 'corte',
      input.unit || 'dm2',
      input.color || null,
      input.sizeRange || null,
      stockOnHand,
      minStock,
      reorderPoint,
      costUnit,
      yieldPerPair,
      input.defaultSupplierId || null,
      input.warehouseLocation || 'Almacén Insumos · Pasillo A',
      input.notes || null
    )
  }

  const row = db
    .prepare(`${MATERIAL_SELECT} WHERE m.tenant_id = ? AND m.id = ?`)
    .get(input.tenantId, id) as any
  return {
    ...row,
    isLowStock: Number(row.stockOnHand) <= Number(row.reorderPoint)
  }
}

export function adjustProductionMaterialStock(params: {
  tenantId: string
  id: string
  delta: number
  reason?: string
}): ProductionMaterialRow {
  const db = getDb()
  const existing = db
    .prepare('SELECT id, stock_on_hand FROM production_materials WHERE tenant_id = ? AND id = ?')
    .get(params.tenantId, params.id) as any
  if (!existing) throw new Error('Insumo no encontrado en Almacén de Insumos.')

  const newStock = Math.max(0, round2(Number(existing.stock_on_hand) + Number(params.delta)))
  db.prepare(
    `UPDATE production_materials SET
       stock_on_hand = ?,
       updated_at = datetime('now','utc'),
       version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(newStock, params.tenantId, params.id)

  const row = db
    .prepare(`${MATERIAL_SELECT} WHERE m.tenant_id = ? AND m.id = ?`)
    .get(params.tenantId, params.id) as any
  return {
    ...row,
    isLowStock: Number(row.stockOnHand) <= Number(row.reorderPoint)
  }
}

function nextMaterialPoFolio(db: any, tenantId: string): string {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM production_material_purchases WHERE tenant_id = ?')
    .get(tenantId) as any
  let n = (row?.c || 0) + 1
  let folio = `OC-INS-${String(n).padStart(4, '0')}`
  while (
    db
      .prepare('SELECT 1 FROM production_material_purchases WHERE tenant_id = ? AND po_folio = ?')
      .get(tenantId, folio)
  ) {
    n++
    folio = `OC-INS-${String(n).padStart(4, '0')}`
  }
  return folio
}

export function listProductionMaterialPurchases(params: {
  tenantId: string
  supplierId?: string
  status?: string
}): ProductionMaterialPurchaseRow[] {
  const db = getDb()
  const where: string[] = ['p.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (params.supplierId) {
    where.push('p.supplier_id = ?')
    args.push(params.supplierId)
  }
  if (params.status) {
    where.push('p.status = ?')
    args.push(params.status)
  }

  const rows = db
    .prepare(
      `SELECT
         p.id,
         p.tenant_id as tenantId,
         p.po_folio as poFolio,
         p.supplier_id as supplierId,
         p.supplier_name as supplierName,
         s.phone as supplierPhone,
         p.schedule_id as scheduleId,
         sc.week_code as weekCode,
         p.status,
         p.subtotal,
         p.tax_amount as taxAmount,
         p.total_amount as totalAmount,
         p.expected_date as expectedDate,
         p.received_at as receivedAt,
         p.received_by as receivedBy,
         p.notes,
         p.created_at as createdAt,
         p.updated_at as updatedAt
       FROM production_material_purchases p
       LEFT JOIN production_material_suppliers s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
       LEFT JOIN production_schedules sc ON sc.id = p.schedule_id AND sc.tenant_id = p.tenant_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.created_at DESC`
    )
    .all(...args) as any[]

  if (rows.length === 0) return []
  const placeholders = rows.map(() => '?').join(', ')
  const allItems = db
    .prepare(
      `SELECT
         id,
         tenant_id as tenantId,
         purchase_id as purchaseId,
         material_id as materialId,
         material_code as materialCode,
         material_name as materialName,
         category,
         unit,
         quantity_ordered as quantityOrdered,
         quantity_received as quantityReceived,
         unit_cost as unitCost,
         line_total as lineTotal,
         notes
       FROM production_material_purchase_items
       WHERE tenant_id = ? AND purchase_id IN (${placeholders})`
    )
    .all(params.tenantId, ...rows.map((r) => r.id)) as ProductionMaterialPurchaseItemRow[]

  const itemsByPurchase = new Map<string, ProductionMaterialPurchaseItemRow[]>()
  for (const item of allItems) {
    const arr = itemsByPurchase.get(item.purchaseId)
    if (arr) arr.push(item)
    else itemsByPurchase.set(item.purchaseId, [item])
  }

  return rows.map((r) => ({
    ...r,
    items: itemsByPurchase.get(r.id) ?? []
  }))
}

export function saveProductionMaterialPurchase(
  input: SaveProductionMaterialPurchaseInput
): ProductionMaterialPurchaseRow {
  const db = getDb()
  const supplier = db
    .prepare('SELECT id, name FROM production_material_suppliers WHERE tenant_id = ? AND id = ?')
    .get(input.tenantId, input.supplierId) as { id: string; name: string } | undefined
  if (!supplier) {
    throw new Error('Selecciona un proveedor de insumos válido.')
  }

  const validItems = (input.items || []).filter(
    (it) => it.materialId && Number(it.quantityOrdered) > 0
  )
  if (validItems.length === 0) {
    throw new Error('Agrega al menos un insumo con cantidad a pedir mayor a cero.')
  }

  const run = db.transaction(() => {
    const poId = input.id || uuidv4()
    const poFolio = nextMaterialPoFolio(db, input.tenantId)

    let subtotal = 0
    const preparedLines: {
      materialId: string
      materialCode: string
      materialName: string
      category: string
      unit: string
      quantityOrdered: number
      unitCost: number
      lineTotal: number
      notes: string | null
    }[] = []

    const matStmt = db.prepare(
      'SELECT id, code, name, category, unit, cost_unit FROM production_materials WHERE tenant_id = ? AND id = ?'
    )

    for (const it of validItems) {
      const mat = matStmt.get(input.tenantId, it.materialId) as any
      if (!mat) throw new Error('Uno de los insumos seleccionados no existe.')
      const qty = round2(it.quantityOrdered)
      const cost = round2(it.unitCost != null ? it.unitCost : mat.cost_unit)
      const lineTotal = round2(qty * cost)
      subtotal = round2(subtotal + lineTotal)

      preparedLines.push({
        materialId: mat.id,
        materialCode: mat.code,
        materialName: mat.name,
        category: mat.category,
        unit: mat.unit,
        quantityOrdered: qty,
        unitCost: cost,
        lineTotal,
        notes: it.notes || null
      })
    }

    const taxAmount = 0
    const totalAmount = subtotal

    db.prepare(
      `INSERT INTO production_material_purchases (
         id, tenant_id, po_folio, supplier_id, supplier_name, schedule_id,
         status, subtotal, tax_amount, total_amount, expected_date, notes,
         created_at, updated_at, version
       ) VALUES (?,?,?,?,?,?,'ordered',?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
    ).run(
      poId,
      input.tenantId,
      poFolio,
      supplier.id,
      supplier.name,
      input.scheduleId || null,
      subtotal,
      taxAmount,
      totalAmount,
      input.expectedDate || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
      input.notes || null
    )

    const insLine = db.prepare(
      `INSERT INTO production_material_purchase_items (
         id, tenant_id, purchase_id, material_id, material_code, material_name,
         category, unit, quantity_ordered, quantity_received, unit_cost, line_total, notes,
         created_at, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    )

    for (const l of preparedLines) {
      insLine.run(
        uuidv4(),
        input.tenantId,
        poId,
        l.materialId,
        l.materialCode,
        l.materialName,
        l.category,
        l.unit,
        l.quantityOrdered,
        l.unitCost,
        l.lineTotal,
        l.notes
      )
    }

    return poId
  })

  const createdId = run()
  const list = listProductionMaterialPurchases({ tenantId: input.tenantId })
  return list.find((p) => p.id === createdId)!
}

export function receiveProductionMaterialPurchase(params: {
  tenantId: string
  id: string
  receivedBy?: string
  items?: Array<{ itemId: string; quantityToReceive: number }>
}): ProductionMaterialPurchaseRow {
  const db = getDb()
  const po = db
    .prepare(
      'SELECT id, status FROM production_material_purchases WHERE tenant_id = ? AND id = ?'
    )
    .get(params.tenantId, params.id) as any
  if (!po) throw new Error('Orden de compra de insumos no encontrada.')
  if (po.status === 'received') {
    throw new Error('Esta orden de compra de insumos ya fue recibida en su totalidad en el almacén.')
  }

  const items = db
    .prepare(
      'SELECT id, material_id, quantity_ordered, IFNULL(quantity_received, 0) as quantity_received, unit_cost FROM production_material_purchase_items WHERE tenant_id = ? AND purchase_id = ?'
    )
    .all(params.tenantId, params.id) as any[]

  const run = db.transaction(() => {
    const updateMatStmt = db.prepare(
      `UPDATE production_materials SET
         stock_on_hand = stock_on_hand + ?,
         cost_unit = CASE WHEN ? > 0 THEN ? ELSE cost_unit END,
         updated_at = datetime('now','utc'),
         version = version + 1
       WHERE tenant_id = ? AND id = ?`
    )
    const updateLineStmt = db.prepare(
      `UPDATE production_material_purchase_items SET
         quantity_received = ?,
         updated_at = datetime('now','utc')
       WHERE tenant_id = ? AND id = ?`
    )

    if (params.items && params.items.length > 0) {
      // Recepción individual / parcial por partida
      const receiveMap = new Map<string, number>()
      for (const reqIt of params.items) {
        receiveMap.set(reqIt.itemId, Math.max(0, Number(reqIt.quantityToReceive) || 0))
      }

      for (const it of items) {
        const qtyToReceive = receiveMap.get(it.id) || 0
        if (qtyToReceive > 0) {
          const currentRec = Number(it.quantity_received) || 0
          const newRec = currentRec + qtyToReceive
          updateMatStmt.run(
            qtyToReceive,
            Number(it.unit_cost) || 0,
            Number(it.unit_cost) || 0,
            params.tenantId,
            it.material_id
          )
          updateLineStmt.run(newRec, params.tenantId, it.id)
        }
      }
    } else {
      // Recepción completa de todo lo pendiente
      for (const it of items) {
        const pending = Math.max(0, (Number(it.quantity_ordered) || 0) - (Number(it.quantity_received) || 0))
        if (pending > 0) {
          updateMatStmt.run(
            pending,
            Number(it.unit_cost) || 0,
            Number(it.unit_cost) || 0,
            params.tenantId,
            it.material_id
          )
          updateLineStmt.run(Number(it.quantity_ordered) || 0, params.tenantId, it.id)
        }
      }
    }

    // Determinar estatus resultante: 'received', 'partially_received', u 'ordered'
    const updatedItems = db
      .prepare(
        'SELECT quantity_ordered, IFNULL(quantity_received, 0) as quantity_received FROM production_material_purchase_items WHERE tenant_id = ? AND purchase_id = ?'
      )
      .all(params.tenantId, params.id) as any[]

    const allCompleted =
      updatedItems.length > 0 &&
      updatedItems.every(
        (it) => (Number(it.quantity_received) || 0) >= (Number(it.quantity_ordered) || 0)
      )
    const anyReceived = updatedItems.some(
      (it) => (Number(it.quantity_received) || 0) > 0
    )

    const newStatus = allCompleted ? 'received' : anyReceived ? 'partially_received' : 'ordered'

    db.prepare(
      `UPDATE production_material_purchases SET
         status = ?,
         received_at = CASE WHEN ? = 'received' THEN datetime('now','utc') ELSE COALESCE(received_at, datetime('now','utc')) END,
         received_by = ?,
         updated_at = datetime('now','utc'),
         version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(newStatus, newStatus, params.receivedBy || 'Almacenista de Insumos', params.tenantId, params.id)
  })

  run()
  const list = listProductionMaterialPurchases({ tenantId: params.tenantId })
  return list.find((p) => p.id === params.id)!
}

function nextMaterialDispatchFolio(db: any, tenantId: string): string {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM production_material_dispatches WHERE tenant_id = ?')
    .get(tenantId) as any
  let n = (row?.c || 0) + 1
  let folio = `VALE-INS-${String(n).padStart(4, '0')}`
  while (
    db
      .prepare('SELECT 1 FROM production_material_dispatches WHERE tenant_id = ? AND dispatch_folio = ?')
      .get(tenantId, folio)
  ) {
    n++
    folio = `VALE-INS-${String(n).padStart(4, '0')}`
  }
  return folio
}

export function listProductionMaterialDispatches(params: {
  tenantId: string
  limit?: number
}): ProductionMaterialDispatchRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(1, params.limit || 100), 500)
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.tenant_id as tenantId,
        d.dispatch_folio as dispatchFolio,
        d.destination_area as destinationArea,
        d.reason,
        d.justification,
        d.requested_by as requestedBy,
        d.dispatched_by as dispatchedBy,
        d.schedule_id as scheduleId,
        d.work_order_folio as workOrderFolio,
        d.total_items as totalItems,
        d.total_quantity as totalQuantity,
        d.total_cost as totalCost,
        d.status,
        d.notes,
        d.created_at as createdAt,
        d.updated_at as updatedAt
      FROM production_material_dispatches d
      WHERE d.tenant_id = ?
      ORDER BY d.created_at DESC
      LIMIT ?`
    )
    .all(params.tenantId, limit) as any[]

  if (rows.length === 0) return []

  if (rows.length === 0) return []
  const placeholders = rows.map(() => '?').join(', ')
  const allItems = db
    .prepare(
      `SELECT
        i.id,
        i.tenant_id as tenantId,
        i.dispatch_id as dispatchId,
        i.material_id as materialId,
        i.material_code as materialCode,
        i.material_name as materialName,
        i.category,
        i.unit,
        i.quantity,
        i.unit_cost as unitCost,
        i.line_total as lineTotal,
        i.notes,
        i.created_at as createdAt,
        i.updated_at as updatedAt
      FROM production_material_dispatch_items i
      WHERE i.tenant_id = ? AND i.dispatch_id IN (${placeholders})
      ORDER BY i.created_at ASC`
    )
    .all(params.tenantId, ...rows.map((r) => r.id)) as ProductionMaterialDispatchItemRow[]

  const itemsByDispatch = new Map<string, ProductionMaterialDispatchItemRow[]>()
  for (const item of allItems) {
    const arr = itemsByDispatch.get(item.dispatchId)
    if (arr) arr.push(item)
    else itemsByDispatch.set(item.dispatchId, [item])
  }

  return rows.map((r) => ({
    ...r,
    items: itemsByDispatch.get(r.id) ?? []
  }))
}

export function createProductionMaterialDispatch(
  input: CreateProductionMaterialDispatchInput
): ProductionMaterialDispatchRow {
  const db = getDb()
  if (!input.justification || !input.justification.trim()) {
    throw new Error('La justificación para la salida de material es obligatoria.')
  }
  if (!input.destinationArea || !input.destinationArea.trim()) {
    throw new Error('El área de destino / departamento que recibe es obligatoria.')
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('Debe agregar al menos una partida a la salida de material.')
  }

  const dispatchId = uuidv4()
  const folio = nextMaterialDispatchFolio(db, input.tenantId)
  const reason = (input.reason || 'Consumo a Producción').trim()
  const destinationArea = input.destinationArea.trim()
  const justification = input.justification.trim()
  const requestedBy = (input.requestedBy || '').trim() || null
  const dispatchedBy = (input.dispatchedBy || '').trim() || null
  const scheduleId = input.scheduleId || null
  const workOrderFolio = (input.workOrderFolio || '').trim() || null
  const notes = (input.notes || '').trim() || null

  const preparedItems: any[] = []
  let totalQuantity = 0
  let totalCost = 0

  for (const it of input.items) {
    const mat = db
      .prepare('SELECT * FROM production_materials WHERE tenant_id = ? AND id = ?')
      .get(input.tenantId, it.materialId) as any
    if (!mat) {
      throw new Error(`Insumo con ID ${it.materialId} no existe en el catálogo de materiales.`)
    }
    const qty = round2(Number(it.quantity) || 0)
    if (qty <= 0) {
      throw new Error(`La cantidad a retirar para el material "${mat.name}" debe ser mayor a 0.`)
    }
    const costUnit = round2(it.unitCost != null ? Number(it.unitCost) : Number(mat.cost_unit || 0))
    const lineTotal = round2(qty * costUnit)

    totalQuantity = round2(totalQuantity + qty)
    totalCost = round2(totalCost + lineTotal)

    preparedItems.push({
      id: uuidv4(),
      materialId: mat.id,
      materialCode: mat.code,
      materialName: mat.name,
      category: mat.category,
      unit: mat.unit,
      quantity: qty,
      unitCost: costUnit,
      lineTotal,
      notes: (it.notes || '').trim() || null
    })
  }

  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO production_material_dispatches (
        id, tenant_id, dispatch_folio, destination_area, reason, justification,
        requested_by, dispatched_by, schedule_id, work_order_folio,
        total_items, total_quantity, total_cost, status, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, datetime('now','utc'), datetime('now','utc'))`
    ).run(
      dispatchId,
      input.tenantId,
      folio,
      destinationArea,
      reason,
      justification,
      requestedBy,
      dispatchedBy,
      scheduleId,
      workOrderFolio,
      preparedItems.length,
      totalQuantity,
      totalCost,
      notes
    )

    const insertItemStmt = db.prepare(
      `INSERT INTO production_material_dispatch_items (
        id, tenant_id, dispatch_id, material_id, material_code, material_name,
        category, unit, quantity, unit_cost, line_total, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))`
    )

    const updateStockStmt = db.prepare(
      `UPDATE production_materials SET
        stock_on_hand = MAX(0, round2(stock_on_hand - ?)),
        updated_at = datetime('now','utc'),
        version = version + 1
       WHERE tenant_id = ? AND id = ?`
    )

    for (const item of preparedItems) {
      insertItemStmt.run(
        item.id,
        input.tenantId,
        dispatchId,
        item.materialId,
        item.materialCode,
        item.materialName,
        item.category,
        item.unit,
        item.quantity,
        item.unitCost,
        item.lineTotal,
        item.notes
      )

      updateStockStmt.run(item.quantity, input.tenantId, item.materialId)
    }
  })

  run()

  const list = listProductionMaterialDispatches({ tenantId: input.tenantId, limit: 10 })
  const result = list.find((d) => d.id === dispatchId)
  if (!result) throw new Error('Error al recuperar la salida de material creada.')
  return result
}

/**
 * MOTOR DE EXPLOSIÓN DE INSUMOS Y DETECCIÓN DE FALTANTES DE PRODUCCIÓN (MRP CALZADO):
 *
 * Cruza los materiales requeridos por los pedidos/tarjetas de una Semana Laboral
 * (o todos los pedidos activos si no se especifica semana) contra el stock disponible
 * en el **Almacén de Insumos** (`production_materials`), detectando automáticamente:
 * - Si carece de algún insumo de Corte, Forro, Suela, Pegamento o Cajas de Empaque.
 * - Cuánto falta exactamente (`shortageQty`) y cuánto se sugiere comprar (`suggestedOrderQty`).
 * - A qué proveedor de insumos (`production_material_suppliers`) se le debe levantar la Orden de Compra.
 */
export function calculateProductionMaterialRequirements(params: {
  tenantId: string
  scheduleId?: string
}): ProductionMaterialRequirementsReport {
  const db = getDb()

  let scheduleInfo: any = null
  if (params.scheduleId) {
    scheduleInfo = db
      .prepare(
        'SELECT id, week_code as weekCode, label as weekLabel FROM production_schedules WHERE tenant_id = ? AND id = ?'
      )
      .get(params.tenantId, params.scheduleId)
  }

  // Obtener las partidas de pedidos activos (programados o pendientes según el filtro)
  const whereOrders: string[] = ["o.tenant_id = ?", "o.status NOT IN ('completed','cancelled')"]
  const orderArgs: unknown[] = [params.tenantId]
  if (params.scheduleId) {
    whereOrders.push('o.schedule_id = ?')
    orderArgs.push(params.scheduleId)
  }

  const activeItems = db
    .prepare(
      `SELECT
         i.*,
         o.order_folio as orderFolio,
         o.customer_name as customerName
       FROM production_order_items i
       JOIN production_orders o ON o.id = i.production_order_id AND o.tenant_id = i.tenant_id
       WHERE ${whereOrders.join(' AND ')}`
    )
    .all(...orderArgs) as any[]

  const catalogMaterials = listProductionMaterials({ tenantId: params.tenantId })

  // Cantidades ya pedidas en órdenes de compra de insumos en tránsito ('ordered')
  const pendingPoRows = db
    .prepare(
      `SELECT i.material_id as materialId, SUM(i.quantity_ordered - i.quantity_received) as pendingQty
       FROM production_material_purchase_items i
       JOIN production_material_purchases p ON p.id = i.purchase_id AND p.tenant_id = i.tenant_id
       WHERE p.tenant_id = ? AND p.status IN ('ordered','partial')
       GROUP BY i.material_id`
    )
    .all(params.tenantId) as { materialId: string; pendingQty: number }[]
  const pendingByMatId = new Map<string, number>()
  for (const r of pendingPoRows) {
    pendingByMatId.set(r.materialId, Number(r.pendingQty) || 0)
  }

  type DemandBucket = {
    material: ProductionMaterialRow | null
    fallbackName: string
    fallbackCategory: ProductionMaterialCategory
    fallbackUnit: ProductionMaterialUnit
    fallbackYield: number
    totalPairsDemanding: number
    modelsSet: Set<string>
    ordersSet: Set<string>
  }

  const buckets = new Map<string, DemandBucket>()

  const norm = (s?: string | null) =>
    (s || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')

  function matchCatalogMaterial(
    category: ProductionMaterialCategory,
    specName: string
  ): ProductionMaterialRow | null {
    const target = norm(specName)
    if (!target) return null
    const candidates = catalogMaterials.filter((m) => m.category === category)
    // Coincidencia exacta o contenida
    for (const c of candidates) {
      const cName = norm(c.name)
      const cColor = norm(c.color)
      if (cName === target || cName.includes(target) || target.includes(cName)) {
        return c
      }
      if (cColor && target.includes(cColor) && cName.split(' ').some((w) => w.length > 3 && target.includes(w))) {
        return c
      }
    }
    return null
  }

  let totalPairsAnalyzed = 0

  for (const it of activeItems) {
    const pairs = Number(it.total_pairs) || 0
    if (pairs <= 0) continue
    totalPairsAnalyzed += pairs

    const modelLabel = `Est. ${it.estilo} (${it.color})`
    const orderLabel = `${it.orderFolio} (${it.customerName})`

    // 1. Material de Corte (ej. 18 dm² por par en sintético/piel/charol)
    const matCorte = matchCatalogMaterial('corte', it.material_corte)
    const keyCorte = matCorte ? `MAT_${matCorte.id}` : `RAW_corte_${norm(it.material_corte)}`
    let bCorte = buckets.get(keyCorte)
    if (!bCorte) {
      bCorte = {
        material: matCorte,
        fallbackName: `Corte ${it.material_corte}`,
        fallbackCategory: 'corte',
        fallbackUnit: 'dm2',
        fallbackYield: 18,
        totalPairsDemanding: 0,
        modelsSet: new Set(),
        ordersSet: new Set()
      }
      buckets.set(keyCorte, bCorte)
    }
    bCorte.totalPairsDemanding += pairs
    bCorte.modelsSet.add(modelLabel)
    bCorte.ordersSet.add(orderLabel)

    // 2. Material de Forro (ej. 12 dm² por par)
    const matForro = matchCatalogMaterial('forro', it.material_forro)
    const keyForro = matForro ? `MAT_${matForro.id}` : `RAW_forro_${norm(it.material_forro)}`
    let bForro = buckets.get(keyForro)
    if (!bForro) {
      bForro = {
        material: matForro,
        fallbackName: `Forro ${it.material_forro}`,
        fallbackCategory: 'forro',
        fallbackUnit: 'dm2',
        fallbackYield: 12,
        totalPairsDemanding: 0,
        modelsSet: new Set(),
        ordersSet: new Set()
      }
      buckets.set(keyForro, bForro)
    }
    bForro.totalPairsDemanding += pairs
    bForro.modelsSet.add(modelLabel)
    bForro.ordersSet.add(orderLabel)

    // 3. Suela (1 par de suela por par de calzado)
    const suelaSpec = `${it.material_suela} ${it.corrida || ''}`.trim()
    const matSuela =
      matchCatalogMaterial('suela', suelaSpec) ||
      matchCatalogMaterial('suela', it.material_suela)
    const keySuela = matSuela ? `MAT_${matSuela.id}` : `RAW_suela_${norm(it.material_suela)}`
    let bSuela = buckets.get(keySuela)
    if (!bSuela) {
      bSuela = {
        material: matSuela,
        fallbackName: `Suela ${it.material_suela} (${it.corrida})`,
        fallbackCategory: 'suela',
        fallbackUnit: 'par',
        fallbackYield: 1,
        totalPairsDemanding: 0,
        modelsSet: new Set(),
        ordersSet: new Set()
      }
      buckets.set(keySuela, bSuela)
    }
    bSuela.totalPairsDemanding += pairs
    bSuela.modelsSet.add(modelLabel)
    bSuela.ordersSet.add(orderLabel)
  }

  // Agregar insumos transversales (Pegamento Poliuretano y Cajas de Empaque) si existen en el Almacén de Insumos y hay pares por producir
  if (totalPairsAnalyzed > 0) {
    for (const m of catalogMaterials) {
      if (m.category === 'pegamento_quimico' || m.category === 'empaque' || m.category === 'planta') {
        const keyTrans = `MAT_${m.id}`
        if (!buckets.has(keyTrans)) {
          buckets.set(keyTrans, {
            material: m,
            fallbackName: m.name,
            fallbackCategory: m.category,
            fallbackUnit: m.unit,
            fallbackYield: m.yieldPerPair,
            totalPairsDemanding: totalPairsAnalyzed,
            modelsSet: new Set(['Todos los modelos programados']),
            ordersSet: new Set(['Consolidado general'])
          })
        }
      }
    }
  }

  // También incluir cualquier insumo del almacén que esté debajo de su punto de reorden aunque no tenga pedido activo
  for (const m of catalogMaterials) {
    const keyMat = `MAT_${m.id}`
    if (!buckets.has(keyMat) && m.stockOnHand <= m.reorderPoint) {
      buckets.set(keyMat, {
        material: m,
        fallbackName: m.name,
        fallbackCategory: m.category,
        fallbackUnit: m.unit,
        fallbackYield: m.yieldPerPair,
        totalPairsDemanding: 0,
        modelsSet: new Set(['Stock mínimo de seguridad en Almacén de Insumos']),
        ordersSet: new Set(['Reposición de Almacén'])
      })
    }
  }

  const reportItems: ProductionMaterialRequirementItem[] = []
  let shortagesCount = 0
  let totalEstimatedPurchaseCost = 0

  for (const b of buckets.values()) {
    const mat = b.material
    const yieldPerPair = mat ? mat.yieldPerPair : b.fallbackYield
    const requiredQty = round2(b.totalPairsDemanding * yieldPerPair)
    const stockOnHand = mat ? round2(mat.stockAvailable) : 0
    const pendingOrderedQty = mat ? round2(pendingByMatId.get(mat.id) || 0) : 0
    const minSafety = mat ? mat.minStock : 20
    const costUnit = mat ? mat.costUnit : 25

    const netShortage = Math.max(0, round2(requiredQty - stockOnHand))
    const lowStockDeficit =
      mat && stockOnHand - requiredQty < mat.reorderPoint
        ? Math.max(0, round2(mat.reorderPoint + requiredQty - stockOnHand))
        : 0

    let status: ProductionMaterialRequirementItem['status'] = 'sufficient'
    if (!mat) {
      status = 'unregistered_material'
    } else if (netShortage > 0) {
      status = 'shortage'
    } else if (stockOnHand - requiredQty <= mat.reorderPoint) {
      status = 'low_warning'
    }

    const suggestedOrderQty =
      netShortage > 0
        ? round2(netShortage + minSafety)
        : lowStockDeficit > 0
          ? round2(lowStockDeficit)
          : 0

    const estimatedPurchaseCost = round2(suggestedOrderQty * costUnit)

    if (status === 'shortage' || status === 'unregistered_material' || status === 'low_warning') {
      shortagesCount++
      totalEstimatedPurchaseCost = round2(totalEstimatedPurchaseCost + estimatedPurchaseCost)
    }

    reportItems.push({
      materialId: mat ? mat.id : null,
      materialCode: mat ? mat.code : 'SIN-ALTA',
      materialName: mat ? mat.name : b.fallbackName,
      category: mat ? mat.category : b.fallbackCategory,
      unit: mat ? mat.unit : b.fallbackUnit,
      yieldPerPair,
      totalPairsDemanding: b.totalPairsDemanding,
      requiredQty,
      stockOnHand,
      pendingOrderedQty,
      shortageQty: netShortage,
      suggestedOrderQty,
      estimatedPurchaseCost,
      costUnit,
      status,
      defaultSupplierId: mat?.defaultSupplierId || null,
      defaultSupplierName: mat?.defaultSupplierName || 'Por asignar proveedor de insumos',
      defaultSupplierPhone: mat?.defaultSupplierPhone || null,
      demandedByModels: Array.from(b.modelsSet),
      demandedByOrders: Array.from(b.ordersSet)
    })
  }

  // Ordenar: primero los que tienen faltante directo ('shortage' / 'unregistered_material'), luego alerta de stock bajo, luego suficientes
  const rankStatus = (s: ProductionMaterialRequirementItem['status']) =>
    s === 'shortage' ? 0 : s === 'unregistered_material' ? 1 : s === 'low_warning' ? 2 : 3

  reportItems.sort(
    (a, b) => rankStatus(a.status) - rankStatus(b.status) || b.shortageQty - a.shortageQty
  )

  return {
    scheduleId: scheduleInfo?.id || params.scheduleId || null,
    weekCode: scheduleInfo?.weekCode || null,
    weekLabel: scheduleInfo?.weekLabel || 'Todos los pedidos de producción activos',
    totalPairsAnalyzed,
    totalRequirementsCount: reportItems.length,
    shortagesCount,
    totalEstimatedPurchaseCost,
    items: reportItems
  }
}

/**
 * MOTOR DE ANALÍTICA GLOBAL DE PRODUCCIÓN (VOLÚMENES FÍSICOS, SIN PRECIOS)
 */
export function getProductionAnalytics(params: {
  tenantId: string
  startDate?: string
  endDate?: string
  scheduleId?: string
  customerName?: string
  modelo?: string
  stage?: string
}): ProductionAnalyticsReport {
  const db = getDb()
  const whereCards: string[] = ['c.tenant_id = ?']
  const argsCards: unknown[] = [params.tenantId]

  let periodLabel = 'Histórico Completo (Toda la Operación)'
  if (params.startDate && params.endDate) {
    whereCards.push('( (c.created_at >= ? AND c.created_at <= ?) OR (s.start_date <= ? AND s.end_date >= ?) )')
    argsCards.push(
      `${params.startDate} 00:00:00`,
      `${params.endDate} 23:59:59`,
      params.endDate,
      params.startDate
    )
    periodLabel = `Del ${params.startDate} al ${params.endDate}`
  } else if (params.startDate) {
    whereCards.push('(c.created_at >= ? OR s.end_date >= ?)')
    argsCards.push(`${params.startDate} 00:00:00`, params.startDate)
    periodLabel = `Desde ${params.startDate}`
  } else if (params.endDate) {
    whereCards.push('(c.created_at <= ? OR s.start_date <= ?)')
    argsCards.push(`${params.endDate} 23:59:59`, params.endDate)
    periodLabel = `Hasta ${params.endDate}`
  }

  if (params.scheduleId) {
    whereCards.push('c.schedule_id = ?')
    argsCards.push(params.scheduleId)
  }
  if (params.customerName) {
    whereCards.push('UPPER(TRIM(c.customer_name)) = UPPER(TRIM(?))')
    argsCards.push(params.customerName)
  }
  if (params.modelo) {
    whereCards.push('UPPER(TRIM(c.modelo)) = UPPER(TRIM(?))')
    argsCards.push(params.modelo)
  }
  if (params.stage) {
    whereCards.push('c.current_stage = ?')
    argsCards.push(params.stage)
  }

  // 1. Resumen global (Sin precios)
  const summaryRow = db
    .prepare(
      `SELECT
         COUNT(c.id) as total_cards,
         IFNULL(SUM(c.total_pairs), 0) as total_pairs,
         IFNULL(SUM(c.lotes_count), 0) as total_lotes,
         COUNT(DISTINCT UPPER(TRIM(c.modelo))) as unique_models,
         COUNT(DISTINCT UPPER(TRIM(c.customer_name))) as unique_customers,
         SUM(CASE WHEN c.current_stage = 'terminado' THEN 1 ELSE 0 END) as completed_cards,
         SUM(CASE WHEN c.current_stage NOT IN ('programado', 'terminado') THEN 1 ELSE 0 END) as in_progress_cards,
         SUM(CASE WHEN c.current_stage = 'programado' THEN 1 ELSE 0 END) as scheduled_cards
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}`
    )
    .get(...argsCards) as any

  const totalCards = Number(summaryRow?.total_cards) || 0
  const totalPairs = Number(summaryRow?.total_pairs) || 0
  const totalLotes = Number(summaryRow?.total_lotes) || 0
  const uniqueModels = Number(summaryRow?.unique_models) || 0
  const uniqueCustomers = Number(summaryRow?.unique_customers) || 0
  const completedCards = Number(summaryRow?.completed_cards) || 0
  const inProgressCards = Number(summaryRow?.in_progress_cards) || 0
  const scheduledCards = Number(summaryRow?.scheduled_cards) || 0
  const completionRatePercent =
    totalCards > 0 ? Math.round((completedCards / totalCards) * 1000) / 10 : 0

  // 2. Desglose por Etapas de Producción (orden del flujo de calzado)
  const stageLabels: Record<ProductionDepartmentStage, string> = {
    programado: '1. Programado / En Espera',
    corte: '2. Corte y Suajado',
    pespunte: '3. Pespunte y Costura',
    montado: '4. Montado en Horma',
    ensuelado: '5. Ensuelado y Pegado',
    adorno_empaque: '6. Adorno y Empaque',
    terminado: '7. Terminado / Almacén PT'
  }
  const orderedStages: ProductionDepartmentStage[] = [
    'programado',
    'corte',
    'pespunte',
    'montado',
    'ensuelado',
    'adorno_empaque',
    'terminado'
  ]

  const stageRows = db
    .prepare(
      `SELECT
         c.current_stage,
         COUNT(c.id) as cards_count,
         IFNULL(SUM(c.total_pairs), 0) as pairs_count
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}
       GROUP BY c.current_stage`
    )
    .all(...argsCards) as any[]

  const stageMap = new Map<string, { cards: number; pairs: number }>()
  for (const r of stageRows) {
    stageMap.set(r.current_stage, {
      cards: Number(r.cards_count) || 0,
      pairs: Number(r.pairs_count) || 0
    })
  }

  const byStage = orderedStages.map((st) => {
    const data = stageMap.get(st) || { cards: 0, pairs: 0 }
    return {
      stage: st,
      label: stageLabels[st] || st,
      cardsCount: data.cards,
      pairsCount: data.pairs,
      percent: totalPairs > 0 ? Math.round((data.pairs / totalPairs) * 1000) / 10 : 0
    }
  })

  // 3. Producción semanal en el tiempo (serie temporal de pares y lotes)
  const weeklyRows = db
    .prepare(
      `SELECT
         s.id as schedule_id,
         s.week_code,
         s.label,
         s.year,
         s.start_date,
         s.end_date,
         s.status,
         COUNT(c.id) as cards_count,
         IFNULL(SUM(c.total_pairs), 0) as pairs_count,
         IFNULL(SUM(c.lotes_count), 0) as lotes_count,
         SUM(CASE WHEN c.current_stage = 'terminado' THEN 1 ELSE 0 END) as completed_cards
       FROM production_schedules s
       JOIN production_cards c ON c.schedule_id = s.id AND c.tenant_id = s.tenant_id
       WHERE ${whereCards.join(' AND ')}
       GROUP BY s.id
       ORDER BY s.year ASC, CAST(SUBSTR(s.week_code, 5) AS INTEGER) ASC`
    )
    .all(...argsCards) as any[]

  const weeklyVolume = weeklyRows.map((r) => ({
    weekCode: r.week_code,
    label: r.label || r.week_code,
    year: Number(r.year) || 2026,
    cardsCount: Number(r.cards_count) || 0,
    pairsCount: Number(r.pairs_count) || 0,
    lotesCount: Number(r.lotes_count) || 0
  }))

  const detailedSchedules = weeklyRows.map((r) => {
    const cards = Number(r.cards_count) || 0
    const completed = Number(r.completed_cards) || 0
    return {
      scheduleId: r.schedule_id,
      weekCode: r.week_code,
      label: r.label || r.week_code,
      year: Number(r.year) || 2026,
      startDate: r.start_date || null,
      endDate: r.end_date || null,
      status: r.status || 'active',
      cardsCount: cards,
      pairsCount: Number(r.pairs_count) || 0,
      lotesCount: Number(r.lotes_count) || 0,
      completionPercent: cards > 0 ? Math.round((completed / cards) * 1000) / 10 : 0
    }
  })

  // 4. Modelos por volumen físico de pares (Todos y Top 10)
  const modelsRows = db
    .prepare(
      `SELECT
         c.modelo,
         c.estilo,
         c.color,
         c.material_corte,
         COUNT(c.id) as cards_count,
         IFNULL(SUM(c.total_pairs), 0) as total_pairs,
         IFNULL(SUM(c.lotes_count), 0) as total_lotes
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}
       GROUP BY UPPER(TRIM(c.modelo)), UPPER(TRIM(c.estilo)), UPPER(TRIM(c.color))
       ORDER BY total_pairs DESC`
    )
    .all(...argsCards) as any[]

  const allModels = modelsRows.map((r) => ({
    modelo: r.modelo,
    estilo: r.estilo,
    color: r.color,
    materialCorte: r.material_corte,
    cardsCount: Number(r.cards_count) || 0,
    totalPairs: Number(r.total_pairs) || 0,
    totalLotes: Number(r.total_lotes) || 0,
    percentOfTotal: totalPairs > 0 ? Math.round((Number(r.total_pairs) / totalPairs) * 1000) / 10 : 0
  }))

  const topModels = allModels.slice(0, 10)

  // 5. Clientes por volumen físico de pares (Todos y Top 10)
  const customersRows = db
    .prepare(
      `SELECT
         c.customer_name,
         MAX(c.customer_city) as customer_city,
         COUNT(c.id) as cards_count,
         IFNULL(SUM(c.total_pairs), 0) as total_pairs,
         IFNULL(SUM(c.lotes_count), 0) as total_lotes
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}
       GROUP BY UPPER(TRIM(c.customer_name))
       ORDER BY total_pairs DESC`
    )
    .all(...argsCards) as any[]

  const allCustomers = customersRows.map((r) => ({
    customerName: r.customer_name,
    city: r.customer_city || null,
    cardsCount: Number(r.cards_count) || 0,
    totalPairs: Number(r.total_pairs) || 0,
    totalLotes: Number(r.total_lotes) || 0,
    percentOfTotal: totalPairs > 0 ? Math.round((Number(r.total_pairs) / totalPairs) * 1000) / 10 : 0
  }))

  const topCustomers = allCustomers.slice(0, 10)

  // 6. Distribución de Materiales de Corte (Pieles)
  const matRows = db
    .prepare(
      `SELECT
         UPPER(TRIM(c.material_corte)) as material,
         COUNT(c.id) as cards_count,
         IFNULL(SUM(c.total_pairs), 0) as total_pairs
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}
       GROUP BY UPPER(TRIM(c.material_corte))
       ORDER BY total_pairs DESC
       LIMIT 10`
    )
    .all(...argsCards) as any[]

  const byMaterialCorte = matRows.map((r) => ({
    material: r.material || 'NO ESPECIFICADO',
    cardsCount: Number(r.cards_count) || 0,
    totalPairs: Number(r.total_pairs) || 0,
    percentOfTotal: totalPairs > 0 ? Math.round((Number(r.total_pairs) / totalPairs) * 1000) / 10 : 0
  }))

  // 7. Curva de tallas (distribución de pares por punto / número)
  const tallasJsonRows = db
    .prepare(
      `SELECT c.tallas_json
       FROM production_cards c
       LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
       WHERE ${whereCards.join(' AND ')}`
    )
    .all(...argsCards) as { tallas_json: string | null }[]

  const sizeAccumulator: Record<string, number> = {}
  for (const r of tallasJsonRows) {
    if (!r.tallas_json) continue
    try {
      const parsed = JSON.parse(r.tallas_json)
      for (const [sz, qty] of Object.entries(parsed)) {
        const q = Number(qty) || 0
        if (q > 0) {
          sizeAccumulator[sz] = (sizeAccumulator[sz] || 0) + q
        }
      }
    } catch {
      // ignore
    }
  }

  const sortedSizeKeys = Object.keys(sizeAccumulator).sort((a, b) => {
    const na = parseFloat(a)
    const nb = parseFloat(b)
    if (!isNaN(na) && !isNaN(nb)) return na - nb
    return a.localeCompare(b)
  })

  const sizeCurve = sortedSizeKeys.map((sz) => {
    const pairs = sizeAccumulator[sz] || 0
    return {
      talla: sz,
      pairsCount: pairs,
      percentOfTotal: totalPairs > 0 ? Math.round((pairs / totalPairs) * 1000) / 10 : 0
    }
  })

  // 8. Métricas de eficiencia y volumen
  const avgPairsPerWeek = weeklyVolume.length > 0 ? Math.round(totalPairs / weeklyVolume.length) : 0
  const avgPairsPerLote = totalLotes > 0 ? Math.round((totalPairs / totalLotes) * 10) / 10 : 0
  const inProgressPairs = totalPairs - (byStage.find((s) => s.stage === 'terminado')?.pairsCount || 0)
  const completedPairs = byStage.find((s) => s.stage === 'terminado')?.pairsCount || 0

  const metrics = {
    avgPairsPerWeek,
    avgPairsPerLote,
    inProgressPairs,
    completedPairs
  }

  // 9. Filtros disponibles para selects
  const filterSchedules = db
    .prepare(
      `SELECT id, week_code, label
       FROM production_schedules
       WHERE tenant_id = ?
       ORDER BY year ASC, CAST(SUBSTR(week_code, 5) AS INTEGER) ASC`
    )
    .all(params.tenantId) as Array<{ id: string; week_code: string; label: string }>

  const filterCustomers = (
    db
      .prepare(
        `SELECT DISTINCT customer_name
         FROM production_cards
         WHERE tenant_id = ? AND customer_name IS NOT NULL AND customer_name <> ''
         ORDER BY customer_name ASC`
      )
      .all(params.tenantId) as Array<{ customer_name: string }>
  ).map((r) => r.customer_name)

  const filterModels = (
    db
      .prepare(
        `SELECT DISTINCT modelo
         FROM production_cards
         WHERE tenant_id = ? AND modelo IS NOT NULL AND modelo <> ''
         ORDER BY modelo ASC`
      )
      .all(params.tenantId) as Array<{ modelo: string }>
  ).map((r) => r.modelo)

  const availableFilters = {
    schedules: filterSchedules.map((s) => ({ id: s.id, weekCode: s.week_code, label: s.label })),
    customers: filterCustomers,
    models: filterModels
  }

  return {
    period: {
      startDate: params.startDate || null,
      endDate: params.endDate || null,
      label: periodLabel
    },
    summary: {
      totalCards,
      totalPairs,
      totalLotes,
      uniqueModels,
      uniqueCustomers,
      completedCards,
      inProgressCards,
      scheduledCards,
      completionRatePercent
    },
    metrics,
    byStage,
    weeklyVolume,
    detailedSchedules,
    topModels,
    allModels,
    topCustomers,
    allCustomers,
    byMaterialCorte,
    sizeCurve,
    availableFilters
  }
}

function applySupplierInvoiceNetting(db: any, tenantId: string): number {
  const rows = db
    .prepare(`SELECT id, tenant_id, supplier_name, invoice_date, entry_num, total_amount, paid_amount, balance_due, status
              FROM production_supplier_invoices WHERE tenant_id = ?`)
    .all(tenantId) as any[]
  const netted = calculateSupplierInvoiceNet(rows.map((row) => ({
    id: String(row.id),
    tenantId: String(row.tenant_id || tenantId),
    supplierName: row.supplier_name,
    invoiceDate: row.invoice_date,
    entryNum: row.entry_num,
    totalAmount: Number(row.total_amount) || 0,
    paidAmount: Number(row.paid_amount) || 0
  })))

  const updates: Array<[number, string, string, string]> = []
  for (const row of rows) {
    const result = netted.get(String(row.id))
    if (!result) continue
    const storedBalance = row.balance_due != null && row.balance_due !== '' ? round2(Number(row.balance_due)) : null
    const storedStatus = String(row.status || '').trim()
    if (storedBalance !== result.balanceDue || storedStatus !== result.status) {
      updates.push([result.balanceDue, result.status, String(row.id), tenantId])
    }
  }

  if (updates.length > 0) {
    const statement = db.prepare(`
      UPDATE production_supplier_invoices
      SET balance_due = ?, status = ?, updated_at = datetime('now','utc')
      WHERE id = ? AND tenant_id = ?
    `)
    db.transaction(() => {
      for (const update of updates) statement.run(...update)
    })()
  }
  nettedSupplierInvoiceTenants.add(tenantId)
  return updates.length
}

function ensureSupplierInvoiceNetting(db: any, tenantId: string): void {
  if (!nettedSupplierInvoiceTenants.has(tenantId)) {
    applySupplierInvoiceNetting(db, tenantId)
  }
}

export function listProductionSupplierInvoices(params: {
  tenantId: string
  q?: string
  method?: string
  limit?: number
  offset?: number
}): { rows: ProductionSupplierInvoiceRow[]; total: number; totalAmount: number; totalInvoiced: number; totalRemision: number; totalPaid: number; totalBalance: number } {
  const db = getDb()
  ensureSupplierInvoiceNetting(db, params.tenantId)
  const where: string[] = ['tenant_id = ?']
  const sqlParams: any[] = [params.tenantId]

  if (params.method && params.method !== 'all') {
    where.push('method = ?')
    sqlParams.push(params.method.toUpperCase())
  }
  if (params.q) {
    const term = `%${params.q.trim()}%`
    where.push('(supplier_name LIKE ? OR legal_name LIKE ? OR folio LIKE ? OR description LIKE ? OR purchase_order_num LIKE ? OR id LIKE ?)')
    sqlParams.push(term, term, term, term, term, term)
  }

  const whereClause = where.join(' AND ')
  const totalsRow = db
    .prepare(`SELECT COUNT(*) as c,
              COALESCE(SUM(total_amount), 0) as tot,
              COALESCE(SUM(CASE WHEN method = 'FACTURA' THEN total_amount ELSE 0 END), 0) as tot_fac,
              COALESCE(SUM(CASE WHEN method = 'REMISION' THEN total_amount ELSE 0 END), 0) as tot_rem,
              COALESCE(SUM(COALESCE(paid_amount, 0)), 0) as tot_paid,
              COALESCE(SUM(COALESCE(balance_due, total_amount - COALESCE(paid_amount, 0))), 0) as tot_bal
              FROM production_supplier_invoices WHERE ${whereClause}`)
    .get(...sqlParams) as any

  const limit = params.limit ?? 200
  const offset = params.offset ?? 0
  const rows = db
    .prepare(`SELECT * FROM production_supplier_invoices WHERE ${whereClause} ORDER BY invoice_date DESC, entry_num DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...sqlParams, limit, offset) as any[]

  return {
    total: totalsRow?.c || 0,
    totalAmount: Number(totalsRow?.tot) || 0,
    totalInvoiced: Number(totalsRow?.tot_fac) || 0,
    totalRemision: Number(totalsRow?.tot_rem) || 0,
    totalPaid: Number(totalsRow?.tot_paid) || 0,
    totalBalance: Number(totalsRow?.tot_bal) || 0,
    rows: rows.map(mapSupplierInvoiceRow)
  }
}

function mapSupplierInvoiceRow(r: any): ProductionSupplierInvoiceRow {
  const totalAmount = round2(Number(r.total_amount) || 0)
  const paidAmount = round2(Number(r.paid_amount) || 0)
  const balanceDue = r.balance_due != null && r.balance_due !== ''
    ? round2(Number(r.balance_due) || 0)
    : round2(totalAmount - paidAmount)
  const status = statusFromBalance(balanceDue)
  return {
    id: r.id,
    tenantId: r.tenant_id,
    entryNum: r.entry_num ?? null,
    receptor: r.receptor ?? null,
    method: r.method,
    status,
    invoiceDate: r.invoice_date,
    supplierName: r.supplier_name,
    legalName: r.legal_name ?? null,
    folio: r.folio ?? null,
    format: r.format ?? null,
    purchaseOrderNum: r.purchase_order_num ?? null,
    description: r.description,
    quantity: Number(r.quantity) || 0,
    unit: r.unit ?? null,
    unitCost: Number(r.unit_cost) || 0,
    subtotal: Number(r.subtotal) || 0,
    taxPercent: Number(r.tax_percent) || 0,
    taxAmount: Number(r.tax_amount) || 0,
    totalAmount,
    paidAmount,
    balanceDue,
    observations: r.observations ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function getSupplierInvoiceRow(db: any, tenantId: string, id: string): ProductionSupplierInvoiceRow {
  const row = db.prepare('SELECT * FROM production_supplier_invoices WHERE tenant_id = ? AND id = ?').get(tenantId, id) as any
  if (!row) throw new Error('Factura/remisión no encontrada.')
  return mapSupplierInvoiceRow(row)
}

export function saveProductionSupplierInvoice(input: SaveProductionSupplierInvoiceInput): ProductionSupplierInvoiceRow {
  const db = getDb()
  const id = input.id || uuidv4()
  const subtotal = round2(input.subtotal ?? (Number(input.quantity) || 0) * (Number(input.unitCost) || 0))
  const taxPct = Number(input.taxPercent ?? (input.method === 'FACTURA' ? 0.16 : 0))
  const taxAmt = round2(input.taxAmount ?? subtotal * taxPct)
  const totalAmt = round2(input.totalAmount ?? subtotal + taxAmt)

  let paidAmt = round2(Number(input.paidAmount) || 0)
  if (input.id) {
    const existing = db
      .prepare('SELECT paid_amount, balance_due FROM production_supplier_invoices WHERE tenant_id = ? AND id = ?')
      .get(input.tenantId, id) as any
    if (!existing) throw new Error('Factura/remisión no encontrada.')
    if (input.paidAmount == null) paidAmt = round2(Number(existing.paid_amount) || 0)
  }

  const balanceDue = round2(totalAmt - paidAmt)
  const status = statusFromBalance(balanceDue)

  if (input.id) {
    db.prepare(`
      UPDATE production_supplier_invoices SET
        entry_num = ?, receptor = ?, method = ?, status = ?, invoice_date = ?,
        supplier_name = ?, legal_name = ?, folio = ?, format = ?, purchase_order_num = ?,
        description = ?, quantity = ?, unit = ?, unit_cost = ?, subtotal = ?,
        tax_percent = ?, tax_amount = ?, total_amount = ?, paid_amount = ?, balance_due = ?, observations = ?,
        updated_at = datetime('now','utc'), version = version + 1
      WHERE tenant_id = ? AND id = ?
    `).run(
      input.entryNum ?? null, input.receptor ?? null, input.method, status, input.invoiceDate,
      input.supplierName, input.legalName ?? null, input.folio ?? null, input.format ?? null, input.purchaseOrderNum ?? null,
      input.description, Number(input.quantity) || 0, input.unit ?? null, Number(input.unitCost) || 0, subtotal,
      taxPct, taxAmt, totalAmt, paidAmt, balanceDue, input.observations ?? null,
      input.tenantId, id
    )
  } else {
    db.prepare(`
      INSERT INTO production_supplier_invoices (
        id, tenant_id, entry_num, receptor, method, status, invoice_date,
        supplier_name, legal_name, folio, format, purchase_order_num,
        description, quantity, unit, unit_cost, subtotal, tax_percent,
        tax_amount, total_amount, paid_amount, balance_due, observations
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.tenantId, input.entryNum ?? null, input.receptor ?? null, input.method, status, input.invoiceDate,
      input.supplierName, input.legalName ?? null, input.folio ?? null, input.format ?? null, input.purchaseOrderNum ?? null,
      input.description, Number(input.quantity) || 0, input.unit ?? null, Number(input.unitCost) || 0, subtotal, taxPct,
      taxAmt, totalAmt, paidAmt, balanceDue, input.observations ?? null
    )
  }

  applySupplierInvoiceNetting(db, input.tenantId)
  return getSupplierInvoiceRow(db, input.tenantId, id)
}

export function registerSupplierInvoicePayment(input: {
  tenantId: string
  invoiceId: string
  amount: number
  paidAt?: string
  paymentMethod?: string
  reference?: string
  notes?: string
}): ProductionSupplierInvoiceRow {
  const db = getDb()
  const amount = round2(Number(input.amount) || 0)
  if (!(amount > 0)) throw new Error('El monto del pago debe ser mayor a 0.')

  const row = db.prepare('SELECT * FROM production_supplier_invoices WHERE tenant_id = ? AND id = ?').get(input.tenantId, input.invoiceId) as any
  if (!row) throw new Error('Factura/remisión no encontrada.')

  const paidAmount = round2(Number(row.paid_amount) || 0)
  const newPaid = round2(paidAmount + amount)

  db.prepare(`
    UPDATE production_supplier_invoices SET
      paid_amount = ?, updated_at = datetime('now','utc'), version = version + 1
    WHERE tenant_id = ? AND id = ?
  `).run(newPaid, input.tenantId, input.invoiceId)

  applySupplierInvoiceNetting(db, input.tenantId)
  const finalRow = getSupplierInvoiceRow(db, input.tenantId, input.invoiceId)

  const paidAt = input.paidAt || new Date().toISOString().slice(0, 10)
  const parts = [`Pago ${paidAt}: $${amount.toFixed(2)}`]
  if (input.paymentMethod) parts.push(String(input.paymentMethod))
  if (input.reference) parts.push(`Ref: ${String(input.reference)}`)
  if (input.notes) parts.push(String(input.notes))
  parts.push(`Saldo neto: $${(finalRow.balanceDue || 0).toFixed(2)}`)
  const logLine = parts.join(' | ')
  const prevObs = String(row.observations || '').trim()
  const observations = prevObs ? `${prevObs}\n${logLine}` : logLine

  db.prepare(`
    UPDATE production_supplier_invoices SET
      observations = ?, updated_at = datetime('now','utc')
    WHERE tenant_id = ? AND id = ?
  `).run(observations, input.tenantId, input.invoiceId)

  return getSupplierInvoiceRow(db, input.tenantId, input.invoiceId)
}


export function listProductionPieceworkRates(params: { tenantId: string; department?: string; modelType?: string }): ProductionPieceworkRateRow[] {
  const db = getDb()
  const where: string[] = ['tenant_id = ?']
  const sqlParams: any[] = [params.tenantId]
  if (params.department) {
    where.push('department = ?')
    sqlParams.push(params.department)
  }
  if (params.modelType) {
    where.push('model_type = ?')
    sqlParams.push(params.modelType)
  }
  const rows = db.prepare(`SELECT * FROM production_piecework_rates WHERE ${where.join(' AND ')} ORDER BY model_type, fraction_number ASC`).all(...sqlParams) as any[]
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    department: r.department,
    modelType: r.model_type,
    fractionNumber: r.fraction_number,
    fractionName: r.fraction_name,
    pricePerPair: r.price_per_pair,
    notes: r.notes,
    createdAt: r.created_at
  }))
}

export function listProductionPieceworkLogs(params: { tenantId: string; weekNumber?: number; employeeName?: string }): ProductionPieceworkLogRow[] {
  const db = getDb()
  const where: string[] = ['tenant_id = ?']
  const sqlParams: any[] = [params.tenantId]
  if (params.weekNumber) {
    where.push('week_number = ?')
    sqlParams.push(params.weekNumber)
  }
  if (params.employeeName) {
    where.push('employee_name LIKE ?')
    sqlParams.push(`%${params.employeeName.trim()}%`)
  }
  const rows = db.prepare(`SELECT * FROM production_piecework_logs WHERE ${where.join(' AND ')} ORDER BY week_number DESC, employee_name ASC, lote_number ASC`).all(...sqlParams) as any[]
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    employeeId: r.employee_id,
    employeeName: r.employee_name,
    weekNumber: r.week_number,
    year: r.year,
    cedula: r.cedula,
    periodLabel: r.period_label,
    department: r.department,
    fractionNumber: r.fraction_number,
    fractionName: r.fraction_name,
    modelName: r.model_name,
    loteNumber: r.lote_number,
    pairsCount: r.pairs_count,
    ratePerPair: r.rate_per_pair,
    totalAmount: r.total_amount,
    dateLogged: r.date_logged,
    createdAt: r.created_at
  }))
}

export function listProductionDepartmentProgress(params: { tenantId: string; weekNumber?: number; department?: string }): ProductionDepartmentProgressRow[] {
  const db = getDb()
  const where: string[] = ['tenant_id = ?']
  const sqlParams: any[] = [params.tenantId]
  if (params.weekNumber) {
    where.push('week_number = ?')
    sqlParams.push(params.weekNumber)
  }
  if (params.department) {
    where.push('department = ?')
    sqlParams.push(params.department)
  }
  const rows = db.prepare(`SELECT * FROM production_department_progress WHERE ${where.join(' AND ')} ORDER BY department ASC, lote_number ASC`).all(...sqlParams) as any[]
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    department: r.department,
    weekNumber: r.week_number,
    year: r.year,
    dayOfWeek: r.day_of_week,
    clientName: r.client_name,
    loteNumber: r.lote_number,
    pairsCount: r.pairs_count,
    notes: r.notes,
    createdAt: r.created_at
  }))
}

export function listProductionPiochas(params: { tenantId: string; status?: string; q?: string }): ProductionPiochaRow[] {
  const db = getDb()
  const where: string[] = ['tenant_id = ?']
  const sqlParams: any[] = [params.tenantId]
  if (params.status && params.status !== 'all') {
    where.push('status = ?')
    sqlParams.push(params.status)
  }
  if (params.q) {
    const term = `%${params.q.trim()}%`
    where.push('(folio LIKE ? OR order_number LIKE ? OR style_number LIKE ? OR defect_reason LIKE ? OR department LIKE ?)')
    sqlParams.push(term, term, term, term, term)
  }
  const rows = db.prepare(`SELECT * FROM production_piochas WHERE ${where.join(' AND ')} ORDER BY date_reported DESC, folio DESC`).all(...sqlParams) as any[]
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    folio: r.folio,
    dateReported: r.date_reported,
    orderNumber: r.order_number,
    styleNumber: r.style_number,
    styleDescription: r.style_description,
    department: r.department,
    model: r.model,
    size: r.size,
    width: r.width,
    pairsCount: r.pairs_count,
    loteNumber: r.lote_number,
    defectReason: r.defect_reason,
    chargeAmount: r.charge_amount,
    responsiblePerson: r.responsible_person,
    status: r.status,
    createdAt: r.created_at
  }))
}

export function saveProductionPiocha(input: SaveProductionPiochaInput): ProductionPiochaRow {
  const db = getDb()
  const id = input.id || uuidv4()
  const now = new Date().toISOString()
  if (input.id) {
    db.prepare(`
      UPDATE production_piochas SET
        folio = ?, date_reported = ?, order_number = ?, style_number = ?,
        style_description = ?, department = ?, model = ?, size = ?, width = ?,
        pairs_count = ?, lote_number = ?, defect_reason = ?, charge_amount = ?,
        responsible_person = ?, status = ?, version = version + 1
      WHERE tenant_id = ? AND id = ?
    `).run(
      input.folio || 'PIO-2026-NUEVA', input.dateReported ?? null, input.orderNumber ?? null,
      input.styleNumber ?? null, input.styleDescription ?? null, input.department,
      input.model ?? null, input.size ?? null, input.width ?? null, input.pairsCount,
      input.loteNumber ?? null, input.defectReason ?? null, input.chargeAmount ?? 0,
      input.responsiblePerson ?? null, input.status || 'pendiente',
      input.tenantId, id
    )
  } else {
    const cRow = db.prepare('SELECT COUNT(*) as c FROM production_piochas WHERE tenant_id = ?').get(input.tenantId) as any
    const folio = input.folio || `PIO-2026-${String((cRow?.c || 0) + 1).padStart(3, '0')}`
    db.prepare(`
      INSERT INTO production_piochas (
        id, tenant_id, folio, date_reported, order_number, style_number,
        style_description, department, model, size, width, pairs_count,
        lote_number, defect_reason, charge_amount, responsible_person, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.tenantId, folio, input.dateReported || now.split('T')[0], input.orderNumber ?? null,
      input.styleNumber ?? null, input.styleDescription ?? null, input.department,
      input.model ?? null, input.size ?? null, input.width ?? null, input.pairsCount,
      input.loteNumber ?? null, input.defectReason ?? null, input.chargeAmount ?? 0,
      input.responsiblePerson ?? null, input.status || 'pendiente'
    )
  }
  const row = db.prepare('SELECT * FROM production_piochas WHERE tenant_id = ? AND id = ?').get(input.tenantId, id) as any
  return {
    id: row.id,
    tenantId: row.tenant_id,
    folio: row.folio,
    dateReported: row.date_reported,
    orderNumber: row.order_number,
    styleNumber: row.style_number,
    styleDescription: row.style_description,
    department: row.department,
    model: row.model,
    size: row.size,
    width: row.width,
    pairsCount: row.pairs_count,
    loteNumber: row.lote_number,
    defectReason: row.defect_reason,
    chargeAmount: row.charge_amount,
    responsiblePerson: row.responsible_person,
    status: row.status,
    createdAt: row.created_at
  }
}

