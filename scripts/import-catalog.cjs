/* Importa un catálogo CSV en la base de datos REAL de la aplicación.
   Se ejecuta bajo Electron (igual que smoke-main.cjs) porque better-sqlite3
   está compilado para la ABI de Electron, no para Node.

   Uso:
     npm run import:catalog                       # catalogo (2).csv -> almacén main
     npm run import:catalog -- "catalogo.csv"     # otro archivo
     npm run import:catalog -- "catalogo (2).csv" cedis-01
*/
const path = require('path')
const Module = require('module')

const handlers = {}

class BrowserWindow {
  static getAllWindows() {
    return BrowserWindow._instances
  }
  constructor() {
    BrowserWindow._instances.push(this)
    this.webContents = { send: () => {}, setWindowOpenHandler: () => {} }
  }
  loadFile() {
    return Promise.resolve()
  }
  loadURL() {
    return Promise.resolve()
  }
  show() {}
  on() {}
}
BrowserWindow._instances = []

const ipcMainStub = {
  handle: (channel, fn) => {
    handlers[channel] = fn
  },
  removeHandler: () => {}
}

let electron = null
try {
  electron = require('electron')
} catch {
  electron = null
}

const originalLoad = Module._load
Module._load = function (request) {
  if (request === 'electron' && electron) {
    return new Proxy(electron, {
      get(target, prop) {
        if (prop === 'ipcMain') return ipcMainStub
        if (prop === 'BrowserWindow') return BrowserWindow
        const v = target[prop]
        return typeof v === 'function' ? v.bind(target) : v
      }
    })
  }
  return originalLoad.apply(this, arguments)
}

const invoke = async (channel, params) => {
  const fn = handlers[channel]
  if (!fn) throw new Error(`Handler no registrado: ${channel}`)
  return fn({}, params)
}

function finish(code) {
  if (electron && electron.app) {
    electron.app.exit(code)
    setTimeout(() => process.exit(code), 200)
  } else {
    process.exit(code)
  }
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a && !a.startsWith('-'))
  const csvPath = args[0] || 'catalogo (2).csv'
  const warehouseId = args[1] || 'main'
  const tenantId = 'eskinboots'

  // POS_DATA_ROOT permite ensayar la importación en una base temporal sin
  // tocar la base de datos real de la aplicación.
  if (process.env.POS_DATA_ROOT && electron && electron.app) {
    const realGetPath = electron.app.getPath.bind(electron.app)
    electron.app.getPath = (name) =>
      name === 'appData' ? process.env.POS_DATA_ROOT : realGetPath(name)
    console.log('Modo ensayo: datos en', process.env.POS_DATA_ROOT)
  }

  require(path.join(__dirname, '..', 'out', 'main', 'main.js'))
  await new Promise((r) => setTimeout(r, 500))

  await invoke('pos:auth:login', { username: 'admin', password: 'admin123' })

  const before = await invoke('pos:system:stats', { tenantId })
  console.log('Antes   :', JSON.stringify(before))

  const res = await invoke('pos:import:runCsvFb', { tenantId, warehouseId, csvPath })
  console.log('Import  :', JSON.stringify(res, null, 2))

  const after = await invoke('pos:system:stats', { tenantId })
  console.log('Después :', JSON.stringify(after))

  if (!res || !(res.products >= 0)) {
    console.error('La importación no devolvió un resultado válido')
    return finish(1)
  }
  finish(0)
}

main().catch((e) => {
  console.error('ERROR', e)
  finish(1)
})
