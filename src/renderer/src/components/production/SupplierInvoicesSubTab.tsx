import React, { useEffect, useMemo, useState } from 'react'
import {
  FileText,
  Plus,
  DollarSign,
  Wallet,
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  Users,
  Clock,
  TrendingUp,
  Layers,
  X,
  Printer
} from 'lucide-react'
import type { ProductionSupplierInvoiceRow, SaveProductionSupplierInvoiceInput } from '@shared/types/pos-api'
import { SupplierPayablesPrintSheet } from './SupplierPayablesPrintSheet'
import {
  Modal,
  Field,
  Input,
  Select,
  Button,
  Alert,
  TableToolbar,
  useTableColumnManager,
  type TableGroupOption
} from '../../components/ui'

interface Props {
  tenantId: string
  canManage: boolean
}

type AgingBucketKey = '0_30' | '31_60' | '61_90' | '90_plus'
type StatusFilterKey = 'all' | 'pending' | 'paid' | 'credit'

interface InvoiceGroupSummary {
  key: string
  label: string
  items: ProductionSupplierInvoiceRow[]
  count: number
  pendingCount: number
  paidCount: number
  sumQty: number
  sumSubtotal: number
  sumCargos: number
  sumAbonado: number
  sumSaldo: number
  paidPct: number
  maxPendingAgeDays: number
}

const AGING_META: {
  key: AgingBucketKey
  label: string
  barCls: string
  cardCls: string
  activeCls: string
  textCls: string
}[] = [
  {
    key: '0_30',
    label: '0–30 días',
    barCls: 'bg-emerald-500',
    cardCls: 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20',
    activeCls: 'ring-2 ring-emerald-500 border-emerald-500',
    textCls: 'text-emerald-700 dark:text-emerald-300'
  },
  {
    key: '31_60',
    label: '31–60 días',
    barCls: 'bg-amber-500',
    cardCls: 'border-amber-200/80 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20',
    activeCls: 'ring-2 ring-amber-500 border-amber-500',
    textCls: 'text-amber-700 dark:text-amber-300'
  },
  {
    key: '61_90',
    label: '61–90 días',
    barCls: 'bg-orange-500',
    cardCls: 'border-orange-200/80 bg-orange-50/40 dark:border-orange-900/50 dark:bg-orange-950/20',
    activeCls: 'ring-2 ring-orange-500 border-orange-500',
    textCls: 'text-orange-700 dark:text-orange-300'
  },
  {
    key: '90_plus',
    label: '+90 días',
    barCls: 'bg-rose-500',
    cardCls: 'border-rose-200/80 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20',
    activeCls: 'ring-2 ring-rose-500 border-rose-500',
    textCls: 'text-rose-700 dark:text-rose-300'
  }
]

function fmtMoney(n: number): string {
  return '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function normalizeSupplierKey(name?: string | null): string {
  return String(name || '').trim().replace(/\s+/g, ' ').toUpperCase() || 'SIN PROVEEDOR'
}

function formatSupplierDisplay(name?: string | null): string {
  return String(name || '').trim().replace(/\s+/g, ' ') || 'Sin proveedor'
}

function getInvoiceAgeDays(invoiceDate?: string | null, todayMs = Date.now()): number | null {
  const raw = String(invoiceDate || '').trim()
  if (!raw) return null
  let parsedMs = NaN
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    parsedMs = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime()
  } else {
    const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/)
    if (dmy) {
      const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3])
      parsedMs = new Date(year, Number(dmy[2]) - 1, Number(dmy[1])).getTime()
    } else {
      parsedMs = Date.parse(raw)
    }
  }
  if (!Number.isFinite(parsedMs)) return null
  const diff = Math.floor((todayMs - parsedMs) / 86400000)
  return diff >= 0 ? diff : 0
}

function getAgingBucket(days: number | null): AgingBucketKey {
  if (days === null || days <= 30) return '0_30'
  if (days <= 60) return '31_60'
  if (days <= 90) return '61_90'
  return '90_plus'
}

function statusLabel(_status: string, balanceDue: number) {
  if (Math.abs(balanceDue) < 0.005) return { text: 'Liquidado', cls: 'bg-emerald-50 border-emerald-200/70 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300' }
  if (balanceDue < -0.005) return { text: 'Sobrepagado (crédito)', cls: 'bg-sky-50 border-sky-200/70 text-sky-700 dark:bg-sky-950/60 dark:border-sky-800 dark:text-sky-300' }
  return { text: 'Pendiente', cls: 'bg-amber-50 border-amber-200/70 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800 dark:text-amber-300' }
}

const SUPPLIER_INVOICE_GROUP_OPTIONS: TableGroupOption<ProductionSupplierInvoiceRow>[] = [
  { value: 'supplier', label: 'Proveedor', key: (row) => normalizeSupplierKey(row.supplierName) },
  { value: 'type', label: 'Tipo', key: (row) => row.method || 'Sin tipo' },
  { value: 'status', label: 'Estatus', key: (row) => statusLabel(row.status, Number(row.balanceDue || 0)).text }
]

function buildGroupSummaries(
  list: ProductionSupplierInvoiceRow[],
  groupMode: string,
  todayMs: number
): InvoiceGroupSummary[] {
  const buckets = new Map<string, { label: string; items: ProductionSupplierInvoiceRow[] }>()
  for (const row of list) {
    let key = 'ALL'
    let label = 'Todos'
    if (groupMode === 'supplier') {
      key = normalizeSupplierKey(row.supplierName)
      label = formatSupplierDisplay(row.supplierName)
    } else if (groupMode === 'type') {
      key = row.method || 'Sin tipo'
      label = key
    } else if (groupMode === 'status') {
      key = statusLabel(row.status, Number(row.balanceDue || 0)).text
      label = key
    }
    const existing = buckets.get(key)
    if (existing) {
      existing.items.push(row)
    } else {
      buckets.set(key, { label, items: [row] })
    }
  }

  const summaries: InvoiceGroupSummary[] = []
  for (const [key, bucket] of buckets.entries()) {
    let pendingCount = 0
    let paidCount = 0
    let sumQty = 0
    let sumSubtotal = 0
    let sumCargos = 0
    let sumAbonado = 0
    let sumSaldo = 0
    let maxPendingAgeDays = 0

    for (const item of bucket.items) {
      const cargos = Number(item.totalAmount || 0)
      const abonado = Number(item.paidAmount || 0)
      const saldo = Number(item.balanceDue ?? (cargos - abonado))
      sumQty += Number(item.quantity || 0)
      sumSubtotal += Number(item.subtotal || 0)
      sumCargos += cargos
      sumAbonado += abonado
      sumSaldo += saldo
      if (saldo > 0.005) {
        pendingCount += 1
        const age = getInvoiceAgeDays(item.invoiceDate, todayMs) ?? 0
        if (age > maxPendingAgeDays) maxPendingAgeDays = age
      } else if (Math.abs(saldo) <= 0.005) {
        paidCount += 1
      }
    }

    const paidPct = sumCargos > 0 ? Math.min(100, Math.max(0, (sumAbonado / sumCargos) * 100)) : 100
    summaries.push({
      key,
      label: bucket.label,
      items: bucket.items,
      count: bucket.items.length,
      pendingCount,
      paidCount,
      sumQty,
      sumSubtotal,
      sumCargos,
      sumAbonado,
      sumSaldo,
      paidPct,
      maxPendingAgeDays
    })
  }

  if (groupMode === 'supplier') {
    summaries.sort((a, b) => {
      if (Math.abs(b.sumSaldo - a.sumSaldo) > 0.005) return b.sumSaldo - a.sumSaldo
      if (Math.abs(b.sumCargos - a.sumCargos) > 0.005) return b.sumCargos - a.sumCargos
      return a.label.localeCompare(b.label)
    })
  }

  return summaries
}

export function SupplierInvoicesSubTab({ tenantId, canManage }: Props) {
  const [rows, setRows] = useState<ProductionSupplierInvoiceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [q, setQ] = useState('')
  const [methodFilter, setMethodFilter] = useState<'all' | 'FACTURA' | 'REMISION'>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all')
  const [agingFilter, setAgingFilter] = useState<'all' | AgingBucketKey>('all')
  const [supplierFilter, setSupplierFilter] = useState<{ key: string; label: string } | null>(null)
  const [groupBy, setGroupBy] = useState<string>('none')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [visibleLimit, setVisibleLimit] = useState<number>(300)
  const [printOpen, setPrintOpen] = useState(false)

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
        limit: 5000
      })
      setRows(res.rows)

      // Extraer proveedores únicos existentes
      const uniqueNames = new Set<string>()
      res.rows.forEach((r) => {
        if (r.supplierName && r.supplierName.trim()) {
          uniqueNames.add(r.supplierName.trim())
        }
      })
      try {
        const cat = await window.posApi?.suppliers?.list?.({ tenantId, limit: 500 })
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

  useEffect(() => {
    setVisibleLimit(300)
  }, [q, methodFilter, statusFilter, agingFilter, supplierFilter, groupBy])

  const todayMs = useMemo(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  }, [rows.length])

  const statusAndSupplierRows = useMemo(() => {
    return rows.filter((r) => {
      if (supplierFilter && normalizeSupplierKey(r.supplierName) !== supplierFilter.key) {
        return false
      }
      const saldo = Number(r.balanceDue ?? (Number(r.totalAmount || 0) - Number(r.paidAmount || 0)))
      if (statusFilter === 'pending') return saldo > 0.005
      if (statusFilter === 'paid') return Math.abs(saldo) <= 0.005
      if (statusFilter === 'credit') return saldo < -0.005
      return true
    })
  }, [rows, statusFilter, supplierFilter])

  const filteredRows = useMemo(() => {
    if (agingFilter === 'all') return statusAndSupplierRows
    return statusAndSupplierRows.filter((r) => {
      const saldo = Number(r.balanceDue ?? (Number(r.totalAmount || 0) - Number(r.paidAmount || 0)))
      if (saldo <= 0.005) return false
      return getAgingBucket(getInvoiceAgeDays(r.invoiceDate, todayMs)) === agingFilter
    })
  }, [statusAndSupplierRows, agingFilter, todayMs])

  const agingBreakdown = useMemo(() => {
    const map: Record<AgingBucketKey, { amount: number; count: number }> = {
      '0_30': { amount: 0, count: 0 },
      '31_60': { amount: 0, count: 0 },
      '61_90': { amount: 0, count: 0 },
      '90_plus': { amount: 0, count: 0 }
    }
    let totalPendingAmount = 0
    const supplierPendingMap = new Map<string, { key: string; label: string; sumSaldo: number; pendingCount: number }>()

    for (const r of rows) {
      const saldo = Number(r.balanceDue ?? (Number(r.totalAmount || 0) - Number(r.paidAmount || 0)))
      if (saldo <= 0.005) continue
      const bucket = getAgingBucket(getInvoiceAgeDays(r.invoiceDate, todayMs))
      map[bucket].amount += saldo
      map[bucket].count += 1
      totalPendingAmount += saldo

      const supKey = normalizeSupplierKey(r.supplierName)
      const existingSup = supplierPendingMap.get(supKey)
      if (existingSup) {
        existingSup.sumSaldo += saldo
        existingSup.pendingCount += 1
      } else {
        supplierPendingMap.set(supKey, {
          key: supKey,
          label: formatSupplierDisplay(r.supplierName),
          sumSaldo: saldo,
          pendingCount: 1
        })
      }
    }

    const topPendingSuppliers = Array.from(supplierPendingMap.values())
      .sort((a, b) => b.sumSaldo - a.sumSaldo)
      .slice(0, 5)

    return {
      buckets: map,
      totalPendingAmount,
      topPendingSuppliers
    }
  }, [rows, todayMs])

  const summary = useMemo(() => {
    let totalCargos = 0
    let totalPaid = 0
    let totalBalance = 0
    let totalSubtotal = 0
    let totalQty = 0
    let totalFacturas = 0
    let totalRemisiones = 0
    let pendingCount = 0
    let paidCount = 0
    let creditBalance = 0
    let overdue30Balance = 0
    let pendingAgeWeightedSum = 0
    let positiveBalanceSum = 0

    for (const r of filteredRows) {
      const cargos = Number(r.totalAmount || 0)
      const abonado = Number(r.paidAmount || 0)
      const saldo = Number(r.balanceDue ?? (cargos - abonado))
      totalCargos += cargos
      totalPaid += abonado
      totalBalance += saldo
      totalSubtotal += Number(r.subtotal || 0)
      totalQty += Number(r.quantity || 0)

      if (r.method === 'FACTURA') totalFacturas += cargos
      else totalRemisiones += cargos

      if (saldo > 0.005) {
        pendingCount += 1
        positiveBalanceSum += saldo
        const age = getInvoiceAgeDays(r.invoiceDate, todayMs) ?? 0
        pendingAgeWeightedSum += saldo * age
        if (age > 30) overdue30Balance += saldo
      } else if (saldo < -0.005) {
        creditBalance += saldo
      } else {
        paidCount += 1
      }
    }

    const supplierGroups = buildGroupSummaries(filteredRows, 'supplier', todayMs)
    const suppliersWithDebtList = supplierGroups.filter((g) => g.sumSaldo > 0.005)
    const suppliersWithDebt = suppliersWithDebtList.length
    const uniqueSuppliers = supplierGroups.length
    const positiveSupplierDebtTotal = suppliersWithDebtList.reduce((acc, g) => acc + g.sumSaldo, 0)
    const avgDebtPerSupplier = suppliersWithDebt > 0 ? positiveSupplierDebtTotal / suppliersWithDebt : 0

    const paidPct = totalCargos > 0 ? Math.min(100, Math.max(0, (totalPaid / totalCargos) * 100)) : 100
    const facPct = totalCargos > 0 ? (totalFacturas / totalCargos) * 100 : 0
    const remPct = totalCargos > 0 ? (totalRemisiones / totalCargos) * 100 : 0
    const overdue30Pct = positiveBalanceSum > 0 ? (overdue30Balance / positiveBalanceSum) * 100 : 0
    const avgPendingDays = positiveBalanceSum > 0 ? Math.round(pendingAgeWeightedSum / positiveBalanceSum) : 0

    const topSuppliers = suppliersWithDebtList.slice(0, 5)
    const top1SharePct =
      positiveSupplierDebtTotal > 0 && topSuppliers[0]
        ? (topSuppliers[0].sumSaldo / positiveSupplierDebtTotal) * 100
        : 0
    const top3Sum = topSuppliers.slice(0, 3).reduce((acc, g) => acc + g.sumSaldo, 0)
    const top3SharePct = positiveSupplierDebtTotal > 0 ? (top3Sum / positiveSupplierDebtTotal) * 100 : 0

    return {
      totalCargos,
      totalPaid,
      totalBalance,
      totalSubtotal,
      totalQty,
      pendingCount,
      paidCount,
      creditBalance,
      overdue30Balance,
      overdue30Pct,
      avgPendingDays,
      paidPct,
      facPct,
      remPct,
      suppliersWithDebt,
      uniqueSuppliers,
      avgDebtPerSupplier,
      topSuppliers,
      top1SharePct,
      top3SharePct
    }
  }, [filteredRows, todayMs])

  const groups = useMemo<InvoiceGroupSummary[]>(() => {
    if (groupBy === 'none') return []
    return buildGroupSummaries(filteredRows, groupBy, todayMs)
  }, [filteredRows, groupBy, todayMs])

  const changeGroupBy = (next: string) => {
    setGroupBy(next)
    setCollapsed({})
  }

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const areAllCollapsed = groups.length > 0 && groups.every((g) => Boolean(collapsed[g.key]))

  const toggleCollapseAll = () => {
    if (areAllCollapsed) {
      setCollapsed({})
    } else {
      const next: Record<string, boolean> = {}
      groups.forEach((g) => {
        next[g.key] = true
      })
      setCollapsed(next)
    }
  }

  const printSubtitle = useMemo(() => {
    const parts: string[] = []
    if (methodFilter !== 'all') parts.push(methodFilter === 'FACTURA' ? 'Facturas' : 'Remisiones')
    if (statusFilter === 'pending') parts.push('Pendientes')
    else if (statusFilter === 'paid') parts.push('Liquidados')
    else if (statusFilter === 'credit') parts.push('Saldo a favor')
    if (agingFilter !== 'all') {
      const meta = AGING_META.find((m) => m.key === agingFilter)
      if (meta) parts.push(`Antigüedad ${meta.label}`)
    }
    if (supplierFilter) parts.push(`Proveedor: ${supplierFilter.label}`)
    if (q.trim()) parts.push(`Búsqueda: "${q.trim()}"`)
    return parts.length > 0 ? parts.join(' · ') : 'Todos los comprobantes'
  }, [methodFilter, statusFilter, agingFilter, supplierFilter, q])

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

  const leadingColCount = ['num', 'type', 'date', 'supplier', 'legalName', 'folio', 'oc', 'material'].filter((col) =>
    invoicesColMgr.isColVisible(col)
  ).length

  function renderAlignedSummaryRow(opts: {
    key: string
    label: string
    count: number
    pendingCount: number
    sumQty: number
    sumSubtotal: number
    sumCargos: number
    sumAbonado: number
    sumSaldo: number
    paidPct: number
    isGrandTotal?: boolean
  }) {
    const rowBg = opts.isGrandTotal
      ? 'bg-slate-100 dark:bg-slate-800 border-t-2 border-slate-300 dark:border-slate-600 font-bold'
      : 'bg-slate-50/90 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-700/80 font-semibold'
    const saldoCls =
      opts.sumSaldo > 0.005
        ? 'text-amber-700 dark:text-amber-400'
        : opts.sumSaldo < -0.005
        ? 'text-sky-700 dark:text-sky-400'
        : 'text-emerald-700 dark:text-emerald-400'

    return (
      <tr key={opts.key} className={`${rowBg} text-xs`}>
        {leadingColCount > 0 && (
          <td
            colSpan={leadingColCount}
            className="py-2 px-3 text-right text-[11px] text-slate-700 dark:text-slate-200"
          >
            <span>{opts.label}</span>
            <span className="ml-2 font-normal text-slate-500 dark:text-slate-400">
              ({opts.count} comp. · {opts.pendingCount} pend.)
            </span>
          </td>
        )}
        {invoicesColMgr.isColVisible('qty') && (
          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 data-cell-num">
            {opts.sumQty.toLocaleString('es-MX')}
          </td>
        )}
        {invoicesColMgr.isColVisible('unit') && <td className="py-2 px-2" />}
        {invoicesColMgr.isColVisible('unitPrice') && <td className="py-2 px-2" />}
        {invoicesColMgr.isColVisible('subtotal') && (
          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 data-cell-num">
            {fmtMoney(opts.sumSubtotal)}
          </td>
        )}
        {invoicesColMgr.isColVisible('total') && (
          <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 data-cell-num">
            {fmtMoney(opts.sumCargos)}
          </td>
        )}
        {invoicesColMgr.isColVisible('paid') && (
          <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">
            {fmtMoney(opts.sumAbonado)}
          </td>
        )}
        {invoicesColMgr.isColVisible('balance') && (
          <td className={`py-2 px-2 text-right font-mono tabular-nums font-bold data-cell-num ${saldoCls}`}>
            {fmtMoney(opts.sumSaldo)}
          </td>
        )}
        {invoicesColMgr.isColVisible('status') && (
          <td className="py-2 px-2 text-center font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
            {opts.paidPct.toFixed(0)}% pagado
          </td>
        )}
        {invoicesColMgr.isColVisible('actions') && <td className="py-2 px-2" />}
        {invoicesColMgr.isColVisible('rel_phone') && <td className="py-2 px-2" />}
        {invoicesColMgr.isColVisible('rel_notes') && <td className="py-2 px-2" />}
      </tr>
    )
  }

  function renderInvoiceRow(r: ProductionSupplierInvoiceRow, idx: number) {
    const saldo = Number(r.balanceDue ?? (Number(r.totalAmount || 0) - Number(r.paidAmount || 0)))
    const st = statusLabel(r.status, saldo)
    const ageDays = saldo > 0.005 ? getInvoiceAgeDays(r.invoiceDate, todayMs) : null
    return (
      <tr key={r.id}>
        {invoicesColMgr.isColVisible('num') && (
          <td className="erp-row-num text-center data-cell-num">{r.entryNum || idx + 1}</td>
        )}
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
        {invoicesColMgr.isColVisible('date') && (
          <td className="text-center font-mono text-[11px] text-slate-600 dark:text-slate-300 data-cell-date whitespace-nowrap">
            <span>{r.invoiceDate}</span>
            {ageDays !== null && ageDays > 30 && (
              <span
                className={`ml-1 inline-block px-1 py-0.2 rounded text-[9px] font-bold ${
                  ageDays > 90
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                    : ageDays > 60
                    ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                }`}
                title={`${ageDays} días de antigüedad`}
              >
                {ageDays}d
              </span>
            )}
          </td>
        )}
        {invoicesColMgr.isColVisible('supplier') && (
          <td className="font-semibold text-slate-900 dark:text-slate-100">{r.supplierName}</td>
        )}
        {invoicesColMgr.isColVisible('legalName') && (
          <td className="text-slate-500 text-[11px]">{r.legalName || '-'}</td>
        )}
        {invoicesColMgr.isColVisible('folio') && (
          <td className="font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-primary">
            {r.folio || r.id}
          </td>
        )}
        {invoicesColMgr.isColVisible('oc') && (
          <td className="font-mono text-slate-500">{r.purchaseOrderNum || 'N/A'}</td>
        )}
        {invoicesColMgr.isColVisible('material') && <td>{r.description}</td>}
        {invoicesColMgr.isColVisible('qty') && (
          <td className="text-right font-mono font-medium data-cell-num">
            {Number(r.quantity || 0).toLocaleString('es-MX')}
          </td>
        )}
        {invoicesColMgr.isColVisible('unit') && (
          <td className="text-center font-mono text-[10px] text-slate-500">{r.unit || 'PZA'}</td>
        )}
        {invoicesColMgr.isColVisible('unitPrice') && (
          <td className="text-right font-mono data-cell-num">${Number(r.unitCost || 0).toFixed(2)}</td>
        )}
        {invoicesColMgr.isColVisible('subtotal') && (
          <td className="text-right font-mono text-slate-500 data-cell-num">
            {fmtMoney(Number(r.subtotal || 0))}
          </td>
        )}
        {invoicesColMgr.isColVisible('total') && (
          <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">
            {fmtMoney(Number(r.totalAmount || 0))}
          </td>
        )}
        {invoicesColMgr.isColVisible('paid') && (
          <td className="text-right font-mono text-emerald-700 data-cell-num">
            {fmtMoney(Number(r.paidAmount || 0))}
          </td>
        )}
        {invoicesColMgr.isColVisible('balance') && (
          <td
            className={`text-right font-mono font-semibold data-cell-num ${
              saldo > 0.005 ? 'text-amber-700' : saldo < -0.005 ? 'text-sky-700' : 'text-emerald-700'
            }`}
          >
            {fmtMoney(saldo)}
          </td>
        )}
        {invoicesColMgr.isColVisible('status') && (
          <td className="text-center">
            <span className={`data-status-pill whitespace-nowrap ${st.cls}`}>{st.text}</span>
          </td>
        )}
        {invoicesColMgr.isColVisible('actions') && (
          <td className="text-center data-cell-actions">
            {canManage && saldo > 0.005 ? (
              <button
                type="button"
                onClick={() => openPayment(r)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[11px] font-semibold cursor-pointer"
              >
                Abonar
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">—</span>
            )}
          </td>
        )}
        {invoicesColMgr.isColVisible('rel_phone') && (
          <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
            {r.observations?.includes('Tel:') ? r.observations : '-'}
          </td>
        )}
        {invoicesColMgr.isColVisible('rel_notes') && (
          <td
            className="text-xs text-slate-600 dark:text-slate-400 bg-indigo-50/20 truncate max-w-[150px]"
            title={r.observations || ''}
          >
            {r.observations || '-'}
          </td>
        )}
      </tr>
    )
  }

  const flatRowsToRender = groupBy === 'none' ? filteredRows.slice(0, visibleLimit) : []

  return (
    <div className="space-y-3">
      {/* BANDA 1: 6 KPI CARDS EJECUTIVOS DE CXP */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Saldo Neto por Pagar
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 truncate">
              {fmtMoney(summary.totalBalance)}
            </span>
            <Wallet size={17} className="text-amber-600 shrink-0" />
          </div>
          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium block truncate">
            {summary.pendingCount.toLocaleString()} comp. pendientes
            {summary.creditBalance < -0.005
              ? ` · Créd: ${fmtMoney(Math.abs(summary.creditBalance))}`
              : ''}
          </span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Cargos Totales
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span className="text-lg font-bold font-mono text-ink truncate">
              {fmtMoney(summary.totalCargos)}
            </span>
            <DollarSign size={17} className="text-slate-500 shrink-0" />
          </div>
          <span className="text-[10px] text-ink-muted block truncate">
            Fact: {summary.facPct.toFixed(0)}% · Rem: {summary.remPct.toFixed(0)}% ({filteredRows.length})
          </span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Total Abonado
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 truncate">
              {fmtMoney(summary.totalPaid)}
            </span>
            <BadgeCheck size={17} className="text-emerald-600 shrink-0" />
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden my-1">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all"
              style={{ width: `${Math.min(100, Math.max(0, summary.paidPct))}%` }}
            />
          </div>
          <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium block truncate">
            {summary.paidPct.toFixed(1)}% liquidado ({summary.paidCount} saldados)
          </span>
        </div>

        <button
          type="button"
          onClick={() => changeGroupBy(groupBy === 'supplier' ? 'none' : 'supplier')}
          className={`text-left bg-surface p-3 rounded-lg border shadow-sm transition-colors cursor-pointer ${
            groupBy === 'supplier'
              ? 'border-indigo-400 ring-1 ring-indigo-400 bg-indigo-50/30 dark:bg-indigo-950/20'
              : 'border-line hover:border-indigo-300'
          }`}
          title="Clic para agrupar / desagrupar por proveedor con sumatorias"
        >
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Proveedores c/ Adeudo
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span className="text-lg font-bold font-mono text-indigo-700 dark:text-indigo-400">
              {summary.suppliersWithDebt}{' '}
              <span className="text-xs font-normal text-ink-muted">/ {summary.uniqueSuppliers}</span>
            </span>
            <Users size={17} className="text-indigo-600 shrink-0" />
          </div>
          <span className="text-[10px] text-ink-muted block truncate">
            Prom: {fmtMoney(summary.avgDebtPerSupplier)}
          </span>
        </button>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Cartera +30 Días
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span
              className={`text-lg font-bold font-mono truncate ${
                summary.overdue30Balance > 0.005
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {fmtMoney(summary.overdue30Balance)}
            </span>
            <Clock
              size={17}
              className={
                summary.overdue30Balance > 0.005
                  ? 'text-rose-600 shrink-0'
                  : 'text-emerald-600 shrink-0'
              }
            />
          </div>
          <span className="text-[10px] text-ink-muted block truncate">
            {summary.overdue30Pct.toFixed(1)}% del saldo · Prom: {summary.avgPendingDays}d
          </span>
        </div>

        <div className="bg-surface p-3 rounded-lg border border-line shadow-sm">
          <p className="text-[10px] font-semibold text-ink-muted uppercase tracking-wide">
            Mayor Acreedor
          </p>
          <div className="flex items-center justify-between mt-1 gap-1">
            <span
              className="text-xs font-bold text-violet-700 dark:text-violet-300 truncate"
              title={summary.topSuppliers[0]?.label || 'Sin adeudos'}
            >
              {summary.topSuppliers[0]?.label || 'Sin adeudos'}
            </span>
            <TrendingUp size={17} className="text-violet-600 shrink-0" />
          </div>
          <span className="text-[11px] font-mono font-bold text-ink block mt-0.5 truncate">
            {fmtMoney(summary.topSuppliers[0]?.sumSaldo || 0)}
          </span>
          <span className="text-[10px] text-ink-muted block truncate">
            Top 1: {summary.top1SharePct.toFixed(0)}% · Top 3: {summary.top3SharePct.toFixed(0)}%
          </span>
        </div>
      </div>

      {/* BANDA 2: ANTIGÜEDAD DE SALDOS (AGING CXP) + TOP 5 ACREEDORES */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5">
        <div className="xl:col-span-6 bg-surface p-3 rounded-lg border border-line shadow-sm flex flex-col justify-between space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Clock size={14} className="text-amber-600" />
              <span className="text-xs font-bold text-ink">Antigüedad del Saldo Pendiente (Aging)</span>
            </div>
            <span className="text-[10px] text-ink-muted">
              Haz clic en un rango para filtrar pendientes
            </span>
          </div>

          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
            {AGING_META.map((bucket) => {
              const b = agingBreakdown.buckets[bucket.key]
              const pct =
                agingBreakdown.totalPendingAmount > 0
                  ? (b.amount / agingBreakdown.totalPendingAmount) * 100
                  : 0
              if (pct <= 0) return null
              return (
                <div
                  key={bucket.key}
                  className={bucket.barCls}
                  style={{ width: `${pct}%` }}
                  title={`${bucket.label}: ${fmtMoney(b.amount)} (${pct.toFixed(1)}%)`}
                />
              )
            })}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {AGING_META.map((bucket) => {
              const b = agingBreakdown.buckets[bucket.key]
              const pct =
                agingBreakdown.totalPendingAmount > 0
                  ? (b.amount / agingBreakdown.totalPendingAmount) * 100
                  : 0
              const isActive = agingFilter === bucket.key
              return (
                <button
                  key={bucket.key}
                  type="button"
                  onClick={() => {
                    if (isActive) {
                      setAgingFilter('all')
                    } else {
                      setAgingFilter(bucket.key)
                      setStatusFilter('pending')
                    }
                  }}
                  className={`text-left p-2 rounded-lg border transition-all cursor-pointer ${bucket.cardCls} ${
                    isActive ? bucket.activeCls : 'hover:opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[10px] font-bold uppercase ${bucket.textCls}`}>
                      {bucket.label}
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted">{pct.toFixed(0)}%</span>
                  </div>
                  <div className="text-xs font-bold font-mono text-ink mt-0.5 truncate">
                    {fmtMoney(b.amount)}
                  </div>
                  <div className="text-[10px] text-ink-muted">{b.count} comp.</div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="xl:col-span-6 bg-surface p-3 rounded-lg border border-line shadow-sm space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp size={14} className="text-violet-600" />
              <span className="text-xs font-bold text-ink">Top 5 Proveedores por Saldo Pendiente</span>
            </div>
            {supplierFilter && (
              <button
                type="button"
                onClick={() => setSupplierFilter(null)}
                className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200 cursor-pointer"
              >
                <span>{supplierFilter.label}</span>
                <X size={10} />
              </button>
            )}
          </div>

          {agingBreakdown.topPendingSuppliers.length === 0 ? (
            <div className="py-5 text-center text-xs text-ink-muted">
              No hay saldos pendientes por pagar en el padrón actual.
            </div>
          ) : (
            <div className="space-y-1.5">
              {agingBreakdown.topPendingSuppliers.map((sup) => {
                const share =
                  agingBreakdown.totalPendingAmount > 0
                    ? (sup.sumSaldo / agingBreakdown.totalPendingAmount) * 100
                    : 0
                const isSelected = supplierFilter?.key === sup.key
                return (
                  <button
                    key={sup.key}
                    type="button"
                    onClick={() =>
                      setSupplierFilter(isSelected ? null : { key: sup.key, label: sup.label })
                    }
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/30 ring-1 ring-violet-400'
                        : 'border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-ink truncate">
                        {sup.label}{' '}
                        <span className="font-normal text-ink-muted">({sup.pendingCount} pend.)</span>
                      </span>
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {fmtMoney(sup.sumSaldo)}{' '}
                        <span className="text-[10px] font-normal text-ink-muted">
                          ({share.toFixed(1)}%)
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden mt-1">
                      <div
                        className="h-full bg-violet-500 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(2, share))}%` }}
                      />
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {notice && <Alert variant="success">{notice}</Alert>}
      {error && <Alert variant="error">{error}</Alert>}

      {/* TABLA PRINCIPAL DE COMPROBANTES */}
      <div className="erp-groupbox">
        <form onSubmit={handleSearchSubmit}>
          <TableToolbar
            title="Remisiones y Facturas de Proveedores (CxP)"
            count={filteredRows.length}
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
              width: 'w-56'
            }}
            filters={
              <>
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as 'all' | 'FACTURA' | 'REMISION')}
                  className="h-9 w-[145px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
                >
                  <option value="all">Todos los Tipos</option>
                  <option value="FACTURA">Facturas</option>
                  <option value="REMISION">Remisiones</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilterKey)}
                  className="h-9 w-[150px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
                >
                  <option value="all">Todos Estatus</option>
                  <option value="pending">Pendientes</option>
                  <option value="paid">Liquidados</option>
                  <option value="credit">Saldo a favor</option>
                </select>
                <button
                  type="submit"
                  disabled={loading}
                  className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
                >
                  {loading ? 'Buscando...' : 'Buscar'}
                </button>
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[12px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
                  title="Imprimir estado de saldos de cuentas por pagar por proveedor"
                >
                  <Printer size={13} />
                  <span>Imprimir Saldos</span>
                </button>
                <button
                  type="button"
                  onClick={() => changeGroupBy(groupBy === 'supplier' ? 'none' : 'supplier')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                    groupBy === 'supplier'
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                  title="Agrupar por proveedor con sumatorias de Cargos, Abonado y Saldo"
                >
                  <Layers size={13} />
                  <span>Agrupar por Proveedor</span>
                </button>
                {groupBy !== 'none' && groups.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleCollapseAll}
                    className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[12px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    {areAllCollapsed ? 'Expandir grupos' : 'Colapsar grupos'}
                  </button>
                )}
                {(agingFilter !== 'all' || supplierFilter !== null || statusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAgingFilter('all')
                      setSupplierFilter(null)
                      setStatusFilter('all')
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 text-[12px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer"
                  >
                    <X size={12} />
                    <span>Limpiar filtros</span>
                  </button>
                )}
              </>
            }
            groupBy={groupBy}
            onGroupByChange={changeGroupBy}
            groupOptions={SUPPLIER_INVOICE_GROUP_OPTIONS}
            gear={invoicesColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800')}
          />
        </form>

        <div className="erp-grid-wrap overflow-x-auto max-h-[540px]">
          <table className="erp-grid w-full text-xs">
            <thead>
              <tr>
                {invoicesColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                {invoicesColMgr.isColVisible('type') && <th className="w-20 text-center">Tipo</th>}
                {invoicesColMgr.isColVisible('date') && <th className="w-28 text-center data-cell-date">Fecha</th>}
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
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={tableColSpan} className="text-center py-8 text-slate-400">
                    No se encontraron remisiones o facturas con el criterio de búsqueda.
                  </td>
                </tr>
              ) : groupBy !== 'none' ? (
                groups.map((group) => {
                  const isCollapsed = Boolean(collapsed[group.key])
                  const statusBadgeCls =
                    group.sumSaldo > 0.005
                      ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                      : group.sumSaldo < -0.005
                      ? 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  const saldoHeaderCls =
                    group.sumSaldo > 0.005
                      ? 'text-amber-700 dark:text-amber-400'
                      : group.sumSaldo < -0.005
                      ? 'text-sky-700 dark:text-sky-400'
                      : 'text-emerald-700 dark:text-emerald-400'

                  return (
                    <React.Fragment key={`group-frag-${group.key}`}>
                      <tr className="!bg-[#F1F5F9] dark:!bg-slate-800/75 border-b border-slate-200/80 dark:border-slate-700">
                        <td colSpan={tableColSpan} className="py-2 px-3">
                          <button
                            type="button"
                            onClick={() => toggleGroup(group.key)}
                            className="flex w-full cursor-pointer flex-wrap items-center gap-2 text-left text-[13px] font-semibold text-[#0F172A] dark:text-slate-100"
                          >
                            {isCollapsed ? (
                              <ChevronRight size={14} className="shrink-0 text-slate-500" />
                            ) : (
                              <ChevronDown size={14} className="shrink-0 text-slate-500" />
                            )}
                            <span>{group.label}</span>
                            <span className="data-status-pill data-status-pill--neutral text-[11px]">
                              {group.count} comp.
                            </span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusBadgeCls}`}>
                              {group.sumSaldo > 0.005
                                ? `${group.pendingCount} pendientes`
                                : group.sumSaldo < -0.005
                                ? 'Saldo a favor'
                                : 'Liquidado'}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {group.paidPct.toFixed(0)}% cubierto
                            </span>
                            {group.maxPendingAgeDays > 30 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[10px] font-bold">
                                {group.maxPendingAgeDays}d máx.
                              </span>
                            )}
                            <span className="ml-auto flex flex-wrap items-center gap-4 text-[11px]">
                              <span className="text-slate-500 dark:text-slate-400">
                                Cargos:{' '}
                                <strong className="font-mono text-xs text-slate-900 dark:text-slate-100">
                                  {fmtMoney(group.sumCargos)}
                                </strong>
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                Abonado:{' '}
                                <strong className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                                  {fmtMoney(group.sumAbonado)}
                                </strong>
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                Saldo:{' '}
                                <strong className={`font-mono text-xs ${saldoHeaderCls}`}>
                                  {fmtMoney(group.sumSaldo)}
                                </strong>
                              </span>
                            </span>
                          </button>
                        </td>
                      </tr>
                      {!isCollapsed && (
                        <>
                          {group.items.map((r, idx) => renderInvoiceRow(r, idx))}
                          {renderAlignedSummaryRow({
                            key: `subtotal-${group.key}`,
                            label: `Σ Subtotal ${group.label}`,
                            count: group.count,
                            pendingCount: group.pendingCount,
                            sumQty: group.sumQty,
                            sumSubtotal: group.sumSubtotal,
                            sumCargos: group.sumCargos,
                            sumAbonado: group.sumAbonado,
                            sumSaldo: group.sumSaldo,
                            paidPct: group.paidPct
                          })}
                        </>
                      )}
                    </React.Fragment>
                  )
                })
              ) : (
                <>
                  {flatRowsToRender.map((r, idx) => renderInvoiceRow(r, idx))}
                  {filteredRows.length > flatRowsToRender.length && (
                    <tr>
                      <td colSpan={tableColSpan} className="py-2.5 px-3 text-center bg-slate-50/70 dark:bg-slate-800/40">
                        <div className="inline-flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <span>
                            Mostrando {flatRowsToRender.length} de {filteredRows.length} comprobantes
                          </span>
                          <button
                            type="button"
                            onClick={() => setVisibleLimit((v) => v + 300)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 font-semibold hover:bg-slate-100 cursor-pointer"
                          >
                            Mostrar más (+300)
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleLimit(filteredRows.length)}
                            className="px-2.5 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-100 cursor-pointer"
                          >
                            Ver todos ({filteredRows.length})
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 shadow-[0_-1px_4px_rgba(0,0,0,0.06)]">
                {renderAlignedSummaryRow({
                  key: 'grand-total',
                  label: 'TOTAL GENERAL',
                  count: filteredRows.length,
                  pendingCount: summary.pendingCount,
                  sumQty: summary.totalQty,
                  sumSubtotal: summary.totalSubtotal,
                  sumCargos: summary.totalCargos,
                  sumAbonado: summary.totalPaid,
                  sumSaldo: summary.totalBalance,
                  paidPct: summary.paidPct,
                  isGrandTotal: true
                })}
              </tfoot>
            )}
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
                    const sub = p.subtotal ?? 0
                    const taxAmt = sub * taxPct
                    return {
                      ...p,
                      method: m,
                      taxPercent: taxPct,
                      taxAmount: taxAmt,
                      totalAmount: sub + taxAmt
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
                    const taxAmt = sub * (p.taxPercent ?? 0)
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
                    const taxAmt = sub * (p.taxPercent ?? 0)
                    return { ...p, unitCost: cVal, subtotal: sub, taxAmount: taxAmt, totalAmount: sub + taxAmt }
                  })
                }}
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2 bg-surface-muted p-2 rounded border border-line">
            <div>
              <span className="text-[10px] text-ink-muted uppercase">Subtotal</span>
              <p className="font-mono font-bold">${(form.subtotal ?? 0).toFixed(2)}</p>
            </div>
            <div>
              <span className="text-[10px] text-ink-muted uppercase">IVA ({(form.taxPercent ?? 0) * 100}%)</span>
              <p className="font-mono font-bold">${(form.taxAmount ?? 0).toFixed(2)}</p>
            </div>
            <div>
              <span className="text-[10px] text-ink-muted uppercase">Total</span>
              <p className="font-mono font-bold text-emerald-700 text-sm">${(form.totalAmount ?? 0).toFixed(2)}</p>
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

      {printOpen && (
        <SupplierPayablesPrintSheet
          tenantId={tenantId}
          rows={filteredRows}
          subtitle={printSubtitle}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  )
}
