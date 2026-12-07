import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerPurchaseHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.purchases.list,
      permission: 'purchases.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().purchases.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.purchases.getById,
      permission: 'purchases.view'
    },
    (params) => resolveCommercialService().purchases.getById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.purchases.save,
      permission: 'purchases.manage',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'purchases',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveCommercialService().purchases.save(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.purchases.receive,
      permission: 'purchases.manage',
      mutation: {
        module: 'purchases',
        action: 'RECEIVE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().purchases.receive(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.purchases.cancel,
      permission: 'purchases.manage',
      mutation: {
        module: 'purchases',
        action: 'CANCEL',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().purchases.cancel(params)
  )
}
