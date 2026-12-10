import { BrowserWindow, dialog } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { getOwnServerUrls } from '../services/own-server.config'

autoUpdater.autoDownload = true
autoUpdater.autoInstallOnAppQuit = true

export function applyUpdaterFeed(): void {
  const { updateFeedUrl } = getOwnServerUrls()
  if (updateFeedUrl) {
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: updateFeedUrl
    })
  }
}

export function registerUpdaterHandlers(): void {
  autoUpdater.on('checking-for-update', () => {
    broadcast('pos:updater:status', {
      status: 'checking',
      message: 'Buscando actualizaciones...'
    })
  })

  autoUpdater.on('update-available', (info) => {
    broadcast('pos:updater:status', {
      status: 'available',
      version: info.version,
      releaseDate: info.releaseDate,
      message: `Nueva versión ${info.version} disponible.`
    })

    const focusedWin = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
    if (focusedWin) {
      dialog
        .showMessageBox(focusedWin, {
          type: 'question',
          buttons: ['Actualizar Ahora', 'Más Tarde'],
          defaultId: 0,
          cancelId: 1,
          title: 'Actualización Disponible',
          message: `¡Hay una nueva versión disponible (${info.version})!`,
          detail: '¿Deseas descargar e instalar la actualización ahora mismo?'
        })
        .then((result) => {
          if (result.response === 0) {
            broadcast('pos:updater:status', {
              status: 'downloading',
              message: 'Iniciando descarga...'
            })
            autoUpdater.downloadUpdate()
          }
        })
        .catch(() => {})
    }
  })

  autoUpdater.on('update-not-available', () => {
    broadcast('pos:updater:status', {
      status: 'not-available',
      message: 'El sistema está en la última versión.'
    })
  })

  autoUpdater.on('download-progress', (progressObj) => {
    broadcast('pos:updater:status', {
      status: 'downloading',
      percent: Math.round(progressObj.percent),
      bytesPerSecond: progressObj.bytesPerSecond,
      transferred: progressObj.transferred,
      total: progressObj.total,
      message: `Descargando actualización: ${Math.round(progressObj.percent)}%`
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    broadcast('pos:updater:status', {
      status: 'downloaded',
      version: info.version,
      message: 'Actualización descargada. Lista para reiniciar.'
    })

    const focusedWin = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
    if (focusedWin) {
      dialog
        .showMessageBox(focusedWin, {
          type: 'info',
          buttons: ['Reiniciar y Aplicar', 'Al Cerrar el Sistema'],
          defaultId: 0,
          cancelId: 1,
          title: 'Actualización Lista',
          message: `La versión ${info.version} se descargó correctamente.`,
          detail: '¿Deseas reiniciar la aplicación ahora para completar la actualización?'
        })
        .then((result) => {
          if (result.response === 0) {
            autoUpdater.quitAndInstall()
          }
        })
        .catch(() => {})
    }
  })

  autoUpdater.on('error', (err) => {
    broadcast('pos:updater:status', {
      status: 'error',
      message: `Error al verificar o descargar actualización desde el Servidor Propio: ${err.message}`
    })
  })

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.updater.check,
      requireSession: true,
      tenantScoped: false
    },
    async () => {
      try {
        applyUpdaterFeed()
        const res = await autoUpdater.checkForUpdates()
        return { ok: true, updateInfo: res?.updateInfo }
      } catch (err: any) {
        return { ok: false, message: err.message }
      }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.updater.download,
      requireSession: true,
      tenantScoped: false
    },
    async () => {
      try {
        await autoUpdater.downloadUpdate()
        return { ok: true }
      } catch (err: any) {
        return { ok: false, message: err.message }
      }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.updater.install,
      requireSession: true,
      tenantScoped: false
    },
    () => {
      autoUpdater.quitAndInstall()
      return { ok: true }
    }
  )
}

function broadcast(channel: string, payload: unknown) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}
