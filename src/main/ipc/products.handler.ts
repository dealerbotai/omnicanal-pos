import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveCommercialService } from '../modules/commercial/commercial.service'

export function registerProductHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.list,
      permission: 'inventory.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().products.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.getById,
      permission: 'inventory.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().products.getById(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.updateDetails,
      permission: 'inventory.adjust',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'products',
        action: 'UPDATEDETAILS',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.productId
      }
    },
    (params) => resolveCommercialService().products.updateDetails(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.syncBucketImages,
      permission: 'inventory.adjust'
    },
    (params) => resolveCommercialService().products.syncBucketImages(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.variantsList,
      permission: 'inventory.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveCommercialService().products.variantsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.variantSave,
      permission: 'inventory.adjust',
      mutation: {
        module: 'products',
        action: 'VARIANTS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) =>
          typeof result === 'string' ? result : params?.productId
      }
    },
    (params) => resolveCommercialService().products.variantSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.variantRemove,
      permission: 'inventory.adjust',
      mutation: {
        module: 'products',
        action: 'VARIANTS_REMOVE',
        operation: 'DELETE',
        tombstoneTable: 'product_variants',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveCommercialService().products.variantRemove(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.setBarcode,
      permission: 'inventory.adjust',
      mutation: {
        module: 'products',
        action: 'SETBARCODE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.productId
      }
    },
    (params) => resolveCommercialService().products.setBarcode(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.saveLabel,
      permission: 'inventory.adjust',
      mutation: {
        module: 'products',
        action: 'LABEL_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.productId
      }
    },
    (params) => resolveCommercialService().products.saveLabel(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.products.toggleClearance,
      permission: 'inventory.adjust',
      mutation: {
        module: 'products',
        action: 'CLEARANCE_TOGGLE',
        operation: 'UPDATE',
        resolveEntityId: (params) => params?.productId
      }
    },
    (params) => resolveCommercialService().products.toggleClearance(params)
  )
}
