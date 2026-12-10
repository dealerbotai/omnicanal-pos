import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { hashPassword } from '../../security/passwords'
import { ALL_MODULE_IDS } from '../../../shared/auth/permissions'
import type { TenantLicenseInfo, SaveTenantLicenseInput } from '../../../shared/types/pos-api'

function safeParseJson(value: any, fallback: any = []) {
  try {
    if (!value) return fallback
    const res = typeof value === 'string' ? JSON.parse(value) : value
    return Array.isArray(res) ? res : fallback
  } catch {
    return fallback
  }
}

export function generateLicenseKey(slug: string, plan: string = 'PRO'): string {
  const cleanSlug = slug.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'OMNI'
  const cleanPlan = (plan || 'PRO').toUpperCase().slice(0, 4)
  const part1 = Math.random().toString(36).substring(2, 6).toUpperCase()
  const part2 = Math.random().toString(36).substring(2, 6).toUpperCase()
  const year = new Date().getFullYear()
  return `OMNI-${cleanSlug}-${cleanPlan}-${year}-${part1}-${part2}`
}

export function listTenantsWithLicenses(): TenantLicenseInfo[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT t.id, t.slug, t.name, t.is_active as isActive,
              t.plan, t.license_key as licenseKey,
              t.license_status as licenseStatus,
              t.license_expires_at as licenseExpiresAt,
              t.allowed_modules as allowedModules,
              t.max_users as maxUsers,
              t.max_warehouses as maxWarehouses,
              t.supabase_sync_status as supabaseSyncStatus,
              t.created_at as createdAt,
              t.updated_at as updatedAt
       FROM tenants t
       WHERE t.id <> 'system'
       ORDER BY t.created_at ASC`
    )
    .all() as any[]

  return rows.map((r) => {
    // Buscar usuario administrador de la empresa
    const adminRow = db
      .prepare(
        `SELECT id, username, display_name as displayName, is_active as isActive,
                allowed_modules as allowedModules, custom_permissions as customPermissions
         FROM users
         WHERE tenant_id=? AND role='admin'
         ORDER BY created_at ASC
         LIMIT 1`
      )
      .get(r.id) as any

    const tenantModules = safeParseJson(r.allowedModules, ALL_MODULE_IDS)

    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      isActive: r.isActive === 1,
      plan: (r.plan || 'business') as any,
      licenseKey: r.licenseKey || null,
      licenseStatus: (r.licenseStatus || 'active') as any,
      licenseExpiresAt: r.licenseExpiresAt || null,
      allowedModules: tenantModules,
      maxUsers: Number(r.maxUsers || 5),
      maxWarehouses: Number(r.maxWarehouses || 3),
      adminUser: adminRow
        ? {
            id: adminRow.id,
            username: adminRow.username,
            displayName: adminRow.displayName || adminRow.username,
            isActive: adminRow.isActive === 1,
            allowedModules: adminRow.allowedModules ? safeParseJson(adminRow.allowedModules, tenantModules) : tenantModules,
            customPermissions: adminRow.customPermissions ? safeParseJson(adminRow.customPermissions, null) : null
          }
        : null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      supabaseSyncStatus: r.supabaseSyncStatus || 'synced_local'
    }
  })
}

export function resetTenantData(tenantId: string): { ok: boolean } {
  if (!tenantId || tenantId === 'system') {
    throw new Error('Identificador de empresa inválido para reseteo')
  }
  const db = getDb()
  const tablesInDeleteOrder = [
    // CobroDirecto: los cobros CoDi referencian al tenant (RESTRICT) y a
    // ventas/órdenes (SET NULL); se borran primero para no bloquear el
    // borrado del tenant ni dejar huérfanos.
    'codi_charge_payments',
    'codi_webhook_events',
    'codi_charges',
    'sale_payments',
    'sale_items',
    'sales',
    'pos_sessions',
    'transfer_items',
    'stock_transfers',
    'purchase_order_items',
    'purchase_orders',
    'inventory',
    'product_variants',
    'products',
    'sales_channels',
    'label_templates',
    'laundry_supply_sale_items',
    'laundry_supply_sales',
    'laundry_supplies',
    'laundry_order_items',
    'laundry_orders',
    'laundry_rentals',
    'laundry_machines',
    'laundry_services_catalog',
    'production_cards',
    'production_work_orders',
    'production_order_items',
    'production_orders',
    'production_schedules',
    'production_material_purchase_items',
    'production_material_purchases',
    'production_materials',
    'production_material_suppliers',
    'biometric_logs',
    'biometric_devices',
    'biometric_profiles',
    'hr_payrolls',
    'hr_incidents',
    'hr_employees',
    'hr_departments',
    'customers',
    'suppliers',
    'sync_queue',
    'sync_tombstones'
  ]

  const run = db.transaction(() => {
    for (const table of tablesInDeleteOrder) {
      db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).run(tenantId)
    }
    db.prepare(`DELETE FROM warehouses WHERE tenant_id = ? AND code <> 'main'`).run(tenantId)
    const wh = db.prepare(`SELECT id FROM warehouses WHERE tenant_id = ? AND code = 'main'`).get(tenantId) as any
    if (!wh) {
      const whId = tenantId === 'eskinboots' ? 'main' : `${tenantId}-wh-main`
      db.prepare(
        `INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
         VALUES (?, ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))`
      ).run(whId, tenantId)
    }
  })
  run()
  return { ok: true }
}

export function saveTenantWithLicense(input: SaveTenantLicenseInput): TenantLicenseInfo {
  const db = getDb()
  const cleanSlug = (input.slug || '').trim().toLowerCase().replace(/\s+/g, '-')
  const cleanName = (input.name || '').trim()
  if (!cleanSlug) throw new Error('El identificador (slug) de la empresa es obligatorio')
  if (!cleanName) throw new Error('La razón social o nombre comercial es obligatorio')

  const allowedModulesList =
    Array.isArray(input.allowedModules) && input.allowedModules.length > 0
      ? input.allowedModules
      : [...ALL_MODULE_IDS]
  const allowedModulesJson = JSON.stringify(allowedModulesList)

  const plan = input.plan || 'business'
  const licenseKey = input.licenseKey?.trim() || generateLicenseKey(cleanSlug, plan)
  const licenseStatus = input.licenseStatus || 'active'
  const maxUsers = Math.max(1, Number(input.maxUsers || 5))
  const maxWarehouses = Math.max(1, Number(input.maxWarehouses || 3))
  const expiresAt =
    input.licenseExpiresAt ||
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()

  const run = db.transaction(() => {
    let tenantId = input.tenantId

    if (tenantId) {
      // Actualizar tenant existente
      const existing = db.prepare('SELECT id FROM tenants WHERE id=?').get(tenantId) as any
      if (!existing) throw new Error('Empresa no encontrada')

      // Verificar que el slug no choque con otra empresa
      const dup = db.prepare('SELECT id FROM tenants WHERE slug=? AND id<>?').get(cleanSlug, tenantId)
      if (dup) throw new Error(`El slug "${cleanSlug}" ya está en uso por otra empresa`)

      db.prepare(
        `UPDATE tenants SET
           slug = ?,
           name = ?,
           is_active = ?,
           plan = ?,
           license_key = ?,
           license_status = ?,
           license_expires_at = ?,
           allowed_modules = ?,
           max_users = ?,
           max_warehouses = ?,
           updated_at = datetime('now','utc')
         WHERE id = ?`
      ).run(
        cleanSlug,
        cleanName,
        input.isActive === false ? 0 : 1,
        plan,
        licenseKey,
        licenseStatus,
        expiresAt,
        allowedModulesJson,
        maxUsers,
        maxWarehouses,
        tenantId
      )
    } else {
      // Crear nueva empresa
      const dup = db.prepare('SELECT id FROM tenants WHERE slug=?').get(cleanSlug)
      if (dup) throw new Error(`Ya existe una empresa con el identificador "${cleanSlug}"`)

      tenantId = cleanSlug
      db.prepare(
        `INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, license_expires_at, allowed_modules, max_users, max_warehouses, supabase_sync_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready_for_cloud', datetime('now','utc'), datetime('now','utc'))`
      ).run(
        tenantId,
        cleanSlug,
        cleanName,
        input.isActive === false ? 0 : 1,
        plan,
        licenseKey,
        licenseStatus,
        expiresAt,
        allowedModulesJson,
        maxUsers,
        maxWarehouses
      )

      // Crear almacén inicial por defecto para que la empresa opere de inmediato
      const whId = `${tenantId}-wh-main`
      db.prepare(
        `INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
         VALUES (?, ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))`
      ).run(whId, tenantId)

      // Garantizar que toda empresa nueva inicie con todos sus catálogos y POS 100% limpios
      resetTenantData(tenantId)
    }

    // Upsert en tabla de licencias para histórico y sincronización
    const licExists = db.prepare('SELECT id FROM licenses WHERE tenant_id=?').get(tenantId) as any
    if (licExists) {
      db.prepare(
        `UPDATE licenses SET
           license_key = ?,
           plan = ?,
           status = ?,
           allowed_modules = ?,
           max_users = ?,
           max_warehouses = ?,
           valid_until = ?,
           updated_at = datetime('now','utc')
         WHERE id = ?`
      ).run(
        licenseKey,
        plan,
        licenseStatus,
        allowedModulesJson,
        maxUsers,
        maxWarehouses,
        expiresAt,
        licExists.id
      )
    } else {
      db.prepare(
        `INSERT INTO licenses (id, tenant_id, license_key, plan, status, allowed_modules, max_users, max_warehouses, valid_from, valid_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), ?, datetime('now','utc'), datetime('now','utc'))`
      ).run(
        uuidv4(),
        tenantId,
        licenseKey,
        plan,
        licenseStatus,
        allowedModulesJson,
        maxUsers,
        maxWarehouses,
        expiresAt
      )
    }

    // Gestionar el usuario Administrador de la empresa
    if (input.adminUsername) {
      const cleanAdminUser = input.adminUsername.trim().toLowerCase()
      const adminDisplayName = (input.adminDisplayName || '').trim() || `Admin ${cleanName}`
      const adminModsJson =
        Array.isArray(input.adminAllowedModules) && input.adminAllowedModules.length > 0
          ? JSON.stringify(input.adminAllowedModules)
          : allowedModulesJson
      const adminPermsJson =
        Array.isArray(input.adminCustomPermissions) && input.adminCustomPermissions.length > 0
          ? JSON.stringify(input.adminCustomPermissions)
          : null

      // Buscar si ya existe un admin para este tenant
      const currentAdmin = db
        .prepare('SELECT id, username FROM users WHERE tenant_id=? AND role=?')
        .get(tenantId, 'admin') as any

      if (currentAdmin) {
        if (input.adminPassword && input.adminPassword.trim().length >= 6) {
          db.prepare(
            `UPDATE users SET username=?, display_name=?, password_hash=?, allowed_modules=?, custom_permissions=COALESCE(?, custom_permissions), updated_at=datetime('now','utc')
             WHERE id=?`
          ).run(cleanAdminUser, adminDisplayName, hashPassword(input.adminPassword.trim()), adminModsJson, adminPermsJson, currentAdmin.id)
        } else {
          db.prepare(
            `UPDATE users SET username=?, display_name=?, allowed_modules=?, custom_permissions=COALESCE(?, custom_permissions), updated_at=datetime('now','utc')
             WHERE id=?`
          ).run(cleanAdminUser, adminDisplayName, adminModsJson, adminPermsJson, currentAdmin.id)
        }
      } else {
        // Crear nuevo usuario admin para la empresa
        const rawPassword = input.adminPassword?.trim() || 'admin123'
        if (rawPassword.length < 6) throw new Error('La contraseña del administrador debe tener mínimo 6 caracteres')

        // Checar colisión de username en el tenant
        const userDup = db.prepare('SELECT id FROM users WHERE tenant_id=? AND username=?').get(tenantId, cleanAdminUser)
        if (userDup) throw new Error(`El usuario "${cleanAdminUser}" ya existe en esta empresa`)

        const newUserId = uuidv4()
        db.prepare(
          `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, custom_permissions, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'admin', 1, ?, ?, datetime('now','utc'), datetime('now','utc'))`
        ).run(
          newUserId,
          tenantId,
          cleanAdminUser,
          hashPassword(rawPassword),
          adminDisplayName,
          adminModsJson,
          adminPermsJson
        )
      }
    }

    return tenantId as string
  })

  const savedId = run()
  const list = listTenantsWithLicenses()
  const item = list.find((t) => t.id === savedId)
  if (!item) throw new Error('Error al recuperar la información de la empresa guardada')
  return item
}

export function deleteTenant(tenantId: string): { ok: boolean } {
  if (tenantId === 'system' || tenantId === 'eskinboots') {
    throw new Error('No es posible eliminar las empresas principales del sistema')
  }
  const db = getDb()
  const run = db.transaction(() => {
    resetTenantData(tenantId)
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId)
    db.prepare('DELETE FROM warehouses WHERE tenant_id = ?').run(tenantId)
    db.prepare('DELETE FROM licenses WHERE tenant_id = ?').run(tenantId)
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId)
  })
  run()
  return { ok: true }
}
