import type {
  AdminDashboardApiContract,
  ChannelsApiContract,
  ImportApiContract,
  LabelsApiContract,
  ReportsApiContract
} from '../../../../shared/types/contracts/channels-and-reports.contract'

export interface ChannelCredentialsRow {
  id: string
  platform: string
  name: string
  storeUrl: string | null
  accessToken: string | null
  apiKey: string | null
  apiSecret: string | null
  refreshToken: string | null
  sellerId: string | null
  warehouseId: string | null
  isActive: number
}

/**
 * Puertos de persistencia para Canales, Etiquetas, Importadores, Reportes y Dashboard (DIP / ISP).
 */
export interface IChannelsAndReportsRepository {
  readonly channels: {
    list: ChannelsApiContract['list']
    getById: (params: { tenantId: string; id: string }) => Promise<ChannelCredentialsRow | null>
    save: ChannelsApiContract['save']
    remove: ChannelsApiContract['remove']
    exportMetaCatalogCsv: ChannelsApiContract['exportMetaCatalogCsv']
  }
  readonly labels: LabelsApiContract
  readonly importer: ImportApiContract
  readonly reports: ReportsApiContract
  readonly adminDashboard: AdminDashboardApiContract
}
