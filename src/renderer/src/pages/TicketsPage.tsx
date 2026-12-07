import { useCallback, useEffect, useState } from 'react'
import { LifeBuoy, Plus, Send } from 'lucide-react'
import type {
  SupportTicket,
  SupportTicketComment,
  TicketPriority,
  TicketStatus,
  TicketType
} from '@shared/types/contracts/platform.contract'
import { errMessage } from '../lib/helpers'
import { useAuth } from '../app/AuthProvider'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardKpi,
  Drawer,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableToolbar,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  TR,
  type BadgeTone
} from '../components/ui'

const TYPE_LABEL: Record<TicketType, string> = {
  incident: 'Falla del sistema',
  change_request: 'Solicitud de cambio',
  area_request: 'Solicitud de área / módulo',
  anomaly: 'Anomalía',
  support: 'Soporte técnico'
}
const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  critical: 'Crítica'
}
const PRIORITY_TONE: Record<TicketPriority, BadgeTone> = {
  low: 'neutral',
  medium: 'info',
  high: 'warning',
  critical: 'danger'
}
const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Abierto',
  in_progress: 'En atención',
  waiting: 'En espera',
  resolved: 'Resuelto',
  closed: 'Cerrado'
}
const STATUS_TONE: Record<TicketStatus, BadgeTone> = {
  open: 'brand',
  in_progress: 'info',
  waiting: 'warning',
  resolved: 'success',
  closed: 'neutral'
}

type Stats = Awaited<ReturnType<typeof window.posApi.tickets.stats>>
type Agent = { id: string; name: string; role: string }

const emptyForm = {
  title: '',
  description: '',
  type: 'incident' as TicketType,
  priority: 'medium' as TicketPriority,
  module: ''
}

function fmtDate(v?: string | null) {
  if (!v) return '—'
  const d = new Date(v.includes('T') ? v : v.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
}

export function TicketsPage() {
  const { can, session } = useAuth()
  const canManage = can('tickets.manage')
  const [rows, setRows] = useState<SupportTicket[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [q, setQ] = useState('')
  const [fStatus, setFStatus] = useState<string>('active')
  const [fType, setFType] = useState('')
  const [fPriority, setFPriority] = useState('')
  const [scope, setScope] = useState<'all' | 'mine' | 'assigned'>(canManage ? 'all' : 'mine')

  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const [selected, setSelected] = useState<SupportTicket | null>(null)
  const [comments, setComments] = useState<SupportTicketComment[]>([])
  const [reply, setReply] = useState('')
  const [internal, setInternal] = useState(false)
  const [resolution, setResolution] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const list = await window.posApi.tickets.list({
        q: q || undefined,
        status: (fStatus as TicketStatus | 'active' | '') || undefined,
        type: (fType as TicketType | '') || undefined,
        priority: (fPriority as TicketPriority | '') || undefined,
        mine: scope === 'mine',
        assignedToMe: scope === 'assigned'
      })
      setRows(list || [])
      if (canManage) setStats(await window.posApi.tickets.stats())
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [q, fStatus, fType, fPriority, scope, canManage])

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fStatus, fType, fPriority, scope])

  useEffect(() => {
    if (canManage) void window.posApi.tickets.agents().then((a) => setAgents(a || [])).catch(() => {})
  }, [canManage])

  async function openTicket(t: SupportTicket) {
    setSelected(t)
    setReply('')
    setInternal(false)
    setResolution(t.resolution || '')
    setComments([])
    try {
      const res = await window.posApi.tickets.getById({ id: t.id })
      if (res) {
        setSelected(res.ticket)
        setComments(res.comments)
        setResolution(res.ticket.resolution || '')
      }
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function refreshSelected(id: string) {
    const res = await window.posApi.tickets.getById({ id })
    if (res) {
      setSelected(res.ticket)
      setComments(res.comments)
    }
    await load()
  }

  async function submitCreate() {
    setSaving(true)
    setFormError('')
    try {
      const t = await window.posApi.tickets.create({
        title: form.title,
        description: form.description,
        type: form.type,
        priority: form.priority,
        module: form.module
      })
      setCreating(false)
      setForm(emptyForm)
      setNotice(`Ticket ${t.folio} creado. Puedes darle seguimiento desde esta pantalla.`)
      await load()
    } catch (e) {
      setFormError(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function run(fn: () => Promise<unknown>) {
    if (!selected) return
    setBusy(true)
    setError('')
    try {
      await fn()
      await refreshSelected(selected.id)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const sendReply = () =>
    run(async () => {
      await window.posApi.tickets.addComment({ id: selected!.id, body: reply, isInternal: internal })
      setReply('')
    })
  const patch = (data: {
    status?: TicketStatus
    priority?: TicketPriority
    assignedTo?: string | null
    resolution?: string
  }) => run(() => window.posApi.tickets.update({ id: selected!.id, ...data }))

  const isOwner = selected?.createdBy === session?.userId
  const formValid = form.title.trim().length >= 4

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Service Desk y Soporte"
        subtitle="Reporta fallos, solicita cambios o nuevas áreas, informa anomalías y pide ayuda técnica."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => { setForm(emptyForm); setFormError(''); setCreating(true) }}>
            Nuevo ticket
          </Button>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {canManage && stats ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <CardKpi label="Abiertos" value={stats.open} accent="primary" />
          <CardKpi label="En atención" value={stats.in_progress} accent="info" />
          <CardKpi label="En espera" value={stats.waiting} accent="warning" />
          <CardKpi label="Críticos activos" value={stats.critical} accent="danger" />
          <CardKpi label="Sin asignar" value={stats.unassigned} accent="warning" />
        </div>
      ) : null}

      <Card>
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') void load()
          }}
        >
          <TableToolbar
            title="Tickets"
            count={rows.length}
            countLabel="resultado(s)"
            icon={<LifeBuoy size={15} />}
            search={{ value: q, onChange: setQ, placeholder: 'Buscar folio, título, solicitante…', width: 'w-60' }}
            filters={
              <div className="flex flex-wrap items-center gap-2">
                {canManage ? (
                  <Select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="!w-40">
                    <option value="all">Todos</option>
                    <option value="mine">Creados por mí</option>
                    <option value="assigned">Asignados a mí</option>
                  </Select>
                ) : null}
                <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="!w-36">
                  <option value="active">Activos</option>
                  <option value="">Todos los estados</option>
                  {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => (
                    <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                  ))}
                </Select>
                <Select value={fType} onChange={(e) => setFType(e.target.value)} className="!w-48">
                  <option value="">Todos los tipos</option>
                  {(Object.keys(TYPE_LABEL) as TicketType[]).map((t) => (
                    <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                  ))}
                </Select>
                <Select value={fPriority} onChange={(e) => setFPriority(e.target.value)} className="!w-36">
                  <option value="">Toda prioridad</option>
                  {(Object.keys(PRIORITY_LABEL) as TicketPriority[]).map((p) => (
                    <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                  ))}
                </Select>
              </div>
            }
            primaryAction={
              <Button size="sm" variant="ghost" onClick={() => void load()} loading={loading}>
                Buscar
              </Button>
            }
          />
        </div>
        {loading && rows.length === 0 ? (
          <SkeletonRows rows={4} cols={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={LifeBuoy}
            title="No hay tickets"
            description="Cuando reportes una falla o solicites algo, aparecerá aquí."
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Folio</TH>
                <TH>Título</TH>
                <TH>Tipo</TH>
                <TH>Prioridad</TH>
                <TH>Estado</TH>
                <TH>Solicitante</TH>
                <TH>Asignado</TH>
                <TH>Creado</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((t) => (
                <TR key={t.id} clickable onClick={() => void openTicket(t)}>
                  <TD className="font-mono text-xs text-ink">
                    {t.folio}
                    {t.tenantName && canManage && session?.role === 'superadmin' ? (
                      <div className="text-[10px] text-ink-muted font-sans">{t.tenantName}</div>
                    ) : null}
                  </TD>
                  <TD className="text-ink max-w-xs truncate">{t.title}</TD>
                  <TD>{TYPE_LABEL[t.type] || t.type}</TD>
                  <TD><Badge tone={PRIORITY_TONE[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge></TD>
                  <TD><Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge></TD>
                  <TD>{t.createdByName || '—'}</TD>
                  <TD>{t.assignedToName || '—'}</TD>
                  <TD className="text-xs">{fmtDate(t.createdAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Nuevo ticket"
        description="Describe lo que ocurre con el mayor detalle posible: qué hacías, qué esperabas y qué pasó."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>Cancelar</Button>
            <Button variant="primary" loading={saving} disabled={!formValid} onClick={() => void submitCreate()}>
              Enviar ticket
            </Button>
          </>
        }
      >
        {formError ? <Alert variant="error">{formError}</Alert> : null}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Tipo" required>
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as TicketType })}>
              {(Object.keys(TYPE_LABEL) as TicketType[]).map((t) => (
                <option key={t} value={t}>{TYPE_LABEL[t]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Prioridad">
            <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as TicketPriority })}>
              {(Object.keys(PRIORITY_LABEL) as TicketPriority[]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Título" required className="md:col-span-2">
            <Input
              value={form.title}
              maxLength={200}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Resumen breve del problema o solicitud"
            />
          </Field>
          <Field label="Módulo / área afectada" className="md:col-span-2">
            <Input
              value={form.module}
              onChange={(e) => setForm({ ...form, module: e.target.value })}
              placeholder="Ej. POS, Inventario, Producción, Impresora…"
            />
          </Field>
          <Field label="Descripción" className="md:col-span-2">
            <Textarea
              rows={6}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Pasos para reproducirlo, mensaje de error, qué esperabas que pasara…"
            />
          </Field>
        </div>
      </Modal>

      <Drawer
        open={!!selected}
        onClose={() => setSelected(null)}
        size="lg"
        title={selected ? `${selected.folio} · ${selected.title}` : ''}
        description={
          selected
            ? `${TYPE_LABEL[selected.type]} · creado por ${selected.createdByName || '—'} el ${fmtDate(selected.createdAt)}`
            : undefined
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={STATUS_TONE[selected.status]}>{STATUS_LABEL[selected.status]}</Badge>
              <Badge tone={PRIORITY_TONE[selected.priority]}>Prioridad {PRIORITY_LABEL[selected.priority]}</Badge>
              {selected.module ? <Badge tone="neutral">{selected.module}</Badge> : null}
              {selected.assignedToName ? <Badge tone="info">Asignado: {selected.assignedToName}</Badge> : null}
            </div>

            {selected.description ? (
              <div className="text-sm text-ink whitespace-pre-wrap rounded-md border border-line p-3">
                {selected.description}
              </div>
            ) : null}

            {canManage ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-md border border-line p-3">
                <Field label="Estado">
                  <Select
                    value={selected.status}
                    disabled={busy}
                    onChange={(e) => void patch({ status: e.target.value as TicketStatus })}
                  >
                    {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => (
                      <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Prioridad">
                  <Select
                    value={selected.priority}
                    disabled={busy}
                    onChange={(e) => void patch({ priority: e.target.value as TicketPriority })}
                  >
                    {(Object.keys(PRIORITY_LABEL) as TicketPriority[]).map((p) => (
                      <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Asignado a">
                  <Select
                    value={selected.assignedTo || ''}
                    disabled={busy}
                    onChange={(e) => void patch({ assignedTo: e.target.value || null })}
                  >
                    <option value="">Sin asignar</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Resolución / respuesta final" className="md:col-span-3">
                  <Textarea
                    rows={3}
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    placeholder="Qué se hizo para resolverlo"
                  />
                </Field>
                <div className="md:col-span-3 flex flex-wrap gap-2 justify-end">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ resolution })}>
                    Guardar resolución
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy || selected.status === 'resolved' || selected.status === 'closed'}
                    onClick={() => void patch({ status: 'resolved', resolution })}
                  >
                    Marcar como resuelto
                  </Button>
                </div>
              </div>
            ) : selected.resolution ? (
              <Alert variant="success">
                <strong>Resolución:</strong> {selected.resolution}
              </Alert>
            ) : null}

            {!canManage && isOwner ? (
              <div className="flex gap-2">
                {selected.status === 'closed' || selected.status === 'resolved' ? (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ status: 'open' })}>
                    Reabrir
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void patch({ status: 'closed' })}>
                    Cerrar ticket
                  </Button>
                )}
              </div>
            ) : null}

            <div>
              <h3 className="text-sm font-semibold text-ink mb-2">Historial</h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {comments.map((c) =>
                  c.kind === 'event' ? (
                    <div key={c.id} className="text-xs text-ink-muted">
                      {fmtDate(c.createdAt)} · {c.authorName || 'Sistema'}: {c.body}
                    </div>
                  ) : (
                    <div
                      key={c.id}
                      className={`rounded-md border p-2 text-sm ${c.isInternal ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/20' : 'border-line'}`}
                    >
                      <div className="text-xs text-ink-muted mb-1">
                        {c.authorName || '—'} · {fmtDate(c.createdAt)}
                        {c.isInternal ? ' · nota interna' : ''}
                      </div>
                      <div className="whitespace-pre-wrap text-ink">{c.body}</div>
                    </div>
                  )
                )}
              </div>
            </div>

            {selected.status !== 'closed' ? (
              <div className="space-y-2">
                <Textarea
                  rows={3}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Escribe un comentario o respuesta…"
                />
                <div className="flex items-center justify-between">
                  {canManage ? (
                    <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={internal}
                        onChange={(e) => setInternal(e.target.checked)}
                        className="h-3.5 w-3.5 accent-brand-600"
                      />
                      Nota interna (no visible para el solicitante)
                    </label>
                  ) : (
                    <span />
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Send size={14} />}
                    disabled={busy || !reply.trim()}
                    onClick={() => void sendReply()}
                  >
                    Enviar
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
