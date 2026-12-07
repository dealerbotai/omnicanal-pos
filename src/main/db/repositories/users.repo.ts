import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { hashPassword } from '../../security/passwords'
import { isRole, type Permission, type Role } from '../../../shared/auth/permissions'

export type UserInput = {
  tenantId: string
  id?: string
  username: string
  displayName?: string | null
  role: Role
  password?: string
  isActive?: boolean
  allowedModules?: string[] | null
  customPermissions?: Permission[] | null
}

const FIELDS = `u.id, u.tenant_id as tenantId, u.username, u.display_name as displayName,
        u.role, u.is_active as isActive, u.allowed_modules as allowedModules,
        u.custom_permissions as customPermissions,
        u.last_login_at as lastLoginAt,
        u.created_at as createdAt, u.updated_at as updatedAt`
const BASE_SELECT = `SELECT ${FIELDS} FROM users u`

export function listUsers(params: { tenantId: string }) {
  const db = getDb()
  const rows = db.prepare(`${BASE_SELECT} WHERE u.tenant_id=? ORDER BY u.username ASC`).all(params.tenantId) as any[]
  return rows.map((r) => ({
    ...r,
    allowedModules: r.allowedModules ? safeParseJson(r.allowedModules) : null,
    customPermissions: r.customPermissions ? safeParseJson(r.customPermissions) : null
  }))
}

function safeParseJson(val: any) {
  try {
    return typeof val === 'string' ? JSON.parse(val) : val
  } catch {
    return []
  }
}

export function getCandidatesForAuth(params: {
  tenantId?: string
  licenseKey?: string
  username: string
}): any[] {
  const db = getDb()
  const u = (params.username || '').trim().toLowerCase()
  if (!u) return []

  let targetTenantId = params.tenantId?.trim() || undefined
  if (params.licenseKey?.trim()) {
    const cleanKey = params.licenseKey.trim().toUpperCase()
    const tRow = db
      .prepare(
        `SELECT t.id FROM tenants t
         LEFT JOIN licenses l ON l.tenant_id = t.id
         WHERE UPPER(TRIM(IFNULL(t.license_key,''))) = ?
            OR UPPER(TRIM(IFNULL(l.license_key,''))) = ?
            OR LOWER(t.slug) = LOWER(?)
            OR LOWER(t.id) = LOWER(?)
         LIMIT 1`
      )
      .get(cleanKey, cleanKey, params.licenseKey.trim(), params.licenseKey.trim()) as { id: string } | undefined
    if (tRow) {
      targetTenantId = tRow.id
    }
  } else if (targetTenantId) {
    // Permitir que targetTenantId coincida por id, slug o license_key
    const tRow = db
      .prepare(
        `SELECT t.id FROM tenants t
         LEFT JOIN licenses l ON l.tenant_id = t.id
         WHERE LOWER(t.id) = LOWER(?)
            OR LOWER(t.slug) = LOWER(?)
            OR UPPER(TRIM(IFNULL(t.license_key,''))) = UPPER(TRIM(?))
            OR UPPER(TRIM(IFNULL(l.license_key,''))) = UPPER(TRIM(?))
         LIMIT 1`
      )
      .get(targetTenantId, targetTenantId, targetTenantId, targetTenantId) as { id: string } | undefined
    if (tRow) {
      targetTenantId = tRow.id
    }
  }

  const results: any[] = []
  if (targetTenantId) {
    const exactRows = db
      .prepare(
        `SELECT ${FIELDS}, u.password_hash as passwordHash
         FROM users u
         WHERE u.tenant_id = ? AND u.username = ?`
      )
      .all(targetTenantId, u) as any[]
    for (const r of exactRows) {
      r.allowedModules = r.allowedModules ? safeParseJson(r.allowedModules) : null
      r.customPermissions = r.customPermissions ? safeParseJson(r.customPermissions) : null
      results.push(r)
    }
  }

  // Agregar resto de candidatos con ese username (priorizando superadmin y empresas creadas recientemente)
  const otherRows = db
    .prepare(
      `SELECT ${FIELDS}, u.password_hash as passwordHash
       FROM users u
       LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE u.username = ?
       ORDER BY (u.role = 'superadmin') DESC,
                (u.tenant_id <> 'eskinboots' AND u.tenant_id <> 'system') DESC,
                t.created_at DESC`
    )
    .all(u) as any[]

  for (const r of otherRows) {
    if (!results.some((x) => x.id === r.id)) {
      r.allowedModules = r.allowedModules ? safeParseJson(r.allowedModules) : null
      r.customPermissions = r.customPermissions ? safeParseJson(r.customPermissions) : null
      results.push(r)
    }
  }

  return results
}

export function getUserForAuth(params: { tenantId?: string; username: string }) {
  const candidates = getCandidatesForAuth(params)
  return candidates[0] || null
}

export function touchLastLogin(userId: string) {
  const db = getDb()
  db.prepare(`UPDATE users SET last_login_at=datetime('now','utc'), updated_at=datetime('now','utc') WHERE id=?`).run(
    userId
  )
}

export function saveUser(input: UserInput) {
  const db = getDb()
  const username = (input.username || '').trim().toLowerCase()
  const displayName = (input.displayName || '').trim() || username
  if (!username) throw new Error('El usuario es obligatorio')
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('El usuario debe tener de 3 a 32 caracteres (letras, números, ., _ o -)')
  }
  if (!isRole(input.role)) throw new Error('Rol inválido')
  if (input.password !== undefined && input.password !== '' && input.password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres')
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE tenant_id=? AND username=? AND id<>?')
    .get(input.tenantId, username, input.id || '') as any
  if (dup) throw new Error(`Ya existe el usuario "${username}"`)

  const run = db.transaction(() => {
    let id = input.id
    const modulesJson =
      Array.isArray(input.allowedModules) && input.allowedModules.length > 0
        ? JSON.stringify(input.allowedModules)
        : null
    const permsJson =
      Array.isArray(input.customPermissions) && input.customPermissions.length > 0
        ? JSON.stringify(input.customPermissions)
        : null

    if (id) {
      const exists = db.prepare('SELECT id FROM users WHERE id=? AND tenant_id=?').get(id, input.tenantId) as any
      if (!exists) throw new Error('Usuario no encontrado')
      const passwordHash = input.password ? hashPassword(input.password) : null
      if (passwordHash) {
        db.prepare(
          `UPDATE users SET username=?, display_name=?, role=?, is_active=?, allowed_modules=?, custom_permissions=?, password_hash=?,
           updated_at=datetime('now','utc') WHERE id=? AND tenant_id=?`
        ).run(
          username,
          displayName,
          input.role,
          input.isActive === false ? 0 : 1,
          modulesJson,
          permsJson,
          passwordHash,
          id,
          input.tenantId
        )
      } else {
        db.prepare(
          `UPDATE users SET username=?, display_name=?, role=?, is_active=?, allowed_modules=?, custom_permissions=?,
           updated_at=datetime('now','utc') WHERE id=? AND tenant_id=?`
        ).run(
          username,
          displayName,
          input.role,
          input.isActive === false ? 0 : 1,
          modulesJson,
          permsJson,
          id,
          input.tenantId
        )
      }
    } else {
      if (!input.password) throw new Error('La contraseña es obligatoria al crear un usuario')
      id = uuidv4()
      db.prepare(
        `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, custom_permissions, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
      ).run(
        id,
        input.tenantId,
        username,
        hashPassword(input.password),
        displayName,
        input.role,
        input.isActive === false ? 0 : 1,
        modulesJson,
        permsJson
      )
    }
    return id as string
  })

  const id = run()
  return listUsers({ tenantId: input.tenantId }).find((u) => u.id === id) ?? null
}
