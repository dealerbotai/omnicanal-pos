import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  Download,
  Boxes,
  ReceiptText,
  TrendingUp,
  Truck,
  Users,
  AlertTriangle,
  type LucideIcon
} from 'lucide-react'
import { TENANT_ID, errMessage, money } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import { useAuth } from '../app/AuthProvider'
import { paymentLabel } from '../components/pos/payment-labels'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TDMoney,
  TH,
  THead,
  TR,
  useTableGrouping,
  type BadgeTone,
  type TableGroupOption,
  type TableGroupedRow
} from '../components/ui'

const PURCHASE_STATUS: Record<string, { tone: BadgeTone; label: string }> = {
  draft: { tone: 'neutral', label: 'Borrador' },
  ordered: { tone: 'info', label: 'Pedido' },
  partial: { tone: 'warning', label: 'Parcial' },
  received: { tone: 'success', label: 'Recibido' },
  cancelled: { tone: 'danger', label: 'Cancelado' }
}

type SalesByDayRow = { day: string; tickets: number; total: number }
type SalesByPaymentRow = { method: string; tickets: number; total: number }
type TopProductRow = {
  productId: string
  productName: string
  sku: string
  qty: number
  revenue: number
}
type TopCustomerRow = { customerName: string; tickets: number; total: number }
type SupplierRow = { supplierName: string; orders: number; total: number }
type PurchaseStatusRow = { status: string; orders: number; total: number }
type WarehouseRow = {
  warehouseCode: string
  warehouseName: string
  skus: number
  units: number
  costValue: number
}
type LowStockRow = {
  productId: string
  variantId: string
  productName: string
  sku: string
  warehouseCode: string
  quantityAvailable: number
  minStock: number
}

const SALES_BY_DAY_GROUP_OPTIONS: TableGroupOption<SalesByDayRow>[] = [
  { value: 'day', label: 'Día', key: (row) => row.day || 'Sin dato' }
]

const SALES_BY_PAYMENT_GROUP_OPTIONS: TableGroupOption<SalesByPaymentRow>[] = [
  { value: 'method', label: 'Forma de pago', key: (row) => row.method || 'Sin dato' }
]

const TOP_PRODUCT_GROUP_OPTIONS: TableGroupOption<TopProductRow>[] = [
  { value: 'productId', label: 'Producto', key: (row) => row.productId || 'Sin dato' },
  { value: 'sku', label: 'SKU', key: (row) => row.sku || 'Sin dato' }
]

const TOP_CUSTOMER_GROUP_OPTIONS: TableGroupOption<TopCustomerRow>[] = [
  { value: 'customerName', label: 'Cliente', key: (row) => row.customerName || 'Sin dato' }
]

const SUPPLIER_GROUP_OPTIONS: TableGroupOption<SupplierRow>[] = [
  { value: 'supplierName', label: 'Proveedor', key: (row) => row.supplierName || 'Sin dato' }
]

const PURCHASE_STATUS_GROUP_OPTIONS: TableGroupOption<PurchaseStatusRow>[] = [
  {
    value: 'status',
    label: 'Estado',
    key: (row) => PURCHASE_STATUS[row.status]?.label || row.status || 'Sin dato'
  }
]

const WAREHOUSE_GROUP_OPTIONS: TableGroupOption<WarehouseRow>[] = [
  { value: 'warehouseCode', label: 'Almacén', key: (row) => row.warehouseCode || 'Sin dato' }
]

const LOW_STOCK_GROUP_OPTIONS: TableGroupOption<LowStockRow>[] = [
  { value: 'warehouseCode', label: 'Almacén', key: (row) => row.warehouseCode || 'Sin dato' },
  { value: 'productId', label: 'Producto', key: (row) => row.productId || 'Sin dato' }
]

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function daysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const csvCell = (value: unknown): string => {
  const s = value == null ? '' : String(value)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function ReportsPage() {
  const { warehouses } = useWarehouses()
  const { can } = useAuth()
  const canExport = can('reports.export')

  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(today())
  const [warehouseId, setWarehouseId] = useState('')

  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const res = await window.posApi.reports.overview({
        tenantId: TENANT_ID,
        warehouseId: warehouseId || undefined,
        from: from || undefined,
        to: to || undefined,
        topLimit: 10
      })
      setData(res)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const sales = data?.sales
  const purchases = data?.purchases
  const inventory = data?.inventory
  const counts = data?.counts

  const salesByDay = (sales?.byDay ?? []) as SalesByDayRow[]
  const salesByPayment = (sales?.byPayment ?? []) as SalesByPaymentRow[]
  const topProducts = (data?.topProducts ?? []) as TopProductRow[]
  const topCustomers = (data?.topCustomers ?? []) as TopCustomerRow[]
  const bySupplier = (purchases?.bySupplier ?? []) as SupplierRow[]
  const byStatus = (purchases?.byStatus ?? []) as PurchaseStatusRow[]
  const byWarehouse = (inventory?.byWarehouse ?? []) as WarehouseRow[]
  const lowStock = (inventory?.lowStock ?? []) as LowStockRow[]

  const dayGroup = useTableGrouping(salesByDay, SALES_BY_DAY_GROUP_OPTIONS, (row) => row.total || 0)
  const paymentGroup = useTableGrouping(
    salesByPayment,
    SALES_BY_PAYMENT_GROUP_OPTIONS,
    (row) => row.total || 0
  )
  const productGroup = useTableGrouping(
    topProducts,
    TOP_PRODUCT_GROUP_OPTIONS,
    (row) => row.revenue || 0
  )
  const customerGroup = useTableGrouping(
    topCustomers,
    TOP_CUSTOMER_GROUP_OPTIONS,
    (row) => row.total || 0
  )
  const supplierGroup = useTableGrouping(
    bySupplier,
    SUPPLIER_GROUP_OPTIONS,
    (row) => row.total || 0
  )
  const statusGroup = useTableGrouping(byStatus, PURCHASE_STATUS_GROUP_OPTIONS, (row) => row.total || 0)
  const warehouseGroup = useTableGrouping(
    byWarehouse,
    WAREHOUSE_GROUP_OPTIONS,
    (row) => row.costValue || 0
  )
  const lowStockGroup = useTableGrouping(lowStock, LOW_STOCK_GROUP_OPTIONS)

  const reportCsv = useMemo(() => {
    const lines: string[] = []
    const stamp = `${from || 'inicio'} a ${to || 'hoy'}`
    lines.push('Reporte general')
    lines.push(`Rango,${csvCell(stamp)}`)
    lines.push('')
    lines.push('Ventas')
    lines.push('Tickets,Pagados,Anulados,Subtotal,IVA,Total,TicketPromedio')
    if (sales) {
      lines.push(
        [
          sales.tickets,
          sales.paid,
          sales.voided,
          Number(sales.subtotal ?? 0).toFixed(2),
          Number(sales.tax ?? 0).toFixed(2),
          Number(sales.total ?? 0).toFixed(2),
          Number(sales.ticketAvg ?? 0).toFixed(2)
        ].join(',')
      )
    }
    lines.push('')
    lines.push('Top productos')
    lines.push('SKU,Producto,Cantidad,Ingresos')
    for (const p of data?.topProducts || []) {
      lines.push([csvCell(p.sku), csvCell(p.productName), p.qty, Number(p.revenue ?? 0).toFixed(2)].join(','))
    }
    lines.push('')
    lines.push('Top clientes')
    lines.push('Cliente,Tickets,Total')
    for (const c of data?.topCustomers || []) {
      lines.push([csvCell(c.customerName), c.tickets, Number(c.total ?? 0).toFixed(2)].join(','))
    }
    lines.push('')
    lines.push('Compras por proveedor')
    lines.push('Proveedor,Pedidos,Total')
    for (const s of purchases?.bySupplier || []) {
      lines.push([csvCell(s.supplierName), s.orders, Number(s.total ?? 0).toFixed(2)].join(','))
    }
    lines.push('')
    lines.push('Inventario por almacén')
    lines.push('Almacen,SKUs,Unidades,ValorCosto')
    for (const w of inventory?.byWarehouse || []) {
      lines.push(
        [csvCell(`${w.warehouseCode} ${w.warehouseName}`), w.skus, w.units, Number(w.costValue ?? 0).toFixed(2)].join(',')
      )
    }
    lines.push('')
    lines.push('Bajo stock')
    lines.push('SKU,Producto,Almacen,Disponible,Minimo')
    for (const l of inventory?.lowStock || []) {
      lines.push(
        [csvCell(l.sku), csvCell(l.productName), l.warehouseCode, l.quantityAvailable, l.minStock].join(',')
      )
    }
    return lines.join('\r\n')
  }, [data, from, to, sales, purchases, inventory])

  async function exportCsv() {
    setExporting(true)
    setError('')
    setNotice('')
    try {
      const stamp = new Date().toISOString().slice(0, 10)
      const res = await window.posApi.exportData.saveCsv({
        filename: `reporte-general-${stamp}.csv`,
        csv: reportCsv,
        title: 'Exportar reporte general'
      })
      if (res.canceled) setNotice('Exportación cancelada')
      else if (res.ok) setNotice(`Exportado en ${res.path}`)
      else setError('No se pudo exportar')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Reportes"
        subtitle="Resumen de ventas, compras, inventario y clientes."
        actions={
          canExport ? (
            <Button
              variant="secondary"
              icon={<Download size={16} />}
              loading={exporting}
              disabled={!data}
              onClick={() => void exportCsv()}
            >
              Exportar reporte
            </Button>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <CardHeader title="Filtros" description="El reporte respeta el rango de fechas y el almacén." />
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Field label="Desde">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Hasta">
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Almacén">
              <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                <option value="">Todos</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Button variant="primary" fullWidth loading={loading} onClick={() => void load()}>
                Consultar
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setFrom(daysAgo(29))
                  setTo(today())
                  setWarehouseId('')
                }}
              >
                Limpiar
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {loading && !data ? (
        <SkeletonRows rows={4} cols={6} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Metric
              icon={TrendingUp}
              label="Ventas"
              value={money(sales?.total)}
              hint={`${sales?.paid ?? 0} ticket(s) pagados`}
            />
            <Metric icon={ReceiptText} label="Ticket promedio" value={money(sales?.ticketAvg)} hint={`IVA ${money(sales?.tax)}`} />
            <Metric
              icon={Truck}
              label="Compras recibidas"
              value={money(purchases?.receivedTotal)}
              hint={`${money(purchases?.pendingTotal)} pendiente`}
            />
            <Metric
              icon={Boxes}
              label="Valor de inventario"
              value={money(inventory?.costValue)}
              hint={`Margen pot. ${money(inventory?.margin)}`}
            />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Metric icon={BarChart3} label="SKUs en stock" value={String(inventory?.skus ?? 0)} hint={`${inventory?.units ?? 0} unidades`} />
            <Metric
              icon={AlertTriangle}
              label="Bajo stock"
              value={String(inventory?.lowStock?.length ?? 0)}
              hint={`${inventory?.outOfStock ?? 0} sin existencia`}
              highlight={(inventory?.lowStock?.length ?? 0) > 0}
            />
            <Metric
              icon={Users}
              label="Clientes activos"
              value={String(counts?.customersActive ?? 0)}
              hint={`${counts?.customers ?? 0} en total`}
            />
            <Metric
              icon={Truck}
              label="Proveedores activos"
              value={String(counts?.suppliersActive ?? 0)}
              hint={`${counts?.suppliers ?? 0} en total`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card>
              <TableToolbar
                title="Ventas por día"
                count={salesByDay.length}
                countLabel="día(s)"
                icon={<BarChart3 size={15} />}
                groupBy={dayGroup.groupBy}
                onGroupByChange={dayGroup.changeGroupBy}
                groupOptions={SALES_BY_DAY_GROUP_OPTIONS}
              />
              {salesByDay.length ? (
                <div className="max-h-80 overflow-y-auto">
                  <Table>
                    <THead>
                      <TR>
                        <TH className="data-cell-date">Día</TH>
                        <TH align="right" className="data-cell-num">Tickets</TH>
                        <TH align="right" className="data-cell-num">Total</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {dayGroup.groupedRows.map((row: TableGroupedRow<SalesByDayRow>) => {
                        if (row.kind === 'group') {
                          return (
                            <TableGroupRow
                              key={`group-${row.key}`}
                              group={row}
                              colSpan={3}
                              onToggle={() => dayGroup.toggleGroup(row.key)}
                            />
                          )
                        }
                        const d = row.row
                        return (
                          <TR key={`${d.day}-${row.index}`}>
                            <TD className="data-cell-date nums">{d.day}</TD>
                            <TD align="right" className="data-cell-num nums">
                              {d.tickets}
                            </TD>
                            <TDMoney>{money(d.total)}</TDMoney>
                          </TR>
                        )
                      })}
                    </TBody>
                  </Table>
                </div>
              ) : (
                <EmptyState icon={BarChart3} title="Sin ventas" description="No hay ventas en el rango seleccionado." />
              )}
            </Card>

            <Card>
              <TableToolbar
                title="Ventas por forma de pago"
                count={salesByPayment.length}
                countLabel="formas de pago"
                icon={<ReceiptText size={15} />}
                groupBy={paymentGroup.groupBy}
                onGroupByChange={paymentGroup.changeGroupBy}
                groupOptions={SALES_BY_PAYMENT_GROUP_OPTIONS}
              />
              {salesByPayment.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Forma</TH>
                        <TH align="right" className="data-cell-num">Tickets</TH>
                        <TH align="right" className="data-cell-num">Total</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {paymentGroup.groupedRows.map((row: TableGroupedRow<SalesByPaymentRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={3}
                            onToggle={() => paymentGroup.toggleGroup(row.key)}
                          />
                        )
                      }
                      const p = row.row
                      return (
                        <TR key={`${p.method}-${row.index}`}>
                          <TD className="data-cell-primary">{paymentLabel(p.method)}</TD>
                          <TD align="right" className="data-cell-num nums">
                            {p.tickets}
                          </TD>
                          <TDMoney>{money(p.total)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={ReceiptText} title="Sin pagos" description="Aún no hay ventas pagadas en el rango." />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card>
              <TableToolbar
                title="Top productos"
                count={topProducts.length}
                countLabel="productos · por ingresos"
                icon={<TrendingUp size={15} />}
                groupBy={productGroup.groupBy}
                onGroupByChange={productGroup.changeGroupBy}
                groupOptions={TOP_PRODUCT_GROUP_OPTIONS}
              />
              {topProducts.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Producto</TH>
                        <TH align="right" className="data-cell-num">Cantidad</TH>
                        <TH align="right" className="data-cell-num">Ingresos</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {productGroup.groupedRows.map((row: TableGroupedRow<TopProductRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={3}
                            onToggle={() => productGroup.toggleGroup(row.key)}
                            sumLabel="Ingresos"
                          />
                        )
                      }
                      const p = row.row
                      return (
                        <TR key={`${p.productId}-${row.index}`}>
                          <TD className="data-cell-primary min-w-0">
                            <span className="block truncate text-ink">{p.productName}</span>
                            <span className="block text-xs text-ink-muted font-mono">{p.sku}</span>
                          </TD>
                          <TD align="right" className="data-cell-num nums">
                            {p.qty}
                          </TD>
                          <TDMoney>{money(p.revenue)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={TrendingUp} title="Sin productos vendidos" />
              )}
            </Card>

            <Card>
              <TableToolbar
                title="Top clientes"
                count={topCustomers.length}
                countLabel="clientes · por consumo"
                icon={<Users size={15} />}
                groupBy={customerGroup.groupBy}
                onGroupByChange={customerGroup.changeGroupBy}
                groupOptions={TOP_CUSTOMER_GROUP_OPTIONS}
              />
              {topCustomers.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Cliente</TH>
                        <TH align="right" className="data-cell-num">Tickets</TH>
                        <TH align="right" className="data-cell-num">Total</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {customerGroup.groupedRows.map((row: TableGroupedRow<TopCustomerRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={3}
                            onToggle={() => customerGroup.toggleGroup(row.key)}
                          />
                        )
                      }
                      const c = row.row
                      return (
                        <TR key={`${c.customerName}-${row.index}`}>
                          <TD className="data-cell-primary truncate text-ink">{c.customerName}</TD>
                          <TD align="right" className="data-cell-num nums">
                            {c.tickets}
                          </TD>
                          <TDMoney>{money(c.total)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={Users} title="Sin clientes" description="No hay ventas asociadas a clientes." />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card>
              <TableToolbar
                title="Compras por proveedor"
                count={bySupplier.length}
                countLabel="proveedores · sin cancelados"
                icon={<Truck size={15} />}
                groupBy={supplierGroup.groupBy}
                onGroupByChange={supplierGroup.changeGroupBy}
                groupOptions={SUPPLIER_GROUP_OPTIONS}
              />
              {bySupplier.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Proveedor</TH>
                        <TH align="right" className="data-cell-num">Pedidos</TH>
                        <TH align="right" className="data-cell-num">Total</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {supplierGroup.groupedRows.map((row: TableGroupedRow<SupplierRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={3}
                            onToggle={() => supplierGroup.toggleGroup(row.key)}
                          />
                        )
                      }
                      const s = row.row
                      return (
                        <TR key={`${s.supplierName}-${row.index}`}>
                          <TD className="data-cell-primary truncate text-ink">{s.supplierName}</TD>
                          <TD align="right" className="data-cell-num nums">
                            {s.orders}
                          </TD>
                          <TDMoney>{money(s.total)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={Truck} title="Sin compras" description="No hay pedidos a proveedores en el rango." />
              )}
            </Card>

            <Card>
              <TableToolbar
                title="Compras por estado"
                count={byStatus.length}
                countLabel="pedidos"
                icon={<Truck size={15} />}
                groupBy={statusGroup.groupBy}
                onGroupByChange={statusGroup.changeGroupBy}
                groupOptions={PURCHASE_STATUS_GROUP_OPTIONS}
              />
              {byStatus.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Estado</TH>
                        <TH align="right" className="data-cell-num">Pedidos</TH>
                        <TH align="right" className="data-cell-num">Total</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {statusGroup.groupedRows.map((row: TableGroupedRow<PurchaseStatusRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={3}
                            onToggle={() => statusGroup.toggleGroup(row.key)}
                          />
                        )
                      }
                      const s = row.row
                      const conf = PURCHASE_STATUS[s.status] || { tone: 'neutral' as BadgeTone, label: s.status }
                      return (
                        <TR key={`${s.status}-${row.index}`}>
                          <TD className="data-cell-primary">
                            <Badge tone={conf.tone}>{conf.label}</Badge>
                          </TD>
                          <TD align="right" className="data-cell-num nums">
                            {s.orders}
                          </TD>
                          <TDMoney>{money(s.total)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={Truck} title="Sin pedidos" />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card>
              <TableToolbar
                title="Inventario por almacén"
                count={byWarehouse.length}
                countLabel="almacenes · valor a costo"
                icon={<Boxes size={15} />}
                groupBy={warehouseGroup.groupBy}
                onGroupByChange={warehouseGroup.changeGroupBy}
                groupOptions={WAREHOUSE_GROUP_OPTIONS}
              />
              {byWarehouse.length ? (
                <Table>
                  <THead>
                    <TR>
                        <TH className="data-cell-primary">Almacén</TH>
                        <TH align="right" className="data-cell-num">SKUs</TH>
                        <TH align="right" className="data-cell-num">Unidades</TH>
                        <TH align="right" className="data-cell-num">Costo</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {warehouseGroup.groupedRows.map((row: TableGroupedRow<WarehouseRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={4}
                            onToggle={() => warehouseGroup.toggleGroup(row.key)}
                            sumLabel="Costo"
                          />
                        )
                      }
                      const w = row.row
                      return (
                        <TR key={`${w.warehouseCode}-${row.index}`}>
                          <TD className="data-cell-primary min-w-0">
                            <span className="block truncate text-ink">
                              {w.warehouseName}
                            </span>
                            <span className="block text-xs text-ink-muted font-mono">{w.warehouseCode}</span>
                          </TD>
                          <TD align="right" className="data-cell-num nums">
                            {w.skus}
                          </TD>
                          <TD align="right" className="data-cell-num nums">
                            {w.units}
                          </TD>
                          <TDMoney>{money(w.costValue)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              ) : (
                <EmptyState icon={Boxes} title="Sin inventario" />
              )}
            </Card>

            <Card>
              <TableToolbar
                title="Bajo stock"
                count={lowStock.length}
                countLabel="productos · en o por debajo del mínimo"
                icon={<AlertTriangle size={15} />}
                groupBy={lowStockGroup.groupBy}
                onGroupByChange={lowStockGroup.changeGroupBy}
                groupOptions={LOW_STOCK_GROUP_OPTIONS}
              />
              {lowStock.length ? (
                <div className="max-h-80 overflow-y-auto">
                  <Table>
                    <THead>
                      <TR>
                        <TH className="data-cell-primary">Producto</TH>
                        <TH>Almacén</TH>
                        <TH align="right" className="data-cell-num">Disp.</TH>
                        <TH align="right" className="data-cell-num">Mín.</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {lowStockGroup.groupedRows.map((row: TableGroupedRow<LowStockRow>) => {
                        if (row.kind === 'group') {
                          return (
                            <TableGroupRow
                              key={`group-${row.key}`}
                              group={row}
                              colSpan={4}
                              onToggle={() => lowStockGroup.toggleGroup(row.key)}
                            />
                          )
                        }
                        const l = row.row
                        return (
                          <TR key={`${l.productId}-${l.variantId}-${l.warehouseCode}-${row.index}`}>
                            <TD className="data-cell-primary min-w-0">
                              <span className="block truncate text-ink">{l.productName}</span>
                              <span className="block text-xs text-ink-muted font-mono">{l.sku}</span>
                            </TD>
                            <TD className="font-mono text-xs">{l.warehouseCode}</TD>
                            <TD align="right" className="data-cell-num">
                              <Badge tone={l.quantityAvailable <= 0 ? 'danger' : 'warning'}>{l.quantityAvailable}</Badge>
                            </TD>
                            <TD align="right" className="data-cell-num nums">
                              {l.minStock}
                            </TD>
                          </TR>
                        )
                      })}
                    </TBody>
                  </Table>
                </div>
              ) : (
                <EmptyState icon={AlertTriangle} title="Todo en orden" description="Ningún producto por debajo del mínimo." />
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

function Metric({
  icon: Icon,
  label,
  value,
  hint,
  highlight
}: {
  icon: LucideIcon
  label: string
  value: string
  hint?: string
  highlight?: boolean
}) {
  return (
    <Card className={highlight ? 'p-4 border-warning-line' : 'p-4'}>
      <div className="flex items-center gap-2 text-ink-muted">
        <Icon size={15} />
        <p className="text-xs uppercase tracking-wide">{label}</p>
      </div>
      <p className="text-xl font-semibold mt-1.5 nums text-ink">{value}</p>
      {hint ? <p className="text-xs text-ink-muted mt-1">{hint}</p> : null}
    </Card>
  )
}
