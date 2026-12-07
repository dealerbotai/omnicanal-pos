import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Package,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  SlidersHorizontal,
  Wallet,
  type LucideIcon
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtTime, getActiveWarehouse, money } from '../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusBadge,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TDMoney,
  TH,
  THead,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'

type Stats = {
  products: number
  units: number
  lowStock: number
  salesToday: number
  salesTodayTotal: number
  pendingSync: number
}

const QUICK_LINKS: {
  to: string
  label: string
  hint: string
  shortcut: string
  icon: LucideIcon
  primary?: boolean
}[] = [
  {
    to: '/pos',
    label: 'Terminal Punto de Venta',
    hint: 'Cobro rápido con lector de código de barras y emisión de tickets',
    shortcut: 'F2',
    icon: ShoppingCart,
    primary: true
  },
  {
    to: '/inventory',
    label: 'Kardex e Inventario',
    hint: 'Existencias por talla/color, ajustes físicos e impresión Code-128',
    shortcut: 'F3',
    icon: Boxes
  },
  {
    to: '/sales',
    label: 'Bitácora de Ventas',
    hint: 'Consulta de folios emitidos, reimpresión y cancelaciones',
    shortcut: 'F4',
    icon: ReceiptText
  },
  {
    to: '/cash',
    label: 'Arqueo y Corte de Caja',
    hint: 'Apertura de turno, fondo fijo, efectivo esperado y cierre',
    shortcut: 'F5',
    icon: Wallet
  },
  {
    to: '/reports',
    label: 'Reportes Ejecutivos',
    hint: 'Indicadores financieros, top productos, utilidad e inventario valorizado',
    shortcut: 'REP',
    icon: BarChart3
  },
  {
    to: '/transfers',
    label: 'Traspasos Multialmacén',
    hint: 'Envío y recepción de mercancía en tránsito entre CEDIS y sucursales',
    shortcut: 'F7',
    icon: SlidersHorizontal
  }
]

const RECENT_SALE_GROUP_OPTIONS: TableGroupOption<any>[] = [
  {
    value: 'paymentMethod',
    label: 'Forma de pago',
    key: (s) =>
      s.paymentMethod === 'mixed'
        ? 'Mixto'
        : s.paymentMethod === 'card'
          ? 'Tarjeta'
          : s.paymentMethod === 'transfer'
            ? 'Transferencia'
            : 'Efectivo'
  },
  { value: 'status', label: 'Estado', key: (s) => String(s.status || 'Sin estatus') }
]

export function Home() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [recent, setRecent] = useState<any[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const activeWarehouse = getActiveWarehouse()

  const {
    groupBy: recentGroupBy,
    changeGroupBy: changeRecentGroupBy,
    groupedRows: recentTableRows,
    toggleGroup: toggleRecentGroup
  } = useTableGrouping(recent, RECENT_SALE_GROUP_OPTIONS, (s) => Number(s.totalAmount) || 0)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [s, r] = await Promise.all([
        window.posApi.system.stats({ tenantId: TENANT_ID }),
        window.posApi.sales.listRecent({ tenantId: TENANT_ID, limit: 8 })
      ])
      setStats(s)
      setRecent(r || [])
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  return (
    <div className="p-5 space-y-5">
      <PageHeader
        title="Tablero de Control Operativo"
        subtitle={`Resumen ejecutivo de sucursal (${activeWarehouse}): ventas del turno, existencias e indicadores de sincronización.`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => void load()}
              loading={loading}
            >
              Actualizar
            </Button>
            <Link
              to="/pos"
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-md bg-brand-600 text-white text-xs font-semibold border border-brand-700 shadow-sm hover:bg-brand-700 transition-all"
            >
              <ShoppingCart size={15} aria-hidden="true" />
              Abrir Terminal POS (F2)
            </Link>
          </>
        }
      />

      {error ? (
        <Alert variant="error" onRetry={() => void load()}>
          {error}
        </Alert>
      ) : null}

      {/* KPIs Financieros y de Inventario */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Importe Ventas Hoy"
          value={stats ? money(stats.salesTodayTotal) : undefined}
          subValue={stats ? `${stats.salesToday} folio(s) pagados` : '0 folios'}
          loading={loading}
          icon={ReceiptText}
          accent="brand"
          to="/sales"
        />
        <StatCard
          label="Existencia en Almacén"
          value={stats != null ? String(stats.units) : undefined}
          subValue={stats ? `${stats.products} SKUs registrados` : 'Catálogo'}
          loading={loading}
          icon={Boxes}
          accent={stats && stats.lowStock > 0 ? 'warning' : 'emerald'}
          warning={stats ? stats.lowStock > 0 : false}
          warningText={stats ? `${stats.lowStock} SKU(s) en punto de reorden` : undefined}
          to="/inventory"
        />
        <StatCard
          label="Catálogo Maestro"
          value={stats != null ? String(stats.products) : undefined}
          subValue="Artículos activos en base local"
          loading={loading}
          icon={Package}
          accent="slate"
          to="/inventory"
        />
        <StatCard
          label="Cola de Sincronización"
          value={stats != null ? String(stats.pendingSync) : undefined}
          subValue="Eventos pendientes de réplica"
          loading={loading}
          icon={RefreshCw}
          accent={(stats?.pendingSync ?? 0) > 0 ? 'warning' : 'emerald'}
          warning={(stats?.pendingSync ?? 0) > 0}
          warningText={stats && stats.pendingSync > 0 ? 'Sincronización requerida' : undefined}
          to="/sync"
        />
      </div>

      {/* Layout Asimétrico de 12 Columnas: Comandos Operativos (5 cols) + Libro Diario de Ventas (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className="lg:col-span-5">
          <CardHeader
            title="Comandos Rápidos de Operación"
            description="Módulos críticos con acceso directo por teclado"
          />
          <div className="p-3 space-y-2">
            {QUICK_LINKS.map((l) => {
              const Icon = l.icon
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={[
                    'group flex items-center justify-between gap-3 rounded-md border p-3 transition-all duration-150',
                    l.primary
                      ? 'border-brand-300 bg-brand-50/70 hover:bg-brand-100/80 hover:border-brand-400'
                      : 'border-line bg-surface hover:border-brand-300 hover:bg-surface-muted'
                  ].join(' ')}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={[
                        'h-9 w-9 shrink-0 rounded-md flex items-center justify-center border transition-colors',
                        l.primary
                          ? 'bg-brand-600 text-white border-brand-700'
                          : 'bg-surface-sunken text-ink-soft border-line group-hover:bg-brand-50 group-hover:text-brand-700 group-hover:border-brand-200'
                      ].join(' ')}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink group-hover:text-brand-700 transition-colors">
                        {l.label}
                      </p>
                      <p className="text-[11px] text-ink-muted line-clamp-1 mt-0.5">{l.hint}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <kbd className="text-[10px] font-mono font-semibold text-ink-muted bg-surface-sunken border border-line rounded px-1.5 py-0.5">
                      {l.shortcut}
                    </kbd>
                    <ArrowRight
                      size={13}
                      className="text-ink-muted group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all"
                    />
                  </div>
                </Link>
              )
            })}
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <TableToolbar
            title="Libro Diario de Tickets Recientes"
            count={recent.length}
            countLabel="tickets"
            icon={<ReceiptText size={15} />}
            primaryAction={
              <Link
                to="/sales"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
              >
                Bitácora completa
                <ArrowUpRight size={13} />
              </Link>
            }
            groupBy={recentGroupBy}
            onGroupByChange={changeRecentGroupBy}
            groupOptions={RECENT_SALE_GROUP_OPTIONS}
          />
          {loading && recent.length === 0 ? (
            <div className="p-4 space-y-3" aria-hidden="true">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
            </div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="Sin movimientos en el turno actual"
              description="Al registrar cobros en la terminal POS, los folios contables aparecerán en esta bitácora."
              action={
                <Link to="/pos">
                  <Button variant="primary" size="sm" icon={<ShoppingCart size={14} />}>
                    Ir a Terminal POS
                  </Button>
                </Link>
              }
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Folio</TH>
                  <TH className="data-cell-date">Hora</TH>
                  <TH>Método</TH>
                  <TH>Estado</TH>
                  <TH align="right" className="data-cell-num">Importe Total</TH>
                </TR>
              </THead>
              <TBody>
                {recentTableRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={5}
                        onToggle={() => toggleRecentGroup(row.key)}
                        sumLabel="Total"
                      />
                    )
                  }
                  const s = row.row
                  return (
                    <TR key={s.id}>
                      <TD className="data-cell-primary font-mono text-xs font-semibold text-ink">{s.saleNumber}</TD>
                    <TD className="data-cell-date nums font-mono text-xs">{fmtTime(s.soldAt)}</TD>
                    <TD className="text-xs">
                      {s.paymentMethod === 'mixed' ? (
                        <Badge tone="info">Mixto</Badge>
                      ) : s.paymentMethod === 'card' ? (
                        'Tarjeta'
                      ) : s.paymentMethod === 'transfer' ? (
                        'Transferencia'
                      ) : (
                        'Efectivo'
                      )}
                    </TD>
                    <TD>
                      <StatusBadge status={s.status} />
                    </TD>
                      <TDMoney className="data-cell-num">{money(s.totalAmount)}</TDMoney>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          )}
        </Card>
      </div>
    </div>
  )
}

function StatCard({
  label,
  value,
  subValue,
  loading,
  icon: Icon,
  accent,
  warning,
  warningText,
  to
}: {
  label: string
  value?: string
  subValue?: string
  loading: boolean
  icon: LucideIcon
  accent: 'brand' | 'emerald' | 'warning' | 'slate'
  warning?: boolean
  warningText?: string
  to: string
}) {
  const barColor =
    accent === 'brand'
      ? 'bg-brand-600'
      : accent === 'emerald'
        ? 'bg-emerald-600'
        : accent === 'warning'
          ? 'bg-amber-500'
          : 'bg-slate-600'

  return (
    <Link
      to={to}
      className="group block bg-surface border border-line rounded-card shadow-card hover:border-brand-400 hover:shadow-raised transition-all overflow-hidden"
    >
      <div className={`h-1 w-full ${barColor}`} />
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-muted">
            {label}
          </p>
          <span className="h-7 w-7 rounded bg-surface-sunken text-ink-soft flex items-center justify-center group-hover:bg-brand-50 group-hover:text-brand-700 transition-colors">
            <Icon size={14} aria-hidden="true" />
          </span>
        </div>
        {loading ? (
          <Skeleton className="mt-2 h-7 w-24" />
        ) : (
          <p className="mt-1.5 text-xl font-bold font-mono nums text-ink tracking-tight">
            {value ?? '0'}
          </p>
        )}
        {warning && warningText ? (
          <p className="mt-1 text-[11px] font-semibold text-warning-ink">{warningText}</p>
        ) : subValue ? (
          <p className="mt-1 text-[11px] text-ink-muted">{subValue}</p>
        ) : null}
      </div>
    </Link>
  )
}
