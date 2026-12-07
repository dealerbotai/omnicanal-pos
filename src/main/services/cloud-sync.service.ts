import crypto from 'crypto'
import { BrowserWindow } from 'electron'
import { getDb } from '../db/client'
import { SYNC_TABLES_ORDERED, type SyncTableName } from '../db/sync-tables'
import { getSession } from '../security/auth'
import { ALL_MODULE_IDS } from '../../shared/auth/permissions'
import { listTenantsWithLicenses, resetTenantData } from '../db/repositories/licenses.repo'
import type { TenantLicenseInfo } from '../../shared/types/pos-api'
import {
  invalidateCachedBridgeEndpoint,
  resolveActiveSyncEndpoint,
  setOnRemoteHubPush
} from './local-sync-hub.service'

export { SYNC_TABLES_ORDERED, type SyncTableName }

export interface CloudSyncResult {
  ok: boolean
  isOnline: boolean
  processedCount: number
  pulledCount?: number
  pendingCount: number
  message: string
}

const TABLE_ORDER_INDEX = new Map<string, number>(
  SYNC_TABLES_ORDERED.map((t, idx) => [t, idx])
)

const activeSyncLocks = new Map<string, Promise<CloudSyncResult>>()
const debounceTimers = new Map<string, NodeJS.Timeout>()
let lastFullDiscoveryAt = 0
let lastInactiveTenantsSyncAt = 0

// Estado de conexión SSE Realtime con PocketBase
let activeSseBaseUrl: string | null = null
let activeSseAbort: AbortController | null = null
let sseReconnectTimer: NodeJS.Timeout | null = null
const ssePendingPullTimers = new Map<string, NodeJS.Timeout>()

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

export function normalizeLicenseKey(key: string): string {
  return (key || '').trim().toUpperCase()
}

function buildSyncHeaders(
  token: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...extra }
  if (token) {
    headers['x-bridge-token'] = token
  }
  return headers
}

/**
 * Comprueba si hay conexión con el nodo PocketBase en Tailscale / LAN
 * y asegura la suscripción SSE en tiempo real cuando está disponible.
 */
export async function checkOnlineStatus(): Promise<boolean> {
  try {
    const endpoint = await resolveActiveSyncEndpoint(true)
    if (endpoint.kind === 'bridge_unconfigured' || !endpoint.baseUrl) {
      return false
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 6000)
    const res = await fetch(`${endpoint.baseUrl}/api/sync/ping`, {
      method: 'GET',
      headers: buildSyncHeaders(endpoint.token),
      signal: controller.signal
    })
    clearTimeout(timeout)

    if (res.ok || res.status === 200) {
      if (endpoint.backendMode === 'pocketbase') {
        ensurePocketBaseRealtimeConnected(endpoint.baseUrl, endpoint.token)
      }
      return true
    }
    return false
  } catch {
    return false
  }
}

/**
 * Registra una eliminación (tombstone) y alimenta el outbox local de fila para PocketBase.
 */
export function recordTombstone(tenantId: string, tableName: string, recordId: string) {
  if (!tenantId || !tableName || !recordId || tenantId === 'system') return
  try {
    const db = getDb()
    db.prepare(
      `INSERT INTO sync_tombstones (id, tenant_id, table_name, record_id, deleted_at)
       VALUES (?, ?, ?, ?, datetime('now','utc'))
       ON CONFLICT(tenant_id, table_name, record_id)
       DO UPDATE SET deleted_at = datetime('now','utc')`
    ).run(crypto.randomUUID(), tenantId, tableName, recordId)

    db.prepare(
      `INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
       VALUES (?, ?, ?, 1, datetime('now','utc'))
       ON CONFLICT(tenant_id, table_name, record_id)
       DO UPDATE SET is_deleted = 1, queued_at = datetime('now','utc')`
    ).run(tenantId, tableName, recordId)
  } catch {
    // ignore
  }
}

/**
 * Encola un registro en SQLite para trazabilidad de sincronización y programa envío Delta inmediato.
 */
export function enqueueCloudSync(e: {
  tenantId: string
  entityType: string
  entityId: string
  operation: 'INSERT' | 'UPDATE' | 'DELETE'
  payload?: any
}) {
  if (!e.tenantId || e.tenantId === 'system') return
  try {
    const db = getDb()
    db.prepare(
      `INSERT INTO sync_queue (id, tenant_id, entity_type, entity_id, operation, payload, status, next_attempt_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,'pending',datetime('now','utc'),datetime('now','utc'),datetime('now','utc'))`
    ).run(
      crypto.randomUUID(),
      e.tenantId,
      e.entityType,
      e.entityId,
      e.operation,
      JSON.stringify(e.payload ?? null)
    )
    scheduleTenantCloudSync(e.tenantId)
  } catch {
    // ignore
  }
}

export function cancelTenantCloudSync(tenantId: string) {
  const existing = debounceTimers.get(tenantId)
  if (existing) {
    clearTimeout(existing)
    debounceTimers.delete(tenantId)
  }
}

export function scheduleTenantCloudSync(tenantId: string, delayMs = 700) {
  if (!tenantId || tenantId === 'system') return
  const existing = debounceTimers.get(tenantId)
  if (existing) clearTimeout(existing)
  const timer = setTimeout(() => {
    debounceTimers.delete(tenantId)
    syncQueueToSupabase({ tenantId }).catch(() => {})
  }, delayMs)
  debounceTimers.set(tenantId, timer)
}

export function docIdToUuid(docId: string): string {
  const hash = crypto.createHash('sha1').update(`omnicanal-v1:${docId}`).digest('hex')
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32)
  ].join('-')
}

/**
 * Lista los metadatos de licencias registradas en PocketBase (compatible con llamadas previas).
 */
export async function supabaseListDocsByPrefix(
  prefix: string,
  _options?: { metaOnly?: boolean }
): Promise<{ id: string; data: any }[]> {
  const endpoint = await resolveActiveSyncEndpoint()
  if (endpoint.kind === 'bridge_unconfigured' || !endpoint.baseUrl) {
    return []
  }

  if (endpoint.backendMode === 'pocketbase') {
    const res = await fetch(`${endpoint.baseUrl}/api/omnicanal/licenses`, {
      method: 'GET',
      headers: buildSyncHeaders(endpoint.token)
    })
    if (!res.ok) return []
    const body = (await res.json()) as {
      ok?: boolean
      items?: Array<{
        licenseKey: string
        canonicalTenantId: string
        slug: string
        lastSeq: number
        updatedAt: string
        tenant: any
      }>
    }
    const items = Array.isArray(body?.items) ? body.items : []
    return items
      .map((item) => ({
        id: `omnicanal:lic:${item.licenseKey}:meta`,
        data: {
          licenseKey: item.licenseKey,
          canonicalTenantId: item.canonicalTenantId,
          updatedAt: item.updatedAt,
          lastSeq: item.lastSeq,
          tenant: item.tenant
        }
      }))
      .filter((d) => d.id.startsWith(prefix))
  }

  // Fallback legacy
  const url = `${endpoint.baseUrl}/rest/v1/marquesina_mensajes?orden=in.(-9998)&select=id,mensaje,created_at`
  const res = await fetch(url, {
    method: 'GET',
    headers: buildSyncHeaders(endpoint.token)
  })
  if (!res.ok) return []
  const rows = (await res.json()) as { id: string; mensaje: string }[]
  const out: { id: string; data: any }[] = []
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.mensaje)
      const docId = String(parsed?.__omnicanal_id || '')
      if (docId && docId.startsWith(prefix)) {
        out.push({ id: docId, data: parsed.data })
      }
    } catch {
      // ignore
    }
  }
  return out
}

export async function supabaseDeleteByPrefix(prefix: string): Promise<void> {
  try {
    const endpoint = await resolveActiveSyncEndpoint()
    if (endpoint.kind === 'bridge_unconfigured' || !endpoint.baseUrl) return

    const match = prefix.match(/^omnicanal:lic:([^:]+)/i)
    if (endpoint.backendMode === 'pocketbase' && match?.[1]) {
      await fetch(`${endpoint.baseUrl}/api/omnicanal/reset-license`, {
        method: 'POST',
        headers: buildSyncHeaders(endpoint.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ licenseKey: normalizeLicenseKey(match[1]), deleteLicenseMeta: false })
      }).catch(() => {})
    }
  } catch {
    // ignore
  }
}

function getTenantCloudInfo(tenantId: string): {
  tenant: any
  license: any
  cloudKey: string
  mainWhId: string
} | null {
  const db = getDb()
  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId) as any
  if (!tenant || tenant.id === 'system') return null
  const license = db
    .prepare('SELECT * FROM licenses WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(tenantId) as any
  const rawKey = tenant.license_key || license?.license_key || tenant.id
  const cloudKey = normalizeLicenseKey(rawKey)
  let mainWh = db
    .prepare("SELECT id FROM warehouses WHERE tenant_id = ? AND code = 'main' LIMIT 1")
    .get(tenantId) as { id: string } | undefined
  if (!mainWh) {
    const whId = tenantId === 'eskinboots' ? 'main' : `${tenantId}-wh-main`
    db.prepare(
      `INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
       VALUES (?, ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))`
    ).run(whId, tenantId)
    mainWh = { id: whId }
  }
  return { tenant, license, cloudKey, mainWhId: mainWh.id }
}

function normalizeRowForCloud(tableName: SyncTableName, row: any, mainWhId: string): any {
  const copy: Record<string, any> = { ...row }
  if ('tenant_id' in copy) copy.tenant_id = '__TENANT__'
  if (tableName === 'warehouses' && copy.code === 'main') {
    copy.id = '__WH_MAIN__'
  }
  if ('warehouse_id' in copy && (copy.warehouse_id === mainWhId || copy.warehouse_id === 'main')) {
    copy.warehouse_id = '__WH_MAIN__'
  }
  if (
    'from_warehouse_id' in copy &&
    (copy.from_warehouse_id === mainWhId || copy.from_warehouse_id === 'main')
  ) {
    copy.from_warehouse_id = '__WH_MAIN__'
  }
  if (
    'to_warehouse_id' in copy &&
    (copy.to_warehouse_id === mainWhId || copy.to_warehouse_id === 'main')
  ) {
    copy.to_warehouse_id = '__WH_MAIN__'
  }
  return copy
}

function denormalizeRowFromCloud(
  tableName: SyncTableName,
  row: any,
  tenantId: string,
  mainWhId: string,
  idMaps: Record<string, Map<string, string>>
): any {
  const copy: Record<string, any> = { ...row }
  if ('tenant_id' in copy) copy.tenant_id = tenantId
  if (tableName === 'warehouses' && (copy.id === '__WH_MAIN__' || copy.code === 'main')) {
    copy.id = mainWhId
  }
  if ('warehouse_id' in copy && copy.warehouse_id) {
    if (copy.warehouse_id === '__WH_MAIN__' || copy.warehouse_id === 'main') {
      copy.warehouse_id = mainWhId
    } else if (idMaps.warehouses?.has(copy.warehouse_id)) {
      copy.warehouse_id = idMaps.warehouses.get(copy.warehouse_id)
    }
  }
  if ('from_warehouse_id' in copy && copy.from_warehouse_id) {
    if (copy.from_warehouse_id === '__WH_MAIN__' || copy.from_warehouse_id === 'main') {
      copy.from_warehouse_id = mainWhId
    } else if (idMaps.warehouses?.has(copy.from_warehouse_id)) {
      copy.from_warehouse_id = idMaps.warehouses.get(copy.from_warehouse_id)
    }
  }
  if ('to_warehouse_id' in copy && copy.to_warehouse_id) {
    if (copy.to_warehouse_id === '__WH_MAIN__' || copy.to_warehouse_id === 'main') {
      copy.to_warehouse_id = mainWhId
    } else if (idMaps.warehouses?.has(copy.to_warehouse_id)) {
      copy.to_warehouse_id = idMaps.warehouses.get(copy.to_warehouse_id)
    }
  }
  if ('product_id' in copy && copy.product_id && idMaps.products?.has(copy.product_id)) {
    copy.product_id = idMaps.products.get(copy.product_id)
  }
  if ('variant_id' in copy && copy.variant_id && idMaps.product_variants?.has(copy.variant_id)) {
    copy.variant_id = idMaps.product_variants.get(copy.variant_id)
  }
  if ('customer_id' in copy && copy.customer_id && idMaps.customers?.has(copy.customer_id)) {
    copy.customer_id = idMaps.customers.get(copy.customer_id)
  }
  if ('supplier_id' in copy && copy.supplier_id && idMaps.suppliers?.has(copy.supplier_id)) {
    copy.supplier_id = idMaps.suppliers.get(copy.supplier_id)
  }
  if ('user_id' in copy && copy.user_id && idMaps.users?.has(copy.user_id)) {
    copy.user_id = idMaps.users.get(copy.user_id)
  }
  if (
    'assigned_user_id' in copy &&
    copy.assigned_user_id &&
    idMaps.users?.has(copy.assigned_user_id)
  ) {
    copy.assigned_user_id = idMaps.users.get(copy.assigned_user_id)
  }
  if (
    'cashier_user_id' in copy &&
    copy.cashier_user_id &&
    idMaps.users?.has(copy.cashier_user_id)
  ) {
    copy.cashier_user_id = idMaps.users.get(copy.cashier_user_id)
  }
  if ('sale_id' in copy && copy.sale_id && idMaps.sales?.has(copy.sale_id)) {
    copy.sale_id = idMaps.sales.get(copy.sale_id)
  }
  if (
    'purchase_order_id' in copy &&
    copy.purchase_order_id &&
    idMaps.purchase_orders?.has(copy.purchase_order_id)
  ) {
    copy.purchase_order_id = idMaps.purchase_orders.get(copy.purchase_order_id)
  }
  if (
    'transfer_id' in copy &&
    copy.transfer_id &&
    idMaps.stock_transfers?.has(copy.transfer_id)
  ) {
    copy.transfer_id = idMaps.stock_transfers.get(copy.transfer_id)
  }
  if (
    'machine_id' in copy &&
    copy.machine_id &&
    idMaps.laundry_machines?.has(copy.machine_id)
  ) {
    copy.machine_id = idMaps.laundry_machines.get(copy.machine_id)
  }
  if ('supply_id' in copy && copy.supply_id && idMaps.laundry_supplies?.has(copy.supply_id)) {
    copy.supply_id = idMaps.laundry_supplies.get(copy.supply_id)
  }
  if (
    'schedule_id' in copy &&
    copy.schedule_id &&
    idMaps.production_schedules?.has(copy.schedule_id)
  ) {
    copy.schedule_id = idMaps.production_schedules.get(copy.schedule_id)
  }
  if (
    'production_order_id' in copy &&
    copy.production_order_id &&
    idMaps.production_orders?.has(copy.production_order_id)
  ) {
    copy.production_order_id = idMaps.production_orders.get(copy.production_order_id)
  }
  if (
    'work_order_id' in copy &&
    copy.work_order_id &&
    idMaps.production_work_orders?.has(copy.work_order_id)
  ) {
    copy.work_order_id = idMaps.production_work_orders.get(copy.work_order_id)
  }
  if (
    'department_id' in copy &&
    copy.department_id &&
    idMaps.hr_departments?.has(copy.department_id)
  ) {
    copy.department_id = idMaps.hr_departments.get(copy.department_id)
  }
  if ('employee_id' in copy && copy.employee_id && idMaps.hr_employees?.has(copy.employee_id)) {
    copy.employee_id = idMaps.hr_employees.get(copy.employee_id)
  }
  return copy
}

function findExistingLocalByNaturalKey(
  db: any,
  tableName: SyncTableName,
  row: any,
  tenantId: string
): any | null {
  switch (tableName) {
    case 'warehouses':
      return db
        .prepare('SELECT * FROM warehouses WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'users':
      return db
        .prepare('SELECT * FROM users WHERE tenant_id = ? AND username = ?')
        .get(tenantId, row.username)
    case 'customers':
      return (
        (row.code &&
          db
            .prepare('SELECT * FROM customers WHERE tenant_id = ? AND code = ?')
            .get(tenantId, row.code)) ||
        db
          .prepare('SELECT * FROM customers WHERE tenant_id = ? AND UPPER(TRIM(name)) = UPPER(TRIM(?))')
          .get(tenantId, row.name)
      )
    case 'suppliers':
      return (
        (row.code &&
          db
            .prepare('SELECT * FROM suppliers WHERE tenant_id = ? AND code = ?')
            .get(tenantId, row.code)) ||
        db
          .prepare('SELECT * FROM suppliers WHERE tenant_id = ? AND UPPER(TRIM(name)) = UPPER(TRIM(?))')
          .get(tenantId, row.name)
      )
    case 'products':
      return db
        .prepare('SELECT * FROM products WHERE tenant_id = ? AND sku = ?')
        .get(tenantId, row.sku)
    case 'product_variants':
      return db
        .prepare(
          "SELECT * FROM product_variants WHERE product_id = ? AND IFNULL(size,'') = ? AND IFNULL(color,'') = ?"
        )
        .get(row.product_id, row.size || '', row.color || '')
    case 'inventory':
      return db
        .prepare(
          'SELECT * FROM inventory WHERE tenant_id = ? AND warehouse_id = ? AND product_id = ? AND variant_id = ?'
        )
        .get(tenantId, row.warehouse_id, row.product_id, row.variant_id || '')
    case 'sales':
      return db
        .prepare('SELECT * FROM sales WHERE tenant_id = ? AND sale_number = ?')
        .get(tenantId, row.sale_number)
    case 'sale_items':
      return db
        .prepare('SELECT * FROM sale_items WHERE sale_id = ? AND line_number = ?')
        .get(row.sale_id, row.line_number)
    case 'stock_transfers':
      return db
        .prepare('SELECT * FROM stock_transfers WHERE tenant_id = ? AND transfer_number = ?')
        .get(tenantId, row.transfer_number)
    case 'sales_channels':
      return db
        .prepare('SELECT * FROM sales_channels WHERE tenant_id = ? AND platform = ? AND name = ?')
        .get(tenantId, row.platform, row.name)
    case 'purchase_orders':
      return db
        .prepare('SELECT * FROM purchase_orders WHERE tenant_id = ? AND order_number = ?')
        .get(tenantId, row.order_number)
    case 'purchase_order_items':
      return db
        .prepare('SELECT * FROM purchase_order_items WHERE purchase_order_id = ? AND line_number = ?')
        .get(row.purchase_order_id, row.line_number)
    case 'laundry_machines':
      return db
        .prepare('SELECT * FROM laundry_machines WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'laundry_rentals':
      return db
        .prepare('SELECT * FROM laundry_rentals WHERE tenant_id = ? AND rental_number = ?')
        .get(tenantId, row.rental_number)
    case 'laundry_supplies':
      return db
        .prepare('SELECT * FROM laundry_supplies WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'laundry_supply_sales':
      return db
        .prepare('SELECT * FROM laundry_supply_sales WHERE tenant_id = ? AND sale_number = ?')
        .get(tenantId, row.sale_number)
    case 'laundry_orders':
      return db
        .prepare('SELECT * FROM laundry_orders WHERE tenant_id = ? AND order_number = ?')
        .get(tenantId, row.order_number)
    case 'biometric_profiles':
      return db
        .prepare('SELECT * FROM biometric_profiles WHERE tenant_id = ? AND (user_id = ? OR employee_code = ?)')
        .get(tenantId, row.user_id, row.employee_code)
    case 'biometric_devices':
      return db
        .prepare('SELECT * FROM biometric_devices WHERE tenant_id = ? AND device_uuid = ?')
        .get(tenantId, row.device_uuid)
    case 'production_schedules':
      return db
        .prepare('SELECT * FROM production_schedules WHERE tenant_id = ? AND week_code = ?')
        .get(tenantId, row.week_code)
    case 'production_orders':
      return db
        .prepare('SELECT * FROM production_orders WHERE tenant_id = ? AND order_folio = ?')
        .get(tenantId, row.order_folio)
    case 'production_work_orders':
      return db
        .prepare('SELECT * FROM production_work_orders WHERE tenant_id = ? AND work_order_folio = ?')
        .get(tenantId, row.work_order_folio)
    case 'production_cards':
      return row.schedule_id
        ? db
            .prepare(
              'SELECT * FROM production_cards WHERE tenant_id = ? AND schedule_id = ? AND folio = ?'
            )
            .get(tenantId, row.schedule_id, row.folio)
        : db
            .prepare('SELECT * FROM production_cards WHERE tenant_id = ? AND folio = ?')
            .get(tenantId, row.folio)
    case 'production_material_suppliers':
      return db
        .prepare('SELECT * FROM production_material_suppliers WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'production_materials':
      return db
        .prepare('SELECT * FROM production_materials WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'production_material_purchases':
      return db
        .prepare('SELECT * FROM production_material_purchases WHERE tenant_id = ? AND po_folio = ?')
        .get(tenantId, row.po_folio)
    case 'hr_departments':
      return db
        .prepare('SELECT * FROM hr_departments WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'hr_employees':
      return db
        .prepare('SELECT * FROM hr_employees WHERE tenant_id = ? AND employee_code = ?')
        .get(tenantId, row.employee_code)
    case 'hr_incidents':
      return db
        .prepare('SELECT * FROM hr_incidents WHERE tenant_id = ? AND folio = ?')
        .get(tenantId, row.folio)
    case 'hr_payrolls':
      return db
        .prepare('SELECT * FROM hr_payrolls WHERE tenant_id = ? AND folio = ?')
        .get(tenantId, row.folio)
    case 'tannery_chemicals':
      return db
        .prepare('SELECT * FROM tannery_chemicals WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'tannery_recipes':
      return db
        .prepare('SELECT * FROM tannery_recipes WHERE tenant_id = ? AND code = ?')
        .get(tenantId, row.code)
    case 'tannery_batches':
      return db
        .prepare('SELECT * FROM tannery_batches WHERE tenant_id = ? AND batch_folio = ?')
        .get(tenantId, row.batch_folio)
    case 'tannery_outputs':
      return db
        .prepare('SELECT * FROM tannery_outputs WHERE tenant_id = ? AND output_folio = ?')
        .get(tenantId, row.output_folio)
    case 'tannery_batch_consumptions':
      return db
        .prepare('SELECT * FROM tannery_batch_consumptions WHERE batch_id = ? AND chemical_id = ?')
        .get(row.batch_id, row.chemical_id)
    case 'product_technical_sheets':
      return (
        (row.folio &&
          db
            .prepare('SELECT * FROM product_technical_sheets WHERE tenant_id = ? AND folio = ?')
            .get(tenantId, row.folio)) ||
        db
          .prepare('SELECT * FROM product_technical_sheets WHERE tenant_id = ? AND model_name = ?')
          .get(tenantId, row.model_name)
      )
    case 'production_piochas':
      return db
        .prepare('SELECT * FROM production_piochas WHERE tenant_id = ? AND folio = ?')
        .get(tenantId, row.folio)
    case 'system_audit_logs':
      return db
        .prepare('SELECT * FROM system_audit_logs WHERE tenant_id = ? AND id = ?')
        .get(tenantId, row.id)
    default:
      return null
  }
}

function isRemoteNewer(remoteRow: any, localRow: any): boolean {
  const rVer = Number(remoteRow.version || 0)
  const lVer = Number(localRow.version || 0)
  if (rVer !== lVer && (rVer > 0 || lVer > 0)) {
    return rVer > lVer
  }
  const rTs = String(remoteRow.updated_at || remoteRow.created_at || '')
  const lTs = String(localRow.updated_at || localRow.created_at || '')
  if (rTs && lTs && rTs !== lTs) {
    return rTs > lTs
  }
  return true
}

function upsertRowIntoSqlite(
  db: any,
  tableName: string,
  row: Record<string, any>,
  validCols: Set<string>
) {
  const cols = Object.keys(row).filter((k) => validCols.has(k))
  if (cols.length === 0) return
  const placeholders = cols.map(() => '?').join(', ')
  const updateAssignments = cols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ')
  const values = cols.map((c) => row[c])
  const sql = updateAssignments
    ? `INSERT INTO "${tableName}" (${cols.join(', ')}) VALUES (${placeholders})
       ON CONFLICT(id) DO UPDATE SET ${updateAssignments}`
    : `INSERT OR IGNORE INTO "${tableName}" (${cols.join(', ')}) VALUES (${placeholders})`
  db.prepare(sql).run(...values)
}

interface PbBatchPushItem {
  tableName: string
  recordId: string
  isDeleted: boolean
  updatedAt?: string
  row?: any
}

async function pbPostBatchPush(
  baseUrl: string,
  token: string,
  payload: {
    licenseKey: string
    canonicalTenantId: string
    tenant?: any
    items: PbBatchPushItem[]
  }
): Promise<{ ok: boolean; savedCount: number; lastSeq: number }> {
  let res: Response
  try {
    res = await fetch(`${baseUrl}/api/omnicanal/batch-push`, {
      method: 'POST',
      headers: buildSyncHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    })
  } catch (err) {
    invalidateCachedBridgeEndpoint()
    throw err
  }
  if (!res.ok) {
    invalidateCachedBridgeEndpoint()
    throw new Error(`PocketBase PUSH error (${res.status}): ${await res.text()}`)
  }
  return (await res.json()) as { ok: boolean; savedCount: number; lastSeq: number }
}

async function pbGetDeltas(
  baseUrl: string,
  token: string,
  licenseKey: string,
  afterSeq: number,
  limit = 500
): Promise<{
  ok: boolean
  licenseMeta: any | null
  remoteLastSeq: number
  nextSeq: number
  hasMore: boolean
  items: Array<{
    tableName: string
    recordId: string
    isDeleted: boolean
    seq: number
    updatedAt: string
    row: any | null
  }>
}> {
  const qs = new URLSearchParams({
    licenseKey,
    afterSeq: String(afterSeq),
    limit: String(limit)
  })
  let res: Response
  try {
    res = await fetch(`${baseUrl}/api/omnicanal/delta?${qs.toString()}`, {
      method: 'GET',
      headers: buildSyncHeaders(token)
    })
  } catch (err) {
    invalidateCachedBridgeEndpoint()
    throw err
  }
  if (!res.ok) {
    invalidateCachedBridgeEndpoint()
    throw new Error(`PocketBase DELTA error (${res.status}): ${await res.text()}`)
  }
  return (await res.json()) as any
}

function buildTenantPayloadMeta(tenant: any, cloudKey: string) {
  return {
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    is_active: tenant.is_active,
    plan: tenant.plan,
    license_key: cloudKey,
    license_status: tenant.license_status,
    license_expires_at: tenant.license_expires_at,
    allowed_modules: tenant.allowed_modules,
    max_users: tenant.max_users,
    max_warehouses: tenant.max_warehouses,
    settings: tenant.settings
  }
}

/**
 * Sincroniza bidireccionalmente (Delta fila por fila + cursor monotónico `seq`)
 * la base local `better-sqlite3` contra PocketBase en Tailscale.
 */
export async function syncQueueToSupabase(params: {
  tenantId: string
  forceFull?: boolean
  pullOnly?: boolean
  pushReset?: boolean
}): Promise<CloudSyncResult> {
  const tenantId = params?.tenantId || 'eskinboots'
  const db = getDb()

  const getPendingCount = () => {
    const qCount =
      (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM sync_queue WHERE tenant_id = ? AND status IN ('pending','failed')`
          )
          .get(tenantId) as any
      )?.c || 0
    const outboxCount =
      (
        db
          .prepare(`SELECT COUNT(*) as c FROM pb_sync_outbox WHERE tenant_id = ?`)
          .get(tenantId) as any
      )?.c || 0
    return Math.max(qCount, outboxCount)
  }

  if (tenantId === 'system') {
    return {
      ok: true,
      isOnline: true,
      processedCount: 0,
      pulledCount: 0,
      pendingCount: 0,
      message: 'Cuenta maestra del sistema.'
    }
  }

  const info = getTenantCloudInfo(tenantId)
  if (!info) {
    return {
      ok: false,
      isOnline: false,
      processedCount: 0,
      pulledCount: 0,
      pendingCount: 0,
      message: `Empresa "${tenantId}" no encontrada.`
    }
  }

  const isOnline = await checkOnlineStatus()
  if (!isOnline) {
    db.prepare("UPDATE tenants SET supabase_sync_status = 'pending_offline' WHERE id = ?").run(
      tenantId
    )
    return {
      ok: false,
      isOnline: false,
      processedCount: 0,
      pulledCount: 0,
      pendingCount: getPendingCount(),
      message:
        'Modo local sin internet: Tus datos están protegidos en SQLite local y se sincronizarán al reconectar.'
    }
  }

  const endpoint = await resolveActiveSyncEndpoint()
  if (endpoint.kind === 'bridge_unconfigured' || !endpoint.baseUrl) {
    return {
      ok: false,
      isOnline: false,
      processedCount: 0,
      pulledCount: 0,
      pendingCount: getPendingCount(),
      message: 'URL de PocketBase no configurada.'
    }
  }

  const existingLock = activeSyncLocks.get(info.cloudKey)
  if (existingLock) {
    await existingLock.catch(() => {})
  }

  let processedCount = 0
  let pulledCount = 0

  const syncPromise = (async (): Promise<CloudSyncResult> => {
    try {
      const baseUrl = endpoint.baseUrl
      const token = endpoint.token

      // Leer cursor local para esta licencia y servidor PocketBase
      let cursorRow = db
        .prepare('SELECT * FROM pb_sync_cursors WHERE license_key = ?')
        .get(info.cloudKey) as
        | {
            license_key: string
            tenant_id: string
            last_pulled_seq: number
            bootstrapped: number
            server_url: string
          }
        | undefined

      if (!cursorRow || cursorRow.server_url !== baseUrl) {
        db.prepare(
          `INSERT INTO pb_sync_cursors (license_key, tenant_id, last_pulled_seq, bootstrapped, server_url, updated_at)
           VALUES (?, ?, 0, 0, ?, datetime('now','utc'))
           ON CONFLICT(license_key) DO UPDATE SET
             tenant_id = excluded.tenant_id,
             last_pulled_seq = 0,
             bootstrapped = 0,
             server_url = excluded.server_url,
             updated_at = datetime('now','utc')`
        ).run(info.cloudKey, tenantId, baseUrl)
        cursorRow = {
          license_key: info.cloudKey,
          tenant_id: tenantId,
          last_pulled_seq: 0,
          bootstrapped: 0,
          server_url: baseUrl
        }
      }

      let currentPulledSeq = params.forceFull ? 0 : Number(cursorRow.last_pulled_seq || 0)
      let remoteLicenseMeta: any | null = null
      let remoteLastSeq = 0

      const idMaps: Record<string, Map<string, string>> = {}
      for (const t of SYNC_TABLES_ORDERED) {
        idMaps[t] = new Map<string, string>()
      }
      const tableColsCache = new Map<string, Set<string>>()
      const getValidCols = (tbl: string): Set<string> => {
        let cached = tableColsCache.get(tbl)
        if (!cached) {
          cached = new Set(
            (db.pragma(`table_info("${tbl}")`) as { name: string }[]).map((c) => c.name)
          )
          tableColsCache.set(tbl, cached)
        }
        return cached
      }

      // 1. PULL INCREMENTAL POR SECUENCIA DESDE POCKETBASE
      while (true) {
        const delta = await pbGetDeltas(baseUrl, token, info.cloudKey, currentPulledSeq, 500)
        remoteLicenseMeta = delta.licenseMeta || remoteLicenseMeta
        remoteLastSeq = Number(delta.remoteLastSeq || 0)

        // Si el servidor PocketBase fue reiniciado desde cero (remoteLastSeq < currentPulledSeq),
        // re-sembrar automáticamente los datos locales hacia PocketBase.
        if (remoteLastSeq === 0 && currentPulledSeq > 0) {
          currentPulledSeq = 0
          cursorRow.bootstrapped = 0
          break
        }

        if (delta.items && delta.items.length > 0) {
          // Conservar solo la última versión por (tableName, recordId) dentro del lote
          const latestByKey = new Map<string, (typeof delta.items)[number]>()
          for (const item of delta.items) {
            if (!TABLE_ORDER_INDEX.has(item.tableName)) continue
            latestByKey.set(`${item.tableName}::${item.recordId}`, item)
          }

          const deduped = Array.from(latestByKey.values())
          const toDelete = deduped
            .filter((i) => i.isDeleted)
            .sort(
              (a, b) =>
                (TABLE_ORDER_INDEX.get(b.tableName) ?? 0) -
                (TABLE_ORDER_INDEX.get(a.tableName) ?? 0)
            )
          const toUpsert = deduped
            .filter((i) => !i.isDeleted && i.row)
            .sort(
              (a, b) =>
                (TABLE_ORDER_INDEX.get(a.tableName) ?? 0) -
                (TABLE_ORDER_INDEX.get(b.tableName) ?? 0)
            )

          db.pragma('foreign_keys = OFF')
          try {
            const applyRemoteTx = db.transaction(() => {
              db.prepare('UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1').run()
              try {
                for (const delItem of toDelete) {
                  const targetId =
                    delItem.recordId === '__WH_MAIN__' ? info.mainWhId : delItem.recordId
                  const existing = db
                    .prepare(
                      `SELECT id, updated_at, created_at FROM "${delItem.tableName}" WHERE id = ? AND tenant_id = ?`
                    )
                    .get(targetId, tenantId) as any
                  if (existing) {
                    const rowTs = String(existing.updated_at || existing.created_at || '')
                    if (!rowTs || !delItem.updatedAt || delItem.updatedAt >= rowTs) {
                      db.prepare(
                        `DELETE FROM "${delItem.tableName}" WHERE id = ? AND tenant_id = ?`
                      ).run(targetId, tenantId)
                      pulledCount++
                    }
                  }
                }

                for (const upItem of toUpsert) {
                  const tbl = upItem.tableName as SyncTableName
                  const validCols = getValidCols(tbl)
                  if (validCols.size === 0) continue

                  const row = denormalizeRowFromCloud(
                    tbl,
                    upItem.row,
                    tenantId,
                    info.mainWhId,
                    idMaps
                  )

                  let existing = db
                    .prepare(`SELECT * FROM "${tbl}" WHERE id = ?`)
                    .get(row.id) as any

                  if (!existing) {
                    const byNatural = findExistingLocalByNaturalKey(db, tbl, row, tenantId)
                    if (byNatural) {
                      idMaps[tbl]?.set(row.id, byNatural.id)
                      row.id = byNatural.id
                      existing = byNatural
                    }
                  } else if (existing.tenant_id && existing.tenant_id !== tenantId) {
                    const scopedId = `${tenantId}-${row.id}`
                    idMaps[tbl]?.set(row.id, scopedId)
                    row.id = scopedId
                    existing = db
                      .prepare(`SELECT * FROM "${tbl}" WHERE id = ?`)
                      .get(row.id) as any
                  }

                  if (!existing || isRemoteNewer(row, existing)) {
                    upsertRowIntoSqlite(db, tbl, row, validCols)
                    pulledCount++
                  }
                }
              } finally {
                db.prepare('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1').run()
              }
            })
            applyRemoteTx()
          } finally {
            db.pragma('foreign_keys = ON')
          }
        }

        currentPulledSeq = Math.max(currentPulledSeq, Number(delta.nextSeq || currentPulledSeq))
        db.prepare(
          `UPDATE pb_sync_cursors SET last_pulled_seq = ?, updated_at = datetime('now','utc') WHERE license_key = ?`
        ).run(currentPulledSeq, info.cloudKey)

        if (!delta.hasMore) break
        await yieldToEventLoop()
      }

      // Actualizar metadatos locales de licencia si cambiaron en servidor
      if (remoteLicenseMeta?.tenant && !params.pushReset) {
        const rt = remoteLicenseMeta.tenant
        if (rt.license_status && rt.allowed_modules) {
          db.prepare('UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1').run()
          try {
            db.prepare(
              `UPDATE tenants SET
                 name = COALESCE(?, name),
                 license_status = COALESCE(?, license_status),
                 allowed_modules = COALESCE(?, allowed_modules),
                 max_users = COALESCE(?, max_users),
                 max_warehouses = COALESCE(?, max_warehouses),
                 settings = COALESCE(?, settings)
               WHERE id = ?`
            ).run(
              rt.name || null,
              rt.license_status,
              rt.allowed_modules,
              rt.max_users,
              rt.max_warehouses,
              rt.settings || null,
              tenantId
            )
          } finally {
            db.prepare('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1').run()
          }
        }
      }

      // 2. PUSH DE CAMBIOS LOCALES A POCKETBASE (Bootstrap inicial único o Delta desde pb_sync_outbox)
      if (!params.pullOnly) {
        const tenantMeta = buildTenantPayloadMeta(info.tenant, info.cloudKey)
        const needsBootstrap = !cursorRow.bootstrapped || Boolean(params.forceFull)

        if (params.pushReset && !remoteLicenseMeta) {
          await fetch(`${baseUrl}/api/omnicanal/reset-license`, {
            method: 'POST',
            headers: buildSyncHeaders(token, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ licenseKey: info.cloudKey, deleteLicenseMeta: false })
          }).catch(() => {})
          currentPulledSeq = 0
        }

        if (needsBootstrap) {
          const allBootstrapItems: PbBatchPushItem[] = []
          for (let i = 0; i < SYNC_TABLES_ORDERED.length; i++) {
            const tbl = SYNC_TABLES_ORDERED[i]
            if (tbl === 'system_audit_logs') continue
            if (i > 0 && i % 8 === 0) await yieldToEventLoop()

            const rows = db
              .prepare(`SELECT * FROM "${tbl}" WHERE tenant_id = ?`)
              .all(tenantId) as any[]
            for (const r of rows) {
              const norm = normalizeRowForCloud(tbl, r, info.mainWhId)
              allBootstrapItems.push({
                tableName: tbl,
                recordId: String(norm.id),
                isDeleted: false,
                updatedAt: String(r.updated_at || r.created_at || new Date().toISOString()),
                row: norm
              })
            }
          }

          if (allBootstrapItems.length === 0) {
            const pushRes = await pbPostBatchPush(baseUrl, token, {
              licenseKey: info.cloudKey,
              canonicalTenantId: info.tenant.id,
              tenant: tenantMeta,
              items: []
            })
            if (currentPulledSeq === remoteLastSeq) {
              currentPulledSeq = pushRes.lastSeq
            }
          } else {
            // Dividir por cantidad de filas (máx 300) Y por peso JSON (máx 3 MB por lote)
            // para evitar timeouts en fichas técnicas con fotografías Base64 sobre Funnel HTTPS.
            const MAX_ITEMS_PER_CHUNK = 300
            const MAX_BYTES_PER_CHUNK = 3 * 1024 * 1024
            const chunks: PbBatchPushItem[][] = []
            let currentChunk: PbBatchPushItem[] = []
            let currentBytes = 0

            for (const item of allBootstrapItems) {
              const approxBytes = JSON.stringify(item).length
              if (
                currentChunk.length > 0 &&
                (currentChunk.length >= MAX_ITEMS_PER_CHUNK ||
                  currentBytes + approxBytes > MAX_BYTES_PER_CHUNK)
              ) {
                chunks.push(currentChunk)
                currentChunk = []
                currentBytes = 0
              }
              currentChunk.push(item)
              currentBytes += approxBytes
            }
            if (currentChunk.length > 0) {
              chunks.push(currentChunk)
            }

            for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
              const chunk = chunks[cIdx]
              const isLastChunk = cIdx === chunks.length - 1
              const pushRes = await pbPostBatchPush(baseUrl, token, {
                licenseKey: info.cloudKey,
                canonicalTenantId: info.tenant.id,
                tenant: isLastChunk ? tenantMeta : undefined,
                items: chunk
              })
              processedCount += pushRes.savedCount
              if (currentPulledSeq + pushRes.savedCount === pushRes.lastSeq) {
                currentPulledSeq = pushRes.lastSeq
              }
              await yieldToEventLoop()
            }
          }

          db.prepare('DELETE FROM pb_sync_outbox WHERE tenant_id = ?').run(tenantId)
          db.prepare(
            `UPDATE pb_sync_cursors
             SET bootstrapped = 1, last_pulled_seq = ?, updated_at = datetime('now','utc')
             WHERE license_key = ?`
          ).run(currentPulledSeq, info.cloudKey)
        } else {
          // DELTA PURO O(k): leer únicamente las filas exactas registradas en pb_sync_outbox
          const outboxRows = db
            .prepare(
              `SELECT table_name as tableName, record_id as recordId, is_deleted as isDeleted, queued_at as queuedAt
               FROM pb_sync_outbox
               WHERE tenant_id = ?`
            )
            .all(tenantId) as Array<{
            tableName: string
            recordId: string
            isDeleted: number
            queuedAt: string
          }>

          const metaChanged =
            !remoteLicenseMeta ||
            remoteLicenseMeta?.tenant?.name !== info.tenant.name ||
            remoteLicenseMeta?.tenant?.license_status !== info.tenant.license_status ||
            remoteLicenseMeta?.tenant?.allowed_modules !== info.tenant.allowed_modules ||
            remoteLicenseMeta?.tenant?.settings !== info.tenant.settings

          if (outboxRows.length > 0 || metaChanged) {
            outboxRows.sort(
              (a, b) =>
                (TABLE_ORDER_INDEX.get(a.tableName) ?? 999) -
                (TABLE_ORDER_INDEX.get(b.tableName) ?? 999)
            )

            const pushItems: PbBatchPushItem[] = []
            const processedKeys: Array<{ tableName: string; recordId: string }> = []

            for (const ob of outboxRows) {
              if (!TABLE_ORDER_INDEX.has(ob.tableName)) {
                processedKeys.push({ tableName: ob.tableName, recordId: ob.recordId })
                continue
              }
              const tbl = ob.tableName as SyncTableName
              if (ob.isDeleted) {
                const cloudId =
                  tbl === 'warehouses' && ob.recordId === info.mainWhId
                    ? '__WH_MAIN__'
                    : ob.recordId
                pushItems.push({
                  tableName: tbl,
                  recordId: cloudId,
                  isDeleted: true,
                  updatedAt: ob.queuedAt || new Date().toISOString()
                })
                processedKeys.push({ tableName: ob.tableName, recordId: ob.recordId })
              } else {
                const row = db
                  .prepare(`SELECT * FROM "${tbl}" WHERE id = ? AND tenant_id = ?`)
                  .get(ob.recordId, tenantId) as any
                if (row) {
                  const norm = normalizeRowForCloud(tbl, row, info.mainWhId)
                  pushItems.push({
                    tableName: tbl,
                    recordId: String(norm.id),
                    isDeleted: false,
                    updatedAt: String(row.updated_at || row.created_at || ob.queuedAt),
                    row: norm
                  })
                }
                processedKeys.push({ tableName: ob.tableName, recordId: ob.recordId })
              }
            }

            const CHUNK_SIZE = 400
            if (pushItems.length === 0 && metaChanged) {
              const pushRes = await pbPostBatchPush(baseUrl, token, {
                licenseKey: info.cloudKey,
                canonicalTenantId: info.tenant.id,
                tenant: tenantMeta,
                items: []
              })
              if (currentPulledSeq + pushRes.savedCount === pushRes.lastSeq) {
                currentPulledSeq = pushRes.lastSeq
              }
            } else {
              for (let offset = 0; offset < pushItems.length; offset += CHUNK_SIZE) {
                const chunk = pushItems.slice(offset, offset + CHUNK_SIZE)
                const isLast = offset + CHUNK_SIZE >= pushItems.length
                const pushRes = await pbPostBatchPush(baseUrl, token, {
                  licenseKey: info.cloudKey,
                  canonicalTenantId: info.tenant.id,
                  tenant: isLast && metaChanged ? tenantMeta : undefined,
                  items: chunk
                })
                processedCount += pushRes.savedCount
                if (currentPulledSeq + pushRes.savedCount === pushRes.lastSeq) {
                  currentPulledSeq = pushRes.lastSeq
                }
                await yieldToEventLoop()
              }
            }

            if (processedKeys.length > 0) {
              const delStmt = db.prepare(
                'DELETE FROM pb_sync_outbox WHERE tenant_id = ? AND table_name = ? AND record_id = ?'
              )
              const cleanTx = db.transaction(() => {
                for (const k of processedKeys) {
                  delStmt.run(tenantId, k.tableName, k.recordId)
                }
              })
              cleanTx()
            }

            db.prepare(
              `UPDATE pb_sync_cursors SET last_pulled_seq = ?, updated_at = datetime('now','utc') WHERE license_key = ?`
            ).run(currentPulledSeq, info.cloudKey)
          }
        }
      }

      // 3. Marcar sync_queue pendiente como procesada
      const pendingQueueRows = db
        .prepare(
          `SELECT id, entity_type as entityType, entity_id as entityId FROM sync_queue WHERE tenant_id = ? AND status IN ('pending','failed')`
        )
        .all(tenantId) as any[]

      if (pendingQueueRows.length > 0) {
        const qTx = db.transaction(() => {
          db.prepare('UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1').run()
          try {
            for (const q of pendingQueueRows) {
              db.prepare(
                `UPDATE sync_queue SET status='processed', attempts=attempts+1, last_attempt_at=datetime('now','utc'),
                 processed_at=datetime('now','utc'), updated_at=datetime('now','utc'), last_error=NULL
                 WHERE id=?`
              ).run(q.id)
              if (q.entityType === 'sale' || q.entityType === 'sales:create') {
                db.prepare(
                  `UPDATE sales SET sync_status='synced', last_sync_at=datetime('now','utc')
                   WHERE id=? AND tenant_id=?`
                ).run(q.entityId, tenantId)
              }
            }
          } finally {
            db.prepare('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1').run()
          }
        })
        qTx()
        if (processedCount === 0) processedCount = pendingQueueRows.length
      }

      if (info.tenant.supabase_sync_status !== 'synced_cloud') {
        db.prepare(
          "UPDATE tenants SET supabase_sync_status = 'synced_cloud', updated_at = datetime('now','utc') WHERE id = ?"
        ).run(tenantId)
      }

      if (pulledCount > 0) {
        BrowserWindow.getAllWindows().forEach((w) => {
          if (!w.isDestroyed()) {
            w.webContents.send('pos:sync:progress', {
              phase: 'done',
              tenantId,
              pulledCount,
              processedCount
            })
          }
        })
      }

      return {
        ok: true,
        isOnline: true,
        processedCount,
        pulledCount,
        pendingCount: getPendingCount(),
        message:
          processedCount > 0 || pulledCount > 0
            ? `Sincronización PocketBase completada (${info.cloudKey}): ${processedCount} fila(s) enviada(s), ${pulledCount} recibida(s).`
            : `Sincronizado al día con PocketBase (${info.cloudKey}).`
      }
    } catch (err: any) {
      return {
        ok: false,
        isOnline: true,
        processedCount,
        pulledCount,
        pendingCount: getPendingCount(),
        message: `Error en sincronización con PocketBase: ${err?.message || 'Error desconocido'}`
      }
    } finally {
      activeSyncLocks.delete(info.cloudKey)
    }
  })()

  activeSyncLocks.set(info.cloudKey, syncPromise)
  return syncPromise
}

/**
 * Descarga y activa en esta terminal una empresa/licencia que ya existe en PocketBase.
 */
export async function activateLicenseFromCloud(
  licenseKeyInput: string
): Promise<TenantLicenseInfo | null> {
  const cleanKey = normalizeLicenseKey(licenseKeyInput)
  if (!cleanKey) return null

  const isOnline = await checkOnlineStatus()
  if (!isOnline) return null

  const allMetas = await supabaseListDocsByPrefix('omnicanal:lic:', { metaOnly: true })
  const match = allMetas.find(
    (m) =>
      m.id.endsWith(':meta') &&
      (normalizeLicenseKey(m.data?.licenseKey || '') === cleanKey ||
        String(m.data?.tenant?.slug || '').toLowerCase() ===
          licenseKeyInput.trim().toLowerCase())
  )
  const remoteMeta = match?.data || null
  if (!remoteMeta || !remoteMeta.tenant) return null

  const db = getDb()
  const rt = remoteMeta.tenant
  const canonicalKey = normalizeLicenseKey(remoteMeta.licenseKey || rt.license_key || cleanKey)

  let localTenant = db
    .prepare(
      `SELECT * FROM tenants
       WHERE UPPER(TRIM(IFNULL(license_key,''))) = ? OR id = ? OR slug = ?
       LIMIT 1`
    )
    .get(canonicalKey, rt.id, rt.slug) as any

  if (!localTenant) {
    const tenantId = rt.id || rt.slug
    const slug = rt.slug || tenantId
    const name = rt.name || slug
    const plan = rt.plan || 'business'
    const status = rt.license_status || 'active'
    const expiresAt =
      rt.license_expires_at || new Date(Date.now() + 365 * 86400 * 1000).toISOString()
    const allowedModules =
      typeof rt.allowed_modules === 'string'
        ? rt.allowed_modules
        : JSON.stringify(rt.allowed_modules || ALL_MODULE_IDS)
    const maxUsers = Number(rt.max_users || 5)
    const maxWarehouses = Number(rt.max_warehouses || 3)

    const createTx = db.transaction(() => {
      db.prepare('UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1').run()
      try {
        db.prepare(
          `INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, license_expires_at, allowed_modules, max_users, max_warehouses, supabase_sync_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced_cloud', datetime('now','utc'), datetime('now','utc'))`
        ).run(
          tenantId,
          slug,
          name,
          rt.is_active ?? 1,
          plan,
          canonicalKey,
          status,
          expiresAt,
          allowedModules,
          maxUsers,
          maxWarehouses
        )

        const whId = tenantId === 'eskinboots' ? 'main' : `${tenantId}-wh-main`
        db.prepare(
          `INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
           VALUES (?, ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))`
        ).run(whId, tenantId)

        db.prepare(
          `INSERT OR IGNORE INTO licenses (id, tenant_id, license_key, plan, status, allowed_modules, max_users, max_warehouses, valid_from, valid_until, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), ?, datetime('now','utc'), datetime('now','utc'))`
        ).run(
          crypto.randomUUID(),
          tenantId,
          canonicalKey,
          plan,
          status,
          allowedModules,
          maxUsers,
          maxWarehouses,
          expiresAt
        )

        resetTenantData(tenantId)
      } finally {
        db.prepare('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1').run()
      }
    })
    createTx()
    localTenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId) as any
  }

  await syncQueueToSupabase({ tenantId: localTenant.id, pullOnly: true, forceFull: true })

  const all = listTenantsWithLicenses()
  return all.find((t) => t.id === localTenant.id) || null
}

/**
 * Suscripción SSE nativa a `/api/realtime` de PocketBase:
 * recibe eventos instantáneos cuando cualquier otra sucursal sube deltas.
 */
function ensurePocketBaseRealtimeConnected(baseUrl: string, token: string) {
  if (activeSseBaseUrl === baseUrl && activeSseAbort) {
    return
  }

  if (activeSseAbort) {
    activeSseAbort.abort()
    activeSseAbort = null
  }
  if (sseReconnectTimer) {
    clearTimeout(sseReconnectTimer)
    sseReconnectTimer = null
  }

  activeSseBaseUrl = baseUrl
  const abortController = new AbortController()
  activeSseAbort = abortController

  ;(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/realtime`, {
        method: 'GET',
        headers: buildSyncHeaders(token, { Accept: 'text/event-stream' }),
        signal: abortController.signal
      })

      if (!res.ok || !res.body) {
        throw new Error(`SSE HTTP ${res.status}`)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (!abortController.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        let sepIdx: number
        while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
          const rawBlock = buffer.slice(0, sepIdx)
          buffer = buffer.slice(sepIdx + 2)

          let eventName = ''
          let dataStr = ''
          for (const line of rawBlock.split(/\r?\n/)) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim()
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim()
          }

          if (!dataStr) continue
          try {
            const parsed = JSON.parse(dataStr)
            if (eventName === 'PB_CONNECT' && parsed?.clientId) {
              await fetch(`${baseUrl}/api/realtime`, {
                method: 'POST',
                headers: buildSyncHeaders(token, { 'Content-Type': 'application/json' }),
                body: JSON.stringify({
                  clientId: parsed.clientId,
                  subscriptions: ['omnicanal_licenses']
                }),
                signal: abortController.signal
              }).catch(() => {})
            } else if (eventName === 'omnicanal_licenses' && parsed?.record) {
              handleRealtimeLicenseEvent(parsed.record)
            }
          } catch {
            // ignore malformed SSE frame
          }
        }
      }
    } catch {
      // Reconexión automática controlada en caso de corte temporal de red
    } finally {
      if (activeSseAbort === abortController) {
        activeSseAbort = null
        activeSseBaseUrl = null
        sseReconnectTimer = setTimeout(() => {
          sseReconnectTimer = null
          checkOnlineStatus().catch(() => {})
        }, 8000)
      }
    }
  })()
}

function handleRealtimeLicenseEvent(record: any) {
  const licKey = normalizeLicenseKey(record?.license_key || '')
  const remoteSeq = Number(record?.last_seq || 0)
  if (!licKey) return

  try {
    const db = getDb()
    const cursor = db
      .prepare('SELECT tenant_id, last_pulled_seq FROM pb_sync_cursors WHERE license_key = ?')
      .get(licKey) as { tenant_id: string; last_pulled_seq: number } | undefined

    if (cursor) {
      if (remoteSeq <= Number(cursor.last_pulled_seq || 0)) {
        // Evento originado por nuestro propio push ya sincronizado: ignorar sin I/O
        return
      }
      const prevTimer = ssePendingPullTimers.get(cursor.tenant_id)
      if (prevTimer) clearTimeout(prevTimer)
      const timer = setTimeout(() => {
        ssePendingPullTimers.delete(cursor.tenant_id)
        syncQueueToSupabase({ tenantId: cursor.tenant_id, pullOnly: true }).catch(() => {})
      }, 150)
      ssePendingPullTimers.set(cursor.tenant_id, timer)
    } else {
      activateLicenseFromCloud(licKey).catch(() => {})
    }
  } catch {
    // ignore
  }
}

/**
 * Sincroniza empresas activas locales y remotas con PocketBase.
 */
export async function syncAllActiveTenantsWithSupabase(options?: {
  fullAllTenants?: boolean
}): Promise<void> {
  const isOnline = await checkOnlineStatus()
  if (!isOnline) return
  const db = getDb()
  const now = Date.now()
  const activeSession = getSession()
  const activeTenantId =
    activeSession?.tenantId && activeSession.tenantId !== 'system'
      ? activeSession.tenantId
      : null

  const shouldDiscoverMetas =
    Boolean(options?.fullAllTenants) || !activeTenantId || now - lastFullDiscoveryAt >= 300_000

  if (shouldDiscoverMetas) {
    lastFullDiscoveryAt = now
    try {
      const allMetas = await supabaseListDocsByPrefix('omnicanal:lic:', { metaOnly: true })
      for (const m of allMetas) {
        if (!m.id.endsWith(':meta') || !m.data?.tenant) continue
        const rt = m.data.tenant
        const key = normalizeLicenseKey(m.data.licenseKey || rt.license_key || '')
        if (!key) continue
        const existsLocal = db
          .prepare(
            `SELECT id FROM tenants WHERE UPPER(TRIM(IFNULL(license_key,''))) = ? OR id = ? OR slug = ? LIMIT 1`
          )
          .get(key, rt.id, rt.slug) as { id: string } | undefined
        if (!existsLocal) {
          await activateLicenseFromCloud(key).catch(() => {})
        }
      }
    } catch {
      // ignore discovery errors
    }
  }

  const shouldSyncInactive =
    Boolean(options?.fullAllTenants) ||
    !activeTenantId ||
    now - lastInactiveTenantsSyncAt >= 300_000

  if (shouldSyncInactive) {
    lastInactiveTenantsSyncAt = now
    const tenants = db
      .prepare("SELECT id FROM tenants WHERE id <> 'system' AND is_active = 1")
      .all() as { id: string }[]
    for (const t of tenants) {
      await syncQueueToSupabase({ tenantId: t.id })
    }
  } else if (activeTenantId) {
    await syncQueueToSupabase({ tenantId: activeTenantId })
  }
}

setOnRemoteHubPush(() => {
  syncAllActiveTenantsWithSupabase({ fullAllTenants: true }).catch(() => {})
})
