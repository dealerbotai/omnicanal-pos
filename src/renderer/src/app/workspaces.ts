import {
  Boxes,
  Factory,
  Fingerprint,
  Layers,
  Settings,
  ShoppingCart,
  Truck,
  WashingMachine,
  type LucideIcon
} from 'lucide-react'
import type { Role } from '@shared/auth/permissions'

/**
 * Un "workspace" agrupa los módulos que pertenecen a la misma área operativa.
 * Cada área tiene su propio color de acento visual (ver index.css [data-accent]),
 * y cuando entras a un módulo, SOLO ves las herramientas y submódulos de esa área,
 * evitando que la pantalla y las barras de navegación se sientan saturadas o amontonadas.
 */
export type WorkspaceId =
  | 'pos'
  | 'inventory'
  | 'commercial'
  | 'production'
  | 'logistics'
  | 'laundry'
  | 'checador'
  | 'system'

export type Workspace = {
  id: WorkspaceId
  name: string
  shortName: string
  eyebrow: string
  description: string
  icon: LucideIcon
  colorTone: string
  /** Ruta al entrar al workspace desde el launcher o el switcher. */
  landing: string
  /** Valores de `to` de NAV_ITEMS que pertenecen a este workspace. */
  modules: string[]
}

export const WORKSPACES: Record<WorkspaceId, Workspace> = {
  pos: {
    id: 'pos',
    name: 'Punto de Venta y Cajas',
    shortName: 'POS',
    eyebrow: 'Venta de Mostrador',
    description: 'Cobro en mostrador, tickets rápidos, arqueos, cortes de turno e historial de ventas.',
    icon: ShoppingCart,
    colorTone: 'from-blue-600 to-indigo-700',
    landing: '/pos',
    modules: ['/pos', '/sales', '/cash', '/reports']
  },
  inventory: {
    id: 'inventory',
    name: 'Inventarios y Calzado',
    shortName: 'Inventario',
    eyebrow: 'Control de Stock',
    description: 'Kardex de existencias, corridas de tallas/colores, plantillas de calzado e impresión de etiquetas Code-128.',
    icon: Boxes,
    colorTone: 'from-emerald-600 to-teal-700',
    landing: '/inventory',
    modules: ['/inventory', '/import', '/label-designer']
  },
  commercial: {
    id: 'commercial',
    name: 'Comercial y Proveedores',
    shortName: 'Comercial',
    eyebrow: 'Cartera y Compras',
    description: 'Catálogo de clientes mayoristas, líneas de crédito, pedidos de compra matriciales y proveedores.',
    icon: Truck,
    colorTone: 'from-purple-600 to-fuchsia-700',
    landing: '/customers',
    modules: ['/customers', '/suppliers', '/purchases']
  },
  production: {
    id: 'production',
    name: 'Área de Producción e Insumos',
    shortName: 'Producción',
    eyebrow: 'Planta de Calzado',
    description:
      'Pedidos de clientes (modelos, materiales y puntos), Órdenes de Producción por Semana Laboral, impresión de Tarjetas Viajeras con folio por modelo y Almacén Independiente de Insumos.',
    icon: Factory,
    colorTone: 'from-orange-600 to-amber-700',
    landing: '/production',
    modules: ['/production', '/technical-sheets', '/tannery']
  },
  logistics: {
    id: 'logistics',
    name: 'Multialmacén y Sucursales',
    shortName: 'Almacenes',
    eyebrow: 'Logística de Nodos',
    description: 'Catálogo de bodegas y sucursales, transferencias de mercancía en tránsito y recepción entre almacenes.',
    icon: Layers,
    colorTone: 'from-amber-600 to-orange-700',
    landing: '/warehouses',
    modules: ['/warehouses', '/transfers']
  },
  laundry: {
    id: 'laundry',
    name: 'Lavandería y Autoservicio',
    shortName: 'Lavandería',
    eyebrow: 'Equipos y Servicios',
    description: 'Sala de lavado en autoservicio, venta de insumos, bahías de lavado y órdenes de servicio por kilo/prenda.',
    icon: WashingMachine,
    colorTone: 'from-cyan-600 to-blue-700',
    landing: '/laundry',
    modules: ['/laundry']
  },
  checador: {
    id: 'checador',
    name: 'Recursos Humanos, Nómina y Checador LFT',
    shortName: 'RRHH & Checador',
    eyebrow: 'Capital Humano y Art. 132 LFT',
    description:
      'Expedientes de empleados, Nómina Fija LFT, Destajo por Par/Pieza, Esquema Mixto, Freelancers y Checador Biométrico.',
    icon: Fingerprint,
    colorTone: 'from-indigo-600 to-blue-800',
    landing: '/hr',
    modules: ['/hr', '/checador']
  },
  system: {
    id: 'system',
    name: 'Configuración, Identidad y Ayuda',
    shortName: 'Sistema',
    eyebrow: 'Administración Global',
    description:
      'Logotipo, membretes, tallas, colores, parámetros dinámicos, permisos ACL, sincronización y manual de ayuda.',
    icon: Settings,
    colorTone: 'from-violet-600 to-purple-800',
    landing: '/config',
    modules: ['/admin-dashboard', '/audit', '/channels', '/sync', '/users', '/config', '/help', '/tickets', '/licenses']
  }
}

export const WORKSPACE_ORDER: WorkspaceId[] = [
  'pos',
  'inventory',
  'commercial',
  'production',
  'logistics',
  'laundry',
  'checador',
  'system'
]

/** Workspace al que pertenece una ruta; el Punto de Venta es el fallback. */
export function workspaceForPath(pathname: string): WorkspaceId {
  for (const id of WORKSPACE_ORDER) {
    const match = WORKSPACES[id].modules.some((m) => pathname === m || pathname.startsWith(`${m}/`))
    if (match) return id
  }
  return 'pos'
}

/**
 * Determina el color cromático de énfasis (data-accent) exacto para el módulo cargado.
 * Garantiza coincidencia 1:1 entre el color del icono en el Launcher y el énfasis en pantalla.
 */
export function accentForPath(pathname: string): string {
  if (pathname.startsWith('/pos')) return 'pos'
  if (pathname.startsWith('/sales')) return 'sales'
  if (pathname.startsWith('/cash')) return 'cash'
  if (pathname.startsWith('/reports')) return 'pos'
  if (pathname.startsWith('/inventory')) return 'inventory'
  if (pathname.startsWith('/label-designer')) return 'label-designer'
  if (pathname.startsWith('/import')) return 'inventory'
  if (pathname.startsWith('/customers')) return 'customers'
  if (pathname.startsWith('/purchases')) return 'purchases'
  if (pathname.startsWith('/suppliers')) return 'purchases'
  if (pathname.startsWith('/production')) return 'production'
  if (pathname.startsWith('/tannery')) return 'production'
  if (pathname.startsWith('/transfers')) return 'transfers'
  if (pathname.startsWith('/warehouses')) return 'warehouses'
  if (pathname.startsWith('/channels')) return 'channels'
  if (pathname.startsWith('/sync')) return 'sync'
  if (pathname.startsWith('/laundry')) return 'laundry'
  if (pathname.startsWith('/hr')) return 'system'
  if (pathname.startsWith('/checador')) return 'system'
  if (pathname.startsWith('/admin-dashboard')) return 'system'
  if (pathname.startsWith('/audit')) return 'system'
  if (pathname.startsWith('/users')) return 'system'
  if (pathname.startsWith('/config')) return 'system'
  if (pathname.startsWith('/help')) return 'system'
  if (pathname.startsWith('/tickets')) return 'system'
  if (pathname.startsWith('/licenses')) return 'system'
  return workspaceForPath(pathname)
}

/**
 * Roles que operan directo en el Punto de Venta: al iniciar sesión entran al
 * POS sin pasar por el launcher si así se desea.
 */
export const POS_DIRECT_ROLES: Role[] = ['cashier']

export function defaultLanding(role: Role | null | undefined): string {
  if (role === 'superadmin') return '/licenses'
  return role && POS_DIRECT_ROLES.includes(role) ? WORKSPACES.pos.landing : '/'
}
