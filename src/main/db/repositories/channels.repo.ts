import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { generateMetaCatalogCsv, type MetaCatalogGenerateResult } from '../../services/meta-catalog.service'
import { resolveChannelConnector } from '../../modules/channels/channel-connector.port'
import { ensureDefaultChannelConnectorsRegistered } from '../../modules/channels/connectors/default-connectors'

export const PLATFORMS = [
  'shopify',
  'woocommerce',
  'facebook',
  'mercadolibre',
  'tiktok_shop',
  'amazon',
  'custom'
] as const

export type ChannelPlatform = (typeof PLATFORMS)[number]

export type ChannelInput = {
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
}

const BASE_SELECT = `SELECT c.id, c.platform, c.name, c.store_url as storeUrl, c.warehouse_id as warehouseId,
        w.code as warehouseCode, w.name as warehouseName, c.is_active as isActive,
        c.api_key as apiKey, c.seller_id as sellerId,
        c.last_sync_at as lastSyncAt, c.last_sync_error as lastSyncError,
        c.last_sync_stats as lastSyncStats,
        CASE WHEN IFNULL(c.access_token,'')='' AND IFNULL(c.api_secret,'')='' THEN 0 ELSE 1 END as hasToken,
        c.created_at as createdAt, c.updated_at as updatedAt
 FROM sales_channels c
 LEFT JOIN warehouses w ON w.id = c.warehouse_id`

export function listChannels(params: { tenantId: string }) {
  const db = getDb()
  const rows = db.prepare(`${BASE_SELECT} WHERE c.tenant_id=? ORDER BY c.platform ASC, c.name ASC`).all(params.tenantId) as any[]
  return rows.map((r) => {
    let stats = null
    try {
      if (r.lastSyncStats) stats = JSON.parse(r.lastSyncStats)
    } catch {}
    return { ...r, stats }
  })
}

export function getChannelById(params: { tenantId: string; id: string }) {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT c.id, c.platform, c.name, c.store_url as storeUrl, c.access_token as accessToken,
              c.api_key as apiKey, c.api_secret as apiSecret, c.refresh_token as refreshToken,
              c.seller_id as sellerId, c.warehouse_id as warehouseId, c.is_active as isActive,
              c.last_sync_at as lastSyncAt, c.last_sync_error as lastSyncError, c.last_sync_stats as lastSyncStats
       FROM sales_channels c
       WHERE c.tenant_id = ? AND c.id = ?`
    )
    .get(params.tenantId, params.id) as any
  return row || null
}

export function saveChannel(input: ChannelInput) {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!PLATFORMS.includes(input.platform)) throw new Error(`Plataforma inválida: ${input.platform}`)
  if (!name) throw new Error('El nombre del canal es obligatorio')

  const dup = db
    .prepare('SELECT id FROM sales_channels WHERE tenant_id=? AND platform=? AND name=? AND id<>?')
    .get(input.tenantId, input.platform, name, input.id || '') as any
  if (dup) throw new Error(`Ya existe un canal "${name}" en ${input.platform}`)

  if (input.warehouseId) {
    const wh = db
      .prepare('SELECT id FROM warehouses WHERE tenant_id=? AND id=? AND is_active=1')
      .get(input.tenantId, input.warehouseId) as any
    if (!wh) throw new Error('El almacén destino no existe')
  }

  const run = db.transaction(() => {
    let id = input.id
    const url = (input.storeUrl || '').trim() || null
    const token = (input.accessToken || '').trim() || null
    const apiKey = (input.apiKey || '').trim() || null
    const apiSecret = (input.apiSecret || '').trim() || null
    const refreshToken = (input.refreshToken || '').trim() || null
    const sellerId = (input.sellerId || '').trim() || null

    if (id) {
      const exists = db.prepare('SELECT id FROM sales_channels WHERE tenant_id=? AND id=?').get(input.tenantId, id) as any
      if (!exists) throw new Error('Canal no encontrado')

      // Mantener credenciales previas si se dejan en blanco al editar
      const current = db.prepare('SELECT access_token, api_key, api_secret, refresh_token FROM sales_channels WHERE tenant_id=? AND id=?').get(input.tenantId, id) as any

      const finalToken = token || current?.access_token || null
      const finalApiKey = apiKey || current?.api_key || null
      const finalApiSecret = apiSecret || current?.api_secret || null
      const finalRefresh = refreshToken || current?.refresh_token || null

      db.prepare(
        `UPDATE sales_channels
         SET name=?, platform=?, store_url=?, access_token=?, api_key=?, api_secret=?,
             refresh_token=?, seller_id=?, warehouse_id=?, is_active=?,
             updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      ).run(
        name,
        input.platform,
        url,
        finalToken,
        finalApiKey,
        finalApiSecret,
        finalRefresh,
        sellerId,
        input.warehouseId || null,
        input.isActive === false ? 0 : 1,
        id,
        input.tenantId
      )
    } else {
      id = uuidv4()
      db.prepare(
        `INSERT INTO sales_channels (
          id, tenant_id, platform, name, store_url, access_token, api_key, api_secret,
          refresh_token, seller_id, warehouse_id, is_active, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
      ).run(
        id,
        input.tenantId,
        input.platform,
        name,
        url,
        token,
        apiKey,
        apiSecret,
        refreshToken,
        sellerId,
        input.warehouseId || null,
        input.isActive === false ? 0 : 1
      )
    }
    return id as string
  })

  const id = run()
  return listChannels({ tenantId: input.tenantId }).find((c: any) => c.id === id) || null
}

export function removeChannel(params: { tenantId: string; id: string }) {
  const db = getDb()
  const exists = db.prepare('SELECT id FROM sales_channels WHERE tenant_id=? AND id=?').get(params.tenantId, params.id)
  if (!exists) throw new Error('Canal no encontrado')
  db.prepare('DELETE FROM sales_channels WHERE tenant_id=? AND id=?').run(params.tenantId, params.id)
  return { ok: true }
}

/**
 * Prueba la conectividad en vivo con la plataforma especificada (WooCommerce, Mercado Libre, Shopify, etc.)
 */
export async function testChannel(params: {
  tenantId: string
  channelId?: string
  platform: string
  storeUrl?: string
  accessToken?: string
  apiKey?: string
  apiSecret?: string
  sellerId?: string
}) {
  let creds = { ...params }

  if (params.channelId) {
    const saved = getChannelById({ tenantId: params.tenantId, id: params.channelId })
    if (saved) {
      creds = {
        ...params,
        storeUrl: params.storeUrl || saved.storeUrl,
        accessToken: params.accessToken || saved.accessToken,
        apiKey: params.apiKey || saved.apiKey,
        apiSecret: params.apiSecret || saved.apiSecret,
        sellerId: params.sellerId || saved.sellerId
      }
    }
  }

  ensureDefaultChannelConnectorsRegistered()
  return resolveChannelConnector(creds.platform).testConnection(creds)
}

/**
 * Ejecuta una sincronización inmediata de productos y stock hacia el canal seleccionado.
 */
export async function syncChannel(params: {
  tenantId: string
  channelId: string
}) {
  const channel = getChannelById({ tenantId: params.tenantId, id: params.channelId })
  if (!channel) throw new Error('Canal no encontrado')

  ensureDefaultChannelConnectorsRegistered()
  return resolveChannelConnector(channel.platform).syncCatalog({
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

/**
 * Genera el archivo CSV oficial para el catálogo de Meta Commerce (Facebook & Instagram).
 */
export function exportMetaCatalog(params: {
  tenantId: string
  warehouseId?: string | null
  storeBaseUrl?: string | null
}): MetaCatalogGenerateResult {
  return generateMetaCatalogCsv(params)
}
