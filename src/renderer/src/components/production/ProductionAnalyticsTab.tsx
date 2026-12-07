import React, { useState, useEffect, useMemo } from 'react'
import {
  BarChart3,
  Calendar,
  Layers,
  Sparkles,
  TrendingUp,
  Boxes,
  Users,
  CheckCircle2,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  Printer,
  Download,
  Filter,
  Search,
  X,
  Building2,
  Footprints,
  Scissors,
  Hammer,
  PackageCheck
} from 'lucide-react'
import type {
  ProductionAnalyticsReport,
  ProductionDepartmentStage
} from '@shared/types/pos-api'
import { useAuth } from '../../app/AuthProvider'
import {
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type TableGroupOption
} from '../ui'

type PeriodPreset =
  | 'all'
  | 'year_2026'
  | 'year_2025'
  | 'last_12m'
  | 'last_6m'
  | 'last_90d'
  | 'this_month'
  | 'custom'

type AnalyticsViewMode = 'overview' | 'schedules' | 'models' | 'customers' | 'sizes'

type AnalyticsModelRow = NonNullable<ProductionAnalyticsReport['allModels']>[number]
type AnalyticsCustomerRow = NonNullable<ProductionAnalyticsReport['allCustomers']>[number]
type AnalyticsScheduleRow = NonNullable<ProductionAnalyticsReport['detailedSchedules']>[number]
type AnalyticsSizeRow = NonNullable<ProductionAnalyticsReport['sizeCurve']>[number]

const ANALYTICS_TOP_MODEL_GROUP_OPTIONS: TableGroupOption<AnalyticsModelRow>[] = [
  { value: 'modelo', label: 'Modelo', key: (row) => row.modelo || 'Sin modelo' },
  { value: 'estilo', label: 'Estilo', key: (row) => row.estilo || 'Sin estilo' },
  { value: 'color', label: 'Color', key: (row) => row.color || 'Sin color' }
]

const ANALYTICS_TOP_CUSTOMER_GROUP_OPTIONS: TableGroupOption<AnalyticsCustomerRow>[] = [
  { value: 'customerName', label: 'Cliente', key: (row) => row.customerName || 'Sin cliente' },
  { value: 'city', label: 'Ciudad', key: (row) => row.city || 'Sin ciudad' }
]

const ANALYTICS_SCHEDULE_GROUP_OPTIONS: TableGroupOption<AnalyticsScheduleRow>[] = [
  { value: 'weekCode', label: 'Semana', key: (row) => row.weekCode || 'Sin semana' },
  { value: 'year', label: 'Año', key: (row) => String(row.year || 'Sin año') }
]

const ANALYTICS_MODEL_GROUP_OPTIONS: TableGroupOption<AnalyticsModelRow>[] = [
  { value: 'modelo', label: 'Modelo', key: (row) => row.modelo || 'Sin modelo' },
  { value: 'estilo', label: 'Estilo', key: (row) => row.estilo || 'Sin estilo' },
  { value: 'color', label: 'Color', key: (row) => row.color || 'Sin color' }
]

const ANALYTICS_CUSTOMER_GROUP_OPTIONS: TableGroupOption<AnalyticsCustomerRow>[] = [
  { value: 'customerName', label: 'Cliente', key: (row) => row.customerName || 'Sin cliente' },
  { value: 'city', label: 'Ciudad', key: (row) => row.city || 'Sin ciudad' }
]

const ANALYTICS_SIZE_GROUP_OPTIONS: TableGroupOption<AnalyticsSizeRow>[] = [
  {
    value: 'segment',
    label: 'Segmento',
    key: (row) => {
      const num = parseFloat(row.talla)
      if (num <= 17.5) return 'Infantil / Mini'
      if (num <= 21.5) return 'Juvenil / Escolar'
      if (num <= 25.5) return 'Dama / Joven'
      return 'Adulto / Caballero'
    }
  },
  { value: 'talla', label: 'Talla', key: (row) => row.talla || 'Sin talla' }
]

interface ProductionAnalyticsTabProps {
  tenantId?: string
}

export function ProductionAnalyticsTab({ tenantId: propTenantId }: ProductionAnalyticsTabProps = {}) {
  const { session } = useAuth()
  const activeTenantId = propTenantId || session?.tenantId || 'barrancaboots'
  const [companyName, setCompanyName] = useState<string>(() => {
    if (activeTenantId.toLowerCase().includes('barranca')) return 'Barranca Boots'
    if (activeTenantId.toLowerCase().includes('eskin')) return 'Eskin Boots'
    return 'Planta de Calzado'
  })

  useEffect(() => {
    window.posApi?.system?.getCompanyConfig?.(activeTenantId).then((cfg: any) => {
      if (cfg?.companyName || cfg?.legalName) {
        setCompanyName(cfg.companyName || cfg.legalName)
      } else if (activeTenantId.toLowerCase().includes('barranca')) {
        setCompanyName('Barranca Boots')
      } else if (activeTenantId.toLowerCase().includes('eskin')) {
        setCompanyName('Eskin Boots')
      }
    }).catch(() => {})
  }, [activeTenantId])

  const [viewMode, setViewMode] = useState<AnalyticsViewMode>('overview')
  const [preset, setPreset] = useState<PeriodPreset>('all')
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')

  // Filtros adicionales
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('')
  const [selectedCustomer, setSelectedCustomer] = useState<string>('')
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [selectedStage, setSelectedStage] = useState<string>('')

  // Búsqueda en tablas detalladas
  const [scheduleSearch, setScheduleSearch] = useState('')
  const [modelSearch, setModelSearch] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')

  // Estados de carga y datos
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [data, setData] = useState<ProductionAnalyticsReport | null>(null)
  const [hoveredWeek, setHoveredWeek] = useState<any | null>(null)

  // Modal de impresión ejecutiva
  const [showPrintModal, setShowPrintModal] = useState(false)

  function computeDatesForPreset(p: PeriodPreset): { start?: string; end?: string } {
    const now = new Date()
    const todayStr = now.toISOString().slice(0, 10)

    if (p === 'all') return {}
    if (p === 'year_2026') return { start: '2026-01-01', end: '2026-12-31' }
    if (p === 'year_2025') return { start: '2025-01-01', end: '2025-12-31' }
    if (p === 'last_12m') {
      const d = new Date(now)
      d.setFullYear(d.getFullYear() - 1)
      return { start: d.toISOString().slice(0, 10), end: todayStr }
    }
    if (p === 'last_6m') {
      const d = new Date(now)
      d.setMonth(d.getMonth() - 6)
      return { start: d.toISOString().slice(0, 10), end: todayStr }
    }
    if (p === 'last_90d') {
      const d = new Date(now)
      d.setDate(d.getDate() - 90)
      return { start: d.toISOString().slice(0, 10), end: todayStr }
    }
    if (p === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
      return { start: firstDay.toISOString().slice(0, 10), end: todayStr }
    }
    return { start: startDate || undefined, end: endDate || undefined }
  }

  async function loadAnalytics(overrides?: {
    start?: string
    end?: string
    sched?: string
    cust?: string
    mod?: string
    stg?: string
  }) {
    setLoading(true)
    setError('')
    try {
      const effStart = overrides?.start !== undefined ? overrides.start : startDate || undefined
      const effEnd = overrides?.end !== undefined ? overrides.end : endDate || undefined
      const effSched = overrides?.sched !== undefined ? overrides.sched : selectedScheduleId || undefined
      const effCust = overrides?.cust !== undefined ? overrides.cust : selectedCustomer || undefined
      const effMod = overrides?.mod !== undefined ? overrides.mod : selectedModel || undefined
      const effStg = overrides?.stg !== undefined ? overrides.stg : selectedStage || undefined

      const rep = await window.posApi.production.analytics({
        tenantId: activeTenantId,
        startDate: effStart,
        endDate: effEnd,
        scheduleId: effSched,
        customerName: effCust,
        modelo: effMod,
        stage: effStg
      })
      setData(rep)
    } catch (err: any) {
      console.error('Error loading production analytics:', err)
      setError(err?.message || 'Error al consultar la analítica de producción.')
    } finally {
      setLoading(false)
    }
  }

  function handlePresetChange(newPreset: PeriodPreset) {
    setPreset(newPreset)
    if (newPreset === 'custom') return
    const { start, end } = computeDatesForPreset(newPreset)
    setStartDate(start || '')
    setEndDate(end || '')
    void loadAnalytics({ start, end })
  }

  function handleClearFilters() {
    setPreset('all')
    setStartDate('')
    setEndDate('')
    setSelectedScheduleId('')
    setSelectedCustomer('')
    setSelectedModel('')
    setSelectedStage('')
    void loadAnalytics({
      start: '',
      end: '',
      sched: '',
      cust: '',
      mod: '',
      stg: ''
    })
  }

  useEffect(() => {
    void loadAnalytics()
  }, [activeTenantId])

  // Auto ocultar avisos después de 5 segundos
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(t)
  }, [notice])

  const maxWeeklyPairs = useMemo(() => {
    if (!data?.weeklyVolume || data.weeklyVolume.length === 0) return 1
    return Math.max(...data.weeklyVolume.map((w) => w.pairsCount), 1)
  }, [data])

  const maxTallaPairs = useMemo(() => {
    if (!data?.sizeCurve || data.sizeCurve.length === 0) return 1
    return Math.max(...data.sizeCurve.map((t) => t.pairsCount), 1)
  }, [data])

  // Filtrado reactivo en tablas completas
  const filteredSchedules = useMemo(() => {
    const list = data?.detailedSchedules || []
    if (!scheduleSearch.trim()) return list
    const q = scheduleSearch.toLowerCase()
    return list.filter(
      (s) =>
        s.weekCode.toLowerCase().includes(q) ||
        s.label.toLowerCase().includes(q) ||
        (s.startDate && s.startDate.includes(q))
    )
  }, [data?.detailedSchedules, scheduleSearch])

  const filteredModels = useMemo(() => {
    const list = data?.allModels || data?.topModels || []
    if (!modelSearch.trim()) return list
    const q = modelSearch.toLowerCase()
    return list.filter(
      (m) =>
        m.modelo.toLowerCase().includes(q) ||
        m.estilo.toLowerCase().includes(q) ||
        m.color.toLowerCase().includes(q) ||
        m.materialCorte.toLowerCase().includes(q)
    )
  }, [data?.allModels, data?.topModels, modelSearch])

  const filteredCustomers = useMemo(() => {
    const list = data?.allCustomers || data?.topCustomers || []
    if (!customerSearch.trim()) return list
    const q = customerSearch.toLowerCase()
    return list.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        (c.city && c.city.toLowerCase().includes(q))
    )
  }, [data?.allCustomers, data?.topCustomers, customerSearch])

  const topModels = useMemo(() => data?.topModels || [], [data?.topModels])
  const topCustomers = useMemo(() => data?.topCustomers || [], [data?.topCustomers])
  const sizeCurveRows = useMemo(() => data?.sizeCurve || [], [data?.sizeCurve])

  const {
    groupBy: topModelGroupBy,
    changeGroupBy: changeTopModelGroupBy,
    groupedRows: topModelRows,
    toggleGroup: toggleTopModelGroup
  } = useTableGrouping(topModels, ANALYTICS_TOP_MODEL_GROUP_OPTIONS, (row) => row.totalPairs || 0)

  const {
    groupBy: topCustomerGroupBy,
    changeGroupBy: changeTopCustomerGroupBy,
    groupedRows: topCustomerRows,
    toggleGroup: toggleTopCustomerGroup
  } = useTableGrouping(topCustomers, ANALYTICS_TOP_CUSTOMER_GROUP_OPTIONS, (row) => row.totalPairs || 0)

  const {
    groupBy: scheduleGroupBy,
    changeGroupBy: changeScheduleGroupBy,
    groupedRows: scheduleRows,
    toggleGroup: toggleScheduleGroup
  } = useTableGrouping(filteredSchedules, ANALYTICS_SCHEDULE_GROUP_OPTIONS, (row) => row.pairsCount || 0)

  const {
    groupBy: modelGroupBy,
    changeGroupBy: changeModelGroupBy,
    groupedRows: modelRows,
    toggleGroup: toggleModelGroup
  } = useTableGrouping(filteredModels, ANALYTICS_MODEL_GROUP_OPTIONS, (row) => row.totalPairs || 0)

  const {
    groupBy: customerGroupBy,
    changeGroupBy: changeCustomerGroupBy,
    groupedRows: customerRows,
    toggleGroup: toggleCustomerGroup
  } = useTableGrouping(filteredCustomers, ANALYTICS_CUSTOMER_GROUP_OPTIONS, (row) => row.totalPairs || 0)

  const {
    groupBy: sizeGroupBy,
    changeGroupBy: changeSizeGroupBy,
    groupedRows: sizeRows,
    toggleGroup: toggleSizeGroup
  } = useTableGrouping(sizeCurveRows, ANALYTICS_SIZE_GROUP_OPTIONS, (row) => row.pairsCount || 0)

  // =========================================================================
  // EXPORTACIÓN A EXCEL / CSV CONSOLIDADO
  // =========================================================================
  async function handleExportCsv() {
    if (!data) return
    setExporting(true)
    setError('')
    try {
      const lines: string[] = []
      const sep = ','
      const q = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`

      const now = new Date()
      const nowStr = now.toLocaleString('es-MX')

      // Encabezado
      lines.push(`REPORTE CONSOLIDADO DE ANALÍTICA Y PRODUCCIÓN — ${companyName.toUpperCase()}`)
      lines.push(`Fecha de Emisión: ${q(nowStr)},Período: ${q(data.period.label)}`)
      lines.push(
        `Filtros Aplicados: Semana: ${q(selectedScheduleId || 'Todas')}, Cliente: ${q(
          selectedCustomer || 'Todos'
        )}, Modelo: ${q(selectedModel || 'Todos')}, Etapa: ${q(selectedStage || 'Todas')}`
      )
      lines.push('')

      // 1. Resumen Ejecutivo (KPIs)
      lines.push('--- 1. RESUMEN EJECUTIVO DE PLANTA ---')
      lines.push('Indicador,Valor,Unidad / Nota')
      lines.push(`Total Pares Producidos,${data.summary.totalPairs},Pares acumulados`)
      lines.push(`Total Lotes de Calzado,${data.summary.totalLotes},Lotes oficiales`)
      lines.push(`Tarjetas Viajeras de Producción,${data.summary.totalCards},Tarjetas emitidas`)
      lines.push(`Modelos y Estilos Únicos,${data.summary.uniqueModels},Variedades`)
      lines.push(`Clientes Atendidos,${data.summary.uniqueCustomers},Clientes mayoristas`)
      lines.push(`Pares Terminados en Almacén PT,${data.metrics?.completedPairs || 0},Pares en Almacén`)
      lines.push(`Pares en Proceso (WIP),${data.metrics?.inProgressPairs || 0},Pares en línea de producción`)
      lines.push(`Tasa de Terminado Global,${data.summary.completionRatePercent}%,Porcentaje tarjetas concluidas`)
      lines.push(`Promedio Pares por Semana,${data.metrics?.avgPairsPerWeek || 0},Ritmo semanal promedio`)
      lines.push(`Promedio Pares por Lote,${data.metrics?.avgPairsPerLote || 0},Tamaño medio de lote`)
      lines.push('')

      // 2. Avance en Piso por Departamento
      lines.push('--- 2. AVANCE EN PISO DE PRODUCCIÓN POR DEPARTAMENTO ---')
      lines.push('Departamento / Etapa,Tarjetas,Pares,% del Total')
      for (const st of data.byStage) {
        lines.push(`${q(st.label)},${st.cardsCount},${st.pairsCount},${st.percent}%`)
      }
      lines.push('')

      // 3. Desglose Semanal de Producción
      lines.push('--- 3. DESGLOSE SEMANAL DE PRODUCCIÓN (VOLUMEN EN PARES) ---')
      lines.push('Código Semana,Descripción / Periodo,Año,Tarjetas,Lotes,Pares,% Avance Terminado')
      const schedList = data.detailedSchedules || data.weeklyVolume || []
      for (const w of schedList) {
        const comp = (w as any).completionPercent !== undefined ? `${(w as any).completionPercent}%` : '—'
        lines.push(`${q(w.weekCode)},${q(w.label)},${w.year},${w.cardsCount},${w.lotesCount},${w.pairsCount},${comp}`)
      }
      lines.push('')

      // 4. Ranking de Modelos Más Producidos
      lines.push('--- 4. CATÁLOGO Y RANKING DE MODELOS MÁS PRODUCIDOS ---')
      lines.push('Modelo,Estilo,Color,Material de Corte,Tarjetas,Lotes,Pares Producidos,% del Total')
      const modelsList = data.allModels || data.topModels || []
      for (const m of modelsList) {
        lines.push(
          `${q(m.modelo)},${q(m.estilo)},${q(m.color)},${q(m.materialCorte)},${m.cardsCount},${m.totalLotes},${m.totalPairs},${m.percentOfTotal}%`
        )
      }
      lines.push('')

      // 5. Concentrado de Clientes y Destinos
      lines.push('--- 5. CONCENTRADO DE CLIENTES Y DESTINOS ---')
      lines.push('Cliente,Ciudad / Plaza,Tarjetas,Lotes,Pares Producidos,% del Total')
      const custList = data.allCustomers || data.topCustomers || []
      for (const c of custList) {
        lines.push(`${q(c.customerName)},${q(c.city || '—')},${c.cardsCount},${c.totalLotes},${c.totalPairs},${c.percentOfTotal}%`)
      }
      lines.push('')

      // 6. Distribución de Materiales de Corte
      lines.push('--- 6. MATERIALES DE CORTE UTILIZADOS (PIELES Y SINTÉTICOS) ---')
      lines.push('Material / Piel,Tarjetas,Pares Producidos,% del Total')
      for (const mc of data.byMaterialCorte) {
        lines.push(`${q(mc.material)},${mc.cardsCount},${mc.totalPairs},${mc.percentOfTotal}%`)
      }
      lines.push('')

      // 7. Curva de Tallas
      lines.push('--- 7. HISTOGRAMA DE CURVA DE TALLAS (PUNTOS DE CALZADO) ---')
      lines.push('Talla / Punto,Pares Producidos,% del Total')
      for (const tc of data.sizeCurve) {
        lines.push(`${q(tc.talla)},${tc.pairsCount},${tc.percentOfTotal}%`)
      }

      const csvContent = lines.join('\r\n')
      const cleanCompany = companyName.replace(/[^a-zA-Z0-9]/g, '_')
      const filename = `Reporte_Analitica_Produccion_${cleanCompany}_${now.toISOString().slice(0, 10)}.csv`

      // Intentar guardar mediante diálogo nativo de Electron
      let saved = false
      if (window.posApi?.exportData?.saveCsv) {
        try {
          const res = await window.posApi.exportData.saveCsv({
            filename,
            csv: csvContent,
            title: 'Guardar Reporte de Analítica en Excel / CSV'
          })
          if (res?.ok) {
            setNotice(`¡Reporte exportado exitosamente en: ${res.path}!`)
            saved = true
          } else if (res?.canceled) {
            saved = true // Usuario canceló explícitamente
          }
        } catch {
          saved = false
        }
      }

      // Fallback a descarga automática directa vía Blob si no está en desktop IPC
      if (!saved) {
        const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.setAttribute('download', filename)
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        setNotice('¡Archivo CSV descargado correctamente!')
      }
    } catch (e: any) {
      console.error('Error al exportar reporte:', e)
      setError('Error al generar la exportación a Excel / CSV.')
    } finally {
      setExporting(false)
    }
  }

  // =========================================================================
  // IMPRESIÓN DEL REPORTE EJECUTIVO
  // =========================================================================
  function handleOpenPrint() {
    setShowPrintModal(true)
  }

  function handleTriggerNativePrint() {
    window.print()
  }

  return (
    <div className="space-y-3.5 pt-1 font-sans">
      {/* NOTIFICACIONES Y AVISOS */}
      {notice && (
        <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs rounded-md flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
            <span className="font-medium">{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-emerald-600 hover:text-emerald-800 dark:hover:text-emerald-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-700 text-red-800 dark:text-red-200 text-xs rounded-md flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <X size={16} className="text-red-600 dark:text-red-400" />
            <span className="font-medium">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-red-600 hover:text-red-800 dark:hover:text-red-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* BARRA DE HERRAMIENTAS, FILTROS Y BOTONES DE EXPORTACIÓN */}
      <div className="erp-groupbox !mb-0">
        <div className="erp-groupbox-header flex-wrap gap-2.5 justify-between items-center">
          <div className="flex items-center gap-2">
            <BarChart3 size={17} className="text-orange-500" />
            <span className="font-extrabold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Analítica de Planta y Control de Volúmenes Físicos
            </span>
            <span className="text-[10px] bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300 font-mono font-bold px-2 py-0.5 rounded border border-orange-200 dark:border-orange-800">
              {companyName.toUpperCase()}
            </span>
          </div>

          {/* BOTONERA PRINCIPAL DE REPORTES (EXPORTAR E IMPRIMIR) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={loading || exporting || !data}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              title="Exportar archivo consolidado compatible con Microsoft Excel"
            >
              <FileSpreadsheet size={14} />
              <span>{exporting ? 'Generando...' : 'Exportar Excel (CSV)'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenPrint}
              disabled={loading || !data}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 dark:bg-slate-200 dark:hover:bg-white text-white dark:text-slate-900 font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              title="Vista previa e impresión formal del reporte ejecutivo en papel o PDF"
            >
              <Printer size={14} />
              <span>Imprimir Reporte</span>
            </button>

            <button
              type="button"
              onClick={() => void loadAnalytics()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
              title="Recalcular métricas"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin text-orange-500' : ''} />
              <span className="hidden sm:inline">{loading ? 'Cargando...' : 'Actualizar'}</span>
            </button>
          </div>
        </div>

        {/* FILTROS EN CUADRÍCULA */}
        <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
            {/* 1. Periodo Predefinido */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                Periodo Predefinido:
              </label>
              <select
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value as PeriodPreset)}
                className="erp-select !h-8 !text-xs font-semibold w-full"
              >
                <option value="all">⭐ Histórico Completo</option>
                <option value="year_2026">Año 2026 (Semanal)</option>
                <option value="year_2025">Año 2025</option>
                <option value="last_12m">Últimos 12 Meses</option>
                <option value="last_6m">Últimos 6 Meses</option>
                <option value="last_90d">Últimos 90 Días</option>
                <option value="this_month">Este Mes</option>
                <option value="custom">📅 Rango Personalizado...</option>
              </select>
            </div>

            {/* 2. Fecha Desde */}
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Fecha Desde:</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value)
                  setPreset('custom')
                }}
                className="erp-input !h-8 !py-0 !text-xs font-mono w-full"
              />
            </div>

            {/* 3. Fecha Hasta */}
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Fecha Hasta:</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value)
                  setPreset('custom')
                }}
                className="erp-input !h-8 !py-0 !text-xs font-mono w-full"
              />
            </div>

            {/* 4. Filtrar por Semana Específica */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                Semana de Producción:
              </label>
              <select
                value={selectedScheduleId}
                onChange={(e) => {
                  setSelectedScheduleId(e.target.value)
                  void loadAnalytics({ sched: e.target.value })
                }}
                className="erp-select !h-8 !text-xs w-full font-mono"
              >
                <option value="">Todas las Semanas (55)</option>
                {(data?.availableFilters?.schedules || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.weekCode} - {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. Filtrar por Cliente */}
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                Cliente Mayorista:
              </label>
              <select
                value={selectedCustomer}
                onChange={(e) => {
                  setSelectedCustomer(e.target.value)
                  void loadAnalytics({ cust: e.target.value })
                }}
                className="erp-select !h-8 !text-xs w-full"
              >
                <option value="">Todos los Clientes</option>
                {(data?.availableFilters?.customers || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* 6. Botones de Acción de Filtro */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                disabled={loading}
                className="erp-btn erp-btn-primary !h-8 !px-3 !text-xs font-bold flex-1 cursor-pointer"
              >
                <Filter size={12} />
                <span>Filtrar</span>
              </button>
              {(selectedScheduleId || selectedCustomer || selectedModel || selectedStage || preset !== 'all') && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="erp-btn erp-btn-secondary !h-8 !px-2.5 !text-xs text-ink-soft hover:text-ink cursor-pointer"
                  title="Restablecer todos los filtros"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* ETIQUETA INFORMATIVA DEL FILTRO ACTIVO */}
          <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono text-slate-500">
            <div>
              <span>Periodo activo: </span>
              <strong className="text-slate-800 dark:text-slate-200">
                {data?.period?.label || 'Histórico Completo'}
              </strong>
              {selectedScheduleId && (
                <span className="ml-2 text-orange-600 dark:text-orange-400 font-bold">
                  • Semana: {data?.availableFilters?.schedules.find((s) => s.id === selectedScheduleId)?.weekCode}
                </span>
              )}
              {selectedCustomer && (
                <span className="ml-2 text-sky-600 dark:text-sky-400 font-bold">
                  • Cliente: {selectedCustomer}
                </span>
              )}
            </div>
            <div>
              Mostrando métricas calculadas sobre{' '}
              <strong className="text-slate-900 dark:text-slate-100 font-bold">
                {data?.summary?.totalPairs?.toLocaleString() || 0} pares
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* SUB-PESTAÑAS DE NAVEGACIÓN ANALÍTICA */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-300 dark:border-slate-700 pb-0.5">
        <button
          type="button"
          onClick={() => setViewMode('overview')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer ${
            viewMode === 'overview'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <BarChart3 size={14} />
          <span>Tablero General & KPIs</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('schedules')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer ${
            viewMode === 'schedules'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <Calendar size={14} />
          <span>Detalle por Semanas ({data?.detailedSchedules?.length || data?.weeklyVolume?.length || 0})</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('models')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer ${
            viewMode === 'models'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <Footprints size={14} />
          <span>Ranking de Modelos ({data?.allModels?.length || data?.topModels?.length || 0})</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('customers')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer ${
            viewMode === 'customers'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <Building2 size={14} />
          <span>Clientes & Plazas ({data?.allCustomers?.length || data?.topCustomers?.length || 0})</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('sizes')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer ${
            viewMode === 'sizes'
              ? 'bg-orange-600 text-white shadow-xs'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <TrendingUp size={14} />
          <span>Curva de Tallas ({data?.sizeCurve?.length || 0} puntos)</span>
        </button>
      </div>

      {/* =====================================================================
          VISTA 1: TABLERO GENERAL (OVERVIEW)
          ===================================================================== */}
      {viewMode === 'overview' && (
        <div className="space-y-3.5">
          {/* TARJETAS DE INDICADORES CLAVE (KPIS EXPANDIDOS) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Total Pares Producidos
              </div>
              <div className="text-xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {data?.summary?.totalPairs?.toLocaleString() || 0}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Volumen físico acumulado</div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Total Lotes
              </div>
              <div className="text-xl font-black font-mono text-sky-600 dark:text-sky-400 mt-1">
                {data?.summary?.totalLotes?.toLocaleString() || 0}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Lotes oficiales de fábrica</div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Tarjetas Emitidas
              </div>
              <div className="text-xl font-black font-mono text-purple-600 dark:text-purple-400 mt-1">
                {data?.summary?.totalCards?.toLocaleString() || 0}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Tarjetas viajeras de piso</div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Modelos Únicos
              </div>
              <div className="text-xl font-black font-mono text-amber-600 dark:text-amber-400 mt-1">
                {data?.summary?.uniqueModels || 0}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Estilos y líneas en planta</div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Clientes Atendidos
              </div>
              <div className="text-xl font-black font-mono text-cyan-600 dark:text-cyan-400 mt-1">
                {data?.summary?.uniqueCustomers || 0}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Compradores mayoristas</div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
              <div className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                Tasa Avance a Terminado
              </div>
              <div className="text-xl font-black font-mono text-slate-800 dark:text-slate-100 mt-1">
                {data?.summary?.completionRatePercent || 0}%
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {data?.summary?.completedCards || 0} de {data?.summary?.totalCards || 0} tarjetas
              </div>
            </div>
          </div>

          {/* FILA DE MÉTRICAS OPERATIVAS ADICIONALES */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Promedio Pares / Semana</div>
                <div className="text-sm font-black font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                  {data?.metrics?.avgPairsPerWeek?.toLocaleString() || 0} p/sem
                </div>
              </div>
              <Calendar size={18} className="text-slate-400" />
            </div>

            <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Promedio Pares / Lote</div>
                <div className="text-sm font-black font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                  {data?.metrics?.avgPairsPerLote || 0} pares
                </div>
              </div>
              <Boxes size={18} className="text-slate-400" />
            </div>

            <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Pares en Proceso (WIP)</div>
                <div className="text-sm font-black font-mono text-orange-600 dark:text-orange-400 mt-0.5">
                  {data?.metrics?.inProgressPairs?.toLocaleString() || 0} pares
                </div>
              </div>
              <Clock size={18} className="text-orange-500" />
            </div>

            <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Pares Concluidos</div>
                <div className="text-sm font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {data?.metrics?.completedPairs?.toLocaleString() || 0} pares
                </div>
              </div>
              <CheckCircle2 size={18} className="text-emerald-500" />
            </div>
          </div>

          {/* GRÁFICO DE BARRAS DINÁMICO: VOLUMEN DE PRODUCCIÓN POR SEMANA */}
          <div className="erp-groupbox">
            <div className="erp-groupbox-header flex justify-between items-center">
              <div className="flex items-center gap-2">
                <TrendingUp size={15} className="text-emerald-500" />
                <span className="font-bold text-xs uppercase tracking-wide">
                  Volumen de Pares Producidos por Semana Laboral
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {data?.weeklyVolume?.length || 0} semanas con actividad
              </div>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 overflow-x-auto">
              {!data?.weeklyVolume || data.weeklyVolume.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400 font-medium">
                  No hay semanas con producción en el periodo seleccionado.
                </div>
              ) : (
                <div>
                  <div className="h-44 flex items-end gap-1.5 min-w-[750px] pb-5 pt-4 px-2 border-b border-slate-200 dark:border-slate-800 relative">
                    {data.weeklyVolume.map((w) => {
                      const barHeightPercent = Math.max(
                        4,
                        Math.round((w.pairsCount / maxWeeklyPairs) * 100)
                      )
                      const isHovered = hoveredWeek?.weekCode === w.weekCode
                      return (
                        <div
                          key={w.weekCode}
                          className="flex-1 flex flex-col items-center justify-end h-full group relative cursor-pointer"
                          onMouseEnter={() => setHoveredWeek(w)}
                          onMouseLeave={() => setHoveredWeek(null)}
                        >
                          {isHovered && (
                            <div className="absolute -top-12 z-20 bg-slate-900 text-white text-[10px] font-mono px-2 py-1 rounded shadow-lg whitespace-nowrap border border-slate-700 pointer-events-none">
                              <div className="font-bold text-amber-300">{w.weekCode}</div>
                              <div>
                                {w.pairsCount.toLocaleString()} pares · {w.cardsCount} tarjetas
                              </div>
                            </div>
                          )}

                          <div className="w-full flex justify-center items-end h-full">
                            <div
                              style={{ height: `${barHeightPercent}%` }}
                              className={`w-full max-w-[28px] rounded-t transition-all ${
                                isHovered
                                  ? 'bg-orange-500 shadow-md'
                                  : 'bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500'
                              }`}
                            />
                          </div>
                          <span className="text-[9px] font-mono font-bold text-slate-600 dark:text-slate-400 mt-1 truncate max-w-[34px]">
                            {w.weekCode.replace('SEM-', 'S')}
                          </span>
                        </div>
                      )
                    })}
                  </div>

                  {hoveredWeek ? (
                    <div className="mt-2 text-xs font-mono text-slate-700 dark:text-slate-300 flex items-center gap-4 bg-slate-100 dark:bg-slate-800/60 p-2 rounded">
                      <span>
                        Semana:{' '}
                        <strong className="text-orange-600 dark:text-orange-400">
                          {hoveredWeek.weekCode}
                        </strong>{' '}
                        ({hoveredWeek.label})
                      </span>
                      <span>
                        Pares: <strong>{hoveredWeek.pairsCount.toLocaleString()}</strong>
                      </span>
                      <span>
                        Lotes: <strong>{hoveredWeek.lotesCount}</strong>
                      </span>
                      <span>
                        Tarjetas: <strong>{hoveredWeek.cardsCount}</strong>
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] text-slate-500 italic">
                      Pasa el cursor sobre cualquier barra para ver el desglose exacto de esa semana.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* AVANCE EN PISO DE PRODUCCIÓN POR DEPARTAMENTOS */}
          <div className="erp-groupbox">
            <div className="erp-groupbox-header flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Layers size={15} className="text-orange-500" />
                <span className="font-bold text-xs uppercase tracking-wide">
                  Avance en Piso de Producción por Departamentos (Pares y Tarjetas)
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">Distribución de línea</span>
            </div>

            <div className="p-3 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {(data?.byStage || []).map((st) => (
                <div
                  key={st.stage}
                  className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40"
                >
                  <div className="flex justify-between items-center text-xs font-bold text-slate-800 dark:text-slate-200">
                    <span>{st.label}</span>
                    <span className="font-mono text-slate-500 text-[11px]">{st.percent}%</span>
                  </div>
                  <div className="w-full bg-slate-200 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden mt-1.5">
                    <div
                      style={{ width: `${Math.min(100, st.percent)}%` }}
                      className={`h-full ${
                        st.stage === 'terminado'
                          ? 'bg-emerald-500'
                          : st.stage === 'programado'
                            ? 'bg-slate-400'
                            : 'bg-orange-500'
                      }`}
                    />
                  </div>
                  <div className="flex justify-between items-center mt-2 text-[11px] font-mono">
                    <span className="text-slate-600 dark:text-slate-400">{st.cardsCount} tarjetas</span>
                    <span className="font-black text-slate-900 dark:text-slate-100">
                      {st.pairsCount.toLocaleString()} pares
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* DOS COLUMNAS: TOP 10 MODELOS Y TOP 10 CLIENTES */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* TOP 10 MODELOS */}
            <div className="erp-groupbox">
              <TableToolbar
                title="Top 10 Modelos Más Producidos"
                icon={<Footprints size={15} />}
                count={topModels.length}
                countLabel="modelos"
                primaryAction={
                  <button
                    type="button"
                    onClick={() => setViewMode('models')}
                    className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors cursor-pointer"
                  >
                    Ver todos ({data?.allModels?.length || 118}) →
                  </button>
                }
                groupBy={topModelGroupBy}
                onGroupByChange={changeTopModelGroupBy}
                groupOptions={ANALYTICS_TOP_MODEL_GROUP_OPTIONS}
              />

              <div className="erp-grid-wrap max-h-72 overflow-y-auto">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="w-6 text-center data-cell-num">#</th>
                      <th className="data-cell-primary">Modelo</th>
                      <th>Estilo</th>
                      <th>Color</th>
                      <th className="text-right data-cell-num">Tarjetas</th>
                      <th className="text-right data-cell-num">Pares</th>
                      <th className="w-16 text-right data-cell-num">% Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topModelRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={7}
                            onToggle={() => toggleTopModelGroup(row.key)}
                            sumLabel="Total Pares"
                          />
                        )
                      }
                      const m = row.row
                      return (
                        <tr key={`${m.modelo}-${m.estilo}-${m.color}-${row.index}`}>
                          <td className="erp-row-num data-cell-num">{row.index + 1}</td>
                          <td className="font-bold text-slate-900 dark:text-slate-100 data-cell-primary">{m.modelo}</td>
                          <td className="font-mono">{m.estilo}</td>
                          <td className="text-slate-700 dark:text-slate-300">{m.color}</td>
                          <td className="text-right font-mono data-cell-num">{m.cardsCount}</td>
                          <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">
                            {m.totalPairs.toLocaleString()}
                          </td>
                          <td className="text-right font-mono text-slate-500 data-cell-num">{m.percentOfTotal}%</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* TOP 10 CLIENTES */}
            <div className="erp-groupbox">
              <TableToolbar
                title="Top 10 Clientes por Volumen Físico"
                icon={<Users size={15} />}
                count={topCustomers.length}
                countLabel="clientes"
                primaryAction={
                  <button
                    type="button"
                    onClick={() => setViewMode('customers')}
                    className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors cursor-pointer"
                  >
                    Ver todos ({data?.allCustomers?.length || 156}) →
                  </button>
                }
                groupBy={topCustomerGroupBy}
                onGroupByChange={changeTopCustomerGroupBy}
                groupOptions={ANALYTICS_TOP_CUSTOMER_GROUP_OPTIONS}
              />

              <div className="erp-grid-wrap max-h-72 overflow-y-auto">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="w-6 text-center data-cell-num">#</th>
                      <th className="data-cell-primary">Cliente</th>
                      <th>Ciudad / Plaza</th>
                      <th className="text-right data-cell-num">Tarjetas</th>
                      <th className="text-right data-cell-num">Lotes</th>
                      <th className="text-right data-cell-num">Pares</th>
                      <th className="w-16 text-right data-cell-num">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topCustomerRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={7}
                            onToggle={() => toggleTopCustomerGroup(row.key)}
                            sumLabel="Total Pares"
                          />
                        )
                      }
                      const c = row.row
                      return (
                        <tr key={`${c.customerName}-${row.index}`}>
                          <td className="erp-row-num data-cell-num">{row.index + 1}</td>
                          <td className="font-bold text-slate-900 dark:text-slate-100 data-cell-primary">{c.customerName}</td>
                          <td className="text-slate-600 dark:text-slate-400">{c.city || '-'}</td>
                          <td className="text-right font-mono data-cell-num">{c.cardsCount}</td>
                          <td className="text-right font-mono data-cell-num">{c.totalLotes}</td>
                          <td className="text-right font-mono font-bold text-sky-700 dark:text-sky-400 data-cell-num">
                            {c.totalPairs.toLocaleString()}
                          </td>
                          <td className="text-right font-mono text-slate-500 data-cell-num">{c.percentOfTotal}%</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          VISTA 2: DETALLE POR SEMANAS (55 SEMANAS COMPLETAS)
          ===================================================================== */}
      {viewMode === 'schedules' && (
        <div className="erp-groupbox">
          <TableToolbar
            title="Desglose y Balance por Semanas de Producción"
            icon={<Calendar size={15} />}
            count={filteredSchedules.length}
            countLabel="semanas"
            search={{
              value: scheduleSearch,
              onChange: setScheduleSearch,
              placeholder: 'Buscar semana o periodo...',
              width: 'w-56'
            }}
            groupBy={scheduleGroupBy}
            onGroupByChange={changeScheduleGroupBy}
            groupOptions={ANALYTICS_SCHEDULE_GROUP_OPTIONS}
          />
          <div className="erp-grid-wrap max-h-[65vh] overflow-y-auto">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th className="w-8 text-center data-cell-num">#</th>
                  <th className="data-cell-primary">Semana</th>
                  <th>Etiqueta / Descripción</th>
                  <th className="data-cell-num">Año</th>
                  <th className="data-cell-date">Rango de Fechas</th>
                  <th className="text-right data-cell-num">Tarjetas</th>
                  <th className="text-right data-cell-num">Lotes</th>
                  <th className="text-right data-cell-num">Total Pares</th>
                  <th className="text-right w-24 data-cell-num">% Terminado</th>
                  <th className="w-20 text-center data-cell-actions">Acción</th>
                </tr>
              </thead>
              <tbody>
                {scheduleRows.map((row) => {
                  if (row.kind === 'group') return (<TableGroupRow key={`group-${row.key}`} group={row} colSpan={10} onToggle={() => toggleScheduleGroup(row.key)} sumLabel="Total Pares" />)
                  const srow = row.row
                  return (
                    <tr key={srow.weekCode}>
                      <td className="erp-row-num data-cell-num">{row.index + 1}</td>
                      <td className="font-bold font-mono text-orange-600 dark:text-orange-400 data-cell-primary">{srow.weekCode}</td>
                      <td className="font-semibold text-slate-800 dark:text-slate-200">{srow.label}</td>
                      <td className="font-mono text-center text-slate-500 data-cell-num">{srow.year}</td>
                      <td className="font-mono text-[11px] text-slate-600 dark:text-slate-400 data-cell-date">{srow.startDate && srow.endDate ? `${srow.startDate} al ${srow.endDate}` : '-'}</td>
                      <td className="text-right font-mono data-cell-num">{srow.cardsCount}</td>
                      <td className="text-right font-mono data-cell-num">{srow.lotesCount}</td>
                      <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">{srow.pairsCount.toLocaleString()}</td>
                      <td className="text-right font-mono data-cell-num"><span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${(srow as any).completionPercent === 100 ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 border-slate-200/70 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'}`}>{(srow as any).completionPercent ?? 0}%</span></td>
                      <td className="text-center data-cell-actions"><button type="button" onClick={() => { setSelectedScheduleId((srow as any).scheduleId || ''); void loadAnalytics({ sched: (srow as any).scheduleId }); setViewMode('overview') }} className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer">Filtrar</button></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">Totales ({filteredSchedules.length} semanas):</td>
                  <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredSchedules.reduce((acc, x) => acc + x.cardsCount, 0).toLocaleString()}</td>
                  <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredSchedules.reduce((acc, x) => acc + x.lotesCount, 0).toLocaleString()}</td>
                  <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">{filteredSchedules.reduce((acc, x) => acc + x.pairsCount, 0).toLocaleString()} pares</td>
                  <td colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          VISTA 3: RANKING DE MODELOS COMPLETO (118 MODELOS)
          ===================================================================== */}
            {viewMode === 'models' && (
        <div className="erp-groupbox">
          <TableToolbar title="Catálogo Completo de Modelos y Participación Físico-Productiva" icon={<Footprints size={15} />} count={filteredModels.length} countLabel="modelos" search={{ value: modelSearch, onChange: setModelSearch, placeholder: 'Buscar modelo, estilo, piel...', width: 'w-56' }} groupBy={modelGroupBy} onGroupByChange={changeModelGroupBy} groupOptions={ANALYTICS_MODEL_GROUP_OPTIONS} />
          <div className="erp-grid-wrap max-h-[65vh] overflow-y-auto">
            <table className="erp-grid">
              <thead><tr><th className="w-8 text-center data-cell-num">#</th><th className="data-cell-primary">Modelo</th><th>Estilo</th><th>Color</th><th>Material / Piel de Corte</th><th className="text-right data-cell-num">Tarjetas</th><th className="text-right data-cell-num">Lotes</th><th className="text-right data-cell-num">Pares Producidos</th><th className="w-20 text-right data-cell-num">% del Total</th><th className="w-20 text-center data-cell-actions">Acción</th></tr></thead>
              <tbody>
                {modelRows.map((row) => {
                  if (row.kind === 'group') return (<TableGroupRow key={`group-${row.key}`} group={row} colSpan={10} onToggle={() => toggleModelGroup(row.key)} sumLabel="Total Pares" />)
                  const m = row.row
                  return (
                    <tr key={`${m.modelo}-${m.estilo}-${m.color}-${row.index}`}>
                      <td className="erp-row-num data-cell-num">{row.index + 1}</td><td className="font-bold text-slate-900 dark:text-slate-100 data-cell-primary">{m.modelo}</td><td className="font-mono text-slate-700 dark:text-slate-300">{m.estilo}</td><td>{m.color}</td><td className="text-slate-600 dark:text-slate-400">{m.materialCorte}</td><td className="text-right font-mono data-cell-num">{m.cardsCount}</td><td className="text-right font-mono data-cell-num">{m.totalLotes}</td><td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">{m.totalPairs.toLocaleString()}</td><td className="text-right font-mono font-bold text-slate-600 dark:text-slate-300 data-cell-num">{m.percentOfTotal}%</td><td className="text-center data-cell-actions"><button type="button" onClick={() => { setSelectedModel(m.modelo); void loadAnalytics({ mod: m.modelo }); setViewMode('overview') }} className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer">Filtrar</button></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot><tr><td colSpan={5} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">Totales ({filteredModels.length} modelos):</td><td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredModels.reduce((acc, x) => acc + x.cardsCount, 0).toLocaleString()}</td><td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredModels.reduce((acc, x) => acc + x.totalLotes, 0).toLocaleString()}</td><td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 data-cell-num">{filteredModels.reduce((acc, x) => acc + x.totalPairs, 0).toLocaleString()} pares</td><td colSpan={2}></td></tr></tfoot>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          VISTA 4: CLIENTES Y DESTINOS (156 CLIENTES)
          ===================================================================== */}
            {viewMode === 'customers' && (
        <div className="erp-groupbox">
          <TableToolbar title="Concentrado de Clientes Mayoristas y Plazas de Destino" icon={<Building2 size={15} />} count={filteredCustomers.length} countLabel="clientes" search={{ value: customerSearch, onChange: setCustomerSearch, placeholder: 'Buscar cliente o ciudad...', width: 'w-56' }} groupBy={customerGroupBy} onGroupByChange={changeCustomerGroupBy} groupOptions={ANALYTICS_CUSTOMER_GROUP_OPTIONS} />
          <div className="erp-grid-wrap max-h-[65vh] overflow-y-auto">
            <table className="erp-grid">
              <thead><tr><th className="w-8 text-center data-cell-num">#</th><th className="data-cell-primary">Nombre del Cliente</th><th>Ciudad / Plaza</th><th className="text-right data-cell-num">Tarjetas</th><th className="text-right data-cell-num">Lotes</th><th className="text-right data-cell-num">Total Pares</th><th className="w-20 text-right data-cell-num">% del Total</th><th className="w-20 text-center data-cell-actions">Acción</th></tr></thead>
              <tbody>
                {customerRows.map((row) => {
                  if (row.kind === 'group') return (<TableGroupRow key={`group-${row.key}`} group={row} colSpan={8} onToggle={() => toggleCustomerGroup(row.key)} sumLabel="Total Pares" />)
                  const c = row.row
                  return (
                    <tr key={`${c.customerName}-${row.index}`}>
                      <td className="erp-row-num data-cell-num">{row.index + 1}</td><td className="font-bold text-slate-900 dark:text-slate-100 data-cell-primary">{c.customerName}</td><td className="text-slate-600 dark:text-slate-400">{c.city || '-'}</td><td className="text-right font-mono data-cell-num">{c.cardsCount}</td><td className="text-right font-mono data-cell-num">{c.totalLotes}</td><td className="text-right font-mono font-bold text-sky-700 dark:text-sky-400 data-cell-num">{c.totalPairs.toLocaleString()}</td><td className="text-right font-mono font-bold text-slate-600 dark:text-slate-300 data-cell-num">{c.percentOfTotal}%</td><td className="text-center data-cell-actions"><button type="button" onClick={() => { setSelectedCustomer(c.customerName); void loadAnalytics({ cust: c.customerName }); setViewMode('overview') }} className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer">Filtrar</button></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot><tr><td colSpan={3} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">Totales ({filteredCustomers.length} clientes):</td><td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredCustomers.reduce((acc, x) => acc + x.cardsCount, 0).toLocaleString()}</td><td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{filteredCustomers.reduce((acc, x) => acc + x.totalLotes, 0).toLocaleString()}</td><td className="text-right font-mono font-bold text-sky-700 dark:text-sky-400 data-cell-num">{filteredCustomers.reduce((acc, x) => acc + x.totalPairs, 0).toLocaleString()} pares</td><td colSpan={2}></td></tr></tfoot>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          VISTA 5: CURVA DE TALLAS COMPLETA
          ===================================================================== */}
      {viewMode === 'sizes' && (
        <div className="erp-groupbox">
          <TableToolbar title="Curva de Tallas y Demanda por Puntos de Calzado (12 al 32)" icon={<TrendingUp size={15} />} count={sizeCurveRows.length} countLabel="puntos" groupBy={sizeGroupBy} onGroupByChange={changeSizeGroupBy} groupOptions={ANALYTICS_SIZE_GROUP_OPTIONS} />
          <div className="p-4 bg-white dark:bg-slate-900 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Histograma visual */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 pb-1 border-b border-slate-200 dark:border-slate-800">
                Histograma de Demanda Física
              </h4>
              <div className="space-y-1.5 max-h-[60vh] overflow-y-auto pr-2">
                {(data?.sizeCurve || []).map((t) => {
                  const widthPercent = Math.max(2, Math.round((t.pairsCount / maxTallaPairs) * 100))
                  return (
                    <div key={t.talla} className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold w-12 text-right text-slate-800 dark:text-slate-200">
                        Punto {t.talla}
                      </span>
                      <div className="flex-1 bg-slate-100 dark:bg-slate-800 h-4 rounded overflow-hidden">
                        <div
                          style={{ width: `${widthPercent}%` }}
                          className="h-full bg-sky-500 hover:bg-sky-400 transition-all rounded"
                        />
                      </div>
                      <span className="font-mono font-bold text-[11px] w-24 text-right text-slate-900 dark:text-slate-100">
                        {t.pairsCount.toLocaleString()} pares
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 w-12 text-right">
                        {t.percentOfTotal}%
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Tabla resumida de tallas */}
            <div className="erp-groupbox">
              <div className="erp-groupbox-header">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Tabla de Distribución Numérica
                  </h4>
                  <p className="text-[11px] text-slate-400 font-normal">
                    Desglose por punto y segmento estimado
                  </p>
                </div>
              </div>
              <div className="erp-grid-wrap max-h-[60vh] overflow-y-auto">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="w-8 text-center data-cell-num">#</th>
                      <th className="data-cell-num">Punto / Talla</th>
                      <th className="text-right data-cell-num">Pares Físicos</th>
                      <th className="text-right data-cell-num">% Participación</th>
                      <th>Segmento Estimado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sizeRows.map((row) => {
                      if (row.kind === 'group') return (<TableGroupRow key={`group-${row.key}`} group={row} colSpan={5} onToggle={() => toggleSizeGroup(row.key)} sumLabel="Total Pares" />)
                      const t = row.row
                      const num = parseFloat(t.talla)
                      const segment = num <= 17.5 ? 'Infantil / Mini' : num <= 21.5 ? 'Juvenil / Escolar' : num <= 25.5 ? 'Dama / Joven' : 'Adulto / Caballero'
                      return (
                        <tr key={t.talla}>
                          <td className="erp-row-num data-cell-num">{row.index + 1}</td>
                          <td className="font-bold font-mono text-sky-700 dark:text-sky-400 data-cell-num">{t.talla}</td>
                          <td className="text-right font-mono font-bold data-cell-num">{t.pairsCount.toLocaleString()}</td>
                          <td className="text-right font-mono text-slate-500 data-cell-num">{t.percentOfTotal}%</td>
                          <td className="text-slate-600 dark:text-slate-400 text-[11px]">{segment}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                        Total Pares:
                      </td>
                      <td className="text-right font-mono font-bold text-sky-700 dark:text-sky-400 data-cell-num">
                        {(data?.sizeCurve || [])
                          .reduce((acc, t) => acc + t.pairsCount, 0)
                          .toLocaleString()}
                      </td>
                      <td colSpan={2}></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL DE VISTA PREVIA E IMPRESIÓN FORMAL DEL REPORTE EJECUTIVO
          ===================================================================== */}
      {showPrintModal && data && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 md:p-6 font-sans">
          <style>{`
            @media print {
              @page {
                size: letter portrait;
                margin: 8mm;
              }
              body * {
                visibility: hidden !important;
              }
              .analytics-print-modal,
              .analytics-print-modal * {
                visibility: visible !important;
              }
              .analytics-print-modal {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
                color: black !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .analytics-no-print {
                display: none !important;
              }
              .print-break-inside-avoid {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            }
          `}</style>

          {/* BARRA SUPERIOR DE ACCIONES (NO SE IMPRIME) */}
          <div className="analytics-no-print max-w-5xl mx-auto mb-4 bg-slate-900 text-white border border-slate-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400">
                <FileSpreadsheet size={22} />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-100">
                  Vista Previa de Reporte Ejecutivo de Producción
                </h3>
                <p className="text-xs text-slate-400">
                  Documento formal listo para imprimir en hoja Carta o guardar como PDF.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTriggerNativePrint}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs transition-colors cursor-pointer shadow-md"
              >
                <Printer size={15} />
                <span>Imprimir / Guardar PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors cursor-pointer"
              >
                <X size={15} />
                <span>Cerrar</span>
              </button>
            </div>
          </div>

          {/* HOJA IMPRIMIBLE EJECUTIVA */}
          <div className="analytics-print-modal max-w-5xl mx-auto bg-white text-black p-8 rounded-lg shadow-2xl border border-slate-300 font-sans text-xs">
            {/* ENCABEZADO CORPORATIVO */}
            <div className="border-b-2 border-black pb-3 mb-4 flex justify-between items-center gap-4">
              <div>
                <h1 className="text-xl font-black uppercase tracking-wider text-black">
                  {companyName.toUpperCase()} — PLANTA DE CALZADO
                </h1>
                <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 mt-0.5">
                  Reporte Ejecutivo de Control y Analítica de Producción
                </h2>
                <div className="text-[10px] text-slate-600 font-mono mt-1">
                  Período Analizado: <strong>{data.period.label}</strong> • Emisión:{' '}
                  {new Date().toLocaleString('es-MX')}
                </div>
              </div>

              <div className="text-right">
                <div className="text-sm font-black text-black uppercase">DIRECCIÓN DE OPERACIONES</div>
                <div className="text-[10px] font-mono text-slate-600">SISTEMA OMNICANAL POS v0.2.5</div>
                <div className="text-[10px] font-bold text-emerald-800 uppercase mt-0.5">
                  Consolidado Oficial 2026
                </div>
              </div>
            </div>

            {/* TABLA COMPACTA DE INDICADORES CLAVE (KPIS) */}
            <div className="mb-4 print-break-inside-avoid">
              <div className="text-[11px] font-black uppercase tracking-wider bg-slate-100 p-1.5 border border-slate-300 text-slate-900 mb-2">
                1. RESUMEN EJECUTIVO Y DESEMPEÑO GLOBAL
              </div>
              <div className="grid grid-cols-4 gap-2">
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Total Pares Físicos</div>
                  <div className="text-base font-black font-mono text-black mt-0.5">
                    {data.summary.totalPairs.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Total Lotes de Fábrica</div>
                  <div className="text-base font-black font-mono text-black mt-0.5">
                    {data.summary.totalLotes.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Tarjetas Emitidas</div>
                  <div className="text-base font-black font-mono text-black mt-0.5">
                    {data.summary.totalCards.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Tasa Avance a Terminado</div>
                  <div className="text-base font-black font-mono text-black mt-0.5">
                    {data.summary.completionRatePercent}%
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 mt-2">
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Pares Terminados PT</div>
                  <div className="text-sm font-black font-mono text-emerald-800 mt-0.5">
                    {(data.metrics?.completedPairs || 0).toLocaleString()} pares
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Pares en Proceso (WIP)</div>
                  <div className="text-sm font-black font-mono text-orange-800 mt-0.5">
                    {(data.metrics?.inProgressPairs || 0).toLocaleString()} pares
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Promedio Pares / Semana</div>
                  <div className="text-sm font-black font-mono text-black mt-0.5">
                    {(data.metrics?.avgPairsPerWeek || 0).toLocaleString()} p/sem
                  </div>
                </div>
                <div className="p-2 border border-slate-300 rounded bg-slate-50">
                  <div className="text-[9px] font-bold text-slate-500 uppercase">Modelos / Clientes</div>
                  <div className="text-sm font-black font-mono text-black mt-0.5">
                    {data.summary.uniqueModels} mod · {data.summary.uniqueCustomers} cli
                  </div>
                </div>
              </div>
            </div>

            {/* AVANCE POR DEPARTAMENTO */}
            <div className="mb-4 print-break-inside-avoid">
              <div className="text-[11px] font-black uppercase tracking-wider bg-slate-100 p-1.5 border border-slate-300 text-slate-900 mb-2">
                2. AVANCE EN PISO DE PRODUCCIÓN POR DEPARTAMENTO
              </div>
              <table className="w-full text-[10px] border border-slate-300">
                <thead>
                  <tr className="bg-slate-200 text-black border-b border-slate-300">
                    <th className="p-1.5 text-left">Departamento</th>
                    <th className="p-1.5 text-right">Tarjetas</th>
                    <th className="p-1.5 text-right">Pares Físicos</th>
                    <th className="p-1.5 text-right">% Participación</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byStage.map((st) => (
                    <tr key={st.stage} className="border-b border-slate-200">
                      <td className="p-1.5 font-bold">{st.label}</td>
                      <td className="p-1.5 text-right font-mono">{st.cardsCount}</td>
                      <td className="p-1.5 text-right font-mono font-bold">{st.pairsCount.toLocaleString()}</td>
                      <td className="p-1.5 text-right font-mono">{st.percent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* DOS COLUMNAS: TOP MODELOS Y TOP CLIENTES */}
            <div className="grid grid-cols-2 gap-4 mb-4 print-break-inside-avoid">
              {/* TOP MODELOS */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider bg-slate-100 p-1 border border-slate-300 text-slate-900 mb-1.5">
                  3. TOP 10 MODELOS POR VOLUMEN
                </div>
                <table className="w-full text-[9px] border border-slate-300">
                  <thead>
                    <tr className="bg-slate-200 text-black border-b border-slate-300">
                      <th className="p-1 text-left">Modelo</th>
                      <th className="p-1 text-left">Estilo</th>
                      <th className="p-1 text-left">Color</th>
                      <th className="p-1 text-right">Pares</th>
                      <th className="p-1 text-right">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topModels.map((m, idx) => (
                      <tr key={idx} className="border-b border-slate-200">
                        <td className="p-1 font-bold">{m.modelo}</td>
                        <td className="p-1 font-mono">{m.estilo}</td>
                        <td className="p-1">{m.color}</td>
                        <td className="p-1 text-right font-mono font-bold">{m.totalPairs.toLocaleString()}</td>
                        <td className="p-1 text-right font-mono">{m.percentOfTotal}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* TOP CLIENTES */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider bg-slate-100 p-1 border border-slate-300 text-slate-900 mb-1.5">
                  4. TOP 10 CLIENTES MAYORISTAS
                </div>
                <table className="w-full text-[9px] border border-slate-300">
                  <thead>
                    <tr className="bg-slate-200 text-black border-b border-slate-300">
                      <th className="p-1 text-left">Cliente</th>
                      <th className="p-1 text-left">Plaza</th>
                      <th className="p-1 text-right">Tarjetas</th>
                      <th className="p-1 text-right">Pares</th>
                      <th className="p-1 text-right">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topCustomers.map((c, idx) => (
                      <tr key={idx} className="border-b border-slate-200">
                        <td className="p-1 font-bold truncate max-w-[140px]">{c.customerName}</td>
                        <td className="p-1 text-slate-600">{c.city || '—'}</td>
                        <td className="p-1 text-right font-mono">{c.cardsCount}</td>
                        <td className="p-1 text-right font-mono font-bold">{c.totalPairs.toLocaleString()}</td>
                        <td className="p-1 text-right font-mono">{c.percentOfTotal}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* CURVA DE TALLAS */}
            <div className="mb-6 print-break-inside-avoid">
              <div className="text-[10px] font-black uppercase tracking-wider bg-slate-100 p-1 border border-slate-300 text-slate-900 mb-1.5">
                5. HISTOGRAMA DE CURVA DE TALLAS
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                {data.sizeCurve.map((t) => (
                  <div key={t.talla} className="p-1 border border-slate-300 rounded text-center bg-slate-50">
                    <div className="text-[9px] font-bold text-slate-600">Punto {t.talla}</div>
                    <div className="text-[10px] font-black font-mono text-black">{t.pairsCount}</div>
                    <div className="text-[8px] font-mono text-slate-500">{t.percentOfTotal}%</div>
                  </div>
                ))}
              </div>
            </div>

            {/* PIE DE FIRMAS DE VALIDACIÓN */}
            <div className="pt-6 border-t-2 border-slate-300 grid grid-cols-3 gap-6 text-center text-[10px] print-break-inside-avoid">
              <div>
                <div className="border-b border-black pb-8 mb-1"></div>
                <div className="font-bold uppercase">Ing. Control de Producción</div>
                <div className="text-slate-500 text-[9px]">Elaboró / Programación</div>
              </div>
              <div>
                <div className="border-b border-black pb-8 mb-1"></div>
                <div className="font-bold uppercase">Jefatura de Planta</div>
                <div className="text-slate-500 text-[9px]">Revisó / Líneas de Ensamble</div>
              </div>
              <div>
                <div className="border-b border-black pb-8 mb-1"></div>
                <div className="font-bold uppercase">Dirección General</div>
                <div className="text-slate-500 text-[9px]">Autorizó / Operaciones</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
