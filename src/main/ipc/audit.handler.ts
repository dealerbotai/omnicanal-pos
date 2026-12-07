import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolvePlatformService } from '../modules/platform/platform.service'

export function registerAuditHandlers(): void {
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.audit.list },
    (query) => resolvePlatformService().audit.list(query)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.audit.record },
    (input) => resolvePlatformService().audit.record(input)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.audit.stats },
    (params) => resolvePlatformService().audit.stats(params)
  )
}
