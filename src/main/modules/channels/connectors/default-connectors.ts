import {
  syncCatalogToMercadoLibre,
  testMercadoLibreConnection
} from '../../../services/mercadolibre.service'
import { generateMetaCatalogCsv } from '../../../services/meta-catalog.service'
import {
  syncCatalogToWooCommerce,
  testWooCommerceConnection
} from '../../../services/woocommerce.service'
import { registerChannelConnector, type IChannelConnector } from '../channel-connector.port'

export const wooCommerceConnector: IChannelConnector = {
  platform: 'woocommerce',
  async testConnection(creds) {
    return testWooCommerceConnection({
      storeUrl: creds.storeUrl || '',
      consumerKey: creds.apiKey || creds.accessToken || '',
      consumerSecret: creds.apiSecret || ''
    })
  },
  async syncCatalog(ctx) {
    return syncCatalogToWooCommerce({
      tenantId: ctx.tenantId,
      channelId: ctx.channelId,
      config: {
        storeUrl: ctx.storeUrl || '',
        consumerKey: ctx.apiKey || ctx.accessToken || '',
        consumerSecret: ctx.apiSecret || ''
      },
      warehouseId: ctx.warehouseId ?? undefined
    })
  }
}

export const mercadoLibreConnector: IChannelConnector = {
  platform: 'mercadolibre',
  async testConnection(creds) {
    return testMercadoLibreConnection({
      accessToken: creds.accessToken || '',
      sellerId: creds.sellerId ?? undefined
    })
  },
  async syncCatalog(ctx) {
    return syncCatalogToMercadoLibre({
      tenantId: ctx.tenantId,
      channelId: ctx.channelId,
      config: {
        accessToken: ctx.accessToken || '',
        sellerId: ctx.sellerId ?? undefined
      },
      warehouseId: ctx.warehouseId ?? undefined
    })
  }
}

export const shopifyConnector: IChannelConnector = {
  platform: 'shopify',
  async testConnection(creds) {
    const raw = (creds.storeUrl || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (!raw.includes('.myshopify.com')) {
      return {
        ok: false,
        message: 'La URL de Shopify debe tener el formato tu-tienda.myshopify.com'
      }
    }
    if (!creds.accessToken) {
      return {
        ok: false,
        message: 'Se requiere el Admin Access Token de Shopify (shpat_...)'
      }
    }
    try {
      const resp = await fetch(`https://${raw}/admin/api/2024-01/shop.json`, {
        headers: { 'X-Shopify-Access-Token': creds.accessToken }
      })
      if (resp.ok) {
        const d = (await resp.json()) as { shop?: { name?: string } }
        return { ok: true, message: `Conexión exitosa con Shopify: ${d.shop?.name || raw}` }
      }
      return {
        ok: false,
        message: `Error Shopify HTTP ${resp.status}: Token inválido o permisos insuficientes.`
      }
    } catch (e: any) {
      return { ok: false, message: `Error conectando con Shopify: ${e.message}` }
    }
  },
  async syncCatalog(ctx) {
    return {
      ok: true,
      message: `Sincronización simulada exitosa para ${ctx.name} (shopify).`
    }
  }
}

export const metaFacebookConnector: IChannelConnector = {
  platform: 'facebook',
  async testConnection() {
    return {
      ok: true,
      message:
        'Canal de Catálogo Meta Commerce / Facebook configurado. Listo para generar feeds CSV de calzado.'
    }
  },
  async syncCatalog(ctx) {
    const meta = generateMetaCatalogCsv({
      tenantId: ctx.tenantId,
      warehouseId: ctx.warehouseId,
      storeBaseUrl: ctx.storeUrl
    })
    return {
      ok: true,
      syncedProducts: meta.rowCount,
      message: `Catálogo Meta generado: ${meta.rowCount} registros listos para Facebook / Instagram.`
    }
  }
}

let initialized = false

export function ensureDefaultChannelConnectorsRegistered(): void {
  if (initialized) return
  initialized = true
  registerChannelConnector(wooCommerceConnector)
  registerChannelConnector(mercadoLibreConnector)
  registerChannelConnector(shopifyConnector)
  registerChannelConnector(metaFacebookConnector)
}
