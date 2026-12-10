/* Smoke test del proceso main: corre bajo Electron, intercepta ipcMain/BrowserWindow
   y ejercita almacenes, transferencias, canales, ventas y cajas. */
const fs = require('fs')
const os = require('os')
const path = require('path')
const Module = require('module')

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-smoke-'))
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
  isDestroyed() {
    return false
  }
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
  const e = require('electron')
  electron = typeof e === 'object' && e !== null ? e : null
} catch {
  electron = null
}

const appStub = {
  getPath: () => tmpUserData,
  setPath: () => {},
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  on: () => {},
  quit: () => {},
  exit: (code) => process.exit(code),
  setAppUserModelId: () => {},
  isPackaged: false,
  getVersion: () => '0.1.2'
}

if (electron && electron.app) {
  electron.app.getPath = () => tmpUserData
  electron.app.setPath = () => {}
  electron.app.requestSingleInstanceLock = () => true
}

const electronStub = {
  app: electron && electron.app ? electron.app : appStub,
  ipcMain: ipcMainStub,
  BrowserWindow,
  shell: { openExternal: () => Promise.resolve() },
  dialog: { showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }) }
}

const originalLoad = Module._load
Module._load = function (request) {
  if (request === 'electron') {
    if (electron) {
      return new Proxy(electron, {
        get(target, prop) {
          if (prop === 'ipcMain') return ipcMainStub
          if (prop === 'BrowserWindow') return BrowserWindow
          const v = target[prop]
          return typeof v === 'function' ? v.bind(target) : v
        }
      })
    }
    return electronStub
  }
  return originalLoad.apply(this, arguments)
}

const invoke = async (channel, params) => {
  const fn = handlers[channel]
  if (!fn) throw new Error(`Handler no registrado: ${channel}`)
  return fn({}, params)
}

const results = []
function check(name, condition, extra) {
  results.push({ name, ok: !!condition, extra })
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${JSON.stringify(extra)}` : ''}`)
}

async function main() {
  require(path.join(__dirname, '..', 'out', 'main', 'main.js'))
  await new Promise((r) => setTimeout(r, 500))

  const T = 'eskinboots'

  const health = await invoke('pos:system:health')
  check('health', health.ok === true, health)

  // Autenticación y ACL
  let badLogin = ''
  try {
    await invoke('pos:auth:login', { username: 'admin', password: 'incorrecta' })
  } catch (e) {
    badLogin = String(e.message || e)
  }
  check('login con contraseña incorrecta rechazado', badLogin.includes('incorrectos'), badLogin)

  const anon = await invoke('pos:auth:session')
  check('sin sesión antes de login', anon === null || anon === undefined, anon)

  const admin = await invoke('pos:auth:login', { username: 'admin', password: 'admin123' })
  check(
    'login admin',
    admin && admin.role === 'admin' && admin.permissions.includes('users.manage'),
    { role: admin.role, perms: admin.permissions.length }
  )

  const testCashierUser = 'caja.test.' + Math.floor(Math.random() * 10000)
  const cajero = await invoke('pos:auth:users:save', {
    tenantId: T,
    username: testCashierUser,
    displayName: 'Caja Test',
    role: 'cashier',
    password: 'caja123'
  })
  check('usuario cajero creado', cajero && cajero.role === 'cashier', cajero)

  await invoke('pos:auth:logout')
  const cashierSession = await invoke('pos:auth:login', { username: testCashierUser, password: 'caja123' })
  check('login cajero', cashierSession && cashierSession.role === 'cashier', { role: cashierSession.role })

  let aclError = ''
  try {
    await invoke('pos:warehouses:save', { tenantId: T, code: 'x', name: 'No permitido', roleType: 'pos' })
  } catch (e) {
    aclError = String(e.message || e)
  }
  check('ACL: cajero no puede guardar almacenes', aclError.includes('Permiso denegado'), aclError)

  let aclPurchase = ''
  try {
    await invoke('pos:purchases:save', { tenantId: T, warehouseId: 'main', items: [] })
  } catch (e) {
    aclPurchase = String(e.message || e)
  }
  check('ACL: cajero no puede gestionar compras', aclPurchase.includes('Permiso denegado'), aclPurchase)

  await invoke('pos:auth:logout')
  await invoke('pos:auth:login', { username: 'admin', password: 'admin123' })

  const stats0 = await invoke('pos:system:stats', { tenantId: T })
  check('stats iniciales', typeof stats0.products === 'number', stats0)

  // Almacenes
  let warehouses = await invoke('pos:warehouses:list', { tenantId: T })
  check('seed almacén main', warehouses.some((w) => w.id === 'main'), warehouses.map((w) => w.code))

  const cedisCode = `smoke-cedis-${Date.now().toString().slice(-7)}`
  const pos2Code = `smoke-pos-${Date.now().toString().slice(-7)}`
  const cedis = await invoke('pos:warehouses:save', {
    tenantId: T,
    code: cedisCode,
    name: 'Bodega central',
    roleType: 'warehouse'
  })
  check('crear CEDIS', cedis && cedis.code === cedisCode, cedis)
  const pos2 = await invoke('pos:warehouses:save', {
    tenantId: T,
    code: pos2Code,
    name: 'Tienda Centro',
    roleType: 'pos'
  })
  check('crear POS', pos2 && pos2.roleType === 'pos', pos2)

  let dupError = ''
  try {
    await invoke('pos:warehouses:save', { tenantId: T, code: cedisCode, name: 'Otro', roleType: 'pos' })
  } catch (e) {
    dupError = String(e.message || e)
  }
  check('código duplicado rechazado', dupError.includes('Ya existe'), dupError)

  // Importación del catálogo
  const imp = await invoke('pos:import:runCsvFb', { tenantId: T, warehouseId: 'main', csvPath: 'catalogo.csv' })
  check('import CSV', (imp.inserted || 0) + (imp.updated || 0) > 0, { inserted: imp.inserted, updated: imp.updated, total: imp.total })

  const products = await invoke('pos:products:list', { tenantId: T, warehouseId: 'main', limit: 5 })
  check('productos listados', products.length > 0, { count: products.length })
  const invMain = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: 'main', limit: 5 })
  check('inventario main', invMain.length > 0, { count: invMain.length })

  // Etiqueta de calzado: datos de plantilla + código de barras alfanumérico (Code 128)
  const labelProd = products[0]
  await invoke('pos:products:saveLabel', {
    tenantId: T,
    productId: labelProd.id,
    labelLine: 'Piel Canela',
    labelSubline: 'Descanso',
    styleCode: '3954',
    sizeRange: '22 - 25½',
    materialUpper: 'C/ Piel Borrego',
    materialLining: 'S/ PU Tutti Negro',
    modelCode: '1C2779-019',
    internalCode: '12815',
    barcode: '1C2779R8S4'
  })
  const invLabel = await invoke('pos:inventory:listByWarehouse', {
    tenantId: T,
    warehouseId: 'main',
    q: labelProd.sku,
    limit: 5
  })
  check(
    'etiqueta: campos e barcode alfanumérico guardados',
    invLabel.some(
      (r) =>
        r.labelLine === 'Piel Canela' &&
        r.labelSubline === 'Descanso' &&
        r.styleCode === '3954' &&
        r.sizeRange === '22 - 25½' &&
        r.materialUpper === 'C/ Piel Borrego' &&
        r.materialLining === 'S/ PU Tutti Negro' &&
        r.modelCode === '1C2779-019' &&
        r.internalCode === '12815' &&
        r.barcode === '1C2779R8S4'
    ),
    invLabel[0]
      ? {
          labelLine: invLabel[0].labelLine,
          styleCode: invLabel[0].styleCode,
          barcode: invLabel[0].barcode
        }
      : {}
  )

  // Transferencias (si el producto maneja variantes, se transfiere una variante con stock)
  const p = products[0]
  const pVariantId = p.hasVariants
    ? (invLabel.find((r) => r.variantId && (r.quantityAvailable || 0) >= 2) || {}).variantId
    : invLabel[0]?.variantId || undefined
  const pickRow = (rows) => rows.find((r) => (r.variantId || '') === (pVariantId || '')) || rows[0]
  const t1 = await invoke('pos:transfers:create', {
    tenantId: T,
    fromWarehouseId: 'main',
    toWarehouseId: cedis.id,
    items: [{ productId: p.id, variantId: pVariantId, qty: 2 }],
    notes: 'reposicion'
  })
  check('transferencia creada (transit)', t1 && t1.status === 'transit', {
    number: t1.transferNumber,
    items: t1.items.length
  })

  const invCedis = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: cedis.id, q: p.sku })
  const beforeReceive = invCedis.length > 0 ? pickRow(invCedis).quantityAvailable : 0
  const t1r = await invoke('pos:transfers:receive', { tenantId: T, id: t1.id })
  check('transferencia recibida', t1r.status === 'received', { status: t1r.status })
  const invCedis2 = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: cedis.id, q: p.sku })
  const afterReceive = invCedis2.length > 0 ? pickRow(invCedis2).quantityAvailable : 0
  check('stock llega al destino', afterReceive === beforeReceive + 2, { beforeReceive, afterReceive })

  const t2 = await invoke('pos:transfers:create', {
    tenantId: T,
    fromWarehouseId: 'main',
    toWarehouseId: pos2.id,
    items: [{ productId: p.id, variantId: pVariantId, qty: 1 }]
  })
  const invMainAfterCreate = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: 'main', q: p.sku })
  const t2c = await invoke('pos:transfers:cancel', { tenantId: T, id: t2.id })
  const invMainAfterCancel = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: 'main', q: p.sku })
  check('cancelar devuelve stock', t2c.status === 'cancelled' && pickRow(invMainAfterCancel).quantityAvailable === pickRow(invMainAfterCreate).quantityAvailable + 1, {
    create: pickRow(invMainAfterCreate)?.quantityAvailable,
    cancel: pickRow(invMainAfterCancel)?.quantityAvailable
  })

  // Clientes y proveedores
  const cust = await invoke('pos:customers:save', {
    tenantId: T,
    name: 'María López',
    type: 'individual',
    phone: '5551234567',
    city: 'CDMX'
  })
  check('cliente creado', cust && /^(\d+|CLI)/.test(cust.code || '') && cust.isActive === 1, cust)

  const custList = await invoke('pos:customers:list', { tenantId: T, q: 'Mar' })
  check('cliente listado por búsqueda', custList.some((c) => c.id === cust.id), { count: custList.length })

  const sup = await invoke('pos:suppliers:save', {
    tenantId: T,
    name: 'Nova Kids SA',
    contactName: 'Pedro',
    city: 'León'
  })
  check('proveedor creado', sup && /^PRV/.test(sup.code || ''), sup)

  // Pedido de compra → recibir ingresa inventario
  const invBeforePo = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: 'main', q: p.sku })
  const beforePo = invBeforePo.length > 0 ? pickRow(invBeforePo).quantityAvailable : 0

  const po = await invoke('pos:purchases:save', {
    tenantId: T,
    supplierId: sup.id,
    warehouseId: 'main',
    status: 'ordered',
    items: [{ productId: p.id, variantId: pVariantId, quantity: 3, unitCost: 120, discountAmount: 0, taxRate: 0 }]
  })
  check('pedido creado', po && /^OC/.test(po.orderNumber) && po.status === 'ordered' && po.totalAmount === 360, {
    number: po.orderNumber,
    total: po.totalAmount,
    items: po.items.length
  })

  const poList = await invoke('pos:purchases:list', { tenantId: T, q: po.orderNumber })
  check('pedido listado', poList.length === 1 && poList[0].supplierName === 'Nova Kids SA', { count: poList.length })

  const poRecv = await invoke('pos:purchases:receive', { tenantId: T, id: po.id })
  const invAfterPo = await invoke('pos:inventory:listByWarehouse', { tenantId: T, warehouseId: 'main', q: p.sku })
  const afterPo = invAfterPo.length > 0 ? pickRow(invAfterPo).quantityAvailable : 0
  check('pedido recibido ingresa stock', poRecv.status === 'received' && afterPo === beforePo + 3, {
    before: beforePo,
    after: afterPo
  })

  const po2 = await invoke('pos:purchases:save', {
    tenantId: T,
    warehouseId: 'main',
    items: [{ productId: p.id, variantId: pVariantId, quantity: 1, unitCost: 100, taxRate: 0 }]
  })
  const po2c = await invoke('pos:purchases:cancel', { tenantId: T, id: po2.id })
  check('pedido cancelado', po2c.status === 'cancelled', { status: po2c.status })

  // Canales
  const ch = await invoke('pos:channels:save', {
    tenantId: T,
    platform: 'shopify',
    name: `Tienda smoke ${Date.now().toString().slice(-7)}`,
    storeUrl: 'https://demo.myshopify.com',
    accessToken: 'shpat_secreto',
    warehouseId: 'main'
  })
  check('canal creado', ch && ch.platform === 'shopify' && ch.hasToken === 1, ch)
  const chList = await invoke('pos:channels:list', { tenantId: T })
  check('canal sin token expuesto', chList.every((c) => c.accessToken === undefined), Object.keys(chList[0]))

  // Venta
  const sale = await invoke('pos:sales:create', {
    tenantId: T,
    warehouseId: 'main',
    paymentMethod: 'cash',
    cashReceived: 1000,
    items: [{ productId: p.id, variantId: pVariantId, qty: 1 }]
  })
  check('venta creada', sale.status === 'paid' && sale.saleNumber.startsWith('V'), sale)

  const salesList = await invoke('pos:sales:list', { tenantId: T, warehouseId: 'main', limit: 10 })
  check('historial de ventas', salesList.length === 1 && salesList[0].warehouseCode === 'main', salesList[0])
  const summary = await invoke('pos:sales:summary', { tenantId: T, warehouseId: 'main' })
  check('resumen de ventas', summary.paid === 1 && summary.total === sale.totalAmount, summary)

  // Cajas
  const session = await invoke('pos:sessions:open', { tenantId: T, warehouseId: 'main', cashierName: 'Ana', openingFloat: 500 })
  check('caja abierta', session && session.status === 'open', { cashier: session.cashierName })
  let openErr = ''
  try {
    await invoke('pos:sessions:open', { tenantId: T, warehouseId: 'main', cashierName: 'Luis', openingFloat: 0 })
  } catch (e) {
    openErr = String(e.message || e)
  }
  check('doble apertura rechazada', openErr.includes('Ya hay una caja'), openErr)

  const sale2 = await invoke('pos:sales:create', {
    tenantId: T,
    warehouseId: 'main',
    paymentMethod: 'cash',
    cashReceived: 100,
    items: [{ productId: p.id, variantId: pVariantId, qty: 1 }]
  })
  const detail = await invoke('pos:sessions:detail', { tenantId: T, id: session.id })
  check('ventas del turno solo las de la sesión', detail.sales.length === 1 && detail.sales[0].saleNumber === sale2.saleNumber, {
    sales: detail.sales.length
  })

  const closed = await invoke('pos:sessions:close', {
    tenantId: T,
    id: session.id,
    countedCash: detail.openingFloat + sale2.totalAmount
  })
  check('arqueo cuadra', closed.difference === 0, {
    expectedCash: closed.expectedCash,
    countedCash: closed.countedCash,
    difference: closed.difference
  })
  const closedDiff = await invoke('pos:sessions:close', { tenantId: T, id: session.id, countedCash: 0 }).catch((e) => e)
  check('doble cierre rechazado', String(closedDiff.message || closedDiff).includes('ya está cerrada'))

  const pending = await invoke('pos:sync:queueSize', { tenantId: T })
  const run = await invoke('pos:sync:runNow', { tenantId: T })
  check('cola de sincronización', pending > 0 && run.processed >= 1, { pending, processed: run.processed })

  // Reportes
  const rep = await invoke('pos:reports:overview', { tenantId: T, topLimit: 5 })
  check(
    'reporte general',
    rep && rep.sales.paid >= 1 && rep.inventory.units > 0 && rep.purchases.orders >= 2 && Array.isArray(rep.topProducts),
    { sales: rep.sales.total, purchases: rep.purchases.orders, skus: rep.inventory.skus }
  )

  // Área de Producción + Órdenes de Producción + Tarjetas Consolidadas + Almacén de Insumos
  const prodStats = await invoke('pos:production:stats', { tenantId: T })
  check(
    'producción: estadísticas iniciales y alertas de insumos',
    prodStats &&
      prodStats.pendingOrdersCount >= 1 &&
      prodStats.workOrdersCount >= 1 &&
      prodStats.totalCardsActive >= 2 &&
      prodStats.shortageMaterialsCount >= 1,
    prodStats
  )

  const prodCards = await invoke('pos:production:cards:list', { tenantId: T })
  const consolidatedCard = prodCards.find((c) => c.estilo === '201' && c.customersBreakdown.length >= 2)
  check(
    'producción: 1 tarjeta consolidada para mismo modelo de distintos pedidos/clientes',
    Boolean(consolidatedCard && consolidatedCard.totalPairs === 108 && consolidatedCard.customersBreakdown.length === 2),
    consolidatedCard
      ? {
          folio: consolidatedCard.folio,
          workOrderFolio: consolidatedCard.workOrderFolio,
          totalPairs: consolidatedCard.totalPairs,
          customersCount: consolidatedCard.customersBreakdown.length
        }
      : {}
  )

  const matReqs = await invoke('pos:production:materials:requirements', { tenantId: T })
  check(
    'almacén de insumos: explosión MRP detecta faltantes por comprar',
    matReqs && matReqs.shortagesCount >= 1 && matReqs.items.some((i) => i.status === 'shortage' && i.suggestedOrderQty > 0),
    { shortagesCount: matReqs.shortagesCount, totalEstimatedPurchaseCost: matReqs.totalEstimatedPurchaseCost }
  )

  // =========================================================================
  // PRUEBA MULTITENANT: EMPRESA NUEVA INICIA 100% RESETEADA + SYNC POR LICENCIA
  // =========================================================================
  await invoke('pos:auth:logout')
  const superSess = await invoke('pos:auth:login', { username: 'superadmin', password: 'omnipass321' })
  check('login superadmin', superSess && superSess.isSuperAdmin === true, { role: superSess?.role })

  const testLicenseKey = `OMNI-SMOKETEST-${Date.now()}`
  const newCompany = await invoke('pos:licenses:save', {
    slug: 'empresa-nueva-test',
    name: 'Empresa Nueva Test S.A.',
    isActive: true,
    plan: 'business',
    licenseKey: testLicenseKey,
    licenseStatus: 'active',
    allowedModules: ['pos', 'sales', 'cash', 'inventory', 'customers', 'suppliers', 'purchases', 'laundry', 'production', 'label-designer'],
    maxUsers: 5,
    maxWarehouses: 3,
    adminUsername: 'admin',
    adminDisplayName: 'Admin Empresa Nueva',
    adminPassword: 'nuevaPassword123'
  })
  check('empresa nueva creada', newCompany && newCompany.id === 'empresa-nueva-test', {
    id: newCompany?.id,
    licenseKey: newCompany?.licenseKey
  })

  // Iniciar sesión en la empresa nueva (probando que autentica al admin de la empresa nueva)
  await invoke('pos:auth:logout')
  const newTenantSess = await invoke('pos:auth:login', {
    username: 'admin',
    password: 'nuevaPassword123'
  })
  check(
    'login admin de empresa nueva aisla sesión al nuevo tenant',
    newTenantSess && newTenantSess.tenantId === 'empresa-nueva-test',
    newTenantSess
  )

  // Incluso si el cliente envía tenantId: 'eskinboots' y warehouseId: 'main', el backend fuerza 'empresa-nueva-test' y su almacén limpio
  const newStats = await invoke('pos:system:stats', { tenantId: 'eskinboots' })
  const newProds = await invoke('pos:products:list', { tenantId: 'eskinboots', warehouseId: 'main' })
  const newInv = await invoke('pos:inventory:listByWarehouse', { tenantId: 'eskinboots', warehouseId: 'main' })
  const newCusts = await invoke('pos:customers:list', { tenantId: 'eskinboots' })
  const newSups = await invoke('pos:suppliers:list', { tenantId: 'eskinboots' })
  const newSales = await invoke('pos:sales:list', { tenantId: 'eskinboots', warehouseId: 'main' })
  const newLaundryMachines = await invoke('pos:laundry:machines:list', { tenantId: 'eskinboots' })
  const newLaundrySupplies = await invoke('pos:laundry:supplies:list', { tenantId: 'eskinboots' })
  const newLaundryServices = await invoke('pos:laundry:services:list', { tenantId: 'eskinboots' })
  const newProdOrders = await invoke('pos:production:orders:list', { tenantId: 'eskinboots' })
  const newProdMats = await invoke('pos:production:materials:list', { tenantId: 'eskinboots' })
  const newLabels = await invoke('pos:labels:templates:list', { tenantId: 'eskinboots' })

  check(
    'empresa nueva inicia 100% limpia sin productos, inventario, clientes, ventas, lavandería ni producción',
    newStats.products === 0 &&
      newStats.units === 0 &&
      newProds.length === 0 &&
      newInv.length === 0 &&
      newCusts.length === 0 &&
      newSups.length === 0 &&
      newSales.length === 0 &&
      newLaundryMachines.length === 0 &&
      newLaundrySupplies.length === 0 &&
      newLaundryServices.length === 0 &&
      newProdOrders.length === 0 &&
      newProdMats.length === 0 &&
      newLabels.length === 0,
    {
      products: newProds.length,
      inventory: newInv.length,
      customers: newCusts.length,
      laundryMachines: newLaundryMachines.length,
      productionOrders: newProdOrders.length,
      labels: newLabels.length
    }
  )

  // Crear un cliente en Terminal 1 (empresa-nueva-test) y sincronizar con la nube bajo testLicenseKey
  const sharedCust = await invoke('pos:customers:save', {
    tenantId: 'empresa-nueva-test',
    name: 'Cliente Compartido Multi-Terminal',
    type: 'individual',
    phone: '4779998877',
    city: 'León'
  })
  const syncT1 = await invoke('pos:sync:runNow', { tenantId: 'empresa-nueva-test' })
  check(
    'terminal 1 sube datos de la licencia a Supabase Cloud',
    syncT1 && syncT1.cloud && syncT1.cloud.ok === true,
    syncT1?.cloud
  )

  // Simular Terminal 2 con la MISMA licencia: crear otra instancia o resetear local y sincronizar desde la nube
  await invoke('pos:auth:logout')
  await invoke('pos:auth:login', { username: 'superadmin', password: 'omnipass321' })
  await invoke('pos:licenses:delete', { tenantId: 'empresa-nueva-test' })

  // Vincular licencia desde la nube al iniciar sesión en Terminal 2 usando licenseKey
  await invoke('pos:auth:logout')
  const t2Sess = await invoke('pos:auth:login', {
    username: 'admin',
    password: 'nuevaPassword123',
    licenseKey: testLicenseKey
  })
  check(
    'terminal 2 activa y descarga la empresa desde la nube con la misma licencia',
    t2Sess && t2Sess.tenantId === 'empresa-nueva-test',
    t2Sess
  )

  const pulledCusts = await invoke('pos:customers:list', { tenantId: 'empresa-nueva-test' })
  check(
    'terminal 2 recibe exactamente los datos creados en terminal 1 bajo la misma licencia',
    pulledCusts.length === 1 && pulledCusts[0].name === 'Cliente Compartido Multi-Terminal',
    pulledCusts
  )

  // Limpiar artefacto de prueba en Supabase
  const SUPA_URL = 'https://hclzsiinpxvyurhqkzei.supabase.co'
  const SUPA_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjbHpzaWlucHh2eXVyaHFremVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5NTk3MjIsImV4cCI6MjA5NzUzNTcyMn0.K25nxgXshsRjbQUyPdoeeLRfsnLKi6JIlAJNTWPYVuk'
  const listRes = await fetch(`${SUPA_URL}/rest/v1/marquesina_mensajes?orden=in.(-9998,-9999)&select=id,mensaje`, {
    headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` }
  }).catch(() => null)
  if (listRes && listRes.ok) {
    const docs = await listRes.json()
    for (const d of docs) {
      if (String(d.mensaje || '').includes(testLicenseKey.toUpperCase())) {
        await fetch(`${SUPA_URL}/rest/v1/marquesina_mensajes?id=eq.${d.id}`, {
          method: 'DELETE',
          headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` }
        }).catch(() => {})
      }
    }
  }


  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks OK`)
  finish(failed.length === 0 ? 0 : 1)
}

function finish(code) {
  if (electron && electron.app) {
    electron.app.exit(code)
    setTimeout(() => process.exit(code), 200)
  } else {
    process.exit(code)
  }
}

main().catch((e) => {
  console.error('ERROR', e)
  finish(1)
})
