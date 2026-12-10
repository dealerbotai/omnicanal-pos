import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveOperationsService } from '../modules/operations/operations.service'

export function registerTanneryHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.chemicalsList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.chemicalsList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.chemicalSave,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'SAVE_CHEMICAL',
        operation: 'UPDATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (input) => resolveOperationsService().tannery.chemicalSave(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipesList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.recipesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipeGet,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.recipeGet(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.recipeSave,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'SAVE_RECIPE',
        operation: 'UPDATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (input) => resolveOperationsService().tannery.recipeSave(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchesList,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.batchesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchGet,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.batchGet(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchCreate,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'CREATE_BATCH',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (input) => resolveOperationsService().tannery.batchCreate(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchRecordConsumptions,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'RECORD_CONSUMPTIONS',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    (input) => resolveOperationsService().tannery.batchRecordConsumptions(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchApproveVariance,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'APPROVE_CHEMICAL_VARIANCE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    (input) => resolveOperationsService().tannery.batchApproveVariance(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.batchRecordOutput,
      permission: 'tannery.manage',
      mutation: {
        module: 'tannery',
        action: 'RECORD_OUTPUT',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.batchId
      }
    },
    (input) => resolveOperationsService().tannery.batchRecordOutput(input)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.tannery.stats,
      permission: 'tannery.view'
    },
    (params) => resolveOperationsService().tannery.stats(params)
  )
}
