import type { IChannelsAndReportsRepository } from '../../core/persistence/ports/channels-and-reports.repository.port'
import { resolveDomainRepository } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import { SqliteChannelsAndReportsRepository } from '../../db/providers/sqlite/sqlite-channels-and-reports.repository'
import type { ChannelsApiContract } from '../../../shared/types/contracts/channels-and-reports.contract'
import { resolveChannelConnector } from './channel-connector.port'
import { ensureDefaultChannelConnectorsRegistered } from './connectors/default-connectors'

/**
 * Servicio de Aplicación para Canales Omnicanal, Etiquetas, Importación y Reportes (OCP + DIP + SRP).
 * Resuelve el conector de cada plataforma vía `ChannelConnectorRegistry` sin cadenas `if/else`.
 */
export class ChannelsAndReportsApplicationService {
  constructor(private readonly repo: IChannelsAndReportsRepository) {}

  public readonly channels = {
    list: (params: Parameters<ChannelsApiContract['list']>[0]) => this.repo.channels.list(params),
    save: (params: Parameters<ChannelsApiContract['save']>[0]) => this.repo.channels.save(params),
    remove: (params: Parameters<ChannelsApiContract['remove']>[0]) =>
      this.repo.channels.remove(params),
    exportMetaCatalogCsv: (params: Parameters<ChannelsApiContract['exportMetaCatalogCsv']>[0]) =>
      this.repo.channels.exportMetaCatalogCsv(params),

    testConnection: async (params: Parameters<ChannelsApiContract['testConnection']>[0]) => {
      ensureDefaultChannelConnectorsRegistered()
      let creds = { ...params }
      if (params.channelId) {
        const saved = await this.repo.channels.getById({
          tenantId: params.tenantId,
          id: params.channelId
        })
        if (saved) {
          creds = {
            ...params,
            storeUrl: params.storeUrl || saved.storeUrl || undefined,
            accessToken: params.accessToken || saved.accessToken || undefined,
            apiKey: params.apiKey || saved.apiKey || undefined,
            apiSecret: params.apiSecret || saved.apiSecret || undefined,
            sellerId: params.sellerId || saved.sellerId || undefined
          }
        }
      }
      const connector = resolveChannelConnector(creds.platform)
      return connector.testConnection(creds)
    },

    syncNow: async (params: Parameters<ChannelsApiContract['syncNow']>[0]) => {
      ensureDefaultChannelConnectorsRegistered()
      const channel = await this.repo.channels.getById({
        tenantId: params.tenantId,
        id: params.channelId
      })
      if (!channel) {
        throw new Error('Canal no encontrado')
      }
      const connector = resolveChannelConnector(channel.platform)
      return connector.syncCatalog({
        tenantId: params.tenantId,
        channelId: channel.id,
        platform: channel.platform,
        name: channel.name,
        warehouseId: channel.warehouseId,
        storeUrl: channel.storeUrl,
        accessToken: channel.accessToken,
        apiKey: channel.apiKey,
        apiSecret: channel.apiSecret,
        sellerId: channel.sellerId
      })
    }
  }

  public get labels() {
    return this.repo.labels
  }

  public get importer() {
    return this.repo.importer
  }

  public get reports() {
    return this.repo.reports
  }

  public get adminDashboard() {
    return this.repo.adminDashboard
  }
}

export function resolveChannelsAndReportsService(): ChannelsAndReportsApplicationService {
  ensureDefaultSqliteProviderRegistered()
  ensureDefaultChannelConnectorsRegistered()
  const repo = resolveDomainRepository(
    'channelsAndReports',
    () => new SqliteChannelsAndReportsRepository()
  )
  return new ChannelsAndReportsApplicationService(repo)
}
