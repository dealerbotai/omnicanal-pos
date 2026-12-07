/**
 * Contratos segregados del dominio de Manufactura y Producción de Calzado (ISP).
 * Subdividido en capacidades cohesivas: Pedidos, Programación y Tarjetas, Almacén de Insumos,
 * Control de Planta (CxP / Destajos / Avances / Piochas) y Analítica.
 */

export type ProductionOrderStatus =
  | 'pending'
  | 'partially_scheduled'
  | 'scheduled'
  | 'in_production'
  | 'completed'
  | 'cancelled'

export type ProductionScheduleStatus = 'open' | 'in_progress' | 'completed' | 'closed'

export type ProductionDepartmentStage =
  | 'programado'
  | 'corte'
  | 'pespunte'
  | 'montado'
  | 'ensuelado'
  | 'adorno_empaque'
  | 'terminado'

export type ProductionOrderItemInput = {
  lineNumber?: number
  productId?: string | null
  marca: string
  modelo: string
  estilo: string
  color: string
  materialCorte: string
  materialForro: string
  materialSuela: string
  horma?: string | null
  corrida: string
  lotesCount: number
  tallas: Record<string, number>
  unitPrice?: number
  notes?: string | null
}

export type SaveProductionOrderInput = {
  tenantId: string
  id?: string
  orderFolio?: string | null
  customerId?: string | null
  customerName: string
  customerCity?: string | null
  customerPhone?: string | null
  scheduleId?: string | null
  priority?: 'normal' | 'alta' | 'urgente'
  status?: ProductionOrderStatus
  promisedDate?: string | null
  notes?: string | null
  generateCards?: boolean
  items: ProductionOrderItemInput[]
}

export type ProductionOrderItemRow = {
  id: string
  tenantId: string
  productionOrderId: string
  lineNumber: number
  productId: string | null
  marca: string
  modelo: string
  estilo: string
  color: string
  materialCorte: string
  materialForro: string
  materialSuela: string
  horma: string | null
  corrida: string
  lotesCount: number
  tallasJson: string
  tallas: Record<string, number>
  pairsPerLote: number
  totalPairs: number
  unitPrice: number
  subtotal: number
  notes: string | null
  cardFolio?: string | null
  cardId?: string | null
  cardStage?: ProductionDepartmentStage | null
  itemScheduleId?: string | null
  itemWeekCode?: string | null
}

export type ProductionOrderRow = {
  id: string
  tenantId: string
  orderFolio: string
  customerId: string | null
  customerName: string
  customerCity: string | null
  customerPhone: string | null
  scheduleId: string | null
  scheduleCode: string | null
  scheduleLabel: string | null
  priority: 'normal' | 'alta' | 'urgente'
  status: ProductionOrderStatus
  totalLotes: number
  totalPairs: number
  totalAmount: number
  promisedDate: string | null
  notes: string | null
  cardsCount: number
  createdAt: string
  updatedAt: string
}

export type ProductionOrderDetail = ProductionOrderRow & {
  items: ProductionOrderItemRow[]
}

export type SaveProductionScheduleInput = {
  tenantId: string
  id?: string
  weekCode: string
  year: number
  weekNumber: number
  label: string
  startDate: string
  endDate: string
  capacityPairs: number
  status?: ProductionScheduleStatus
  supervisorName?: string | null
  notes?: string | null
}

export type ProductionScheduleRow = {
  id: string
  tenantId: string
  weekCode: string
  year: number
  weekNumber: number
  label: string
  startDate: string
  endDate: string
  capacityPairs: number
  scheduledPairs: number
  completedPairs: number
  ordersCount: number
  cardsCount: number
  status: ProductionScheduleStatus
  supervisorName: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type ProductionCustomerBreakdownItem = {
  orderId: string
  orderFolio: string
  orderItemId: string
  customerId: string | null
  customerName: string
  customerCity: string | null
  lotesCount: number
  tallas: Record<string, number>
  totalPairs: number
}

export type ProductionWorkOrderRow = {
  id: string
  tenantId: string
  workOrderFolio: string
  scheduleId: string
  weekCode: string
  weekLabel: string
  title: string
  status: 'scheduled' | 'in_production' | 'completed' | 'cancelled'
  customersCount: number
  customersSummary: string
  sourceOrdersJson: string
  sourceOrders: { orderId: string; orderFolio: string; customerName: string; totalPairs: number }[]
  modelsCount: number
  cardsCount: number
  totalLotes: number
  totalPairs: number
  notes: string | null
  createdAt: string
  updatedAt: string
  cards?: ProductionCardRow[]
}

export type ProductionCardRow = {
  id: string
  tenantId: string
  folio: string
  barcode: string
  scheduleId: string
  weekCode: string
  weekLabel: string
  weekStartDate: string
  weekEndDate: string
  workOrderId: string | null
  workOrderFolio: string | null
  productionOrderId: string
  orderFolio: string
  orderItemId: string
  modelKey: string | null
  customerId: string | null
  customerName: string
  customerCity: string | null
  customersBreakdownJson: string
  customersBreakdown: ProductionCustomerBreakdownItem[]
  sourceOrdersFolios: string | null
  priority: 'normal' | 'alta' | 'urgente'
  marca: string
  modelo: string
  estilo: string
  color: string
  materialCorte: string
  materialForro: string
  materialSuela: string
  horma: string | null
  corrida: string
  lotesCount: number
  tallasJson: string
  tallas: Record<string, number>
  totalPairs: number
  currentStage: ProductionDepartmentStage
  stageHistoryJson: string
  printedCount: number
  lastPrintedAt: string | null
  promisedDate: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type ProductionScheduleDetail = ProductionScheduleRow & {
  orders: ProductionOrderDetail[]
  workOrders: ProductionWorkOrderRow[]
  cards: ProductionCardRow[]
}

export type ProductionStatsSummary = {
  pendingOrdersCount: number
  pendingPairsTotal: number
  activeSchedulesCount: number
  workOrdersCount: number
  scheduledPairsThisWeek: number
  totalCardsActive: number
  cardsCompletedCount: number
  lowStockMaterialsCount: number
  shortageMaterialsCount: number
  byStage: Record<ProductionDepartmentStage, { cards: number; pairs: number }>
}

export type ProductionAnalyticsReport = {
  period: {
    startDate?: string | null
    endDate?: string | null
    label: string
  }
  summary: {
    totalCards: number
    totalPairs: number
    totalLotes: number
    uniqueModels: number
    uniqueCustomers: number
    completedCards: number
    inProgressCards: number
    scheduledCards: number
    completionRatePercent: number
  }
  metrics?: {
    avgPairsPerWeek: number
    avgPairsPerLote: number
    inProgressPairs: number
    completedPairs: number
  }
  byStage: Array<{
    stage: ProductionDepartmentStage
    label: string
    cardsCount: number
    pairsCount: number
    percent: number
  }>
  weeklyVolume: Array<{
    weekCode: string
    label: string
    year: number
    cardsCount: number
    pairsCount: number
    lotesCount: number
  }>
  detailedSchedules?: Array<{
    scheduleId: string
    weekCode: string
    label: string
    year: number
    startDate?: string | null
    endDate?: string | null
    status: string
    cardsCount: number
    pairsCount: number
    lotesCount: number
    completionPercent: number
  }>
  topModels: Array<{
    modelo: string
    estilo: string
    color: string
    materialCorte: string
    cardsCount: number
    totalPairs: number
    totalLotes: number
    percentOfTotal: number
  }>
  allModels?: Array<{
    modelo: string
    estilo: string
    color: string
    materialCorte: string
    cardsCount: number
    totalPairs: number
    totalLotes: number
    percentOfTotal: number
  }>
  topCustomers: Array<{
    customerName: string
    city: string | null
    cardsCount: number
    totalPairs: number
    totalLotes: number
    percentOfTotal: number
  }>
  allCustomers?: Array<{
    customerName: string
    city: string | null
    cardsCount: number
    totalPairs: number
    totalLotes: number
    percentOfTotal: number
  }>
  byMaterialCorte: Array<{
    material: string
    cardsCount: number
    totalPairs: number
    percentOfTotal: number
  }>
  sizeCurve: Array<{
    talla: string
    pairsCount: number
    percentOfTotal: number
  }>
  availableFilters?: {
    schedules: Array<{ id: string; weekCode: string; label: string }>
    customers: string[]
    models: string[]
  }
}

export type ProductionMaterialCategory =
  | 'corte'
  | 'forro'
  | 'suela'
  | 'planta'
  | 'pegamento_quimico'
  | 'herraje_adorno'
  | 'empaque'

export type ProductionMaterialUnit = 'dm2' | 'metro' | 'par' | 'litro' | 'kg' | 'pieza' | 'paquete'

export type ProductionMaterialSupplierRow = {
  id: string
  tenantId: string
  code: string
  name: string
  specialty: string
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  city: string | null
  leadTimeDays: number
  paymentTerms: string | null
  notes: string | null
  isActive: number
  createdAt: string
  updatedAt: string
}

export type SaveProductionMaterialSupplierInput = {
  tenantId: string
  id?: string
  code?: string
  name: string
  specialty?: string
  contactName?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  leadTimeDays?: number
  paymentTerms?: string | null
  notes?: string | null
}

export type ProductionMaterialRow = {
  id: string
  tenantId: string
  code: string
  name: string
  category: ProductionMaterialCategory
  unit: ProductionMaterialUnit
  color: string | null
  sizeRange: string | null
  stockOnHand: number
  stockReserved: number
  stockAvailable: number
  minStock: number
  reorderPoint: number
  costUnit: number
  yieldPerPair: number
  defaultSupplierId: string | null
  defaultSupplierName: string | null
  defaultSupplierPhone: string | null
  warehouseLocation: string | null
  notes: string | null
  isActive: number
  isLowStock: boolean
  createdAt: string
  updatedAt: string
}

export type SaveProductionMaterialInput = {
  tenantId: string
  id?: string
  code?: string
  name: string
  category: ProductionMaterialCategory
  unit: ProductionMaterialUnit
  color?: string | null
  sizeRange?: string | null
  stockOnHand?: number
  minStock?: number
  reorderPoint?: number
  costUnit?: number
  yieldPerPair?: number
  defaultSupplierId?: string | null
  warehouseLocation?: string | null
  notes?: string | null
}

export type ProductionMaterialPurchaseItemRow = {
  id: string
  tenantId: string
  purchaseId: string
  materialId: string
  materialCode: string
  materialName: string
  category: string
  unit: string
  quantityOrdered: number
  quantityReceived: number
  unitCost: number
  lineTotal: number
  notes: string | null
}

export type ProductionMaterialPurchaseRow = {
  id: string
  tenantId: string
  poFolio: string
  supplierId: string
  supplierName: string
  supplierPhone?: string | null
  scheduleId: string | null
  weekCode?: string | null
  status: 'draft' | 'ordered' | 'partial' | 'partially_received' | 'received' | 'cancelled'
  subtotal: number
  taxAmount: number
  totalAmount: number
  expectedDate: string | null
  receivedAt: string | null
  receivedBy: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  items: ProductionMaterialPurchaseItemRow[]
}

export type SaveProductionMaterialPurchaseInput = {
  tenantId: string
  id?: string
  supplierId: string
  scheduleId?: string | null
  expectedDate?: string | null
  notes?: string | null
  items: {
    materialId: string
    quantityOrdered: number
    unitCost?: number
    notes?: string | null
  }[]
}

export type ProductionMaterialRequirementItem = {
  materialId: string | null
  materialCode: string
  materialName: string
  category: ProductionMaterialCategory
  unit: ProductionMaterialUnit
  yieldPerPair: number
  totalPairsDemanding: number
  requiredQty: number
  stockOnHand: number
  pendingOrderedQty: number
  shortageQty: number
  suggestedOrderQty: number
  estimatedPurchaseCost: number
  costUnit: number
  status: 'sufficient' | 'low_warning' | 'shortage' | 'unregistered_material'
  defaultSupplierId: string | null
  defaultSupplierName: string | null
  defaultSupplierPhone: string | null
  demandedByModels: string[]
  demandedByOrders: string[]
}

export type ProductionMaterialRequirementsReport = {
  scheduleId: string | null
  weekCode: string | null
  weekLabel: string | null
  totalPairsAnalyzed: number
  totalRequirementsCount: number
  shortagesCount: number
  totalEstimatedPurchaseCost: number
  items: ProductionMaterialRequirementItem[]
}

export type ProductionMaterialDispatchItemRow = {
  id: string
  tenantId: string
  dispatchId: string
  materialId: string
  materialCode: string
  materialName: string
  category: ProductionMaterialCategory
  unit: ProductionMaterialUnit
  quantity: number
  unitCost: number
  lineTotal: number
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type ProductionMaterialDispatchRow = {
  id: string
  tenantId: string
  dispatchFolio: string
  destinationArea: string
  reason: string
  justification: string
  requestedBy: string | null
  dispatchedBy: string | null
  scheduleId: string | null
  workOrderFolio: string | null
  totalItems: number
  totalQuantity: number
  totalCost: number
  status: 'completed' | 'cancelled'
  notes: string | null
  createdAt: string
  updatedAt: string
  items?: ProductionMaterialDispatchItemRow[]
}

export type CreateProductionMaterialDispatchInput = {
  tenantId: string
  destinationArea: string
  reason: string
  justification: string
  requestedBy?: string | null
  dispatchedBy?: string | null
  scheduleId?: string | null
  workOrderFolio?: string | null
  notes?: string | null
  items: {
    materialId: string
    quantity: number
    unitCost?: number
    notes?: string | null
  }[]
}

export type ProductionSupplierInvoiceRow = {
  id: string
  tenantId: string
  entryNum: number | null
  receptor: string | null
  method: 'FACTURA' | 'REMISION'
  status: string
  invoiceDate: string
  supplierName: string
  legalName: string | null
  folio: string | null
  format: string | null
  purchaseOrderNum: string | null
  description: string
  quantity: number
  unit: string | null
  unitCost: number
  subtotal: number
  taxPercent: number
  taxAmount: number
  totalAmount: number
  paidAmount: number
  balanceDue: number
  observations: string | null
  createdAt: string
  updatedAt: string
}

export type SaveProductionSupplierInvoiceInput = {
  tenantId: string
  id?: string
  entryNum?: number | null
  receptor?: string | null
  method: 'FACTURA' | 'REMISION'
  status?: string
  invoiceDate: string
  supplierName: string
  legalName?: string | null
  folio?: string | null
  format?: string | null
  purchaseOrderNum?: string | null
  description: string
  quantity: number
  unit?: string | null
  unitCost: number
  subtotal?: number
  taxPercent?: number
  taxAmount?: number
  totalAmount?: number
  paidAmount?: number
  balanceDue?: number
  observations?: string | null
}

export type ProductionSupplierInvoicesResult = {
  rows: ProductionSupplierInvoiceRow[]
  total: number
  totalAmount: number
  totalInvoiced: number
  totalRemision: number
  totalPaid: number
  totalBalance: number
}

export type ProductionPieceworkRateRow = {
  id: string
  tenantId: string
  department: string
  modelType: string
  fractionNumber: number
  fractionName: string
  pricePerPair: number
  notes: string | null
  createdAt: string
}

export type ProductionPieceworkLogRow = {
  id: string
  tenantId: string
  employeeId: string | null
  employeeName: string
  weekNumber: number
  year: number
  cedula: string | null
  periodLabel: string | null
  department: string
  fractionNumber: number | null
  fractionName: string | null
  modelName: string | null
  loteNumber: string | null
  pairsCount: number
  ratePerPair: number
  totalAmount: number
  dateLogged: string | null
  createdAt: string
}

export type ProductionDepartmentProgressRow = {
  id: string
  tenantId: string
  department: string
  weekNumber: number | null
  year: number
  dayOfWeek: string | null
  clientName: string | null
  loteNumber: string | null
  pairsCount: number
  notes: string | null
  createdAt: string
}

export type ProductionPiochaRow = {
  id: string
  tenantId: string
  folio: string
  dateReported: string | null
  orderNumber: string | null
  styleNumber: string | null
  styleDescription: string | null
  department: string
  model: string | null
  size: string | null
  width: string | null
  pairsCount: number
  loteNumber: string | null
  defectReason: string | null
  chargeAmount: number
  responsiblePerson: string | null
  status: 'pendiente' | 'revisado' | 'descontado' | 'cancelado'
  createdAt: string
}

export type SaveProductionPiochaInput = {
  tenantId: string
  id?: string
  folio?: string
  dateReported?: string | null
  orderNumber?: string | null
  styleNumber?: string | null
  styleDescription?: string | null
  department: string
  model?: string | null
  size?: string | null
  width?: string | null
  pairsCount: number
  loteNumber?: string | null
  defectReason?: string | null
  chargeAmount?: number
  responsiblePerson?: string | null
  status?: 'pendiente' | 'revisado' | 'descontado' | 'cancelado'
}

export interface AssignOrdersToScheduleParams {
  tenantId: string
  scheduleId: string
  orderIds?: string[]
  itemIds?: string[]
  workOrderTitle?: string | null
  notes?: string | null
  itemNotes?: Record<string, string>
  generateCards?: boolean
  manualCardFolios?: Record<string, string>
  manualCardFolio?: string
}

// --- Sub-contratos segregados por responsabilidad (ISP) ---

export interface ProductionOrdersApiContract {
  ordersList: (params: {
    tenantId: string
    customerId?: string
    scheduleId?: string
    status?: string
    q?: string
    limit?: number
  }) => Promise<ProductionOrderRow[]>
  orderGetById: (params: { tenantId: string; id: string }) => Promise<ProductionOrderDetail | null>
  orderSave: (params: SaveProductionOrderInput) => Promise<ProductionOrderDetail>
  orderUpdateStatus: (params: {
    tenantId: string
    id: string
    status: ProductionOrderStatus
  }) => Promise<ProductionOrderDetail>
  orderDelete: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
}

export interface ProductionSchedulingApiContract {
  schedulesList: (params: {
    tenantId: string
    status?: string
    year?: number
  }) => Promise<ProductionScheduleRow[]>
  scheduleGetById: (params: {
    tenantId: string
    id: string
  }) => Promise<ProductionScheduleDetail | null>
  scheduleSave: (params: SaveProductionScheduleInput) => Promise<ProductionScheduleDetail>
  scheduleAssignOrders: (params: AssignOrdersToScheduleParams) => Promise<ProductionScheduleDetail>
  workOrdersList: (params: {
    tenantId: string
    scheduleId?: string
    q?: string
  }) => Promise<ProductionWorkOrderRow[]>
  cardsList: (params: {
    tenantId: string
    scheduleId?: string
    workOrderId?: string
    orderId?: string
    stage?: ProductionDepartmentStage
    orderBy?: 'folio_asc' | 'date_desc'
    q?: string
  }) => Promise<ProductionCardRow[]>
  cardUpdateStage: (params: {
    tenantId: string
    id: string
    stage: ProductionDepartmentStage
    notes?: string | null
  }) => Promise<ProductionCardRow>
  cardUpdateSpecs: (params: {
    tenantId: string
    cardId: string
    modelo?: string
    materialCorte?: string
    color?: string
  }) => Promise<{ card: ProductionCardRow; updatedOrderItem: boolean }>
  cardsMarkPrinted: (params: {
    tenantId: string
    cardIds: string[]
  }) => Promise<{ ok: boolean; count: number }>
}

export interface ProductionMaterialsApiContract {
  materialsList: (params: {
    tenantId: string
    category?: string
    q?: string
    onlyLowStock?: boolean
  }) => Promise<ProductionMaterialRow[]>
  materialSave: (params: SaveProductionMaterialInput) => Promise<ProductionMaterialRow>
  materialAdjust: (params: {
    tenantId: string
    id: string
    delta: number
    reason?: string
  }) => Promise<ProductionMaterialRow>
  materialSuppliersList: (params: {
    tenantId: string
    q?: string
  }) => Promise<ProductionMaterialSupplierRow[]>
  materialSupplierSave: (
    params: SaveProductionMaterialSupplierInput
  ) => Promise<ProductionMaterialSupplierRow>
  materialPurchasesList: (params: {
    tenantId: string
    supplierId?: string
    status?: string
  }) => Promise<ProductionMaterialPurchaseRow[]>
  materialPurchaseSave: (
    params: SaveProductionMaterialPurchaseInput
  ) => Promise<ProductionMaterialPurchaseRow>
  materialPurchaseReceive: (params: {
    tenantId: string
    id: string
    receivedBy?: string
    items?: Array<{ itemId: string; quantityToReceive: number }>
  }) => Promise<ProductionMaterialPurchaseRow>
  materialRequirements: (params: {
    tenantId: string
    scheduleId?: string
  }) => Promise<ProductionMaterialRequirementsReport>
  materialDispatchesList: (params: {
    tenantId: string
    limit?: number
  }) => Promise<ProductionMaterialDispatchRow[]>
  materialDispatchCreate: (
    params: CreateProductionMaterialDispatchInput
  ) => Promise<ProductionMaterialDispatchRow>
}

export interface ProductionPlantControlApiContract {
  supplierInvoicesList: (params: {
    tenantId: string
    q?: string
    method?: string
    limit?: number
    offset?: number
  }) => Promise<ProductionSupplierInvoicesResult>
  supplierInvoiceSave: (
    params: SaveProductionSupplierInvoiceInput
  ) => Promise<ProductionSupplierInvoiceRow>
  supplierInvoiceRegisterPayment: (params: {
    tenantId: string
    invoiceId: string
    amount: number
    paidAt?: string
    paymentMethod?: string
    reference?: string
    notes?: string
  }) => Promise<ProductionSupplierInvoiceRow>
  pieceworkRatesList: (params: {
    tenantId: string
    department?: string
    modelType?: string
  }) => Promise<ProductionPieceworkRateRow[]>
  pieceworkLogsList: (params: {
    tenantId: string
    weekNumber?: number
    employeeName?: string
  }) => Promise<ProductionPieceworkLogRow[]>
  departmentProgressList: (params: {
    tenantId: string
    weekNumber?: number
    department?: string
  }) => Promise<ProductionDepartmentProgressRow[]>
  piochasList: (params: {
    tenantId: string
    status?: string
    q?: string
  }) => Promise<ProductionPiochaRow[]>
  piochaSave: (params: SaveProductionPiochaInput) => Promise<ProductionPiochaRow>
}

export interface ProductionAnalyticsApiContract {
  stats: (params: { tenantId: string; scheduleId?: string }) => Promise<ProductionStatsSummary>
  analytics: (params: {
    tenantId: string
    startDate?: string
    endDate?: string
    scheduleId?: string
    customerName?: string
    modelo?: string
    stage?: string
  }) => Promise<ProductionAnalyticsReport>
}

export type ProductionApiContract = ProductionOrdersApiContract &
  ProductionSchedulingApiContract &
  ProductionMaterialsApiContract &
  ProductionPlantControlApiContract &
  ProductionAnalyticsApiContract
