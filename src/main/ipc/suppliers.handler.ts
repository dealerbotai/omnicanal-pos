import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerSupplierHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.suppliers.list,
      permission: 'suppliers.view'
    },
    (params) => resolveCommercialService().suppliers.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.suppliers.getById,
      permission: 'suppliers.view'
    },
    (params) => resolveCommercialService().suppliers.getById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.suppliers.save,
      permission: 'suppliers.manage',
      mutation: {
        module: 'suppliers',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveCommercialService().suppliers.save(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.suppliers.remove,
      permission: 'suppliers.manage',
      mutation: {
        module: 'suppliers',
        action: 'REMOVE',
        operation: 'DELETE',
        tombstoneTable: 'suppliers',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().suppliers.remove(params)
  )
}
