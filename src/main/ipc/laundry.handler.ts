import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveOperationsService } from '../modules/operations/operations.service'

export function registerLaundryHandlers(): void {
  // --- MÁQUINAS / LAVADORAS ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.machinesList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.machinesList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.machinesGetById, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.machinesGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.machinesSave,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'MACHINES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().laundry.machinesSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.machinesDelete,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'MACHINES_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'laundry_machines',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().laundry.machinesDelete(params)
  )

  // --- RENTAS ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.rentalsList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.rentalsList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.rentalsGetById, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.rentalsGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.rentalsCreate,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'RENTALS_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) => resolveOperationsService().laundry.rentalsCreate(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.rentalsUpdateStatus,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'RENTALS_UPDATESTATUS',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().laundry.rentalsUpdateStatus(params)
  )

  // --- SERVICIOS ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.servicesList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.servicesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.servicesSave,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'SERVICES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().laundry.servicesSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.servicesDelete,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'SERVICES_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'laundry_services_catalog',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().laundry.servicesDelete(params)
  )

  // --- ÓRDENES DE LAVANDERÍA ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.ordersList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.ordersList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.ordersGetById, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.ordersGetById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.ordersCreate,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'ORDERS_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) => resolveOperationsService().laundry.ordersCreate(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.ordersUpdateStatus,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'ORDERS_UPDATESTATUS',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().laundry.ordersUpdateStatus(params)
  )

  // --- ESTADÍSTICAS, DASHBOARD Y REPORTEADOR ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.stats, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.stats(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.dashboard, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.dashboard(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.reports, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.reports(params)
  )

  // --- CONTROL DE CLIENTES ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.customersList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.customersList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.customerHistory, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.customerHistory(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.customerSave,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'CUSTOMERS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().laundry.customerSave(params)
  )

  // --- INSUMOS DE LAVANDERÍA ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.suppliesList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.suppliesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.suppliesSave,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'SUPPLIES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    (params) => resolveOperationsService().laundry.suppliesSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.suppliesDelete,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'SUPPLIES_DELETE',
        operation: 'DELETE',
        tombstoneTable: 'laundry_supplies',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().laundry.suppliesDelete(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.suppliesSaleCreate,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'SUPPLIESSALES_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) => resolveOperationsService().laundry.suppliesSaleCreate(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.suppliesSalesList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.suppliesSalesList(params)
  )

  // --- CICLOS EN SALA / LOCAL IN-SITU ---
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.startInStoreCycle,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'CYCLE_START',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.rentalId
      }
    },
    (params) => resolveOperationsService().laundry.startInStoreCycle(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.finishInStoreCycle,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'CYCLE_FINISH',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.rentalId ?? p?.machineId
      }
    },
    (params) => resolveOperationsService().laundry.finishInStoreCycle(params)
  )

  // --- CAJA Y COBRO DE TICKETS POR CÓDIGO DE BARRAS ---
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.ticketLookup, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.ticketLookup(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.ticketsPayableList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.ticketsPayableList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.ticketPay,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'TICKETS_PAY',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.barcode
      }
    },
    (params) => resolveOperationsService().laundry.ticketPay(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.ticketCancel,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'TICKETS_CANCEL',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.ticketNumber
      }
    },
    (params) => resolveOperationsService().laundry.ticketCancel(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.itemCancel,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'ITEMS_CANCEL',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.itemId
      }
    },
    (params) => resolveOperationsService().laundry.itemCancel(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.laundry.cancellationsList, permission: 'laundry.view' },
    (params) => resolveOperationsService().laundry.cancellationsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.laundry.ticketUpdatePaymentMethod,
      permission: 'laundry.manage',
      mutation: {
        module: 'laundry',
        action: 'TICKETS_UPDATEPAYMENTMETHOD',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.ticketBarcode
      }
    },
    (params) => resolveOperationsService().laundry.ticketUpdatePaymentMethod(params)
  )
}
