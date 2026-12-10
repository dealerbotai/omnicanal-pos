import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolvePlatformService } from '../modules/platform/platform.service'
import { getSession } from '../security/auth'
import { cancelTenantCloudSync, syncQueueToSupabase } from '../services/cloud-sync.service'
import {
  syncLicensesWithOwnServer,
  testOwnServerConnection
} from '../services/supabase-license.service'

export function registerLicenseHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.licenses.list,
      tenantScoped: false
    },
    async () => {
      const rows = await resolvePlatformService().licenses.list()
      const session = getSession()
      const canSeeSecrets = Boolean(
        session &&
          (session.isSuperAdmin || session.permissions.includes('licenses.view'))
      )
      if (canSeeSecrets) return rows
      // Pre-login (LoginPage) solo requiere metadatos públicos para elegir empresa activa.
      return rows.map((t) => ({
        ...t,
        licenseKey: null,
        adminUser: null
      }))
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.licenses.save,
      permission: 'licenses.manage',
      tenantScoped: false
    },
    async (input) => {
      const isNew = !input?.tenantId
      const saved = await resolvePlatformService().licenses.save(input)
      await syncQueueToSupabase({
        tenantId: saved.id,
        pushReset: isNew,
        forceFull: true
      }).catch(() => {})
      const updatedList = await resolvePlatformService().licenses.list()
      return updatedList.find((t) => t.id === saved.id) || saved
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.licenses.delete,
      permission: 'licenses.manage',
      tenantScoped: false
    },
    async (params) => {
      if (params?.tenantId) cancelTenantCloudSync(params.tenantId)
      return resolvePlatformService().licenses.delete(params?.tenantId)
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.licenses.testSupabase,
      permission: 'licenses.view',
      tenantScoped: false
    },
    () => testOwnServerConnection()
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.licenses.syncSupabase,
      permission: 'licenses.manage',
      tenantScoped: false
    },
    () => syncLicensesWithOwnServer()
  )
}
