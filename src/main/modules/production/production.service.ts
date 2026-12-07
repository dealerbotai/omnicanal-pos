import type { ISyncOutboxPort, IUnitOfWork } from '../../core/persistence/ports/data-provider.port'
import type { IProductionRepository } from '../../core/persistence/ports/production.repository.port'
import { getDataProvider } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import type { ProductionApiContract } from '../../../shared/types/contracts/production.contract'

export interface ProductionServiceDeps {
  readonly unitOfWork: IUnitOfWork
  readonly productionRepo: IProductionRepository
  readonly syncOutbox: ISyncOutboxPort
}

/**
 * Caso de Uso / Servicio de Aplicación de Manufactura y Producción (SRP + DIP + OCP).
 * Orquesta Pedidos de Producción, Programación Semanal, Tarjetas Viajeras, Almacén de Insumos,
 * Control de Planta (CxP, Destajos, Avances, Piochas) y Analítica sobre puertos abstractos,
 * sin acoplamiento directo a SQLite ni detalles de transporte IPC.
 */
export class ProductionApplicationService implements ProductionApiContract {
  constructor(private readonly deps: ProductionServiceDeps) {}

  // --- 1. Pedidos de Producción ---

  public ordersList: ProductionApiContract['ordersList'] = async (params) => {
    return this.deps.productionRepo.listOrders(params)
  }

  public orderGetById: ProductionApiContract['orderGetById'] = async (params) => {
    return this.deps.productionRepo.getOrderById(params)
  }

  public orderSave: ProductionApiContract['orderSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const saved = await this.deps.productionRepo.saveOrder(input, tx)
      await this.deps.syncOutbox.enqueue(
        {
          tenantId: input.tenantId,
          entityType: 'production_order',
          entityId: saved.id,
          operation: input.id ? 'update' : 'create',
          payload: {
            id: saved.id,
            orderFolio: saved.orderFolio,
            totalPairs: saved.totalPairs,
            status: saved.status
          }
        },
        tx
      )
      return saved
    })
  }

  public orderUpdateStatus: ProductionApiContract['orderUpdateStatus'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const updated = await this.deps.productionRepo.updateOrderStatus(params, tx)
      await this.deps.syncOutbox.enqueue(
        {
          tenantId: params.tenantId,
          entityType: 'production_order',
          entityId: params.id,
          operation: 'update',
          payload: { id: params.id, status: params.status }
        },
        tx
      )
      return updated
    })
  }

  public orderDelete: ProductionApiContract['orderDelete'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const res = await this.deps.productionRepo.deleteOrder(params, tx)
      if (res.ok) {
        await this.deps.syncOutbox.enqueue(
          {
            tenantId: params.tenantId,
            entityType: 'production_order',
            entityId: params.id,
            operation: 'delete',
            payload: { id: params.id }
          },
          tx
        )
      }
      return res
    })
  }

  // --- 2. Programación Semanal, Órdenes de Trabajo y Tarjetas Viajeras ---

  public schedulesList: ProductionApiContract['schedulesList'] = async (params) => {
    return this.deps.productionRepo.listSchedules(params)
  }

  public scheduleGetById: ProductionApiContract['scheduleGetById'] = async (params) => {
    return this.deps.productionRepo.getScheduleById(params)
  }

  public scheduleSave: ProductionApiContract['scheduleSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.saveSchedule(input, tx)
    )
  }

  public scheduleAssignOrders: ProductionApiContract['scheduleAssignOrders'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.assignOrdersToSchedule(params, tx)
    )
  }

  public workOrdersList: ProductionApiContract['workOrdersList'] = async (params) => {
    return this.deps.productionRepo.listWorkOrders(params)
  }

  public cardsList: ProductionApiContract['cardsList'] = async (params) => {
    return this.deps.productionRepo.listCards(params)
  }

  public cardUpdateStage: ProductionApiContract['cardUpdateStage'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.updateCardStage(params, tx)
    )
  }

  public cardUpdateSpecs: ProductionApiContract['cardUpdateSpecs'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.updateCardSpecs(params, tx)
    )
  }

  public cardsMarkPrinted: ProductionApiContract['cardsMarkPrinted'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.markCardsPrinted(params, tx)
    )
  }

  // --- 3. Almacén de Insumos de Producción y MRP ---

  public materialsList: ProductionApiContract['materialsList'] = async (params) => {
    return this.deps.productionRepo.listMaterials(params)
  }

  public materialSave: ProductionApiContract['materialSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const saved = await this.deps.productionRepo.saveMaterial(input, tx)
      await this.deps.syncOutbox.enqueue(
        {
          tenantId: input.tenantId,
          entityType: 'production_material',
          entityId: saved.id,
          operation: input.id ? 'update' : 'create',
          payload: { id: saved.id, code: saved.code, stockOnHand: saved.stockOnHand }
        },
        tx
      )
      return saved
    })
  }

  public materialAdjust: ProductionApiContract['materialAdjust'] = async (params) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.adjustMaterialStock(params, tx)
    )
  }

  public materialSuppliersList: ProductionApiContract['materialSuppliersList'] = async (params) => {
    return this.deps.productionRepo.listMaterialSuppliers(params)
  }

  public materialSupplierSave: ProductionApiContract['materialSupplierSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.saveMaterialSupplier(input, tx)
    )
  }

  public materialPurchasesList: ProductionApiContract['materialPurchasesList'] = async (params) => {
    return this.deps.productionRepo.listMaterialPurchases(params)
  }

  public materialPurchaseSave: ProductionApiContract['materialPurchaseSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.saveMaterialPurchase(input, tx)
    )
  }

  public materialPurchaseReceive: ProductionApiContract['materialPurchaseReceive'] = async (
    params
  ) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.receiveMaterialPurchase(params, tx)
    )
  }

  public materialRequirements: ProductionApiContract['materialRequirements'] = async (params) => {
    return this.deps.productionRepo.calculateMaterialRequirements(params)
  }

  public materialDispatchesList: ProductionApiContract['materialDispatchesList'] = async (
    params
  ) => {
    return this.deps.productionRepo.listMaterialDispatches(params)
  }

  public materialDispatchCreate: ProductionApiContract['materialDispatchCreate'] = async (
    input
  ) => {
    return this.deps.unitOfWork.runInTransaction(async (tx) => {
      const dispatch = await this.deps.productionRepo.createMaterialDispatch(input, tx)
      await this.deps.syncOutbox.enqueue(
        {
          tenantId: input.tenantId,
          entityType: 'production_material_dispatch',
          entityId: dispatch.id,
          operation: 'create',
          payload: {
            id: dispatch.id,
            dispatchFolio: dispatch.dispatchFolio,
            totalCost: dispatch.totalCost
          }
        },
        tx
      )
      return dispatch
    })
  }

  // --- 4. Control de Planta (CxP, Destajos, Avances, Piochas) ---

  public supplierInvoicesList: ProductionApiContract['supplierInvoicesList'] = async (params) => {
    return this.deps.productionRepo.listSupplierInvoices(params)
  }

  public supplierInvoiceSave: ProductionApiContract['supplierInvoiceSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.saveSupplierInvoice(input, tx)
    )
  }

  public supplierInvoiceRegisterPayment: ProductionApiContract['supplierInvoiceRegisterPayment'] =
    async (params) => {
      return this.deps.unitOfWork.runInTransaction((tx) =>
        this.deps.productionRepo.registerSupplierInvoicePayment(params, tx)
      )
    }

  public pieceworkRatesList: ProductionApiContract['pieceworkRatesList'] = async (params) => {
    return this.deps.productionRepo.listPieceworkRates(params)
  }

  public pieceworkLogsList: ProductionApiContract['pieceworkLogsList'] = async (params) => {
    return this.deps.productionRepo.listPieceworkLogs(params)
  }

  public departmentProgressList: ProductionApiContract['departmentProgressList'] = async (
    params
  ) => {
    return this.deps.productionRepo.listDepartmentProgress(params)
  }

  public piochasList: ProductionApiContract['piochasList'] = async (params) => {
    return this.deps.productionRepo.listPiochas(params)
  }

  public piochaSave: ProductionApiContract['piochaSave'] = async (input) => {
    return this.deps.unitOfWork.runInTransaction((tx) =>
      this.deps.productionRepo.savePiocha(input, tx)
    )
  }

  // --- 5. Estadísticas y Analítica ---

  public stats: ProductionApiContract['stats'] = async (params) => {
    return this.deps.productionRepo.getStats(params)
  }

  public analytics: ProductionApiContract['analytics'] = async (params) => {
    return this.deps.productionRepo.getAnalytics(params)
  }
}

export function resolveProductionService(): ProductionApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const provider = getDataProvider()
  return new ProductionApplicationService({
    unitOfWork: provider.unitOfWork,
    productionRepo: provider.production,
    syncOutbox: provider.syncOutbox
  })
}
