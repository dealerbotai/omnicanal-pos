import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type { WindowStateInfo } from '../../shared/types/contracts/platform.contract'

const IS_MAC = process.platform === 'darwin'

function windowOf(event: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

export function buildWindowState(win: BrowserWindow): WindowStateInfo {
  return {
    isMaximized: win.isMaximized(),
    isFullScreen: win.isFullScreen(),
    isMac: IS_MAC
  }
}

export function registerWindowHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.windowControls.state, (event) => {
    const win = windowOf(event)
    return win ? buildWindowState(win) : null
  })

  ipcMain.handle(IPC_CHANNELS.windowControls.minimize, (event) => {
    windowOf(event)?.minimize()
  })

  ipcMain.handle(IPC_CHANNELS.windowControls.toggleMaximize, (event) => {
    const win = windowOf(event)
    if (!win) return null
    if (win.isFullScreen()) {
      win.setFullScreen(false)
    } else if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
    return buildWindowState(win)
  })

  ipcMain.handle(IPC_CHANNELS.windowControls.close, (event) => {
    windowOf(event)?.close()
  })
}
