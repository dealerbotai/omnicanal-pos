import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  LifeBuoy,
  Boxes,
  Briefcase,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FileUp,
  Fingerprint,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  ReceiptText,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  WashingMachine,
  type LucideIcon
} from 'lucide-react'
import type { Permission } from '@shared/auth/permissions'
import type { WorkspaceId } from './workspaces'

export type NavItem = {
  to: string
  label: string
  fullLabel: string
  icon: LucideIcon
  permission: Permission
  shortcut: string
  group: string
  workspace: WorkspaceId
  end?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  // --- ÁREA: POS Y CAJAS ---
  {
    to: '/pos',
    label: 'Caja Registradora',
    fullLabel: 'Terminal Punto de Venta',
    icon: ShoppingCart,
    permission: 'pos.view',
    shortcut: 'F2',
    group: 'Operación',
    workspace: 'pos'
  },
  {
    to: '/sales',
    label: 'Tickets y Créditos',
    fullLabel: 'Historial de Ventas y Cobranza',
    icon: ReceiptText,
    permission: 'sales.view',
    shortcut: 'F4',
    group: 'Operación',
    workspace: 'pos'
  },
  {
    to: '/cash',
    label: 'Corte de Turno',
    fullLabel: 'Cajas y Arqueos',
    icon: Wallet,
    permission: 'cash.view',
    shortcut: 'F5',
    group: 'Operación',
    workspace: 'pos'
  },
  {
    to: '/reports',
    label: 'Reportes de Venta',
    fullLabel: 'Reportes y Cortes',
    icon: BarChart3,
    permission: 'reports.view',
    shortcut: '',
    group: 'Operación',
    workspace: 'pos'
  },

  // --- ÁREA: INVENTARIOS Y CALZADO ---
  {
    to: '/inventory',
    label: 'Kardex y Tallas',
    fullLabel: 'Inventario y Existencias',
    icon: Boxes,
    permission: 'inventory.view',
    shortcut: 'F3',
    group: 'Stock',
    workspace: 'inventory'
  },
  {
    to: '/import',
    label: 'Importar Catálogo',
    fullLabel: 'Importador Excel / CSV de Calzado',
    icon: FileUp,
    permission: 'import.view',
    shortcut: 'F10',
    group: 'Stock',
    workspace: 'inventory'
  },
  {
    to: '/label-designer',
    label: 'Diseñador Etiquetas',
    fullLabel: 'Diseñador Visual de Etiquetas y Cruce Dinámico',
    icon: Tag,
    permission: 'inventory.view',
    shortcut: '',
    group: 'Stock',
    workspace: 'inventory'
  },

  // --- ÁREA: COMERCIAL Y PROVEEDORES ---
  {
    to: '/customers',
    label: 'Clientes Mayoristas',
    fullLabel: 'Directorio de Clientes y Líneas de Crédito',
    icon: Users,
    permission: 'customers.view',
    shortcut: '',
    group: 'Comercial',
    workspace: 'commercial'
  },
  {
    to: '/suppliers',
    label: 'Proveedores',
    fullLabel: 'Catálogo de Proveedores',
    icon: Truck,
    permission: 'suppliers.view',
    shortcut: '',
    group: 'Comercial',
    workspace: 'commercial'
  },
  {
    to: '/purchases',
    label: 'Pedidos de Compra',
    fullLabel: 'Pedidos Matriciales de Calzado',
    icon: ClipboardList,
    permission: 'purchases.view',
    shortcut: '',
    group: 'Comercial',
    workspace: 'commercial'
  },

  // --- ÁREA: PRODUCCIÓN DE CALZADO Y ALMACÉN DE INSUMOS ---
  {
    to: '/production',
    label: 'Planta de Producción e Insumos',
    fullLabel: 'Pedidos, Programación Semanal, Tarjetas de Producción y Almacén de Insumos',
    icon: Factory,
    permission: 'production.view',
    shortcut: '',
    group: 'Producción',
    workspace: 'production'
  },
  {
    to: '/technical-sheets',
    label: 'Fichas Técnicas & BOM',
    fullLabel: 'Ficha Técnica de Modelos, Especificaciones y Explosión de Materiales',
    icon: FileSpreadsheet,
    permission: 'production.view',
    shortcut: '',
    group: 'Producción',
    workspace: 'production'
  },
  {
    to: '/tannery',
    label: 'Tenería y Curtido',
    fullLabel: 'Lotes en Kg, Recetas Químicas, Rendimiento dm² y Costo Real',
    icon: FlaskConical,
    permission: 'tannery.view',
    shortcut: '',
    group: 'Producción',
    workspace: 'production'
  },

  // --- ÁREA: MULTIALMACÉN Y SUCURSALES ---
  {
    to: '/warehouses',
    label: 'Sucursales y Bodegas',
    fullLabel: 'Catálogo de Almacenes y Nodos',
    icon: Warehouse,
    permission: 'warehouses.view',
    shortcut: 'F6',
    group: 'Logística',
    workspace: 'logistics'
  },
  {
    to: '/transfers',
    label: 'Traspasos entre Almacenes',
    fullLabel: 'Transferencias de Mercancía',
    icon: ArrowLeftRight,
    permission: 'transfers.view',
    shortcut: 'F7',
    group: 'Logística',
    workspace: 'logistics'
  },

  // --- ÁREA: LAVANDERÍAS Y SALA DE LAVADO ---
  {
    to: '/laundry',
    label: 'Lavandería y Autoservicio',
    fullLabel: 'Administración de Sala de Lavado e Insumos',
    icon: WashingMachine,
    permission: 'laundry.view',
    shortcut: '',
    group: 'Lavandería',
    workspace: 'laundry'
  },

  // --- ÁREA: RECURSOS HUMANOS Y CHECADOR LFT ---
  {
    to: '/hr',
    label: 'Recursos Humanos y Nómina',
    fullLabel: 'Expedientes, Nómina Fija LFT, Destajo por Par/Lote y Freelancers',
    icon: Briefcase,
    permission: 'hr.view',
    shortcut: '',
    group: 'RRHH y Checador',
    workspace: 'checador'
  },
  {
    to: '/checador',
    label: 'Checador LFT (Entradas y Salidas)',
    fullLabel: 'Control de Entradas y Salidas LFT · Lector Biométrico y Terminal Celular',
    icon: Fingerprint,
    permission: 'biometrics.view',
    shortcut: '',
    group: 'RRHH y Checador',
    workspace: 'checador'
  },

  // --- ÁREA: CONFIGURACIÓN Y SISTEMA ---
  {
    to: '/admin-dashboard',
    label: 'Dashboard Multi-Empresa',
    fullLabel: 'Panel Gerencial Ejecutivo y Estado Operativo Multi-Tenant',
    icon: LayoutDashboard,
    permission: 'admin_dashboard.view',
    shortcut: '',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/audit',
    label: 'Bitácora y Auditoría',
    fullLabel: 'Registro de Auditoría y Eventos del Sistema (Admin / Superadmin)',
    icon: ShieldCheck,
    permission: 'audit.view',
    shortcut: '',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/channels',
    label: 'Canales Omnicanal',
    fullLabel: 'Canales Web y Redes Sociales',
    icon: Store,
    permission: 'channels.view',
    shortcut: 'F8',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/sync',
    label: 'Cola de Sincronización',
    fullLabel: 'Monitor de Réplica Offline/Cloud',
    icon: RefreshCw,
    permission: 'sync.view',
    shortcut: 'F9',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/users',
    label: 'Usuarios y Permisos ACL',
    fullLabel: 'Control de Acceso Granular y Módulos por Usuario',
    icon: Users,
    permission: 'users.view',
    shortcut: 'F11',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/licenses',
    label: 'Licencias y Empresas',
    fullLabel: 'Control de Licencias, Módulos y Empresas Multi-Tenant',
    icon: ShieldCheck,
    permission: 'licenses.view',
    shortcut: '',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/config',
    label: 'Identidad, Tallas y Ajustes',
    fullLabel: 'Logotipo, Membretes, Corridas de Tallas, Colores y Parámetros Dinámicos',
    icon: Settings,
    permission: 'config.view',
    shortcut: 'F12',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/help',
    label: 'Centro de Ayuda y Manual',
    fullLabel: 'Manual Operativo Accesible y Guías por Área',
    icon: BookOpen,
    permission: 'help.view',
    shortcut: 'F1',
    group: 'Sistema',
    workspace: 'system'
  },
  {
    to: '/tickets',
    label: 'Service Desk',
    fullLabel: 'Tickets de Soporte, Fallos y Solicitudes',
    icon: LifeBuoy,
    permission: 'tickets.create',
    shortcut: '',
    group: 'Sistema',
    workspace: 'system'
  }
]

export const NAV_GROUPS: string[] = [
  'Operación',
  'Stock',
  'Comercial',
  'Producción',
  'Logística',
  'Lavandería',
  'RRHH y Checador',
  'Sistema'
]

export const LOGOUT_ICON = LogOut
