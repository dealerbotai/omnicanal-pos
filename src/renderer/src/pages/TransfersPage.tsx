import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowRightLeft, Ban, Check, Package, Trash2, Truck } from 'lucide-react'
import { TENANT_ID, errMessage, fmtDateTime } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import { VariantModal, type Variant } from '../components/pos/VariantModal'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Thumb,
  ViewModeToggle,
  useTableGrouping,
  useViewMode,
  type BadgeTone,
  type TableGroupOption
} from '../components/ui'

type TransferItem = { key: string; productId: string; variantId: string | null; sku: string; name: string; qty: number }

type TransferLine = { sku: string; name: string; quantity: number }

type TransferRow = {
  id: string
  transferNumber: string
  status: string
  fromCode: string
  fromName: string
  toCode: string
  toName: string
  notes: string | null
  createdAt: string
  items: TransferLine[]
}

const itemKey = (productId: string, variantId?: string | null) => `${productId}::${variantId || ''}`

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  transit: { label: 'En tránsito', tone: 'warning' },
  received: { label: 'Recibido', tone: 'success' },
  cancelled: { label: 'Cancelado', tone: 'neutral' }
}

const statusOf = (status: string) => STATUS[status] ?? { label: status, tone: 'neutral' as BadgeTone }

const itemsSummary = (items: TransferLine[]) => items.map((i) => `${i.sku} ×${i.quantity}`).join(' · ')

const totalUnits = (items: TransferLine[]) => items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0)

const TRANSFER_GROUP_OPTIONS: TableGroupOption<TransferRow>[] = [
  {
    value: 'status',
    label: 'Estado',
    key: (t) => statusOf(t.status).label
  },
  {
    value: 'originWarehouse',
    label: 'Almacén de origen',
    key: (t) => t.fromName || t.fromCode || 'Sin origen'
  },
  {
    value: 'destinationWarehouse',
    label: 'Almacén de destino',
    key: (t) => t.toName || t.toCode || 'Sin destino'
  }
]

export function TransfersPage() {
  const { warehouses } = useWarehouses()
  const [view, setView] = useViewMode('pos.transfers.view', 'table')

  const [transfers, setTransfers] = useState<TransferRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<TransferItem[]>([])
  const [saving, setSaving] = useState(false)

  const [q, setQ] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [searching, setSearching] = useState(false)
  const timer = useRef<number | null>(null)

  const [variantProduct, setVariantProduct] = useState<any | null>(null)
  const [variants, setVariants] = useState<Variant[]>([])
  const [loadingVariants, setLoadingVariants] = useState(false)

  const [confirm, setConfirm] = useState<{ transfer: TransferRow; action: 'receive' | 'cancel' } | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    if (warehouses.length > 0) {
      setFromId((prev) => prev || warehouses[0].id)
      setToId((prev) => prev || (warehouses.find((w) => w.id !== warehouses[0].id)?.id ?? ''))
    }
  }, [warehouses])

  async function load() {
    setLoading(true)
    setError('')
    try {
      const rows = (await window.posApi.transfers.list({ tenantId: TENANT_ID, limit: 50 })) as TransferRow[]
      setTransfers(rows || [])
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  // Búsqueda de productos con retardo para no golpear la base en cada tecla.
  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      if (!q.trim()) {
        setResults([])
        return
      }
      setSearching(true)
      try {
        const rows = await window.posApi.products.list({ tenantId: TENANT_ID, q, limit: 15 })
        setResults((rows || []) as any[])
      } catch (e) {
        setError(errMessage(e))
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [q])

  async function openVariants(p: any) {
    setVariantProduct(p)
    setVariants([])
    setLoadingVariants(true)
    try {
      const rows = await window.posApi.products.variantsList({
        tenantId: TENANT_ID,
        productId: p.id,
        warehouseId: fromId
      })
      setVariants((rows || []) as Variant[])
    } catch (e) {
      setError(errMessage(e))
      setVariantProduct(null)
    } finally {
      setLoadingVariants(false)
    }
  }

  function pushItem(
    line: { productId: string; variantId: string | null; sku: string; name: string },
    qty = 1
  ) {
    const key = itemKey(line.productId, line.variantId)
    setItems((prev) => {
      const found = prev.find((i) => i.key === key)
      if (found) return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + qty } : i))
      return [...prev, { ...line, key, qty }]
    })
  }

  function addItem(p: any) {
    setQ('')
    setResults([])
    if (p.hasVariants) {
      void openVariants(p)
      return
    }
    pushItem({ productId: p.id, variantId: null, sku: p.sku, name: p.name })
  }

  function confirmVariant(variant: Variant, qty: number) {
    if (!variantProduct) return
    const label = [variant.size && `T${variant.size}`, variant.color].filter(Boolean).join(' ')
    pushItem(
      {
        productId: variantProduct.id,
        variantId: variant.id,
        sku: variant.sku,
        name: label ? `${variantProduct.name} · ${label}` : variantProduct.name
      },
      qty
    )
    setVariantProduct(null)
  }

  function setQty(key: string, qty: number) {
    setItems((prev) =>
      qty <= 0 ? prev.filter((i) => i.key !== key) : prev.map((i) => (i.key === key ? { ...i, qty } : i))
    )
  }

  async function create() {
    if (saving) return
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const res = await window.posApi.transfers.create({
        tenantId: TENANT_ID,
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })),
        notes: notes || null
      })
      setNotice(`Transferencia ${res.transferNumber} creada y en tránsito.`)
      setItems([])
      setNotes('')
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function runConfirm() {
    if (!confirm) return
    const { transfer, action } = confirm
    setWorking(true)
    setError('')
    setNotice('')
    try {
      const res =
        action === 'receive'
          ? await window.posApi.transfers.receive({ tenantId: TENANT_ID, id: transfer.id })
          : await window.posApi.transfers.cancel({ tenantId: TENANT_ID, id: transfer.id })
      setNotice(`Transferencia ${res.transferNumber} ${action === 'receive' ? 'recibida' : 'cancelada'}.`)
      setConfirm(null)
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setWorking(false)
    }
  }

  const sameNode = !!fromId && fromId === toId
  const total = useMemo(() => items.reduce((sum, i) => sum + i.qty, 0), [items])
  const dropdownOpen = searching || results.length > 0

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(transfers, TRANSFER_GROUP_OPTIONS, (t) => totalUnits(t.items))

  const actions = (t: TransferRow) =>
    t.status === 'transit' ? (
      <>
        <Button size="sm" variant="success" onClick={() => setConfirm({ transfer: t, action: 'receive' })}>
          <Check size={14} aria-hidden="true" />
          Recibir
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirm({ transfer: t, action: 'cancel' })}>
          <Ban size={14} aria-hidden="true" />
          Cancelar
        </Button>
      </>
    ) : (
      <span className="text-xs text-ink-muted">Cerrada</span>
    )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transferencias de stock"
        subtitle="Traslados internos entre nodos con estados en tránsito, recibido o cancelado."
      />

      {error ? <Alert variant="error" onRetry={() => void load()}>{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <CardHeader
          title="Nueva transferencia"
          description="El stock sale del origen al crear y entra al destino al recibir."
        />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <Label htmlFor="tr-from">Origen</Label>
              <Select id="tr-from" className="mt-1" value={fromId} onChange={(e) => setFromId(e.target.value)}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="tr-to">Destino</Label>
              <Select id="tr-to" className="mt-1" value={toId} onChange={(e) => setToId(e.target.value)}>
                <option value="">Selecciona…</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {sameNode ? <Alert variant="error">El origen y el destino deben ser distintos.</Alert> : null}

          <div className="relative">
            <Label htmlFor="tr-product">Agregar producto</Label>
            <Input
              id="tr-product"
              className="mt-1"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nombre, SKU o código de barras…"
              autoComplete="off"
            />
            {dropdownOpen ? (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-surface shadow-pop">
                {searching ? (
                  <p className="p-3 text-sm text-ink-muted">Buscando…</p>
                ) : results.length === 0 ? (
                  <p className="p-3 text-sm text-ink-muted">Sin resultados</p>
                ) : (
                  results.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addItem(p)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-surface-muted focus-visible:bg-surface-muted"
                    >
                      <Thumb src={p.imageUrl} alt="" size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ink">{p.name}</span>
                        <span className="block truncate font-mono text-xs text-ink-muted">{p.sku}</span>
                      </span>
                      {p.hasVariants ? <Badge tone="brand">Talla/color</Badge> : null}
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>

          {items.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-line">
              <table data-table-exempt className="w-full text-sm">
                <tbody>
                  {items.map((i) => (
                    <tr key={i.key} className="border-b border-line last:border-0">
                      <td className="px-3 py-2">
                        <p className="truncate text-ink">{i.name}</p>
                        <p className="truncate font-mono text-xs text-ink-muted">{i.sku}</p>
                      </td>
                      <td className="w-28 px-3 py-2">
                        <Input
                          type="number"
                          min={1}
                          value={i.qty}
                          onChange={(e) => setQty(i.key, Number(e.target.value))}
                          className="nums h-9 w-24"
                          aria-label={`Cantidad de ${i.name}`}
                        />
                      </td>
                      <td className="w-12 px-2 py-2 text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Quitar ${i.name}`}
                          title="Quitar"
                          onClick={() => setQty(i.key, 0)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between bg-surface-muted px-3 py-2 text-xs text-ink-soft">
                <span>
                  {items.length} {items.length === 1 ? 'línea' : 'líneas'}
                </span>
                <span className="nums">
                  {total} {total === 1 ? 'unidad' : 'unidades'}
                </span>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={Package}
              title="Sin productos"
              description="Buscá arriba y agregá los productos que querés mover entre almacenes."
              className="rounded-lg border border-dashed border-line-strong"
            />
          )}

          <div>
            <Label htmlFor="tr-notes">Notas</Label>
            <Input
              id="tr-notes"
              className="mt-1"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opcional: motivo, responsable, etc."
            />
          </div>

          <div className="flex justify-end">
            <Button
              variant="primary"
              loading={saving}
              disabled={items.length === 0 || sameNode || !toId || !fromId}
              onClick={() => void create()}
            >
              <ArrowRightLeft size={15} aria-hidden="true" />
              {saving ? 'Creando…' : 'Crear transferencia'}
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <TableToolbar
          title="Transferencias recientes"
          count={transfers.length}
          countLabel="últimos movimientos"
          icon={<ArrowRightLeft size={15} />}
          primaryAction={
            <ViewModeToggle value={view} onChange={setView} options={['table', 'list', 'grid']} />
          }
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={TRANSFER_GROUP_OPTIONS}
        />

        {loading ? (
          <SkeletonRows rows={6} cols={5} />
        ) : transfers.length === 0 ? (
          <EmptyState
            icon={Truck}
            title="Aún no hay transferencias"
            description="Cuando crees una, aparecerá acá con su estado."
          />
        ) : view === 'table' ? (
          <Table>
            <THead>
              <TR>
                <TH>Folio</TH>
                <TH>Origen → Destino</TH>
                <TH>Productos</TH>
                <TH>Estado</TH>
                <TH>Creada</TH>
                <TH align="right">Acciones</TH>
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={6}
                      onToggle={() => toggleGroup(row.key)}
                      sumLabel="Unidades"
                    />
                  )
                }
                const t = row.row
                const s = statusOf(t.status)
                return (
                  <TR key={t.id} className="align-top">
                    <TD className="nums font-medium text-ink">{t.transferNumber}</TD>
                    <TD>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="font-medium text-ink">{t.fromCode}</span>
                        <ArrowRight size={13} className="text-ink-muted" aria-hidden="true" />
                        <span className="font-medium text-ink">{t.toCode}</span>
                      </span>
                      <p className="text-xs text-ink-muted">
                        {t.fromName} → {t.toName}
                      </p>
                    </TD>
                    <TD className="max-w-xs text-xs text-ink-muted">{itemsSummary(t.items)}</TD>
                    <TD>
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </TD>
                    <TD className="nums whitespace-nowrap text-ink-muted">{fmtDateTime(t.createdAt)}</TD>
                    <TD align="right">
                      <span className="inline-flex items-center justify-end gap-1">{actions(t)}</span>
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        ) : view === 'list' ? (
          <ul className="divide-y divide-line">
            {transfers.map((t) => {
              const s = statusOf(t.status)
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="nums w-20 shrink-0 text-sm font-medium text-ink">{t.transferNumber}</span>
                  <span className="inline-flex min-w-[8rem] items-center gap-1.5 text-sm">
                    <span className="font-medium text-ink">{t.fromCode}</span>
                    <ArrowRight size={13} className="text-ink-muted" aria-hidden="true" />
                    <span className="font-medium text-ink">{t.toCode}</span>
                  </span>
                  <span className="min-w-0 flex-1 text-xs text-ink-muted">
                    <span className="block truncate">{itemsSummary(t.items)}</span>
                    <span className="block nums">{fmtDateTime(t.createdAt)}</span>
                  </span>
                  <Badge tone={s.tone}>{s.label}</Badge>
                  <span className="inline-flex items-center gap-1">{actions(t)}</span>
                </li>
              )
            })}
          </ul>
        ) : (
          <CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {transfers.map((t) => {
              const s = statusOf(t.status)
              return (
                <article
                  key={t.id}
                  className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3 shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="nums text-sm font-semibold text-ink">{t.transferNumber}</p>
                      <p className="nums text-xs text-ink-muted">{fmtDateTime(t.createdAt)}</p>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-sm text-ink">
                    <span className="font-medium">{t.fromCode}</span>
                    <ArrowRight size={13} className="text-ink-muted" aria-hidden="true" />
                    <span className="font-medium">{t.toCode}</span>
                    <span className="ml-1 text-xs text-ink-muted">
                      {totalUnits(t.items)} {totalUnits(t.items) === 1 ? 'unidad' : 'unidades'}
                    </span>
                  </p>
                  <p className="line-clamp-2 text-xs text-ink-muted">{itemsSummary(t.items)}</p>
                  <div className="mt-auto flex items-center justify-end gap-1 pt-1">{actions(t)}</div>
                </article>
              )
            })}
          </CardBody>
        )}
      </Card>

      <VariantModal
        product={variantProduct}
        variants={variants}
        loading={loadingVariants}
        onClose={() => setVariantProduct(null)}
        onConfirm={confirmVariant}
        confirmLabel="Agregar"
        showPrice={false}
      />

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.action === 'receive' ? 'Recibir transferencia' : 'Cancelar transferencia'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)} disabled={working}>
              Volver
            </Button>
            <Button
              variant={confirm?.action === 'receive' ? 'success' : 'danger'}
              loading={working}
              onClick={() => void runConfirm()}
            >
              {confirm?.action === 'receive' ? 'Recibir' : 'Cancelar transferencia'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-soft">
          {confirm?.action === 'receive' ? (
            <>
              Se sumará el stock de <strong>{confirm?.transfer.transferNumber}</strong> al almacén de destino{' '}
              <strong>{confirm?.transfer.toCode}</strong>.
            </>
          ) : (
            <>
              Se devolverá el stock de <strong>{confirm?.transfer.transferNumber}</strong> al almacén de origen{' '}
              <strong>{confirm?.transfer.fromCode}</strong>. La transferencia quedará cancelada.
            </>
          )}
        </p>
      </Modal>
    </div>
  )
}
