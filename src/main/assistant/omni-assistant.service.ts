import { GoogleGenAI, Type, type FunctionDeclaration, type Part } from '@google/genai'
import fs from 'fs'
import path from 'path'
import { getDb } from '../db/client'
import { listByWarehouse } from '../db/repositories/inventory.repo'
import { listProducts } from '../db/repositories/products.repo'
import { listVariants } from '../db/repositories/variants.repo'
import { listWarehouses } from '../db/repositories/warehouses.repo'
import { reportsOverview } from '../db/repositories/reports.repo'
import { listTransfers } from '../db/repositories/transfers.repo'

export type AssistantPendingAction = {
  type: 'create_transfer'
  title: string
  summary: string
  payload: {
    tenantId: string
    fromWarehouseId: string
    fromWarehouseName: string
    toWarehouseId: string
    toWarehouseName: string
    items: {
      productId: string
      variantId?: string | null
      sku: string
      name: string
      qty: number
    }[]
    notes?: string | null
  }
}

export type OmniAssistantResponse = {
  ok: boolean
  mode: 'gemini' | 'groq' | 'offline_local'
  transcription?: string | null
  reply: string
  intent: 'STOCK_QUERY' | 'PRODUCT_SEARCH' | 'TRANSFER_DRAFT' | 'SALES_REPORT' | 'GENERAL_HELP'
  highlights?: { label: string; value: string }[]
  pendingAction?: AssistantPendingAction | null
}

type TenantSettings = {
  assistantProvider?: 'gemini' | 'groq'
  geminiApiKey?: string
  groqApiKey?: string
  assistantModel?: string
  [key: string]: unknown
}

function readTenantSettings(tenantId: string): TenantSettings {
  const db = getDb()
  const row = db.prepare('SELECT settings FROM tenants WHERE id=?').get(tenantId) as
    | { settings: string | null }
    | undefined
  if (!row?.settings) return {}
  try {
    const parsed = JSON.parse(row.settings)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function writeTenantSettings(tenantId: string, next: TenantSettings): void {
  const db = getDb()
  db.prepare("UPDATE tenants SET settings=?, updated_at=datetime('now','utc') WHERE id=?").run(
    JSON.stringify(next),
    tenantId
  )
}

function resolveGeminiKey(tenantId: string): string {
  const settings = readTenantSettings(tenantId)
  const fromDb = (settings.geminiApiKey || '').trim()
  if (fromDb) return fromDb
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()
}

function resolveGroqKey(tenantId: string): string {
  const settings = readTenantSettings(tenantId)
  const fromDb = (settings.groqApiKey || '').trim()
  if (fromDb) return fromDb
  return (process.env.GROQ_API_KEY || '').trim()
}

function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 8) return '••••••••'
  return `${key.slice(0, 4)}••••••••${key.slice(-4)}`
}

export function getAssistantConfig(tenantId: string) {
  const settings = readTenantSettings(tenantId)
  const geminiKey = resolveGeminiKey(tenantId)
  const groqKey = resolveGroqKey(tenantId)
  const provider: 'gemini' | 'groq' =
    settings.assistantProvider || (groqKey && !geminiKey ? 'groq' : 'gemini')
  const activeKey = provider === 'groq' ? groqKey : geminiKey
  const defaultModel = provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gemini-2.5-flash'
  const dbHasActive =
    provider === 'groq' ? Boolean(settings.groqApiKey) : Boolean(settings.geminiApiKey)

  return {
    provider,
    configured: Boolean(activeKey || geminiKey || groqKey),
    maskedKey: maskKey(activeKey || geminiKey || groqKey),
    groqMaskedKey: maskKey(groqKey),
    hasGeminiKey: Boolean(geminiKey),
    hasGroqKey: Boolean(groqKey),
    model: settings.assistantModel || defaultModel,
    source: dbHasActive
      ? ('tenant_db' as const)
      : activeKey
        ? ('env' as const)
        : ('none' as const)
  }
}

export function saveAssistantConfig(params: {
  tenantId: string
  provider?: 'gemini' | 'groq' | null
  apiKey?: string | null
  groqApiKey?: string | null
  model?: string | null
}) {
  const current = readTenantSettings(params.tenantId)
  if (params.provider === 'gemini' || params.provider === 'groq') {
    current.assistantProvider = params.provider
  }
  if (params.apiKey !== undefined) {
    const trimmed = (params.apiKey || '').trim()
    if (trimmed.startsWith('gsk_')) {
      current.groqApiKey = trimmed
      current.assistantProvider = 'groq'
    } else if (trimmed) {
      current.geminiApiKey = trimmed
    } else if (current.assistantProvider !== 'groq') {
      delete current.geminiApiKey
    }
  }
  if (params.groqApiKey !== undefined) {
    const trimmed = (params.groqApiKey || '').trim()
    if (trimmed) {
      current.groqApiKey = trimmed
    } else {
      delete current.groqApiKey
    }
  }
  if (params.model) {
    current.assistantModel = params.model.trim()
  }
  writeTenantSettings(params.tenantId, current)
  return getAssistantConfig(params.tenantId)
}

// ── Herramientas conectadas a los repositorios SQLite del tenant ──

function executeToolCall(
  tenantId: string,
  activeWarehouseId: string,
  name: string,
  args: Record<string, any>
): { result: any; pendingAction?: AssistantPendingAction; highlights?: { label: string; value: string }[] } {
  const warehouses = listWarehouses({ tenantId }) as any[]

  if (name === 'consultarStockMultialmacen') {
    const query = String(args.busqueda || '').trim()
    const targetWhCodeOrName = String(args.almacen || '').trim().toLowerCase()
    const filteredWh = targetWhCodeOrName
      ? warehouses.filter(
          (w) =>
            w.id.toLowerCase() === targetWhCodeOrName ||
            w.code.toLowerCase().includes(targetWhCodeOrName) ||
            w.name.toLowerCase().includes(targetWhCodeOrName)
        )
      : warehouses

    const whList = filteredWh.length > 0 ? filteredWh : warehouses
    const breakdown: any[] = []
    let totalAvailable = 0

    for (const wh of whList) {
      const items = listByWarehouse({
        tenantId,
        warehouseId: wh.id,
        q: query,
        limit: 15,
        offset: 0
      }) as any[]

      for (const it of items) {
        const avail = Number(it.quantityAvailable || 0)
        totalAvailable += avail
        breakdown.push({
          almacen: `${wh.code} (${wh.name})`,
          sku: it.sku,
          producto: it.productName,
          talla: it.size || null,
          color: it.color || null,
          disponible: avail,
          enMano: Number(it.quantityOnHand || 0),
          precio: Number(it.priceOverride ?? it.salePrice ?? 0)
        })
      }
    }

    return {
      result: {
        busqueda: query || 'general',
        totalUnidadesDisponibles: totalAvailable,
        registros: breakdown.slice(0, 25),
        almacenesActivos: warehouses.map((w) => ({ id: w.id, codigo: w.code, nombre: w.name, rol: w.roleType }))
      },
      highlights: [
        { label: 'Búsqueda', value: query || 'General' },
        { label: 'Unidades disponibles', value: `${totalAvailable}` },
        { label: 'Coincidencias', value: `${breakdown.length}` }
      ]
    }
  }

  if (name === 'buscarProductoOSku') {
    const query = String(args.busqueda || '').trim()
    const products = listProducts({
      tenantId,
      warehouseId: activeWarehouseId,
      q: query,
      limit: 12
    }) as any[]

    const enriched = products.map((p) => {
      const variants = p.hasVariants
        ? (listVariants({ tenantId, productId: p.id, warehouseId: activeWarehouseId }) as any[])
        : []
      return {
        id: p.id,
        sku: p.sku,
        codigoBarras: p.barcode,
        nombre: p.name,
        precioVenta: p.salePrice,
        disponibleAlmacenActivo: p.quantityAvailable ?? 0,
        variantes: variants.map((v) => ({
          variantId: v.id,
          sku: v.sku,
          talla: v.size,
          color: v.color,
          disponible: v.quantityAvailable ?? 0
        }))
      }
    })

    return {
      result: {
        almacenActivo: activeWarehouseId,
        productos: enriched
      },
      highlights: [
        { label: 'Productos encontrados', value: `${enriched.length}` },
        { label: 'Almacén consultado', value: activeWarehouseId }
      ]
    }
  }

  if (name === 'prepararBorradorTransferencia') {
    const skuOrName = String(args.productoOSku || '').trim()
    const qty = Math.max(1, Number(args.cantidad || 1))
    const origenQ = String(args.almacenOrigen || activeWarehouseId).trim().toLowerCase()
    const destinoQ = String(args.almacenDestino || '').trim().toLowerCase()
    const tallaQ = String(args.talla || '').trim().toLowerCase()
    const colorQ = String(args.color || '').trim().toLowerCase()

    const findWh = (q: string) =>
      warehouses.find(
        (w) =>
          w.id.toLowerCase() === q ||
          w.code.toLowerCase() === q ||
          w.name.toLowerCase().includes(q) ||
          w.code.toLowerCase().includes(q)
      )

    const fromWh = findWh(origenQ) || warehouses.find((w) => w.id === activeWarehouseId) || warehouses[0]
    const toWh =
      findWh(destinoQ) ||
      warehouses.find((w) => w.id !== fromWh?.id) ||
      null

    if (!fromWh || !toWh || fromWh.id === toWh.id) {
      return {
        result: {
          ok: false,
          error:
            'Se requieren al menos dos almacenes distintos (origen y destino) para preparar una transferencia.',
          almacenesDisponibles: warehouses.map((w) => ({ id: w.id, codigo: w.code, nombre: w.name }))
        }
      }
    }

    const candidates = listByWarehouse({
      tenantId,
      warehouseId: fromWh.id,
      q: skuOrName,
      limit: 20,
      offset: 0
    }) as any[]

    let match = candidates[0] || null
    if (candidates.length > 1 && (tallaQ || colorQ)) {
      const refined = candidates.find(
        (c) =>
          (!tallaQ || String(c.size || '').toLowerCase() === tallaQ) &&
          (!colorQ || String(c.color || '').toLowerCase().includes(colorQ))
      )
      if (refined) match = refined
    }

    if (!match) {
      // Buscar en catálogo general aunque no tenga fila en inventory aún
      const prods = listProducts({ tenantId, q: skuOrName, limit: 5 }) as any[]
      if (prods.length === 0) {
        return {
          result: {
            ok: false,
            error: `No se encontró ningún producto que coincida con "${skuOrName}" en el almacén ${fromWh.name}.`
          }
        }
      }
      const p = prods[0]
      match = {
        productId: p.id,
        variantId: '',
        sku: p.sku,
        productName: p.name,
        quantityAvailable: 0
      }
    }

    const displayName = [match.productName, match.size && `T${match.size}`, match.color]
      .filter(Boolean)
      .join(' · ')

    const pendingAction: AssistantPendingAction = {
      type: 'create_transfer',
      title: 'Confirmar Transferencia de Stock',
      summary: `Trasladar ${qty} u. de ${displayName} (${match.sku}) desde ${fromWh.name} hacia ${toWh.name}`,
      payload: {
        tenantId,
        fromWarehouseId: fromWh.id,
        fromWarehouseName: `${fromWh.code} — ${fromWh.name}`,
        toWarehouseId: toWh.id,
        toWarehouseName: `${toWh.code} — ${toWh.name}`,
        items: [
          {
            productId: match.productId,
            variantId: match.variantId || null,
            sku: match.sku,
            name: displayName,
            qty
          }
        ],
        notes: args.notas ? String(args.notas) : 'Generado por OmniAsistente'
      }
    }

    return {
      result: {
        ok: true,
        mensaje: 'Borrador de transferencia listo para confirmación del operador.',
        origen: `${fromWh.code} (${fromWh.name})`,
        destino: `${toWh.code} (${toWh.name})`,
        producto: displayName,
        sku: match.sku,
        cantidadSolicitada: qty,
        stockDisponibleEnOrigen: Number(match.quantityAvailable || 0)
      },
      pendingAction,
      highlights: [
        { label: 'Origen → Destino', value: `${fromWh.code} → ${toWh.code}` },
        { label: 'Producto', value: `${match.sku} (x${qty})` },
        { label: 'Stock en origen', value: `${match.quantityAvailable ?? 0} disp.` }
      ]
    }
  }

  if (name === 'resumenVentasYReportes') {
    const overview = reportsOverview({
      tenantId,
      warehouseId: args.soloAlmacenActivo ? activeWarehouseId : undefined,
      from: args.desde ? String(args.desde) : undefined,
      to: args.hasta ? String(args.hasta) : undefined,
      topLimit: 5
    })
    const recentTransfers = listTransfers({ tenantId, status: 'transit', limit: 5 })
    return {
      result: {
        ventas: overview.sales,
        inventarioGlobal: {
          skus: overview.inventory.skus,
          unidadesTotales: overview.inventory.units,
          valorCosto: overview.inventory.costValue,
          valorVenta: overview.inventory.retailValue,
          alertasBajoStock: overview.inventory.lowStock.length,
          agotados: overview.inventory.outOfStock
        },
        topProductos: overview.topProducts,
        transferenciasEnTransito: recentTransfers.length
      },
      highlights: [
        { label: 'Ventas pagadas', value: `$${Number(overview.sales.total || 0).toLocaleString('es-MX')}` },
        { label: 'Tickets', value: `${overview.sales.paid}` },
        { label: 'Unidades en stock', value: `${overview.inventory.units}` }
      ]
    }
  }

  if (name === 'consultarManualOperativo') {
    const query = String(args.tema || '').trim().toLowerCase()
    const manualPath = path.resolve(process.cwd(), 'docs', 'MANUAL_USUARIO.md')
    if (!fs.existsSync(manualPath)) {
      return {
        result: {
          disponible: false,
          mensaje: 'El archivo docs/MANUAL_USUARIO.md aún se está generando por el Agente Documentador.'
        }
      }
    }
    const raw = fs.readFileSync(manualPath, 'utf-8')
    const sections = raw.split(/\n(?=##\s+)/g)
    const tokens = query
      .replace(/[¿?¡!.,;:]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3)

    const scored = sections
      .map((sec) => {
        const lowerSec = sec.toLowerCase()
        let score = 0
        for (const tok of tokens) {
          if (lowerSec.includes(tok)) score += 2
        }
        return { sec: sec.trim(), score }
      })
      .sort((a, b) => b.score - a.score)

    const best = scored.filter((s) => s.score > 0).slice(0, 2)
    const chosen = (best.length > 0 ? best : scored.slice(0, 2)).map((s) => s.sec)

    return {
      result: {
        disponible: true,
        archivo: 'docs/MANUAL_USUARIO.md',
        seccionesRelevantes: chosen
      },
      highlights: [
        { label: 'Fuente', value: 'Manual de Usuario' },
        { label: 'Secciones', value: `${chosen.length}` }
      ]
    }
  }

  return { result: { error: `Herramienta desconocida: ${name}` } }
}

const OMNICANAL_TOOLS: FunctionDeclaration[] = [
  {
    name: 'consultarStockMultialmacen',
    description:
      'Consulta las existencias (stock disponible y en mano) de un producto, SKU, talla o modelo en todos los almacenes/sucursales del tenant o en un almacén específico.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        busqueda: {
          type: Type.STRING,
          description: 'SKU, nombre del producto, código de barras, talla o modelo a buscar.'
        },
        almacen: {
          type: Type.STRING,
          description: 'Opcional. Código o nombre del almacén/sucursal a filtrar.'
        }
      }
    }
  },
  {
    name: 'buscarProductoOSku',
    description:
      'Busca productos en el catálogo activo del tenant incluyendo precios, código de barras y desglose de variantes (tallas y colores).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        busqueda: {
          type: Type.STRING,
          description: 'Texto libre, SKU, código o nombre del producto.'
        }
      },
      required: ['busqueda']
    }
  },
  {
    name: 'prepararBorradorTransferencia',
    description:
      'Prepara un borrador seguro de transferencia de stock entre un almacén de origen (ej. CEDIS) y un almacén de destino (sucursal/POS) para que el usuario lo confirme con un clic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productoOSku: {
          type: Type.STRING,
          description: 'SKU o nombre del producto que se desea transferir.'
        },
        cantidad: {
          type: Type.NUMBER,
          description: 'Cantidad de unidades a transferir.'
        },
        almacenOrigen: {
          type: Type.STRING,
          description: 'Código o nombre del almacén de origen.'
        },
        almacenDestino: {
          type: Type.STRING,
          description: 'Código o nombre del almacén de destino.'
        },
        talla: {
          type: Type.STRING,
          description: 'Opcional. Talla de la variante si aplica.'
        },
        color: {
          type: Type.STRING,
          description: 'Opcional. Color de la variante si aplica.'
        },
        notas: {
          type: Type.STRING,
          description: 'Opcional. Notas o motivo del traspaso.'
        }
      },
      required: ['productoOSku', 'cantidad']
    }
  },
  {
    name: 'resumenVentasYReportes',
    description:
      'Obtiene el resumen ejecutivo de ventas, tickets promedio, productos más vendidos, valor del inventario, alertas de bajo stock y transferencias en tránsito.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        desde: {
          type: Type.STRING,
          description: 'Fecha inicial opcional en formato YYYY-MM-DD.'
        },
        hasta: {
          type: Type.STRING,
          description: 'Fecha final opcional en formato YYYY-MM-DD.'
        },
        soloAlmacenActivo: {
          type: Type.BOOLEAN,
          description: 'Si es true, filtra únicamente por el almacén activo de la sesión.'
        }
      }
    }
  },
  {
    name: 'consultarManualOperativo',
    description:
      'Consulta el Manual de Usuario Oficial (docs/MANUAL_USUARIO.md) cuando el operador pregunta cómo usar un módulo, cómo hacer un procedimiento (ej. corte de caja, etiquetas Code-128, recepción de compras, traspasos) o qué atajo de teclado usar.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tema: {
          type: Type.STRING,
          description: 'Módulo, procedimiento, atajo o duda operativa a buscar en el manual de usuario.'
        }
      },
      required: ['tema']
    }
  }
]

// ── Fallback Local Determinista (Modo Offline-First sin API Key o sin red) ──

function runOfflineLocalAssistant(params: {
  tenantId: string
  warehouseId: string
  promptText: string
  isAudio: boolean
}): OmniAssistantResponse {
  const text = (params.promptText || '').trim()
  const lower = text.toLowerCase()

  if (params.isAudio && !text) {
    return {
      ok: true,
      mode: 'offline_local',
      transcription: '(Audio recibido en modo local sin API Key de Gemini)',
      intent: 'GENERAL_HELP',
      reply:
        'Recibí tu nota de voz, pero para procesar audio nativo con IA necesitas configurar tu GEMINI_API_KEY en el módulo Configuración → OmniAsistente. Mientras tanto, puedes escribirme por texto tus consultas de stock, ventas, transferencias o dudas del manual de usuario.'
    }
  }

  // 0. ¿Pregunta cómo usar un módulo, atajos o el manual de usuario?
  if (/(como\s+|cómo\s+|manual|ayuda|atajo|tecla|tutorial|pasos\s+para|donde\s+|dónde\s+|etiqueta)/i.test(lower)) {
    const { result, highlights } = executeToolCall(
      params.tenantId,
      params.warehouseId,
      'consultarManualOperativo',
      { tema: text }
    )
    if (result.disponible && result.seccionesRelevantes?.length > 0) {
      return {
        ok: true,
        mode: 'offline_local',
        intent: 'GENERAL_HELP',
        highlights,
        reply: `Guía operativa encontrada en el Manual de Usuario:\n\n${result.seccionesRelevantes[0].slice(0, 900)}`
      }
    }
  }

  // 1. ¿Pide resumen de ventas o reporte?
  if (/(venta|vendid|reporte|corte|resumen| Merma|ingreso|ticket)/i.test(lower)) {
    const { result, highlights } = executeToolCall(
      params.tenantId,
      params.warehouseId,
      'resumenVentasYReportes',
      {}
    )
    const v = result.ventas
    const inv = result.inventarioGlobal
    return {
      ok: true,
      mode: 'offline_local',
      intent: 'SALES_REPORT',
      highlights,
      reply:
        `📊 Resumen operativo local (Tenant: ${params.tenantId}):\n` +
        `• Ventas acumuladas pagadas: $${Number(v.total || 0).toLocaleString('es-MX')} MXN en ${v.paid} tickets (Ticket prom.: $${Number(v.ticketAvg || 0).toLocaleString('es-MX')}).\n` +
        `• Inventario activo: ${inv.unidadesTotales} unidades distribuidas en ${inv.skus} registros.\n` +
        `• Alertas: ${inv.alertasBajoStock} con stock bajo y ${result.transferenciasEnTransito} transferencias en tránsito.`
    }
  }

  // 2. ¿Pide transferir o mover mercancía?
  const transferMatch = lower.match(/(?:transferir|transfiere|manda|enviar|traspasa|mover)\s+(\d+)\s+(?:piezas|unidades|pares|u\.?)?\s*(?:de|del)?\s+([a-z0-9\-_]+)/i)
  if (transferMatch || lower.includes('transfer')) {
    const qty = transferMatch ? Number(transferMatch[1]) : 1
    const skuQuery = transferMatch ? transferMatch[2] : text.replace(/transfer\w*/gi, '').trim()
    const { result, pendingAction, highlights } = executeToolCall(
      params.tenantId,
      params.warehouseId,
      'prepararBorradorTransferencia',
      { productoOSku: skuQuery, cantidad: qty }
    )
    return {
      ok: true,
      mode: 'offline_local',
      intent: 'TRANSFER_DRAFT',
      highlights,
      pendingAction: pendingAction || null,
      reply: result.ok
        ? `He preparado el borrador para trasladar ${result.cantidadSolicitada} u. de ${result.producto} desde ${result.origen} hacia ${result.destino}. Revisa la tarjeta inferior y presiona "Confirmar Transferencia" para aplicarlo.`
        : result.error
    }
  }

  // 3. Consulta de stock o búsqueda de producto por defecto
  const cleanSearch = text
    .replace(/^(cuanto|cuánto|hay|stock|existencia|buscar|busca|precio|de|del|en|el|la|los|las|tienes)\s+/gi, '')
    .replace(/\?/g, '')
    .trim()

  const { result, highlights } = executeToolCall(
    params.tenantId,
    params.warehouseId,
    'consultarStockMultialmacen',
    { busqueda: cleanSearch }
  )

  const regs = (result.registros || []) as any[]
  if (regs.length === 0) {
    return {
      ok: true,
      mode: 'offline_local',
      intent: 'STOCK_QUERY',
      highlights,
      reply: `No encontré existencias registradas para "${cleanSearch || text}". Almacenes activos en este nodo: ${result.almacenesActivos.map((a: any) => a.nombre).join(', ')}.`
    }
  }

  const topLines = regs
    .slice(0, 5)
    .map(
      (r) =>
        `• [${r.almacen}] ${r.producto} (${r.sku}): ${r.disponible} disp. — $${Number(r.precio || 0).toLocaleString('es-MX')}`
    )
    .join('\n')

  return {
    ok: true,
    mode: 'offline_local',
    intent: 'STOCK_QUERY',
    highlights,
    reply: `Existencias encontradas (${result.totalUnidadesDisponibles} u. disponibles en total):\n${topLines}`
  }
}

// ── Ejecución con Groq Cloud LPU (Whisper v3 Turbo + Llama 3.3 70B Function Calling) ──

function buildGroqTools() {
  return OMNICANAL_TOOLS.map((decl) => {
    const rawProps = (decl.parameters as any)?.properties || {}
    const props: Record<string, any> = {}
    for (const [k, v] of Object.entries(rawProps) as [string, any][]) {
      props[k] = {
        type: String(v.type || 'STRING').toLowerCase(),
        description: v.description || ''
      }
    }
    return {
      type: 'function',
      function: {
        name: decl.name,
        description: decl.description || '',
        parameters: {
          type: 'object',
          properties: props,
          required: (decl.parameters as any)?.required || []
        }
      }
    }
  })
}

async function transcribeWithGroqWhisper(
  groqKey: string,
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const buffer = Buffer.from(audioBase64, 'base64')
  const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm'
  const blob = new Blob([buffer], { type: mimeType || 'audio/webm' })
  const form = new FormData()
  form.append('file', blob, `voice-note.${ext}`)
  form.append('model', 'whisper-large-v3-turbo')
  form.append('language', 'es')
  form.append('response_format', 'json')

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${groqKey}`
    },
    body: form
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Groq Whisper HTTP ${res.status}: ${errText.slice(0, 160)}`)
  }

  const data = (await res.json()) as { text?: string }
  return (data.text || '').trim()
}

async function runGroqAssistant(params: {
  groqKey: string
  modelName: string
  tenantId: string
  warehouseId: string
  userRole: string
  userName: string
  promptText?: string
  audioBase64?: string
  audioMimeType?: string
}): Promise<OmniAssistantResponse> {
  let transcription: string | null = null
  let effectivePrompt = (params.promptText || '').trim()

  if (params.audioBase64) {
    transcription = await transcribeWithGroqWhisper(
      params.groqKey,
      params.audioBase64,
      params.audioMimeType || 'audio/webm'
    )
    if (!effectivePrompt) {
      effectivePrompt = transcription || 'Dame un resumen rápido del estado operativo.'
    }
  }

  const warehouses = listWarehouses({ tenantId: params.tenantId }) as any[]
  const whSummary = warehouses
    .map((w) => `${w.code} (${w.name}, id=${w.id}, rol=${w.roleType})`)
    .join('; ')

  const systemPrompt = [
    'Eres OmniAsistente, el copiloto operativo de un sistema POS y ERP Multialmacén (Offline-First).',
    `Contexto actual de sesión: Tenant="${params.tenantId}", Almacén Activo="${params.warehouseId}", Operador="${params.userName}" (Rol="${params.userRole}").`,
    `Almacenes registrados en el tenant: ${whSummary}.`,
    'Reglas estrictas:',
    '1. Usa siempre las herramientas provistas (consultarStockMultialmacen, buscarProductoOSku, prepararBorradorTransferencia, resumenVentasYReportes, consultarManualOperativo) para consultar datos reales de SQLite o del Manual de Usuario antes de responder.',
    '2. Nunca inventes SKUs ni cantidades. Sé conciso, claro y orientado a operación rápida de mostrador o almacén (CEDIS).'
  ].join('\n')

  const groqModel = params.modelName.startsWith('gemini')
    ? 'llama-3.3-70b-versatile'
    : params.modelName || 'llama-3.3-70b-versatile'

  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: effectivePrompt || 'Hola, dame un resumen operativo.' }
  ]

  const tools = buildGroqTools()
  let pendingAction: AssistantPendingAction | null = null
  let highlights: { label: string; value: string }[] | undefined = undefined
  let detectedIntent: OmniAssistantResponse['intent'] = 'GENERAL_HELP'

  for (let step = 0; step < 3; step++) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.groqKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: groqModel,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.15
      })
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Groq Chat HTTP ${res.status}: ${errText.slice(0, 180)}`)
    }

    const data = (await res.json()) as any
    const choice = data.choices?.[0]?.message
    if (!choice) break

    const toolCalls = choice.tool_calls
    if (!toolCalls || toolCalls.length === 0) {
      return {
        ok: true,
        mode: 'groq',
        transcription,
        reply: (choice.content || '').trim() || 'Operación procesada correctamente.',
        intent: detectedIntent,
        highlights,
        pendingAction
      }
    }

    messages.push(choice)

    for (const tc of toolCalls) {
      const fnName = tc.function?.name || ''
      let parsedArgs: Record<string, any> = {}
      try {
        parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {}
      } catch {
        parsedArgs = {}
      }

      if (fnName === 'consultarStockMultialmacen') detectedIntent = 'STOCK_QUERY'
      else if (fnName === 'buscarProductoOSku') detectedIntent = 'PRODUCT_SEARCH'
      else if (fnName === 'prepararBorradorTransferencia') detectedIntent = 'TRANSFER_DRAFT'
      else if (fnName === 'resumenVentasYReportes') detectedIntent = 'SALES_REPORT'

      const exec = executeToolCall(params.tenantId, params.warehouseId, fnName, parsedArgs)
      if (exec.pendingAction) pendingAction = exec.pendingAction
      if (exec.highlights) highlights = exec.highlights

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: fnName,
        content: JSON.stringify(exec.result)
      })
    }
  }

  return {
    ok: true,
    mode: 'groq',
    transcription,
    reply: 'Se completó la consulta en Groq LPU. Revisa los indicadores adjuntos.',
    intent: detectedIntent,
    highlights,
    pendingAction
  }
}

// ── Ejecución Principal Multi-Proveedor (Gemini 2.5 | Groq LPU | SQLite Local) ──

export async function runOmniAssistant(params: {
  tenantId: string
  warehouseId: string
  userRole: string
  userName: string
  promptText?: string
  audioBase64?: string
  audioMimeType?: string
}): Promise<OmniAssistantResponse> {
  const settings = readTenantSettings(params.tenantId)
  const geminiKey = resolveGeminiKey(params.tenantId)
  const groqKey = resolveGroqKey(params.tenantId)
  const preferredProvider: 'gemini' | 'groq' =
    settings.assistantProvider || (groqKey && !geminiKey ? 'groq' : 'gemini')
  const isAudio = Boolean(params.audioBase64)

  const useGroq =
    (preferredProvider === 'groq' && Boolean(groqKey)) ||
    (preferredProvider === 'gemini' && !geminiKey && Boolean(groqKey))
  const useGemini =
    (preferredProvider === 'gemini' && Boolean(geminiKey)) ||
    (preferredProvider === 'groq' && !groqKey && Boolean(geminiKey))

  if (!useGroq && !useGemini) {
    return runOfflineLocalAssistant({
      tenantId: params.tenantId,
      warehouseId: params.warehouseId,
      promptText: params.promptText || '',
      isAudio
    })
  }

  if (useGroq) {
    try {
      return await runGroqAssistant({
        groqKey,
        modelName: settings.assistantModel || 'llama-3.3-70b-versatile',
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        userRole: params.userRole,
        userName: params.userName,
        promptText: params.promptText,
        audioBase64: params.audioBase64,
        audioMimeType: params.audioMimeType
      })
    } catch (err: any) {
      const fallback = runOfflineLocalAssistant({
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        promptText: params.promptText || '',
        isAudio
      })
      return {
        ...fallback,
        reply: `${fallback.reply}\n\n(Nota: Se respondió en modo Offline-First local debido a: ${err?.message || 'Error de conexión con Groq'})`
      }
    }
  }

  const modelName =
    settings.assistantModel && settings.assistantModel.startsWith('gemini')
      ? settings.assistantModel
      : 'gemini-2.5-flash'

  try {
    const ai = new GoogleGenAI({ apiKey: geminiKey })
    const warehouses = listWarehouses({ tenantId: params.tenantId }) as any[]
    const whSummary = warehouses.map((w) => `${w.code} (${w.name}, id=${w.id}, rol=${w.roleType})`).join('; ')

    const systemInstruction = [
      'Eres OmniAsistente, el copiloto operativo multimodal de un sistema POS y ERP Multialmacén (Offline-First).',
      `Contexto actual de sesión: Tenant="${params.tenantId}", Almacén Activo="${params.warehouseId}", Operador="${params.userName}" (Rol="${params.userRole}").`,
      `Almacenes registrados en el tenant: ${whSummary}.`,
      'Reglas estrictas:',
      '1. Si recibes un audio (nota de voz Push-to-Talk del operador), inicia tu respuesta incluyendo en la primera línea: "[Transcripción]: <lo que dijo el usuario>" y luego responde a su solicitud.',
      '2. Usa siempre las herramientas provistas (consultarStockMultialmacen, buscarProductoOSku, prepararBorradorTransferencia, resumenVentasYReportes, consultarManualOperativo) para consultar datos reales de SQLite o del Manual de Usuario antes de responder.',
      '3. Nunca inventes SKUs ni cantidades. Sé conciso, claro y orientado a operación rápida de mostrador o almacén (CEDIS).'
    ].join('\n')

    const userParts: Part[] = []
    if (params.audioBase64) {
      userParts.push({
        inlineData: {
          mimeType: params.audioMimeType || 'audio/webm',
          data: params.audioBase64
        }
      })
      userParts.push({
        text:
          params.promptText?.trim() ||
          'Escucha esta instrucción de voz del operador, transcríbela en la primera línea como "[Transcripción]: ..." y ejecuta la herramienta correspondiente.'
      })
    } else {
      userParts.push({
        text: params.promptText?.trim() || 'Hola, dame un resumen rápido del estado operativo.'
      })
    }

    const contents: any[] = [{ role: 'user', parts: userParts }]
    let pendingAction: AssistantPendingAction | null = null
    let highlights: { label: string; value: string }[] | undefined = undefined
    let detectedIntent: OmniAssistantResponse['intent'] = 'GENERAL_HELP'

    for (let step = 0; step < 3; step++) {
      const response = await ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: OMNICANAL_TOOLS }],
          temperature: 0.15
        }
      })

      const functionCalls = response.functionCalls
      if (!functionCalls || functionCalls.length === 0) {
        const rawText = (response.text || '').trim()
        let transcription: string | null = null
        let cleanReply = rawText

        const transMatch = rawText.match(/^\[Transcripci[oó]n\]:\s*(.+?)(?:\n|$)/i)
        if (transMatch) {
          transcription = transMatch[1].trim()
          cleanReply = rawText.replace(transMatch[0], '').trim()
        }

        return {
          ok: true,
          mode: 'gemini',
          transcription,
          reply: cleanReply || 'Operación procesada correctamente.',
          intent: detectedIntent,
          highlights,
          pendingAction
        }
      }

      const candidateContent = response.candidates?.[0]?.content
      if (candidateContent) {
        contents.push(candidateContent)
      }

      const functionResponseParts: Part[] = []
      for (const call of functionCalls) {
        const fnName = call.name || ''
        if (fnName === 'consultarStockMultialmacen') detectedIntent = 'STOCK_QUERY'
        else if (fnName === 'buscarProductoOSku') detectedIntent = 'PRODUCT_SEARCH'
        else if (fnName === 'prepararBorradorTransferencia') detectedIntent = 'TRANSFER_DRAFT'
        else if (fnName === 'resumenVentasYReportes') detectedIntent = 'SALES_REPORT'

        const exec = executeToolCall(
          params.tenantId,
          params.warehouseId,
          fnName,
          (call.args as Record<string, any>) || {}
        )
        if (exec.pendingAction) pendingAction = exec.pendingAction
        if (exec.highlights) highlights = exec.highlights

        functionResponseParts.push({
          functionResponse: {
            name: fnName,
            response: exec.result
          }
        })
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts
      })
    }

    return {
      ok: true,
      mode: 'gemini',
      reply: 'Se completó la consulta de herramientas. Revisa los indicadores adjuntos.',
      intent: detectedIntent,
      highlights,
      pendingAction
    }
  } catch (err: any) {
    const fallback = runOfflineLocalAssistant({
      tenantId: params.tenantId,
      warehouseId: params.warehouseId,
      promptText: params.promptText || '',
      isAudio
    })
    return {
      ...fallback,
      reply: `${fallback.reply}\n\n(Nota: Se respondió en modo Offline-First local debido a: ${err?.message || 'Error de conexión con Gemini'})`
    }
  }
}
