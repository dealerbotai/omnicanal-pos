import { v4 as uuidv4 } from 'uuid'
import type { WarehouseRow } from '../../../shared/types/contracts/commercial.contract'
import { getDb } from '../client'

export type WarehouseInput = {
  tenantId: string
  id?: string
  code: string
  name: string
  roleType: 'warehouse' | 'pos' | 'mixed'
  isDefault?: boolean
  isActive?: boolean
  address?: string | null
  phone?: string | null
  email?: string | null
}

const BASE_SELECT = `SELECT w.id, w.tenant_id as tenantId, w.code, w.name, w.role_type as roleType,
        w.is_default as isDefault, w.is_active as isActive, w.address, w.phone, w.email,
        w.created_at as createdAt, w.updated_at as updatedAt
 FROM warehouses w`

export function listWarehouses(params: {
  tenantId: string
  includeInactive?: boolean
}): WarehouseRow[] {
  const db = getDb()
  const where = params.includeInactive ? 'w.tenant_id=?' : 'w.tenant_id=? AND w.is_active=1'
  const rows = db
    .prepare(
      `${BASE_SELECT}
       LEFT JOIN (
         SELECT warehouse_id, COUNT(*) as skus, IFNULL(SUM(quantity_on_hand),0) as units
         FROM inventory GROUP BY warehouse_id
       ) inv ON inv.warehouse_id = w.id
       WHERE ${where}
       ORDER BY w.is_default DESC, w.name ASC`
    )
    .all(params.tenantId) as WarehouseRow[]
  for (const r of rows) {
    r.skus = r.skus ?? 0
    r.units = r.units ?? 0
  }
  return rows
}

export function getWarehouseById(params: { tenantId: string; id: string }): WarehouseRow | null {
  const db = getDb()
  const row = db.prepare(`${BASE_SELECT} WHERE tenant_id=? AND id=?`).get(params.tenantId, params.id)
  return (row as WarehouseRow | undefined) || null
}

export function saveWarehouse(input: WarehouseInput): WarehouseRow {
  const db = getDb()
  const code = (input.code || '').trim()
  const name = (input.name || '').trim()
  if (!code) throw new Error('El código del almacén es obligatorio')
  if (!name) throw new Error('El nombre del almacén es obligatorio')
  if (!['warehouse', 'pos', 'mixed'].includes(input.roleType)) throw new Error('Rol de nodo inválido')

  const dup = db
    .prepare('SELECT id FROM warehouses WHERE tenant_id=? AND code=? AND id<>?')
    .get(input.tenantId, code, input.id || '') as any
  if (dup) throw new Error(`Ya existe un nodo con el código "${code}"`)

  const run = db.transaction(() => {
    let id = input.id
    if (input.isDefault) {
      db.prepare('UPDATE warehouses SET is_default=0, updated_at=datetime(\'now\',\'utc\') WHERE tenant_id=?').run(
        input.tenantId
      )
    }
    if (id) {
      const exists = db.prepare('SELECT id FROM warehouses WHERE tenant_id=? AND id=?').get(input.tenantId, id) as any
      if (!exists) throw new Error('Almacén no encontrado')
      db.prepare(
        `UPDATE warehouses SET code=?, name=?, role_type=?, is_default=?, is_active=?, address=?, phone=?, email=?,
         updated_at=datetime('now','utc')
         WHERE id=? AND tenant_id=?`
      ).run(
        code,
        name,
        input.roleType,
        input.isDefault ? 1 : 0,
        input.isActive === false ? 0 : 1,
        input.address || null,
        input.phone || null,
        input.email || null,
        id,
        input.tenantId
      )
    } else {
      id = uuidv4()
      db.prepare(
        `INSERT INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, address, phone, email, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
      ).run(
        id,
        input.tenantId,
        code,
        name,
        input.roleType,
        input.isDefault ? 1 : 0,
        input.isActive === false ? 0 : 1,
        input.address || null,
        input.phone || null,
        input.email || null
      )
    }
    return id as string
  })

  const id = run()
  return getWarehouseById({ tenantId: input.tenantId, id })!
}
