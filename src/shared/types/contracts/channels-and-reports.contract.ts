import type { QdfImportResult } from '../labels.types'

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

export interface ChannelsApiContract {
  list: (params: { tenantId: string }) => Promise<any[]>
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
  }) => Promise<any>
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
  }) => Promise<{ ok: boolean; message: string; [key: string]: any }>
  syncNow: (params: {
    tenantId: string
    channelId: string
  }) => Promise<{ ok: boolean; message: string; [key: string]: any }>
  exportMetaCatalogCsv: (params: {
    tenantId: string
    warehouseId?: string | null
    storeBaseUrl?: string | null
    brandName?: string | null
    currency?: string | null
  }) => Promise<{
    csv: string
    rowCount: number
    previewRows: any[]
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
  templatesList: (params: { tenantId: string }) => Promise<any[]>
  templateGet: (params: { tenantId: string; id: string }) => Promise<any | null>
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
  }) => Promise<any>
  templateRemove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean }>
  importQdf: (params: { tenantId: string; filePath: string }) => Promise<QdfImportResult>
  executeQuery: (params: { tenantId: string; config: any }) => Promise<any[]>
}

export interface ImportApiContract {
  runCsvFb: (params: { tenantId: string; warehouseId: string; csvPath: string }) => Promise<any>
}

export interface ExportDataApiContract {
  saveCsv: (params: {
    filename: string
    csv: string
    title?: string
  }) => Promise<{ ok: boolean; canceled?: boolean; path?: string }>
}

export interface ReportsApiContract {
  overview: (params: {
    tenantId: string
    warehouseId?: string
    from?: string
    to?: string
    topLimit?: number
  }) => Promise<any>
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
