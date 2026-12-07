import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerInventoryHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.inventory.listByWarehouse,
      permission: 'inventory.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().inventory.listByWarehouse(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.inventory.getBySku,
      permission: 'inventory.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().inventory.getBySku(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.inventory.adjust,
      permission: 'inventory.adjust',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'inventory',
        action: 'ADJUST',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.productId
      }
    },
    (params) => resolveCommercialService().inventory.adjust(params)
  )
}
