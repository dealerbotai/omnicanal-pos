import { useEffect, useMemo, useState } from 'react'
import {
  Plus,
  Trash2,
  PackagePlus,
  ClipboardList,
  Printer,
  Copy,
  Edit3,
  Sparkles
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDate, money, round2 } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import { useAuth } from '../app/AuthProvider'
import {
  PurchaseOrderPrintSheet,
  SIZES_10_TO_32,
  buildMatrixRowsFromOrder
} from '../components/purchases/PurchaseOrderPrintSheet'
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
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TDMoney,
  Textarea,
  TH,
  THead,
  TR,
  useTableGrouping,
  type BadgeTone,
  type TableGroupOption
} from '../components/ui'

type Status = 'draft' | 'ordered' | 'partial' | 'received' | 'cancelled'

const STATUS: Record<Status, { tone: BadgeTone; label: string }> = {
  draft: { tone: 'neutral', label: 'Borrador' },
  ordered: { tone: 'info', label: 'Pedido' },
  partial: { tone: 'warning', label: 'Parcial' },
  received: { tone: 'success', label: 'Recibido' },
  cancelled: { tone: 'danger', label: 'Cancelado' }
}

const PURCHASE_GROUP_OPTIONS: TableGroupOption<any>[] = [
  {
    value: 'supplier',
    label: 'Proveedor',
    key: (o) => o.supplierName || 'Sin proveedor'
  },
  {
    value: 'status',
    label: 'Estado',
    key: (o) => STATUS[o.status as Status]?.label || String(o.status || 'Sin estatus')
  }
]

type Product = {
  id: string
  sku: string
  name: string
  costPrice: number
  salePrice: number
  taxRate: number
  hasVariants: number
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  internalCode?: string | null
  modelCode?: string | null
  meta?: string | null
}

type CorridaDraftRow = {
  key: string
  productId: string
  marca: string
  tipo: string
  estilo: string
  color: string
  corte: string
  suela: string
  sizeRange: string
  cajas: string
  tallas: Record<string, string> // '10'..'32' -> pares por caja
  precioSD: string
  descPorPar: string
}

const CORRIDA_PRESETS: { label: string; range: string; tallas: Record<string, string>; precioSD?: string }[] = [
  { label: '12-14 (4·4·4 = 12p)', range: '12 - 14', tallas: { '12': '4', '13': '4', '14': '4' } },
  { label: '15-17 (4·4·4 = 12p)', range: '15 - 17', tallas: { '15': '4', '16': '4', '17': '4' } },
  { label: '18-21 (3·3·3·3 = 12p)', range: '18 - 21', tallas: { '18': '3', '19': '3', '20': '3', '21': '3' } },
  { label: '22-26 (2·3·3·2·2 = 12p)', range: '22 - 26', tallas: { '22': '2', '23': '3', '24': '3', '25': '2', '26': '2' } },
  { label: '25-28 (3·3·3·3 = 12p)', range: '25 - 28½', tallas: { '25': '3', '26': '3', '27': '3', '28': '3' } }
]

const newCorridaRow = (): CorridaDraftRow => ({
  key: Math.random().toString(36).slice(2, 9),
  productId: '',
  marca: 'Nova Kids',
  tipo: 'Huarache',
  estilo: '',
  color: '',
  corte: '',
  suela: 'Ranil',
  sizeRange: '12 - 14',
  cajas: '2',
  tallas: { '12': '4', '13': '4', '14': '4' },
  precioSD: '75.00',
  descPorPar: '5.00'
})

type FormState = {
  id?: string
  orderNumber: string
  supplierId: string
  warehouseId: string
  status: 'draft' | 'ordered'
  expectedAt: string
  tipoPedido: string
  tipoNumeracion: string
  notes: string
  rows: CorridaDraftRow[]
}

export function PurchasesPage() {
  const { warehouses } = useWarehouses()
  const { can } = useAuth()
  const canManage = can('purchases.manage')

  const [rows, setRows] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [supplierId, setSupplierId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<FormState>(() => emptyForm())
  const [saving, setSaving] = useState(false)
  const [errorForm, setErrorForm] = useState('')

  const [detail, setDetail] = useState<any>(null)
  const [printOrder, setPrintOrder] = useState<any>(null)
  const [busy, setBusy] = useState('')

  function emptyForm(): FormState {
    return {
      orderNumber: '',
      supplierId: '',
      warehouseId: '',
      status: 'ordered',
      expectedAt: new Date().toISOString().slice(0, 10),
      tipoPedido: 'Cajas',
      tipoNumeracion: '10 a 30',
      notes:
        'Para entregar el pedido favor de comunicarse con la Sr.Ana Lilia Navarro Tel.: (477) 7 62 51 30 o 044 (477) 302 75 53 días para recibir Miercoles y Viernes 11:00am a 8:00pm',
      rows: [newCorridaRow()]
    }
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const list = await window.posApi.purchases.list({
        tenantId: TENANT_ID,
        supplierId: supplierId || undefined,
        warehouseId: warehouseId || undefined,
        status: status || undefined,
        q: q || undefined,
        limit: 150
      })
      setRows(list || [])
      if (!detail && list && list.length > 0) {
        const firstFull = await window.posApi.purchases.getById({ tenantId: TENANT_ID, id: list[0].id })
        setDetail(firstFull)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const [sup, prod] = await Promise.all([
          window.posApi.suppliers.list({ tenantId: TENANT_ID }),
          window.posApi.products.list({ tenantId: TENANT_ID, limit: 200 })
        ])
        setSuppliers(sup || [])
        setProducts((prod || []) as Product[])
      } catch (e) {
        setError(errMessage(e))
      }
    })()
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function calcRowStats(r: CorridaDraftRow) {
    const cajas = Math.max(0, Number(r.cajas) || 0)
    let pairsPerBox = 0
    for (const [, qty] of Object.entries(r.tallas || {})) {
      pairsPerBox += Math.max(0, Number(qty) || 0)
    }
    const totalPares = round2(cajas * pairsPerBox)
    const precioSD = Math.max(0, Number(r.precioSD) || 0)
    const descPorPar = Math.max(0, Math.min(Number(r.descPorPar) || 0, precioSD))
    const precioCD = round2(precioSD - descPorPar)
    const subtotalSD = round2(totalPares * precioSD)
    const descuentoTotal = round2(totalPares * descPorPar)
    const importe = round2(totalPares * precioCD)
    return { cajas, pairsPerBox, totalPares, precioSD, descPorPar, precioCD, subtotalSD, descuentoTotal, importe }
  }

  const formTotals = useMemo(() => {
    let totalPares = 0
    let subtotalSD = 0
    let descuento = 0
    let totalCD = 0
    for (const r of form.rows) {
      const st = calcRowStats(r)
      totalPares += st.totalPares
      subtotalSD = round2(subtotalSD + st.subtotalSD)
      descuento = round2(descuento + st.descuentoTotal)
      totalCD = round2(totalCD + st.importe)
    }
    return { totalPares, subtotalSD, descuento, totalCD }
  }, [form.rows])

  function startCreate() {
    setForm({
      ...emptyForm(),
      supplierId: suppliers[0]?.id || '',
      warehouseId: warehouses[0]?.id || ''
    })
    setErrorForm('')
    setEditing(true)
  }

  function startEditOrder(order: any) {
    if (!order) return
    const matrixRows = buildMatrixRowsFromOrder(order)
    let orderMeta: any = null
    if (order.meta && typeof order.meta === 'string' && order.meta.trim().startsWith('{')) {
      try {
        orderMeta = JSON.parse(order.meta)
      } catch {
        orderMeta = null
      }
    }

    const draftRows: CorridaDraftRow[] =
      matrixRows.length > 0
        ? matrixRows.map((m) => {
            const tallasStr: Record<string, string> = {}
            for (const [k, v] of Object.entries(m.tallas)) {
              if (v > 0) tallasStr[k] = String(v)
            }
            return {
              key: m.key || Math.random().toString(36).slice(2, 9),
              productId: '',
              marca: m.marca,
              tipo: m.tipo,
              estilo: m.estilo,
              color: m.color,
              corte: m.corte,
              suela: m.suela,
              sizeRange: m.sizeRange || '',
              cajas: String(m.cajas || 1),
              tallas: tallasStr,
              precioSD: String(m.precioSD || 0),
              descPorPar: String(m.descPorPar || 0)
            }
          })
        : [newCorridaRow()]

    setForm({
      id: order.id,
      orderNumber: order.orderNumber || '',
      supplierId: order.supplierId || '',
      warehouseId: order.warehouseId || warehouses[0]?.id || '',
      status: order.status === 'draft' ? 'draft' : 'ordered',
      expectedAt: order.expectedAt ? String(order.expectedAt).slice(0, 10) : '',
      tipoPedido: orderMeta?.tipoPedido || 'Cajas',
      tipoNumeracion: orderMeta?.tipoNumeracion || '10 a 30',
      notes: order.notes || '',
      rows: draftRows
    })
    setErrorForm('')
    setEditing(true)
  }

  function updateRow(key: string, patch: Partial<CorridaDraftRow>) {
    setForm((f) => ({
      ...f,
      rows: f.rows.map((r) => (r.key === key ? { ...r, ...patch } : r))
    }))
  }

  function updateRowTalla(key: string, size: string, val: string) {
    setForm((f) => ({
      ...f,
      rows: f.rows.map((r) => {
        if (r.key !== key) return r
        const nextTallas = { ...r.tallas }
        if (!val || Number(val) <= 0) {
          delete nextTallas[size]
        } else {
          nextTallas[size] = val
        }
        return { ...r, tallas: nextTallas }
      })
    }))
  }

  function applyPresetToRow(key: string, preset: (typeof CORRIDA_PRESETS)[number]) {
    setForm((f) => ({
      ...f,
      rows: f.rows.map((r) =>
        r.key === key
          ? {
              ...r,
              sizeRange: preset.range,
              tallas: { ...preset.tallas }
            }
          : r
      )
    }))
  }

  function applyCatalogProductToRow(key: string, productId: string) {
    const prod = products.find((p) => p.id === productId)
    if (!prod) {
      updateRow(key, { productId: '' })
      return
    }
    let metaObj: any = null
    if (prod.meta && typeof prod.meta === 'string' && prod.meta.trim().startsWith('{')) {
      try {
        metaObj = JSON.parse(prod.meta)
      } catch {
        metaObj = null
      }
    }

    const marca = metaObj?.marca || prod.labelLine || metaObj?.brand || 'HGros'
    const tipo = metaObj?.tipo || prod.labelSubline || 'Choclo*Tenis'
    const estilo = prod.styleCode || metaObj?.estilo || prod.sku
    const color = metaObj?.colorCor || ''
    const corte = prod.materialUpper || metaObj?.corte || ''
    const suela = prod.materialSole || metaObj?.suelaMaterial || prod.materialLining || 'Hule'
    const sizeRange = prod.sizeRange || metaObj?.numeracion || '22 - 26'

    // Pre-llenar corrida según el rango de tallas del producto del Excel
    let tallas: Record<string, string> = { '22': '2', '23': '3', '24': '3', '25': '2', '26': '2' }
    if (sizeRange.startsWith('18')) {
      tallas = { '18': '3', '19': '3', '20': '3', '21': '3' }
    } else if (sizeRange.startsWith('25')) {
      tallas = { '25': '3', '26': '3', '27': '3', '28': '3' }
    } else if (sizeRange.startsWith('12')) {
      tallas = { '12': '4', '13': '4', '14': '4' }
    } else if (sizeRange.startsWith('15')) {
      tallas = { '15': '4', '16': '4', '17': '4' }
    }

    updateRow(key, {
      productId: prod.id,
      marca,
      tipo,
      estilo,
      color,
      corte,
      suela,
      sizeRange,
      tallas,
      precioSD: prod.costPrice > 0 ? String(prod.costPrice) : '180.00'
    })
  }

  function addRow() {
    setForm((f) => ({ ...f, rows: [...f.rows, newCorridaRow()] }))
  }

  function duplicateRow(row: CorridaDraftRow) {
    const copy: CorridaDraftRow = {
      ...row,
      key: Math.random().toString(36).slice(2, 9),
      tallas: { ...row.tallas }
    }
    setForm((f) => {
      const idx = f.rows.findIndex((r) => r.key === row.key)
      const next = [...f.rows]
      next.splice(idx + 1, 0, copy)
      return { ...f, rows: next }
    })
  }

  function removeRow(key: string) {
    setForm((f) => ({ ...f, rows: f.rows.filter((r) => r.key !== key) }))
  }

  const formValid =
    Boolean(form.warehouseId) &&
    form.rows.some((r) => (r.productId || r.estilo.trim()) && calcRowStats(r).totalPares > 0)

  async function save() {
    setSaving(true)
    setErrorForm('')
    setNotice('')
    try {
      const items: any[] = []
      form.rows.forEach((r, idx) => {
        const st = calcRowStats(r)
        if (st.totalPares <= 0 || (!r.productId && !r.estilo.trim())) return
        const rowKey = `row-${idx + 1}-${r.key}`
        for (const s of SIZES_10_TO_32) {
          const pairsPerBox = Number(r.tallas[s]) || 0
          if (pairsPerBox <= 0) continue
          const qty = round2(st.cajas * pairsPerBox)
          items.push({
            productId: r.productId || undefined,
            size: s,
            color: r.color.trim() || null,
            quantity: qty,
            packSize: st.cajas,
            unitCost: st.precioSD,
            discountAmount: round2(qty * st.descPorPar),
            taxRate: 0,
            shoeMeta: {
              rowKey,
              marca: r.marca.trim() || 'General',
              tipo: r.tipo.trim() || 'Calzado',
              estilo: r.estilo.trim() || 'S/E',
              color: r.color.trim() || 'Estándar',
              corte: r.corte.trim() || '—',
              suela: r.suela.trim() || '—',
              cajas: st.cajas,
              size: s,
              pairsPerBox,
              precioSD: st.precioSD,
              descPorPar: st.descPorPar,
              precioCD: st.precioCD,
              sizeRange: r.sizeRange.trim() || undefined
            }
          })
        }
      })

      const saved = await window.posApi.purchases.save({
        tenantId: TENANT_ID,
        id: form.id,
        orderNumber: form.orderNumber.trim() || null,
        supplierId: form.supplierId || null,
        warehouseId: form.warehouseId,
        status: form.status,
        expectedAt: form.expectedAt || null,
        notes: form.notes || null,
        meta: JSON.stringify({
          tipoPedido: form.tipoPedido || 'Cajas',
          tipoNumeracion: form.tipoNumeracion || '10 a 30',
          hoja: '1/1'
        }),
        items
      } as any)

      // Refrescar catálogo por si se dieron de alta nuevos estilos o variantes automáticamente
      const prods = await window.posApi.products.list({ tenantId: TENANT_ID, limit: 200 })
      setProducts((prods || []) as Product[])

      setNotice(form.id ? 'Pedido actualizado correctamente' : 'Pedido por corridas generado correctamente')
      setEditing(false)
      setDetail(saved)
      await load()
    } catch (e) {
      setErrorForm(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function receive(order: any) {
    if (
      !window.confirm(
        `¿Recibir el pedido ${order.orderNumber}? Se ingresarán todos los pares por talla al inventario de ${order.warehouseCode}.`
      )
    )
      return
    setBusy(order.id)
    setError('')
    setNotice('')
    try {
      const updated = await window.posApi.purchases.receive({ tenantId: TENANT_ID, id: order.id })
      setNotice(`Pedido ${order.orderNumber} recibido: existencias por talla actualizadas en inventario`)
      setDetail(updated)
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy('')
    }
  }

  async function cancel(order: any) {
    if (!window.confirm(`¿Cancelar el pedido ${order.orderNumber}?`)) return
    setBusy(order.id)
    setError('')
    setNotice('')
    try {
      const updated = await window.posApi.purchases.cancel({ tenantId: TENANT_ID, id: order.id })
      setNotice(`Pedido ${order.orderNumber} cancelado`)
      setDetail(updated)
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy('')
    }
  }

  async function openDetail(id: string) {
    setError('')
    try {
      const p = await window.posApi.purchases.getById({ tenantId: TENANT_ID, id })
      setDetail(p)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function openPrintPreview(id: string) {
    setError('')
    try {
      const p = detail?.id === id && detail?.items ? detail : await window.posApi.purchases.getById({ tenantId: TENANT_ID, id })
      setDetail(p)
      setPrintOrder(p)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  const detailMatrixRows = useMemo(() => (detail ? buildMatrixRowsFromOrder(detail) : []), [detail])
  const detailTotalPares = useMemo(
    () => detailMatrixRows.reduce((acc, r) => acc + r.totalPares, 0),
    [detailMatrixRows]
  )

  const {
    groupBy: purchaseGroupBy,
    changeGroupBy: changePurchaseGroupBy,
    groupedRows: purchaseTableRows,
    toggleGroup: togglePurchaseGroup
  } = useTableGrouping(rows, PURCHASE_GROUP_OPTIONS, (o) => Number(o.totalAmount) || 0)

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Pedidos de Compra (Matriz de Calzado por Cajas y Corridas)"
        subtitle="Captura pedidos por corrida (tallas 10 a 32, cajas, Precio S/D y Desc $) e imprime el formato oficial horizontal de Zapatería La Vencedora."
        actions={
          <div className="flex items-center gap-2">
            {detail ? (
              <Button
                variant="secondary"
                icon={<Printer size={15} />}
                onClick={() => setPrintOrder(detail)}
              >
                Imprimir Pedido #{detail.orderNumber} (PDF)
              </Button>
            ) : null}
            {canManage ? (
              <Button variant="primary" icon={<Plus size={16} />} onClick={startCreate}>
                Nuevo pedido (Corridas / Cajas)
              </Button>
            ) : null}
          </div>
        }
      />

      {error || errorForm ? <Alert variant="error">{error || errorForm}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className={detail ? 'lg:col-span-5' : 'lg:col-span-12'}>
          <TableToolbar
            title="Pedidos registrados"
            count={rows.length}
            countLabel="pedido(s)"
            icon={<ClipboardList size={15} />}
            primaryAction={
              <div className="flex items-center gap-2">
                <Button variant="primary" loading={loading} onClick={() => void load()}>
                  Consultar
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSupplierId('')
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
                <Field label="Proveedor">
                  <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">Todos</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code ? `[${s.code}] ` : ''}
                        {s.name}
                      </option>
                    ))}
                  </Select>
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
                <Field label="Estado">
                  <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(STATUS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="No. Pedido / Proveedor">
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void load()}
                    placeholder="Ej. 1, OC000001 o Nova Kids"
                  />
                </Field>
              </>
            }
            groupBy={purchaseGroupBy}
            onGroupByChange={changePurchaseGroupBy}
            groupOptions={PURCHASE_GROUP_OPTIONS}
          />
          {loading ? (
            <SkeletonRows rows={6} cols={5} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No hay pedidos"
              description="Registra un pedido de compra por corridas a un proveedor para imprimirlo o ingresar mercancía."
              action={
                canManage ? (
                  <Button variant="primary" size="sm" onClick={startCreate}>
                    Nuevo pedido
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="max-h-[600px] overflow-y-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="data-cell-primary">Pedido No.</TH>
                    <TH className="data-cell-date">Fecha</TH>
                    <TH>Proveedor</TH>
                    <TH>Estado</TH>
                    <TH align="right" className="data-cell-num">Importe C/D</TH>
                    <TH align="right" className="data-cell-actions">Acciones</TH>
                  </TR>
                </THead>
                <TBody>
                  {purchaseTableRows.map((row) => {
                    if (row.kind === 'group') {
                      return (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={6}
                          onToggle={() => togglePurchaseGroup(row.key)}
                          sumLabel="Total"
                        />
                      )
                    }
                    const o = row.row
                    const st = STATUS[o.status as Status] || { tone: 'neutral' as BadgeTone, label: o.status }
                    return (
                      <TR
                        key={o.id}
                        className={detail?.id === o.id ? 'bg-brand-soft/60' : undefined}
                        onClick={() => void openDetail(o.id)}
                      >
                        <TD className="data-cell-primary font-mono font-bold text-xs text-ink">#{o.orderNumber}</TD>
                        <TD className="data-cell-date nums text-xs">{fmtDate(o.expectedAt || o.createdAt)}</TD>
                        <TD className="text-xs">
                          {o.supplierCode ? <span className="font-mono text-ink-muted">[{o.supplierCode}] </span> : null}
                          {o.supplierName || '—'}
                        </TD>
                        <TD>
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </TD>
                        <TDMoney>{money(o.totalAmount)}</TDMoney>
                        <TD align="right" className="data-cell-actions">
                          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Printer size={13} />}
                              onClick={() => void openPrintPreview(o.id)}
                            >
                              Imprimir
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void openDetail(o.id)}>
                              Ver
                            </Button>
                          </div>
                        </TD>
                      </TR>
                    )
                  })}
                </TBody>
              </Table>
            </div>
          )}
        </Card>

        {detail ? (
          <Card className="lg:col-span-7">
            <CardHeader
              title={`Pedido No. ${detail.orderNumber} · ${detail.supplierCode ? `[${detail.supplierCode}] ` : ''}${detail.supplierName || 'Sin proveedor'}`}
              description={`${detailMatrixRows.length} corrida(s) · ${detailTotalPares} pares totales · Almacén: ${detail.warehouseCode}`}
              actions={
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Printer size={14} />}
                    onClick={() => setPrintOrder(detail)}
                  >
                    Formato Impresión / PDF
                  </Button>
                  {canManage && detail.status !== 'received' && detail.status !== 'cancelled' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Edit3 size={13} />}
                      onClick={() => startEditOrder(detail)}
                    >
                      Editar
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setDetail(null)}>
                    Cerrar
                  </Button>
                </div>
              }
            />
            <div className="p-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-surface-muted p-2.5 rounded border border-line">
                <div>
                  <span className="block text-ink-muted">Estado</span>
                  <Badge tone={(STATUS[detail.status as Status] || STATUS.draft).tone}>
                    {(STATUS[detail.status as Status] || STATUS.draft).label}
                  </Badge>
                </div>
                <div>
                  <span className="block text-ink-muted">Total Pares</span>
                  <span className="font-bold text-sm nums text-ink">{detailTotalPares} pares</span>
                </div>
                <div>
                  <span className="block text-ink-muted">Subtotal S/D · Desc</span>
                  <span className="font-mono text-ink-soft">
                    {money(detail.subtotal)} (−{money(detail.discountAmount)})
                  </span>
                </div>
                <div>
                  <span className="block text-ink-muted">Importe Neto C/D</span>
                  <span className="font-bold text-sm nums text-brand-700">{money(detail.totalAmount)}</span>
                </div>
              </div>

              {/* Resumen Matricial de Corridas del Pedido */}
              <div className="border border-line rounded overflow-x-auto max-h-[360px]">
                <Table>
                  <THead>
                    <TR>
                      <TH className="data-cell-primary">Marca / Tipo</TH>
                      <TH>Estilo</TH>
                      <TH>Color / Corte / Suela</TH>
                      <TH align="right" className="data-cell-num">Cajas</TH>
                      <TH>Corrida [Talla: Pares/Caja]</TH>
                      <TH align="right" className="data-cell-num">Pares</TH>
                      <TH align="right" className="data-cell-num">P. S/D</TH>
                      <TH align="right" className="data-cell-num">Desc</TH>
                      <TH align="right" className="data-cell-num">P. C/D</TH>
                      <TH align="right" className="data-cell-num">Importe</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {detailMatrixRows.map((r, idx) => {
                      const activeSizes = Object.entries(r.tallas)
                        .filter(([, q]) => q > 0)
                        .map(([sz, q]) => `T${sz}:${q}`)
                        .join(' · ')
                      return (
                        <TR key={r.key + '-' + idx}>
                          <TD className="data-cell-primary text-xs">
                            <span className="font-semibold text-ink">{r.marca}</span>
                            <span className="block text-[11px] text-ink-muted">{r.tipo}</span>
                          </TD>
                          <TD className="font-mono font-bold text-xs">{r.estilo}</TD>
                          <TD className="text-xs">
                            <span className="font-medium text-ink">{r.color}</span>
                            <span className="block text-[11px] text-ink-muted">
                              {r.corte} · Suela {r.suela}
                            </span>
                          </TD>
                          <TD align="right" className="data-cell-num nums font-semibold">
                            {r.cajas}
                          </TD>
                          <TD className="font-mono text-[11px] text-brand-700">{activeSizes}</TD>
                          <TD align="right" className="data-cell-num nums font-bold">
                            {r.totalPares}
                          </TD>
                          <TDMoney>{money(r.precioSD)}</TDMoney>
                          <TDMoney>{money(r.descPorPar)}</TDMoney>
                          <TDMoney>{money(r.precioCD)}</TDMoney>
                          <TDMoney className="font-bold">{money(r.importe)}</TDMoney>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              </div>

              {detail.notes ? (
                <div className="text-xs text-ink-soft bg-surface-muted px-3 py-2 rounded border border-line">
                  <strong className="text-ink">Observaciones: </strong>
                  {detail.notes}
                </div>
              ) : null}

              {canManage && detail.status !== 'received' && detail.status !== 'cancelled' ? (
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="success"
                    fullWidth
                    icon={<PackagePlus size={15} />}
                    loading={busy === detail.id}
                    onClick={() => void receive(detail)}
                  >
                    Recibir pedido e ingresar {detailTotalPares} pares al inventario
                  </Button>
                  <Button variant="secondary" onClick={() => void cancel(detail)}>
                    Cancelar pedido
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>
        ) : null}
      </div>

      {/* Modal de Captura Matricial por Corridas / Cajas */}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={form.id ? `Editar Pedido #${form.orderNumber}` : 'Nuevo Pedido de Calzado (Matriz de Corridas y Cajas)'}
        description="Selecciona un modelo del catálogo Excel o captura Marca, Estilo, Color, Corte, Suela, Cajas y Pares por Caja (tallas 10 a 32)."
        size="xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <div className="text-xs text-ink-soft flex items-center gap-4">
              <span>
                Total Pares: <strong className="text-ink text-sm nums">{formTotals.totalPares}</strong>
              </span>
              <span>
                Subtotal S/D: <strong className="nums">{money(formTotals.subtotalSD)}</strong>
              </span>
              <span>
                Descuento: <strong className="nums text-warning-ink">−{money(formTotals.descuento)}</strong>
              </span>
              <span>
                Importe Neto C/D: <strong className="text-brand-700 text-base nums">{money(formTotals.totalCD)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button variant="primary" loading={saving} disabled={!formValid} onClick={() => void save()}>
                Guardar Pedido ({formTotals.totalPares} pares)
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <Field label="Proveedor" className="md:col-span-2">
              <Select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                <option value="">Seleccionar proveedor…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code ? `[${s.code}] ` : ''}
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Almacén destino" required>
              <Select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
                <option value="">Seleccionar…</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Pedido No. (Folio)">
              <Input
                value={form.orderNumber}
                onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                placeholder="Auto (ej. 1)"
                className="font-mono"
              />
            </Field>
            <Field label="Tipo numeración">
              <Input
                value={form.tipoNumeracion}
                onChange={(e) => setForm({ ...form, tipoNumeracion: e.target.value })}
                placeholder="10 a 30"
              />
            </Field>
            <Field label="Fecha Pedido / Entrega">
              <Input
                type="date"
                value={form.expectedAt}
                onChange={(e) => setForm({ ...form, expectedAt: e.target.value })}
              />
            </Field>
          </div>

          {/* Lista de Renglones de Corrida */}
          <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
            {form.rows.map((r, idx) => {
              const st = calcRowStats(r)
              return (
                <div
                  key={r.key}
                  className="border border-line rounded-lg bg-surface-muted/50 p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[260px]">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-bold">
                        #{idx + 1}
                      </span>
                      <Select
                        value={r.productId}
                        onChange={(e) => applyCatalogProductToRow(r.key, e.target.value)}
                        className="h-8 text-xs max-w-md"
                      >
                        <option value="">⚡ Autocompletar desde Catálogo Excel / Productos…</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.styleCode ? `[Est. ${p.styleCode}] ` : ''}
                            {p.name} ({p.sku})
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-ink-muted flex items-center gap-1 mr-1">
                        <Sparkles size={12} /> Plantillas de caja:
                      </span>
                      {CORRIDA_PRESETS.map((pr) => (
                        <button
                          key={pr.label}
                          type="button"
                          onClick={() => applyPresetToRow(r.key, pr)}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-surface border border-line hover:border-brand-600 hover:text-brand-700 cursor-pointer"
                        >
                          {pr.label}
                        </button>
                      ))}
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Copy size={13} />}
                        onClick={() => duplicateRow(r)}
                      >
                        Duplicar
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Eliminar corrida"
                        disabled={form.rows.length === 1}
                        onClick={() => removeRow(r.key)}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>

                  {/* Atributos del calzado y precios */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 md:grid-cols-10 gap-2">
                    <Field label="Marca">
                      <Input
                        value={r.marca}
                        onChange={(e) => updateRow(r.key, { marca: e.target.value })}
                        placeholder="Nova Kids / HGros"
                        className="h-8 text-xs"
                      />
                    </Field>
                    <Field label="Tipo">
                      <Input
                        value={r.tipo}
                        onChange={(e) => updateRow(r.key, { tipo: e.target.value })}
                        placeholder="Huarache / Tenis"
                        className="h-8 text-xs"
                      />
                    </Field>
                    <Field label="Estilo *">
                      <Input
                        value={r.estilo}
                        onChange={(e) => updateRow(r.key, { estilo: e.target.value })}
                        placeholder="201"
                        className="h-8 text-xs font-bold"
                      />
                    </Field>
                    <Field label="Color" className="sm:col-span-2">
                      <Input
                        value={r.color}
                        onChange={(e) => updateRow(r.key, { color: e.target.value })}
                        placeholder="Tira Lona/Spiderman"
                        className="h-8 text-xs"
                      />
                    </Field>
                    <Field label="Corte">
                      <Input
                        value={r.corte}
                        onChange={(e) => updateRow(r.key, { corte: e.target.value })}
                        placeholder="Azteca/Negro"
                        className="h-8 text-xs"
                      />
                    </Field>
                    <Field label="Suela">
                      <Input
                        value={r.suela}
                        onChange={(e) => updateRow(r.key, { suela: e.target.value })}
                        placeholder="Ranil / Hule"
                        className="h-8 text-xs"
                      />
                    </Field>
                    <Field label="Cajas">
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        value={r.cajas}
                        onChange={(e) => updateRow(r.key, { cajas: e.target.value })}
                        className="h-8 text-xs text-center font-bold"
                      />
                    </Field>
                    <Field label="Precio S/D ($)">
                      <Input
                        type="number"
                        min="0"
                        step="0.50"
                        value={r.precioSD}
                        onChange={(e) => updateRow(r.key, { precioSD: e.target.value })}
                        className="h-8 text-xs text-right font-mono"
                      />
                    </Field>
                    <Field label="Desc $ / par">
                      <Input
                        type="number"
                        min="0"
                        step="0.50"
                        value={r.descPorPar}
                        onChange={(e) => updateRow(r.key, { descPorPar: e.target.value })}
                        className="h-8 text-xs text-right font-mono"
                      />
                    </Field>
                  </div>

                  {/* Matriz de Tallas 10 a 32 (Pares por Caja) */}
                  <div className="overflow-x-auto bg-surface rounded border border-line p-1.5">
                    <div className="flex items-center justify-between text-[11px] text-ink-muted mb-1 px-1">
                      <span>
                        Numeración <strong>[ Pares por Caja ]</strong> (Tallas 10 a 32):
                      </span>
                      <span className="font-mono text-ink">
                        {st.pairsPerBox} pares/caja × {st.cajas} caja(s) ={' '}
                        <strong className="text-brand-700">{st.totalPares} Total pares</strong> · Precio C/D:{' '}
                        <strong>{money(st.precioCD)}</strong> · Importe: <strong>{money(st.importe)}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-23 gap-1 min-w-[780px]" style={{ gridTemplateColumns: 'repeat(23, minmax(0, 1fr))' }}>
                      {SIZES_10_TO_32.map((sz) => {
                        const val = r.tallas[sz] || ''
                        const active = Number(val) > 0
                        return (
                          <div key={sz} className="flex flex-col items-center">
                            <span
                              className={`text-[10px] font-mono mb-0.5 ${
                                active ? 'font-bold text-brand-700' : 'text-ink-muted'
                              }`}
                            >
                              {sz}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={val}
                              onChange={(e) => updateRowTalla(r.key, sz, e.target.value.replace(/[^0-9]/g, ''))}
                              className={[
                                'w-full h-8 text-center font-mono text-sm rounded border focus:outline-none transition-colors no-spinner',
                                active
                                  ? 'bg-amber-100 dark:bg-amber-950/80 border-amber-500 font-black text-slate-950 dark:text-amber-300 shadow-xs'
                                  : 'bg-surface border-line text-ink-muted'
                              ].join(' ')}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="flex items-center justify-between">
            <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={addRow}>
              Agregar renglón de corrida
            </Button>
          </div>

          <Field label="Observaciones de entrega (se imprimen al pie del formato oficial)">
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
        </div>
      </Modal>

      {/* Modal de Vista Previa e Impresión Oficial (Formato Zapatería La Vencedora) */}
      {printOrder ? (
        <div className="po-print-modal-root fixed inset-0 z-50 bg-black/70 flex flex-col items-center justify-start overflow-y-auto p-4">
          <div className="po-no-print w-full max-w-[1180px] bg-slate-900 text-white px-4 py-2.5 rounded-t-lg flex items-center justify-between border-b border-slate-700">
            <div>
              <h3 className="text-sm font-semibold">
                Vista Previa de Impresión Oficial · Pedido No. {printOrder.orderNumber}
              </h3>
              <p className="text-xs text-slate-400">
                Formato horizontal (Landscape) por Cajas y Numeración 10 a 32 · Zapatería La Vencedora
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                icon={<Printer size={15} />}
                onClick={() => window.print()}
              >
                Imprimir / Guardar PDF
              </Button>
              <Button variant="secondary" onClick={() => setPrintOrder(null)}>
                Cerrar vista previa
              </Button>
            </div>
          </div>

          <div className="w-full max-w-[1180px] bg-white shadow-2xl rounded-b-lg overflow-x-auto">
            <PurchaseOrderPrintSheet order={printOrder} />
          </div>
        </div>
      ) : null}
    </div>
  )
}
