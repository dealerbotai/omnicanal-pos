import type {
  AssignOrdersToScheduleParams,
  CreateProductionMaterialDispatchInput,
  ProductionAnalyticsReport,
  ProductionCardRow,
  ProductionDepartmentProgressRow,
  ProductionDepartmentStage,
  ProductionMaterialDispatchRow,
  ProductionMaterialPurchaseRow,
  ProductionMaterialRequirementsReport,
  ProductionMaterialRow,
  ProductionMaterialSupplierRow,
  ProductionOrderDetail,
  ProductionOrderRow,
  ProductionOrderStatus,
  ProductionPieceworkLogRow,
  ProductionPieceworkRateRow,
  ProductionPiochaRow,
  ProductionScheduleDetail,
  ProductionScheduleRow,
  ProductionStatsSummary,
  ProductionSupplierInvoiceRow,
  ProductionSupplierInvoicesResult,
  ProductionWorkOrderRow,
  SaveProductionMaterialInput,
  SaveProductionMaterialPurchaseInput,
  SaveProductionMaterialSupplierInput,
  SaveProductionOrderInput,
  SaveProductionPiochaInput,
  SaveProductionScheduleInput,
  SaveProductionSupplierInvoiceInput
} from '../../../../shared/types/contracts/production.contract'
import type { TransactionContext } from './data-provider.port'

/**
 * Puertos segregados del dominio de Producción (ISP + DIP + LSP).
 * Cada sub-puerto agrupa una capacidad cohesiva para que otros módulos o pruebas
 * dependan únicamente del subconjunto que necesitan.
 */

export interface IProductionOrdersPort {
  listOrders(params: {
    tenantId: string
    customerId?: string
    scheduleId?: string
    status?: string
    q?: string
    limit?: number
  }): Promise<ProductionOrderRow[]>

  getOrderById(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<ProductionOrderDetail | null>

  saveOrder(
    input: SaveProductionOrderInput,
    tx?: TransactionContext
  ): Promise<ProductionOrderDetail>

  updateOrderStatus(
    params: { tenantId: string; id: string; status: ProductionOrderStatus },
    tx?: TransactionContext
  ): Promise<ProductionOrderDetail>

  deleteOrder(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<{ ok: boolean }>
}

export interface IProductionSchedulingPort {
  listSchedules(params: {
    tenantId: string
    status?: string
    year?: number
  }): Promise<ProductionScheduleRow[]>

  getScheduleById(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<ProductionScheduleDetail | null>

  saveSchedule(
    input: SaveProductionScheduleInput,
    tx?: TransactionContext
  ): Promise<ProductionScheduleDetail>

  assignOrdersToSchedule(
    params: AssignOrdersToScheduleParams,
    tx?: TransactionContext
  ): Promise<ProductionScheduleDetail>

  listWorkOrders(params: {
    tenantId: string
    scheduleId?: string
    q?: string
  }): Promise<ProductionWorkOrderRow[]>

  listCards(params: {
    tenantId: string
    scheduleId?: string
    workOrderId?: string
    orderId?: string
    stage?: ProductionDepartmentStage
    orderBy?: 'folio_asc' | 'date_desc'
    q?: string
  }): Promise<ProductionCardRow[]>

  updateCardStage(
    params: {
      tenantId: string
      id: string
      stage: ProductionDepartmentStage
      notes?: string | null
    },
    tx?: TransactionContext
  ): Promise<ProductionCardRow>

  updateCardSpecs(
    params: {
      tenantId: string
      cardId: string
      modelo?: string
      materialCorte?: string
      color?: string
    },
    tx?: TransactionContext
  ): Promise<{ card: ProductionCardRow; updatedOrderItem: boolean }>

  markCardsPrinted(
    params: { tenantId: string; cardIds: string[] },
    tx?: TransactionContext
  ): Promise<{ ok: boolean; count: number }>
}

export interface IProductionMaterialsWarehousePort {
  listMaterials(params: {
    tenantId: string
    category?: string
    q?: string
    onlyLowStock?: boolean
  }): Promise<ProductionMaterialRow[]>

  saveMaterial(
    input: SaveProductionMaterialInput,
    tx?: TransactionContext
  ): Promise<ProductionMaterialRow>

  adjustMaterialStock(
    params: { tenantId: string; id: string; delta: number; reason?: string },
    tx?: TransactionContext
  ): Promise<ProductionMaterialRow>

  listMaterialSuppliers(params: {
    tenantId: string
    q?: string
  }): Promise<ProductionMaterialSupplierRow[]>

  saveMaterialSupplier(
    input: SaveProductionMaterialSupplierInput,
    tx?: TransactionContext
  ): Promise<ProductionMaterialSupplierRow>

  listMaterialPurchases(params: {
    tenantId: string
    supplierId?: string
    status?: string
  }): Promise<ProductionMaterialPurchaseRow[]>

  saveMaterialPurchase(
    input: SaveProductionMaterialPurchaseInput,
    tx?: TransactionContext
  ): Promise<ProductionMaterialPurchaseRow>

  receiveMaterialPurchase(
    params: {
      tenantId: string
      id: string
      receivedBy?: string
      items?: Array<{ itemId: string; quantityToReceive: number }>
    },
    tx?: TransactionContext
  ): Promise<ProductionMaterialPurchaseRow>

  calculateMaterialRequirements(params: {
    tenantId: string
    scheduleId?: string
  }): Promise<ProductionMaterialRequirementsReport>

  listMaterialDispatches(params: {
    tenantId: string
    limit?: number
  }): Promise<ProductionMaterialDispatchRow[]>

  createMaterialDispatch(
    input: CreateProductionMaterialDispatchInput,
    tx?: TransactionContext
  ): Promise<ProductionMaterialDispatchRow>
}

export interface IProductionPlantControlPort {
  listSupplierInvoices(params: {
    tenantId: string
    q?: string
    method?: string
    limit?: number
    offset?: number
  }): Promise<ProductionSupplierInvoicesResult>

  saveSupplierInvoice(
    input: SaveProductionSupplierInvoiceInput,
    tx?: TransactionContext
  ): Promise<ProductionSupplierInvoiceRow>

  registerSupplierInvoicePayment(
    input: {
      tenantId: string
      invoiceId: string
      amount: number
      paidAt?: string
      paymentMethod?: string
      reference?: string
      notes?: string
    },
    tx?: TransactionContext
  ): Promise<ProductionSupplierInvoiceRow>

  listPieceworkRates(params: {
    tenantId: string
    department?: string
    modelType?: string
  }): Promise<ProductionPieceworkRateRow[]>

  listPieceworkLogs(params: {
    tenantId: string
    weekNumber?: number
    employeeName?: string
  }): Promise<ProductionPieceworkLogRow[]>

  listDepartmentProgress(params: {
    tenantId: string
    weekNumber?: number
    department?: string
  }): Promise<ProductionDepartmentProgressRow[]>

  listPiochas(params: {
    tenantId: string
    status?: string
    q?: string
  }): Promise<ProductionPiochaRow[]>

  savePiocha(
    input: SaveProductionPiochaInput,
    tx?: TransactionContext
  ): Promise<ProductionPiochaRow>
}

export interface IProductionAnalyticsPort {
  getStats(params: { tenantId: string; scheduleId?: string }): Promise<ProductionStatsSummary>

  getAnalytics(params: {
    tenantId: string
    startDate?: string
    endDate?: string
    scheduleId?: string
    customerName?: string
    modelo?: string
    stage?: string
  }): Promise<ProductionAnalyticsReport>
}

export type IProductionRepository = IProductionOrdersPort &
  IProductionSchedulingPort &
  IProductionMaterialsWarehousePort &
  IProductionPlantControlPort &
  IProductionAnalyticsPort
