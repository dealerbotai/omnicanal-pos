import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'

export function registerAdminDashboardHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.adminDashboard.getOverview,
      tenantScoped: false
    },
    () => resolveChannelsAndReportsService().adminDashboard.getOverview()
  )
}
