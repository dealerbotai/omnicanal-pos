import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveProductionService } from '../modules/production/production.service'

/**
 * Controladores IPC declarativos del módulo de Producción y Almacén de Insumos (OCP / SRP / DIP).
 * Sustituyen heurísticas por Regex declarando permisos, auditoría y tombstones explícitamente.
 */
export function registerProductionHandlers(): void {
  // --- 1. Pedidos de Producción ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.ordersList, permission: 'production.view' },
    (params) => resolveProductionService().ordersList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.orderGetById, permission: 'production.view' },
    (params) => resolveProductionService().orderGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.orderSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'ORDERS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().orderSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.orderUpdateStatus,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'ORDERS_UPDATESTATUS',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveProductionService().orderUpdateStatus(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.orderDelete,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'ORDERS_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'production_orders',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveProductionService().orderDelete(params)
  )

  // --- 2. Programación Semanal y Tarjetas Viajeras ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.schedulesList, permission: 'production.view' },
    (params) => resolveProductionService().schedulesList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.scheduleGetById, permission: 'production.view' },
    (params) => resolveProductionService().scheduleGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.scheduleSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'SCHEDULES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().scheduleSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.scheduleAssignOrders,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'SCHEDULES_ASSIGNORDERS',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.scheduleId
      }
    },
    (params) => resolveProductionService().scheduleAssignOrders(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.workOrdersList, permission: 'production.view' },
    (params) => resolveProductionService().workOrdersList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.cardsList, permission: 'production.view' },
    (params) => resolveProductionService().cardsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.cardUpdateStage,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'CARDS_UPDATESTAGE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveProductionService().cardUpdateStage(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.cardUpdateSpecs,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'CARDS_UPDATESPECS',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.cardId
      }
    },
    (params) => resolveProductionService().cardUpdateSpecs(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.cardsMarkPrinted,
      permission: 'production.view',
      mutation: {
        module: 'production',
        action: 'CARDS_MARKPRINTED',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.cardIds?.[0]
      }
    },
    (params) => resolveProductionService().cardsMarkPrinted(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.stats, permission: 'production.view' },
    (params) => resolveProductionService().stats(params)
  )

  // --- 3. Almacén Independiente de Insumos de Producción ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.materialsList, permission: 'production.view' },
    (params) => resolveProductionService().materialsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().materialSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialAdjust,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALS_ADJUST',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveProductionService().materialAdjust(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.materialSuppliersList, permission: 'production.view' },
    (params) => resolveProductionService().materialSuppliersList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialSupplierSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALSUPPLIERS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().materialSupplierSave(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.materialPurchasesList, permission: 'production.view' },
    (params) => resolveProductionService().materialPurchasesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialPurchaseSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALPURCHASES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().materialPurchaseSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialPurchaseReceive,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALPURCHASES_RECEIVE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveProductionService().materialPurchaseReceive(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.materialRequirements, permission: 'production.view' },
    (params) => resolveProductionService().materialRequirements(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.materialDispatchesList, permission: 'production.view' },
    (params) => resolveProductionService().materialDispatchesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.materialDispatchCreate,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'MATERIALDISPATCHES_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (params) => resolveProductionService().materialDispatchCreate(params)
  )

  // --- 4. Control de Planta: CxP, Destajos, Avances y Piochas ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.supplierInvoicesList, permission: 'production.view' },
    (params) => resolveProductionService().supplierInvoicesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.supplierInvoiceSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'SUPPLIERINVOICES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().supplierInvoiceSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.supplierInvoiceRegisterPayment,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'SUPPLIERINVOICES_REGISTERPAYMENT',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.invoiceId
      }
    },
    (params) => resolveProductionService().supplierInvoiceRegisterPayment(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.pieceworkRatesList, permission: 'production.view' },
    (params) => resolveProductionService().pieceworkRatesList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.pieceworkLogsList, permission: 'production.view' },
    (params) => resolveProductionService().pieceworkLogsList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.departmentProgressList, permission: 'production.view' },
    (params) => resolveProductionService().departmentProgressList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.piochasList, permission: 'production.view' },
    (params) => resolveProductionService().piochasList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.production.piochaSave,
      permission: 'production.manage',
      mutation: {
        module: 'production',
        action: 'PIOCHAS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveProductionService().piochaSave(params)
  )

  // --- 5. Analítica ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.production.analytics, permission: 'production.view' },
    (params) => resolveProductionService().analytics(params)
  )
}
