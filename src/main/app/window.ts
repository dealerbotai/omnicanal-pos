import { BrowserWindow, shell } from 'electron'
import { is } from '@electron-toolkit/utils'
import path from 'path'

let checadorKioskWin: BrowserWindow | null = null
let excelViewerWin: BrowserWindow | null = null

export function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  win.maximize()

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
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  checadorKioskWin = win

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
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false
    }
  })

  excelViewerWin = win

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
