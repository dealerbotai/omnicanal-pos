import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Boxes, Camera, Download, FileSpreadsheet, Flame, Pencil, Plus, Printer, ShieldAlert, Sparkles, Tag, Trash2 } from 'lucide-react'
import { TENANT_ID, errMessage, getActiveWarehouse, money } from '../lib/helpers'
import { ean13FromSku } from '../lib/barcode'
import { useWarehouses } from '../hooks/useWarehouses'
import { useAuth } from '../app/AuthProvider'
import { ShoeLabel } from '../components/labels/ShoeLabel'
import { EditProductModal } from '../components/inventory/EditProductModal'
import { SyncBucketImagesModal } from '../components/inventory/SyncBucketImagesModal'
import {
  Alert,
  Badge,
  Button,
  Card,
  Drawer,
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
  TFoot,
  TH,
  THead,
  Thumb,
  toast,
  TR,
  useTableGrouping,
  useViewMode,
  ViewModeToggle,
  type TableGroupOption
} from '../components/ui'

type Row = {
  inventoryId: string
  productId: string
  variantId: string | null
  sku: string
  barcode: string | null
  productName: string
  description?: string | null
  imageUrl: string | null
  salePrice: number
  costPrice?: number | null
  taxRate?: number | null
  location?: string | null
  priceOverride: number | null
  variantSku: string | null
  size: string | null
  color: string | null
  quantityOnHand: number
  quantityAvailable: number
  labelLine: string | null
  labelSubline: string | null
  styleCode: string | null
  sizeRange: string | null
  materialUpper: string | null
  materialLining: string | null
  materialSole?: string | null
  modelCode: string | null
  internalCode: string | null
  isClearance?: number
  clearancePrice?: number | null
}

const inventoryGroupOptions = (warehouseLabel: string): TableGroupOption<Row>[] => [
  {
    value: 'isClearance',
    label: 'Condición',
    key: (r) => (r.isClearance ? 'Remate / Rebaja' : 'Línea regular')
  },
  {
    value: 'warehouse',
    label: 'Almacén',
    key: () => warehouseLabel || 'Sin almacén'
  },
  {
    value: 'productName',
    label: 'Producto',
    key: (r) => r.productName || 'Sin producto'
  }
]

const csvCell = (value: unknown): string => {
  const s = value == null ? '' : String(value)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const unitPrice = (r: Row): number => {
  if (r.isClearance && r.clearancePrice != null && r.clearancePrice > 0) {
    return r.clearancePrice
  }
  return r.priceOverride ?? r.salePrice ?? 0
}

export function InventoryPage() {
  const navigate = useNavigate()
  const { warehouses } = useWarehouses()
  const { can } = useAuth()
  const [warehouseId, setWarehouseId] = useState<string>(getActiveWarehouse)
  const [items, setItems] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [searched, setSearched] = useState(false)
  const [busyKey, setBusyKey] = useState('')
  const [view, setView] = useViewMode('inventory.view', 'table')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [variantOpen, setVariantOpen] = useState(false)
  const [vProduct, setVProduct] = useState<{ id: string; name: string; sku: string } | null>(null)
  const [vSize, setVSize] = useState('')
  const [vColor, setVColor] = useState('')
  const [vPrice, setVPrice] = useState('')
  const [savingVariant, setSavingVariant] = useState(false)

  const [labelOpen, setLabelOpen] = useState(false)
  const [lProduct, setLProduct] = useState<Row | null>(null)
  const [lForm, setLForm] = useState({
    labelLine: '',
    labelSubline: '',
    styleCode: '',
    sizeRange: '',
    materialUpper: '',
    materialLining: '',
    modelCode: '',
    internalCode: '',
    barcode: ''
  })
  const [savingLabel, setSavingLabel] = useState(false)

  // Filtro de inventario: Todos, En Remate / Rebaja, o Línea Regular
  const [filterTab, setFilterTab] = useState<'all' | 'clearance' | 'regular'>('all')

  // Gestión de Remates / Rebajas y precio castigado
  const [clearanceOpen, setClearanceOpen] = useState(false)
  const [cProduct, setCProduct] = useState<Row | null>(null)
  const [cActive, setCActive] = useState(false)
  const [cPrice, setCPrice] = useState('')
  const [savingClearance, setSavingClearance] = useState(false)

  const canAdjust = can('inventory.adjust')
  const canExport = can('reports.export')

  // Edición integral de características y fotos de productos
  const [editProduct, setEditProduct] = useState<Row | null>(null)
  const [editProductOpen, setEditProductOpen] = useState(false)
  const [syncBucketOpen, setSyncBucketOpen] = useState(false)

  function openEditProduct(row: Row) {
    setEditProduct(row)
    setEditProductOpen(true)
  }

  function handleProductSaved(updated: any) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.productId === updated.productId) {
          return {
            ...item,
            productName: updated.name ?? item.productName,
            description: updated.description !== undefined ? updated.description : item.description,
            barcode: updated.barcode !== undefined ? updated.barcode : item.barcode,
            salePrice: updated.salePrice ?? item.salePrice,
            costPrice: updated.costPrice !== undefined ? updated.costPrice : item.costPrice,
            taxRate: updated.taxRate !== undefined ? updated.taxRate : item.taxRate,
            imageUrl: updated.imageUrl !== undefined ? updated.imageUrl : item.imageUrl,
            labelLine: updated.labelLine !== undefined ? updated.labelLine : item.labelLine,
            labelSubline: updated.labelSubline !== undefined ? updated.labelSubline : item.labelSubline,
            styleCode: updated.styleCode !== undefined ? updated.styleCode : item.styleCode,
            sizeRange: updated.sizeRange !== undefined ? updated.sizeRange : item.sizeRange,
            materialUpper: updated.materialUpper !== undefined ? updated.materialUpper : item.materialUpper,
            materialLining: updated.materialLining !== undefined ? updated.materialLining : item.materialLining,
            materialSole: updated.materialSole !== undefined ? updated.materialSole : item.materialSole,
            modelCode: updated.modelCode !== undefined ? updated.modelCode : item.modelCode,
            internalCode: updated.internalCode !== undefined ? updated.internalCode : item.internalCode,
            location: updated.location !== undefined ? updated.location : item.location
          }
        }
        return item
      })
    )
    setNotice(`Características de “${updated.name || 'producto'}” guardadas correctamente.`)
  }

  function openClearanceForm(row: Row) {
    setCProduct(row)
    const active = Boolean(row.isClearance)
    setCActive(active)
    setCPrice(
      row.clearancePrice != null && row.clearancePrice > 0
        ? String(row.clearancePrice)
        : String(row.salePrice || '')
    )
    setClearanceOpen(true)
  }

  async function saveClearance() {
    if (!cProduct || savingClearance) return
    setSavingClearance(true)
    setError('')
    try {
      const priceNum = cPrice.trim() ? Number(cPrice) : null
      await window.posApi.products.toggleClearance({
        tenantId: TENANT_ID,
        productId: cProduct.productId,
        isClearance: cActive,
        clearancePrice: priceNum
      })
      const msg = cActive
        ? `Artículo “${cProduct.productName}” marcado en remate (${money(priceNum || cProduct.salePrice)})`
        : `Artículo “${cProduct.productName}” restablecido a línea regular`
      setNotice(msg)
      toast.success('Precio actualizado', msg)
      setClearanceOpen(false)
      await load()
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('No se pudo guardar el remate', msg)
    } finally {
      setSavingClearance(false)
    }
  }

  async function load(query = q, warehouse = warehouseId) {
    setLoading(true)
    setError('')
    try {
      const res = await window.posApi.inventory.listByWarehouse({
        tenantId: TENANT_ID,
        warehouseId: warehouse,
        q: query,
        limit: 100
      })
      setItems((res || []) as Row[])
      setSelected(new Set())
      setSearched(true)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const didInitSearchRef = useRef(false)

  useEffect(() => {
    void load('', getActiveWarehouse())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!didInitSearchRef.current) {
      didInitSearchRef.current = true
      return
    }
    const timer = window.setTimeout(() => {
      void load(q, warehouseId)
    }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  async function adjust(row: Row, delta: number) {
    setBusyKey(row.inventoryId)
    setError('')
    setNotice('')
    try {
      const res = await window.posApi.inventory.adjust({
        tenantId: TENANT_ID,
        warehouseId,
        productId: row.productId,
        variantId: row.variantId || null,
        delta
      })
      if (!res.ok) {
        setError('No se pudo ajustar la existencia de esa fila.')
        return
      }
      setItems((prev) =>
        prev.map((i) =>
          i.inventoryId === row.inventoryId
            ? { ...i, quantityOnHand: res.newQty ?? i.quantityOnHand, quantityAvailable: res.newQty ?? i.quantityAvailable }
            : i
        )
      )
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusyKey('')
    }
  }

  function openVariantForm(row?: Row) {
    if (row) setVProduct({ id: row.productId, name: row.productName, sku: row.sku.split(' · ')[0] })
    else setVProduct(null)
    setVSize('')
    setVColor('')
    setVPrice('')
    setVariantOpen(true)
  }

  async function saveVariant() {
    if (!vProduct || savingVariant) return
    setSavingVariant(true)
    setError('')
    try {
      await window.posApi.products.variantSave({
        tenantId: TENANT_ID,
        productId: vProduct.id,
        size: vSize || null,
        color: vColor || null,
        price: vPrice.trim() ? Number(vPrice) : null
      })
      setNotice(`Variante agregada a ${vProduct.name}`)
      toast.success('Variante registrada', `${vProduct.name} · ${vSize || ''} ${vColor || ''}`.trim())
      setVariantOpen(false)
      await load()
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('Error al guardar variante', msg)
    } finally {
      setSavingVariant(false)
    }
  }

  async function removeVariant(row: Row) {
    if (!row.variantId) return
    if (!window.confirm(`¿Dar de baja la variante ${row.sku}?`)) return
    setError('')
    try {
      await window.posApi.products.variantRemove({ tenantId: TENANT_ID, id: row.variantId })
      setNotice(`Variante ${row.sku} dada de baja`)
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function openLabelForm(row: Row) {
    setLProduct(row)
    setLForm({
      labelLine: row.labelLine ?? '',
      labelSubline: row.labelSubline ?? '',
      styleCode: row.styleCode ?? '',
      sizeRange: row.sizeRange ?? '',
      materialUpper: row.materialUpper ?? '',
      materialLining: row.materialLining ?? '',
      modelCode: row.modelCode ?? '',
      internalCode: row.internalCode ?? '',
      barcode: row.barcode ?? ''
    })
    setLabelOpen(true)
  }

  async function saveLabel() {
    if (!lProduct || savingLabel) return
    setSavingLabel(true)
    setError('')
    try {
      await window.posApi.products.saveLabel({
        tenantId: TENANT_ID,
        productId: lProduct.productId,
        labelLine: lForm.labelLine,
        labelSubline: lForm.labelSubline,
        styleCode: lForm.styleCode,
        sizeRange: lForm.sizeRange,
        materialUpper: lForm.materialUpper,
        materialLining: lForm.materialLining,
        modelCode: lForm.modelCode,
        internalCode: lForm.internalCode,
        barcode: lForm.barcode
      })
      setNotice(`Datos de etiqueta guardados para ${lProduct.productName}`)
      toast.success('Etiqueta actualizada', lProduct.productName)
      setLabelOpen(false)
      await load()
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('Error al guardar etiqueta', msg)
    } finally {
      setSavingLabel(false)
    }
  }

  /** Asigna el EAN-13 derivado del SKU a las filas que no tienen código. */
  async function generateBarcodes(rows: Row[]) {
    setError('')
    let done = 0
    for (const row of rows) {
      if (row.barcode) continue
      const code = ean13FromSku(row.sku.replace(/\s·\s/g, '-'))
      try {
        await window.posApi.products.setBarcode({ tenantId: TENANT_ID, productId: row.productId, barcode: code })
        setItems((prev) => prev.map((i) => (i.productId === row.productId ? { ...i, barcode: code } : i)))
        done++
      } catch (e) {
        setError(errMessage(e))
        break
      }
    }
    if (done > 0) setNotice(`${done} código(s) de barras generado(s)`)
  }

  const labelRows = items.filter((i) => selected.has(i.inventoryId))
  const missingCodes = labelRows.filter((r) => !r.barcode)

  async function exportCsv() {
    setExporting(true)
    setError('')
    try {
      const header = ['SKU', 'Producto', 'Talla', 'Color', 'Existencia', 'Disponible', 'Precio', 'CodigoBarras']
      const lines = [header.join(',')]
      for (const r of items) {
        lines.push(
          [
            r.sku,
            r.productName,
            r.size ?? '',
            r.color ?? '',
            r.quantityOnHand,
            r.quantityAvailable,
            unitPrice(r).toFixed(2),
            r.barcode ?? ''
          ]
            .map(csvCell)
            .join(',')
        )
      }
      const stamp = new Date().toISOString().slice(0, 10)
      const res = await window.posApi.exportData.saveCsv({
        filename: `inventario-${warehouseId}-${stamp}.csv`,
        csv: lines.join('\r\n'),
        title: 'Exportar inventario'
      })
      if (res.canceled) setNotice('Exportación cancelada')
      else if (res.ok) setNotice(`Inventario exportado en ${res.path}`)
      else setError('No se pudo exportar el inventario')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setExporting(false)
    }
  }

  function toggle(inventoryId: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(inventoryId)) next.delete(inventoryId)
      else next.add(inventoryId)
      return next
    })
  }

  const clearanceCount = useMemo(
    () => items.filter((i) => Boolean(i.isClearance)).length,
    [items]
  )
  const regularCount = items.length - clearanceCount

  const displayedItems = useMemo(
    () =>
      items.filter((r) => {
        if (filterTab === 'clearance') return Boolean(r.isClearance)
        if (filterTab === 'regular') return !r.isClearance
        return true
      }),
    [items, filterTab]
  )

  const filteredTotals = useMemo(() => {
    let totalValue = 0
    let totalUnits = 0
    for (const r of displayedItems) {
      const avail = Number(r.quantityAvailable) || 0
      totalValue += unitPrice(r) * Math.max(0, avail)
      totalUnits += avail
    }
    return { totalValue, totalUnits }
  }, [displayedItems])

  const currentWarehouse = warehouses.find((w) => w.id === warehouseId)
  const warehouseLabel = currentWarehouse?.name || currentWarehouse?.code || warehouseId
  const groupOptions = useMemo(() => inventoryGroupOptions(warehouseLabel), [warehouseLabel])

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(displayedItems, groupOptions, (r) => r.quantityOnHand || 0)

  function toggleAll() {
    setSelected((prev) =>
      prev.size === displayedItems.length ? new Set() : new Set(displayedItems.map((i) => i.inventoryId))
    )
  }

  function stockBadge(r: Row) {
    const qty = r.quantityAvailable
    return <Badge tone={qty <= 0 ? 'danger' : qty <= 5 ? 'warning' : 'neutral'}>{qty}</Badge>
  }

  function adjustButtons(r: Row) {
    if (!canAdjust) return null
    return (
      <div className="inline-flex gap-1">
        <Button
          size="icon"
          variant="secondary"
          aria-label={`Restar una unidad de ${r.sku}`}
          disabled={busyKey === r.inventoryId}
          onClick={() => void adjust(r, -1)}
        >
          −
        </Button>
        <Button
          size="icon"
          variant="secondary"
          aria-label={`Sumar una unidad de ${r.sku}`}
          disabled={busyKey === r.inventoryId}
          onClick={() => void adjust(r, 1)}
        >
          +
        </Button>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Inventario"
        subtitle={`${items.length} registros (${clearanceCount} en remate) · almacén ${warehouseId}`}
        actions={
          <>
            <ViewModeToggle value={view} onChange={setView} />
            {canAdjust ? (
              <Button
                variant="secondary"
                icon={<Sparkles size={15} className="text-amber-500" />}
                onClick={() => setSyncBucketOpen(true)}
                title="Sincronizar fotos con el bucket del Servidor Propio (botas/MOD.xxxx.png)"
              >
                Sincronizar Fotos Bucket
              </Button>
            ) : null}
            <Button
              variant="secondary"
              icon={<Sparkles size={15} className="text-purple-600" />}
              onClick={() => navigate('/label-designer')}
              title="Abrir el diseñador interactivo tipo Label Matrix con cruce dinámico"
            >
              Diseñador Label Matrix
            </Button>
            <Button
              data-tour="inventory-labels"
              variant="secondary"
              icon={<Tag size={16} />}
              disabled={labelRows.length === 0}
              onClick={() => setLabelsOpen(true)}
            >
              {`Etiquetas (${labelRows.length})`}
            </Button>
            {canExport ? (
              <Button
                variant="secondary"
                icon={<Download size={16} />}
                loading={exporting}
                disabled={items.length === 0}
                onClick={() => void exportCsv()}
              >
                Exportar CSV
              </Button>
            ) : null}
            {canAdjust ? (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => openVariantForm()}>
                Agregar variante
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <div
          data-tour="inventory-filters"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') void load()
          }}
        >
          <TableToolbar
            title="Existencias"
            count={displayedItems.length}
            countLabel={
              filterTab === 'clearance'
                ? 'artículos en liquidación/remate'
                : filterTab === 'regular'
                  ? 'artículos de línea regular'
                  : 'artículos mostrados'
            }
            icon={<Boxes size={15} />}
            primaryAction={
              canAdjust && displayedItems.length > 0 ? (
                <span className="text-xs text-ink-muted">Ajustá con − / +</span>
              ) : undefined
            }
            search={{
              value: q,
              onChange: setQ,
              placeholder: 'SKU, nombre, talla o color'
            }}
            filters={
              <>
                <Field label="Almacén" className="w-56 space-y-1">
                  <Select
                    value={warehouseId}
                    onChange={(e) => {
                      setWarehouseId(e.target.value)
                      void load(q, e.target.value)
                    }}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button variant="primary" loading={loading} onClick={() => void load()}>
                  Buscar
                </Button>
                <span className="text-xs text-ink-muted">Enter para buscar</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink-muted mr-1">Filtrar:</span>
                  <button
                    type="button"
                    onClick={() => setFilterTab('all')}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      filterTab === 'all'
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'bg-surface text-ink-muted hover:text-ink hover:bg-surface-sunken border border-line'
                    }`}
                  >
                    Todos ({items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('clearance')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      filterTab === 'clearance'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-surface text-rose-700 hover:text-rose-800 hover:bg-rose-50 border border-line'
                    }`}
                  >
                    <Flame size={13} className={filterTab === 'clearance' ? 'text-white' : 'text-rose-500 fill-rose-500'} />
                    En Remate / Rebaja ({clearanceCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('regular')}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      filterTab === 'regular'
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'bg-surface text-ink-muted hover:text-ink hover:bg-surface-sunken border border-line'
                    }`}
                  >
                    Línea Regular ({regularCount})
                  </button>
                </div>
              </>
            }
            groupBy={groupBy}
            onGroupByChange={changeGroupBy}
            groupOptions={groupOptions}
          />
        </div>

        {loading && displayedItems.length === 0 ? (
          <SkeletonRows rows={6} cols={5} />
        ) : displayedItems.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={searched || filterTab !== 'all' ? 'Sin resultados para este filtro' : 'Sin existencias'}
            description={
              filterTab === 'clearance'
                ? 'No hay productos marcados en remate o liquidación en este almacén.'
                : searched
                  ? 'Probá con otro SKU, nombre, talla o color.'
                  : 'No hay existencias registradas en este almacén.'
            }
          />
        ) : view === 'table' ? (
          <div data-tour="inventory-table">
          <Table>
            <THead>
              <TR>
                <TH className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todos"
                    checked={selected.size === displayedItems.length && displayedItems.length > 0}
                    onChange={toggleAll}
                    className="h-4 w-4 rounded border-line-strong accent-brand-600"
                  />
                </TH>
                <TH className="w-12">
                  <span className="sr-only">Imagen</span>
                </TH>
                <TH className="data-cell-primary">Producto</TH>
                <TH>SKU</TH>
                <TH>Talla</TH>
                <TH>Color</TH>
                <TH align="right" className="data-cell-num">Precio</TH>
                <TH align="right" className="data-cell-num">Existencia</TH>
                {canAdjust ? <TH align="right" className="data-cell-actions">Remate</TH> : null}
                {canAdjust ? <TH align="right" className="data-cell-actions">Ajustar</TH> : null}
                {canAdjust ? <TH align="right" className="data-cell-actions">Variante</TH> : null}
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={canAdjust ? 11 : 8}
                      onToggle={() => toggleGroup(row.key)}
                      sumLabel="Unidades"
                    />
                  )
                }
                const r = row.row
                return (
                  <TR key={r.inventoryId}>
                  <TD>
                    <input
                      type="checkbox"
                      aria-label={`Seleccionar ${r.productName} ${r.size ?? ''}`}
                      checked={selected.has(r.inventoryId)}
                      onChange={() => toggle(r.inventoryId)}
                      className="h-4 w-4 rounded border-line-strong accent-brand-600"
                    />
                  </TD>
                  <TD>
                    <button
                      type="button"
                      onClick={() => openEditProduct(r)}
                      className="group relative block rounded overflow-hidden border border-line hover:border-brand-500 focus:outline-none transition-all cursor-pointer"
                      title="Editar foto y características de este producto"
                    >
                      <Thumb src={r.imageUrl} alt="" size={36} />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Camera size={14} className="text-white" />
                      </div>
                    </button>
                  </TD>
                  <TD className="data-cell-primary text-ink">
                    <div className="flex items-center gap-1.5">
                      <span>{r.productName}</span>
                      {Boolean(r.isClearance) ? (
                        <span className="shrink-0 inline-flex items-center gap-0.5 rounded bg-rose-100 text-rose-700 border border-rose-300 font-bold text-[9px] px-1 py-0.2">
                          <Flame size={10} className="fill-rose-500 text-rose-500" />
                          REMATE
                        </span>
                      ) : null}
                    </div>
                  </TD>
                  <TD className="font-mono text-xs">{r.sku}</TD>
                  <TD className="nums">{r.size || '—'}</TD>
                  <TD>{r.color || '—'}</TD>
                  <TD align="right" className="data-cell-num nums font-medium text-ink">
                    {Boolean(r.isClearance) && r.clearancePrice != null && r.clearancePrice > 0 ? (
                      <div className="flex flex-col items-end">
                        <span className="text-[10px] text-ink-muted line-through">{money(r.salePrice)}</span>
                        <span className="text-rose-600 font-bold">{money(unitPrice(r))}</span>
                      </div>
                    ) : (
                      money(unitPrice(r))
                    )}
                  </TD>
                  <TD align="right" className="data-cell-num">{stockBadge(r)}</TD>
                  {canAdjust ? (
                    <TD align="right" className="data-cell-actions">
                      <Button
                        size="sm"
                        variant={r.isClearance ? 'secondary' : 'ghost'}
                        icon={<Flame size={13} className={r.isClearance ? 'text-rose-600 fill-rose-500' : 'text-ink-muted'} />}
                        aria-label={`Gestionar precio de remate para ${r.sku}`}
                        onClick={() => openClearanceForm(r)}
                      >
                        {r.isClearance ? 'En Remate' : 'Rematar'}
                      </Button>
                    </TD>
                  ) : null}
                    {canAdjust ? <TD align="right" className="data-cell-actions">{adjustButtons(r)}</TD> : null}
                  {canAdjust ? (
                    <TD align="right" className="data-cell-actions">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Pencil size={13} />}
                          aria-label={`Editar características y foto de ${r.sku}`}
                          onClick={() => openEditProduct(r)}
                        >
                          Editar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<FileSpreadsheet size={13} />}
                          className="text-brand-700 hover:bg-brand-50"
                          title={`Ficha Técnica y Explosión de Materiales de ${r.modelCode || r.productName}`}
                          onClick={() =>
                            navigate(
                              '/technical-sheets?model=' +
                                encodeURIComponent(r.modelCode || r.productName)
                            )
                          }
                        >
                          Ficha
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Tag size={13} />}
                          aria-label={`Editar datos de etiqueta de ${r.sku}`}
                          onClick={() => openLabelForm(r)}
                        >
                          Etiqueta
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openVariantForm(r)}>
                          + variante
                        </Button>
                        {r.variantId ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={13} />}
                            aria-label={`Dar de baja ${r.sku}`}
                            onClick={() => void removeVariant(r)}
                          />
                        ) : null}
                      </div>
                    </TD>
                  ) : null}
                  </TR>
                )
              })}
            </TBody>
            {displayedItems.length > 0 ? (
              <TFoot>
                <TR>
                  <TD colSpan={6} className="text-xs font-semibold text-ink-soft">
                    Total filtrado ({displayedItems.length.toLocaleString('es-MX')} registros)
                  </TD>
                  <TDMoney className="font-bold">
                    {money(filteredTotals.totalValue)}
                  </TDMoney>
                  <TD align="right" className="font-mono text-xs font-bold text-ink nums">
                    {filteredTotals.totalUnits.toLocaleString('es-MX')}{' '}
                    u.
                  </TD>
                  {canAdjust ? <TD colSpan={3} /> : null}
                </TR>
              </TFoot>
            ) : null}
          </Table>
          </div>
        ) : view === 'list' ? (
          <div className="divide-y divide-line">
            {displayedItems.map((r) => (
              <div key={r.inventoryId} className="flex items-center gap-3 px-4 py-2.5">
                <input
                  type="checkbox"
                  aria-label={`Seleccionar ${r.productName}`}
                  checked={selected.has(r.inventoryId)}
                  onChange={() => toggle(r.inventoryId)}
                  className="h-4 w-4 rounded border-line-strong accent-brand-600"
                />
                <button
                  type="button"
                  onClick={() => openEditProduct(r)}
                  className="group relative block rounded overflow-hidden border border-line hover:border-brand-500 focus:outline-none transition-all cursor-pointer shrink-0"
                  title="Editar foto y características de este producto"
                >
                  <Thumb src={r.imageUrl} alt="" size={36} />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Camera size={14} className="text-white" />
                  </div>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm text-ink truncate">{r.productName}</p>
                    {Boolean(r.isClearance) ? (
                      <span className="shrink-0 inline-flex items-center gap-0.5 rounded bg-rose-100 text-rose-700 border border-rose-300 font-bold text-[9px] px-1 py-0.2">
                        <Flame size={10} className="fill-rose-500 text-rose-500" />
                        REMATE
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-ink-muted font-mono truncate">
                    {r.sku} · {r.size ? `T${r.size}` : 'sin talla'}
                    {r.color ? ` / ${r.color}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  {Boolean(r.isClearance) && r.clearancePrice != null && r.clearancePrice > 0 ? (
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] text-ink-muted line-through">{money(r.salePrice)}</span>
                      <span className="text-sm font-bold text-rose-600 font-mono nums">{money(unitPrice(r))}</span>
                    </div>
                  ) : (
                    <span className="text-sm nums font-medium text-ink">{money(unitPrice(r))}</span>
                  )}
                </div>
                {stockBadge(r)}
                {adjustButtons(r)}
                {canAdjust ? (
                  <Button
                    size="sm"
                    variant={r.isClearance ? 'secondary' : 'ghost'}
                    icon={<Flame size={13} className={r.isClearance ? 'text-rose-600 fill-rose-500' : 'text-ink-muted'} />}
                    aria-label={`Gestionar precio de remate para ${r.sku}`}
                    onClick={() => openClearanceForm(r)}
                  >
                    {r.isClearance ? 'En Remate' : 'Rematar'}
                  </Button>
                ) : null}
                {canAdjust ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Pencil size={13} />}
                    aria-label={`Editar características y foto de ${r.sku}`}
                    onClick={() => openEditProduct(r)}
                  >
                    Editar
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {displayedItems.map((r) => (
              <div key={r.inventoryId} className="bg-surface border border-line rounded-card overflow-hidden">
                <div
                  className="relative group cursor-pointer"
                  onClick={() => openEditProduct(r)}
                  title="Clic para editar foto y características de este producto"
                >
                  <Thumb src={r.imageUrl} alt="" fluid className="w-full h-28 rounded-none border-0" />
                  <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <span className="bg-white/95 text-slate-800 text-[11px] font-semibold px-2 py-0.5 rounded shadow-sm flex items-center gap-1">
                      <Pencil size={11} /> Editar
                    </span>
                  </div>
                  {Boolean(r.isClearance) ? (
                    <div className="absolute top-1.5 left-1.5">
                      <span className="inline-flex items-center gap-0.5 rounded bg-rose-600 text-white font-bold text-[9px] px-1.5 py-0.5 tracking-wider shadow-sm">
                        <Flame size={10} className="fill-white" />
                        REMATE
                      </span>
                    </div>
                  ) : null}
                </div>
                <div className="p-2.5 space-y-1">
                  <p className="text-sm text-ink truncate">{r.productName}</p>
                  <p className="text-[11px] text-ink-muted font-mono truncate">{r.sku}</p>
                  <div className="flex items-center justify-between gap-1">
                    {Boolean(r.isClearance) && r.clearancePrice != null && r.clearancePrice > 0 ? (
                      <div className="flex flex-col items-start">
                        <span className="text-[10px] text-ink-muted line-through">{money(r.salePrice)}</span>
                        <span className="text-sm font-bold text-rose-600 font-mono nums">{money(unitPrice(r))}</span>
                      </div>
                    ) : (
                      <span className="text-sm nums font-medium text-ink">{money(unitPrice(r))}</span>
                    )}
                    {stockBadge(r)}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        checked={selected.has(r.inventoryId)}
                        onChange={() => toggle(r.inventoryId)}
                        className="h-3.5 w-3.5 rounded border-line-strong accent-brand-600"
                      />
                      Etiqueta
                    </label>
                    <div className="flex items-center gap-2">
                      {canAdjust ? (
                        <button
                          type="button"
                          onClick={() => openEditProduct(r)}
                          className="text-[10px] font-semibold text-ink-muted hover:text-ink flex items-center gap-0.5 cursor-pointer"
                        >
                          <Pencil size={11} /> Editar
                        </button>
                      ) : null}
                      {canAdjust ? (
                        <button
                          type="button"
                          onClick={() => openClearanceForm(r)}
                          className={`text-[10px] font-semibold flex items-center gap-0.5 ${
                            r.isClearance ? 'text-rose-600 font-bold' : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          <Flame size={11} className={r.isClearance ? 'text-rose-600 fill-rose-500' : ''} />
                          {r.isClearance ? 'Remate' : 'Rematar'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Etiquetas de código de barras */}
      <Modal
        open={labelsOpen}
        onClose={() => setLabelsOpen(false)}
        title={`Etiquetas de código de barras (${labelRows.length})`}
        description="Se imprime una etiqueta por registro seleccionado."
        size="xl"
        footer={
          <>
            {missingCodes.length > 0 && canAdjust ? (
              <Button variant="secondary" onClick={() => void generateBarcodes(labelRows)}>
                {`Generar ${missingCodes.length} código(s)`}
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => setLabelsOpen(false)}>
              Cerrar
            </Button>
            <Button
              variant="primary"
              icon={<Printer size={16} />}
              disabled={missingCodes.length > 0}
              onClick={() => window.print()}
            >
              Imprimir etiquetas
            </Button>
          </>
        }
      >
        {missingCodes.length > 0 ? (
          <Alert variant="warning" className="mb-3">
            {missingCodes.length} registro(s) no tienen código de barras.{' '}
            {canAdjust ? 'Generálos para poder imprimir.' : 'Pedile a un supervisor que los genere.'}
          </Alert>
        ) : null}

        <div className="print-area grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {labelRows.map((r) => (
            <div key={r.inventoryId} className="label-sheet bg-white flex items-center justify-center">
              <ShoeLabel data={r} />
            </div>
          ))}
        </div>
      </Modal>

      {/* Alta de variante en Panel Lateral (Drawer) */}
      <Drawer
        open={variantOpen}
        onClose={() => setVariantOpen(false)}
        title="Agregar variante"
        description={vProduct ? `${vProduct.name} · ${vProduct.sku}` : 'Selecciona un producto de la tabla.'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setVariantOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              loading={savingVariant}
              disabled={!vProduct || (!vSize.trim() && !vColor.trim())}
              onClick={() => void saveVariant()}
            >
              Guardar variante
            </Button>
          </>
        }
      >
        {!vProduct ? (
          <Alert variant="info">
            Busca el producto en la tabla izquierda y usa el botón <span className="font-medium">+ variante</span> de su fila.
          </Alert>
        ) : null}
        <div className="space-y-3 pt-1">
          <Field label="Talla" hint="Ej. 27.5">
            <Input data-autofocus value={vSize} onChange={(e) => setVSize(e.target.value)} className="nums" />
          </Field>
          <Field label="Color" hint="Ej. Negro">
            <Input value={vColor} onChange={(e) => setVColor(e.target.value)} />
          </Field>
          <Field label="Precio de esta variante" hint="Opcional: si se deja vacío hereda el precio base del producto.">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={vPrice}
              onChange={(e) => setVPrice(e.target.value)}
              className="nums"
            />
          </Field>
        </div>
      </Drawer>

      {/* Datos de la etiqueta de calzado en Panel Lateral (Drawer) */}
      <Drawer
        open={labelOpen}
        onClose={() => setLabelOpen(false)}
        title="Especificaciones de etiqueta"
        description={lProduct ? `${lProduct.productName} · ${lProduct.sku}` : 'Selecciona un producto de la tabla.'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLabelOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={savingLabel} disabled={!lProduct} onClick={() => void saveLabel()}>
              Guardar etiqueta
            </Button>
          </>
        }
      >
        {lProduct ? <ShoeLabel data={{ ...lProduct, ...lForm }} /> : null}
        <div className="space-y-3 pt-3">
          <p className="text-xs text-ink-muted">
            Estos datos pertenecen al modelo y se comparten con todas sus tallas. La talla y el color de cada etiqueta se toman de la variante.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Línea" hint="Ej. Piel Canela">
              <Input data-autofocus value={lForm.labelLine} onChange={(e) => setLForm((f) => ({ ...f, labelLine: e.target.value }))} />
            </Field>
            <Field label="Sub-línea" hint="Ej. Descanso">
              <Input
                value={lForm.labelSubline}
                onChange={(e) => setLForm((f) => ({ ...f, labelSubline: e.target.value }))}
              />
            </Field>
            <Field label="Código de estilo" hint="Ej. 3954 (número destacado)">
              <Input value={lForm.styleCode} onChange={(e) => setLForm((f) => ({ ...f, styleCode: e.target.value }))} />
            </Field>
            <Field label="Rango de tallas" hint="Ej. 22 - 25½">
              <Input value={lForm.sizeRange} onChange={(e) => setLForm((f) => ({ ...f, sizeRange: e.target.value }))} />
            </Field>
            <Field label="Material corte" hint="Ej. C/ Piel Borrego">
              <Input
                value={lForm.materialUpper}
                onChange={(e) => setLForm((f) => ({ ...f, materialUpper: e.target.value }))}
              />
            </Field>
            <Field label="Material forro" hint="Ej. S/ PU Tutti Negro">
              <Input
                value={lForm.materialLining}
                onChange={(e) => setLForm((f) => ({ ...f, materialLining: e.target.value }))}
              />
            </Field>
            <Field label="Código modelo-color" hint="Ej. 1C2779-019 (bloque inferior derecho)">
              <Input value={lForm.modelCode} onChange={(e) => setLForm((f) => ({ ...f, modelCode: e.target.value }))} />
            </Field>
            <Field label="Código interno" hint="Ej. 12815 (bloque negro)">
              <Input
                value={lForm.internalCode}
                onChange={(e) => setLForm((f) => ({ ...f, internalCode: e.target.value }))}
              />
            </Field>
            <Field
              label="Código de barras"
              hint="Alfanumérico (Code 128) o EAN-13. Ej. 1C2779R8S4"
              className="sm:col-span-2"
            >
              <Input
                value={lForm.barcode}
                onChange={(e) => setLForm((f) => ({ ...f, barcode: e.target.value }))}
                className="font-mono"
              />
            </Field>
          </div>
        </div>
      </Drawer>

      {/* Panel Lateral (Drawer) de Remates / Rebajas y Precio de Liquidación */}
      <Drawer
        open={clearanceOpen}
        onClose={() => setClearanceOpen(false)}
        title="Configuración de Remate / Liquidación"
        description="Asigna un precio neto de liquidación manteniendo visible tu tabla de inventario."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearanceOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              loading={savingClearance}
              onClick={() => void saveClearance()}
            >
              Guardar configuración
            </Button>
          </>
        }
      >
        {cProduct ? (
          <div className="space-y-4">
            <div className="p-3 bg-surface-muted rounded-lg border border-line">
              <p className="text-xs text-ink-muted">Artículo seleccionado:</p>
              <p className="text-sm font-semibold text-ink">{cProduct.productName}</p>
              <p className="text-xs font-mono text-ink-muted mt-0.5 nums">
                SKU: <strong>{cProduct.sku}</strong> · Precio regular: <strong>{money(cProduct.salePrice)}</strong>
              </p>
            </div>

            <div className="flex items-start gap-3 p-3 bg-danger-soft border border-danger-line rounded-lg">
              <input
                id="clearance-checkbox"
                type="checkbox"
                checked={cActive}
                onChange={(e) => setCActive(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-line-strong accent-rose-600 cursor-pointer"
              />
              <label htmlFor="clearance-checkbox" className="text-xs font-semibold text-danger-ink cursor-pointer">
                Activar estado de Remate para este producto
                <span className="block text-[11px] font-normal text-ink-soft mt-0.5">
                  El artículo se identificará con distintivo de liquidación en inventario y en el punto de venta.
                </span>
              </label>
            </div>

            {cActive ? (
              <Field
                label="Precio Neto de Liquidación ($ MXN)"
                hint="Importe final aplicable automáticamente en caja."
                className="space-y-1"
              >
                <Input
                  data-autofocus
                  type="number"
                  min={0}
                  step="0.01"
                  value={cPrice}
                  onChange={(e) => setCPrice(e.target.value)}
                  placeholder="Ej. 199.00"
                  className="font-mono text-sm nums"
                />
              </Field>
            ) : null}

            <div className="p-3 bg-warning-soft border border-warning-line rounded-lg text-xs text-warning-ink space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldAlert size={14} className="shrink-0" />
                Regla de Protección de Margen
              </p>
              <p className="text-[11px] leading-relaxed text-ink-soft">
                Los artículos en remate <strong>quedan exentos de descuentos adicionales</strong> (mayorista o promociones globales) en Mostrador POS para proteger el margen de liquidación.
              </p>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Modal Integral de Edición de Características y Foto del Producto */}
      <EditProductModal
        open={editProductOpen}
        onClose={() => setEditProductOpen(false)}
        product={
          editProduct
            ? {
                productId: editProduct.productId,
                sku: editProduct.sku.split(' · ')[0],
                barcode: editProduct.barcode,
                productName: editProduct.productName,
                description: editProduct.description,
                salePrice: editProduct.salePrice,
                costPrice: editProduct.costPrice,
                taxRate: editProduct.taxRate,
                imageUrl: editProduct.imageUrl,
                location: editProduct.location,
                labelLine: editProduct.labelLine,
                labelSubline: editProduct.labelSubline,
                styleCode: editProduct.styleCode,
                sizeRange: editProduct.sizeRange,
                materialUpper: editProduct.materialUpper,
                materialLining: editProduct.materialLining,
                materialSole: editProduct.materialSole,
                modelCode: editProduct.modelCode,
                internalCode: editProduct.internalCode,
                warehouseId
              }
            : null
        }
        tenantId={TENANT_ID}
        warehouseId={warehouseId}
        onSaved={handleProductSaved}
      />

      {/* Modal de Sincronización Masiva con Bucket de Fotos */}
      <SyncBucketImagesModal
        open={syncBucketOpen}
        onClose={() => setSyncBucketOpen(false)}
        tenantId={TENANT_ID}
        totalProductsCount={items.length}
        onSyncComplete={() => {
          void load()
        }}
      />
    </div>
  )
}
