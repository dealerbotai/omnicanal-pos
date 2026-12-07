import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerWarehouseHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.warehouses.list,
      permission: 'warehouses.view'
    },
    (params) => resolveCommercialService().warehouses.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.warehouses.save,
      permission: 'warehouses.manage',
      mutation: {
        module: 'warehouses',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveCommercialService().warehouses.save(params)
  )
}
