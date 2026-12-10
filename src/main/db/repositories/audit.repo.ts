import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'

export type AuditSeverity = 'INFO' | 'WARN' | 'SECURITY' | 'ERROR'

export type AuditLogRow = {
  id: string
  tenantId: string
  userId?: string | null
  username: string
  userRole: string
  action: string
  module: string
  severity: AuditSeverity
  entityType?: string | null
  entityId?: string | null
  description: string
  detailsJson?: string | null
  ipAddress?: string | null
  status: 'success' | 'failed' | 'blocked'
  createdAt: string
}

export type RecordAuditLogInput = {
  tenantId: string
  userId?: string | null
  username: string
  userRole: string
  action: string
  module: string
  severity?: AuditSeverity
  entityType?: string | null
  entityId?: string | null
  description: string
  details?: Record<string, any> | null
  ipAddress?: string | null
  status?: 'success' | 'failed' | 'blocked'
}

export type ListAuditLogsQuery = {
  tenantId: string
  module?: string
  severity?: AuditSeverity
  username?: string
  search?: string
  startDate?: string
  endDate?: string
  limit?: number
  offset?: number
}

interface QueuedAuditLog extends RecordAuditLogInput {
  id: string
  now: string
  severity: AuditSeverity
  status: 'success' | 'failed' | 'blocked'
  detailsJson: string | null
}

const auditQueue: QueuedAuditLog[] = []
let flushTimer: NodeJS.Timeout | null = null

/**
 * Vacía la cola en memoria de logs de auditoría en una sola transacción atómica
 * de SQLite WAL para garantizar máximo rendimiento sin ralentizar la interfaz.
 */
export function flushAuditQueue(): void {
  if (auditQueue.length === 0) return
  const batch = auditQueue.splice(0, auditQueue.length)
  try {
    const db = getDb()
    const stmt = db.prepare(
      `INSERT INTO system_audit_logs (
        id, tenant_id, user_id, username, user_role, action, module, severity,
        entity_type, entity_id, description, details_json, ip_address, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const runBatch = db.transaction((rows: QueuedAuditLog[]) => {
      for (const r of rows) {
        stmt.run(
          r.id,
          r.tenantId,
          r.userId || null,
          r.username,
          r.userRole,
          r.action,
          r.module,
          r.severity,
          r.entityType || null,
          r.entityId || null,
          r.description,
          r.detailsJson,
          r.ipAddress || null,
          r.status,
          r.now
        )
      }
    })
    runBatch(batch)
  } catch (err) {
    console.error('[AuditBuffer] Error escribiendo lote de auditoría en SQLite:', err)
  }
}

function scheduleFlush(): void {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushAuditQueue()
  }, 250)
}

export function recordAuditLog(input: RecordAuditLogInput): AuditLogRow {
  const id = uuidv4()
  const now = new Date().toISOString()
  const severity = input.severity || 'INFO'
  const status = input.status || 'success'
  const detailsJson = input.details ? JSON.stringify(input.details) : null

  auditQueue.push({
    ...input,
    id,
    now,
    severity,
    status,
    detailsJson
  })

  // Si la cola se llena con 8 o más eventos, procesar inmediatamente en microtarea
  if (auditQueue.length >= 8) {
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    setImmediate(flushAuditQueue)
  } else {
    scheduleFlush()
  }

  return {
    id,
    tenantId: input.tenantId,
    userId: input.userId,
    username: input.username,
    userRole: input.userRole,
    action: input.action,
    module: input.module,
    severity,
    entityType: input.entityType,
    entityId: input.entityId,
    description: input.description,
    detailsJson,
    ipAddress: input.ipAddress,
    status,
    createdAt: now
  }
}

export function listAuditLogs(query: ListAuditLogsQuery): {
  items: AuditLogRow[]
  total: number
} {
  // Garantizar que la consulta siempre lea los logs más recientes vaciando el buffer primero
  flushAuditQueue()
  const db = getDb()
  const limit = Math.min(200, Math.max(1, query.limit || 50))
  const offset = Math.max(0, query.offset || 0)

  let whereClauses = ['tenant_id = ?']
  const params: any[] = [query.tenantId]

  if (query.module && query.module !== 'all') {
    whereClauses.push('module = ?')
    params.push(query.module)
  }

  if (query.severity && query.severity !== ('all' as any)) {
    whereClauses.push('severity = ?')
    params.push(query.severity)
  }

  if (query.username) {
    whereClauses.push('username LIKE ?')
    params.push(`%${query.username.trim()}%`)
  }

  if (query.search) {
    whereClauses.push('(description LIKE ? OR action LIKE ? OR entity_id LIKE ?)')
    const s = `%${query.search.trim()}%`
    params.push(s, s, s)
  }

  if (query.startDate) {
    whereClauses.push('created_at >= ?')
    params.push(query.startDate.trim())
  }

  if (query.endDate) {
    const endRaw = query.endDate.trim()
    whereClauses.push('created_at <= ?')
    params.push(endRaw.length === 10 ? `${endRaw}T23:59:59.999Z` : endRaw)
  }

  const whereStr = whereClauses.join(' AND ')

  const countRow = db
    .prepare(`SELECT COUNT(*) as c FROM system_audit_logs WHERE ${whereStr}`)
    .get(...params) as any
  const total = countRow?.c || 0

  const items = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, user_id as userId, username, user_role as userRole,
        action, module, severity, entity_type as entityType, entity_id as entityId,
        description, details_json as detailsJson, ip_address as ipAddress, status,
        created_at as createdAt
       FROM system_audit_logs
       WHERE ${whereStr}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as AuditLogRow[]

  return { items, total }
}

export function getAuditStats(params: { tenantId: string }): {
  totalLogs: number
  infoCount: number
  warnCount: number
  securityCount: number
  errorCount: number
  recent24hCount: number
} {
  flushAuditQueue()
  const db = getDb()
  const row = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN severity = 'INFO' THEN 1 ELSE 0 END) as infoC,
        SUM(CASE WHEN severity = 'WARN' THEN 1 ELSE 0 END) as warnC,
        SUM(CASE WHEN severity = 'SECURITY' THEN 1 ELSE 0 END) as secC,
        SUM(CASE WHEN severity = 'ERROR' THEN 1 ELSE 0 END) as errC,
        SUM(CASE WHEN created_at >= datetime('now','-1 day') THEN 1 ELSE 0 END) as recentC
       FROM system_audit_logs
       WHERE tenant_id = ?`
    )
    .get(params.tenantId) as any

  return {
    totalLogs: Number(row?.total || 0),
    infoCount: Number(row?.infoC || 0),
    warnCount: Number(row?.warnC || 0),
    securityCount: Number(row?.secC || 0),
    errorCount: Number(row?.errC || 0),
    recent24hCount: Number(row?.recentC || 0)
  }
}
