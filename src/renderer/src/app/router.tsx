import {
  createBrowserRouter,
  createHashRouter,
  isRouteErrorResponse,
  Navigate,
  useNavigate,
  useRouteError
} from 'react-router-dom'
import { lazy, Suspense, type ComponentType, type ReactElement } from 'react'
import { AlertTriangle, Home as HomeIcon, RefreshCw } from 'lucide-react'
import { AppLayout } from './AppLayout'
import { RequireAuth, RequirePermission } from './guards'
import { LoginPage } from '../pages/LoginPage'
import { LauncherPage } from '../pages/LauncherPage'
import type { Permission } from '@shared/auth/permissions'

function lazyPage<TModule extends Record<string, any>, TKey extends keyof TModule>(
  loader: () => Promise<TModule>,
  exportName: TKey
) {
  return lazy(async () => {
    const mod = await loader()
    return { default: mod[exportName] as ComponentType<any> }
  })
}

const Home = lazyPage(() => import('../pages/Home'), 'Home')
const InventoryPage = lazyPage(() => import('../pages/InventoryPage'), 'InventoryPage')
const PosPage = lazyPage(() => import('../pages/PosPage'), 'PosPage')
const SalesPage = lazyPage(() => import('../pages/SalesPage'), 'SalesPage')
const CashPage = lazyPage(() => import('../pages/CashPage'), 'CashPage')
const WarehousesPage = lazyPage(() => import('../pages/WarehousesPage'), 'WarehousesPage')
const TransfersPage = lazyPage(() => import('../pages/TransfersPage'), 'TransfersPage')
const ChannelsPage = lazyPage(() => import('../pages/ChannelsPage'), 'ChannelsPage')
const SyncPage = lazyPage(() => import('../pages/SyncPage'), 'SyncPage')
const ImportPage = lazyPage(() => import('../pages/ImportPage'), 'ImportPage')
const ConfigPage = lazyPage(() => import('../pages/ConfigPage'), 'ConfigPage')
const UsersPage = lazyPage(() => import('../pages/UsersPage'), 'UsersPage')
const CustomersPage = lazyPage(() => import('../pages/CustomersPage'), 'CustomersPage')
const SuppliersPage = lazyPage(() => import('../pages/SuppliersPage'), 'SuppliersPage')
const PurchasesPage = lazyPage(() => import('../pages/PurchasesPage'), 'PurchasesPage')
const ReportsPage = lazyPage(() => import('../pages/ReportsPage'), 'ReportsPage')
const LabelDesignerPage = lazyPage(() => import('../pages/LabelDesignerPage'), 'LabelDesignerPage')
const LaundryPage = lazyPage(() => import('../pages/LaundryPage'), 'LaundryPage')
const LicenseManagerPage = lazyPage(
  () => import('../pages/LicenseManagerPage'),
  'LicenseManagerPage'
)
const ChecadorPage = lazyPage(() => import('../pages/ChecadorPage'), 'ChecadorPage')
const ChecadorVentanaOperativaPage = lazyPage(
  () => import('../pages/ChecadorVentanaOperativaPage'),
  'ChecadorVentanaOperativaPage'
)
const ProductionPage = lazyPage(() => import('../pages/ProductionPage'), 'ProductionPage')
const TechnicalSheetsPage = lazyPage(
  () => import('../pages/TechnicalSheetsPage'),
  'TechnicalSheetsPage'
)
const TanneryPage = lazyPage(() => import('../pages/TanneryPage'), 'TanneryPage')
const HrPage = lazyPage(() => import('../pages/HrPage'), 'HrPage')
const AuditLogsPage = lazyPage(() => import('../pages/AuditLogsPage'), 'AuditLogsPage')
const AdminDashboardPage = lazyPage(
  () => import('../pages/AdminDashboardPage'),
  'AdminDashboardPage'
)
const TicketsPage = lazyPage(() => import('../pages/TicketsPage'), 'TicketsPage')
const HelpCenterPage = lazyPage(() => import('../pages/HelpCenterPage'), 'HelpCenterPage')
const ExcelViewerStandalonePage = lazyPage(
  () => import('../pages/ExcelViewerStandalonePage'),
  'ExcelViewerStandalonePage'
)

function ModuleChunkFallback() {
  return (
    <div className="flex items-center justify-center min-h-[240px] p-8 text-ink-muted text-xs font-medium">
      <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-line bg-surface shadow-sm">
        <RefreshCw size={14} className="animate-spin text-brand-600" />
        <span>Cargando módulo...</span>
      </div>
    </div>
  )
}

const withSuspense = (element: ReactElement) => (
  <Suspense fallback={<ModuleChunkFallback />}>{element}</Suspense>
)

function RouteErrorBoundary() {
  const error = useRouteError()
  const navigate = useNavigate()

  let title = 'Se produjo un inconveniente al cargar esta vista'
  let detail =
    'Si acabas de actualizar el sistema o cambiar de módulo, puedes recargar la vista o volver al Launcher principal sin perder tus datos locales.'

  if (isRouteErrorResponse(error)) {
    title = `Error ${error.status}: ${error.statusText || 'Ruta no disponible'}`
    detail = typeof error.data === 'string' ? error.data : detail
  } else if (error instanceof Error) {
    detail = error.message
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-sunken p-6 text-ink">
      <div className="max-w-lg w-full bg-surface border border-line rounded-xl shadow-lg p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
            <AlertTriangle size={22} />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
              Protección de Interfaz Activa
            </span>
            <h2 className="text-base font-bold text-ink mt-1">{title}</h2>
            <p className="text-xs text-ink-muted mt-1 leading-relaxed">
              Tus datos en SQLite WAL local y la sincronización con el Servidor Propio están seguros.
            </p>
          </div>
        </div>

        {detail ? (
          <div className="p-3 rounded-lg bg-surface-muted border border-line text-[11px] font-mono text-ink-soft break-words max-h-36 overflow-auto">
            {detail}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-line bg-surface hover:bg-surface-muted text-ink cursor-pointer"
          >
            <HomeIcon size={13} />
            Ir al Launcher
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white cursor-pointer"
          >
            <RefreshCw size={13} />
            Recargar Módulo
          </button>
        </div>
      </div>
    </div>
  )
}

const guard = (permission: Permission, element: ReactElement) => (
  <RequirePermission permission={permission}>{withSuspense(element)}</RequirePermission>
)

const createAppRouter =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' || '__TAURI_INTERNALS__' in window)
    ? createHashRouter
    : createBrowserRouter

export const router = createAppRouter([
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <RouteErrorBoundary />
  },
  {
    path: '/licenses',
    element: <RequireAuth>{withSuspense(<LicenseManagerPage />)}</RequireAuth>,
    errorElement: <RouteErrorBoundary />
  },
  {
    path: '/checador-ventana',
    element: <RequireAuth>{withSuspense(<ChecadorVentanaOperativaPage />)}</RequireAuth>,
    errorElement: <RouteErrorBoundary />
  },
  {
    path: '/excel-viewer',
    element: <RequireAuth>{withSuspense(<ExcelViewerStandalonePage />)}</RequireAuth>,
    errorElement: <RouteErrorBoundary />
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <LauncherPage />
      </RequireAuth>
    ),
    errorElement: <RouteErrorBoundary />
  },
  {
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: 'home', element: guard('home.view', <Home />), errorElement: <RouteErrorBoundary /> },
      { path: 'pos', element: guard('pos.view', <PosPage />), errorElement: <RouteErrorBoundary /> },
      {
        path: 'inventory',
        element: guard('inventory.view', <InventoryPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'label-designer',
        element: guard('inventory.view', <LabelDesignerPage />),
        errorElement: <RouteErrorBoundary />
      },
      { path: 'sales', element: guard('sales.view', <SalesPage />), errorElement: <RouteErrorBoundary /> },
      { path: 'cash', element: guard('cash.view', <CashPage />), errorElement: <RouteErrorBoundary /> },
      {
        path: 'warehouses',
        element: guard('warehouses.view', <WarehousesPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'transfers',
        element: guard('transfers.view', <TransfersPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'channels',
        element: guard('channels.view', <ChannelsPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'import',
        element: guard('import.view', <ImportPage />),
        errorElement: <RouteErrorBoundary />
      },
      { path: 'sync', element: guard('sync.view', <SyncPage />), errorElement: <RouteErrorBoundary /> },
      {
        path: 'config',
        element: guard('config.view', <ConfigPage />),
        errorElement: <RouteErrorBoundary />
      },
      { path: 'users', element: guard('users.view', <UsersPage />), errorElement: <RouteErrorBoundary /> },
      {
        path: 'customers',
        element: guard('customers.view', <CustomersPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'suppliers',
        element: guard('suppliers.view', <SuppliersPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'purchases',
        element: guard('purchases.view', <PurchasesPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'production',
        element: guard('production.view', <ProductionPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'technical-sheets',
        element: guard('production.view', <TechnicalSheetsPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'tannery',
        element: guard('tannery.view', <TanneryPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'audit',
        element: guard('audit.view', <AuditLogsPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'admin-dashboard',
        element: guard('admin_dashboard.view', <AdminDashboardPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'reports',
        element: guard('reports.view', <ReportsPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'laundry',
        element: guard('laundry.view', <LaundryPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'checador',
        element: guard('biometrics.view', <ChecadorPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'hr',
        element: guard('hr.view', <HrPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'tickets',
        element: guard('tickets.create', <TicketsPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'help',
        element: withSuspense(<HelpCenterPage />),
        errorElement: <RouteErrorBoundary />
      },
      {
        path: 'licenses',
        element: withSuspense(<LicenseManagerPage />),
        errorElement: <RouteErrorBoundary />
      },
      { path: '*', element: <Navigate to="/" replace /> }
    ]
  }
])
