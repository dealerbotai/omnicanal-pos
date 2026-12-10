import { app, BrowserWindow, shell } from 'electron'
import fs from 'fs'
import { is } from '@electron-toolkit/utils'
import path from 'path'
import { IPC_CHANNELS } from '../../shared/ipc-channels'

function resolveWindowIcon(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'icon.png'),
    path.join(process.resourcesPath, 'resources', 'icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.ico')
  ]
  return candidates.find((p) => {
    try {
      return fs.existsSync(p)
    } catch {
      return false
    }
  })
}




let checadorKioskWin: BrowserWindow | null = null
let excelViewerWin: BrowserWindow | null = null

const IS_MAC = process.platform === 'darwin'

/**
 * Ventanas sin barra de título nativa (Windows/Linux) o con semáforo nativo
 * translúcido (macOS). Los tres puntos se dibujan en el renderer en Windows/Linux.
 */
const FRAME_OPTIONS = IS_MAC
  ? ({ titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 15 } })
  : ({ frame: false as const })

function broadcastWindowState(win: BrowserWindow): void {
  const send = (): void => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    win.webContents.send(IPC_CHANNELS.windowControls.stateChanged, {
      isMaximized: win.isMaximized(),
      isFullScreen: win.isFullScreen(),
      isMac: IS_MAC
    })
  }
  win.on('maximize', send)
  win.on('unmaximize', send)
  win.on('enter-full-screen', send)
  win.on('leave-full-screen', send)
}

export function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    show: true,
    autoHideMenuBar: true,
    icon: resolveWindowIcon(),
    ...FRAME_OPTIONS,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  win.maximize()
  broadcastWindowState(win)

  win.on('ready-to-show', () => {
    win.maximize()
    win.show()
    // En Windows, si el proceso padre se inició con STARTUPINFO SW_HIDE, la primera llamada a ShowWindow es ignorada por el SO.
    win.show()
    win.focus()
  })

  win.on('closed', () => {
    if (checadorKioskWin && !checadorKioskWin.isDestroyed()) {
      checadorKioskWin.close()
    }
  })

  win.webContents.setWindowOpenHandler((details) => {
    // Solo abrir externamente enlaces web válidos (nunca about:blank, data: o esquemas desconocidos que abren la Microsoft Store)
    if (
      details.url &&
      (details.url.startsWith('http://') ||
        details.url.startsWith('https://') ||
        details.url.startsWith('mailto:'))
    ) {
      shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
  return win
}

export function openChecadorKioskWindow(): BrowserWindow {
  if (checadorKioskWin && !checadorKioskWin.isDestroyed()) {
    if (checadorKioskWin.isMinimized()) checadorKioskWin.restore()
    checadorKioskWin.setFullScreen(true)
    checadorKioskWin.show()
    checadorKioskWin.focus()
    return checadorKioskWin
  }

  const win = new BrowserWindow({
    width: 1366,
    height: 900,
    fullscreen: true,
    show: true,
    autoHideMenuBar: true,
    title: 'Checador LFT — Ventana Operativa en Tiempo Real',
    backgroundColor: '#020617',
    icon: resolveWindowIcon(),
    ...FRAME_OPTIONS,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  checadorKioskWin = win
  broadcastWindowState(win)

  win.on('ready-to-show', () => {
    win.setFullScreen(true)
    win.show()
    win.show()
    win.focus()
  })

  win.on('closed', () => {
    checadorKioskWin = null
  })

  win.webContents.setWindowOpenHandler((details) => {
    // Solo abrir externamente enlaces web válidos (nunca about:blank, data: o esquemas desconocidos que abren la Microsoft Store)
    if (
      details.url &&
      (details.url.startsWith('http://') ||
        details.url.startsWith('https://') ||
        details.url.startsWith('mailto:'))
    ) {
      shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const baseUrl = process.env['ELECTRON_RENDERER_URL'].replace(/\/$/, '')
    win.loadURL(`${baseUrl}/checador-ventana`)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: '/checador-ventana'
    })
  }

  return win
}

export function openExcelViewerWindow(initialFilePath?: string): BrowserWindow {
  if (excelViewerWin && !excelViewerWin.isDestroyed()) {
    if (excelViewerWin.isMinimized()) excelViewerWin.restore()
    excelViewerWin.show()
    excelViewerWin.focus()
    if (initialFilePath) {
      setTimeout(() => {
        excelViewerWin?.webContents.send('pos:excel:load-file', initialFilePath)
      }, 500)
    }
    return excelViewerWin
  }

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    show: true,
    autoHideMenuBar: true,
    title: 'Visor de Hojas de Cálculo Excel — Omnicanal POS',
    backgroundColor: '#0f172a',
    icon: resolveWindowIcon(),
    ...FRAME_OPTIONS,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  excelViewerWin = win
  broadcastWindowState(win)

  win.on('ready-to-show', () => {
    win.show()
    win.focus()
    if (initialFilePath) {
      setTimeout(() => {
        win.webContents.send('pos:excel:load-file', initialFilePath)
      }, 600)
    }
  })

  win.on('closed', () => {
    excelViewerWin = null
  })

  win.webContents.setWindowOpenHandler((details) => {
    if (
      details.url &&
      (details.url.startsWith('http://') ||
        details.url.startsWith('https://') ||
        details.url.startsWith('mailto:'))
    ) {
      shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const baseUrl = process.env['ELECTRON_RENDERER_URL'].replace(/\/$/, '')
    win.loadURL(`${baseUrl}/excel-viewer`)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: '/excel-viewer'
    })
  }

  return win
}
