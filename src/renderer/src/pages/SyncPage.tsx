import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Filter,
  Plug,
  RefreshCw,
  Server,
  Wifi,
  WifiOff
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDateTime } from '../lib/helpers'
import { useAuth } from '../app/AuthProvider'
import type { SyncBridgeConfigInfo, SyncBridgeTestResult } from '@shared/types/pos-api'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  toast,
  TR,
  useTableGrouping,
  type BadgeTone,
  type TableGroupOption
} from '../components/ui'

const STATUS_TONE: Record<string, BadgeTone> = {
  processed: 'success',
  failed: 'danger',
  pending: 'brand',
  retry: 'warning'
}

type SyncStatusFilter = 'all' | 'pending' | 'failed' | 'processed'

type SyncQueueRow = {
  id: string
  entityType?: string | null
  entityId?: string | null
  operation?: string | null
  status?: string | null
  attempts?: number | null
  updatedAt?: string | null
  lastError?: string | null
}

const SYNC_GROUP_OPTIONS: TableGroupOption<SyncQueueRow>[] = [
  {
    value: 'entityType',
    label: 'Entidad',
    key: (r) => r.entityType || 'Sin entidad'
  },
  {
    value: 'operation',
    label: 'Operación',
    key: (r) => r.operation || 'Sin operación'
  },
  {
    value: 'status',
    label: 'Estado',
    key: (r) => r.status || 'Sin estado'
  }
]

export function SyncPage() {
  const { can } = useAuth()

  const [status, setStatus] = useState<any>(null)
  const [queueSize, setQueueSize] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [activeFilter, setActiveFilter] = useState<SyncStatusFilter>('all')

  const [bridgeConfig, setBridgeConfig] = useState<SyncBridgeConfigInfo | null>(null)
  const [remoteHubUrlInput, setRemoteHubUrlInput] = useState('')
  const [fallbackHubUrlInput, setFallbackHubUrlInput] = useState('')
  const [sharedTokenInput, setSharedTokenInput] = useState('')
  const [savingBridge, setSavingBridge] = useState(false)
  const [testingBridge, setTestingBridge] = useState(false)
  const [testResult, setTestResult] = useState<SyncBridgeTestResult | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [st, size, bridge] = await Promise.all([
        window.posApi.sync.getStatus({ tenantId: TENANT_ID }),
        window.posApi.sync.queueSize({ tenantId: TENANT_ID }),
        window.posApi.sync.getBridgeConfig()
      ])
      setStatus(st)
      setQueueSize(size)
      setBridgeConfig(bridge)
      if (bridge) {
        setRemoteHubUrlInput(bridge.remoteHubUrl || 'https://desktop-d7sa38d.tailc35b6f.ts.net')
        setFallbackHubUrlInput(bridge.fallbackHubUrl || 'http://100.87.226.30:4580')
        setSharedTokenInput(bridge.sharedToken || '')
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    const off = window.posApi.on('pos:sync:progress', (_event, data: any) => {
      if (data?.phase === 'done') {
        void load()
      }
    })
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function copyText(val: string, key: string) {
    try {
      await navigator.clipboard.writeText(val)
      setCopiedKey(key)
      toast.info('Copiado al portapapeles', val)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 2200)
    } catch {
      toast.warning('Copia manualmente', val)
    }
  }

  async function testConnection() {
    if (testingBridge) return
    const primary = remoteHubUrlInput.trim()
    const secondary = fallbackHubUrlInput.trim()
    if (!primary && !secondary) {
      setTestResult({
        ok: false,
        url: '',
        message: 'Ingresa la URL del nodo PocketBase (Tailscale o IP local) antes de probar.'
      })
      return
    }
    setTestingBridge(true)
    setError('')
    setTestResult(null)
    try {
      let res = await window.posApi.sync.testBridgeConnection({ url: primary || secondary })
      if (!res.ok && primary && secondary) {
        const secondRes = await window.posApi.sync.testBridgeConnection({ url: secondary })
        if (secondRes.ok) res = secondRes
      }
      setTestResult(res)
      if (res.ok) {
        toast.success('Conexión verificada', res.message)
      } else {
        toast.warning('Sin respuesta de PocketBase', res.message)
      }
    } catch (e) {
      const msg = errMessage(e)
      setTestResult({ ok: false, url: primary || secondary, message: msg })
      toast.error('Error al probar conexión', msg)
    } finally {
      setTestingBridge(false)
    }
  }

  async function savePocketBaseEndpoint() {
    if (savingBridge) return
    if (!remoteHubUrlInput.trim() && !fallbackHubUrlInput.trim()) {
      setError('Ingresa la URL Principal de PocketBase en Tailscale.')
      return
    }
    setSavingBridge(true)
    setError('')
    setTestResult(null)
    try {
      const updated = await window.posApi.sync.saveBridgeConfig({
        mode: 'client',
        hubEnabled: false,
        remoteHubUrl: remoteHubUrlInput.trim(),
        fallbackHubUrl: fallbackHubUrlInput.trim(),
        sharedToken: sharedTokenInput.trim()
      })
      setBridgeConfig(updated)
      const res = await window.posApi.sync.runNow({ tenantId: TENANT_ID })
      await load()
      toast.success(
        'Enlace PocketBase guardado',
        `Sincronización Delta lista (${res.processed ?? 0} enviadas, ${res.pulled ?? 0} recibidas).`
      )
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('Error al guardar configuración', msg)
    } finally {
      setSavingBridge(false)
    }
  }

  async function runNow(forceFull = false) {
    if (running) return
    setRunning(true)
    setError('')
    try {
      const res = await window.posApi.sync.runNow({ tenantId: TENANT_ID, ...(forceFull ? { forceFull: true } : {}) } as any)
      const cloudOk = (res as any)?.cloud?.ok !== false
      const msg =
        (res as any)?.cloud?.message || `${res.processed ?? 0} cambio(s) sincronizado(s).`
      if (cloudOk) {
        toast.success('Sincronización ejecutada', msg)
      } else {
        setError(msg)
        toast.warning('Sincronización pendiente', msg)
      }
      await load()
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('Error al sincronizar', msg)
    } finally {
      setRunning(false)
    }
  }

  const byStatus = status?.byStatus || {}
  const recent = (status?.recent || []) as SyncQueueRow[]

  const filteredRecent = useMemo(() => {
    if (activeFilter === 'all') return recent
    return recent.filter((r: SyncQueueRow) => r.status === activeFilter)
  }, [recent, activeFilter])

  const { groupBy, changeGroupBy, groupedRows, toggleGroup } = useTableGrouping(
    filteredRecent,
    SYNC_GROUP_OPTIONS
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sincronización Multi-Sucursal (PocketBase + SQLite Local)"
        subtitle="Todas las terminales operan como instancias idénticas sobre better-sqlite3 local y sincronizan deltas en tiempo real con PocketBase vía Tailscale."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
              disabled={loading || running}
              onClick={() => void load()}
            >
              Actualizar
            </Button>
            <Button
              data-tour="sync-reset"
              size="sm"
              variant="outline"
              disabled={!can('sync.run') || running}
              onClick={() => void runNow(true)}
              title="Reconciliar catálogo completo contra PocketBase"
            >
              Resincronizar todo
            </Button>
            <Button
              data-tour="sync-run"
              size="md"
              variant="primary"
              icon={<RefreshCw size={15} className={running ? 'animate-spin' : ''} />}
              loading={running}
              disabled={!can('sync.run')}
              onClick={() => void runNow(false)}
            >
              <span>Sincronizar deltas</span>
              {(queueSize ?? 0) > 0 ? (
                <span className="ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-bold bg-white/20 text-white nums">
                  {queueSize}
                </span>
              ) : null}
            </Button>
          </div>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Panel Unificado de Conexión a PocketBase (Sin distinción Cliente vs Servidor en Electron) */}
      <Card>
        <CardHeader
          title={
            <div className="flex flex-wrap items-center gap-2">
              <Server size={15} className="text-brand-600 dark:text-brand-400" />
              <span>Nodo Central PocketBase en Tailscale</span>
              <Badge tone={status?.isOnline ? 'success' : 'warning'}>
                {status?.isOnline ? (
                  <>
                    <Wifi size={11} /> Enlazado en Tiempo Real (SSE)
                  </>
                ) : (
                  <>
                    <WifiOff size={11} /> Modo Local Offline · SQLite Activo
                  </>
                )}
              </Badge>
            </div>
          }
          description="Cada estación trabaja al instante sobre su base better-sqlite3 local y envía únicamente las filas modificadas al servidor PocketBase."
        />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field
              label="URL Principal de PocketBase (Tailscale)"
              hint="IP Tailscale del nodo donde corre PocketBase (ej. http://100.87.226.30:4580)"
            >
              <Input
                data-tour="sync-url"
                value={remoteHubUrlInput}
                onChange={(e) => setRemoteHubUrlInput(e.target.value)}
                placeholder="http://100.87.226.30:4580"
                className="font-mono text-xs"
              />
            </Field>

            <Field
              label="URL Secundaria / Red Local LAN (Opcional)"
              hint="Respaldo directo en la misma red local (ej. http://192.168.1.50:4580)"
            >
              <Input
                value={fallbackHubUrlInput}
                onChange={(e) => setFallbackHubUrlInput(e.target.value)}
                placeholder="Opcional"
                className="font-mono text-xs"
              />
            </Field>

            <Field
              label="Token Compartido (Opcional)"
              hint="Déjalo vacío si tu red privada Tailscale ya restringe el acceso."
            >
              <Input
                data-tour="sync-token"
                type="password"
                value={sharedTokenInput}
                onChange={(e) => setSharedTokenInput(e.target.value)}
                placeholder="Sin token en red privada"
                className="font-mono text-xs"
              />
            </Field>
          </div>

          {testResult ? (
            <Alert variant={testResult.ok ? 'success' : 'warning'}>{testResult.message}</Alert>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted nums">
              <span className="inline-flex items-center gap-1.5">
                <Database size={13} className="text-brand-600 dark:text-brand-400" />
                Estación: <strong className="text-ink font-mono">{bridgeConfig?.hostname || 'Local'}</strong>
              </span>
              {bridgeConfig?.tailscaleUrl ? (
                <button
                  type="button"
                  onClick={() => copyText(bridgeConfig.tailscaleUrl!, 'ts')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-muted hover:bg-brand-soft border border-line text-[11px] font-mono text-ink-soft hover:text-brand-700 cursor-pointer transition-colors"
                  title="Copiar URL Tailscale detectada en este equipo"
                >
                  {copiedKey === 'ts' ? <Check size={11} /> : <Copy size={11} />}
                  <span>Tailscale local: {bridgeConfig.tailscaleUrl}</span>
                </button>
              ) : null}
              <span>
                Secuencia aplicada:{' '}
                <strong className="text-ink font-mono">
                  {(bridgeConfig?.docsCount ?? 0).toLocaleString('es-MX')}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button
                data-tour="sync-test"
                variant="secondary"
                size="sm"
                icon={<Plug size={14} />}
                loading={testingBridge}
                onClick={() => void testConnection()}
              >
                Probar conexión
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={savingBridge}
                disabled={!can('sync.run')}
                onClick={() => void savePocketBaseEndpoint()}
              >
                Guardar y sincronizar
              </Button>
            </div>
          </div>

          {/* Nota rápida de operación para el nodo con Tailscale */}
          <div className="p-3 rounded-lg bg-surface-muted border border-line text-xs text-ink-soft space-y-1">
            <p className="font-semibold text-ink">
              ¿Cómo activar PocketBase en el equipo que tiene Tailscale?
            </p>
            <p className="text-[11px] leading-relaxed">
              Copia únicamente la carpeta <code className="font-mono bg-surface px-1.5 py-0.5 rounded border border-line">server\pocketbase</code> a esa máquina y ejecuta{' '}
              <code className="font-mono bg-surface px-1.5 py-0.5 rounded border border-line">Iniciar-PocketBase.cmd</code> (en Linux VPS: <code className="font-mono bg-surface px-1.5 py-0.5 rounded border border-line">./iniciar-pocketbase-linux.sh</code>). Todas las ventanas de Omnicanal (incluida la de esa misma máquina) usan exactamente este mismo instalador sin modos especiales.
            </p>
          </div>
        </CardBody>
      </Card>

      {/* Tarjetas de Estado de Cola Local */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Total Eventos"
          value={
            (byStatus.pending ?? 0) +
            (byStatus.processed ?? 0) +
            (byStatus.failed ?? 0) +
            (byStatus.retry ?? 0)
          }
          loading={loading}
          icon={<Filter size={14} />}
          isActive={activeFilter === 'all'}
          onClick={() => setActiveFilter('all')}
        />
        <MetricCard
          label="Pendientes de Envío"
          value={queueSize ?? byStatus.pending ?? 0}
          loading={loading}
          icon={<Clock size={14} />}
          isActive={activeFilter === 'pending'}
          onClick={() => setActiveFilter('pending')}
        />
        <MetricCard
          label="Sincronizados"
          value={byStatus.processed ?? 0}
          loading={loading}
          icon={<CheckCircle2 size={14} />}
          isActive={activeFilter === 'processed'}
          onClick={() => setActiveFilter('processed')}
        />
        <MetricCard
          label="Con Incidencia"
          value={byStatus.failed ?? 0}
          loading={loading}
          icon={<AlertTriangle size={14} />}
          isActive={activeFilter === 'failed'}
          isAlert={(byStatus.failed ?? 0) > 0}
          onClick={() => setActiveFilter('failed')}
        />
      </div>

      {/* Bitácora Reciente de Sincronización */}
      <Card>
        <TableToolbar
          title="Bitácora Local de Operaciones Sincronizadas"
          count={filteredRecent.length}
          countLabel="eventos"
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={SYNC_GROUP_OPTIONS}
          primaryAction={
            activeFilter !== 'all' ? (
              <Button size="xs" variant="ghost" onClick={() => setActiveFilter('all')}>
                Ver todos
              </Button>
            ) : undefined
          }
        />

        {loading && recent.length === 0 ? (
          <SkeletonRows rows={5} cols={6} />
        ) : filteredRecent.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Cola de sincronización limpia"
            description={
              activeFilter === 'all'
                ? 'Las ventas, movimientos de inventario y órdenes se sincronizan automáticamente por delta.'
                : 'No hay eventos en este estado. Haz clic en "Ver todos" para mostrar el historial reciente.'
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Entidad y Registro</TH>
                <TH>Operación</TH>
                <TH>Estado</TH>
                <TH align="right" className="data-cell-num">Intentos</TH>
                <TH className="data-cell-date">Actualizado</TH>
                <TH>Detalle</TH>
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={6}
                      onToggle={() => toggleGroup(row.key)}
                    />
                  )
                }
                const r = row.row
                return (
                  <TR key={r.id}>
                    <TD className="data-cell-primary">
                      <div className="font-semibold text-ink text-xs">{r.entityType || 'Entidad'}</div>
                      <div className="font-mono text-[11px] text-ink-muted mt-0.5">
                        #{String(r.entityId || '').slice(0, 12)}
                      </div>
                    </TD>
                    <TD>
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-mono bg-surface-muted border border-line text-ink-soft">
                        {r.operation}
                      </span>
                    </TD>
                    <TD>
                      <Badge tone={STATUS_TONE[r.status || 'unknown'] || 'neutral'}>
                        {r.status}
                      </Badge>
                    </TD>
                    <TD align="right" className="data-cell-num nums font-mono text-xs">
                      {r.attempts}
                    </TD>
                    <TD className="data-cell-date nums font-mono text-xs text-ink-soft whitespace-nowrap">
                      {fmtDateTime(r.updatedAt)}
                    </TD>
                    <TD className="max-w-[240px] truncate text-xs">
                      {r.lastError ? (
                        <span className="text-danger-ink" title={r.lastError}>
                          {r.lastError}
                        </span>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  )
}

function MetricCard({
  label,
  value,
  loading,
  icon,
  isActive,
  isAlert,
  onClick
}: {
  label: string
  value: number
  loading: boolean
  icon?: ReactNode
  isActive?: boolean
  isAlert?: boolean
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'text-left bg-surface rounded-lg p-3.5 shadow-card transition-colors duration-150 cursor-pointer select-none border',
        isActive
          ? 'border-brand-600 ring-2 ring-brand-500/20'
          : 'border-line hover:border-brand-400',
        isAlert ? 'border-danger-line bg-danger-soft/30' : ''
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {label}
        </span>
        {icon ? (
          <span
            className={[
              'p-1 rounded text-xs',
              isAlert
                ? 'text-danger bg-danger-soft'
                : isActive
                  ? 'text-brand-600 bg-brand-soft'
                  : 'text-ink-muted bg-surface-muted'
            ].join(' ')}
          >
            {icon}
          </span>
        ) : null}
      </div>

      <div className="mt-1.5 flex items-baseline justify-between">
        <p
          className={[
            'text-2xl font-bold nums tracking-tight leading-none',
            isAlert ? 'text-danger-ink' : 'text-ink'
          ].join(' ')}
        >
          {loading ? '—' : value.toLocaleString('es-MX')}
        </p>
        {isActive ? (
          <span className="text-[10px] font-semibold text-brand-700 dark:text-brand-400">
            Activo
          </span>
        ) : null}
      </div>
    </button>
  )
}
