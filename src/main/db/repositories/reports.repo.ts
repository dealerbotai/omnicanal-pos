import type { ReportsOverviewResult } from '../../../shared/types/contracts/channels-and-reports.contract'
import { getDb } from '../client'

type Range = { tenantId: string; warehouseId?: string; from?: string; to?: string }

function salesFilters(params: Range) {
  const where = ['s.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (params.warehouseId) {
    where.push('s.warehouse_id = ?')
    args.push(params.warehouseId)
  }
  if (params.from) {
    where.push('s.sold_at >= ?')
    args.push(params.from)
  }
  if (params.to) {
    where.push("s.sold_at < datetime(?, '+1 day')")
    args.push(params.to)
  }
  return { clause: where.join(' AND '), args }
}

export function reportsOverview(params: Range & { topLimit?: number }): ReportsOverviewResult {
  const db = getDb()
  const topLimit = Math.min(Math.max(params.topLimit ?? 10, 1), 50)
  const { clause, args } = salesFilters(params)

  const salesTotals = db
    .prepare(
      `SELECT COUNT(*) as tickets,
              IFNULL(SUM(CASE WHEN s.status='paid' THEN s.total_amount ELSE 0 END),0) as total,
              IFNULL(SUM(CASE WHEN s.status='paid' THEN s.subtotal ELSE 0 END),0) as subtotal,
              IFNULL(SUM(CASE WHEN s.status='paid' THEN s.tax_amount ELSE 0 END),0) as tax,
              IFNULL(SUM(CASE WHEN s.status='void' THEN 1 ELSE 0 END),0) as voided,
              IFNULL(SUM(CASE WHEN s.status='paid' THEN 1 ELSE 0 END),0) as paid
       FROM sales s WHERE ${clause}`
    )
    .get(...args) as any

  const salesByDay = db
    .prepare(
      `SELECT date(s.sold_at) as day, COUNT(*) as tickets, IFNULL(SUM(s.total_amount),0) as total
       FROM sales s WHERE ${clause} AND s.status='paid'
       GROUP BY date(s.sold_at) ORDER BY day DESC LIMIT 30`
    )
    .all(...args)

  const salesByPayment = db
    .prepare(
      `SELECT IFNULL(s.payment_method,'other') as method, COUNT(*) as tickets, IFNULL(SUM(s.total_amount),0) as total
       FROM sales s WHERE ${clause} AND s.status='paid'
       GROUP BY IFNULL(s.payment_method,'other') ORDER BY total DESC`
    )
    .all(...args)

  const salesByWarehouse = db
    .prepare(
      `SELECT w.code as warehouseCode, w.name as warehouseName, COUNT(*) as tickets, IFNULL(SUM(s.total_amount),0) as total
       FROM sales s JOIN warehouses w ON w.id = s.warehouse_id
       WHERE ${clause} AND s.status='paid'
       GROUP BY s.warehouse_id ORDER BY total DESC`
    )
    .all(...args)

  const pWhere = ['po.tenant_id = ?']
  const pArgs: unknown[] = [params.tenantId]
  if (params.warehouseId) {
    pWhere.push('po.warehouse_id = ?')
    pArgs.push(params.warehouseId)
  }
  if (params.from) {
    pWhere.push('po.created_at >= ?')
    pArgs.push(params.from)
  }
  if (params.to) {
    pWhere.push("po.created_at < datetime(?, '+1 day')")
    pArgs.push(params.to)
  }
  const pClause = pWhere.join(' AND ')

  const purchaseTotals = db
    .prepare(
      `SELECT COUNT(*) as orders,
              IFNULL(SUM(CASE WHEN po.status='received' THEN po.total_amount ELSE 0 END),0) as receivedTotal,
              IFNULL(SUM(CASE WHEN po.status IN ('draft','ordered','partial') THEN po.total_amount ELSE 0 END),0) as pendingTotal
       FROM purchase_orders po WHERE ${pClause}`
    )
    .get(...pArgs) as any

  const purchasesBySupplier = db
    .prepare(
      `SELECT IFNULL(s.name,'(sin proveedor)') as supplierName, COUNT(*) as orders,
              IFNULL(SUM(po.total_amount),0) as total
       FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id
       WHERE ${pClause} AND po.status <> 'cancelled'
       GROUP BY po.supplier_id ORDER BY total DESC LIMIT ?`
    )
    .all(...pArgs, topLimit)

  const purchasesByStatus = db
    .prepare(
      `SELECT po.status, COUNT(*) as orders, IFNULL(SUM(po.total_amount),0) as total
       FROM purchase_orders po WHERE ${pClause}
       GROUP BY po.status ORDER BY orders DESC`
    )
    .all(...pArgs)

  const topProducts = db
    .prepare(
      `SELECT si.product_id as productId, p.name as productName, p.sku,
              IFNULL(SUM(si.quantity),0) as qty, IFNULL(SUM(si.line_total),0) as revenue
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
       WHERE ${clause} AND s.status='paid'
       GROUP BY si.product_id ORDER BY revenue DESC LIMIT ?`
    )
    .all(...args, topLimit)

  const topCustomers = db
    .prepare(
      `SELECT IFNULL(c.name,'(sin cliente)') as customerName, COUNT(*) as tickets,
              IFNULL(SUM(s.total_amount),0) as total
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       WHERE ${clause} AND s.status='paid'
       GROUP BY s.customer_id ORDER BY total DESC LIMIT ?`
    )
    .all(...args, topLimit)

  const invWhere = ['i.tenant_id = ?']
  const invArgs: unknown[] = [params.tenantId]
  if (params.warehouseId) {
    invWhere.push('i.warehouse_id = ?')
    invArgs.push(params.warehouseId)
  }
  const invClause = invWhere.join(' AND ')

  const inventoryTotals = db
    .prepare(
      `SELECT COUNT(*) as skus, IFNULL(SUM(i.quantity_on_hand),0) as units,
              IFNULL(SUM(i.quantity_on_hand * p.cost_price),0) as costValue,
              IFNULL(SUM(i.quantity_on_hand * COALESCE(v.price_override, p.sale_price)),0) as retailValue
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       LEFT JOIN product_variants v ON v.id = i.variant_id
       WHERE ${invClause} AND i.quantity_on_hand > 0`
    )
    .get(...invArgs) as any

  const inventoryByWarehouse = db
    .prepare(
      `SELECT w.code as warehouseCode, w.name as warehouseName, w.role_type as roleType,
              COUNT(*) as skus, IFNULL(SUM(i.quantity_on_hand),0) as units,
              IFNULL(SUM(i.quantity_on_hand * p.cost_price),0) as costValue
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       JOIN warehouses w ON w.id = i.warehouse_id
       WHERE i.tenant_id=? AND i.quantity_on_hand > 0
       GROUP BY i.warehouse_id ORDER BY units DESC`
    )
    .all(params.tenantId)

  const lowStock = db
    .prepare(
      `SELECT i.product_id as productId, p.name as productName, p.sku, i.variant_id as variantId,
              w.code as warehouseCode, i.quantity_available as quantityAvailable, i.min_stock as minStock
       FROM inventory i
       JOIN products p ON p.id = i.product_id
       JOIN warehouses w ON w.id = i.warehouse_id
       WHERE ${invClause} AND i.min_stock > 0 AND i.quantity_available <= i.min_stock
       ORDER BY (i.min_stock - i.quantity_available) DESC, p.name ASC
       LIMIT ?`
    )
    .all(...invArgs, topLimit)

  const outOfStock = db
    .prepare(
      `SELECT COUNT(*) as c FROM inventory i WHERE ${invClause} AND i.quantity_on_hand <= 0`
    )
    .get(...invArgs) as any

  const customers = db
    .prepare(
      `SELECT COUNT(*) as total, IFNULL(SUM(CASE WHEN is_active=1 THEN 1 ELSE 0 END),0) as active
       FROM customers WHERE tenant_id=?`
    )
    .get(params.tenantId) as any

  const suppliers = db
    .prepare(
      `SELECT COUNT(*) as total, IFNULL(SUM(CASE WHEN is_active=1 THEN 1 ELSE 0 END),0) as active
       FROM suppliers WHERE tenant_id=?`
    )
    .get(params.tenantId) as any

  const ticketAvg = salesTotals?.paid > 0 ? Math.round((salesTotals.total / salesTotals.paid) * 100) / 100 : 0

  return {
    range: { from: params.from || null, to: params.to || null, warehouseId: params.warehouseId || null },
    sales: {
      tickets: salesTotals?.tickets ?? 0,
      paid: salesTotals?.paid ?? 0,
      voided: salesTotals?.voided ?? 0,
      subtotal: salesTotals?.subtotal ?? 0,
      tax: salesTotals?.tax ?? 0,
      total: salesTotals?.total ?? 0,
      ticketAvg,
      byDay: salesByDay as ReportsOverviewResult['sales']['byDay'],
      byPayment: salesByPayment as ReportsOverviewResult['sales']['byPayment'],
      byWarehouse: salesByWarehouse as ReportsOverviewResult['sales']['byWarehouse']
    },
    purchases: {
      orders: purchaseTotals?.orders ?? 0,
      receivedTotal: purchaseTotals?.receivedTotal ?? 0,
      pendingTotal: purchaseTotals?.pendingTotal ?? 0,
      bySupplier: purchasesBySupplier as ReportsOverviewResult['purchases']['bySupplier'],
      byStatus: purchasesByStatus as ReportsOverviewResult['purchases']['byStatus']
    },
    inventory: {
      skus: inventoryTotals?.skus ?? 0,
      units: inventoryTotals?.units ?? 0,
      costValue: inventoryTotals?.costValue ?? 0,
      retailValue: inventoryTotals?.retailValue ?? 0,
      margin: Math.round(((inventoryTotals?.retailValue ?? 0) - (inventoryTotals?.costValue ?? 0)) * 100) / 100,
      byWarehouse: inventoryByWarehouse as ReportsOverviewResult['inventory']['byWarehouse'],
      lowStock: lowStock as ReportsOverviewResult['inventory']['lowStock'],
      outOfStock: outOfStock?.c ?? 0
    },
    topProducts: topProducts as ReportsOverviewResult['topProducts'],
    topCustomers: topCustomers as ReportsOverviewResult['topCustomers'],
    counts: {
      customers: customers?.total ?? 0,
      customersActive: customers?.active ?? 0,
      suppliers: suppliers?.total ?? 0,
      suppliersActive: suppliers?.active ?? 0
    }
  }
}
