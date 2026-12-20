export const IPC_CHANNELS = {
  auth: {
    login: 'pos:auth:login',
    logout: 'pos:auth:logout',
    session: 'pos:auth:session',
    usersList: 'pos:auth:users:list',
    usersSave: 'pos:auth:users:save'
  },
  inventory: {
    listByWarehouse: 'pos:inventory:listByWarehouse',
    getBySku: 'pos:inventory:getBySku',
    adjust: 'pos:inventory:adjust'
  },
  products: {
    list: 'pos:products:list',
    getById: 'pos:products:getById',
    updateDetails: 'pos:products:updateDetails',
    syncBucketImages: 'pos:products:syncBucketImages',
    variantsList: 'pos:products:variants:list',
    variantSave: 'pos:products:variants:save',
    variantRemove: 'pos:products:variants:remove',
    setBarcode: 'pos:products:setBarcode',
    saveLabel: 'pos:products:saveLabel',
    toggleClearance: 'pos:products:toggleClearance'
  },
  sales: {
    create: 'pos:sales:create',
    getById: 'pos:sales:getById',
    listRecent: 'pos:sales:listRecent',
    void: 'pos:sales:void',
    list: 'pos:sales:list',
    summary: 'pos:sales:summary',
    payCredit: 'pos:sales:payCredit'
  },
  /** CobroDirecto: cobro CoDi vía API de pey (Hackatón México 2026). */
  codi: {
    createCharge: 'pos:codi:createCharge',
    getChargeStatus: 'pos:codi:getChargeStatus',
    simulatePayment: 'pos:codi:simulatePayment',
    confirmSale: 'pos:codi:confirmSale',
    confirmLaundryOrder: 'pos:codi:confirmLaundryOrder',
    getConfig: 'pos:codi:getConfig',
    saveConfig: 'pos:codi:saveConfig',
    testConnection: 'pos:codi:testConnection'
  },
  sync: {
    queueSize: 'pos:sync:queueSize',
    runNow: 'pos:sync:runNow',
    getStatus: 'pos:sync:getStatus',
    getBridgeConfig: 'pos:sync:getBridgeConfig',
    saveBridgeConfig: 'pos:sync:saveBridgeConfig',
    testBridgeConnection: 'pos:sync:testBridgeConnection'
  },
  import: {
    runCsvFb: 'pos:import:runCsvFb'
  },
  system: {
    getTenantContext: 'pos:system:getTenantContext',
    health: 'pos:system:health',
    stats: 'pos:system:stats',
    getCompanyConfig: 'pos:system:getCompanyConfig',
    saveCompanyConfig: 'pos:system:saveCompanyConfig',
    pickImageDataUrl: 'pos:system:pickImageDataUrl',
    readClipboard: 'pos:system:readClipboard',
    openExcelViewerWindow: 'pos:system:openExcelViewerWindow',
    selectExcelFileDialog: 'pos:system:selectExcelFileDialog',
    selectQdfFileDialog: 'pos:system:selectQdfFileDialog',
    parseExcelFile: 'pos:system:parseExcelFile',
    getPredefinedExcelFiles: 'pos:system:getPredefinedExcelFiles'
  },
  windowControls: {
    state: 'pos:window:state',
    minimize: 'pos:window:minimize',
    toggleMaximize: 'pos:window:toggleMaximize',
    close: 'pos:window:close',
    stateChanged: 'pos:window:state-changed'
  },
  warehouses: {
    list: 'pos:warehouses:list',
    save: 'pos:warehouses:save'
  },
  transfers: {
    list: 'pos:transfers:list',
    create: 'pos:transfers:create',
    receive: 'pos:transfers:receive',
    cancel: 'pos:transfers:cancel'
  },
  channels: {
    list: 'pos:channels:list',
    save: 'pos:channels:save',
    remove: 'pos:channels:remove',
    testConnection: 'pos:channels:testConnection',
    syncNow: 'pos:channels:syncNow',
    exportMetaCatalogCsv: 'pos:channels:exportMetaCatalogCsv',
    saveMetaCatalogFile: 'pos:channels:saveMetaCatalogFile'
  },
  sessions: {
    list: 'pos:sessions:list',
    getOpen: 'pos:sessions:getOpen',
    open: 'pos:sessions:open',
    close: 'pos:sessions:close',
    detail: 'pos:sessions:detail'
  },
  exportData: {
    saveCsv: 'pos:export:saveCsv'
  },
  customers: {
    list: 'pos:customers:list',
    getById: 'pos:customers:getById',
    save: 'pos:customers:save',
    remove: 'pos:customers:remove',
    getCreditConfig: 'pos:customers:getCreditConfig',
    saveCreditConfig: 'pos:customers:saveCreditConfig'
  },
  suppliers: {
    list: 'pos:suppliers:list',
    getById: 'pos:suppliers:getById',
    save: 'pos:suppliers:save',
    remove: 'pos:suppliers:remove'
  },
  purchases: {
    list: 'pos:purchases:list',
    getById: 'pos:purchases:getById',
    save: 'pos:purchases:save',
    receive: 'pos:purchases:receive',
    cancel: 'pos:purchases:cancel'
  },
  reports: {
    overview: 'pos:reports:overview'
  },
  assistant: {
    askText: 'pos:assistant:askText',
    askAudio: 'pos:assistant:askAudio',
    getConfig: 'pos:assistant:getConfig',
    saveConfig: 'pos:assistant:saveConfig'
  },
  labels: {
    templatesList: 'pos:labels:templates:list',
    templateGet: 'pos:labels:templates:get',
    templateSave: 'pos:labels:templates:save',
    templateRemove: 'pos:labels:templates:remove',
    importQdf: 'pos:labels:templates:importQdf',
    executeQuery: 'pos:labels:query:execute'
  },
  laundry: {
    machinesList: 'pos:laundry:machines:list',
    machinesGetById: 'pos:laundry:machines:getById',
    machinesSave: 'pos:laundry:machines:save',
    machinesDelete: 'pos:laundry:machines:delete',
    rentalsList: 'pos:laundry:rentals:list',
    rentalsGetById: 'pos:laundry:rentals:getById',
    rentalsCreate: 'pos:laundry:rentals:create',
    rentalsUpdateStatus: 'pos:laundry:rentals:updateStatus',
    servicesList: 'pos:laundry:services:list',
    servicesSave: 'pos:laundry:services:save',
    servicesDelete: 'pos:laundry:services:delete',
    ordersList: 'pos:laundry:orders:list',
    ordersGetById: 'pos:laundry:orders:getById',
    ordersCreate: 'pos:laundry:orders:create',
    ordersUpdateStatus: 'pos:laundry:orders:updateStatus',
    stats: 'pos:laundry:stats',
    dashboard: 'pos:laundry:dashboard',
    reports: 'pos:laundry:reports',
    customersList: 'pos:laundry:customers:list',
    customerHistory: 'pos:laundry:customers:history',
    customerSave: 'pos:laundry:customers:save',
    suppliesList: 'pos:laundry:supplies:list',
    suppliesSave: 'pos:laundry:supplies:save',
    suppliesDelete: 'pos:laundry:supplies:delete',
    suppliesSaleCreate: 'pos:laundry:supplies:sale:create',
    suppliesSalesList: 'pos:laundry:supplies:sales:list',
    startInStoreCycle: 'pos:laundry:cycle:start',
    finishInStoreCycle: 'pos:laundry:cycle:finish',
    ticketLookup: 'pos:laundry:ticket:lookup',
    ticketsPayableList: 'pos:laundry:ticket:payableList',
    ticketPay: 'pos:laundry:ticket:pay',
    ticketCancel: 'pos:laundry:ticket:cancel',
    itemCancel: 'pos:laundry:item:cancel',
    cancellationsList: 'pos:laundry:cancellations:list',
    ticketUpdatePaymentMethod: 'pos:laundry:ticket:updatePaymentMethod'
  },
  ownServer: {
    getConfig: 'pos:ownServer:getConfig'
  },
  licenses: {
    list: 'pos:licenses:list',
    save: 'pos:licenses:save',
    delete: 'pos:licenses:delete',
    testSupabase: 'pos:licenses:testSupabase',
    syncSupabase: 'pos:licenses:syncSupabase'
  },
  updater: {
    check: 'pos:updater:check',
    download: 'pos:updater:download',
    install: 'pos:updater:install'
  },
  biometric: {
    status: 'pos:biometric:status',
    profilesList: 'pos:biometric:profiles:list',
    profileEnroll: 'pos:biometric:profiles:enroll',
    profileToggle: 'pos:biometric:profiles:toggle',
    devicesList: 'pos:biometric:devices:list',
    deviceGeneratePairingQr: 'pos:biometric:devices:generateQr',
    devicePairConfirm: 'pos:biometric:devices:pairConfirm',
    deviceRevoke: 'pos:biometric:devices:revoke',
    usbConfigure: 'pos:biometric:usb:configure',
    simulateScan: 'pos:biometric:simulateScan',
    requestOverride: 'pos:biometric:override:request',
    cancelOverride: 'pos:biometric:override:cancel',
    attendanceCheck: 'pos:biometric:attendance:check',
    logsList: 'pos:biometric:logs:list',
    clearLogs: 'pos:biometric:logs:clear',
    attendanceSummary: 'pos:biometric:attendance:summary',
    openKioskWindow: 'pos:biometric:openKioskWindow'
  },
  production: {
    ordersList: 'pos:production:orders:list',
    orderGetById: 'pos:production:orders:getById',
    orderSave: 'pos:production:orders:save',
    orderUpdateStatus: 'pos:production:orders:updateStatus',
    orderDelete: 'pos:production:orders:delete',
    schedulesList: 'pos:production:schedules:list',
    scheduleGetById: 'pos:production:schedules:getById',
    scheduleSave: 'pos:production:schedules:save',
    scheduleAssignOrders: 'pos:production:schedules:assignOrders',
    workOrdersList: 'pos:production:workOrders:list',
    cardsList: 'pos:production:cards:list',
    cardUpdateStage: 'pos:production:cards:updateStage',
    cardUpdateSpecs: 'pos:production:cards:updateSpecs',
    cardsMarkPrinted: 'pos:production:cards:markPrinted',
    stats: 'pos:production:stats',
    materialsList: 'pos:production:materials:list',
    materialSave: 'pos:production:materials:save',
    materialAdjust: 'pos:production:materials:adjust',
    materialSuppliersList: 'pos:production:materialSuppliers:list',
    materialSupplierSave: 'pos:production:materialSuppliers:save',
    materialPurchasesList: 'pos:production:materialPurchases:list',
    materialPurchaseSave: 'pos:production:materialPurchases:save',
    materialPurchaseReceive: 'pos:production:materialPurchases:receive',
    materialRequirements: 'pos:production:materials:requirements',
    materialDispatchesList: 'pos:production:materialDispatches:list',
    materialDispatchCreate: 'pos:production:materialDispatches:create',
    supplierInvoicesList: 'pos:production:supplierInvoices:list',
    supplierInvoiceSave: 'pos:production:supplierInvoices:save',
    supplierInvoiceRegisterPayment: 'pos:production:supplierInvoices:registerPayment',
    pieceworkRatesList: 'pos:production:pieceworkRates:list',
    pieceworkLogsList: 'pos:production:pieceworkLogs:list',
    departmentProgressList: 'pos:production:departmentProgress:list',
    piochasList: 'pos:production:piochas:list',
    piochaSave: 'pos:production:piochas:save',
    analytics: 'pos:production:analytics'
  },
  hr: {
    departmentsList: 'pos:hr:departments:list',
    departmentSave: 'pos:hr:departments:save',
    departmentDelete: 'pos:hr:departments:delete',
    employeesList: 'pos:hr:employees:list',
    employeeGetById: 'pos:hr:employees:getById',
    employeeSave: 'pos:hr:employees:save',
    employeeDelete: 'pos:hr:employees:delete',
    incidentsList: 'pos:hr:incidents:list',
    incidentSave: 'pos:hr:incidents:save',
    incidentDelete: 'pos:hr:incidents:delete',
    payrollsList: 'pos:hr:payrolls:list',
    payrollSave: 'pos:hr:payrolls:save',
    payrollUpdateStatus: 'pos:hr:payrolls:updateStatus',
    stats: 'pos:hr:stats'
  },
  tannery: {
    chemicalsList: 'pos:tannery:chemicals:list',
    chemicalSave: 'pos:tannery:chemicals:save',
    recipesList: 'pos:tannery:recipes:list',
    recipeGet: 'pos:tannery:recipes:get',
    recipeSave: 'pos:tannery:recipes:save',
    batchesList: 'pos:tannery:batches:list',
    batchGet: 'pos:tannery:batches:get',
    batchCreate: 'pos:tannery:batches:create',
    batchRecordConsumptions: 'pos:tannery:batches:recordConsumptions',
    batchApproveVariance: 'pos:tannery:batches:approveVariance',
    batchRecordOutput: 'pos:tannery:batches:recordOutput',
    stats: 'pos:tannery:stats'
  },
  audit: {
    list: 'pos:audit:list',
    record: 'pos:audit:record',
    stats: 'pos:audit:stats'
  },
  adminDashboard: {
    getOverview: 'pos:adminDashboard:getOverview'
  },
  tickets: {
    list: 'pos:tickets:list',
    getById: 'pos:tickets:getById',
    create: 'pos:tickets:create',
    addComment: 'pos:tickets:addComment',
    update: 'pos:tickets:update',
    stats: 'pos:tickets:stats',
    agents: 'pos:tickets:agents'
  },
  technicalSheets: {
    list: 'pos:technicalSheets:list',
    getById: 'pos:technicalSheets:getById',
    getByModel: 'pos:technicalSheets:getByModel',
    save: 'pos:technicalSheets:save',
    delete: 'pos:technicalSheets:delete',
    explode: 'pos:technicalSheets:explode',
    parseWorkbook: 'pos:technicalSheets:parseWorkbook'
  },
  directPrint: {
    listPrinters: 'pos:directPrint:listPrinters',
    printSaleReceipt: 'pos:directPrint:printSaleReceipt',
    printLabelsBatch: 'pos:directPrint:printLabelsBatch',
    kickCashDrawer: 'pos:directPrint:kickCashDrawer'
  }
} as const
