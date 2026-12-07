import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerSessionHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sessions.list,
      permission: 'cash.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().sessions.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sessions.getOpen,
      permission: 'cash.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().sessions.getOpen(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sessions.open,
      permission: 'cash.manage',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'sessions',
        action: 'OPEN',
        operation: 'CREATE',
        resolveEntityId: (_params, result) => result?.id
      }
    },
    (params) => resolveCommercialService().sessions.open(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sessions.close,
      permission: 'cash.manage',
      mutation: {
        module: 'sessions',
        action: 'CLOSE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().sessions.close(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sessions.detail,
      permission: 'cash.view'
    },
    (params) => resolveCommercialService().sessions.detail(params)
  )
}
