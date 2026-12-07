import { useEffect, useMemo, useState } from 'react'
import { Banknote, Download, FileSpreadsheet, Printer, ReceiptText } from 'lucide-react'
import { TENANT_ID, errMessage, fmtDate, fmtDateTime, money } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import { useAuth } from '../app/AuthProvider'
import { paymentLabel } from '../components/pos/payment-labels'
import { TicketModal, type TicketSale } from '../components/pos/TicketModal'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  StatusBadge,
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
  type TableGroupOption
} from '../components/ui'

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

const SALE_GROUP_OPTIONS: TableGroupOption<any>[] = [
  { value: 'paymentMethod', label: 'Forma de pago', key: (s) => paymentLabel(s.paymentMethod) },
  { value: 'status', label: 'Estado', key: (s) => String(s.status || 'Sin estatus') },
  {
    value: 'customer',
    label: 'Cliente',
    key: (s) => s.customerName || 'Público en General'
  }
]

const SALE_DAY_GROUP_OPTIONS: TableGroupOption<any>[] = [
  { value: 'day', label: 'Día', key: (d) => String(d.day || 'Sin día') }
]

export function SalesPage() {
  const { warehouses } = useWarehouses()
  const { can } = useAuth()
  const [from, setFrom] = useState(daysAgo(6))
  const [to, setTo] = useState(today())
  const [warehouseId, setWarehouseId] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')

  const [rows, setRows] = useState<any[]>([])
  const [summary, setSummary] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<any>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [exporting, setExporting] = useState('')
  const [ticketOpen, setTicketOpen] = useState(false)

  // Modal de abono a crédito
  const [payModalOpen, setPayModalOpen] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  const [payRef, setPayRef] = useState('')
  const [payingSaving, setPayingSaving] = useState(false)

  const canExport = can('reports.export')
  const canVoid = can('sales.void')

  const byDayRows = useMemo<any[]>(() => summary?.byDay || [], [summary])
  const {
    groupBy: saleGroupBy,
    changeGroupBy: changeSaleGroupBy,
    groupedRows: saleTableRows,
    toggleGroup: toggleSaleGroup
  } = useTableGrouping(rows, SALE_GROUP_OPTIONS, (s) => Number(s.totalAmount) || 0)
  const {
    groupBy: dayGroupBy,
    changeGroupBy: changeDayGroupBy,
    groupedRows: dayTableRows,
    toggleGroup: toggleDayGroup
  } = useTableGrouping(byDayRows, SALE_DAY_GROUP_OPTIONS, (d) => Number(d.total) || 0)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const params = {
        tenantId: TENANT_ID,
        warehouseId: warehouseId || undefined,
        from: from || undefined,
        to: to || undefined,
        status: status || undefined,
        q: q || undefined,
        limit: 100
      }
      const [list, sum] = await Promise.all([
        window.posApi.sales.list(params),
        window.posApi.sales.summary({
          tenantId: TENANT_ID,
          warehouseId: warehouseId || undefined,
          from: from || undefined,
          to: to || undefined
        })
      ])
      setRows(list || [])
      setSummary(sum)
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

  async function openDetail(id: string) {
    setDetailLoading(true)
    setError('')
    try {
      const sale = await window.posApi.sales.getById({ tenantId: TENANT_ID, id })
      setSelected(sale)
      return sale
    } catch (e) {
      setError(errMessage(e))
      return null
    } finally {
      setDetailLoading(false)
    }
  }

  async function voidSale(sale: any) {
    if (!window.confirm(`¿Anular la venta ${sale.saleNumber}? Se devolverá el inventario.`)) return
    setError('')
    setNotice('')
    try {
      await window.posApi.sales.void({ tenantId: TENANT_ID, id: sale.id, reason: 'Anulada desde historial' })
      setNotice(`Venta ${sale.saleNumber} anulada`)
      setSelected(null)
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function submitCreditPayment() {
    if (!selected) return
    setPayingSaving(true)
    setError('')
    try {
      const updated = await window.posApi.sales.payCredit({
        tenantId: TENANT_ID,
        saleId: selected.id,
        method: payMethod,
        amount: Number(payAmount) || 0,
        reference: payRef.trim() || 'Abono en historial de ventas'
      })
      setSelected(updated)
      setPayModalOpen(false)
      setNotice(`Abono aplicado al folio ${selected.saleNumber}`)
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setPayingSaving(false)
    }
  }

  function downloadTickets() {
    const lines = [
      'Folio,Fecha,Almacen,Cliente,Categoria,Condicion,PlazoDias,Vencimiento,Pago,Estado,Subtotal,DescuentoPct,DescuentoMonto,IVA,Total,Abonado,SaldoPendiente'
    ]
    for (const s of rows) {
      lines.push(
        [
          s.saleNumber,
          fmtDateTime(s.soldAt),
          s.warehouseCode || '',
          s.customerName || 'Público en General',
          s.customerTier === 'wholesale' ? 'Mayorista' : 'Público General',
          s.isCredit ? 'Crédito' : 'Contado',
          s.creditDays || 0,
          s.dueAt || '',
          paymentLabel(s.paymentMethod),
          s.status,
          Number(s.subtotal ?? 0).toFixed(2),
          Number(s.discountPercent ?? 0).toFixed(2),
          Number(s.discountAmount ?? 0).toFixed(2),
          Number(s.taxAmount ?? 0).toFixed(2),
          Number(s.totalAmount ?? 0).toFixed(2),
          Number(s.paidAmount ?? s.totalAmount ?? 0).toFixed(2),
          Number(s.balanceDue ?? 0).toFixed(2)
        ]
          .map(csvCell)
          .join(',')
      )
    }
    return lines.join('\r\n')
  }

  function downloadReport() {
    const lines: string[] = []
    lines.push('Reporte de ventas y créditos')
    lines.push(`Rango,${csvCell(`${from || 'inicio'} a ${to || 'hoy'}`)}`)
    lines.push('')
    lines.push('Resumen')
    lines.push('Tickets,Pagados,CreditosActivos,SaldoPorCobrar,Descuentos,Anulados,Subtotal,IVA,Total,TicketPromedio')
    if (summary) {
      lines.push(
        [
          summary.tickets,
          summary.paid,
          summary.creditTickets ?? 0,
          Number(summary.creditPending ?? 0).toFixed(2),
          Number(summary.discountTotal ?? 0).toFixed(2),
          summary.voided,
          Number(summary.subtotal ?? 0).toFixed(2),
          Number(summary.tax ?? 0).toFixed(2),
          Number(summary.total ?? 0).toFixed(2),
          Number(summary.ticketAvg ?? 0).toFixed(2)
        ].join(',')
      )
    }
    lines.push('')
    lines.push('Por forma de pago')
    lines.push('Forma,Tickets,Total')
    for (const p of summary?.byPayment || []) {
      lines.push([csvCell(paymentLabel(p.method)), p.tickets, Number(p.total ?? 0).toFixed(2)].join(','))
    }
    lines.push('')
    lines.push('Por dia')
    lines.push('Dia,Tickets,Total')
    for (const d of summary?.byDay || []) {
      lines.push([d.day, d.tickets, Number(d.total ?? 0).toFixed(2)].join(','))
    }
    return lines.join('\r\n')
  }

  async function exportCsv(kind: 'tickets' | 'report') {
    setExporting(kind)
    setError('')
    try {
      const stamp = new Date().toISOString().slice(0, 10)
      const res = await window.posApi.exportData.saveCsv({
        filename: kind === 'tickets' ? `tickets-${stamp}.csv` : `reporte-ventas-${stamp}.csv`,
        csv: kind === 'tickets' ? downloadTickets() : downloadReport(),
        title: kind === 'tickets' ? 'Exportar tickets' : 'Exportar reporte de ventas'
      })
      if (res.canceled) setNotice('Exportación cancelada')
      else if (res.ok) setNotice(`Exportado en ${res.path}`)
      else setError('No se pudo exportar')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setExporting('')
    }
  }

  function openTicket(sale: any) {
    setTicketOpen(true)
    setSelected(sale)
  }

  const ticketSale: TicketSale | null = selected
    ? {
        saleNumber: selected.saleNumber,
        soldAt: selected.soldAt,
        warehouseCode: selected.warehouseCode,
        items: (selected.items || []).map((i: any) => ({
          name: i.displayName || i.name,
          qty: i.qty,
          priceUnit: i.priceUnit,
          lineTotal: i.lineTotal,
          sku: i.sku
        })),
        payments: selected.payments || [],
        subtotal: selected.subtotal,
        discountPercent: selected.discountPercent,
        discountAmount: selected.discountAmount,
        taxAmount: selected.taxAmount,
        totalAmount: selected.totalAmount,
        cashReceived: selected.cashReceived,
        changeAmount: selected.changeAmount,
        isCredit: selected.isCredit,
        creditDays: selected.creditDays,
        dueAt: selected.dueAt,
        paidAmount: selected.paidAmount,
        balanceDue: selected.balanceDue,
        customerName: selected.customerName,
        customerCode: selected.customerCode,
        customerTier: selected.customerTier,
        status: selected.status
      }
    : null

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Historial de Ventas, Descuentos y Cuentas por Cobrar"
        subtitle="Consulta tickets de contado y crédito, descuentos a mayoristas, vencimientos y abonos."
        actions={
          canExport ? (
            <>
              <Button
                variant="secondary"
                icon={<Download size={16} />}
                loading={exporting === 'tickets'}
                disabled={rows.length === 0}
                onClick={() => void exportCsv('tickets')}
              >
                Exportar tickets
              </Button>
              <Button
                variant="secondary"
                icon={<FileSpreadsheet size={16} />}
                loading={exporting === 'report'}
                disabled={!summary}
                onClick={() => void exportCsv('report')}
              >
                Exportar reporte
              </Button>
            </>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Metric label="Tickets" value={summary ? String(summary.tickets) : '…'} />
        <Metric label="Liquidadas" value={summary ? String(summary.paid) : '…'} />
        <Metric
          label="Ventas Netas"
          value={summary ? money(summary.total) : '…'}
          hint={summary ? `IVA ${money(summary.tax)}` : ''}
        />
        <Metric
          label="Descuentos Otorgados"
          value={summary ? money(summary.discountTotal ?? 0) : '…'}
        />
        <Metric
          label="Saldo por Cobrar"
          value={summary ? money(summary.creditPending ?? 0) : '…'}
          hint={summary ? `${summary.creditTickets ?? 0} crédito(s) activo(s)` : ''}
          highlight={(summary?.creditPending ?? 0) > 0}
        />
        <Metric label="Anuladas" value={summary ? String(summary.voided) : '…'} highlight={(summary?.voided ?? 0) > 0} />
      </div>

      {summary?.byPayment?.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {summary.byPayment.map((p: any) => (
            <Card key={p.method} className="p-4">
              <p className="text-xs uppercase tracking-wide text-ink-muted">{paymentLabel(p.method)}</p>
              <p className="text-lg font-semibold mt-1 nums text-ink">{money(p.total)}</p>
              <p className="text-xs text-ink-muted">
                {p.tickets} ticket{p.tickets === 1 ? '' : 's'}
              </p>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <Card className={selected || detailLoading ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <TableToolbar
            title="Folios Emitidos"
            count={rows.length}
            countLabel="resultados"
            icon={<ReceiptText size={15} />}
            primaryAction={
              <div className="flex items-center gap-2">
                <Button variant="primary" loading={loading} onClick={() => void load()}>
                  Consultar
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFrom(daysAgo(6))
                    setTo(today())
                    setWarehouseId('')
                    setStatus('')
                    setQ('')
                  }}
                >
                  Limpiar
                </Button>
              </div>
            }
            filters={
              <>
                <Field label="Desde">
                  <Input id="sf-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="Hasta">
                  <Input id="sf-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </Field>
                <Field label="Almacén">
                  <Select id="sf-warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                    <option value="">Todos</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Estado / Condición">
                  <Select id="sf-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">Todos</option>
                    <option value="paid">Liquidadas / Contado</option>
                    <option value="credit">A Crédito (Con saldo pendiente)</option>
                    <option value="open">Crédito sin abonos</option>
                    <option value="partial">Crédito con abono parcial</option>
                    <option value="void">Anuladas</option>
                  </Select>
                </Field>
                <Field label="Folio o Cliente">
                  <Input
                    id="sf-q"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void load()}
                    placeholder="V000123 o nombre cliente…"
                  />
                </Field>
              </>
            }
            groupBy={saleGroupBy}
            onGroupByChange={changeSaleGroupBy}
            groupOptions={SALE_GROUP_OPTIONS}
          />
          {loading ? (
            <SkeletonRows rows={6} cols={4} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="Sin ventas"
              description="No hay ventas en el rango y filtros seleccionados."
            />
          ) : (
            <div className="max-h-[540px] overflow-y-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="data-cell-primary">Folio</TH>
                    <TH className="data-cell-date">Fecha</TH>
                    <TH>Cliente</TH>
                    <TH>Condición / Pago</TH>
                    <TH>Estado</TH>
                    <TH align="right" className="data-cell-num">Desc.</TH>
                    <TH align="right" className="data-cell-num">Total</TH>
                    <TH align="right" className="data-cell-num">Saldo Crédito</TH>
                    <TH align="right" className="data-cell-actions">Ticket</TH>
                  </TR>
                </THead>
                <TBody>
                  {saleTableRows.map((row) => {
                    if (row.kind === 'group') {
                      return (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={9}
                          onToggle={() => toggleSaleGroup(row.key)}
                          sumLabel="Total"
                        />
                      )
                    }
                    const s = row.row
                    return (
                      <TR
                        key={s.id}
                      className={selected?.id === s.id ? 'bg-brand-soft/60 cursor-pointer' : 'cursor-pointer'}
                      onClick={() => void openDetail(s.id)}
                    >
                      <TD className="data-cell-primary font-mono text-xs font-semibold text-ink">{s.saleNumber}</TD>
                      <TD className="data-cell-date nums text-xs">{fmtDateTime(s.soldAt)}</TD>
                      <TD className="text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-ink truncate max-w-[160px]">
                            {s.customerName
                              ? `${s.customerCode ? `[${s.customerCode}] ` : ''}${s.customerName}`
                              : 'Público en General'}
                          </span>
                          {s.customerTier === 'wholesale' ? <Badge tone="brand">Mayoreo</Badge> : null}
                        </div>
                      </TD>
                      <TD className="text-xs">
                        {s.isCredit ? (
                          <Badge tone="warning">
                            Crédito {s.creditDays || 30}d
                          </Badge>
                        ) : s.paymentMethod === 'mixed' ? (
                          <Badge tone="info">Mixto</Badge>
                        ) : (
                          paymentLabel(s.paymentMethod)
                        )}
                      </TD>
                      <TD>
                        <StatusBadge status={s.status} />
                      </TD>
                      <TD align="right" className="data-cell-num font-mono text-xs nums text-emerald-700">
                        {Number(s.discountAmount) > 0 ? `-${money(s.discountAmount)}` : '—'}
                      </TD>
                      <TDMoney>{money(s.totalAmount)}</TDMoney>
                      <TD align="right" className="data-cell-num font-mono text-xs nums">
                        {Number(s.balanceDue) > 0.009 ? (
                          <span className="font-bold text-amber-700">{money(s.balanceDue)}</span>
                        ) : (
                          <span className="text-ink-muted">$0.00</span>
                        )}
                      </TD>
                      <TD align="right" className="data-cell-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Printer size={13} />}
                          aria-label={`Ticket ${s.saleNumber}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            void openDetail(s.id).then((sale) => {
                              if (sale) setTicketOpen(true)
                            })
                          }}
                        >
                          Ver
                        </Button>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </div>
          )}
        </Card>

        {selected || detailLoading ? (
          <Card>
            <CardHeader
              title="Detalle del ticket"
              actions={
                <>
                  <Button size="sm" variant="secondary" icon={<Printer size={13} />} onClick={() => openTicket(selected)}>
                    Imprimir
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                    Cerrar
                  </Button>
                </>
              }
            />
            {detailLoading || !selected ? (
              <SkeletonRows rows={4} cols={2} />
            ) : (
              <div className="p-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Folio</span>
                  <span className="font-medium font-mono nums text-ink">{selected.saleNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Fecha</span>
                  <span className="nums">{fmtDate(selected.soldAt)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Cliente</span>
                  <span className="font-medium text-ink text-right">
                    {selected.customerName
                      ? `${selected.customerCode ? `[${selected.customerCode}] ` : ''}${selected.customerName}`
                      : 'Público en General'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Estado</span>
                  <StatusBadge status={selected.status} />
                </div>

                {selected.isCredit ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 text-xs space-y-1">
                    <div className="flex justify-between font-semibold text-amber-900">
                      <span>Condición: Crédito ({selected.creditDays || 30} días)</span>
                      <span>Vence: {selected.dueAt ? String(selected.dueAt).slice(0, 10) : '—'}</span>
                    </div>
                    <div className="flex justify-between text-ink-soft font-mono">
                      <span>Abonado: {money(selected.paidAmount || 0)}</span>
                      <span className="font-bold text-amber-800">
                        Saldo: {money(selected.balanceDue || 0)}
                      </span>
                    </div>
                  </div>
                ) : null}

                <ul className="divide-y divide-line border border-line rounded-lg">
                  {(selected.items || []).map((i: any, idx: number) => (
                    <li key={idx} className="px-3 py-2 flex justify-between gap-2">
                      <span className="truncate text-ink-soft">
                        {i.displayName || i.name}
                        <span className="block text-xs text-ink-muted font-mono">
                          {i.sku} × {i.qty}
                        </span>
                      </span>
                      <span className="nums whitespace-nowrap text-ink">{money(i.lineTotal)}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1 border-t border-line pt-2">
                  <div className="flex justify-between text-ink-soft">
                    <span>Subtotal</span>
                    <span className="nums">{money(selected.subtotal)}</span>
                  </div>
                  {Number(selected.discountAmount) > 0 ? (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Descuento ({selected.discountPercent || 0}%)</span>
                      <span className="nums">-{money(selected.discountAmount)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-ink-soft">
                    <span>IVA</span>
                    <span className="nums">{money(selected.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-ink">
                    <span>Total Neto</span>
                    <span className="nums">{money(selected.totalAmount)}</span>
                  </div>
                </div>

                {selected.payments?.length > 0 ? (
                  <div className="space-y-1 border-t border-line pt-2">
                    <p className="text-xs uppercase tracking-wide text-ink-muted">Pagos / Abonos registrados</p>
                    {selected.payments.map((p: any, i: number) => (
                      <div key={i} className="flex justify-between text-ink-soft text-xs">
                        <span>
                          {paymentLabel(p.method)}
                          {p.reference ? <span className="text-ink-muted"> · {p.reference}</span> : null}
                        </span>
                        <span className="nums font-mono">{money(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {Number(selected.balanceDue) > 0.009 && selected.status !== 'void' ? (
                  <Button
                    variant="primary"
                    fullWidth
                    icon={<Banknote size={15} />}
                    onClick={() => {
                      setPayAmount(String(selected.balanceDue))
                      setPayMethod('cash')
                      setPayRef('')
                      setPayModalOpen(true)
                    }}
                  >
                    Registrar Abono / Liquidar Crédito
                  </Button>
                ) : null}

                {selected.status !== 'void' && canVoid ? (
                  <Button variant="danger" fullWidth onClick={() => void voidSale(selected)}>
                    Anular venta
                  </Button>
                ) : null}
              </div>
            )}
          </Card>
        ) : null}
      </div>

      {summary?.byDay?.length > 0 ? (
        <Card>
          <TableToolbar
            title="Ventas por día"
            count={byDayRows.length}
            countLabel="día(s)"
            icon={<ReceiptText size={15} />}
            groupBy={dayGroupBy}
            onGroupByChange={changeDayGroupBy}
            groupOptions={SALE_DAY_GROUP_OPTIONS}
          />
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-date">Día</TH>
                <TH align="right" className="data-cell-num">Tickets</TH>
                <TH align="right" className="data-cell-num">Total</TH>
              </TR>
            </THead>
            <TBody>
              {dayTableRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={3}
                      onToggle={() => toggleDayGroup(row.key)}
                      sumLabel="Total"
                    />
                  )
                }
                const d = row.row
                return (
                  <TR key={d.day}>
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
        </Card>
      ) : null}

      <TicketModal open={ticketOpen} onClose={() => setTicketOpen(false)} sale={ticketSale} />

      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title={`Registrar Abono a Crédito · ${selected?.saleNumber ?? ''}`}
        description={`Cliente: ${selected?.customerName || 'Público General'} · Saldo pendiente: ${money(selected?.balanceDue || 0)}`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="success"
              loading={payingSaving}
              disabled={(Number(payAmount) || 0) <= 0}
              onClick={() => void submitCreditPayment()}
            >
              Confirmar Abono
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Importe a abonar ($ MXN)">
            <Input
              type="number"
              min="0.01"
              max={selected?.balanceDue || undefined}
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="font-mono text-right nums"
            />
          </Field>
          <Field label="Forma de pago">
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="deposit">Depósito</option>
              <option value="card">Tarjeta</option>
            </Select>
          </Field>
          <Field label="Referencia / Comprobante">
            <Input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Ej. Recibo de cobro o folio transferencia"
            />
          </Field>
        </div>
      </Modal>
    </div>
  )
}

function Metric({
  label,
  value,
  hint,
  highlight
}: {
  label: string
  value: string
  hint?: string
  highlight?: boolean
}) {
  return (
    <Card className={highlight ? 'p-4 border-warning-line' : 'p-4'}>
      <p className="text-xs uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="text-xl font-semibold mt-1 nums text-ink">{value}</p>
      {hint ? <p className="text-xs text-ink-muted mt-1">{hint}</p> : null}
    </Card>
  )
}
