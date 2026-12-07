import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerTransferHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.transfers.list,
      permission: 'transfers.view'
    },
    (params) => resolveCommercialService().transfers.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.transfers.create,
      permission: 'transfers.manage',
      warehouseFields: ['fromWarehouseId', 'toWarehouseId'],
      mutation: {
        module: 'transfers',
        action: 'CREATE',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (params) => resolveCommercialService().transfers.create(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.transfers.receive,
      permission: 'transfers.manage',
      mutation: {
        module: 'transfers',
        action: 'RECEIVE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().transfers.receive(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.transfers.cancel,
      permission: 'transfers.manage',
      mutation: {
        module: 'transfers',
        action: 'CANCEL',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().transfers.cancel(params)
  )
}
