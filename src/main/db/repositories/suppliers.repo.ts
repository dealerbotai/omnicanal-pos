import { v4 as uuidv4 } from 'uuid'
import type { SupplierRow } from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

export type SupplierInput = {
  tenantId: string
  id?: string
  name: string
  contactName?: string | null
  taxId?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  city?: string | null
  website?: string | null
  notes?: string | null
  isActive?: boolean
}

const BASE_SELECT = `SELECT s.id, s.tenant_id as tenantId, s.code, s.name,
        s.contact_name as contactName, s.tax_id as taxId, s.email, s.phone,
        s.address, s.city, s.website, s.notes, s.is_active as isActive,
        s.created_at as createdAt, s.updated_at as updatedAt
 FROM suppliers s`

export function listSuppliers(params: {
  tenantId: string
  q?: string
  includeInactive?: boolean
  limit?: number
  offset?: number
}): SupplierRow[] {
  const db = getDb()
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 300)
  const offset = Math.max(params.offset ?? 0, 0)
  const where: string[] = ['s.tenant_id = ?']
  const args: unknown[] = [params.tenantId]
  if (!params.includeInactive) where.push('s.is_active = 1')
  const q = (params.q || '').trim()
  if (q) {
    where.push('(s.name LIKE ? OR IFNULL(s.contact_name,\'\') LIKE ? OR IFNULL(s.email,\'\') LIKE ? OR IFNULL(s.phone,\'\') LIKE ? OR IFNULL(s.tax_id,\'\') LIKE ?)')
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
  }
  args.push(limit, offset)
  return db
    .prepare(
      `${BASE_SELECT}
       WHERE ${where.join(' AND ')}
       ORDER BY s.name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...args) as SupplierRow[]
}

export function getSupplierById(params: { tenantId: string; id: string }): SupplierRow | null {
  const db = getDb()
  const row = db.prepare(`${BASE_SELECT} WHERE s.tenant_id=? AND s.id=?`).get(params.tenantId, params.id)
  return (row as SupplierRow | undefined) || null
}

function nextSupplierCode(db: any, tenantId: string) {
  const row = db.prepare('SELECT COUNT(*) as c FROM suppliers WHERE tenant_id=?').get(tenantId) as any
  let n = (row?.c || 0) + 1
  let code = 'PRV' + String(n).padStart(5, '0')
  while (db.prepare('SELECT 1 FROM suppliers WHERE tenant_id=? AND code=?').get(tenantId, code)) {
    n++
    code = 'PRV' + String(n).padStart(5, '0')
  }
  return code
}

export function saveSupplier(input: SupplierInput) {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!name) throw new Error('El nombre del proveedor es obligatorio')

  const run = db.transaction(() => {
    let id = input.id
    if (id) {
      const exists = db.prepare('SELECT id FROM suppliers WHERE tenant_id=? AND id=?').get(input.tenantId, id)
      if (!exists) throw new Error('Proveedor no encontrado')
      db.prepare(
        `UPDATE suppliers SET name=?, contact_name=?, tax_id=?, email=?, phone=?, address=?, city=?,
         website=?, notes=?, is_active=?, updated_at=datetime('now','utc'), version=version+1
         WHERE id=? AND tenant_id=?`
      ).run(
        name,
        input.contactName || null,
        input.taxId || null,
        input.email || null,
        input.phone || null,
        input.address || null,
        input.city || null,
        input.website || null,
        input.notes || null,
        input.isActive === false ? 0 : 1,
        id,
        input.tenantId
      )
    } else {
      id = uuidv4()
      const code = nextSupplierCode(db, input.tenantId)
      db.prepare(
        `INSERT INTO suppliers (id, tenant_id, code, name, contact_name, tax_id, email, phone, address, city,
           website, notes, is_active, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        id,
        input.tenantId,
        code,
        name,
        input.contactName || null,
        input.taxId || null,
        input.email || null,
        input.phone || null,
        input.address || null,
        input.city || null,
        input.website || null,
        input.notes || null,
        input.isActive === false ? 0 : 1
      )
    }
    return id as string
  })

  const id = run()
  return getSupplierById({ tenantId: input.tenantId, id })!
}

export function removeSupplier(params: { tenantId: string; id: string }) {
  const db = getDb()
  const res = db
    .prepare(
      `UPDATE suppliers SET is_active=0, updated_at=datetime('now','utc'), version=version+1
       WHERE tenant_id=? AND id=?`
    )
    .run(params.tenantId, params.id)
  if (res.changes === 0) throw new Error('Proveedor no encontrado')
  return { ok: true, id: params.id }
}
