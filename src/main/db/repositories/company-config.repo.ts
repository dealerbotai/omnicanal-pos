import { getDb } from '../client'
import type {
  CompanyColorItem,
  CompanyDynamicConfig,
  CompanyDynamicParam,
  CompanySizeRangePreset,
  SaveCompanyDynamicConfigInput
} from '../../../shared/types/pos-api'

export const DEFAULT_SIZE_PRESETS: CompanySizeRangePreset[] = [
  {
    id: 'preset-12-14',
    label: '12-14 Infantil (4·4·4 = 12p)',
    minSize: 12,
    maxSize: 14,
    allowHalfSizes: false,
    defaultDistribution: { '12': 4, '13': 4, '14': 4 }
  },
  {
    id: 'preset-15-17',
    label: '15-17 Infantil (4·4·4 = 12p)',
    minSize: 15,
    maxSize: 17,
    allowHalfSizes: false,
    defaultDistribution: { '15': 4, '16': 4, '17': 4 }
  },
  {
    id: 'preset-18-21',
    label: '18-21 Joven (3·3·3·3 = 12p)',
    minSize: 18,
    maxSize: 21,
    allowHalfSizes: false,
    defaultDistribution: { '18': 3, '19': 3, '20': 3, '21': 3 }
  },
  {
    id: 'preset-22-26',
    label: '22-26 Dama (2·3·3·2·2 = 12p)',
    minSize: 22,
    maxSize: 26,
    allowHalfSizes: true,
    defaultDistribution: { '22': 2, '23': 3, '24': 3, '25': 2, '26': 2 }
  },
  {
    id: 'preset-25-29',
    label: '25-29 Caballero (2·3·3·2·2 = 12p)',
    minSize: 25,
    maxSize: 29,
    allowHalfSizes: true,
    defaultDistribution: { '25': 2, '26': 3, '27': 3, '28': 2, '29': 2 }
  }
]

export const DEFAULT_COLORS_CATALOG: CompanyColorItem[] = [
  { id: 'col-01', code: 'NEG', name: 'Negro Clásico', hex: '#1e293b', category: 'Básicos', isActive: true },
  { id: 'col-02', code: 'BLN', name: 'Blanco Nieve', hex: '#f8fafc', category: 'Básicos', isActive: true },
  { id: 'col-03', code: 'AZT-NEG', name: 'Azteca / Negro', hex: '#334155', category: 'Huarache / Telar', isActive: true },
  { id: 'col-04', code: 'AZT-SHE', name: 'Azteca / Shedron Naranja', hex: '#c2410c', category: 'Huarache / Telar', isActive: true },
  { id: 'col-05', code: 'MAL-PAS', name: 'Charol Malteada / Rosa Pastel', hex: '#f472b6', category: 'Infantil Niña', isActive: true },
  { id: 'col-06', code: 'SPD-AZU', name: 'Tira Lona / Spiderman Azul-Rojo', hex: '#1d4ed8', category: 'Infantil Niño', isActive: true },
  { id: 'col-07', code: 'MIEL', name: 'Miel / Vaqueta Natural', hex: '#d97706', category: 'Pieles', isActive: true },
  { id: 'col-08', code: 'CAFE', name: 'Café Chocolate', hex: '#78350f', category: 'Pieles', isActive: true },
  { id: 'col-09', code: 'MAR', name: 'Azul Marino', hex: '#1e3a8a', category: 'Básicos', isActive: true },
  { id: 'col-10', code: 'ORO', name: 'Gliter Oro / Champagne', hex: '#eab308', category: 'Dama / Fiesta', isActive: true }
]

export const DEFAULT_DYNAMIC_PARAMS: CompanyDynamicParam[] = [
  {
    key: 'iva_tasa_general',
    label: 'Tasa de IVA General (%)',
    value: '16',
    unit: '%',
    category: 'fiscal',
    description: 'Impuesto al Valor Agregado aplicado en compras y tickets gravados'
  },
  {
    key: 'moneda_base',
    label: 'Moneda Base de Operación',
    value: 'MXN',
    unit: 'ISO',
    category: 'fiscal',
    description: 'Divisa para POS, órdenes de compra y reportes'
  },
  {
    key: 'pares_por_caja_estandar',
    label: 'Pares por Caja / Lote Estándar',
    value: '12',
    unit: 'pares',
    category: 'produccion',
    description: 'Cantidad predeterminada de pares por lote en Planta y Compras'
  },
  {
    key: 'capacidad_planta_semanal',
    label: 'Capacidad Instalada de Planta por Semana',
    value: '1200',
    unit: 'pares/sem',
    category: 'produccion',
    description: 'Meta de producción semanal para cálculo de ocupación en Planta'
  },
  {
    key: 'descuento_mayorista_default',
    label: 'Descuento Predeterminado Mayorista',
    value: '10',
    unit: '%',
    category: 'comercial',
    description: 'Porcentaje sugerido al seleccionar un cliente mayorista en mostrador'
  },
  {
    key: 'dias_tolerancia_cambios',
    label: 'Plazo para Cambios y Garantías en Ticket',
    value: '30',
    unit: 'días',
    category: 'operacion',
    description: 'Días impresos en la cláusula de garantía del ticket térmico'
  },
  {
    key: 'tolerancia_retardo_checador',
    label: 'Tolerancia de Entrada en Checador LFT',
    value: '10',
    unit: 'minutos',
    category: 'rrhh',
    description: 'Minutos de tolerancia antes de marcar retardo en asistencia biométrica'
  },
  {
    key: 'prima_vacacional_lft',
    label: 'Prima Vacacional LFT',
    value: '25',
    unit: '%',
    category: 'rrhh',
    description: 'Porcentaje mínimo de prima vacacional conforme a la LFT'
  }
]

function parseTenantSettings(tenantId: string): { tenantRow: any; settings: Record<string, any> } {
  const db = getDb()
  const tenantRow = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId) as any
  if (!tenantRow) {
    return { tenantRow: null, settings: {} }
  }
  let settings: Record<string, any> = {}
  if (tenantRow.settings) {
    try {
      const parsed = JSON.parse(tenantRow.settings)
      if (parsed && typeof parsed === 'object') settings = parsed
    } catch {
      settings = {}
    }
  }
  return { tenantRow, settings }
}

export function getCompanyConfig(tenantId: string): CompanyDynamicConfig {
  const { tenantRow, settings } = parseTenantSettings(tenantId)
  const rawCfg = (settings.companyConfig || {}) as Partial<CompanyDynamicConfig>
  const defaultName = tenantRow?.name || (tenantId === 'eskinboots' ? 'Zapatería La Vencedora · EskinBoots' : tenantId)

  return {
    tenantId,
    companyName: rawCfg.companyName ?? defaultName,
    legalName: rawCfg.legalName ?? `${defaultName} S.A. de C.V.`,
    slogan: rawCfg.slogan ?? 'Vence y Convence · Garantía, Comodidad y Calidad',
    taxId: rawCfg.taxId ?? 'VEN260317AB9',
    logoDataUrl: rawCfg.logoDataUrl ?? null,
    letterheadHeader:
      rawCfg.letterheadHeader ??
      'ZAPATERÍA LA VENCEDORA — FÁBRICA, DISTRIBUCIÓN MAYORISTA Y PUNTO DE VENTA OMNICANAL',
    letterheadSubheader:
      rawCfg.letterheadSubheader ??
      'Av. María Morelos y Pavón No. 92, Teziutlán, Pue. · Planta León: Nevado de Toluca 414, Col. Piletas, León, Gto.',
    letterheadFooter:
      rawCfg.letterheadFooter ??
      'Favor de verificar corridas, estilos y colores al recibir su mercancía. Documentación oficial generada por Omnicanal ERP.',
    ticketHeaderLines:
      Array.isArray(rawCfg.ticketHeaderLines) && rawCfg.ticketHeaderLines.length > 0
        ? rawCfg.ticketHeaderLines
        : [
            defaultName,
            'R.F.C. VEN260317AB9 · Régimen General de Ley',
            'Sucursal Principal · Tel. (477) 762 51 30',
            'León, Guanajuato · México'
          ],
    ticketFooterNotice:
      rawCfg.ticketFooterNotice ??
      '¡Gracias por su compra! Conserve este ticket para cambios o garantías dentro de los primeros 30 días presentando el calzado sin uso y en su caja original.',
    addressLine1: rawCfg.addressLine1 ?? 'Nevado de Toluca 414, Col. Piletas',
    addressLine2: rawCfg.addressLine2 ?? 'Avenida María Morelos y Pavón No. 92, Barrio de Ahuateno',
    cityState: rawCfg.cityState ?? 'León, Gto. / Teziutlán, Pue.',
    phonePrimary: rawCfg.phonePrimary ?? '(477) 762 51 30',
    phoneSecondary: rawCfg.phoneSecondary ?? '(231) 312 13 64',
    email: rawCfg.email ?? 'lavencedora_compras@hotmail.com',
    website: rawCfg.website ?? 'www.omnicanal-calzado.mx',
    minSize: Number(rawCfg.minSize ?? 10),
    maxSize: Number(rawCfg.maxSize ?? 32),
    allowHalfSizes: rawCfg.allowHalfSizes ?? true,
    sizePresets:
      Array.isArray(rawCfg.sizePresets) && rawCfg.sizePresets.length > 0
        ? rawCfg.sizePresets
        : DEFAULT_SIZE_PRESETS,
    colorsCatalog:
      Array.isArray(rawCfg.colorsCatalog) && rawCfg.colorsCatalog.length > 0
        ? rawCfg.colorsCatalog
        : DEFAULT_COLORS_CATALOG,
    dynamicParams:
      Array.isArray(rawCfg.dynamicParams) && rawCfg.dynamicParams.length > 0
        ? rawCfg.dynamicParams
        : DEFAULT_DYNAMIC_PARAMS,
    updatedAt: rawCfg.updatedAt || tenantRow?.updated_at
  }
}

export function saveCompanyConfig(input: SaveCompanyDynamicConfigInput): CompanyDynamicConfig {
  const db = getDb()
  const tenantId = input.tenantId || 'eskinboots'
  const { tenantRow, settings } = parseTenantSettings(tenantId)
  const current = getCompanyConfig(tenantId)

  const minSize = Math.max(1, Math.min(50, Number(input.minSize ?? current.minSize)))
  const maxSize = Math.max(minSize, Math.min(60, Number(input.maxSize ?? current.maxSize)))

  const nextConfig: CompanyDynamicConfig = {
    ...current,
    ...input,
    tenantId,
    minSize,
    maxSize,
    companyName: (input.companyName ?? current.companyName).trim() || current.companyName,
    updatedAt: new Date().toISOString()
  }

  settings.companyConfig = nextConfig

  const tx = db.transaction(() => {
    if (tenantRow) {
      db.prepare(
        `UPDATE tenants SET
           name = COALESCE(?, name),
           settings = ?,
           updated_at = datetime('now','utc')
         WHERE id = ?`
      ).run(nextConfig.companyName, JSON.stringify(settings), tenantId)
    }
  })
  tx()

  return getCompanyConfig(tenantId)
}
