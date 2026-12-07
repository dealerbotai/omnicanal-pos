import React, { useEffect, useState } from 'react'
import { CheckCircle, Factory, Layers, Calendar } from 'lucide-react'
import type { ProductionDepartmentProgressRow } from '@shared/types/pos-api'
import {
  TableGroupRow,
  TableToolbar,
  useTableColumnManager,
  useTableGrouping,
  type TableGroupedRow,
  type TableGroupOption
} from '../ui'

interface Props {
  tenantId: string
}

const DEPARTMENT_PROGRESS_GROUP_OPTIONS: TableGroupOption<ProductionDepartmentProgressRow>[] = [
  { value: 'department', label: 'Departamento', key: (row) => row.department || 'Sin departamento' },
  { value: 'day', label: 'Día', key: (row) => row.dayOfWeek || 'Sin día' },
  { value: 'client', label: 'Cliente', key: (row) => row.clientName || 'Sin cliente' },
  { value: 'lote', label: 'Lote', key: (row) => row.loteNumber || 'Sin lote' }
]

export function DepartmentProgressSubTab({ tenantId }: Props) {
  const [rows, setRows] = useState<ProductionDepartmentProgressRow[]>([])
  const [_loading, setLoading] = useState(true)
  const [selectedDept, setSelectedDept] = useState<string>('all')

  const departments = ['Corte', 'Pespunte', 'Montado', 'Acabado', 'Adorno']

  async function loadData() {
    setLoading(true)
    try {
      const data = await window.posApi.production.departmentProgressList({
        tenantId,
        department: selectedDept !== 'all' ? selectedDept : undefined
      })
      setRows(data)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [tenantId, selectedDept])

  const totalPairs = rows.reduce((acc, r) => acc + r.pairsCount, 0)
  const uniqueLotes = new Set(rows.map((r) => r.loteNumber)).size

  const progressColMgr = useTableColumnManager({
    tableId: 'prod_dept_progress',
    tableName: 'Avance Diario por Departamento',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'dept', label: 'Departamento', category: 'base', defaultVisible: true },
      { id: 'day', label: 'Día', category: 'base', defaultVisible: true },
      { id: 'client', label: 'Cliente', category: 'base', defaultVisible: true },
      { id: 'lote', label: 'Lote', category: 'base', defaultVisible: true },
      { id: 'pairs', label: 'Pares', category: 'base', defaultVisible: true },
      { id: 'notes', label: 'Observaciones / Especificación', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_period', label: 'Semana / Período', category: 'relation', relationTable: 'Planeación Fiscal', description: 'Semana operativa del ciclo' },
      { id: 'rel_created', label: 'Fecha/Hora Registro', category: 'relation', relationTable: 'Auditoría', description: 'Momento exacto del registro' }
    ]
  })

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(rows, DEPARTMENT_PROGRESS_GROUP_OPTIONS, (row) => row.pairsCount || 0)
  const tableColSpan = Math.max(1, progressColMgr.visibleColumns.length)

  const departmentFilters = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => setSelectedDept('all')}
        className={`erp-btn ${selectedDept === 'all' ? 'erp-btn-primary' : ''}`}
      >
        Todas las Etapas ({rows.length})
      </button>
      {departments.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => setSelectedDept(d)}
          className={`erp-btn ${selectedDept === d ? 'erp-btn-primary' : ''}`}
        >
          {d}
        </button>
      ))}
    </div>
  )

  return (
    <div className="space-y-4">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Etapas Monitoreadas</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">5 Departamentos</span>
            <Factory size={20} className="text-brand-600" />
          </div>
          <span className="text-[10px] text-ink-muted">Corte a Acabado/Adorno</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Lotes en Avance</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">{uniqueLotes}</span>
            <Layers size={20} className="text-amber-600" />
          </div>
          <span className="text-[10px] text-amber-700 font-medium">Lotes de producción activos</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Pares Avanzados</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-emerald-700">{totalPairs.toLocaleString()}</span>
            <CheckCircle size={20} className="text-emerald-600" />
          </div>
          <span className="text-[10px] text-emerald-700 font-medium">Pares procesados</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Semana de Operación</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-indigo-700">Semana 43 - 2026</span>
            <Calendar size={20} className="text-indigo-600" />
          </div>
          <span className="text-[10px] text-indigo-700 font-medium">Ciclo de avance de planta</span>
        </div>
      </div>

      {/* TABLA DE AVANCES */}
      <div className="erp-groupbox">
        <TableToolbar
          title="Control Diario de Avances por Departamento"
          count={rows.length}
          countLabel="registros"
          icon={<Factory size={15} />}
          filters={departmentFilters}
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={DEPARTMENT_PROGRESS_GROUP_OPTIONS}
          gear={progressColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
        />

        <div className="erp-grid-wrap max-h-[450px]">
          <table className="erp-grid w-full text-xs">
            <thead>
              <tr>
                {progressColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                {progressColMgr.isColVisible('dept') && <th className="w-28 data-cell-primary">Departamento</th>}
                {progressColMgr.isColVisible('day') && <th className="w-20 text-center">Día</th>}
                {progressColMgr.isColVisible('client') && <th>Cliente</th>}
                {progressColMgr.isColVisible('lote') && <th className="w-24 font-mono">Lote</th>}
                {progressColMgr.isColVisible('pairs') && <th className="w-24 text-right font-mono data-cell-num">Pares</th>}
                {progressColMgr.isColVisible('notes') && <th>Observaciones / Especificación</th>}
                {progressColMgr.isColVisible('rel_period') && <th>+ Planeación: Período</th>}
                {progressColMgr.isColVisible('rel_created') && <th className="data-cell-date">+ Auditoría: Registro</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="text-center py-8 text-slate-400">
                    No hay avances registrados para esta etapa.
                  </td>
                </tr>
              ) : (
                groupedRows.map((row: TableGroupedRow<ProductionDepartmentProgressRow>) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={tableColSpan}
                        onToggle={() => toggleGroup(row.key)}
                        sumLabel="Total Pares"
                      />
                    )
                  }
                  const r = row.row
                  const idx = row.index
                  return (
                    <tr key={r.id}>
                      {progressColMgr.isColVisible('num') && <td className="erp-row-num text-center data-cell-num">{idx + 1}</td>}
                      {progressColMgr.isColVisible('dept') && (
                        <td className="font-bold text-slate-900 dark:text-slate-100 data-cell-primary">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-brand-500 shrink-0" />
                            <span>{r.department}</span>
                          </div>
                        </td>
                      )}
                      {progressColMgr.isColVisible('day') && <td className="text-center font-medium text-slate-600 dark:text-slate-300">{r.dayOfWeek || 'Viernes'}</td>}
                      {progressColMgr.isColVisible('client') && <td className="font-semibold text-slate-900 dark:text-slate-100">{r.clientName || 'JB DILLON'}</td>}
                      {progressColMgr.isColVisible('lote') && <td className="font-mono font-bold text-brand-700 dark:text-brand-400">{r.loteNumber || '—'}</td>}
                      {progressColMgr.isColVisible('pairs') && <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">{r.pairsCount} pares</td>}
                      {progressColMgr.isColVisible('notes') && <td className="text-slate-600 dark:text-slate-300">{r.notes || '—'}</td>}
                      {progressColMgr.isColVisible('rel_period') && <td className="text-xs font-mono text-slate-500">Sem {r.weekNumber || 43} - {r.year || 2026}</td>}
                      {progressColMgr.isColVisible('rel_created') && <td className="text-xs font-mono text-slate-500 data-cell-date">{r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}</td>}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {progressColMgr.renderModal()}
    </div>
  )
}
