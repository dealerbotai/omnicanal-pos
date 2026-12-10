import type { Role } from '../../auth/permissions'

/**
 * Contratos segregados para Operaciones Industriales y Servicios:
 * Lavandería, Tenería y Curtido, Recursos Humanos LFT y Biometría Híbrida (ISP).
 */

// ============================================================================
// 1. LAVANDERÍA Y RENTAS
// ============================================================================

export type LaundryMachine = {
  id: string
  tenant_id: string
  code: string
  brand: string
  model: string | null
  serial_number: string | null
  capacity_kg: number
  machine_type: 'lavadora' | 'secadora' | 'doble_tina' | 'centro_lavado'
  status: 'available' | 'rented' | 'maintenance' | 'retired'
  rental_price_cycle: number
  rental_price_hour: number
  rental_price_day: number
  rental_price_week: number
  rental_price_month: number
  deposit_amount: number
  location_in_store?: string | null
  current_cycle_ends_at?: string | null
  current_customer_name?: string | null
  current_rental_id?: string | null
  purchase_date: string | null
  last_maintenance_date: string | null
  notes: string | null
  is_active: number
  created_at: string
  updated_at: string
  version: number
  current_rental?: any | null
}

export type LaundrySupplySaleItem = {
  id?: string
  supply_id: string
  description: string
  quantity: number
  unit_price: number
  subtotal: number
}

export type LaundryRental = {
  id: string
  tenant_id: string
  rental_number: string
  machine_id: string
  service_mode?: 'in_store' | 'delivery'
  cycle_duration_minutes?: number
  cycles_count?: number
  customer_id: string | null
  customer_name: string
  customer_phone: string
  customer_address: string
  customer_notes: string | null
  start_date: string
  end_date: string
  returned_date: string | null
  period_type: 'cycle' | 'hour' | 'days' | 'week' | 'month' | 'custom'
  rental_amount: number
  deposit_amount: number
  deposit_returned: number
  delivery_fee: number
  supplies_amount?: number
  total_amount: number
  paid_amount: number
  payment_status: 'pending' | 'partial' | 'paid'
  payment_method: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
  rental_status: 'active' | 'completed' | 'overdue' | 'cancelled'
  delivered_by: string | null
  collected_by: string | null
  accessories_json: string | null
  inspection_notes: string | null
  created_at: string
  updated_at: string
  version: number
  machine_code?: string
  machine_brand?: string
  machine_model?: string
  machine_type?: 'lavadora' | 'secadora' | 'doble_tina' | 'centro_lavado'
  machine_location?: string
  machine_capacity_kg?: number
  ticket_number?: string
  supplies?: LaundrySupplySaleItem[]
}

export type LaundrySupply = {
  id: string
  tenant_id: string
  code: string
  name: string
  category: 'detergente' | 'suavizante' | 'gancho' | 'bolsa' | 'desmanchador' | 'aditivo' | 'otro'
  unit: 'pieza' | 'docena' | 'paquete' | 'porcion' | 'bolsa' | 'kg'
  cost_price: number
  sale_price: number
  stock: number
  min_stock: number
  is_active: number
  created_at: string
  updated_at: string
}

export type LaundrySupplySale = {
  id: string
  tenant_id: string
  sale_number: string
  customer_name: string
  customer_phone?: string | null
  total_amount: number
  paid_amount: number
  payment_method: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
  rental_id?: string | null
  order_id?: string | null
  notes?: string | null
  created_at: string
  items: LaundrySupplySaleItem[]
}

export type LaundryTicketCheckoutInfo = {
  barcode: string
  ticketType: 'cycle' | 'rental' | 'order' | 'supply_sale'
  customerName: string
  customerPhone?: string | null
  createdAt: string
  operationalStatus: string
  operationalStatusLabel: string
  paymentStatus: 'pending' | 'partial' | 'paid'
  paymentMethod: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
  rentalsSubtotal: number
  suppliesSubtotal: number
  servicesSubtotal: number
  totalAmount: number
  paidAmount: number
  balanceDue: number
  machines: {
    rentalId: string
    rentalNumber: string
    machineId: string
    code: string
    brand: string
    model?: string | null
    machineType: string
    capacityKg: number
    locationInStore?: string | null
    durationMinutes: number
    rentalAmount: number
    rentalStatus: string
    endsAt?: string | null
  }[]
  supplies: {
    saleId?: string
    saleNumber?: string
    supplyId: string
    description: string
    quantity: number
    unitPrice: number
    subtotal: number
    createdAt?: string
  }[]
  orderItems: {
    id: string
    description: string
    quantity: number
    unitPrice: number
    subtotal: number
  }[]
  rawOrder?: any
  rawRental?: any
  rawSupplySale?: any
}

export type LaundryCancellation = {
  id: string
  tenantId: string
  ticketNumber: string
  cancellationType: 'ticket' | 'item'
  itemId?: string | null
  concept: string
  amount: number
  machineId?: string | null
  machineCode?: string | null
  workstationId?: string | null
  userId?: string | null
  username: string
  reason: string
  createdAt: string
}

export type LaundryService = {
  id: string
  tenant_id: string
  name: string
  service_type?: 'lavado' | 'planchado' | 'otro'
  unit: 'kg' | 'pieza' | 'docena' | 'servicio'
  price: number
  estimated_hours: number
  description: string | null
  is_active: number
  created_at: string
  updated_at: string
}

export type LaundryOrderItem = {
  id: string
  tenant_id: string
  order_id: string
  service_id: string | null
  description: string
  quantity: number
  unit_price: number
  subtotal: number
  notes: string | null
  created_at: string
  updated_at: string
}

export type LaundryOrder = {
  id: string
  tenant_id: string
  order_number: string
  customer_id: string | null
  customer_name: string
  customer_phone: string | null
  customer_address: string | null
  status: 'received' | 'washing' | 'ironed' | 'ready' | 'delivered' | 'cancelled'
  payment_status: 'pending' | 'partial' | 'paid'
  subtotal: number
  discount_amount: number
  total_amount: number
  paid_amount: number
  payment_method: string | null
  promised_at: string | null
  delivered_at: string | null
  notes: string | null
  created_at: string
  updated_at: string
  version: number
  items?: LaundryOrderItem[]
  item_count?: number
}

export type LaundryStats = {
  machines: {
    total: number
    available: number
    rented: number
    maintenance: number
    occupancyRate: number
  }
  rentals: {
    active: number
    overdue: number
    expiringToday: number
    income: number
  }
  orders: {
    pendingReceived: number
    inWashing: number
    readyToDeliver: number
    totalActive: number
    revenue: number
  }
}

export type LaundryDashboard = {
  stats: LaundryStats
  incomeToday: number
  incomeMonth: number
  pendingCollection: number
  topServices: {
    serviceId: string | null
    name: string
    ordersCount: number
    totalQty: number
    totalAmount: number
  }[]
  expiringRentals: {
    id: string
    rentalNumber: string
    machineCode: string
    machineBrand: string
    customerName: string
    customerPhone: string
    endDate: string
    totalAmount: number
    balanceDue: number
    isOverdue: boolean
  }[]
  urgentOrders: {
    id: string
    orderNumber: string
    customerName: string
    customerPhone: string | null
    status: string
    promisedAt: string | null
    totalAmount: number
    balanceDue: number
  }[]
}

export type LaundryCustomerItem = {
  id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  totalRentals: number
  totalOrders: number
  totalSpent: number
  balanceDue: number
  activeRentalsCount: number
  activeOrdersCount: number
  lastActivityAt: string | null
}

export type LaundryReportResult = {
  period: {
    startDate: string
    endDate: string
    filterType: string
  }
  summary: {
    totalBilled: number
    totalCollected: number
    totalPending: number
    rentalsCount: number
    rentalsBilled: number
    rentalsCollected: number
    ordersCount: number
    ordersBilled: number
    ordersCollected: number
    paymentMethods: {
      cash: number
      card: number
      transfer: number
      other: number
      codi: number
    }
  }
  rows: any[]
}

export interface LaundryApiContract {
  machinesList: (params: {
    tenantId: string
    status?: string
    search?: string
  }) => Promise<LaundryMachine[]>
  machinesGetById: (params: { tenantId: string; id: string }) => Promise<LaundryMachine | null>
  machinesSave: (params: {
    tenantId: string
    id?: string
    code: string
    brand: string
    model?: string | null
    serialNumber?: string | null
    capacityKg?: number
    machineType?: string
    status?: string
    rentalPriceCycle?: number
    rentalPriceHour?: number
    rentalPriceDay?: number
    rentalPriceWeek?: number
    rentalPriceMonth?: number
    depositAmount?: number
    locationInStore?: string | null
    purchaseDate?: string | null
    lastMaintenanceDate?: string | null
    notes?: string | null
    isActive?: boolean
  }) => Promise<{ ok: boolean; id: string }>
  machinesDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  rentalsList: (params: {
    tenantId: string
    status?: string
    search?: string
  }) => Promise<LaundryRental[]>
  rentalsGetById: (params: { tenantId: string; id: string }) => Promise<LaundryRental | null>
  rentalsCreate: (params: {
    tenantId: string
    machineId: string
    customerId?: string | null
    customerName: string
    customerPhone: string
    customerAddress: string
    customerNotes?: string | null
    startDate: string
    endDate: string
    periodType?: 'days' | 'week' | 'month' | 'custom'
    rentalAmount: number
    depositAmount: number
    deliveryFee?: number
    paidAmount?: number
    paymentStatus?: 'pending' | 'partial' | 'paid'
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    deliveredBy?: string | null
    accessoriesJson?: string | null
    inspectionNotes?: string | null
  }) => Promise<{ ok: boolean; id: string; rentalNumber: string }>
  rentalsUpdateStatus: (params: {
    tenantId: string
    id: string
    rentalStatus: 'active' | 'completed' | 'overdue' | 'cancelled'
    returnedDate?: string | null
    depositReturned?: number
    collectedBy?: string | null
    inspectionNotes?: string | null
  }) => Promise<{ ok: boolean }>
  servicesList: (params: { tenantId: string; includeInactive?: boolean }) => Promise<LaundryService[]>
  servicesSave: (params: {
    tenantId: string
    id?: string
    name: string
    serviceType?: 'lavado' | 'planchado' | 'otro'
    unit: 'kg' | 'pieza' | 'docena' | 'servicio'
    price: number
    estimatedHours?: number
    description?: string | null
    isActive?: boolean
  }) => Promise<{ ok: boolean; id: string }>
  servicesDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  ordersList: (params: {
    tenantId: string
    status?: string
    search?: string
  }) => Promise<LaundryOrder[]>
  ordersGetById: (params: { tenantId: string; id: string }) => Promise<LaundryOrder | null>
  ordersCreate: (params: {
    tenantId: string
    customerId?: string | null
    customerName: string
    customerPhone?: string | null
    customerAddress?: string | null
    promisedAt?: string | null
    notes?: string | null
    paymentMethod?: string | null
    paidAmount?: number
    discountAmount?: number
    items: {
      serviceId?: string | null
      description: string
      quantity: number
      unitPrice: number
      notes?: string | null
    }[]
  }) => Promise<{ ok: boolean; id: string; orderNumber: string }>
  ordersUpdateStatus: (params: {
    tenantId: string
    id: string
    status: 'received' | 'washing' | 'ironed' | 'ready' | 'delivered' | 'cancelled'
    paymentStatus?: 'pending' | 'partial' | 'paid'
    paidAmount?: number
    deliveredAt?: string | null
  }) => Promise<{ ok: boolean }>
  stats: (params: { tenantId: string }) => Promise<LaundryStats>
  dashboard: (params: { tenantId: string }) => Promise<LaundryDashboard>
  reports: (params: {
    tenantId: string
    type?: 'consolidated' | 'machines' | 'services' | 'debts'
    startDate?: string
    endDate?: string
  }) => Promise<LaundryReportResult>
  customersList: (params: { tenantId: string; search?: string }) => Promise<LaundryCustomerItem[]>
  customerHistory: (params: {
    tenantId: string
    customerId?: string
    customerName?: string
    customerPhone?: string
  }) => Promise<{ rentals: LaundryRental[]; orders: LaundryOrder[] }>
  customerSave: (params: {
    tenantId: string
    id?: string
    name: string
    phone?: string
    address?: string
    notes?: string
  }) => Promise<{ ok: boolean; id: string }>
  suppliesList: (params: {
    tenantId: string
    search?: string
    category?: string
  }) => Promise<LaundrySupply[]>
  suppliesSave: (params: {
    tenantId: string
    id?: string
    code: string
    name: string
    category: string
    unit: string
    costPrice: number
    salePrice: number
    stock: number
    minStock: number
    isActive?: boolean
  }) => Promise<{ ok: boolean; id: string }>
  suppliesDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  suppliesSaleCreate: (params: {
    tenantId: string
    customerName?: string
    customerPhone?: string
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    paymentStatus?: 'pending' | 'paid'
    rentalId?: string
    orderId?: string
    notes?: string
    items: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }) => Promise<{ ok: boolean; id: string; saleNumber: string; totalAmount: number; sale: any }>
  suppliesSalesList: (params: {
    tenantId: string
    startDate?: string
    endDate?: string
  }) => Promise<LaundrySupplySale[]>
  startInStoreCycle: (params: {
    tenantId: string
    machineId?: string
    customerName?: string
    customerPhone?: string
    durationMinutes?: number
    rentalAmount?: number
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    paymentStatus?: 'pending' | 'paid'
    machines?: {
      machineId: string
      durationMinutes: number
      rentalAmount: number
    }[]
    supplies?: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }) => Promise<{
    ok: boolean
    rentalId: string
    rentalNumber: string
    ticketNumber?: string
    endsAt: string
    totalAmount?: number
    paymentStatus?: 'pending' | 'partial' | 'paid'
    rentals?: {
      rentalId: string
      rentalNumber: string
      machineId: string
      machineCode: string
      machineBrand: string
      machineType: string
      capacityKg: number
      locationInStore?: string
      durationMinutes: number
      rentalAmount: number
      endsAt: string
    }[]
  }>
  finishInStoreCycle: (params: {
    tenantId: string
    machineId: string
    rentalId?: string
  }) => Promise<{ ok: boolean }>
  ticketLookup: (params: {
    tenantId: string
    barcode: string
  }) => Promise<LaundryTicketCheckoutInfo | null>
  ticketsPayableList: (params: {
    tenantId: string
    statusFilter?: 'pending_only' | 'all'
    search?: string
  }) => Promise<LaundryTicketCheckoutInfo[]>
  ticketPay: (params: {
    tenantId: string
    barcode: string
    paymentMethod: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    amountPaid?: number
    extraSupplies?: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }) => Promise<{ ok: boolean; ticket: LaundryTicketCheckoutInfo }>
  ticketCancel: (params: {
    tenantId: string
    ticketNumber: string
    reason: string
    userId?: string
    adminUser: string
    adminRole?: string
  }) => Promise<{
    ok: boolean
    message: string
    cancelledAmount: number
    machinesFreed: string[]
  }>
  itemCancel: (params: {
    tenantId: string
    ticketBarcode: string
    itemType: 'order_item' | 'supply_item' | 'machine_item'
    itemId: string
    reason: string
    userId?: string
    adminUser: string
    adminRole?: string
  }) => Promise<{ ok: boolean; message: string; cancelledAmount: number }>
  cancellationsList: (params: {
    tenantId: string
    shiftStartIso?: string
    todayOnly?: boolean
  }) => Promise<LaundryCancellation[]>
  ticketUpdatePaymentMethod: (params: {
    tenantId: string
    ticketBarcode: string
    newPaymentMethod: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    reason?: string
    userId?: string
    adminUser: string
    adminRole?: string
  }) => Promise<{ ok: boolean; message: string; ticket: LaundryTicketCheckoutInfo }>
}

// ============================================================================
// 2. BIOMETRÍA Y CONTROL DE ACCESO HÍBRIDO
// ============================================================================

export type BiometricDeviceType = 'USB_SCANNER' | 'MOBILE_DEVICE'
export type BiometricActionType = 'ATTENDANCE_CHECKIN' | 'POS_OVERRIDE'
export type BiometricAttendanceStage = 'CHECK_IN' | 'BREAK_START' | 'BREAK_END' | 'CHECK_OUT'
export type BiometricOverrideScope =
  | 'SALE_VOID'
  | 'HIGH_DISCOUNT'
  | 'PRICE_CHANGE'
  | 'CASH_DRAWER_OPEN'
  | 'CART_CLEAR'
  | 'RETURN_REFUND'
  | 'GENERAL_AUTH'

export type BiometricFingerIndex =
  | 'RIGHT_THUMB'
  | 'RIGHT_INDEX'
  | 'LEFT_THUMB'
  | 'LEFT_INDEX'
  | 'FACE_ID'
  | 'BIOMETRIC_MOBILE'

export type BiometricEvent = {
  id: string
  tenantId: string
  warehouseId: string
  userId: string
  username: string
  displayName: string
  role: Role
  employeeCode: string
  positionTitle: string
  timestamp: string
  deviceType: BiometricDeviceType
  actionType: BiometricActionType
  attendanceStage?: BiometricAttendanceStage | null
  overrideScope?: BiometricOverrideScope | null
  overrideReason?: string | null
  referenceEntityId?: string | null
  confidenceScore: number
  digitalSignature: string
  syncStatus: 'local' | 'pending' | 'synced' | 'failed' | 'retry'
  metadata: {
    deviceName?: string
    deviceUuid?: string
    ipAddress?: string
    fingerIndex?: string
    challengeId?: string | null
    punctuality?: 'A_TIEMPO' | 'RETARDO' | 'NORMAL'
    maxDiscountOverride?: number
    [key: string]: any
  }
}

export type BiometricProfileRow = {
  id: string
  tenantId: string
  userId: string
  username: string
  displayName: string
  role: Role
  employeeCode: string
  curp: string | null
  nss: string | null
  positionTitle: string
  workSchedule: string
  templateHash: string
  fingerIndex: BiometricFingerIndex
  usbSensorId: string | null
  canOverridePos: number
  maxDiscountOverride: number
  isActive: number
  enrolledAt: string
  updatedAt: string
}

export type BiometricDeviceRow = {
  id: string
  tenantId: string
  deviceUuid: string
  deviceName: string
  deviceType: BiometricDeviceType
  platform: 'ios' | 'android' | 'usb_hid' | 'serial'
  assignedUserId: string | null
  assignedDisplayName: string | null
  assignedRole: Role | null
  lastIp: string | null
  isOnline: number
  isActive: number
  pairedAt: string
  lastSeenAt: string | null
  meta: Record<string, unknown> | null
}

export type BiometricLogRow = {
  id: string
  tenantId: string
  warehouseId: string
  userId: string
  username: string
  displayName: string
  role: Role
  employeeCode: string
  positionTitle: string
  deviceId: string | null
  deviceName: string | null
  deviceType: BiometricDeviceType
  actionType: BiometricActionType
  attendanceStage: BiometricAttendanceStage | null
  overrideScope: BiometricOverrideScope | null
  overrideReason: string | null
  referenceEntityId: string | null
  confidenceScore: number
  digitalSignature: string
  metadata: Record<string, unknown> | null
  syncStatus: 'local' | 'pending' | 'synced' | 'failed' | 'retry'
  eventTimestamp: string
}

export type BiometricOverrideChallenge = {
  challengeId: string
  tenantId: string
  warehouseId: string
  overrideScope: BiometricOverrideScope
  reason: string
  referenceEntityId?: string | null
  requestedAmount?: number
  createdAt: string
  expiresAt: string
  notifiedMobileCount: number
  usbListening: boolean
}

export type BiometricHardwareStatus = {
  usbScanner: {
    connected: boolean
    modelName: string
    vendorId: string
    productId: string
    portPath: string
    sdkDriver: string
    statusText: string
    lastScanAt: string | null
  }
  lanWsServer: {
    running: boolean
    hostIp: string
    port: number
    wsUrl: string
    pwaUrl: string
    connectedClientsCount: number
    connectedDeviceUuids: string[]
  }
  activeChallenge: BiometricOverrideChallenge | null
}

export type PairingQrPayload = {
  pairingToken: string
  expiresAt: string
  wsUrl: string
  pwaUrl: string
  qrPayloadString: string
  hostIp: string
  port: number
  tenantId: string
}

export type AttendanceSummaryResult = {
  date: string
  totalEmployeesEnrolled: number
  checkedInToday: number
  currentlyOnFloor: number
  overridesToday: number
  pendingSyncCount: number
  employeesStatus: {
    userId: string
    displayName: string
    employeeCode: string
    positionTitle: string
    workSchedule: string
    role: Role
    lastStage: BiometricAttendanceStage | null
    lastCheckAt: string | null
    checkInAt: string | null
    checkOutAt: string | null
    workedHoursToday: number
    digitalSignature: string | null
  }[]
}

export interface BiometricApiContract {
  status: (params: { tenantId: string }) => Promise<BiometricHardwareStatus>
  profilesList: (params: { tenantId: string }) => Promise<BiometricProfileRow[]>
  profileEnroll: (params: {
    tenantId: string
    userId: string
    employeeCode: string
    curp?: string | null
    nss?: string | null
    positionTitle: string
    workSchedule: string
    fingerIndex: BiometricFingerIndex
    canOverridePos: boolean
    maxDiscountOverride?: number
    deviceType?: BiometricDeviceType
  }) => Promise<BiometricProfileRow>
  profileToggle: (params: {
    tenantId: string
    id: string
    isActive: boolean
    canOverridePos?: boolean
    maxDiscountOverride?: number
  }) => Promise<BiometricProfileRow>
  devicesList: (params: { tenantId: string }) => Promise<BiometricDeviceRow[]>
  deviceGeneratePairingQr: (params: {
    tenantId: string
    assignedUserId?: string | null
    deviceLabel?: string
  }) => Promise<PairingQrPayload>
  devicePairConfirm: (params: {
    tenantId: string
    pairingToken: string
    deviceUuid: string
    deviceName: string
    platform: 'ios' | 'android' | 'usb_hid' | 'serial'
    assignedUserId?: string | null
    ipAddress?: string
  }) => Promise<BiometricDeviceRow>
  deviceRevoke: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  usbConfigure: (params: {
    tenantId: string
    connected?: boolean
    modelName?: string
    portPath?: string
    vendorId?: string
    productId?: string
  }) => Promise<BiometricHardwareStatus>
  simulateScan: (params: {
    tenantId: string
    warehouseId?: string
    userId: string
    deviceType: BiometricDeviceType
    actionType: BiometricActionType
    attendanceStage?: BiometricAttendanceStage | null
    overrideScope?: BiometricOverrideScope | null
    overrideReason?: string | null
    referenceEntityId?: string | null
    challengeId?: string | null
  }) => Promise<BiometricEvent>
  requestOverride: (params: {
    tenantId: string
    warehouseId?: string
    overrideScope: BiometricOverrideScope
    reason: string
    referenceEntityId?: string | null
    requestedAmount?: number
  }) => Promise<BiometricOverrideChallenge>
  cancelOverride: (params: { challengeId: string }) => Promise<{ ok: boolean }>
  attendanceCheck: (params: {
    tenantId: string
    warehouseId?: string
    userId: string
    stage: BiometricAttendanceStage
    deviceType: BiometricDeviceType
    notes?: string | null
  }) => Promise<BiometricEvent>
  logsList: (params: {
    tenantId: string
    actionType?: BiometricActionType
    userId?: string
    limit?: number
  }) => Promise<BiometricLogRow[]>
  clearLogs: (params: { tenantId: string }) => Promise<{ count: number }>
  attendanceSummary: (params: { tenantId: string; date?: string }) => Promise<AttendanceSummaryResult>
  openKioskWindow: () => Promise<{ ok: boolean }>
}

// ============================================================================
// 3. RECURSOS HUMANOS (RRHH LFT)
// ============================================================================

export type HrDepartmentRow = {
  id: string
  tenantId: string
  code: string
  name: string
  managerName: string | null
  description: string | null
  employeesCount: number
  isActive: number
  createdAt: string
  updatedAt: string
}

export type SaveHrDepartmentInput = {
  tenantId: string
  id?: string
  code?: string
  name: string
  managerName?: string | null
  description?: string | null
  isActive?: boolean
}

export type HrEmployeeStatus = 'active' | 'on_leave' | 'suspended' | 'terminated'
export type HrContractType =
  | 'indeterminado'
  | 'temporal'
  | 'destajo'
  | 'honorarios'
  | 'freelance'
  | 'mixto'
  | 'prueba'
export type HrPaymentPeriod = 'semanal' | 'quincenal' | 'mensual' | 'destajo' | 'proyecto'

export type HrEmployeeRow = {
  id: string
  tenantId: string
  employeeCode: string
  userId: string | null
  username?: string | null
  departmentId: string | null
  departmentName?: string | null
  warehouseId: string | null
  warehouseName?: string | null
  firstName: string
  lastName: string
  fullName: string
  curp: string | null
  rfc: string | null
  nss: string | null
  phone: string | null
  email: string | null
  address: string | null
  emergencyContactName: string | null
  emergencyContactPhone: string | null
  positionTitle: string
  contractType: HrContractType
  paymentPeriod: HrPaymentPeriod
  baseSalary: number
  dailySalary: number
  pieceRate: number
  pieceUnit?: string | null
  workSchedule: string | null
  hireDate: string
  terminationDate: string | null
  bankName: string | null
  bankClabe: string | null
  status: HrEmployeeStatus
  notes: string | null
  isActive: number
  createdAt: string
  updatedAt: string
}

export type SaveHrEmployeeInput = {
  tenantId: string
  id?: string
  employeeCode?: string
  userId?: string | null
  departmentId?: string | null
  warehouseId?: string | null
  firstName: string
  lastName: string
  curp?: string | null
  rfc?: string | null
  nss?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  emergencyContactName?: string | null
  emergencyContactPhone?: string | null
  positionTitle: string
  contractType?: HrContractType
  paymentPeriod?: HrPaymentPeriod
  baseSalary?: number
  dailySalary?: number
  pieceRate?: number
  pieceUnit?: string | null
  workSchedule?: string | null
  hireDate?: string
  terminationDate?: string | null
  bankName?: string | null
  bankClabe?: string | null
  status?: HrEmployeeStatus
  notes?: string | null
  createSystemUser?: boolean
  systemUsername?: string
  systemPassword?: string
  systemRole?: Role
}

export type HrIncidentType =
  | 'vacation'
  | 'permission'
  | 'incapacity'
  | 'absence'
  | 'bonus'
  | 'deduction'
  | 'overtime'
  | 'administrative_act'
  | 'piecework'
  | 'freelance_fee'

export type HrIncidentRow = {
  id: string
  tenantId: string
  folio: string
  employeeId: string
  employeeCode?: string
  employeeName?: string
  departmentName?: string | null
  positionTitle?: string | null
  incidentType: HrIncidentType
  startDate: string
  endDate: string
  daysCount: number
  amount: number
  status: 'pending' | 'approved' | 'rejected' | 'applied'
  reason: string
  approvedBy: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type SaveHrIncidentInput = {
  tenantId: string
  id?: string
  employeeId: string
  incidentType: HrIncidentType
  startDate: string
  endDate: string
  daysCount?: number
  amount?: number
  status?: 'pending' | 'approved' | 'rejected' | 'applied'
  reason: string
  approvedBy?: string | null
  notes?: string | null
}

export type HrPayrollItemLine = {
  employeeId: string
  employeeCode: string
  fullName: string
  positionTitle: string
  departmentName: string
  contractType?: HrContractType
  paymentPeriod?: HrPaymentPeriod
  workedDays: number
  dailySalary: number
  basePay: number
  piecesProduced?: number
  pieceRate?: number
  pieceUnit?: string
  pieceworkPay?: number
  bonuses: number
  overtimePay: number
  deductions: number
  deductionConcept?: string
  deductionNotes?: string
  netPay: number
  notes?: string
}

export type HrPayrollRow = {
  id: string
  tenantId: string
  folio: string
  periodLabel: string
  periodType: 'semanal' | 'quincenal' | 'mensual'
  startDate: string
  endDate: string
  employeesCount: number
  totalPerceptions: number
  totalDeductions: number
  totalNet: number
  status: 'open' | 'closed' | 'paid' | 'cancelled'
  items: HrPayrollItemLine[]
  notes: string | null
  createdBy: string | null
  paidAt: string | null
  createdAt: string
  updatedAt: string
}

export type SaveHrPayrollInput = {
  tenantId: string
  id?: string
  periodLabel: string
  periodType: 'semanal' | 'quincenal' | 'mensual'
  startDate: string
  endDate: string
  notes?: string | null
  items?: HrPayrollItemLine[]
}

export type HrStatsSummary = {
  activeEmployees: number
  onLeaveEmployees: number
  departmentsCount: number
  openIncidents: number
  weeklyPayrollEstimate: number
  biometricEnrolledCount: number
  payrollEmployeesCount?: number
  pieceworkEmployeesCount?: number
  freelanceEmployeesCount?: number
}

export interface HrApiContract {
  departmentsList: (params: { tenantId: string }) => Promise<HrDepartmentRow[]>
  departmentSave: (params: SaveHrDepartmentInput) => Promise<HrDepartmentRow>
  departmentDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  employeesList: (params: {
    tenantId: string
    departmentId?: string
    status?: string
    q?: string
  }) => Promise<HrEmployeeRow[]>
  employeeGetById: (params: { tenantId: string; id: string }) => Promise<HrEmployeeRow | null>
  employeeSave: (params: SaveHrEmployeeInput) => Promise<HrEmployeeRow>
  employeeDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  incidentsList: (params: {
    tenantId: string
    employeeId?: string
    incidentType?: string
    status?: string
  }) => Promise<HrIncidentRow[]>
  incidentSave: (params: SaveHrIncidentInput) => Promise<HrIncidentRow>
  incidentDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  payrollsList: (params: { tenantId: string }) => Promise<HrPayrollRow[]>
  payrollSave: (params: SaveHrPayrollInput) => Promise<HrPayrollRow>
  payrollUpdateStatus: (params: {
    tenantId: string
    id: string
    status: 'open' | 'closed' | 'paid' | 'cancelled'
  }) => Promise<HrPayrollRow>
  stats: (params: { tenantId: string }) => Promise<HrStatsSummary>
}

// ============================================================================
// 4. TENERÍA Y CURTIDO
// ============================================================================

export type TanneryChemicalCategory =
  | 'sal_conservacion'
  | 'cal_pelambre'
  | 'desencalante_rendido'
  | 'acido_piquel'
  | 'curtiente_cromo'
  | 'recurtiente_vegetal'
  | 'engrasante'
  | 'anilina_colorante'
  | 'acabado_laca'
  | 'otro'

export type TanneryChemicalRow = {
  id: string
  tenantId: string
  code: string
  name: string
  category: TanneryChemicalCategory
  unit: 'kg' | 'litro'
  stockOnHand: number
  minStock: number
  unitCost: number
  supplierName?: string | null
  safetySheet?: string | null
  notes?: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type SaveTanneryChemicalInput = {
  tenantId: string
  id?: string
  code: string
  name: string
  category: TanneryChemicalCategory
  unit: 'kg' | 'litro'
  stockOnHand?: number
  minStock?: number
  unitCost: number
  supplierName?: string | null
  safetySheet?: string | null
  notes?: string | null
  isActive?: boolean
}

export type TanneryRecipeItemRow = {
  id: string
  tenantId: string
  recipeId: string
  chemicalId: string
  chemicalCode: string
  chemicalName: string
  stageOrder: number
  stageName: string
  percentageOnHideWeight: number
  temperatureC?: number
  durationMinutes?: number
  notes?: string | null
}

export type TanneryRecipeRow = {
  id: string
  tenantId: string
  code: string
  name: string
  processStage: string
  rawType: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  targetLeatherType: string
  targetCalibreMm: string
  expectedYieldDm2PerKg: number
  maxVariancePct: number
  estimatedLaborCostPerKg: number
  estimatedOverheadPerKg: number
  notes?: string | null
  isActive: boolean
  items?: TanneryRecipeItemRow[]
  createdAt: string
  updatedAt: string
}

export type SaveTanneryRecipeInput = {
  tenantId: string
  id?: string
  code: string
  name: string
  processStage?: string
  rawType?: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  targetLeatherType?: string
  targetCalibreMm?: string
  expectedYieldDm2PerKg?: number
  maxVariancePct?: number
  estimatedLaborCostPerKg?: number
  estimatedOverheadPerKg?: number
  notes?: string | null
  isActive?: boolean
  items: Array<{
    chemicalId: string
    chemicalCode?: string
    chemicalName?: string
    stageOrder?: number
    stageName?: string
    percentageOnHideWeight: number
    temperatureC?: number
    durationMinutes?: number
    notes?: string
  }>
}

export type TanneryBatchConsumptionRow = {
  id: string
  tenantId: string
  batchId: string
  chemicalId: string
  chemicalCode: string
  chemicalName: string
  stageName: string
  unit: string
  recipePercentage: number
  theoreticalQtyKg: number
  actualQtyKg: number
  varianceKg: number
  variancePct: number
  maxAllowedVariancePct: number
  unitCost: number
  theoreticalCost: number
  actualCost: number
  requiresApproval: boolean
  approvalStatus: 'auto_approved' | 'pending_supabase_approval' | 'approved_remote' | 'rejected'
  approvedBy?: string | null
  approvedAt?: string | null
  approvalSignature?: string | null
  justification?: string | null
  createdAt: string
  updatedAt: string
}

export type TanneryOutputRow = {
  id: string
  tenantId: string
  batchId: string
  batchFolio: string
  outputFolio: string
  leatherSku: string
  leatherName: string
  calibreMm: string
  color: string
  finishType: string
  qualityGrade: 'primera' | 'segunda' | 'tercera' | 'retazo'
  hidesCount: number
  outputDm2: number
  allocatedCostTotal: number
  unitCostPerDm2: number
  productionMaterialId?: string | null
  syncedToFootwearWarehouse: boolean
  availableDm2: number
  consumedByCuttingDm2: number
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export type TanneryBatchRow = {
  id: string
  tenantId: string
  batchFolio: string
  rawType: string
  supplierName: string
  originRastro?: string | null
  hidesCount: number
  inputWeightKg: number
  rawCostPerKg: number
  rawTotalCost: number
  recipeId?: string | null
  recipeCode?: string | null
  recipeName?: string | null
  drumCode: string
  targetColor?: string | null
  targetCalibreMm?: string | null
  targetFinish?: string | null
  currentStage: string
  status: 'in_progress' | 'blocked_variance' | 'completed' | 'cancelled'
  theoreticalChemicalsCost: number
  actualChemicalsCost: number
  laborCost: number
  overheadCost: number
  totalBatchCost: number
  expectedYieldDm2PerKg: number
  expectedOutputDm2: number
  actualOutputDm2: number
  yieldDm2PerKg: number
  yieldEfficiencyPct: number
  mermaDm2: number
  mermaPct: number
  unitCostPerDm2: number
  hasVarianceAlert: boolean
  startedAt: string
  completedAt?: string | null
  notes?: string | null
  createdBy?: string | null
  createdAt: string
  updatedAt: string
  consumptions?: TanneryBatchConsumptionRow[]
  outputs?: TanneryOutputRow[]
}

export type CreateTanneryBatchInput = {
  tenantId: string
  batchFolio?: string
  rawType: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  supplierName: string
  originRastro?: string | null
  hidesCount: number
  inputWeightKg: number
  rawCostPerKg: number
  recipeId: string
  drumCode: string
  targetColor?: string
  targetCalibreMm?: string
  targetFinish?: string
  notes?: string | null
  createdBy?: string | null
}

export type RecordTanneryConsumptionsInput = {
  tenantId: string
  batchId: string
  consumptions: Array<{
    consumptionId: string
    actualQtyKg: number
    notes?: string
  }>
}

export type RecordTanneryOutputInput = {
  tenantId: string
  batchId: string
  leatherName: string
  calibreMm: string
  color: string
  finishType: string
  notes?: string | null
  outputs: Array<{
    qualityGrade: 'primera' | 'segunda' | 'tercera' | 'retazo'
    hidesCount: number
    outputDm2: number
    notes?: string
  }>
}

export type TanneryStatsSummary = {
  activeBatchesCount: number
  blockedBatchesCount: number
  completedBatchesCount: number
  totalHidesProcessed: number
  totalRawKgProcessed: number
  totalProducedDm2: number
  averageYieldDm2PerKg: number
  averageEfficiencyPct: number
  averageMermaPct: number
  lowStockChemicalsCount: number
  pendingApprovalsCount: number
}

export interface TanneryApiContract {
  chemicalsList: (params: { tenantId: string }) => Promise<TanneryChemicalRow[]>
  chemicalSave: (input: SaveTanneryChemicalInput) => Promise<TanneryChemicalRow>
  recipesList: (params: { tenantId: string }) => Promise<TanneryRecipeRow[]>
  recipeGet: (params: { tenantId: string; id: string }) => Promise<TanneryRecipeRow | null>
  recipeSave: (input: SaveTanneryRecipeInput) => Promise<TanneryRecipeRow>
  batchesList: (params: { tenantId: string; status?: string }) => Promise<TanneryBatchRow[]>
  batchGet: (params: { tenantId: string; id: string }) => Promise<TanneryBatchRow | null>
  batchCreate: (input: CreateTanneryBatchInput) => Promise<TanneryBatchRow>
  batchRecordConsumptions: (input: RecordTanneryConsumptionsInput) => Promise<TanneryBatchRow>
  batchApproveVariance: (params: {
    tenantId: string
    batchId: string
    consumptionId: string
    approvedBy: string
    justification: string
    signature?: string
  }) => Promise<TanneryBatchRow>
  batchRecordOutput: (input: RecordTanneryOutputInput) => Promise<TanneryBatchRow>
  stats: (params: { tenantId: string }) => Promise<TanneryStatsSummary>
}
