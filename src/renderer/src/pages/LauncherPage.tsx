import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Briefcase,
  ChevronRight,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FileUp,
  Fingerprint,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Moon,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Sun,
  Table2,
  Tag,
  Truck,
  Users,
  Wallet,
  Warehouse,
  WashingMachine,
  Wifi,
  WifiOff,
  X,
  type LucideIcon
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { NAV_ITEMS } from '../app/navigation'
import mainLogo from '../assets/logolimpio.webp'
import { ROLES, type Permission } from '@shared/auth/permissions'
import { TENANT_ID, getActiveWarehouse, money } from '../lib/helpers'
const OmniAssistantDock = lazy(() =>
  import('../components/assistant/OmniAssistantDock').then((m) => ({
    default: m.OmniAssistantDock
  }))
)
import { useFunctionShortcuts } from '../hooks/useFunctionShortcuts'
import { useTheme } from '../hooks/useTheme'
import '../styles/launcher-apple.css'

type QuickStats = {
  products: number
  units: number
  lowStock: number
  salesToday: number
  salesTodayTotal: number
  pendingSync: number
}

type ModuleCategory =
  | 'Ventas & Caja'
  | 'Inventarios & Calzado'
  | 'Comercial & Cartera'
  | 'Producción & Insumos'
  | 'Logística & Bodegas'
  | 'Servicios & Lavandería'
  | 'Capital Humano & RRHH'
  | 'Omnicanal & Sistema'

interface PrimaryModule {
  id: string
  title: string
  subtitle: string
  category: ModuleCategory
  to?: string
  action?: () => void
  permission?: Permission
  shortcut?: string
  icon: LucideIcon
  badgeText?: (stats: QuickStats) => { text: string; tone: 'neutral' | 'success' | 'warning' | 'brand' } | null
}

const CATEGORIES: Array<{ id: 'todos' | ModuleCategory; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'Ventas & Caja', label: 'Ventas y Caja' },
  { id: 'Inventarios & Calzado', label: 'Inventarios' },
  { id: 'Comercial & Cartera', label: 'Comercial y Compras' },
  { id: 'Producción & Insumos', label: 'Producción' },
  { id: 'Logística & Bodegas', label: 'Almacenes y Logística' },
  { id: 'Capital Humano & RRHH', label: 'RRHH y Checador' },
  { id: 'Servicios & Lavandería', label: 'Lavandería' },
  { id: 'Omnicanal & Sistema', label: 'Administración' }
]

export function LauncherPage() {
  const { session, can, logout, isSuperAdmin, hasModule } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()

  const [stats, setStats] = useState<QuickStats | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<'todos' | ModuleCategory>('todos')
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)
  const [stationName, setStationName] = useState<string>('Estación Local')
  const [companyBrand, setCompanyBrand] = useState<{
    companyName: string
    logoDataUrl: string | null
  }>({ companyName: 'Omnicanal ERP', logoDataUrl: null })

  const searchInputRef = useRef<HTMLInputElement>(null)
  const activeWarehouse = getActiveWarehouse()

  useFunctionShortcuts({ can })

  useEffect(() => {
    const tid = session?.tenantId || TENANT_ID
    window.posApi?.system
      ?.stats?.({ tenantId: tid })
      .then((res) => setStats(res as QuickStats))
      .catch(() => {})

    window.posApi?.system
      ?.getCompanyConfig?.({ tenantId: tid } as any)
      .then((cfg) => {
        if (cfg) {
          setCompanyBrand({
            companyName: cfg.companyName || 'Omnicanal ERP',
            logoDataUrl: cfg.logoDataUrl || null
          })
        }
      })
      .catch(() => {})

    window.posApi?.sync
      ?.getBridgeConfig?.()
      .then((cfg) => {
        if (cfg?.hostname) setStationName(cfg.hostname)
      })
      .catch(() => {})
  }, [session?.tenantId])

  useEffect(() => {
    const cleanupNet = window.posApi?.on?.('pos:network:status', (_e, data: any) => {
      setIsOnline(Boolean(data?.isOnline))
    })
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      cleanupNet?.()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  async function onLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  function handleOpenAssistant() {
    window.dispatchEvent(new CustomEvent('omni-assistant:open'))
  }

  function handleOpenExcelViewer() {
    window.posApi?.system?.openExcelViewerWindow?.()
  }

  const primaryModules: PrimaryModule[] = useMemo(
    () => [
      {
        id: 'pos',
        title: 'Mostrador POS',
        subtitle: 'Cobro ágil, código de barras, descuentos y tickets',
        category: 'Ventas & Caja',
        to: '/pos',
        permission: 'pos.view',
        shortcut: 'F2',
        icon: ShoppingCart,
        badgeText: (s) => ({
          text: `${s.salesToday} ventas hoy`,
          tone: s.salesToday > 0 ? 'brand' : 'neutral'
        })
      },
      {
        id: 'sales',
        title: 'Historial de Ventas y Cartera',
        subtitle: 'Consulta de folios, cobranza a crédito y devoluciones',
        category: 'Ventas & Caja',
        to: '/sales',
        permission: 'sales.view',
        shortcut: 'F4',
        icon: ReceiptText
      },
      {
        id: 'cash',
        title: 'Corte de Turno y Caja',
        subtitle: 'Apertura de fondo, entradas/salidas de efectivo y arqueo',
        category: 'Ventas & Caja',
        to: '/cash',
        permission: 'cash.view',
        shortcut: 'F5',
        icon: Wallet
      },
      {
        id: 'reports',
        title: 'Reportes de Venta y Cortes',
        subtitle: 'Ingresos, métodos de pago, utilidad e indicadores comerciales',
        category: 'Ventas & Caja',
        to: '/reports',
        permission: 'reports.view',
        icon: BarChart3
      },
      {
        id: 'inventory',
        title: 'Inventario y Matriz de Tallas',
        subtitle: 'Existencias por almacén, corridas, costos y ajustes',
        category: 'Inventarios & Calzado',
        to: '/inventory',
        permission: 'inventory.view',
        shortcut: 'F3',
        icon: Boxes,
        badgeText: (s) =>
          s.lowStock > 0
            ? { text: `${s.lowStock} stock bajo`, tone: 'warning' }
            : { text: `${s.products} SKUs`, tone: 'neutral' }
      },
      {
        id: 'import',
        title: 'Importar Catálogo Excel / CSV',
        subtitle: 'Carga masiva de modelos, corridas, códigos y existencias',
        category: 'Inventarios & Calzado',
        to: '/import',
        permission: 'import.view',
        shortcut: 'F10',
        icon: FileUp
      },
      {
        id: 'label-designer',
        title: 'Etiquetado Térmico',
        subtitle: 'Diseño de etiquetas Code-128 e impresión por lote',
        category: 'Inventarios & Calzado',
        to: '/label-designer',
        permission: 'inventory.view',
        icon: Tag
      },
      {
        id: 'customers',
        title: 'Clientes y Crédito',
        subtitle: 'Directorio comercial, niveles de descuento y plazos',
        category: 'Comercial & Cartera',
        to: '/customers',
        permission: 'customers.view',
        icon: Users
      },
      {
        id: 'suppliers',
        title: 'Proveedores',
        subtitle: 'Padrón de fabricantes, contactos y condiciones de pago',
        category: 'Comercial & Cartera',
        to: '/suppliers',
        permission: 'suppliers.view',
        icon: Truck
      },
      {
        id: 'purchases',
        title: 'Órdenes de Compra',
        subtitle: 'Pedidos matriciales a proveedores y recepción a bodega',
        category: 'Comercial & Cartera',
        to: '/purchases',
        permission: 'purchases.view',
        icon: ClipboardList
      },
      {
        id: 'production',
        title: 'Planta de Producción e Insumos',
        subtitle: 'Pedidos, programación semanal, tarjetas viajeras y almacén MRP',
        category: 'Producción & Insumos',
        to: '/production',
        permission: 'production.view',
        icon: Factory
      },
      {
        id: 'technical-sheets',
        title: 'Fichas Técnicas y Costeo (BOM)',
        subtitle: 'Especificaciones de modelo, consumo de materiales y mano de obra',
        category: 'Producción & Insumos',
        to: '/technical-sheets',
        permission: 'production.view',
        icon: FileSpreadsheet
      },
      {
        id: 'tannery',
        title: 'Tenería y Curtido',
        subtitle: 'Control de lotes en kg, fórmulas químicas y rendimiento dm²',
        category: 'Producción & Insumos',
        to: '/tannery',
        permission: 'tannery.view',
        icon: FlaskConical
      },
      {
        id: 'warehouses',
        title: 'Sucursales y Bodegas',
        subtitle: 'Administración de almacenes, puntos de venta y CEDIS',
        category: 'Logística & Bodegas',
        to: '/warehouses',
        permission: 'warehouses.view',
        shortcut: 'F6',
        icon: Warehouse
      },
      {
        id: 'transfers',
        title: 'Traspasos entre Almacenes',
        subtitle: 'Envío, tránsito y recepción controlada de mercancía',
        category: 'Logística & Bodegas',
        to: '/transfers',
        permission: 'transfers.view',
        shortcut: 'F7',
        icon: ArrowLeftRight
      },
      {
        id: 'hr',
        title: 'Recursos Humanos y Nómina',
        subtitle: 'Expedientes, nómina fija LFT, destajos e incidencias',
        category: 'Capital Humano & RRHH',
        to: '/hr',
        permission: 'hr.view',
        icon: Briefcase
      },
      {
        id: 'checador',
        title: 'Checador de Asistencia',
        subtitle: 'Registro biométrico de entradas y salidas conforme a LFT',
        category: 'Capital Humano & RRHH',
        to: '/checador',
        permission: 'biometrics.view',
        icon: Fingerprint
      },
      {
        id: 'laundry',
        title: 'Lavandería y Autoservicio',
        subtitle: 'Control de equipos, ciclos de lavado, encargos e insumos',
        category: 'Servicios & Lavandería',
        to: '/laundry',
        permission: 'laundry.view',
        icon: WashingMachine
      },
      {
        id: 'channels',
        title: 'Canales de Venta Online',
        subtitle: 'Integración de inventario y pedidos con comercio electrónico',
        category: 'Omnicanal & Sistema',
        to: '/channels',
        permission: 'channels.view',
        icon: ShoppingBag
      },
      {
        id: 'sync',
        title: 'Sincronización Multi-Sucursal',
        subtitle: 'Enlace con servidor puente, estado de réplica y respaldos',
        category: 'Omnicanal & Sistema',
        to: '/sync',
        permission: 'sync.view',
        shortcut: 'F9',
        icon: RefreshCw,
        badgeText: (s) =>
          s.pendingSync > 0
            ? { text: `${s.pendingSync} pendientes`, tone: 'warning' }
            : { text: 'Al día', tone: 'success' }
      },
      {
        id: 'admin-dashboard',
        title: 'Tablero Ejecutivo Multi-Empresa',
        subtitle: 'Indicadores consolidados de ventas, cartera y manufactura',
        category: 'Omnicanal & Sistema',
        to: '/admin-dashboard',
        permission: 'admin_dashboard.view',
        icon: LayoutDashboard
      },
      {
        id: 'audit',
        title: 'Bitácora de Auditoría',
        subtitle: 'Trazabilidad de operaciones críticas, accesos y seguridad',
        category: 'Omnicanal & Sistema',
        to: '/audit',
        permission: 'audit.view',
        icon: ShieldCheck
      },
      {
        id: 'users',
        title: 'Usuarios y Permisos (ACL)',
        subtitle: 'Cuentas de operadores, roles y acceso granular por módulo',
        category: 'Omnicanal & Sistema',
        to: '/users',
        permission: 'users.view',
        shortcut: 'F11',
        icon: Users
      },
      {
        id: 'licenses',
        title: 'Empresas y Licencias',
        subtitle: 'Administración de razones sociales, módulos habilitados y límites',
        category: 'Omnicanal & Sistema',
        to: '/licenses',
        permission: 'licenses.view',
        icon: KeyRound
      },
      {
        id: 'config',
        title: 'Configuración del Sistema',
        subtitle: 'Identidad corporativa, corridas, parámetros fiscales y usuarios',
        category: 'Omnicanal & Sistema',
        to: '/config',
        permission: 'config.view',
        shortcut: 'F12',
        icon: Settings
      },
      {
        id: 'tickets',
        title: 'Service Desk y Soporte',
        subtitle: 'Reporte de incidencias, solicitudes operativas y seguimiento',
        category: 'Omnicanal & Sistema',
        to: '/tickets',
        permission: 'tickets.create',
        icon: LifeBuoy
      },
      {
        id: 'help',
        title: 'Manual Operativo',
        subtitle: 'Documentación por proceso, flujos de trabajo y atajos',
        category: 'Omnicanal & Sistema',
        to: '/help',
        permission: 'help.view',
        shortcut: 'F1',
        icon: BookOpen
      },
      {
        id: 'assistant',
        title: 'Asistente Operativo',
        subtitle: 'Consultas rápidas de existencias, ventas y traspasos',
        category: 'Omnicanal & Sistema',
        action: handleOpenAssistant,
        permission: 'home.view',
        shortcut: 'Ctrl+Esp',
        icon: Sparkles
      }
    ],
    []
  )

  function triggerModule(mod: PrimaryModule) {
    if (mod.permission && !can(mod.permission)) return
    if (mod.action) {
      mod.action()
    } else if (mod.to) {
      navigate(mod.to)
    }
  }

  const q = searchQuery.toLowerCase().trim()

  const filteredPrimary = primaryModules.filter((m) => {
    if (m.permission && !can(m.permission)) return false
    if (!hasModule(m.id)) return false
    if (selectedCategory !== 'todos' && m.category !== selectedCategory) return false
    if (!q) return true
    return (
      m.title.toLowerCase().includes(q) ||
      m.subtitle.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      (m.shortcut && m.shortcut.toLowerCase().includes(q))
    )
  })

  // Compatibilidad silenciosa con comando rápido para abrir el Visor Excel
  useEffect(() => {
    if (searchQuery.toLowerCase().trim() === '3x3lmod3') {
      setSearchQuery('')
      handleOpenExcelViewer()
    }
  }, [searchQuery])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (e.key === 'Escape') {
        if (searchQuery) {
          setSearchQuery('')
        } else {
          searchInputRef.current?.blur()
        }
        return
      }
      if (document.activeElement === searchInputRef.current && e.key === 'Enter') {
        const firstVisible = filteredPrimary[0]
        if (firstVisible) {
          e.preventDefault()
          triggerModule(firstVisible)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [searchQuery, filteredPrimary])

  const matchingSubmodules = q
    ? NAV_ITEMS.filter(
        (item) =>
          can(item.permission) &&
          hasModule((item.to || '').replace(/^\//, '')) &&
          !filteredPrimary.some((pm) => pm.to === item.to) &&
          (item.label.toLowerCase().includes(q) ||
            item.fullLabel.toLowerCase().includes(q) ||
            item.shortcut.toLowerCase().includes(q) ||
            item.group.toLowerCase().includes(q))
      )
    : []

  const categoryTone: Record<string, string> = {
    'Ventas & Caja': 'blue',
    'Inventarios & Calzado': 'indigo',
    'Comercial & Cartera': 'purple',
    'Producción & Insumos': 'orange',
    'Logística & Bodegas': 'green',
    'Capital Humano & RRHH': 'pink',
    'Servicios & Lavandería': 'teal',
    'Omnicanal & Sistema': 'gray'
  }

  return (
    <div className="apple-launcher min-h-screen w-full flex flex-col">
      {/* Barra superior estilo ventana macOS */}
      <header className="apl-header h-14 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="apl-traffic" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <div className="flex items-center gap-2.5 min-w-0">
            {companyBrand.logoDataUrl ? (
              <img
                src={companyBrand.logoDataUrl}
                alt={companyBrand.companyName}
                className="h-7 w-7 rounded object-contain bg-white p-0.5 shrink-0"
              />
            ) : (
              <img
                src={mainLogo}
                alt="Omnicanal POS"
                className="h-8 w-auto max-w-[180px] object-contain shrink-0"
              />
            )}
            <div className="leading-tight min-w-0">
              <p className="font-bold text-sm tracking-tight text-white truncate">
                {companyBrand.companyName}
              </p>
              <p className="text-[11px] text-slate-400 truncate">Consola Central de Operaciones</p>
            </div>
          </div>

          <span className="hidden md:inline-block h-4 w-px bg-slate-800 mx-1" />

          <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800/90 border border-slate-700/80 text-slate-200 text-xs font-medium">
            <Warehouse size={13} className="text-blue-400 shrink-0" />
            <span className="truncate max-w-[180px]">{activeWarehouse || 'Almacén Principal'}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Estado de Red y Sincronización en Lenguaje de Negocio */}
          <Link
            to="/sync"
            title="Ver estado de sincronización entre sucursales"
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium transition-colors"
          >
            {isOnline ? (
              <>
                <Wifi size={12} className="text-emerald-400" />
                <span className="text-slate-200">
                  {stats && stats.pendingSync > 0
                    ? `Sincronizando (${stats.pendingSync})`
                    : 'Sincronizado'}
                </span>
              </>
            ) : (
              <>
                <WifiOff size={12} className="text-amber-400" />
                <span className="text-amber-200">Modo sin internet · Guardado local</span>
              </>
            )}
          </Link>

          {/* Herramienta Formal: Visor de Hojas de Cálculo Excel */}
          <button
            type="button"
            onClick={handleOpenExcelViewer}
            title="Abrir visor independiente de archivos Excel (.xlsx / .csv)"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          >
            <Table2 size={13} className="text-blue-400" />
            <span>Visor Excel</span>
          </button>

          {isSuperAdmin ? (
            <Link
              to="/licenses"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white transition-colors"
            >
              <KeyRound size={13} />
              <span>Licencias</span>
            </Link>
          ) : null}

          <Link
            to="/help"
            title="Manual Operativo (F1)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors"
          >
            <BookOpen size={13} className="text-slate-300" />
            <span className="hidden sm:inline">Manual</span>
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            aria-label="Cambiar tema de color"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun size={13} className="text-amber-400" />
                <span className="hidden sm:inline">Claro</span>
              </>
            ) : (
              <>
                <Moon size={13} className="text-slate-300" />
                <span className="hidden sm:inline">Oscuro</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 pl-2.5 border-l border-slate-800">
            <div className="hidden xl:flex flex-col text-right leading-tight">
              <span className="text-xs font-semibold text-slate-100 truncate max-w-[140px]">
                {session?.displayName || session?.username || 'Operador'}
              </span>
              <span className="text-[10px] text-slate-400">
                {session ? ROLES[session.role]?.label : 'Sesión activa'}
              </span>
            </div>
            <div className="w-7 h-7 rounded-md bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center font-semibold text-xs">
              {(session?.displayName || session?.username || 'OP').slice(0, 2).toUpperCase()}
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Contenido Ejecutivo Principal */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Franja de Indicadores Operativos en Tiempo Real */}
        <section aria-label="Resumen operativo del día" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            to="/pos"
            className="apl-glass apl-stat"
          >
            <div className="flex items-center justify-between text-xs text-ink-muted font-medium">
              <span>Ventas del Día</span>
              <ShoppingCart size={14} className="text-brand-600 dark:text-brand-400" />
            </div>
            <p className="text-xl font-bold text-ink mt-1 nums">
              {stats ? money(stats.salesTodayTotal) : '—'}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5 nums">
              {stats ? `${stats.salesToday} operaciones registradas hoy` : 'Cargando indicadores…'}
            </p>
          </Link>

          <Link
            to="/inventory"
            className="apl-glass apl-stat"
          >
            <div className="flex items-center justify-between text-xs text-ink-muted font-medium">
              <span>Existencia Total</span>
              <Boxes size={14} className="text-brand-600 dark:text-brand-400" />
            </div>
            <p className="text-xl font-bold text-ink mt-1 nums">
              {stats ? stats.units.toLocaleString('es-MX') : '—'}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5 nums">
              {stats ? `Unidades en ${stats.products.toLocaleString('es-MX')} modelos activos` : 'Consultando catálogo…'}
            </p>
          </Link>

          <Link
            to="/inventory"
            className="apl-glass apl-stat"
          >
            <div className="flex items-center justify-between text-xs text-ink-muted font-medium">
              <span>Alertas de Reabasto</span>
              <AlertTriangle
                size={14}
                className={stats && stats.lowStock > 0 ? 'text-warning' : 'text-ink-muted'}
              />
            </div>
            <p
              className={`text-xl font-bold mt-1 nums ${
                stats && stats.lowStock > 0 ? 'text-warning-ink' : 'text-ink'
              }`}
            >
              {stats ? stats.lowStock.toLocaleString('es-MX') : '—'}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5">
              {stats
                ? stats.lowStock > 0
                  ? 'Productos en nivel mínimo de inventario'
                  : ' Niveles óptimos de abastecimiento'
                : 'Verificando niveles…'}
            </p>
          </Link>

          <Link
            to="/sync"
            className="apl-glass apl-stat"
          >
            <div className="flex items-center justify-between text-xs text-ink-muted font-medium">
              <span>Continuidad y Respaldo</span>
              <RefreshCw size={14} className={isOnline ? 'text-success' : 'text-warning'} />
            </div>
            <p className="text-xl font-bold text-ink mt-1 nums">
              {stats ? (stats.pendingSync === 0 ? 'Al día' : `${stats.pendingSync} en cola`) : '—'}
            </p>
            <p className="text-[11px] text-ink-muted mt-0.5">
              {isOnline ? 'Enlazado con servidor de sucursales' : 'Respaldo local activo en este equipo'}
            </p>
          </Link>
        </section>

        {/* Barra de Búsqueda y Filtros de Área */}
        <section className="apl-glass apl-panel space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-bold text-ink tracking-tight">Módulos del Sistema</h1>
              <p className="text-xs text-ink-muted">
                Selecciona un módulo operativo o filtra por nombre o atajo de teclado.
              </p>
            </div>

            <div className="w-full sm:w-80 relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <input
                ref={searchInputRef}
                id="launcher-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar módulo o función…"
                className="apl-search w-full pl-9 pr-16 placeholder:text-ink-muted outline-none"
              />
              <div className="absolute inset-y-0 right-2 flex items-center">
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    title="Limpiar búsqueda"
                    aria-label="Limpiar búsqueda"
                    className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                ) : (
                  <kbd className="apl-kbd px-1.5 py-0.5 font-medium">
                    Ctrl+K
                  </kbd>
                )}
              </div>
            </div>
          </div>

          {!searchQuery ? (
            <div className="apl-seg" role="tablist" aria-label="Filtrar módulos por área">
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-active={active}
                    onClick={() => setSelectedCategory(cat.id)}
                    className="apl-pill"
                  >
                    {cat.label}
                  </button>
                )
              })}
            </div>
          ) : null}
        </section>

        {/* Directorio Estructurado de Módulos Empresariales */}
        <section aria-label="Directorio de módulos">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredPrimary.map((mod) => {
              const Icon = mod.icon
              const badge = stats && mod.badgeText ? mod.badgeText(stats) : null

              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => triggerModule(mod)}
                  className="apl-glass apl-card group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="apl-icon" data-tone={categoryTone[mod.category] || 'blue'}>
                        <Icon size={22} />
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {badge ? (
                          <span className="apl-chip nums" data-tone={badge.tone}>
                            {badge.text}
                          </span>
                        ) : null}
                        {mod.shortcut ? (
                          <kbd className="apl-chip apl-chip-key">{mod.shortcut}</kbd>
                        ) : null}
                      </div>
                    </div>

                    <h2 className="apl-title">{mod.title}</h2>
                    <p className="apl-desc line-clamp-2">{mod.subtitle}</p>
                  </div>

                  <span className="apl-link">
                    {mod.category}
                    <ChevronRight size={14} />
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Resultados adicionales en submódulos */}
        {matchingSubmodules.length > 0 ? (
          <section className="apl-glass apl-extra">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2.5">
              Accesos directos adicionales para &ldquo;{searchQuery}&rdquo;
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {matchingSubmodules.map((m) => {
                const Icon = m.icon
                return (
                  <Link
                    key={m.to}
                    to={m.to}
                    className="flex items-center justify-between p-2.5 rounded-md bg-surface-muted hover:bg-brand-soft text-xs font-medium text-ink hover:text-brand-700 dark:hover:text-brand-300 border border-line transition-colors"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Icon size={14} className="text-brand-600 dark:text-brand-400 shrink-0" />
                      <span className="truncate">{m.label}</span>
                    </div>
                    <ChevronRight size={14} className="opacity-50 shrink-0" />
                  </Link>
                )
              })}
            </div>
          </section>
        ) : null}
      </main>

      {/* Pie de Página Corporativo con Datos Reales */}
      <footer className="apl-footer w-full px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] nums">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
            aria-hidden="true"
          />
          <span className="font-semibold text-ink-soft">{companyBrand.companyName}</span>
          <span>·</span>
          <span>Sucursal: {activeWarehouse || 'Almacén Principal'}</span>
        </div>

        <div className="flex items-center gap-3">
          <span>
            Atajos: <strong className="text-ink-soft font-mono">Ctrl+K</strong> Buscar ·{' '}
            <strong className="text-ink-soft font-mono">Ctrl+Espacio</strong> Asistente ·{' '}
            <strong className="text-ink-soft font-mono">F1</strong> Manual
          </span>
          <span className="hidden md:inline">·</span>
          <span className="hidden md:inline font-mono">{stationName}</span>
          <span>·</span>
          <span className="font-mono">v0.3.6</span>
        </div>
      </footer>

      <Suspense fallback={null}>
        <OmniAssistantDock />
      </Suspense>
    </div>
  )
}
