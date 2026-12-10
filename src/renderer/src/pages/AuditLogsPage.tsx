import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Info,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { TENANT_ID, errMessage, fmtDate } from '../lib/helpers'
import {
  Alert,
  Button,
  Card,
  CardBody,
  Input,
  Modal,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import type { AuditLogRow, AuditSeverity } from '@shared/types/pos-api'

function formatAuditDetailsJson(raw?: string | null): string {
  if (!raw) return 'Sin detalles adicionales.'
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export function AuditLogsPage() {
  const { session, can, isSuperAdmin } = useAuth()
  const tenantId = session?.tenantId || TENANT_ID

  const [loading, setLoading] = useState(false)
  const [logs, setLogs] = useState<AuditLogRow[]>([])
  const [totalLogs, setTotalLogs] = useState(0)
  const [page, setPage] = useState(1)
  const pageSize = 25

  // Stats
  const [stats, setStats] = useState<{
    totalLogs: number
    infoCount: number
    warnCount: number
    securityCount: number
    errorCount: number
    recent24hCount: number
  } | null>(null)

  // Filters
  const [moduleFilter, setModuleFilter] = useState<string>('')
  const [severityFilter, setSeverityFilter] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  // Detail Modal
  const [selectedLog, setSelectedLog] = useState<AuditLogRow | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const isAuthorized = isSuperAdmin || session?.role === 'admin' || can('audit.view')

  const AUDIT_GROUP_OPTIONS: TableGroupOption<AuditLogRow>[] = [
    { value: 'module', label: 'Módulo', key: (r) => r.module || 'Sin módulo' },
    { value: 'severity', label: 'Severidad', key: (r) => r.severity || 'Sin severidad' },
    { value: 'user', label: 'Usuario', key: (r) => r.username || 'Sistema' }
  ]
  const {
    groupBy: auditGroupBy,
    changeGroupBy: changeAuditGroupBy,
    groupedRows: auditGroupedRows,
    toggleGroup: toggleAuditGroup
  } = useTableGrouping(logs, AUDIT_GROUP_OPTIONS)

  const loadData = async () => {
    if (!isAuthorized) return
    try {
      setLoading(true)
      const [listRes, statsRes] = await Promise.all([
        window.posApi?.audit?.list?.({
          tenantId,
          module: moduleFilter || undefined,
          severity: (severityFilter as AuditSeverity) || undefined,
          search: searchQuery.trim() || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          limit: pageSize,
          offset: (page - 1) * pageSize
        }),
        window.posApi?.audit?.stats?.({ tenantId })
      ])

      if (listRes) {
        setLogs(listRes.items)
        setTotalLogs(listRes.total)
      }
      if (statsRes) {
        setStats(statsRes)
      }
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [tenantId, page, moduleFilter, severityFilter])

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    loadData()
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface border border-rose-200 dark:border-rose-900 rounded-xl p-6 text-center space-y-4 shadow-lg">
          <div className="mx-auto w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950 flex items-center justify-center text-rose-600">
            <Lock size={24} />
          </div>
          <h2 className="text-lg font-bold text-ink">Acceso Estrictamente Restringido</h2>
          <p className="text-xs text-ink-muted leading-relaxed">
            La bitácora de auditoría interna registra eventos forenses, variaciones de costos y operaciones sensibles del sistema. Este registro únicamente puede ser consultado por usuarios con los roles <strong>superadmin</strong> o <strong>admin</strong>.
          </p>
        </div>
      </div>
    )
  }

  const renderSeverityBadge = (severity: AuditSeverity) => {
    switch (severity) {
      case 'SECURITY':
        return (
          <span className="data-status-pill gap-1 bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200 border border-purple-300 dark:border-purple-800">
            <ShieldAlert size={12} /> SEGURIDAD
          </span>
        )
      case 'ERROR':
        return (
          <span className="data-status-pill gap-1 bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-800">
            <AlertOctagon size={12} /> ERROR
          </span>
        )
      case 'WARN':
        return (
          <span className="data-status-pill gap-1 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
            <AlertTriangle size={12} /> ALERTA
          </span>
        )
      case 'INFO':
      default:
        return (
          <span className="data-status-pill gap-1 bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200 border border-sky-300 dark:border-sky-800">
            <Info size={12} /> INFO
          </span>
        )
    }
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-purple-100 dark:bg-purple-950/50 text-purple-700 border border-purple-200 dark:border-purple-900">
              <ShieldCheck size={22} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-ink">Bitácora y Auditoría del Sistema</h1>
              <p className="text-xs text-ink-muted">
                Registro detallado de acciones, autorizaciones de variación, seguridad y trazabilidad operativa.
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
            Actualizar Bitácora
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

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Total Registros</div>
            <div className="text-xl font-bold text-ink mt-1">{stats?.totalLogs.toLocaleString() || 0}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">Eventos auditados</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Últimas 24 Horas</div>
            <div className="text-xl font-bold text-sky-600 mt-1">{stats?.recent24hCount || 0}</div>
            <div className="text-[10px] text-sky-500 mt-0.5">Actividad reciente</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Eventos de Seguridad</div>
            <div className="text-xl font-bold text-purple-600 mt-1">{stats?.securityCount || 0}</div>
            <div className="text-[10px] text-purple-500 mt-0.5">ACL, Logins y Permisos</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Alertas / Variaciones</div>
            <div className="text-xl font-bold text-amber-600 mt-1">{stats?.warnCount || 0}</div>
            <div className="text-[10px] text-amber-500 mt-0.5">Consumos y Desviaciones</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Errores de Sistema</div>
            <div className="text-xl font-bold text-rose-600 mt-1">{stats?.errorCount || 0}</div>
            <div className="text-[10px] text-rose-500 mt-0.5">Excepciones e IPC</div>
          </CardBody>
        </Card>
      </div>

      {/* Logs Table */}
      <Card>
        <TableToolbar
          title="Registro de Auditoría y Trazabilidad"
          count={totalLogs}
          countLabel="eventos"
          icon={<Shield size={15} />}
          search={{
            value: searchQuery,
            onChange: setSearchQuery,
            placeholder: 'Buscar en acción / detalle...',
            width: 'w-[260px]'
          }}
          filters={
            <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
              <Select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="h-9 w-[190px]">
                <option value="">Todos los módulos</option>
                <option value="tannery">Tenería (Lotes y Variación)</option>
                <option value="hr">Recursos Humanos y Nómina</option>
                <option value="biometric">Reloj Checador Biométrico</option>
                <option value="pos">Punto de Venta</option>
                <option value="sales">Ventas</option>
                <option value="inventory">Inventarios</option>
                <option value="system">Sistema y Configuración</option>
                <option value="users">Usuarios y Permisos</option>
                <option value="auth">Autenticación</option>
              </Select>
              <Select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="h-9 w-[190px]">
                <option value="">Todas las severidades</option>
                <option value="INFO">INFO (Operaciones normales)</option>
                <option value="WARN">WARN (Variaciones y avisos)</option>
                <option value="SECURITY">SECURITY (Permisos y accesos)</option>
                <option value="ERROR">ERROR (Fallas y bloqueos)</option>
              </Select>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9 w-[150px]" />
              <Button type="submit" variant="primary" size="sm" className="flex items-center gap-1.5">
                <Filter size={14} />
                Filtrar
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('')
                  setModuleFilter('')
                  setSeverityFilter('')
                  setStartDate('')
                  setEndDate('')
                  setPage(1)
                }}
              >
                Limpiar
              </Button>
            </form>
          }
          groupBy={auditGroupBy}
          onGroupByChange={changeAuditGroupBy}
          groupOptions={AUDIT_GROUP_OPTIONS}
        />
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-date">Fecha y Hora</TH>
                <TH>Severidad</TH>
                <TH>Módulo</TH>
                <TH className="data-cell-primary">Acción</TH>
                <TH>Usuario / Actor</TH>
                <TH>Entidad / Folio</TH>
                <TH>IP / Origen</TH>
                <TH className="data-cell-actions">Detalles</TH>
              </TR>
            </THead>
            <TBody>
              {auditGroupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={8}
                      onToggle={() => toggleAuditGroup(row.key)}
                    />
                  )
                }
                const log = row.row
                return (
                <TR key={log.id} className="hover:bg-surface-muted transition-colors">
                  <TD className="data-cell-date font-mono text-xs text-ink-soft whitespace-nowrap">
                    {fmtDate(log.createdAt)}
                  </TD>
                  <TD>{renderSeverityBadge(log.severity)}</TD>
                  <TD className="capitalize font-semibold text-xs text-ink">{log.module}</TD>
                  <TD className="data-cell-primary font-medium text-xs text-ink">{log.action}</TD>
                  <TD className="text-xs text-ink-muted">
                    <span className="font-semibold text-ink">{log.username || 'Sistema'}</span>
                    {log.userRole && (
                      <span className="block text-[10px] text-ink-soft uppercase">{log.userRole}</span>
                    )}
                  </TD>
                  <TD className="font-mono text-xs text-ink-soft">
                    {log.entityType ? `${log.entityType}: ` : ''}
                    <span className="font-bold text-ink">{log.entityId || '-'}</span>
                  </TD>
                  <TD className="font-mono text-[11px] text-ink-muted">{log.ipAddress || 'local'}</TD>
                  <TD className="data-cell-actions">
                    <button
                      type="button"
                      onClick={() => setSelectedLog(log)}
                      className="p-1.5 rounded hover:bg-surface-sunken text-ink-muted hover:text-ink cursor-pointer"
                      title="Ver JSON de detalles"
                    >
                      <Eye size={15} />
                    </button>
                  </TD>
                </TR>
                )
              })}
              {logs.length === 0 && (
                <TR>
                  <TD colSpan={8} className="text-center py-8 text-ink-muted text-xs">
                    No se encontraron registros de auditoría con los filtros seleccionados.
                  </TD>
                </TR>
              )}
            </TBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="p-3 border-t border-line flex items-center justify-between text-xs text-ink-muted">
          <span>
            Mostrando {logs.length} de {totalLogs} registros
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1"
            >
              <ChevronLeft size={14} /> Anterior
            </Button>
            <span className="font-bold text-ink">Página {page}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={logs.length < pageSize || page * pageSize >= totalLogs}
              onClick={() => setPage((p) => p + 1)}
              className="flex items-center gap-1"
            >
              Siguiente <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      </Card>

      {/* MODAL: VER DETALLE JSON DE LOG */}
      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Detalle del Evento de Auditoría"
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 bg-surface-muted p-3 rounded-lg border border-line">
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">ID Evento:</span>
                <span className="font-mono font-bold text-ink">{selectedLog.id}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">Fecha y Hora:</span>
                <span className="font-semibold text-ink">{fmtDate(selectedLog.createdAt)}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">Severidad:</span>
                {renderSeverityBadge(selectedLog.severity)}
              </div>
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">Módulo:</span>
                <span className="font-semibold text-ink capitalize">{selectedLog.module}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">Acción:</span>
                <span className="font-bold text-ink">{selectedLog.action}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase text-ink-muted block">Usuario / Actor:</span>
                <span className="font-semibold text-ink">
                  {selectedLog.username || 'Sistema'} ({selectedLog.userRole || 'sin rol'})
                </span>
              </div>
            </div>

            <div>
              <span className="text-xs font-bold text-ink block mb-1">
                Carga Útil / Parámetros (JSON Payload):
              </span>
              <pre className="p-3 bg-surface-sunken border border-line rounded-lg font-mono text-[11px] text-ink-soft overflow-x-auto max-h-60">
                {formatAuditDetailsJson(selectedLog.detailsJson)}
              </pre>
            </div>

            <div className="flex justify-end pt-2 border-t border-line">
              <Button variant="outline" onClick={() => setSelectedLog(null)}>
                Cerrar
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
