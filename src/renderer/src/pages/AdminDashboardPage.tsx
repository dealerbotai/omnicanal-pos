import { useEffect, useState } from 'react'
import {
  Boxes,
  Building2,
  Factory,
  FlaskConical,
  Lock,
  RefreshCw,
  Search,
  ShoppingCart,
  Users
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { errMessage, fmtDate, money } from '../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Input
} from '../components/ui'
import type { AdminMultiTenantDashboardResult } from '@shared/types/pos-api'

export function AdminDashboardPage() {
  const { session, can, isSuperAdmin } = useAuth()
  const isAuthorized = isSuperAdmin || session?.role === 'admin' || can('admin_dashboard.view')

  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<AdminMultiTenantDashboardResult | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  const loadData = async () => {
    if (!isAuthorized) return
    try {
      setLoading(true)
      const res = await window.posApi?.adminDashboard?.getOverview?.()
      if (res) setData(res)
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  if (!isAuthorized) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface border border-rose-200 dark:border-rose-900 rounded-xl p-6 text-center space-y-4 shadow-lg">
          <div className="mx-auto w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950 flex items-center justify-center text-rose-600">
            <Lock size={24} />
          </div>
          <h2 className="text-lg font-bold text-ink">Acceso Exclusivo de Administración</h2>
          <p className="text-xs text-ink-muted leading-relaxed">
            El Panel Gerencial Multi-Empresa consolida información financiera, órdenes de producción y nómina de todas las razones sociales registradas. Requiere rol <strong>superadmin</strong> o <strong>admin</strong>.
          </p>
        </div>
      </div>
    )
  }

  const filteredTenants = (data?.companies || []).filter((t) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      t.companyName.toLowerCase().includes(q) ||
      t.slug.toLowerCase().includes(q) ||
      t.tenantId.toLowerCase().includes(q)
    )
  })

  const summary = data?.globalSummary

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 border border-indigo-200 dark:border-indigo-900">
              <Building2 size={22} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-ink">Panel Gerencial Multi-Empresa</h1>
              <p className="text-xs text-ink-muted">
                Visión ejecutiva del estado operativo, comercial, manufactura de tenería y sincronización de cada razón social.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualizar Métricas
          </Button>
        </div>
      </div>

      {notice && (
        <Alert
          variant={notice.type === 'ok' ? 'success' : 'error'}
          onDismiss={() => setNotice(null)}
        >
          {notice.text}
        </Alert>
      )}

      {/* Global KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Empresas Activas</div>
            <div className="text-xl font-bold text-indigo-600 mt-1">{summary?.activeCompanies || 0}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">de {summary?.totalCompanies || 0} registradas</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Ventas Hoy (Global)</div>
            <div className="text-xl font-bold text-emerald-600 mt-1">{money(summary?.globalSalesToday || 0)}</div>
            <div className="text-[10px] text-emerald-500 mt-0.5">Cobrado en mostrador</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Ventas del Mes</div>
            <div className="text-xl font-bold text-ink mt-1">{money(summary?.globalSalesMonth || 0)}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">Facturación mensual</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Tenería / Curtido</div>
            <div className="text-xl font-bold text-orange-600 mt-1">
              {(summary?.globalLeatherStockDm2 || 0).toLocaleString()} dm²
            </div>
            <div className="text-[10px] text-orange-500 mt-0.5">
              {summary?.globalPendingChemicalApprovals || 0} aprob. pendientes
            </div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Plantilla RRHH</div>
            <div className="text-xl font-bold text-purple-600 mt-1">{summary?.globalActiveEmployees || 0}</div>
            <div className="text-[10px] text-purple-500 mt-0.5">Colaboradores activos</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Calzado & Alertas</div>
            <div className="text-xl font-bold text-sky-600 mt-1">{summary?.globalFootwearInProduction || 0} OP</div>
            <div className="text-[10px] text-sky-500 mt-0.5">
              {summary?.globalSecurityAlerts || 0} alertas hoy
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Filter / Search Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar empresa por nombre o slug..."
            className="pl-9 text-xs"
          />
        </div>
        <div className="text-xs text-ink-muted">
          Mostrando {filteredTenants.length} empresas
        </div>
      </div>

      {/* Tenants Operational Cards */}
      <div className="space-y-4">
        {filteredTenants.map((t) => (
          <Card key={t.tenantId} className="hover:border-indigo-300 dark:hover:border-indigo-800 transition-colors">
            <CardHeader
              className="py-3 bg-surface-muted border-b border-line"
              title={
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">
                    {t.companyName.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-ink">{t.companyName}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-surface-sunken text-ink-soft border border-line">
                      {t.tenantId}
                    </span>
                    <Badge tone={t.licenseStatus === 'active' ? 'success' : 'warning'}>
                      {t.licenseStatus.toUpperCase()}
                    </Badge>
                  </div>
                </div>
              }
              description={t.slug ? `Slug: ${t.slug} · Usuarios activos: ${t.activeUsersCount}` : undefined}
              actions={
                <div className="flex items-center gap-4 text-xs">
                  <div className="text-right">
                    <span className="text-ink-muted text-[10px] block">LICENCIA / PLAN</span>
                    <span className="font-semibold text-ink uppercase">{t.plan || 'Estándar'}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-ink-muted text-[10px] block">VENCE</span>
                    <span className="font-mono text-ink-soft">
                      {t.licenseExpiresAt ? fmtDate(t.licenseExpiresAt).split(' ')[0] : 'Permanente'}
                    </span>
                  </div>
                </div>
              }
            />

            <CardBody className="p-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                {/* Ventas */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <ShoppingCart size={13} className="text-emerald-600" />
                    <span>VENTAS & CAJA</span>
                  </div>
                  <div className="text-sm font-bold font-mono text-emerald-600">
                    {money(t.todaySalesAmount)} <span className="text-[10px] font-normal text-ink-muted">hoy ({t.todaySalesCount})</span>
                  </div>
                  <div className="text-xs text-ink-soft font-mono">
                    {money(t.monthSalesAmount)} <span className="text-[10px] text-ink-muted">mes</span>
                  </div>
                </div>

                {/* Calzado & Insumos */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Boxes size={13} className="text-sky-600" />
                    <span>INVENTARIO</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.totalStockUnits.toLocaleString()} <span className="text-[10px] font-normal text-ink-muted">unidades</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    {t.activeUsersCount} usuarios activos
                  </div>
                </div>

                {/* Producción de Calzado */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Factory size={13} className="text-orange-600" />
                    <span>PLANTA CALZADO</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.activeProductionOrdersCount} <span className="text-[10px] font-normal text-ink-muted">órdenes OP</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    Últ. actividad: {t.lastActivityAt ? fmtDate(t.lastActivityAt).split(' ')[0] : 'N/A'}
                  </div>
                </div>

                {/* Tenería & Pieles */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <FlaskConical size={13} className="text-orange-600" />
                    <span>TENERÍA & CURTIDO</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.tanneryBatchesInProgressCount} <span className="text-[10px] font-normal text-ink-muted">lotes proceso</span>
                  </div>
                  <div className="text-xs text-emerald-600 font-bold font-mono">
                    {t.tanneryAvailableLeatherDm2.toLocaleString()} dm² piel
                  </div>
                </div>

                {/* RRHH & Checador */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Users size={13} className="text-purple-600" />
                    <span>RRHH & CHECADOR</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.activeEmployeesCount} <span className="text-[10px] font-normal text-ink-muted">empleados</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    {t.todayAttendanceCount} checadas hoy ·{' '}
                    {t.securityAlertsCount > 0 ? (
                      <span className="text-amber-600 font-semibold">{t.securityAlertsCount} alertas</span>
                    ) : (
                      <span className="text-emerald-600 font-semibold">Sin alertas</span>
                    )}
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        ))}

        {filteredTenants.length === 0 && (
          <Card>
            <CardBody className="p-8 text-center text-ink-muted text-xs">
              No se encontraron empresas con los criterios ingresados.
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  )
}
