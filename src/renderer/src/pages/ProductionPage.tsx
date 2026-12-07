import { useEffect, useMemo, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Boxes,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Edit3,
  ExternalLink,
  Factory,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Layers,
  PackageCheck,
  PackageMinus,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Search,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDate, money, round2 } from '../lib/helpers'
import { useAuth } from '../app/AuthProvider'
import {
  SIZES_HALF_STEPS_10_TO_32,
  formatShoeSize
} from '../components/purchases/PurchaseOrderPrintSheet'
import { ProductionCardPrintSheet } from '../components/production/ProductionCardPrintSheet'
import { WeeklySchedulePrintSheet } from '../components/production/WeeklySchedulePrintSheet'
import { ProductionAnalyticsTab } from '../components/production/ProductionAnalyticsTab'
import { MaterialDispatchModal } from '../components/production/MaterialDispatchModal'
import { MaterialDispatchPrintModal } from '../components/production/MaterialDispatchPrintModal'
import { SupplierInvoicesSubTab } from '../components/production/SupplierInvoicesSubTab'
import { DepartmentProgressSubTab } from '../components/production/DepartmentProgressSubTab'
import { PiochasSubTab } from '../components/production/PiochasSubTab'
import { PieceworkTab } from '../components/hr/PieceworkTab'
import { ShoeLabel, ShoeLabelData } from '../components/labels/ShoeLabel'
import { LabelRenderer, LabelDataRecord } from '../components/labels/LabelRenderer'
import { LabelElement, LabelTemplateRecord } from '@shared/types/labels.types'
import {
  Alert,
  Button,
  Field,
  Input,
  Modal,
  Select,
  TableGroupRow,
  TableToolbar,
  Textarea,
  useTableColumnManager,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import {
  PRODUCTION_MATERIAL_CATEGORIES,
  generateHalfSizes,
  getDynamicSizesFromItems,
  parsePartialities
} from '@shared/domain/production'
import type {
  ProductionCardRow,
  ProductionDepartmentStage,
  ProductionMaterialCategory,
  ProductionMaterialDispatchRow,
  ProductionMaterialPurchaseRow,
  ProductionMaterialRequirementItem,
  ProductionMaterialRequirementsReport,
  ProductionMaterialRow,
  ProductionMaterialSupplierRow,
  ProductionMaterialUnit,
  ProductionOrderDetail,
  ProductionOrderRow,
  ProductionOrderStatus,
  ProductionScheduleDetail,
  ProductionScheduleRow,
  ProductionStatsSummary,
  ProductionWorkOrderRow
} from '@shared/types/contracts/production.contract'

export { parsePartialities }

type MainTab = 'orders' | 'programming' | 'cards' | 'materials_warehouse' | 'invoices' | 'destajos' | 'progress' | 'piochas' | 'analytics'
type MaterialsSubTab = 'alerts_mrp' | 'inventory' | 'purchases' | 'suppliers' | 'dispatches' | 'invoices'
type SizeBandKey = '12_17' | '18_21' | '22_29' | '12_26' | 'all'

const SIZE_BANDS: Record<SizeBandKey, { label: string; sizes: string[] }> = {
  '12_17': {
    label: 'Infantil (12 al 17½ · Medios Ptos)',
    sizes: generateHalfSizes(12, 17.5)
  },
  '18_21': {
    label: 'Joven (18 al 21½ · Medios Ptos)',
    sizes: generateHalfSizes(18, 21.5)
  },
  '12_26': {
    label: 'Estándar Planta (12 al 26½ · Medios Ptos)',
    sizes: generateHalfSizes(12, 26.5)
  },
  '22_29': {
    label: 'Dama / Caballero (22 al 29½ · Medios Ptos)',
    sizes: generateHalfSizes(22, 29.5)
  },
  all: {
    label: 'Corrida Completa (10 al 32 · Medios Ptos)',
    sizes: SIZES_HALF_STEPS_10_TO_32
  }
}

const ORDER_STATUS_META: Record<
  ProductionOrderStatus,
  { label: string; pillClass: string }
> = {
  pending: {
    label: 'Pendiente programar',
    pillClass:
      'whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70 font-medium'
  },
  partially_scheduled: {
    label: 'Parcialmente programado',
    pillClass:
      'whitespace-nowrap bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70 font-medium'
  },
  scheduled: {
    label: 'Programado (en OP)',
    pillClass:
      'whitespace-nowrap bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70 font-medium'
  },
  in_production: {
    label: 'En producción',
    pillClass:
      'whitespace-nowrap bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70 font-medium'
  },
  completed: {
    label: 'Terminado',
    pillClass:
      'whitespace-nowrap bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70 font-medium'
  },
  cancelled: {
    label: 'Cancelado',
    pillClass:
      'whitespace-nowrap bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70 font-medium'
  }
}

const ORDER_GROUP_OPTIONS: TableGroupOption<ProductionOrderRow>[] = [
  { value: 'customer', label: 'Cliente', key: (order) => order.customerName || 'Sin cliente' },
  {
    value: 'status',
    label: 'Estatus Operativo',
    key: (order) => ORDER_STATUS_META[order.status]?.label || 'Sin estatus'
  },
  {
    value: 'schedule',
    label: 'Semana Asignada',
    key: (order) => order.scheduleLabel || order.scheduleCode || 'Sin semana asignada'
  },
  {
    value: 'priority',
    label: 'Prioridad',
    key: (order) => {
      const priority = order.priority as string
      return priority === 'urgente'
        ? 'Urgente'
        : priority === 'alta'
          ? 'Alta'
          : priority === 'media'
            ? 'Media'
            : 'Normal'
    }
  }
]

const STAGE_META: Record<
  ProductionDepartmentStage,
  { label: string; shortLabel: string; pillClass: string }
> = {
  programado: {
    label: '0. Programado (Listo p/ Corte)',
    shortLabel: '0. Programado',
    pillClass:
      'bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600'
  },
  corte: {
    label: '1. Corte y Suajado',
    shortLabel: '1. Corte',
    pillClass:
      'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950/80 dark:text-sky-200 dark:border-sky-700'
  },
  pespunte: {
    label: '2. Pespunte y Costura',
    shortLabel: '2. Pespunte',
    pillClass:
      'bg-indigo-100 text-indigo-900 border-indigo-400 dark:bg-indigo-950/80 dark:text-indigo-200 dark:border-indigo-700'
  },
  montado: {
    label: '3. Montado de Horma',
    shortLabel: '3. Montado',
    pillClass:
      'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700'
  },
  ensuelado: {
    label: '4. Ensuelado y Pegado',
    shortLabel: '4. Ensuelado',
    pillClass:
      'bg-orange-100 text-orange-900 border-orange-400 dark:bg-orange-950/80 dark:text-orange-200 dark:border-orange-700'
  },
  adorno_empaque: {
    label: '5. Adorno y Empaque',
    shortLabel: '5. Adorno/Emp.',
    pillClass:
      'bg-purple-100 text-purple-900 border-purple-400 dark:bg-purple-950/80 dark:text-purple-200 dark:border-purple-700'
  },
  terminado: {
    label: '✔ Terminado en Planta',
    shortLabel: '✔ Terminado',
    pillClass:
      'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700'
  }
}

export type ProductionStageConfig = {
  id: string
  label: string
  shortLabel: string
  pillClass: string
}

export const DEFAULT_PRODUCTION_STAGES: ProductionStageConfig[] = [
  {
    id: 'programado',
    label: '0. Programado (Listo p/ Corte)',
    shortLabel: '0. Programado',
    pillClass:
      'bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600'
  },
  {
    id: 'corte',
    label: '1. Corte y Suajado',
    shortLabel: '1. Corte',
    pillClass:
      'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950/80 dark:text-sky-200 dark:border-sky-700'
  },
  {
    id: 'pespunte',
    label: '2. Pespunte y Costura',
    shortLabel: '2. Pespunte',
    pillClass:
      'bg-indigo-100 text-indigo-900 border-indigo-400 dark:bg-indigo-950/80 dark:text-indigo-200 dark:border-indigo-700'
  },
  {
    id: 'montado',
    label: '3. Montado de Horma',
    shortLabel: '3. Montado',
    pillClass:
      'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/80 dark:text-amber-200 dark:border-amber-700'
  },
  {
    id: 'ensuelado',
    label: '4. Ensuelado y Pegado',
    shortLabel: '4. Ensuelado',
    pillClass:
      'bg-orange-100 text-orange-900 border-orange-400 dark:bg-orange-950/80 dark:text-orange-200 dark:border-orange-700'
  },
  {
    id: 'adorno_empaque',
    label: '5. Adorno y Empaque',
    shortLabel: '5. Adorno/Emp.',
    pillClass:
      'bg-purple-100 text-purple-900 border-purple-400 dark:bg-purple-950/80 dark:text-purple-200 dark:border-purple-700'
  },
  {
    id: 'terminado',
    label: '✔ Terminado en Planta',
    shortLabel: '✔ Terminado',
    pillClass:
      'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700'
  }
]

export function resolveStageMeta(stageId: string, customStages: ProductionStageConfig[]) {
  const custom = customStages.find((s) => s.id === stageId)
  if (custom) {
    return {
      label: custom.label,
      shortLabel: custom.shortLabel,
      pillClass: custom.pillClass || 'bg-slate-200 text-slate-800 border-slate-400'
    }
  }
  if (STAGE_META[stageId as ProductionDepartmentStage]) {
    return STAGE_META[stageId as ProductionDepartmentStage]
  }
  return {
    label: stageId,
    shortLabel: stageId,
    pillClass: 'bg-slate-200 text-slate-800 border-slate-400'
  }
}

const MATERIAL_CATEGORIES = PRODUCTION_MATERIAL_CATEGORIES

const CORRIDA_PRESETS: {
  label: string
  range: string
  band: SizeBandKey
  tallas: Record<string, string>
}[] = [
  {
    label: '12-14½ (2·2·2·2·2·2 = 12p)',
    range: '12 - 14½',
    band: '12_17',
    tallas: { '12': '2', '12.5': '2', '13': '2', '13.5': '2', '14': '2', '14.5': '2' }
  },
  {
    label: '15-17½ (2·2·2·2·2·2 = 12p)',
    range: '15 - 17½',
    band: '12_17',
    tallas: { '15': '2', '15.5': '2', '16': '2', '16.5': '2', '17': '2', '17.5': '2' }
  },
  {
    label: '18-21½ (1·2·2·2·2·1·1·1 = 12p)',
    range: '18 - 21½',
    band: '18_21',
    tallas: { '18': '1', '18.5': '2', '19': '2', '19.5': '2', '20': '2', '20.5': '1', '21': '1', '21.5': '1' }
  },
  {
    label: '22-26½ (1·1·2·2·2·2·1·1 = 12p)',
    range: '22 - 26½',
    band: '12_26',
    tallas: { '22': '1', '22.5': '1', '23': '2', '23.5': '2', '24': '2', '24.5': '2', '25': '1', '25.5': '1' }
  },
  {
    label: '25-28½ (1·2·2·2·2·1·1·1 = 12p)',
    range: '25 - 28½',
    band: '22_29',
    tallas: { '25': '1', '25.5': '2', '26': '2', '26.5': '2', '27': '2', '27.5': '1', '28': '1', '28.5': '1' }
  }
]

type OrderDraftLine = {
  key: string
  marca: string
  modelo: string
  estilo: string
  color: string
  materialCorte: string
  materialForro: string
  materialSuela: string
  horma: string
  corrida: string
  lotesCount: string
  tallas: Record<string, string>
  unitPrice: string
}

const newOrderDraftLine = (): OrderDraftLine => ({
  key: Math.random().toString(36).slice(2, 9),
  marca: 'Nova Kids',
  modelo: 'Huarache Niño Spiderman',
  estilo: '201',
  color: 'Tira Lona/Spiderman',
  materialCorte: 'Azteca/Negro',
  materialForro: 'Sintético Transpirable',
  materialSuela: 'Ranil',
  horma: 'Infantil-04',
  corrida: '12 - 14',
  lotesCount: '2',
  tallas: { '12': '4', '13': '4', '14': '4' },
  unitPrice: '75'
})

function StatusPill({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={`data-status-pill whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  )
}

export function ProductionPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { can, user, session } = useAuth()
  const canManage = can('production.manage')

  const initialTab = (searchParams.get('tab') as MainTab) || 'orders'
  const [activeTab, setActiveTab] = useState<MainTab>(initialTab)
  const [matSubTab, setMatSubTab] = useState<MaterialsSubTab>(
    searchParams.get('tab') === 'invoices' ? 'invoices' : 'alerts_mrp'
  )
  const [menuSidebarOpen, setMenuSidebarOpen] = useState(false)
  const [headerActionsOpen, setHeaderActionsOpen] = useState(false)

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && menuSidebarOpen) {
        setMenuSidebarOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [menuSidebarOpen])

  const hasMountedRef = useRef(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Datos principales de Producción
  const [stats, setStats] = useState<ProductionStatsSummary | null>(null)
  const [orders, setOrders] = useState<ProductionOrderRow[]>([])
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<ProductionOrderDetail | null>(null)
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')

  // Modal de Programación de Pedido con Detalle Matricial y Folio Manual de Tarjeta
  const [programModalOpen, setProgramModalOpen] = useState(false)
  const [orderToProgram, setOrderToProgram] = useState<ProductionOrderDetail | null>(null)
  const [programScheduleId, setProgramScheduleId] = useState<string>('')
  const [programManualBaseFolio, setProgramManualBaseFolio] = useState<string>('')
  const [programItemFolios, setProgramItemFolios] = useState<Record<string, string>>({})
  const [programSelectedItemIds, setProgramSelectedItemIds] = useState<string[]>([])
  const [programItemNotes, setProgramItemNotes] = useState<Record<string, string>>({})
  const [programNotes, setProgramNotes] = useState<string>('')
  const [programBusy, setProgramBusy] = useState(false)

  // Sub-modal (Input Message) para programar una partida específica solicitando el folio (por default max + 1)
  const [promptItemToSchedule, setPromptItemToSchedule] = useState<any | null>(null)
  const [promptFolioInput, setPromptFolioInput] = useState<string>('')
  const [promptItemNoteInput, setPromptItemNoteInput] = useState<string>('')
  const [promptScheduleId, setPromptScheduleId] = useState<string>('')
  const [promptBusy, setPromptBusy] = useState(false)

  // Modal para Recepción Individual y Parcial de Órdenes de Compra de Insumos
  const [receivePoModalOpen, setReceivePoModalOpen] = useState(false)
  const [poToReceive, setPoToReceive] = useState<ProductionMaterialPurchaseRow | null>(null)
  const [receiveItemQtys, setReceiveItemQtys] = useState<Record<string, number>>({})
  const [receivingPoBusy, setReceivingPoBusy] = useState(false)
  const [schedules, setSchedules] = useState<ProductionScheduleRow[]>([])
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('')
  const [selectedScheduleDetail, setSelectedScheduleDetail] =
    useState<ProductionScheduleDetail | null>(null)
  const [workOrders, setWorkOrders] = useState<ProductionWorkOrderRow[]>([])
  const [cards, setCards] = useState<ProductionCardRow[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [catalogProducts, setCatalogProducts] = useState<any[]>([])

  // Datos del Almacén Independiente de Insumos
  const [materials, setMaterials] = useState<ProductionMaterialRow[]>([])
  const [materialSuppliers, setMaterialSuppliers] = useState<ProductionMaterialSupplierRow[]>([])
  const [materialPurchases, setMaterialPurchases] = useState<ProductionMaterialPurchaseRow[]>([])
  const [materialDispatches, setMaterialDispatches] = useState<ProductionMaterialDispatchRow[]>([])
  const [matDispatchModalOpen, setMatDispatchModalOpen] = useState(false)
  const [selectedDispatchForPrint, setSelectedDispatchForPrint] =
    useState<ProductionMaterialDispatchRow | null>(null)
  const [requirementsReport, setRequirementsReport] =
    useState<ProductionMaterialRequirementsReport | null>(null)

  // Filtros
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('')
  const [orderSearch, setOrderSearch] = useState<string>('')
  const [cardStageFilter, setCardStageFilter] = useState<ProductionDepartmentStage | ''>('')
  const [cardScheduleFilter, setCardScheduleFilter] = useState<string>('CURRENT')
  const [cardStats, setCardStats] = useState<ProductionStatsSummary | null>(null)
  const [cardSearch, setCardSearch] = useState<string>('')
  const [selectedCardIdsForPrint, setSelectedCardIdsForPrint] = useState<string[]>([])
  const [cardPage, setCardPage] = useState<number>(1)
  const [cardPageSize, setCardPageSize] = useState<number>(50)

  // Impresión y Diseños de Etiquetas por Tarjeta
  const [cardLabelsModalOpen, setCardLabelsModalOpen] = useState(false)
  const [selectedCardsForLabels, setSelectedCardsForLabels] = useState<ProductionCardRow[]>([])
  const [labelPrintMode, setLabelPrintMode] = useState<'per_pair' | 'per_card' | 'atado'>('per_pair')
  const [atadoCustomText, setAtadoCustomText] = useState<string>('')
  const [companyPairsPerBox, setCompanyPairsPerBox] = useState<number>(12)
  const [_sizeBand, setSizeBand] = useState<SizeBandKey>('18_21')
  const [labelCopiesPerItem, setLabelCopiesPerItem] = useState<number>(1)
  const [labelTemplates, setLabelTemplates] = useState<LabelTemplateRecord[]>([])
  const [selectedLabelTemplateId, setSelectedLabelTemplateId] = useState<string>(() => {
    try {
      return localStorage.getItem('production_selected_label_template') || 'classic_shoe'
    } catch {
      return 'classic_shoe'
    }
  })

  // Buscador de folio de tarjeta (en Programación Semanal y Tarjetas de Producción)
  const [cardFolioQuery, setCardFolioQuery] = useState<string>('')
  const [folioSearchBusy, setFolioSearchBusy] = useState<boolean>(false)
  const [folioWeekPickerOpen, setFolioWeekPickerOpen] = useState<boolean>(false)
  const [folioWeekOptions, setFolioWeekOptions] = useState<
    {
      scheduleId: string
      weekCode: string
      label: string
      card: ProductionCardRow
    }[]
  >([])
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null)

  // Edición rápida en modal de etiquetas (Modelo, Corte, Color) y filtro por parcialidades
  const [editingCardSpecs, setEditingCardSpecs] = useState<{
    cardId: string
    modelo: string
    materialCorte: string
    color: string
  } | null>(null)
  const [savingCardSpecs, setSavingCardSpecs] = useState<boolean>(false)
  const [labelPartialityFilter, setLabelPartialityFilter] = useState<string>('')

  // Configuración de Departamentos / Etapas de Producción de Planta
  const [configuredStages, setConfiguredStages] = useState<ProductionStageConfig[]>(() => {
    try {
      const stored = localStorage.getItem(`production_stages_${TENANT_ID}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {}
    return DEFAULT_PRODUCTION_STAGES
  })
  const [stagesConfigModalOpen, setStagesConfigModalOpen] = useState<boolean>(false)
  const [stagesFormList, setStagesFormList] = useState<ProductionStageConfig[]>([])

  // Selección múltiple de pedidos o partidas para pasar a Programado -> Orden de Producción Consolidada
  const [selectedOrderIdsForSchedule, setSelectedOrderIdsForSchedule] = useState<string[]>([])
  const [selectedItemIdsForSchedule, setSelectedItemIdsForSchedule] = useState<string[]>([])
  const [assignModalOpen, setAssignModalOpen] = useState(false)
  const [assignTargetScheduleId, setAssignTargetScheduleId] = useState('')
  const [assignWorkOrderTitle, setAssignWorkOrderTitle] = useState('')
  const [assignNotes, setAssignNotes] = useState('')
  const [assignBusy, setAssignBusy] = useState(false)

  // Panel de Hoja de Captura estilo Excel (En línea dentro de Pestaña 1, sin obligar a usar modal)
  const [showExcelOrderCapture, setShowExcelOrderCapture] = useState<boolean>(false)
  // Drawer / Sidebar dentro del modal de pedido para registrar cliente nuevo sin salir
  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false)
  const [quickCustomerForm, setQuickCustomerForm] = useState({
    name: '',
    phone: '',
    city: 'León, Gto.',
    address: '',
    taxId: '',
    notes: '',
    customerTier: 'general' as 'general' | 'wholesale'
  })
  const [savingQuickCustomer, setSavingQuickCustomer] = useState(false)
  const [quickCustomerError, setQuickCustomerError] = useState('')
  const [orderForm, setOrderForm] = useState<{
    id?: string
    orderFolio: string
    customerId: string
    customerName: string
    customerCity: string
    customerPhone: string
    scheduleId: string
    priority: 'normal' | 'alta' | 'urgente'
    promisedDate: string
    notes: string
    lines: OrderDraftLine[]
  }>({
    orderFolio: '',
    customerId: '',
    customerName: '',
    customerCity: 'León, Gto.',
    customerPhone: '',
    scheduleId: '',
    priority: 'normal',
    promisedDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    notes: '',
    lines: [newOrderDraftLine()]
  })
  const [savingOrder, setSavingOrder] = useState(false)

  // Edición rápida de stock en el Almacén de Insumos (estilo celda Excel)
  const [inlineStockEdits, setInlineStockEdits] = useState<Record<string, string>>({})

  // Modal Nueva Semana Laboral
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false)
  const [scheduleForm, setScheduleForm] = useState({
    weekCode: '2026-S47',
    year: '2026',
    weekNumber: '47',
    label: 'Semana 47 · 16 Nov al 21 Nov 2026',
    startDate: '2026-11-16',
    endDate: '2026-11-21',
    capacityPairs: '1200',
    supervisorName: 'Ing. Arturo Mendoza (Jefe de Planta)',
    notes: ''
  })
  const [savingSchedule, setSavingSchedule] = useState(false)

  // =========================================================================
  // GESTORES DE COLUMNAS PERSONALIZABLES Y RELACIONES (+) PARA TODAS LAS TABLAS
  // =========================================================================

  // 1. Tabla de Pedidos
  const ordersColMgr = useTableColumnManager({
    tableId: 'prod_orders',
    tableName: 'Cartera de Pedidos',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'select', label: 'Seleccionar', category: 'base', locked: true, defaultVisible: true },
      { id: 'folio', label: 'Folio / Cliente', category: 'base', defaultVisible: true },
      { id: 'city', label: 'Ciudad / Destino', category: 'base', defaultVisible: true },
      { id: 'priority', label: 'Prioridad', category: 'base', defaultVisible: true },
      { id: 'promisedDate', label: 'Fecha Promesa', category: 'base', defaultVisible: true },
      { id: 'schedule', label: 'Semana Asignada', category: 'base', defaultVisible: true },
      { id: 'lotes', label: 'Lotes', category: 'base', defaultVisible: true },
      { id: 'totalPairs', label: 'Total Pares', category: 'base', defaultVisible: true },
      { id: 'cards', label: 'Tarjetas', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estatus Operativo', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_phone', label: 'Teléfono / WhatsApp', category: 'relation', relationTable: 'Clientes', description: 'Número de contacto directo del cliente' },
      { id: 'rel_total_amount', label: 'Importe Total ($)', category: 'relation', relationTable: 'Ventas & Facturación', description: 'Valuación monetaria total del pedido' },
      { id: 'rel_created_at', label: 'Fecha de Captura', category: 'relation', relationTable: 'Auditoría', description: 'Fecha y hora en que se ingresó al sistema' },
      { id: 'rel_notes', label: 'Notas / Observaciones', category: 'relation', relationTable: 'Instrucciones Especiales', description: 'Indicaciones particulares de fabricación' },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 2. Tabla de Programación Semanal OP
  const progColMgr = useTableColumnManager({
    tableId: 'prod_programming',
    tableName: 'Programación Semanal OP',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'customer', label: 'Cliente', category: 'base', defaultVisible: true },
      { id: 'model', label: 'Modelo', category: 'base', defaultVisible: true },
      { id: 'corte', label: 'Piel (Corte)', category: 'base', defaultVisible: true },
      { id: 'color', label: 'Color', category: 'base', defaultVisible: true },
      { id: 'folio', label: 'Folio (Tarjeta)', category: 'base', defaultVisible: true },
      { id: 'sizes', label: 'Corrida de Puntos (Tallas)', category: 'base', defaultVisible: true },
      { id: 'totalPairs', label: 'Total Pares', category: 'base', defaultVisible: true },
      { id: 'stage', label: 'Área Actual', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_order_folio', label: 'Pedido Origen', category: 'relation', relationTable: 'Cartera Pedidos', description: 'Folio de venta de donde proviene la OP' },
      { id: 'rel_priority', label: 'Prioridad', category: 'relation', relationTable: 'Cartera Pedidos', description: 'Nivel de urgencia asignado al pedido' },
      { id: 'rel_promised_date', label: 'Fecha Promesa Entrega', category: 'relation', relationTable: 'Cartera Pedidos', description: 'Fecha de entrega comprometida con el cliente' },
      { id: 'rel_forro', label: 'Material Forro', category: 'relation', relationTable: 'Fichas Técnicas (BOM)', description: 'Tipo de forro especificado' },
      { id: 'rel_suela', label: 'Material Suela', category: 'relation', relationTable: 'Fichas Técnicas (BOM)', description: 'Tipo de suela o piso a montar' },
      { id: 'rel_barcode', label: 'Código de Barras / QR', category: 'relation', relationTable: 'Trazabilidad', description: 'Código único para lectura en planta' },
      { id: 'actions', label: 'Imprimir', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 3. Tabla de Tarjetas Viajeras y Lotes
  const cardsColMgr = useTableColumnManager({
    tableId: 'prod_cards',
    tableName: 'Tarjetas Viajeras y Lotes',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'select', label: 'Seleccionar', category: 'base', locked: true, defaultVisible: true },
      { id: 'folio', label: 'Folio Tarjeta', category: 'base', defaultVisible: true },
      { id: 'schedule', label: 'Semana / OP', category: 'base', defaultVisible: true },
      { id: 'model', label: 'Estilo / Modelo / Color', category: 'base', defaultVisible: true },
      { id: 'materials', label: 'Materiales (Corte / Forro / Suela)', category: 'base', defaultVisible: true },
      { id: 'customer', label: 'Clientes / Pedidos', category: 'base', defaultVisible: true },
      { id: 'lotes', label: 'Lotes', category: 'base', defaultVisible: true },
      { id: 'pairs', label: 'Pares', category: 'base', defaultVisible: true },
      { id: 'sizes', label: 'Puntos (Tallas)', category: 'base', defaultVisible: true },
      { id: 'stage', label: 'Departamento Actual', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_barcode', label: 'Código de Barras', category: 'relation', relationTable: 'Trazabilidad', description: 'Código de barra impreso en tarjeta' },
      { id: 'rel_city', label: 'Plaza / Destino', category: 'relation', relationTable: 'Clientes', description: 'Ciudad donde se enviará el producto terminado' },
      { id: 'rel_priority', label: 'Prioridad de Entrega', category: 'relation', relationTable: 'Pedidos', description: 'Nivel de urgencia' },
      { id: 'rel_horma', label: 'Tipo de Horma', category: 'relation', relationTable: 'Fichas Técnicas (BOM)', description: 'Horma de montaje asignada' },
      { id: 'rel_last_printed', label: 'Última Impresión', category: 'relation', relationTable: 'Auditoría', description: 'Fecha y número de reimpresiones' },
      { id: 'actions', label: 'Avance / Impresión', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 4. Tabla de Faltantes MRP
  const mrpColMgr = useTableColumnManager({
    tableId: 'prod_mrp_shortages',
    tableName: 'Faltantes y Alertas MRP',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Código', category: 'base', defaultVisible: true },
      { id: 'name', label: 'Insumo / Material Requerido', category: 'base', defaultVisible: true },
      { id: 'demandedBy', label: 'Modelos que lo Demandan', category: 'base', defaultVisible: true },
      { id: 'yieldPerPair', label: 'Consumo/Par', category: 'base', defaultVisible: true },
      { id: 'demanded', label: 'Demanda Prod.', category: 'base', defaultVisible: true },
      { id: 'stock', label: 'Stock Almacén', category: 'base', defaultVisible: true },
      { id: 'inPo', label: 'En OC', category: 'base', defaultVisible: true },
      { id: 'shortage', label: 'Faltante Neto', category: 'base', defaultVisible: true },
      { id: 'suggested', label: 'Sugerido Comprar', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Diagnóstico de Abasto', category: 'base', defaultVisible: true },
      { id: 'supplier', label: 'Proveedor Asignado', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_supplier_phone', label: 'Teléfono Contacto', category: 'relation', relationTable: 'Proveedores', description: 'Teléfono del proveedor sugerido' },
      { id: 'rel_lead_time', label: 'Tiempo de Entrega', category: 'relation', relationTable: 'Proveedores', description: 'Días promedio de entrega del insumo' },
      { id: 'rel_est_cost', label: 'Costo Estimado Compra ($)', category: 'relation', relationTable: 'Compras & Finanzas', description: 'Inversión estimada para cubrir el faltante' },
      { id: 'actions', label: 'Acción', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 5. Tabla de Inventario de Insumos
  const invColMgr = useTableColumnManager({
    tableId: 'prod_inventory',
    tableName: 'Catálogo e Inventario de Insumos',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Código', category: 'base', defaultVisible: true },
      { id: 'name', label: 'Nombre del Insumo', category: 'base', defaultVisible: true },
      { id: 'category', label: 'Categoría', category: 'base', defaultVisible: true },
      { id: 'location', label: 'Ubicación Almacén', category: 'base', defaultVisible: true },
      { id: 'yieldPerPair', label: 'Rendimiento/Par', category: 'base', defaultVisible: true },
      { id: 'costUnit', label: 'Costo Unit.', category: 'base', defaultVisible: true },
      { id: 'stockOnHand', label: 'Existencia Actual', category: 'base', defaultVisible: true },
      { id: 'reorder', label: 'Punto Reorden', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estado', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_supplier_name', label: 'Proveedor Principal', category: 'relation', relationTable: 'Proveedores', description: 'Proveedor predeterminado del material' },
      { id: 'rel_supplier_phone', label: 'Teléfono Proveedor', category: 'relation', relationTable: 'Proveedores', description: 'Contacto para reorden' },
      { id: 'rel_total_value', label: 'Valor Total Stock ($)', category: 'relation', relationTable: 'Finanzas & Inventario', description: 'Existencia × Costo Unitario' },
      { id: 'rel_min_stock', label: 'Stock Mínimo', category: 'relation', relationTable: 'Parámetros MRP', description: 'Nivel crítico de seguridad' },
      { id: 'actions', label: 'Ajuste Rápido', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 6. Tabla de Órdenes de Compra
  const purchasesColMgr = useTableColumnManager({
    tableId: 'prod_purchases',
    tableName: 'Órdenes de Compra de Insumos',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'folio', label: 'Folio OC Insumos', category: 'base', defaultVisible: true },
      { id: 'supplier', label: 'Proveedor de Insumos', category: 'base', defaultVisible: true },
      { id: 'items', label: 'Partidas de Materiales', category: 'base', defaultVisible: true },
      { id: 'dates', label: 'Fecha Esperada / Recepción', category: 'base', defaultVisible: true },
      { id: 'total', label: 'Importe Total', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estatus', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_phone', label: 'Teléfono Proveedor', category: 'relation', relationTable: 'Proveedores', description: 'Teléfono de contacto' },
      { id: 'rel_subtotal', label: 'Subtotal antes de IVA', category: 'relation', relationTable: 'Finanzas', description: 'Monto neto sin impuestos' },
      { id: 'rel_received_by', label: 'Recibido por', category: 'relation', relationTable: 'Almacén de Insumos', description: 'Usuario que dio entrada a almacén' },
      { id: 'rel_notes', label: 'Observaciones / Notas', category: 'relation', relationTable: 'Compras', description: 'Comentarios de la orden de compra' },
      { id: 'actions', label: 'Recepción en Almacén', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 7. Tabla de Proveedores de Insumos
  const suppliersColMgr = useTableColumnManager({
    tableId: 'prod_suppliers',
    tableName: 'Catálogo de Proveedores',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Código', category: 'base', defaultVisible: true },
      { id: 'name', label: 'Razón Social / Proveedor', category: 'base', defaultVisible: true },
      { id: 'specialty', label: 'Especialidad de Abasto', category: 'base', defaultVisible: true },
      { id: 'contact', label: 'Contacto', category: 'base', defaultVisible: true },
      { id: 'phoneEmail', label: 'Teléfono / Correo', category: 'base', defaultVisible: true },
      { id: 'cityLeadTime', label: 'Ciudad / Tiempo Entrega', category: 'base', defaultVisible: true },
      { id: 'terms', label: 'Condiciones', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_address', label: 'Dirección Completa', category: 'relation', relationTable: 'Datos Fiscales', description: 'Domicilio de la sucursal o matriz' },
      { id: 'rel_notes', label: 'Notas Comerciales', category: 'relation', relationTable: 'Compras', description: 'Acuerdos o notas del proveedor' },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // 8. Tabla de Vales de Salida
  const dispatchesColMgr = useTableColumnManager({
    tableId: 'prod_dispatches',
    tableName: 'Vales de Salida de Insumos',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'folio', label: 'Folio Vale', category: 'base', defaultVisible: true },
      { id: 'createdAt', label: 'Fecha y Hora', category: 'base', defaultVisible: true },
      { id: 'destination', label: 'Área Destino', category: 'base', defaultVisible: true },
      { id: 'reason', label: 'Motivo', category: 'base', defaultVisible: true },
      { id: 'requestedBy', label: 'Solicitado por', category: 'base', defaultVisible: true },
      { id: 'dispatchedBy', label: 'Entregado por', category: 'base', defaultVisible: true },
      { id: 'itemsCount', label: 'Partidas', category: 'base', defaultVisible: true },
      { id: 'totalQty', label: 'Total Uds.', category: 'base', defaultVisible: true },
      { id: 'totalCost', label: 'Valuación', category: 'base', defaultVisible: true },
      { id: 'justification', label: 'Justificación', category: 'base', defaultVisible: true },
      // Columnas Complejas Relacionadas (+)
      { id: 'rel_work_order', label: 'OP / Folio de Trabajo', category: 'relation', relationTable: 'Programación OP', description: 'Orden de producción beneficiada' },
      { id: 'rel_notes', label: 'Observaciones de Entrega', category: 'relation', relationTable: 'Almacén de Insumos', description: 'Notas al momento del despacho' },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // Modal Impresión de Tarjetas de Producción
  const [printCards, setPrintCards] = useState<ProductionCardRow[] | null>(null)
  const [printTitle, setPrintTitle] = useState<string>('')
  const [printWeeklySchedule, setPrintWeeklySchedule] = useState<boolean>(false)

  // Modales del Almacén de Insumos
  const [materialModalOpen, setMaterialModalOpen] = useState(false)
  const [materialForm, setMaterialForm] = useState<{
    id?: string
    code: string
    name: string
    category: ProductionMaterialCategory
    unit: ProductionMaterialUnit
    color: string
    sizeRange: string
    stockOnHand: string
    minStock: string
    reorderPoint: string
    costUnit: string
    yieldPerPair: string
    defaultSupplierId: string
    warehouseLocation: string
    notes: string
  }>({
    code: '',
    name: '',
    category: 'corte',
    unit: 'dm2',
    color: '',
    sizeRange: '',
    stockOnHand: '100',
    minStock: '50',
    reorderPoint: '120',
    costUnit: '1.85',
    yieldPerPair: '18',
    defaultSupplierId: '',
    warehouseLocation: 'Almacén Insumos · Estante A',
    notes: ''
  })

  const [matSupplierModalOpen, setMatSupplierModalOpen] = useState(false)
  const [matSupplierForm, setMatSupplierForm] = useState({
    id: '',
    code: '',
    name: '',
    specialty: 'Pieles, Sintéticos y Suelas',
    contactName: '',
    phone: '',
    email: '',
    address: '',
    city: 'León, Gto.',
    leadTimeDays: '3',
    paymentTerms: 'Crédito 15 días',
    notes: ''
  })

  const [matPoModalOpen, setMatPoModalOpen] = useState(false)
  const [matPoForm, setMatPoForm] = useState<{
    supplierId: string
    scheduleId: string
    expectedDate: string
    notes: string
    items: { materialId: string; quantityOrdered: string; unitCost: string; notes: string }[]
  }>({
    supplierId: '',
    scheduleId: '',
    expectedDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    notes: '',
    items: []
  })

  async function loadLabelTemplates() {
    try {
      const list = await window.posApi.labels.templatesList({ tenantId: TENANT_ID })
      if (Array.isArray(list)) {
        setLabelTemplates(list)
      }
    } catch (err) {
      console.warn('No se pudieron cargar las plantillas de etiquetas:', err)
    }
  }

  async function loadAll(preferredScheduleId?: string) {
    setLoading(true)
    setError('')
    void loadLabelTemplates()
    try {
      const [
        st,
        ordList,
        schedList,
        woList,
        matList,
        matSupList,
        matPoList,
        matDispList,
        custList,
        prodList
      ] = await Promise.all([
        window.posApi.production.stats({ tenantId: TENANT_ID }),
        window.posApi.production.ordersList({
          tenantId: TENANT_ID,
          status: orderStatusFilter || undefined,
          q: orderSearch || undefined
        }),
        window.posApi.production.schedulesList({ tenantId: TENANT_ID }),
        window.posApi.production.workOrdersList({ tenantId: TENANT_ID }),
        window.posApi.production.materialsList({ tenantId: TENANT_ID }),
        window.posApi.production.materialSuppliersList({ tenantId: TENANT_ID }),
        window.posApi.production.materialPurchasesList({ tenantId: TENANT_ID }),
        window.posApi.production.materialDispatchesList({ tenantId: TENANT_ID }),
        window.posApi.customers.list({ tenantId: TENANT_ID }),
        window.posApi.products.list({ tenantId: TENANT_ID, limit: 200 })
      ])

      const activeSched =
        schedList?.find((s) => s.weekCode === 'SEM-55') ||
        schedList?.find((s) => s.status === 'in_progress') ||
        schedList?.[0]
      const activeSchedId =
        preferredScheduleId ||
        selectedScheduleId ||
        activeSched?.id ||
        ''

      // Pestaña de Avance (Tarjetas): Filtra por la semana seleccionada o semana actual activa para carga instantánea
      const effectiveScheduleFilter =
        cardScheduleFilter === 'ALL'
          ? undefined
          : cardScheduleFilter && cardScheduleFilter !== 'CURRENT'
          ? cardScheduleFilter
          : activeSchedId || undefined

      const [cardList, allSt] = await Promise.all([
        window.posApi.production.cardsList({
          tenantId: TENANT_ID,
          scheduleId: effectiveScheduleFilter,
          stage: cardStageFilter || undefined,
          orderBy: 'date_desc',
          q: cardSearch || undefined
        }),
        window.posApi.production.stats({
          tenantId: TENANT_ID,
          scheduleId: effectiveScheduleFilter
        })
      ])

      setStats(st)
      setCardStats(allSt || st)
      setOrders(ordList || [])
      setSchedules(schedList || [])
      setWorkOrders(woList || [])
      setCards(cardList || [])
      setMaterials(matList || [])
      setMaterialSuppliers(matSupList || [])
      setMaterialPurchases(matPoList || [])
      setMaterialDispatches(matDispList || [])
      setCustomers(custList || [])
      setCatalogProducts(prodList || [])

      if (activeSchedId) {
        setSelectedScheduleId(activeSchedId)
        const [schedDet, reqRep] = await Promise.all([
          window.posApi.production.scheduleGetById({ tenantId: TENANT_ID, id: activeSchedId }),
          window.posApi.production.materialRequirements({
            tenantId: TENANT_ID,
            scheduleId: activeSchedId
          })
        ])
        setSelectedScheduleDetail(schedDet)
        setRequirementsReport(reqRep)
      } else {
        const reqRep = await window.posApi.production.materialRequirements({
          tenantId: TENANT_ID
        })
        setRequirementsReport(reqRep)
      }

      if (ordList && ordList.length > 0) {
        const targetId =
          selectedOrderDetail && ordList.some((o) => o.id === selectedOrderDetail.id)
            ? selectedOrderDetail.id
            : ordList[0].id
        const fullOrd = await window.posApi.production.orderGetById({
          tenantId: TENANT_ID,
          id: targetId
        })
        setSelectedOrderDetail(fullOrd)
      } else {
        setSelectedOrderDetail(null)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  async function reloadCards(preferredSchedId?: string) {
    try {
      const activeSchedId = preferredSchedId || selectedScheduleId || ''
      const effectiveScheduleFilter =
        cardScheduleFilter === 'ALL'
          ? undefined
          : cardScheduleFilter && cardScheduleFilter !== 'CURRENT'
          ? cardScheduleFilter
          : activeSchedId || undefined

      const [cardList, allSt] = await Promise.all([
        window.posApi.production.cardsList({
          tenantId: TENANT_ID,
          scheduleId: effectiveScheduleFilter,
          stage: cardStageFilter || undefined,
          orderBy: 'date_desc',
          q: cardSearch || undefined
        }),
        window.posApi.production.stats({
          tenantId: TENANT_ID,
          scheduleId: effectiveScheduleFilter
        })
      ])
      setCards(cardList || [])
      setCardStats(allSt || stats)
    } catch (e) {
      console.error('Error al recargar tarjetas:', e)
    }
  }

  async function reloadOrders() {
    try {
      const [ordList, st] = await Promise.all([
        window.posApi.production.ordersList({
          tenantId: TENANT_ID,
          status: orderStatusFilter || undefined,
          q: orderSearch || undefined
        }),
        window.posApi.production.stats({ tenantId: TENANT_ID })
      ])
      setOrders(ordList || [])
      setStats(st)
    } catch (e) {
      console.error('Error al recargar pedidos:', e)
    }
  }

  async function reloadMaterialsWarehouse(preferredSchedId?: string) {
    try {
      const activeSchedId = preferredSchedId || selectedScheduleId || ''
      const [matList, matSupList, matPoList, matDispList, reqRep] = await Promise.all([
        window.posApi.production.materialsList({ tenantId: TENANT_ID }),
        window.posApi.production.materialSuppliersList({ tenantId: TENANT_ID }),
        window.posApi.production.materialPurchasesList({ tenantId: TENANT_ID }),
        window.posApi.production.materialDispatchesList({ tenantId: TENANT_ID }),
        window.posApi.production.materialRequirements({
          tenantId: TENANT_ID,
          scheduleId: activeSchedId || undefined
        })
      ])
      setMaterials(matList || [])
      setMaterialSuppliers(matSupList || [])
      setMaterialPurchases(matPoList || [])
      setMaterialDispatches(matDispList || [])
      setRequirementsReport(reqRep)
    } catch (e) {
      console.error('Error al recargar almacén de insumos:', e)
    }
  }

  // Carga inicial completa al montar
  useEffect(() => {
    void loadAll().then(() => {
      hasMountedRef.current = true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Filtro de pedidos: recarga SOLO pedidos (sin refrescar toda la app)
  useEffect(() => {
    if (!hasMountedRef.current) return
    const timer = window.setTimeout(() => {
      void reloadOrders()
    }, 250)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderStatusFilter, orderSearch])

  // Filtro de tarjetas por etapa / semana: recarga SOLO tarjetas (sin refrescar toda la app)
  useEffect(() => {
    if (!hasMountedRef.current) return
    void reloadCards()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardStageFilter, cardScheduleFilter])

  async function handleSelectSchedule(schedId: string) {
    setSelectedScheduleId(schedId)
    try {
      const [schedDet, reqRep] = await Promise.all([
        schedId
          ? window.posApi.production.scheduleGetById({ tenantId: TENANT_ID, id: schedId })
          : Promise.resolve(null),
        window.posApi.production.materialRequirements({
          tenantId: TENANT_ID,
          scheduleId: schedId || undefined
        })
      ])
      setSelectedScheduleDetail(schedDet)
      setRequirementsReport(reqRep)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleSelectOrder(orderId: string) {
    try {
      const det = await window.posApi.production.orderGetById({
        tenantId: TENANT_ID,
        id: orderId
      })
      setSelectedOrderDetail(det)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function calcDraftLineStats(line: OrderDraftLine) {
    const lotes = Math.max(1, Number(line.lotesCount) || 1)
    let pairsPerLote = 0
    for (const [, qty] of Object.entries(line.tallas || {})) {
      pairsPerLote += Math.max(0, Number(qty) || 0)
    }
    const totalPairs = lotes * pairsPerLote
    const unitPrice = Math.max(0, Number(line.unitPrice) || 0)
    const subtotal = round2(totalPairs * unitPrice)
    return { lotes, pairsPerLote, totalPairs, unitPrice, subtotal }
  }

  const orderDraftTotals = useMemo(() => {
    let totalLotes = 0
    let totalPairs = 0
    let totalAmount = 0
    for (const l of orderForm.lines) {
      const st = calcDraftLineStats(l)
      totalLotes += st.lotes
      totalPairs += st.totalPairs
      totalAmount = round2(totalAmount + st.subtotal)
    }
    return { totalLotes, totalPairs, totalAmount }
  }, [orderForm.lines])

  // Columnas de tallas dinámicas desde el punto más chico al más grande según las filas capturadas
  const captureFormSizes = useMemo(() => {
    return getDynamicSizesFromItems(orderForm.lines)
  }, [orderForm.lines])

  // Columnas de tallas dinámicas desde el punto más chico al más grande del pedido seleccionado
  const orderDetailSizes = useMemo(() => {
    return getDynamicSizesFromItems(selectedOrderDetail?.items || [])
  }, [selectedOrderDetail?.items])

  // Columnas de tallas dinámicas para la modal de programación del pedido
  const programSizes = useMemo(() => {
    return getDynamicSizesFromItems(orderToProgram?.items || [])
  }, [orderToProgram?.items])

  async function handleOpenProgramModal(orderId: string) {
    setError('')
    try {
      const fullOrd = await window.posApi.production.orderGetById({
        tenantId: TENANT_ID,
        id: orderId
      })
      if (!fullOrd) {
        setError('No se encontró el detalle del pedido seleccionado.')
        return
      }
      setOrderToProgram(fullOrd)

      // Semana destino sugerida
      const defaultSched =
        fullOrd.scheduleId ||
        selectedScheduleId ||
        schedules.find((s) => s.status === 'open' || s.status === 'in_progress')?.id ||
        schedules[0]?.id ||
        ''
      setProgramScheduleId(defaultSched)
      setProgramSelectedItemIds(fullOrd.items.map((i) => i.id))

      // Precalcular siguiente folio sugerido para numeración manual
      const numericFolios = cards
        .map((c) => parseInt(c.folio, 10))
        .filter((n) => !isNaN(n) && n > 0)
      const nextFolioNum = numericFolios.length > 0 ? Math.max(...numericFolios) + 1 : 1
      setProgramManualBaseFolio(String(nextFolioNum))

      const initialFolios: Record<string, string> = {}
      const initialNotes: Record<string, string> = {}
      fullOrd.items.forEach((it, idx) => {
        initialFolios[it.id] = it.cardFolio || String(nextFolioNum + idx)
        initialNotes[it.id] = it.notes || ''
      })
      setProgramItemFolios(initialFolios)
      setProgramItemNotes(initialNotes)
      setProgramNotes(fullOrd.notes || '')
      setProgramModalOpen(true)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function applyBaseFolioToItems(baseFolioStr: string) {
    if (!orderToProgram) return
    const trimmed = baseFolioStr.trim()
    const asNum = parseInt(trimmed, 10)
    const isNumeric = !isNaN(asNum) && String(asNum) === trimmed

    setProgramItemFolios((prev) => {
      const next: Record<string, string> = { ...prev }
      orderToProgram.items.forEach((it, idx) => {
        if (isNumeric) {
          next[it.id] = String((asNum + idx) % 1000)
        } else if (trimmed) {
          next[it.id] = trimmed
        }
      })
      return next
    })
  }

  async function handleConfirmProgramOrder() {
    if (!orderToProgram || !programScheduleId || programSelectedItemIds.length === 0) return
    setProgramBusy(true)
    setError('')
    try {
      const updatedSchedule = await window.posApi.production.scheduleAssignOrders({
        tenantId: TENANT_ID,
        scheduleId: programScheduleId,
        orderIds: [orderToProgram.id],
        itemIds: programSelectedItemIds,
        workOrderTitle: `Orden de Producción · ${orderToProgram.orderFolio} (${orderToProgram.customerName})`,
        notes: programNotes || orderToProgram.notes || null,
        itemNotes: programItemNotes,
        generateCards: true,
        manualCardFolios: programItemFolios,
        manualCardFolio: programManualBaseFolio || undefined
      })

      const assignedCount = programSelectedItemIds.length
      setNotice(
        `¡Pedido ${orderToProgram.orderFolio} programado con éxito en ${updatedSchedule.weekCode}! Se generaron y asignaron ${assignedCount} tarjeta(s) de producción con folio manual.`
      )
      setProgramModalOpen(false)
      setOrderToProgram(null)
      await loadAll(programScheduleId)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setProgramBusy(false)
    }
  }

  const maxAssignedCardFolio = useMemo(() => {
    let max = 0
    for (const c of cards) {
      const n = parseInt(c.folio, 10)
      if (!isNaN(n) && n >= 0 && n <= 999 && n > max) max = n
    }
    return max
  }, [cards])

  function handlePromptScheduleSingleItem(item: any) {
    setError('')
    const nextFolio = String(maxAssignedCardFolio >= 999 ? 1 : maxAssignedCardFolio + 1)
    setPromptItemToSchedule(item)
    setPromptFolioInput(item.cardFolio || programItemFolios[item.id] || nextFolio)
    setPromptItemNoteInput(item.notes || programItemNotes[item.id] || '')
    setPromptScheduleId(programScheduleId || item.itemScheduleId || schedules[0]?.id || '')
  }

  async function handleConfirmPromptSchedule() {
    if (!promptItemToSchedule || !promptScheduleId || !promptFolioInput.trim()) return
    const cleanFolio = promptFolioInput.trim()
    const weekCards = cards.filter((c) => c.scheduleId === promptScheduleId)
    if (
      weekCards.some(
        (c) =>
          c.folio.trim().toLowerCase() === cleanFolio.toLowerCase() &&
          c.orderItemId !== promptItemToSchedule.id
      )
    ) {
      setError(`El folio ${cleanFolio} ya está asignado a otra tarjeta en esta misma semana laboral.`)
      return
    }
    setPromptBusy(true)
    setError('')
    try {
      const updatedSchedule = await window.posApi.production.scheduleAssignOrders({
        tenantId: TENANT_ID,
        scheduleId: promptScheduleId,
        itemIds: [promptItemToSchedule.id],
        manualCardFolios: { [promptItemToSchedule.id]: cleanFolio },
        itemNotes: { [promptItemToSchedule.id]: promptItemNoteInput },
        generateCards: true
      })

      setProgramItemFolios((prev) => ({ ...prev, [promptItemToSchedule.id]: cleanFolio }))
      setProgramItemNotes((prev) => ({ ...prev, [promptItemToSchedule.id]: promptItemNoteInput }))

      if (orderToProgram) {
        const refreshed = await window.posApi.production.orderGetById({
          tenantId: TENANT_ID,
          id: orderToProgram.id
        })
        if (refreshed) {
          setOrderToProgram(refreshed)
        }
      }

      setNotice(
        `¡Partida ${promptItemToSchedule.modelo} (${promptItemToSchedule.color}) programada con Tarjeta Folio ${cleanFolio} en ${updatedSchedule.weekCode}!`
      )
      setPromptItemToSchedule(null)
      await loadAll(promptScheduleId)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setPromptBusy(false)
    }
  }

  function startNewExcelOrder() {
    const firstCust = customers.find((c) => c.code !== '0001') || customers[0]
    setOrderForm({
      id: undefined,
      orderFolio: '',
      customerId: firstCust?.id || '',
      customerName: firstCust?.name || '',
      customerCity: firstCust?.city || 'León, Gto.',
      customerPhone: firstCust?.phone || '',
      scheduleId: '',
      priority: 'normal',
      promisedDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      notes: '',
      lines: [newOrderDraftLine()]
    })
    setActiveTab('orders')
    setShowExcelOrderCapture(true)
  }

  async function handleSaveQuickCustomer() {
    if (!quickCustomerForm.name.trim()) {
      setQuickCustomerError('El nombre del cliente es obligatorio')
      return
    }
    setSavingQuickCustomer(true)
    setQuickCustomerError('')
    try {
      const saved = await window.posApi.customers.save({
        tenantId: TENANT_ID,
        name: quickCustomerForm.name.trim(),
        phone: quickCustomerForm.phone.trim() || null,
        city: quickCustomerForm.city.trim() || 'León, Gto.',
        address: quickCustomerForm.address.trim() || null,
        taxId: quickCustomerForm.taxId.trim() || null,
        customerTier: quickCustomerForm.customerTier,
        notes: quickCustomerForm.notes.trim() || null,
        isActive: true
      })
      setCustomers((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)])
      setOrderForm((prev) => ({
        ...prev,
        customerId: saved.id,
        customerName: saved.name,
        customerCity: saved.city || prev.customerCity || 'León, Gto.',
        customerPhone: saved.phone || prev.customerPhone || ''
      }))
      setQuickCustomerForm({
        name: '',
        phone: '',
        city: 'León, Gto.',
        address: '',
        taxId: '',
        notes: '',
        customerTier: 'general'
      })
      setCustomerDrawerOpen(false)
      setNotice(`Cliente "${saved.name}" registrado en catálogo y seleccionado para este pedido.`)
    } catch (err) {
      setQuickCustomerError(errMessage(err))
    } finally {
      setSavingQuickCustomer(false)
    }
  }

  function loadOrderIntoExcelCapture(ord: ProductionOrderDetail) {
    setOrderForm({
      id: ord.id,
      orderFolio: ord.orderFolio,
      customerId: ord.customerId || '',
      customerName: ord.customerName,
      customerCity: ord.customerCity || 'León, Gto.',
      customerPhone: ord.customerPhone || '',
      scheduleId: ord.scheduleId || '',
      priority: ord.priority,
      promisedDate: ord.promisedDate ? ord.promisedDate.slice(0, 10) : '',
      notes: ord.notes || '',
      lines: ord.items.map((it) => {
        const tallasStr: Record<string, string> = {}
        for (const [k, v] of Object.entries(it.tallas || {})) {
          if (Number(v) > 0) tallasStr[k] = String(v)
        }
        return {
          key: it.id || Math.random().toString(36).slice(2, 9),
          marca: it.marca,
          modelo: it.modelo,
          estilo: it.estilo,
          color: it.color,
          materialCorte: it.materialCorte,
          materialForro: it.materialForro,
          materialSuela: it.materialSuela,
          horma: it.horma || 'Estándar',
          corrida: it.corrida,
          lotesCount: String(it.lotesCount),
          tallas: tallasStr,
          unitPrice: String(it.unitPrice || 75)
        }
      })
    })
    setActiveTab('orders')
    setShowExcelOrderCapture(true)
  }

  async function handleSaveOrder() {
    setSavingOrder(true)
    setError('')
    try {
      const items = orderForm.lines.map((l, idx) => {
        const tallasNum: Record<string, number> = {}
        for (const [s, qty] of Object.entries(l.tallas || {})) {
          const v = Number(qty) || 0
          if (v > 0) tallasNum[s] = v
        }
        return {
          lineNumber: idx + 1,
          marca: l.marca,
          modelo: l.modelo,
          estilo: l.estilo,
          color: l.color,
          materialCorte: l.materialCorte,
          materialForro: l.materialForro,
          materialSuela: l.materialSuela,
          horma: l.horma,
          corrida: l.corrida,
          lotesCount: Math.max(1, Number(l.lotesCount) || 1),
          tallas: tallasNum,
          unitPrice: Number(l.unitPrice) || 0
        }
      })

      const saved = await window.posApi.production.orderSave({
        tenantId: TENANT_ID,
        id: orderForm.id,
        orderFolio: orderForm.orderFolio || undefined,
        customerId: orderForm.customerId || null,
        customerName: orderForm.customerName,
        customerCity: orderForm.customerCity || null,
        customerPhone: orderForm.customerPhone || null,
        scheduleId: orderForm.scheduleId || null,
        priority: orderForm.priority,
        promisedDate: orderForm.promisedDate || null,
        notes: orderForm.notes || null,
        items
      })

      setShowExcelOrderCapture(false)
      setNotice(
        saved.scheduleId
          ? `Pedido ${saved.orderFolio} guardado y asignado a ${saved.scheduleCode}. Se actualizó la Orden de Producción y las Tarjetas por Modelo.`
          : `Pedido ${saved.orderFolio} guardado en la tabla maestra de pedidos.`
      )
      await loadAll(saved.scheduleId || undefined)
      setSelectedOrderDetail(saved)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingOrder(false)
    }
  }

  function openAssignOrdersModal(orderIds: string[] = [], itemIds: string[] = []) {
    if (orderIds.length === 0 && itemIds.length === 0) return
    setSelectedOrderIdsForSchedule(orderIds)
    setSelectedItemIdsForSchedule(itemIds)
    const defaultSched =
      selectedScheduleId ||
      schedules.find((s) => s.status === 'open' || s.status === 'in_progress')?.id ||
      schedules[0]?.id ||
      ''
    setAssignTargetScheduleId(defaultSched)

    if (itemIds.length > 0) {
      const itemsList = (selectedOrderDetail?.items || []).filter((i) => itemIds.includes(i.id))
      const modelsCount = new Set(itemsList.map((i) => `${i.estilo}-${i.color}`)).size
      setAssignWorkOrderTitle(
        `Orden de Partidas · ${selectedOrderDetail?.orderFolio || ''} (${itemsList.length} partidas · ${modelsCount} modelos)`
      )
      setAssignNotes(`Asignación de ${itemsList.length} partida(s) de modelo. Cada modelo consolidado genera su Tarjeta Viajera de Producción.`)
    } else {
      const selectedOrds = orders.filter((o) => orderIds.includes(o.id))
      const custNames = Array.from(new Set(selectedOrds.map((o) => o.customerName)))
      setAssignWorkOrderTitle(
        selectedOrds.length > 1
          ? `Orden Consolidada (${selectedOrds.length} Pedidos · ${custNames.join(' + ')})`
          : `Orden de Producción · ${selectedOrds[0]?.orderFolio || ''} (${selectedOrds[0]?.customerName || ''})`
      )
      setAssignNotes('Consolidación de partidas por modelo: 1 Tarjeta Viajera por cada modelo único.')
    }
    setAssignModalOpen(true)
  }

  async function handleConfirmAssignToSchedule() {
    if (!assignTargetScheduleId || (selectedOrderIdsForSchedule.length === 0 && selectedItemIdsForSchedule.length === 0)) return
    setAssignBusy(true)
    setError('')
    try {
      const updatedSchedule = await window.posApi.production.scheduleAssignOrders({
        tenantId: TENANT_ID,
        scheduleId: assignTargetScheduleId,
        orderIds: selectedOrderIdsForSchedule.length > 0 ? selectedOrderIdsForSchedule : undefined,
        itemIds: selectedItemIdsForSchedule.length > 0 ? selectedItemIdsForSchedule : undefined,
        workOrderTitle: assignWorkOrderTitle,
        notes: assignNotes,
        generateCards: true
      })
      setAssignModalOpen(false)
      setSelectedOrderIdsForSchedule([])
      setSelectedItemIdsForSchedule([])
      setNotice(
        `¡Partidas programadas en ${updatedSchedule.weekCode}! Se generaron y asignaron las tarjetas de producción correspondientes.`
      )
      setActiveTab('programming')
      await loadAll(assignTargetScheduleId)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setAssignBusy(false)
    }
  }

  async function handleSaveSchedule() {
    setSavingSchedule(true)
    setError('')
    try {
      const saved = await window.posApi.production.scheduleSave({
        tenantId: TENANT_ID,
        weekCode: scheduleForm.weekCode,
        year: Number(scheduleForm.year) || 2026,
        weekNumber: Number(scheduleForm.weekNumber) || 1,
        label: scheduleForm.label,
        startDate: scheduleForm.startDate,
        endDate: scheduleForm.endDate,
        capacityPairs: Number(scheduleForm.capacityPairs) || 1200,
        supervisorName: scheduleForm.supervisorName,
        notes: scheduleForm.notes
      })
      setScheduleModalOpen(false)
      setNotice(`Semana laboral ${saved.weekCode} guardada correctamente.`)
      await loadAll(saved.id)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingSchedule(false)
    }
  }

  async function handleAdvanceCardStage(
    card: ProductionCardRow,
    nextStage: ProductionDepartmentStage
  ) {
    try {
      await window.posApi.production.cardUpdateStage({
        tenantId: TENANT_ID,
        id: card.id,
        stage: nextStage
      })
      setNotice(`Tarjeta ${card.folio} actualizada al departamento: ${STAGE_META[nextStage].label}`)
      await reloadCards(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleMarkCardsPrinted(cardIds: string[]) {
    try {
      await window.posApi.production.cardsMarkPrinted({
        tenantId: TENANT_ID,
        cardIds
      })
      await reloadCards(selectedScheduleId)
    } catch {
      // Silencioso en impresión
    }
  }

  // --- FUNCIONES DEL ALMACÉN INDEPENDIENTE DE INSUMOS ---

  function openQuickOrderForShortage(item: ProductionMaterialRequirementItem) {
    if (!item.materialId) {
      setMaterialForm({
        code: '',
        name: item.materialName,
        category: item.category,
        unit: item.unit,
        color: '',
        sizeRange: '',
        stockOnHand: '0',
        minStock: '50',
        reorderPoint: '100',
        costUnit: String(item.costUnit || 15),
        yieldPerPair: String(item.yieldPerPair || 1),
        defaultSupplierId: materialSuppliers[0]?.id || '',
        warehouseLocation: 'Almacén Insumos · Pasillo A',
        notes: `Creado desde requerimiento de producción (${item.demandedByModels.join(', ')})`
      })
      setMaterialModalOpen(true)
      return
    }

    setMatPoForm({
      supplierId: item.defaultSupplierId || materialSuppliers[0]?.id || '',
      scheduleId: selectedScheduleId || '',
      expectedDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      notes: `Compra requerida para cubrir producción de ${selectedScheduleDetail?.weekCode || 'planta'} (${item.demandedByModels.join(', ')})`,
      items: [
        {
          materialId: item.materialId,
          quantityOrdered: String(Math.max(1, item.suggestedOrderQty || item.shortageQty || 100)),
          unitCost: String(item.costUnit || 10),
          notes: `Faltante detectado: ${item.shortageQty} ${item.unit}`
        }
      ]
    })
    setMatPoModalOpen(true)
  }

  function openBulkOrderAllShortages() {
    const shortageItems = (requirementsReport?.items || []).filter(
      (i) =>
        i.materialId &&
        (i.status === 'shortage' || i.status === 'low_warning') &&
        i.suggestedOrderQty > 0
    )
    if (shortageItems.length === 0) return

    const firstSupId = shortageItems[0].defaultSupplierId || materialSuppliers[0]?.id || ''
    setMatPoForm({
      supplierId: firstSupId,
      scheduleId: selectedScheduleId || '',
      expectedDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      notes: `Orden de compra consolidada de insumos faltantes para ${selectedScheduleDetail?.weekCode || 'producción semanal'}`,
      items: shortageItems.map((it) => ({
        materialId: it.materialId!,
        quantityOrdered: String(it.suggestedOrderQty),
        unitCost: String(it.costUnit),
        notes: `Requerido por: ${it.demandedByModels.slice(0, 2).join(', ')}`
      }))
    })
    setMatPoModalOpen(true)
  }

  async function handleSaveMaterial() {
    setError('')
    try {
      const saved = await window.posApi.production.materialSave({
        tenantId: TENANT_ID,
        id: materialForm.id,
        code: materialForm.code || undefined,
        name: materialForm.name,
        category: materialForm.category,
        unit: materialForm.unit,
        color: materialForm.color || null,
        sizeRange: materialForm.sizeRange || null,
        stockOnHand: Number(materialForm.stockOnHand) || 0,
        minStock: Number(materialForm.minStock) || 20,
        reorderPoint: Number(materialForm.reorderPoint) || 50,
        costUnit: Number(materialForm.costUnit) || 0,
        yieldPerPair: Number(materialForm.yieldPerPair) || 1,
        defaultSupplierId: materialForm.defaultSupplierId || null,
        warehouseLocation: materialForm.warehouseLocation || null,
        notes: materialForm.notes || null
      })
      setMaterialModalOpen(false)
      setNotice(`Insumo "${saved.name}" guardado en el Almacén de Insumos.`)
      await reloadMaterialsWarehouse(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleInlineStockCommit(mat: ProductionMaterialRow) {
    const raw = inlineStockEdits[mat.id]
    if (raw === undefined) return
    const targetVal = Number(raw)
    if (isNaN(targetVal) || targetVal < 0) return
    const delta = round2(targetVal - mat.stockOnHand)
    if (delta === 0) return
    try {
      await window.posApi.production.materialAdjust({
        tenantId: TENANT_ID,
        id: mat.id,
        delta,
        reason: 'Ajuste directo en grilla de inventario físico'
      })
      setInlineStockEdits((prev) => {
        const next = { ...prev }
        delete next[mat.id]
        return next
      })
      setNotice(`Existencia de "${mat.name}" actualizada a ${targetVal} ${mat.unit}.`)
      await reloadMaterialsWarehouse(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function startCreateMaterialSupplier() {
    setMatSupplierForm({
      id: '',
      code: '',
      name: '',
      specialty: 'Pieles, Sintéticos y Suelas',
      contactName: '',
      phone: '',
      email: '',
      address: '',
      city: 'León, Gto.',
      leadTimeDays: '3',
      paymentTerms: 'Crédito 15 días',
      notes: ''
    })
    setMatSupplierModalOpen(true)
  }

  function startEditMaterialSupplier(s: ProductionMaterialSupplierRow) {
    setMatSupplierForm({
      id: s.id,
      code: s.code || '',
      name: s.name || '',
      specialty: s.specialty || 'Pieles, Sintéticos y Suelas',
      contactName: s.contactName || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      city: s.city || 'León, Gto.',
      leadTimeDays: String(s.leadTimeDays || 3),
      paymentTerms: s.paymentTerms || 'Crédito 15 días',
      notes: s.notes || ''
    })
    setMatSupplierModalOpen(true)
  }

  async function handleSaveMaterialSupplier() {
    setError('')
    try {
      const saved = await window.posApi.production.materialSupplierSave({
        tenantId: TENANT_ID,
        id: matSupplierForm.id || undefined,
        code: matSupplierForm.code || undefined,
        name: matSupplierForm.name,
        specialty: matSupplierForm.specialty,
        contactName: matSupplierForm.contactName || null,
        phone: matSupplierForm.phone || null,
        email: matSupplierForm.email || null,
        address: matSupplierForm.address || null,
        city: matSupplierForm.city || null,
        leadTimeDays: Number(matSupplierForm.leadTimeDays) || 3,
        paymentTerms: matSupplierForm.paymentTerms || null,
        notes: matSupplierForm.notes || null
      })
      setMatSupplierModalOpen(false)
      setNotice(
        matSupplierForm.id
          ? `Proveedor de Insumos "${saved.name}" actualizado correctamente.`
          : `Proveedor de Insumos "${saved.name}" registrado en el catálogo exclusivo.`
      )
      await reloadMaterialsWarehouse(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleSaveMaterialPurchase() {
    setError('')
    try {
      const saved = await window.posApi.production.materialPurchaseSave({
        tenantId: TENANT_ID,
        supplierId: matPoForm.supplierId,
        scheduleId: matPoForm.scheduleId || null,
        expectedDate: matPoForm.expectedDate || null,
        notes: matPoForm.notes || null,
        items: matPoForm.items.map((i) => ({
          materialId: i.materialId,
          quantityOrdered: Number(i.quantityOrdered) || 0,
          unitCost: Number(i.unitCost) || 0,
          notes: i.notes || null
        }))
      })
      setMatPoModalOpen(false)
      setNotice(
        `Orden de Compra de Insumos ${saved.poFolio} generada para ${saved.supplierName}.`
      )
      setActiveTab('materials_warehouse')
      setMatSubTab('purchases')
      await reloadMaterialsWarehouse(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function openReceiveMaterialPoModal(po: ProductionMaterialPurchaseRow) {
    setPoToReceive(po)
    const initialQtys: Record<string, number> = {}
    for (const it of po.items || []) {
      const pending = Math.max(
        0,
        (Number(it.quantityOrdered) || 0) - (Number(it.quantityReceived) || 0)
      )
      initialQtys[it.id] = pending
    }
    setReceiveItemQtys(initialQtys)
    setReceivePoModalOpen(true)
  }

  async function handleConfirmReceivePoItems(receiveAll: boolean = false) {
    if (!poToReceive) return
    setReceivingPoBusy(true)
    setError('')
    try {
      const itemsToReceive: Array<{ itemId: string; quantityToReceive: number }> = []
      for (const it of poToReceive.items || []) {
        const pending = Math.max(
          0,
          (Number(it.quantityOrdered) || 0) - (Number(it.quantityReceived) || 0)
        )
        const qty = receiveAll ? pending : Math.max(0, Number(receiveItemQtys[it.id]) || 0)
        if (qty > 0) {
          itemsToReceive.push({ itemId: it.id, quantityToReceive: qty })
        }
      }

      if (itemsToReceive.length === 0) {
        setError('Ingresa al menos una cantidad a recibir mayor a cero.')
        setReceivingPoBusy(false)
        return
      }

      const updated = await window.posApi.production.materialPurchaseReceive({
        tenantId: TENANT_ID,
        id: poToReceive.id,
        receivedBy: 'Almacenista de Insumos',
        items: itemsToReceive
      })

      const statusDesc =
        updated.status === 'received'
          ? 'Completamente Recibida en almacén'
          : 'Parcialmente Recibida (quedan partidas pendientes)'
      setNotice(`¡Recepción procesada para la OC ${updated.poFolio}! Estatus: ${statusDesc}.`)
      setReceivePoModalOpen(false)
      setPoToReceive(null)
      await reloadMaterialsWarehouse(selectedScheduleId)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setReceivingPoBusy(false)
    }
  }

  const shortageAlertsCount = requirementsReport?.shortagesCount || 0

  // Totales de la lista de pedidos filtrados
  const ordersGridTotals = useMemo(() => {
    return orders.reduce(
      (acc, o) => ({
        lotes: acc.lotes + (o.totalLotes || 0),
        pairs: acc.pairs + (o.totalPairs || 0),
        amount: round2(acc.amount + (o.totalAmount || 0))
      }),
      { lotes: 0, pairs: 0, amount: 0 }
    )
  }, [orders])

  const {
    groupBy: orderGroupBy,
    changeGroupBy: changeOrderGroupBy,
    groupedRows: orderTableRows,
    toggleGroup: toggleOrderGroup
  } = useTableGrouping(orders, ORDER_GROUP_OPTIONS, (order) => order.totalPairs || 0)

  const visibleOrderColumnCount = Math.max(1, ordersColMgr.visibleColumns.length)

  // Semana actual de planta para la pestaña de Tarjetas (en progreso o seleccionada)
  const currentCardSchedule = useMemo(() => {
    return (
      schedules.find((s) => s.status === 'in_progress') ||
      schedules.find((s) => s.id === selectedScheduleId) ||
      schedules[0] ||
      null
    )
  }, [schedules, selectedScheduleId])

  // Opciones de semanas para Tarjetas: la semana actual SIEMPRE es la primera opción, sin "todas las semanas"
  const cardScheduleOptions = useMemo(() => {
    if (!currentCardSchedule) return schedules
    const others = schedules.filter((s) => s.id !== currentCardSchedule.id)
    return [currentCardSchedule, ...others]
  }, [schedules, currentCardSchedule])

  function handleOpenCardLabelsModal(cardsToPrint: ProductionCardRow[]) {
    if (!cardsToPrint || cardsToPrint.length === 0) return
    setSelectedCardsForLabels(cardsToPrint)
    const firstCard = cardsToPrint[0]
    setEditingCardSpecs({
      cardId: firstCard.id,
      modelo: firstCard.modelo || '',
      materialCorte: firstCard.materialCorte || '',
      color: firstCard.color || ''
    })
    const initialAtado = [
      firstCard.customerName || '',
      firstCard.modelo ? `MOD. ${firstCard.modelo}` : (firstCard.estilo ? `EST. ${firstCard.estilo}` : ''),
      firstCard.color || '',
      firstCard.corrida || ''
    ].filter(Boolean).join(' · ')
    setAtadoCustomText(initialAtado)

    window.posApi?.system?.getCompanyConfig?.({ tenantId: TENANT_ID }).then((cfg: any) => {
      const p = cfg?.dynamicParams?.find((dp: any) => dp.key === 'pares_por_caja_estandar')?.value
      const n = Number(p)
      if (n > 0) setCompanyPairsPerBox(n)
    }).catch(() => {})

    setLabelPartialityFilter('')
    setCardLabelsModalOpen(true)
    void loadLabelTemplates()
  }

  async function handleSaveCardSpecs() {
    if (!editingCardSpecs) return
    setSavingCardSpecs(true)
    setError('')
    try {
      const res = await window.posApi.production.cardUpdateSpecs({
        tenantId: TENANT_ID,
        cardId: editingCardSpecs.cardId,
        modelo: editingCardSpecs.modelo,
        materialCorte: editingCardSpecs.materialCorte,
        color: editingCardSpecs.color
      })

      setSelectedCardsForLabels((prev) =>
        prev.map((c) => (c.id === editingCardSpecs.cardId ? { ...c, ...res.card } : c))
      )
      setCards((prev) =>
        prev.map((c) => (c.id === editingCardSpecs.cardId ? { ...c, ...res.card } : c))
      )
      setNotice(
        `Tarjeta ${res.card.folio} actualizada.${res.updatedOrderItem ? ' Partida de pedido sincronizada correctamente.' : ''}`
      )
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingCardSpecs(false)
    }
  }

  function updateEditingCardSpecsField(field: 'modelo' | 'materialCorte' | 'color', val: string) {
    setEditingCardSpecs((prev) => {
      if (!prev) return null
      const updated = { ...prev, [field]: val }
      setSelectedCardsForLabels((cardsList) =>
        cardsList.map((c) =>
          c.id === updated.cardId
            ? {
                ...c,
                [field === 'materialCorte' ? 'materialCorte' : field]: val
              }
            : c
        )
      )
      setCards((cardsList) =>
        cardsList.map((c) =>
          c.id === updated.cardId
            ? {
                ...c,
                [field === 'materialCorte' ? 'materialCorte' : field]: val
              }
            : c
        )
      )
      return updated
    })
  }

  async function handleSearchCardFolio(rawFolio: string) {
    const trimmed = rawFolio.trim()
    if (!trimmed) return
    setFolioSearchBusy(true)
    setError('')
    try {
      const allCards = await window.posApi.production.cardsList({
        tenantId: TENANT_ID,
        q: trimmed
      })

      let matches = allCards.filter(
        (c) => c.folio.trim().toLowerCase() === trimmed.toLowerCase()
      )
      if (matches.length === 0) {
        matches = allCards.filter((c) =>
          c.folio.toLowerCase().includes(trimmed.toLowerCase())
        )
      }

      if (matches.length === 0) {
        setError(`No se encontró ninguna tarjeta con el folio "${trimmed}".`)
        return
      }

      const byWeekMap = new Map<string, ProductionCardRow>()
      for (const m of matches) {
        if (m.scheduleId && !byWeekMap.has(m.scheduleId)) {
          byWeekMap.set(m.scheduleId, m)
        }
      }

      const distinctWeeks = Array.from(byWeekMap.entries()).map(([schedId, card]) => {
        const sc = schedules.find((s) => s.id === schedId)
        return {
          scheduleId: schedId,
          weekCode: sc?.weekCode || card.weekCode || 'S/S',
          label: sc?.label || 'Semana de Planta',
          card
        }
      })

      if (distinctWeeks.length === 0) {
        setError(`La tarjeta folio "${trimmed}" no tiene una semana laboral asignada.`)
        return
      }

      if (distinctWeeks.length === 1) {
        const target = distinctWeeks[0]
        if (activeTab === 'programming') {
          await handleSelectSchedule(target.scheduleId)
        } else {
          setCardScheduleFilter(target.scheduleId)
        }
        setHighlightedCardId(target.card.id)
        setNotice(
          `Tarjeta ${target.card.folio} (${target.card.modelo} ${target.card.color}) cargada en ${target.weekCode}.`
        )
      } else {
        setFolioWeekOptions(distinctWeeks)
        setFolioWeekPickerOpen(true)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setFolioSearchBusy(false)
    }
  }

  // Plantilla activa seleccionada para impresión
  const activeTemplate = useMemo(() => {
    if (selectedLabelTemplateId === 'classic_shoe') return null
    return labelTemplates.find((t) => t.id === selectedLabelTemplateId) || null
  }, [labelTemplates, selectedLabelTemplateId])

  const activeTemplateElements = useMemo<LabelElement[]>(() => {
    if (!activeTemplate?.elementsJson) return []
    try {
      const parsed = JSON.parse(activeTemplate.elementsJson)
      return Array.isArray(parsed) ? parsed : []
    } catch (err) {
      console.error('Error parseando elementsJson de la plantilla:', err)
      return []
    }
  }, [activeTemplate])

  const activeTemplateWidthMm = activeTemplate ? activeTemplate.widthMm : 50
  const activeTemplateHeightMm = activeTemplate ? activeTemplate.heightMm : 30

  const totalPairsForLabels = useMemo(() => {
    return selectedCardsForLabels.reduce((acc, c) => acc + (c.totalPairs || 0), 0)
  }, [selectedCardsForLabels])

  const atadoCount = useMemo(() => {
    const boxSize = Math.max(1, companyPairsPerBox)
    if (selectedCardsForLabels.length > 0) {
      return selectedCardsForLabels.reduce((acc, card) => {
        const cardPairs = card.totalPairs || 12
        return acc + Math.max(1, Math.ceil(cardPairs / boxSize))
      }, 0)
    }
    return Math.max(1, Math.ceil(totalPairsForLabels / boxSize))
  }, [selectedCardsForLabels, totalPairsForLabels, companyPairsPerBox])

  // Generador de etiquetas para calzado y productos en formato configurable
  const generatedShoeLabels = useMemo(() => {
    const list: {
      label: ShoeLabelData & LabelDataRecord
      cardFolio: string
      size: string
      index: number
    }[] = []
    let globalIdx = 0

    if (labelPrintMode === 'atado') {
      const boxSize = Math.max(1, companyPairsPerBox)
      for (const card of selectedCardsForLabels) {
        const brand = (card?.marca || 'Nova Kids').trim()
        const style = (card?.estilo || 'S/E').trim()
        const color = (card?.color || 'Estándar').trim()
        const range = (card?.corrida || 'Estándar').trim()
        const baseBarcode = card?.barcode || card?.folio || 'ATADO'
        const cardPairs = card?.totalPairs || 12
        const cardAtados = Math.max(1, Math.ceil(cardPairs / boxSize))

        for (let i = 1; i <= cardAtados; i++) {
          for (let cp = 0; cp < labelCopiesPerItem; cp++) {
            globalIdx++
            list.push({
              index: globalIdx,
              cardFolio: card?.folio || 'ATADO',
              size: `ATADO ${i}/${cardAtados}`,
              label: {
                productName: brand,
                sku: `ATADO-${card?.folio || ''}-${i}`,
                barcode: baseBarcode,
                size: `ATADO ${i}/${cardAtados}`,
                color: color,
                labelLine: atadoCustomText || `${card?.modelo || 'CALZADO'} · ${color}`,
                labelSubline: `ATADO #${i} DE ${cardAtados} (${boxSize} pares) · Lote: ${card?.folio || ''}`,
                styleCode: style,
                sizeRange: range,
                materialUpper: card?.materialCorte || '',
                materialLining: card?.materialForro || '',
                materialSole: card?.materialSuela || '',
                modelCode: card?.modelo || '',
                internalCode: card?.folio || '',
                folio: card?.folio || '',
                orderFolio: card?.orderFolio || '',
                workOrderFolio: card?.workOrderFolio || '',
                customerName: card?.customerName || '',
                quantityOnHand: boxSize,
                salePrice: 0,
                effectivePrice: 0
              }
            })
          }
        }
      }

      if (labelPartialityFilter.trim()) {
        const allowed = parsePartialities(labelPartialityFilter, list.length)
        if (allowed.size > 0) {
          return list.filter((item) => allowed.has(item.index))
        }
      }
      return list
    }

    for (const card of selectedCardsForLabels) {
      const brand = (card.marca || 'Nova Kids').trim()
      const model = (card.modelo || `Estilo ${card.estilo}`).trim()
      const style = (card.estilo || 'S/E').trim()
      const color = (card.color || 'Estándar').trim()
      const upper = (card.materialCorte || 'Sintético').trim()
      const lining = (card.materialForro || 'Sintético').trim()
      const sole = (card.materialSuela || 'Ranil / TR').trim()
      const range = (card.corrida || '15 - 17').trim()
      const baseBarcode = card.barcode || card.folio

      if (labelPrintMode === 'per_pair') {
        const tallas = card.tallas || {}
        const sortedSizes = Object.keys(tallas)
          .map((s) => Number(s))
          .filter((n) => !isNaN(n))
          .sort((a, b) => a - b)

        if (sortedSizes.length > 0) {
          for (const szNum of sortedSizes) {
            const szKey = String(szNum)
            const count = Math.max(0, Math.round(Number(tallas[szKey]) || 0))
            const formattedSz = formatShoeSize(szNum)

            for (let pIdx = 0; pIdx < count; pIdx++) {
              for (let cp = 0; cp < labelCopiesPerItem; cp++) {
                globalIdx++
                list.push({
                  index: globalIdx,
                  cardFolio: card.folio,
                  size: formattedSz,
                  label: {
                    productName: brand,
                    sku: style || card.folio,
                    barcode: baseBarcode,
                    size: formattedSz,
                    color: color,
                    labelLine: model,
                    labelSubline: `${style} · ${card.folio}`,
                    styleCode: style,
                    sizeRange: range,
                    materialUpper: upper,
                    materialLining: lining,
                    materialSole: sole,
                    modelCode: model,
                    internalCode: card.folio,
                    folio: card.folio,
                    orderFolio: card.orderFolio,
                    workOrderFolio: card.workOrderFolio || '',
                    customerName: card.customerName || '',
                    quantityOnHand: card.totalPairs,
                    salePrice: 0,
                    effectivePrice: 0
                  }
                })
              }
            }
          }
        } else {
          const totalPairs = Math.max(1, card.totalPairs || 1)
          for (let p = 0; p < totalPairs; p++) {
            for (let cp = 0; cp < labelCopiesPerItem; cp++) {
              globalIdx++
              list.push({
                index: globalIdx,
                cardFolio: card.folio,
                size: range,
                label: {
                  productName: brand,
                  sku: style || card.folio,
                  barcode: baseBarcode,
                  size: range,
                  color: color,
                  labelLine: model,
                  labelSubline: `${style} · ${card.folio}`,
                  styleCode: style,
                  sizeRange: range,
                  materialUpper: upper,
                  materialLining: lining,
                  materialSole: sole,
                  modelCode: model,
                  internalCode: card.folio,
                  folio: card.folio,
                  orderFolio: card.orderFolio,
                  workOrderFolio: card.workOrderFolio || '',
                  customerName: card.customerName || '',
                  quantityOnHand: card.totalPairs,
                  salePrice: 0,
                  effectivePrice: 0
                }
              })
            }
          }
        }
      } else {
        // Modo 1 etiqueta máster por tarjeta
        for (let cp = 0; cp < labelCopiesPerItem; cp++) {
          globalIdx++
          list.push({
            index: globalIdx,
            cardFolio: card.folio,
            size: `${card.totalPairs}p`,
            label: {
              productName: brand,
              sku: style || card.folio,
              barcode: baseBarcode,
              size: `${card.totalPairs}p`,
              color: color,
              labelLine: model,
              labelSubline: `${style} · ${card.folio}`,
              styleCode: style,
              sizeRange: range,
              materialUpper: upper,
              materialLining: lining,
              materialSole: sole,
              modelCode: model,
              internalCode: card.folio,
              folio: card.folio,
              orderFolio: card.orderFolio,
              workOrderFolio: card.workOrderFolio || '',
              customerName: card.customerName || '',
              quantityOnHand: card.totalPairs,
              salePrice: 0,
              effectivePrice: 0
            }
          })
        }
      }
    }

    // Filtrado por parcialidades si el usuario especificó un rango o lista (ej: "1,5,6,7" o "1-20")
    if (labelPartialityFilter.trim()) {
      const allowed = parsePartialities(labelPartialityFilter, list.length)
      if (allowed.size > 0) {
        return list.filter((item) => allowed.has(item.index))
      }
    }

    return list
  }, [selectedCardsForLabels, labelPrintMode, labelCopiesPerItem, labelPartialityFilter, atadoCount, atadoCustomText, companyPairsPerBox])

  const handlePrintLabels = (mode?: 'per_pair' | 'per_card' | 'atado') => {
    if (mode && mode !== labelPrintMode) {
      setLabelPrintMode(mode)
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print()
      })
    })
  }

  const currentWorkingSchedule = useMemo(() => {
    return (
      schedules.find((s) => s.weekCode === 'SEM-55') ||
      schedules.find((s) => s.status === 'in_progress') ||
      schedules.find((s) => s.year === 2026 && s.status === 'open') ||
      schedules[0]
    )
  }, [schedules])

  const displayedCards = useMemo(() => {
    let list = cards
    if (cardSearch.trim()) {
      const q = cardSearch.trim().toLowerCase()
      list = list.filter(
        (c) =>
          (c.folio || '').toLowerCase().includes(q) ||
          (c.customerName || '').toLowerCase().includes(q) ||
          (c.modelo || '').toLowerCase().includes(q) ||
          (c.estilo || '').toLowerCase().includes(q) ||
          (c.materialCorte || '').toLowerCase().includes(q) ||
          (c.weekCode || '').toLowerCase().includes(q) ||
          (c.orderFolio || '').toLowerCase().includes(q) ||
          (c.workOrderFolio || '').toLowerCase().includes(q)
      )
    }
    return list
  }, [cards, cardSearch])

  const totalCardPages = Math.max(1, Math.ceil(displayedCards.length / cardPageSize))
  const paginatedCards = useMemo(() => {
    const start = (cardPage - 1) * cardPageSize
    return displayedCards.slice(start, start + cardPageSize)
  }, [displayedCards, cardPage, cardPageSize])

  return (
    <div className="erp-workspace space-y-2">
      {/* =====================================================================
          BARRA PRINCIPAL DE HERRAMIENTAS Y ACCIONES DE PRODUCCIÓN (GLASSMORPHISM & LINEAR STYLE)
         ===================================================================== */}
      <div className="rounded-2xl p-1 bg-gradient-to-r from-slate-200/80 via-blue-100/50 to-amber-100/50 dark:from-slate-800 dark:via-slate-800/60 dark:to-slate-700/60 shadow-sm">
        <div className="relative rounded-[14px] bg-white/70 dark:bg-slate-900/75 backdrop-blur-xl border border-white/80 dark:border-slate-800/80 shadow-sm p-3 transition-all">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Lado Izquierdo: Título del Módulo y Acciones de Operación */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2.5 pr-3 border-r border-slate-200 dark:border-slate-800">
                <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700/60 shadow-xs">
                  <Factory size={16} className="text-sky-600 dark:text-sky-400" />
                </div>
                <div>
                  <h1 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    Control de Producción e Insumos
                  </h1>
                  <p className="text-[11px] text-slate-400 font-normal">
                    Barranca Boots · Planta de Fabricación
                  </p>
                </div>
              </div>

              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={startNewExcelOrder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-semibold text-xs shadow-xs transition-colors cursor-pointer"
                    title="Abrir hoja de captura matricial de pedido estilo Excel"
                  >
                    <FileSpreadsheet size={13} />
                    <span>+ Capturar Pedido</span>
                  </button>

                  {selectedOrderIdsForSchedule.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openAssignOrdersModal(selectedOrderIdsForSchedule)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer animate-pulse"
                    >
                      <Sparkles size={13} />
                      <span>Programar ({selectedOrderIdsForSchedule.length}) OP</span>
                    </button>
                  )}
                </>
              )}

              {/* Menú desplegable compacto Acciones ▾ */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setHeaderActionsOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-xs font-medium shadow-xs transition-colors cursor-pointer"
                >
                  <span>Acciones</span>
                  <ChevronDown size={13} className={`transition-transform duration-150 ${headerActionsOpen ? 'rotate-180' : ''}`} />
                </button>

                {headerActionsOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setHeaderActionsOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute left-0 mt-1.5 w-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 z-40 text-xs text-slate-700 dark:text-slate-200 divide-y divide-slate-100 dark:divide-slate-800">
                      <div className="py-1">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderActionsOpen(false)
                              setScheduleModalOpen(true)
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                          >
                            <Calendar size={13} className="text-slate-400" />
                            <span>+ Nueva Semana</span>
                          </button>
                        )}
                        {selectedScheduleDetail && selectedScheduleDetail.cards.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderActionsOpen(false)
                              setPrintWeeklySchedule(true)
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                          >
                            <Printer size={13} className="text-emerald-600" />
                            <span>Imprimir Programa</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setHeaderActionsOpen(false)
                            navigate('/technical-sheets')
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                        >
                          <FileSpreadsheet size={13} className="text-brand-600" />
                          <span>Fichas Técnicas (BOM)</span>
                        </button>
                      </div>
                      <div className="py-1">
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => {
                            setHeaderActionsOpen(false)
                            void loadAll(selectedScheduleId)
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-left transition-colors cursor-pointer"
                        >
                          <RefreshCw size={13} className={loading ? 'animate-spin text-sky-600' : 'text-slate-400'} />
                          <span>{loading ? 'Cargando datos...' : 'Actualizar datos'}</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Lado Derecho: Selector de Semana Activa + Indicadores Clave en fila alineada */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Semana Activa:
                </span>
                <select
                  value={selectedScheduleId}
                  onChange={(e) => void handleSelectSchedule(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                >
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id} className="dark:bg-slate-900">
                      {s.weekCode} ({s.scheduledPairs}/{s.capacityPairs}p)
                    </option>
                  ))}
                </select>
              </div>

              {/* Píldoras de Métricas en Colores Pastel Suaves */}
              <div className="flex items-center gap-1.5 text-xs">
                <div className="px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/60 dark:text-amber-200 font-medium">
                  Por Prog: <strong className="font-semibold font-mono tabular-nums">{stats?.pendingOrdersCount ?? 0}</strong> <span className="text-[10px] text-amber-700 dark:text-amber-300 font-mono tabular-nums">({stats?.pendingPairsTotal ?? 0}p)</span>
                </div>
                <div className="px-2.5 py-1 rounded-md border border-sky-200 bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:border-sky-800/60 dark:text-sky-200 font-medium">
                  OP: <strong className="font-semibold font-mono tabular-nums">{stats?.workOrdersCount ?? 0}</strong> <span className="text-[10px] text-sky-700 dark:text-sky-300 font-mono tabular-nums">({stats?.scheduledPairsThisWeek ?? 0}p)</span>
                </div>
                <div className="px-2.5 py-1 rounded-md border border-purple-200 bg-purple-50 text-purple-900 dark:bg-purple-950/40 dark:border-purple-800/60 dark:text-purple-200 font-medium">
                  Tarjetas: <strong className="font-semibold font-mono tabular-nums">{stats?.totalCardsActive ?? 0}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('materials_warehouse')
                    setMatSubTab('alerts_mrp')
                  }}
                  className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                    shortageAlertsCount > 0
                      ? 'border-rose-200 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/60 dark:text-rose-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800/60 dark:text-emerald-200'
                  }`}
                >
                  Insumos: {shortageAlertsCount > 0 ? `⚠ ${shortageAlertsCount} Faltantes` : '✔ OK'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {/* BANNER DE ALERTA DE INSUMOS DE ALTO CONTRASTE */}
      {shortageAlertsCount > 0 && activeTab !== 'materials_warehouse' && (
        <div className="rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 text-xs">
            <AlertTriangle size={15} className="text-amber-600 shrink-0" />
            <span>
              <strong>AVISO DE ALMACÉN DE INSUMOS:</strong> La programación actual ({requirementsReport?.totalPairsAnalyzed || 0} pares) carece de{' '}
              <strong className="underline">{shortageAlertsCount} insumos</strong> (corte, suela o adhesivo) que requieren orden de compra.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('materials_warehouse')
                setMatSubTab('alerts_mrp')
              }}
              className="erp-btn"
            >
              <Boxes size={12} />
              <span>Ver Faltantes ({shortageAlertsCount})</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openBulkOrderAllShortages}
                className="erp-btn erp-btn-primary"
              >
                <ShoppingCart size={12} />
                <span>Generar OC</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          CONTENEDOR DE VISTAS OPERATIVAS DE PRODUCCIÓN
         ===================================================================== */}
      <div>

        {/* =====================================================================
            PESTAÑA 1: PEDIDOS DE CLIENTES (CAPTURA EN MODAL + MAESTRO-DETALLE)
           ===================================================================== */}
        {activeTab === 'orders' && (
          <div className="space-y-2.5 pt-2">
            {/* MODAL DE CAPTURA Y EDICIÓN DE PEDIDO ESTILO EXCEL (NO VICIA LA PANTALLA) */}
            <Modal
              open={showExcelOrderCapture}
              onClose={() => {
                setShowExcelOrderCapture(false)
                setCustomerDrawerOpen(false)
              }}
              size="full"
              title={
                <div className="flex items-center gap-2">
                  <FileSpreadsheet size={16} className="text-orange-600 dark:text-orange-400" />
                  <span>
                    {orderForm.id
                      ? `EDITANDO PEDIDO EN HOJA DE CÁLCULO: ${orderForm.orderFolio}`
                      : 'HOJA DE CAPTURA DE NUEVO PEDIDO DE PRODUCCIÓN (ESTILO EXCEL)'}
                  </span>
                </div>
              }
              headerActions={
                <button
                  type="button"
                  onClick={() => {
                    setCustomerDrawerOpen((prev) => !prev)
                    setQuickCustomerError('')
                  }}
                  className={`erp-btn flex items-center gap-1.5 font-bold transition-all ${
                    customerDrawerOpen
                      ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                      : 'bg-sky-50 text-sky-800 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-200'
                  }`}
                  title="Abrir panel lateral para dar de alta a un cliente nuevo sin salir de la hoja de pedido"
                >
                  <UserPlus size={14} className={customerDrawerOpen ? 'text-white' : 'text-sky-600 dark:text-sky-400'} />
                  <span>{customerDrawerOpen ? 'Cerrar Panel Cliente' : '+ Nuevo Cliente'}</span>
                </button>
              }
              description="Usa Tab para avanzar entre celdas como en Excel. Captura los modelos, materiales y corrida de tallas (10 a 32)."
              footer={
                <div className="flex flex-wrap items-center justify-between w-full gap-2">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-ink-muted">
                      Filas: <strong className="text-ink font-mono tabular-nums">{orderForm.lines.length}</strong>
                    </span>
                    <span className="text-ink-muted">
                      Lotes: <strong className="text-ink font-mono tabular-nums">{orderDraftTotals.totalLotes}</strong>
                    </span>
                    <span className="text-ink-muted">
                      Gran Total:{' '}
                      <strong className="text-orange-600 dark:text-orange-400 text-sm font-bold font-mono tabular-nums">
                        {orderDraftTotals.totalPairs} pares
                      </strong>
                    </span>
                    <span className="text-ink-muted hidden md:inline">
                      Importe Estimado:{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400 font-bold font-mono tabular-nums">
                        {money(orderDraftTotals.totalAmount)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOrderForm((prev) => ({
                          ...prev,
                          lines: [...prev.lines, newOrderDraftLine()]
                        }))
                      }
                      className="erp-btn"
                    >
                      <Plus size={13} />
                      <span>+ Insertar Fila de Modelo</span>
                    </button>
                    <Button variant="secondary" onClick={() => setShowExcelOrderCapture(false)}>
                      Cerrar / Cancelar
                    </Button>
                    <Button
                      variant="primary"
                      disabled={savingOrder}
                      loading={savingOrder}
                      onClick={() => void handleSaveOrder()}
                    >
                      <Save size={14} className="mr-1" />
                      <span>{savingOrder ? 'Guardando...' : 'Guardar Pedido'}</span>
                    </Button>
                  </div>
                </div>
              }
            >
              <div className="relative overflow-hidden min-h-[500px]">
                <div className={`space-y-3 transition-all duration-200 ${customerDrawerOpen ? 'pr-84 md:pr-96' : ''}`}>
                {/* Datos Generales del Pedido */}
                <div className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 grid grid-cols-2 md:grid-cols-5 gap-2.5">
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="erp-label !mb-0">Catálogo de Clientes</label>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerDrawerOpen(true)
                          setQuickCustomerError('')
                        }}
                        className="text-[10px] font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                        title="Registrar cliente nuevo en catálogo sin salir"
                      >
                        <UserPlus size={11} />
                        <span>+ Alta Rápida</span>
                      </button>
                    </div>
                    <select
                      value={orderForm.customerId}
                      onChange={(e) => {
                        const cid = e.target.value
                        const found = customers.find((c) => c.id === cid)
                        setOrderForm((prev) => ({
                          ...prev,
                          customerId: cid,
                          customerName: found ? found.name : prev.customerName,
                          customerCity: found?.city || prev.customerCity,
                          customerPhone: found?.phone || prev.customerPhone
                        }))
                      }}
                      className="erp-select"
                    >
                      <option value="">-- Captura manual --</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code ? `[${c.code}] ` : ''}
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="erp-label">Nombre del Cliente *</label>
                    <input
                      type="text"
                      value={orderForm.customerName}
                      onChange={(e) =>
                        setOrderForm((prev) => ({ ...prev, customerName: e.target.value }))
                      }
                      placeholder="Nombre o Razón Social"
                      className="erp-input"
                    />
                  </div>

                  <div>
                    <label className="erp-label">Ciudad / Destino</label>
                    <input
                      type="text"
                      value={orderForm.customerCity}
                      onChange={(e) =>
                        setOrderForm((prev) => ({ ...prev, customerCity: e.target.value }))
                      }
                      className="erp-input"
                    />
                  </div>

                  <div>
                    <label className="erp-label">Prioridad / Entrega</label>
                    <div className="grid grid-cols-2 gap-1">
                      <select
                        value={orderForm.priority}
                        onChange={(e) =>
                          setOrderForm((prev) => ({
                            ...prev,
                            priority: e.target.value as 'normal' | 'alta' | 'urgente'
                          }))
                        }
                        className="erp-select"
                      >
                        <option value="normal">Normal</option>
                        <option value="alta">Alta</option>
                        <option value="urgente">Urgente</option>
                      </select>
                      <input
                        type="date"
                        value={orderForm.promisedDate}
                        onChange={(e) =>
                          setOrderForm((prev) => ({ ...prev, promisedDate: e.target.value }))
                        }
                        className="erp-input"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="erp-label">Observaciones de Planta</label>
                    <input
                      type="text"
                      value={orderForm.notes}
                      onChange={(e) =>
                        setOrderForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                      placeholder="Troquel, herraje, empaque..."
                      className="erp-input"
                    />
                  </div>
                </div>

                {/* CUADRÍCULA EDITABLE ESTILO TABLA DE PEDIDOS */}
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                  {/* Barra de Presets Rápidos de Corrida */}
                  <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Autollenar Corrida en Última Fila:
                      </span>
                      {CORRIDA_PRESETS.map((pr) => (
                        <button
                          key={pr.label}
                          type="button"
                          onClick={() => {
                            setSizeBand(pr.band)
                            setOrderForm((prev) => {
                              const lastIdx = prev.lines.length - 1
                              return {
                                ...prev,
                                lines: prev.lines.map((l, i) =>
                                  i === lastIdx
                                    ? { ...l, corrida: pr.range, tallas: { ...pr.tallas } }
                                    : l
                                )
                              }
                            })
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-semibold shadow-xs transition-colors cursor-pointer"
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>
                    <div className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                      Filas: {orderForm.lines.length} | Lotes: {orderDraftTotals.totalLotes} | Total Pares:{' '}
                      <span className="text-orange-600 dark:text-orange-400 font-bold">
                        {orderDraftTotals.totalPairs}
                      </span>
                    </div>
                  </div>

                  <div className="erp-grid-wrap">
                    <table className="erp-grid">
                    <thead>
                      <tr>
                        <th className="w-7 text-center data-cell-num">#</th>
                        <th className="min-w-[130px] data-cell-primary">Catálogo</th>
                        <th className="min-w-[85px]">Marca</th>
                        <th className="min-w-[65px]">Estilo</th>
                        <th className="min-w-[135px]">Modelo</th>
                        <th className="min-w-[115px]">Color</th>
                        <th className="min-w-[115px]">Corte (Material)</th>
                        <th className="min-w-[110px]">Forro</th>
                        <th className="min-w-[85px]">Suela</th>
                        <th className="min-w-[68px]">Corrida</th>
                        <th className="w-14 text-center bg-amber-100/80 dark:bg-amber-950/60 data-cell-num">
                          Lotes
                        </th>
                        {captureFormSizes.map((sz) => (
                          <th
                            key={sz}
                            className="w-10 min-w-[38px] text-center font-mono bg-sky-100/80 dark:bg-sky-950/60 text-slate-900 dark:text-sky-300 font-extrabold text-[11px] select-none data-cell-num"
                            title={`Punto ${sz}`}
                          >
                            {formatShoeSize(sz)}
                          </th>
                        ))}
                        <th className="w-16 text-right data-cell-num">P/Lote</th>
                        <th className="w-20 text-right bg-emerald-100/80 dark:bg-emerald-950/50 data-cell-num">
                          Total Pares
                        </th>
                        <th className="w-8 text-center data-cell-actions">✕</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderForm.lines.map((line, idx) => {
                        const st = calcDraftLineStats(line)
                        return (
                          <tr key={line.key}>
                            <td className="erp-row-num data-cell-num">{idx + 1}</td>
                            <td className="!p-0.5 data-cell-primary">
                              <select
                                value=""
                                onChange={(e) => {
                                  const prod = catalogProducts.find((p) => p.id === e.target.value)
                                  if (!prod) return
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key
                                        ? {
                                            ...l,
                                            marca: prod.labelLine || 'Nova Kids',
                                            modelo: prod.name || l.modelo,
                                            estilo: prod.styleCode || prod.sku || l.estilo,
                                            materialCorte: prod.materialUpper || l.materialCorte,
                                            materialForro: prod.materialLining || l.materialForro,
                                            materialSuela: prod.materialSole || 'Ranil',
                                            corrida: prod.sizeRange || l.corrida
                                          }
                                        : l
                                    )
                                  }))
                                }}
                                className="erp-cell-input !font-normal text-[11px]"
                              >
                                <option value="">⚡ Elegir...</option>
                                {catalogProducts.slice(0, 80).map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.styleCode ? `${p.styleCode} - ` : ''}
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.marca}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key ? { ...l, marca: e.target.value } : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.estilo}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key ? { ...l, estilo: e.target.value } : l
                                    )
                                  }))
                                }
                                className="erp-cell-input font-mono font-black"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.modelo}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key ? { ...l, modelo: e.target.value } : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.color}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key ? { ...l, color: e.target.value } : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.materialCorte}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key
                                        ? { ...l, materialCorte: e.target.value }
                                        : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.materialForro}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key
                                        ? { ...l, materialForro: e.target.value }
                                        : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.materialSuela}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key
                                        ? { ...l, materialSuela: e.target.value }
                                        : l
                                    )
                                  }))
                                }
                                className="erp-cell-input"
                              />
                            </td>
                            <td className="!p-0.5">
                              <input
                                type="text"
                                value={line.corrida}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key ? { ...l, corrida: e.target.value } : l
                                    )
                                  }))
                                }
                                className="erp-cell-input font-mono text-center"
                              />
                            </td>
                              <td className="!p-0.5 bg-amber-50/70 dark:bg-amber-950/30 data-cell-num">
                              <input
                                type="number"
                                min={1}
                                value={line.lotesCount}
                                onChange={(e) =>
                                  setOrderForm((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) =>
                                      l.key === line.key
                                        ? { ...l, lotesCount: e.target.value }
                                        : l
                                    )
                                  }))
                                }
                                className="erp-cell-input text-center font-mono font-black [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </td>
                            {captureFormSizes.map((sz) => {
                              const val = line.tallas[sz] || ''
                              const hasQty = Number(val) > 0
                              return (
                                <td
                                  key={sz}
                                  className={`!p-0.5 data-cell-num ${
                                    hasQty
                                      ? 'bg-amber-100/90 dark:bg-amber-950/80 font-black'
                                      : ''
                                  }`}
                                >
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={val}
                                    placeholder="·"
                                    onChange={(e) => {
                                      const sanitized = e.target.value.replace(/[^0-9]/g, '')
                                      setOrderForm((prev) => ({
                                        ...prev,
                                        lines: prev.lines.map((l) =>
                                          l.key === line.key
                                            ? {
                                                ...l,
                                                tallas: { ...l.tallas, [sz]: sanitized }
                                              }
                                            : l
                                        )
                                      }))
                                    }}
                                    className="erp-cell-input text-center font-mono font-black text-xs text-slate-950 dark:text-amber-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                </td>
                              )
                            })}
                            <td className="text-right font-mono font-bold data-cell-num">
                              {st.pairsPerLote}p
                            </td>
                            <td className="text-right font-mono font-black bg-emerald-50/80 dark:bg-emerald-950/30 data-cell-num">
                              {st.totalPairs} pares
                            </td>
                            <td className="text-center data-cell-actions">
                              {orderForm.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOrderForm((prev) => ({
                                      ...prev,
                                      lines: prev.lines.filter((l) => l.key !== line.key)
                                    }))
                                  }
                                  className="text-rose-600 hover:text-rose-800 cursor-pointer"
                                  title="Eliminar fila"
                                >
                                  ✕
                                </button>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={10} className="text-right">
                          TOTALES DEL PEDIDO EN CAPTURA:
                        </td>
                        <td className="text-right font-mono font-black data-cell-num">
                          {orderDraftTotals.totalLotes}
                        </td>
                        {captureFormSizes.map((sz) => {
                          const colSum = orderForm.lines.reduce((acc, l) => {
                            const lotes = Math.max(1, parseInt(l.lotesCount, 10) || 1)
                            const q = parseInt(l.tallas[sz] || '0', 10) || 0
                            return acc + q * lotes
                          }, 0)
                          return (
                            <td
                              key={sz}
                              className={`text-center font-mono font-bold text-xs data-cell-num ${
                                colSum > 0
                                  ? 'bg-amber-100/90 dark:bg-amber-950/80 font-black text-slate-950 dark:text-amber-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {colSum > 0 ? colSum : ''}
                            </td>
                          )
                        })}
                        <td />
                        <td className="text-right font-mono font-black text-emerald-800 dark:text-emerald-300 data-cell-num">
                          {orderDraftTotals.totalPairs} pares
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              {/* SIDEBAR DESLIZABLE (DRAWER) DENTRO DEL MODAL: REGISTRO RÁPIDO DE CLIENTE */}
              {customerDrawerOpen && (
                <div className="absolute top-0 right-0 bottom-0 w-80 md:w-92 bg-white dark:bg-slate-900 border-l border-slate-300 dark:border-slate-700 shadow-2xl z-30 flex flex-col p-3.5 animate-in slide-in-from-right duration-200">
                  {/* Drawer Header */}
                  <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300">
                        <UserPlus size={15} />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-tight">
                          Nuevo Cliente · Catálogo
                        </h3>
                        <p className="text-[10px] text-slate-500">
                          Se guardará y seleccionará en este pedido
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomerDrawerOpen(false)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                      title="Cerrar panel lateral"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {quickCustomerError && (
                    <div className="mt-2 p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                      {quickCustomerError}
                    </div>
                  )}

                  {/* Drawer Form Fields */}
                  <div className="flex-1 overflow-y-auto space-y-2 py-2.5 text-xs">
                    <div>
                      <label className="erp-label">
                        <span className="text-red-500 font-bold mr-0.5">*</span> Nombre o Razón Social:
                      </label>
                      <input
                        type="text"
                        value={quickCustomerForm.name}
                        onChange={(e) => setQuickCustomerForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="Ej. Zapatería Don Pedro / Boutique León"
                        autoFocus
                        className="erp-input font-bold"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="erp-label">Teléfono / WhatsApp:</label>
                        <input
                          type="text"
                          value={quickCustomerForm.phone}
                          onChange={(e) => setQuickCustomerForm((p) => ({ ...p, phone: e.target.value }))}
                          placeholder="477 123 4567"
                          className="erp-input font-mono"
                        />
                      </div>
                      <div>
                        <label className="erp-label">Ciudad / Destino:</label>
                        <input
                          type="text"
                          value={quickCustomerForm.city}
                          onChange={(e) => setQuickCustomerForm((p) => ({ ...p, city: e.target.value }))}
                          placeholder="León, Gto."
                          className="erp-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="erp-label">Dirección / Entrega:</label>
                      <input
                        type="text"
                        value={quickCustomerForm.address}
                        onChange={(e) => setQuickCustomerForm((p) => ({ ...p, address: e.target.value }))}
                        placeholder="Calle, número, colonia"
                        className="erp-input"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="erp-label">RFC / Tax ID:</label>
                        <input
                          type="text"
                          value={quickCustomerForm.taxId}
                          onChange={(e) => setQuickCustomerForm((p) => ({ ...p, taxId: e.target.value }))}
                          placeholder="XAXX010101000"
                          className="erp-input font-mono uppercase"
                        />
                      </div>
                      <div>
                        <label className="erp-label">Nivel de Cliente:</label>
                        <select
                          value={quickCustomerForm.customerTier}
                          onChange={(e) =>
                            setQuickCustomerForm((p) => ({
                              ...p,
                              customerTier: e.target.value as 'general' | 'wholesale'
                            }))
                          }
                          className="erp-select font-semibold"
                        >
                          <option value="general">General</option>
                          <option value="wholesale">Mayorista</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="erp-label">Observaciones / Transporte:</label>
                      <textarea
                        value={quickCustomerForm.notes}
                        onChange={(e) => setQuickCustomerForm((p) => ({ ...p, notes: e.target.value }))}
                        placeholder="Paquetería, crédito acordado, etc."
                        rows={2}
                        className="erp-input !h-auto py-1 w-full"
                      />
                    </div>
                  </div>

                  {/* Drawer Footer Actions */}
                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCustomerDrawerOpen(false)}
                      className="erp-btn"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={savingQuickCustomer}
                      onClick={() => void handleSaveQuickCustomer()}
                      className="erp-btn erp-btn-primary flex items-center gap-1 font-bold"
                    >
                      <Save size={13} />
                      <span>{savingQuickCustomer ? 'Guardando...' : 'Guardar y Asignar'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            </Modal>



            {/* TABLA MAESTRA DE PEDIDOS DE CLIENTES (ESTILO LINEAR / STRIPE / SAAS) */}
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
              <TableToolbar
                title="Pedidos de Clientes"
                count={orders.length}
                countLabel="pedidos"
                icon={<ClipboardList size={15} />}
                primaryAction={
                  canManage ? (
                    <button
                      type="button"
                      onClick={startNewExcelOrder}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 cursor-pointer"
                      title="Capturar nuevo pedido en modal"
                    >
                      <Plus size={14} />
                      <span>Nuevo Pedido</span>
                    </button>
                  ) : undefined
                }
                search={{
                  value: orderSearch,
                  onChange: setOrderSearch,
                  placeholder: 'Buscar folio, cliente, modelo...'
                }}
                filters={
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="h-9 w-[190px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
                  >
                    <option value="">Todos los Estatus</option>
                    <option value="pending">Pendientes por Programar</option>
                    <option value="partially_scheduled">Parcialmente Programados</option>
                    <option value="scheduled">Programados (En OP)</option>
                    <option value="in_production">En Piso de Producción</option>
                    <option value="completed">Terminados</option>
                  </select>
                }
                groupBy={orderGroupBy}
                onGroupByChange={changeOrderGroupBy}
                groupOptions={ORDER_GROUP_OPTIONS}
                gear={ordersColMgr.renderGearButton('h-9 w-9 rounded-md border border-slate-200 bg-white text-[13px] dark:border-slate-700 dark:bg-slate-800')}
              />

              <div className="w-full overflow-x-auto max-h-[calc(100vh-230px)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                      {ordersColMgr.isColVisible('num') && (
                        <th className="w-8 text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3 select-none whitespace-nowrap data-cell-num">
                          #
                        </th>
                      )}
                      {ordersColMgr.isColVisible('select') && (
                        <th className="w-8 text-center py-2.5 px-2 select-none whitespace-nowrap data-cell-actions">
                          <input
                            type="checkbox"
                            checked={
                              orders.length > 0 &&
                              selectedOrderIdsForSchedule.length === orders.length
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedOrderIdsForSchedule(orders.map((o) => o.id))
                              } else {
                                setSelectedOrderIdsForSchedule([])
                              }
                            }}
                            className="rounded border-slate-300 text-slate-900 focus:ring-0 cursor-pointer"
                          />
                        </th>
                      )}
                      {ordersColMgr.isColVisible('folio') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-primary">
                          Folio / Cliente
                        </th>
                      )}
                      {ordersColMgr.isColVisible('city') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                          Ciudad / Destino
                        </th>
                      )}
                      {ordersColMgr.isColVisible('priority') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                          Prioridad
                        </th>
                      )}
                      {ordersColMgr.isColVisible('promisedDate') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-date">
                          Fecha Promesa
                        </th>
                      )}
                      {ordersColMgr.isColVisible('schedule') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                          Semana Asignada
                        </th>
                      )}
                      {ordersColMgr.isColVisible('lotes') && (
                        <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                          Lotes
                        </th>
                      )}
                      {ordersColMgr.isColVisible('totalPairs') && (
                        <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                          Total Pares
                        </th>
                      )}
                      {ordersColMgr.isColVisible('cards') && (
                        <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                          Tarjetas
                        </th>
                      )}
                      {ordersColMgr.isColVisible('status') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                          Estatus Operativo
                        </th>
                      )}
                      {/* Columnas Complejas Relacionadas (+) */}
                      {ordersColMgr.isColVisible('rel_phone') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-indigo-700 dark:text-indigo-300 py-2.5 px-3.5 bg-indigo-50/40 dark:bg-indigo-950/20 select-none whitespace-nowrap">
                          Teléfono (+ Clientes)
                        </th>
                      )}
                      {ordersColMgr.isColVisible('rel_total_amount') && (
                        <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-emerald-700 dark:text-emerald-300 py-2.5 px-3.5 bg-emerald-50/40 dark:bg-emerald-950/20 select-none whitespace-nowrap data-cell-num">
                          Importe (+ Ventas)
                        </th>
                      )}
                      {ordersColMgr.isColVisible('rel_created_at') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-600 dark:text-slate-300 py-2.5 px-3.5 bg-slate-100/40 dark:bg-slate-800/20 select-none whitespace-nowrap data-cell-date">
                          Fecha Captura (+ Auditoría)
                        </th>
                      )}
                      {ordersColMgr.isColVisible('rel_notes') && (
                        <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-600 dark:text-slate-300 py-2.5 px-3.5 bg-slate-100/40 dark:bg-slate-800/20 select-none whitespace-nowrap">
                          Notas (+ Instrucciones)
                        </th>
                      )}
                      {ordersColMgr.isColVisible('actions') && (
                        <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-actions">
                          <span>Acciones</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {orderTableRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={visibleOrderColumnCount}
                            onToggle={() => toggleOrderGroup(row.key)}
                            sumLabel="Total Pares"
                          />
                        )
                      }
                      const ord = row.row
                      const active = selectedOrderId === ord.id
                      const checked = selectedOrderIdsForSchedule.includes(ord.id)
                      const stMeta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.pending
                      return (
                        <tr
                          key={ord.id}
                          onClick={() => setSelectedOrderId(ord.id)}
                          onDoubleClick={() => void handleOpenProgramModal(ord.id)}
                          className={`border-b border-slate-200/70 dark:border-slate-800 transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-50/80 dark:bg-sky-950/40 ring-1 ring-inset ring-sky-300/60'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          {ordersColMgr.isColVisible('num') && (
                            <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px] data-cell-num">
                              {row.index + 1}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('select') && (
                            <td className="py-3 px-2 text-center data-cell-actions" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedOrderIdsForSchedule((prev) => [...prev, ord.id])
                                  } else {
                                    setSelectedOrderIdsForSchedule((prev) =>
                                      prev.filter((id) => id !== ord.id)
                                    )
                                  }
                                }}
                                className="rounded border-slate-300 text-slate-900 focus:ring-0 cursor-pointer"
                              />
                            </td>
                          )}
                          {ordersColMgr.isColVisible('folio') && (
                            <td className="py-3 px-3.5 align-middle data-cell-primary">
                              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 text-xs leading-tight">
                                {ord.orderFolio}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-normal truncate max-w-[220px] mt-0.5">
                                {ord.customerName}
                              </div>
                            </td>
                          )}
                          {ordersColMgr.isColVisible('city') && (
                            <td className="py-3 px-3.5 align-middle text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {ord.customerCity || 'León, Gto.'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('priority') && (
                            <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    ord.priority === 'urgente' || ord.priority === 'alta'
                                      ? 'bg-red-500'
                                      : (ord.priority as string) === 'media'
                                      ? 'bg-amber-400'
                                      : 'bg-slate-400'
                                  }`}
                                />
                                <span className="capitalize">{ord.priority || 'Normal'}</span>
                              </div>
                            </td>
                          )}
                          {ordersColMgr.isColVisible('promisedDate') && (
                            <td className="py-3 px-3.5 align-middle font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap data-cell-date">
                              {ord.promisedDate ? fmtDate(ord.promisedDate) : '—'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('schedule') && (
                            <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                              {ord.scheduleCode ? (
                                <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800">
                                  {ord.scheduleCode}
                                </span>
                              ) : (
                                <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700">
                                  Sin semana
                                </span>
                              )}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('lotes') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap data-cell-num">
                              {ord.totalLotes}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('totalPairs') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap data-cell-num">
                              {ord.totalPairs}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('cards') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap data-cell-num">
                              {ord.cardsCount || 0}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('status') && (
                            <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700">
                                {stMeta.label}
                              </span>
                            </td>
                          )}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {ordersColMgr.isColVisible('rel_phone') && (
                            <td className="py-3 px-3.5 align-middle font-mono text-indigo-700 dark:text-indigo-300 bg-indigo-50/20 whitespace-nowrap">
                              {ord.customerPhone || '—'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('rel_total_amount') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/20 whitespace-nowrap data-cell-num">
                              {ord.totalAmount ? money(ord.totalAmount) : '—'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('rel_created_at') && (
                            <td className="py-3 px-3.5 align-middle font-mono tabular-nums text-slate-500 text-xs whitespace-nowrap data-cell-date">
                              {ord.createdAt ? fmtDate(ord.createdAt) : '—'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('rel_notes') && (
                            <td className="py-3 px-3.5 align-middle text-slate-600 dark:text-slate-300 text-xs truncate max-w-[200px]" title={ord.notes || ''}>
                              {ord.notes || '—'}
                            </td>
                          )}
                          {ordersColMgr.isColVisible('actions') && (
                            <td className="py-3 px-3.5 text-right whitespace-nowrap data-cell-actions" onClick={(e) => e.stopPropagation()}>
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenProgramModal(ord.id)}
                                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer shadow-xs ${
                                    ord.scheduleId
                                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                                      : 'bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                                  }`}
                                  title="Ver detalle del pedido y programar asignando folio manual de tarjeta"
                                >
                                  {ord.scheduleId ? 'Editar OP' : 'Programar'}
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
                    <tr className="font-semibold text-slate-700 dark:text-slate-300">
                      <td colSpan={7} className="py-3 px-3.5 text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                        Totales en tabla ({orders.length} pedidos):
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 data-cell-num">
                        {ordersGridTotals.lotes}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 data-cell-num">
                        {ordersGridTotals.pairs} pares
                      </td>
                      <td colSpan={5} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 2: PROGRAMACIÓN SEMANAL Y ÓRDENES DE PRODUCCIÓN CONSOLIDADAS
           ===================================================================== */}
        {activeTab === 'programming' && (
          <div className="space-y-2.5 pt-2">
            {/* Barra de Selección de Semana Laboral tipo WinForms */}
            <div className="erp-groupbox">
              <div className="erp-groupbox-header flex-wrap gap-2 justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar size={15} className="text-orange-500" />
                  <span className="font-bold text-xs uppercase tracking-wide">
                    Semana en Programación:
                  </span>
                  <span className="font-mono font-black text-xs px-2.5 py-1 rounded bg-orange-100 text-orange-950 dark:bg-orange-950/80 dark:text-orange-200 border border-orange-400">
                    {selectedScheduleDetail?.weekCode || schedules.find((s) => s.id === selectedScheduleId)?.weekCode || 'Semana Activa'}
                    {selectedScheduleDetail?.label ? ` — ${selectedScheduleDetail.label}` : ''}
                    {' '}({selectedScheduleDetail?.scheduledPairs || 0}/{selectedScheduleDetail?.capacityPairs || 0} pares)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={cardFolioQuery}
                      onChange={(e) => setCardFolioQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void handleSearchCardFolio(cardFolioQuery)
                        }
                      }}
                      placeholder="Buscar folio tarjeta..."
                      className="erp-input !h-8 !py-0 !text-xs font-mono font-bold w-36 sm:w-44 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      disabled={folioSearchBusy || !cardFolioQuery.trim()}
                      onClick={() => void handleSearchCardFolio(cardFolioQuery)}
                      className="erp-btn erp-btn-secondary !h-8 !px-2.5 !text-xs font-bold cursor-pointer"
                      title="Buscar tarjeta por folio en todas las semanas"
                    >
                      <Search size={13} className="text-orange-500" />
                      <span>Buscar Folio</span>
                    </button>
                  </div>

                  {orders.some((o) => !o.scheduleId) && canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        openAssignOrdersModal(
                          orders.filter((o) => !o.scheduleId).map((o) => o.id)
                        )
                      }
                      className="erp-btn erp-btn-success"
                    >
                      <Plus size={13} />
                      <span>
                        Integrar Pedidos Pendientes ({orders.filter((o) => !o.scheduleId).length})
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {selectedScheduleDetail && (
                <div className="p-2.5 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs bg-slate-100 dark:bg-slate-900">
                  <div>
                    <span className="erp-label">Semana Seleccionada</span>
                    <div className="font-bold">
                      {selectedScheduleDetail.weekCode} — {selectedScheduleDetail.label}
                    </div>
                  </div>
                  <div>
                    <span className="erp-label">Periodo Laboral</span>
                    <div className="font-mono font-bold">
                      {fmtDate(selectedScheduleDetail.startDate)} al{' '}
                      {fmtDate(selectedScheduleDetail.endDate)}
                    </div>
                  </div>
                  <div>
                    <span className="erp-label">Jefe / Supervisor de Planta</span>
                    <div className="font-bold">
                      {selectedScheduleDetail.supervisorName || 'Jefe de Producción'}
                    </div>
                  </div>
                  <div>
                    <span className="erp-label">Capacidad Semanal Ocupada</span>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-3 rounded bg-slate-300 dark:bg-slate-700 overflow-hidden border border-slate-500">
                        <div
                          className="h-full bg-orange-600"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (selectedScheduleDetail.scheduledPairs /
                                  Math.max(1, selectedScheduleDetail.capacityPairs)) *
                                  100
                              )
                            )}%`
                          }}
                        />
                      </div>
                      <span className="font-mono font-black">
                        {selectedScheduleDetail.scheduledPairs}/
                        {selectedScheduleDetail.capacityPairs}p
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Órdenes de Producción Consolidadas de la Semana (Hoja Maestra Matricial) */}
            {selectedScheduleDetail &&
              selectedScheduleDetail.workOrders.map((wo) => {
                const woSizes = getDynamicSizesFromItems(wo.cards || [])
                return (
                <div key={wo.id} className="erp-groupbox">
                  <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                        <FolderKanban size={15} />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Orden de Producción: <span className="font-mono">{wo.workOrderFolio}</span> · {wo.title}
                          </h3>
                          <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800">
                            {wo.cardsCount} Tarjetas Viajeras
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 font-normal mt-0.5">
                          Clientes ({wo.customersCount}): {wo.customersSummary}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPrintWeeklySchedule(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                        title="Muestra todos los pedidos que pertenecen a la semana seleccionada en formato horizontal idéntico a Excel"
                      >
                        <FileSpreadsheet size={13} />
                        <span>Imprimir Programación Semanal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrintTitle(
                            `Tarjetas de Producción · Orden ${wo.workOrderFolio} (${wo.weekCode})`
                          )
                          setPrintCards(wo.cards || [])
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <Printer size={13} />
                        <span>Imprimir Tarjetas Viajeras ({wo.cards?.length || 0})</span>
                      </button>
                      {progColMgr.renderGearButton()}
                    </div>
                  </div>

                  {/* Grilla Matricial Semanal: 1 Fila = 1 Tarjeta de Producción (Lote) con su Folio numérico contenida en su Pedido */}
                  <div className="erp-grid-wrap">
                    <table className="erp-grid">
                      <thead>
                        <tr>
                          {progColMgr.isColVisible('num') && <th className="w-8 text-center data-cell-num">#</th>}
                          {progColMgr.isColVisible('customer') && <th>Cliente</th>}
                          {progColMgr.isColVisible('model') && <th>Modelo</th>}
                          {progColMgr.isColVisible('corte') && <th>Piel (Corte)</th>}
                          {progColMgr.isColVisible('color') && <th>Color</th>}
                          {progColMgr.isColVisible('folio') && <th className="text-center font-mono data-cell-primary">Folio (Tarjeta)</th>}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {progColMgr.isColVisible('rel_order_folio') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Pedido (+ Cartera)
                            </th>
                          )}
                          {progColMgr.isColVisible('rel_priority') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Prioridad (+ Cartera)
                            </th>
                          )}
                          {progColMgr.isColVisible('rel_promised_date') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-date">
                              Fecha Entrega (+ Pedidos)
                            </th>
                          )}
                          {progColMgr.isColVisible('rel_forro') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Forro (+ BOM)
                            </th>
                          )}
                          {progColMgr.isColVisible('rel_suela') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Suela (+ BOM)
                            </th>
                          )}
                          {progColMgr.isColVisible('rel_barcode') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Código Barras (+ Trazabilidad)
                            </th>
                          )}
                          {progColMgr.isColVisible('sizes') &&
                            woSizes.map((sz) => (
                              <th
                                key={sz}
                                className="w-8 text-center font-mono bg-sky-100/70 dark:bg-sky-950/50 data-cell-num"
                              >
                                {sz}
                              </th>
                            ))}
                          {progColMgr.isColVisible('totalPairs') && (
                            <th className="text-right bg-emerald-100/80 dark:bg-emerald-950/50 font-bold data-cell-num">
                              Total Pares
                            </th>
                          )}
                          {progColMgr.isColVisible('stage') && <th>Área Actual</th>}
                          {progColMgr.isColVisible('actions') && (
                            <th className="text-right whitespace-nowrap data-cell-actions">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <span>Imprimir</span>
                                {progColMgr.renderGearButton()}
                              </div>
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {(wo.cards || []).map((card, idx) => {
                          return (
                            <tr key={card.id}>
                              {progColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                              {progColMgr.isColVisible('customer') && (
                                <td className="font-bold text-slate-900 dark:text-slate-100">
                                  <div>{card.customerName}</div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-500 font-normal">
                                    {card.promisedDate && <span>📅 {card.promisedDate}</span>}
                                    {(card.sourceOrdersFolios || card.orderFolio) && (
                                      <span>Ped: {card.sourceOrdersFolios || card.orderFolio}</span>
                                    )}
                                  </div>
                                </td>
                              )}
                              {progColMgr.isColVisible('model') && (
                                <td className="font-black text-slate-900 dark:text-slate-100">
                                  <div className="flex items-center gap-1">
                                    <span>{card.modelo || card.estilo}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        navigate(
                                          '/technical-sheets?model=' +
                                            encodeURIComponent(card.modelo || card.estilo)
                                        )
                                      }
                                      className="p-0.5 text-brand-600 hover:text-brand-800 hover:bg-brand-50 rounded"
                                      title={`Ver Ficha Técnica y BOM de ${card.modelo || card.estilo}`}
                                    >
                                      <FileSpreadsheet size={13} />
                                    </button>
                                  </div>
                                </td>
                              )}
                              {progColMgr.isColVisible('corte') && (
                                <td className="font-medium text-slate-800 dark:text-slate-200">
                                  {card.materialCorte || '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('color') && (
                                <td className="font-bold text-slate-800 dark:text-slate-200">
                                  <div>{card.color || '—'}</div>
                                  {card.notes && (
                                    <div className="text-[10px] text-amber-700 dark:text-amber-400 font-normal italic">
                                      📝 {card.notes}
                                    </div>
                                  )}
                                </td>
                              )}
                              {progColMgr.isColVisible('folio') && (
                                <td className="text-center font-mono font-black text-orange-800 dark:text-orange-300 data-cell-primary">
                                  <span className="inline-block px-2.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950 border border-orange-300 dark:border-orange-800 text-xs">
                                    {card.folio}
                                  </span>
                                </td>
                              )}
                              {/* Columnas Complejas Relacionadas (+) */}
                              {progColMgr.isColVisible('rel_order_folio') && (
                                <td className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                  {card.sourceOrdersFolios || card.orderFolio || '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('rel_priority') && (
                                <td className="font-bold uppercase text-[10px] bg-indigo-50/20">
                                  {card.priority || 'normal'}
                                </td>
                              )}
                              {progColMgr.isColVisible('rel_promised_date') && (
                                <td className="font-mono text-slate-600 dark:text-slate-300 bg-indigo-50/20 data-cell-date">
                                  {card.promisedDate ? fmtDate(card.promisedDate) : '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('rel_forro') && (
                                <td className="text-slate-700 dark:text-slate-300 text-xs bg-indigo-50/20">
                                  {card.materialForro || '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('rel_suela') && (
                                <td className="text-slate-700 dark:text-slate-300 text-xs bg-indigo-50/20">
                                  {card.materialSuela || '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('rel_barcode') && (
                                <td className="font-mono text-[10px] text-slate-500 bg-indigo-50/20">
                                  {card.barcode || '—'}
                                </td>
                              )}
                              {progColMgr.isColVisible('sizes') &&
                                woSizes.map((sz) => {
                                  const q = Number(card.tallas?.[sz] || 0)
                                  return (
                                    <td
                                      key={sz}
                                      className={`text-center font-mono data-cell-num ${
                                        q > 0
                                          ? 'bg-orange-100/80 dark:bg-orange-950/60 font-black'
                                          : 'text-slate-400 dark:text-slate-600'
                                      }`}
                                    >
                                      {q > 0 ? q : '·'}
                                    </td>
                                  )
                                })}
                              {progColMgr.isColVisible('totalPairs') && (
                                <td className="text-right font-mono font-black bg-emerald-50/80 dark:bg-emerald-950/30 data-cell-num">
                                  {card.totalPairs}
                                </td>
                              )}
                              {progColMgr.isColVisible('stage') && (
                                <td>
                                  {(() => {
                                    const m = resolveStageMeta(card.currentStage, configuredStages)
                                    return (
                                      <StatusPill className={m.pillClass}>
                                        {m.shortLabel}
                                      </StatusPill>
                                    )
                                  })()}
                                </td>
                              )}
                              {progColMgr.isColVisible('actions') && (
                                <td className="text-right data-cell-actions">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenCardLabelsModal([card])}
                                    className="erp-btn !py-0.5 !px-1.5"
                                    title={`Imprimir etiquetas de calzado en rollo térmico para tarjeta ${card.folio}`}
                                  >
                                    <Tag size={12} className="text-orange-600" />
                                    <span>Etiquetas</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPrintTitle(
                                        `Tarjeta Viajera ${card.folio} · Modelo ${card.modelo || card.estilo}`
                                      )
                                      setPrintCards([card])
                                    }}
                                    className="erp-btn !py-0.5 !px-1.5"
                                    title="Imprimir hoja viajera de producción"
                                  >
                                    <Printer size={12} />
                                    <span>Tarjeta</span>
                                  </button>
                                </div>
                              </td>
                              )}
                            </tr>
                          )
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={6} className="text-right">
                            TOTAL ORDEN DE PRODUCCIÓN {wo.workOrderFolio}:
                          </td>
                          <td className="text-right font-mono data-cell-num">{wo.totalLotes}</td>
                          {woSizes.map((sz) => {
                            const sumSz = (wo.cards || []).reduce(
                              (acc, c) => acc + Number(c.tallas?.[sz] || 0),
                              0
                            )
                            return (
                              <td key={sz} className="text-center font-mono data-cell-num">
                                {sumSz > 0 ? sumSz : ''}
                              </td>
                            )
                          })}
                          <td className="text-right font-mono data-cell-num">{wo.totalPairs} pares</td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
                )
              })}
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 3: TARJETAS DE PRODUCCIÓN Y HOJAS VIAJERAS POR LOTE
           ===================================================================== */}
        {activeTab === 'cards' && (
          <div className="space-y-2.5 pt-2">
            {/* Barra Superior de Control de Tarjetas & Lotes */}
            <div className="erp-groupbox">
              <div className="erp-groupbox-header flex-wrap gap-2 justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Printer size={16} className="text-orange-500" />
                  <span className="font-bold text-xs uppercase tracking-wide">
                    Tarjetas &amp; Lotes de Producción:
                  </span>
                  <div className="flex items-center gap-1.5 ml-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Semana:</span>
                    <select
                      value={cardScheduleFilter || 'CURRENT'}
                      onChange={(e) => {
                        setCardScheduleFilter(e.target.value)
                        setCardPage(1)
                      }}
                      className="erp-input !h-7 !py-0 !text-xs font-bold font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-orange-400 focus:ring-orange-500"
                    >
                      <option value="CURRENT">
                        ⭐ Semana Actual {currentWorkingSchedule ? `(${currentWorkingSchedule.weekCode} · ${currentWorkingSchedule.label})` : ''}
                      </option>
                      <optgroup label="Semanas 2026">
                        {schedules
                          .filter((s) => s.year === 2026)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.weekCode} · {s.label}
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="Semanas 2025">
                        {schedules
                          .filter((s) => s.year === 2025)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.weekCode} · {s.label}
                            </option>
                          ))}
                      </optgroup>
                      <option value="ALL">🌐 Todas las Semanas (Histórico completo)</option>
                    </select>
                  </div>
                  {cardScheduleFilter && cardScheduleFilter !== 'CURRENT' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCardScheduleFilter('CURRENT')
                        setCardPage(1)
                      }}
                      className="erp-btn erp-btn-secondary !h-7 !px-2 !text-[11px] font-bold text-orange-600 hover:text-orange-700"
                      title="Volver a la semana de trabajo actual"
                    >
                      ⭐ Ir a Semana Actual
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={cardFolioQuery}
                      onChange={(e) => setCardFolioQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void handleSearchCardFolio(cardFolioQuery)
                        }
                      }}
                      placeholder="Buscar folio tarjeta..."
                      className="erp-input !h-8 !py-0 !text-xs font-mono font-bold w-36 sm:w-44 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      disabled={folioSearchBusy || !cardFolioQuery.trim()}
                      onClick={() => void handleSearchCardFolio(cardFolioQuery)}
                      className="erp-btn erp-btn-secondary !h-8 !px-2.5 !text-xs font-bold cursor-pointer"
                      title="Buscar tarjeta por folio en todas las semanas"
                    >
                      <Search size={13} className="text-orange-500" />
                      <span>Buscar Folio</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setStagesFormList(JSON.parse(JSON.stringify(configuredStages)))
                      setStagesConfigModalOpen(true)
                    }}
                    className="erp-btn erp-btn-secondary !h-8 !px-2.5 !text-xs font-bold cursor-pointer"
                    title="Configurar departamentos y procesos de producción de la fábrica"
                  >
                    <Settings size={13} className="text-slate-600 dark:text-slate-300" />
                    <span>Configurar Etapas</span>
                  </button>

                  <div className="flex items-center gap-2 text-xs font-mono pl-1 border-l border-slate-300 dark:border-slate-700">
                    <span className="text-slate-600 dark:text-slate-300">
                      Tarjetas: <strong>{displayedCards.length}</strong>
                    </span>
                    <span className="text-slate-400">|</span>
                    <span className="text-orange-700 dark:text-orange-400 font-bold">
                      {displayedCards.reduce((acc, c) => acc + (c.totalPairs || 0), 0)} Pares
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center p-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-sm my-4">
                <RefreshCw className="w-10 h-10 text-orange-500 animate-spin mb-3" />
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Cargando avance de producción y hojas viajeras...
                </span>
                <span className="text-xs text-slate-500 mt-1 font-mono">
                  Sincronizando departamentos y estaciones de piso para respuesta inmediata
                </span>
              </div>
            ) : (
              <>
                {/* Botonera WinForms de Filtro por Departamento de Planta */}
                <div
                  className="grid gap-1.5"
                  style={{
                    gridTemplateColumns: `repeat(auto-fit, minmax(130px, 1fr))`
                  }}
                >
                  {configuredStages.map((stConfig) => {
                    const info = (cardStats || stats)?.byStage?.[stConfig.id as ProductionDepartmentStage] || {
                      cards: 0,
                      pairs: 0
                    }
                    const active = cardStageFilter === stConfig.id
                    return (
                      <button
                        key={stConfig.id}
                        type="button"
                        onClick={() => {
                          setCardStageFilter(active ? '' : (stConfig.id as any))
                          setCardPage(1)
                        }}
                        className={`p-2 rounded border text-left cursor-pointer transition-all ${
                          active
                            ? 'bg-orange-600 text-white border-orange-800 shadow-sm'
                            : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-400 dark:border-slate-600 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <div className="text-[10px] font-extrabold uppercase truncate">
                          {stConfig.shortLabel}
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between font-mono">
                          <span className="text-base font-black">{info.cards} tarj.</span>
                          <span className="text-[11px] font-bold">{info.pairs}p</span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="erp-groupbox">
                  <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                        <Printer size={15} />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Piso de Producción · Tarjetas Viajeras
                          </h3>
                          {cardScheduleFilter === 'CURRENT' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 font-medium text-[11px]">
                              ⭐ Semana Actual
                            </span>
                          ) : cardScheduleFilter === 'ALL' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800 font-medium text-[11px]">
                              🌐 Todas las Semanas
                            </span>
                          ) : cardScheduleFilter ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300 border border-orange-200/70 dark:border-orange-800 font-medium text-[11px]">
                              {schedules.find((s) => s.id === cardScheduleFilter)?.weekCode || 'Semana Filtrada'}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-400 font-normal mt-0.5">
                          {displayedCards.length} tarjetas registradas
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar folio (ej. 516), cliente o modelo..."
                          value={cardSearch}
                          onChange={(e) => {
                            setCardSearch(e.target.value)
                            setCardPage(1)
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && void loadAll(selectedScheduleId)}
                          className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 w-60 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
                        />
                      </div>
                      {selectedCardIdsForPrint.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const chosen = displayedCards.filter((c) =>
                                selectedCardIdsForPrint.includes(c.id)
                              )
                              setPrintTitle(`Tarjetas Seleccionadas (${chosen.length})`)
                              setPrintCards(chosen)
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                            title="Imprimir hojas viajeras de las tarjetas seleccionadas"
                          >
                            <Printer size={13} />
                            <span>Tarjetas ({selectedCardIdsForPrint.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const chosen = displayedCards.filter((c) =>
                                selectedCardIdsForPrint.includes(c.id)
                              )
                              handleOpenCardLabelsModal(chosen)
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                            title="Imprimir etiquetas de calzado (50×30 mm) para las tarjetas seleccionadas"
                          >
                            <Tag size={13} />
                            <span>Etiquetas ({selectedCardIdsForPrint.length})</span>
                          </button>
                        </>
                      )}
                      {displayedCards.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPrintTitle('Lote de Tarjetas de Producción')
                              setPrintCards(displayedCards)
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                            title="Imprimir todas las hojas viajeras de esta semana"
                          >
                            <Printer size={13} />
                            <span>Tarjetas ({displayedCards.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenCardLabelsModal(displayedCards)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs cursor-pointer"
                            title="Imprimir etiquetas de calzado para todas las tarjetas de la semana seleccionada"
                          >
                            <Tag size={13} />
                            <span>
                              Etiquetas ({displayedCards.reduce((acc, c) => acc + (c.totalPairs || 0), 0)} pares)
                            </span>
                          </button>
                        </>
                      )}
                      {cardsColMgr.renderGearButton()}
                    </div>
                  </div>

                  <div className="erp-grid-wrap">
                    <table className="erp-grid">
                      <thead>
                        <tr>
                          {cardsColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                          {cardsColMgr.isColVisible('select') && (
                            <th className="w-8 text-center data-cell-actions">
                              <input
                                type="checkbox"
                                checked={
                                  paginatedCards.length > 0 &&
                                  paginatedCards.every((c) => selectedCardIdsForPrint.includes(c.id))
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedCardIdsForPrint((prev) => [
                                      ...prev,
                                      ...paginatedCards
                                        .map((c) => c.id)
                                        .filter((id) => !prev.includes(id))
                                    ])
                                  } else {
                                    const pageIds = paginatedCards.map((c) => c.id)
                                    setSelectedCardIdsForPrint((prev) =>
                                      prev.filter((id) => !pageIds.includes(id))
                                    )
                                  }
                                }}
                              />
                            </th>
                          )}
                          {cardsColMgr.isColVisible('folio') && <th className="data-cell-primary">Folio Tarjeta</th>}
                          {cardsColMgr.isColVisible('schedule') && <th>Semana / OP</th>}
                          {cardsColMgr.isColVisible('model') && <th>Estilo / Modelo / Color</th>}
                          {cardsColMgr.isColVisible('materials') && <th>Materiales (Corte / Forro / Suela)</th>}
                          {cardsColMgr.isColVisible('customer') && <th>Clientes / Pedidos</th>}
                          {cardsColMgr.isColVisible('lotes') && <th className="text-right data-cell-num">Lotes</th>}
                          {cardsColMgr.isColVisible('pairs') && <th className="text-right data-cell-num">Pares</th>}
                          {cardsColMgr.isColVisible('sizes') && <th>Puntos (Tallas)</th>}
                          {cardsColMgr.isColVisible('stage') && <th>Departamento Actual (ComboBox)</th>}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {cardsColMgr.isColVisible('rel_barcode') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Código Barras (+ Trazabilidad)
                            </th>
                          )}
                          {cardsColMgr.isColVisible('rel_city') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Destino (+ Clientes)
                            </th>
                          )}
                          {cardsColMgr.isColVisible('rel_priority') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Prioridad (+ Pedidos)
                            </th>
                          )}
                          {cardsColMgr.isColVisible('rel_horma') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Horma (+ BOM)
                            </th>
                          )}
                          {cardsColMgr.isColVisible('rel_last_printed') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-num">
                              Impresiones (+ Auditoría)
                            </th>
                          )}
                          {cardsColMgr.isColVisible('actions') && (
                            <th className="text-right whitespace-nowrap data-cell-actions">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <span>Avance / Impresión</span>
                                {cardsColMgr.renderGearButton()}
                              </div>
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedCards.length === 0 ? (
                          <tr>
                            <td colSpan={12} className="text-center py-8 text-slate-500 font-mono">
                              No hay tarjetas en esta semana o con los filtros seleccionados.
                            </td>
                          </tr>
                        ) : (
                          paginatedCards.map((card, idx) => {
                            const rowNumber = (cardPage - 1) * cardPageSize + idx + 1
                            const currIdx = configuredStages.findIndex((s) => s.id === card.currentStage)
                            const nextStage =
                              currIdx >= 0 && currIdx < configuredStages.length - 1
                                ? configuredStages[currIdx + 1]
                                : null
                            const stagePct =
                              currIdx >= 0 ? Math.round(((currIdx + 1) / configuredStages.length) * 100) : 0
                            const isHighlighted = highlightedCardId === card.id
                            const pts = Object.entries(card.tallas || {})
                              .filter(([, q]) => Number(q) > 0)
                              .map(([sz, q]) => `${sz}:${q}`)
                              .join(' · ')
                            const checked = selectedCardIdsForPrint.includes(card.id)
                            return (
                              <tr
                                key={card.id}
                                className={`${checked ? 'erp-row-selected' : ''} ${
                                  isHighlighted
                                    ? 'ring-2 ring-orange-500 bg-orange-100/60 dark:bg-orange-950/60 font-semibold'
                                    : ''
                                }`}
                              >
                                {cardsColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{rowNumber}</td>}
                                {cardsColMgr.isColVisible('select') && (
                                  <td className="text-center data-cell-actions">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedCardIdsForPrint((prev) => [...prev, card.id])
                                        } else {
                                          setSelectedCardIdsForPrint((prev) =>
                                            prev.filter((id) => id !== card.id)
                                          )
                                        }
                                      }}
                                    />
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('folio') && (
                                  <td className="font-mono font-black text-orange-800 dark:text-orange-300 data-cell-primary">
                                    {card.folio}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('schedule') && (
                                  <td className="font-mono">
                                    <div className="font-bold">{card.weekCode}</div>
                                    <div className="text-[10px] text-slate-600 dark:text-slate-400">
                                      {card.workOrderFolio || card.orderFolio}
                                    </div>
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('model') && (
                                  <td>
                                    <div className="font-black flex items-center gap-1">
                                      <span>Est. {card.estilo} · {card.modelo}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          navigate(
                                            '/technical-sheets?model=' +
                                              encodeURIComponent(card.modelo || card.estilo)
                                          )
                                        }
                                        className="p-0.5 text-brand-600 hover:text-brand-800 hover:bg-brand-50 rounded"
                                        title={`Ver Ficha Técnica y BOM de ${card.modelo || card.estilo}`}
                                      >
                                        <FileSpreadsheet size={13} />
                                      </button>
                                    </div>
                                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold">
                                      Color: {card.color || 'N/A'}
                                    </div>
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('materials') && (
                                  <td className="text-[11px]">
                                    <div>
                                      <span className="font-bold">C:</span> {card.materialCorte || '-'}
                                    </div>
                                    <div className="text-slate-600 dark:text-slate-400">
                                      <span className="font-bold">F:</span> {card.materialForro || '-'} ·{' '}
                                      <span className="font-bold">S:</span> {card.materialSuela || '-'}
                                    </div>
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('customer') && (
                                  <td>
                                    <div className="font-bold truncate max-w-[200px]" title={card.customerName}>
                                      {card.customerName || 'Varios Clientes'}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono truncate max-w-[200px]">
                                      {card.orderFolio || '-'}
                                    </div>
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('lotes') && (
                                  <td className="text-right font-mono font-bold data-cell-num">{card.lotesCount}</td>
                                )}
                                {cardsColMgr.isColVisible('pairs') && (
                                  <td className="text-right font-mono font-black text-orange-800 dark:text-orange-300 data-cell-num">
                                    {card.totalPairs}p
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('sizes') && (
                                  <td className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                    {pts || 'Sin desglose'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('stage') && (
                                  <td>
                                    <div className="flex items-center gap-1.5">
                                      <select
                                        value={card.currentStage}
                                        disabled={!canManage}
                                        onChange={(e) =>
                                          void handleAdvanceCardStage(
                                            card,
                                            e.target.value as ProductionDepartmentStage
                                          )
                                        }
                                        className="erp-select !h-6 !text-[11px] font-semibold flex-1 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs"
                                      >
                                        {configuredStages.map((st) => (
                                          <option key={st.id} value={st.id}>
                                            {st.label}
                                          </option>
                                        ))}
                                      </select>
                                      <span className="text-[10px] font-mono font-bold text-emerald-800 dark:text-emerald-300 w-8 text-right shrink-0">
                                        {stagePct}%
                                      </span>
                                    </div>
                                  </td>
                                )}
                                {/* Columnas Complejas Relacionadas (+) */}
                                {cardsColMgr.isColVisible('rel_barcode') && (
                                  <td className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                    {card.barcode || '—'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('rel_city') && (
                                  <td className="text-slate-700 dark:text-slate-300 text-xs bg-indigo-50/20">
                                    {card.customerCity || '—'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('rel_priority') && (
                                  <td className="font-bold uppercase text-[10px] bg-indigo-50/20">
                                    {card.priority || 'normal'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('rel_horma') && (
                                  <td className="text-slate-700 dark:text-slate-300 text-xs bg-indigo-50/20">
                                    {card.horma || '—'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('rel_last_printed') && (
                                  <td className="font-mono text-[10px] text-slate-500 bg-indigo-50/20 data-cell-num">
                                    {card.printedCount ? `${card.printedCount} veces` : 'No impresa'}
                                  </td>
                                )}
                                {cardsColMgr.isColVisible('actions') && (
                                  <td className="text-right data-cell-actions">
                                  <div className="inline-flex items-center gap-1">
                                    {canManage && nextStage && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleAdvanceCardStage(
                                            card,
                                            nextStage.id as ProductionDepartmentStage
                                          )
                                        }
                                        className="erp-btn erp-btn-primary !py-0.5 !px-2 !text-[11px] font-bold"
                                        title={`Avanzar tarjeta al siguiente departamento: ${nextStage.label}`}
                                      >
                                        <ArrowRight size={11} />
                                        <span>{nextStage.shortLabel}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenCardLabelsModal([card])}
                                      className="erp-btn erp-btn-warning !py-0.5 !px-2 !text-[11px]"
                                      title={`Imprimir etiquetas de calzado (50×30 mm) para tarjeta ${card.folio} (${card.totalPairs} pares)`}
                                    >
                                      <Tag size={11} />
                                      <span>Etiquetas</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPrintTitle(`Tarjeta de Producción ${card.folio}`)
                                        setPrintCards([card])
                                      }}
                                      className="erp-btn !py-0.5 !px-2 !text-[11px]"
                                      title="Imprimir hoja de tarjeta viajera"
                                    >
                                      <Printer size={11} />
                                      <span>Tarjeta</span>
                                    </button>
                                  </div>
                                </td>
                                )}
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Controles de Paginación */}
                  {displayedCards.length > 0 && (
                    <div className="px-4 py-3 bg-slate-50/50 dark:bg-slate-800/30 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 dark:text-slate-400">
                          Mostrando{' '}
                          <strong>
                            {(cardPage - 1) * cardPageSize + 1} -{' '}
                            {Math.min(cardPage * cardPageSize, displayedCards.length)}
                          </strong>{' '}
                          de <strong>{displayedCards.length}</strong> tarjetas
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-500">Filas:</span>
                          <select
                            value={cardPageSize}
                            onChange={(e) => {
                              setCardPageSize(Number(e.target.value))
                              setCardPage(1)
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <option value={25}>25 por página</option>
                            <option value={50}>50 por página</option>
                            <option value={100}>100 por página</option>
                            <option value={200}>200 por página</option>
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={cardPage <= 1}
                          onClick={() => setCardPage((p) => Math.max(1, p - 1))}
                          className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors cursor-pointer disabled:opacity-40"
                        >
                          ◀ Anterior
                        </button>
                        <span className="px-2 font-semibold text-slate-700 dark:text-slate-200">
                          Página {cardPage} de {totalCardPages}
                        </span>
                        <button
                          type="button"
                          disabled={cardPage >= totalCardPages}
                          onClick={() => setCardPage((p) => Math.min(totalCardPages, p + 1))}
                          className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs transition-colors cursor-pointer disabled:opacity-40"
                        >
                          Siguiente ▶
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 4: ALMACÉN INDEPENDIENTE DE INSUMOS (HOJAS ESTILO EXCEL)
           ===================================================================== */}
        {activeTab === 'materials_warehouse' && (
          <div className="space-y-2.5 pt-2">
            {/* Barra de Sub-Hojas del Almacén de Insumos */}
            <div className="erp-toolbar">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMatSubTab('alerts_mrp')}
                  className={`erp-btn ${matSubTab === 'alerts_mrp' ? 'erp-btn-primary' : ''}`}
                >
                  <AlertTriangle size={13} />
                  <span>Hoja 1: Explosión MRP y Alertas de Faltantes ({shortageAlertsCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMatSubTab('inventory')}
                  className={`erp-btn ${matSubTab === 'inventory' ? 'erp-btn-primary' : ''}`}
                >
                  <Boxes size={13} />
                  <span>Hoja 2: Existencias e Inventario Físico ({materials.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMatSubTab('purchases')}
                  className={`erp-btn ${matSubTab === 'purchases' ? 'erp-btn-primary' : ''}`}
                >
                  <ShoppingCart size={13} />
                  <span>
                    Hoja 3: Órdenes de Compra y Recepción ({materialPurchases.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMatSubTab('suppliers')}
                  className={`erp-btn ${matSubTab === 'suppliers' ? 'erp-btn-primary' : ''}`}
                >
                  <Truck size={13} />
                  <span>Hoja 4: Proveedores de Insumos ({materialSuppliers.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMatSubTab('dispatches')}
                  className={`erp-btn ${matSubTab === 'dispatches' ? 'erp-btn-primary' : ''}`}
                >
                  <ClipboardList size={13} />
                  <span>Hoja 5: Vales y Salidas ({materialDispatches.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('invoices')}
                  className="erp-btn border-cyan-500/50 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-50 dark:hover:bg-cyan-950/50 flex items-center gap-1.5"
                  title="Abrir la pestaña dedicada de Facturas y Remisiones de Proveedores (CxP)"
                >
                  <FileSpreadsheet size={13} className="text-cyan-600 dark:text-cyan-400" />
                  <span>Facturas &amp; CxP ↗</span>
                </button>
              </div>

              {canManage && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMatDispatchModalOpen(true)}
                    className="erp-btn bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-sm"
                  >
                    <PackageMinus size={12} />
                    <span>📤 Salida de Material</span>
                  </button>
                  <button
                    type="button"
                    onClick={startCreateMaterialSupplier}
                    className="erp-btn"
                  >
                    <Plus size={12} />
                    <span>+ Proveedor Insumos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaterialModalOpen(true)}
                    className="erp-btn"
                  >
                    <PackagePlus size={12} />
                    <span>+ Registrar Insumo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMatPoForm({
                        supplierId: materialSuppliers[0]?.id || '',
                        scheduleId: selectedScheduleId || '',
                        expectedDate: new Date(Date.now() + 2 * 86400000)
                          .toISOString()
                          .slice(0, 10),
                        notes: '',
                        items: materials[0]
                          ? [
                              {
                                materialId: materials[0].id,
                                quantityOrdered: '500',
                                unitCost: String(materials[0].costUnit),
                                notes: ''
                              }
                            ]
                          : []
                      })
                      setMatPoModalOpen(true)
                    }}
                    className="erp-btn erp-btn-primary"
                  >
                    <ShoppingCart size={12} />
                    <span>+ Nueva OC de Insumos</span>
                  </button>
                </div>
              )}
            </div>

            {/* HOJA 4.1: EXPLOSIÓN MRP Y ALERTAS DE FALTANTES */}
            {matSubTab === 'alerts_mrp' && (
              <div className="erp-groupbox">
                <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                      <AlertTriangle size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Explosión MRP y Alertas de Faltantes
                      </h3>
                      <p className="text-[11px] text-slate-400 font-normal">
                        {(requirementsReport?.items || []).length} insumos analizados vs existencia en almacén
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && shortageAlertsCount > 0 && (
                      <button
                        type="button"
                        onClick={openBulkOrderAllShortages}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <ShoppingCart size={13} />
                        <span>Generar OC Consolidada de Todos los Faltantes</span>
                      </button>
                    )}
                    {mrpColMgr.renderGearButton()}
                  </div>
                </div>

                <div className="erp-grid-wrap">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        {mrpColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                        {mrpColMgr.isColVisible('code') && <th>Código</th>}
                        {mrpColMgr.isColVisible('name') && <th className="data-cell-primary">Insumo / Material Requerido</th>}
                        {mrpColMgr.isColVisible('demandedBy') && <th>Modelos que lo Demandan</th>}
                        {mrpColMgr.isColVisible('yieldPerPair') && <th className="text-right data-cell-num">Consumo/Par</th>}
                        {mrpColMgr.isColVisible('demanded') && <th className="text-right data-cell-num">Demanda Prod.</th>}
                        {mrpColMgr.isColVisible('stock') && <th className="text-right data-cell-num">Stock Almacén</th>}
                        {mrpColMgr.isColVisible('inPo') && <th className="text-right data-cell-num">En OC</th>}
                        {mrpColMgr.isColVisible('shortage') && <th className="text-right data-cell-num">Faltante Neto</th>}
                        {mrpColMgr.isColVisible('suggested') && <th className="text-right data-cell-num">Sugerido Comprar</th>}
                        {mrpColMgr.isColVisible('status') && <th>Diagnóstico de Abasto</th>}
                        {mrpColMgr.isColVisible('supplier') && <th>Proveedor Asignado</th>}
                        {/* Columnas Complejas Relacionadas (+) */}
                        {mrpColMgr.isColVisible('rel_supplier_phone') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Teléfono (+ Proveedores)
                          </th>
                        )}
                        {mrpColMgr.isColVisible('rel_lead_time') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Tiempo Entrega (+ Proveedores)
                          </th>
                        )}
                        {mrpColMgr.isColVisible('rel_est_cost') && (
                          <th className="text-right bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-num">
                            Costo Estimado (+ Finanzas)
                          </th>
                        )}
                        {mrpColMgr.isColVisible('actions') && (
                          <th className="text-right whitespace-nowrap data-cell-actions">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>Acción</span>
                              {mrpColMgr.renderGearButton()}
                            </div>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {(requirementsReport?.items || []).map((req, idx) => {
                        const isShortage =
                          req.status === 'shortage' || req.status === 'unregistered_material'
                        return (
                          <tr
                            key={`${req.materialCode}-${idx}`}
                            className={
                              isShortage
                                ? 'bg-rose-50/90 dark:bg-rose-950/30'
                                : req.status === 'low_warning'
                                  ? 'bg-amber-50/80 dark:bg-amber-950/20'
                                  : ''
                            }
                          >
                            {mrpColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                            {mrpColMgr.isColVisible('code') && (
                              <td className="font-mono font-bold">{req.materialCode}</td>
                            )}
                            {mrpColMgr.isColVisible('name') && <td className="font-bold data-cell-primary">{req.materialName}</td>}
                            {mrpColMgr.isColVisible('demandedBy') && (
                              <td className="text-[11px]">
                                <div className="font-semibold">{req.demandedByModels.join(', ')}</div>
                                <div className="text-[10px] text-slate-600 dark:text-slate-400">
                                  ({req.totalPairsDemanding} pares programados)
                                </div>
                              </td>
                            )}
                            {mrpColMgr.isColVisible('yieldPerPair') && (
                              <td className="text-right font-mono data-cell-num">
                                {req.yieldPerPair} {req.unit}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('demanded') && (
                              <td className="text-right font-mono font-bold data-cell-num">
                                {req.requiredQty.toLocaleString('es-MX')} {req.unit}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('stock') && (
                              <td
                                className={`text-right font-mono font-black data-cell-num ${
                                  req.stockOnHand < req.requiredQty
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {req.stockOnHand.toLocaleString('es-MX')} {req.unit}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('inPo') && (
                              <td className="text-right font-mono data-cell-num">
                                {req.pendingOrderedQty > 0
                                  ? `+${req.pendingOrderedQty} ${req.unit}`
                                  : '—'}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('shortage') && (
                              <td className="text-right font-mono font-black text-rose-700 dark:text-rose-400 data-cell-num">
                                {req.shortageQty > 0 ? `${req.shortageQty} ${req.unit}` : '0'}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('suggested') && (
                              <td className="text-right font-mono font-bold data-cell-num">
                                {req.suggestedOrderQty > 0
                                  ? `${req.suggestedOrderQty} ${req.unit} (${money(req.estimatedPurchaseCost)})`
                                  : '—'}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('status') && (
                              <td>
                                {req.status === 'shortage' && (
                                  <StatusPill className="bg-rose-100 text-rose-900 border-rose-500 dark:bg-rose-950 dark:text-rose-200">
                                    CARECE DE INSUMO · COMPRAR
                                  </StatusPill>
                                )}
                                {req.status === 'unregistered_material' && (
                                  <StatusPill className="bg-rose-100 text-rose-900 border-rose-500 dark:bg-rose-950 dark:text-rose-200">
                                    NO DADO DE ALTA EN ALMACÉN
                                  </StatusPill>
                                )}
                                {req.status === 'low_warning' && (
                                  <StatusPill className="bg-amber-100 text-amber-900 border-amber-500 dark:bg-amber-950 dark:text-amber-200">
                                    EN PUNTO DE REORDEN
                                  </StatusPill>
                                )}
                                {req.status === 'sufficient' && (
                                  <StatusPill className="bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-950 dark:text-emerald-200">
                                    STOCK SUFICIENTE
                                  </StatusPill>
                                )}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('supplier') && (
                              <td>
                                <div className="font-semibold text-[11px]">
                                  {req.defaultSupplierName}
                                </div>
                              </td>
                            )}
                            {/* Columnas Complejas Relacionadas (+) */}
                            {mrpColMgr.isColVisible('rel_supplier_phone') && (
                              <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                {materials.find((m) => m.code === req.materialCode)?.defaultSupplierPhone || '—'}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('rel_lead_time') && (
                              <td className="text-xs font-mono text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                {materialSuppliers.find((s) => s.name === req.defaultSupplierName)?.leadTimeDays
                                  ? `${materialSuppliers.find((s) => s.name === req.defaultSupplierName)?.leadTimeDays} días`
                                  : '3-5 días'}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('rel_est_cost') && (
                              <td className="text-right font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/20 data-cell-num">
                                {money(req.estimatedPurchaseCost || 0)}
                              </td>
                            )}
                            {mrpColMgr.isColVisible('actions') && (
                              <td className="text-right data-cell-actions">
                                {canManage && req.status !== 'sufficient' && (
                                  <button
                                    type="button"
                                    onClick={() => openQuickOrderForShortage(req)}
                                    className="erp-btn erp-btn-primary !py-0.5 !px-2 !text-[11px]"
                                  >
                                    <ShoppingCart size={11} />
                                    <span>{req.materialId ? 'Comprar (OC)' : 'Dar de Alta'}</span>
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            
            {/* HOJA 4.2: EXISTENCIAS EN EL ALMACÉN DE INSUMOS (CON EDICIÓN EN CELDA ESTILO EXCEL) */}
            {matSubTab === 'inventory' && (
              <div className="erp-groupbox">
                <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                      <Boxes size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Existencias del Almacén de Insumos
                      </h3>
                      <p className="text-[11px] text-slate-400 font-normal">
                        {materials.length} insumos · Edita &quot;Existencia Actual&quot; y presiona Enter
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {invColMgr.renderGearButton()}
                  </div>
                </div>

                <div className="erp-grid-wrap">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        {invColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                        {invColMgr.isColVisible('code') && <th>Código</th>}
                        {invColMgr.isColVisible('name') && <th className="data-cell-primary">Nombre del Insumo / Material</th>}
                        {invColMgr.isColVisible('category') && <th>Categoría</th>}
                        {invColMgr.isColVisible('location') && <th>Ubicación Almacén</th>}
                        {invColMgr.isColVisible('yieldPerPair') && <th className="text-right data-cell-num">Rendimiento/Par</th>}
                        {invColMgr.isColVisible('costUnit') && <th className="text-right data-cell-num">Costo Unit.</th>}
                        {invColMgr.isColVisible('stockOnHand') && (
                          <th className="w-36 text-right bg-amber-100/80 dark:bg-amber-950/60 data-cell-num">
                            Existencia Actual (Editable)
                          </th>
                        )}
                        {invColMgr.isColVisible('reorder') && <th className="text-right data-cell-num">Punto Reorden</th>}
                        {invColMgr.isColVisible('status') && <th>Estado</th>}
                        {/* Columnas Complejas Relacionadas (+) */}
                        {invColMgr.isColVisible('rel_supplier_name') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Proveedor (+ Proveedores)
                          </th>
                        )}
                        {invColMgr.isColVisible('rel_supplier_phone') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Teléfono (+ Contactos)
                          </th>
                        )}
                        {invColMgr.isColVisible('rel_total_value') && (
                          <th className="text-right bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-num">
                            Valor Total ($) (+ Finanzas)
                          </th>
                        )}
                        {invColMgr.isColVisible('rel_min_stock') && (
                          <th className="text-right bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-num">
                            Stock Mínimo (+ Parámetros)
                          </th>
                        )}
                        {invColMgr.isColVisible('actions') && (
                          <th className="text-right whitespace-nowrap data-cell-actions">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>Ajuste Rápido</span>
                              {invColMgr.renderGearButton()}
                            </div>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {materials.map((m, idx) => {
                        const editedVal =
                          inlineStockEdits[m.id] !== undefined
                            ? inlineStockEdits[m.id]
                            : String(m.stockOnHand)
                        return (
                          <tr key={m.id}>
                            {invColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                            {invColMgr.isColVisible('code') && <td className="font-mono font-bold">{m.code}</td>}
                            {invColMgr.isColVisible('name') && <td className="font-bold data-cell-primary">{m.name}</td>}
                            {invColMgr.isColVisible('category') && (
                              <td className="uppercase font-bold text-[11px]">{m.category}</td>
                            )}
                            {invColMgr.isColVisible('location') && <td>{m.warehouseLocation || '—'}</td>}
                            {invColMgr.isColVisible('yieldPerPair') && (
                              <td className="text-right font-mono data-cell-num">
                                {m.yieldPerPair} {m.unit}/par
                              </td>
                            )}
                            {invColMgr.isColVisible('costUnit') && (
                              <td className="text-right font-mono data-cell-num">{money(m.costUnit)}</td>
                            )}
                            {invColMgr.isColVisible('stockOnHand') && (
                              <td className="!p-0.5 bg-amber-50/70 dark:bg-amber-950/30 data-cell-num">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    value={editedVal}
                                    disabled={!canManage}
                                    onChange={(e) =>
                                      setInlineStockEdits((prev) => ({
                                        ...prev,
                                        [m.id]: e.target.value
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') void handleInlineStockCommit(m)
                                    }}
                                    onBlur={() => void handleInlineStockCommit(m)}
                                    className="erp-cell-input text-right font-mono font-black"
                                  />
                                  <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400 pr-1">
                                    {m.unit}
                                  </span>
                                </div>
                              </td>
                            )}
                            {invColMgr.isColVisible('reorder') && (
                              <td className="text-right font-mono data-cell-num">
                                {m.reorderPoint} {m.unit}
                              </td>
                            )}
                            {invColMgr.isColVisible('status') && (
                              <td>
                                {m.isLowStock ? (
                                  <StatusPill className="bg-amber-100 text-amber-900 border-amber-500 dark:bg-amber-950 dark:text-amber-200">
                                    REQUIERE COMPRA
                                  </StatusPill>
                                ) : (
                                  <StatusPill className="bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-950 dark:text-emerald-200">
                                    ÓPTIMO
                                  </StatusPill>
                                )}
                              </td>
                            )}
                            {/* Columnas Complejas Relacionadas (+) */}
                            {invColMgr.isColVisible('rel_supplier_name') && (
                              <td className="font-semibold text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                {m.defaultSupplierName || '—'}
                              </td>
                            )}
                            {invColMgr.isColVisible('rel_supplier_phone') && (
                              <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                {m.defaultSupplierPhone || '—'}
                              </td>
                            )}
                            {invColMgr.isColVisible('rel_total_value') && (
                              <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-indigo-50/20 data-cell-num">
                                {money((m.stockOnHand || 0) * (m.costUnit || 0))}
                              </td>
                            )}
                            {invColMgr.isColVisible('rel_min_stock') && (
                              <td className="text-right font-mono text-xs text-slate-600 dark:text-slate-300 bg-indigo-50/20 data-cell-num">
                                {m.minStock} {m.unit}
                              </td>
                            )}
                            {invColMgr.isColVisible('actions') && (
                              <td className="text-right data-cell-actions">
                              {canManage && (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setMatDispatchModalOpen(true)}
                                    className="erp-btn !py-0.5 !px-2 !text-[11px] bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 font-bold"
                                    title="Registrar salida / vale de este insumo"
                                  >
                                    <PackageMinus size={11} className="inline mr-1" />
                                    Salida
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await window.posApi.production.materialAdjust({
                                        tenantId: TENANT_ID,
                                        id: m.id,
                                        delta: 100
                                      })
                                      void reloadMaterialsWarehouse(selectedScheduleId)
                                    }}
                                    className="erp-btn !py-0.5 !px-2 !text-[11px]"
                                  >
                                    +100 {m.unit}
                                  </button>
                                </div>
                              )}
                            </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            
            {/* HOJA 4.3: ÓRDENES DE COMPRA Y RECEPCIÓN DE MATERIALES */}
            {matSubTab === 'purchases' && (
              <div className="erp-groupbox">
                <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                      <ShoppingCart size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Órdenes de Compra y Recepción de Materiales
                      </h3>
                      <p className="text-[11px] text-slate-400 font-normal">
                        {materialPurchases.length} órdenes registradas
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {purchasesColMgr.renderGearButton()}
                  </div>
                </div>
                <div className="erp-grid-wrap">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        {purchasesColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                        {purchasesColMgr.isColVisible('folio') && <th className="data-cell-primary">Folio OC Insumos</th>}
                        {purchasesColMgr.isColVisible('supplier') && <th>Proveedor de Insumos</th>}
                        {purchasesColMgr.isColVisible('items') && <th>Partidas de Materiales</th>}
                        {purchasesColMgr.isColVisible('dates') && <th className="data-cell-date">Fecha Esperada / Recepción</th>}
                        {purchasesColMgr.isColVisible('total') && <th className="text-right data-cell-num">Importe Total</th>}
                        {purchasesColMgr.isColVisible('status') && <th>Estatus</th>}
                        {/* Columnas Complejas Relacionadas (+) */}
                        {purchasesColMgr.isColVisible('rel_phone') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Teléfono (+ Proveedores)
                          </th>
                        )}
                        {purchasesColMgr.isColVisible('rel_subtotal') && (
                          <th className="text-right bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 data-cell-num">
                            Subtotal s/IVA (+ Finanzas)
                          </th>
                        )}
                        {purchasesColMgr.isColVisible('rel_received_by') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Recibido por (+ Almacén)
                          </th>
                        )}
                        {purchasesColMgr.isColVisible('rel_notes') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Observaciones (+ Compras)
                          </th>
                        )}
                        {purchasesColMgr.isColVisible('actions') && (
                          <th className="text-right whitespace-nowrap data-cell-actions">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <span>Recepción en Almacén</span>
                              {purchasesColMgr.renderGearButton()}
                            </div>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {materialPurchases.map((po, idx) => (
                        <tr key={po.id}>
                          {purchasesColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                          {purchasesColMgr.isColVisible('folio') && (
                            <td className="font-mono font-black data-cell-primary">{po.poFolio}</td>
                          )}
                          {purchasesColMgr.isColVisible('supplier') && (
                            <td className="font-bold">{po.supplierName}</td>
                          )}
                          {purchasesColMgr.isColVisible('items') && (
                            <td>
                              {po.items.map((it) => (
                                <div key={it.id} className="text-xs">
                                  <strong>{it.materialName}</strong>:{' '}
                                  <span className="font-mono font-bold">
                                    {it.quantityOrdered} {it.unit}
                                  </span>{' '}
                                  × {money(it.unitCost)}
                                </div>
                              ))}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('dates') && (
                            <td className="font-mono text-xs data-cell-date">
                              <div>Esp: {po.expectedDate ? fmtDate(po.expectedDate) : '—'}</div>
                              {po.receivedAt && (
                                <div className="text-emerald-700 dark:text-emerald-400 font-bold">
                                  Rec: {fmtDate(po.receivedAt)}
                                </div>
                              )}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('total') && (
                            <td className="text-right font-mono font-black data-cell-num">
                              {money(po.totalAmount)}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('status') && (
                            <td>
                              {po.status === 'received' ? (
                                <StatusPill className="bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-950 dark:text-emerald-200">
                                  RECIBIDO EN ALMACÉN INSUMOS
                                </StatusPill>
                              ) : po.status === 'partially_received' ? (
                                <StatusPill className="bg-amber-100 text-amber-900 border-amber-500 dark:bg-amber-950 dark:text-amber-200 font-bold">
                                  ⚡ PARCIALMENTE RECIBIDA
                                </StatusPill>
                              ) : (
                                <StatusPill className="bg-sky-100 text-sky-900 border-sky-500 dark:bg-sky-950 dark:text-sky-200">
                                  PEDIDO A PROVEEDOR
                                </StatusPill>
                              )}
                            </td>
                          )}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {purchasesColMgr.isColVisible('rel_phone') && (
                            <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                              {po.supplierPhone || materialSuppliers.find((s) => s.id === po.supplierId)?.phone || '—'}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('rel_subtotal') && (
                            <td className="text-right font-mono text-xs text-slate-700 dark:text-slate-300 bg-indigo-50/20 data-cell-num">
                              {money(po.subtotal || 0)}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('rel_received_by') && (
                            <td className="text-xs text-slate-700 dark:text-slate-300 bg-indigo-50/20">
                              {po.receivedBy || '—'}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('rel_notes') && (
                            <td className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-[180px] bg-indigo-50/20" title={po.notes || ''}>
                              {po.notes || '—'}
                            </td>
                          )}
                          {purchasesColMgr.isColVisible('actions') && (
                            <td className="text-right data-cell-actions">
                              {canManage && po.status !== 'received' ? (
                                <button
                                  type="button"
                                  onClick={() => openReceiveMaterialPoModal(po)}
                                  className={`erp-btn !py-0.5 !px-2 font-bold cursor-pointer ${
                                    po.status === 'partially_received'
                                      ? 'erp-btn-secondary !border-amber-500 !text-amber-800 dark:!text-amber-200'
                                      : 'erp-btn-success'
                                  }`}
                                >
                                  <PackageCheck size={12} />
                                  <span>
                                    {po.status === 'partially_received'
                                      ? 'Recibir Faltantes'
                                      : 'Recibir Insumos'}
                                  </span>
                                </button>
                              ) : (
                                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                                  <CheckCircle2 size={13} /> Ingresado
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            
            {/* HOJA 4.4: PROVEEDORES EXCLUSIVOS DEL ALMACÉN DE INSUMOS */}
            {matSubTab === 'suppliers' && (
              <div className="erp-groupbox">
                <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                      <Truck size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Proveedores del Almacén de Insumos
                      </h3>
                      <p className="text-[11px] text-slate-400 font-normal">
                        {materialSuppliers.length} proveedores registrados
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {suppliersColMgr.renderGearButton()}
                  </div>
                </div>
                <div className="erp-grid-wrap">
                  <table className="erp-grid">
                    <thead>
                      <tr>
                        {suppliersColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                        {suppliersColMgr.isColVisible('code') && <th>Código</th>}
                        {suppliersColMgr.isColVisible('name') && <th className="data-cell-primary">Razón Social / Proveedor</th>}
                        {suppliersColMgr.isColVisible('specialty') && <th>Especialidad de Abasto</th>}
                        {suppliersColMgr.isColVisible('contact') && <th>Contacto</th>}
                        {suppliersColMgr.isColVisible('phoneEmail') && <th>Teléfono / Correo</th>}
                        {suppliersColMgr.isColVisible('cityLeadTime') && <th>Ciudad / Tiempo Entrega</th>}
                        {suppliersColMgr.isColVisible('terms') && <th>Condiciones</th>}
                        {/* Columnas Complejas Relacionadas (+) */}
                        {suppliersColMgr.isColVisible('rel_address') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Dirección (+ Fiscal)
                          </th>
                        )}
                        {suppliersColMgr.isColVisible('rel_notes') && (
                          <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                            Notas (+ Proveedores)
                          </th>
                        )}
                        {suppliersColMgr.isColVisible('actions') && (
                          <th className="w-20 text-center whitespace-nowrap data-cell-actions">
                            <div className="inline-flex items-center gap-1 justify-center">
                              <span>Acciones</span>
                              {suppliersColMgr.renderGearButton()}
                            </div>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {materialSuppliers.map((s, idx) => (
                        <tr key={s.id}>
                          {suppliersColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                          {suppliersColMgr.isColVisible('code') && <td className="font-mono font-bold">{s.code}</td>}
                          {suppliersColMgr.isColVisible('name') && <td className="font-bold data-cell-primary">{s.name}</td>}
                          {suppliersColMgr.isColVisible('specialty') && (
                            <td className="font-semibold text-orange-800 dark:text-orange-300">
                              {s.specialty}
                            </td>
                          )}
                          {suppliersColMgr.isColVisible('contact') && <td>{s.contactName || '—'}</td>}
                          {suppliersColMgr.isColVisible('phoneEmail') && (
                            <td className="font-mono text-xs">
                              {s.phone} {s.email ? `· ${s.email}` : ''}
                            </td>
                          )}
                          {suppliersColMgr.isColVisible('cityLeadTime') && (
                            <td>
                              {s.city || 'León, Gto.'} ({s.leadTimeDays} días)
                            </td>
                          )}
                          {suppliersColMgr.isColVisible('terms') && <td>{s.paymentTerms || 'Contado'}</td>}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {suppliersColMgr.isColVisible('rel_address') && (
                            <td className="text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                              {s.address || '—'}
                            </td>
                          )}
                          {suppliersColMgr.isColVisible('rel_notes') && (
                            <td className="text-xs text-slate-600 dark:text-slate-400 bg-indigo-50/20 truncate max-w-[150px]" title={s.notes || ''}>
                              {s.notes || '—'}
                            </td>
                          )}
                          {suppliersColMgr.isColVisible('actions') && (
                            <td className="text-center data-cell-actions">
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => startEditMaterialSupplier(s)}
                                  className="erp-btn !py-0.5 !px-2 !text-xs font-semibold text-brand-600 hover:text-brand-800"
                                  title="Editar proveedor de insumos"
                                >
                                  Editar
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* HOJA 4.5: HISTORIAL DE VALES Y SALIDAS DE MATERIAL CON PARTIDAS Y JUSTIFICACIÓN */}
            {matSubTab === 'dispatches' && (
              <div className="erp-groupbox">
                <div className="erp-groupbox-header flex-wrap gap-3 justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                      <ClipboardList size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Historial de Vales y Salidas de Material
                      </h3>
                      <p className="text-[11px] text-slate-400 font-normal">
                        {materialDispatches.length} vales registrados · Descargas autorizadas con partidas y justificación
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setMatDispatchModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <PackageMinus size={13} />
                        <span>+ Nuevo Vale de Salida</span>
                      </button>
                    )}
                    {dispatchesColMgr.renderGearButton()}
                  </div>
                </div>

                <div className="erp-grid-wrap">
                  {materialDispatches.length === 0 ? (
                    <div className="p-8 text-center text-xs text-ink-muted">
                      <PackageMinus size={36} className="mx-auto mb-2 text-ink-muted/50" />
                      <p className="font-semibold text-ink text-sm">No hay vales de salida de material registrados aún.</p>
                      <p className="mt-1">
                        Utiliza el botón <strong>"+ Nuevo Vale de Salida"</strong> para dar de baja material del almacén con partidas y justificación operativa.
                      </p>
                    </div>
                  ) : (
                    <table className="erp-grid">
                      <thead>
                        <tr>
                          {dispatchesColMgr.isColVisible('num') && <th className="w-7 text-center data-cell-num">#</th>}
                          {dispatchesColMgr.isColVisible('folio') && <th className="data-cell-primary">Folio Vale</th>}
                          {dispatchesColMgr.isColVisible('createdAt') && <th className="data-cell-date">Fecha y Hora</th>}
                          {dispatchesColMgr.isColVisible('destination') && <th>Área Destino</th>}
                          {dispatchesColMgr.isColVisible('reason') && <th>Motivo</th>}
                          {dispatchesColMgr.isColVisible('requestedBy') && <th>Solicitado por</th>}
                          {dispatchesColMgr.isColVisible('dispatchedBy') && <th>Entregado por</th>}
                          {dispatchesColMgr.isColVisible('itemsCount') && <th className="text-center data-cell-num">Partidas</th>}
                          {dispatchesColMgr.isColVisible('totalQty') && <th className="text-right data-cell-num">Total Uds.</th>}
                          {dispatchesColMgr.isColVisible('totalCost') && <th className="text-right data-cell-num">Valuación</th>}
                          {dispatchesColMgr.isColVisible('justification') && <th>Justificación</th>}
                          {/* Columnas Complejas Relacionadas (+) */}
                          {dispatchesColMgr.isColVisible('rel_work_order') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              OP (+ Programación)
                            </th>
                          )}
                          {dispatchesColMgr.isColVisible('rel_notes') && (
                            <th className="bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200">
                              Observaciones (+ Almacén)
                            </th>
                          )}
                          {dispatchesColMgr.isColVisible('actions') && (
                            <th className="text-center whitespace-nowrap data-cell-actions">
                              <div className="inline-flex items-center gap-1 justify-center">
                                <span>Acciones</span>
                                {dispatchesColMgr.renderGearButton()}
                              </div>
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {materialDispatches.map((d, idx) => (
                          <tr key={d.id} className="hover:bg-canvas/50">
                            {dispatchesColMgr.isColVisible('num') && <td className="erp-row-num data-cell-num">{idx + 1}</td>}
                            {dispatchesColMgr.isColVisible('folio') && (
                              <td className="font-mono font-bold text-amber-700 dark:text-amber-400 data-cell-primary">
                                {d.dispatchFolio}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('createdAt') && (
                              <td className="text-xs text-ink-muted data-cell-date">
                                {d.createdAt ? fmtDate(d.createdAt) : '-'}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('destination') && (
                              <td className="font-bold text-ink">
                                {d.destinationArea}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('reason') && (
                              <td className="text-xs text-ink-muted">
                                {d.reason}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('requestedBy') && <td>{d.requestedBy || '-'}</td>}
                            {dispatchesColMgr.isColVisible('dispatchedBy') && <td>{d.dispatchedBy || '-'}</td>}
                            {dispatchesColMgr.isColVisible('itemsCount') && (
                              <td className="text-center font-mono font-bold data-cell-num">
                                {d.totalItems} {d.totalItems === 1 ? 'partida' : 'partidas'}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('totalQty') && (
                              <td className="text-right font-mono font-bold text-slate-800 dark:text-slate-100 data-cell-num">
                                {d.totalQuantity}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('totalCost') && (
                              <td className="text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 data-cell-num">
                                {money(d.totalCost)}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('justification') && (
                              <td className="max-w-[260px] truncate text-xs italic text-ink-muted" title={d.justification}>
                                &quot;{d.justification}&quot;
                              </td>
                            )}
                            {/* Columnas Complejas Relacionadas (+) */}
                            {dispatchesColMgr.isColVisible('rel_work_order') && (
                              <td className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50/20">
                                {d.workOrderFolio || '—'}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('rel_notes') && (
                              <td className="text-xs text-slate-600 dark:text-slate-400 bg-indigo-50/20 truncate max-w-[150px]" title={d.notes || ''}>
                                {d.notes || '—'}
                              </td>
                            )}
                            {dispatchesColMgr.isColVisible('actions') && (
                              <td className="text-center data-cell-actions">
                                <button
                                  type="button"
                                  onClick={() => setSelectedDispatchForPrint(d)}
                                  className="erp-btn !py-0.5 !px-2 !text-[11px] font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                                  title="Ver e imprimir comprobante membretado"
                                >
                                  <Printer size={11} className="inline mr-1" />
                                  Ver Vale
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* FACTURAS Y REMISIONES DE PROVEEDORES: AHORA CENTRALIZADO EN SU PESTAÑA DEDICADA */}
            {matSubTab === 'invoices' && (
              <div className="erp-groupbox p-6 text-center space-y-3 bg-cyan-50/50 dark:bg-cyan-950/20 border-cyan-200 dark:border-cyan-800">
                <FileSpreadsheet size={32} className="mx-auto text-cyan-600 dark:text-cyan-400" />
                <div className="font-bold text-sm text-cyan-950 dark:text-cyan-200">
                  Módulo Dedicado: Facturas &amp; Remisiones de Proveedores (CxP)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Para mayor comodidad y evitar duplicidad de información, este módulo se encuentra en su propia pestaña principal en la barra superior.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('invoices')}
                  className="erp-btn erp-btn-primary mx-auto flex items-center gap-1.5"
                >
                  <span>Abrir Facturas &amp; CxP</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* =====================================================================
            PESTAÑA DIRECTA: FACTURAS Y REMISIONES CxP DE PROVEEDORES
           ===================================================================== */}
        {activeTab === 'invoices' && (
          <div className="pt-2">
            <SupplierInvoicesSubTab tenantId={session?.tenantId || TENANT_ID} canManage={canManage} />
          </div>
        )}

        {/* =====================================================================
            PESTAÑA DIRECTA: CONTROL DE DESTAJOS SEMANALES POR OPERARIO
           ===================================================================== */}
        {activeTab === 'destajos' && (
          <div className="pt-2">
            <PieceworkTab tenantId={session?.tenantId || TENANT_ID} canManage={canManage} />
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 5: AVANCES DIARIOS DE PRODUCCIÓN POR ETAPA
           ===================================================================== */}
        {activeTab === 'progress' && (
          <div className="pt-2">
            <DepartmentProgressSubTab tenantId={session?.tenantId || TENANT_ID} />
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 6: CONTROL DE PIOCHAS E INCIDENCIAS DE CALIDAD
           ===================================================================== */}
        {activeTab === 'piochas' && (
          <div className="pt-2">
            <PiochasSubTab tenantId={session?.tenantId || TENANT_ID} canManage={canManage} />
          </div>
        )}

        {/* =====================================================================
            PESTAÑA 7: ANALÍTICA GLOBAL DE PRODUCCIÓN (VOLÚMENES SIN PRECIOS)
           ===================================================================== */}
        {activeTab === 'analytics' && (
          <ProductionAnalyticsTab tenantId={session?.tenantId || TENANT_ID} />
        )}

        {/* BARRA DE ESTADO INFERIOR ESTILO WINFORMS (STATUSSTRIP) */}
        <div className="erp-statusbar mt-2">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              MÓDULO: <strong>PLANTA DE CALZADO E INSUMOS</strong>
            </span>
            <span>|</span>
            <span>
              SEMANA ACTIVA:{' '}
              <strong className="font-mono">
                {selectedScheduleDetail?.weekCode || 'TODAS'}
              </strong>
            </span>
            <span>|</span>
            <span>
              CONSOLIDACIÓN ACTIVA: <strong>1 TARJETA VIAJERA POR LÍNEA DE MODELO</strong>
            </span>
          </div>
          <div className="font-mono">
            Pedidos: {orders.length} · Órdenes Prod (OP): {workOrders.length} · Tarjetas:{' '}
            {cards.length} · Insumos: {materials.length}
          </div>
        </div>
      </div>

      {/* =====================================================================
          MODAL: PROGRAMAR PEDIDO CON DETALLE MATRICIAL Y ASIGNACIÓN MANUAL DE FOLIO
         ===================================================================== */}
      <Modal
        open={programModalOpen}
        onClose={() => setProgramModalOpen(false)}
        size="full"
        title={
          orderToProgram ? (
            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="text-orange-600" size={18} />
              <span>
                Programar Pedido: <strong className="font-mono text-orange-600">{orderToProgram.orderFolio}</strong> · Cliente: <strong>{orderToProgram.customerName}</strong>
              </span>
              <StatusPill className={ORDER_STATUS_META[orderToProgram.status].pillClass}>
                {ORDER_STATUS_META[orderToProgram.status].label}
              </StatusPill>
            </div>
          ) : (
            'Programar Pedido'
          )
        }
      >
        {orderToProgram && (
          <div className="space-y-3 p-1">
            {error && (
              <Alert variant="error" className="mb-2">
                {error}
              </Alert>
            )}
            {/* BARRA SUPERIOR: CONFIGURACIÓN DE SEMANA Y FOLIO MANUAL */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs">
              <div className="md:col-span-4 space-y-1">
                <label className="block font-bold text-slate-800 dark:text-slate-200">
                  Semana Laboral de Producción *
                </label>
                <select
                  value={programScheduleId}
                  onChange={(e) => setProgramScheduleId(e.target.value)}
                  className="erp-select w-full !h-8 font-semibold"
                >
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.weekCode} — {s.label} ({s.scheduledPairs}/{s.capacityPairs} pares)
                    </option>
                  ))}
                </select>
                <div className="text-[11px] text-slate-500">
                  {schedules.find((s) => s.id === programScheduleId)?.startDate || ''} al{' '}
                  {schedules.find((s) => s.id === programScheduleId)?.endDate || ''}
                </div>
              </div>

              <div className="md:col-span-4 space-y-1">
                <label className="block font-bold text-slate-800 dark:text-slate-200">
                  Folio Inicial / Manual de Tarjeta
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={programManualBaseFolio}
                    onChange={(e) => {
                      setProgramManualBaseFolio(e.target.value)
                      applyBaseFolioToItems(e.target.value)
                    }}
                    placeholder="Ej. 1001"
                    className="erp-input font-mono font-black text-center text-sm !w-28 !h-8 bg-amber-100/90 text-amber-950 border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => applyBaseFolioToItems(programManualBaseFolio)}
                    className="erp-btn !h-8 !px-2.5 !text-xs font-bold"
                    title="Asignar numeración secuencial a todas las partidas"
                  >
                    Auto-asignar Secuencia
                  </button>
                </div>
                <div className="text-[11px] text-amber-800 dark:text-amber-300">
                  ✍ Puedes editar el folio manual de cada partida en la columna de la tabla.
                </div>
              </div>

              <div className="md:col-span-4 space-y-1">
                <label className="block font-bold text-slate-800 dark:text-slate-200">
                  Observaciones / Notas para Planta
                </label>
                <input
                  type="text"
                  value={programNotes}
                  onChange={(e) => setProgramNotes(e.target.value)}
                  placeholder="Notas de piel, suela o urgencia..."
                  className="erp-input w-full !h-8"
                />
                <div className="text-[11px] text-slate-500">
                  Destino: <strong>{orderToProgram.customerCity || 'León, Gto.'}</strong> · Promesa:{' '}
                  <strong>{orderToProgram.promisedDate ? fmtDate(orderToProgram.promisedDate) : 'S/F'}</strong>
                </div>
              </div>
            </div>

            {/* TABLA DE DETALLE MATRICIAL DE PARTIDAS CON COLUMNA DE FOLIO MANUAL */}
            <div className="erp-groupbox !mb-0">
              <div className="erp-groupbox-header flex justify-between items-center">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                    <FileSpreadsheet size={15} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Partidas a Programar
                    </h3>
                    <p className="text-[11px] text-slate-400 font-normal">
                      {orderToProgram.items.length} modelos en pedido · Seleccionadas: {programSelectedItemIds.length} / {orderToProgram.items.length}
                    </p>
                  </div>
                </div>
              </div>

              <div className="erp-grid-wrap max-h-[50vh] overflow-auto">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="w-8 text-center data-cell-actions">
                        <input
                          type="checkbox"
                          checked={
                            orderToProgram.items.length > 0 &&
                            orderToProgram.items.every((it) =>
                              programSelectedItemIds.includes(it.id)
                            )
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setProgramSelectedItemIds(orderToProgram.items.map((it) => it.id))
                            } else {
                              setProgramSelectedItemIds([])
                            }
                          }}
                        />
                      </th>
                      <th className="w-7 text-center data-cell-num">#</th>
                      <th>Marca</th>
                      <th>Estilo</th>
                      <th className="data-cell-primary">Modelo</th>
                      <th>Color</th>
                      <th>Material Corte</th>
                      <th>Material Forro</th>
                      <th>Material Suela</th>
                      <th>Corrida</th>
                      <th className="min-w-[150px]">Notas Planta</th>
                      <th className="text-right bg-amber-100/80 dark:bg-amber-950/60 data-cell-num">Lotes</th>
                      {programSizes.map((sz) => (
                        <th
                          key={sz}
                          className="w-10 min-w-[38px] text-center font-mono bg-sky-100/80 dark:bg-sky-950/60 text-slate-900 dark:text-sky-300 font-extrabold text-[11px] select-none data-cell-num"
                          title={`Punto ${sz}`}
                        >
                          {formatShoeSize(sz)}
                        </th>
                      ))}
                      <th className="text-right bg-emerald-100/80 dark:bg-emerald-950/50 data-cell-num">
                        Total Pares
                      </th>
                      <th className="text-center bg-orange-100/90 dark:bg-orange-950/80 font-bold min-w-[150px] data-cell-actions">
                        Tarjeta / Programar
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderToProgram.items.map((item, idx) => {
                      const isSelected = programSelectedItemIds.includes(item.id)
                      return (
                        <tr
                          key={item.id}
                          className={isSelected ? 'bg-amber-50/40 dark:bg-amber-950/20' : 'opacity-60'}
                        >
                          <td className="text-center data-cell-actions">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                const checked = e.target.checked
                                setProgramSelectedItemIds((prev) =>
                                  checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)
                                )
                              }}
                            />
                          </td>
                          <td className="erp-row-num data-cell-num">{idx + 1}</td>
                          <td className="font-semibold">{item.marca}</td>
                          <td className="font-mono font-black">{item.estilo}</td>
                          <td className="font-bold data-cell-primary">{item.modelo}</td>
                          <td className="font-semibold text-orange-800 dark:text-orange-300">
                            {item.color}
                          </td>
                          <td>{item.materialCorte}</td>
                          <td>{item.materialForro}</td>
                          <td>{item.materialSuela}</td>
                          <td className="font-mono text-center">{item.corrida}</td>
                          <td>
                            <input
                              type="text"
                              value={programItemNotes[item.id] ?? (item.notes || '')}
                              onChange={(e) => {
                                const val = e.target.value
                                setProgramItemNotes((prev) => ({ ...prev, [item.id]: val }))
                              }}
                              placeholder="Observaciones de planta..."
                              className="erp-input w-full !py-0.5 !text-xs font-sans min-w-[130px]"
                            />
                          </td>
                          <td className="text-right font-mono font-bold bg-amber-50/70 dark:bg-amber-950/30 data-cell-num">
                            {item.lotesCount}
                          </td>
                          {programSizes.map((sz) => {
                            const perLote = Number(item.tallas?.[sz] || 0)
                            const totalSz = perLote * item.lotesCount
                            return (
                              <td
                                key={sz}
                                className={`text-center font-mono font-bold text-xs data-cell-num ${
                                  totalSz > 0
                                    ? 'bg-amber-100/90 dark:bg-amber-950/80 font-black text-slate-950 dark:text-amber-300'
                                    : 'text-slate-400 dark:text-slate-600'
                                }`}
                              >
                                {totalSz > 0 ? totalSz : '·'}
                              </td>
                            )
                          })}
                          <td className="text-right font-mono font-black bg-emerald-50/80 dark:bg-emerald-950/30 data-cell-num">
                            {item.totalPairs}
                          </td>
                          <td className="text-center p-1 bg-orange-50/50 dark:bg-orange-950/30 min-w-[150px] data-cell-actions">
                            {item.cardFolio ? (
                              <div className="inline-flex items-center gap-1.5">
                                <StatusPill className="bg-emerald-100 text-emerald-950 border-emerald-400 font-mono font-black text-xs">
                                  TJ {item.cardFolio}
                                </StatusPill>
                                {item.itemWeekCode && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                                    {item.itemWeekCode}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handlePromptScheduleSingleItem(item)}
                                  className="erp-btn !py-0.5 !px-1.5 text-[10px]"
                                  title="Re-programar partida con otro folio o semana"
                                >
                                  Cambiar
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                {programItemFolios[item.id] && (
                                  <span className="font-mono font-black text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-400">
                                    {programItemFolios[item.id]}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handlePromptScheduleSingleItem(item)}
                                  className="erp-btn erp-btn-primary !py-1 !px-2.5 !text-xs font-bold shadow-xs cursor-pointer"
                                  title="Programar esta partida: solicita folio (por defecto máximo asignado + 1)"
                                >
                                  <Calendar size={12} />
                                  <span>Programar</span>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={11} className="text-right font-bold">
                        TOTALES PROGRAMACIÓN:
                      </td>
                      <td className="text-right font-mono font-bold data-cell-num">
                        {orderToProgram.items
                          .filter((i) => programSelectedItemIds.includes(i.id))
                          .reduce((acc, it) => acc + it.lotesCount, 0)}{' '}
                        lotes
                      </td>
                      {programSizes.map((sz) => {
                        const colSum = orderToProgram.items
                          .filter((i) => programSelectedItemIds.includes(i.id))
                          .reduce(
                            (acc, it) => acc + Number(it.tallas?.[sz] || 0) * it.lotesCount,
                            0
                          )
                        return (
                          <td key={sz} className="text-center font-mono font-black data-cell-num">
                            {colSum > 0 ? colSum : ''}
                          </td>
                        )
                      })}
                      <td className="text-right font-mono font-black text-emerald-800 dark:text-emerald-300 data-cell-num">
                        {orderToProgram.items
                          .filter((i) => programSelectedItemIds.includes(i.id))
                          .reduce((acc, it) => acc + it.totalPairs, 0)}{' '}
                        pares
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* BOTONES DE ACCIÓN */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Se generarán <strong>{programSelectedItemIds.length}</strong> tarjetas de producción con folios manuales para la semana seleccionada.
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setProgramModalOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  disabled={
                    programBusy ||
                    !programScheduleId ||
                    programSelectedItemIds.length === 0
                  }
                  onClick={() => void handleConfirmProgramOrder()}
                  className="font-bold"
                >
                  <Calendar size={14} />
                  <span>
                    {programBusy
                      ? 'Programando...'
                      : `Confirmar Programación y Asignar Tarjetas (${orderToProgram.items
                          .filter((i) => programSelectedItemIds.includes(i.id))
                          .reduce((acc, it) => acc + it.totalPairs, 0)} pares)`}
                  </span>
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>



      {/* =====================================================================
          INPUT MESSAGE DIALOG: SOLICITAR FOLIO MANUAL (MÁXIMO ASIGNADO + 1)
         ===================================================================== */}
      <Modal
        open={Boolean(promptItemToSchedule)}
        onClose={() => setPromptItemToSchedule(null)}
        size="md"
        title={
          <div className="flex items-center gap-2">
            <Calendar className="text-orange-600" size={18} />
            <span>Programar Partida de Calzado</span>
          </div>
        }
      >
        {promptItemToSchedule && (
          <div className="space-y-4 p-1 text-xs">
            {error && (
              <Alert variant="error" className="mb-2">
                {error}
              </Alert>
            )}
            <div className="p-3 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-black text-slate-900 dark:text-slate-100 text-sm">
                  {promptItemToSchedule.marca} {promptItemToSchedule.modelo}
                </span>
                <span className="font-bold text-orange-800 dark:text-orange-300 text-xs uppercase">
                  {promptItemToSchedule.color}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-2">
                <span>Piel (Corte): <strong>{promptItemToSchedule.materialCorte}</strong></span>
                <span>·</span>
                <span>Corrida: <strong>{promptItemToSchedule.corrida}</strong></span>
                <span>·</span>
                <span>Lotes: <strong>{promptItemToSchedule.lotesCount}</strong></span>
                <span>·</span>
                <span>Total: <strong className="text-emerald-700 dark:text-emerald-300">{promptItemToSchedule.totalPairs} pares</strong></span>
              </div>
            </div>

            <Field label="Semana Laboral de Producción Destino *">
              <Select
                value={promptScheduleId}
                onChange={(e) => setPromptScheduleId(e.target.value)}
                className="font-bold"
              >
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.weekCode} — {s.label} ({s.scheduledPairs}/{s.capacityPairs} pares programados)
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Folio de Tarjeta de Producción *">
              <div>
                <Input
                  type="text"
                  autoFocus
                  value={promptFolioInput}
                  onChange={(e) => setPromptFolioInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleConfirmPromptSchedule()
                  }}
                  placeholder="Ej. 302"
                  className="font-mono font-black text-center text-lg !h-11 bg-amber-50 dark:bg-amber-950/60 text-slate-950 dark:text-amber-200 border-amber-500"
                />
                <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 flex items-center justify-between">
                  <span>Talonario físico: <strong>0 al 999</strong> (Siguiente: <strong>{maxAssignedCardFolio >= 999 ? 1 : maxAssignedCardFolio + 1}</strong>)</span>
                  <span className="text-amber-700 dark:text-amber-300 font-medium">No se duplica en la misma semana</span>
                </div>
              </div>
            </Field>

            <Field label="Observaciones / Notas para Planta">
              <Input
                type="text"
                value={promptItemNoteInput}
                onChange={(e) => setPromptItemNoteInput(e.target.value)}
                placeholder="Observaciones de planta..."
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
              <Button variant="secondary" onClick={() => setPromptItemToSchedule(null)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                disabled={promptBusy || !promptFolioInput.trim() || !promptScheduleId}
                onClick={() => void handleConfirmPromptSchedule()}
                className="font-bold"
              >
                <CheckCircle2 size={14} />
                <span>
                  {promptBusy
                    ? 'Programando...'
                    : `Confirmar y Asignar Tarjeta (${promptItemToSchedule.totalPairs} pares)`}
                </span>
              </Button>
            </div>
          </div>
        )}
      </Modal>



      {/* =====================================================================
          MODAL: PASAR PEDIDOS/PARTIDAS A PROGRAMADO -> CREAR ORDEN/TARJETAS
         ===================================================================== */}
      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={
          selectedItemIdsForSchedule.length > 0
            ? `Programar Partidas (${selectedItemIdsForSchedule.length}) → Asignar Tarjeta(s)`
            : 'Programar Pedidos en Semana Laboral → Generar Orden de Producción'
        }
      >
        <div className="space-y-4">
          <div className="p-3 rounded border border-orange-500 bg-orange-50 dark:bg-orange-950/50 text-xs space-y-1">
            <div className="font-extrabold text-orange-900 dark:text-orange-200">
              Regla de Consolidación de Planta:
            </div>
            {selectedItemIdsForSchedule.length > 0 ? (
              <p>
                • Se programarán <strong>{selectedItemIdsForSchedule.length} partida(s) seleccionada(s)</strong>{' '}
                y se generará/asignará su <strong>Tarjeta de Producción</strong> para la semana elegida con su desglose de corrida y puntos.
              </p>
            ) : (
              <p>
                • Los <strong>{selectedOrderIdsForSchedule.length} pedidos seleccionados</strong>{' '}
                pasarán a estatus <strong>Programado</strong> y se integrarán en una{' '}
                <strong>Orden de Producción</strong> asignada a la Semana Laboral elegida.
              </p>
            )}
            <p>
              • Cada modelo a producir es candidato independiente a recibir su tarjeta viajera al programarse.
            </p>
          </div>

          <Field label="Semana Laboral Destino *">
            <Select
              value={assignTargetScheduleId}
              onChange={(e) => setAssignTargetScheduleId(e.target.value)}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.weekCode} — {s.label} (Ocupación: {s.scheduledPairs}/{s.capacityPairs} pares)
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Título de la Orden de Producción">
            <Input
              value={assignWorkOrderTitle}
              onChange={(e) => setAssignWorkOrderTitle(e.target.value)}
            />
          </Field>

          <Field label="Notas para las Tarjetas de Producción">
            <Textarea
              rows={2}
              value={assignNotes}
              onChange={(e) => setAssignNotes(e.target.value)}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAssignModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={assignBusy || !assignTargetScheduleId}
              onClick={() => void handleConfirmAssignToSchedule()}
            >
              {assignBusy
                ? 'Generando Orden y Tarjetas...'
                : 'Confirmar Programación y Generar Tarjetas'}
            </Button>
          </div>
        </div>
      </Modal>



      

      {/* =====================================================================
          MODAL: NUEVA SEMANA LABORAL DE PROGRAMACIÓN
         ===================================================================== */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        size="lg"
        title={
          <div className="flex items-center gap-2">
            <Calendar size={17} className="text-sky-600" />
            <span className="font-bold">Nueva Semana Laboral de Fabricación · Barranca Boots</span>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Formulario Maestro de 2 Columnas estilo Acumatica */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-3 bg-slate-50/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-sm">
            {/* Columna Izquierda: Parámetros del Calendario */}
            <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-x-2 gap-y-2 text-xs items-center">
              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                <span className="text-red-500 font-bold mr-0.5">*</span>Clave Semana:
              </div>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={scheduleForm.weekCode}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, weekCode: e.target.value }))}
                  placeholder="2026-S47"
                  className="erp-input font-mono font-bold uppercase"
                />
              </div>

              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                Año / No. Semana:
              </div>
              <div className="sm:col-span-8 flex items-center gap-2">
                <input
                  type="number"
                  value={scheduleForm.year}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, year: e.target.value }))}
                  className="erp-input font-mono !w-24 text-center"
                />
                <span className="text-slate-400 font-bold">/</span>
                <input
                  type="number"
                  value={scheduleForm.weekNumber}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, weekNumber: e.target.value }))}
                  className="erp-input font-mono !w-24 text-center"
                />
              </div>

              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                <span className="text-red-500 font-bold mr-0.5">*</span>Descripción:
              </div>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={scheduleForm.label}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, label: e.target.value }))}
                  placeholder="Semana 47 · 16 Nov al 21 Nov 2026"
                  className="erp-input"
                />
              </div>

              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                Fechas Inicio / Fin:
              </div>
              <div className="sm:col-span-8 flex items-center gap-1.5">
                <input
                  type="date"
                  value={scheduleForm.startDate}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="erp-input text-xs"
                />
                <span className="text-slate-400">al</span>
                <input
                  type="date"
                  value={scheduleForm.endDate}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, endDate: e.target.value }))}
                  className="erp-input text-xs"
                />
              </div>

              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                <span className="text-red-500 font-bold mr-0.5">*</span>Capacidad (Pares):
              </div>
              <div className="sm:col-span-8 flex items-center gap-2">
                <input
                  type="number"
                  value={scheduleForm.capacityPairs}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, capacityPairs: e.target.value }))}
                  className="erp-input font-mono font-bold text-center !w-32"
                />
                <span className="text-xs text-slate-500 font-semibold">pares estándar</span>
              </div>

              <div className="sm:col-span-4 text-right font-medium text-slate-600 dark:text-slate-400">
                Supervisor / Planta:
              </div>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={scheduleForm.supervisorName}
                  onChange={(e) => setScheduleForm((prev) => ({ ...prev, supervisorName: e.target.value }))}
                  placeholder="Nombre del jefe o supervisor de piso"
                  className="erp-input"
                />
              </div>
            </div>

            {/* Columna Derecha: Tarjeta Resumen de Capacidad Estimada */}
            <div className="md:col-span-5 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 md:pl-3 flex flex-col justify-between text-xs space-y-2">
              <div>
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                  Balance de Capacidad
                </div>
                <div className="space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between py-0.5 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-sans text-slate-500">Capacidad Total:</span>
                    <strong className="text-sky-700 dark:text-sky-300">
                      {Number(scheduleForm.capacityPairs || 0).toLocaleString()} Pares
                    </strong>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-sans text-slate-500">Ritmo Diario (6d):</span>
                    <span>~{Math.round((Number(scheduleForm.capacityPairs) || 0) / 6)} p/día</span>
                  </div>
                  <div className="flex justify-between py-0.5 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-sans text-slate-500">Lotes de 60p:</span>
                    <span>~{Math.round((Number(scheduleForm.capacityPairs) || 0) / 60)} Lotes</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="font-sans text-slate-500">Estado Inicial:</span>
                    <span className="font-bold text-emerald-600">Planificada</span>
                  </div>
                </div>
              </div>

              <div className="p-2 rounded bg-sky-50 dark:bg-sky-950/40 text-[11px] text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                Al guardar, la semana quedará disponible inmediatamente para programar pedidos y tarjetas viajeras.
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setScheduleModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={savingSchedule}
              onClick={() => void handleSaveSchedule()}
            >
              Guardar Semana Laboral
            </Button>
          </div>
        </div>
      </Modal>



      

      {/* =====================================================================
          MODALES DEL ALMACÉN INDEPENDIENTE DE INSUMOS
         ===================================================================== */}
      <Modal
        open={materialModalOpen}
        onClose={() => setMaterialModalOpen(false)}
        title="Registrar Material en Almacén de Insumos"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Nombre del Insumo / Material *">
              <Input
                value={materialForm.name}
                onChange={(e) => setMaterialForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ej. Corte Azteca/Negro"
              />
            </Field>
            <Field label="Categoría de Insumo *">
              <Select
                value={materialForm.category}
                onChange={(e) =>
                  setMaterialForm((p) => ({
                    ...p,
                    category: e.target.value as ProductionMaterialCategory
                  }))
                }
              >
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Unidad de Medida">
              <Select
                value={materialForm.unit}
                onChange={(e) =>
                  setMaterialForm((p) => ({
                    ...p,
                    unit: e.target.value as ProductionMaterialUnit
                  }))
                }
              >
                <option value="dm2">dm² (Decímetro cuadrado)</option>
                <option value="metro">Metro lineal</option>
                <option value="par">Par (Suelas / Plantas)</option>
                <option value="litro">Litro (Pegamentos / Químicos)</option>
                <option value="pieza">Pieza (Cajas / Herrajes)</option>
                <option value="kg">Kilogramo</option>
              </Select>
            </Field>
            <Field label="Consumo por Par Producido">
              <Input
                type="number"
                step="0.01"
                value={materialForm.yieldPerPair}
                onChange={(e) => setMaterialForm((p) => ({ ...p, yieldPerPair: e.target.value }))}
              />
            </Field>
            <Field label="Costo Unitario ($)">
              <Input
                type="number"
                step="0.01"
                value={materialForm.costUnit}
                onChange={(e) => setMaterialForm((p) => ({ ...p, costUnit: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Existencia Inicial">
              <Input
                type="number"
                value={materialForm.stockOnHand}
                onChange={(e) => setMaterialForm((p) => ({ ...p, stockOnHand: e.target.value }))}
              />
            </Field>
            <Field label="Stock Mínimo Seguridad">
              <Input
                type="number"
                value={materialForm.minStock}
                onChange={(e) => setMaterialForm((p) => ({ ...p, minStock: e.target.value }))}
              />
            </Field>
            <Field label="Punto de Reorden">
              <Input
                type="number"
                value={materialForm.reorderPoint}
                onChange={(e) => setMaterialForm((p) => ({ ...p, reorderPoint: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Proveedor de Insumos Habitual">
              <Select
                value={materialForm.defaultSupplierId}
                onChange={(e) =>
                  setMaterialForm((p) => ({ ...p, defaultSupplierId: e.target.value }))
                }
              >
                <option value="">-- Seleccionar proveedor --</option>
                {materialSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Ubicación en Almacén de Insumos">
              <Input
                value={materialForm.warehouseLocation}
                onChange={(e) =>
                  setMaterialForm((p) => ({ ...p, warehouseLocation: e.target.value }))
                }
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMaterialModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void handleSaveMaterial()}>
              Guardar en Almacén de Insumos
            </Button>
          </div>
        </div>
      </Modal>



      

      <Modal
        open={matSupplierModalOpen}
        onClose={() => setMatSupplierModalOpen(false)}
        title={
          matSupplierForm.id
            ? 'Editar Proveedor en Catálogo de Insumos'
            : 'Registrar Proveedor en Catálogo del Almacén de Insumos'
        }
      >
        <div className="space-y-3">
          <Field label="Razón Social / Nombre del Proveedor de Insumos *">
            <Input
              value={matSupplierForm.name}
              onChange={(e) => setMatSupplierForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ej. Curtiduría y Sintéticos del Bajío S.A."
            />
          </Field>
          <Field label="Especialidad de Insumos">
            <Input
              value={matSupplierForm.specialty}
              onChange={(e) => setMatSupplierForm((p) => ({ ...p, specialty: e.target.value }))}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Nombre de Contacto">
              <Input
                value={matSupplierForm.contactName}
                onChange={(e) =>
                  setMatSupplierForm((p) => ({ ...p, contactName: e.target.value }))
                }
              />
            </Field>
            <Field label="Teléfono">
              <Input
                value={matSupplierForm.phone}
                onChange={(e) => setMatSupplierForm((p) => ({ ...p, phone: e.target.value }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Tiempo de Entrega (Días)">
              <Input
                type="number"
                value={matSupplierForm.leadTimeDays}
                onChange={(e) =>
                  setMatSupplierForm((p) => ({ ...p, leadTimeDays: e.target.value }))
                }
              />
            </Field>
            <Field label="Condiciones de Pago">
              <Input
                value={matSupplierForm.paymentTerms}
                onChange={(e) =>
                  setMatSupplierForm((p) => ({ ...p, paymentTerms: e.target.value }))
                }
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMatSupplierModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void handleSaveMaterialSupplier()}>
              {matSupplierForm.id ? 'Actualizar Proveedor' : 'Guardar Proveedor de Insumos'}
            </Button>
          </div>
        </div>
      </Modal>



      

      <Modal
        open={matPoModalOpen}
        onClose={() => setMatPoModalOpen(false)}
        title="Nueva Orden de Compra para el Almacén de Insumos"
        size="lg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Proveedor de Insumos *">
              <Select
                value={matPoForm.supplierId}
                onChange={(e) => setMatPoForm((p) => ({ ...p, supplierId: e.target.value }))}
              >
                <option value="">-- Seleccionar proveedor --</option>
                {materialSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.specialty})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fecha Estimada de Recepción">
              <Input
                type="date"
                value={matPoForm.expectedDate}
                onChange={(e) => setMatPoForm((p) => ({ ...p, expectedDate: e.target.value }))}
              />
            </Field>
          </div>

          <Field label="Notas de la Orden de Compra de Insumos">
            <Input
              value={matPoForm.notes}
              onChange={(e) => setMatPoForm((p) => ({ ...p, notes: e.target.value }))}
            />
          </Field>

          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                  <ShoppingCart size={15} />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Partidas de Insumos a Comprar
                  </h3>
                  <p className="text-[11px] text-slate-400 font-normal">
                    {matPoForm.items.length} partidas en orden de compra
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setMatPoForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        materialId: materials[0]?.id || '',
                        quantityOrdered: '100',
                        unitCost: String(materials[0]?.costUnit || 10),
                        notes: ''
                      }
                    ]
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus size={13} />
                <span>+ Agregar Insumo</span>
              </button>
            </div>

            <div className="erp-grid-wrap max-h-72 overflow-y-auto">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="w-8 text-center data-cell-num">#</th>
                    <th className="min-w-[220px] data-cell-primary">Material / Insumo</th>
                    <th className="w-32 text-right data-cell-num">Cantidad a Pedir</th>
                    <th className="w-28 text-right data-cell-num">Costo Unit.</th>
                    <th className="w-28 text-right data-cell-num">Importe</th>
                    <th className="w-12 text-center data-cell-actions">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {matPoForm.items.map((it, idx) => {
                    const lineTotal = (Number(it.quantityOrdered) || 0) * (Number(it.unitCost) || 0)
                    return (
                      <tr key={idx}>
                        <td className="erp-row-num data-cell-num">{idx + 1}</td>
                        <td className="!py-2 data-cell-primary">
                          <Select
                            value={it.materialId}
                            onChange={(e) => {
                              const mat = materials.find((m) => m.id === e.target.value)
                              setMatPoForm((p) => ({
                                ...p,
                                items: p.items.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        materialId: e.target.value,
                                        unitCost: mat ? String(mat.costUnit) : row.unitCost
                                      }
                                    : row
                                )
                              }))
                            }}
                            className="text-xs"
                          >
                            {materials.map((m) => (
                              <option key={m.id} value={m.id}>
                                [{m.code}] {m.name} ({m.unit})
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="!py-2 text-right data-cell-num">
                          <Input
                            type="number"
                            value={it.quantityOrdered}
                            onChange={(e) =>
                              setMatPoForm((p) => ({
                                ...p,
                                items: p.items.map((row, i) =>
                                  i === idx ? { ...row, quantityOrdered: e.target.value } : row
                                )
                              }))
                            }
                            className="text-right font-mono text-xs w-28 ml-auto"
                          />
                        </td>
                        <td className="!py-2 text-right data-cell-num">
                          <Input
                            type="number"
                            step="0.01"
                            value={it.unitCost}
                            onChange={(e) =>
                              setMatPoForm((p) => ({
                                ...p,
                                items: p.items.map((row, i) =>
                                  i === idx ? { ...row, unitCost: e.target.value } : row
                                )
                              }))
                            }
                            className="text-right font-mono text-xs w-24 ml-auto"
                          />
                        </td>
                        <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap data-cell-num">
                          {money(lineTotal)}
                        </td>
                        <td className="text-center data-cell-actions">
                          {matPoForm.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setMatPoForm((p) => ({
                                  ...p,
                                  items: p.items.filter((_, i) => i !== idx)
                                }))
                              }
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                              title="Eliminar partida"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                      Total Orden de Compra ({matPoForm.items.length} partidas):
                    </td>
                    <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap data-cell-num">
                      {money(
                        matPoForm.items.reduce(
                          (acc, it) => acc + (Number(it.quantityOrdered) || 0) * (Number(it.unitCost) || 0),
                          0
                        )
                      )}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setMatPoModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void handleSaveMaterialPurchase()}>
              Emitir Orden de Compra de Insumos
            </Button>
          </div>
        </div>
      </Modal>



      

      {/* =====================================================================
          MODAL DE IMPRESIÓN OFICIAL DE TARJETAS DE PRODUCCIÓN CON FOLIO
         ===================================================================== */}
      {printCards && printCards.length > 0 && (
        <ProductionCardPrintSheet
          cards={printCards}
          title={printTitle}
          onClose={() => setPrintCards(null)}
          onMarkPrinted={(ids) => void handleMarkCardsPrinted(ids)}
        />
      )}

      {/* =====================================================================
          MODAL DE IMPRESIÓN DE LA HOJA DE PROGRAMACIÓN SEMANAL (HORIZONTAL)
         ===================================================================== */}
      {printWeeklySchedule && selectedScheduleDetail && (
        <WeeklySchedulePrintSheet
          schedule={selectedScheduleDetail}
          cards={selectedScheduleDetail.cards || []}
          onClose={() => setPrintWeeklySchedule(false)}
        />
      )}

      {/* =====================================================================
          MODAL DE IMPRESIÓN DE ETIQUETAS DE PRODUCCIÓN POR TARJETA
         ===================================================================== */}
      <Modal
        open={cardLabelsModalOpen}
        onClose={() => setCardLabelsModalOpen(false)}
        title="Impresión de Etiquetas de Producción por Tarjeta"
        description={`${selectedCardsForLabels.length} tarjeta(s) seleccionada(s) · Emisión en Rollo Térmico (${activeTemplateWidthMm} × ${activeTemplateHeightMm} mm) listo para impresora térmica (Zebra, TSC, Xprinter, Godex).`}
        size="xl"
        footer={
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
              Diseño:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {activeTemplate ? activeTemplate.name : 'Calzado Estándar (ShoeLabel)'}
              </strong>{' '}
              · Formato Rollo Térmico: <strong>{activeTemplateWidthMm} × {activeTemplateHeightMm} mm</strong> · Total:{' '}
              <strong className="text-orange-600 dark:text-orange-400 font-black">
                {generatedShoeLabels.length}
              </strong>{' '}
              etiquetas
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setCardLabelsModalOpen(false)}>
                Cerrar
              </Button>
              <Button
                variant="primary"
                icon={<Printer size={15} />}
                disabled={generatedShoeLabels.length === 0}
                onClick={async () => {
                  if (editingCardSpecs) {
                    await handleSaveCardSpecs()
                  }
                  handlePrintLabels()
                }}
                className={`font-bold ${
                  labelPrintMode === 'atado'
                    ? '!bg-purple-600 hover:!bg-purple-700'
                    : '!bg-orange-600 hover:!bg-orange-700'
                }`}
              >
                Imprimir {generatedShoeLabels.length}{' '}
                {labelPrintMode === 'atado' ? 'Etiquetas de Atado' : 'Etiquetas'} en Rollo Térmico
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">

          {/* Ficha Técnica Rápida de la Tarjeta (Edición de MODELO, CORTE y COLOR) */}
          {editingCardSpecs && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/40 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 font-bold text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-1.5">
                  <Edit3 size={14} className="text-amber-600 dark:text-amber-400" />
                  <span>Ficha Técnica de Calzado (Edición en Tarjeta y Partida de Pedido):</span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  {selectedCardsForLabels.length > 1 && (
                    <select
                      value={editingCardSpecs.cardId}
                      onChange={(e) => {
                        const target = selectedCardsForLabels.find((c) => c.id === e.target.value)
                        if (target) {
                          setEditingCardSpecs({
                            cardId: target.id,
                            modelo: target.modelo || '',
                            materialCorte: target.materialCorte || '',
                            color: target.color || ''
                          })
                        }
                      }}
                      className="erp-select !h-6 !text-[11px] font-bold"
                    >
                      {selectedCardsForLabels.map((c) => (
                        <option key={c.id} value={c.id}>
                          TJ {c.folio} · {c.modelo} ({c.color})
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="font-black text-amber-800 dark:text-amber-300">
                    TJ:{' '}
                    {selectedCardsForLabels.find((c) => c.id === editingCardSpecs.cardId)?.folio ||
                      ''}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-0.5">
                    MODELO:
                  </label>
                  <input
                    type="text"
                    value={editingCardSpecs.modelo}
                    onChange={(e) => updateEditingCardSpecsField('modelo', e.target.value)}
                    onBlur={() => void handleSaveCardSpecs()}
                    className="erp-input w-full !h-8 font-bold text-xs"
                    placeholder="Ej. 2601"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-0.5">
                    CORTE (PIEL / MATERIAL):
                  </label>
                  <input
                    type="text"
                    value={editingCardSpecs.materialCorte}
                    onChange={(e) => updateEditingCardSpecsField('materialCorte', e.target.value)}
                    onBlur={() => void handleSaveCardSpecs()}
                    className="erp-input w-full !h-8 font-bold text-xs"
                    placeholder="Ej. Crazy / Vacuno"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-0.5">
                    COLOR:
                  </label>
                  <input
                    type="text"
                    value={editingCardSpecs.color}
                    onChange={(e) => updateEditingCardSpecsField('color', e.target.value)}
                    onBlur={() => void handleSaveCardSpecs()}
                    className="erp-input w-full !h-8 font-bold text-xs"
                    placeholder="Ej. Café / Azul"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    disabled={savingCardSpecs}
                    onClick={() => void handleSaveCardSpecs()}
                    className="erp-btn erp-btn-primary w-full !h-8 !px-2 font-bold !text-xs cursor-pointer shadow-xs"
                    title="Actualizar datos en la tarjeta de producción y sincronizar en la partida del pedido correspondiente"
                  >
                    <Save size={12} />
                    <span>{savingCardSpecs ? 'Guardando...' : 'Guardar y Sync'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Barra de Configuración de la Emisión de Etiquetas */}
          <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 text-xs">
            {/* Selección del Diseño de Etiqueta */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <Tag size={13} className="text-orange-600 dark:text-orange-400" />
                Diseño de Etiqueta:
              </span>
              <select
                value={selectedLabelTemplateId}
                onChange={(e) => {
                  const val = e.target.value
                  setSelectedLabelTemplateId(val)
                  try {
                    localStorage.setItem('production_selected_label_template', val)
                  } catch {}
                }}
                className="erp-select !h-8 !py-1 !text-xs font-semibold !w-auto min-w-[240px] max-w-[320px] bg-white dark:bg-slate-800"
              >
                <optgroup label="Diseño Integrado de Fábrica">
                  <option value="classic_shoe">
                    👟 Calzado Estándar (ShoeLabel 50 × 30 mm)
                  </option>
                </optgroup>
                {labelTemplates.length > 0 && (
                  <optgroup label="Plantillas del Sistema / Diseñadas">
                    {labelTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        🏷️ {t.name} ({t.widthMm} × {t.heightMm} mm)
                        {t.isDefault ? ' ★ Predeterminada' : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <span className="inline-flex items-center px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800">
                {activeTemplateWidthMm} × {activeTemplateHeightMm} mm
              </span>

              {/* Indicador permanente de Impresión en Rollo Térmico */}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                <Printer size={11} className="text-amber-600 dark:text-amber-400" />
                Rollo Térmico (1 por avance)
              </span>

              <Link
                to="/label-designer"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline ml-1"
                title="Abrir el diseñador de etiquetas para crear o personalizar plantillas"
              >
                <ExternalLink size={12} />
                Diseñador de Etiquetas
              </Link>
            </div>

            {/* Modo de Emisión, Copias y Parcialidades */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 dark:text-slate-300">Modo:</span>
                <div className="inline-flex rounded border border-slate-400 dark:border-slate-600 overflow-hidden bg-white dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setLabelPrintMode('per_pair')}
                    className={`px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                      labelPrintMode === 'per_pair'
                        ? 'bg-orange-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    1 por Par ({totalPairsForLabels} p)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLabelPrintMode('per_card')}
                    className={`px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                      labelPrintMode === 'per_card'
                        ? 'bg-orange-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    1 por Tarjeta ({selectedCardsForLabels.length} t)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLabelPrintMode('atado')}
                    className={`px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
                      labelPrintMode === 'atado'
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Atado ({atadoCount} e)
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 dark:text-slate-300">Copias:</span>
                <select
                  value={labelCopiesPerItem}
                  onChange={(e) => setLabelCopiesPerItem(Math.max(1, Number(e.target.value) || 1))}
                  className="erp-select !h-7 !py-0 !text-xs font-mono font-bold !w-24"
                >
                  <option value={1}>1 copia</option>
                  <option value={2}>2 copias (Caja + Zapato)</option>
                  <option value={3}>3 copias</option>
                </select>
              </div>

              {/* Filtro por Parcialidades / Rangos */}
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 dark:text-slate-300">Parcialidades:</span>
                <input
                  type="text"
                  value={labelPartialityFilter}
                  onChange={(e) => setLabelPartialityFilter(e.target.value)}
                  placeholder="Ej: 1,5,6,7 o 1-20"
                  className="erp-input !h-7 !py-0 !text-xs font-mono font-bold w-32 bg-white dark:bg-slate-800"
                  title="Imprimir solo números específicos o rangos de etiquetas (dejar vacío para todas)"
                />
                {labelPartialityFilter.trim() && (
                  <button
                    type="button"
                    onClick={() => setLabelPartialityFilter('')}
                    className="text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Barra de Configuración de Etiquetas de Atado (Pares divididos entre Pares por Caja/Lote) */}
          <div className="p-3 rounded-lg border border-purple-300 dark:border-purple-800 bg-purple-50/80 dark:bg-purple-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-1 min-w-[280px] items-center gap-2">
              <span className="font-bold text-purple-900 dark:text-purple-200 flex items-center gap-1.5 whitespace-nowrap">
                <Layers size={14} className="text-purple-600 dark:text-purple-400" />
                Texto Etiqueta Atado:
              </span>
              <input
                type="text"
                value={atadoCustomText}
                onChange={(e) => setAtadoCustomText(e.target.value)}
                placeholder="Escribe el contenido a imprimir en la etiqueta de atado..."
                className="erp-input !h-8 !text-xs font-semibold flex-1 bg-white dark:bg-slate-800 border-purple-300 dark:border-purple-700"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-mono text-purple-800 dark:text-purple-300 bg-purple-100/80 dark:bg-purple-900/50 px-2 py-1 rounded border border-purple-200 dark:border-purple-800">
                {totalPairsForLabels} pares ÷ {companyPairsPerBox} p/caja = <strong>{atadoCount} etiquetas</strong>
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (editingCardSpecs) {
                    await handleSaveCardSpecs()
                  }
                  handlePrintLabels('atado')
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md font-bold text-xs bg-purple-600 hover:bg-purple-700 text-white shadow-sm cursor-pointer transition-colors"
                title={`Imprime el contenido de la caja de texto para cada atado (${totalPairsForLabels} pares / ${companyPairsPerBox} pares por atado/caja configurados en Identidad)`}
              >
                <Printer size={14} />
                Etiquetas Atado ({atadoCount})
              </button>
            </div>
          </div>

          {/* Área de Previsualización en Rollo Térmico Continuo en Pantalla (Oculto en Impresión) */}
          <div className="print:hidden max-h-[62vh] overflow-y-auto p-4 border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-800/80 dark:bg-slate-950 flex flex-col items-center">
            {/* Banner de información de rollo continuo */}
            <div className="mb-3 px-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-300 text-[11px] font-mono flex items-center gap-2 shadow-sm">
              <Printer size={13} className="text-amber-400" />
              <span>
                Simulación de Rollo Térmico Continuo ({activeTemplateWidthMm} × {activeTemplateHeightMm} mm) · 1 columna vertical (avance continuo)
              </span>
            </div>

            {/* Tira vertical del rollo continuo en pantalla */}
            <div className="flex flex-col items-center bg-white dark:bg-slate-900 px-5 py-4 rounded-md shadow-2xl border-x-4 border-slate-400/60 dark:border-slate-700">
              {generatedShoeLabels.map((item, idx) => (
                <div key={`${item.cardFolio}-${item.index}`} className="flex flex-col items-center">
                  <div
                    className="bg-white p-0 flex items-center justify-center overflow-hidden"
                    style={{
                      width: `${activeTemplateWidthMm}mm`,
                      height: `${activeTemplateHeightMm}mm`,
                      minWidth: `${activeTemplateWidthMm}mm`,
                      minHeight: `${activeTemplateHeightMm}mm`,
                      maxWidth: `${activeTemplateWidthMm}mm`,
                      maxHeight: `${activeTemplateHeightMm}mm`
                    }}
                  >
                    {activeTemplate ? (
                      <LabelRenderer
                        widthMm={activeTemplate.widthMm}
                        heightMm={activeTemplate.heightMm}
                        elements={activeTemplateElements}
                        data={item.label}
                        zoom={1}
                      />
                    ) : (
                      <ShoeLabel data={item.label} />
                    )}
                  </div>

                  {idx < generatedShoeLabels.length - 1 && (
                    <div className="flex items-center justify-center w-full my-2 text-[9px] font-mono text-slate-400 select-none">
                      <div className="flex-1 border-b border-dashed border-slate-300 dark:border-slate-600" />
                      <span className="px-2">✂ Corte · #{idx + 1} de {generatedShoeLabels.length}</span>
                      <div className="flex-1 border-b border-dashed border-slate-300 dark:border-slate-600" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

        </div>
      </Modal>

      {/* Contenedor Exclusivo de Impresión Nativa de Rollo Térmico Zebra (Directo en document.body para evitar clipping y solapamiento) */}
      {cardLabelsModalOpen &&
        createPortal(
          <div id="thermal-labels-portal-root">
            <style>{`
              @media screen {
                #thermal-labels-portal-root {
                  display: none !important;
                }
              }
              @media print {
                @page {
                  size: ${activeTemplateWidthMm}mm ${activeTemplateHeightMm}mm !important;
                  margin: 0mm !important;
                }
                html, body {
                  margin: 0 !important;
                  padding: 0 !important;
                  width: ${activeTemplateWidthMm}mm !important;
                  height: auto !important;
                  background: #ffffff !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                  overflow: visible !important;
                }
                #root,
                body > div:not(#thermal-labels-portal-root) {
                  display: none !important;
                }
                #thermal-labels-portal-root {
                  display: block !important;
                  position: static !important;
                  width: ${activeTemplateWidthMm}mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                }
                .thermal-print-page {
                  display: block !important;
                  position: relative !important;
                  width: ${activeTemplateWidthMm}mm !important;
                  height: ${activeTemplateHeightMm}mm !important;
                  max-width: ${activeTemplateWidthMm}mm !important;
                  max-height: ${activeTemplateHeightMm}mm !important;
                  min-width: ${activeTemplateWidthMm}mm !important;
                  min-height: ${activeTemplateHeightMm}mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  border: none !important;
                  box-sizing: border-box !important;
                  overflow: hidden !important;
                  background: #ffffff !important;
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                  page-break-after: always !important;
                  break-after: page !important;
                }
                .thermal-print-page:last-child {
                  page-break-after: auto !important;
                  break-after: auto !important;
                }
              }
            `}</style>
            {generatedShoeLabels.map((item, idx) => (
              <div
                key={`thermal-print-page-${item.cardFolio}-${item.index}-${idx}`}
                className="thermal-print-page"
              >
                {activeTemplate ? (
                  <LabelRenderer
                    widthMm={activeTemplate.widthMm}
                    heightMm={activeTemplate.heightMm}
                    elements={activeTemplateElements}
                    data={item.label}
                    zoom={1}
                  />
                ) : (
                  <ShoeLabel data={item.label} />
                )}
              </div>
            ))}
          </div>,
          document.body
        )}



      {/* =====================================================================
          MODAL: SELECTOR DE SEMANA PARA FOLIO ENCONTRADO EN MÚLTIPLES SEMANAS
         ===================================================================== */}
      <Modal
        open={folioWeekPickerOpen}
        onClose={() => setFolioWeekPickerOpen(false)}
        title={`Tarjeta Folio "${cardFolioQuery.trim()}" encontrada en múltiples semanas`}
        size="md"
      >
        <div className="space-y-3 p-1 text-xs">
          <p className="text-slate-600 dark:text-slate-400">
            El folio <strong className="font-mono text-orange-600 font-bold">{cardFolioQuery.trim()}</strong> se encuentra registrado en <strong>{folioWeekOptions.length}</strong> semanas laborales diferentes. Selecciona qué semana deseas cargar:
          </p>

          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {folioWeekOptions.map((opt) => (
              <div
                key={opt.scheduleId}
                className="p-3 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 hover:border-orange-500 transition-colors flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Calendar size={14} className="text-orange-500" />
                    <span>{opt.weekCode} — {opt.label}</span>
                  </div>
                  <div className="font-mono text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Cliente: <strong>{opt.card.customerName || 'General'}</strong> · Modelo: <strong>{opt.card.modelo}</strong> ({opt.card.color}) · <strong>{opt.card.totalPairs}</strong> pares
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setFolioWeekPickerOpen(false)
                    if (activeTab === 'programming') {
                      await handleSelectSchedule(opt.scheduleId)
                    } else {
                      setCardScheduleFilter(opt.scheduleId)
                    }
                    setHighlightedCardId(opt.card.id)
                    setNotice(`Semana ${opt.weekCode} cargada para tarjeta ${opt.card.folio}.`)
                  }}
                  className="erp-btn erp-btn-primary !h-8 !px-3 font-bold shrink-0 cursor-pointer"
                >
                  Cargar Semana
                </button>
              </div>
            ))}
          </div>
        </div>
      </Modal>



      {/* =====================================================================
          MODAL: CONFIGURACIÓN DE ETAPAS / DEPARTAMENTOS DE PRODUCCIÓN
         ===================================================================== */}
      <Modal
        open={stagesConfigModalOpen}
        onClose={() => setStagesConfigModalOpen(false)}
        title="Configuración de Departamentos y Etapas de Producción"
        size="lg"
      >
        <div className="space-y-3.5 p-1 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
            <div>
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Flujo Operativo de la Fábrica
              </div>
              <div className="text-[11px] text-slate-500">
                Define el orden y los nombres de las etapas/procesos por los que avanza cada tarjeta.
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-600 dark:text-slate-400">Plantillas Rápidas:</span>
              <button
                type="button"
                onClick={() => setStagesFormList(DEFAULT_PRODUCTION_STAGES)}
                className="erp-btn !py-0.5 !px-2 !text-[11px] cursor-pointer"
                title="Restaurar las 7 etapas estándar de calzado"
              >
                Calzado Estándar (7)
              </button>
              <button
                type="button"
                onClick={() =>
                  setStagesFormList([
                    { id: 'corte', label: '1. Corte y Suajado', shortLabel: '1. Corte', pillClass: 'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950 dark:text-sky-200' },
                    { id: 'pespunte', label: '2. Pespunte y Costura', shortLabel: '2. Pespunte', pillClass: 'bg-indigo-100 text-indigo-900 border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200' },
                    { id: 'montado', label: '3. Montado de Calzado', shortLabel: '3. Montado', pillClass: 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950 dark:text-amber-200' },
                    { id: 'acabado', label: '4. Acabado y Empaque', shortLabel: '4. Acabado', pillClass: 'bg-purple-100 text-purple-900 border-purple-400 dark:bg-purple-950 dark:text-purple-200' },
                    { id: 'terminado', label: '✔ Terminado / Almacén', shortLabel: '✔ Terminado', pillClass: 'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950 dark:text-emerald-200' }
                  ])
                }
                className="erp-btn !py-0.5 !px-2 !text-[11px] cursor-pointer"
                title="5 etapas simplificadas"
              >
                Calzado Simple (5)
              </button>
              <button
                type="button"
                onClick={() =>
                  setStagesFormList([
                    { id: 'corte', label: '1. Trazo y Corte', shortLabel: '1. Corte', pillClass: 'bg-sky-100 text-sky-900 border-sky-400' },
                    { id: 'confeccion', label: '2. Confección y Costura', shortLabel: '2. Confección', pillClass: 'bg-indigo-100 text-indigo-900 border-indigo-400' },
                    { id: 'planchado', label: '3. Lavado y Planchado', shortLabel: '3. Planchado', pillClass: 'bg-cyan-100 text-cyan-900 border-cyan-400' },
                    { id: 'empaque', label: '4. Doblado y Empaque', shortLabel: '4. Empaque', pillClass: 'bg-purple-100 text-purple-900 border-purple-400' },
                    { id: 'terminado', label: '✔ Terminado / Listo', shortLabel: '✔ Terminado', pillClass: 'bg-emerald-100 text-emerald-900 border-emerald-400' }
                  ])
                }
                className="erp-btn !py-0.5 !px-2 !text-[11px] cursor-pointer"
                title="Etapas para taller textil o confección"
              >
                Taller Textil (5)
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {stagesFormList.map((st, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2"
              >
                <div className="font-mono font-bold text-slate-500 w-6 text-center">
                  #{idx + 1}
                </div>

                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                    Nombre Completo del Departamento:
                  </label>
                  <input
                    type="text"
                    value={st.label}
                    onChange={(e) => {
                      const val = e.target.value
                      setStagesFormList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                      )
                    }}
                    className="erp-input w-full !h-7 font-bold text-xs"
                    placeholder="Ej. 1. Corte y Suajado"
                  />
                </div>

                <div className="w-32">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                    Etiqueta Corta:
                  </label>
                  <input
                    type="text"
                    value={st.shortLabel}
                    onChange={(e) => {
                      const val = e.target.value
                      setStagesFormList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, shortLabel: val } : item))
                      )
                    }}
                    className="erp-input w-full !h-7 font-bold text-xs"
                    placeholder="Ej. 1. Corte"
                  />
                </div>

                <div className="w-28">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                    Clave / ID:
                  </label>
                  <input
                    type="text"
                    value={st.id}
                    onChange={(e) => {
                      const val = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_')
                      setStagesFormList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, id: val } : item))
                      )
                    }}
                    className="erp-input w-full !h-7 font-mono text-[11px]"
                    placeholder="corte"
                  />
                </div>

                <div className="flex items-center gap-1 self-end pb-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      if (idx > 0) {
                        const copy = [...stagesFormList]
                        const temp = copy[idx - 1]
                        copy[idx - 1] = copy[idx]
                        copy[idx] = temp
                        setStagesFormList(copy)
                      }
                    }}
                    className="erp-btn !p-1 !h-7 w-7 text-center disabled:opacity-30 cursor-pointer"
                    title="Mover arriba"
                  >
                    <ArrowUp size={12} />
                  </button>

                  <button
                    type="button"
                    disabled={idx >= stagesFormList.length - 1}
                    onClick={() => {
                      if (idx < stagesFormList.length - 1) {
                        const copy = [...stagesFormList]
                        const temp = copy[idx + 1]
                        copy[idx + 1] = copy[idx]
                        copy[idx] = temp
                        setStagesFormList(copy)
                      }
                    }}
                    className="erp-btn !p-1 !h-7 w-7 text-center disabled:opacity-30 cursor-pointer"
                    title="Mover abajo"
                  >
                    <ArrowDown size={12} />
                  </button>

                  <button
                    type="button"
                    disabled={stagesFormList.length <= 2}
                    onClick={() => {
                      setStagesFormList((prev) => prev.filter((_, i) => i !== idx))
                    }}
                    className="erp-btn !p-1 !h-7 w-7 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950 disabled:opacity-30 cursor-pointer"
                    title="Eliminar esta etapa"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-300 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                const nextNum = stagesFormList.length + 1
                const newId = `etapa_${nextNum}`
                setStagesFormList((prev) => [
                  ...prev,
                  {
                    id: newId,
                    label: `${nextNum}. Nuevo Proceso`,
                    shortLabel: `${nextNum}. Proceso`,
                    pillClass: 'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950 dark:text-sky-200'
                  }
                ])
              }}
              className="erp-btn erp-btn-secondary !h-8 !px-3 font-bold cursor-pointer"
            >
              <Plus size={13} />
              <span>Agregar Departamento / Etapa</span>
            </button>

            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setStagesConfigModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const cleaned = stagesFormList.filter((s) => s.label.trim() && s.id.trim())
                  if (cleaned.length < 2) {
                    setError('Debes configurar al menos 2 etapas de producción.')
                    return
                  }
                  try {
                    localStorage.setItem(`production_stages_${TENANT_ID}`, JSON.stringify(cleaned))
                  } catch {}
                  setConfiguredStages(cleaned)
                  setStagesConfigModalOpen(false)
                  setNotice('Esquema de etapas de producción actualizado correctamente.')
                }}
                className="!bg-orange-600 hover:!bg-orange-700 font-bold"
              >
                Guardar Configuración de Planta
              </Button>
            </div>
          </div>
        </div>
      </Modal>



      
          {/* =====================================================================
          MODAL: RECEPCIÓN DE PARTIDAS DE ORDEN DE COMPRA DE INSUMOS
         ===================================================================== */}
      <Modal
        open={receivePoModalOpen && Boolean(poToReceive)}
        onClose={() => setReceivePoModalOpen(false)}
        size="lg"
        title={
          <div className="flex items-center gap-2">
            <PackageCheck className="text-emerald-600" size={18} />
            <span>
              Recepción de Insumos · Orden de Compra{' '}
              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                {poToReceive?.poFolio}
              </strong>
            </span>
          </div>
        }
      >
        {poToReceive && (
          <div className="space-y-3.5 p-1 text-xs">
            {/* Resumen de la Orden */}
            <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap justify-between items-center gap-3">
              <div>
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  Proveedor: <strong>{poToReceive.supplierName}</strong>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Fecha Esperada:{' '}
                  <strong>{poToReceive.expectedDate ? fmtDate(poToReceive.expectedDate) : 'S/F'}</strong> · Estatus actual:{' '}
                  <strong className="uppercase">
                    {poToReceive.status === 'partially_received'
                      ? '⚡ Parcialmente Recibida'
                      : 'Pendiente / Ordenada'}
                  </strong>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-500 uppercase font-bold">Importe Total</div>
                <div className="text-base font-black font-mono text-slate-900 dark:text-slate-100">
                  {money(poToReceive.totalAmount)}
                </div>
              </div>
            </div>

            {/* Tabla de Partidas para Recepción Individual */}
            <div className="erp-groupbox !mb-0">
              <div className="erp-groupbox-header flex justify-between items-center">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                    <PackageCheck size={15} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Partidas del Pedido
                    </h3>
                    <p className="text-[11px] text-slate-400 font-normal">
                      {poToReceive.items?.length || 0} partidas · Recepción individual o parcial
                    </p>
                  </div>
                </div>
              </div>

              <div className="erp-grid-wrap max-h-72 overflow-y-auto">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="w-7 text-center data-cell-num">#</th>
                      <th>Código Insumo</th>
                      <th className="data-cell-primary">Descripción del Material</th>
                      <th>Unidad</th>
                      <th className="text-right data-cell-num">Pedida</th>
                      <th className="text-right data-cell-num">Ya Recibido</th>
                      <th className="text-right bg-amber-50 dark:bg-amber-950/30 data-cell-num">Pendiente</th>
                      <th className="w-32 text-center bg-emerald-50 dark:bg-emerald-950/40 data-cell-num">
                        Cantidad a Recibir Ahora
                      </th>
                      <th className="w-20 text-center data-cell-actions">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(poToReceive.items || []).map((it, idx) => {
                      const qtyOrd = Number(it.quantityOrdered) || 0
                      const qtyRec = Number(it.quantityReceived) || 0
                      const pending = Math.max(0, qtyOrd - qtyRec)
                      const isFullyDone = pending <= 0

                      return (
                        <tr
                          key={it.id}
                          className={isFullyDone ? 'opacity-50 bg-slate-100 dark:bg-slate-950/40' : ''}
                        >
                          <td className="erp-row-num data-cell-num">{idx + 1}</td>
                          <td className="font-mono font-bold">{it.materialCode}</td>
                          <td className="font-semibold text-slate-900 dark:text-slate-100 data-cell-primary">
                            {it.materialName}
                          </td>
                          <td className="font-mono text-center">{it.unit}</td>
                          <td className="text-right font-mono font-bold data-cell-num">{qtyOrd}</td>
                          <td className="text-right font-mono text-emerald-700 dark:text-emerald-400 font-bold data-cell-num">
                            {qtyRec}
                          </td>
                          <td className="text-right font-mono font-bold text-amber-700 dark:text-amber-400 bg-amber-50/60 dark:bg-amber-950/20 data-cell-num">
                            {pending}
                          </td>
                          <td className="text-center p-1 bg-emerald-50/60 dark:bg-emerald-950/20 data-cell-num">
                            {isFullyDone ? (
                              <span className="text-xs font-bold text-emerald-600 inline-flex items-center gap-1">
                                <CheckCircle2 size={13} /> Completo
                              </span>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                max={pending}
                                step="any"
                                value={receiveItemQtys[it.id] ?? pending}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0
                                  setReceiveItemQtys((prev) => ({ ...prev, [it.id]: val }))
                                }}
                                className="erp-input w-28 !h-7 !py-0 text-center font-mono font-black text-xs"
                              />
                            )}
                          </td>
                          <td className="text-center p-1 data-cell-actions">
                            {!isFullyDone && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiveItemQtys((prev) => ({ ...prev, [it.id]: pending }))
                                }}
                                className="erp-btn !py-0.5 !px-1.5 text-[10px]"
                                title="Llenar con el total pendiente"
                              >
                                Todo
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Botonera de Confirmación */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 italic">
                * Si ingresas cantidades menores al total pendiente, la orden quedará como <strong>Parcialmente Recibida</strong>.
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setReceivePoModalOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="secondary"
                  disabled={receivingPoBusy}
                  onClick={() => void handleConfirmReceivePoItems(true)}
                  className="!border-emerald-600 !text-emerald-700 dark:!text-emerald-300 font-bold"
                >
                  <CheckCircle2 size={13} />
                  <span>Recibir Todo el Pedido</span>
                </Button>
                <Button
                  variant="primary"
                  disabled={receivingPoBusy}
                  onClick={() => void handleConfirmReceivePoItems(false)}
                  className="!bg-emerald-600 hover:!bg-emerald-700 font-bold"
                >
                  <PackageCheck size={14} />
                  <span>{receivingPoBusy ? 'Ingresando...' : 'Confirmar Recepción de Partidas'}</span>
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <MaterialDispatchModal
        open={matDispatchModalOpen}
        onClose={() => setMatDispatchModalOpen(false)}
        materials={materials}
        schedules={schedules}
        currentUserName={user?.displayName || user?.username || 'Mario - Sistemas'}
        tenantId={TENANT_ID}
        onSuccess={(created) => {
          setNotice(
            `Vale de Salida ${created.dispatchFolio} registrado exitosamente. Se descontaron ${created.totalItems} partidas de material.`
          )
          setSelectedDispatchForPrint(created)
          void loadAll(selectedScheduleId)
        }}
      />

      <MaterialDispatchPrintModal
        open={Boolean(selectedDispatchForPrint)}
        onClose={() => setSelectedDispatchForPrint(null)}
        dispatch={selectedDispatchForPrint}
      />

      {/* =====================================================================
          DRAWER LATERAL COLAPSABLE (TEMA OSCURO NEUTRO LINEAR / STRIPE CON ACENTO NARANJA)
         ===================================================================== */}
      {/* Backdrop translúcido suave */}
      {menuSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs transition-opacity"
          onClick={() => setMenuSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Pestaña discreta en el borde derecho cuando el menú está colapsado */}
      {!menuSidebarOpen && (
        <button
          type="button"
          onClick={() => setMenuSidebarOpen(true)}
          className="fixed right-0 top-28 z-40 flex items-center justify-center w-6 h-10 bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-white rounded-l-md border-y border-l border-slate-700/80 shadow-md cursor-pointer transition-all hover:w-7 focus:outline-none select-none group"
          title="Mostrar vistas de Producción"
          aria-label="Mostrar vistas de Producción"
        >
          <ChevronLeft size={16} className="group-hover:-translate-x-0.5 transition-transform" />
        </button>
      )}

      {/* Contenedor del Drawer Deslizable */}
      <div
        className={`fixed right-0 top-0 bottom-0 z-50 flex items-start transition-transform duration-300 ease-in-out ${
          menuSidebarOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
        }`}
      >
        {/* Pestaña colapsable cuando está abierto */}
        {menuSidebarOpen && (
          <button
            type="button"
            onClick={() => setMenuSidebarOpen(false)}
            className="mt-28 -ml-7 flex items-center justify-center w-7 h-10 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white rounded-l-md border-y border-l border-slate-700 shadow-md cursor-pointer transition-all"
            title="Colapsar vistas"
            aria-label="Colapsar vistas"
          >
            <ChevronRight size={16} />
          </button>
        )}

        {/* Panel lateral oscuro neutro translúcido (Linear / Stripe style) */}
        <aside className="w-80 h-full bg-slate-900/95 backdrop-blur-md text-slate-200 border-l border-slate-800 shadow-2xl flex flex-col overflow-hidden pointer-events-auto">
          {/* Cabecera del Drawer */}
          <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950/40 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-slate-800 text-slate-300 border border-slate-700/50">
                <Factory size={16} />
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-100 leading-none">
                  Control de Producción
                </h3>
                <p className="text-[10px] text-slate-400 font-normal mt-0.5">
                  Vistas y Módulos Operativos
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMenuSidebarOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Cerrar panel"
            >
              <X size={15} />
            </button>
          </div>

          {/* Lista de Vistas con Acento Naranja EXCLUSIVO en la vista activa */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            {[
              {
                id: 'orders' as MainTab,
                title: '1. Pedidos',
                subtitle: 'Cartera y Captura rápida Excel',
                icon: ClipboardList,
                badge: orders.length
              },
              {
                id: 'programming' as MainTab,
                title: '2. Programación',
                subtitle: 'Semanal y Balanceo (OP)',
                icon: FolderKanban,
                badge: `${workOrders.length} OP`
              },
              {
                id: 'cards' as MainTab,
                title: '3. Tarjetas & Lotes',
                subtitle: 'Tarjetas Viajeras y Folios',
                icon: Printer,
                badge: cards.length
              },
              {
                id: 'progress' as MainTab,
                title: '4. Avance en Planta',
                subtitle: 'Control Diario por Departamentos',
                icon: Factory,
                badge: 'Diario'
              },
              {
                id: 'materials_warehouse' as MainTab,
                title: 'Almacén Insumos (MRP)',
                subtitle: 'Explosión MRP, Inventarios y Compras',
                icon: Boxes,
                badge: shortageAlertsCount > 0 ? `${shortageAlertsCount} Faltan` : 'OK',
                badgeClass:
                  shortageAlertsCount > 0
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              },
              {
                id: 'invoices' as MainTab,
                title: 'Facturas & CxP',
                subtitle: 'Facturas y Remisiones de Proveedores',
                icon: FileSpreadsheet,
                badge: '3,196'
              },
              {
                id: 'destajos' as MainTab,
                title: 'Destajos Semanales',
                subtitle: 'Nómina y Tarifas LFT',
                icon: Scissors,
                badge: '715 LFT'
              },
              {
                id: 'piochas' as MainTab,
                title: 'Calidad & Piochas',
                subtitle: 'Incidencias y Mermas',
                icon: ShieldAlert,
                badge: 'Mermas'
              },
              {
                id: 'analytics' as MainTab,
                title: 'Analítica KPIs',
                subtitle: 'Volúmenes, Eficiencia y Tendencias',
                icon: BarChart3,
                badge: 'KPIs'
              }
            ].map((opt) => {
              const isActive = activeTab === opt.id
              const IconComp = opt.icon
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(opt.id)
                    setMenuSidebarOpen(false)
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-orange-500/15 text-orange-400 border-l-2 border-orange-500 font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                  title={opt.subtitle}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`p-1.5 rounded-md shrink-0 ${
                        isActive
                          ? 'bg-orange-500/20 text-orange-400'
                          : 'bg-slate-800/80 text-slate-400'
                      }`}
                    >
                      <IconComp size={15} />
                    </div>
                    <div className="truncate">
                      <div className={`text-xs leading-snug truncate ${isActive ? 'font-semibold text-orange-200' : 'font-medium'}`}>
                        {opt.title}
                      </div>
                      <div className="text-[10px] truncate text-slate-400 mt-0.5">
                        {opt.subtitle}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono shrink-0 ${
                      opt.badgeClass
                        ? opt.badgeClass
                        : isActive
                        ? 'bg-orange-500/20 text-orange-300 font-semibold'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {opt.badge}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Pie del Drawer */}
          <div className="p-3 border-t border-slate-800 bg-slate-950/40 shrink-0 text-xs text-slate-400 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Semana Activa:</span>
              <span className="font-mono font-semibold text-slate-200">
                {selectedScheduleDetail?.schedule?.weekCode || 'Sin seleccionar'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Pares Programados:</span>
              <span className="font-mono text-slate-300">
                {selectedScheduleDetail?.schedule?.scheduledPairs || 0} / {selectedScheduleDetail?.schedule?.capacityPairs || 0}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Modales de Personalización de Columnas y Relaciones (+) */}
      {ordersColMgr.renderModal()}
      {progColMgr.renderModal()}
      {cardsColMgr.renderModal()}
      {mrpColMgr.renderModal()}
      {invColMgr.renderModal()}
      {purchasesColMgr.renderModal()}
      {suppliersColMgr.renderModal()}
      {dispatchesColMgr.renderModal()}
    </div>
  )
}
