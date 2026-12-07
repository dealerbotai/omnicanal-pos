import { getDb } from '../db/client'
import { listTenantsWithLicenses } from '../db/repositories/licenses.repo'
import {
  supabaseListDocsByPrefix,
  syncQueueToSupabase,
  activateLicenseFromCloud,
  normalizeLicenseKey
} from './cloud-sync.service'
import { resolveActiveSyncEndpoint, testSyncBridgeConnection } from './local-sync-hub.service'

export interface OwnServerTestResult {
  ok: boolean
  status: 'connected' | 'error' | 'unauthorized'
  projectRef: string
  message: string
  latencyMs?: number
}

export async function testOwnServerConnection(): Promise<OwnServerTestResult> {
  const start = Date.now()
  try {
    const endpoint = await resolveActiveSyncEndpoint(true)

    if (endpoint.kind === 'bridge_unconfigured') {
      return {
        ok: false,
        status: 'error',
        projectRef: 'OWN-SERVER',
        message: 'Configura la URL del Servidor Propio (Tailscale) en la pantalla de Sincronización.'
      }
    }

    const bridgeRes = await testSyncBridgeConnection()
    return {
      ok: bridgeRes.ok,
      status: bridgeRes.ok ? 'connected' : 'error',
      projectRef: 'POCKETBASE-TAILSCALE',
      message: bridgeRes.ok
        ? `PocketBase conectado (${bridgeRes.latencyMs ?? Date.now() - start} ms)`
        : bridgeRes.message,
      latencyMs: bridgeRes.latencyMs
    }
  } catch (err: any) {
    return {
      ok: false,
      status: 'error',
      projectRef: 'OWN-SERVER',
      message: `Error al conectar con el Servidor Propio: ${err.message || 'Timeout o fallo de red'}`,
      latencyMs: Date.now() - start
    }
  }
}

export async function syncLicensesWithOwnServer(): Promise<{
  ok: boolean
  syncedCount: number
  message: string
}> {
  const db = getDb()
  const conn = await testOwnServerConnection()
  if (!conn.ok) {
    db.prepare("UPDATE tenants SET supabase_sync_status = 'pending_offline' WHERE id <> 'system'").run()
    return {
      ok: false,
      syncedCount: 0,
      message: `Modo Offline: No se pudo contactar al Servidor Propio (${conn.message}). Los cambios locales se mantienen seguros.`
    }
  }

  try {
    const remoteDocs = await supabaseListDocsByPrefix('omnicanal:lic:')
    const metaDocs = remoteDocs.filter((d) => d.id.endsWith(':meta') && d.data?.licenseKey)
    const localTenants = listTenantsWithLicenses()
    const localKeys = new Set(localTenants.map((t) => normalizeLicenseKey(t.licenseKey || t.id)))
    const localSlugs = new Set(localTenants.map((t) => t.slug.toLowerCase()))

    for (const meta of metaDocs) {
      const rKey = normalizeLicenseKey(meta.data.licenseKey)
      const rSlug = String(meta.data?.tenant?.slug || '').toLowerCase()
      if (rKey && !localKeys.has(rKey) && (!rSlug || !localSlugs.has(rSlug))) {
        await activateLicenseFromCloud(rKey)
      }
    }
  } catch {
    // Continuar con sincronización de tenants locales
  }

  const tenants = listTenantsWithLicenses()
  let syncedCount = 0
  for (const t of tenants) {
    const res = await syncQueueToSupabase({ tenantId: t.id, forceFull: true })
    if (res.ok) syncedCount++
  }

  return {
    ok: true,
    syncedCount,
    message: `Sincronización bidireccional exitosa con el Servidor Propio (Tailscale): ${syncedCount} empresa(s) sincronizada(s).`
  }
}
