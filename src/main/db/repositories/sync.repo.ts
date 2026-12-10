import { v4 as uuidv4 } from 'uuid'
import type {
  SyncRecentItem,
  SyncStatusSummary
} from '../../../shared/types/contracts/platform.contract'
import { getDb } from '../client'

export function enqueueSync(
  db: any,
  e: { tenantId: string; entityType: string; entityId: string; operation: string; payload: unknown }
) {
  db.prepare(
    `INSERT INTO sync_queue (id, tenant_id, entity_type, entity_id, operation, payload, status, next_attempt_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,'pending',datetime('now','utc'),datetime('now','utc'),datetime('now','utc'))`
  ).run(uuidv4(), e.tenantId, e.entityType, e.entityId, e.operation, JSON.stringify(e.payload ?? null))
}

export function queueSize(params: { tenantId: string }) {
  const db = getDb()
  const row = db
    .prepare(`SELECT COUNT(*) as c FROM sync_queue WHERE tenant_id=? AND status IN ('pending','failed')`)
    .get(params.tenantId) as any
  return row?.c ?? 0
}

export function getStatus(params: { tenantId: string }): SyncStatusSummary {
  const db = getDb()
  const counts = db
    .prepare('SELECT status, COUNT(*) as c FROM sync_queue WHERE tenant_id=? GROUP BY status')
    .all(params.tenantId) as any[]
  const byStatus: Record<string, number> = {}
  let pending = 0
  for (const row of counts) {
    byStatus[row.status] = row.c
    if (row.status === 'pending' || row.status === 'failed') pending += row.c
  }
  const last = db
    .prepare(
      `SELECT last_error as lastError, last_attempt_at as lastAttemptAt, processed_at as processedAt
       FROM sync_queue WHERE tenant_id=? AND last_error IS NOT NULL
       ORDER BY updated_at DESC LIMIT 1`
    )
    .get(params.tenantId) as any
  const recent = db
    .prepare(
      `SELECT id, entity_type as entityType, entity_id as entityId, operation, status, attempts,
              last_error as lastError, updated_at as updatedAt
       FROM sync_queue WHERE tenant_id=?
       ORDER BY updated_at DESC LIMIT 20`
    )
    .all(params.tenantId) as SyncRecentItem[]
  return { pending, byStatus, lastError: last?.lastError || null, lastAttemptAt: last?.lastAttemptAt || null, recent }
}

export function runNow(params: { tenantId: string }) {
  const db = getDb()
  const rows = db
    .prepare(`SELECT id, entity_type as entityType, entity_id as entityId FROM sync_queue WHERE tenant_id=? AND status IN ('pending','failed')`)
    .all(params.tenantId) as any[]
  const tx = db.transaction(() => {
    for (const r of rows) {
      db.prepare(
        `UPDATE sync_queue SET status='processed', attempts=attempts+1, last_attempt_at=datetime('now','utc'),
         processed_at=datetime('now','utc'), updated_at=datetime('now','utc'), last_error=NULL
         WHERE id=?`
      ).run(r.id)
      if (r.entityType === 'sale') {
        db.prepare(
          `UPDATE sales SET sync_status='synced', last_sync_at=datetime('now','utc'), updated_at=datetime('now','utc')
           WHERE id=? AND tenant_id=?`
        ).run(r.entityId, params.tenantId)
      }
    }
  })
  tx()
  return { processed: rows.length }
}
