import React, { useEffect, useState } from 'react'
import {
  FileText,
  Plus,
  DollarSign,
  Wallet,
  BadgeCheck
} from 'lucide-react'
import type { ProductionSupplierInvoiceRow, SaveProductionSupplierInvoiceInput } from '@shared/types/pos-api'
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

function statusLabel(_status: string, balanceDue: number) {
  if (Math.abs(balanceDue) < 0.005) return { text: 'Liquidado', cls: 'bg-emerald-50 border-emerald-200/70 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300' }
  if (balanceDue < -0.005) return { text: 'Sobrepagado (crédito)', cls: 'bg-sky-50 border-sky-200/70 text-sky-700 dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-300' }
  return { text: 'Pendiente', cls: 'bg-amber-50 border-amber-200/70 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300' }
}

const SUPPLIER_INVOICE_GROUP_OPTIONS: TableGroupOption<ProductionSupplierInvoiceRow>[] = [
  { value: 'type', label: 'Tipo', key: (row) => row.method || 'Sin tipo' },
  { value: 'supplier', label: 'Proveedor', key: (row) => row.supplierName || 'Sin proveedor' },
  { value: 'status', label: 'Estatus', key: (row) => statusLabel(row.status, Number(row.balanceDue || 0)).text }
]

export function SupplierInvoicesSubTab({ tenantId, canManage }: Props) {
  const [rows, setRows] = useState<ProductionSupplierInvoiceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [q, setQ] = useState('')
  const [methodFilter, setMethodFilter] = useState<'all' | 'FACTURA' | 'REMISION'>('all')

  const [totalStats, setTotalStats] = useState({
    total: 0,
    totalAmount: 0,
    totalInvoiced: 0,
    totalRemision: 0,
    totalPaid: 0,
    totalBalance: 0
  })

  const invoicesColMgr = useTableColumnManager({
    tableId: 'prod_supplier_invoices',
    tableName: 'Remisiones y Facturas de Proveedores',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'type', label: 'Tipo', category: 'base', defaultVisible: true },
      { id: 'date', label: 'Fecha', category: 'base', defaultVisible: true },
      { id: 'supplier', label: 'Proveedor', category: 'base', defaultVisible: true },
      { id: 'legalName', label: 'Razón Social', category: 'base', defaultVisible: false },
      { id: 'folio', label: 'Folio', category: 'base', defaultVisible: true },
      { id: 'oc', label: 'O.C.', category: 'base', defaultVisible: false },
      { id: 'material', label: 'Material / Insumo', category: 'base', defaultVisible: true },
      { id: 'qty', label: 'Cantidad', category: 'base', defaultVisible: false },
      { id: 'unit', label: 'U.M.', category: 'base', defaultVisible: false },
      { id: 'unitPrice', label: 'Precio Unitario', category: 'base', defaultVisible: false },
      { id: 'subtotal', label: 'Subtotal', category: 'base', defaultVisible: false },
      { id: 'total', label: 'Cargos', category: 'base', defaultVisible: true },
      { id: 'paid', label: 'Abonado', category: 'base', defaultVisible: true },
      { id: 'balance', label: 'Saldo', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estatus', category: 'base', defaultVisible: true },
      { id: 'actions', label: 'Acciones', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_phone', label: 'Teléfono Contacto', category: 'relation', relationTable: 'Proveedores', description: 'Teléfono del proveedor registrado' },
      { id: 'rel_notes', label: 'Observaciones / Notas', category: 'relation', relationTable: 'Almacén Insumos', description: 'Notas de la remisión' }
    ]
  })

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(rows, SUPPLIER_INVOICE_GROUP_OPTIONS, (row) => Number(row.totalAmount || 0))
  const tableColSpan = Math.max(1, invoicesColMgr.visibleColumns.length)

  // Lista de proveedores para el selector
  const [suppliersList, setSuppliersList] = useState<string[]>([])
  const [isManualSupplier, setIsManualSupplier] = useState(false)

  // Modal de registro
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<SaveProductionSupplierInvoiceInput>({
    tenantId,
    method: 'REMISION',
    invoiceDate: new Date().toISOString().split('T')[0],
    supplierName: '',
    legalName: '',
    folio: '',
    description: '',
    quantity: 1,
    unit: 'PZA',
    unitCost: 0,
    subtotal: 0,
    taxPercent: 0,
    taxAmount: 0,
    totalAmount: 0,
    observations: ''
  })

  const [payOpen, setPayOpen] = useState(false)
  const [payTarget, setPayTarget] = useState<ProductionSupplierInvoiceRow | null>(null)
  const [payAmount, setPayAmount] = useState(0)
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0])
  const [payMethod, setPayMethod] = useState('')
  const [payRef, setPayRef] = useState('')
  const [payNotes, setPayNotes] = useState('')
  const [paySaving, setPaySaving] = useState(false)

  async function loadData() {
    setLoading(true)
    setError('')
    try {
      const res = await window.posApi.production.supplierInvoicesList({
        tenantId,
        q: q.trim() || undefined,
        method: methodFilter !== 'all' ? methodFilter : undefined,
        limit: 300
      })
      setRows(res.rows)
      setTotalStats({
        total: res.total,
        totalAmount: res.totalAmount,
        totalInvoiced: res.totalInvoiced,
        totalRemision: res.totalRemision,
        totalPaid: Number(res.totalPaid) || 0,
        totalBalance: Number(res.totalBalance) || 0
      })

      // Extraer proveedores únicos existentes
      const uniqueNames = new Set<string>()
      res.rows.forEach((r) => {
        if (r.supplierName && r.supplierName.trim()) {
          uniqueNames.add(r.supplierName.trim())
        }
      })
      try {
        const cat = await window.posApi?.suppliers?.list?.({ tenantId, limit: 300 })
        if (Array.isArray(cat)) {
          cat.forEach((c: any) => {
            if (c.name && c.name.trim()) uniqueNames.add(c.name.trim())
          })
        }
      } catch {}
      setSuppliersList(Array.from(uniqueNames).sort((a, b) => a.localeCompare(b)))
    } catch (e: any) {
      setError(e.message || 'Error al cargar facturas y remisiones de proveedores.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [tenantId, methodFilter])

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault()
    void loadData()
  }

  function startCreate() {
    setIsManualSupplier(false)
    setForm({
      tenantId,
      method: 'REMISION',
      invoiceDate: new Date().toISOString().split('T')[0],
      supplierName: suppliersList[0] || '',
      legalName: '',
      folio: '',
      description: '',
      quantity: 1,
      unit: 'PZA',
      unitCost: 0,
      subtotal: 0,
      taxPercent: 0,
      taxAmount: 0,
      totalAmount: 0,
      observations: ''
    })
    setModalOpen(true)
  }

  async function handleSave() {
    if (!form.supplierName.trim()) {
      setError('Ingresa el nombre del proveedor.')
      return
    }
    if (!form.description.trim()) {
      setError('Ingresa la descripción del insumo o servicio.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await window.posApi.production.supplierInvoiceSave({
        ...form,
        tenantId
      })
      setModalOpen(false)
      setNotice('Comprobante de proveedor registrado correctamente.')
      await loadData()
    } catch (e: any) {
      setError(e.message || 'Error al guardar el comprobante.')
    } finally {
      setSaving(false)
    }
  }


  function openPayment(row: ProductionSupplierInvoiceRow) {
    setPayTarget(row)
    setPayAmount(Number(row.balanceDue > 0 ? row.balanceDue : 0))
    setPayDate(new Date().toISOString().split('T')[0])
    setPayMethod('')
    setPayRef('')
    setPayNotes('')
    setPayOpen(true)
  }

  async function handleRegisterPayment() {
    if (!payTarget) return
    const amount = Number(payAmount)
    if (!(amount > 0)) {
      setError('Ingresa un monto de pago mayor a 0.')
      return
    }
    setPaySaving(true)
    setError('')
    try {
      await window.posApi.production.supplierInvoiceRegisterPayment({
        tenantId,
        invoiceId: payTarget.id,
        amount,
        paidAt: payDate || undefined,
        paymentMethod: payMethod.trim() || undefined,
        reference: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined
      })
      setPayOpen(false)
      setPayTarget(null)
      setNotice('Pago registrado correctamente.')
      await loadData()
    } catch (e: any) {
      setError(e.message || 'Error al registrar el pago.')
    } finally {
      setPaySaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Comprobantes</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">{totalStats.total.toLocaleString()}</span>
            <FileText size={20} className="text-brand-600" />
          </div>
          <span className="text-[10px] text-ink-muted">Facturas y remisiones</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Cargos Totales</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-ink">
              ${totalStats.totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <DollarSign size={20} className="text-slate-600" />
          </div>
          <span className="text-[10px] text-ink-muted">Total facturado/remisionado</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Abonado</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-emerald-700">
              ${totalStats.totalPaid.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <BadgeCheck size={20} className="text-emerald-600" />
          </div>
          <span className="text-[10px] text-emerald-700 font-medium">Pagos registrados</span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[11px] font-medium text-ink-muted uppercase">Saldo Pendiente</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xl font-bold font-mono text-amber-700">
              ${totalStats.totalBalance.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <Wallet size={20} className="text-amber-600" />
          </div>
          <span className="text-[10px] text-amber-700 font-medium">Por pagar</span>
        </div>
      </div>

      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {/* TABLA PRINCIPAL DE COMPROBANTES */}
      <div className="erp-groupbox">
        <form onSubmit={handleSearchSubmit}>
          <TableToolbar
            title="Remisiones y Facturas de Proveedores (CxP)"
            count={rows.length}
            countLabel="comprobantes visibles"
            icon={<FileText size={15} />}
            primaryAction={
              canManage ? (
                <button
                  type="button"
                  onClick={startCreate}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>+ Registrar Remisión / Factura</span>
                </button>
              ) : undefined
            }
            search={{
              value: q,
              onChange: setQ,
              placeholder: 'Buscar proveedor, razón social, folio...',
              width: 'w-60'
            }}
            filters={
              <>
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as 'all' | 'FACTURA' | 'REMISION')}
                  className="h-9 w-[170px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
                >
                  <option value="all">Todos los Tipos</option>
                  <option value="FACTURA">Facturas</option>
                  <option value="REMISION">Remisiones</option>
                </select>
                <button
                  type="submit"
                  disabled={loading}
                  className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
                >
                  {loading ? 'Buscando...' : 'Buscar'}
                </button>
              </>
            }
            groupBy={groupBy}
            onGroupByChange={changeGroupBy}
            groupOptions={SUPPLIER_INVOICE_GROUP_OPTIONS}
            gear={invoicesColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
          />
        </form>

        <div className="erp-grid-wrap overflow-x-auto max-h-[500px]">
          <table className="erp-grid w-full text-xs">
            <thead>
              <tr>
                {invoicesColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                {invoicesColMgr.isColVisible('type') && <th className="w-20 text-center">Tipo</th>}
                {invoicesColMgr.isColVisible('date') && <th className="w-24 text-center data-cell-date">Fecha</th>}
                {invoicesColMgr.isColVisible('supplier') && <th>Proveedor</th>}
                {invoicesColMgr.isColVisible('legalName') && <th>Razón Social</th>}
                {invoicesColMgr.isColVisible('folio') && <th className="w-24 font-mono data-cell-primary">Folio</th>}
                {invoicesColMgr.isColVisible('oc') && <th className="w-20 font-mono">O.C.</th>}
                {invoicesColMgr.isColVisible('material') && <th>Material / Insumo</th>}
                {invoicesColMgr.isColVisible('qty') && <th className="w-16 text-right data-cell-num">Cant.</th>}
                {invoicesColMgr.isColVisible('unit') && <th className="w-12 text-center">U.M.</th>}
                {invoicesColMgr.isColVisible('unitPrice') && <th className="w-20 text-right data-cell-num">Precio U.</th>}
                {invoicesColMgr.isColVisible('subtotal') && <th className="w-24 text-right data-cell-num">Subtotal</th>}
                {invoicesColMgr.isColVisible('total') && <th className="w-24 text-right data-cell-num">Cargos</th>}
                {invoicesColMgr.isColVisible('paid') && <th className="w-24 text-right data-cell-num">Abonado</th>}
                {invoicesColMgr.isColVisible('balance') && <th className="w-24 text-right data-cell-num">Saldo</th>}
                {invoicesColMgr.isColVisible('status') && <th className="w-24 text-center">Estatus</th>}
                {invoicesColMgr.isColVisible('actions') && (
                  <th className="w-24 text-center whitespace-nowrap data-cell-actions">
                    Acciones
                  </th>
                )}
                {/* Columnas Complejas Relacionadas (+) */}
                {invoicesColMgr.isColVisible('rel_phone') && (
                  <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                    Teléfono (+ Proveedores)
                  </th>
                )}
                {invoicesColMgr.isColVisible('rel_notes') && (
                  <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                    Notas (+ Almacén)
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="text-center py-8 text-slate-400">
                    No se encontraron remisiones o facturas con el criterio de búsqueda.
                  </td>
                </tr>
              ) : (
                groupedRows.map((row: TableGroupedRow<ProductionSupplierInvoiceRow>) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={tableColSpan}
                        onToggle={() => toggleGroup(row.key)}
                        sumLabel="Total Cargos"
                      />
                    )
                  }
                  const r = row.row
                  const idx = row.index
                  return (
                    <tr key={r.id}>
                      {invoicesColMgr.isColVisible('num') && <td className="erp-row-num text-center data-cell-num">{r.entryNum || idx + 1}</td>}
                      {invoicesColMgr.isColVisible('type') && (
                        <td className="text-center">
                          <span
                            className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                              r.method === 'FACTURA'
                                ? 'bg-indigo-50 border-indigo-200/70 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-300'
                                : 'bg-amber-50 border-amber-200/70 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {r.method}
                          </span>
                        </td>
                      )}
                      {invoicesColMgr.isColVisible('date') && <td className="text-center font-mono text-[11px] text-slate-600 dark:text-slate-300 data-cell-date">{r.invoiceDate}</td>}
                      {invoicesColMgr.isColVisible('supplier') && <td className="font-semibold text-slate-900 dark:text-slate-100">{r.supplierName}</td>}
                      {invoicesColMgr.isColVisible('legalName') && <td className="text-slate-500 text-[11px]">{r.legalName || '-'}</td>}
                      {invoicesColMgr.isColVisible('folio') && <td className="font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-primary">{r.folio || r.id}</td>}
                      {invoicesColMgr.isColVisible('oc') && <td className="font-mono text-slate-500">{r.purchaseOrderNum || 'N/A'}</td>}
                      {invoicesColMgr.isColVisible('material') && <td>{r.description}</td>}
                      {invoicesColMgr.isColVisible('qty') && <td className="text-right font-mono font-medium data-cell-num">{Number(r.quantity || 0).toLocaleString()}</td>}
                      {invoicesColMgr.isColVisible('unit') && <td className="text-center font-mono text-[10px] text-slate-500">{r.unit || 'PZA'}</td>}
                      {invoicesColMgr.isColVisible('unitPrice') && <td className="text-right font-mono data-cell-num">${Number(r.unitCost || 0).toFixed(2)}</td>}
                      {invoicesColMgr.isColVisible('subtotal') && <td className="text-right font-mono text-slate-500 data-cell-num">${Number(r.subtotal || 0).toFixed(2)}</td>}
                      {invoicesColMgr.isColVisible('total') && (
                        <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">
                          ${Number(r.totalAmount || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      )}
                      {invoicesColMgr.isColVisible('paid') && (
                        <td className="text-right font-mono text-emerald-700 data-cell-num">
                          ${Number(r.paidAmount || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      )}
                      {invoicesColMgr.isColVisible('balance') && (
                        <td className={`text-right font-mono font-semibold data-cell-num ${Number(r.balanceDue || 0) > 0.005 ? 'text-amber-700' : Number(r.balanceDue || 0) < -0.005 ? 'text-sky-700' : 'text-emerald-700'}`}>
                          ${Number(r.balanceDue || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      )}
                      {invoicesColMgr.isColVisible('status') && (() => {
                        const st = statusLabel(r.status, Number(r.balanceDue || 0))
                        return (
                          <td className="text-center">
                            <span className={`data-status-pill whitespace-nowrap ${st.cls}`}>
                              {st.text}
                            </span>
                          </td>
                        )
                      })()}
                      {invoicesColMgr.isColVisible('actions') && (
                        <td className="text-center data-cell-actions">
                          {canManage && Number(r.balanceDue || 0) > 0.005 ? (
                            <button
                              type="button"
                              onClick={() => openPayment(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[11px] font-semibold"
                            >
                              Abonar
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      {/* Columnas Complejas Relacionadas (+) */}
                      {invoicesColMgr.isColVisible('rel_phone') && (
                        <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                          {r.observations?.includes('Tel:') ? r.observations : '-'}
                        </td>
                      )}
                      {invoicesColMgr.isColVisible('rel_notes') && (
                        <td className="text-xs text-slate-600 dark:text-slate-400 bg-indigo-50/20 truncate max-w-[150px]" title={r.observations || ''}>
                          {r.observations || '-'}
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {invoicesColMgr.renderModal()}

      {/* MODAL DE NUEVA FACTURA / REMISIÓN */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar Factura o Remisión de Proveedor"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Tipo de Comprobante *">
              <Select
                value={form.method}
                onChange={(e) => {
                  const m = e.target.value as 'FACTURA' | 'REMISION'
                  setForm((p) => {
                    const taxPct = m === 'FACTURA' ? 0.16 : 0
                    const taxAmt = p.subtotal * taxPct
                    return {
                      ...p,
                      method: m,
                      taxPercent: taxPct,
                      taxAmount: taxAmt,
                      totalAmount: p.subtotal + taxAmt
                    }
                  })
                }}
              >
                <option value="REMISION">Remisión de Entrega</option>
                <option value="FACTURA">Factura Fiscal (CFDI)</option>
              </Select>
            </Field>

            <Field label="Fecha de Emisión *">
              <Input
                type="date"
                value={form.invoiceDate}
                onChange={(e) => setForm((p) => ({ ...p, invoiceDate: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Proveedor *" hint={isManualSupplier ? 'Escribiendo manual' : 'Selecciona de la lista'}>
              {!isManualSupplier ? (
                <div className="space-y-1">
                  <Select
                    value={form.supplierName}
                    onChange={(e) => {
                      const val = e.target.value
                      if (val === '__MANUAL__') {
                        setIsManualSupplier(true)
                        setForm((p) => ({ ...p, supplierName: '' }))
                      } else {
                        setForm((p) => ({ ...p, supplierName: val }))
                      }
                    }}
                    className="w-full text-xs font-semibold"
                  >
                    <option value="">-- Seleccionar Proveedor ({suppliersList.length}) --</option>
                    {suppliersList.map((sup) => (
                      <option key={sup} value={sup}>
                        {sup}
                      </option>
                    ))}
                    <option value="__MANUAL__">➕ [+ Escribir proveedor nuevo / manual]</option>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <Input
                    value={form.supplierName}
                    onChange={(e) => setForm((p) => ({ ...p, supplierName: e.target.value }))}
                    placeholder="Nombre del nuevo proveedor..."
                    className="text-xs"
                    autoFocus
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setIsManualSupplier(false)
                      if (suppliersList.length > 0) {
                        setForm((p) => ({ ...p, supplierName: suppliersList[0] }))
                      }
                    }}
                    title="Regresar a la lista de proveedores"
                    className="!px-2 text-xs"
                  >
                    Lista
                  </Button>
                </div>
              )}
            </Field>
            <Field label="Folio de Factura / Remisión">
              <Input
                value={form.folio || ''}
                onChange={(e) => setForm((p) => ({ ...p, folio: e.target.value }))}
                placeholder="Ej. A-12450 o REM-881"
              />
            </Field>
          </div>

          <Field label="Descripción del Insumo / Material *">
            <Input
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Ej. Flor de Res Miel, Hilo Pespunte #16, Forro..."
            />
          </Field>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Cantidad">
              <Input
                type="number"
                value={form.quantity}
                onChange={(e) => {
                  const qVal = Number(e.target.value) || 0
                  setForm((p) => {
                    const sub = qVal * p.unitCost
                    const taxAmt = sub * p.taxPercent
                    return { ...p, quantity: qVal, subtotal: sub, taxAmount: taxAmt, totalAmount: sub + taxAmt }
                  })
                }}
              />
            </Field>
            <Field label="Unidad">
              <Input
                value={form.unit || 'PZA'}
                onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                placeholder="DCM, LTR, PZA..."
              />
            </Field>
            <Field label="Costo Unitario ($)">
              <Input
                type="number"
                value={form.unitCost}
                onChange={(e) => {
                  const cVal = Number(e.target.value) || 0
                  setForm((p) => {
                    const sub = p.quantity * cVal
                    const taxAmt = sub * p.taxPercent
                    return { ...p, unitCost: cVal, subtotal: sub, taxAmount: taxAmt, totalAmount: sub + taxAmt }
                  })
                }}
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2 bg-surface-muted p-2 rounded border border-line">
            <div>
              <span className="text-[10px] text-ink-muted uppercase">Subtotal</span>
              <p className="font-mono font-bold">${form.subtotal.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-[10px] text-ink-muted uppercase">IVA ({form.taxPercent * 100}%)</span>
              <p className="font-mono font-bold">${form.taxAmount.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-[10px] text-ink-muted uppercase">Total</span>
              <p className="font-mono font-bold text-emerald-700 text-sm">${form.totalAmount.toFixed(2)}</p>
            </div>
          </div>

          <Field label="Observaciones">
            <Input
              value={form.observations || ''}
              onChange={(e) => setForm((p) => ({ ...p, observations: e.target.value }))}
              placeholder="Notas de entrega, departamento destino..."
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
              Guardar Comprobante
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE PAGO */}
      <Modal
        open={payOpen}
        onClose={() => { setPayOpen(false); setPayTarget(null) }}
        title="Registrar pago a proveedor"
      >
        <div className="space-y-3">
          {payTarget && (
            <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/40 rounded p-2 border border-slate-200 dark:border-slate-700">
              <div className="font-semibold">{payTarget.supplierName}</div>
              <div>Folio: <span className="font-mono">{payTarget.folio || payTarget.id}</span></div>
              <div>Cargos: ${Number(payTarget.totalAmount || 0).toFixed(2)} · Abonado: ${Number(payTarget.paidAmount || 0).toFixed(2)} · Saldo: <span className="font-semibold text-amber-700">${Number(payTarget.balanceDue || 0).toFixed(2)}</span></div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Monto a abonar *" hint="Si excede el saldo, el excedente queda como crédito y se aplica por fecha a movimientos posteriores del proveedor.">
              <Input type="number" min={0} step="0.01" value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value) || 0)} />
            </Field>
            <Field label="Fecha de pago">
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Método">
              <Input value={payMethod} onChange={(e) => setPayMethod(e.target.value)} placeholder="Transferencia, efectivo, cheque..." />
            </Field>
            <Field label="Referencia">
              <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Folio/operación" />
            </Field>
          </div>
          <Field label="Notas">
            <Input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Comentario del pago" />
          </Field>
          <div className="flex justify-between items-center pt-1">
            {payTarget && Number(payTarget.balanceDue || 0) > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setPayAmount(Number(payTarget.balanceDue || 0))}>Pagar saldo total</Button>
            ) : <span />}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => { setPayOpen(false); setPayTarget(null) }}>Cancelar</Button>
              <Button variant="primary" loading={paySaving} onClick={() => void handleRegisterPayment()}>Registrar pago</Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
