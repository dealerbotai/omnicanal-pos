import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  ChevronRight,
  Compass,
  DownloadCloud,
  HelpCircle,
  LayoutGrid,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Warehouse,
  Wifi,
  WifiOff
} from 'lucide-react'
import { useAuth } from './AuthProvider'
import { NAV_ITEMS } from './navigation'
import { WORKSPACES, workspaceForPath, accentForPath } from './workspaces'
import { useFunctionShortcuts } from '../hooks/useFunctionShortcuts'
import { ROLES } from '@shared/auth/permissions'
import { getActiveWarehouse, TENANT_ID } from '../lib/helpers'
import { findScreenTour } from '../components/help/tour-data'
import { ContextualHelpModal } from '../components/help/ContextualHelpModal'
import { TrafficLights } from '../components/ui/TrafficLights'
import mainLogoMark from '../assets/logolimpio-mark.webp'
import { useTheme } from '../hooks/useTheme'

const OmniAssistantDock = lazy(() =>
  import('../components/assistant/OmniAssistantDock').then((m) => ({
    default: m.OmniAssistantDock
  }))
)
const ScreenOnboardingTour = lazy(() =>
  import('../components/help/ScreenOnboardingTour').then((m) => ({
    default: m.ScreenOnboardingTour
  }))
)
const CommandPalette = lazy(() =>
  import('../components/navigation/CommandPalette').then((m) => ({
    default: m.CommandPalette
  }))
)

function FooterClock() {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
  )

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }))
    }, 15000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <span className="inline-flex items-center gap-1 text-slate-300 font-mono">
      <ShieldCheck size={11} className="text-blue-400" aria-hidden="true" />
      {clock}
    </span>
  )
}

export function AppLayout() {
  const { session, can, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)
  const [updaterInfo, setUpdaterInfo] = useState<{
    status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error'
    version?: string
    percent?: number
    message?: string
  }>({ status: 'idle' })
  const [helpModalOpen, setHelpModalOpen] = useState(false)
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const workspaceId = workspaceForPath(location.pathname)
  const onboardingTour = useMemo(() => findScreenTour(location.pathname), [location.pathname])

  const [companyBrand, setCompanyBrand] = useState<{
    companyName: string
    logoDataUrl: string | null
  }>({ companyName: 'Omnicanal ERP', logoDataUrl: null })

  useEffect(() => {
    const tid = session?.tenantId || TENANT_ID
    const loadBrand = () => {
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
    }
    loadBrand()
    window.addEventListener('company-config:updated', loadBrand)
    return () => window.removeEventListener('company-config:updated', loadBrand)
  }, [session?.tenantId])

  useEffect(() => {
    const cleanupNet = window.posApi?.on?.('pos:network:status', (_e, data: any) => {
      setIsOnline(Boolean(data?.isOnline))
    })
    const cleanupUpdater = window.posApi?.on?.('pos:updater:status', (_e, data: any) => {
      setUpdaterInfo(data)
    })

    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)

    return () => {
      cleanupNet?.()
      cleanupUpdater?.()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // Atajo global del contenedor: Ctrl+K (Paleta de comandos para cargar módulos)
  useEffect(() => {
    function onGlobalKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [])

  useFunctionShortcuts({ can })

  const currentWorkspace = WORKSPACES[workspaceId]
  const activeWarehouse = getActiveWarehouse()

  const activeNavItem = useMemo(
    () =>
      NAV_ITEMS.find(
        (n) => location.pathname === n.to || location.pathname.startsWith(`${n.to}/`)
      ),
    [location.pathname]
  )

  const lastLoggedPathRef = useRef<string>('')
  const lastLoggedTimeRef = useRef<number>(0)

  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: 0 })

    const now = Date.now()
    const currentPath = location.pathname
    // Evitar sobrecargar IPC/SQLite con registros repetitivos de navegación en menos de 60 segundos
    if (lastLoggedPathRef.current === currentPath && now - lastLoggedTimeRef.current < 60000) {
      return
    }
    lastLoggedPathRef.current = currentPath
    lastLoggedTimeRef.current = now

    const matchingNav = NAV_ITEMS.find((n) => n.to === currentPath)
    const moduleName = matchingNav?.workspace || currentPath.replace(/^\//, '') || 'launcher'
    const moduleLabel =
      currentPath === '/'
        ? 'Consola Central (Launcher)'
        : matchingNav?.label || matchingNav?.fullLabel || currentPath

    if (session?.tenantId && window.posApi?.audit?.record) {
      window.posApi.audit
        .record({
          tenantId: session.tenantId,
          userId: session.userId,
          username: session.username || session.displayName || 'usuario',
          userRole: session.role || 'cajero',
          action: 'ACCESO_MODULO',
          module: moduleName,
          severity: 'INFO',
          entityType: 'navigation',
          entityId: currentPath,
          description: `Acceso al módulo: ${moduleLabel} (${currentPath})`,
          details: { path: currentPath, search: location.search },
          status: 'success'
        })
        .catch(() => {})
    }
  }, [
    location.pathname,
    location.search,
    session?.tenantId,
    session?.username,
    session?.role,
    session?.userId,
    session?.displayName
  ])

  async function onLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div
      className="apple-workspace flex flex-col h-screen bg-surface-sunken text-ink select-none overflow-hidden"
      data-accent={accentForPath(location.pathname)}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-3 focus:py-1.5 focus:rounded-md focus:bg-brand-600 focus:text-white focus:text-xs focus:font-semibold focus:shadow-pop"
      >
        Saltar al contenido principal
      </a>

      <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
        {/* Cabecera Superior Esbelta (44px) */}
        <header data-tour="global-topbar" data-window-drag="true" className="apple-topbar h-11 bg-surface border-b border-line px-3.5 flex items-center justify-between gap-3 shrink-0">
          {/* Semáforo de ventana + Regreso al Launcher + Miga de Pan Contextual */}
          <div className="flex items-center gap-2 min-w-0">
          <TrafficLights className="mr-1" />
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <button
              type="button"
              data-tour="global-launcher"
              onClick={() => navigate('/')}
              title="Volver a la Consola Central (Launcher)"
              aria-label="Volver al Launcher de módulos"
              className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md bg-surface-sunken hover:bg-surface-muted border border-line text-ink hover:text-brand-600 font-semibold transition-colors cursor-pointer shrink-0"
            >
              {companyBrand.logoDataUrl ? (
                <img
                  src={companyBrand.logoDataUrl}
                  alt={companyBrand.companyName}
                  className="h-4 w-4 rounded bg-white object-contain shrink-0"
                />
              ) : (
                <img
                  src={mainLogoMark}
                  alt="Omnicanal POS"
                  className="h-4 w-4 object-contain shrink-0"
                />
              )}
              <LayoutGrid size={13} className="text-brand-600 dark:text-brand-400 shrink-0" />
              <span className="hidden sm:inline">Launcher</span>
            </button>

            <span className="h-4 w-px bg-line hidden sm:inline-block shrink-0" aria-hidden="true" />

            <span className="text-ink-muted font-medium hidden md:inline truncate">
              {currentWorkspace.shortName}
            </span>
            <ChevronRight size={13} className="text-ink-muted hidden md:inline shrink-0" />
            <span className="font-semibold text-ink truncate">
              {activeNavItem?.label ||
                (location.pathname === '/licenses'
                  ? 'Empresas y Licencias'
                  : currentWorkspace.name)}
            </span>
          </div>
          </div>

          {/* Utilidades Operativas Derechas */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Buscador Global Rápido */}
            <button
              type="button"
              data-tour="global-search"
              onClick={() => setPaletteOpen(true)}
              title="Cargar módulo, buscar SKU o acción (Ctrl+K)"
              className="inline-flex items-center gap-2 h-7 px-2.5 rounded-md bg-surface-sunken hover:bg-surface-muted border border-line text-xs text-ink-soft hover:text-ink transition-colors cursor-pointer"
            >
              <Search size={13} className="text-ink-muted" />
              <span className="hidden sm:inline">Ir a módulo…</span>
              <kbd className="hidden sm:inline text-[10px] font-mono text-ink-muted bg-surface px-1 rounded border border-line">
                Ctrl+K
              </kbd>
            </button>

              {/* Sucursal Activa */}
              <div data-tour="global-warehouse" className="hidden lg:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-surface-muted border border-line text-[11px] text-ink-soft">
                <Warehouse size={12} className="text-brand-600 dark:text-brand-400" />
                <span className="font-medium text-ink truncate max-w-[140px]">
                  {activeWarehouse || 'Almacén Principal'}
                </span>
              </div>

              {/* Estado de Red en Lenguaje de Negocio */}
              <div
                data-tour="global-network"
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium border select-none ${
                  isOnline
                    ? 'bg-success-soft border-success-line text-success-ink'
                    : 'bg-warning-soft border-warning-line text-warning-ink'
                }`}
                title={
                  isOnline
                    ? 'Conectado con el servidor de sincronización'
                    : 'Operando sin internet · Tus operaciones se guardan de forma segura en este equipo'
                }
              >
                {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
                <span className="hidden sm:inline">{isOnline ? 'Sincronizado' : 'Modo local'}</span>
              </div>

              {/* Actualizador si hay versión lista */}
              {updaterInfo.status === 'available' ||
              updaterInfo.status === 'downloading' ||
              updaterInfo.status === 'downloaded' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (updaterInfo.status === 'available') {
                      window.posApi?.updater?.download?.()
                    } else if (updaterInfo.status === 'downloaded') {
                      window.posApi?.updater?.install?.()
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-semibold bg-brand-600 hover:bg-brand-700 text-white transition-colors cursor-pointer"
                  title="Actualización del sistema disponible"
                >
                  {updaterInfo.status === 'downloading' ? (
                    <>
                      <RefreshCw size={12} className="animate-spin" />
                      <span className="nums">{updaterInfo.percent ?? 0}%</span>
                    </>
                  ) : (
                    <>
                      <DownloadCloud size={12} />
                      <span>
                        {updaterInfo.status === 'downloaded'
                          ? 'Aplicar actualización'
                          : `Actualizar ${updaterInfo.version || ''}`}
                      </span>
                    </>
                  )}
                </button>
              ) : null}

              {/* Ayuda y Manual */}
              <button
                type="button"
                data-tour="global-help"
                onClick={() => setHelpModalOpen(true)}
                title="Guía rápida de esta pantalla"
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-ink-soft hover:text-ink hover:bg-surface-muted border border-line transition-colors cursor-pointer"
              >
                <HelpCircle size={13} className="text-brand-600 dark:text-brand-400" />
                <span className="hidden xl:inline text-[11px]">Ayuda</span>
              </button>

              <button
                type="button"
                data-tour="global-onboarding"
                onClick={() => setOnboardingOpen(true)}
                title="Onboarding interactivo de esta pantalla"
                aria-label="Iniciar onboarding interactivo de esta pantalla"
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-ink-soft hover:text-ink hover:bg-surface-muted border border-line transition-colors cursor-pointer"
              >
                <Compass size={13} className="text-cyan-600 dark:text-cyan-400" />
                <span className="hidden xl:inline text-[11px]">Onboarding</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/help')}
                title="Manual Operativo Completo (F1)"
                aria-label="Abrir Manual Operativo Completo (F1)"
                className="hidden sm:inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-ink-soft hover:text-ink hover:bg-surface-muted border border-line transition-colors cursor-pointer"
              >
                <BookOpen size={13} aria-hidden="true" />
              </button>

              {/* Tema Claro / Oscuro */}
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
                aria-label="Cambiar tema de color"
                className="inline-flex items-center justify-center h-7 w-7 rounded-md text-ink-soft hover:text-ink hover:bg-surface-muted border border-line transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun size={13} className="text-amber-400" />
                ) : (
                  <Moon size={13} />
                )}
              </button>

              {/* Operador y Cierre de Sesión */}
              <div className="flex items-center gap-2 pl-2 border-l border-line">
                <div className="text-right leading-tight hidden md:block">
                  <p className="text-xs font-semibold text-ink truncate max-w-[130px]">
                    {session?.displayName}
                  </p>
                  <p className="text-[10px] text-ink-muted">
                    {session ? ROLES[session.role].label : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="p-1.5 rounded-md text-ink-muted hover:text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                >
                  <LogOut size={14} />
                </button>
              </div>
            </div>
          </header>

          {/* ÁREA DE TRABAJO PRINCIPAL */}
          <main id="main-content" className="apple-main flex-1 overflow-auto select-text" tabIndex={-1}>
            <div data-tour="page-content" className="w-full px-3 sm:px-5 py-3">
              <Outlet />
            </div>
          </main>
      </div>

      {/* BARRA DE ESTADO INFERIOR EN LENGUAJE DE NEGOCIO */}
      <footer className="apple-statusbar h-6 bg-slate-900 text-slate-400 border-t border-slate-800 px-3.5 flex items-center justify-between text-[11px] shrink-0 nums">
        <div className="flex items-center gap-3 min-w-0 truncate">
          <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
            <span
              className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`}
              aria-hidden="true"
            />
            {isOnline
              ? 'Respaldo local activo · Sincronizado'
              : 'Sin internet · Cambios protegidos en este equipo'}
          </span>
          <span className="text-slate-700 hidden sm:inline">|</span>
          <span className="hidden sm:inline truncate">
            Sucursal: <strong className="text-slate-200 font-semibold">{activeWarehouse}</strong>
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden lg:inline text-slate-400">
            <strong className="text-slate-300 font-mono">Ctrl+K</strong> Cargar módulo ·{' '}
            <strong className="text-slate-300 font-mono">Ctrl+Espacio</strong> Asistente
          </span>
          <span className="text-slate-700 hidden lg:inline">|</span>
          <FooterClock />
        </div>
      </footer>

      <Suspense fallback={null}>
        <OmniAssistantDock />
        {paletteOpen ? (
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        ) : null}
        {onboardingOpen ? (
          <ScreenOnboardingTour
            open={onboardingOpen}
            onClose={() => setOnboardingOpen(false)}
            steps={onboardingTour.steps}
            routeKey={onboardingTour.key}
          />
        ) : null}
      </Suspense>
      {helpModalOpen ? (
        <ContextualHelpModal
          open={helpModalOpen}
          onClose={() => setHelpModalOpen(false)}
          pathname={location.pathname}
        />
      ) : null}
    </div>
  )
}
