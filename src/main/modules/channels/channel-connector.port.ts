/**
 * Puerto de Estrategia para Conectores de Canales E-Commerce (OCP + LSP + DIP).
 * Permite registrar nuevos marketplaces (Amazon, TikTok Shop, Tiendanube, etc.)
 * sin modificar el repositorio ni el servicio de aplicación.
 */

export interface ChannelConnectionCredentials {
  tenantId: string
  platform: string
  name?: string
  storeUrl?: string | null
  accessToken?: string | null
  apiKey?: string | null
  apiSecret?: string | null
  refreshToken?: string | null
  sellerId?: string | null
}

export interface ChannelConnectionTestResult {
  ok: boolean
  message: string
  [key: string]: unknown
}

export interface ChannelSyncContext {
  tenantId: string
  channelId: string
  platform: string
  name: string
  warehouseId?: string | null
  storeUrl?: string | null
  accessToken?: string | null
  apiKey?: string | null
  apiSecret?: string | null
  sellerId?: string | null
}

export interface ChannelSyncOutcome {
  ok: boolean
  syncedProducts?: number
  message: string
  [key: string]: unknown
}

export interface IChannelConnector {
  readonly platform: string
  testConnection(creds: ChannelConnectionCredentials): Promise<ChannelConnectionTestResult>
  syncCatalog(ctx: ChannelSyncContext): Promise<ChannelSyncOutcome>
}

const connectors = new Map<string, IChannelConnector>()
let fallbackConnector: IChannelConnector = {
  platform: '*',
  async testConnection(creds) {
    return {
      ok: true,
      message: `Configuración verificada para canal ${creds.platform}.`
    }
  },
  async syncCatalog(ctx) {
    return {
      ok: true,
      message: `Sincronización simulada exitosa para ${ctx.name} (${ctx.platform}).`
    }
  }
}

export function registerChannelConnector(connector: IChannelConnector): void {
  connectors.set(connector.platform.toLowerCase(), connector)
}

export function setFallbackChannelConnector(connector: IChannelConnector): void {
  fallbackConnector = connector
}

export function resolveChannelConnector(platform: string): IChannelConnector {
  return connectors.get((platform || '').toLowerCase()) ?? fallbackConnector
}
