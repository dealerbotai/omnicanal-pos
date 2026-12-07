import { useEffect, useState } from 'react'
import { Landmark, Wallet } from 'lucide-react'
import { TENANT_ID, errMessage, fmtDateTime, getActiveWarehouse, money } from '../lib/helpers'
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
  TBody,
  TD,
  TDMoney,
  TH,
  THead,
  TR,
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'

export function CashPage() {
  const { warehouses } = useWarehouses()
  const { can } = useAuth()
  const [warehouseId, setWarehouseId] = useState(getActiveWarehouse)
  const [open, setOpen] = useState<any | null>(null)
  const [sessions, setSessions] = useState<any[]>([])
  const [detail, setDetail] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [cashierName, setCashierName] = useState('')
  const [openingFloat, setOpeningFloat] = useState('')
  const [countedCash, setCountedCash] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const canManage = can('cash.manage')

  const CASH_SESSION_GROUP_OPTIONS: TableGroupOption<any>[] = [
    { value: 'cashier', label: 'Cajero', key: (s) => s.cashierName || 'Sin cajero' },
    { value: 'pos', label: 'Punto de venta', key: (s) => s.warehouseCode || s.warehouseName || 'Sin punto' }
  ]
  const CASH_SALE_GROUP_OPTIONS: TableGroupOption<any>[] = [
    { value: 'method', label: 'Método de pago', key: (s) => paymentLabel(s.paymentMethod) || s.paymentMethod || 'Sin método' }
  ]
  const {
    groupBy: sessionGroupBy,
    changeGroupBy: changeSessionGroupBy,
    groupedRows: sessionGroupedRows,
    toggleGroup: toggleSessionGroup
  } = useTableGrouping(sessions, CASH_SESSION_GROUP_OPTIONS, (s) => Number(s.salesTotal) || 0)
  const detailSales = detail?.sales || []
  const {
    groupBy: saleGroupBy,
    changeGroupBy: changeSaleGroupBy,
    groupedRows: saleGroupedRows,
    toggleGroup: toggleSaleGroup
  } = useTableGrouping(detailSales, CASH_SALE_GROUP_OPTIONS, (s) => Number(s.totalAmount) || 0)

  async function load(wh = warehouseId) {
    setLoading(true)
    setError('')
    try {
      const [openRow, list] = await Promise.all([
        window.posApi.sessions.getOpen({ tenantId: TENANT_ID, warehouseId: wh }),
        window.posApi.sessions.list({ tenantId: TENANT_ID, limit: 20 })
      ])
      setOpen(openRow)
      setSessions(list || [])
      setCountedCash('')
      setNotes('')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(warehouseId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function openSession() {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await window.posApi.sessions.open({
        tenantId: TENANT_ID,
        warehouseId,
        cashierName,
        openingFloat: Number(openingFloat) || 0
      })
      setNotice('Caja abierta')
      setCashierName('')
      setOpeningFloat('')
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function closeSession() {
    if (busy || !open) return
    const counted = Number(countedCash)
    if (Number.isNaN(counted)) {
      setError('Indicá el efectivo contado')
      return
    }
    if (!window.confirm('¿Cerrar la caja y generar el arqueo?')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await window.posApi.sessions.close({
        tenantId: TENANT_ID,
        id: open.id,
        countedCash: counted,
        notes: notes || null
      })
      setNotice(
        `Caja cerrada — Esperado ${money(res.expectedCash)} • Contado ${money(res.countedCash)} • Diferencia ${money(
          res.difference
        )}`
      )
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function openDetail(id: string) {
    setError('')
    try {
      setDetail(await window.posApi.sessions.detail({ tenantId: TENANT_ID, id }))
    } catch (e) {
      setError(errMessage(e))
    }
  }

  const expectedPreview = open ? (open.openingFloat || 0) + (open.cashTotal || 0) : 0
  const countedNum = Number(countedCash) || 0
  const diffPreview = countedCash === '' ? null : Math.round((countedNum - expectedPreview) * 100) / 100

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Cajas y arqueos"
        subtitle="Turnos de cajero, corte de caja y arqueo de efectivo."
        actions={
          <Button variant="secondary" loading={loading} onClick={() => void load()}>
            Actualizar
          </Button>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {loading ? (
        <SkeletonRows rows={4} cols={4} />
      ) : open ? (
        <Card>
          <CardHeader
            title="Caja abierta"
            description={`${open.cashierName || 'Cajero'} · apertura ${fmtDateTime(open.openedAt)}`}
            actions={<Badge tone="success">Abierta</Badge>}
          />
          <div className="p-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            <Info label="Fondo inicial" value={money(open.openingFloat)} />
            <Info label="Tickets" value={String(open.salesCount ?? 0)} />
            <Info label="Ventas" value={money(open.salesTotal)} />
            <Info label="Efectivo" value={money(open.cashTotal)} />
            <Info label="Tarjeta" value={money(open.cardTotal)} />
            <Info label="Transferencia / depósito" value={money(open.transferTotal)} />
            <Info label="Otros" value={money(open.otherTotal)} />
            <Info label="Efectivo esperado" value={money(expectedPreview)} emphasize />
          </div>

          {canManage ? (
            <div className="border-t border-line p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <Field label="Efectivo contado (arqueo)" hint={`Esperado: ${money(expectedPreview)}`}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  placeholder={expectedPreview.toFixed(2)}
                  className="nums"
                />
              </Field>
              <Field label="Notas del corte">
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <div className="md:col-span-2 flex items-end justify-between gap-3">
                {diffPreview !== null ? (
                  <Badge tone={diffPreview === 0 ? 'success' : diffPreview > 0 ? 'info' : 'danger'}>
                    {`Diferencia ${money(diffPreview)}`}
                  </Badge>
                ) : (
                  <span className="text-xs text-ink-muted">Cargá el efectivo contado para arquear.</span>
                )}
                <Button variant="danger" loading={busy} disabled={countedCash === ''} onClick={() => void closeSession()}>
                  Cerrar caja y arquear
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card>
          <CardHeader title="Abrir caja" description="No hay una caja abierta en este punto de venta." />
          <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <Field label="Nombre del cajero" required>
              <Input value={cashierName} onChange={(e) => setCashierName(e.target.value)} />
            </Field>
            <Field label="Fondo inicial" hint="Efectivo con el que arranca el turno.">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={openingFloat}
                onChange={(e) => setOpeningFloat(e.target.value)}
                placeholder="0"
                className="nums"
              />
            </Field>
            <Button
              variant="primary"
              size="lg"
              icon={<Wallet size={16} />}
              loading={busy}
              disabled={!cashierName.trim() || !canManage}
              onClick={() => void openSession()}
            >
              Abrir caja
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <Card className={detail ? '' : 'lg:col-span-3'}>
          <TableToolbar
            title="Historial de cajas"
            count={sessions.length}
            countLabel="sesiones"
            icon={<Wallet size={15} />}
            filters={
              <div className="w-48">
                <Select
                  aria-label="Punto de venta"
                  value={warehouseId}
                  onChange={(e) => {
                    setWarehouseId(e.target.value)
                    void load(e.target.value)
                  }}
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} - {w.name}
                    </option>
                  ))}
                </Select>
              </div>
            }
            groupBy={sessionGroupBy}
            onGroupByChange={changeSessionGroupBy}
            groupOptions={CASH_SESSION_GROUP_OPTIONS}
          />
          {sessions.length === 0 ? (
            <EmptyState icon={Wallet} title="Sin sesiones" description="Abrí una caja para empezar a cobrar." />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Cajero</TH>
                  <TH>Punto</TH>
                  <TH className="data-cell-date">Apertura</TH>
                  <TH className="data-cell-date">Cierre</TH>
                  <TH align="right" className="data-cell-num">Ventas</TH>
                  <TH align="right" className="data-cell-num">Diferencia</TH>
                  <TH align="right" className="data-cell-actions">Detalle</TH>
                </TR>
              </THead>
              <TBody>
                {sessionGroupedRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={7}
                        onToggle={() => toggleSessionGroup(row.key)}
                        sumLabel="Ventas"
                      />
                    )
                  }
                  const s = row.row
                  return (
                  <TR key={s.id}>
                    <TD className="data-cell-primary text-ink">{s.cashierName || '-'}</TD>
                    <TD className="font-mono text-xs">{s.warehouseCode}</TD>
                    <TD className="data-cell-date nums">{fmtDateTime(s.openedAt)}</TD>
                    <TD className="data-cell-date nums">{s.closedAt ? fmtDateTime(s.closedAt) : '-'}</TD>
                    <TDMoney>{money(s.salesTotal)}</TDMoney>
                    <TD align="right" className="data-cell-num">
                      {s.status === 'closed' ? (
                        <Badge tone={(s.difference || 0) === 0 ? 'success' : 'danger'}>{money(s.difference)}</Badge>
                      ) : (
                        <Badge tone="warning">en curso</Badge>
                      )}
                    </TD>
                    <TD align="right" className="data-cell-actions">
                      <Button size="sm" variant="ghost" onClick={() => void openDetail(s.id)}>
                        Ver detalle
                      </Button>
                    </TD>
                  </TR>
                  )
                })}
              </TBody>
            </Table>
          )}
        </Card>

        {detail ? (
          <Card className="lg:col-span-2">
            <CardHeader
              title={`Detalle — ${detail.cashierName || 'Caja'} (${detail.warehouseCode})`}
              actions={
                <Button size="sm" variant="ghost" onClick={() => setDetail(null)}>
                  Cerrar
                </Button>
              }
            />
            <div className="p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
              <Info label="Estado" value={detail.status === 'open' ? 'Abierta' : 'Cerrada'} />
              <Info label="Tickets" value={String(detail.salesCount ?? 0)} />
              <Info label="Ventas" value={money(detail.salesTotal)} />
              <Info label="Fondo" value={money(detail.openingFloat)} />
              <Info label="Efectivo" value={money(detail.cashTotal)} />
              <Info label="Tarjeta" value={money(detail.cardTotal)} />
              <Info label="Transferencia / depósito" value={money(detail.transferTotal)} />
              <Info label="Esperado" value={money(detail.expectedCash)} emphasize />
              {detail.status !== 'open' ? (
                <>
                  <Info label="Contado" value={money(detail.countedCash)} />
                  <Info label="Diferencia" value={money(detail.difference)} />
                </>
              ) : null}
            </div>

            <TableToolbar
              title="Ventas del turno"
              count={detailSales.length}
              countLabel="ventas"
              icon={<Landmark size={15} />}
              groupBy={saleGroupBy}
              onGroupByChange={changeSaleGroupBy}
              groupOptions={CASH_SALE_GROUP_OPTIONS}
            />
            {detailSales.length === 0 ? (
              <EmptyState icon={Landmark} title="Sin ventas en esta sesión" />
            ) : (
              <div className="max-h-[320px] overflow-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH className="data-cell-primary">Folio</TH>
                      <TH className="data-cell-date">Hora</TH>
                      <TH>Pago</TH>
                      <TH align="right" className="data-cell-num">Total</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {saleGroupedRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={4}
                            onToggle={() => toggleSaleGroup(row.key)}
                            sumLabel="Total"
                          />
                        )
                      }
                      const s = row.row
                      return (
                      <TR key={s.id}>
                        <TD className="data-cell-primary font-mono text-xs text-ink">{s.saleNumber}</TD>
                        <TD className="data-cell-date nums">{fmtDateTime(s.soldAt)}</TD>
                        <TD>
                          {s.paymentMethod === 'mixed' ? (
                            <Badge tone="info">Pago mixto</Badge>
                          ) : (
                            paymentLabel(s.paymentMethod)
                          )}
                        </TD>
                        <TDMoney>{money(s.totalAmount)}</TDMoney>
                      </TR>
                      )
                    })}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  )
}

function Info({ label, value, emphasize }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <div className={emphasize ? 'rounded-lg border border-brand-line bg-brand-soft/50 p-3' : 'rounded-lg border border-line p-3'}>
      <p className="text-[11px] uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-0.5 text-sm font-medium nums text-ink">{value}</p>
    </div>
  )
}
