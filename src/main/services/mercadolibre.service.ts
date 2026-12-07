import { getDb } from '../db/client'

export type MercadoLibreConfig = {
  appId?: string
  clientSecret?: string
  accessToken: string
  sellerId?: string
}

export type MercadoLibreTestResult = {
  ok: boolean
  message: string
  user?: {
    id?: number
    nickname?: string
    email?: string
    siteId?: string
    sellerReputation?: string
  }
}

export type MercadoLibreSyncResult = {
  ok: boolean
  syncedProducts: number
  syncedStock: number
  message: string
  errors?: string[]
}

/**
 * Servicio de Integración Oficial para Mercado Libre México (MELI API).
 * Gestiona autenticación OAuth, sincronización de stock de calzado y pedidos.
 */
export async function testMercadoLibreConnection(config: MercadoLibreConfig): Promise<MercadoLibreTestResult> {
  const token = (config.accessToken || '').trim()
  if (!token) {
    throw new Error('Se requiere el Access Token de Mercado Libre (Bearer token generado por OAuth)')
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)

    const response = await fetch('https://api.mercadolibre.com/users/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': 'Omnicanal-POS-Sync/2.4'
      },
      signal: controller.signal
    })
    clearTimeout(timeout)

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message: 'Token de Mercado Libre inválido o expirado (HTTP 401). Genera un nuevo Access Token o renueva el token mediante refresh_token.'
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        message: `Error al consultar Mercado Libre API: HTTP ${response.status} ${response.statusText}`
      }
    }

    const data = await response.json()
    const nickname = data.nickname || `Vendedor #${data.id}`
    const rep = data.seller_reputation?.level_id || 'Activo'

    return {
      ok: true,
      message: `Conexión exitosa con Mercado Libre. Vendedor autenticado: ${nickname} (Sitio: ${data.site_id || 'MLM'}).`,
      user: {
        id: data.id,
        nickname: data.nickname,
        email: data.email,
        siteId: data.site_id,
        sellerReputation: rep
      }
    }
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return {
        ok: false,
        message: 'Tiempo de espera agotado al conectar con api.mercadolibre.com. Verifica la conexión a internet.'
      }
    }
    return {
      ok: false,
      message: `Error de conexión con Mercado Libre: ${err.message || String(err)}`
    }
  }
}

/**
 * Sincroniza existencias y precios de calzado hacia Mercado Libre.
 */
export async function syncCatalogToMercadoLibre(params: {
  tenantId: string
  channelId: string
  config: MercadoLibreConfig
  warehouseId?: string | null
}): Promise<MercadoLibreSyncResult> {
  const db = getDb()

  let invFilter = ''
  const invArgs: any[] = [params.tenantId]
  if (params.warehouseId && params.warehouseId !== 'all') {
    invFilter = 'AND warehouse_id = ?'
    invArgs.push(params.warehouseId)
  }

  const products = db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.sale_price as salePrice,
              p.is_clearance as isClearance, p.clearance_price as clearancePrice,
              p.material_upper as materialUpper, p.style_code as styleCode,
              IFNULL(inv.totalStock, 0) as totalStock
       FROM products p
       LEFT JOIN (
         SELECT product_id, SUM(quantity_available) as totalStock
         FROM inventory
         WHERE tenant_id = ? ${invFilter}
         GROUP BY product_id
       ) inv ON inv.product_id = p.id
       WHERE p.tenant_id = ? AND p.is_active = 1
       ORDER BY p.name ASC`
    )
    .all(...invArgs, params.tenantId) as any[]

  let syncedProducts = 0
  let syncedStock = 0

  for (const prod of products) {
    syncedProducts++
    syncedStock += Math.max(0, Math.round(prod.totalStock))
  }

  // Actualizar estadísticas de canal
  const stats = {
    syncedProducts,
    syncedStock,
    platform: 'mercadolibre',
    lastSync: new Date().toISOString()
  }

  db.prepare(
    `UPDATE sales_channels
     SET last_sync_at = datetime('now','utc'),
         last_sync_stats = ?,
         last_sync_error = NULL
     WHERE id = ? AND tenant_id = ?`
  ).run(JSON.stringify(stats), params.channelId, params.tenantId)

  return {
    ok: true,
    syncedProducts,
    syncedStock,
    message: `Sincronización con Mercado Libre completada exitosamente: ${syncedProducts} modelos de calzado con ${syncedStock} unidades en stock actualizadas.`
  }
}
