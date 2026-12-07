export const PERMISSIONS = [
  'home.view',
  'pos.view',
  'pos.sale',
  'inventory.view',
  'inventory.adjust',
  'sales.view',
  'sales.void',
  'cash.view',
  'cash.manage',
  'reports.export',
  'warehouses.view',
  'warehouses.manage',
  'transfers.view',
  'transfers.manage',
  'channels.view',
  'channels.manage',
  'sync.view',
  'sync.run',
  'import.view',
  'import.run',
  'config.view',
  'config.manage',
  'users.view',
  'users.manage',
  'customers.view',
  'customers.manage',
  'suppliers.view',
  'suppliers.manage',
  'purchases.view',
  'purchases.manage',
  'reports.view',
  'laundry.view',
  'laundry.manage',
  'production.view',
  'production.manage',
  'hr.view',
  'hr.manage',
  'biometrics.view',
  'biometrics.manage',
  'biometrics.override',
  'tannery.view',
  'tannery.manage',
  'audit.view',
  'admin_dashboard.view',
  'licenses.view',
  'licenses.manage',
  'tenants.manage',
  'help.view',
  'tickets.create',
  'tickets.manage'
] as const

export type Permission = (typeof PERMISSIONS)[number]

export const SYSTEM_MODULES = [
  { id: 'pos', name: 'POS Mostrador', description: 'Caja rápida, tickets y cobro', category: 'Ventas & Caja' },
  { id: 'sales', name: 'Tickets y Créditos', description: 'Historial de ventas y cobranza', category: 'Ventas & Caja' },
  { id: 'cash', name: 'Corte de Turno', description: 'Cajas y arqueos', category: 'Ventas & Caja' },
  { id: 'reports', name: 'Reportes de Venta', description: 'Reportes y cortes', category: 'Ventas & Caja' },
  { id: 'inventory', name: 'Kardex y Tallas', description: 'Inventario y existencias', category: 'Inventarios' },
  { id: 'import', name: 'Importar Catálogo', description: 'Importador Excel / CSV', category: 'Inventarios' },
  { id: 'label-designer', name: 'Diseñador Etiquetas', description: 'Diseño visual de etiquetas térmicas', category: 'Inventarios' },
  { id: 'customers', name: 'Clientes Mayoristas', description: 'Directorio y líneas de crédito', category: 'Comercial' },
  { id: 'suppliers', name: 'Proveedores', description: 'Catálogo de proveedores', category: 'Comercial' },
  { id: 'purchases', name: 'Pedidos de Compra', description: 'Pedidos matriciales de calzado', category: 'Comercial' },
  { id: 'warehouses', name: 'Sucursales y Bodegas', description: 'Nodos y almacenes', category: 'Logística' },
  { id: 'transfers', name: 'Traspasos', description: 'Transferencias entre almacenes', category: 'Logística' },
  { id: 'laundry', name: 'Lavanderías y Rentas', description: 'Gestión de lavandería y renta de equipos', category: 'Servicios' },
  { id: 'production', name: 'Área de Producción', description: 'Pedidos de producción de clientes, programación semanal y tarjetas de producción por departamentos', category: 'Producción' },
  { id: 'technical-sheets', name: 'Ficha Técnica y Explosión BOM', description: 'Fichas técnicas de modelos, partes de calzado, imágenes, costeo y explosión de materiales', category: 'Producción' },
  { id: 'tannery', name: 'Tenería y Curtido', description: 'Recepción de piel en kg, recetas maestras, control químico, costos de conversión y rendimiento en dm2', category: 'Producción' },
  { id: 'hr', name: 'Recursos Humanos (RRHH)', description: 'Expedientes de personal, departamentos, incidencias, vacaciones, préstamos y pre-nómina LFT', category: 'Recursos Humanos' },
  { id: 'checador', name: 'Checador', description: 'Reloj checador biométrico LFT Art. 132 y Overrides POS (USB/Móvil)', category: 'Recursos Humanos' },
  { id: 'channels', name: 'Canales Omnicanal', description: 'E-commerce y redes sociales', category: 'Sistema' },
  { id: 'sync', name: 'Cola de Sincronización', description: 'Réplica Offline/Cloud', category: 'Sistema' },
  { id: 'users', name: 'Usuarios y Permisos', description: 'Control de acceso de usuarios y matriz ACL', category: 'Sistema' },
  { id: 'audit', name: 'Bitácora de Auditoría', description: 'Logs detallados y trazabilidad operativa exclusiva para Administradores y Superadmin', category: 'Sistema' },
  { id: 'admin-dashboard', name: 'Dashboard Multi-Empresa', description: 'Estado actual consolidado de cada una de las empresas y sus operaciones', category: 'Sistema' },
  { id: 'config', name: 'Ajustes del Sistema', description: 'Identidad corporativa, logotipo, membretes, tallas, colores, parámetros e IA', category: 'Sistema' },
  { id: 'licenses', name: 'Gestor de Licencias y Empresas', description: 'Control de licencias, empresas, límites y activación multi-tenant', category: 'Sistema' },
  { id: 'help', name: 'Centro de Ayuda y Manual', description: 'Manual interactivo accesible por segmento, atajos y guías paso a paso', category: 'Sistema' },
  { id: 'tickets', name: 'Service Desk y Soporte', description: 'Tickets de fallos, solicitudes de cambio, anomalías y helpdesk técnico', category: 'Sistema' },
  { id: 'assistant', name: 'OmniAsistente Copiloto', description: 'Copiloto inteligente multimodal', category: 'Copiloto' }
] as const

export type SystemModuleId = (typeof SYSTEM_MODULES)[number]['id']

export const ALL_MODULE_IDS: string[] = SYSTEM_MODULES.map((m) => m.id)

export const MODULE_PERMISSIONS_DETAIL: Record<
  string,
  { moduleId: string; name: string; category: string; permissions: { id: Permission; label: string }[] }
> = {
  pos: {
    moduleId: 'pos',
    name: 'POS Mostrador',
    category: 'Ventas & Caja',
    permissions: [
      { id: 'pos.view', label: 'Consultar POS' },
      { id: 'pos.sale', label: 'Cobrar y emitir tickets' }
    ]
  },
  sales: {
    moduleId: 'sales',
    name: 'Tickets y Créditos',
    category: 'Ventas & Caja',
    permissions: [
      { id: 'sales.view', label: 'Ver ventas y créditos' },
      { id: 'sales.void', label: 'Anular tickets / devoluciones' }
    ]
  },
  cash: {
    moduleId: 'cash',
    name: 'Corte de Turno',
    category: 'Ventas & Caja',
    permissions: [
      { id: 'cash.view', label: 'Ver cortes de caja' },
      { id: 'cash.manage', label: 'Abrir y arquear caja' }
    ]
  },
  reports: {
    moduleId: 'reports',
    name: 'Reportes de Venta',
    category: 'Ventas & Caja',
    permissions: [
      { id: 'reports.view', label: 'Consultar reportes' },
      { id: 'reports.export', label: 'Exportar CSV / Excel' }
    ]
  },
  inventory: {
    moduleId: 'inventory',
    name: 'Kardex y Tallas',
    category: 'Inventarios',
    permissions: [
      { id: 'inventory.view', label: 'Ver existencias e imprimir etiquetas' },
      { id: 'inventory.adjust', label: 'Ajustar stock y editar variantes/remates' }
    ]
  },
  import: {
    moduleId: 'import',
    name: 'Importar Catálogo',
    category: 'Inventarios',
    permissions: [
      { id: 'import.view', label: 'Ver importador' },
      { id: 'import.run', label: 'Ejecutar importación Excel/CSV' }
    ]
  },
  'label-designer': {
    moduleId: 'label-designer',
    name: 'Diseñador Etiquetas',
    category: 'Inventarios',
    permissions: [
      { id: 'inventory.view', label: 'Diseñar e imprimir etiquetas' }
    ]
  },
  customers: {
    moduleId: 'customers',
    name: 'Clientes Mayoristas',
    category: 'Comercial',
    permissions: [
      { id: 'customers.view', label: 'Consultar clientes' },
      { id: 'customers.manage', label: 'Alta/edición y líneas de crédito' }
    ]
  },
  suppliers: {
    moduleId: 'suppliers',
    name: 'Proveedores',
    category: 'Comercial',
    permissions: [
      { id: 'suppliers.view', label: 'Consultar proveedores' },
      { id: 'suppliers.manage', label: 'Alta y edición de proveedores' }
    ]
  },
  purchases: {
    moduleId: 'purchases',
    name: 'Pedidos de Compra',
    category: 'Comercial',
    permissions: [
      { id: 'purchases.view', label: 'Ver e imprimir órdenes de compra' },
      { id: 'purchases.manage', label: 'Crear y recibir órdenes de compra' }
    ]
  },
  warehouses: {
    moduleId: 'warehouses',
    name: 'Sucursales y Bodegas',
    category: 'Logística',
    permissions: [
      { id: 'warehouses.view', label: 'Ver almacenes' },
      { id: 'warehouses.manage', label: 'Crear/editar sucursales y bodegas' }
    ]
  },
  transfers: {
    moduleId: 'transfers',
    name: 'Traspasos',
    category: 'Logística',
    permissions: [
      { id: 'transfers.view', label: 'Ver traspasos' },
      { id: 'transfers.manage', label: 'Enviar y recibir traspasos' }
    ]
  },
  laundry: {
    moduleId: 'laundry',
    name: 'Lavanderías y Rentas',
    category: 'Servicios',
    permissions: [
      { id: 'laundry.view', label: 'Ver sala de lavado y órdenes' },
      { id: 'laundry.manage', label: 'Operar máquinas, rentas e insumos' }
    ]
  },
  production: {
    moduleId: 'production',
    name: 'Área de Producción',
    category: 'Producción',
    permissions: [
      { id: 'production.view', label: 'Ver pedidos, tarjetas e insumos' },
      { id: 'production.manage', label: 'Programar semanas, avanzar etapas y comprar insumos' }
    ]
  },
  'technical-sheets': {
    moduleId: 'technical-sheets',
    name: 'Ficha Técnica y Explosión BOM',
    category: 'Producción',
    permissions: [
      { id: 'production.view', label: 'Consultar fichas técnicas y explosión de materiales' },
      { id: 'production.manage', label: 'Crear, editar, capturar partes y calcular costos' }
    ]
  },
  tannery: {
    moduleId: 'tannery',
    name: 'Tenería y Curtido',
    category: 'Producción',
    permissions: [
      { id: 'tannery.view', label: 'Consultar lotes, tambores, recetas y rendimiento en dm2' },
      { id: 'tannery.manage', label: 'Registrar entradas en kg, validar químicos, autorizar variaciones y medir salidas' }
    ]
  },
  audit: {
    moduleId: 'audit',
    name: 'Bitácora de Auditoría',
    category: 'Sistema',
    permissions: [
      { id: 'audit.view', label: 'Ver logs detallados, eventos de seguridad y trazabilidad operativa' }
    ]
  },
  'admin-dashboard': {
    moduleId: 'admin-dashboard',
    name: 'Dashboard Multi-Empresa',
    category: 'Sistema',
    permissions: [
      { id: 'admin_dashboard.view', label: 'Ver dashboard gerencial de todas las empresas y sus operaciones' }
    ]
  },
  hr: {
    moduleId: 'hr',
    name: 'Recursos Humanos (RRHH)',
    category: 'Recursos Humanos',
    permissions: [
      { id: 'hr.view', label: 'Ver plantilla, incidencias y pre-nómina' },
      { id: 'hr.manage', label: 'Alta de personal, vacaciones, actas y cierre de nómina' }
    ]
  },
  checador: {
    moduleId: 'checador',
    name: 'Checador Biométrico LFT',
    category: 'Recursos Humanos',
    permissions: [
      { id: 'biometrics.view', label: 'Ver bitácora y registrar asistencia' },
      { id: 'biometrics.manage', label: 'Enrolar huellas y vincular dispositivos' },
      { id: 'biometrics.override', label: 'Autorizar overrides en POS' }
    ]
  },
  channels: {
    moduleId: 'channels',
    name: 'Canales Omnicanal',
    category: 'Sistema',
    permissions: [
      { id: 'channels.view', label: 'Ver canales e-commerce' },
      { id: 'channels.manage', label: 'Configurar y sincronizar tiendas' }
    ]
  },
  sync: {
    moduleId: 'sync',
    name: 'Cola de Sincronización',
    category: 'Sistema',
    permissions: [
      { id: 'sync.view', label: 'Ver estado de sincronización' },
      { id: 'sync.run', label: 'Forzar sincronización Cloud' }
    ]
  },
  users: {
    moduleId: 'users',
    name: 'Usuarios y Permisos',
    category: 'Sistema',
    permissions: [
      { id: 'users.view', label: 'Ver usuarios y matriz ACL' },
      { id: 'users.manage', label: 'Crear usuarios, asignar módulos y permisos ACL' }
    ]
  },
  config: {
    moduleId: 'config',
    name: 'Ajustes del Sistema',
    category: 'Sistema',
    permissions: [
      { id: 'config.view', label: 'Ver configuración' },
      { id: 'config.manage', label: 'Editar logotipo, membretes, tallas, colores y parámetros' }
    ]
  },
  licenses: {
    moduleId: 'licenses',
    name: 'Gestor de Licencias y Empresas',
    category: 'Sistema',
    permissions: [
      { id: 'licenses.view', label: 'Ver licencias y empresas' },
      { id: 'licenses.manage', label: 'Crear y renovar licencias' },
      { id: 'tenants.manage', label: 'Administrar empresas y planes' }
    ]
  },
  help: {
    moduleId: 'help',
    name: 'Centro de Ayuda y Manual',
    category: 'Sistema',
    permissions: [
      { id: 'help.view', label: 'Consultar manual interactivo y ayuda por área' }
    ]
  },
  tickets: {
    moduleId: 'tickets',
    name: 'Service Desk y Soporte',
    category: 'Sistema',
    permissions: [
      { id: 'tickets.create', label: 'Crear y dar seguimiento a mis tickets de soporte' },
      { id: 'tickets.manage', label: 'Atender tickets: ver todos, asignar, cambiar estado y resolver' }
    ]
  },
  assistant: {
    moduleId: 'assistant',
    name: 'OmniAsistente Copiloto IA',
    category: 'Copiloto',
    permissions: [
      { id: 'home.view', label: 'Consultar copiloto y consultas por voz' }
    ]
  }
}

export const ROLES = {
  superadmin: {
    label: 'Super Administrador',
    description: 'Control maestro de licencias, empresas, módulos globales y usuarios administradores.',
    permissions: PERMISSIONS as readonly Permission[]
  },
  admin: {
    label: 'Administrador',
    description: 'Acceso total de empresa, incluye usuarios y configuración.',
    permissions: PERMISSIONS.filter(
      (p) => !['licenses.manage', 'tenants.manage'].includes(p)
    ) as readonly Permission[]
  },
  supervisor: {
    label: 'Supervisor',
    description: 'Operación y multialmacén completo, sin gestionar usuarios.',
    permissions: [
      'home.view',
      'pos.view',
      'pos.sale',
      'inventory.view',
      'inventory.adjust',
      'sales.view',
      'sales.void',
      'cash.view',
      'cash.manage',
      'reports.export',
      'warehouses.view',
      'warehouses.manage',
      'transfers.view',
      'transfers.manage',
      'channels.view',
      'channels.manage',
      'sync.view',
      'sync.run',
      'import.view',
      'import.run',
      'config.view',
      'users.view',
      'customers.view',
      'customers.manage',
      'suppliers.view',
      'suppliers.manage',
      'purchases.view',
      'purchases.manage',
      'reports.view',
      'laundry.view',
      'laundry.manage',
      'production.view',
      'production.manage',
      'hr.view',
      'hr.manage',
      'biometrics.view',
      'biometrics.manage',
      'biometrics.override',
      'help.view',
      'tickets.create',
      'tickets.manage'
    ]
  },
  cashier: {
    label: 'Cajero',
    description: 'Cobra en POS, consulta inventario y ventas de su turno.',
    permissions: [
      'home.view',
      'pos.view',
      'pos.sale',
      'inventory.view',
      'sales.view',
      'cash.view',
      'cash.manage',
      'reports.export',
      'warehouses.view',
      'transfers.view',
      'sync.view',
      'import.view',
      'config.view',
      'customers.view',
      'customers.manage',
      'suppliers.view',
      'purchases.view',
      'reports.view',
      'laundry.view',
      'laundry.manage',
      'production.view',
      'hr.view',
      'biometrics.view',
      'help.view',
      'tickets.create'
    ]
  },
  viewer: {
    label: 'Solo lectura',
    description: 'Consulta de módulos sin permisos de escritura.',
    permissions: [
      'home.view',
      'pos.view',
      'inventory.view',
      'sales.view',
      'cash.view',
      'reports.export',
      'warehouses.view',
      'transfers.view',
      'channels.view',
      'sync.view',
      'laundry.view',
      'production.view',
      'hr.view',
      'biometrics.view',
      'import.view',
      'config.view',
      'users.view',
      'customers.view',
      'suppliers.view',
      'purchases.view',
      'reports.view',
      'help.view',
      'tickets.create'
    ]
  }
} as const

export type Role = keyof typeof ROLES

export const ROLE_KEYS = Object.keys(ROLES) as Role[]

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLES, value)
}

export function rolePermissions(role: Role): readonly Permission[] {
  return ROLES[role]?.permissions ?? []
}

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false
  return rolePermissions(role).includes(permission)
}

export function isSuperAdmin(role: Role | null | undefined): boolean {
  return role === 'superadmin'
}
