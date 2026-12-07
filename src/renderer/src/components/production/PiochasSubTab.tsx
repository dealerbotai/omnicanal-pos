import React, { useEffect, useState } from 'react'
import { AlertTriangle, Plus, ShieldAlert, CheckCircle, Tag } from 'lucide-react'
import type { ProductionPiochaRow, SaveProductionPiochaInput } from '@shared/types/pos-api'
import {
  Modal,
  Field,
  Input,
  Select,
  Button,
  Alert,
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

const PIOCHAS_GROUP_OPTIONS: TableGroupOption<ProductionPiochaRow>[] = [
  { value: 'status', label: 'Estatus', key: (row) => row.status || 'Sin estatus' },
  { value: 'area', label: 'Área / Departamento', key: (row) => row.department || 'Sin área' },
  { value: 'defect', label: 'Defecto / Motivo', key: (row) => row.defectReason || 'Sin defecto' },
  { value: 'order', label: 'Orden / PO', key: (row) => row.orderNumber || 'Sin orden' }
]

export function PiochasSubTab({ tenantId, canManage }: Props) {
  const [rows, setRows] = useState<ProductionPiochaRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pendiente' | 'revisado' | 'descontado'>('all')

  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<SaveProductionPiochaInput>({
    tenantId,
    folio: '',
    dateReported: new Date().toISOString().split('T')[0],
    orderNumber: '',
    styleNumber: '',
    styleDescription: '',
    department: 'Pespunte',
    model: '',
    size: '8.0',
    width: 'B',
    pairsCount: 1,
    loteNumber: '',
    defectReason: '',
    chargeAmount: 450,
    responsiblePerson: '',
    status: 'pendiente'
  })

  async function loadData() {
    setLoading(true)
    setError('')
    try {
      const data = await window.posApi.production.piochasList({
        tenantId,
        q: q.trim() || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined
      })
      setRows(data)
    } catch (e: any) {
      setError(e.message || 'Error al cargar piochas e incidencias.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [tenantId, statusFilter])

  function startCreate() {
    setForm({
      tenantId,
      folio: '',
      dateReported: new Date().toISOString().split('T')[0],
      orderNumber: '',
      styleNumber: '',
      styleDescription: '',
      department: 'Pespunte',
      model: '',
      size: '8.0',
      width: 'B',
      pairsCount: 1,
      loteNumber: '',
      defectReason: '',
      chargeAmount: 450,
      responsiblePerson: '',
      status: 'pendiente'
    })
    setModalOpen(true)
  }

  async function handleSave() {
    if (!form.defectReason?.trim()) {
      setError('Ingresa el motivo del defecto de la piocha.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await window.posApi.production.piochaSave({
        ...form,
        tenantId
      })
      setModalOpen(false)
      setNotice('Piocha registrada en el sistema de control de calidad.')
      await loadData()
    } catch (e: any) {
      setError(e.message || 'Error al registrar la piocha.')
    } finally {
      setSaving(false)
    }
  }

  const totalPairsAfectados = rows.reduce((acc, r) => acc + r.pairsCount, 0)
  const totalCargos = rows.reduce((acc, r) => acc + r.chargeAmount, 0)
  const pendientesCount = rows.filter((r) => r.status === 'pendiente').length

  const piochasColMgr = useTableColumnManager({
    tableId: 'prod_piochas',
    tableName: 'Piochas e Incidencias de Calidad',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'folio', label: 'Folio', category: 'base', defaultVisible: true },
      { id: 'order', label: 'Orden / PO', category: 'base', defaultVisible: true },
      { id: 'style', label: 'Estilo', category: 'base', defaultVisible: true },
      { id: 'desc', label: 'Descripción / Modelo', category: 'base', defaultVisible: true },
      { id: 'size', label: 'Talla', category: 'base', defaultVisible: true },
      { id: 'pairs', label: 'Pares', category: 'base', defaultVisible: true },
      { id: 'lote', label: 'Lote', category: 'base', defaultVisible: true },
      { id: 'dept', label: 'Área / Departamento', category: 'base', defaultVisible: true },
      { id: 'defect', label: 'Defecto / Motivo Calidad', category: 'base', defaultVisible: true },
      { id: 'charge', label: 'Cargo ($)', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estatus', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_resp', label: 'Operario Asignado', category: 'relation', relationTable: 'Recursos Humanos', description: 'Personal responsable asignado a la incidencia' },
      { id: 'rel_date', label: 'Fecha Reporte', category: 'relation', relationTable: 'Control Calidad', description: 'Fecha original en que se levantó la piocha' },
      { id: 'rel_created', label: 'Fecha/Hora Sistema', category: 'relation', relationTable: 'Auditoría', description: 'Momento de inserción en base de datos' }
    ]
  })

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(rows, PIOCHAS_GROUP_OPTIONS, (row) => row.chargeAmount || 0)
  const tableColSpan = Math.max(1, piochasColMgr.visibleColumns.length)

  return (
    <div className="space-y-4">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Piochas Registradas</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">{rows.length}</span>
            <ShieldAlert size={20} className="text-rose-600" />
          </div>
          <span className="text-[10px] text-ink-muted">Incidencias de manufactura</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Pares Afectados</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-rose-700">{totalPairsAfectados} pares</span>
            <AlertTriangle size={20} className="text-rose-600" />
          </div>
          <span className="text-[10px] text-rose-700 font-medium">Bota vaquera en retrabajo</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Costo Estimado / Cargo</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">
              ${totalCargos.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <Tag size={20} className="text-amber-600" />
          </div>
          <span className="text-[10px] text-amber-700 font-medium">Valuación monetaria</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Estatus Pendientes</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-amber-700">{pendientesCount}</span>
            <CheckCircle size={20} className="text-amber-600" />
          </div>
          <span className="text-[10px] text-amber-700 font-medium">En proceso de revisión</span>
        </div>
      </div>

      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {/* TABLA DE PIOCHAS */}
      <div
        className="erp-groupbox"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) void loadData()
        }}
      >
        <TableToolbar
          title="Control de Piochas e Incidencias de Calidad"
          count={rows.length}
          countLabel="incidencias"
          icon={<ShieldAlert size={15} />}
          primaryAction={
            canManage ? (
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Registrar Piocha / Defecto</span>
              </button>
            ) : undefined
          }
          search={{
            value: q,
            onChange: setQ,
            placeholder: 'Buscar folio, estilo, orden, defecto...',
            width: 'w-60'
          }}
          filters={
            <>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pendiente' | 'revisado' | 'descontado')}
                className="h-9 w-[190px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
              >
                <option value="all">Todas las Incidencias</option>
                <option value="pendiente">Pendientes</option>
                <option value="revisado">Revisadas</option>
              </select>
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
              >
                {loading ? 'Buscando...' : 'Buscar'}
              </button>
            </>
          }
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={PIOCHAS_GROUP_OPTIONS}
          gear={piochasColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
        />

        <div className="erp-grid-wrap max-h-[450px]">
          <table className="erp-grid w-full text-xs">
            <thead>
              <tr>
                {piochasColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                {piochasColMgr.isColVisible('folio') && <th className="w-24 font-mono data-cell-primary">Folio</th>}
                {piochasColMgr.isColVisible('order') && <th className="w-24 font-mono">Orden / PO</th>}
                {piochasColMgr.isColVisible('style') && <th className="w-24 font-mono">Estilo</th>}
                {piochasColMgr.isColVisible('desc') && <th>Descripción / Modelo</th>}
                {piochasColMgr.isColVisible('size') && <th className="w-16 text-center data-cell-num">Talla</th>}
                {piochasColMgr.isColVisible('pairs') && <th className="w-16 text-right font-mono data-cell-num">Pares</th>}
                {piochasColMgr.isColVisible('lote') && <th className="w-20 font-mono">Lote</th>}
                {piochasColMgr.isColVisible('dept') && <th>Área / Departamento</th>}
                {piochasColMgr.isColVisible('defect') && <th>Defecto / Motivo de Calidad</th>}
                {piochasColMgr.isColVisible('charge') && <th className="w-24 text-right data-cell-num">Cargo ($)</th>}
                {piochasColMgr.isColVisible('status') && <th className="w-24 text-center">Estatus</th>}
                {piochasColMgr.isColVisible('rel_resp') && <th>+ RH: Responsable</th>}
                {piochasColMgr.isColVisible('rel_date') && <th className="data-cell-date">+ Calidad: Fecha Reporte</th>}
                {piochasColMgr.isColVisible('rel_created') && <th className="data-cell-date">+ Auditoría: Registro</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="text-center py-8 text-slate-400">
                    No se encontraron piochas registradas.
                  </td>
                </tr>
              ) : (
                groupedRows.map((row: TableGroupedRow<ProductionPiochaRow>) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={tableColSpan}
                        onToggle={() => toggleGroup(row.key)}
                        sumLabel="Total Cargo"
                      />
                    )
                  }
                  const r = row.row
                  const idx = row.index
                  return (
                    <tr key={r.id}>
                      {piochasColMgr.isColVisible('num') && <td className="erp-row-num text-center data-cell-num">{idx + 1}</td>}
                      {piochasColMgr.isColVisible('folio') && <td className="font-mono font-bold text-rose-700 dark:text-rose-400 data-cell-primary">{r.folio}</td>}
                      {piochasColMgr.isColVisible('order') && <td className="font-mono text-slate-900 dark:text-slate-100 font-semibold">{r.orderNumber || '—'}</td>}
                      {piochasColMgr.isColVisible('style') && <td className="font-mono font-bold">{r.styleNumber || '—'}</td>}
                      {piochasColMgr.isColVisible('desc') && <td>{r.styleDescription || r.model || 'Bota Vaquera'}</td>}
                      {piochasColMgr.isColVisible('size') && <td className="text-center font-mono font-semibold data-cell-num">{r.size || '8.0'} {r.width}</td>}
                      {piochasColMgr.isColVisible('pairs') && <td className="text-right font-mono font-bold text-rose-700 dark:text-rose-400 data-cell-num">{r.pairsCount} pz</td>}
                      {piochasColMgr.isColVisible('lote') && <td className="font-mono text-slate-500">{r.loteNumber || '—'}</td>}
                      {piochasColMgr.isColVisible('dept') && <td className="font-medium text-slate-900 dark:text-slate-100">{r.department}</td>}
                      {piochasColMgr.isColVisible('defect') && <td className="text-slate-600 dark:text-slate-300">{r.defectReason}</td>}
                      {piochasColMgr.isColVisible('charge') && (
                        <td className="text-right font-mono font-bold text-amber-700 dark:text-amber-400 data-cell-num">
                          ${r.chargeAmount.toFixed(2)}
                        </td>
                      )}
                      {piochasColMgr.isColVisible('status') && (
                        <td className="text-center">
                          <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 border border-amber-200/70 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300">
                            {r.status}
                          </span>
                        </td>
                      )}
                      {piochasColMgr.isColVisible('rel_resp') && <td className="text-slate-500">{r.responsiblePerson || '—'}</td>}
                      {piochasColMgr.isColVisible('rel_date') && <td className="font-mono text-slate-500 data-cell-date">{r.dateReported || '—'}</td>}
                      {piochasColMgr.isColVisible('rel_created') && <td className="font-mono text-xs text-slate-500 data-cell-date">{r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}</td>}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL NUEVA PIOCHA */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Registrar Piocha de Producción">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Orden / Order Number">
              <Input
                value={form.orderNumber || ''}
                onChange={(e) => setForm((p) => ({ ...p, orderNumber: e.target.value }))}
                placeholder="Ej. D2904-1"
              />
            </Field>
            <Field label="Estilo / Style Number">
              <Input
                value={form.styleNumber || ''}
                onChange={(e) => setForm((p) => ({ ...p, styleNumber: e.target.value }))}
                placeholder="Ej. JBRB5100"
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Departamento Responsable *">
              <Select
                value={form.department}
                onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
              >
                <option value="Pespunte">Pespunte</option>
                <option value="Montado">Montado</option>
                <option value="Corte">Corte</option>
                <option value="Acabado">Acabado</option>
                <option value="Adorno">Adorno</option>
              </Select>
            </Field>
            <Field label="Talla">
              <Input
                value={form.size || '8.0'}
                onChange={(e) => setForm((p) => ({ ...p, size: e.target.value }))}
              />
            </Field>
            <Field label="Cantidad Pares">
              <Input
                type="number"
                value={form.pairsCount}
                onChange={(e) => setForm((p) => ({ ...p, pairsCount: Number(e.target.value) || 1 }))}
              />
            </Field>
          </div>

          <Field label="Motivo del Defecto / Reclamación *">
            <Input
              value={form.defectReason || ''}
              onChange={(e) => setForm((p) => ({ ...p, defectReason: e.target.value }))}
              placeholder="Ej. Pespunte de tubo torcido, daño en piel de pala..."
            />
          </Field>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Lote de Producción">
              <Input
                value={form.loteNumber || ''}
                onChange={(e) => setForm((p) => ({ ...p, loteNumber: e.target.value }))}
                placeholder="Ej. LOT-1220"
              />
            </Field>
            <Field label="Monto de Cargo / Costo ($)">
              <Input
                type="number"
                value={form.chargeAmount}
                onChange={(e) => setForm((p) => ({ ...p, chargeAmount: Number(e.target.value) || 0 }))}
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
              Guardar Piocha
            </Button>
          </div>
        </div>
      </Modal>

      {piochasColMgr.renderModal()}
    </div>
  )
}
