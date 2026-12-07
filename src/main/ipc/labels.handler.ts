import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'

export function registerLabelHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.templatesList,
      permission: 'inventory.view'
    },
    (params) => resolveChannelsAndReportsService().labels.templatesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.templateGet,
      permission: 'inventory.view'
    },
    (params) => resolveChannelsAndReportsService().labels.templateGet(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.templateSave,
      permission: 'inventory.view',
      mutation: {
        module: 'labels',
        action: 'TEMPLATES_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveChannelsAndReportsService().labels.templateSave(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.templateRemove,
      permission: 'inventory.adjust',
      mutation: {
        module: 'labels',
        action: 'TEMPLATES_REMOVE',
        operation: 'DELETE',
        tombstoneTable: 'label_templates',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveChannelsAndReportsService().labels.templateRemove(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.importQdf,
      permission: 'inventory.view',
      mutation: {
        module: 'labels',
        action: 'IMPORTQDF',
        operation: 'CREATE'
      }
    },
    (params) => resolveChannelsAndReportsService().labels.importQdf(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.labels.executeQuery,
      permission: 'inventory.view'
    },
    (params) => resolveChannelsAndReportsService().labels.executeQuery(params)
  )
}
