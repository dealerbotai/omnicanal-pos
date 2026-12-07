import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'

export function registerImportHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.import.runCsvFb,
      permission: 'import.run',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'import',
        action: 'RUNCSVFB',
        operation: 'UPDATE'
      }
    },
    (params) => resolveChannelsAndReportsService().importer.runCsvFb(params)
  )
}
