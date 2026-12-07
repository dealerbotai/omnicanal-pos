import { useState, useEffect, useMemo } from 'react'
import {
  CheckSquare,
  Flame,
  Package,
  RotateCcw,
  Search,
  SlidersHorizontal
} from 'lucide-react'
import { TENANT_ID, errMessage, money } from '../../lib/helpers'
import { useWarehouses } from '../../hooks/useWarehouses'
import {
  Alert,
  Badge,
  Button,
  Input,
  Modal,
  Select,
  Spinner,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  Thumb,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../ui'
import type { DynamicQueryConfig, DynamicLabelQueryResultRow } from '@shared/types/labels.types'

export type SelectedRowItem = {
  row: DynamicLabelQueryResultRow
  copies: number
}

const CROSser_GROUP_OPTIONS: TableGroupOption<DynamicLabelQueryResultRow>[] = [
  { value: 'sku', label: 'SKU', key: (r) => r.sku || 'Sin SKU' },
  { value: 'size', label: 'Talla', key: (r) => r.size || 'Sin talla' },
  { value: 'color', label: 'Color', key: (r) => r.color || 'Sin color' }
]

export function DataCrosserModal({
  open,
  onClose,
  config,
  onChangeConfig,
  onApplySelection,
  selectedRowsMap
}: {
  open: boolean
  onClose: () => void
  config: DynamicQueryConfig
  onChangeConfig: (next: DynamicQueryConfig) => void
  onApplySelection: (items: Map<string, SelectedRowItem>) => void
  selectedRowsMap: Map<string, SelectedRowItem>
}) {
  const { warehouses } = useWarehouses()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<DynamicLabelQueryResultRow[]>([])

  // Mapa local de filas seleccionadas con su cantidad de copias
  const [selection, setSelection] = useState<Map<string, SelectedRowItem>>(new Map())

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(results, CROSser_GROUP_OPTIONS)

  // Filtros interactivos locales
  const [search, setSearch] = useState(config.searchQuery || '')
  const [warehouseId, setWarehouseId] = useState(config.warehouseId || 'all')
  const [clearanceFilter, setClearanceFilter] = useState<'all' | 'clearance_only' | 'regular_only'>(
    config.clearanceFilter || 'all'
  )
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>(
    config.stockFilter || 'all'
  )
  const [sortBy, setSortBy] = useState<DynamicQueryConfig['sortBy']>(config.sortBy || 'name_asc')
  const [minPrice, setMinPrice] = useState<string>(config.minPrice != null ? String(config.minPrice) : '')
  const [maxPrice, setMaxPrice] = useState<string>(config.maxPrice != null ? String(config.maxPrice) : '')

  // Regla de cantidad predeterminada
  const [qtyRule, setQtyRule] = useState<'single' | 'by_stock' | 'fixed'>('single')
  const [fixedQty, setFixedQty] = useState('1')

  // Inicializar mapa de selección desde el padre cuando se abre
  useEffect(() => {
    if (open) {
      setSelection(new Map(selectedRowsMap))
      void runQuery()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function runQuery(customConfig?: Partial<DynamicQueryConfig>) {
    setLoading(true)
    setError('')
    try {
      const activeCfg: DynamicQueryConfig = {
        warehouseId,
        clearanceFilter,
        stockFilter,
        searchQuery: search.trim() || undefined,
        sortBy,
        minPrice: minPrice ? Number(minPrice) : null,
        maxPrice: maxPrice ? Number(maxPrice) : null,
        limit: 300,
        ...customConfig
      }

      const rows = await window.posApi.labels.executeQuery({
        tenantId: TENANT_ID,
        config: activeCfg
      })
      setResults(rows || [])

      // Si no había selección previa, seleccionar por defecto los primeros 25
      setSelection((prev) => {
        if (prev.size > 0) return prev
        const next = new Map<string, SelectedRowItem>()
        for (const r of (rows || []).slice(0, 30)) {
          next.set(r.rowKey, {
            row: r,
            copies: qtyRule === 'by_stock' ? Math.max(1, Math.round(r.quantityAvailable)) : 1
          })
        }
        return next
      })
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  function handleToggleRow(r: DynamicLabelQueryResultRow) {
    setSelection((prev) => {
      const next = new Map(prev)
      if (next.has(r.rowKey)) {
        next.delete(r.rowKey)
      } else {
        const copies =
          qtyRule === 'by_stock'
            ? Math.max(1, Math.round(r.quantityAvailable))
            : qtyRule === 'fixed'
              ? Math.max(1, Number(fixedQty) || 1)
              : 1
        next.set(r.rowKey, { row: r, copies })
      }
      return next
    })
  }

  function handleSelectAll() {
    const next = new Map<string, SelectedRowItem>()
    for (const r of results) {
      const copies =
        qtyRule === 'by_stock'
          ? Math.max(1, Math.round(r.quantityAvailable))
          : qtyRule === 'fixed'
            ? Math.max(1, Number(fixedQty) || 1)
            : 1
      next.set(r.rowKey, { row: r, copies })
    }
    setSelection(next)
  }

  function handleDeselectAll() {
    setSelection(new Map())
  }

  function handleChangeCopies(rowKey: string, nextCopies: number) {
    setSelection((prev) => {
      const next = new Map(prev)
      const existing = next.get(rowKey)
      if (existing) {
        next.set(rowKey, { ...existing, copies: Math.max(1, nextCopies) })
      }
      return next
    })
  }

  function applyQtyRule(rule: 'single' | 'by_stock' | 'fixed', fixed = fixedQty) {
    setQtyRule(rule)
    if (rule === 'fixed') {
      setFixedQty(fixed)
    }
    setSelection((prev) => {
      const next = new Map<string, SelectedRowItem>()
      for (const [key, item] of prev.entries()) {
        let copies = 1
        if (rule === 'by_stock') {
          copies = Math.max(1, Math.round(item.row.quantityAvailable))
        } else if (rule === 'fixed') {
          copies = Math.max(1, Number(fixed) || 1)
        }
        next.set(key, { ...item, copies })
      }
      return next
    })
  }

  const totalLabels = useMemo(() => {
    let sum = 0
    for (const it of selection.values()) {
      sum += it.copies
    }
    return sum
  }, [selection])

  function handleConfirm() {
    onChangeConfig({
      warehouseId,
      clearanceFilter,
      stockFilter,
      searchQuery: search,
      sortBy,
      minPrice: minPrice ? Number(minPrice) : null,
      maxPrice: maxPrice ? Number(maxPrice) : null
    })
    onApplySelection(selection)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cruce de Datos Dinámico para Impresión"
      description="Selecciona con clics los productos, existencias y remates que se imprimirán. Sin necesidad de saber SQL."
      size="xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs text-ink-muted">
            <strong className="text-ink font-semibold">{selection.size}</strong> artículos seleccionados ·{' '}
            <strong className="text-brand-700 font-semibold">{totalLabels}</strong> etiquetas totales a imprimir
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={selection.size === 0}
              onClick={handleConfirm}
              icon={<CheckSquare size={16} />}
            >
              Aplicar {selection.size} artículos ({totalLabels} etiquetas)
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {/* Panel de Filtros con Clics */}
        <div className="bg-surface-muted/70 p-3.5 rounded-card border border-line space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <SlidersHorizontal size={14} className="text-brand-600" />
              Filtros Dinámicos del Catálogo
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw size={13} />}
              onClick={() => {
                setSearch('')
                setWarehouseId('all')
                setClearanceFilter('all')
                setStockFilter('all')
                setMinPrice('')
                setMaxPrice('')
                void runQuery({
                  warehouseId: 'all',
                  clearanceFilter: 'all',
                  stockFilter: 'all',
                  searchQuery: '',
                  minPrice: null,
                  maxPrice: null
                })
              }}
            >
              Limpiar filtros
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* Buscador de texto libre */}
            <div>
              <label className="block text-[11px] font-medium text-ink-soft mb-1">
                Búsqueda Rápida (Modelo, SKU, Estilo)
              </label>
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void runQuery()}
                  placeholder="Ej. Chelsea, 3954, Canela…"
                  className="pl-8 text-xs h-8"
                />
              </div>
            </div>

            {/* Selector de Almacén */}
            <div>
              <label className="block text-[11px] font-medium text-ink-soft mb-1">Sucursal / Almacén</label>
              <Select
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value)
                  void runQuery({ warehouseId: e.target.value })
                }}
                className="text-xs h-8"
              >
                <option value="all">Todas las sucursales (Consolidado)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </div>

            {/* Ordenamiento */}
            <div>
              <label className="block text-[11px] font-medium text-ink-soft mb-1">Criterio de Orden</label>
              <Select
                value={sortBy}
                onChange={(e) => {
                  const s = e.target.value as any
                  setSortBy(s)
                  void runQuery({ sortBy: s })
                }}
                className="text-xs h-8"
              >
                <option value="name_asc">Nombre de Calzado (A - Z)</option>
                <option value="sku_asc">Código SKU (Alfabético)</option>
                <option value="size_asc">Por Talla (Menor a Mayor)</option>
                <option value="price_asc">Precio: Menor a Mayor</option>
                <option value="price_desc">Precio: Mayor a Menor</option>
                <option value="stock_desc">Mayor Existencia en Stock</option>
              </Select>
            </div>
          </div>

          {/* Segmentos de Filtrado Rápido con 1 Clic */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line/60">
            {/* Filtro de Remates */}
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-medium text-ink-muted mr-1">Remates:</span>
              <button
                type="button"
                onClick={() => {
                  setClearanceFilter('all')
                  void runQuery({ clearanceFilter: 'all' })
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  clearanceFilter === 'all'
                    ? 'bg-slate-800 text-white'
                    : 'bg-surface text-ink-muted hover:text-ink border border-line'
                }`}
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => {
                  setClearanceFilter('clearance_only')
                  void runQuery({ clearanceFilter: 'clearance_only' })
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  clearanceFilter === 'clearance_only'
                    ? 'bg-rose-600 text-white'
                    : 'bg-surface text-rose-700 hover:bg-rose-50 border border-line'
                }`}
              >
                <Flame size={12} className={clearanceFilter === 'clearance_only' ? 'fill-white' : 'fill-rose-500'} />
                Solo Remates
              </button>
              <button
                type="button"
                onClick={() => {
                  setClearanceFilter('regular_only')
                  void runQuery({ clearanceFilter: 'regular_only' })
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  clearanceFilter === 'regular_only'
                    ? 'bg-slate-800 text-white'
                    : 'bg-surface text-ink-muted hover:text-ink border border-line'
                }`}
              >
                Línea Regular
              </button>
            </div>

            {/* Filtro de Stock */}
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-medium text-ink-muted mr-1">Existencia:</span>
              <button
                type="button"
                onClick={() => {
                  setStockFilter('all')
                  void runQuery({ stockFilter: 'all' })
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  stockFilter === 'all'
                    ? 'bg-slate-800 text-white'
                    : 'bg-surface text-ink-muted hover:text-ink border border-line'
                }`}
              >
                Todas
              </button>
              <button
                type="button"
                onClick={() => {
                  setStockFilter('in_stock')
                  void runQuery({ stockFilter: 'in_stock' })
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  stockFilter === 'in_stock'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-surface text-emerald-800 hover:bg-emerald-50 border border-line'
                }`}
              >
                Con Existencia &gt; 0
              </button>
              <button
                type="button"
                onClick={() => {
                  setStockFilter('out_of_stock')
                  void runQuery({ stockFilter: 'out_of_stock' })
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  stockFilter === 'out_of_stock'
                    ? 'bg-slate-800 text-white'
                    : 'bg-surface text-ink-muted hover:text-ink border border-line'
                }`}
              >
                Agotados (0)
              </button>
            </div>

            <Button size="sm" variant="primary" loading={loading} onClick={() => void runQuery()}>
              Consultar
            </Button>
          </div>
        </div>

        {/* Barra de Control de Cantidad de Etiquetas a Emitir */}
        <TableToolbar
          title="Resultados del cruce"
          count={results.length}
          countLabel="artículos"
          icon={<Package size={15} />}
          primaryAction={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={handleSelectAll}>
                Seleccionar Todos ({results.length})
              </Button>
              <Button size="sm" variant="ghost" onClick={handleDeselectAll}>
                Deseleccionar
              </Button>
            </div>
          }
          filters={
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-ink-muted">Copias por artículo:</span>
              <div className="inline-flex rounded-md border border-line p-0.5 bg-surface-muted">
                <button
                  type="button"
                  onClick={() => applyQtyRule('single')}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                    qtyRule === 'single' ? 'bg-white text-ink shadow-xs font-semibold' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  1 etiqueta fija
                </button>
                <button
                  type="button"
                  onClick={() => applyQtyRule('by_stock')}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                    qtyRule === 'by_stock' ? 'bg-white text-ink shadow-xs font-semibold' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Según existencia disponible
                </button>
                <button
                  type="button"
                  onClick={() => applyQtyRule('fixed', '2')}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                    qtyRule === 'fixed' && fixedQty === '2'
                      ? 'bg-white text-ink shadow-xs font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  2 etiquetas (Par/Caja)
                </button>
              </div>
            </div>
          }
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={CROSser_GROUP_OPTIONS}
        />

        {/* Tabla de Resultados del Cruce */}
        {loading ? (
          <div className="py-12 flex justify-center">
            <Spinner label="Ejecutando cruce dinámico..." />
          </div>
        ) : results.length === 0 ? (
          <div className="py-10 text-center text-ink-muted">
            <Package size={32} className="mx-auto text-ink-muted mb-2 opacity-50" />
            <p className="text-sm font-semibold text-ink">Sin coincidencias para los filtros seleccionados</p>
            <p className="text-xs">Prueba seleccionando "Todas las sucursales" o limpiando el texto de búsqueda.</p>
          </div>
        ) : (
          <div className="border border-line rounded-card overflow-hidden">
            <Table>
              <THead>
                <TR>
                  <TH className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los mostrados"
                      checked={selection.size === results.length && results.length > 0}
                      onChange={(e) => (e.target.checked ? handleSelectAll() : handleDeselectAll())}
                      className="h-4 w-4 rounded border-line-strong accent-brand-600 cursor-pointer"
                    />
                  </TH>
                  <TH className="w-10">Img</TH>
                  <TH className="data-cell-primary">Calzado / Artículo</TH>
                  <TH>SKU</TH>
                  <TH>Talla</TH>
                  <TH>Color</TH>
                  <TH align="right" className="data-cell-num">Precio</TH>
                  <TH align="right" className="data-cell-num">Stock</TH>
                  <TH align="right" className="w-24 data-cell-actions">
                    Etiquetas
                  </TH>
                </TR>
              </THead>
              <TBody>
                {groupedRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={9}
                        onToggle={() => toggleGroup(row.key)}
                      />
                    )
                  }
                  const r = row.row
                  const isChecked = selection.has(r.rowKey)
                  const item = selection.get(r.rowKey)
                  const copies = item ? item.copies : 1

                  return (
                    <TR
                      key={r.rowKey}
                      className={`cursor-pointer transition-colors ${
                        isChecked ? 'bg-brand-50/50' : 'hover:bg-surface-muted/40'
                      }`}
                      onClick={() => handleToggleRow(r)}
                    >
                      <TD onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleRow(r)}
                          className="h-4 w-4 rounded border-line-strong accent-brand-600 cursor-pointer"
                        />
                      </TD>
                      <TD>
                        <Thumb src={r.imageUrl} alt="" size={28} />
                      </TD>
                      <TD className="text-ink font-medium text-xs data-cell-primary">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate max-w-[220px]">{r.productName}</span>
                          {r.isClearance ? (
                            <span className="shrink-0 inline-flex items-center gap-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[9px] px-1">
                              <Flame size={10} className="fill-rose-500" />
                              REMATE
                            </span>
                          ) : null}
                        </div>
                      </TD>
                      <TD className="font-mono text-xs">{r.sku}</TD>
                      <TD className="font-semibold nums">{r.size || '—'}</TD>
                      <TD className="text-xs text-ink-muted">{r.color || '—'}</TD>
                      <TD align="right" className="font-mono text-xs font-semibold data-cell-num">
                        {r.isClearance ? (
                          <span className="text-rose-600">{money(r.effectivePrice)}</span>
                        ) : (
                          money(r.salePrice)
                        )}
                      </TD>
                      <TD align="right" className="data-cell-num">
                        <Badge tone={r.quantityAvailable <= 0 ? 'danger' : r.quantityAvailable <= 3 ? 'warning' : 'neutral'}>
                          {r.quantityAvailable} u.
                        </Badge>
                      </TD>
                      <TD align="right" className="data-cell-actions" onClick={(e) => e.stopPropagation()}>
                        {isChecked ? (
                          <div className="flex items-center justify-end gap-1">
                            <Input
                              type="number"
                              min={1}
                              max={999}
                              value={copies}
                              onChange={(e) => handleChangeCopies(r.rowKey, Number(e.target.value) || 1)}
                              className="w-16 h-7 text-right font-mono text-xs nums"
                            />
                            <span className="text-[10px] text-ink-muted font-mono">u.</span>
                          </div>
                        ) : (
                          <span className="text-ink-muted text-xs">—</span>
                        )}
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </div>
        )}
      </div>
    </Modal>
  )
}
