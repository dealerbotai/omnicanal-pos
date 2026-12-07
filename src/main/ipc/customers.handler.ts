import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerCustomerHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.list,
      permission: 'customers.view'
    },
    (params) => resolveCommercialService().customers.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.getById,
      permission: 'customers.view'
    },
    (params) => resolveCommercialService().customers.getById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.save,
      permission: 'customers.manage',
      mutation: {
        module: 'customers',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveCommercialService().customers.save(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.remove,
      permission: 'customers.manage',
      mutation: {
        module: 'customers',
        action: 'REMOVE',
        operation: 'DELETE',
        tombstoneTable: 'customers',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().customers.remove(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.getCreditConfig,
      permission: 'customers.view'
    },
    (params) => resolveCommercialService().customers.getCreditConfig(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.customers.saveCreditConfig,
      permission: 'customers.manage',
      mutation: {
        module: 'customers',
        action: 'CREDITCONFIG_SAVE',
        operation: 'UPDATE'
      }
    },
    (params) => resolveCommercialService().customers.saveCreditConfig(params)
  )
}
