import { app, BrowserWindow } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import path from 'path'
import { createWindow } from './app/window'
import { registerIpcHandlers } from './ipc/registry'
import { applyUpdaterFeed } from './ipc/updater.handler'
import { getDb } from './db/client'
import { ensureDefaultSqliteProviderRegistered } from './db/providers/sqlite'
import { biometricBAL } from './services/biometric/biometric-abstraction.service'
import { flushAuditQueue } from './db/repositories/audit.repo'
import { syncAllActiveTenantsWithSupabase, checkOnlineStatus } from './services/cloud-sync.service'
import { startLocalSyncHubIfEnabled } from './services/local-sync-hub.service'
import { autoUpdater } from 'electron-updater'

// Conserva la ruta de datos histórica para no perder la base de datos existente
app.setPath('userData', path.join(app.getPath('appData'), 'eskinboots-pos'))

const gotSingleInstanceLock =
  typeof app.requestSingleInstanceLock === 'function' ? app.requestSingleInstanceLock() : true

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  ensureDefaultSqliteProviderRegistered()
  registerIpcHandlers()

  app.on('second-instance', () => {
    const windows = BrowserWindow.getAllWindows()
    if (windows.length > 0) {
      const mainWin = windows[0]
      if (mainWin.isMinimized()) mainWin.restore()
      mainWin.show()
      mainWin.focus()
    } else {
      createWindow()
    }
  })

  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.omnicanal.pos')
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })
    getDb()
    await startLocalSyncHubIfEnabled()
    biometricBAL.init()
    createWindow()

    // Comprobación de actualizaciones en segundo plano al arrancar la app
    setTimeout(() => {
      applyUpdaterFeed()
      autoUpdater.checkForUpdates().catch(() => {})
    }, 4000)

    // Sincronización inicial completa al arrancar
    setTimeout(() => {
      syncAllActiveTenantsWithSupabase({ fullAllTenants: true }).catch(() => {})
    }, 2500)

    // Daemon ligero de sincronización automática cada 45 segundos (prioriza empresa activa sin solaparse)
    let periodicSyncRunning = false
    setInterval(async () => {
      if (periodicSyncRunning) return
      periodicSyncRunning = true
      try {
        const isOnline = await checkOnlineStatus()
        BrowserWindow.getAllWindows().forEach((w) => {
          if (!w.isDestroyed()) {
            w.webContents.send('pos:network:status', { isOnline })
          }
        })
        if (isOnline) {
          await syncAllActiveTenantsWithSupabase({ fullAllTenants: false })
        }
      } catch {
        // Fallback silencioso en caso de pérdida de red momentánea
      } finally {
        periodicSyncRunning = false
      }
    }, 45000)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('before-quit', () => {
  flushAuditQueue()
  biometricBAL.shutdown()
})

app.on('window-all-closed', () => {
  flushAuditQueue()
  biometricBAL.shutdown()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
