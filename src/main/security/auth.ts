import type { AuthSession } from '../../shared/types/pos-api'
import { rolePermissions, isSuperAdmin, ALL_MODULE_IDS, type Permission } from '../../shared/auth/permissions'
import { getCandidatesForAuth, touchLastLogin } from '../db/repositories/users.repo'
import { getDb } from '../db/client'
import { verifyPassword } from './passwords'
import {
  activateLicenseFromCloud,
  syncAllActiveTenantsWithSupabase,
  syncQueueToSupabase
} from '../services/cloud-sync.service'

let session: AuthSession | null = null

const DEFAULT_TENANT_ID = 'eskinboots'

export function login(
  username: string,
  password: string,
  tenantId?: string,
  licenseKey?: string
): AuthSession {
  const cleanUsername = (username || '').trim().toLowerCase()
  const candidates = getCandidatesForAuth({
    tenantId: tenantId || undefined,
    licenseKey: licenseKey || undefined,
    username: cleanUsername
  })

  if (!candidates || candidates.length === 0) {
    throw new Error('Usuario o contraseña incorrectos')
  }

  // Si se especificó explícitamente una empresa o licencia, priorizar los usuarios de esa empresa
  let user: any = null
  for (const cand of candidates) {
    if (cand.isActive === 1 && verifyPassword(password || '', cand.passwordHash)) {
      user = cand
      break
    }
  }

  if (!user || user.isActive !== 1) {
    throw new Error('Usuario o contraseña incorrectos')
  }

  const db = getDb()
  const tenant = db.prepare('SELECT * FROM tenants WHERE id=?').get(user.tenantId) as any

  if (user.role !== 'superadmin' && tenant) {
    if (tenant.is_active !== 1) {
      throw new Error(`La empresa "${tenant.name}" se encuentra inactiva. Contacte al administrador.`)
    }
    if (tenant.license_status === 'suspended') {
      throw new Error(`La licencia de la empresa "${tenant.name}" está suspendida.`)
    }
    if (tenant.license_status === 'expired') {
      throw new Error(`La licencia de la empresa "${tenant.name}" ha vencido.`)
    }
  }

  let tenantAllowedModules: string[] = [...ALL_MODULE_IDS]
  let allowedModules: string[] = [...ALL_MODULE_IDS]
  if (user.role === 'superadmin') {
    tenantAllowedModules = [...ALL_MODULE_IDS, 'licenses']
    allowedModules = [...ALL_MODULE_IDS, 'licenses']
  } else {
    // Tolerancia resiliente: combinar módulos de tenants y de licenses
    const lic = db.prepare('SELECT allowed_modules FROM licenses WHERE tenant_id=?').get(user.tenantId) as any
    const rawModules = tenant?.allowed_modules || lic?.allowed_modules
    if (rawModules) {
      try {
        const parsed = JSON.parse(rawModules)
        if (Array.isArray(parsed) && parsed.length > 0) {
          tenantAllowedModules = parsed.includes('*') ? [...ALL_MODULE_IDS] : parsed
        }
      } catch {
        // fallback a todos
      }
    }

    if (lic?.allowed_modules) {
      try {
        const licParsed = JSON.parse(lic.allowed_modules)
        if (Array.isArray(licParsed)) {
          for (const m of licParsed) {
            if (!tenantAllowedModules.includes(m)) tenantAllowedModules.push(m)
          }
        }
      } catch {}
    }

    allowedModules = [...tenantAllowedModules]

    if (user.allowedModules && Array.isArray(user.allowedModules) && user.allowedModules.length > 0) {
      allowedModules = allowedModules.filter((m) => user.allowedModules!.includes(m))
    }
  }

  const effectivePermissions: Permission[] =
    user.role === 'superadmin'
      ? [...rolePermissions('superadmin')]
      : Array.isArray(user.customPermissions) && user.customPermissions.length > 0
        ? (user.customPermissions as Permission[])
        : [...rolePermissions(user.role)]

  touchLastLogin(user.id)
  session = {
    userId: user.id,
    tenantId: user.tenantId,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    permissions: effectivePermissions,
    lastLoginAt: user.lastLoginAt ?? null,
    allowedModules,
    tenantAllowedModules,
    isSuperAdmin: isSuperAdmin(user.role)
  }
  return session
}

export async function loginWithCloudSupport(params: {
  username: string
  password: string
  tenantId?: string
  licenseKey?: string
}): Promise<AuthSession> {
  const db = getDb()
  const targetKey = (params?.licenseKey || params?.tenantId || '').trim()

  if (targetKey && targetKey.toLowerCase() !== 'eskinboots' && targetKey.toLowerCase() !== 'system') {
    const localMatch = db
      .prepare(
        `SELECT t.id FROM tenants t
         LEFT JOIN licenses l ON l.tenant_id = t.id
         WHERE LOWER(t.id) = LOWER(?)
            OR LOWER(t.slug) = LOWER(?)
            OR UPPER(TRIM(IFNULL(t.license_key,''))) = UPPER(TRIM(?))
            OR UPPER(TRIM(IFNULL(l.license_key,''))) = UPPER(TRIM(?))
         LIMIT 1`
      )
      .get(targetKey, targetKey, targetKey, targetKey) as { id: string } | undefined

    if (!localMatch) {
      await activateLicenseFromCloud(targetKey).catch(() => null)
    } else {
      await syncQueueToSupabase({ tenantId: localMatch.id }).catch(() => null)
    }
  }

  let authSession: AuthSession
  try {
    authSession = login(params?.username, params?.password, params?.tenantId, params?.licenseKey)
  } catch (firstErr) {
    // Si el usuario A fue dado de alta en otra terminal X y ahora intenta iniciar sesión en esta terminal Y,
    // descubrimos y sincronizamos todas las empresas y tablas de usuarios desde Supabase y reintentamos.
    await syncAllActiveTenantsWithSupabase().catch(() => {})
    authSession = login(params?.username, params?.password, params?.tenantId, params?.licenseKey)
  }

  if (authSession.tenantId && authSession.tenantId !== 'system') {
    syncQueueToSupabase({ tenantId: authSession.tenantId, forceFull: true }).catch(() => {})
  }

  return authSession
}

export function logout(): void {
  session = null
}

export function getSession(): AuthSession | null {
  if (!session) return null
  try {
    const db = getDb()
    const userRow = db
      .prepare(
        'SELECT role, is_active, allowed_modules, custom_permissions, display_name FROM users WHERE id = ? AND tenant_id = ?'
      )
      .get(session.userId, session.tenantId) as any
    if (!userRow || userRow.is_active !== 1) {
      session = null
      return null
    }
    const tenant = db
      .prepare('SELECT allowed_modules FROM tenants WHERE id = ?')
      .get(session.tenantId) as any
    let tenantAllowedModules: string[] = [...ALL_MODULE_IDS]
    let allowedModules: string[] = [...ALL_MODULE_IDS]
    if (userRow.role === 'superadmin') {
      tenantAllowedModules = [...ALL_MODULE_IDS, 'licenses']
      allowedModules = [...ALL_MODULE_IDS, 'licenses']
    } else {
      if (tenant && tenant.allowed_modules) {
        try {
          const parsed = JSON.parse(tenant.allowed_modules)
          if (Array.isArray(parsed) && parsed.length > 0) {
            tenantAllowedModules = parsed.includes('*') ? [...ALL_MODULE_IDS] : parsed
            allowedModules = [...tenantAllowedModules]
          }
        } catch {
          // ignore
        }
      }
      if (userRow.allowed_modules) {
        try {
          const userMods = JSON.parse(userRow.allowed_modules)
          if (Array.isArray(userMods) && userMods.length > 0) {
            allowedModules = allowedModules.filter((m) => userMods.includes(m))
          }
        } catch {
          // ignore
        }
      }
    }
    let effectivePermissions: Permission[] = [...rolePermissions(userRow.role)]
    if (userRow.role !== 'superadmin' && userRow.custom_permissions) {
      try {
        const parsedPerms = JSON.parse(userRow.custom_permissions)
        if (Array.isArray(parsedPerms) && parsedPerms.length > 0) {
          effectivePermissions = parsedPerms as Permission[]
        }
      } catch {
        // ignore
      }
    }
    session = {
      ...session,
      role: userRow.role,
      displayName: userRow.display_name || session.username,
      permissions: effectivePermissions,
      allowedModules,
      tenantAllowedModules,
      isSuperAdmin: isSuperAdmin(userRow.role)
    }
  } catch {
    // fallback to existing session
  }
  return session
}

export function requireAuth(): AuthSession {
  if (!session) throw new Error('Sesión no iniciada')
  return session
}

export function requirePermission(permission: Permission): AuthSession {
  const current = requireAuth()
  if (current.isSuperAdmin) return current
  if (!current.permissions.includes(permission)) {
    throw new Error(`Permiso denegado: ${permission}`)
  }
  return current
}

/**
 * Resuelve de forma segura el tenantId para cualquier operación IPC:
 * - Si hay un usuario de empresa autenticado (no superadmin), fuerza estrictamente su session.tenantId.
 * - Si es superadmin, usa el tenant solicitado (o 'eskinboots' si el tenant de sesión es 'system').
 */
export function resolveTenantId(requestedTenantId?: string): string {
  if (session && !session.isSuperAdmin && session.tenantId && session.tenantId !== 'system') {
    return session.tenantId
  }
  if (requestedTenantId && requestedTenantId !== 'system') {
    return requestedTenantId
  }
  if (session?.tenantId && session.tenantId !== 'system') {
    return session.tenantId
  }
  return DEFAULT_TENANT_ID
}

/**
 * Resuelve el warehouseId asegurando que pertenezca al tenant activo.
 * Si recibe 'main' para una empresa cuyo almacén principal es '<tenantId>-wh-main',
 * lo traduce automáticamente al ID real del almacén de esa empresa.
 */
export function resolveWarehouseId(tenantId: string, requestedWarehouseId?: string): string {
  const db = getDb()
  const req = (requestedWarehouseId || 'main').trim()
  if (req === 'all') return 'all'

  // 1. Verificar si existe un almacén en este tenant cuyo id o code coincida con req
  const exact = db
    .prepare(
      `SELECT id FROM warehouses
       WHERE tenant_id = ? AND (id = ? OR code = ?)
       ORDER BY (id = ?) DESC, is_default DESC, created_at ASC
       LIMIT 1`
    )
    .get(tenantId, req, req, req) as { id: string } | undefined

  if (exact) return exact.id

  // 2. Si el warehouse solicitado pertenece a otra empresa (p. ej. 'main' de eskinboots),
  // devolver el almacén por defecto de la empresa actual
  const fallback = db
    .prepare(
      `SELECT id FROM warehouses
       WHERE tenant_id = ? AND is_active = 1
       ORDER BY is_default DESC, created_at ASC
       LIMIT 1`
    )
    .get(tenantId) as { id: string } | undefined

  if (fallback) return fallback.id

  // 3. Si la empresa aún no tenía almacén, crear su Almacén Principal
  const whId = tenantId === 'eskinboots' ? 'main' : `${tenantId}-wh-main`
  db.prepare(
    `INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
     VALUES (?, ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))`
  ).run(whId, tenantId)
  return whId
}
