import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import type { PosApi } from '../shared/types/pos-api'

function readOwnServerConfig(): PosApi['ownServerConfig'] {
  const empty = { hubUrl: '', updateFeedUrl: '', bucketBaseUrl: '', token: '' }
  try {
    return ipcRenderer.sendSync(IPC_CHANNELS.ownServer.getConfig) || empty
  } catch {
    return empty
  }
}

const posApi: PosApi = {
  ownServerConfig: readOwnServerConfig(),
  auth: {
    login: (params) => ipcRenderer.invoke(IPC_CHANNELS.auth.login, params),
    logout: () => ipcRenderer.invoke(IPC_CHANNELS.auth.logout),
    session: () => ipcRenderer.invoke(IPC_CHANNELS.auth.session),
    usersList: (params) => ipcRenderer.invoke(IPC_CHANNELS.auth.usersList, params),
    usersSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.auth.usersSave, params)
  },
  inventory: {
    listByWarehouse: (params) => ipcRenderer.invoke(IPC_CHANNELS.inventory.listByWarehouse, params),
    getBySku: (params) => ipcRenderer.invoke(IPC_CHANNELS.inventory.getBySku, params),
    adjust: (params) => ipcRenderer.invoke(IPC_CHANNELS.inventory.adjust, params)
  },
  products: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.getById, params),
    updateDetails: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.updateDetails, params),
    syncBucketImages: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.syncBucketImages, params),
    variantsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.variantsList, params),
    variantSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.variantSave, params),
    variantRemove: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.variantRemove, params),
    setBarcode: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.setBarcode, params),
    saveLabel: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.saveLabel, params),
    toggleClearance: (params) => ipcRenderer.invoke(IPC_CHANNELS.products.toggleClearance, params)
  },
  sales: {
    create: (payload) => ipcRenderer.invoke(IPC_CHANNELS.sales.create, payload),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.getById, params),
    listRecent: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.listRecent, params),
    void: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.void, params),
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.list, params),
    summary: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.summary, params),
    payCredit: (params) => ipcRenderer.invoke(IPC_CHANNELS.sales.payCredit, params)
  },
  /** CobroDirecto: cobro CoDi vía API de pey (Hackatón México 2026). */
  codi: {
    createCharge: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.createCharge, params),
    getChargeStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.getChargeStatus, params),
    simulatePayment: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.simulatePayment, params),
    confirmSale: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.confirmSale, params),
    confirmLaundryOrder: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.confirmLaundryOrder, params),
    getConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.getConfig, params),
    saveConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.saveConfig, params),
    testConnection: (params) => ipcRenderer.invoke(IPC_CHANNELS.codi.testConnection, params)
  },
  sync: {
    queueSize: (params) => ipcRenderer.invoke(IPC_CHANNELS.sync.queueSize, params),
    getStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.sync.getStatus, params),
    runNow: (params) => ipcRenderer.invoke(IPC_CHANNELS.sync.runNow, params),
    getBridgeConfig: () => ipcRenderer.invoke(IPC_CHANNELS.sync.getBridgeConfig),
    saveBridgeConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.sync.saveBridgeConfig, params),
    testBridgeConnection: (params) => ipcRenderer.invoke(IPC_CHANNELS.sync.testBridgeConnection, params)
  },
  import: {
    runCsvFb: (params) => ipcRenderer.invoke(IPC_CHANNELS.import.runCsvFb, params)
  },
  system: {
    getTenantContext: () => ipcRenderer.invoke(IPC_CHANNELS.system.getTenantContext),
    health: () => ipcRenderer.invoke(IPC_CHANNELS.system.health),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.system.stats, params),
    getCompanyConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.system.getCompanyConfig, params),
    saveCompanyConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.system.saveCompanyConfig, params),
    pickImageDataUrl: () => ipcRenderer.invoke(IPC_CHANNELS.system.pickImageDataUrl),
    readClipboard: (params) => ipcRenderer.invoke(IPC_CHANNELS.system.readClipboard, params),
    openExcelViewerWindow: (filePath?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.system.openExcelViewerWindow, { filePath }),
    selectExcelFileDialog: () =>
      ipcRenderer.invoke(IPC_CHANNELS.system.selectExcelFileDialog),
    selectQdfFileDialog: () =>
      ipcRenderer.invoke(IPC_CHANNELS.system.selectQdfFileDialog),
    parseExcelFile: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.system.parseExcelFile, params),
    getPredefinedExcelFiles: () =>
      ipcRenderer.invoke(IPC_CHANNELS.system.getPredefinedExcelFiles)
  },
  windowControls: {
    state: () => ipcRenderer.invoke(IPC_CHANNELS.windowControls.state),
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.windowControls.minimize),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.windowControls.toggleMaximize),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.windowControls.close),
    onStateChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, data: Parameters<typeof listener>[0]): void => {
        listener(data)
      }
      ipcRenderer.on(IPC_CHANNELS.windowControls.stateChanged, handler)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.windowControls.stateChanged, handler)
    }
  },
  warehouses: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.warehouses.list, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.warehouses.save, params)
  },
  transfers: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.transfers.list, params),
    create: (params) => ipcRenderer.invoke(IPC_CHANNELS.transfers.create, params),
    receive: (params) => ipcRenderer.invoke(IPC_CHANNELS.transfers.receive, params),
    cancel: (params) => ipcRenderer.invoke(IPC_CHANNELS.transfers.cancel, params)
  },
  channels: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.list, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.save, params),
    remove: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.remove, params),
    testConnection: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.testConnection, params),
    syncNow: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.syncNow, params),
    exportMetaCatalogCsv: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.exportMetaCatalogCsv, params),
    saveMetaCatalogFile: (params) => ipcRenderer.invoke(IPC_CHANNELS.channels.saveMetaCatalogFile, params)
  },
  sessions: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.sessions.list, params),
    getOpen: (params) => ipcRenderer.invoke(IPC_CHANNELS.sessions.getOpen, params),
    open: (params) => ipcRenderer.invoke(IPC_CHANNELS.sessions.open, params),
    close: (params) => ipcRenderer.invoke(IPC_CHANNELS.sessions.close, params),
    detail: (params) => ipcRenderer.invoke(IPC_CHANNELS.sessions.detail, params)
  },
  exportData: {
    saveCsv: (params) => ipcRenderer.invoke(IPC_CHANNELS.exportData.saveCsv, params)
  },
  customers: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.getById, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.save, params),
    remove: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.remove, params),
    getCreditConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.getCreditConfig, params),
    saveCreditConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.customers.saveCreditConfig, params)
  },
  suppliers: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.suppliers.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.suppliers.getById, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.suppliers.save, params),
    remove: (params) => ipcRenderer.invoke(IPC_CHANNELS.suppliers.remove, params)
  },
  purchases: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.purchases.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.purchases.getById, params),
    save: (params) => ipcRenderer.invoke(IPC_CHANNELS.purchases.save, params),
    receive: (params) => ipcRenderer.invoke(IPC_CHANNELS.purchases.receive, params),
    cancel: (params) => ipcRenderer.invoke(IPC_CHANNELS.purchases.cancel, params)
  },
  reports: {
    overview: (params) => ipcRenderer.invoke(IPC_CHANNELS.reports.overview, params)
  },
  assistant: {
    getConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.assistant.getConfig, params),
    saveConfig: (params) => ipcRenderer.invoke(IPC_CHANNELS.assistant.saveConfig, params),
    askText: (params) => ipcRenderer.invoke(IPC_CHANNELS.assistant.askText, params),
    askAudio: (params) => ipcRenderer.invoke(IPC_CHANNELS.assistant.askAudio, params)
  },
  labels: {
    templatesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.templatesList, params),
    templateGet: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.templateGet, params),
    templateSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.templateSave, params),
    templateRemove: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.templateRemove, params),
    importQdf: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.importQdf, params),
    executeQuery: (params) => ipcRenderer.invoke(IPC_CHANNELS.labels.executeQuery, params)
  },
  laundry: {
    machinesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.machinesList, params),
    machinesGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.machinesGetById, params),
    machinesSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.machinesSave, params),
    machinesDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.machinesDelete, params),
    rentalsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.rentalsList, params),
    rentalsGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.rentalsGetById, params),
    rentalsCreate: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.rentalsCreate, params),
    rentalsUpdateStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.rentalsUpdateStatus, params),
    servicesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.servicesList, params),
    servicesSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.servicesSave, params),
    servicesDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.servicesDelete, params),
    ordersList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ordersList, params),
    ordersGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ordersGetById, params),
    ordersCreate: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ordersCreate, params),
    ordersUpdateStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ordersUpdateStatus, params),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.stats, params),
    dashboard: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.dashboard, params),
    reports: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.reports, params),
    customersList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.customersList, params),
    customerHistory: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.customerHistory, params),
    customerSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.customerSave, params),
    suppliesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.suppliesList, params),
    suppliesSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.suppliesSave, params),
    suppliesDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.suppliesDelete, params),
    suppliesSaleCreate: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.suppliesSaleCreate, params),
    suppliesSalesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.suppliesSalesList, params),
    startInStoreCycle: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.startInStoreCycle, params),
    finishInStoreCycle: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.finishInStoreCycle, params),
    ticketLookup: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ticketLookup, params),
    ticketsPayableList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ticketsPayableList, params),
    ticketPay: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ticketPay, params),
    ticketCancel: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ticketCancel, params),
    itemCancel: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.itemCancel, params),
    cancellationsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.cancellationsList, params),
    ticketUpdatePaymentMethod: (params) => ipcRenderer.invoke(IPC_CHANNELS.laundry.ticketUpdatePaymentMethod, params)
  },
  licenses: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.licenses.list),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.licenses.save, input),
    delete: (params) => ipcRenderer.invoke(IPC_CHANNELS.licenses.delete, params),
    testSupabase: () => ipcRenderer.invoke(IPC_CHANNELS.licenses.testSupabase),
    syncSupabase: () => ipcRenderer.invoke(IPC_CHANNELS.licenses.syncSupabase)
  },
  updater: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.updater.check),
    download: () => ipcRenderer.invoke(IPC_CHANNELS.updater.download),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.updater.install)
  },
  biometric: {
    status: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.status, params),
    profilesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.profilesList, params),
    profileEnroll: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.profileEnroll, params),
    profileToggle: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.profileToggle, params),
    devicesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.devicesList, params),
    deviceGeneratePairingQr: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.deviceGeneratePairingQr, params),
    devicePairConfirm: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.devicePairConfirm, params),
    deviceRevoke: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.deviceRevoke, params),
    usbConfigure: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.usbConfigure, params),
    simulateScan: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.simulateScan, params),
    requestOverride: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.requestOverride, params),
    cancelOverride: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.cancelOverride, params),
    attendanceCheck: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.attendanceCheck, params),
    logsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.logsList, params),
    clearLogs: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.clearLogs, params),
    attendanceSummary: (params) => ipcRenderer.invoke(IPC_CHANNELS.biometric.attendanceSummary, params),
    openKioskWindow: () => ipcRenderer.invoke(IPC_CHANNELS.biometric.openKioskWindow)
  },
  production: {
    ordersList: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.ordersList, params),
    orderGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.orderGetById, params),
    orderSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.orderSave, params),
    orderUpdateStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.orderUpdateStatus, params),
    orderDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.orderDelete, params),
    schedulesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.schedulesList, params),
    scheduleGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.scheduleGetById, params),
    scheduleSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.scheduleSave, params),
    scheduleAssignOrders: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.scheduleAssignOrders, params),
    workOrdersList: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.workOrdersList, params),
    cardsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.cardsList, params),
    cardUpdateStage: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.cardUpdateStage, params),
    cardUpdateSpecs: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.cardUpdateSpecs, params),
    cardsMarkPrinted: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.cardsMarkPrinted, params),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.stats, params),
    materialsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.materialsList, params),
    materialSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.materialSave, params),
    materialAdjust: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.materialAdjust, params),
    materialSuppliersList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialSuppliersList, params),
    materialSupplierSave: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialSupplierSave, params),
    materialPurchasesList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialPurchasesList, params),
    materialPurchaseSave: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialPurchaseSave, params),
    materialPurchaseReceive: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialPurchaseReceive, params),
    materialRequirements: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialRequirements, params),
    materialDispatchesList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialDispatchesList, params),
    materialDispatchCreate: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.materialDispatchCreate, params),
    supplierInvoicesList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.supplierInvoicesList, params),
    supplierInvoiceSave: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.supplierInvoiceSave, params),
    supplierInvoiceRegisterPayment: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.supplierInvoiceRegisterPayment, params),
    pieceworkRatesList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.pieceworkRatesList, params),
    pieceworkLogsList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.pieceworkLogsList, params),
    departmentProgressList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.departmentProgressList, params),
    piochasList: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.piochasList, params),
    piochaSave: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.production.piochaSave, params),
    analytics: (params) => ipcRenderer.invoke(IPC_CHANNELS.production.analytics, params)
  },
  hr: {
    departmentsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.departmentsList, params),
    departmentSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.departmentSave, params),
    departmentDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.departmentDelete, params),
    employeesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.employeesList, params),
    employeeGetById: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.employeeGetById, params),
    employeeSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.employeeSave, params),
    employeeDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.employeeDelete, params),
    incidentsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.incidentsList, params),
    incidentSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.incidentSave, params),
    incidentDelete: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.incidentDelete, params),
    payrollsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.payrollsList, params),
    payrollSave: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.payrollSave, params),
    payrollUpdateStatus: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.payrollUpdateStatus, params),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.hr.stats, params)
  },
  tannery: {
    chemicalsList: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.chemicalsList, params),
    chemicalSave: (input) => ipcRenderer.invoke(IPC_CHANNELS.tannery.chemicalSave, input),
    recipesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.recipesList, params),
    recipeGet: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.recipeGet, params),
    recipeSave: (input) => ipcRenderer.invoke(IPC_CHANNELS.tannery.recipeSave, input),
    batchesList: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchesList, params),
    batchGet: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchGet, params),
    batchCreate: (input) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchCreate, input),
    batchRecordConsumptions: (input) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchRecordConsumptions, input),
    batchApproveVariance: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchApproveVariance, params),
    batchRecordOutput: (input) => ipcRenderer.invoke(IPC_CHANNELS.tannery.batchRecordOutput, input),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.tannery.stats, params)
  },
  audit: {
    list: (query) => ipcRenderer.invoke(IPC_CHANNELS.audit.list, query),
    record: (input) => ipcRenderer.invoke(IPC_CHANNELS.audit.record, input),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.audit.stats, params)
  },
  adminDashboard: {
    getOverview: () => ipcRenderer.invoke(IPC_CHANNELS.adminDashboard.getOverview)
  },
  technicalSheets: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.getById, params),
    getByModel: (params) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.getByModel, params),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.save, input),
    delete: (params) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.delete, params),
    explode: (params) => ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.explode, params),
    parseWorkbook: (params) =>
      ipcRenderer.invoke(IPC_CHANNELS.technicalSheets.parseWorkbook, params)
  },
  tickets: {
    list: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.list, params),
    getById: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.getById, params),
    create: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.create, params),
    addComment: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.addComment, params),
    update: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.update, params),
    stats: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.stats, params),
    agents: (params) => ipcRenderer.invoke(IPC_CHANNELS.tickets.agents, params)
  },
  on: ((channel: string, listener: (event: unknown, data: unknown) => void) => {
    const allowedChannels = [
      'pos:sync:progress',
      'pos:biometric:event',
      'pos:biometric:status',
      'pos:updater:status',
      'pos:network:status',
      'pos:excel:load-file'
    ]
    if (!allowedChannels.includes(channel)) throw new Error(`Canal no permitido: ${channel}`)
    const wrapped = (event: IpcRendererEvent, data: unknown) => listener(event, data)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  }) as PosApi['on']
}

contextBridge.exposeInMainWorld('posApi', posApi)
contextBridge.exposeInMainWorld('api', posApi)
