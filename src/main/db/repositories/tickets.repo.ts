import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import type {
  SupportTicket,
  SupportTicketComment,
  TicketPriority,
  TicketStatus,
  TicketType
} from '../../../shared/types/contracts/platform.contract'

export const TICKET_TYPES: TicketType[] = [
  'incident',
  'change_request',
  'area_request',
  'anomaly',
  'support'
]
export const TICKET_PRIORITIES: TicketPriority[] = ['low', 'medium', 'high', 'critical']
export const TICKET_STATUSES: TicketStatus[] = ['open', 'in_progress', 'waiting', 'resolved', 'closed']

const TICKET_SELECT = `SELECT t.id, t.tenant_id as tenantId, tn.name as tenantName, t.folio, t.type, t.priority,
    t.status, t.title, t.description, t.module, t.created_by as createdBy,
    t.created_by_name as createdByName, t.assigned_to as assignedTo,
    t.assigned_to_name as assignedToName, t.resolution, t.created_at as createdAt,
    t.updated_at as updatedAt, t.resolved_at as resolvedAt,
    (SELECT COUNT(*) FROM support_ticket_comments c WHERE c.ticket_id = t.id AND c.kind = 'comment') as commentCount
  FROM support_tickets t
  LEFT JOIN tenants tn ON tn.id = t.tenant_id`

/** tenantId = null → ámbito global (todas las empresas), solo para superadmin. */
export type TicketScope = {
  tenantId: string | null
  /** Si se define, restringe a los tickets creados por ese usuario. */
  onlyCreatedBy?: string
}

function scopeWhere(scope: TicketScope, where: string[], args: unknown[]) {
  if (scope.tenantId) {
    where.push('t.tenant_id = ?')
    args.push(scope.tenantId)
  }
  if (scope.onlyCreatedBy) {
    where.push('t.created_by = ?')
    args.push(scope.onlyCreatedBy)
  }
}

export function listTickets(
  scope: TicketScope,
  filters: {
    q?: string
    status?: string
    type?: string
    priority?: string
    assignedTo?: string
    limit?: number
  }
): SupportTicket[] {
  const where: string[] = []
  const args: unknown[] = []
  scopeWhere(scope, where, args)
  if (filters.status === 'active') where.push("t.status IN ('open','in_progress','waiting')")
  else if (filters.status && TICKET_STATUSES.includes(filters.status as TicketStatus)) {
    where.push('t.status = ?')
    args.push(filters.status)
  }
  if (filters.type && TICKET_TYPES.includes(filters.type as TicketType)) {
    where.push('t.type = ?')
    args.push(filters.type)
  }
  if (filters.priority && TICKET_PRIORITIES.includes(filters.priority as TicketPriority)) {
    where.push('t.priority = ?')
    args.push(filters.priority)
  }
  if (filters.assignedTo) {
    where.push('t.assigned_to = ?')
    args.push(filters.assignedTo)
  }
  const q = (filters.q || '').trim()
  if (q) {
    where.push(
      "(t.title LIKE ? OR t.folio LIKE ? OR IFNULL(t.description,'') LIKE ? OR IFNULL(t.created_by_name,'') LIKE ?)"
    )
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500)
  args.push(limit)
  return getDb()
    .prepare(
      `${TICKET_SELECT}
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY CASE t.status WHEN 'closed' THEN 2 WHEN 'resolved' THEN 1 ELSE 0 END,
                CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                t.created_at DESC
       LIMIT ?`
    )
    .all(...args) as SupportTicket[]
}

export function getTicket(scope: TicketScope, id: string): SupportTicket | null {
  const where: string[] = ['t.id = ?']
  const args: unknown[] = [id]
  scopeWhere(scope, where, args)
  return (
    (getDb()
      .prepare(`${TICKET_SELECT} WHERE ${where.join(' AND ')}`)
      .get(...args) as SupportTicket | undefined) ?? null
  )
}

export function listTicketComments(
  ticketId: string,
  includeInternal: boolean,
  tenantId?: string
): SupportTicketComment[] {
  const where = ['ticket_id = ?']
  const args: unknown[] = [ticketId]
  if (tenantId) {
    where.push('tenant_id = ?')
    args.push(tenantId)
  }
  if (!includeInternal) {
    where.push('is_internal = 0')
  }
  const rows = getDb()
    .prepare(
      `SELECT id, ticket_id as ticketId, kind, author_id as authorId, author_name as authorName,
              body, is_internal as isInternal, created_at as createdAt
       FROM support_ticket_comments
       WHERE ${where.join(' AND ')}
       ORDER BY created_at ASC, rowid ASC`
    )
    .all(...args) as any[]
  return rows.map((r) => ({ ...r, isInternal: !!r.isInternal }))
}

function insertComment(params: {
  ticketId: string
  tenantId: string
  kind: 'comment' | 'event'
  authorId: string | null
  authorName: string | null
  body: string
  isInternal?: boolean
}) {
  getDb()
    .prepare(
      `INSERT INTO support_ticket_comments (id, ticket_id, tenant_id, kind, author_id, author_name, body, is_internal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      uuidv4(),
      params.ticketId,
      params.tenantId,
      params.kind,
      params.authorId,
      params.authorName,
      params.body,
      params.isInternal ? 1 : 0
    )
}

/** Folio único entre terminales offline: TK-AAMMDD-XXXX (sufijo aleatorio). */
function nextFolio(tenantId: string): string {
  const d = new Date()
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  for (let i = 0; i < 10; i++) {
    const folio = `TK-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const hit = getDb().prepare('SELECT 1 FROM support_tickets WHERE tenant_id = ? AND folio = ?').get(tenantId, folio)
    if (!hit) return folio
  }
  return `TK-${ymd}-${uuidv4().slice(0, 6).toUpperCase()}`
}

export function createTicket(params: {
  tenantId: string
  title: string
  description?: string
  type: TicketType
  priority?: TicketPriority
  module?: string
  userId: string
  userName: string
}): SupportTicket {
  const title = params.title.trim()
  if (title.length < 4) throw new Error('El título debe tener al menos 4 caracteres')
  if (!TICKET_TYPES.includes(params.type)) throw new Error('Tipo de ticket inválido')
  const priority = TICKET_PRIORITIES.includes(params.priority as TicketPriority)
    ? (params.priority as TicketPriority)
    : 'medium'
  const db = getDb()
  const id = uuidv4()
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO support_tickets
        (id, tenant_id, folio, type, priority, status, title, description, module, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.tenantId,
      nextFolio(params.tenantId),
      params.type,
      priority,
      title.slice(0, 200),
      (params.description || '').trim().slice(0, 5000) || null,
      (params.module || '').trim().slice(0, 80) || null,
      params.userId,
      params.userName
    )
    insertComment({
      ticketId: id,
      tenantId: params.tenantId,
      kind: 'event',
      authorId: params.userId,
      authorName: params.userName,
      body: 'Ticket creado'
    })
  })
  tx()
  return getTicket({ tenantId: null }, id)!
}

export function addTicketComment(params: {
  ticket: SupportTicket
  body: string
  isInternal: boolean
  userId: string
  userName: string
}): SupportTicket {
  const body = params.body.trim()
  if (!body) throw new Error('El comentario no puede estar vacío')
  insertComment({
    ticketId: params.ticket.id,
    tenantId: params.ticket.tenantId,
    kind: 'comment',
    authorId: params.userId,
    authorName: params.userName,
    body: body.slice(0, 5000),
    isInternal: params.isInternal
  })
  getDb()
    .prepare("UPDATE support_tickets SET updated_at = datetime('now','utc') WHERE id = ? AND tenant_id = ?")
    .run(params.ticket.id, params.ticket.tenantId)
  return getTicket({ tenantId: null }, params.ticket.id)!
}

export function updateTicket(params: {
  ticket: SupportTicket
  status?: TicketStatus
  priority?: TicketPriority
  assignedTo?: string | null
  resolution?: string
  userId: string
  userName: string
}): SupportTicket {
  const db = getDb()
  const t = params.ticket
  const sets: string[] = ["updated_at = datetime('now','utc')"]
  const args: unknown[] = []
  const events: string[] = []

  if (params.status && params.status !== t.status) {
    if (!TICKET_STATUSES.includes(params.status)) throw new Error('Estado inválido')
    sets.push('status = ?')
    args.push(params.status)
    if (params.status === 'resolved' || params.status === 'closed') {
      if (!t.resolvedAt) sets.push("resolved_at = datetime('now','utc')")
    } else {
      sets.push('resolved_at = NULL')
    }
    events.push(`Estado: ${t.status} → ${params.status}`)
  }
  if (params.priority && params.priority !== t.priority) {
    if (!TICKET_PRIORITIES.includes(params.priority)) throw new Error('Prioridad inválida')
    sets.push('priority = ?')
    args.push(params.priority)
    events.push(`Prioridad: ${t.priority} → ${params.priority}`)
  }
  if (params.assignedTo !== undefined && (params.assignedTo || null) !== t.assignedTo) {
    if (params.assignedTo) {
      const agent = db
        .prepare(
          "SELECT id, COALESCE(display_name, username) as name FROM users WHERE id = ? AND is_active = 1 AND (tenant_id = ? OR role = 'superadmin')"
        )
        .get(params.assignedTo, t.tenantId) as { id: string; name: string } | undefined
      if (!agent) throw new Error('Usuario asignado no encontrado')
      sets.push('assigned_to = ?', 'assigned_to_name = ?')
      args.push(agent.id, agent.name)
      events.push(`Asignado a ${agent.name}`)
      if (t.status === 'open' && !params.status) {
        sets.push("status = 'in_progress'")
        events.push('Estado: open → in_progress')
      }
    } else {
      sets.push('assigned_to = NULL', 'assigned_to_name = NULL')
      events.push('Asignación removida')
    }
  }
  if (params.resolution !== undefined && params.resolution.trim() !== (t.resolution || '')) {
    sets.push('resolution = ?')
    args.push(params.resolution.trim().slice(0, 5000) || null)
    events.push('Resolución actualizada')
  }
  if (events.length === 0) return t

  const tx = db.transaction(() => {
    db.prepare(`UPDATE support_tickets SET ${sets.join(', ')} WHERE id = ? AND tenant_id = ?`).run(
      ...args,
      t.id,
      t.tenantId
    )
    for (const body of events) {
      insertComment({
        ticketId: t.id,
        tenantId: t.tenantId,
        kind: 'event',
        authorId: params.userId,
        authorName: params.userName,
        body
      })
    }
  })
  tx()
  return getTicket({ tenantId: null }, t.id)!
}

export function ticketStats(scope: TicketScope) {
  const where: string[] = []
  const args: unknown[] = []
  scopeWhere(scope, where, args)
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) as total,
        SUM(status='open') as open, SUM(status='in_progress') as in_progress,
        SUM(status='waiting') as waiting, SUM(status='resolved') as resolved,
        SUM(status='closed') as closed,
        SUM(priority='critical' AND status IN ('open','in_progress','waiting')) as critical,
        SUM(assigned_to IS NULL AND status IN ('open','in_progress','waiting')) as unassigned
       FROM support_tickets t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`
    )
    .get(...args) as Record<string, number | null>
  const n = (v: number | null | undefined) => v ?? 0
  return {
    total: n(row.total),
    open: n(row.open),
    in_progress: n(row.in_progress),
    waiting: n(row.waiting),
    resolved: n(row.resolved),
    closed: n(row.closed),
    critical: n(row.critical),
    unassigned: n(row.unassigned)
  }
}

export function listTicketAgents(tenantId: string | null) {
  const args: unknown[] = []
  let sql = `SELECT id, COALESCE(display_name, username) as name, role FROM users
             WHERE is_active = 1 AND role IN ('superadmin','admin','supervisor')`
  if (tenantId) {
    sql += " AND (tenant_id = ? OR role = 'superadmin')"
    args.push(tenantId)
  }
  return getDb().prepare(sql + ' ORDER BY name ASC').all(...args) as {
    id: string
    name: string
    role: string
  }[]
}
