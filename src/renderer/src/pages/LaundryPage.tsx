import { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react'
import {
  WashingMachine,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Phone,
  MapPin,
  DollarSign,
  PackageCheck,
  Tag,
  Shirt,
  Check,
  X,
  LayoutDashboard,
  BarChart3,
  Users,
  FileText,
  CreditCard,
  Eye,
  TrendingUp,
  Edit2,
  ShoppingBag,
  Timer,
  Play,
  StopCircle,
  ShoppingCart,
  Layers,
  Wind,
  Barcode,
  ScanLine,
  Receipt,
  QrCode,
  Utensils,
  ArrowUpRight,
  Trash2,
  Clock,
  ArrowLeftRight
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { TENANT_ID, money, fmtDate, errMessage, round2 } from '../lib/helpers'
import { LaundryTouchKeyboard } from '../components/laundry/LaundryTouchKeyboard'
import { CodiPaymentModal } from '../components/pos/CodiPaymentModal'
import type { CodiChargeDto } from '@shared/types/contracts/codi.contract'
import {
  Card,
  CardBody,
  Button,
  Modal,
  Input,
  Select,
  Textarea,
  Field,
  EmptyState,
  Badge,
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import type {
  LaundryMachine,
  LaundryRental,
  LaundryOrder,
  LaundryService,
  LaundryStats,
  LaundryDashboard,
  LaundryCustomerItem,
  LaundryReportResult,
  LaundrySupply,
  LaundryTicketCheckoutInfo,
  LaundryCancellation
} from '@shared/types/pos-api'

type TabType =
  | 'dashboard'
  | 'in_store'
  | 'checkout'
  | 'supplies'
  | 'machines'
  | 'orders'
  | 'services'
  | 'customers'
  | 'reports'

// Tabla estándar Code-128 Set B (ISO/IEC 15417) para impresión de códigos de barras reales escaneables
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
]

function TicketBarcodeSvg({
  value,
  paymentStatus,
  height = 48
}: {
  value: string
  paymentStatus?: 'pending' | 'partial' | 'paid'
  height?: number
}) {
  const clean = (value || 'CIC-0000').trim().toUpperCase()
  const codes: number[] = [104] // Start Code B
  let checksum = 104

  for (let i = 0; i < clean.length; i++) {
    const ascii = clean.charCodeAt(i)
    const val = ascii >= 32 && ascii <= 126 ? ascii - 32 : 0
    codes.push(val)
    checksum += val * (i + 1)
  }
  codes.push(checksum % 103)
  codes.push(106) // Stop pattern

  const bars: { x: number; w: number }[] = []
  let currentX = 10 // Quiet zone left
  for (const codeIdx of codes) {
    const pattern = CODE128_PATTERNS[codeIdx] || CODE128_PATTERNS[0]
    for (let j = 0; j < pattern.length; j++) {
      const width = parseInt(pattern[j], 10)
      if (j % 2 === 0) {
        bars.push({ x: currentX, w: width })
      }
      currentX += width
    }
  }
  const totalWidth = currentX + 10 // Quiet zone right

  return (
    <div className="my-2 pt-2 border-t border-dashed border-black text-center">
      {paymentStatus && (
        <div
          style={{
            border: '2px solid #000',
            padding: '4px 6px',
            marginBottom: '6px',
            fontWeight: 'bold',
            fontSize: '12px',
            backgroundColor: paymentStatus === 'paid' ? '#dcfce7' : '#fffbeb'
          }}
        >
          {paymentStatus === 'paid'
            ? '✓ TICKET PAGADO / LIQUIDADO ($0.00 PENDIENTE)'
            : '⚠ PENDIENTE DE PAGO — PASAR AL ÁREA DE COBRO'}
        </div>
      )}
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        style={{ width: '100%', maxWidth: '260px', height: `${height}px`, display: 'block', margin: '0 auto', background: '#fff' }}
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={2} width={b.w} height={height - 4} fill="#000000" />
        ))}
      </svg>
      <div style={{ fontFamily: "'Courier New', monospace", fontWeight: 'bold', fontSize: '12px', letterSpacing: '2px', marginTop: '2px' }}>
        *{clean}*
      </div>
      <div style={{ fontSize: '9px', color: '#111', fontWeight: paymentStatus === 'paid' ? 'bold' : 'normal', marginTop: '2px' }}>
        {paymentStatus === 'paid'
          ? '✓ COMPROBANTE DE PAGO LIQUIDADO EN CAJA'
          : 'Escanee este código de barras en el Área de Cobro'}
      </div>
    </div>
  )
}

export function LaundryPage() {
  const { session, can } = useAuth()
  const tenantId = session?.tenantId || TENANT_ID
  const canManageLaundry = can('laundry.manage')
  const canAdminLaundry =
    can('inventory.adjust') ||
    session?.role === 'superadmin' ||
    session?.role === 'admin' ||
    session?.role === 'supervisor'
  const canManageCash = can('cash.manage') && canManageLaundry
  const canViewReports = canAdminLaundry || session?.role === 'viewer'

  const [activeTab, setActiveTab] = useState<TabType>('in_store')
  const [loading, setLoading] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // Data state
  const [, setStats] = useState<LaundryStats | null>(null)
  const [machines, setMachines] = useState<LaundryMachine[]>([])
  const [rentals, setRentals] = useState<LaundryRental[]>([])
  const [orders, setOrders] = useState<LaundryOrder[]>([])
  const [services, setServices] = useState<LaundryService[]>([])
  const [supplies, setSupplies] = useState<LaundrySupply[]>([])
  const [dashboardData, setDashboardData] = useState<LaundryDashboard | null>(null)
  const [customersList, setCustomersList] = useState<LaundryCustomerItem[]>([])
  const [customerFilter] = useState<'all' | 'rentals' | 'orders' | 'debt'>('all')

  // Estado de Insumos
  const [suppliesFilterCategory] = useState<string>('all')
  const [showSupplyModal, setShowSupplyModal] = useState(false)
  const [editingSupply, setEditingSupply] = useState<Partial<LaundrySupply> | null>(null)
  const [savingSupply, setSavingSupply] = useState(false)

  // Carrito de Venta Rápida de Insumos
  const [supplyCart, setSupplyCart] = useState<{ supply: LaundrySupply; quantity: number }[]>([])
  const [supplyCartPaymentMethod, setSupplyCartPaymentMethod] = useState<'cash' | 'card' | 'transfer'>('cash')
  const [supplyCartPaymentStatus, setSupplyCartPaymentStatus] = useState<'pending' | 'paid'>('pending')
  const [supplyCartCustomerName, setSupplyCartCustomerName] = useState('Venta de Mostrador')
  const [savingSupplySale, setSavingSupplySale] = useState(false)

  // Estado de Ciclos en Sala (In-Store)
  const [showStartCycleModal, setShowStartCycleModal] = useState(false)
  const [selectedMachineForCycle, setSelectedMachineForCycle] = useState<LaundryMachine | null>(null)
  const [selectedMachinesForCycle, setSelectedMachinesForCycle] = useState<
    Record<string, { durationMinutes: number; rentalAmount: number }>
  >({})
  const [inStoreMachineTypeFilter, setInStoreMachineTypeFilter] = useState<'all' | 'lavadora' | 'secadora'>('all')
  const [cycleForm, setCycleForm] = useState<{
    durationMinutes: number
    rentalAmount: number
    customerName: string
    customerPhone: string
    paymentMethod: 'cash' | 'card' | 'transfer'
    paymentStatus: 'pending' | 'paid'
    selectedSupplies: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }>({
    durationMinutes: 45,
    rentalAmount: 45,
    customerName: 'Cliente en Local',
    customerPhone: '',
    paymentMethod: 'cash',
    paymentStatus: 'pending',
    selectedSupplies: []
  })
  const [startingCycle, setStartingCycle] = useState(false)

  // Modal de Insumos relacionado al Ciclo (Al iniciar o mientras está en uso)
  const [showCycleSuppliesModal, setShowCycleSuppliesModal] = useState(false)
  const [cycleSuppliesMode, setCycleSuppliesMode] = useState<'start_cycle' | 'active_cycle'>('start_cycle')
  const [cycleSuppliesTargetMachine, setCycleSuppliesTargetMachine] = useState<LaundryMachine | null>(null)
  const [activeCycleSuppliesCart, setActiveCycleSuppliesCart] = useState<{ supply: LaundrySupply; quantity: number }[]>([])
  const [activeCyclePaymentMethod, setActiveCyclePaymentMethod] = useState<'cash' | 'card' | 'transfer'>('cash')
  const [activeCyclePaymentStatus, setActiveCyclePaymentStatus] = useState<'pending' | 'paid'>('pending')
  const [savingActiveCycleSupplies, setSavingActiveCycleSupplies] = useState(false)
  const [cycleSupplySearch, setCycleSupplySearch] = useState('')
  const [cycleSupplyCategory, setCycleSupplyCategory] = useState<string>('all')

  // Estado del Área de Cobro por Código de Barras (Checkout)
  const barcodeInputRef = useRef<HTMLInputElement | null>(null)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [scannedTicket, setScannedTicket] = useState<LaundryTicketCheckoutInfo | null>(null)
  const [payableTickets, setPayableTickets] = useState<LaundryTicketCheckoutInfo[]>([])
  const [payableStatusFilter, setPayableStatusFilter] = useState<'pending_only' | 'all'>('pending_only')
  const [checkoutPaymentMethod, setCheckoutPaymentMethod] = useState<'cash' | 'card' | 'transfer'>('cash')
  const [checkoutCashReceived, setCheckoutCashReceived] = useState<string>('')
  const [checkoutExtraSupplies, setCheckoutExtraSupplies] = useState<{ supply: LaundrySupply; quantity: number }[]>([])
  const [processingTicketPay, setProcessingTicketPay] = useState(false)

  // CobroDirecto · Lavandería: cobro CoDi de una orden de servicio (LAV-...).
  const [codiOrder, setCodiOrder] = useState<LaundryOrder | null>(null)
  const [codiCharge, setCodiCharge] = useState<CodiChargeDto | null>(null)
  const [codiOpen, setCodiOpen] = useState(false)
  const [codiError, setCodiError] = useState('')
  const [registeringCodiOrder, setRegisteringCodiOrder] = useState(false)

  // Customer modals state
  const [showCustomerModal, setShowCustomerModal] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Partial<LaundryCustomerItem> | null>(null)
  const [savingCustomer, setSavingCustomer] = useState(false)
  const [showCustomerHistoryModal, setShowCustomerHistoryModal] = useState(false)
  const [selectedCustomerForHistory, setSelectedCustomerForHistory] = useState<LaundryCustomerItem | null>(null)
  const [customerHistoryData, setCustomerHistoryData] = useState<{ rentals: LaundryRental[]; orders: LaundryOrder[] } | null>(null)
  const [loadingCustomerHistory, setLoadingCustomerHistory] = useState(false)

  // Reports state
  const [reportType, setReportType] = useState<'consolidated' | 'machines' | 'services' | 'debts'>('consolidated')
  const [reportStartDate, setReportStartDate] = useState(() => {
    return new Date().toISOString().slice(0, 10)
  })
  const [reportEndDate, setReportEndDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [reportData, setReportData] = useState<LaundryReportResult | null>(null)
  const [loadingReport, setLoadingReport] = useState(false)
  const [showPrintReportModal, setShowPrintReportModal] = useState(false)

  const RENTAL_GROUP_OPTIONS: TableGroupOption<LaundryRental>[] = [
    { value: 'machine', label: 'Máquina', key: (r) => r.machine_code ? `${r.machine_code} - ${r.machine_brand || ''}`.trim() : 'Sin máquina' },
    { value: 'payment', label: 'Estatus cobro', key: (r) => r.payment_status === 'paid' && r.paid_amount >= r.total_amount ? 'Pagado' : 'Por cobrar' },
    { value: 'status', label: 'Estatus ciclo', key: (r) => r.rental_status === 'cancelled' ? 'Anulado' : r.rental_status === 'active' ? 'En curso' : 'Completado' }
  ]
  const REPORT_GROUP_OPTIONS: TableGroupOption<any>[] = [
    { value: 'report', label: 'Tipo reporte', key: () => reportType === 'consolidated' ? 'Consolidado' : reportType === 'machines' ? 'Lavadoras' : reportType === 'services' ? 'Servicios' : 'Cartera vencida' },
    { value: 'customer', label: 'Cliente', key: (r) => r.customer || r.customerName || 'Sin cliente' },
    { value: 'machine', label: 'Máquina', key: (r) => r.machineCode || r.code || r.machine_code || 'Sin máquina' },
    { value: 'service', label: 'Servicio', key: (r) => r.name || r.concept || r.serviceName || 'Sin servicio' }
  ]
  const inStoreRentals = useMemo(() => rentals.filter((r) => r.service_mode === 'in_store').slice(0, 15), [rentals])
  const {
    groupBy: rentalGroupBy,
    changeGroupBy: changeRentalGroupBy,
    groupedRows: rentalGroupedRows,
    toggleGroup: toggleRentalGroup
  } = useTableGrouping(inStoreRentals, RENTAL_GROUP_OPTIONS, (r) => Number(r.total_amount) || 0)
  const reportRows = reportData?.rows || []
  const {
    groupBy: reportGroupBy,
    changeGroupBy: changeReportGroupBy,
    groupedRows: reportGroupedRows,
    toggleGroup: toggleReportGroup
  } = useTableGrouping(reportRows, REPORT_GROUP_OPTIONS, (r) => Number(r.amount ?? r.rentalRevenue ?? r.totalRevenue ?? r.balance ?? 0) || 0)

  // Auditoría y Anulaciones de Tickets / Partidas (Admin)
  const [cancellations, setCancellations] = useState<LaundryCancellation[]>([])
  const [showCancelTicketModal, setShowCancelTicketModal] = useState(false)
  const [targetTicketToCancel, setTargetTicketToCancel] = useState<LaundryTicketCheckoutInfo | null>(null)
  const [cancelTicketReason, setCancelTicketReason] = useState('')
  const [cancellingTicket, setCancellingTicket] = useState(false)

  const [showCancelItemModal, setShowCancelItemModal] = useState(false)
  const [targetItemToCancel, setTargetItemToCancel] = useState<{
    ticketBarcode: string
    itemType: 'order_item' | 'supply_item' | 'machine_item'
    itemId: string
    description: string
    amount: number
  } | null>(null)
  const [cancelItemReason, setCancelItemReason] = useState('')
  const [cancellingItem, setCancellingItem] = useState(false)

  // Cambio de Método de Pago en Tickets (Admin)
  const [showChangePaymentMethodModal, setShowChangePaymentMethodModal] = useState(false)
  const [targetTicketToChangePayment, setTargetTicketToChangePayment] = useState<LaundryTicketCheckoutInfo | null>(null)
  const [newPaymentMethodChoice, setNewPaymentMethodChoice] = useState<'cash' | 'card' | 'transfer' | 'other'>('cash')
  const [changePaymentMethodReason, setChangePaymentMethodReason] = useState('')
  const [changingPaymentMethod, setChangingPaymentMethod] = useState(false)

  // Modal states
  const [showMachineModal, setShowMachineModal] = useState(false)
  const [editingMachine, setEditingMachine] = useState<LaundryMachine | null>(null)

  const [showNewOrderModal, setShowNewOrderModal] = useState(false)
  const [showServiceModal, setShowServiceModal] = useState(false)
  const [editingService, setEditingService] = useState<LaundryService | null>(null)

  const [printDoc, setPrintDoc] = useState<{
    type: 'rental' | 'order' | 'cycle' | 'supply_sale' | 'shift_close' | 'ironing_detail'
    title: string
    data: any
  } | null>(null)

  // ==========================================================================
  // CONTROL DE TURNO Y CORTE / ARQUEO DE CAJA DE LAVANDERÍA
  // ==========================================================================
  type LaundryActiveShift = {
    id: string
    folio: string
    cashierName: string
    shiftName: 'Matutino' | 'Vespertino' | 'Nocturno' | 'Turno Completo'
    openingFloat: number
    openedAt: string
    notes?: string
  }

  const shiftStorageKey = `laundry_active_shift_${tenantId}`
  const [activeShift, setActiveShift] = useState<LaundryActiveShift | null>(() => {
    try {
      const raw = localStorage.getItem(`laundry_active_shift_${tenantId}`)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false)
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false)
  const [openShiftForm, setOpenShiftForm] = useState<{
    cashierName: string
    shiftName: 'Matutino' | 'Vespertino' | 'Nocturno' | 'Turno Completo'
    openingFloat: number
    notes: string
  }>({
    cashierName: session?.displayName || session?.username || 'Encargado de Lavandería',
    shiftName: 'Matutino',
    openingFloat: 500,
    notes: ''
  })
  type CashMovementRecord = {
    id: string
    type: 'withdrawal' | 'lunch'
    amount: number
    concept: string
    createdAt: string
    cashierName?: string
  }

  const movementsStorageKey = `laundry_cash_movements_${tenantId}`
  const [cashMovements, setCashMovements] = useState<CashMovementRecord[]>(() => {
    try {
      const raw = localStorage.getItem(`laundry_cash_movements_${tenantId}`)
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  })

  // Modales rápidos de Disposición de Efectivo y Pago de Almuerzo
  const [showWithdrawalModal, setShowWithdrawalModal] = useState(false)
  const [withdrawalForm, setWithdrawalForm] = useState({
    amount: '',
    concept: '',
    authorizedBy: '',
    notes: ''
  })

  const [showLunchModal, setShowLunchModal] = useState(false)
  const [lunchForm, setLunchForm] = useState({
    amount: '',
    notes: '',
    recipient: ''
  })

  const [closeShiftForm, setCloseShiftForm] = useState<{
    countedCash: string
    cashWithdrawals: string
    withdrawalsConcept: string
    lunchPayment: string
    lunchNotes: string
    receiverName: string
    notes: string
  }>({
    countedCash: '',
    cashWithdrawals: '0',
    withdrawalsConcept: '',
    lunchPayment: '0',
    lunchNotes: '',
    receiverName: '',
    notes: ''
  })

  // Cálculo en vivo para Arqueo / Corte de Caja incluyendo Órdenes Abiertas / No Entregadas y Tickets en Curso
  const shiftCloseoutSummary = useMemo(() => {
    const shiftStartMs = activeShift?.openedAt
      ? new Date(activeShift.openedAt).getTime()
      : new Date(new Date().setHours(0, 0, 0, 0)).getTime()

    // 1. Filtrar operaciones cobradas desde el inicio del turno (o del día actual si no se abrió turno formal)
    let cashCollected = 0
    let cardCollected = 0
    let transferCollected = 0
    let cyclesCollected = 0
    let ordersCollected = 0
    let suppliesCollected = 0

    // Usamos payableTickets (que consolida ciclos individuales/grupales, órdenes y ventas de insumos)
    // y complementamos con rentals y orders para precisión total
    const processedBarcodes = new Set<string>()
    for (const t of payableTickets) {
      processedBarcodes.add(t.barcode)
      const createdMs = new Date(t.createdAt || Date.now()).getTime()
      const paidAmt = Number(t.paidAmount || 0)
      if (paidAmt > 0 && createdMs >= shiftStartMs - 60000) {
        const method = (t.paymentMethod || 'cash').toLowerCase()
        if (method === 'card') cardCollected += paidAmt
        else if (method === 'transfer') transferCollected += paidAmt
        else cashCollected += paidAmt

        if (t.ticketType === 'order') {
          ordersCollected += paidAmt
        } else if (t.ticketType === 'supply_sale') {
          suppliesCollected += paidAmt
        } else {
          // Separar parte de máquinas vs insumos dentro del ticket de ciclo
          const suppPart = Math.min(paidAmt, Number(t.suppliesSubtotal || 0))
          const cycPart = Math.max(0, paidAmt - suppPart)
          cyclesCollected += cycPart
          suppliesCollected += suppPart
        }
      }
    }

    // Órdenes cobradas que no estén en payableTickets (ej. ya entregadas hoy)
    for (const o of orders) {
      if (processedBarcodes.has(o.order_number)) continue
      const updatedMs = new Date(o.delivered_at || o.created_at || Date.now()).getTime()
      const paidAmt = Number(o.paid_amount || 0)
      if (paidAmt > 0 && updatedMs >= shiftStartMs - 60000) {
        const method = (o.payment_method || 'cash').toLowerCase()
        if (method === 'card') cardCollected += paidAmt
        else if (method === 'transfer') transferCollected += paidAmt
        else cashCollected += paidAmt
        ordersCollected += paidAmt
      }
    }

    // Cálculo de prendas planchadas y comisión/deducción del planchador:
    // Se calcula sobre las órdenes procesadas en el turno actual (status 'ironed', 'ready' o 'delivered' que tengan partidas de planchado)
    // Regla: 15 pesos por cada 65 pesos de servicio de planchado (15 / 65 = ~23.0769%)
    let ironedRevenueTotal = 0
    let ironedPiecesCount = 0
    const ironedDetails: Array<{
      orderNumber: string
      customerName: string
      itemDesc: string
      qty: number
      subtotal: number
      ironerAmount: number
    }> = []

    for (const o of orders) {
      if (o.status === 'cancelled') continue
      // Validar que la orden pertenezca o haya sido procesada en el turno activo
      const orderMs = new Date(o.updated_at || o.delivered_at || o.created_at || Date.now()).getTime()
      if (orderMs >= shiftStartMs - 60000) {
        if (o.status === 'ironed' || o.status === 'ready' || o.status === 'delivered') {
          const items = o.items || []
          for (const it of items as any[]) {
            const desc = (it.description || '').toLowerCase()
            if (desc.includes('planch') || it.serviceType === 'planchado') {
              const sub = Number(it.subtotal || 0)
              const qty = Number(it.quantity || 1)
              const share = round2((sub * 15) / 65)
              ironedRevenueTotal += sub
              ironedPiecesCount += qty
              ironedDetails.push({
                orderNumber: o.order_number,
                customerName: o.customer_name || 'Cliente Mostrador',
                itemDesc: it.description || 'Servicio de Planchado',
                qty,
                subtotal: sub,
                ironerAmount: share
              })
            }
          }
        }
      }
    }
    const ironerDeduction = round2((ironedRevenueTotal * 15) / 65)

    const totalCollected = cashCollected + cardCollected + transferCollected
    const openingFloat = Number(activeShift?.openingFloat || 0)
    const withdrawals = Math.max(0, Number(closeShiftForm.cashWithdrawals || 0))
    const lunchPayment = Math.max(0, Number(closeShiftForm.lunchPayment || 0))
    // El efectivo esperado toma en cuenta la deducción de retiros, almuerzos y el pago al planchador
    const expectedCash = Math.max(0, openingFloat + cashCollected - withdrawals - lunchPayment - ironerDeduction)
    const countedCashNum =
      closeShiftForm.countedCash.trim() === '' ? expectedCash : Number(closeShiftForm.countedCash || 0)
    const cashDifference = countedCashNum - expectedCash

    // 2. ÓRDENES DE LAVANDERÍA ABIERTAS / AÚN NO ENTREGADAS (Pasan al siguiente turno)
    const openUndeliveredOrders = orders
      .filter((o) => o.status !== 'delivered' && o.status !== 'cancelled')
      .map((o) => {
        const total = Number(o.total_amount || 0)
        const paid = Number(o.paid_amount || 0)
        const balance = Math.max(0, total - paid)
        const statusLabel =
          o.status === 'received'
            ? 'Recibida (Por lavar)'
            : o.status === 'washing'
            ? 'En Lavado / Proceso'
            : o.status === 'ironed'
            ? 'Planchado Realizado'
            : 'Lista para Entregar'
        return {
          id: o.id,
          orderNumber: o.order_number,
          customerName: o.customer_name,
          customerPhone: o.customer_phone || '',
          status: o.status,
          statusLabel,
          promisedAt: o.promised_at,
          totalAmount: total,
          paidAmount: paid,
          balanceDue: balance,
          paymentStatus: balance <= 0.01 ? 'paid' : paid > 0 ? 'partial' : 'pending'
        }
      })

    const openOrdersTotalBilled = openUndeliveredOrders.reduce((acc, o) => acc + o.totalAmount, 0)
    const openOrdersAdvancePaid = openUndeliveredOrders.reduce((acc, o) => acc + o.paidAmount, 0)
    const openOrdersPendingBalance = openUndeliveredOrders.reduce((acc, o) => acc + o.balanceDue, 0)

    // 3. TICKETS DE CICLOS EN SALA / INSUMOS ABIERTOS O PENDIENTES DE COBRO
    const openCycleAndSupplyTickets = payableTickets.filter(
      (t) =>
        t.ticketType !== 'order' &&
        (t.paymentStatus !== 'paid' || t.operationalStatus === 'active')
    )
    const openTicketsPendingBalance = openCycleAndSupplyTickets.reduce(
      (acc, t) => acc + Number(t.balanceDue || 0),
      0
    )

    return {
      cutFolio: activeShift?.folio || 'TURNO ACTUAL',
      shiftStartIso: activeShift?.openedAt || new Date(shiftStartMs).toISOString(),
      openingFloat,
      cashCollected,
      cardCollected,
      transferCollected,
      totalCollected,
      cyclesCollected,
      ordersCollected,
      suppliesCollected,
      withdrawals,
      lunchPayment,
      expectedCash,
      countedCashNum,
      cashDifference,
      ironedRevenueTotal,
      ironedPiecesCount,
      ironerDeduction,
      ironedDetails,
      cashMovements,
      cancellations,
      cancellationsTotal: cancellations.reduce((acc, c) => acc + Number(c.amount || 0), 0),
      openUndeliveredOrders,
      openOrdersTotalBilled,
      openOrdersAdvancePaid,
      openOrdersPendingBalance,
      openCycleAndSupplyTickets,
      openTicketsPendingBalance,
      totalPendingToCollectNextShift: openOrdersPendingBalance + openTicketsPendingBalance
    }
  }, [
    activeShift,
    payableTickets,
    orders,
    closeShiftForm.cashWithdrawals,
    closeShiftForm.lunchPayment,
    closeShiftForm.countedCash,
    cashMovements,
    cancellations
  ])

  function handleOpenShift(e: React.FormEvent) {
    e.preventDefault()
    const now = new Date()
    const folio = `TUR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate()
    ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
    const newShift: LaundryActiveShift = {
      id: `${Date.now()}`,
      folio,
      cashierName: openShiftForm.cashierName.trim() || 'Encargado de Lavandería',
      shiftName: openShiftForm.shiftName,
      openingFloat: Math.max(0, Number(openShiftForm.openingFloat || 0)),
      openedAt: now.toISOString(),
      notes: openShiftForm.notes.trim()
    }
    localStorage.setItem(shiftStorageKey, JSON.stringify(newShift))
    setActiveShift(newShift)
    setShowOpenShiftModal(false)
    showFeedback(
      'success',
      `Turno ${newShift.shiftName} (${newShift.folio}) iniciado con fondo de caja de ${money(newShift.openingFloat)}`
    )
  }

  function handleSaveWithdrawal(e: React.FormEvent) {
    e.preventDefault()
    const amt = Math.max(0, Number(withdrawalForm.amount || 0))
    if (amt <= 0) {
      showFeedback('error', 'Ingresa un monto válido para la disposición de efectivo.')
      return
    }
    if (!withdrawalForm.concept.trim()) {
      showFeedback('error', 'Ingresa el concepto o motivo del retiro de efectivo.')
      return
    }
    const newMovement: CashMovementRecord = {
      id: `RET-${Date.now()}`,
      type: 'withdrawal',
      amount: amt,
      concept: withdrawalForm.concept.trim(),
      createdAt: new Date().toISOString(),
      cashierName: withdrawalForm.authorizedBy.trim() || activeShift?.cashierName || 'Cajero'
    }
    const updated = [newMovement, ...cashMovements]
    setCashMovements(updated)
    localStorage.setItem(movementsStorageKey, JSON.stringify(updated))
    setWithdrawalForm({ amount: '', concept: '', authorizedBy: '', notes: '' })
    setShowWithdrawalModal(false)
    showFeedback('success', `Disposición de efectivo por ${money(amt)} registrada (${newMovement.concept}).`)
  }

  function handleSaveLunch(e: React.FormEvent) {
    e.preventDefault()
    const amt = Math.max(0, Number(lunchForm.amount || 0))
    if (amt <= 0) {
      showFeedback('error', 'Ingresa un monto válido para el pago de almuerzo.')
      return
    }
    const note = lunchForm.notes.trim() || 'Pago de almuerzo de personal'
    const newMovement: CashMovementRecord = {
      id: `ALM-${Date.now()}`,
      type: 'lunch',
      amount: amt,
      concept: note,
      createdAt: new Date().toISOString(),
      cashierName: lunchForm.recipient.trim() || activeShift?.cashierName || 'Cajero'
    }
    const updated = [newMovement, ...cashMovements]
    setCashMovements(updated)
    localStorage.setItem(movementsStorageKey, JSON.stringify(updated))
    setLunchForm({ amount: '', notes: '', recipient: '' })
    setShowLunchModal(false)
    showFeedback('success', `Pago de almuerzo por ${money(amt)} registrado (${note}).`)
  }

  function openCloseShiftDialog() {
    const regLunch = cashMovements
      .filter((m) => m.type === 'lunch')
      .reduce((sum, m) => sum + m.amount, 0)
    const regWithdrawals = cashMovements
      .filter((m) => m.type === 'withdrawal')
      .reduce((sum, m) => sum + m.amount, 0)
    const withdrawalConcepts = cashMovements
      .filter((m) => m.type === 'withdrawal')
      .map((m) => m.concept)
      .join(' | ')
    const lunchNotes = cashMovements
      .filter((m) => m.type === 'lunch')
      .map((m) => m.concept)
      .join(' | ')

    setCloseShiftForm((prev) => ({
      ...prev,
      cashWithdrawals: regWithdrawals > 0 ? String(regWithdrawals.toFixed(2)) : prev.cashWithdrawals || '0',
      withdrawalsConcept: withdrawalConcepts || prev.withdrawalsConcept || '',
      lunchPayment: regLunch > 0 ? String(regLunch.toFixed(2)) : prev.lunchPayment || '0',
      lunchNotes: lunchNotes || prev.lunchNotes || '',
      countedCash: String(shiftCloseoutSummary.expectedCash.toFixed(2))
    }))
    setShowCloseShiftModal(true)
  }

  function handlePrintOrFinalizeShiftClose(finalizeClose: boolean) {
    const now = new Date()
    const cutFolio = `COR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate()
    ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`

    const closeDocData = {
      cutFolio,
      isFinalClose: finalizeClose,
      shiftFolio: activeShift?.folio || 'CORTE-DEL-DIA',
      shiftName: activeShift?.shiftName || 'Turno General',
      cashierName: activeShift?.cashierName || openShiftForm.cashierName || 'Encargado en Turno',
      receiverName: closeShiftForm.receiverName.trim() || 'Siguiente Turno / Administración',
      openedAt: shiftCloseoutSummary.shiftStartIso,
      closedAt: now.toISOString(),
      openingFloat: shiftCloseoutSummary.openingFloat,
      cashCollected: shiftCloseoutSummary.cashCollected,
      cardCollected: shiftCloseoutSummary.cardCollected,
      transferCollected: shiftCloseoutSummary.transferCollected,
      totalCollected: shiftCloseoutSummary.totalCollected,
      cyclesCollected: shiftCloseoutSummary.cyclesCollected,
      ordersCollected: shiftCloseoutSummary.ordersCollected,
      suppliesCollected: shiftCloseoutSummary.suppliesCollected,
      withdrawals: shiftCloseoutSummary.withdrawals,
      withdrawalsConcept: closeShiftForm.withdrawalsConcept.trim(),
      lunchPayment: shiftCloseoutSummary.lunchPayment,
      lunchNotes: closeShiftForm.lunchNotes.trim(),
      ironedRevenueTotal: shiftCloseoutSummary.ironedRevenueTotal,
      ironedPiecesCount: shiftCloseoutSummary.ironedPiecesCount,
      ironerDeduction: shiftCloseoutSummary.ironerDeduction,
      cashMovements: cashMovements,
      expectedCash: shiftCloseoutSummary.expectedCash,
      countedCash: shiftCloseoutSummary.countedCashNum,
      cashDifference: shiftCloseoutSummary.cashDifference,
      notes: closeShiftForm.notes.trim(),
      openUndeliveredOrders: shiftCloseoutSummary.openUndeliveredOrders,
      openOrdersTotalBilled: shiftCloseoutSummary.openOrdersTotalBilled,
      openOrdersAdvancePaid: shiftCloseoutSummary.openOrdersAdvancePaid,
      openOrdersPendingBalance: shiftCloseoutSummary.openOrdersPendingBalance,
      openCycleAndSupplyTickets: shiftCloseoutSummary.openCycleAndSupplyTickets,
      openTicketsPendingBalance: shiftCloseoutSummary.openTicketsPendingBalance,
      cancellations: shiftCloseoutSummary.cancellations,
      cancellationsTotal: shiftCloseoutSummary.cancellationsTotal,
      totalPendingToCollectNextShift: shiftCloseoutSummary.totalPendingToCollectNextShift
    }

    if (finalizeClose) {
      localStorage.removeItem(shiftStorageKey)
      localStorage.removeItem(movementsStorageKey)
      setCashMovements([])
      setActiveShift(null)
      setShowCloseShiftModal(false)
      showFeedback(
        'success',
        `Caja cerrada (${cutFolio}). Se traspasan ${closeDocData.openUndeliveredOrders.length} orden(es) por entregar y ${closeDocData.openCycleAndSupplyTickets.length} ticket(s) en curso.`
      )
    } else {
      setShowCloseShiftModal(false)
    }

    setPrintDoc({
      type: 'shift_close',
      title: finalizeClose ? `Corte de Caja y Entrega de Turno ${cutFolio}` : `Pre-Arqueo de Caja ${cutFolio}`,
      data: closeDocData
    })
  }

  // Feedback notifications
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  function showFeedback(type: 'success' | 'error', message: string) {
    setFeedback({ type, message })
    setTimeout(() => setFeedback(null), 4000)
  }

  // Load everything
  async function loadData() {
    setLoading(true)
    try {
      const isPreloadUpdated = typeof window.posApi?.laundry?.reports === 'function'
      if (!isPreloadUpdated) {
        showFeedback(
          'error',
          'Nueva versión detectada: Cierra y reinicia la app (npm run dev) para activar el Reporteador y Clientes en Preload.'
        )
      }

      const [
        statsRes,
        machinesRes,
        rentalsRes,
        ordersRes,
        servicesRes,
        dashboardRes,
        customersRes,
        suppliesRes,
        payableRes,
        cancellationsRes
      ] = await Promise.all([
        window.posApi.laundry.stats({ tenantId }),
        window.posApi.laundry.machinesList({ tenantId, search: searchQuery }),
        window.posApi.laundry.rentalsList({ tenantId, search: searchQuery }),
        window.posApi.laundry.ordersList({ tenantId, search: searchQuery }),
        window.posApi.laundry.servicesList({ tenantId }),
        typeof window.posApi?.laundry?.dashboard === 'function'
          ? window.posApi.laundry.dashboard({ tenantId })
          : Promise.resolve(null),
        typeof window.posApi?.laundry?.customersList === 'function'
          ? window.posApi.laundry.customersList({ tenantId, search: searchQuery })
          : Promise.resolve([]),
        typeof window.posApi?.laundry?.suppliesList === 'function'
          ? window.posApi.laundry.suppliesList({ tenantId })
          : Promise.resolve([]),
        typeof window.posApi?.laundry?.ticketsPayableList === 'function'
          ? window.posApi.laundry.ticketsPayableList({ tenantId, statusFilter: 'all' })
          : Promise.resolve([]),
        typeof window.posApi?.laundry?.cancellationsList === 'function'
          ? window.posApi.laundry.cancellationsList({ tenantId, shiftStartIso: activeShift?.openedAt })
          : Promise.resolve([])
      ])
      setStats(statsRes)
      setMachines(machinesRes)
      setRentals(rentalsRes)
      setOrders(ordersRes)
      setServices(servicesRes)
      if (dashboardRes) setDashboardData(dashboardRes)
      if (customersRes) setCustomersList(customersRes)
      if (suppliesRes) setSupplies(suppliesRes)
      if (payableRes) setPayableTickets(payableRes)
      if (cancellationsRes) setCancellations(cancellationsRes)
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  // --- ACCIONES DE ADMINISTRADOR: ANULACIÓN DE TICKETS, PARTIDAS Y CAMBIO DE MÉTODO DE PAGO ---
  async function handleCancelTicketSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!targetTicketToCancel) return
    const reason = cancelTicketReason.trim()
    if (!reason) {
      showFeedback('error', 'Por favor ingresa el motivo de la cancelación para la auditoría.')
      return
    }
    setCancellingTicket(true)
    try {
      const res = await window.posApi.laundry.ticketCancel({
        tenantId,
        ticketNumber: targetTicketToCancel.barcode,
        reason,
        userId: session?.userId,
        adminUser: session?.displayName || session?.username || 'Administrador',
        adminRole: session?.role || 'admin'
      })
      showFeedback('success', res.message)
      setShowCancelTicketModal(false)
      setTargetTicketToCancel(null)
      setCancelTicketReason('')
      if (scannedTicket?.barcode === targetTicketToCancel.barcode) {
        setScannedTicket(null)
        setBarcodeInput('')
      }
      await loadData()
    } catch (err) {
      showFeedback('error', errMessage(err))
    } finally {
      setCancellingTicket(false)
    }
  }

  async function handleCancelItemSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!targetItemToCancel) return
    const reason = cancelItemReason.trim()
    if (!reason) {
      showFeedback('error', 'Por favor ingresa el motivo de la eliminación de la partida.')
      return
    }
    setCancellingItem(true)
    try {
      const res = await window.posApi.laundry.itemCancel({
        tenantId,
        ticketBarcode: targetItemToCancel.ticketBarcode,
        itemType: targetItemToCancel.itemType,
        itemId: targetItemToCancel.itemId,
        reason,
        userId: session?.userId,
        adminUser: session?.displayName || session?.username || 'Administrador',
        adminRole: session?.role || 'admin'
      })
      showFeedback('success', res.message)
      setShowCancelItemModal(false)
      setTargetItemToCancel(null)
      setCancelItemReason('')
      if (scannedTicket) {
        const reloaded = await window.posApi.laundry.ticketLookup({ tenantId, barcode: scannedTicket.barcode })
        setScannedTicket(reloaded)
      }
      await loadData()
    } catch (err) {
      showFeedback('error', errMessage(err))
    } finally {
      setCancellingItem(false)
    }
  }

  async function handleChangePaymentMethodSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!targetTicketToChangePayment) return
    setChangingPaymentMethod(true)
    try {
      const res = await window.posApi.laundry.ticketUpdatePaymentMethod({
        tenantId,
        ticketBarcode: targetTicketToChangePayment.barcode,
        newPaymentMethod: newPaymentMethodChoice,
        reason: changePaymentMethodReason.trim() || 'Ajuste de método de pago por administrador',
        userId: session?.userId,
        adminUser: session?.displayName || session?.username || 'Administrador',
        adminRole: session?.role || 'admin'
      })
      showFeedback('success', res.message)
      setShowChangePaymentMethodModal(false)
      setTargetTicketToChangePayment(null)
      setChangePaymentMethodReason('')
      if (scannedTicket?.barcode === res.ticket.barcode) {
        setScannedTicket(res.ticket)
      }
      await loadData()
    } catch (err) {
      showFeedback('error', errMessage(err))
    } finally {
      setChangingPaymentMethod(false)
    }
  }

  async function handleOpenCancelTicket(ticketCode: string) {
    try {
      const info = await window.posApi.laundry.ticketLookup({ tenantId, barcode: ticketCode })
      if (info) {
        setTargetTicketToCancel(info)
      } else {
        setTargetTicketToCancel({
          barcode: ticketCode,
          ticketType: 'order',
          operationalStatus: 'pending',
          operationalStatusLabel: 'Pendiente',
          customerName: 'Cliente',
          customerPhone: '',
          createdAt: new Date().toISOString(),
          paymentStatus: 'pending',
          paymentMethod: 'cash',
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
          machines: [],
          rentalsSubtotal: 0,
          supplies: [],
          suppliesSubtotal: 0,
          orderItems: [],
          servicesSubtotal: 0
        })
      }
      setCancelTicketReason('')
      setShowCancelTicketModal(true)
    } catch (err) {
      showFeedback('error', 'Error al consultar ticket: ' + errMessage(err))
    }
  }

  async function handleOpenChangePayment(ticketCode: string) {
    try {
      const info = await window.posApi.laundry.ticketLookup({ tenantId, barcode: ticketCode })
      if (info) {
        setTargetTicketToChangePayment(info)
        setNewPaymentMethodChoice((info.paymentMethod as any) || 'cash')
        setChangePaymentMethodReason('')
        setShowChangePaymentMethodModal(true)
      } else {
        showFeedback('error', 'No se pudo obtener la información de cobro para el ticket ' + ticketCode)
      }
    } catch (err) {
      showFeedback('error', 'Error al consultar ticket: ' + errMessage(err))
    }
  }

  function handleOpenCancelOrderItem(orderNumber: string, item: any) {
    setTargetItemToCancel({
      ticketBarcode: orderNumber,
      itemType: 'order_item',
      itemId: item.id,
      description: item.description,
      amount: item.subtotal
    })
    setCancelItemReason('')
    setShowCancelItemModal(true)
  }

  // --- MÉTODOS DE LECTURA Y COBRO DE TICKETS POR CÓDIGO DE BARRAS ---
  async function handleScanBarcode(codeOverride?: string) {
    const code = (codeOverride ?? barcodeInput).trim().toUpperCase()
    if (!code) {
      showFeedback('error', 'Escanea o escribe el código de barras del ticket (ej. CIC-2026-0001).')
      return
    }
    try {
      setLoading(true)
      const ticket = await window.posApi.laundry.ticketLookup({ tenantId, barcode: code })
      if (!ticket) {
        showFeedback('error', `No se encontró ningún ticket con el código de barras "${code}".`)
        return
      }
      setScannedTicket(ticket)
      setBarcodeInput(ticket.barcode)
      setCheckoutExtraSupplies([])
      setCheckoutPaymentMethod(ticket.paymentMethod === 'card' || ticket.paymentMethod === 'transfer' ? ticket.paymentMethod : 'cash')
      setCheckoutCashReceived(ticket.balanceDue > 0 ? String(ticket.balanceDue) : String(ticket.totalAmount))
      showFeedback(
        'success',
        `Ticket ${ticket.barcode} leído (${ticket.operationalStatusLabel}) — ${
          ticket.paymentStatus === 'paid' ? 'PAGADO' : `Por cobrar: ${money(ticket.balanceDue)}`
        }`
      )
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
      setTimeout(() => barcodeInputRef.current?.focus(), 80)
    }
  }

  async function openTicketInCheckout(code: string) {
    setActiveTab('checkout')
    await handleScanBarcode(code)
  }

  function addExtraSupplyInCheckout(supply: LaundrySupply) {
    setCheckoutExtraSupplies((prev) => {
      const idx = prev.findIndex((it) => it.supply.id === supply.id)
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx].quantity += 1
        return copy
      }
      return [...prev, { supply, quantity: 1 }]
    })
  }

  function decrementExtraSupplyInCheckout(supplyId: string) {
    setCheckoutExtraSupplies((prev) =>
      prev
        .map((it) => (it.supply.id === supplyId ? (it.quantity > 1 ? { ...it, quantity: it.quantity - 1 } : null) : it))
        .filter(Boolean) as { supply: LaundrySupply; quantity: number }[]
    )
  }

  function printTicketFromCheckout(ticket: LaundryTicketCheckoutInfo) {
    if (ticket.ticketType === 'cycle' || ticket.ticketType === 'rental') {
      setPrintDoc({
        type: 'cycle',
        title: `Ticket de Lavandería - ${ticket.barcode}`,
        data: {
          rentalNumber: ticket.barcode,
          ticketNumber: ticket.barcode,
          customerName: ticket.customerName,
          customerPhone: ticket.customerPhone || '',
          machines: ticket.machines,
          durationMinutes: ticket.machines[0]?.durationMinutes || 45,
          endsAt: ticket.machines[0]?.endsAt,
          rentalAmount: ticket.rentalsSubtotal,
          supplies: ticket.supplies.map((s) => ({
            supplyId: s.supplyId,
            description: s.description,
            quantity: s.quantity,
            unitPrice: s.unitPrice
          })),
          totalAmount: ticket.totalAmount,
          paidAmount: ticket.paidAmount,
          paymentStatus: ticket.paymentStatus,
          paymentMethod: ticket.paymentMethod,
          operationalStatusLabel: ticket.operationalStatusLabel,
          createdAt: ticket.createdAt
        }
      })
    } else if (ticket.ticketType === 'order') {
      setPrintDoc({
        type: 'order',
        title: `Ticket de Orden - ${ticket.barcode}`,
        data: {
          ...(ticket.rawOrder || {}),
          order_number: ticket.barcode,
          customer_name: ticket.customerName,
          customer_phone: ticket.customerPhone,
          total_amount: ticket.totalAmount,
          paid_amount: ticket.paidAmount,
          payment_status: ticket.paymentStatus,
          payment_method: ticket.paymentMethod,
          items: ticket.orderItems
        }
      })
    } else {
      setPrintDoc({
        type: 'supply_sale',
        title: `Ticket de Insumos - ${ticket.barcode}`,
        data: {
          ...(ticket.rawSupplySale || {}),
          sale_number: ticket.barcode,
          customer_name: ticket.customerName,
          total_amount: ticket.totalAmount,
          paid_amount: ticket.paidAmount,
          payment_status: ticket.paymentStatus,
          payment_method: ticket.paymentMethod,
          items: ticket.supplies
        }
      })
    }
  }

  async function handlePayScannedTicket() {
    if (!scannedTicket) return
    const extraTotal = checkoutExtraSupplies.reduce(
      (sum, it) => sum + it.quantity * it.supply.sale_price,
      0
    )
    const totalToCollect = scannedTicket.balanceDue + extraTotal

    if (checkoutPaymentMethod === 'cash') {
      const received = parseFloat(checkoutCashReceived || '0')
      if (received < totalToCollect) {
        showFeedback('error', `El efectivo recibido (${money(received)}) es menor al total a cobrar (${money(totalToCollect)}).`)
        return
      }
    }

    setProcessingTicketPay(true)
    try {
      const res = await window.posApi.laundry.ticketPay({
        tenantId,
        barcode: scannedTicket.barcode,
        paymentMethod: checkoutPaymentMethod,
        amountPaid: totalToCollect,
        extraSupplies:
          checkoutExtraSupplies.length > 0
            ? checkoutExtraSupplies.map((it) => ({
                supplyId: it.supply.id,
                description: it.supply.name,
                quantity: it.quantity,
                unitPrice: it.supply.sale_price
              }))
            : undefined
      })

      const paidTicket: LaundryTicketCheckoutInfo = {
        ...res.ticket,
        paymentStatus: 'paid',
        paidAmount: res.ticket.totalAmount,
        balanceDue: 0
      }

      setScannedTicket(paidTicket)
      setCheckoutExtraSupplies([])
      showFeedback('success', `Ticket ${paidTicket.barcode} cobrado y liquidado con éxito (${money(paidTicket.totalAmount)}) — Estatus: PAGADO.`)
      printTicketFromCheckout(paidTicket)
      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setProcessingTicketPay(false)
    }
  }

  async function loadReports(type = reportType, start = reportStartDate, end = reportEndDate) {
    if (typeof window.posApi?.laundry?.reports !== 'function') {
      showFeedback(
        'error',
        'API de reportes no disponible en la sesión actual. Por favor reinicia la aplicación Electron.'
      )
      return
    }
    setLoadingReport(true)
    try {
      const res = await window.posApi.laundry.reports({
        tenantId,
        type,
        startDate: start,
        endDate: end
      })
      setReportData(res)
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoadingReport(false)
    }
  }

  async function viewCustomerHistory(customer: LaundryCustomerItem) {
    if (typeof window.posApi?.laundry?.customerHistory !== 'function') {
      showFeedback(
        'error',
        'API de historial no disponible en la sesión actual. Por favor reinicia la aplicación Electron.'
      )
      return
    }
    setSelectedCustomerForHistory(customer)
    setShowCustomerHistoryModal(true)
    setLoadingCustomerHistory(true)
    try {
      const res = await window.posApi.laundry.customerHistory({
        tenantId,
        customerName: customer.name,
        customerPhone: customer.phone || undefined
      })
      setCustomerHistoryData(res)
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoadingCustomerHistory(false)
    }
  }

  async function handleSaveCustomer(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!editingCustomer?.name?.trim()) {
      showFeedback('error', 'El nombre del cliente es obligatorio')
      return
    }
    if (typeof window.posApi?.laundry?.customerSave !== 'function') {
      showFeedback(
        'error',
        'API de clientes no disponible en la sesión actual. Por favor reinicia la aplicación Electron.'
      )
      return
    }
    setSavingCustomer(true)
    try {
      await window.posApi.laundry.customerSave({
        tenantId,
        id: editingCustomer.id,
        name: editingCustomer.name.trim(),
        phone: editingCustomer.phone?.trim() || undefined,
        address: editingCustomer.address?.trim() || undefined,
        notes: editingCustomer.notes?.trim() || undefined
      })
      showFeedback('success', 'Cliente guardado correctamente')
      setShowCustomerModal(false)
      setEditingCustomer(null)
      loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setSavingCustomer(false)
    }
  }

  // --- MÉTODOS DE CICLOS EN SALA (IN-SITU) ---
  function openStartCycleModal(machine?: LaundryMachine) {
    const available = machines.filter((m) => m.status === 'available')
    if (available.length === 0) {
      showFeedback('error', 'No hay lavadoras ni secadoras disponibles en este momento.')
      return
    }

    const initialMap: Record<string, { durationMinutes: number; rentalAmount: number }> = {}
    if (machine && machine.status === 'available') {
      initialMap[machine.id] = {
        durationMinutes: 45,
        rentalAmount: machine.rental_price_cycle || 45
      }
      setSelectedMachineForCycle(machine)
    } else {
      const target = available[0]
      initialMap[target.id] = {
        durationMinutes: 45,
        rentalAmount: target.rental_price_cycle || 45
      }
      setSelectedMachineForCycle(target)
    }

    setSelectedMachinesForCycle(initialMap)
    setCycleForm({
      durationMinutes: 45,
      rentalAmount: 45,
      customerName: 'Cliente en Local',
      customerPhone: '',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      selectedSupplies: []
    })
    setShowStartCycleModal(true)
  }

  function toggleMachineForCycle(m: LaundryMachine) {
    setSelectedMachinesForCycle((prev) => {
      const copy = { ...prev }
      if (copy[m.id]) {
        delete copy[m.id]
      } else {
        copy[m.id] = {
          durationMinutes: 45,
          rentalAmount: m.rental_price_cycle || 45
        }
      }
      return copy
    })
  }

  function setMachineDurationAndPrice(machineId: string, durationMinutes: number, rentalAmount: number) {
    setSelectedMachinesForCycle((prev) => ({
      ...prev,
      [machineId]: { durationMinutes, rentalAmount }
    }))
  }

  function openCycleSuppliesModal(mode: 'start_cycle' | 'active_cycle', machine?: LaundryMachine) {
    setCycleSuppliesMode(mode)
    setCycleSupplySearch('')
    setCycleSupplyCategory('all')
    if (mode === 'start_cycle') {
      const initialCart = cycleForm.selectedSupplies.map((s) => {
        const found = supplies.find((item) => item.id === s.supplyId)
        return {
          supply:
            found ||
            ({
              id: s.supplyId,
              tenant_id: tenantId,
              code: 'INS',
              name: s.description,
              category: 'otro',
              unit: 'pieza',
              cost_price: 0,
              sale_price: s.unitPrice,
              stock: 99,
              min_stock: 5,
              is_active: 1,
              created_at: '',
              updated_at: '',
              version: 1
            } as LaundrySupply),
          quantity: s.quantity
        }
      })
      setActiveCycleSuppliesCart(initialCart)
      setShowCycleSuppliesModal(true)
    } else if (machine) {
      setCycleSuppliesTargetMachine(machine)
      setActiveCycleSuppliesCart([])
      setActiveCyclePaymentMethod('cash')
      setActiveCyclePaymentStatus('pending')
      setShowCycleSuppliesModal(true)
    }
  }

  function addOrIncrementCycleSupply(supply: LaundrySupply) {
    setActiveCycleSuppliesCart((prev) => {
      const idx = prev.findIndex((item) => item.supply.id === supply.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx].quantity += 1
        return next
      }
      return [...prev, { supply, quantity: 1 }]
    })
  }

  function decrementCycleSupply(supplyId: string) {
    setActiveCycleSuppliesCart((prev) => {
      return prev
        .map((item) => {
          if (item.supply.id === supplyId) {
            const nextQty = item.quantity - 1
            return nextQty > 0 ? { ...item, quantity: nextQty } : null
          }
          return item
        })
        .filter(Boolean) as { supply: LaundrySupply; quantity: number }[]
    })
  }

  function handleConfirmStartCycleSupplies() {
    setCycleForm((prev) => ({
      ...prev,
      selectedSupplies: activeCycleSuppliesCart.map((item) => ({
        supplyId: item.supply.id,
        description: item.supply.name,
        quantity: item.quantity,
        unitPrice: item.supply.sale_price
      }))
    }))
    setShowCycleSuppliesModal(false)
  }

  async function handleConfirmActiveCycleSupplies() {
    if (!cycleSuppliesTargetMachine || activeCycleSuppliesCart.length === 0) return
    setSavingActiveCycleSupplies(true)
    try {
      const res = await window.posApi.laundry.suppliesSaleCreate({
        tenantId,
        customerName: cycleSuppliesTargetMachine.current_customer_name || 'Cliente en Local',
        paymentMethod: activeCyclePaymentMethod,
        paymentStatus: activeCyclePaymentStatus,
        rentalId: cycleSuppliesTargetMachine.current_rental_id || undefined,
        notes: `Insumos asociados a ciclo en ${cycleSuppliesTargetMachine.code}`,
        items: activeCycleSuppliesCart.map((item) => ({
          supplyId: item.supply.id,
          description: item.supply.name,
          quantity: item.quantity,
          unitPrice: item.supply.sale_price
        }))
      })

      showFeedback(
        'success',
        `Insumos agregados al ticket de la bahía ${cycleSuppliesTargetMachine.code} (${
          activeCyclePaymentStatus === 'pending' ? 'Se cobrarán al escanear el ticket en Caja' : 'Pagado'
        })`
      )
      setShowCycleSuppliesModal(false)
      setActiveCycleSuppliesCart([])

      // Si tenemos el código del ticket del ciclo, podemos imprimir el ticket unificado o el de insumos con código de barras
      const ticketBarcode = res.sale?.ticket_number || res.saleNumber
      const fullTicket = await window.posApi.laundry.ticketLookup({ tenantId, barcode: ticketBarcode })
      if (fullTicket) {
        printTicketFromCheckout(fullTicket)
      } else {
        setPrintDoc({
          type: 'supply_sale',
          title: `Ticket Insumos - ${cycleSuppliesTargetMachine.code}`,
          data: res.sale
        })
      }

      loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setSavingActiveCycleSupplies(false)
    }
  }

  async function handleStartCycle() {
    const selectedIds = Object.keys(selectedMachinesForCycle)
    if (selectedIds.length === 0) {
      showFeedback('error', 'Debes seleccionar al menos una lavadora o secadora.')
      return
    }

    setStartingCycle(true)
    try {
      const machinesPayload = selectedIds.map((id) => {
        const conf = selectedMachinesForCycle[id]
        return {
          machineId: id,
          durationMinutes: Number(conf?.durationMinutes || 45),
          rentalAmount: Number(conf?.rentalAmount || 45)
        }
      })

      const suppliesTotal = cycleForm.selectedSupplies.reduce(
        (sum, s) => sum + s.quantity * s.unitPrice,
        0
      )

      const res = await window.posApi.laundry.startInStoreCycle({
        tenantId,
        customerName: cycleForm.customerName.trim() || 'Cliente en Local',
        customerPhone: cycleForm.customerPhone.trim() || undefined,
        paymentMethod: cycleForm.paymentMethod,
        paymentStatus: cycleForm.paymentStatus,
        machines: machinesPayload,
        supplies: cycleForm.selectedSupplies
      })

      const startedSummary = (res.rentals || [])
        .map((r) => `${r.machineCode} (${r.machineType === 'secadora' ? 'Secadora' : 'Lavadora'})`)
        .join(', ')

      showFeedback(
        'success',
        `Ticket ${res.ticketNumber || res.rentalNumber} emitido (${startedSummary}) — ${
          cycleForm.paymentStatus === 'pending'
            ? 'Pendiente de cobro en Área de Cobro con código de barras'
            : 'Cobrado'
        }`
      )
      setShowStartCycleModal(false)

      // Actualización optimista de las máquinas iniciadas
      setMachines((prev) =>
        prev.map((m) => {
          const matched = res.rentals?.find((r) => r.machineId === m.id)
          if (matched) {
            return {
              ...m,
              status: 'rented',
              current_customer_name: cycleForm.customerName.trim() || 'Cliente en Local',
              current_cycle_ends_at: matched.endsAt,
              current_rental_id: matched.rentalId
            }
          }
          return m
        })
      )

      // Ticket consolidado de Turno para el cliente con Código de Barras
      const ticketMachines = (res.rentals || []).map((r) => ({
        machineId: r.machineId,
        code: r.machineCode,
        brand: r.machineBrand,
        machineType: r.machineType,
        locationInStore: r.locationInStore || 'Sala de Máquinas',
        durationMinutes: r.durationMinutes,
        rentalAmount: r.rentalAmount,
        endsAt: r.endsAt
      }))

      const totalCalculated =
        res.totalAmount || ticketMachines.reduce((sum, tm) => sum + tm.rentalAmount, 0) + suppliesTotal

      setPrintDoc({
        type: 'cycle',
        title: `Ticket con Código de Barras - ${res.ticketNumber || res.rentalNumber}`,
        data: {
          rentalNumber: res.ticketNumber || res.rentalNumber,
          ticketNumber: res.ticketNumber || res.rentalNumber,
          customerName: cycleForm.customerName.trim() || 'Cliente en Local',
          customerPhone: cycleForm.customerPhone.trim() || '',
          machines: ticketMachines,
          durationMinutes: ticketMachines[0]?.durationMinutes || 45,
          endsAt: res.endsAt,
          rentalAmount: ticketMachines.reduce((sum, tm) => sum + tm.rentalAmount, 0),
          supplies: cycleForm.selectedSupplies,
          totalAmount: totalCalculated,
          paidAmount: cycleForm.paymentStatus === 'paid' ? totalCalculated : 0,
          paymentStatus: cycleForm.paymentStatus,
          paymentMethod: cycleForm.paymentMethod,
          createdAt: new Date().toISOString()
        }
      })

      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setStartingCycle(false)
    }
  }

  async function handleFinishCycle(machine: LaundryMachine) {
    try {
      // Optimistic state update: poner lavadora libre
      setMachines((prev) =>
        prev.map((m) =>
          m.id === machine.id
            ? {
                ...m,
                status: 'available',
                current_customer_name: null,
                current_cycle_ends_at: null,
                current_rental_id: null
              }
            : m
        )
      )

      await window.posApi.laundry.finishInStoreCycle({
        tenantId,
        machineId: machine.id,
        rentalId: machine.current_rental_id || undefined
      })
      showFeedback('success', `Lavadora ${machine.code} desocupada y disponible (el ticket mantiene su estatus de cobro).`)
      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    }
  }

  // --- MÉTODOS DE INSUMOS (GANCHOS, BOLSAS, JABÓN ORIENTAL) ---
  function addToSupplyCart(supply: LaundrySupply) {
    setSupplyCart((prev) => {
      const idx = prev.findIndex((item) => item.supply.id === supply.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx].quantity += 1
        return next
      }
      return [...prev, { supply, quantity: 1 }]
    })
  }

  function updateSupplyCartQty(supplyId: string, delta: number) {
    setSupplyCart((prev) => {
      return prev
        .map((item) => {
          if (item.supply.id === supplyId) {
            const nextQty = item.quantity + delta
            return nextQty > 0 ? { ...item, quantity: nextQty } : null
          }
          return item
        })
        .filter(Boolean) as { supply: LaundrySupply; quantity: number }[]
    })
  }

  async function handleCompleteSupplySale() {
    if (supplyCart.length === 0) return
    setSavingSupplySale(true)
    try {
      const res = await window.posApi.laundry.suppliesSaleCreate({
        tenantId,
        customerName: supplyCartCustomerName.trim() || 'Venta de Mostrador',
        paymentMethod: supplyCartPaymentMethod,
        paymentStatus: supplyCartPaymentStatus,
        items: supplyCart.map((item) => ({
          supplyId: item.supply.id,
          description: item.supply.name,
          quantity: item.quantity,
          unitPrice: item.supply.sale_price
        }))
      })

      showFeedback(
        'success',
        `Ticket de insumos ${res.saleNumber} emitido (${
          supplyCartPaymentStatus === 'pending' ? 'Pendiente de cobro en Área de Cobro' : 'Pagado'
        })`
      )
      setSupplyCart([])
      setSupplyCartCustomerName('Venta de Mostrador')

      setPrintDoc({
        type: 'supply_sale',
        title: `Ticket de Insumos ${res.saleNumber}`,
        data: res.sale
      })

      loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setSavingSupplySale(false)
    }
  }

  async function handleSaveSupply(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!editingSupply?.name?.trim() || !editingSupply?.code?.trim()) {
      showFeedback('error', 'Código y nombre del insumo son obligatorios')
      return
    }
    setSavingSupply(true)
    try {
      await window.posApi.laundry.suppliesSave({
        tenantId,
        id: editingSupply.id,
        code: editingSupply.code.trim().toUpperCase(),
        name: editingSupply.name.trim(),
        category: editingSupply.category || 'detergente',
        unit: editingSupply.unit || 'pieza',
        costPrice: Number(editingSupply.cost_price || 0),
        salePrice: Number(editingSupply.sale_price || 0),
        stock: Number(editingSupply.stock || 0),
        minStock: Number(editingSupply.min_stock || 5),
        isActive: editingSupply.is_active !== 0
      })
      showFeedback('success', 'Insumo guardado correctamente')
      setShowSupplyModal(false)
      setEditingSupply(null)
      loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setSavingSupply(false)
    }
  }

  async function handleDeleteSupply(id: string) {
    if (!confirm('¿Seguro que deseas desactivar este insumo?')) return
    try {
      await window.posApi.laundry.suppliesDelete({ tenantId, id })
      showFeedback('success', 'Insumo desactivado')
      loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    }
  }

  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const deferredSearchQuery = useDeferredValue(searchQuery)

  useEffect(() => {
    loadData()
  }, [tenantId])

  const hasActiveMachineTimers = useMemo(
    () =>
      (activeTab === 'in_store' || activeTab === 'machines') &&
      machines.some((m) => m.status !== 'available' || Boolean(m.current_cycle_ends_at)),
    [activeTab, machines]
  )

  useEffect(() => {
    if (!hasActiveMachineTimers) return
    setCurrentTime(Date.now())
    const timer = setInterval(() => {
      setCurrentTime(Date.now())
    }, 4000)
    return () => clearInterval(timer)
  }, [hasActiveMachineTimers])

  // Filtered lists
  const filteredMachines = useMemo(() => {
    return machines.filter((m) => {
      const matchesStatus = statusFilter === 'all' || m.status === statusFilter
      const matchesType =
        activeTab !== 'in_store' ||
        inStoreMachineTypeFilter === 'all' ||
        (inStoreMachineTypeFilter === 'secadora' ? m.machine_type === 'secadora' : m.machine_type !== 'secadora')
      const q = deferredSearchQuery.toLowerCase().trim()
      const matchesSearch =
        !q ||
        m.code.toLowerCase().includes(q) ||
        m.brand.toLowerCase().includes(q) ||
        (m.model && m.model.toLowerCase().includes(q))
      return matchesStatus && matchesType && matchesSearch
    })
  }, [machines, statusFilter, inStoreMachineTypeFilter, activeTab, deferredSearchQuery])

  const availableMachines = useMemo(() => machines.filter((m) => m.status === 'available'), [machines])
  const availableWashers = useMemo(() => availableMachines.filter((m) => m.machine_type !== 'secadora'), [availableMachines])
  const availableDryers = useMemo(() => availableMachines.filter((m) => m.machine_type === 'secadora'), [availableMachines])

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchesStatus = statusFilter === 'all' || o.status === statusFilter
      const q = deferredSearchQuery.toLowerCase().trim()
      const matchesSearch =
        !q ||
        o.order_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        (o.customer_phone && o.customer_phone.toLowerCase().includes(q))
      return matchesStatus && matchesSearch
    })
  }, [orders, statusFilter, deferredSearchQuery])

  const filteredCustomers = useMemo(() => {
    return customersList.filter((c) => {
      if (customerFilter === 'rentals' && c.activeRentalsCount <= 0) return false
      if (customerFilter === 'orders' && c.activeOrdersCount <= 0) return false
      if (customerFilter === 'debt' && c.balanceDue <= 0) return false
      const q = deferredSearchQuery.toLowerCase().trim()
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q))
      )
    })
  }, [customersList, customerFilter, deferredSearchQuery])

  const filteredSupplies = useMemo(() => {
    return supplies.filter((s) => {
      if (suppliesFilterCategory !== 'all' && s.category !== suppliesFilterCategory) return false
      const q = deferredSearchQuery.toLowerCase().trim()
      if (!q) return true
      return s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
    })
  }, [supplies, suppliesFilterCategory, deferredSearchQuery])

  // ==========================================================================
  // RENTAS ACTIONS
  // ==========================================================================

  // ==========================================================================
  // MACHINE FORM
  // ==========================================================================
  const [machineForm, setMachineForm] = useState({
    code: '',
    brand: '',
    model: '',
    serialNumber: '',
    capacityKg: 16,
    machineType: 'lavadora',
    status: 'available',
    rentalPriceCycle: 45,
    rentalPriceHour: 60,
    rentalPriceDay: 150,
    rentalPriceWeek: 450,
    rentalPriceMonth: 1200,
    depositAmount: 500,
    locationInStore: 'Bahía 01',
    notes: ''
  })

  function openMachineModal(machine?: LaundryMachine) {
    if (machine) {
      setEditingMachine(machine)
      setMachineForm({
        code: machine.code,
        brand: machine.brand,
        model: machine.model || '',
        serialNumber: machine.serial_number || '',
        capacityKg: machine.capacity_kg || 16,
        machineType: machine.machine_type || 'lavadora',
        status: machine.status || 'available',
        rentalPriceCycle: machine.rental_price_cycle || 45,
        rentalPriceHour: machine.rental_price_hour || 60,
        rentalPriceDay: machine.rental_price_day || 150,
        rentalPriceWeek: machine.rental_price_week || 450,
        rentalPriceMonth: machine.rental_price_month || 1200,
        depositAmount: machine.deposit_amount || 500,
        locationInStore: machine.location_in_store || 'Bahía de Lavado',
        notes: machine.notes || ''
      })
    } else {
      setEditingMachine(null)
      const nextNum = machines.length + 1
      setMachineForm({
        code: `LAV-${String(nextNum).padStart(2, '0')}`,
        brand: 'Whirlpool',
        model: '',
        serialNumber: '',
        capacityKg: 17,
        machineType: 'lavadora',
        status: 'available',
        rentalPriceCycle: 45,
        rentalPriceHour: 60,
        rentalPriceDay: 150,
        rentalPriceWeek: 450,
        rentalPriceMonth: 1200,
        depositAmount: 500,
        locationInStore: `Bahía ${String(nextNum).padStart(2, '0')}`,
        notes: ''
      })
    }
    setShowMachineModal(true)
  }

  async function handleSaveMachine() {
    if (!machineForm.code.trim() || !machineForm.brand.trim()) {
      showFeedback('error', 'Código y Marca son requeridos')
      return
    }

    try {
      setLoading(true)
      await window.posApi.laundry.machinesSave({
        tenantId,
        id: editingMachine?.id,
        code: machineForm.code,
        brand: machineForm.brand,
        model: machineForm.model,
        serialNumber: machineForm.serialNumber,
        capacityKg: Number(machineForm.capacityKg),
        machineType: machineForm.machineType,
        status: machineForm.status,
        rentalPriceCycle: Number(machineForm.rentalPriceCycle || 45),
        rentalPriceHour: Number(machineForm.rentalPriceHour || 60),
        rentalPriceDay: Number(machineForm.rentalPriceDay || 150),
        rentalPriceWeek: Number(machineForm.rentalPriceWeek || 450),
        rentalPriceMonth: Number(machineForm.rentalPriceMonth || 1200),
        depositAmount: Number(machineForm.depositAmount || 0),
        locationInStore: machineForm.locationInStore.trim() || 'Sala de Lavado',
        notes: machineForm.notes
      })
      showFeedback('success', `Lavadora ${machineForm.code} guardada con éxito (Tarifas actualizadas)`)
      setShowMachineModal(false)
      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  // ==========================================================================
  // FORMULARIO DE SERVICIO (LAVADO / PLANCHADO / OTRO)
  // ==========================================================================
  const [orderForm, setOrderForm] = useState<{
    serviceCategory: 'lavado' | 'planchado' | 'otro'
    customerName: string
    customerPhone: string
    customerAddress: string
    promisedDate: string
    promisedTime: string
    notes: string
    paymentMethod: string
    paidAmount: number
    items: {
      serviceType: 'lavado' | 'planchado' | 'otro'
      serviceId: string
      description: string
      quantity: number
      unitPrice: number
      notes: string
    }[]
  }>({
    serviceCategory: 'lavado',
    customerName: '',
    customerPhone: '',
    customerAddress: '',
    promisedDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    promisedTime: '18:00',
    notes: '',
    paymentMethod: 'cash',
    paidAmount: 0,
    items: [
      {
        serviceType: 'lavado',
        serviceId: '',
        description: 'Lavado y Secado x Kilo',
        quantity: 5,
        unitPrice: 24,
        notes: ''
      }
    ]
  })

  function getServiceTypeOfCatalogItem(srv?: LaundryService): 'lavado' | 'planchado' | 'otro' {
    if (!srv) return 'lavado'
    if (srv.service_type === 'planchado' || srv.service_type === 'otro' || srv.service_type === 'lavado') {
      return srv.service_type
    }
    const lower = srv.name.toLowerCase()
    if (lower.includes('planch')) return 'planchado'
    if (lower.includes('lavad') || lower.includes('secad') || lower.includes('edred')) return 'lavado'
    return 'otro'
  }

  function openNewOrderModal(
    customerPreset?: { name: string; phone?: string; address?: string },
    presetServiceType: 'lavado' | 'planchado' | 'otro' = 'lavado'
  ) {
    const matchingSrv =
      services.find((s) => getServiceTypeOfCatalogItem(s) === presetServiceType) || services[0]
    const defaultQty = presetServiceType === 'planchado' ? 1 : 5
    const defaultDesc =
      matchingSrv?.name ||
      (presetServiceType === 'planchado'
        ? 'Planchado por Docena / Pieza'
        : presetServiceType === 'otro'
        ? 'Servicio Especial de Lavandería'
        : 'Lavado y Secado x Kilo')
    const defaultPrice = matchingSrv?.price || (presetServiceType === 'planchado' ? 120 : 24)

    setOrderForm({
      serviceCategory: presetServiceType,
      customerName: customerPreset?.name || '',
      customerPhone: customerPreset?.phone || '',
      customerAddress: customerPreset?.address || '',
      promisedDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      promisedTime: '18:00',
      notes: '',
      paymentMethod: 'cash',
      paidAmount: defaultPrice * defaultQty,
      items: [
        {
          serviceType: presetServiceType,
          serviceId: matchingSrv?.id || '',
          description: defaultDesc,
          quantity: defaultQty,
          unitPrice: defaultPrice,
          notes: ''
        }
      ]
    })
    setShowNewOrderModal(true)
  }

  function switchOrderPrimaryServiceType(nextType: 'lavado' | 'planchado' | 'otro') {
    const matchingSrv = services.find((s) => getServiceTypeOfCatalogItem(s) === nextType)
    setOrderForm((prev) => {
      const updatedItems = prev.items.map((it, idx) => {
        if (idx === 0) {
          const fallbackDesc =
            nextType === 'planchado'
              ? 'Planchado de Ropa'
              : nextType === 'otro'
              ? 'Servicio Especial'
              : 'Lavado y Secado x Kilo'
          const fallbackPrice = nextType === 'planchado' ? 120 : nextType === 'otro' ? 80 : 24
          const nextQty = nextType === 'planchado' ? 1 : it.quantity
          return {
            ...it,
            serviceType: nextType,
            serviceId: matchingSrv?.id || '',
            description: matchingSrv?.name || fallbackDesc,
            unitPrice: matchingSrv?.price || fallbackPrice,
            quantity: nextQty
          }
        }
        return it
      })
      const nextSub = updatedItems.reduce((s, r) => s + r.quantity * r.unitPrice, 0)
      return {
        ...prev,
        serviceCategory: nextType,
        paidAmount: prev.paidAmount > 0 ? nextSub : 0,
        items: updatedItems
      }
    })
  }

  function addOrderItemRow(rowType?: 'lavado' | 'planchado' | 'otro') {
    const targetType = rowType || orderForm.serviceCategory || 'lavado'
    const srv = services.find((s) => getServiceTypeOfCatalogItem(s) === targetType) || services[0]
    setOrderForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          serviceType: targetType,
          serviceId: srv?.id || '',
          description:
            srv?.name ||
            (targetType === 'planchado'
              ? 'Planchado de Prendas'
              : targetType === 'otro'
              ? 'Otro Servicio'
              : 'Servicio de Lavado'),
          quantity: 1,
          unitPrice: srv?.price || (targetType === 'planchado' ? 120 : 50),
          notes: ''
        }
      ]
    }))
  }

  function removeOrderItemRow(index: number) {
    if (orderForm.items.length <= 1) return
    setOrderForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index)
    }))
  }

  const orderSubtotal = useMemo(() => {
    return orderForm.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)
  }, [orderForm.items])

  async function handleSaveOrder() {
    if (!orderForm.customerName.trim()) {
      showFeedback('error', 'El nombre del cliente es obligatorio')
      return
    }

    try {
      setLoading(true)
      const formattedItems = orderForm.items.map((it) => {
        const typeTag =
          it.serviceType === 'planchado'
            ? '[Planchado]'
            : it.serviceType === 'otro'
            ? '[Otro]'
            : '[Lavado]'
        const cleanDesc = it.description.replace(/^\[(Lavado|Planchado|Otro)\]\s*/i, '').trim()
        return {
          serviceId: it.serviceId || null,
          description: `${typeTag} ${cleanDesc}`,
          quantity: Number(it.quantity || 1),
          unitPrice: Number(it.unitPrice || 0),
          notes: it.notes
        }
      })

      const res = await window.posApi.laundry.ordersCreate({
        tenantId,
        customerName: orderForm.customerName,
        customerPhone: orderForm.customerPhone,
        customerAddress: orderForm.customerAddress,
        promisedAt: `${orderForm.promisedDate} ${orderForm.promisedTime}:00`,
        notes: orderForm.notes,
        paymentMethod: orderForm.paymentMethod,
        paidAmount: Number(orderForm.paidAmount || 0),
        items: formattedItems
      })

      showFeedback('success', `Servicio ${res.orderNumber} registrado con éxito`)
      setShowNewOrderModal(false)
      await loadData()

      const createdOrder = await window.posApi.laundry.ordersGetById({ tenantId, id: res.id })
      if (createdOrder) {
        setPrintDoc({
          type: 'order',
          title: `Ticket de Servicio ${createdOrder.order_number}`,
          data: createdOrder
        })
      }
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  async function handleUpdateOrderStatus(
    order: LaundryOrder,
    nextStatus: 'washing' | 'ironed' | 'ready' | 'delivered'
  ) {
    try {
      setLoading(true)
      await window.posApi.laundry.ordersUpdateStatus({
        tenantId,
        id: order.id,
        status: nextStatus,
        paymentStatus: nextStatus === 'delivered' ? 'paid' : undefined,
        paidAmount: nextStatus === 'delivered' ? order.total_amount : undefined
      })
      showFeedback('success', `Servicio ${order.order_number} actualizado a "${nextStatus}"`)
      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  /** CobroDirecto · Lavandería: genera el QR CoDi por el saldo pendiente de
   *  la orden. El importe lo fija el servidor con el saldo de la orden; si ya
   *  hay un cobro vivo para esa orden, se reanuda en lugar de generar otro. */
  async function openLaundryCodiCheckout(order: LaundryOrder) {
    const balanceDue = round2(Number(order.total_amount || 0) - Number(order.paid_amount || 0))
    if (!(balanceDue > 0)) {
      showFeedback('error', 'La orden ya está pagada')
      return
    }
    setCodiError('')
    try {
      const charge = await window.posApi.codi.createCharge({
        tenantId,
        amount: balanceDue,
        concept: `${order.order_number} · CobroDirecto`,
        laundryOrderId: order.id
      })
      setCodiOrder(order)
      setCodiCharge(charge)
      setCodiOpen(true)
    } catch (e) {
      showFeedback('error', errMessage(e))
    }
  }

  /** CobroDirecto · Lavandería: liquida la orden con el pago CoDi ya
   *  confirmado. La orden queda pagada con método CoDi y la entrega liberada
   *  (saldo en 0); la entrega física sigue siendo el paso «Entregar y Cobrar». */
  async function confirmLaundryCodiPayment(charge: CodiChargeDto) {
    if (!codiOrder || registeringCodiOrder) return
    setRegisteringCodiOrder(true)
    setCodiError('')
    try {
      const paid = await window.posApi.codi.confirmLaundryOrder({
        tenantId,
        chargeId: charge.id,
        orderId: codiOrder.id
      })
      showFeedback(
        'success',
        `Orden ${paid.order_number} pagada con CoDi · entrega liberada`
      )
      setCodiOpen(false)
      setCodiCharge(null)
      setCodiOrder(null)
      await loadData()
    } catch (e) {
      setCodiError(errMessage(e))
    } finally {
      setRegisteringCodiOrder(false)
    }
  }

  // ==========================================================================
  // SERVICES CATALOG FORM (LAVADO / PLANCHADO / OTRO)
  // ==========================================================================
  const [servicesTypeFilter, setServicesTypeFilter] = useState<'all' | 'lavado' | 'planchado' | 'otro'>('all')
  const [serviceForm, setServiceForm] = useState({
    name: '',
    serviceType: 'lavado' as 'lavado' | 'planchado' | 'otro',
    unit: 'kg' as 'kg' | 'pieza' | 'docena' | 'servicio',
    price: 24,
    estimatedHours: 24,
    description: ''
  })

  function openServiceModal(srv?: LaundryService, presetType: 'lavado' | 'planchado' | 'otro' = 'lavado') {
    if (srv) {
      setEditingService(srv)
      setServiceForm({
        name: srv.name,
        serviceType: getServiceTypeOfCatalogItem(srv),
        unit: srv.unit,
        price: srv.price,
        estimatedHours: srv.estimated_hours,
        description: srv.description || ''
      })
    } else {
      setEditingService(null)
      setServiceForm({
        name: '',
        serviceType: presetType,
        unit: presetType === 'planchado' ? 'docena' : 'kg',
        price: presetType === 'planchado' ? 120 : 25,
        estimatedHours: 24,
        description: ''
      })
    }
    setShowServiceModal(true)
  }

  async function handleSaveService() {
    if (!serviceForm.name.trim() || serviceForm.price <= 0) {
      showFeedback('error', 'Nombre y precio válido son obligatorios')
      return
    }
    try {
      setLoading(true)
      await window.posApi.laundry.servicesSave({
        tenantId,
        id: editingService?.id,
        name: serviceForm.name,
        serviceType: serviceForm.serviceType,
        unit: serviceForm.unit,
        price: Number(serviceForm.price),
        estimatedHours: Number(serviceForm.estimatedHours),
        description: serviceForm.description
      })
      showFeedback(
        'success',
        `Servicio de ${
          serviceForm.serviceType === 'planchado'
            ? 'Planchado'
            : serviceForm.serviceType === 'otro'
            ? 'Otro Servicio'
            : 'Lavado'
        } guardado con éxito`
      )
      setShowServiceModal(false)
      await loadData()
    } catch (e) {
      showFeedback('error', errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  // Print ticket helper (utiliza un iframe aislado para enviar a impresora sin llamar window.open ni abrir ventanas emergentes que activan la Store)
  function triggerPrint() {
    const htmlContent = document.getElementById('printable-ticket-content')?.innerHTML || ''
    if (!htmlContent) return

    let iframe = document.getElementById('laundry-print-iframe') as HTMLIFrameElement | null
    if (!iframe) {
      iframe = document.createElement('iframe')
      iframe.id = 'laundry-print-iframe'
      iframe.style.position = 'fixed'
      iframe.style.right = '0'
      iframe.style.bottom = '0'
      iframe.style.width = '0'
      iframe.style.height = '0'
      iframe.style.border = '0'
      iframe.style.visibility = 'hidden'
      document.body.appendChild(iframe)
    }

    const frameDoc = iframe.contentWindow?.document
    if (!frameDoc) return

    frameDoc.open()
    frameDoc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${printDoc?.title || 'Ticket'}</title>
          <style>
            @page {
              margin: 0 4mm 0 2mm;
              size: auto;
            }
            body {
              font-family: 'Courier New', Courier, monospace;
              width: 275px;
              max-width: 100%;
              margin: 0 auto;
              padding: 6px 18px 12px 10px !important;
              color: #000;
              font-size: 12px;
              line-height: 1.25;
              box-sizing: border-box !important;
              overflow-x: hidden !important;
            }
            .center, .text-center { text-align: center; }
            .bold, .font-bold { font-weight: bold; }
            .font-semibold { font-weight: 600; }
            .uppercase { text-transform: uppercase; }
            .divider, .border-dashed { border-top: 1px dashed #000; margin: 6px 0; }
            .border-dotted { border-top: 1px dotted #000; }
            .border-t { border-top: 1px solid #000; }
            .border-t-2 { border-top: 2px solid #000; }
            .border-y { border-top: 1px solid #000; border-bottom: 1px solid #000; }
            .row, .flex.justify-between { display: flex !important; justify-content: space-between !important; margin: 2px 0 !important; padding-right: 8px !important; box-sizing: border-box !important; }
            .flex.items-center.justify-center { display: flex; align-items: center; justify-content: center; }
            .text-sm { font-size: 13.5px; }
            .text-xs { font-size: 12px; }
            .text-\\[11px\\] { font-size: 11px; }
            .text-\\[10px\\] { font-size: 10px; }
            table { width: 100% !important; padding-right: 6px !important; box-sizing: border-box !important; }
            .signatures { margin-top: 24px; display: flex; justify-content: space-between; text-align: center; font-size: 10px; }
            .sig-line { border-top: 1px solid #000; width: 120px; padding-top: 4px; }
            @media print {
              html, body {
                margin: 0 !important;
                padding: 4px 18px 12px 8px !important;
                width: 275px !important;
                max-width: 100% !important;
                box-sizing: border-box !important;
                overflow-x: hidden !important;
              }
              .row, .flex.justify-between {
                display: flex !important;
                justify-content: space-between !important;
                padding-right: 8px !important;
                box-sizing: border-box !important;
              }
              table {
                width: 100% !important;
                padding-right: 6px !important;
                box-sizing: border-box !important;
              }
            }
          </style>
        </head>
        <body>
          ${htmlContent}
        </body>
      </html>
    `)
    frameDoc.close()

    setTimeout(() => {
      try {
        iframe?.contentWindow?.focus()
        iframe?.contentWindow?.print()
      } catch (err) {
        console.error('Error al imprimir ticket de lavandería:', err)
      }
    }, 250)
  }

  return (
    <div className="space-y-6 pb-12" data-accent="laundry">
      <LaundryTouchKeyboard />
      {/* HEADER PRINCIPAL */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-line pb-5">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-cyan-50 dark:bg-cyan-950/40 text-cyan-600 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800 flex items-center justify-center shrink-0 shadow-sm">
            <WashingMachine className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-ink tracking-tight">
                Lavandería y Autoservicio
              </h1>
              <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-300">
                Módulo Independiente
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700" title="El sistema de lavandería únicamente toma en cuenta las operaciones y registros realizados desde el día de hoy">
                <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                Operaciones desde hoy
              </span>
            </div>
            <p className="text-sm text-ink-soft mt-0.5">
              Sala de lavado en local, catálogo de insumos y órdenes de servicio por kilo o prenda.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw className="w-4 h-4 mr-1.5" /> Refrescar
          </Button>
          {canAdminLaundry && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingSupply({ category: 'detergente', unit: 'pieza', min_stock: 5 })
                  setShowSupplyModal(true)
                }}
              >
                <ShoppingBag className="w-4 h-4 mr-1.5" /> + Insumo
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openMachineModal()}
              >
                <Plus className="w-4 h-4 mr-1.5" /> Alta Lavadora
              </Button>
            </>
          )}
          {canManageLaundry && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openNewOrderModal(undefined, 'lavado')}
            >
              <Shirt className="w-4 h-4 mr-1.5" /> Servicio
            </Button>
          )}
          {canManageCash && (
            <>
              {!activeShift ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setShowOpenShiftModal(true)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm font-bold"
                >
                  <DollarSign className="w-4 h-4 mr-1.5" /> Iniciar Turno
                </Button>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Turno {activeShift.shiftName}: {activeShift.cashierName}</span>
                </div>
              )}

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowWithdrawalModal(true)}
                className="bg-amber-50 hover:bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 border border-amber-300 dark:border-amber-700 font-bold"
                title="Registrar salida o disposición de efectivo de la gaveta"
              >
                <ArrowUpRight className="w-4 h-4 mr-1.5 text-amber-600" /> Disposición de Efectivo
              </Button>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowLunchModal(true)}
                className="bg-orange-50 hover:bg-orange-100 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200 border border-orange-300 dark:border-orange-700 font-bold"
                title="Registrar pago de almuerzo con efectivo de caja"
              >
                <Utensils className="w-4 h-4 mr-1.5 text-orange-600" /> Pago Almuerzo
              </Button>

              <Button
                variant="primary"
                size="sm"
                onClick={openCloseShiftDialog}
                className="bg-rose-600 hover:bg-rose-700 text-white shadow-sm font-bold"
                title="Realizar arqueo o cierre de caja contemplando órdenes abiertas y pendientes de entregar"
              >
                <Receipt className="w-4 h-4 mr-1.5" /> Cerrar Caja / Corte
                {shiftCloseoutSummary.openUndeliveredOrders.length + shiftCloseoutSummary.openCycleAndSupplyTickets.length > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-white text-rose-800 text-[10px] font-black">
                    {shiftCloseoutSummary.openUndeliveredOrders.length + shiftCloseoutSummary.openCycleAndSupplyTickets.length} pend.
                  </span>
                )}
              </Button>
            </>
          )}

          {canManageLaundry && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => openStartCycleModal()}
              className="bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 text-white shadow-sm font-semibold"
            >
              <Play className="w-4 h-4 mr-1.5" /> Iniciar Ciclo Local
            </Button>
          )}
        </div>
      </div>

      {/* FEEDBACK ALERT */}
      {feedback && (
        <div
          className={`p-4 rounded-xl flex items-center gap-3 border transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span className="text-sm font-medium flex-1">{feedback.message}</span>
          <button onClick={() => setFeedback(null)} className="text-xs opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* BARRA PRINCIPAL DE NAVEGACIÓN (RESPETANDO PERMISOS DE ROL) */}
      <div className="bg-surface border border-line rounded-2xl p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setActiveTab('in_store')
              setStatusFilter('all')
            }}
            className={`flex-1 min-w-[130px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-2 border ${
              activeTab === 'in_store'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm font-bold'
                : 'bg-surface-muted/70 text-ink hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border-line-subtle'
            }`}
          >
            <Play className="w-4 h-4 shrink-0" />
            <span className="truncate">Sala de Lavado</span>
          </button>

          {canManageLaundry && (
            <button
              onClick={() => {
                setActiveTab('checkout')
                setStatusFilter('all')
                setTimeout(() => barcodeInputRef.current?.focus(), 100)
              }}
              className={`flex-1 min-w-[140px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
                activeTab === 'checkout'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-sm font-bold'
                  : 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 border-amber-300 dark:border-amber-800 font-bold'
              }`}
            >
              <Barcode className="w-4 h-4 shrink-0" />
              <span className="truncate">Área de Cobro</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                  activeTab === 'checkout'
                    ? 'bg-white text-amber-700'
                    : 'bg-amber-600 text-white'
                }`}
              >
                {payableTickets.filter((t) => t.paymentStatus !== 'paid').length}
              </span>
            </button>
          )}

          {canManageLaundry && (
            <button
              onClick={() => {
                setActiveTab('supplies')
                setStatusFilter('all')
              }}
              className={`flex-1 min-w-[130px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
                activeTab === 'supplies'
                  ? 'bg-purple-600 text-white border-purple-600 shadow-sm font-bold'
                  : 'bg-surface-muted/70 text-ink hover:bg-purple-50 dark:hover:bg-purple-950/30 border-line-subtle'
              }`}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span className="truncate">Insumos ({supplies.length})</span>
            </button>
          )}

          {canViewReports && (
            <button
              onClick={() => {
                setActiveTab('dashboard')
                setStatusFilter('all')
              }}
              className={`flex-1 min-w-[125px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-2 border ${
                activeTab === 'dashboard'
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                  : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="truncate">Dashboard</span>
            </button>
          )}

          {canAdminLaundry && (
            <button
              onClick={() => {
                setActiveTab('machines')
                setStatusFilter('all')
              }}
              className={`flex-1 min-w-[125px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
                activeTab === 'machines'
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                  : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
              }`}
            >
              <WashingMachine className="w-4 h-4 shrink-0" />
              <span className="truncate">Flotilla ({machines.length})</span>
            </button>
          )}

          <button
            onClick={() => {
              setActiveTab('orders')
              setStatusFilter('all')
            }}
            className={`flex-1 min-w-[130px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
              activeTab === 'orders'
                ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
            }`}
          >
            <Shirt className="w-4 h-4 shrink-0" />
            <span className="truncate">Servicios ({orders.length})</span>
          </button>

          {canAdminLaundry && (
            <button
              onClick={() => {
                setActiveTab('services')
                setStatusFilter('all')
              }}
              className={`flex-1 min-w-[125px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
                activeTab === 'services'
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                  : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
              }`}
            >
              <Tag className="w-4 h-4 shrink-0" />
              <span className="truncate">Tarifas ({services.length})</span>
            </button>
          )}

          <button
            onClick={() => {
              setActiveTab('customers')
              setStatusFilter('all')
            }}
            className={`flex-1 min-w-[125px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 border ${
              activeTab === 'customers'
                ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="truncate">Clientes ({customersList.length})</span>
          </button>

          {canViewReports && (
            <button
              onClick={() => {
                setActiveTab('reports')
                setStatusFilter('all')
                if (!reportData) loadReports()
              }}
              className={`flex-1 min-w-[125px] px-3 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-2 border ${
                activeTab === 'reports'
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm font-bold'
                  : 'bg-surface-muted/70 text-ink hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border-line-subtle'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate">Reporteador</span>
            </button>
          )}
        </div>
      </div>

      {/* =====================================================================
          TAB 0: DASHBOARD EJECUTIVO Y OPERATIVO
          ===================================================================== */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* TARJETAS EJECUTIVAS DEL DÍA Y MES */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border border-line shadow-sm bg-surface hover:border-emerald-500 transition-all">
              <CardBody className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                    Cobrado Hoy
                  </span>
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-2">
                  {money(dashboardData?.incomeToday || 0)}
                </div>
                <div className="text-[11px] text-ink-soft mt-1 flex items-center gap-1">
                  <span>Caja del día (rentas + servicios)</span>
                </div>
              </CardBody>
            </Card>

            <Card className="border border-line shadow-sm bg-surface hover:border-cyan-500 transition-all">
              <CardBody className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                    Ingresos del Mes
                  </span>
                  <div className="w-8 h-8 rounded-lg bg-cyan-100 dark:bg-cyan-950/60 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-cyan-600 dark:text-cyan-400 mt-2">
                  {money(dashboardData?.incomeMonth || 0)}
                </div>
                <div className="text-[11px] text-ink-soft mt-1">
                  Cobros acumulados en el mes
                </div>
              </CardBody>
            </Card>

            <Card className="border border-line shadow-sm bg-surface hover:border-amber-500 transition-all">
              <CardBody className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                    Cartera por Cobrar
                  </span>
                  <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-2">
                  {money(dashboardData?.pendingCollection || 0)}
                </div>
                <div className="text-[11px] text-ink-soft mt-1">
                  Saldos pendientes en rentas y órdenes
                </div>
              </CardBody>
            </Card>

            <Card className="border border-line shadow-sm bg-surface hover:border-blue-500 transition-all">
              <CardBody className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-soft uppercase tracking-wider">
                    Ocupación de Flotilla
                  </span>
                  <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                    <WashingMachine className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-ink mt-2">
                  {dashboardData?.stats.machines.occupancyRate || 0}%
                </div>
                <div className="w-full bg-surface-muted rounded-full h-1.5 mt-2 overflow-hidden border border-line-subtle">
                  <div
                    className="bg-blue-600 h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, dashboardData?.stats.machines.occupancyRate || 0)}%` }}
                  />
                </div>
                <div className="text-[11px] text-ink-soft mt-1 flex justify-between">
                  <span>{dashboardData?.stats.machines.rented || 0} rentadas</span>
                  <span>{dashboardData?.stats.machines.available || 0} disponibles</span>
                </div>
              </CardBody>
            </Card>
          </div>

          {/* GRID OPERATIVO: MONITOREO DE SALA Y COLA DE LAVANDERÍA */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ESTADO EN VIVO DE BAHÍAS EN SALA */}
            <Card className="border border-line shadow-sm bg-surface">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <WashingMachine className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="font-bold text-sm text-ink">Bahías en Operación en Local</h3>
                  <Badge tone={machines.filter((m) => m.status === 'rented').length ? 'info' : 'neutral'}>
                    {machines.filter((m) => m.status === 'rented').length} activas
                  </Badge>
                </div>
                <button
                  onClick={() => setActiveTab('in_store')}
                  className="text-xs text-emerald-600 hover:text-emerald-700 font-semibold"
                >
                  Ir al Monitor de Sala
                </button>
              </div>

              <div className="p-4 space-y-3">
                {machines.filter((m) => m.status === 'rented').length === 0 ? (
                  <div className="py-8 text-center text-xs text-ink-soft space-y-1">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
                    <p className="font-bold text-ink">Todas las bahías están disponibles</p>
                    <p className="text-[11px]">Presiona "Iniciar Ciclo Local" para asignar una lavadora a un cliente.</p>
                  </div>
                ) : (
                  machines
                    .filter((m) => m.status === 'rented')
                    .map((m) => {
                      const endsAt = m.current_cycle_ends_at ? new Date(m.current_cycle_ends_at) : null
                      const minsLeft = endsAt ? Math.round((endsAt.getTime() - currentTime) / 60000) : 0
                      const isFinished = endsAt ? endsAt.getTime() <= currentTime : true

                      return (
                        <div
                          key={m.id}
                          className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isFinished
                              ? 'bg-amber-50/40 border-amber-300 dark:bg-amber-950/20'
                              : 'bg-cyan-50/30 border-cyan-300 dark:bg-cyan-950/20'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-xs text-ink">{m.code}</span>
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-surface text-ink-soft border border-line">
                                {m.location_in_store || 'Bahía'}
                              </span>
                              {isFinished ? (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300 animate-pulse">
                                  ¡Listo!
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-300">
                                  Lavando (~{minsLeft} min)
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-medium text-ink truncate">
                              Cliente: <strong>{m.current_customer_name || 'En Local'}</strong>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openCycleSuppliesModal('active_cycle', m)}
                              className="text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold"
                            >
                              <ShoppingBag className="w-3.5 h-3.5 mr-1" /> Insumos
                            </Button>
                            <Button
                              variant={isFinished ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={() => handleFinishCycle(m)}
                              className={`text-xs font-bold ${
                                isFinished
                                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                  : 'text-rose-600 hover:bg-rose-50'
                              }`}
                            >
                              <StopCircle className="w-3.5 h-3.5 mr-1" />
                              {isFinished ? 'Liberar' : 'Terminar'}
                            </Button>
                          </div>
                        </div>
                      )
                    })
                )}
              </div>
            </Card>

            {/* ÓRDENES ACTIVAS EN PROCESO */}
            <Card data-tour="laundry-orders" className="border border-line shadow-sm bg-surface">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shirt className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="font-bold text-sm text-ink">Órdenes Activas de Lavandería</h3>
                  <Badge tone={dashboardData?.urgentOrders?.length ? 'info' : 'neutral'}>
                    {dashboardData?.urgentOrders?.length || 0}
                  </Badge>
                </div>
                <button
                  onClick={() => {
                    setActiveTab('orders')
                    setStatusFilter('all')
                  }}
                  className="text-xs text-indigo-600 hover:text-indigo-700 font-medium"
                >
                  Ver todas
                </button>
              </div>

              <div className="p-4 space-y-3">
                {(!dashboardData?.urgentOrders || dashboardData.urgentOrders.length === 0) ? (
                  <div className="py-8 text-center text-xs text-ink-soft">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
                    No hay órdenes pendientes en este momento.
                  </div>
                ) : (
                  dashboardData.urgentOrders.map((o) => {
                    const fullOrder = orders.find((item) => item.id === o.id)
                    return (
                      <div
                        key={o.id}
                        className="p-3 rounded-xl border border-line bg-surface-muted/50 hover:border-indigo-400 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-ink">{o.orderNumber}</span>
                            {o.status === 'ready' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                Listo p/ Entrega
                              </span>
                            )}
                            {o.status === 'washing' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                En Lavado
                              </span>
                            )}
                            {o.status === 'received' && (
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                                Recibida
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-medium text-ink truncate">
                            {o.customerName}
                          </div>
                          <div className="text-[11px] text-ink-soft flex items-center gap-3">
                            <span>Promesa: <strong>{o.promisedAt ? fmtDate(o.promisedAt) : 'N/A'}</strong></span>
                            <span>·</span>
                            <span>Total: {money(o.totalAmount)}</span>
                            {o.balanceDue > 0 && (
                              <span className="text-amber-600 font-semibold">
                                · Saldo: {money(o.balanceDue)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {fullOrder && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setPrintDoc({
                                  type: 'order',
                                  title: `Ticket de Orden ${fullOrder.order_number}`,
                                  data: fullOrder
                                })
                              }}
                              className="text-xs"
                              title="Imprimir ticket"
                            >
                              <Printer className="w-3.5 h-3.5 mr-1" /> Ticket
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setActiveTab('orders')
                              setSearchQuery(o.orderNumber)
                            }}
                            className="text-xs text-indigo-700 dark:text-indigo-300"
                          >
                            Gestionar
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </Card>
          </div>

          {/* ANALYTICS: SERVICIOS MÁS DEMANDADOS Y PARQUE DE LAVADORAS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* TOP SERVICIOS */}
            <Card className="border border-line shadow-sm bg-surface">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  <h3 className="font-bold text-sm text-ink">Servicios con Mayor Demanda</h3>
                </div>
                <button
                  onClick={() => setActiveTab('services')}
                  className="text-xs text-cyan-600 hover:text-cyan-700 font-medium"
                >
                  Ver catálogo
                </button>
              </div>

              <div className="p-4">
                {(!dashboardData?.topServices || dashboardData.topServices.length === 0) ? (
                  <div className="py-6 text-center text-xs text-ink-soft">
                    No hay histórico de servicios procesados aún.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dashboardData.topServices.map((srv, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 font-bold flex items-center justify-center text-[10px] shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-medium text-ink truncate">{srv.name}</span>
                        </div>
                        <div className="flex items-center gap-4 shrink-0 text-right">
                          <span className="text-ink-soft text-[11px]">
                            {srv.ordersCount} órdenes ({srv.totalQty} und)
                          </span>
                          <span className="font-bold text-ink">
                            {money(srv.totalAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            {/* ESTATUS DEL PARQUE DE LAVADORAS */}
            <Card className="border border-line shadow-sm bg-surface">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <WashingMachine className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="font-bold text-sm text-ink">Parque de Lavadoras en Flotilla</h3>
                </div>
                <button
                  onClick={() => setActiveTab('machines')}
                  className="text-xs text-blue-600 hover:text-blue-700 font-medium"
                >
                  Ver flotilla
                </button>
              </div>

              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                    <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                      {dashboardData?.stats.machines.available || 0}
                    </div>
                    <div className="text-[10px] text-ink-soft uppercase font-semibold mt-0.5">Disponibles</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                    <div className="text-xl font-bold text-blue-600 dark:text-blue-400">
                      {dashboardData?.stats.machines.rented || 0}
                    </div>
                    <div className="text-[10px] text-ink-soft uppercase font-semibold mt-0.5">En Renta</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                    <div className="text-xl font-bold text-amber-600 dark:text-amber-400">
                      {dashboardData?.stats.machines.maintenance || 0}
                    </div>
                    <div className="text-[10px] text-ink-soft uppercase font-semibold mt-0.5">Mantenimiento</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-line">
                    <div className="text-xl font-bold text-ink">
                      {dashboardData?.stats.machines.total || 0}
                    </div>
                    <div className="text-[10px] text-ink-soft uppercase font-semibold mt-0.5">Total Flotilla</div>
                  </div>
                </div>

                <div className="pt-2 border-t border-line-subtle flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => openStartCycleModal()}
                    className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    <Play className="w-3.5 h-3.5 mr-1" /> Iniciar Ciclo Local
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openNewOrderModal()}
                    className="text-xs"
                  >
                    <Shirt className="w-3.5 h-3.5 mr-1" /> Recepción de Ropa
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingCustomer({})
                      setShowCustomerModal(true)
                    }}
                    className="text-xs"
                  >
                    <Users className="w-3.5 h-3.5 mr-1" /> Alta Cliente
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActiveTab('reports')
                      loadReports()
                    }}
                    className="text-xs"
                  >
                    <FileText className="w-3.5 h-3.5 mr-1" /> Consultar Reportes
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB: SALA DE LAVADO EN LOCAL (IN-STORE CYCLES)
          ===================================================================== */}
      {activeTab === 'in_store' && (
        <div className="space-y-6">
          {/* HEADER DE SALA Y RESUMEN DE BAHÍAS */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-blue-500/10 border border-emerald-500/20">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                <h2 data-tour="laundry-machines" className="text-base font-bold text-ink flex items-center gap-2">
                  Monitor de Sala de Lavadoras y Secadoras In-Situ
                </h2>
              </div>
              <p className="text-xs text-ink-soft">
                Autoservicio y ciclos por turno en el local. Monitorea bahías activas, tiempos restantes y venta de insumos adjuntos.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                data-tour="laundry-supplies"
                onClick={() => setActiveTab('supplies')}
                className="text-xs"
              >
                <ShoppingBag className="w-3.5 h-3.5 mr-1 text-purple-600" /> Venta Insumos
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => openStartCycleModal()}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
              >
                <Play className="w-3.5 h-3.5 mr-1" /> + Iniciar Ciclo de Lavado
              </Button>
            </div>
          </div>

          {/* BARRA DE FILTRO POR TIPO DE MÁQUINA (TODAS / LAVADORAS / SECADORAS) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 bg-surface-muted rounded-xl border border-line-subtle">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setInStoreMachineTypeFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  inStoreMachineTypeFilter === 'all'
                    ? 'bg-ink text-surface shadow-xs'
                    : 'bg-surface text-ink-soft hover:text-ink'
                }`}
              >
                Todas las Bahías ({machines.length})
              </button>
              <button
                type="button"
                onClick={() => setInStoreMachineTypeFilter('lavadora')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  inStoreMachineTypeFilter === 'lavadora'
                    ? 'bg-cyan-600 text-white shadow-xs'
                    : 'bg-surface text-cyan-800 dark:text-cyan-300 hover:bg-cyan-50'
                }`}
              >
                <WashingMachine className="w-3.5 h-3.5" />
                Lavadoras ({machines.filter((m) => m.machine_type !== 'secadora').length})
              </button>
              <button
                type="button"
                onClick={() => setInStoreMachineTypeFilter('secadora')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                  inStoreMachineTypeFilter === 'secadora'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-surface text-amber-800 dark:text-amber-300 hover:bg-amber-50'
                }`}
              >
                <Wind className="w-3.5 h-3.5" />
                Secadoras ({machines.filter((m) => m.machine_type === 'secadora').length})
              </button>
            </div>

            <div className="text-[11px] text-ink-soft font-medium hidden sm:block">
              <span className="text-emerald-600 font-bold">{availableMachines.length}</span> libres ({availableWashers.length} lavadoras, {availableDryers.length} secadoras)
            </div>
          </div>

          {/* GRID DE BAHÍAS / ESTACIONES FÍSICAS */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredMachines.map((m) => {
              const isDryer = m.machine_type === 'secadora'
              const isAvailable = m.status === 'available'
              const isInCycle = m.status === 'rented'
              const isMaint = m.status === 'maintenance'

              const endsAt = m.current_cycle_ends_at ? new Date(m.current_cycle_ends_at) : null
              const minsLeft = endsAt ? Math.round((endsAt.getTime() - currentTime) / 60000) : 0
              const isCycleFinished = isInCycle && (endsAt ? endsAt.getTime() <= currentTime : true)

              return (
                <div
                  key={m.id}
                  className={`rounded-3xl transition-all duration-300 overflow-hidden flex flex-col justify-between border-2 shadow-md relative ${
                    isCycleFinished
                      ? 'bg-gradient-to-b from-amber-50 via-slate-100 to-amber-100/50 dark:from-zinc-900 dark:via-zinc-900 dark:to-amber-950/30 border-amber-400 ring-4 ring-amber-400/30 shadow-amber-500/20'
                      : isInCycle
                      ? isDryer
                        ? 'bg-gradient-to-b from-amber-50/80 via-slate-100 to-orange-100/40 dark:from-zinc-900 dark:via-zinc-900 dark:to-orange-950/30 border-amber-500 shadow-amber-500/10 ring-2 ring-amber-400/20'
                        : 'bg-gradient-to-b from-cyan-50/80 via-slate-100 to-cyan-100/40 dark:from-zinc-900 dark:via-zinc-900 dark:to-cyan-950/30 border-cyan-400 shadow-cyan-500/10 ring-2 ring-cyan-400/20'
                      : isAvailable
                      ? 'bg-gradient-to-b from-slate-50 via-slate-100 to-slate-200 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-950 border-emerald-400/60 dark:border-emerald-600/50 hover:border-emerald-500 hover:shadow-lg'
                      : 'bg-gradient-to-b from-slate-100 to-slate-200 dark:from-zinc-900 dark:to-zinc-950 border-line opacity-75'
                  }`}
                >
                  {/* PANEL DE CONTROL SUPERIOR DE LA MÁQUINA */}
                  <div className="p-3 bg-slate-200/90 dark:bg-zinc-800/90 border-b border-zinc-300 dark:border-zinc-700/80 flex items-center justify-between gap-2 shadow-inner">
                    {/* DISPENSADOR / ETIQUETA DE TIPO */}
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-surface/80 dark:bg-zinc-900/80 border border-zinc-300 dark:border-zinc-700 shadow-xs">
                      {isDryer ? (
                        <Wind
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isInCycle ? 'text-amber-500 animate-pulse' : 'text-amber-600'
                          }`}
                        />
                      ) : (
                        <WashingMachine
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isInCycle ? 'text-cyan-600 dark:text-cyan-400 animate-pulse' : 'text-ink-soft'
                          }`}
                        />
                      )}
                      <div className="flex flex-col">
                        <div className="flex items-center gap-1">
                          <span className="font-mono font-black text-xs text-ink leading-tight">{m.code}</span>
                          {isDryer && (
                            <span className="text-[8px] font-black uppercase px-1 py-0.2 rounded bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-200">
                              Secado
                            </span>
                          )}
                        </div>
                        <span className="text-[9px] uppercase tracking-wider text-ink-soft font-semibold">
                          {m.location_in_store || (isDryer ? 'Bahía Secado' : 'Bahía')}
                        </span>
                      </div>
                    </div>

                    {/* PERILLA GIRATORIA / DIAL SELECTOR DE PROGRAMAS */}
                    <div className="relative flex flex-col items-center">
                      <div
                        className={`w-8 h-8 rounded-full border-2 border-zinc-400 dark:border-zinc-600 shadow-md flex items-center justify-center bg-gradient-to-br from-zinc-100 to-zinc-300 dark:from-zinc-700 dark:to-zinc-800 ${
                          isInCycle ? 'rotate-45 transition-transform' : ''
                        }`}
                      >
                        {/* MUESCA SELECTORA DEL DIAL */}
                        <span
                          className={`w-1 h-2 rounded-full absolute -top-0.5 ${
                            isInCycle
                              ? isDryer
                                ? 'bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.8)]'
                                : 'bg-cyan-500 shadow-[0_0_6px_rgba(6,182,212,0.8)]'
                              : isAvailable
                              ? 'bg-emerald-500'
                              : 'bg-zinc-400'
                          }`}
                        />
                        <span className="w-2.5 h-2.5 rounded-full bg-zinc-300 dark:bg-zinc-600 border border-zinc-400 dark:border-zinc-500" />
                      </div>
                    </div>

                    {/* PANTALLA DIGITAL LED DE ESTADO */}
                    <div className="bg-zinc-950 border border-zinc-800 rounded px-2.5 py-1 min-w-[76px] text-right shadow-inner flex flex-col justify-center">
                      {isInCycle && !isCycleFinished && (
                        <>
                          <div
                            className={`font-mono font-black text-xs flex items-center justify-end gap-1 leading-none ${
                              isDryer ? 'text-amber-400' : 'text-cyan-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full animate-ping ${
                                isDryer ? 'bg-amber-400' : 'bg-cyan-400'
                              }`}
                            />
                            ~{minsLeft > 0 ? `${minsLeft}m` : '01m'}
                          </div>
                          <span
                            className={`text-[8px] font-mono tracking-widest uppercase mt-0.5 ${
                              isDryer ? 'text-amber-500/80' : 'text-cyan-500/80'
                            }`}
                          >
                            {isDryer ? 'SECANDO' : 'LAVANDO'}
                          </span>
                        </>
                      )}
                      {isCycleFinished && (
                        <>
                          <div className="font-mono font-black text-xs text-amber-400 animate-pulse leading-none">
                            LISTO
                          </div>
                          <span className="text-[8px] font-mono text-amber-500/80 tracking-widest uppercase mt-0.5">
                            FIN
                          </span>
                        </>
                      )}
                      {isAvailable && (
                        <>
                          <div className="font-mono font-black text-xs text-emerald-400 leading-none">
                            LIBRE
                          </div>
                          <span className="text-[8px] font-mono text-emerald-500/80 tracking-widest uppercase mt-0.5">
                            READY
                          </span>
                        </>
                      )}
                      {isMaint && (
                        <>
                          <div className="font-mono font-black text-xs text-zinc-400 leading-none">
                            PAUSA
                          </div>
                          <span className="text-[8px] font-mono text-zinc-500 tracking-widest uppercase mt-0.5">
                            MANT
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* CUERPO CENTRAL: ESCOTILLA / TAMBOR CIRCULAR DE LA MÁQUINA */}
                  <div className="p-4 flex flex-col items-center justify-center flex-1">
                    <div className="relative group">
                      {/* MANIJA DE LA PUERTA (LATCH) */}
                      <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-3 h-9 bg-gradient-to-r from-zinc-300 to-zinc-400 dark:from-zinc-600 dark:to-zinc-700 rounded-r-md border border-zinc-400 dark:border-zinc-500 shadow-md z-20 pointer-events-none" />

                      {/* ARO METÁLICO DE LA ESCOTILLA */}
                      <div
                        className={`w-40 h-40 sm:w-44 sm:h-44 rounded-full p-2.5 transition-all duration-300 shadow-2xl relative flex items-center justify-center ${
                          isCycleFinished
                            ? 'bg-gradient-to-tr from-amber-400 via-zinc-300 to-amber-200 dark:from-amber-600 dark:via-zinc-700 dark:to-amber-400 ring-4 ring-amber-400/40'
                            : isInCycle
                            ? isDryer
                              ? 'bg-gradient-to-tr from-amber-500 via-orange-300 to-amber-600 ring-4 ring-orange-400/40'
                              : 'bg-gradient-to-tr from-cyan-400 via-zinc-200 to-blue-300 dark:from-cyan-600 dark:via-zinc-700 dark:to-blue-500 ring-4 ring-cyan-400/30'
                            : isAvailable
                            ? 'bg-gradient-to-tr from-slate-300 via-zinc-200 to-slate-400 dark:from-zinc-700 dark:via-zinc-800 dark:to-zinc-700 ring-2 ring-emerald-400/30'
                            : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        {/* VIDRIO INTERIOR DE LA ESCOTILLA Y TAMBOR */}
                        <div
                          className={`w-full h-full rounded-full overflow-hidden relative flex flex-col items-center justify-center border-4 ${
                            isCycleFinished
                              ? 'border-amber-300/80 bg-gradient-to-b from-amber-950/80 via-zinc-950 to-amber-900/90 shadow-[inset_0_0_30px_rgba(245,158,11,0.6)]'
                              : isInCycle
                              ? isDryer
                                ? 'border-amber-400/80 bg-gradient-to-b from-orange-950/90 via-amber-950 to-orange-900/90 shadow-[inset_0_0_35px_rgba(245,158,11,0.7)]'
                                : 'border-cyan-300/80 bg-gradient-to-b from-blue-950/90 via-cyan-950 to-blue-900/90 shadow-[inset_0_0_35px_rgba(6,182,212,0.6)]'
                              : isAvailable
                              ? 'border-zinc-600/40 bg-gradient-to-b from-zinc-800 via-zinc-900 to-zinc-950 shadow-[inset_0_0_20px_rgba(0,0,0,0.8)]'
                              : 'border-zinc-700 bg-zinc-900'
                          }`}
                        >
                          {/* EFECTO DE LAVADO EN MOVIMIENTO (AGUA, ESPUMA Y PALAS DEL TAMBOR) */}
                          {isInCycle && !isCycleFinished && !isDryer && (
                            <>
                              <div className="absolute inset-2 rounded-full border-4 border-dashed border-cyan-400/40 animate-spin [animation-duration:2.5s] pointer-events-none" />
                              <div className="absolute inset-5 rounded-full border-2 border-dotted border-blue-300/30 animate-spin [animation-duration:4s] [animation-direction:reverse] pointer-events-none" />
                              <div className="absolute bottom-0 inset-x-0 h-1/2 bg-gradient-to-t from-cyan-500/50 via-blue-600/30 to-transparent pointer-events-none animate-pulse" />
                              <span className="absolute top-6 left-8 w-2.5 h-2.5 rounded-full bg-white/70 animate-ping [animation-duration:2s]" />
                              <span className="absolute bottom-7 right-8 w-2 h-2 rounded-full bg-cyan-200/80 animate-ping [animation-duration:1.5s]" />
                            </>
                          )}

                          {/* EFECTO DE SECADO EN MOVIMIENTO (CALOR, CORRIENTE DE AIRE CALIENTE) */}
                          {isInCycle && !isCycleFinished && isDryer && (
                            <>
                              <div className="absolute inset-2 rounded-full border-4 border-dashed border-amber-400/50 animate-spin [animation-duration:3s] pointer-events-none" />
                              <div className="absolute inset-5 rounded-full border-2 border-dotted border-orange-300/40 animate-spin [animation-duration:5s] [animation-direction:reverse] pointer-events-none" />
                              <div className="absolute inset-0 bg-gradient-to-t from-orange-500/40 via-amber-500/20 to-transparent pointer-events-none animate-pulse" />
                              <span className="absolute top-6 left-8 w-2.5 h-2.5 rounded-full bg-amber-200/80 animate-ping [animation-duration:2s]" />
                              <span className="absolute bottom-7 right-8 w-2 h-2 rounded-full bg-orange-300/80 animate-ping [animation-duration:1.5s]" />
                            </>
                          )}

                          {/* LUZ CÁLIDA CUANDO TERMINÓ EL CICLO */}
                          {isCycleFinished && (
                            <div className="absolute inset-0 bg-gradient-to-t from-amber-500/30 to-transparent pointer-events-none animate-pulse" />
                          )}

                          {/* TEXTURA DE TAMBOR METÁLICO EN REPOSO */}
                          {isAvailable && (
                            <div className="absolute inset-2 rounded-full border border-dashed border-zinc-700/50 pointer-events-none" />
                          )}

                          {/* REFLEJO CURVO DEL CRISTAL */}
                          <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/20 rounded-full pointer-events-none" />

                          {/* INFORMACIÓN DENTRO DE LA ESCOTILLA */}
                          <div className="relative z-10 text-center px-3 flex flex-col items-center">
                            <div className="font-mono font-black text-sm text-white drop-shadow-md tracking-wider">
                              {m.code}
                            </div>

                            {isInCycle && !isCycleFinished && (
                              <div className="space-y-0.5 mt-0.5">
                                <div
                                  className={`text-[11px] font-bold truncate max-w-[120px] drop-shadow ${
                                    isDryer ? 'text-amber-200' : 'text-cyan-200'
                                  }`}
                                >
                                  {m.current_customer_name || 'En Ciclo'}
                                </div>
                                <div
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-white font-mono text-[10px] font-bold shadow-sm ${
                                    isDryer ? 'bg-amber-600/90' : 'bg-cyan-500/80'
                                  }`}
                                >
                                  <Timer className="w-3 h-3 animate-spin" />{' '}
                                  {minsLeft > 0 ? `${minsLeft} min` : 'Finalizando'}
                                </div>
                              </div>
                            )}

                            {isCycleFinished && (
                              <div className="space-y-0.5 mt-0.5">
                                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black text-[10px] animate-bounce inline-block shadow">
                                  {isDryer ? '¡SECADO LISTO!' : '¡CICLO LISTO!'}
                                </span>
                                <div className="text-[10px] font-semibold text-amber-200 truncate max-w-[120px]">
                                  {m.current_customer_name}
                                </div>
                              </div>
                            )}

                            {isAvailable && (
                              <div className="space-y-0.5 mt-0.5">
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold border border-emerald-500/40">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Disponible
                                </div>
                                <div className="text-[10px] text-zinc-400 font-medium">
                                  {m.capacity_kg} kg · {m.brand}
                                </div>
                              </div>
                            )}

                            {isMaint && (
                              <div className="space-y-0.5 mt-0.5">
                                <span className="px-2 py-0.5 rounded-full bg-zinc-700 text-zinc-300 font-bold text-[10px]">
                                  Mantenimiento
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* PARTE INFERIOR / ZÓCALO Y BOTONES */}
                  <div className="p-3 bg-surface-muted/90 dark:bg-zinc-800/60 border-t border-zinc-200 dark:border-zinc-800 rounded-b-[22px] space-y-2">
                    {/* FILTRO DE DESAGÜE MOCKUP & DETALLES */}
                    <div className="flex items-center justify-between text-[11px] text-ink-soft px-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded-full border border-zinc-400 dark:border-zinc-600 bg-surface shadow-inner flex items-center justify-center text-[8px] font-mono text-zinc-500 font-bold"
                          title="Filtro de Desagüe"
                        >
                          ◎
                        </span>
                        <span className="text-xs font-semibold text-ink">
                          {isAvailable
                            ? `${money(m.rental_price_cycle || 45)} / 45m`
                            : `${m.brand} ${m.model || ''}`}
                        </span>
                      </div>
                      {endsAt && isInCycle && (
                        <span className="font-mono text-[10px] text-ink-soft">
                          Fin: {endsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>

                    {/* BOTONES DE ACCIÓN */}
                    <div className="flex items-center gap-2">
                      {isAvailable && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openStartCycleModal(m)}
                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 shadow-sm"
                        >
                          <Play className="w-3.5 h-3.5 mr-1.5" /> Iniciar Ciclo
                        </Button>
                      )}

                      {isInCycle && (
                        <div className="w-full space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            {/* BOTÓN INSUMOS (SOLICITADO POR EL USUARIO MIENTRAS ESTÁ EN USO) */}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openCycleSuppliesModal('active_cycle', m)}
                              className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex-1 shadow-sm"
                              title="Venta de insumos para este ciclo"
                            >
                              <ShoppingBag className="w-3.5 h-3.5 mr-1" /> Insumos
                            </Button>

                            {/* BOTÓN FINALIZAR / LIBERAR */}
                            <Button
                              variant={isCycleFinished ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={() => handleFinishCycle(m)}
                              className={`flex-1 text-xs font-bold ${
                                isCycleFinished
                                  ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm'
                                  : 'text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                              }`}
                            >
                              <StopCircle className="w-3.5 h-3.5 mr-1" />
                              {isCycleFinished ? 'Retirar Ropa' : 'Terminar'}
                            </Button>
                          </div>

                          {/* ACCESO DIRECTO A ÁREA DE COBRO POR CÓDIGO DE BARRAS INDISTINTAMENTE DEL ESTATUS */}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openTicketInCheckout(m.code)}
                            className="w-full text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-400/50"
                          >
                            <Barcode className="w-3.5 h-3.5 mr-1" /> Cobrar / Ver Ticket en Caja
                          </Button>
                        </div>
                      )}

                      {isMaint && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingMachine(m)
                            setShowMachineModal(true)
                          }}
                          className="w-full text-xs"
                        >
                          <Edit2 className="w-3.5 h-3.5 mr-1" /> Editar Bahía
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* HISTÓRICO DE CICLOS EN SALA (IN-STORE) */}
          <Card className="border border-line shadow-sm bg-surface">
            <TableToolbar
              title="Historial de Ciclos en Local"
              count={rentals.filter((r) => r.service_mode === 'in_store').length}
              countLabel="ciclos registrados"
              icon={<Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
              groupBy={rentalGroupBy}
              onGroupByChange={changeRentalGroupBy}
              groupOptions={RENTAL_GROUP_OPTIONS}
            />

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted text-ink-soft border-b border-line uppercase text-[10px]">
                  <tr>
                    <th className="p-3 data-cell-primary">Ticket / Código</th>
                    <th className="p-3">Bahía / Máquina</th>
                    <th className="p-3">Cliente</th>
                    <th className="p-3 text-center data-cell-num">Duración</th>
                    <th className="p-3 text-right data-cell-num">Renta Ciclo</th>
                    <th className="p-3 text-right data-cell-num">Insumos Adjuntos</th>
                    <th className="p-3 text-right data-cell-num">Total</th>
                    <th className="p-3 text-center">Estatus Ciclo</th>
                    <th className="p-3 text-center">Estatus Cobro</th>
                    <th className="p-3 text-right data-cell-actions">Acciones / Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle text-ink">
                  {rentalGroupedRows.map((row) => {
                    if (row.kind === 'group') {
                      return (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={10}
                          onToggle={() => toggleRentalGroup(row.key)}
                          sumLabel="Total"
                        />
                      )
                    }
                    const r = row.row
                    const code = r.ticket_number || r.rental_number
                    const isPaid = r.payment_status === 'paid' && r.paid_amount >= r.total_amount
                    return (
                        <tr key={r.id} className="hover:bg-surface-muted/40">
                          <td className="p-3 font-mono font-bold text-cyan-700 dark:text-cyan-300 data-cell-primary">
                            {code}
                            {r.ticket_number && r.rental_number !== r.ticket_number && (
                              <span className="block text-[9px] text-ink-soft font-normal">{r.rental_number}</span>
                            )}
                          </td>
                          <td className="p-3 font-medium">
                            {r.machine_code} - {r.machine_brand}
                          </td>
                          <td className="p-3">{r.customer_name}</td>
                          <td className="p-3 text-center font-mono data-cell-num">
                            {r.cycle_duration_minutes || 45} min
                          </td>
                          <td className="p-3 text-right data-cell-num">{money(r.rental_amount)}</td>
                          <td className="p-3 text-right text-purple-600 dark:text-purple-400 font-semibold data-cell-num">
                            {money(r.supplies_amount || 0)}
                          </td>
                          <td className="p-3 text-right font-bold text-ink data-cell-num">
                            {money(r.total_amount)}
                          </td>
                          <td className="p-3 text-center">
                            {r.rental_status === 'cancelled' ? (
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300">
                                Anulado
                              </span>
                            ) : r.rental_status === 'active' ? (
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-300">
                                En Curso
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300">
                                Completado
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-center">
                            {isPaid ? (
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                                V Pagado
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300 animate-pulse">
                                Por Cobrar
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-right data-cell-actions">
                            <div className="flex items-center justify-end gap-1.5">
                              {!isPaid && r.rental_status !== 'cancelled' && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => openTicketInCheckout(code)}
                                  className="text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold"
                                >
                                  <Barcode className="w-3.5 h-3.5 mr-1" /> Cobrar
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={async () => {
                                  const full = await window.posApi.laundry.ticketLookup({ tenantId, barcode: code })
                                  if (full) {
                                    printTicketFromCheckout(full)
                                  } else {
                                    setPrintDoc({
                                      type: 'cycle',
                                      title: `Ticket de Turno - ${code}`,
                                      data: {
                                        rentalNumber: code,
                                        ticketNumber: code,
                                        machineCode: r.machine_code,
                                        machineBrand: r.machine_brand,
                                        locationInStore: 'Sala de Máquinas',
                                        customerName: r.customer_name,
                                        customerPhone: r.customer_phone || '',
                                        durationMinutes: r.cycle_duration_minutes || 45,
                                        endsAt: r.end_date,
                                        rentalAmount: r.rental_amount,
                                        supplies: [],
                                        totalAmount: r.total_amount,
                                        paidAmount: r.paid_amount,
                                        paymentStatus: r.payment_status,
                                        paymentMethod: r.payment_method || 'cash',
                                        createdAt: r.created_at
                                      }
                                    })
                                  }
                                }}
                                className="text-xs"
                              >
                                <Printer className="w-3.5 h-3.5 mr-1" /> Ticket
                              </Button>
                              {canAdminLaundry && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => handleOpenChangePayment(code)}
                                  className="text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 p-1.5"
                                  title="Cambiar método de pago (Admin)"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                </Button>
                              )}
                              {canAdminLaundry && r.rental_status !== 'cancelled' && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => handleOpenCancelTicket(code)}
                                  className="text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-900 p-1.5"
                                  title="Anular ticket / ciclo (Admin) - Se asienta en el arqueo"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                    )
                  })}
                  {rentals.filter((r) => r.service_mode === 'in_store').length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-ink-soft text-xs">
                        Aún no hay ciclos en sala registrados hoy. Presiona "+ Iniciar Ciclo de Lavado" para comenzar.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB: ÁREA DE COBRO POR CÓDIGO DE BARRAS (LAVADO INDIVIDUAL/GRUPO + INSUMOS + ÓRDENES)
          ===================================================================== */}
      {activeTab === 'checkout' && (
        <div className="space-y-6">
          {/* CABECERA Y LECTOR DE CÓDIGO DE BARRAS */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-cyan-500/15 border-2 border-amber-500/40 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shadow-sm">
                    <Barcode className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 data-tour="laundry-checkout" className="text-base font-black text-ink flex items-center gap-2">
                      Área de Cobro de Tickets por Código de Barras
                      <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                        Cobro Unificado Indistintamente del Estatus
                      </span>
                    </h2>
                    <p className="text-xs text-ink-soft">
                      Escanea el código de barras impreso en el ticket de lavado (individual o en grupo), insumos u orden de servicio para cobrar en cualquier momento (en lavado o al terminar).
                    </p>
                  </div>
                </div>
              </div>

              {/* INPUT DE ESCÁNER DE CÓDIGO DE BARRAS */}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  handleScanBarcode()
                }}
                className="flex items-center gap-2 w-full lg:w-[460px]"
              >
                <div className="relative flex-1">
                  <ScanLine className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-amber-600 animate-pulse" />
                  <input
                    ref={barcodeInputRef}
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value.toUpperCase())}
                    placeholder="Escanea el código de barras (ej. CIC-2026-0001, INS-..., LAV-...)"
                    autoFocus
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono font-bold rounded-xl border-2 border-amber-500 bg-surface text-ink placeholder:text-ink-muted focus:outline-none focus:ring-4 focus:ring-amber-500/20"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={loading}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-4 py-2.5 shrink-0 shadow-sm"
                >
                  <Barcode className="w-4 h-4 mr-1.5" /> Leer Ticket
                </Button>
              </form>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* COLUMNA IZQUIERDA (5 COLS): COLA DE TICKETS PENDIENTES DE PAGO (INDISTINTAMENTE DEL ESTATUS) */}
            <div className="lg:col-span-5 space-y-4">
              <Card className="border border-line shadow-sm bg-surface">
                <div className="p-4 border-b border-line flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-amber-600" />
                    <h3 className="font-bold text-sm text-ink">Tickets Emitidos</h3>
                    <Badge tone="warning">
                      {payableTickets.filter((t) => t.paymentStatus !== 'paid').length} por cobrar
                    </Badge>
                  </div>

                  <div className="flex items-center gap-1 bg-surface-muted p-1 rounded-lg border border-line-subtle">
                    <button
                      type="button"
                      onClick={() => setPayableStatusFilter('pending_only')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all ${
                        payableStatusFilter === 'pending_only'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      Pendientes ({payableTickets.filter((t) => t.paymentStatus !== 'paid').length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayableStatusFilter('all')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all ${
                        payableStatusFilter === 'all'
                          ? 'bg-ink text-surface shadow-xs'
                          : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      Todos ({payableTickets.length})
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-line-subtle max-h-[620px] overflow-y-auto">
                  {payableTickets
                    .filter((t) => (payableStatusFilter === 'pending_only' ? t.paymentStatus !== 'paid' : true))
                    .map((t) => {
                      const isSelected = scannedTicket?.barcode === t.barcode
                      const isPaid = t.paymentStatus === 'paid'
                      return (
                        <div
                          key={t.barcode}
                          onClick={() => handleScanBarcode(t.barcode)}
                          className={`p-3.5 cursor-pointer transition-all flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'bg-amber-50/80 dark:bg-amber-950/30 border-l-4 border-l-amber-500'
                              : 'hover:bg-surface-muted/60'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-black text-xs text-ink px-2 py-0.5 rounded bg-surface-muted border border-line">
                                {t.barcode}
                              </span>
                              <span
                                className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                                  t.operationalStatus === 'active' || t.operationalStatus === 'washing'
                                    ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {t.operationalStatusLabel}
                              </span>
                              {isPaid ? (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                  ✓ Pagado
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                  Pendiente de Pago
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-bold text-ink truncate">
                              {t.customerName}
                            </div>

                            <div className="text-[11px] text-ink-soft flex flex-wrap items-center gap-2">
                              {t.machines.length > 0 && (
                                <span>
                                  {t.machines.length === 1
                                    ? `Lavado Ind.: ${t.machines[0].code}`
                                    : `Grupo (${t.machines.length} equipos): ${t.machines.map((m) => m.code).join(', ')}`}
                                </span>
                              )}
                              {t.supplies.length > 0 && (
                                <span className="text-purple-600 dark:text-purple-400 font-semibold">
                                  + {t.supplies.reduce((acc, s) => acc + s.quantity, 0)} insumo(s)
                                </span>
                              )}
                              {t.orderItems.length > 0 && (
                                <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                  {t.orderItems.length} servicio(s)
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-[10px] text-ink-soft">
                              {isPaid ? 'Total Pagado' : 'Por Cobrar'}
                            </div>
                            <div
                              className={`text-sm font-black ${
                                isPaid ? 'text-emerald-600' : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {money(isPaid ? t.totalAmount : t.balanceDue)}
                            </div>
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <span className="text-[10px] text-cyan-600 font-semibold">Seleccionar →</span>
                              {canAdminLaundry && (
                                <button
                                  type="button"
                                  title="Anular ticket completo (Admin)"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenCancelTicket(t.barcode)
                                  }}
                                  className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}

                  {payableTickets.filter((t) => (payableStatusFilter === 'pending_only' ? t.paymentStatus !== 'paid' : true)).length === 0 && (
                    <div className="p-8 text-center text-xs text-ink-soft space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto opacity-80" />
                      <div className="font-bold text-ink">No hay tickets pendientes de cobro</div>
                      <p className="text-[11px]">
                        Escanea cualquier ticket con el lector de código de barras o inicia un nuevo ciclo en Sala de Lavado.
                      </p>
                    </div>
                  )}
                </div>
              </Card>
            </div>

            {/* COLUMNA DERECHA (7 COLS): VISOR DEL TICKET ESCANEADO Y CAJA LIQUIDADORA */}
            <div className="lg:col-span-7 space-y-4">
              {!scannedTicket ? (
                <Card className="border-2 border-dashed border-line bg-surface/60">
                  <CardBody className="p-12 text-center space-y-3">
                    <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                      <Barcode className="w-9 h-9" />
                    </div>
                    <h3 className="text-base font-bold text-ink">
                      Esperando Lectura de Código de Barras
                    </h3>
                    <p className="text-xs text-ink-soft max-w-md mx-auto">
                      Pasa el ticket impreso por el lector de código de barras o selecciona un ticket de la lista izquierda para ver el desglose de lavado (individual o en grupo) junto con los insumos y realizar el cobro.
                    </p>
                  </CardBody>
                </Card>
              ) : (
                <Card className="border-2 border-amber-500/50 shadow-md bg-surface overflow-hidden">
                  {/* ENCABEZADO DEL TICKET LEÍDO */}
                  <div className="p-4 bg-surface-muted border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-base text-ink">{scannedTicket.barcode}</span>
                        <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200">
                          Estatus Operativo: {scannedTicket.operationalStatusLabel}
                        </span>
                        {scannedTicket.paymentStatus === 'paid' ? (
                          <span className="px-2.5 py-0.5 text-xs font-black rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
                            ✓ TICKET PAGADO
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 text-xs font-black rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-200 animate-pulse">
                            ⚠ PENDIENTE DE PAGO
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-ink-soft">
                        Cliente: <strong className="text-ink">{scannedTicket.customerName}</strong>
                        {scannedTicket.customerPhone ? ` · Tel: ${scannedTicket.customerPhone}` : ''} · Emitido:{' '}
                        {new Date(scannedTicket.createdAt).toLocaleString('es-MX')}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canAdminLaundry && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setTargetTicketToChangePayment(scannedTicket)
                              setNewPaymentMethodChoice((scannedTicket.paymentMethod as any) || 'cash')
                              setChangePaymentMethodReason('')
                              setShowChangePaymentMethodModal(true)
                            }}
                            className="text-xs font-bold border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            title="Cambiar método de pago del ticket (Admin)"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5 mr-1 text-amber-600" /> Método Pago ({scannedTicket.paymentMethod?.toUpperCase() || 'EFECTIVO'})
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setTargetTicketToCancel(scannedTicket)
                              setCancelTicketReason('')
                              setShowCancelTicketModal(true)
                            }}
                            className="text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
                            title="Anular ticket completo (Admin) - Se asienta en el arqueo y libera equipos"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" /> Anular Ticket
                          </Button>
                        </>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => printTicketFromCheckout(scannedTicket)}
                        className="text-xs font-bold"
                      >
                        <Printer className="w-3.5 h-3.5 mr-1.5" /> Reimprimir Ticket
                      </Button>
                    </div>
                  </div>

                  <div className="p-4 space-y-5">
                    {/* 1. DESGLOSE DE LAVADO INDIVIDUAL O DE GRUPO */}
                    {scannedTicket.machines.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-ink">
                          <span className="flex items-center gap-1.5">
                            <WashingMachine className="w-4 h-4 text-cyan-600" />
                            {scannedTicket.machines.length === 1
                              ? 'Lavado / Secado Individual en este Ticket (1 equipo)'
                              : `Lavado / Secado en Grupo en este Ticket (${scannedTicket.machines.length} equipos)`}
                          </span>
                          <span>Subtotal Equipos: {money(scannedTicket.rentalsSubtotal)}</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {scannedTicket.machines.map((m) => (
                            <div
                              key={m.rentalId}
                              className="p-3 rounded-xl border border-line bg-surface-muted/40 flex items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5">
                                <div className="font-bold text-xs text-ink flex items-center gap-1.5">
                                  <span className="font-mono">{m.code}</span>
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300 capitalize">
                                    {m.machineType === 'secadora' ? 'Secadora' : 'Lavadora'} · {m.capacityKg}kg
                                  </span>
                                </div>
                                <div className="text-[11px] text-ink-soft">
                                  {m.locationInStore} · Ciclo {m.durationMinutes} min ·{' '}
                                  <strong className={m.rentalStatus === 'active' ? 'text-cyan-600' : 'text-emerald-600'}>
                                    {m.rentalStatus === 'active' ? 'Lavando ahora' : 'Ciclo terminado'}
                                  </strong>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="font-black text-sm text-ink">{money(m.rentalAmount)}</div>
                                {canAdminLaundry && scannedTicket.machines.length > 1 && (
                                  <Button
                                    variant="danger"
                                    size="xs"
                                    onClick={() => {
                                      setTargetItemToCancel({
                                        ticketBarcode: scannedTicket.barcode,
                                        itemType: 'machine_item',
                                        itemId: m.rentalId,
                                        description: `Renta máquina ${m.code} (${m.durationMinutes} min)`,
                                        amount: m.rentalAmount
                                      })
                                      setCancelItemReason('')
                                      setShowCancelItemModal(true)
                                    }}
                                    title="Eliminar esta bahía del grupo (Admin)"
                                    className="p-1 h-6 w-6 flex items-center justify-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 2. DESGLOSE DE ÓRDENES DE SERVICIO (SI ES UN TICKET LAV-...) */}
                    {scannedTicket.orderItems.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-ink">
                          <span className="flex items-center gap-1.5">
                            <Shirt className="w-4 h-4 text-indigo-600" />
                            Servicios de Lavandería en Orden
                          </span>
                          <span>Subtotal Servicios: {money(scannedTicket.servicesSubtotal)}</span>
                        </div>
                        <div className="border border-line rounded-xl divide-y divide-line-subtle text-xs">
                          {scannedTicket.orderItems.map((it) => (
                            <div key={it.id} className="p-2.5 flex justify-between items-center">
                              <span>
                                <strong>{it.quantity}x</strong> {it.description} ({money(it.unitPrice)} c/u)
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="font-bold">{money(it.subtotal)}</span>
                                {canAdminLaundry && (
                                  <Button
                                    variant="danger"
                                    size="xs"
                                    onClick={() => {
                                      setTargetItemToCancel({
                                        ticketBarcode: scannedTicket.barcode,
                                        itemType: 'order_item',
                                        itemId: it.id,
                                        description: it.description,
                                        amount: it.subtotal
                                      })
                                      setCancelItemReason('')
                                      setShowCancelItemModal(true)
                                    }}
                                    title="Eliminar partida de la orden (Admin)"
                                    className="p-1 h-6 w-6 flex items-center justify-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 3. DESGLOSE DE VENTA DE INSUMOS CONJUNTA + AGREGAR INSUMOS EN CAJA */}
                    <div className="space-y-2.5 pt-2 border-t border-line-subtle">
                      <div className="flex items-center justify-between text-xs font-bold text-ink">
                        <span className="flex items-center gap-1.5">
                          <ShoppingBag className="w-4 h-4 text-purple-600" />
                          Insumos en este Ticket (Iniciales + Agregados en Ciclo)
                        </span>
                        <span className="text-purple-700 dark:text-purple-300">
                          Subtotal Insumos:{' '}
                          {money(
                            scannedTicket.suppliesSubtotal +
                              checkoutExtraSupplies.reduce((sum, it) => sum + it.quantity * it.supply.sale_price, 0)
                          )}
                        </span>
                      </div>

                      {scannedTicket.supplies.length === 0 && checkoutExtraSupplies.length === 0 ? (
                        <div className="p-2.5 rounded-lg bg-surface-muted text-[11px] text-ink-soft">
                          Este ticket no tiene insumos registrados aún. Puedes agregar jabón, suavizante, bolsas o ganchos aquí mismo antes de cobrar:
                        </div>
                      ) : (
                        <div className="border border-purple-200 dark:border-purple-800/60 bg-purple-50/30 dark:bg-purple-950/15 rounded-xl divide-y divide-purple-200/60 dark:divide-purple-800/40 text-xs">
                          {scannedTicket.supplies.map((s, idx) => (
                            <div key={idx} className="p-2.5 flex justify-between items-center">
                              <div>
                                <strong>{s.quantity}x</strong> {s.description}{' '}
                                <span className="text-[10px] text-ink-soft">({money(s.unitPrice)} c/u)</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold">{money(s.subtotal)}</span>
                                {canAdminLaundry && (
                                  <Button
                                    variant="danger"
                                    size="xs"
                                    onClick={() => {
                                      setTargetItemToCancel({
                                        ticketBarcode: scannedTicket.barcode,
                                        itemType: 'supply_item',
                                        itemId: (s as any).id || s.supplyId,
                                        description: s.description,
                                        amount: s.subtotal
                                      })
                                      setCancelItemReason('')
                                      setShowCancelItemModal(true)
                                    }}
                                    title="Eliminar partida de insumo (Admin)"
                                    className="p-1 h-6 w-6 flex items-center justify-center rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                          {checkoutExtraSupplies.map((extra) => (
                            <div
                              key={extra.supply.id}
                              className="p-2.5 flex justify-between items-center bg-purple-100/50 dark:bg-purple-900/30"
                            >
                              <div className="flex items-center gap-2">
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-600 text-white">
                                  + En Caja
                                </span>
                                <span>
                                  <strong>{extra.quantity}x</strong> {extra.supply.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold">
                                  {money(extra.quantity * extra.supply.sale_price)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => decrementExtraSupplyInCheckout(extra.supply.id)}
                                  className="px-1.5 py-0.5 rounded bg-surface border border-line text-xs font-bold"
                                >
                                  -
                                </button>
                                <button
                                  type="button"
                                  onClick={() => addExtraSupplyInCheckout(extra.supply)}
                                  className="px-1.5 py-0.5 rounded bg-purple-600 text-white text-xs font-bold"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* SELECTOR RÁPIDO PARA SUMAR INSUMOS AL MOMENTO DEL COBRO */}
                      {scannedTicket.paymentStatus !== 'paid' && supplies.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-ink-soft">
                            + Agregar Insumo Rápido al Cobrar (Jabón, Suavizante, Bolsas, Ganchos):
                          </div>
                          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                            {supplies.slice(0, 8).map((sup) => (
                              <button
                                key={sup.id}
                                type="button"
                                onClick={() => addExtraSupplyInCheckout(sup)}
                                className="px-2.5 py-1.5 rounded-lg border border-purple-300 dark:border-purple-800 bg-surface hover:bg-purple-50 dark:hover:bg-purple-950/40 text-[11px] font-semibold text-ink flex items-center gap-1.5 shrink-0 transition-all"
                              >
                                <Plus className="w-3 h-3 text-purple-600" />
                                <span>{sup.name}</span>
                                <span className="font-bold text-purple-600">({money(sup.sale_price)})</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 4. PANEL DE LIQUIDACIÓN Y CAJA */}
                    {(() => {
                      const extraTotal = checkoutExtraSupplies.reduce(
                        (sum, it) => sum + it.quantity * it.supply.sale_price,
                        0
                      )
                      const grandTotal = scannedTicket.totalAmount + extraTotal
                      const balanceToPay = scannedTicket.balanceDue + extraTotal
                      const cashTendered = parseFloat(checkoutCashReceived || '0')
                      const changeDue =
                        checkoutPaymentMethod === 'cash' ? Math.max(0, cashTendered - balanceToPay) : 0

                      return (
                        <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 to-zinc-900 text-white space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-700 pb-3">
                            <div>
                              <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                                Resumen de Cuenta del Ticket {scannedTicket.barcode}
                              </div>
                              <div className="text-xs text-zinc-300 mt-0.5">
                                Lavado: {money(scannedTicket.rentalsSubtotal + scannedTicket.servicesSubtotal)} + Insumos:{' '}
                                {money(scannedTicket.suppliesSubtotal + extraTotal)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] uppercase text-amber-400 font-bold">
                                {scannedTicket.paymentStatus === 'paid' && extraTotal === 0
                                  ? 'Total Liquidado'
                                  : 'Total a Cobrar en Caja'}
                              </div>
                              <div className="text-2xl font-black text-emerald-400">
                                {money(
                                  scannedTicket.paymentStatus === 'paid' && extraTotal === 0
                                    ? grandTotal
                                    : balanceToPay
                                )}
                              </div>
                            </div>
                          </div>

                          {scannedTicket.paymentStatus === 'paid' && extraTotal === 0 ? (
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
                                <CheckCircle2 className="w-5 h-5" />
                                Este ticket ya se encuentra pagado y liquidado ({scannedTicket.operationalStatusLabel}).
                              </div>
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => printTicketFromCheckout(scannedTicket)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                              >
                                <Printer className="w-4 h-4 mr-1.5" /> Imprimir Comprobante Pagado
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                <div>
                                  <label className="text-[11px] text-zinc-300 font-semibold block mb-1">
                                    Método de Pago
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    {(['cash', 'card', 'transfer'] as const).map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => setCheckoutPaymentMethod(m)}
                                        className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-bold capitalize border transition-all ${
                                          checkoutPaymentMethod === m
                                            ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-sm'
                                            : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                                        }`}
                                      >
                                        {m === 'cash' ? 'Efectivo' : m === 'card' ? 'Tarjeta' : 'Transf.'}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {checkoutPaymentMethod === 'cash' && (
                                  <div>
                                    <label className="text-[11px] text-zinc-300 font-semibold block mb-1">
                                      Efectivo Recibido ($)
                                    </label>
                                    <input
                                      type="number"
                                      step="1"
                                      value={checkoutCashReceived}
                                      onChange={(e) => setCheckoutCashReceived(e.target.value)}
                                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-800 border border-zinc-600 text-white font-mono font-bold text-sm focus:outline-none focus:border-amber-400"
                                    />
                                  </div>
                                )}

                                {checkoutPaymentMethod === 'cash' && (
                                  <div className="p-2 rounded-lg bg-zinc-800/90 border border-zinc-700 text-right">
                                    <span className="text-[10px] text-zinc-400 block">Cambio a Devolver:</span>
                                    <span className="text-base font-mono font-black text-amber-400">
                                      {money(changeDue)}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {checkoutPaymentMethod === 'cash' && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] text-zinc-400 mr-1">Billetes rápidos:</span>
                                  {[balanceToPay, 50, 100, 200, 500].map((amt, i) => (
                                    <button
                                      key={i}
                                      type="button"
                                      onClick={() => setCheckoutCashReceived(String(amt))}
                                      className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-mono font-bold text-zinc-200"
                                    >
                                      {i === 0 ? `Exacto (${money(amt)})` : `$${amt}`}
                                    </button>
                                  ))}
                                </div>
                              )}

                              <div className="flex justify-end pt-2">
                                <Button
                                  variant="primary"
                                  onClick={handlePayScannedTicket}
                                  disabled={processingTicketPay}
                                  className="w-full sm:w-auto bg-emerald-500 hover:bg-emerald-600 text-zinc-950 font-black text-sm px-6 py-2.5 shadow-lg"
                                >
                                  <CheckCircle2 className="w-4 h-4 mr-2" />
                                  {processingTicketPay
                                    ? 'Procesando Cobro...'
                                    : `Cobrar ${money(balanceToPay)} y Emitir Recibo Pagado`}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB: VENTA DE INSUMOS (GANCHOS, PERCHAS, BOLSAS NEGRAS, JABÓN ORIENTAL)
          ===================================================================== */}
      {activeTab === 'supplies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* CATÁLOGO DE INSUMOS (8 COLS) */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-surface border border-line">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-purple-600" /> Catálogo de Insumos para Mostrador
                </h2>
                <p className="text-xs text-ink-soft">
                  Jabón Oriental en barra, bolsas negras, ganchos/perchas de alambre y plástico, detergentes y suavizantes.
                </p>
              </div>

              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingSupply({ category: 'detergente', unit: 'pieza', min_stock: 5 })
                  setShowSupplyModal(true)
                }}
                className="bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs shrink-0"
              >
                <Plus className="w-4 h-4 mr-1" /> + Nuevo Insumo
              </Button>
            </div>

            {/* GRID DE PRODUCTOS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredSupplies.map((s) => {
                const isLowStock = s.stock <= s.min_stock

                return (
                  <Card
                    key={s.id}
                    className="border border-line shadow-sm hover:border-purple-400 transition-all bg-surface flex flex-col justify-between"
                  >
                    <div className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface-muted text-ink-soft border border-line-subtle">
                          {s.code}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${
                            s.category === 'detergente'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                              : s.category === 'gancho'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : s.category === 'bolsa'
                              ? 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                              : s.category === 'suavizante'
                              ? 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300'
                              : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300'
                          }`}
                        >
                          {s.category}
                        </span>
                      </div>

                      <div>
                        <h4 className="font-bold text-xs text-ink leading-snug line-clamp-2">
                          {s.name}
                        </h4>
                        <div className="text-[11px] text-ink-soft mt-0.5">
                          Unidad: <span className="capitalize font-medium">{s.unit}</span>
                        </div>
                      </div>

                      <div className="flex items-end justify-between pt-1">
                        <div>
                          <div className="text-[10px] text-ink-soft">Precio Venta</div>
                          <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                            {money(s.sale_price)}
                          </div>
                        </div>

                        <div className="text-right">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isLowStock
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 animate-pulse'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}
                          >
                            Stock: {s.stock} {s.unit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 bg-surface-muted/60 border-t border-line-subtle flex items-center justify-between gap-1.5">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => addToSupplyCart(s)}
                        className="flex-1 bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs py-1"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 mr-1" /> + Agregar
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingSupply(s)
                          setShowSupplyModal(true)
                        }}
                        className="text-xs p-1.5"
                        title="Editar Insumo"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleDeleteSupply(s.id)}
                        className="text-xs p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950"
                        title="Desactivar Insumo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </Card>
                )
              })}
            </div>
          </div>

          {/* CAJA / CARRITO DE VENTA DE MOSTRADOR (4 COLS) */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-4">
            <Card className="border border-line shadow-sm bg-surface sticky top-4">
              <div className="p-4 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <h3 className="font-bold text-sm text-ink">Mostrador de Venta Rápida</h3>
                </div>
                {supplyCart.length > 0 && (
                  <button
                    onClick={() => setSupplyCart([])}
                    className="text-xs text-rose-600 hover:underline"
                  >
                    Vaciar
                  </button>
                )}
              </div>

              <div className="p-4 space-y-4 text-xs">
                {/* NOMBRE DEL CLIENTE */}
                <Field label="Cliente de Mostrador">
                  <Input
                    value={supplyCartCustomerName}
                    onChange={(e) => setSupplyCartCustomerName(e.target.value)}
                    placeholder="Ej. Venta de Mostrador / Nombre"
                  />
                </Field>

                {/* ITEMS EN CARRITO */}
                <div className="space-y-2 border-y border-line py-3 min-h-[160px] max-h-[300px] overflow-y-auto">
                  {supplyCart.length === 0 ? (
                    <div className="py-8 text-center text-ink-soft space-y-1">
                      <ShoppingBag className="w-8 h-8 mx-auto opacity-30 text-purple-600" />
                      <p className="font-medium">El carrito está vacío</p>
                      <p className="text-[11px]">
                        Presiona "+ Agregar" en ganchos, jabón oriental o bolsas para iniciar la nota.
                      </p>
                    </div>
                  ) : (
                    supplyCart.map((item) => (
                      <div
                        key={item.supply.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-surface-muted"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-ink truncate">{item.supply.name}</div>
                          <div className="text-[11px] text-ink-soft">
                            {money(item.supply.sale_price)} c/u
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => updateSupplyCartQty(item.supply.id, -1)}
                            className="w-6 h-6 rounded bg-surface border border-line flex items-center justify-center font-bold hover:bg-surface-muted"
                          >
                            -
                          </button>
                          <span className="w-6 text-center font-bold font-mono">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateSupplyCartQty(item.supply.id, 1)}
                            className="w-6 h-6 rounded bg-surface border border-line flex items-center justify-center font-bold hover:bg-surface-muted"
                          >
                            +
                          </button>
                        </div>

                        <div className="w-16 text-right font-bold text-ink">
                          {money(item.supply.sale_price * item.quantity)}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* MODALIDAD DE COBRO */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-ink-soft">Modalidad de Cobro del Ticket</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSupplyCartPaymentStatus('pending')}
                      className={`py-1.5 px-2 text-[11px] font-bold rounded-lg border flex items-center justify-center gap-1 transition-all ${
                        supplyCartPaymentStatus === 'pending'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                          : 'bg-surface border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      <Barcode className="w-3.5 h-3.5" /> Cobrar en Caja
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupplyCartPaymentStatus('paid')}
                      className={`py-1.5 px-2 text-[11px] font-bold rounded-lg border flex items-center justify-center gap-1 transition-all ${
                        supplyCartPaymentStatus === 'paid'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-surface border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Pagado Ahora
                    </button>
                  </div>
                </div>

                {/* FORMA DE PAGO */}
                {supplyCartPaymentStatus === 'paid' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-ink-soft">Método de Pago</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['cash', 'card', 'transfer'] as const).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setSupplyCartPaymentMethod(method)}
                          className={`py-1.5 text-xs font-semibold rounded-lg border capitalize transition-all ${
                            supplyCartPaymentMethod === method
                              ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                              : 'bg-surface border-line text-ink-soft hover:text-ink'
                          }`}
                        >
                          {method === 'cash' ? 'Efectivo' : method === 'card' ? 'Tarjeta' : 'Transf.'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* RESUMEN TOTAL */}
                <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 space-y-1">
                  <div className="flex justify-between text-ink-soft text-xs">
                    <span>Artículos en nota:</span>
                    <span className="font-semibold text-ink">
                      {supplyCart.reduce((sum, it) => sum + it.quantity, 0)} pzas
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline font-bold">
                    <span className="text-sm text-ink">TOTAL TICKET:</span>
                    <span className="text-xl text-purple-700 dark:text-purple-300">
                      {money(
                        supplyCart.reduce(
                          (sum, it) => sum + it.quantity * it.supply.sale_price,
                          0
                        )
                      )}
                    </span>
                  </div>
                </div>

                {/* BOTÓN EMITIR / COBRAR */}
                <Button
                  variant="primary"
                  onClick={handleCompleteSupplySale}
                  disabled={supplyCart.length === 0 || savingSupplySale}
                  className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold py-2 shadow-sm text-xs"
                >
                  <Barcode className="w-4 h-4 mr-1.5" />
                  {savingSupplySale
                    ? 'Procesando...'
                    : supplyCartPaymentStatus === 'pending'
                    ? 'Emitir Ticket con Código de Barras (Por Cobrar)'
                    : 'Cobrar e Imprimir Ticket'}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}



      {/* =====================================================================
          TAB 2: FLOTILLA DE LAVADORAS
          ===================================================================== */}
      {activeTab === 'machines' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div className="text-xs text-ink-soft font-medium">
              Mostrando {filteredMachines.length} equipos ({machines.filter((m) => m.machine_type !== 'secadora').length} lavadoras, {machines.filter((m) => m.machine_type === 'secadora').length} secadoras)
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openMachineModal()}
            >
              <Plus className="w-4 h-4 mr-1.5" /> Nuevo Equipo (Lavadora / Secadora)
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredMachines.map((machine) => {
              const isAvailable = machine.status === 'available'
              const isRented = machine.status === 'rented'
              const isMaintenance = machine.status === 'maintenance'

              return (
                <Card
                  key={machine.id}
                  className={`border transition-all shadow-sm ${
                    isAvailable
                      ? 'border-line hover:border-emerald-400'
                      : isRented
                      ? 'border-blue-300 dark:border-blue-800 bg-blue-50/15 dark:bg-blue-950/10'
                      : 'border-amber-300 dark:border-amber-800 bg-amber-50/15'
                  }`}
                >
                  <div className="p-4 border-b border-line-subtle flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs ${
                          isAvailable
                            ? machine.machine_type === 'secadora'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : isRented
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {machine.machine_type === 'secadora' ? (
                          <Wind className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <WashingMachine className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-sm text-ink">{machine.code}</div>
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] uppercase font-bold text-ink-soft">
                            {machine.machine_type === 'secadora' ? 'Secadora' : 'Lavadora'}
                          </span>
                          <span className="text-ink-soft text-xs">·</span>
                          <span className="text-xs text-ink-soft">
                            {machine.brand} {machine.capacity_kg}kg
                          </span>
                        </div>
                      </div>
                    </div>

                    <div>
                      {isAvailable && (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                          Disponible
                        </span>
                      )}
                      {isRented && (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300">
                          Rentada
                        </span>
                      )}
                      {isMaintenance && (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                          Taller
                        </span>
                      )}
                    </div>
                  </div>

                  <CardBody className="p-4 space-y-3">
                    <div className="text-xs space-y-1">
                      <div className="text-ink-soft">
                        <span className="font-medium text-ink">Modelo:</span> {machine.model || 'Estándar'}
                      </div>
                      {machine.serial_number && (
                        <div className="text-ink-soft">
                          <span className="font-medium text-ink">Serie:</span> {machine.serial_number}
                        </div>
                      )}
                      <div className="text-ink-soft capitalize">
                        <span className="font-medium text-ink">Tipo:</span> {(machine.machine_type || '').replace('_', ' ')}
                      </div>
                    </div>

                    {/* Precios y Tarifas de Renta */}
                    <div className="p-2.5 rounded-xl bg-surface-muted border border-line-subtle text-xs space-y-1.5">
                      <div className="flex justify-between items-center text-emerald-700 dark:text-emerald-300 font-bold">
                        <span>Tarifa Ciclo (45m):</span>
                        <span className="font-extrabold">{money(machine.rental_price_cycle || 45)}</span>
                      </div>
                      <div className="flex justify-between items-center text-ink-soft">
                        <span>Tarifa Hora (60m):</span>
                        <span className="font-semibold text-ink">{money(machine.rental_price_hour || 60)}</span>
                      </div>
                      <div className="flex justify-between items-center text-ink-soft">
                        <span>Día:</span>
                        <span className="font-semibold text-ink">{money(machine.rental_price_day)}</span>
                      </div>
                      <div className="flex justify-between items-center text-ink-soft">
                        <span>Semana:</span>
                        <span className="font-semibold text-ink">{money(machine.rental_price_week)}</span>
                      </div>
                      <div className="flex justify-between items-center text-ink-soft">
                        <span>Mes:</span>
                        <span className="font-semibold text-ink">{money(machine.rental_price_month)}</span>
                      </div>
                      <div className="flex justify-between items-center pt-1 border-t border-line-subtle text-[11px]">
                        <span className="text-ink-soft">Depósito:</span>
                        <span className="font-medium text-cyan-600">{money(machine.deposit_amount)}</span>
                      </div>
                    </div>

                    {/* Info de ciclo/renta actual si está en uso */}
                    {isRented && (
                      <div className="p-2 rounded-lg bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-900 text-xs space-y-0.5">
                        <div className="font-semibold text-cyan-900 dark:text-cyan-300">
                          Cliente: {machine.current_customer_name || 'En Ciclo'}
                        </div>
                        {machine.current_cycle_ends_at && (
                          <div className="text-[11px] text-cyan-700 dark:text-cyan-400">
                            Fin: {new Date(machine.current_cycle_ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </div>
                    )}
                  </CardBody>

                  <div className="p-3 bg-surface-muted/60 border-t border-line-subtle flex items-center justify-between gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openMachineModal(machine)}
                      className="text-xs"
                    >
                      <Edit2 className="w-3.5 h-3.5 mr-1" /> Editar Tarifas
                    </Button>

                    {isAvailable && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openStartCycleModal(machine)}
                        className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                      >
                        <Play className="w-3.5 h-3.5 mr-1" /> Iniciar Ciclo
                      </Button>
                    )}

                    {isRented && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleFinishCycle(machine)}
                        className="text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 font-semibold"
                        title="Liberar bahía y desocupar máquina"
                      >
                        <StopCircle className="w-3.5 h-3.5 mr-1" /> Liberar
                      </Button>
                    )}
                  </div>
                </Card>
              )
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: ÓRDENES DE SERVICIO DE LAVANDERÍA
          ===================================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div className="text-xs text-ink-soft font-medium">
              Mostrando {filteredOrders.length} órdenes de servicio
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => openNewOrderModal()}
              className="bg-cyan-600 hover:bg-cyan-700 text-white"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Nueva Orden de Lavado
            </Button>
          </div>

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={Shirt}
              title="No hay órdenes de lavandería"
              description="Registra la recepción de ropa de clientes por kilo, edredones o prendas delicadas."
              action={
                <Button variant="primary" size="sm" onClick={() => openNewOrderModal()}>
                  <Plus className="w-4 h-4 mr-1.5" /> Crear Primera Orden
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const isCancelled = order.status === 'cancelled'
                const isReceived = order.status === 'received'
                const isWashing = order.status === 'washing'
                const isIroned = order.status === 'ironed'
                const isReady = order.status === 'ready'
                const isDelivered = order.status === 'delivered'
                const hasIroningItems = (order.items || []).some(
                  (it: any) =>
                    (it.description && it.description.toLowerCase().includes('planch')) ||
                    (it.serviceType && it.serviceType === 'planchado')
                )

                return (
                  <Card key={order.id} className="border border-line shadow-sm hover:border-cyan-400 transition-colors">
                    <CardBody className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      {/* Cliente y Folio */}
                      <div className="space-y-1 min-w-[220px]">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm text-ink">
                            {order.order_number}
                          </span>
                          {isCancelled && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300">
                              Anulada
                            </span>
                          )}
                          {isReceived && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300">
                              Recibido
                            </span>
                          )}
                          {isWashing && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300 animate-pulse">
                              En Lavado
                            </span>
                          )}
                          {isIroned && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-300">
                              Prenda Planchada
                            </span>
                          )}
                          {isReady && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                              Listo para Entrega
                            </span>
                          )}
                          {isDelivered && (
                            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300">
                              Entregado
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-sm text-ink">{order.customer_name}</div>
                        {order.customer_phone && (
                          <div className="text-xs text-ink-soft flex items-center gap-1.5">
                            <Phone className="w-3 h-3 text-cyan-600" />
                            <span>{order.customer_phone}</span>
                          </div>
                        )}
                      </div>

                      {/* Items / Desglose */}
                      <div className="flex-1 min-w-[200px] text-xs space-y-1">
                        <div className="text-ink-soft font-medium">Servicios incluidos:</div>
                        <div className="space-y-0.5">
                          {order.items && order.items.length > 0 ? (
                            order.items.map((it: any, idx: number) => {
                              const isIron =
                                (it.description && it.description.toLowerCase().includes('planch')) ||
                                (it.serviceType && it.serviceType === 'planchado')
                              const ironShare = isIron ? round2((Number(it.subtotal || 0) * 15) / 65) : 0
                              return (
                                <div key={idx} className="flex items-center justify-between text-ink group">
                                  <div className="flex items-center gap-1.5">
                                    {canAdminLaundry && !isCancelled && (order.items?.length ?? 0) > 1 && (
                                      <button
                                        type="button"
                                        title="Anular partida de la orden (Admin)"
                                        onClick={() => handleOpenCancelOrderItem(order.order_number, it)}
                                        className="text-rose-500 hover:text-rose-700 opacity-70 group-hover:opacity-100 p-0.5 transition-opacity"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                    <span>
                                      {it.quantity}x {it.description}
                                    </span>
                                    {isIron && (
                                      <span
                                        className="text-[10px] px-1 py-0.2 rounded bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 font-medium"
                                        title="Corresponde al planchador ($15 por cada $65 del servicio)"
                                      >
                                        Planchador: {money(ironShare)}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-semibold">{money(it.subtotal)}</span>
                                </div>
                              )
                            })
                          ) : (
                            <div className="text-ink-muted">Sin renglones registrados</div>
                          )}
                        </div>
                        {order.notes && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-400 italic">
                            Nota: {order.notes}
                          </div>
                        )}
                      </div>

                      {/* Fecha Prometida y Total */}
                      <div className="text-left lg:text-right min-w-[160px] space-y-1">
                        <div className="text-xs text-ink-soft">
                          Promesa: <span className="font-semibold text-ink">{order.promised_at ? order.promised_at.slice(0, 16) : 'Inmediata'}</span>
                        </div>
                        <div className="text-lg font-bold text-ink">
                          {money(order.total_amount)}
                        </div>
                        {hasIroningItems && (
                          <div className="text-[11px] text-purple-700 dark:text-purple-400 font-semibold">
                            👔 Pago Planchador: {money(
                              (order.items || [])
                                .filter(
                                  (it: any) =>
                                    (it.description && it.description.toLowerCase().includes('planch')) ||
                                    (it.serviceType && it.serviceType === 'planchado')
                                )
                                .reduce((acc: number, it: any) => acc + round2((Number(it.subtotal || 0) * 15) / 65), 0)
                            )}
                          </div>
                        )}
                        <div className="text-xs">
                          {order.payment_status === 'paid' ? (
                            <span className="text-emerald-600 font-semibold">Totalmente Pagado</span>
                          ) : (
                            <span className="text-amber-600 font-semibold">
                              Saldo pendiente: {money(order.total_amount - order.paid_amount)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Acciones de Flujo */}
                      <div className="flex items-center gap-2 shrink-0 border-t lg:border-t-0 pt-2 lg:pt-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setPrintDoc({
                              type: 'order',
                              title: `Ticket de Orden ${order.order_number}`,
                              data: order
                            })
                          }}
                        >
                          <Printer className="w-3.5 h-3.5 mr-1" /> Ticket
                        </Button>

                        {canAdminLaundry && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenChangePayment(order.order_number)}
                            className="text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 p-1.5"
                            title="Cambiar método de pago de la orden (Admin)"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </Button>
                        )}

                        {canAdminLaundry && !isCancelled && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenCancelTicket(order.order_number)}
                            className="text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-900 p-1.5"
                            title="Anular orden de servicio (Admin) - Se asienta en el arqueo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}

                        {!isCancelled && isReceived && (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleUpdateOrderStatus(order, 'washing')}
                              className="text-xs"
                            >
                              <WashingMachine className="w-3.5 h-3.5 mr-1" /> Iniciar Lavado
                            </Button>
                            {hasIroningItems && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleUpdateOrderStatus(order, 'ironed')}
                                className="text-xs bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                              >
                                <Shirt className="w-3.5 h-3.5 mr-1" /> Marcar Planchado
                              </Button>
                            )}
                          </>
                        )}

                        {!isCancelled && isWashing && (
                          <>
                            {hasIroningItems && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleUpdateOrderStatus(order, 'ironed')}
                                className="text-xs bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                              >
                                <Shirt className="w-3.5 h-3.5 mr-1" /> Pasar a Planchado
                              </Button>
                            )}
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleUpdateOrderStatus(order, 'ready')}
                              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Marcar Listo
                            </Button>
                          </>
                        )}

                        {!isCancelled && isIroned && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleUpdateOrderStatus(order, 'ready')}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Marcar Listo para Entrega
                          </Button>
                        )}

                        {!isCancelled && !isDelivered && order.payment_status !== 'paid' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => void openLaundryCodiCheckout(order)}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            title="Cobrar el saldo pendiente con un QR CoDi (CobroDirecto)"
                          >
                            <QrCode className="w-3.5 h-3.5 mr-1" /> Cobrar con CoDi
                          </Button>
                        )}

                        {!isCancelled && isReady && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleUpdateOrderStatus(order, 'delivered')}
                            className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            <PackageCheck className="w-3.5 h-3.5 mr-1" /> Entregar y Cobrar
                          </Button>
                        )}
                      </div>
                    </CardBody>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 4: TARIFAS Y CATÁLOGO DE SERVICIOS (LAVADO / PLANCHADO / OTRO)
          ===================================================================== */}
      {activeTab === 'services' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-surface-muted rounded-xl border border-line-subtle">
              <button
                onClick={() => setServicesTypeFilter('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  servicesTypeFilter === 'all'
                    ? 'bg-cyan-600 text-white shadow-sm font-bold'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                Todos ({services.length})
              </button>
              <button
                onClick={() => setServicesTypeFilter('lavado')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  servicesTypeFilter === 'lavado'
                    ? 'bg-emerald-600 text-white shadow-sm font-bold'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                Lavado ({services.filter((s) => getServiceTypeOfCatalogItem(s) === 'lavado').length})
              </button>
              <button
                onClick={() => setServicesTypeFilter('planchado')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  servicesTypeFilter === 'planchado'
                    ? 'bg-indigo-600 text-white shadow-sm font-bold'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                Planchado ({services.filter((s) => getServiceTypeOfCatalogItem(s) === 'planchado').length})
              </button>
              <button
                onClick={() => setServicesTypeFilter('otro')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  servicesTypeFilter === 'otro'
                    ? 'bg-amber-600 text-white shadow-sm font-bold'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                Otro ({services.filter((s) => getServiceTypeOfCatalogItem(s) === 'otro').length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openServiceModal(undefined, 'lavado')}
                className="text-emerald-700 dark:text-emerald-300 border-emerald-300"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> + Lavado
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openServiceModal(undefined, 'planchado')}
                className="text-indigo-700 dark:text-indigo-300 border-indigo-300"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> + Planchado
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => openServiceModal(undefined, 'otro')}
                className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
              >
                <Plus className="w-4 h-4 mr-1.5" /> Nuevo Servicio
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {services
              .filter((srv) =>
                servicesTypeFilter === 'all' ? true : getServiceTypeOfCatalogItem(srv) === servicesTypeFilter
              )
              .map((srv) => {
                const sType = getServiceTypeOfCatalogItem(srv)
                return (
                  <Card key={srv.id} className="border border-line shadow-sm hover:border-cyan-400 transition-colors">
                    <CardBody className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                sType === 'planchado'
                                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : sType === 'otro'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {sType === 'planchado' ? 'Planchado' : sType === 'otro' ? 'Otro' : 'Lavado'}
                            </span>
                            <span className="text-xs text-ink-soft capitalize">· Unidad: {srv.unit}</span>
                          </div>
                          <div className="font-bold text-sm text-ink">{srv.name}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-bold text-cyan-600 dark:text-cyan-400">
                            {money(srv.price)}
                          </div>
                          <div className="text-[10px] text-ink-soft">x {srv.unit}</div>
                        </div>
                      </div>

                      {srv.description && (
                        <p className="text-xs text-ink-soft">{srv.description}</p>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-line-subtle text-xs">
                        <span className="text-ink-soft">Tiempo estimado: {srv.estimated_hours} hrs</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openServiceModal(srv)}
                          className="text-xs"
                        >
                          Editar
                        </Button>
                      </div>
                    </CardBody>
                  </Card>
                )
              })}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: CONTROL Y DIRECTORIO DE CLIENTES
          ===================================================================== */}
      {activeTab === 'customers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">Directorio y Control de Clientes</h2>
              <p className="text-xs text-ink-soft">
                Historial de consumo, contratos de renta a domicilio, saldos pendientes y datos de contacto.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingCustomer({})
                setShowCustomerModal(true)
              }}
              className="bg-cyan-600 hover:bg-cyan-700 text-white self-start sm:self-auto"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Nuevo Cliente
            </Button>
          </div>

          {filteredCustomers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No se encontraron clientes"
              description={searchQuery ? 'No hay resultados que coincidan con la búsqueda.' : 'Aún no hay clientes registrados en el módulo de lavandería.'}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setEditingCustomer({})
                    setShowCustomerModal(true)
                  }}
                >
                  <Plus className="w-4 h-4 mr-1.5" /> Registrar Primer Cliente
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCustomers.map((cust) => {
                const hasDebt = cust.balanceDue > 0
                return (
                  <Card
                    key={cust.id}
                    className={`border transition-all shadow-sm ${
                      hasDebt
                        ? 'border-amber-300 hover:border-amber-500 bg-amber-50/10 dark:bg-amber-950/10'
                        : 'border-line hover:border-cyan-400 bg-surface'
                    }`}
                  >
                    <CardBody className="p-4 space-y-3.5">
                      {/* Cabecera del cliente */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm text-ink truncate">{cust.name}</h3>
                          {cust.phone ? (
                            <div className="flex items-center gap-1.5 text-xs text-ink-soft mt-0.5">
                              <Phone className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                              <span>{cust.phone}</span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-ink-muted italic">Sin teléfono registrado</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {cust.phone && (
                            <a
                              href={`https://wa.me/52${cust.phone.replace(/\D/g, '')}?text=${encodeURIComponent(
                                `Hola ${cust.name}, le saludamos de la lavandería.`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-emerald-600 hover:text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg border border-emerald-200 dark:border-emerald-800"
                              title="Enviar WhatsApp"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingCustomer(cust)
                              setShowCustomerModal(true)
                            }}
                            className="p-1.5 h-auto text-ink-soft hover:text-ink"
                            title="Editar datos de contacto"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>

                      {/* Dirección */}
                      {cust.address && (
                        <div className="flex items-start gap-1.5 text-xs text-ink-soft bg-surface-muted/60 p-2 rounded-lg border border-line-subtle">
                          <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">{cust.address}</span>
                        </div>
                      )}

                      {/* Métricas del cliente */}
                      <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-line-subtle">
                        <div className="p-2 rounded-lg bg-surface-muted/40">
                          <div className="text-[10px] text-ink-soft uppercase font-semibold">Gastado Total</div>
                          <div className="text-sm font-bold text-ink mt-0.5">
                            {money(cust.totalSpent)}
                          </div>
                        </div>

                        <div className={`p-2 rounded-lg ${hasDebt ? 'bg-amber-100/60 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300' : 'bg-surface-muted/40'}`}>
                          <div className="text-[10px] uppercase font-semibold">Saldo Pendiente</div>
                          <div className={`text-sm font-bold mt-0.5 ${hasDebt ? 'text-amber-700 dark:text-amber-400' : 'text-ink'}`}>
                            {money(cust.balanceDue)}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-surface-muted/40 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] text-ink-soft uppercase font-semibold">Rentas</div>
                            <div className="text-xs font-bold text-ink">{cust.totalRentals} contratos</div>
                          </div>
                          {cust.activeRentalsCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300">
                              {cust.activeRentalsCount} activa(s)
                            </span>
                          )}
                        </div>

                        <div className="p-2 rounded-lg bg-surface-muted/40 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] text-ink-soft uppercase font-semibold">Órdenes</div>
                            <div className="text-xs font-bold text-ink">{cust.totalOrders} servicios</div>
                          </div>
                          {cust.activeOrdersCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-300">
                              {cust.activeOrdersCount} en curso
                            </span>
                          )}
                        </div>
                      </div>

                      {cust.notes && (
                        <div className="text-[11px] text-ink-soft italic bg-surface-muted/30 px-2 py-1 rounded">
                          "{cust.notes}"
                        </div>
                      )}

                      {/* Botones de acción */}
                      <div className="pt-2 border-t border-line-subtle flex flex-wrap items-center justify-between gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => viewCustomerHistory(cust)}
                          className="text-xs"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" /> Historial
                        </Button>

                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              const target = availableMachines[0] || machines[0]
                              if (target) {
                                setSelectedMachineForCycle(target)
                                setCycleForm({
                                  durationMinutes: 45,
                                  rentalAmount: target.rental_price_cycle || 45,
                                  customerName: cust.name,
                                  customerPhone: cust.phone || '',
                                  paymentMethod: 'cash',
                                  paymentStatus: 'pending',
                                  selectedSupplies: []
                                })
                                setShowStartCycleModal(true)
                              } else {
                                showFeedback('error', 'No hay máquinas registradas.')
                              }
                            }}
                            className="text-xs text-emerald-700 dark:text-emerald-300"
                            title="Iniciar ciclo en sala para este cliente"
                          >
                            <Play className="w-3.5 h-3.5 mr-1" /> Iniciar Ciclo
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openNewOrderModal({ name: cust.name, phone: cust.phone || '', address: cust.address || '' })}
                            className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                            title="Crear nueva orden de lavandería para este cliente"
                          >
                            <Shirt className="w-3.5 h-3.5 mr-1" /> Orden
                          </Button>
                        </div>
                      </div>
                    </CardBody>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 6: REPORTEADOR INTEGRAL DE LAVANDERÍA
          ===================================================================== */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          {/* BARRA DE CONFIGURACIÓN Y FILTROS */}
          <Card className="border border-line shadow-sm bg-surface">
            <CardBody className="p-4 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Selector de tipo de reporte */}
                <div className="flex flex-wrap items-center gap-1.5 p-1 bg-surface-muted rounded-xl border border-line-subtle">
                  <button
                    onClick={() => {
                      setReportType('consolidated')
                      loadReports('consolidated')
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      reportType === 'consolidated'
                        ? 'bg-surface text-cyan-700 dark:text-cyan-300 shadow-sm border border-line font-bold'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    Arqueo y Movimientos
                  </button>
                  <button
                    onClick={() => {
                      setReportType('machines')
                      loadReports('machines')
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      reportType === 'machines'
                        ? 'bg-surface text-cyan-700 dark:text-cyan-300 shadow-sm border border-line font-bold'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    Rendimiento Flotilla
                  </button>
                  <button
                    onClick={() => {
                      setReportType('services')
                      loadReports('services')
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      reportType === 'services'
                        ? 'bg-surface text-cyan-700 dark:text-cyan-300 shadow-sm border border-line font-bold'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    Servicios y Prendas
                  </button>
                  <button
                    onClick={() => {
                      setReportType('debts')
                      loadReports('debts')
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      reportType === 'debts'
                        ? 'bg-surface text-cyan-700 dark:text-cyan-300 shadow-sm border border-line font-bold'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    Cartera y Adeudos
                  </button>
                </div>

                {/* Presets rápidos de fechas */}
                <div className="flex items-center gap-1 text-xs">
                  <button
                    onClick={() => {
                      const today = new Date().toISOString().slice(0, 10)
                      setReportStartDate(today)
                      setReportEndDate(today)
                      loadReports(reportType, today, today)
                    }}
                    className="px-2.5 py-1 rounded-md border border-line hover:bg-surface-muted text-ink-soft transition-colors"
                  >
                    Hoy
                  </button>
                  <button
                    onClick={() => {
                      const now = new Date()
                      const firstDayWeek = new Date(now.setDate(now.getDate() - now.getDay() + 1)).toISOString().slice(0, 10)
                      const today = new Date().toISOString().slice(0, 10)
                      setReportStartDate(firstDayWeek)
                      setReportEndDate(today)
                      loadReports(reportType, firstDayWeek, today)
                    }}
                    className="px-2.5 py-1 rounded-md border border-line hover:bg-surface-muted text-ink-soft transition-colors"
                  >
                    Esta Semana
                  </button>
                  <button
                    onClick={() => {
                      const now = new Date()
                      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
                      const today = now.toISOString().slice(0, 10)
                      setReportStartDate(firstDay)
                      setReportEndDate(today)
                      loadReports(reportType, firstDay, today)
                    }}
                    className="px-2.5 py-1 rounded-md border border-line hover:bg-surface-muted text-ink-soft transition-colors"
                  >
                    Este Mes
                  </button>
                  <button
                    onClick={() => {
                      const now = new Date()
                      const firstDayPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10)
                      const lastDayPrev = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().slice(0, 10)
                      setReportStartDate(firstDayPrev)
                      setReportEndDate(lastDayPrev)
                      loadReports(reportType, firstDayPrev, lastDayPrev)
                    }}
                    className="px-2.5 py-1 rounded-md border border-line hover:bg-surface-muted text-ink-soft transition-colors"
                  >
                    Mes Anterior
                  </button>
                </div>
              </div>

              {/* Rango de fechas manual */}
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-line-subtle text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-ink-soft font-medium">Desde:</span>
                  <input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-line bg-surface text-ink text-xs focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-ink-soft font-medium">Hasta:</span>
                  <input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-line bg-surface text-ink text-xs focus:outline-none"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => loadReports()}
                  disabled={loadingReport}
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loadingReport ? 'animate-spin' : ''}`} /> Filtrar
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setShowPrintReportModal(true)}
                  disabled={!reportData}
                  className="bg-cyan-600 hover:bg-cyan-700 text-white"
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" /> Imprimir Hoja de Reporte
                </Button>
              </div>
            </CardBody>
          </Card>

          {/* RESUMEN FINANCIERO DEL PERIODO */}
          {reportData && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card className="border border-line shadow-sm bg-surface">
                <CardBody className="p-4">
                  <div className="text-xs text-ink-soft font-semibold uppercase">Total Facturado</div>
                  <div className="text-2xl font-bold text-ink mt-1">
                    {money(reportData.summary.totalBilled)}
                  </div>
                  <div className="text-[11px] text-ink-soft mt-1">
                    Rentas: {money(reportData.summary.rentalsBilled)} · Órdenes: {money(reportData.summary.ordersBilled)}
                  </div>
                </CardBody>
              </Card>

              <Card className="border border-line shadow-sm bg-surface">
                <CardBody className="p-4">
                  <div className="text-xs text-ink-soft font-semibold uppercase">Total Cobrado</div>
                  <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                    {money(reportData.summary.totalCollected)}
                  </div>
                  <div className="text-[11px] text-ink-soft mt-1">
                    Rentas: {money(reportData.summary.rentalsCollected)} · Órdenes: {money(reportData.summary.ordersCollected)}
                  </div>
                </CardBody>
              </Card>

              <Card className="border border-line shadow-sm bg-surface">
                <CardBody className="p-4">
                  <div className="text-xs text-ink-soft font-semibold uppercase">Saldo Pendiente</div>
                  <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                    {money(reportData.summary.totalPending)}
                  </div>
                  <div className="text-[11px] text-ink-soft mt-1">
                    Por cobrar en el periodo seleccionado
                  </div>
                </CardBody>
              </Card>

              <Card className="border border-line shadow-sm bg-surface">
                <CardBody className="p-4">
                  <div className="text-xs text-ink-soft font-semibold uppercase">Métodos de Pago</div>
                  <div className="space-y-1 mt-1 text-xs text-ink">
                    <div className="flex justify-between">
                      <span className="text-ink-soft">Efectivo:</span>
                      <strong>{money(reportData.summary.paymentMethods.cash)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-soft">Tarjeta:</span>
                      <strong>{money(reportData.summary.paymentMethods.card)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-soft">Transferencia:</span>
                      <strong>{money(reportData.summary.paymentMethods.transfer)}</strong>
                    </div>
                  </div>
                </CardBody>
              </Card>
            </div>
          )}

          {/* TABLA DETALLADA SEGÚN EL REPORTE */}
                    <Card className="border border-line shadow-sm bg-surface overflow-hidden">
            <TableToolbar
              title={`Detalle: ${reportType === 'consolidated' ? 'Arqueo Consolidado de Rentas y Órdenes' : reportType === 'machines' ? 'Rendimiento y Ocupación por Lavadora' : reportType === 'services' ? 'Volumen y Ventas por Tipo de Servicio' : 'Cartera de Clientes con Saldo Deudor'}`}
              count={reportData?.rows.length || 0}
              countLabel="registros"
              icon={<FileText className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />}
              groupBy={reportGroupBy}
              onGroupByChange={changeReportGroupBy}
              groupOptions={REPORT_GROUP_OPTIONS}
            />

            <div className="overflow-x-auto">
              {(!reportData || reportData.rows.length === 0) ? (
                <div className="py-12 text-center text-xs text-ink-soft">
                  No hay movimientos registrados para el filtro y rango de fechas seleccionado.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-surface-muted border-b border-line text-ink-soft font-semibold uppercase tracking-wider text-[10px]">
                    {reportType === 'consolidated' && (
                      <tr>
                        <th className="p-3 data-cell-primary">Folio</th>
                        <th className="p-3 data-cell-date">Fecha</th>
                        <th className="p-3">Tipo</th>
                        <th className="p-3">Cliente</th>
                        <th className="p-3">Concepto</th>
                        <th className="p-3 text-right data-cell-num">Facturado</th>
                        <th className="p-3 text-right data-cell-num">Cobrado</th>
                        <th className="p-3 text-right data-cell-num">Saldo</th>
                        <th className="p-3">Método</th>
                        <th className="p-3">Estado</th>
                      </tr>
                    )}
                    {reportType === 'machines' && (
                      <tr>
                        <th className="p-3 data-cell-primary">Código</th>
                        <th className="p-3">Lavadora / Marca</th>
                        <th className="p-3 data-cell-num">Capacidad</th>
                        <th className="p-3">Estado</th>
                        <th className="p-3 text-center data-cell-num">Veces Rentada</th>
                        <th className="p-3 text-right data-cell-num">Ingresos Renta</th>
                        <th className="p-3 text-right data-cell-num">Ingresos Flete</th>
                        <th className="p-3 text-right data-cell-num">Depósitos Retenidos</th>
                      </tr>
                    )}
                    {reportType === 'services' && (
                      <tr>
                        <th className="p-3 data-cell-primary">Servicio</th>
                        <th className="p-3">Unidad</th>
                        <th className="p-3 text-right data-cell-num">Precio Base</th>
                        <th className="p-3 text-center data-cell-num">Veces Solicitado</th>
                        <th className="p-3 text-center data-cell-num">Volumen Total</th>
                        <th className="p-3 text-right data-cell-num">Total Facturado</th>
                      </tr>
                    )}
                    {reportType === 'debts' && (
                      <tr>
                        <th className="p-3 data-cell-primary">Folio</th>
                        <th className="p-3">Tipo</th>
                        <th className="p-3">Cliente</th>
                        <th className="p-3">Teléfono</th>
                        <th className="p-3">Concepto</th>
                        <th className="p-3 text-right data-cell-num">Importe</th>
                        <th className="p-3 text-right data-cell-num">Pagado</th>
                        <th className="p-3 text-right data-cell-num">Saldo Deudor</th>
                        <th className="p-3 data-cell-date">Vencimiento</th>
                        <th className="p-3">Estatus</th>
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-line-subtle text-ink">
                    {reportGroupedRows.map((grow) => {
                      if (grow.kind === 'group') {
                        const colSpan = reportType === 'machines' ? 8 : reportType === 'services' ? 6 : 10
                        return (
                          <TableGroupRow
                            key={`group-${grow.key}`}
                            group={grow}
                            colSpan={colSpan}
                            onToggle={() => toggleReportGroup(grow.key)}
                            sumLabel="Total"
                          />
                        )
                      }
                      const row: any = grow.row
                      const idx = grow.index
                      if (reportType === 'consolidated') {
                        return (
                        <tr key={idx} className="hover:bg-surface-muted/40 transition-colors">
                          <td className="p-3 font-mono font-bold data-cell-primary">{row.folio}</td>
                          <td className="p-3 text-ink-soft data-cell-date">{fmtDate(row.date)}</td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${row.kind === 'renta' ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300' : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300'}`}>
                              {row.kind === 'renta' ? 'Renta Lavadora' : 'Lavandería'}
                            </span>
                          </td>
                          <td className="p-3 font-medium">{row.customer}</td>
                          <td className="p-3 text-ink-soft truncate max-w-xs">{row.concept}</td>
                          <td className="p-3 text-right font-medium data-cell-num">{money(row.amount)}</td>
                          <td className="p-3 text-right font-semibold text-emerald-600 dark:text-emerald-400 data-cell-num">{money(row.paid)}</td>
                          <td className="p-3 text-right font-bold text-amber-600 dark:text-amber-400 data-cell-num">{money(row.balance)}</td>
                          <td className="p-3 capitalize text-ink-soft">{row.paymentMethod}</td>
                          <td className="p-3 capitalize text-ink-soft">{row.status}</td>
                        </tr>
                        )
                      }
                      if (reportType === 'machines') {
                        return (
                        <tr key={idx} className="hover:bg-surface-muted/40 transition-colors">
                          <td className="p-3 font-mono font-bold text-cyan-700 dark:text-cyan-300 data-cell-primary">{row.code}</td>
                          <td className="p-3 font-medium">{row.brand} {row.model}</td>
                          <td className="p-3 text-ink-soft data-cell-num">{row.capacityKg} kg</td>
                          <td className="p-3"><span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${row.status === 'available' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : row.status === 'rented' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>{row.status}</span></td>
                          <td className="p-3 text-center font-bold data-cell-num">{row.timesRented}</td>
                          <td className="p-3 text-right font-bold text-emerald-600 dark:text-emerald-400 data-cell-num">{money(row.rentalRevenue)}</td>
                          <td className="p-3 text-right text-ink-soft data-cell-num">{money(row.deliveryRevenue)}</td>
                          <td className="p-3 text-right font-medium data-cell-num">{money(row.depositsHeld)}</td>
                        </tr>
                        )
                      }
                      if (reportType === 'services') {
                        return (
                        <tr key={idx} className="hover:bg-surface-muted/40 transition-colors">
                          <td className="p-3 font-bold data-cell-primary">{row.name}</td>
                          <td className="p-3 uppercase text-ink-soft">{row.unit}</td>
                          <td className="p-3 text-right data-cell-num">{money(row.price)}</td>
                          <td className="p-3 text-center font-semibold data-cell-num">{row.timesOrdered}</td>
                          <td className="p-3 text-center font-bold data-cell-num">{row.totalVolume} {row.unit}</td>
                          <td className="p-3 text-right font-bold text-emerald-600 dark:text-emerald-400 data-cell-num">{money(row.totalRevenue)}</td>
                        </tr>
                        )
                      }
                      return (
                        <tr key={idx} className="hover:bg-surface-muted/40 transition-colors">
                          <td className="p-3 font-mono font-bold data-cell-primary">{row.folio}</td>
                          <td className="p-3 capitalize">{row.kind}</td>
                          <td className="p-3 font-bold">{row.customer}</td>
                          <td className="p-3 text-ink-soft">{row.phone || '-'}</td>
                          <td className="p-3 text-ink-soft truncate max-w-xs">{row.concept}</td>
                          <td className="p-3 text-right data-cell-num">{money(row.amount)}</td>
                          <td className="p-3 text-right text-emerald-600 data-cell-num">{money(row.paid)}</td>
                          <td className="p-3 text-right font-bold text-rose-600 data-cell-num">{money(row.balance)}</td>
                          <td className="p-3 data-cell-date">{row.dueDate ? fmtDate(row.dueDate) : 'N/A'}</td>
                          <td className="p-3">{row.isOverdue ? <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 animate-pulse">Vencido</span> : <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Por Cobrar</span>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: ALTA / EDICIÓN DE LAVADORA Y TARIFAS DE RENTA
          ===================================================================== */}
      {showMachineModal && (
        <Modal
          open={showMachineModal}
          onClose={() => setShowMachineModal(false)}
          title={editingMachine ? `Editar Lavadora y Tarifas - ${editingMachine.code}` : 'Alta de Nueva Lavadora para Flotilla'}
          size="lg"
        >
          <div className="space-y-4 p-4 text-xs">
            {/* IDENTIFICACIÓN DEL EQUIPO */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Código Económico *">
                <Input
                  placeholder="Ej. LAV-01"
                  value={machineForm.code}
                  onChange={(e) => setMachineForm({ ...machineForm, code: e.target.value })}
                />
              </Field>
              <Field label="Bahía / Ubicación en Local *">
                <Input
                  placeholder="Ej. Bahía 01 - Entrada"
                  value={machineForm.locationInStore}
                  onChange={(e) => setMachineForm({ ...machineForm, locationInStore: e.target.value })}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Marca *">
                <Input
                  placeholder="Ej. Whirlpool, Mabe, Maytag, Speed Queen"
                  value={machineForm.brand}
                  onChange={(e) => setMachineForm({ ...machineForm, brand: e.target.value })}
                />
              </Field>
              <Field label="Modelo">
                <Input
                  placeholder="Ej. Xpert System 17kg"
                  value={machineForm.model}
                  onChange={(e) => setMachineForm({ ...machineForm, model: e.target.value })}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Número de Serie">
                <Input
                  placeholder="Número de serie de placa"
                  value={machineForm.serialNumber}
                  onChange={(e) => setMachineForm({ ...machineForm, serialNumber: e.target.value })}
                />
              </Field>
              <Field label="Capacidad (Kg)">
                <Input
                  type="number"
                  value={machineForm.capacityKg}
                  onChange={(e) =>
                    setMachineForm({ ...machineForm, capacityKg: parseFloat(e.target.value) || 16 })
                  }
                />
              </Field>
              <Field label="Tipo de Equipo">
                <Select
                  value={machineForm.machineType}
                  onChange={(e) => setMachineForm({ ...machineForm, machineType: e.target.value })}
                >
                  <option value="lavadora">Lavadora</option>
                  <option value="secadora">Secadora</option>
                  <option value="doble_tina">Doble Tina</option>
                  <option value="centro_lavado">Centro de Lavado</option>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Estado Operativo">
                <Select
                  value={machineForm.status}
                  onChange={(e) => setMachineForm({ ...machineForm, status: e.target.value })}
                >
                  <option value="available">Disponible (Lista para iniciar ciclo)</option>
                  <option value="rented">Rentada / En Ciclo Activo</option>
                  <option value="maintenance">En Mantenimiento / Taller</option>
                </Select>
              </Field>
              <Field label="Notas / Características">
                <Input
                  placeholder="Ej. Tina de acero inoxidable, agitador triple acción"
                  value={machineForm.notes}
                  onChange={(e) => setMachineForm({ ...machineForm, notes: e.target.value })}
                />
              </Field>
            </div>

            {/* SECCIÓN DE TARIFAS DE RENTA Y OPERACIÓN */}
            <div className="p-4 bg-surface-muted rounded-2xl border border-line space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-ink flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-emerald-600" /> Tarifas de Renta y Autoservicio
                  </h4>
                  <p className="text-[11px] text-ink-soft">
                    Configura los precios que se aplicarán al iniciar ciclos en sala o rentas.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-2.5 rounded-xl bg-surface border border-emerald-300 dark:border-emerald-800 space-y-1">
                  <label className="text-emerald-800 dark:text-emerald-300 block text-[11px] font-bold">
                    Tarifa Ciclo 45m ($) *
                  </label>
                  <input
                    type="number"
                    value={machineForm.rentalPriceCycle}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, rentalPriceCycle: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-extrabold text-sm text-ink focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-ink-soft block">Ciclo estándar en local</span>
                </div>

                <div className="p-2.5 rounded-xl bg-surface border border-cyan-300 dark:border-cyan-800 space-y-1">
                  <label className="text-cyan-800 dark:text-cyan-300 block text-[11px] font-bold">
                    Tarifa por Hora ($) *
                  </label>
                  <input
                    type="number"
                    value={machineForm.rentalPriceHour}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, rentalPriceHour: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-extrabold text-sm text-ink focus:outline-none focus:border-cyan-500"
                  />
                  <span className="text-[10px] text-ink-soft block">Ciclo pesado / 60 min</span>
                </div>

                <div className="p-2.5 rounded-xl bg-surface border border-line space-y-1">
                  <label className="text-ink-soft block text-[11px] font-semibold">Tarifa por Día ($)</label>
                  <input
                    type="number"
                    value={machineForm.rentalPriceDay}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, rentalPriceDay: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-bold text-ink focus:outline-none"
                  />
                  <span className="text-[10px] text-ink-soft block">Día completo (24h)</span>
                </div>

                <div className="p-2.5 rounded-xl bg-surface border border-line space-y-1">
                  <label className="text-ink-soft block text-[11px] font-semibold">Tarifa Semana ($)</label>
                  <input
                    type="number"
                    value={machineForm.rentalPriceWeek}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, rentalPriceWeek: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-bold text-ink focus:outline-none"
                  />
                  <span className="text-[10px] text-ink-soft block">Semana (7 días)</span>
                </div>

                <div className="p-2.5 rounded-xl bg-surface border border-line space-y-1">
                  <label className="text-ink-soft block text-[11px] font-semibold">Tarifa Mes ($)</label>
                  <input
                    type="number"
                    value={machineForm.rentalPriceMonth}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, rentalPriceMonth: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-bold text-ink focus:outline-none"
                  />
                  <span className="text-[10px] text-ink-soft block">Mes (30 días)</span>
                </div>

                <div className="p-2.5 rounded-xl bg-surface border border-line space-y-1">
                  <label className="text-ink-soft block text-[11px] font-semibold">Depósito Garantía ($)</label>
                  <input
                    type="number"
                    value={machineForm.depositAmount}
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, depositAmount: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 border rounded-lg bg-surface font-bold text-ink focus:outline-none"
                  />
                  <span className="text-[10px] text-ink-soft block">En garantía</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" onClick={() => setShowMachineModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveMachine}
                disabled={loading}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Check className="w-4 h-4 mr-1.5" /> Guardar Lavadora y Tarifas
              </Button>
            </div>
          </div>
        </Modal>
      )}



      {/* =====================================================================
          MODAL 4: NUEVO SERVICIO (LAVADO / PLANCHADO / OTRO)
          ===================================================================== */}
      {showNewOrderModal && (
        <Modal
          open={showNewOrderModal}
          onClose={() => setShowNewOrderModal(false)}
          title="Recepción de Servicio (Lavado / Planchado / Otro)"
          size="lg"
        >
          <div className="space-y-4 p-4 text-xs">
            {/* SELECTOR PRINCIPAL DE MODALIDAD DE SERVICIO */}
            <div className="p-3 rounded-xl bg-surface-muted border border-line space-y-2">
              <div className="font-bold text-ink text-xs uppercase tracking-wider">
                1. Selecciona el Tipo de Servicio Principal:
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => switchOrderPrimaryServiceType('lavado')}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition-all ${
                    orderForm.serviceCategory === 'lavado'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-emerald-400 border-line'
                  }`}
                >
                  <WashingMachine className="w-4 h-4" />
                  Lavado
                </button>
                <button
                  type="button"
                  onClick={() => switchOrderPrimaryServiceType('planchado')}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition-all ${
                    orderForm.serviceCategory === 'planchado'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-indigo-400 border-line'
                  }`}
                >
                  <Shirt className="w-4 h-4" />
                  Planchado
                </button>
                <button
                  type="button"
                  onClick={() => switchOrderPrimaryServiceType('otro')}
                  className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition-all ${
                    orderForm.serviceCategory === 'otro'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-amber-400 border-line'
                  }`}
                >
                  <Tag className="w-4 h-4" />
                  Otro Servicio
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Nombre del Cliente *">
                <Input
                  placeholder="Nombre de cliente"
                  value={orderForm.customerName}
                  onChange={(e) => setOrderForm({ ...orderForm, customerName: e.target.value })}
                />
              </Field>
              <Field label="Teléfono de Contacto">
                <Input
                  placeholder="WhatsApp o celular"
                  value={orderForm.customerPhone}
                  onChange={(e) => setOrderForm({ ...orderForm, customerPhone: e.target.value })}
                />
              </Field>
              <Field label="Dirección (Opcional)">
                <Input
                  placeholder="Si requiere entrega a domicilio"
                  value={orderForm.customerAddress}
                  onChange={(e) => setOrderForm({ ...orderForm, customerAddress: e.target.value })}
                />
              </Field>
            </div>

            {/* Renglones de Servicios */}
            <div className="space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="font-semibold text-ink">2. Detalle de Prendas y Servicios Recibidos:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => addOrderItemRow('lavado')}
                    className="text-emerald-700 dark:text-emerald-300 border-emerald-300 text-[11px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> + Lavado
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => addOrderItemRow('planchado')}
                    className="text-indigo-700 dark:text-indigo-300 border-indigo-300 text-[11px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> + Planchado
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => addOrderItemRow('otro')}
                    className="text-amber-700 dark:text-amber-300 border-amber-300 text-[11px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> + Otro
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {orderForm.items.map((item, idx) => {
                  const filteredCatalog = services.filter(
                    (s) => getServiceTypeOfCatalogItem(s) === item.serviceType
                  )
                  const catalogOptions = filteredCatalog.length > 0 ? filteredCatalog : services
                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg border border-line-subtle bg-surface-muted flex flex-wrap sm:flex-nowrap items-center gap-2"
                    >
                      {/* Selector de Tipo por Renglón (Lavado / Planchado / Otro) */}
                      <div className="w-28 shrink-0">
                        <select
                          value={item.serviceType || 'lavado'}
                          onChange={(e) => {
                            const nextRowType = e.target.value as 'lavado' | 'planchado' | 'otro'
                            const matchSrv = services.find((s) => getServiceTypeOfCatalogItem(s) === nextRowType)
                            const updated = [...orderForm.items]
                            updated[idx] = {
                              ...updated[idx],
                              serviceType: nextRowType,
                              serviceId: matchSrv?.id || '',
                              description:
                                matchSrv?.name ||
                                (nextRowType === 'planchado'
                                  ? 'Planchado de Ropa'
                                  : nextRowType === 'otro'
                                  ? 'Otro Servicio'
                                  : 'Lavado y Secado x Kilo'),
                              unitPrice: matchSrv?.price || (nextRowType === 'planchado' ? 120 : 24)
                            }
                            setOrderForm({ ...orderForm, items: updated })
                          }}
                          className={`w-full px-2 py-1 text-xs font-bold border rounded ${
                            item.serviceType === 'planchado'
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-200'
                              : item.serviceType === 'otro'
                              ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200'
                          }`}
                        >
                          <option value="lavado">Lavado</option>
                          <option value="planchado">Planchado</option>
                          <option value="otro">Otro</option>
                        </select>
                      </div>

                      <div className="flex-1 min-w-[160px]">
                        <select
                          value={item.serviceId || ''}
                          onChange={(e) => {
                            const srv = services.find((s) => s.id === e.target.value)
                            const updated = [...orderForm.items]
                            updated[idx] = {
                              ...updated[idx],
                              serviceId: srv?.id || '',
                              serviceType: srv ? getServiceTypeOfCatalogItem(srv) : updated[idx].serviceType,
                              description: srv?.name || updated[idx].description,
                              unitPrice: srv?.price || updated[idx].unitPrice
                            }
                            setOrderForm({ ...orderForm, items: updated })
                          }}
                          className="w-full px-2 py-1 text-xs border rounded bg-surface"
                        >
                          <option value="">Seleccionar servicio ({item.serviceType})...</option>
                          {catalogOptions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({money(s.price)}/{s.unit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="w-20">
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          placeholder="Cant."
                          value={item.quantity}
                          onChange={(e) => {
                            const updated = [...orderForm.items]
                            updated[idx].quantity = parseFloat(e.target.value) || 1
                            setOrderForm({ ...orderForm, items: updated })
                          }}
                          className="w-full px-2 py-1 text-xs border rounded bg-surface text-center font-bold"
                          title="Cantidad (Kg, Piezas o Docenas)"
                        />
                      </div>

                      <div className="w-24">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="Precio $"
                          value={item.unitPrice}
                          onChange={(e) => {
                            const updated = [...orderForm.items]
                            updated[idx].unitPrice = parseFloat(e.target.value) || 0
                            setOrderForm({ ...orderForm, items: updated })
                          }}
                          className="w-full px-2 py-1 text-xs border rounded bg-surface text-right"
                          title="Precio unitario ($)"
                        />
                      </div>

                      <div className="w-28 text-right font-bold text-sm text-ink flex flex-col items-end shrink-0">
                        <span>{money(item.quantity * item.unitPrice)}</span>
                        {(item.serviceType === 'planchado' ||
                          (item.description || '').toLowerCase().includes('planch')) && (
                          <span
                            className="text-[10px] text-purple-700 dark:text-purple-300 font-semibold leading-tight mt-0.5"
                            title="Pago correspondiente al planchador ($15 por cada $65 cobrados)"
                          >
                            👔 Planchador: {money(round2(((item.quantity * item.unitPrice) * 15) / 65))}
                          </span>
                        )}
                      </div>

                      <button
                        onClick={() => removeOrderItemRow(idx)}
                        disabled={orderForm.items.length <= 1}
                        className="text-rose-500 hover:text-rose-700 disabled:opacity-30 p-1"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Fecha prometida y Cobro */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Fecha Promesa">
                    <Input
                      type="date"
                      value={orderForm.promisedDate}
                      onChange={(e) => setOrderForm({ ...orderForm, promisedDate: e.target.value })}
                    />
                  </Field>
                  <Field label="Hora">
                    <Input
                      type="time"
                      value={orderForm.promisedTime}
                      onChange={(e) => setOrderForm({ ...orderForm, promisedTime: e.target.value })}
                    />
                  </Field>
                </div>
                <Field label="Instrucciones Especiales / Prendas Delicadas">
                  <Input
                    placeholder="Ej. planchado con almidón, cuidado con vestido de seda, suavizante neutro"
                    value={orderForm.notes}
                    onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })}
                  />
                </Field>
              </div>

              <div className="p-3 bg-surface-muted rounded-xl space-y-2">
                <div className="flex justify-between items-center text-sm font-bold">
                  <span>Total del Servicio:</span>
                  <span className="text-lg text-cyan-600">{money(orderSubtotal)}</span>
                </div>
                {(() => {
                  const ironShare = orderForm.items.reduce((acc, it) => {
                    const isIron =
                      it.serviceType === 'planchado' || (it.description || '').toLowerCase().includes('planch')
                    if (!isIron) return acc
                    return acc + round2(((it.quantity * it.unitPrice) * 15) / 65)
                  }, 0)
                  if (ironShare <= 0) return null
                  return (
                    <div className="flex justify-between items-center text-xs font-semibold px-2 py-1 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                      <span>👔 Corresponde a Planchador:</span>
                      <span className="font-bold">
                        {money(ironShare)}{' '}
                        <span className="text-[10px] text-purple-600 font-normal">($15/65 cobrados)</span>
                      </span>
                    </div>
                  )
                })()}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Field label="Anticipo / Pagado ($)">
                    <Input
                      type="number"
                      value={orderForm.paidAmount}
                      onChange={(e) =>
                        setOrderForm({ ...orderForm, paidAmount: parseFloat(e.target.value) || 0 })
                      }
                    />
                  </Field>
                  <Field label="Método">
                    <Select
                      value={orderForm.paymentMethod}
                      onChange={(e) => setOrderForm({ ...orderForm, paymentMethod: e.target.value })}
                    >
                      <option value="cash">Efectivo</option>
                      <option value="card">Tarjeta</option>
                      <option value="transfer">Transferencia</option>
                    </Select>
                  </Field>
                </div>
                <div className="text-[11px] text-ink-soft text-right">
                  Saldo pendiente al entregar: {money(Math.max(0, orderSubtotal - orderForm.paidAmount))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" onClick={() => setShowNewOrderModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveOrder}
                disabled={loading}
                className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
              >
                <Check className="w-4 h-4 mr-1.5" /> Registrar Servicio e Imprimir Ticket
              </Button>
            </div>
          </div>
        </Modal>
      )}



      {/* =====================================================================
          MODAL 5: ALTA / EDICIÓN DE SERVICIO EN CATÁLOGO (LAVADO / PLANCHADO / OTRO)
          ===================================================================== */}
      {showServiceModal && (
        <Modal
          open={showServiceModal}
          onClose={() => setShowServiceModal(false)}
          title={editingService ? 'Editar Servicio del Catálogo' : 'Nuevo Servicio (Lavado / Planchado / Otro)'}
          size="md"
        >
          <div className="space-y-3.5 p-4 text-xs">
            {/* SELECTOR DE TIPO DE SERVICIO AL AGREGAR / EDITAR */}
            <Field label="Tipo de Servicio *">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setServiceForm((prev) => ({
                      ...prev,
                      serviceType: 'lavado',
                      unit: prev.unit === 'docena' ? 'kg' : prev.unit
                    }))
                  }
                  className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all ${
                    serviceForm.serviceType === 'lavado'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-emerald-400 border-line'
                  }`}
                >
                  <WashingMachine className="w-3.5 h-3.5" />
                  Lavado
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setServiceForm((prev) => ({
                      ...prev,
                      serviceType: 'planchado',
                      unit: prev.unit === 'kg' ? 'docena' : prev.unit
                    }))
                  }
                  className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all ${
                    serviceForm.serviceType === 'planchado'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-indigo-400 border-line'
                  }`}
                >
                  <Shirt className="w-3.5 h-3.5" />
                  Planchado
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setServiceForm((prev) => ({
                      ...prev,
                      serviceType: 'otro'
                    }))
                  }
                  className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all ${
                    serviceForm.serviceType === 'otro'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-surface text-ink hover:border-amber-400 border-line'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  Otro
                </button>
              </div>
            </Field>

            <Field label="Nombre del Servicio *">
              <Input
                placeholder={
                  serviceForm.serviceType === 'planchado'
                    ? 'Ej. Planchado por Docena / Planchado de Camisa'
                    : serviceForm.serviceType === 'otro'
                    ? 'Ej. Tintorería Traje Completo / Desmanchado Especial'
                    : 'Ej. Lavado y Secado por Kilo / Lavado de Edredón King Size'
                }
                value={serviceForm.name}
                onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Unidad de Medida">
                <Select
                  value={serviceForm.unit}
                  onChange={(e) => setServiceForm({ ...serviceForm, unit: e.target.value as any })}
                >
                  <option value="kg">Por Kilo (kg)</option>
                  <option value="pieza">Por Pieza</option>
                  <option value="docena">Por Docena</option>
                  <option value="servicio">Servicio Fijo</option>
                </Select>
              </Field>

              <Field label="Precio ($) *">
                <Input
                  type="number"
                  value={serviceForm.price}
                  onChange={(e) =>
                    setServiceForm({ ...serviceForm, price: parseFloat(e.target.value) || 0 })
                  }
                />
              </Field>
            </div>

            <Field label="Horas Estimadas de Entrega">
              <Input
                type="number"
                value={serviceForm.estimatedHours}
                onChange={(e) =>
                  setServiceForm({ ...serviceForm, estimatedHours: parseFloat(e.target.value) || 24 })
                }
              />
            </Field>

            <Field label="Descripción">
              <Input
                placeholder="Detalle de lavado, planchado, detergente o empaque"
                value={serviceForm.description}
                onChange={(e) => setServiceForm({ ...serviceForm, description: e.target.value })}
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" onClick={() => setShowServiceModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveService}
                disabled={loading}
                className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
              >
                <Check className="w-4 h-4 mr-1.5" /> Guardar Servicio
              </Button>
            </div>
          </div>
        </Modal>
      )}



      {/* =====================================================================
          MODAL DE IMPRESIÓN DE TICKET TÉRMICO / CONTRATO
          ===================================================================== */}
      {printDoc && (
        <Modal
          open={!!printDoc}
          onClose={() => setPrintDoc(null)}
          title={printDoc.title}
          size="md"
        >
          <div className="space-y-4 p-4 text-xs">
            <div
              id="printable-ticket-content"
              className="p-4 bg-white text-black font-mono rounded-lg border border-line shadow-inner text-xs"
              style={{ maxWidth: '280px', margin: '0 auto', padding: '12px 18px 12px 12px', boxSizing: 'border-box' }}
            >
              <div
                className="text-center leading-tight"
                style={{ textAlign: 'center', lineHeight: 1.25, marginBottom: '6px', color: '#000000' }}
              >
                <div
                  className="font-bold text-[13.5px]"
                  style={{ fontWeight: 'bold', fontSize: '13.5px', lineHeight: 1.2, marginBottom: '2px', color: '#000000' }}
                >
                  Lavamático Lavandería The Ladies
                </div>
                <div className="text-[11px]" style={{ fontSize: '11px', lineHeight: 1.2, color: '#000000' }}>
                  R.U.C. 8-516-615 D.V. 6
                </div>
                <div className="text-[11px]" style={{ fontSize: '11px', lineHeight: 1.2, color: '#000000' }}>
                  Centro comercial Pacora, local N° 55
                </div>
                <div
                  className="text-[11px]"
                  style={{
                    fontSize: '11px',
                    lineHeight: 1.25,
                    textAlign: 'center',
                    marginTop: '1px',
                    color: '#000000'
                  }}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#000000"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{
                      display: 'inline-block',
                      width: '12px',
                      height: '12px',
                      verticalAlign: '-2px',
                      marginRight: '4px'
                    }}
                  >
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <circle cx="17.5" cy="6.5" r="1.3" fill="#000000" stroke="none" />
                  </svg>
                  <span style={{ color: '#000000', fontWeight: 500 }}>@theladies.lavanderia / Cel.: 6592-7252</span>
                </div>
              </div>
              <div
                className="border-t border-dashed border-black my-1.5"
                style={{ borderTop: '1px dashed #000', margin: '6px 0' }}
              />

              {printDoc.type === 'rental' && (
                <div className="space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>FOLIO RENTA:</span>
                    <span>{printDoc.data.rental_number}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Fecha Emisión:</span>
                    <span>{fmtDate(printDoc.data.created_at)}</span>
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div><strong>CLIENTE:</strong> {printDoc.data.customer_name}</div>
                  <div><strong>TEL:</strong> {printDoc.data.customer_phone}</div>
                  <div><strong>DIRECCIÓN:</strong> {printDoc.data.customer_address}</div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div>
                    <strong>EQUIPO:</strong> {printDoc.data.machine_code} - {printDoc.data.machine_brand}{' '}
                    {printDoc.data.machine_model}
                  </div>
                  <div>
                    <strong>PERIODO:</strong> {fmtDate(printDoc.data.start_date)} al{' '}
                    {fmtDate(printDoc.data.end_date)}
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="flex justify-between">
                    <span>Importe Renta:</span>
                    <span>{money(printDoc.data.rental_amount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Flete Entrega:</span>
                    <span>{money(printDoc.data.delivery_fee)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Depósito en Garantía:</span>
                    <span>{money(printDoc.data.deposit_amount)}</span>
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="flex justify-between font-bold text-sm">
                    <span>TOTAL:</span>
                    <span>{money(printDoc.data.total_amount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>PAGADO:</span>
                    <span>{money(printDoc.data.paid_amount)}</span>
                  </div>
                  {Number(printDoc.data.total_amount || 0) - Number(printDoc.data.paid_amount || 0) > 0 && (
                    <div className="flex justify-between font-bold">
                      <span>SALDO POR COBRAR:</span>
                      <span>{money(Number(printDoc.data.total_amount || 0) - Number(printDoc.data.paid_amount || 0))}</span>
                    </div>
                  )}
                  <TicketBarcodeSvg
                    value={printDoc.data.ticket_number || printDoc.data.rental_number}
                    paymentStatus={printDoc.data.payment_status || 'paid'}
                  />
                  <div className="text-[10px] text-justify mt-3">
                    * El cliente se compromete a cuidar el equipo y devolverlo en la fecha acordada con
                    todos sus accesorios. El depósito será devuelto tras la inspección física.
                  </div>
                  <div className="flex justify-between text-center text-[10px] mt-6 pt-4 border-t border-black">
                    <div>Firma Repartidor</div>
                    <div>Firma Cliente de Recibido</div>
                  </div>
                </div>
              )}

              {printDoc.type === 'order' && (
                <div className="space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>ORDEN DE SERVICIO:</span>
                    <span>{printDoc.data.order_number}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Fecha Recibido:</span>
                    <span>{fmtDate(printDoc.data.created_at)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-cyan-700">
                    <span>PROMESA ENTREGA:</span>
                    <span>{printDoc.data.promised_at ? printDoc.data.promised_at.slice(0, 16) : 'N/A'}</span>
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div><strong>CLIENTE:</strong> {printDoc.data.customer_name}</div>
                  <div><strong>TEL:</strong> {printDoc.data.customer_phone || 'N/A'}</div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold">DESGLOSE DE SERVICIOS:</div>
                  {printDoc.data.items &&
                    printDoc.data.items.map((it: any, idx: number) => (
                      <div key={idx} className="flex justify-between">
                        <span>
                          {it.quantity}x {it.description}
                        </span>
                        <span>{money(it.subtotal)}</span>
                      </div>
                    ))}
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="flex justify-between font-bold text-sm">
                    <span>TOTAL:</span>
                    <span>{money(printDoc.data.total_amount)}</span>
                  </div>
                  {printDoc.data.payment_status === 'paid' ||
                  Number(printDoc.data.total_amount || 0) - Number(printDoc.data.paid_amount || 0) <= 0.01 ? (
                    <>
                      <div className="flex justify-between font-bold">
                        <span>TOTAL PAGADO:</span>
                        <span>{money(printDoc.data.total_amount)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-emerald-700">
                        <span>ESTATUS DE PAGO:</span>
                        <span>✓ PAGADO ($0.00 PENDIENTE)</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span>Anticipo / Pagado:</span>
                        <span>{money(printDoc.data.paid_amount)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>SALDO PENDIENTE:</span>
                        <span>{money(printDoc.data.total_amount - printDoc.data.paid_amount)}</span>
                      </div>
                    </>
                  )}
                  {printDoc.data.notes && (
                    <div className="text-[10px] mt-2">
                      <strong>OBSERVACIONES:</strong> {printDoc.data.notes}
                    </div>
                  )}
                  <TicketBarcodeSvg
                    value={printDoc.data.order_number}
                    paymentStatus={
                      printDoc.data.payment_status === 'paid' ||
                      Number(printDoc.data.total_amount || 0) - Number(printDoc.data.paid_amount || 0) <= 0.01
                        ? 'paid'
                        : 'pending'
                    }
                  />
                  <div className="text-[10px] text-center mt-2">
                    {printDoc.data.payment_status === 'paid' ||
                    Number(printDoc.data.total_amount || 0) - Number(printDoc.data.paid_amount || 0) <= 0.01
                      ? '*** SERVICIO PAGADO — Presente este talón para recoger su ropa ***'
                      : '*** Presente este talón para recoger y liquidar su ropa ***'}
                  </div>
                  <div
                    className="text-[9px] text-justify leading-snug mt-2.5 pt-2 border-t border-dashed border-black font-sans"
                    style={{
                      fontSize: '8.5px',
                      lineHeight: '1.25',
                      textAlign: 'justify',
                      marginTop: '6px',
                      paddingTop: '4px',
                      borderTop: '1px dashed #000'
                    }}
                  >
                    <strong>NOTA:</strong> El dueño de este recibo se compromete a retirar su ropa en el término de treinta (30) días, pasado este plazo el dueño de la ropa o artículo detallado en este recibo no tendrá derecho a ningún reclamo. Esta empresa no se hará responsable por los vestidos u otra pieza que se destiñan o se encojan, ni por cualquier objeto de valor que vengan en los vestidos. Los reclamos se hacen dentro de las 24 horas. En caso de perdida de la ropa vestido reconocemos solamente seis(6) veces ei valor del trabajo que cobramos.
                  </div>
                </div>
              )}

              {printDoc.type === 'cycle' && (
                <div className="space-y-1">
                  <div className="flex justify-between font-bold text-xs">
                    <span>TICKET DE LAVANDERÍA:</span>
                    <span>{printDoc.data.ticketNumber || printDoc.data.rentalNumber}</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span>Fecha y Hora:</span>
                    <span>{new Date(printDoc.data.createdAt || Date.now()).toLocaleString('es-MX')}</span>
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div><strong>CLIENTE:</strong> {printDoc.data.customerName}</div>
                  {printDoc.data.customerPhone && (
                    <div><strong>TEL / WA:</strong> {printDoc.data.customerPhone}</div>
                  )}
                  <div className="border-t border-dashed border-black my-1.5" />

                  {/* EQUIPOS INCLUIDOS EN ESTE TICKET */}
                  <div className="font-bold text-[11px] uppercase mb-1">
                    {printDoc.data.machines && printDoc.data.machines.length > 1
                      ? `LAVADO / SECADO EN GRUPO (${printDoc.data.machines.length} EQUIPOS):`
                      : `EQUIPO EN SERVICIO INDIVIDUAL (1):`}
                  </div>

                  {printDoc.data.machines && printDoc.data.machines.length > 0 ? (
                    printDoc.data.machines.map((m: any, idx: number) => (
                      <div key={idx} className="p-1.5 rounded bg-slate-50 border border-slate-200 my-1 text-[11px]">
                        <div className="flex justify-between font-bold">
                          <span>
                            {m.code} · {m.machineType === 'secadora' ? 'Secadora' : 'Lavadora'}
                          </span>
                          <span>{money(m.rentalAmount)}</span>
                        </div>
                        <div className="text-[10px] text-slate-600 flex justify-between mt-0.5">
                          <span>{m.locationInStore || 'Sala'} · {m.durationMinutes} min</span>
                          {m.endsAt && (
                            <span className="font-semibold text-emerald-700">
                              Est. Fin: {new Date(m.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <>
                      <div>
                        <strong>BAHÍA / MÁQUINA:</strong> {printDoc.data.machineCode} ({printDoc.data.locationInStore})
                      </div>
                      <div className="flex justify-between">
                        <span>Duración Ciclo:</span>
                        <span className="font-bold">{printDoc.data.durationMinutes} minutos</span>
                      </div>
                      {printDoc.data.endsAt && (
                        <div className="flex justify-between font-bold text-emerald-700">
                          <span>HORA ESTIMADA FIN:</span>
                          <span>{new Date(printDoc.data.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>Renta Ciclo:</span>
                        <span>{money(printDoc.data.rentalAmount)}</span>
                      </div>
                    </>
                  )}

                  {printDoc.data.supplies && printDoc.data.supplies.length > 0 && (
                    <>
                      <div className="border-t border-dashed border-black my-1.5" />
                      <div className="font-semibold text-[10px] uppercase text-slate-700 mt-1">Insumos Incluidos:</div>
                      {printDoc.data.supplies.map((it: any, idx: number) => (
                        <div key={idx} className="flex justify-between pl-1">
                          <span>{it.quantity}x {it.description}</span>
                          <span>{money(it.quantity * (it.unitPrice ?? it.unit_price ?? 0))}</span>
                        </div>
                      ))}
                    </>
                  )}
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="flex justify-between font-bold text-sm">
                    <span>IMPORTE TOTAL:</span>
                    <span>{money(printDoc.data.totalAmount)}</span>
                  </div>
                  {printDoc.data.paymentStatus === 'paid' ? (
                    <>
                      <div className="flex justify-between font-bold text-xs">
                        <span>TOTAL PAGADO:</span>
                        <span>{money(printDoc.data.totalAmount)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-xs text-emerald-700">
                        <span>ESTATUS:</span>
                        <span>✓ PAGADO / LIQUIDADO</span>
                      </div>
                      <div className="flex justify-between text-[10px]">
                        <span>Forma de Pago:</span>
                        <span className="uppercase">{printDoc.data.paymentMethod}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between font-bold text-xs">
                      <span>SALDO POR COBRAR EN CAJA:</span>
                      <span>
                        {money(
                          Math.max(
                            0,
                            Number(printDoc.data.totalAmount || 0) - Number(printDoc.data.paidAmount || 0)
                          )
                        )}
                      </span>
                    </div>
                  )}

                  <TicketBarcodeSvg
                    value={printDoc.data.ticketNumber || printDoc.data.rentalNumber}
                    paymentStatus={printDoc.data.paymentStatus || 'pending'}
                  />

                  <div className="text-[10px] text-center mt-2 text-slate-600">
                    {printDoc.data.paymentStatus === 'paid' ? (
                      <>
                        <strong>*** TICKET PAGADO EN SU TOTALIDAD ***</strong>
                        <br />
                        ¡Gracias por su visita y preferencia!
                      </>
                    ) : (
                      <>
                        *** Presente este ticket con código de barras en el Área de Cobro ***
                        <br />
                        ¡Gracias por su visita y preferencia!
                      </>
                    )}
                  </div>
                  <div
                    className="text-[9px] text-justify leading-snug mt-2.5 pt-2 border-t border-dashed border-black font-sans"
                    style={{
                      fontSize: '8.5px',
                      lineHeight: '1.25',
                      textAlign: 'justify',
                      marginTop: '6px',
                      paddingTop: '4px',
                      borderTop: '1px dashed #000'
                    }}
                  >
                    <strong>NOTA:</strong> El dueño de este recibo se compromete a retirar su ropa en el término de treinta (30) días, pasado este plazo el dueño de la ropa o artículo detallado en este recibo no tendrá derecho a ningún reclamo. Esta empresa no se hará responsable por los vestidos u otra pieza que se destiñan o se encojan, ni por cualquier objeto de valor que vengan en los vestidos. Los reclamos se hacen dentro de las 24 horas. En caso de perdida de la ropa vestido reconocemos solamente seis(6) veces ei valor del trabajo que cobramos.
                  </div>
                </div>
              )}

              {printDoc.type === 'supply_sale' && (
                <div className="space-y-1">
                  <div className="flex justify-between font-bold text-xs">
                    <span>TICKET DE VENTA DE INSUMOS</span>
                    <span>{printDoc.data.sale_number || printDoc.data.saleNumber}</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span>Fecha:</span>
                    <span>{fmtDate(printDoc.data.created_at || new Date().toISOString())}</span>
                  </div>
                  <div><strong>CLIENTE:</strong> {printDoc.data.customer_name || 'Venta de Mostrador'}</div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold text-[11px]">DETALLE DE ARTÍCULOS:</div>
                  {(printDoc.data.items || []).map((it: any, idx: number) => (
                    <div key={idx} className="flex justify-between">
                      <span>{it.quantity}x {it.description}</span>
                      <span>{money(it.subtotal || it.quantity * (it.unit_price || it.unitPrice || 0))}</span>
                    </div>
                  ))}
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="flex justify-between font-bold text-sm">
                    <span>TOTAL:</span>
                    <span>{money(printDoc.data.total_amount || printDoc.data.totalAmount || 0)}</span>
                  </div>
                  {printDoc.data.payment_status === 'paid' ||
                  Number(printDoc.data.paid_amount ?? 0) >= Number(printDoc.data.total_amount ?? 0) ? (
                    <div className="flex justify-between font-bold text-xs text-emerald-700">
                      <span>ESTATUS:</span>
                      <span>✓ PAGADO / LIQUIDADO</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-[10px]">
                    <span>Forma de pago:</span>
                    <span className="uppercase">{printDoc.data.payment_method || 'Efectivo'}</span>
                  </div>
                  <TicketBarcodeSvg
                    value={printDoc.data.ticket_number || printDoc.data.sale_number || printDoc.data.saleNumber}
                    paymentStatus={
                      printDoc.data.payment_status ||
                      (Number(printDoc.data.paid_amount ?? 0) >= Number(printDoc.data.total_amount ?? 0)
                        ? 'paid'
                        : 'pending')
                    }
                  />
                  <div className="text-[10px] text-center mt-2">
                    *** Insumos para lavandería y cuidado de ropa ***<br />
                    ¡Gracias por su compra!
                  </div>
                </div>
              )}

              {printDoc.type === 'shift_close' && (
                <div className="space-y-1.5 text-[11px]">
                  <div className="text-center font-bold text-xs uppercase bg-slate-100 py-1 border-y border-black">
                    {printDoc.data.isFinalClose
                      ? 'CORTE DE CAJA Y ENTREGA DE TURNO'
                      : 'PRE-ARQUEO PARCIAL DE CAJA'}
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>FOLIO DE CORTE:</span>
                    <span>{printDoc.data.cutFolio}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Turno:</span>
                    <span className="font-bold">{printDoc.data.shiftName} ({printDoc.data.shiftFolio})</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Entrega (Cajero):</span>
                    <span className="font-bold">{printDoc.data.cashierName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Recibe:</span>
                    <span>{printDoc.data.receiverName}</span>
                  </div>
                  <div className="flex justify-between text-[10px]">
                    <span>Apertura:</span>
                    <span>{new Date(printDoc.data.openedAt).toLocaleString('es-MX')}</span>
                  </div>
                  <div className="flex justify-between text-[10px]">
                    <span>Fecha Corte:</span>
                    <span>{new Date(printDoc.data.closedAt).toLocaleString('es-MX')}</span>
                  </div>

                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold uppercase text-[10px]">1. ARQUEO DE EFECTIVO EN CAJA:</div>
                  <div className="flex justify-between">
                    <span>(+) Fondo Inicial de Caja:</span>
                    <span>{money(printDoc.data.openingFloat)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>(+) Cobros en Efectivo:</span>
                    <span>{money(printDoc.data.cashCollected)}</span>
                  </div>
                  {Number(printDoc.data.withdrawals || 0) > 0 && (
                    <div className="py-0.5 text-rose-900">
                      <div className="flex justify-between font-semibold">
                        <span>(-) Disposición / Retiros:</span>
                        <span>-{money(printDoc.data.withdrawals)}</span>
                      </div>
                      {printDoc.data.withdrawalsConcept && (
                        <div className="text-[10px] pl-1 text-slate-700">
                          • Concepto: {printDoc.data.withdrawalsConcept}
                        </div>
                      )}
                    </div>
                  )}
                  {Number(printDoc.data.lunchPayment || 0) > 0 && (
                    <div className="py-0.5 text-orange-900">
                      <div className="flex justify-between font-semibold">
                        <span>(-) Pago de Almuerzos:</span>
                        <span>-{money(printDoc.data.lunchPayment)}</span>
                      </div>
                      {printDoc.data.lunchNotes && (
                        <div className="text-[10px] pl-1 text-slate-700">
                          • Detalle: {printDoc.data.lunchNotes}
                        </div>
                      )}
                    </div>
                  )}
                  {Number(printDoc.data.ironerDeduction || 0) > 0 && (
                    <div className="py-0.5 text-purple-900">
                      <div className="flex justify-between font-semibold">
                        <span>(-) Pago Planchador:</span>
                        <span>-{money(printDoc.data.ironerDeduction)}</span>
                      </div>
                      <div className="text-[10px] pl-1 text-slate-700">
                        • Desglose: {printDoc.data.ironedPiecesCount || 0} prendas planchadas (Total planchado: {money(printDoc.data.ironedRevenueTotal)})
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between font-bold border-t border-dotted border-black pt-0.5">
                    <span>(=) EFECTIVO ESPERADO EN CAJA:</span>
                    <span>{money(printDoc.data.expectedCash)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>EFECTIVO FÍSICO CONTADO:</span>
                    <span>{money(printDoc.data.countedCash)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>DIFERENCIA DE ARQUEO:</span>
                    <span>
                      {Math.abs(Number(printDoc.data.cashDifference || 0)) < 0.01
                        ? '$0.00 (CUADRE EXACTO)'
                        : Number(printDoc.data.cashDifference) > 0
                        ? `+${money(printDoc.data.cashDifference)} (SOBRANTE)`
                        : `${money(printDoc.data.cashDifference)} (FALTANTE)`}
                    </span>
                  </div>

                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold uppercase text-[10px]">2. INGRESOS COBRADOS EN EL TURNO:</div>
                  <div className="flex justify-between">
                    <span>• Efectivo:</span>
                    <span>{money(printDoc.data.cashCollected)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>• Tarjeta:</span>
                    <span>{money(printDoc.data.cardCollected)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>• Transferencia:</span>
                    <span>{money(printDoc.data.transferCollected)}</span>
                  </div>
                  <div className="flex justify-between font-bold border-t border-dotted border-black pt-0.5">
                    <span>TOTAL COBRADO EN VENTAS:</span>
                    <span>{money(printDoc.data.totalCollected)}</span>
                  </div>
                  <div className="text-[10px] text-slate-700 pl-1">
                    <div>Ciclos Sala: {money(printDoc.data.cyclesCollected)}</div>
                    <div>Órdenes Lavandería: {money(printDoc.data.ordersCollected)}</div>
                    <div>Insumos: {money(printDoc.data.suppliesCollected)}</div>
                  </div>

                  {/* SECCIÓN CRÍTICA: ÓRDENES ABIERTAS / AÚN NO ENTREGADAS */}
                  <div className="border-t-2 border-black my-1.5" />
                  <div className="font-bold uppercase text-[10px]">
                    3. ÓRDENES ABIERTAS / PENDIENTES DE ENTREGAR ({(printDoc.data.openUndeliveredOrders || []).length}):
                  </div>
                  {(printDoc.data.openUndeliveredOrders || []).length === 0 ? (
                    <div className="text-[10px] italic">Sin órdenes pendientes de entrega.</div>
                  ) : (
                    <div className="space-y-1">
                      {(printDoc.data.openUndeliveredOrders || []).map((ord: any, idx: number) => (
                        <div key={idx} className="p-1 border border-slate-300 rounded text-[10px]">
                          <div className="flex justify-between font-bold">
                            <span>{ord.orderNumber} · {ord.customerName}</span>
                            <span>[{ord.statusLabel}]</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Total: {money(ord.totalAmount)} | Pagado: {money(ord.paidAmount)}</span>
                            <span className="font-bold">
                              {ord.balanceDue > 0.01 ? `Por cobrar: ${money(ord.balanceDue)}` : 'PAGADA (Por entregar)'}
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-[10px] pt-0.5">
                        <span>SALDO POR COBRAR AL ENTREGAR ÓRDENES:</span>
                        <span>{money(printDoc.data.openOrdersPendingBalance)}</span>
                      </div>
                    </div>
                  )}

                  {/* SECCIÓN CRÍTICA: TICKETS DE CICLOS EN SALA EN CURSO O SIN COBRAR */}
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold uppercase text-[10px]">
                    4. CICLOS EN SALA / TICKETS ABIERTOS ({(printDoc.data.openCycleAndSupplyTickets || []).length}):
                  </div>
                  {(printDoc.data.openCycleAndSupplyTickets || []).length === 0 ? (
                    <div className="text-[10px] italic">Sin tickets ni ciclos pendientes en sala.</div>
                  ) : (
                    <div className="space-y-1">
                      {(printDoc.data.openCycleAndSupplyTickets || []).map((tk: any, idx: number) => (
                        <div key={idx} className="p-1 border border-slate-300 rounded text-[10px]">
                          <div className="flex justify-between font-bold">
                            <span>{tk.barcode} · {tk.customerName}</span>
                            <span>{tk.operationalStatus === 'active' ? 'EN CICLO' : 'FINALIZADO'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="truncate max-w-[160px]">{tk.conceptSummary}</span>
                            <span className="font-bold">
                              {tk.balanceDue > 0.01 ? `Debe: ${money(tk.balanceDue)}` : 'PAGADO (En uso)'}
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="flex justify-between font-bold text-[10px] pt-0.5">
                        <span>SALDO PENDIENTE TICKETS SALA:</span>
                        <span>{money(printDoc.data.openTicketsPendingBalance)}</span>
                      </div>
                    </div>
                  )}

                  {/* SECCIÓN: PARTIDAS Y TICKETS ANULADOS (AUDITORÍA ADMIN) */}
                  {printDoc.data.cancellations && printDoc.data.cancellations.length > 0 && (
                    <>
                      <div className="border-t border-dashed border-black my-1.5" />
                      <div className="font-bold uppercase text-[10px] text-rose-700">
                        5. ANULACIONES Y CANCELACIONES ({(printDoc.data.cancellations || []).length}):
                      </div>
                      <div className="space-y-1">
                        {printDoc.data.cancellations.map((cn: any, idx: number) => (
                          <div key={idx} className="p-1 border border-rose-300 rounded text-[9px]">
                            <div className="flex justify-between font-bold">
                              <span>{cn.ticketNumber} · {cn.cancellationType === 'ticket' ? 'TICKET ANULADO' : 'PARTIDA'}</span>
                              <span>{money(cn.amount)}</span>
                            </div>
                            <div>{cn.concept}</div>
                            <div className="text-[8px] text-slate-700">
                              Equipo: <strong>{cn.machineCode || 'N/A'}</strong> · Terminal: <strong>{cn.workstationId || 'Local'}</strong>
                            </div>
                            <div className="text-[8px] italic text-slate-600">
                              Por: {cn.username} · Motivo: {cn.reason}
                            </div>
                          </div>
                        ))}
                        <div className="flex justify-between font-bold text-[10px] pt-0.5 text-rose-700">
                          <span>TOTAL ANULADO EN TURNO:</span>
                          <span>{money(printDoc.data.cancellationsTotal)}</span>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="border-t-2 border-black my-1.5 pt-1 flex justify-between font-bold text-xs">
                    <span>CARTERA TOTAL POR COBRAR SIG. TURNO:</span>
                    <span>{money(printDoc.data.totalPendingToCollectNextShift)}</span>
                  </div>

                  {printDoc.data.notes && (
                    <div className="text-[10px] mt-1">
                      <strong>OBSERVACIONES DE ENTREGA:</strong> {printDoc.data.notes}
                    </div>
                  )}

                  <TicketBarcodeSvg value={printDoc.data.cutFolio} paymentStatus="paid" />

                  <div className="grid grid-cols-2 gap-4 pt-6 mt-3 text-center text-[10px]">
                    <div className="border-t border-black pt-1">
                      Firma Entrega Turno<br />
                      <strong>{printDoc.data.cashierName}</strong>
                    </div>
                    <div className="border-t border-black pt-1">
                      Firma Recibe Conformidad<br />
                      <strong>{printDoc.data.receiverName}</strong>
                    </div>
                  </div>
                </div>
              )}

              {printDoc.type === 'ironing_detail' && (
                <div className="space-y-1">
                  <div
                    className="text-center font-bold text-xs uppercase tracking-wide py-1 px-2 rounded mb-2"
                    style={{ background: '#f3e8ff', color: '#581c87', border: '1px solid #d8b4fe' }}
                  >
                    Liquidación de Planchado
                  </div>
                  <div className="flex justify-between">
                    <span>Folio / Turno:</span>
                    <span className="font-bold">{printDoc.data.cutFolio}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Fecha / Hora:</span>
                    <span>{printDoc.data.dateStr}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Turno:</span>
                    <span>{printDoc.data.shiftName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cajero(a):</span>
                    <span>{printDoc.data.cashierName}</span>
                  </div>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="font-bold uppercase text-[10px]">
                    DETALLE DE SERVICIOS PLANCHADOS ({printDoc.data.items?.length || 0}):
                  </div>
                  {!printDoc.data.items || printDoc.data.items.length === 0 ? (
                    <div className="text-center py-2 text-slate-500 italic">
                      No se registraron prendas planchadas en este turno.
                    </div>
                  ) : (
                    printDoc.data.items.map((it: any, idx: number) => (
                      <div key={idx} className="py-1 border-b border-dotted border-slate-300">
                        <div className="flex justify-between font-bold">
                          <span>
                            {it.orderNumber} · {it.customerName}
                          </span>
                          <span className="text-purple-900">+{money(it.ironerAmount)}</span>
                        </div>
                        <div className="text-[10px] text-slate-700 flex justify-between">
                          <span>
                            {it.qty} pza(s) · {it.itemDesc}
                          </span>
                          <span>Cobrado: {money(it.subtotal)}</span>
                        </div>
                        <div className="text-[9px] text-purple-700 italic">
                          Cálculo: ({money(it.subtotal)} × 15) / 65
                        </div>
                      </div>
                    ))
                  )}
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span>Total Prendas Planchadas:</span>
                      <span className="font-bold">{printDoc.data.ironedPiecesCount || 0} pzas</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Total Facturado de Planchado:</span>
                      <span className="font-bold">{money(printDoc.data.ironedRevenueTotal || 0)}</span>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-600">
                      <span>Regla de Comisión:</span>
                      <span>$15 por cada $65 (~23.08%)</span>
                    </div>
                  </div>
                  <div className="border-t-2 border-black my-1.5 pt-1 flex justify-between font-black text-sm text-purple-950">
                    <span>TOTAL A PAGAR PLANCHADOR:</span>
                    <span>{money(printDoc.data.ironerDeduction || 0)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-6 mt-4 text-center text-[10px]">
                    <div className="border-t border-black pt-1">
                      Firma Planchador<br />
                      <strong>(Recibí de Conformidad)</strong>
                    </div>
                    <div className="border-t border-black pt-1">
                      Firma Cajero / Entrega<br />
                      <strong>{printDoc.data.cashierName}</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-between items-center gap-2 pt-2 border-t">
              <div>
                {printDoc.type !== 'shift_close' &&
                  printDoc.type !== 'ironing_detail' &&
                  printDoc.data.paymentStatus !== 'paid' &&
                  printDoc.data.payment_status !== 'paid' && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        const code =
                          printDoc.data.ticketNumber ||
                          printDoc.data.rentalNumber ||
                          printDoc.data.rental_number ||
                          printDoc.data.order_number ||
                          printDoc.data.sale_number ||
                          printDoc.data.saleNumber
                        setPrintDoc(null)
                        if (code) openTicketInCheckout(code)
                      }}
                      className="bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-400 font-bold text-xs"
                    >
                      <Barcode className="w-4 h-4 mr-1.5" /> Ir a Cobrar este Ticket en Caja
                    </Button>
                  )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setPrintDoc(null)}>
                  Cerrar
                </Button>
                <Button
                  variant="primary"
                  onClick={triggerPrint}
                  className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
                >
                  <Printer className="w-4 h-4 mr-1.5" />{' '}
                  {printDoc.type === 'shift_close'
                    ? 'Imprimir Arqueo / Corte de Caja'
                    : printDoc.type === 'ironing_detail'
                    ? 'Imprimir Ticket de Planchado'
                    : 'Imprimir Ticket con Código de Barras'}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: INICIAR TURNO / ABRIR CAJA DE LAVANDERÍA
          ===================================================================== */}
      {showOpenShiftModal && (
        <Modal
          open={showOpenShiftModal}
          onClose={() => setShowOpenShiftModal(false)}
          title="Iniciar Turno y Apertura de Caja — Lavandería"
          size="md"
        >
          <form onSubmit={handleOpenShift} className="p-4 space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200">
              <div className="font-bold text-sm">Apertura de Turno Operativo</div>
              <p className="text-[11px] mt-0.5">
                Registra el fondo fijo en efectivo con el que inicia la caja. Las órdenes abiertas de turnos previos se mantienen en seguimiento hasta su liquidación y entrega.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Nombre del Cajero / Responsable *">
                <Input
                  value={openShiftForm.cashierName}
                  onChange={(e) => setOpenShiftForm({ ...openShiftForm, cashierName: e.target.value })}
                  placeholder="Ej. María Fernanda López"
                  required
                />
              </Field>
              <Field label="Turno *">
                <Select
                  value={openShiftForm.shiftName}
                  onChange={(e) => setOpenShiftForm({ ...openShiftForm, shiftName: e.target.value as any })}
                >
                  <option value="Matutino">Matutino</option>
                  <option value="Vespertino">Vespertino</option>
                  <option value="Nocturno">Nocturno</option>
                  <option value="Turno Completo">Turno Completo</option>
                </Select>
              </Field>
            </div>

            <Field label="Fondo Inicial en Efectivo (Morralla / Cambio en Caja) *">
              <Input
                type="number"
                min={0}
                step="0.50"
                value={openShiftForm.openingFloat}
                onChange={(e) => setOpenShiftForm({ ...openShiftForm, openingFloat: parseFloat(e.target.value) || 0 })}
                required
              />
            </Field>

            <Field label="Observaciones al Recibir el Turno (Opcional)">
              <Textarea
                rows={2}
                placeholder="Ej. Se reciben órdenes en lavado del turno anterior y máquinas operando con normalidad..."
                value={openShiftForm.notes}
                onChange={(e) => setOpenShiftForm({ ...openShiftForm, notes: e.target.value })}
              />
            </Field>

            {/* RESUMEN DE ÓRDENES ABIERTAS QUE RECIBE ESTE TURNO */}
            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1">
              <div className="font-bold text-amber-900 dark:text-amber-200">
                Estado actual al abrir turno:
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-300 flex flex-wrap gap-4">
                <span>
                  • <strong>{shiftCloseoutSummary.openUndeliveredOrders.length}</strong> orden(es) de lavandería pendientes de entregar
                </span>
                <span>
                  • <strong>{shiftCloseoutSummary.openCycleAndSupplyTickets.length}</strong> ticket(s) / ciclo(s) en sala activos o por cobrar
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" type="button" onClick={() => setShowOpenShiftModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                type="submit"
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" /> Abrir Turno de Caja
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: ARQUEO Y CIERRE DE CAJA (CONTEMPLANDO ÓRDENES ABIERTAS / NO ENTREGADAS)
          ===================================================================== */}
      {showCloseShiftModal && (
        <Modal
          open={showCloseShiftModal}
          onClose={() => setShowCloseShiftModal(false)}
          title="Arqueo y Corte de Caja de Lavandería (Con Traspaso de Órdenes Abiertas)"
          size="xl"
        >
          <div className="p-4 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
            {/* BANNER DE TURNO */}
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-bold">
                  {activeShift
                    ? `Turno Activo: ${activeShift.shiftName} · Folio ${activeShift.folio}`
                    : 'Arqueo y Corte General del Día'}
                </div>
                <div className="text-base font-black mt-0.5">
                  Responsable: {activeShift?.cashierName || openShiftForm.cashierName}
                </div>
                <div className="text-[11px] text-slate-300">
                  Desde: {new Date(shiftCloseoutSummary.shiftStartIso).toLocaleString('es-MX')}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="px-3 py-2 rounded-lg bg-white/10 border border-white/15 text-right">
                  <div className="text-[10px] uppercase text-indigo-200">Total Cobrado en Turno</div>
                  <div className="text-lg font-black text-emerald-400">
                    {money(shiftCloseoutSummary.totalCollected)}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg bg-amber-500/20 border border-amber-400/40 text-right">
                  <div className="text-[10px] uppercase text-amber-200">Por Cobrar en Órdenes / Tickets Abiertos</div>
                  <div className="text-lg font-black text-amber-300">
                    {money(shiftCloseoutSummary.totalPendingToCollectNextShift)}
                  </div>
                </div>
              </div>
            </div>

            {/* BLOQUE 1: CUADRE DE EFECTIVO E INGRESOS COBRADOS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* COLUMNA IZQUIERDA: DESGLOSE DE INGRESOS Y EFECTIVO ESPERADO */}
              <div className="p-3.5 rounded-xl border border-line bg-surface-muted/40 space-y-2.5">
                <div className="font-bold text-sm text-ink flex items-center gap-2 border-b border-line pb-2">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  1. Resumen de Ingresos Cobrados y Efectivo en Caja
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-ink-soft">(+) Fondo Inicial de Caja:</span>
                    <span className="font-bold text-ink">{money(shiftCloseoutSummary.openingFloat)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-soft">(+) Cobros en Efectivo:</span>
                    <span className="font-bold text-emerald-600">{money(shiftCloseoutSummary.cashCollected)}</span>
                  </div>
                  {shiftCloseoutSummary.withdrawals > 0 && (
                    <div className="flex justify-between text-rose-600">
                      <span>(-) Disposiciones / Retiros de Caja:</span>
                      <span className="font-bold">-{money(shiftCloseoutSummary.withdrawals)}</span>
                    </div>
                  )}
                  {shiftCloseoutSummary.lunchPayment > 0 && (
                    <div className="flex justify-between text-orange-600">
                      <span>(-) Pago de Almuerzos:</span>
                      <span className="font-bold">-{money(shiftCloseoutSummary.lunchPayment)}</span>
                    </div>
                  )}
                  {shiftCloseoutSummary.ironerDeduction > 0 && (
                    <div className="p-2 rounded bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-300 space-y-1">
                      <div className="flex justify-between items-center font-bold">
                        <span>(-) Deducción Pago Planchador:</span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">-{money(shiftCloseoutSummary.ironerDeduction)}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setPrintDoc({
                                type: 'ironing_detail',
                                title: `Detalle de Planchado — ${shiftCloseoutSummary.cutFolio || activeShift?.folio || 'TURNO ACTUAL'}`,
                                data: {
                                  cutFolio: shiftCloseoutSummary.cutFolio || activeShift?.folio || 'TURNO ACTUAL',
                                  dateStr: fmtDate(new Date().toISOString()),
                                  shiftName: activeShift?.shiftName || 'Turno General',
                                  cashierName: activeShift?.cashierName || openShiftForm.cashierName || 'Cajero en Turno',
                                  items: shiftCloseoutSummary.ironedDetails,
                                  ironedPiecesCount: shiftCloseoutSummary.ironedPiecesCount,
                                  ironedRevenueTotal: shiftCloseoutSummary.ironedRevenueTotal,
                                  ironerDeduction: shiftCloseoutSummary.ironerDeduction
                                }
                              })
                            }}
                            className="bg-purple-100 hover:bg-purple-200 text-purple-900 border border-purple-300 text-[10px] py-0.5 px-2 font-bold flex items-center gap-1 shadow-xs"
                            title="Imprimir ticket exclusivo para liquidación y comprobante del planchador"
                          >
                            <Printer className="w-3 h-3 mr-0.5" /> Ticket Planchador
                          </Button>
                        </div>
                      </div>
                      <div className="text-[11px] text-purple-700 dark:text-purple-400 pl-1">
                        • Desglose: <strong>{shiftCloseoutSummary.ironedPiecesCount} prendas planchadas</strong> ({money(shiftCloseoutSummary.ironedRevenueTotal)} facturado · Regla: $15 por cada $65)
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between pt-1.5 border-t border-line font-black text-sm text-ink">
                    <span>(=) Efectivo Esperado en Caja:</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {money(shiftCloseoutSummary.expectedCash)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-line-subtle space-y-1 text-[11px]">
                  <div className="font-bold text-ink-soft uppercase text-[10px]">Otros Medios de Pago Cobrados:</div>
                  <div className="flex justify-between">
                    <span>• Tarjeta Débito / Crédito:</span>
                    <span className="font-semibold">{money(shiftCloseoutSummary.cardCollected)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>• Transferencia Bancaria:</span>
                    <span className="font-semibold">{money(shiftCloseoutSummary.transferCollected)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-line-subtle font-bold text-ink">
                    <span>Total Ingresos Cobrados (Efectivo + Banco):</span>
                    <span>{money(shiftCloseoutSummary.totalCollected)}</span>
                  </div>
                  <div className="text-[10px] text-ink-soft pt-1">
                    Ciclos en Sala: <strong>{money(shiftCloseoutSummary.cyclesCollected)}</strong> · Órdenes Lavandería:{' '}
                    <strong>{money(shiftCloseoutSummary.ordersCollected)}</strong> · Insumos:{' '}
                    <strong>{money(shiftCloseoutSummary.suppliesCollected)}</strong>
                  </div>
                </div>
              </div>

              {/* COLUMNA DERECHA: CAPTURA DE CONTEO FÍSICO Y RETIROS */}
              <div className="p-3.5 rounded-xl border border-line bg-surface space-y-3">
                <div className="font-bold text-sm text-ink flex items-center gap-2 border-b border-line pb-2">
                  <Receipt className="w-4 h-4 text-indigo-600" />
                  2. Captura de Arqueo Físico y Entrega
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Efectivo Físico Contado en Caja ($)">
                    <Input
                      type="number"
                      min={0}
                      step="0.25"
                      value={closeShiftForm.countedCash}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, countedCash: e.target.value })}
                      className="font-black text-sm"
                    />
                  </Field>
                  <Field label="Disposiciones / Retiros de Caja ($)">
                    <Input
                      type="number"
                      min={0}
                      step="0.25"
                      value={closeShiftForm.cashWithdrawals}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, cashWithdrawals: e.target.value })}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Concepto de Disposición / Retiro">
                    <Input
                      placeholder="Ej. Retiro a bóveda, pago a proveedor..."
                      value={closeShiftForm.withdrawalsConcept}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, withdrawalsConcept: e.target.value })}
                    />
                  </Field>
                  <Field label="Pago de Almuerzos ($) (Monto Variable)">
                    <Input
                      type="number"
                      min={0}
                      step="0.25"
                      value={closeShiftForm.lunchPayment}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, lunchPayment: e.target.value })}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Detalle / Personal de Almuerzo">
                    <Input
                      placeholder="Ej. Almuerzo de turno / 2 personas"
                      value={closeShiftForm.lunchNotes}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, lunchNotes: e.target.value })}
                    />
                  </Field>
                  <Field label="Recibe Turno / Corte">
                    <Input
                      placeholder="Ej. Turno Vespertino / Administración"
                      value={closeShiftForm.receiverName}
                      onChange={(e) => setCloseShiftForm({ ...closeShiftForm, receiverName: e.target.value })}
                    />
                  </Field>
                </div>

                {/* DIFERENCIA DE ARQUEO */}
                <div
                  className={`p-2.5 rounded-xl border flex items-center justify-between font-bold ${
                    Math.abs(shiftCloseoutSummary.cashDifference) < 0.01
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : shiftCloseoutSummary.cashDifference > 0
                      ? 'bg-blue-50 border-blue-300 text-blue-900 dark:bg-blue-950/30 dark:text-blue-200'
                      : 'bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/30 dark:text-rose-200'
                  }`}
                >
                  <span>Resultado del Arqueo de Efectivo:</span>
                  <span className="text-sm font-black">
                    {Math.abs(shiftCloseoutSummary.cashDifference) < 0.01
                      ? '$0.00 (Cuadre Exacto)'
                      : shiftCloseoutSummary.cashDifference > 0
                      ? `+${money(shiftCloseoutSummary.cashDifference)} (Sobrante)`
                      : `${money(shiftCloseoutSummary.cashDifference)} (Faltante)`}
                  </span>
                </div>
              </div>
            </div>

            {/* BLOQUE 2: ÓRDENES ABIERTAS / AÚN NO ENTREGADAS Y CICLOS EN CURSO QUE QUEDAN PENDIENTES */}
            <div className="p-4 rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black text-sm text-amber-950 dark:text-amber-100 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    3. Órdenes Abiertas / No Entregadas y Tickets en Curso al Momento del Corte
                  </div>
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">
                    Estas órdenes y tickets se imprimen automáticamente en el acta de arqueo/corte para que el siguiente turno dé seguimiento a su entrega y cobro.
                  </div>
                </div>
                <div className="px-3 py-1 rounded-lg bg-amber-600 text-white font-black text-xs">
                  Saldo por cobrar al entregar: {money(shiftCloseoutSummary.totalPendingToCollectNextShift)}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* SUBTABLA A: ÓRDENES DE LAVANDERÍA AÚN NO ENTREGADAS */}
                <div className="bg-surface rounded-xl border border-line p-3 space-y-2">
                  <div className="flex items-center justify-between font-bold text-ink">
                    <span className="flex items-center gap-1.5">
                      <Shirt className="w-4 h-4 text-indigo-600" />
                      Órdenes Pendientes de Entregar ({shiftCloseoutSummary.openUndeliveredOrders.length})
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      Por cobrar: {money(shiftCloseoutSummary.openOrdersPendingBalance)}
                    </span>
                  </div>

                  {shiftCloseoutSummary.openUndeliveredOrders.length === 0 ? (
                    <div className="p-3 text-center text-ink-soft bg-surface-muted rounded-lg">
                      Todas las órdenes de lavandería han sido entregadas.
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-line-subtle">
                      {shiftCloseoutSummary.openUndeliveredOrders.map((ord) => (
                        <div key={ord.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <div>
                            <div className="font-bold text-ink">
                              <span className="font-mono text-indigo-600 dark:text-indigo-400">{ord.orderNumber}</span> ·{' '}
                              {ord.customerName}
                            </div>
                            <div className="text-[10px] text-ink-soft">
                              Estatus: <strong>{ord.statusLabel}</strong> · Total: {money(ord.totalAmount)} · Anticipo:{' '}
                              {money(ord.paidAmount)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {ord.balanceDue > 0.01 ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                                Debe {money(ord.balanceDue)}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                Pagada · Por entregar
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* SUBTABLA B: TICKETS DE CICLOS EN SALA / INSUMOS EN CURSO O PENDIENTES DE COBRO */}
                <div className="bg-surface rounded-xl border border-line p-3 space-y-2">
                  <div className="flex items-center justify-between font-bold text-ink">
                    <span className="flex items-center gap-1.5">
                      <WashingMachine className="w-4 h-4 text-emerald-600" />
                      Ciclos en Sala / Tickets Abiertos ({shiftCloseoutSummary.openCycleAndSupplyTickets.length})
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      Por cobrar: {money(shiftCloseoutSummary.openTicketsPendingBalance)}
                    </span>
                  </div>

                  {shiftCloseoutSummary.openCycleAndSupplyTickets.length === 0 ? (
                    <div className="p-3 text-center text-ink-soft bg-surface-muted rounded-lg">
                      No hay tickets de sala pendientes de cobro ni lavadoras en ciclo activo.
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-y-auto divide-y divide-line-subtle">
                      {shiftCloseoutSummary.openCycleAndSupplyTickets.map((tk) => (
                        <div key={tk.barcode} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="font-bold text-ink truncate">
                              <span className="font-mono text-emerald-600 dark:text-emerald-400">{tk.barcode}</span> ·{' '}
                              {tk.customerName}
                            </div>
                            <div className="text-[10px] text-ink-soft truncate">
                              {tk.operationalStatusLabel} · {(tk as any).conceptSummary || `${tk.machines?.length || 0} equipo(s)`}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {tk.balanceDue > 0.01 ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                                Debe {money(tk.balanceDue)}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[10px]">
                                Pagado · En ciclo
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* AUDITORÍA DE PARTIDAS Y TICKETS ELIMINADOS EN EL TURNO */}
              {shiftCloseoutSummary.cancellations && shiftCloseoutSummary.cancellations.length > 0 && (
                <div className="bg-rose-50/70 dark:bg-rose-950/30 rounded-xl border border-rose-300 dark:border-rose-800 p-3.5 space-y-2">
                  <div className="flex items-center justify-between font-bold text-rose-900 dark:text-rose-200 text-xs uppercase">
                    <span className="flex items-center gap-1.5">
                      <Trash2 className="w-4 h-4 text-rose-600" />
                      Partidas y Tickets Eliminados / Cancelados ({shiftCloseoutSummary.cancellations.length})
                    </span>
                    <span>Total Anulado: {money(shiftCloseoutSummary.cancellationsTotal)}</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-rose-200 dark:divide-rose-900">
                    {shiftCloseoutSummary.cancellations.map((c) => (
                      <div key={c.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]">
                        <div>
                          <div className="font-bold text-ink">
                            <span className="font-mono text-rose-700 dark:text-rose-400">{c.ticketNumber}</span> · {c.concept}
                          </div>
                          <div className="text-[10px] text-ink-soft">
                            Equipo: <strong className="text-cyan-700 dark:text-cyan-300">{c.machineCode || 'N/A'}</strong> · Terminal: <strong>{c.workstationId || 'Local'}</strong> · Por: <strong>{c.username}</strong>
                          </div>
                          <div className="text-[10px] italic text-rose-800 dark:text-rose-300">
                            Motivo: {c.reason}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-rose-700 dark:text-rose-400 shrink-0">
                          {money(c.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Field label="Observaciones del Corte / Notas para el Siguiente Turno">
              <Input
                placeholder="Ej. Quedan 2 órdenes listas en anaquel pendientes de que pase el cliente por la tarde..."
                value={closeShiftForm.notes}
                onChange={(e) => setCloseShiftForm({ ...closeShiftForm, notes: e.target.value })}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowCloseShiftModal(false)}>
                Cancelar
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => handlePrintOrFinalizeShiftClose(false)}
                  className="border border-indigo-400 text-indigo-700 dark:text-indigo-300 font-bold"
                >
                  <Printer className="w-4 h-4 mr-1.5" /> Imprimir Pre-Arqueo (Sin cerrar turno)
                </Button>
                <Button
                  variant="primary"
                  type="button"
                  onClick={() => handlePrintOrFinalizeShiftClose(true)}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4 mr-1.5" /> Cerrar Caja e Imprimir Corte Final
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: DISPOSICIÓN DE EFECTIVO / RETIRO DE CAJA
          ===================================================================== */}
      {showWithdrawalModal && (
        <Modal
          open={showWithdrawalModal}
          onClose={() => setShowWithdrawalModal(false)}
          title="Disposición de Efectivo (Retiro de Gaveta)"
          size="md"
        >
          <form onSubmit={handleSaveWithdrawal} className="p-4 space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
              Registra una salida de dinero en efectivo de la gaveta especificando el monto y el concepto o destino del retiro (ej. resguardo en bóveda o pagos).
            </div>

            <Field label="Monto a Retirar ($ USD)" required hint="Monto en efectivo que se retira de la gaveta">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                autoFocus
                placeholder="0.00"
                value={withdrawalForm.amount}
                onChange={(e) => setWithdrawalForm({ ...withdrawalForm, amount: e.target.value })}
                className="font-black text-base"
                required
              />
            </Field>

            <Field label="Concepto / Motivo de la Disposición" required hint="Ej. Retiro a bóveda / banco, pago a proveedor, anticipo">
              <Input
                placeholder="Escribe el concepto del retiro..."
                value={withdrawalForm.concept}
                onChange={(e) => setWithdrawalForm({ ...withdrawalForm, concept: e.target.value })}
                required
              />
            </Field>

            <Field label="Autorizado / Retirado por" hint="Cajero o responsable que retira el efectivo">
              <Input
                placeholder="Nombre del responsable"
                value={withdrawalForm.authorizedBy || activeShift?.cashierName || ''}
                onChange={(e) => setWithdrawalForm({ ...withdrawalForm, authorizedBy: e.target.value })}
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowWithdrawalModal(false)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit" className="bg-amber-600 hover:bg-amber-700 text-white font-bold">
                <ArrowUpRight className="w-4 h-4 mr-1.5" /> Confirmar Disposición
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: PAGO DE ALMUERZO (GASTO VARIABLE)
          ===================================================================== */}
      {showLunchModal && (
        <Modal
          open={showLunchModal}
          onClose={() => setShowLunchModal(false)}
          title="Registrar Pago de Almuerzo"
          size="md"
        >
          <form onSubmit={handleSaveLunch} className="p-4 space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 text-orange-900 dark:text-orange-200 text-xs">
              Registra el gasto de almuerzo pagado con efectivo de la gaveta. Este concepto se deducirá automáticamente del arqueo de efectivo en el corte.
            </div>

            <Field label="Monto del Almuerzo ($ USD)" required hint="Monto variable pagado por el almuerzo">
              <Input
                type="number"
                min="0.01"
                step="0.01"
                autoFocus
                placeholder="0.00"
                value={lunchForm.amount}
                onChange={(e) => setLunchForm({ ...lunchForm, amount: e.target.value })}
                className="font-black text-base"
                required
              />
            </Field>

            <Field label="Detalle / Personal de Almuerzo" hint="Ej. Almuerzo turno matutino (2 personas), Almuerzo María">
              <Input
                placeholder="Detalle del almuerzo..."
                value={lunchForm.notes}
                onChange={(e) => setLunchForm({ ...lunchForm, notes: e.target.value })}
              />
            </Field>

            <Field label="Entregado / Pagado por" hint="Cajero que realizó el pago">
              <Input
                placeholder="Nombre del cajero"
                value={lunchForm.recipient || activeShift?.cashierName || ''}
                onChange={(e) => setLunchForm({ ...lunchForm, recipient: e.target.value })}
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowLunchModal(false)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit" className="bg-orange-600 hover:bg-orange-700 text-white font-bold">
                <Utensils className="w-4 h-4 mr-1.5" /> Confirmar Pago Almuerzo
              </Button>
            </div>
          </form>
        </Modal>
      )}



      {/* =====================================================================
          MODAL 6: ALTA / EDICIÓN DE CLIENTE
          ===================================================================== */}
      {showCustomerModal && (
        <Modal
          open={showCustomerModal}
          onClose={() => setShowCustomerModal(false)}
          title={editingCustomer?.id ? 'Editar Cliente de Lavandería' : 'Alta de Nuevo Cliente'}
          size="md"
        >
          <form onSubmit={handleSaveCustomer} className="p-4 space-y-4 text-xs">
            <Field label="Nombre Completo del Cliente *">
              <Input
                placeholder="Ej. Roberto Morales Sánchez"
                value={editingCustomer?.name || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, name: e.target.value })}
                required
              />
            </Field>

            <Field label="Teléfono de Contacto / WhatsApp">
              <Input
                placeholder="Ej. 477 123 4567"
                value={editingCustomer?.phone || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, phone: e.target.value })}
              />
            </Field>

            <Field label="Dirección de Entrega a Domicilio">
              <Textarea
                rows={2}
                placeholder="Calle, número exterior/interior, colonia y referencias..."
                value={editingCustomer?.address || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, address: e.target.value })}
              />
            </Field>

            <Field label="Notas Internas / Preferencias">
              <Textarea
                rows={2}
                placeholder="Ej. Prefiere entrega por las mañanas, usar suavizante neutro, timbre no sirve..."
                value={editingCustomer?.notes || ''}
                onChange={(e) => setEditingCustomer({ ...editingCustomer, notes: e.target.value })}
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" type="button" onClick={() => setShowCustomerModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={savingCustomer}
                className="bg-cyan-600 hover:bg-cyan-700 text-white"
              >
                {savingCustomer ? 'Guardando...' : editingCustomer?.id ? 'Actualizar Cliente' : 'Guardar Cliente'}
              </Button>
            </div>
          </form>
        </Modal>
      )}



      {/* =====================================================================
          MODAL 7: HISTORIAL COMPLETO DEL CLIENTE
          ===================================================================== */}
      {showCustomerHistoryModal && selectedCustomerForHistory && (
        <Modal
          open={showCustomerHistoryModal}
          onClose={() => setShowCustomerHistoryModal(false)}
          title={`Historial de Operaciones: ${selectedCustomerForHistory.name}`}
          size="xl"
        >
          <div className="p-4 space-y-5 text-xs">
            {/* RESUMEN DEL CLIENTE */}
            <div className="p-3 bg-surface-muted rounded-xl border border-line-subtle flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-ink">{selectedCustomerForHistory.name}</div>
                <div className="text-ink-soft flex items-center gap-3">
                  {selectedCustomerForHistory.phone && (
                    <span className="flex items-center gap-1">
                      <Phone className="w-3 h-3 text-cyan-600" /> {selectedCustomerForHistory.phone}
                    </span>
                  )}
                  {selectedCustomerForHistory.address && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-rose-500" /> {selectedCustomerForHistory.address}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-[10px] text-ink-soft uppercase font-semibold">Gasto Acumulado</div>
                  <div className="text-base font-bold text-ink">{money(selectedCustomerForHistory.totalSpent)}</div>
                </div>
                <div className="text-right pl-3 border-l border-line-subtle">
                  <div className="text-[10px] text-ink-soft uppercase font-semibold">Saldo Pendiente</div>
                  <div className={`text-base font-bold ${selectedCustomerForHistory.balanceDue > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {money(selectedCustomerForHistory.balanceDue)}
                  </div>
                </div>
              </div>
            </div>

            {loadingCustomerHistory ? (
              <div className="py-12 text-center text-ink-soft">
                Cargando historial del cliente...
              </div>
            ) : (
              <div className="space-y-5">
                {/* HISTORIAL DE CICLOS EN SALA */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-bold text-ink">
                    <WashingMachine className="w-4 h-4 text-emerald-600" />
                    <span>Ciclos en Sala de Lavado ({customerHistoryData?.rentals.length || 0})</span>
                  </div>

                  {(!customerHistoryData?.rentals || customerHistoryData.rentals.length === 0) ? (
                    <div className="p-3 rounded-lg bg-surface-muted text-ink-soft text-center text-xs">
                      Este cliente no tiene registros de ciclos en sala de lavado.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-line rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-surface-muted text-ink-soft border-b border-line uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5 data-cell-primary">Folio</th>
                            <th className="p-2.5">Lavadora</th>
                            <th className="p-2.5 data-cell-date">Periodo</th>
                            <th className="p-2.5 text-right data-cell-num">Monto Renta</th>
                            <th className="p-2.5 text-right data-cell-num">Depósito</th>
                            <th className="p-2.5 text-right data-cell-num">Pagado</th>
                            <th className="p-2.5 text-right data-cell-num">Saldo</th>
                            <th className="p-2.5">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle text-ink">
                          {customerHistoryData.rentals.map((r) => (
                            <tr key={r.id} className="hover:bg-surface-muted/40">
                              <td className="p-2.5 font-mono font-bold data-cell-primary">{r.rental_number}</td>
                              <td className="p-2.5">
                                <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                                  {r.machine_code}
                                </span>{' '}
                                - {r.machine_brand} {r.machine_model}
                              </td>
                              <td className="p-2.5 text-ink-soft data-cell-date">
                                {fmtDate(r.start_date)} al {fmtDate(r.end_date)}
                              </td>
                              <td className="p-2.5 text-right data-cell-num">{money(r.rental_amount)}</td>
                              <td className="p-2.5 text-right data-cell-num text-ink-soft">{money(r.deposit_amount)}</td>
                              <td className="p-2.5 text-right data-cell-num text-emerald-600 font-semibold">{money(r.paid_amount)}</td>
                              <td className="p-2.5 text-right data-cell-num font-bold text-amber-600">
                                {money(r.total_amount - r.paid_amount)}
                              </td>
                              <td className="p-2.5">
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-full capitalize ${
                                    r.rental_status === 'completed'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : r.rental_status === 'overdue'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-blue-100 text-blue-800'
                                  }`}
                                >
                                  {r.rental_status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* HISTORIAL DE ÓRDENES DE LAVANDERÍA */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-bold text-ink">
                    <Shirt className="w-4 h-4 text-indigo-600" />
                    <span>Órdenes de Lavandería y Tintorería ({customerHistoryData?.orders.length || 0})</span>
                  </div>

                  {(!customerHistoryData?.orders || customerHistoryData.orders.length === 0) ? (
                    <div className="p-3 rounded-lg bg-surface-muted text-ink-soft text-center text-xs">
                      Este cliente no tiene registros de recepción de prendas.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-line rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-surface-muted text-ink-soft border-b border-line uppercase text-[10px]">
                          <tr>
                            <th className="p-2.5 data-cell-primary">Folio</th>
                            <th className="p-2.5 data-cell-date">Fecha</th>
                            <th className="p-2.5">Prendas / Servicios</th>
                            <th className="p-2.5 data-cell-date">Promesa Entrega</th>
                            <th className="p-2.5 text-right data-cell-num">Total</th>
                            <th className="p-2.5 text-right data-cell-num">Pagado</th>
                            <th className="p-2.5 text-right data-cell-num">Saldo</th>
                            <th className="p-2.5">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle text-ink">
                          {customerHistoryData.orders.map((o) => (
                            <tr key={o.id} className="hover:bg-surface-muted/40">
                              <td className="p-2.5 font-mono font-bold data-cell-primary">{o.order_number}</td>
                              <td className="p-2.5 text-ink-soft data-cell-date">{fmtDate(o.created_at)}</td>
                              <td className="p-2.5">
                                {o.items && o.items.length > 0 ? (
                                  <div className="space-y-0.5">
                                    {o.items.map((it: any, idx: number) => (
                                      <div key={idx} className="text-[11px]">
                                        • {it.quantity}x {it.description}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-ink-soft italic">Servicio general</span>
                                )}
                              </td>
                              <td className="p-2.5 text-ink-soft data-cell-date">{o.promised_at ? fmtDate(o.promised_at) : 'N/A'}</td>
                              <td className="p-2.5 text-right data-cell-num font-bold">{money(o.total_amount)}</td>
                              <td className="p-2.5 text-right data-cell-num text-emerald-600 font-semibold">{money(o.paid_amount)}</td>
                              <td className="p-2.5 text-right data-cell-num font-bold text-amber-600">
                                {money(o.total_amount - o.paid_amount)}
                              </td>
                              <td className="p-2.5">
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-full capitalize ${
                                    o.status === 'delivered'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : o.status === 'ready'
                                      ? 'bg-blue-100 text-blue-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {o.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" onClick={() => setShowCustomerHistoryModal(false)}>
                Cerrar
              </Button>
            </div>
          </div>
        </Modal>
      )}



      {/* =====================================================================
          MODAL 8: HOJA DE REPORTE IMPRIMIBLE
          ===================================================================== */}
      {showPrintReportModal && reportData && (
        <Modal
          open={showPrintReportModal}
          onClose={() => setShowPrintReportModal(false)}
          title="Vista Previa de Impresión - Reporte de Lavandería"
          size="xl"
        >
          <div className="p-4 space-y-4">
            <div
              id="laundry-printable-report"
              className="bg-white text-black p-6 rounded-lg border border-slate-300 font-sans text-xs space-y-4"
            >
              {/* ENCABEZADO MEMBRETADO */}
              <div className="flex justify-between items-start border-b-2 border-slate-900 pb-3">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-slate-900">
                    SISTEMA DE LAVANDERÍAS Y RENTA DE LAVADORAS
                  </h1>
                  <div className="text-xs text-slate-600 mt-0.5">
                    REPORTE OPERATIVO Y FINANCIERO CONSOLIDADO
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-500">
                  <div>Fecha de Emisión: <strong>{new Date().toLocaleString('es-MX')}</strong></div>
                  <div>Empresa / Tenant: <strong>{tenantId}</strong></div>
                </div>
              </div>

              {/* DATOS DEL PERIODO */}
              <div className="grid grid-cols-3 gap-3 p-3 bg-slate-100 rounded border border-slate-200">
                <div>
                  <span className="text-slate-500 uppercase text-[10px] font-bold block">Tipo de Reporte:</span>
                  <strong className="text-xs capitalize">{reportType}</strong>
                </div>
                <div>
                  <span className="text-slate-500 uppercase text-[10px] font-bold block">Periodo Consultado:</span>
                  <strong className="text-xs">{fmtDate(reportStartDate)} al {fmtDate(reportEndDate)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 uppercase text-[10px] font-bold block">Total Registros:</span>
                  <strong className="text-xs">{reportData.rows.length} registros</strong>
                </div>
              </div>

              {/* TOTALES FINANCIEROS */}
              <div className="grid grid-cols-4 gap-2 text-center py-2 border-y border-slate-300">
                <div className="p-2 bg-slate-50 rounded">
                  <div className="text-[10px] text-slate-500 uppercase font-bold">Total Facturado</div>
                  <div className="text-base font-bold text-slate-900">{money(reportData.summary.totalBilled)}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded">
                  <div className="text-[10px] text-slate-500 uppercase font-bold">Total Cobrado</div>
                  <div className="text-base font-bold text-emerald-700">{money(reportData.summary.totalCollected)}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded">
                  <div className="text-[10px] text-slate-500 uppercase font-bold">Saldo Pendiente</div>
                  <div className="text-base font-bold text-amber-700">{money(reportData.summary.totalPending)}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded text-left text-[10px]">
                  <div className="text-slate-500 uppercase font-bold">Formas de Pago:</div>
                  <div>Efectivo: <strong>{money(reportData.summary.paymentMethods.cash)}</strong></div>
                  <div>Tarj / Trans: <strong>{money(reportData.summary.paymentMethods.card + reportData.summary.paymentMethods.transfer)}</strong></div>
                </div>
              </div>

              {/* TABLA IMPRESA */}
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-800 text-slate-700 font-bold uppercase text-[9px]">
                      {reportType === 'consolidated' && (
                        <>
                          <th className="py-1.5 px-2">Folio</th>
                          <th className="py-1.5 px-2">Fecha</th>
                          <th className="py-1.5 px-2">Tipo</th>
                          <th className="py-1.5 px-2">Cliente</th>
                          <th className="py-1.5 px-2">Concepto</th>
                          <th className="py-1.5 px-2 text-right">Facturado</th>
                          <th className="py-1.5 px-2 text-right">Cobrado</th>
                          <th className="py-1.5 px-2 text-right">Saldo</th>
                        </>
                      )}
                      {reportType === 'machines' && (
                        <>
                          <th className="py-1.5 px-2">Código</th>
                          <th className="py-1.5 px-2">Lavadora</th>
                          <th className="py-1.5 px-2">Capacidad</th>
                          <th className="py-1.5 px-2">Estado</th>
                          <th className="py-1.5 px-2 text-center">Rentas</th>
                          <th className="py-1.5 px-2 text-right">Ingresos Renta</th>
                          <th className="py-1.5 px-2 text-right">Fletes</th>
                        </>
                      )}
                      {reportType === 'services' && (
                        <>
                          <th className="py-1.5 px-2">Servicio</th>
                          <th className="py-1.5 px-2">Unidad</th>
                          <th className="py-1.5 px-2 text-right">Precio Base</th>
                          <th className="py-1.5 px-2 text-center">Veces</th>
                          <th className="py-1.5 px-2 text-center">Volumen</th>
                          <th className="py-1.5 px-2 text-right">Facturado</th>
                        </>
                      )}
                      {reportType === 'debts' && (
                        <>
                          <th className="py-1.5 px-2">Folio</th>
                          <th className="py-1.5 px-2">Cliente</th>
                          <th className="py-1.5 px-2">Teléfono</th>
                          <th className="py-1.5 px-2">Concepto</th>
                          <th className="py-1.5 px-2 text-right">Importe</th>
                          <th className="py-1.5 px-2 text-right">Cobrado</th>
                          <th className="py-1.5 px-2 text-right">Saldo Deudor</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {reportData.rows.map((row: any, idx: number) => (
                      <tr key={idx}>
                        {reportType === 'consolidated' && (
                          <>
                            <td className="py-1 px-2 font-mono">{row.folio}</td>
                            <td className="py-1 px-2">{fmtDate(row.date)}</td>
                            <td className="py-1 px-2 capitalize">{row.kind}</td>
                            <td className="py-1 px-2 font-medium">{row.customer}</td>
                            <td className="py-1 px-2 truncate max-w-xs">{row.concept}</td>
                            <td className="py-1 px-2 text-right">{money(row.amount)}</td>
                            <td className="py-1 px-2 text-right">{money(row.paid)}</td>
                            <td className="py-1 px-2 text-right font-bold">{money(row.balance)}</td>
                          </>
                        )}
                        {reportType === 'machines' && (
                          <>
                            <td className="py-1 px-2 font-mono font-bold">{row.code}</td>
                            <td className="py-1 px-2">{row.brand} {row.model}</td>
                            <td className="py-1 px-2">{row.capacityKg} kg</td>
                            <td className="py-1 px-2 capitalize">{row.status}</td>
                            <td className="py-1 px-2 text-center font-bold">{row.timesRented}</td>
                            <td className="py-1 px-2 text-right font-bold">{money(row.rentalRevenue)}</td>
                            <td className="py-1 px-2 text-right">{money(row.deliveryRevenue)}</td>
                          </>
                        )}
                        {reportType === 'services' && (
                          <>
                            <td className="py-1 px-2 font-bold">{row.name}</td>
                            <td className="py-1 px-2 uppercase">{row.unit}</td>
                            <td className="py-1 px-2 text-right">{money(row.price)}</td>
                            <td className="py-1 px-2 text-center">{row.timesOrdered}</td>
                            <td className="py-1 px-2 text-center font-bold">{row.totalVolume} {row.unit}</td>
                            <td className="py-1 px-2 text-right font-bold">{money(row.totalRevenue)}</td>
                          </>
                        )}
                        {reportType === 'debts' && (
                          <>
                            <td className="py-1 px-2 font-mono">{row.folio}</td>
                            <td className="py-1 px-2 font-bold">{row.customer}</td>
                            <td className="py-1 px-2">{row.phone || '-'}</td>
                            <td className="py-1 px-2 truncate max-w-xs">{row.concept}</td>
                            <td className="py-1 px-2 text-right">{money(row.amount)}</td>
                            <td className="py-1 px-2 text-right">{money(row.paid)}</td>
                            <td className="py-1 px-2 text-right font-bold text-red-600">{money(row.balance)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="secondary" onClick={() => setShowPrintReportModal(false)}>
                Cerrar
              </Button>
              <Button
                variant="primary"
                onClick={triggerPrint}
                className="bg-cyan-600 hover:bg-cyan-700 text-white"
              >
                <Printer className="w-4 h-4 mr-1.5" /> Mandar a Imprimir
              </Button>
            </div>
          </div>
        </Modal>
      )}



      {/* =====================================================================
          MODAL: INICIAR CICLO EN SALA (IN-STORE) - LAVADORAS Y SECADORAS MULTI-EQUIPO
          ===================================================================== */}
      {showStartCycleModal && (
        <Modal
          open={showStartCycleModal}
          onClose={() => setShowStartCycleModal(false)}
          title="Iniciar Ciclo en Sala - Lavadoras y Secadoras Disponibles"
          size="xl"
        >
          <div className="p-4 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
            {/* ENCABEZADO Y EXPLICACIÓN */}
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-50 via-teal-50 to-amber-50 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-amber-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-emerald-950 dark:text-emerald-100 flex items-center gap-2">
                  <Play className="w-4 h-4 text-emerald-600" />
                  Turno de Autoservicio en Sala (Mismo Ticket)
                </div>
                <div className="text-[11px] text-emerald-800 dark:text-emerald-300">
                  Selecciona una o más lavadoras y secadoras disponibles. Todas se registrarán y cobrarán bajo el mismo ticket de turno.
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs shrink-0 shadow-sm">
                <span>{Object.keys(selectedMachinesForCycle).length}</span> equipo(s) seleccionado(s)
              </div>
            </div>

            {/* SECCIÓN DE MÁQUINAS DISPONIBLES: LAVADORAS Y SECADORAS */}
            <div className="space-y-3">
              {availableMachines.length === 0 ? (
                <div className="p-6 text-center rounded-xl bg-surface-muted border border-line text-ink-soft">
                  <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-amber-500" />
                  <p className="font-bold text-sm text-ink">No hay equipos libres en este momento</p>
                  <p className="text-[11px] mt-1">Todas las lavadoras y secadoras están actualmente en ciclo o en mantenimiento.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* COLUMNA / GRUPO: LAVADORAS DISPONIBLES */}
                  <div className="space-y-2 p-3 rounded-xl bg-cyan-50/40 dark:bg-cyan-950/20 border border-cyan-200/80 dark:border-cyan-800/60">
                    <div className="flex items-center justify-between pb-1 border-b border-cyan-200/60 dark:border-cyan-800/40">
                      <div className="flex items-center gap-1.5 font-bold text-xs text-cyan-950 dark:text-cyan-200">
                        <WashingMachine className="w-4 h-4 text-cyan-600" />
                        Lavadoras Disponibles ({availableWashers.length})
                      </div>
                      <span className="text-[10px] text-cyan-700 dark:text-cyan-400 font-medium">Autoservicio Lavado</span>
                    </div>

                    {availableWashers.length === 0 ? (
                      <p className="text-center py-4 text-ink-soft text-[11px] italic">
                        No hay lavadoras disponibles en este momento.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                        {availableWashers.map((m) => {
                          const isSelected = !!selectedMachinesForCycle[m.id]
                          const conf = selectedMachinesForCycle[m.id] || {
                            durationMinutes: 45,
                            rentalAmount: m.rental_price_cycle || 45
                          }

                          return (
                            <div
                              key={m.id}
                              className={`p-3 rounded-xl border transition-all ${
                                isSelected
                                  ? 'bg-surface border-cyan-500 shadow-md ring-2 ring-cyan-500/20'
                                  : 'bg-surface/80 border-line hover:border-cyan-300 hover:bg-surface'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleMachineForCycle(m)}
                                    className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 border-zinc-300"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-xs text-ink flex items-center gap-1.5">
                                      <span>{m.code}</span>
                                      <span className="text-[10px] px-1.5 py-0.2 rounded font-normal bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                                        {m.capacity_kg} kg
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-ink-soft truncate">
                                      {m.brand} · {m.location_in_store || 'Bahía'}
                                    </div>
                                  </div>
                                </label>

                                <div className="text-right shrink-0">
                                  <span className="text-[10px] text-ink-soft">Tarifa:</span>
                                  <div className="font-black text-sm text-cyan-700 dark:text-cyan-300">
                                    {money(conf.rentalAmount)}
                                  </div>
                                </div>
                              </div>

                              {/* CONFIGURACIÓN DE DURACIÓN CUANDO ESTÁ SELECCIONADA */}
                              {isSelected && (
                                <div className="mt-2.5 pt-2 border-t border-line-subtle flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-semibold text-ink-soft">Duración:</span>
                                  <div className="flex items-center gap-1">
                                    {[
                                      { mins: 30, price: 35, label: '30m ($35)' },
                                      { mins: 45, price: m.rental_price_cycle || 45, label: `45m ($${m.rental_price_cycle || 45})` },
                                      { mins: 60, price: m.rental_price_hour || 60, label: `60m ($${m.rental_price_hour || 60})` }
                                    ].map((preset) => (
                                      <button
                                        key={preset.mins}
                                        type="button"
                                        onClick={() => setMachineDurationAndPrice(m.id, preset.mins, preset.price)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                          conf.durationMinutes === preset.mins
                                            ? 'bg-cyan-600 text-white shadow-xs'
                                            : 'bg-surface-muted text-ink-soft hover:bg-cyan-100 hover:text-cyan-800'
                                        }`}
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* COLUMNA / GRUPO: SECADORAS DISPONIBLES */}
                  <div className="space-y-2 p-3 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/60">
                    <div className="flex items-center justify-between pb-1 border-b border-amber-200/60 dark:border-amber-800/40">
                      <div className="flex items-center gap-1.5 font-bold text-xs text-amber-950 dark:text-amber-200">
                        <Wind className="w-4 h-4 text-amber-600" />
                        Secadoras Disponibles ({availableDryers.length})
                      </div>
                      <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">Autoservicio Secado</span>
                    </div>

                    {availableDryers.length === 0 ? (
                      <p className="text-center py-4 text-ink-soft text-[11px] italic">
                        No hay secadoras disponibles en este momento.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                        {availableDryers.map((m) => {
                          const isSelected = !!selectedMachinesForCycle[m.id]
                          const conf = selectedMachinesForCycle[m.id] || {
                            durationMinutes: 45,
                            rentalAmount: m.rental_price_cycle || 45
                          }

                          return (
                            <div
                              key={m.id}
                              className={`p-3 rounded-xl border transition-all ${
                                isSelected
                                  ? 'bg-surface border-amber-500 shadow-md ring-2 ring-amber-500/20'
                                  : 'bg-surface/80 border-line hover:border-amber-300 hover:bg-surface'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleMachineForCycle(m)}
                                    className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-zinc-300"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-xs text-ink flex items-center gap-1.5">
                                      <span>{m.code}</span>
                                      <span className="text-[10px] px-1.5 py-0.2 rounded font-extrabold uppercase bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                                        Secadora · {m.capacity_kg} kg
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-ink-soft truncate">
                                      {m.brand} · {m.location_in_store || 'Bahía de Secado'}
                                    </div>
                                  </div>
                                </label>

                                <div className="text-right shrink-0">
                                  <span className="text-[10px] text-ink-soft">Tarifa:</span>
                                  <div className="font-black text-sm text-amber-700 dark:text-amber-300">
                                    {money(conf.rentalAmount)}
                                  </div>
                                </div>
                              </div>

                              {/* CONFIGURACIÓN DE DURACIÓN CUANDO ESTÁ SELECCIONADA */}
                              {isSelected && (
                                <div className="mt-2.5 pt-2 border-t border-line-subtle flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-semibold text-ink-soft">Duración:</span>
                                  <div className="flex items-center gap-1">
                                    {[
                                      { mins: 30, price: 35, label: '30m ($35)' },
                                      { mins: 45, price: m.rental_price_cycle || 45, label: `45m ($${m.rental_price_cycle || 45})` },
                                      { mins: 60, price: m.rental_price_hour || 60, label: `60m ($${m.rental_price_hour || 60})` }
                                    ].map((preset) => (
                                      <button
                                        key={preset.mins}
                                        type="button"
                                        onClick={() => setMachineDurationAndPrice(m.id, preset.mins, preset.price)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                          conf.durationMinutes === preset.mins
                                            ? 'bg-amber-600 text-white shadow-xs'
                                            : 'bg-surface-muted text-ink-soft hover:bg-amber-100 hover:text-amber-800'
                                        }`}
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* DATOS DEL CLIENTE EN LOCAL */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Field label="Nombre del Cliente *">
                <Input
                  value={cycleForm.customerName}
                  onChange={(e) => setCycleForm({ ...cycleForm, customerName: e.target.value })}
                  placeholder="Ej. Roberto Morales / Cliente Mostrador"
                />
              </Field>
              <Field label="Teléfono / WhatsApp (Opcional)">
                <Input
                  value={cycleForm.customerPhone}
                  onChange={(e) => setCycleForm({ ...cycleForm, customerPhone: e.target.value })}
                  placeholder="Para notificar al terminar el ciclo"
                />
              </Field>
            </div>

            {/* INSUMOS ADJUNTOS PARA EL CICLO (BOTÓN A MODAL DE VENTA DE INSUMOS) */}
            <div className="p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 flex items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="font-bold text-xs text-purple-950 dark:text-purple-200 flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                  Insumos para este Ticket
                  {cycleForm.selectedSupplies.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200">
                      {cycleForm.selectedSupplies.reduce((acc, s) => acc + s.quantity, 0)} pza(s)
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-purple-800/80 dark:text-purple-300 truncate">
                  {cycleForm.selectedSupplies.length === 0
                    ? 'Jabón Oriental en barra, toallitas para secadora, bolsas negras, ganchos (Opcional)'
                    : cycleForm.selectedSupplies.map((s) => `${s.quantity}x ${s.description}`).join(', ')}
                </div>
              </div>

              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => openCycleSuppliesModal('start_cycle')}
                className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shrink-0 shadow-sm"
              >
                <ShoppingBag className="w-3.5 h-3.5 mr-1.5" />
                Insumos
                {cycleForm.selectedSupplies.length > 0 &&
                  ` (+${money(cycleForm.selectedSupplies.reduce((sum, s) => sum + s.quantity * s.unitPrice, 0))})`}
              </Button>
            </div>

            {/* MODO DE COBRO Y RESUMEN GENERAL */}
            <div className="p-3.5 rounded-xl bg-surface-muted border border-line-subtle flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-ink-soft block">
                  Modalidad de Cobro del Ticket:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCycleForm({ ...cycleForm, paymentStatus: 'pending' })}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition-all ${
                      cycleForm.paymentStatus === 'pending'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-surface border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    Cobrar en Área de Cobro con Código de Barras (Pendiente)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCycleForm({ ...cycleForm, paymentStatus: 'paid' })}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition-all ${
                      cycleForm.paymentStatus === 'paid'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-surface border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Liquidar de Contado Ahora
                  </button>
                </div>

                {cycleForm.paymentStatus === 'paid' && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[10px] font-semibold text-ink-soft">Método:</span>
                    {(['cash', 'card', 'transfer'] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setCycleForm({ ...cycleForm, paymentMethod: method })}
                        className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md border capitalize transition-all ${
                          cycleForm.paymentMethod === method
                            ? 'bg-ink text-surface border-ink'
                            : 'bg-surface border-line text-ink-soft'
                        }`}
                      >
                        {method === 'cash' ? 'Efectivo' : method === 'card' ? 'Tarjeta' : 'Transf.'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {(() => {
                const totalMachinesCost = Object.values(selectedMachinesForCycle).reduce(
                  (sum, it) => sum + Number(it.rentalAmount || 0),
                  0
                )
                const totalSuppliesCost = cycleForm.selectedSupplies.reduce(
                  (sum, s) => sum + s.quantity * s.unitPrice,
                  0
                )
                const grandTotal = totalMachinesCost + totalSuppliesCost
                const countSelected = Object.keys(selectedMachinesForCycle).length

                return (
                  <div className="text-right">
                    <div className="text-[11px] text-ink-soft">
                      {countSelected} equipo(s): {money(totalMachinesCost)} + Insumos: {money(totalSuppliesCost)}
                    </div>
                    <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                      Total Ticket: {money(grandTotal)}
                    </div>
                  </div>
                )
              })()}
            </div>

            {/* BOTONES DE ACCIÓN */}
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="secondary" onClick={() => setShowStartCycleModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                onClick={handleStartCycle}
                disabled={startingCycle || Object.keys(selectedMachinesForCycle).length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Barcode className="w-4 h-4 mr-1.5" />
                {startingCycle
                  ? 'Emitiendo Ticket...'
                  : cycleForm.paymentStatus === 'pending'
                  ? `Iniciar ${Object.keys(selectedMachinesForCycle).length} Ciclo(s) e Imprimir Ticket con Código de Barras`
                  : `Iniciar ${Object.keys(selectedMachinesForCycle).length} Ciclo(s) y Cobrar`}
              </Button>
            </div>
          </div>
        </Modal>
      )}



            {/* =====================================================================
          MODAL: VENTA DE INSUMOS RELACIONADA AL CICLO (EN USO O AL INICIAR)
          ===================================================================== */}
      {showCycleSuppliesModal && (
        <Modal
          open={showCycleSuppliesModal}
          onClose={() => setShowCycleSuppliesModal(false)}
          title={
            cycleSuppliesMode === 'start_cycle'
              ? `Insumos para Ciclo - Bahía ${selectedMachineForCycle?.code || 'Lavadora'}`
              : `Venta de Insumos - Bahía ${cycleSuppliesTargetMachine?.code || ''}`
          }
          size="xl"
        >
          <div className="p-4 space-y-4 text-xs">
            {/* ENCABEZADO Y CONTEXTO DEL CICLO */}
            <div className="p-3.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-purple-950 dark:text-purple-200 flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  {cycleSuppliesMode === 'start_cycle'
                    ? `Insumos para: ${selectedMachineForCycle?.code} · ${selectedMachineForCycle?.location_in_store || 'Sala'}`
                    : `Insumos para Turno Activo: ${cycleSuppliesTargetMachine?.code} (${cycleSuppliesTargetMachine?.current_customer_name || 'Cliente en Local'})`}
                </div>
                <div className="text-[11px] text-purple-800 dark:text-purple-300">
                  {cycleSuppliesMode === 'start_cycle'
                    ? 'Agrega detergentes, jabón Oriental en barra, bolsas negras y perchas para este lavado.'
                    : 'Los insumos se integran al mismo ticket con código de barras del ciclo para cobrarse juntos en Caja.'}
                </div>
              </div>

              {cycleSuppliesMode === 'active_cycle' && (
                <div className="flex flex-wrap items-center gap-1.5 bg-surface px-3 py-1.5 rounded-lg border border-line">
                  <button
                    type="button"
                    onClick={() => setActiveCyclePaymentStatus('pending')}
                    className={`px-2.5 py-1 text-[10px] font-bold rounded flex items-center gap-1 transition-all ${
                      activeCyclePaymentStatus === 'pending'
                        ? 'bg-amber-600 text-white'
                        : 'bg-surface-muted text-ink-soft hover:text-ink'
                    }`}
                  >
                    <Barcode className="w-3 h-3" /> Sumar al Ticket (Cobrar en Caja)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCyclePaymentStatus('paid')}
                    className={`px-2.5 py-1 text-[10px] font-bold rounded flex items-center gap-1 transition-all ${
                      activeCyclePaymentStatus === 'paid'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-surface-muted text-ink-soft hover:text-ink'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" /> Pagado Ahora
                  </button>
                </div>
              )}
            </div>

            {/* FILTROS Y BÚSQUEDA DE INSUMOS */}
            <div className="flex flex-col sm:flex-row gap-2 items-center justify-between">
              {/* CATEGORÍAS */}
              <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto p-1 bg-surface-muted rounded-lg">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'detergente', label: 'Jabón y Detergente' },
                  { id: 'suavizante', label: 'Suavizantes' },
                  { id: 'bolsa', label: 'Bolsas' },
                  { id: 'gancho', label: 'Ganchos' }
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCycleSupplyCategory(cat.id)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all whitespace-nowrap ${
                      cycleSupplyCategory === cat.id
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* BÚSQUEDA */}
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft pointer-events-none" />
                <input
                  type="text"
                  value={cycleSupplySearch}
                  onChange={(e) => setCycleSupplySearch(e.target.value)}
                  placeholder="Buscar jabón, bolsa..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-line bg-surface text-ink focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            {/* CATÁLOGO DE INSUMOS (GRID) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto p-1">
              {supplies
                .filter((s) => {
                  if (cycleSupplyCategory !== 'all' && s.category !== cycleSupplyCategory) return false
                  if (
                    cycleSupplySearch &&
                    !s.name.toLowerCase().includes(cycleSupplySearch.toLowerCase()) &&
                    !s.code.toLowerCase().includes(cycleSupplySearch.toLowerCase())
                  )
                    return false
                  return true
                })
                .map((sup) => {
                  const cartItem = activeCycleSuppliesCart.find((item) => item.supply.id === sup.id)
                  const qty = cartItem?.quantity || 0

                  return (
                    <div
                      key={sup.id}
                      className={`p-3 rounded-xl border flex flex-col justify-between gap-2 transition-all ${
                        qty > 0
                          ? 'border-purple-500 bg-purple-50/40 dark:bg-purple-950/20 shadow-xs'
                          : 'border-line bg-surface hover:border-line-subtle'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-surface-muted text-ink-soft">
                            {sup.code}
                          </span>
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            {money(sup.sale_price)}
                          </span>
                        </div>
                        <div className="font-bold text-xs text-ink line-clamp-1">{sup.name}</div>
                        <div className="text-[10px] text-ink-soft">
                          Stock: {sup.stock} · <span className="capitalize">{sup.unit}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-line-subtle">
                        {qty === 0 ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => addOrIncrementCycleSupply(sup)}
                            className="w-full text-xs py-1 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/50"
                          >
                            <Plus className="w-3.5 h-3.5 mr-1" /> + Agregar
                          </Button>
                        ) : (
                          <div className="flex items-center justify-between w-full">
                            <span className="font-bold text-purple-700 dark:text-purple-300 text-xs">
                              {money(qty * sup.sale_price)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => decrementCycleSupply(sup.id)}
                                className="w-6 h-6 rounded bg-surface-muted hover:bg-line border border-line flex items-center justify-center font-bold text-ink"
                              >
                                -
                              </button>
                              <span className="font-bold font-mono text-xs text-ink w-5 text-center">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => addOrIncrementCycleSupply(sup)}
                                className="w-6 h-6 rounded bg-purple-600 hover:bg-purple-700 text-white flex items-center justify-center font-bold text-xs"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
            </div>

            {/* BANDEJA INFERIOR DE RESUMEN Y CONFIRMACIÓN */}
            <div className="p-3 rounded-xl bg-surface-muted border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-ink-soft">
                  {activeCycleSuppliesCart.length === 0
                    ? 'Ningún insumo seleccionado'
                    : `${activeCycleSuppliesCart.reduce((sum, item) => sum + item.quantity, 0)} producto(s) en la lista`}
                </div>
                <div className="text-base font-extrabold text-purple-700 dark:text-purple-300">
                  Total Insumos:{' '}
                  {money(
                    activeCycleSuppliesCart.reduce(
                      (sum, item) => sum + item.quantity * item.supply.sale_price,
                      0
                    )
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCycleSuppliesModal(false)}
                >
                  Cancelar
                </Button>

                {cycleSuppliesMode === 'start_cycle' ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleConfirmStartCycleSupplies}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold"
                  >
                    <Check className="w-3.5 h-3.5 mr-1.5" /> Aplicar al Ciclo
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={activeCycleSuppliesCart.length === 0 || savingActiveCycleSupplies}
                    onClick={handleConfirmActiveCycleSupplies}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold"
                  >
                    <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
                    {savingActiveCycleSupplies ? 'Registrando...' : 'Registrar Venta de Insumos'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: ALTA / EDICIÓN DE INSUMO (JABÓN ORIENTAL, BOLSAS, GANCHOS)
          ===================================================================== */}
      {showSupplyModal && (
        <Modal
          open={showSupplyModal}
          onClose={() => setShowSupplyModal(false)}
          title={editingSupply?.id ? 'Editar Insumo de Lavandería' : 'Alta de Nuevo Insumo'}
          size="md"
        >
          <form onSubmit={handleSaveSupply} className="p-4 space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Código del Insumo *">
                <Input
                  value={editingSupply?.code || ''}
                  onChange={(e) => setEditingSupply({ ...editingSupply, code: e.target.value })}
                  placeholder="Ej. INS-05 / JAB-01"
                  required
                />
              </Field>

              <Field label="Categoría *">
                <Select
                  value={editingSupply?.category || 'detergente'}
                  onChange={(e) => setEditingSupply({ ...editingSupply, category: e.target.value as any })}
                >
                  <option value="detergente">Detergente / Jabón</option>
                  <option value="suavizante">Suavizante</option>
                  <option value="gancho">Ganchos / Perchas</option>
                  <option value="bolsa">Bolsa Negra / Cubre-ropa</option>
                  <option value="desmanchador">Desmanchador</option>
                  <option value="otro">Otro Insumo</option>
                </Select>
              </Field>
            </div>

            <Field label="Nombre Comercial del Insumo *">
              <Input
                value={editingSupply?.name || ''}
                onChange={(e) => setEditingSupply({ ...editingSupply, name: e.target.value })}
                placeholder="Ej. Jabón Oriental en Barra 400g / Ganchos Docena"
                required
              />
            </Field>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Unidad">
                <Select
                  value={editingSupply?.unit || 'pieza'}
                  onChange={(e) => setEditingSupply({ ...editingSupply, unit: e.target.value as any })}
                >
                  <option value="pieza">Pieza</option>
                  <option value="docena">Docena</option>
                  <option value="porcion">Porción</option>
                  <option value="bolsa">Bolsa</option>
                  <option value="paquete">Paquete</option>
                  <option value="kg">Kilogramo</option>
                </Select>
              </Field>

              <Field label="Precio Costo ($)">
                <Input
                  type="number"
                  step="0.5"
                  value={editingSupply?.cost_price || 0}
                  onChange={(e) => setEditingSupply({ ...editingSupply, cost_price: parseFloat(e.target.value) || 0 })}
                />
              </Field>

              <Field label="Precio Venta ($) *">
                <Input
                  type="number"
                  step="0.5"
                  value={editingSupply?.sale_price || 0}
                  onChange={(e) => setEditingSupply({ ...editingSupply, sale_price: parseFloat(e.target.value) || 0 })}
                  required
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Stock Disponible Actual">
                <Input
                  type="number"
                  value={editingSupply?.stock || 0}
                  onChange={(e) => setEditingSupply({ ...editingSupply, stock: parseInt(e.target.value) || 0 })}
                />
              </Field>

              <Field label="Stock Mínimo Alerta">
                <Input
                  type="number"
                  value={editingSupply?.min_stock || 5}
                  onChange={(e) => setEditingSupply({ ...editingSupply, min_stock: parseInt(e.target.value) || 5 })}
                />
              </Field>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button variant="secondary" type="button" onClick={() => setShowSupplyModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={savingSupply}
                className="bg-purple-600 hover:bg-purple-700 text-white font-bold"
              >
                {savingSupply ? 'Guardando...' : editingSupply?.id ? 'Actualizar Insumo' : 'Guardar Insumo'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: ANULAR TICKET COMPLETO (SOLO ADMINISTRADOR)
          ===================================================================== */}
      {showCancelTicketModal && targetTicketToCancel && (
        <Modal
          open={showCancelTicketModal}
          onClose={() => setShowCancelTicketModal(false)}
          title={`Anular Ticket Completo — ${targetTicketToCancel.barcode}`}
          size="md"
        >
          <form onSubmit={handleCancelTicketSubmit} className="p-4 space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 space-y-1">
              <div className="font-bold text-sm flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Atención: Acción Irreversible de Administrador</span>
              </div>
              <p className="text-[11px]">
                Esta acción cancelará completamente el ticket <strong>{targetTicketToCancel.barcode}</strong>, liberará las máquinas asignadas, revertirá el inventario de insumos y registrará el movimiento en la auditoría del arqueo de caja con el identificador del equipo.
              </p>
            </div>

            <div className="bg-surface-muted p-3 rounded-lg space-y-1 text-ink">
              <div className="flex justify-between">
                <span>Cliente:</span>
                <strong className="text-ink">{targetTicketToCancel.customerName}</strong>
              </div>
              <div className="flex justify-between">
                <span>Equipos Involucrados:</span>
                <strong className="text-cyan-700 dark:text-cyan-300">
                  {targetTicketToCancel.machines.map((m) => m.code).join(', ') || 'N/A'}
                </strong>
              </div>
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-line-subtle">
                <span>Importe Total a Anular:</span>
                <span className="text-rose-600 dark:text-rose-400">{money(targetTicketToCancel.totalAmount)}</span>
              </div>
            </div>

            <Field label="Motivo de la Cancelación / Anulación (Obligatorio para Arqueo) *">
              <Textarea
                value={cancelTicketReason}
                onChange={(e) => setCancelTicketReason(e.target.value)}
                placeholder="Indica la razón: error de captura, cliente canceló servicio, problema de equipo..."
                rows={3}
                required
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowCancelTicketModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                type="submit"
                disabled={cancellingTicket}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                {cancellingTicket ? 'Anulando...' : 'Confirmar Anulación de Ticket'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: ELIMINAR PARTIDA DEL TICKET (SOLO ADMINISTRADOR)
          ===================================================================== */}
      {showCancelItemModal && targetItemToCancel && (
        <Modal
          open={showCancelItemModal}
          onClose={() => setShowCancelItemModal(false)}
          title={`Eliminar Partida — Ticket ${targetItemToCancel.ticketBarcode}`}
          size="md"
        >
          <form onSubmit={handleCancelItemSubmit} className="p-4 space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold text-sm flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Eliminación de Partida con Registro en Arqueo</span>
              </div>
              <p className="text-[11px]">
                Se descontará esta partida del ticket y quedará asentada en el arqueo de caja con el identificador del equipo para control de auditoría.
              </p>
            </div>

            <div className="bg-surface-muted p-3 rounded-lg space-y-1 text-ink">
              <div className="flex justify-between">
                <span>Partida / Concepto:</span>
                <strong className="text-ink">{targetItemToCancel.description}</strong>
              </div>
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-line-subtle">
                <span>Monto a Descontar:</span>
                <span className="text-amber-700 dark:text-amber-400">{money(targetItemToCancel.amount)}</span>
              </div>
            </div>

            <Field label="Motivo de la Eliminación (Obligatorio) *">
              <Input
                value={cancelItemReason}
                onChange={(e) => setCancelItemReason(e.target.value)}
                placeholder="Ej. Insumo no utilizado, prenda cobrada por duplicado..."
                required
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowCancelItemModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                type="submit"
                disabled={cancellingItem}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                {cancellingItem ? 'Eliminando...' : 'Eliminar Partida'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: CAMBIAR MÉTODO DE PAGO DEL TICKET (SOLO ADMINISTRADOR)
          ===================================================================== */}
      {showChangePaymentMethodModal && targetTicketToChangePayment && (
        <Modal
          open={showChangePaymentMethodModal}
          onClose={() => setShowChangePaymentMethodModal(false)}
          title={`Cambiar Método de Pago — Ticket ${targetTicketToChangePayment.barcode}`}
          size="md"
        >
          <form onSubmit={handleChangePaymentMethodSubmit} className="p-4 space-y-4 text-xs">
            <div className="bg-surface-muted p-3 rounded-lg space-y-1.5 text-ink">
              <div className="flex justify-between">
                <span>Ticket:</span>
                <strong className="font-mono">{targetTicketToChangePayment.barcode}</strong>
              </div>
              <div className="flex justify-between">
                <span>Cliente:</span>
                <strong>{targetTicketToChangePayment.customerName}</strong>
              </div>
              <div className="flex justify-between">
                <span>Total del Ticket:</span>
                <strong className="text-emerald-600">{money(targetTicketToChangePayment.totalAmount)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Método Actual:</span>
                <span className="px-2 py-0.5 rounded font-bold bg-slate-200 dark:bg-slate-700 uppercase">
                  {targetTicketToChangePayment.paymentMethod || 'cash'}
                </span>
              </div>
            </div>

            <Field label="Nuevo Método de Pago *">
              <Select
                value={newPaymentMethodChoice}
                onChange={(e) => setNewPaymentMethodChoice(e.target.value as any)}
              >
                <option value="cash">Efectivo</option>
                <option value="card">Tarjeta de Débito / Crédito</option>
                <option value="transfer">Transferencia Bancaria</option>
                <option value="other">Otro Medio de Pago</option>
              </Select>
            </Field>

            <Field label="Motivo del Ajuste (Para el Log de Auditoría)">
              <Input
                value={changePaymentMethodReason}
                onChange={(e) => setChangePaymentMethodReason(e.target.value)}
                placeholder="Ej. El cliente pagó con tarjeta pero se registró en efectivo por error..."
              />
            </Field>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <Button variant="secondary" type="button" onClick={() => setShowChangePaymentMethodModal(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={changingPaymentMethod}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                <ArrowLeftRight className="w-4 h-4 mr-1.5" />
                {changingPaymentMethod ? 'Actualizando...' : 'Guardar Nuevo Método de Pago'}
              </Button>
            </div>
          </form>
        </Modal>
      )}


      {/* CobroDirecto · Lavandería: QR CoDi de la orden de servicio. */}
      <CodiPaymentModal
        open={codiOpen}
        tenantId={tenantId}
        charge={codiCharge}
        onChargeUpdate={setCodiCharge}
        onClose={() => setCodiOpen(false)}
        onNewCharge={() => codiOrder && void openLaundryCodiCheckout(codiOrder)}
        onRegisterSale={(charge) => void confirmLaundryCodiPayment(charge)}
        registeringSale={registeringCodiOrder}
        error={codiError}
        confirmLabel="Registrar pago y liberar entrega"
        description="El cliente escanea el QR con su app bancaria y autoriza el pago. La orden queda pagada y la entrega liberada solo cuando el pago queda confirmado."
      />

    </div>
  )
}
