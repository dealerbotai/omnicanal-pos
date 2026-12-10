import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  ListAuditLogsQuery,
  RecordAuditLogInput
} from '../../shared/types/contracts/platform.contract'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolvePlatformService } from '../modules/platform/platform.service'
import { requireAuth } from '../security/auth'

export function registerAuditHandlers(): void {
  registerModularIpcHandler<ListAuditLogsQuery>(
    { channel: IPC_CHANNELS.audit.list, permission: 'audit.view' },
    (query) => resolvePlatformService().audit.list(query)
  )

  registerModularIpcHandler<RecordAuditLogInput>(
    { channel: IPC_CHANNELS.audit.record, requireSession: true },
    (input) => {
      const s = requireAuth()
      return resolvePlatformService().audit.record({
        ...input,
        tenantId: s.isSuperAdmin && input.tenantId ? input.tenantId : s.tenantId,
        userId: s.userId,
        username: s.username,
        userRole: s.role
      })
    }
  )

  registerModularIpcHandler<{ tenantId: string }>(
    { channel: IPC_CHANNELS.audit.stats, permission: 'audit.view' },
    (params) => resolvePlatformService().audit.stats(params)
  )
}
