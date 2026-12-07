import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink as RouterNavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  DownloadCloud,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Sun,
  Warehouse,
  Wifi,
  WifiOff
} from 'lucide-react'
import { useAuth } from './AuthProvider'
import { NAV_ITEMS } from './navigation'
import { WORKSPACES, WORKSPACE_ORDER, workspaceForPath, accentForPath, type WorkspaceId } from './workspaces'
import { useFunctionShortcuts } from '../hooks/useFunctionShortcuts'
import { ROLES } from '@shared/auth/permissions'
import { getActiveWarehouse, TENANT_ID } from '../lib/helpers'
import { OmniAssistantDock } from '../components/assistant/OmniAssistantDock'
import { ContextualHelpModal } from '../components/help/ContextualHelpModal'
import { ScreenOnboardingTour } from '../components/help/ScreenOnboardingTour'
import { findScreenTour } from '../components/help/tour-data'
import { CommandPalette } from '../components/navigation/CommandPalette'
import { useTheme } from '../hooks/useTheme'

const SIDEBAR_STORAGE_KEY = 'omnicanal.sidebarCollapsed'

export function AppLayout() {
  const { session, can, logout, isSuperAdmin, hasModule } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()

  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
  )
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
  const [userCollapsedPref, setUserCollapsedPref] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  const workspaceId = workspaceForPath(location.pathname)
  const onboardingTour = useMemo(() => findScreenTour(location.pathname), [location.pathname])
  const [openGroups, setOpenGroups] = useState<Record<WorkspaceId, boolean>>(() => ({
    pos: true,
    inventory: true,
    commercial: false,
    production: false,
    logistics: false,
    laundry: false,
    checador: false,
    system: false
  }))

  // Asegurar que el grupo del área activa esté desplegado en el sidebar
  useEffect(() => {
    setOpenGroups((prev) => (prev[workspaceId] ? prev : { ...prev, [workspaceId]: true }))
  }, [workspaceId])

  // En Mostrador POS colapsar automáticamente a modo iconos si el usuario no lo ha forzado en sesión
  const [posManualOverride, setPosManualOverride] = useState<boolean | null>(null)
  useEffect(() => {
    if (!location.pathname.startsWith('/pos')) {
      setPosManualOverride(null)
    }
  }, [location.pathname])

  const collapsed = location.pathname.startsWith('/pos')
    ? (posManualOverride ?? true)
    : userCollapsedPref

  function toggleSidebar() {
    if (location.pathname.startsWith('/pos')) {
      setPosManualOverride((prev) => !(prev ?? true))
      return
    }
    setUserCollapsedPref((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0')
      } catch {}
      return next
    })
  }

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

  // Atajos globales del contenedor: Ctrl+K (Paleta de comandos) y Ctrl+B (Alternar Sidebar)
  useEffect(() => {
    function onGlobalKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setPaletteOpen((v) => !v)
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [location.pathname])

  useFunctionShortcuts({ can })

  const currentWorkspace = WORKSPACES[workspaceId]
  const activeWarehouse = getActiveWarehouse()

  const groupedSections = useMemo(() => {
    return WORKSPACE_ORDER.map((wsId) => {
      const ws = WORKSPACES[wsId]
      const items = NAV_ITEMS.filter((item) => {
        if (item.workspace !== wsId) return false
        const modId = item.to.replace(/^\//, '')
        return can(item.permission) && hasModule(modId)
      })
      return { ws, items }
    }).filter((s) => s.items.length > 0)
  }, [can, hasModule])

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

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }))
    }, 15000)
    return () => window.clearInterval(id)
  }, [])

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

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* SIDEBAR LATERAL EMPRESARIAL COLAPSABLE */}
        <aside
          data-tour="global-sidebar"
          aria-label="Navegación principal del sistema"
          className={`apple-sidebar bg-slate-900/65 text-slate-200 border-r border-white/5 backdrop-blur-xl backdrop-saturate-150 flex flex-col shrink-0 transition-[width] duration-200 ${
            collapsed ? 'w-14' : 'w-56'
          }`}
        >
          {/* Marca e Interruptor de Colapso */}
          <div className="apple-sidebar-header h-11 px-2.5 border-b border-white/5 flex items-center justify-between gap-2 shrink-0">
            {!collapsed ? (
              <button
                type="button"
                onClick={() => navigate('/')}
                title="Ir a Consola Central"
                className="apple-sidebar-brand flex items-center gap-2 min-w-0 text-left font-sans hover:opacity-90 cursor-pointer"
              >
                {companyBrand.logoDataUrl ? (
                  <img
                    src={companyBrand.logoDataUrl}
                    alt={companyBrand.companyName}
                    className="h-6 w-6 rounded bg-white object-contain p-0.5 shrink-0"
                  />
                ) : (
                  <span className="h-6 w-6 rounded bg-brand-600 text-white flex items-center justify-center shrink-0">
                    <Store size={13} />
                  </span>
                )}
                <span className="text-xs font-bold text-white truncate">
                  {companyBrand.companyName}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={toggleSidebar}
              title={collapsed ? 'Expandir menú lateral (Ctrl+B)' : 'Contraer menú lateral (Ctrl+B)'}
              aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
              className={`apple-sidebar-toggle p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-all duration-200 cursor-pointer ${
                collapsed ? 'mx-auto' : 'shrink-0'
              }`}
            >
              {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
          </div>

          {/* Accesos Globales: Consola Central + Buscador Ctrl+K */}
          <div className="apple-sidebar-quick p-2 border-b border-white/5 space-y-1 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              title="Consola Central de Operaciones"
              className={`w-full flex items-center gap-2.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-white/5 transition-all duration-200 cursor-pointer ${
                collapsed ? 'justify-center h-8' : 'px-2.5 h-8'
              }`}
            >
              <LayoutGrid size={15} className="text-blue-400 shrink-0" />
              {!collapsed ? <span className="truncate">Consola Central</span> : null}
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Ir a módulo o buscar producto (Ctrl+K)"
              className={`apple-sidebar-search w-full flex items-center justify-between gap-2 rounded-full text-xs bg-black/25 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-all duration-200 cursor-pointer ${
                collapsed ? 'justify-center h-8' : 'px-2.5 h-8'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Search size={14} className="text-slate-400 shrink-0" />
                {!collapsed ? <span className="truncate text-[11px]">Ir a…</span> : null}
              </span>
              {!collapsed ? (
                <kbd className="apple-sidebar-shortcut text-[10px] font-mono text-slate-300 bg-white/10 px-1.5 py-0.5 rounded-full border border-white/10">
                  Ctrl+K
                </kbd>
              ) : null}
            </button>

            {isSuperAdmin ? (
              <RouterNavLink
                to="/licenses"
                title="Empresas y Licencias"
                className={({ isActive }) =>
                  `w-full flex items-center gap-2.5 rounded-xl text-xs font-medium transition-all duration-200 ${
                    collapsed ? 'justify-center h-8' : 'px-2.5 h-8'
                  } ${
                    isActive
                      ? 'bg-gradient-to-r from-blue-500 to-blue-600 text-white font-semibold shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`
                }
              >
                <KeyRound size={14} className="shrink-0" />
                {!collapsed ? <span className="truncate">Empresas y Licencias</span> : null}
              </RouterNavLink>
            ) : null}
          </div>

          {/* Árbol de Navegación por Áreas Operativas */}
          <nav className="apple-sidebar-nav flex-1 overflow-y-auto py-2 px-2 space-y-2">
            {groupedSections.map(({ ws, items }) => {
              const isOpen = openGroups[ws.id]
              return (
                <div key={ws.id}>
                  {!collapsed ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpenGroups((prev) => ({ ...prev, [ws.id]: !prev[ws.id] }))
                      }
                      className="apple-sidebar-section w-full flex items-center justify-between px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-400 hover:text-slate-200 transition-all duration-200 cursor-pointer"
                    >
                      <span className="truncate">{ws.shortName}</span>
                      {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    </button>
                  ) : (
                    <div className="h-px bg-white/5 my-1.5 mx-1" aria-hidden="true" />
                  )}

                  {collapsed || isOpen ? (
                    <div className="space-y-0.5 mt-0.5">
                      {items.map((item) => {
                        const Icon = item.icon
                        return (
                          <RouterNavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            title={`${item.fullLabel}${item.shortcut ? ` (${item.shortcut})` : ''}`}
                            className={({ isActive }) =>
                              [
                                'apple-sidebar-link flex items-center rounded-xl text-xs transition-all duration-200',
                                collapsed ? 'justify-center h-8 w-full' : 'justify-between gap-2 px-2.5 py-1.5',
                                isActive
                                  ? 'bg-gradient-to-r from-blue-500 to-blue-600 text-white font-semibold shadow-sm'
                                  : 'text-slate-300 hover:bg-white/5 hover:text-white font-medium'
                              ].join(' ')
                            }
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Icon size={15} className="shrink-0" aria-hidden="true" />
                              {!collapsed ? <span className="truncate">{item.label}</span> : null}
                            </span>
                            {!collapsed && item.shortcut ? (
                              <kbd className="apple-sidebar-shortcut text-[9px] font-mono text-slate-300 bg-white/10 px-1.5 py-0.5 rounded-full border border-white/10 opacity-90 shrink-0">
                                {item.shortcut}
                              </kbd>
                            ) : null}
                          </RouterNavLink>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </nav>
        </aside>

        {/* COLUMNA DERECHA: CABECERA COMPACTA + CONTENIDO */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Cabecera Superior Esbelta (44px) */}
          <header data-tour="global-topbar" className="apple-topbar h-11 bg-surface border-b border-line px-3.5 flex items-center justify-between gap-3 shrink-0">
            {/* Miga de Pan Contextual */}
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <span className="text-ink-muted font-medium hidden sm:inline truncate">
                {currentWorkspace.shortName}
              </span>
              <ChevronRight size={13} className="text-ink-muted hidden sm:inline shrink-0" />
              <span className="font-semibold text-ink truncate">
                {activeNavItem?.label ||
                  (location.pathname === '/licenses'
                    ? 'Empresas y Licencias'
                    : currentWorkspace.name)}
              </span>
            </div>

            {/* Utilidades Operativas Derechas */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Buscador Global Rápido */}
              <button
                type="button"
                data-tour="global-search"
                onClick={() => setPaletteOpen(true)}
                title="Buscar módulo, SKU o acción (Ctrl+K)"
                className="hidden md:inline-flex items-center gap-2 h-7 px-2.5 rounded-md bg-surface-sunken hover:bg-surface-muted border border-line text-xs text-ink-soft hover:text-ink transition-colors cursor-pointer"
              >
                <Search size={13} className="text-ink-muted" />
                <span>Buscar o ir a…</span>
                <kbd className="text-[10px] font-mono text-ink-muted bg-surface px-1 rounded border border-line">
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
            <strong className="text-slate-300 font-mono">Ctrl+K</strong> Ir a… ·{' '}
            <strong className="text-slate-300 font-mono">Ctrl+B</strong> Menú ·{' '}
            <strong className="text-slate-300 font-mono">Ctrl+Espacio</strong> Asistente
          </span>
          <span className="text-slate-700 hidden lg:inline">|</span>
          <span className="inline-flex items-center gap-1 text-slate-300 font-mono">
            <ShieldCheck size={11} className="text-blue-400" aria-hidden="true" />
            {clock}
          </span>
        </div>
      </footer>

      <OmniAssistantDock />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ContextualHelpModal
        open={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
        pathname={location.pathname}
      />
      <ScreenOnboardingTour
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        steps={onboardingTour.steps}
        routeKey={onboardingTour.key}
      />
    </div>
  )
}
