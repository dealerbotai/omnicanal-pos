import React, { useEffect, useState } from 'react'
import {
  Users,
  DollarSign,
  Scissors,
  Calendar,
  TrendingUp
} from 'lucide-react'
import type { ProductionPieceworkRateRow, ProductionPieceworkLogRow } from '@shared/types/pos-api'
import {
  TableGroupRow,
  TableToolbar,
  useTableColumnManager,
  useTableGrouping,
  type TableGroupedRow,
  type TableGroupOption
} from '../../components/ui'

interface Props {
  tenantId: string
  canManage: boolean
}

const PIECEWORK_LOG_GROUP_OPTIONS: TableGroupOption<ProductionPieceworkLogRow>[] = [
  { value: 'employee', label: 'Operario', key: (row) => row.employeeName || 'Sin operario' },
  { value: 'lote', label: 'Lote', key: (row) => row.loteNumber || 'Sin lote' },
  { value: 'model', label: 'Modelo', key: (row) => row.modelName || 'Sin modelo' },
  { value: 'department', label: 'Departamento', key: (row) => row.department || 'Sin departamento' }
]

const PIECEWORK_RATE_GROUP_OPTIONS: TableGroupOption<ProductionPieceworkRateRow>[] = [
  { value: 'model', label: 'Modelo / Tipo de Bota', key: (row) => row.modelType || 'Sin modelo' },
  { value: 'fraction', label: 'Fracción', key: (row) => `F${row.fractionNumber}` },
  { value: 'department', label: 'Departamento', key: (row) => row.department || 'Sin departamento' }
]

export function PieceworkTab({ tenantId, canManage: _canManage }: Props) {
  const [rates, setRates] = useState<ProductionPieceworkRateRow[]>([])
  const [logs, setLogs] = useState<ProductionPieceworkLogRow[]>([])
  const [_loading, setLoading] = useState(true)
  const [selectedWeek, setSelectedWeek] = useState<number>(0)
  const [selectedEmployee, setSelectedEmployee] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'liquidaciones' | 'tabulador'>('liquidaciones')

  async function loadData() {
    setLoading(true)
    try {
      const [rRates, rLogs] = await Promise.all([
        window.posApi.production.pieceworkRatesList({ tenantId }),
        window.posApi.production.pieceworkLogsList({
          tenantId,
          weekNumber: selectedWeek > 0 ? selectedWeek : undefined,
          employeeName: selectedEmployee !== 'all' ? selectedEmployee : undefined
        })
      ])
      setRates(rRates)
      setLogs(rLogs)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [tenantId, selectedWeek, selectedEmployee])

  // Agrupar logs por operario
  const employeeSummary = React.useMemo(() => {
    const map = new Map<string, { employeeName: string; cedula: string; totalPairs: number; totalAmount: number; count: number }>()
    for (const l of logs) {
      const curr = map.get(l.employeeName) || {
        employeeName: l.employeeName,
        cedula: l.cedula || 'Cédula 1',
        totalPairs: 0,
        totalAmount: 0,
        count: 0
      }
      curr.totalPairs += l.pairsCount
      curr.totalAmount += l.totalAmount
      curr.count += 1
      map.set(l.employeeName, curr)
    }
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount)
  }, [logs])

  const totalSemanaPares = logs.reduce((acc, l) => acc + l.pairsCount, 0)
  const totalSemanaDinero = logs.reduce((acc, l) => acc + l.totalAmount, 0)
  const totalOperarios = employeeSummary.length

  const destajosColMgr = useTableColumnManager({
    tableId: 'hr_piecework_logs',
    tableName: 'Partidas de Destajo Semanal',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'emp', label: 'Operario', category: 'base', defaultVisible: true },
      { id: 'lote', label: 'Lote', category: 'base', defaultVisible: true },
      { id: 'model', label: 'Modelo', category: 'base', defaultVisible: true },
      { id: 'fraction', label: 'Fracción Realizada', category: 'base', defaultVisible: true },
      { id: 'pairs', label: 'Pares', category: 'base', defaultVisible: true },
      { id: 'rate', label: 'Tarifa', category: 'base', defaultVisible: true },
      { id: 'total', label: 'Total', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_cedula', label: 'Cédula / Célula', category: 'relation', relationTable: 'Nómina', description: 'Cédula de asignación del operario' },
      { id: 'rel_dept', label: 'Departamento', category: 'relation', relationTable: 'Catálogo Áreas', description: 'Área operativa de la fracción' },
      { id: 'rel_date', label: 'Fecha Registro', category: 'relation', relationTable: 'Cédula Destajo', description: 'Fecha en que se capturó la fracción' }
    ]
  })

  const ratesColMgr = useTableColumnManager({
    tableId: 'hr_piecework_rates',
    tableName: 'Tabulador Maestro de Precios por Fracción',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'model', label: 'Modelo / Tipo de Bota', category: 'base', defaultVisible: true },
      { id: 'frac_num', label: 'Fracción', category: 'base', defaultVisible: true },
      { id: 'frac_name', label: 'Operación / Fracción', category: 'base', defaultVisible: true },
      { id: 'rate', label: 'Tarifa por Par', category: 'base', defaultVisible: true },
      { id: 'notes', label: 'Especificación / Nota LFT', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_dept', label: 'Departamento Asignado', category: 'relation', relationTable: 'Catálogo Departamentos', description: 'Área fabril' },
      { id: 'rel_created', label: 'Fecha/Hora Alta', category: 'relation', relationTable: 'Auditoría', description: 'Fecha de aprobación en sistema' }
    ]
  })

  const {
    groupBy: destajosGroupBy,
    changeGroupBy: changeDestajosGroupBy,
    groupedRows: destajosRows,
    toggleGroup: toggleDestajosGroup
  } = useTableGrouping(logs, PIECEWORK_LOG_GROUP_OPTIONS, (row) => row.totalAmount || 0)
  const destajosColSpan = Math.max(1, destajosColMgr.visibleColumns.length)

  const {
    groupBy: ratesGroupBy,
    changeGroupBy: changeRatesGroupBy,
    groupedRows: ratesRows,
    toggleGroup: toggleRatesGroup
  } = useTableGrouping(rates, PIECEWORK_RATE_GROUP_OPTIONS)
  const ratesColSpan = Math.max(1, ratesColMgr.visibleColumns.length)

  const weekSelector = (
    <div className="flex items-center gap-1.5">
      <Calendar size={15} className="text-brand-600" />
      <span className="text-xs font-semibold text-ink">Semana:</span>
      <select
        value={selectedWeek}
        onChange={(e) => setSelectedWeek(Number(e.target.value))}
        className="h-8 text-xs font-mono font-bold rounded border border-line bg-surface-muted px-2 cursor-pointer"
      >
        <option value={0}>Todas las Semanas (42, 43 y 44)</option>
        <option value={44}>Semana 44 - 2026</option>
        <option value={43}>Semana 43 - 2026</option>
        <option value={42}>Semana 42 - 2026</option>
      </select>
    </div>
  )

  const viewToggle = (
    <div className="flex items-center gap-1 bg-surface-muted p-0.5 rounded border border-line text-xs">
      <button
        type="button"
        onClick={() => setViewMode('liquidaciones')}
        className={`px-3 py-1 rounded font-medium ${viewMode === 'liquidaciones' ? 'bg-white shadow-xs text-brand-700' : 'text-ink-muted'}`}
      >
        Liquidación Semanal ({logs.length})
      </button>
      <button
        type="button"
        onClick={() => setViewMode('tabulador')}
        className={`px-3 py-1 rounded font-medium ${viewMode === 'tabulador' ? 'bg-white shadow-xs text-brand-700' : 'text-ink-muted'}`}
      >
        Tabulador de Fracciones ({rates.length})
      </button>
    </div>
  )

  const tableFilters = (
    <div className="flex flex-wrap items-center gap-3">
      {weekSelector}
      {viewToggle}
    </div>
  )

  return (
    <div className="space-y-4">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Operarios Destajistas</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">{totalOperarios} activos</span>
            <Users size={20} className="text-brand-600" />
          </div>
          <span className="text-[10px] text-ink-muted">Pespunte y Acabado</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Pares Procesados {selectedWeek > 0 ? `(Semana ${selectedWeek})` : '(Todas las Semanas)'}</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-emerald-700">{totalSemanaPares.toLocaleString()}</span>
            <Scissors size={20} className="text-emerald-600" />
          </div>
          <span className="text-[10px] text-emerald-700 font-medium">Fracciones completadas</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Total Liquidación Destajos</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-indigo-700">
              ${totalSemanaDinero.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <DollarSign size={20} className="text-indigo-600" />
          </div>
          <span className="text-[10px] text-indigo-700 font-medium">Nómina semanal LFT</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Promedio por Operario</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">
              ${(totalOperarios > 0 ? totalSemanaDinero / totalOperarios : 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <TrendingUp size={20} className="text-amber-600" />
          </div>
          <span className="text-[10px] text-amber-700 font-medium">{selectedWeek > 0 ? `Semana ${selectedWeek}` : 'Semanas 42, 43 y 44'}</span>
        </div>
      </div>

      {/* VISTA 1: LIQUIDACIONES SEMANALES */}
      {viewMode === 'liquidaciones' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* COLUMNA IZQUIERDA: RESUMEN POR COLABORADOR */}
          <div className="lg:col-span-1 bg-surface rounded-lg border border-line p-3 shadow-sm space-y-2">
            <div className="flex items-center justify-between border-b border-line pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-ink">Destajistas {selectedWeek > 0 ? `(Semana ${selectedWeek})` : '(Todas las Semanas)'}</span>
              <span className="text-[11px] font-mono font-bold text-indigo-700">${totalSemanaDinero.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
            </div>

            <div className="space-y-1.5 max-h-[500px] overflow-y-auto pr-1">
              {employeeSummary.map((emp) => (
                <div
                  key={emp.employeeName}
                  onClick={() => setSelectedEmployee(selectedEmployee === emp.employeeName ? 'all' : emp.employeeName)}
                  className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    selectedEmployee === emp.employeeName
                      ? 'bg-brand-50 border-brand-300 ring-1 ring-brand-400'
                      : 'bg-surface hover:bg-surface-muted border-line'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink">{emp.employeeName}</span>
                    <span className="font-mono font-bold text-emerald-700">
                      ${emp.totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-[11px] text-ink-muted">
                    <span>{emp.cedula} · Pespunte</span>
                    <span className="font-mono">{emp.totalPairs} pares ({emp.count} partidas)</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* COLUMNA DERECHA: DESGLOSE POR FRACCIÓN Y LOTE */}
          <div className="lg:col-span-2 erp-groupbox">
            <TableToolbar
              title={`Partidas de Destajo Semanal ${selectedEmployee !== 'all' ? `· ${selectedEmployee}` : '· Todos los Operarios'}`}
              count={logs.length}
              countLabel="partidas"
              icon={<Scissors size={15} />}
              filters={tableFilters}
              groupBy={destajosGroupBy}
              onGroupByChange={changeDestajosGroupBy}
              groupOptions={PIECEWORK_LOG_GROUP_OPTIONS}
              gear={destajosColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
            />

            <div className="erp-grid-wrap max-h-[500px]">
              <table className="erp-grid w-full text-xs">
                <thead>
                  <tr>
                    {destajosColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                    {destajosColMgr.isColVisible('emp') && <th className="data-cell-primary">Operario</th>}
                    {destajosColMgr.isColVisible('lote') && <th className="w-20 font-mono">Lote</th>}
                    {destajosColMgr.isColVisible('model') && <th>Modelo</th>}
                    {destajosColMgr.isColVisible('fraction') && <th>Fracción Realizada</th>}
                    {destajosColMgr.isColVisible('pairs') && <th className="w-16 text-right font-mono data-cell-num">Pares</th>}
                    {destajosColMgr.isColVisible('rate') && <th className="w-16 text-right font-mono data-cell-num">Tarifa</th>}
                    {destajosColMgr.isColVisible('total') && <th className="w-20 text-right font-mono data-cell-num">Total</th>}
                    {destajosColMgr.isColVisible('rel_cedula') && <th>+ Nómina: Cédula</th>}
                    {destajosColMgr.isColVisible('rel_dept') && <th>+ Áreas: Depto</th>}
                    {destajosColMgr.isColVisible('rel_date') && <th className="data-cell-date">+ Cédula: Fecha</th>}
                  </tr>
                </thead>
                <tbody>
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={destajosColSpan} className="text-center py-8 text-ink-muted">
                        No hay registros de destajo para los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    destajosRows.map((row: TableGroupedRow<ProductionPieceworkLogRow>) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={destajosColSpan}
                            onToggle={() => toggleDestajosGroup(row.key)}
                            sumLabel="Total $"
                          />
                        )
                      }
                      const l = row.row
                      const idx = row.index
                      return (
                        <tr key={l.id}>
                          {destajosColMgr.isColVisible('num') && <td className="erp-row-num text-center data-cell-num">{idx + 1}</td>}
                          {destajosColMgr.isColVisible('emp') && <td className="font-semibold text-ink data-cell-primary">{l.employeeName}</td>}
                          {destajosColMgr.isColVisible('lote') && <td className="font-mono font-bold text-brand-700">{l.loteNumber || '—'}</td>}
                          {destajosColMgr.isColVisible('model') && <td>{l.modelName || 'Bota Vaquera'}</td>}
                          {destajosColMgr.isColVisible('fraction') && (
                            <td className="text-ink">
                              <span className="font-mono font-bold text-indigo-700 mr-1.5">F{l.fractionNumber}</span>
                              {l.fractionName}
                            </td>
                          )}
                          {destajosColMgr.isColVisible('pairs') && <td className="text-right font-mono font-bold data-cell-num">{l.pairsCount}</td>}
                          {destajosColMgr.isColVisible('rate') && <td className="text-right font-mono text-ink-muted data-cell-num">${l.ratePerPair.toFixed(2)}</td>}
                          {destajosColMgr.isColVisible('total') && (
                            <td className="text-right font-mono font-bold text-emerald-700 data-cell-num">
                              ${l.totalAmount.toFixed(2)}
                            </td>
                          )}
                          {destajosColMgr.isColVisible('rel_cedula') && <td className="text-xs text-ink-muted">{l.cedula || '—'}</td>}
                          {destajosColMgr.isColVisible('rel_dept') && <td className="text-xs text-ink-muted">{l.department}</td>}
                          {destajosColMgr.isColVisible('rel_date') && <td className="text-xs font-mono text-ink-muted data-cell-date">{l.dateLogged || '—'}</td>}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VISTA 2: TABULADOR MAESTRO DE PRECIOS POR FRACCIÓN */}
      {viewMode === 'tabulador' && (
        <div className="erp-groupbox">
          <TableToolbar
            title="Tabulador Maestro de Precios por Fracción LFT (Área de Pespunte)"
            count={rates.length}
            countLabel="tarifas"
            icon={<DollarSign size={15} />}
            filters={tableFilters}
            groupBy={ratesGroupBy}
            onGroupByChange={changeRatesGroupBy}
            groupOptions={PIECEWORK_RATE_GROUP_OPTIONS}
            gear={ratesColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
          />

          <div className="erp-grid-wrap max-h-[500px]">
            <table className="erp-grid w-full text-xs">
              <thead>
                <tr>
                  {ratesColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                  {ratesColMgr.isColVisible('model') && <th className="data-cell-primary">Modelo / Tipo de Bota</th>}
                  {ratesColMgr.isColVisible('frac_num') && <th className="w-16 text-center">Fracción</th>}
                  {ratesColMgr.isColVisible('frac_name') && <th>Operación / Fracción</th>}
                  {ratesColMgr.isColVisible('rate') && <th className="w-28 text-right font-mono data-cell-num">Tarifa por Par</th>}
                  {ratesColMgr.isColVisible('notes') && <th>Especificación / Nota LFT</th>}
                  {ratesColMgr.isColVisible('rel_dept') && <th>+ Áreas: Depto</th>}
                  {ratesColMgr.isColVisible('rel_created') && <th className="data-cell-date">+ Auditoría: Registro</th>}
                </tr>
              </thead>
              <tbody>
                {ratesRows.map((row: TableGroupedRow<ProductionPieceworkRateRow>) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={ratesColSpan}
                        onToggle={() => toggleRatesGroup(row.key)}
                      />
                    )
                  }
                  const r = row.row
                  const idx = row.index
                  return (
                    <tr key={r.id}>
                      {ratesColMgr.isColVisible('num') && <td className="erp-row-num text-center data-cell-num">{idx + 1}</td>}
                      {ratesColMgr.isColVisible('model') && <td className="font-bold text-ink data-cell-primary">{r.modelType}</td>}
                      {ratesColMgr.isColVisible('frac_num') && <td className="text-center font-mono font-bold text-indigo-700">F{r.fractionNumber}</td>}
                      {ratesColMgr.isColVisible('frac_name') && <td className="font-medium text-ink">{r.fractionName}</td>}
                      {ratesColMgr.isColVisible('rate') && (
                        <td className="text-right font-mono font-bold text-emerald-700 text-sm data-cell-num">
                          ${r.pricePerPair.toFixed(2)}
                        </td>
                      )}
                      {ratesColMgr.isColVisible('notes') && <td className="text-ink-muted">{r.notes || 'Tarifa estándar autorizada'}</td>}
                      {ratesColMgr.isColVisible('rel_dept') && <td className="text-xs text-ink-muted">{r.department}</td>}
                      {ratesColMgr.isColVisible('rel_created') && <td className="text-xs font-mono text-ink-muted data-cell-date">{r.createdAt ? new Date(r.createdAt).toLocaleDateString() : '—'}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {destajosColMgr.renderModal()}
      {ratesColMgr.renderModal()}
    </div>
  )
}
