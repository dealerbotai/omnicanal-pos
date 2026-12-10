import type {
  DynamicLabelQueryResultRow,
  DynamicQueryConfig,
  LabelTemplateRecord,
  QdfImportResult
} from '../labels.types'

/**
 * Contratos segregados para Canales Omnicanal, Etiquetas, Import/Export, Reportes
 * y Dashboard Multi-Empresa (ISP).
 */

export type ChannelPlatform =
  | 'shopify'
  | 'woocommerce'
  | 'facebook'
  | 'mercadolibre'
  | 'tiktok_shop'
  | 'amazon'
  | 'custom'

export interface SalesChannelRow {
  id: string
  platform: ChannelPlatform
  name: string
  storeUrl: string | null
  warehouseId: string | null
  warehouseCode: string | null
  warehouseName: string | null
  isActive: number
  apiKey: string | null
  sellerId: string | null
  lastSyncAt: string | null
  lastSyncError: string | null
  lastSyncStats: string | null
  stats: Record<string, unknown> | null
  hasToken: number
  createdAt: string
  updatedAt: string
}

export interface MetaCatalogPreviewItem {
  id: string
  title: string
  price: string
  salePrice: string
  availability: string
  size: string
  color: string
  material: string
  itemGroupId: string
}

export interface ChannelsApiContract {
  list: (params: { tenantId: string }) => Promise<SalesChannelRow[]>
  save: (params: {
    tenantId: string
    id?: string
    platform: ChannelPlatform
    name: string
    storeUrl?: string | null
    accessToken?: string | null
    apiKey?: string | null
    apiSecret?: string | null
    refreshToken?: string | null
    sellerId?: string | null
    warehouseId?: string | null
    isActive?: boolean
  }) => Promise<SalesChannelRow | null>
  remove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  testConnection: (params: {
    tenantId: string
    channelId?: string
    platform: string
    storeUrl?: string
    accessToken?: string
    apiKey?: string
    apiSecret?: string
    sellerId?: string
  }) => Promise<{ ok: boolean; message: string; [key: string]: unknown }>
  syncNow: (params: {
    tenantId: string
    channelId: string
  }) => Promise<{ ok: boolean; syncedProducts?: number; message: string; [key: string]: unknown }>
  exportMetaCatalogCsv: (params: {
    tenantId: string
    warehouseId?: string | null
    storeBaseUrl?: string | null
    brandName?: string | null
    currency?: string | null
  }) => Promise<{
    csv: string
    rowCount: number
    previewRows: MetaCatalogPreviewItem[]
    filename: string
  }>
  saveMetaCatalogFile: (params: {
    tenantId: string
    warehouseId?: string | null
    storeBaseUrl?: string | null
    brandName?: string | null
    currency?: string | null
  }) => Promise<{
    ok: boolean
    canceled?: boolean
    path?: string
    rowCount?: number
    filename?: string
  }>
}

export interface LabelsApiContract {
  templatesList: (params: { tenantId: string }) => Promise<LabelTemplateRecord[]>
  templateGet: (params: { tenantId: string; id: string }) => Promise<LabelTemplateRecord | null>
  templateSave: (params: {
    tenantId: string
    id?: string | null
    name: string
    description?: string | null
    widthMm: number
    heightMm: number
    orientation?: 'landscape' | 'portrait'
    isDefault?: boolean | number
    elementsJson: string
    queryConfigJson: string
  }) => Promise<LabelTemplateRecord>
  templateRemove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  importQdf: (params: { tenantId: string; filePath: string }) => Promise<QdfImportResult>
  executeQuery: (params: {
    tenantId: string
    config: DynamicQueryConfig
  }) => Promise<DynamicLabelQueryResultRow[]>
}

export interface CsvImportResult {
  inserted: number
  updated: number
  skipped: number
  variantsCreated: number
  total: number
  products: number
  file: string
  sep: string
  header: string[]
}

export interface ImportApiContract {
  runCsvFb: (params: {
    tenantId: string
    warehouseId: string
    csvPath: string
  }) => Promise<CsvImportResult>
}

export interface ExportDataApiContract {
  saveCsv: (params: {
    filename: string
    csv: string
    title?: string
  }) => Promise<{ ok: boolean; canceled?: boolean; path?: string }>
}

export interface ReportsOverviewResult {
  range: { from: string | null; to: string | null; warehouseId: string | null }
  sales: {
    tickets: number
    paid: number
    voided: number
    subtotal: number
    tax: number
    total: number
    ticketAvg: number
    byDay: { day: string; tickets: number; total: number }[]
    byPayment: { method: string; tickets: number; total: number }[]
    byWarehouse: { warehouseCode: string; warehouseName: string; tickets: number; total: number }[]
  }
  purchases: {
    orders: number
    receivedTotal: number
    pendingTotal: number
    bySupplier: { supplierName: string; orders: number; total: number }[]
    byStatus: { status: string; orders: number; total: number }[]
  }
  inventory: {
    skus: number
    units: number
    costValue: number
    retailValue: number
    margin: number
    byWarehouse: {
      warehouseCode: string
      warehouseName: string
      roleType: string
      skus: number
      units: number
      costValue: number
    }[]
    lowStock: {
      productId: string
      productName: string
      sku: string
      variantId: string
      warehouseCode: string
      quantityAvailable: number
      minStock: number
    }[]
    outOfStock: number
  }
  topProducts: {
    productId: string
    productName: string
    sku: string
    qty: number
    revenue: number
  }[]
  topCustomers: {
    customerName: string
    tickets: number
    total: number
  }[]
  counts: {
    customers: number
    customersActive: number
    suppliers: number
    suppliersActive: number
  }
}

export interface ReportsApiContract {
  overview: (params: {
    tenantId: string
    warehouseId?: string
    from?: string
    to?: string
    topLimit?: number
  }) => Promise<ReportsOverviewResult>
}

export type TenantOverviewItem = {
  tenantId: string
  slug: string
  companyName: string
  plan: string
  licenseStatus: string
  licenseExpiresAt?: string | null
  activeUsersCount: number
  activeEmployeesCount: number
  todaySalesAmount: number
  todaySalesCount: number
  monthSalesAmount: number
  totalStockUnits: number
  activeProductionOrdersCount: number
  tanneryBatchesInProgressCount: number
  tanneryAvailableLeatherDm2: number
  tanneryPendingApprovalsCount: number
  todayAttendanceCount: number
  securityAlertsCount: number
  lastActivityAt?: string | null
}

export type AdminMultiTenantDashboardResult = {
  companies: TenantOverviewItem[]
  globalSummary: {
    totalCompanies: number
    activeCompanies: number
    globalSalesToday: number
    globalSalesMonth: number
    globalActiveEmployees: number
    globalFootwearInProduction: number
    globalLeatherStockDm2: number
    globalPendingChemicalApprovals: number
    globalSecurityAlerts: number
  }
}

export interface AdminDashboardApiContract {
  getOverview: () => Promise<AdminMultiTenantDashboardResult>
}
