import { BrowserWindow, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolvePlatformService } from '../modules/platform/platform.service'
import {
  checkOnlineStatus,
  syncAllActiveTenantsWithSupabase,
  syncQueueToSupabase
} from '../services/cloud-sync.service'
import {
  getSyncBridgeConfigInfo,
  saveSyncBridgeConfig,
  testSyncBridgeConnection
} from '../services/local-sync-hub.service'
import { getOwnServerUrls } from '../services/own-server.config'

export function registerSyncHandlers(): void {
  if (typeof ipcMain.on === 'function') {
    ipcMain.on(IPC_CHANNELS.ownServer.getConfig, (event) => {
      event.returnValue = getOwnServerUrls()
    })
  }

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.queueSize,
      permission: 'sync.view'
    },
    (params) => resolvePlatformService().sync.queueSize({ tenantId: params.tenantId })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.getStatus,
      permission: 'sync.view'
    },
    async (params) => {
      const localStatus = await resolvePlatformService().sync.getLocalStatus({
        tenantId: params.tenantId
      })
      const isOnline = await checkOnlineStatus()
      return { ...localStatus, isOnline }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.runNow,
      permission: 'sync.run'
    },
    async (params) => {
      const windows = BrowserWindow.getAllWindows()
      windows.forEach((w) => {
        if (!w.isDestroyed()) w.webContents.send('pos:sync:progress', { phase: 'start' })
      })

      const cloudRes = await syncQueueToSupabase({
        tenantId: params.tenantId,
        forceFull: Boolean((params as any)?.forceFull)
      })
      const result = cloudRes.isOnline
        ? await resolvePlatformService().sync.runLocalFlush({ tenantId: params.tenantId })
        : { processed: 0 }

      const mergedResult = {
        processed: Math.max(result.processed, cloudRes.processedCount || 0),
        pulled: cloudRes.pulledCount || 0,
        cloud: cloudRes
      }

      windows.forEach((w) => {
        if (!w.isDestroyed()) {
          w.webContents.send('pos:sync:progress', { phase: 'done', ...mergedResult })
        }
      })
      return mergedResult
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.getBridgeConfig,
      permission: 'sync.view',
      tenantScoped: false
    },
    () => getSyncBridgeConfigInfo()
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.saveBridgeConfig,
      permission: 'sync.run',
      tenantScoped: false
    },
    async (params) => {
      await saveSyncBridgeConfig({
        mode: 'client',
        hubEnabled: false,
        hubPort: params?.hubPort,
        remoteHubUrl: params?.remoteHubUrl,
        fallbackHubUrl: params?.fallbackHubUrl,
        sharedToken: params?.sharedToken
      })
      await syncAllActiveTenantsWithSupabase({ fullAllTenants: true }).catch(() => {})
      return getSyncBridgeConfigInfo()
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.sync.testBridgeConnection,
      permission: 'sync.view',
      tenantScoped: false
    },
    (params) => testSyncBridgeConnection(params?.url)
  )
}
