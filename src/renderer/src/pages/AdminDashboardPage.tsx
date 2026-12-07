import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Factory,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Users,
  Wifi,
  WifiOff
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { TENANT_ID, errMessage, fmtDate, money } from '../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Modal,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR
} from '../components/ui'
import type { AdminMultiTenantDashboardResult, TenantOverviewItem } from '@shared/types/pos-api'

export function AdminDashboardPage() {
  const { session, isSuperAdmin } = useAuth()
  const isAuthorized = isSuperAdmin || session?.user?.role === 'admin'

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

  const filteredTenants = (data?.tenants || []).filter((t) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.toLowerCase()
    return (
      t.name.toLowerCase().includes(q) ||
      (t.legalName && t.legalName.toLowerCase().includes(q)) ||
      t.tenantId.toLowerCase().includes(q)
    )
  })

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
          tone={notice.type === 'ok' ? 'success' : 'critical'}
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
            <div className="text-xl font-bold text-indigo-600 mt-1">{data?.totals.activeTenants || 0}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">de {data?.totals.totalTenants || 0} registradas</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Ventas Hoy (Global)</div>
            <div className="text-xl font-bold text-emerald-600 mt-1">{money(data?.totals.salesTodayTotal || 0)}</div>
            <div className="text-[10px] text-emerald-500 mt-0.5">Cobrado en mostrador</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Ventas del Mes</div>
            <div className="text-xl font-bold text-ink mt-1">{money(data?.totals.salesMonthTotal || 0)}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">Facturación mensual</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Tenería / Curtido</div>
            <div className="text-xl font-bold text-orange-600 mt-1">{data?.totals.tanneryWipBatches || 0} Lotes</div>
            <div className="text-[10px] text-orange-500 mt-0.5">
              {(data?.totals.tanneryFinishedDm2 || 0).toLocaleString()} dm² piel
            </div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Plantilla RRHH</div>
            <div className="text-xl font-bold text-purple-600 mt-1">{data?.totals.totalEmployees || 0}</div>
            <div className="text-[10px] text-purple-500 mt-0.5">Colaboradores activos</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Cola de Sincronía</div>
            <div className="text-xl font-bold text-sky-600 mt-1">{data?.totals.pendingSyncItems || 0}</div>
            <div className="text-[10px] text-sky-500 mt-0.5">Registros pendientes</div>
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
            placeholder="Buscar empresa por nombre o razón social..."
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
            <CardHeader className="py-3 bg-surface-muted border-b border-line flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">
                  {t.name.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-ink">{t.name}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-surface-sunken text-ink-soft border border-line">
                      {t.tenantId}
                    </span>
                    <Badge tone={t.status === 'active' ? 'success' : 'warning'}>
                      {t.status.toUpperCase()}
                    </Badge>
                  </div>
                  {t.legalName && (
                    <span className="text-[11px] text-ink-muted block">{t.legalName}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs">
                <div className="text-right">
                  <span className="text-ink-muted text-[10px] block">LICENCIA / PLAN</span>
                  <span className="font-semibold text-ink uppercase">{t.planType || 'Estándar'}</span>
                </div>
                <div className="text-right">
                  <span className="text-ink-muted text-[10px] block">VENCE</span>
                  <span className="font-mono text-ink-soft">
                    {t.expiresAt ? fmtDate(t.expiresAt).split(' ')[0] : 'Permanente'}
                  </span>
                </div>
              </div>
            </CardHeader>

            <CardBody className="p-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                {/* Ventas */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <ShoppingCart size={13} className="text-emerald-600" />
                    <span>VENTAS & CAJA</span>
                  </div>
                  <div className="text-sm font-bold font-mono text-emerald-600">
                    {money(t.salesToday)} <span className="text-[10px] font-normal text-ink-muted">hoy</span>
                  </div>
                  <div className="text-xs text-ink-soft font-mono">
                    {money(t.salesMonth)} <span className="text-[10px] text-ink-muted">mes</span>
                  </div>
                </div>

                {/* Calzado & Insumos */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Boxes size={13} className="text-sky-600" />
                    <span>CATÁLOGO & STOCK</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.productsCount} <span className="text-[10px] font-normal text-ink-muted">modelos</span>
                  </div>
                  <div className="text-xs text-amber-600 font-semibold">
                    {t.lowStockCount > 0 ? `⚠️ ${t.lowStockCount} con stock bajo` : 'Stock saludable'}
                  </div>
                </div>

                {/* Producción de Calzado */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Factory size={13} className="text-orange-600" />
                    <span>PLANTA CALZADO</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.activeProductionOrders} <span className="text-[10px] font-normal text-ink-muted">órdenes OP</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    {t.scheduledPairs.toLocaleString()} pares programados
                  </div>
                </div>

                {/* Tenería & Pieles */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <FlaskConical size={13} className="text-orange-600" />
                    <span>TENERÍA & CURTIDO</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.tanneryWipBatches} <span className="text-[10px] font-normal text-ink-muted">lotes proceso</span>
                  </div>
                  <div className="text-xs text-emerald-600 font-bold font-mono">
                    {t.tanneryFinishedDm2.toLocaleString()} dm² piel
                  </div>
                </div>

                {/* RRHH & Checador */}
                <div className="p-3 rounded-lg bg-surface-sunken border border-line space-y-1">
                  <div className="flex items-center gap-1.5 text-ink-muted text-[11px] font-bold">
                    <Users size={13} className="text-purple-600" />
                    <span>RRHH & CHECADOR</span>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {t.employeesCount} <span className="text-[10px] font-normal text-ink-muted">empleados</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    {t.syncPending > 0 ? (
                      <span className="text-amber-600 font-semibold">
                        {t.syncPending} sync pendiente
                      </span>
                    ) : (
                      <span className="text-emerald-600 font-semibold">En sincronía nube</span>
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
