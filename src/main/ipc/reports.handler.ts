import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'

export function registerReportHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.reports.overview,
      permission: 'reports.view',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveChannelsAndReportsService().reports.overview(params)
  )
}
