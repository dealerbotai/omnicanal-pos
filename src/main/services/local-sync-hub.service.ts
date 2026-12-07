import crypto from 'crypto'
import { execFileSync } from 'child_process'
import os from 'os'
import { getDb } from '../db/client'
import { DEFAULT_OWN_SERVER_URL, DEFAULT_TAILSCALE_PRIVATE_URL } from './own-server.config'
import type {
  SaveSyncBridgeConfigInput,
  SyncBridgeConfigInfo,
  SyncBridgeTestResult
} from '../../shared/types/pos-api'

const DEFAULT_HUB_PORT = 4580

let onRemotePushCallback: (() => void) | null = null

let cachedClientEndpoint: {
  url: string
  backendMode: 'pocketbase' | 'legacy'
  resolvedAt: number
} | null = null

interface SyncBridgeRow {
  id: string
  mode: string
  hub_enabled: number
  hub_port: number
  remote_hub_url: string
  fallback_hub_url: string
  shared_token: string
  updated_at: string
}

export interface NetworkDiscoveryInfo {
  hostname: string
  tailscaleIp: string | null
  tailscaleUrl: string | null
  lanIps: string[]
  lanUrls: string[]
}

export type ResolvedSyncEndpoint =
  | {
      kind: 'remote_hub'
      baseUrl: string
      token: string
      backendMode: 'pocketbase' | 'legacy'
    }
  | { kind: 'bridge_unconfigured'; baseUrl: null; token: string; backendMode: 'pocketbase' }

export function hubDocIdToUuid(docId: string): string {
  const hash = crypto.createHash('sha1').update(`omnicanal-v1:${docId}`).digest('hex')
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32)
  ].join('-')
}

function isTailscaleCgnatIp(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127
}

function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  if (parts[0] === 10) return true
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true
  if (parts[0] === 192 && parts[1] === 168) return true
  return false
}

export function normalizeHubUrl(raw: string | undefined | null, defaultPort = DEFAULT_HUB_PORT): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const withoutTrailing = trimmed.replace(/\/+$/, '')
  if (/^https?:\/\//i.test(withoutTrailing)) {
    return withoutTrailing
  }
  const hasPort = /:\d+$/.test(withoutTrailing)
  return hasPort ? `http://${withoutTrailing}` : `http://${withoutTrailing}:${defaultPort}`
}

export function detectLocalAndTailscaleIps(port = DEFAULT_HUB_PORT): NetworkDiscoveryInfo {
  const hostname = os.hostname()
  const interfaces = os.networkInterfaces()
  let tailscaleIp: string | null = null
  const lanSet = new Set<string>()

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue
    const lowerName = ifaceName.toLowerCase()
    const ifaceIsTailscale = lowerName.includes('tailscale')
    for (const entry of entries) {
      if (!entry || entry.internal || entry.family !== 'IPv4') continue
      const addr = entry.address
      if (!addr) continue
      if (ifaceIsTailscale || isTailscaleCgnatIp(addr)) {
        if (!tailscaleIp) tailscaleIp = addr
        continue
      }
      if (addr.startsWith('169.254.')) continue
      if (isPrivateLanIp(addr)) {
        lanSet.add(addr)
      }
    }
  }

  if (!tailscaleIp) {
    try {
      const cliOut = execFileSync('tailscale', ['ip', '-4'], {
        timeout: 1200,
        windowsHide: true,
        encoding: 'utf8'
      })
      const firstLine = cliOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => /^\d+\.\d+\.\d+\.\d+$/.test(l))
      if (firstLine) {
        tailscaleIp = firstLine
      }
    } catch {
      // Tailscale CLI no disponible o desconectado
    }
  }

  const lanIps = Array.from(lanSet).sort((a, b) => {
    const score = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2)
    return score(a) - score(b) || a.localeCompare(b)
  })

  return {
    hostname,
    tailscaleIp,
    tailscaleUrl: tailscaleIp ? `http://${tailscaleIp}:${port}` : null,
    lanIps,
    lanUrls: lanIps.map((ip) => `http://${ip}:${port}`)
  }
}

function readRawBridgeConfig(): SyncBridgeRow {
  const db = getDb()
  let row = db.prepare("SELECT * FROM sync_bridge_config WHERE id = 'default'").get() as
    | SyncBridgeRow
    | undefined
  if (!row) {
    db.prepare(
      `INSERT OR IGNORE INTO sync_bridge_config (
         id, mode, hub_enabled, hub_port, remote_hub_url, fallback_hub_url, shared_token, updated_at
       ) VALUES ('default', 'client', 0, ?, ?, ?, '', datetime('now','utc'))`
    ).run(DEFAULT_HUB_PORT, DEFAULT_OWN_SERVER_URL, DEFAULT_TAILSCALE_PRIVATE_URL)
    row = db.prepare("SELECT * FROM sync_bridge_config WHERE id = 'default'").get() as SyncBridgeRow
  } else if (
    row.hub_enabled ||
    row.mode === 'hub' ||
    normalizeHubUrl(row.remote_hub_url) === DEFAULT_TAILSCALE_PRIVATE_URL
  ) {
    // Unificar todas las instancias con acceso universal Funnel HTTPS + respaldo Tailscale privado
    const prevUrl = normalizeHubUrl(row.remote_hub_url)
    const migratedRemote =
      !prevUrl || prevUrl === DEFAULT_TAILSCALE_PRIVATE_URL ? DEFAULT_OWN_SERVER_URL : prevUrl
    const migratedFallback =
      row.fallback_hub_url && normalizeHubUrl(row.fallback_hub_url) !== migratedRemote
        ? normalizeHubUrl(row.fallback_hub_url)
        : DEFAULT_TAILSCALE_PRIVATE_URL
    db.prepare(
      `UPDATE sync_bridge_config
       SET mode = 'client', hub_enabled = 0, remote_hub_url = ?, fallback_hub_url = ?, updated_at = datetime('now','utc')
       WHERE id = 'default'`
    ).run(migratedRemote, migratedFallback)
    row = db.prepare("SELECT * FROM sync_bridge_config WHERE id = 'default'").get() as SyncBridgeRow
  }
  return row
}

function getLocalSyncCursorStats(): { docsCount: number; lastUpdatedAt: string | null } {
  try {
    const db = getDb()
    const row = db
      .prepare(
        'SELECT COALESCE(SUM(last_pulled_seq), 0) as totalSeq, MAX(updated_at) as lastUpdated FROM pb_sync_cursors'
      )
      .get() as { totalSeq?: number; lastUpdated?: string | null } | undefined
    return {
      docsCount: Number(row?.totalSeq || 0),
      lastUpdatedAt: row?.lastUpdated || null
    }
  } catch {
    return { docsCount: 0, lastUpdatedAt: null }
  }
}

export function getSyncBridgeConfigInfo(): SyncBridgeConfigInfo {
  const row = readRawBridgeConfig()
  const port = Number(row.hub_port) > 0 ? Number(row.hub_port) : DEFAULT_HUB_PORT
  const network = detectLocalAndTailscaleIps(port)
  const stats = getLocalSyncCursorStats()
  const effectiveRemoteUrl = normalizeHubUrl(row.remote_hub_url) || DEFAULT_OWN_SERVER_URL

  return {
    mode: 'client',
    hubEnabled: false,
    hubPort: port,
    remoteHubUrl: effectiveRemoteUrl,
    fallbackHubUrl: row.fallback_hub_url || '',
    sharedToken: row.shared_token || '',
    serverRunning: false,
    serverPort: null,
    serverError: null,
    hostname: network.hostname,
    tailscaleIp: network.tailscaleIp,
    tailscaleUrl: network.tailscaleUrl,
    lanIps: network.lanIps,
    lanUrls: network.lanUrls,
    docsCount: stats.docsCount,
    lastUpdatedAt: stats.lastUpdatedAt
  }
}

export async function saveSyncBridgeConfig(
  input: SaveSyncBridgeConfigInput
): Promise<SyncBridgeConfigInfo> {
  const current = readRawBridgeConfig()
  const parsedPort = Number(input.hubPort ?? current.hub_port ?? DEFAULT_HUB_PORT)
  const nextPort =
    Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
      ? parsedPort
      : DEFAULT_HUB_PORT

  const nextRemoteUrl =
    input.remoteHubUrl !== undefined
      ? normalizeHubUrl(input.remoteHubUrl, DEFAULT_HUB_PORT) || DEFAULT_OWN_SERVER_URL
      : normalizeHubUrl(current.remote_hub_url, DEFAULT_HUB_PORT) || DEFAULT_OWN_SERVER_URL
  const nextFallbackUrl =
    input.fallbackHubUrl !== undefined
      ? normalizeHubUrl(input.fallbackHubUrl, DEFAULT_HUB_PORT)
      : current.fallback_hub_url || ''
  const nextToken =
    input.sharedToken !== undefined ? String(input.sharedToken).trim() : current.shared_token || ''

  const db = getDb()
  db.prepare(
    `INSERT INTO sync_bridge_config (
       id, mode, hub_enabled, hub_port, remote_hub_url, fallback_hub_url, shared_token, updated_at
     ) VALUES ('default', 'client', 0, ?, ?, ?, ?, datetime('now','utc'))
     ON CONFLICT(id) DO UPDATE SET
       mode = 'client',
       hub_enabled = 0,
       hub_port = excluded.hub_port,
       remote_hub_url = excluded.remote_hub_url,
       fallback_hub_url = excluded.fallback_hub_url,
       shared_token = excluded.shared_token,
       updated_at = datetime('now','utc')`
  ).run(nextPort, nextRemoteUrl, nextFallbackUrl, nextToken)

  invalidateCachedBridgeEndpoint()
  return getSyncBridgeConfigInfo()
}

export function setOnRemoteHubPush(cb: () => void) {
  onRemotePushCallback = cb
}

export function triggerRemotePushNotification() {
  if (onRemotePushCallback) {
    onRemotePushCallback()
  }
}

/**
 * Ninguna instancia de Electron levanta ya servidores HTTP internos:
 * todas las estaciones operan de forma idéntica sobre `better-sqlite3` local
 * y se sincronizan contra el nodo externo de PocketBase en Tailscale.
 */
export async function startLocalSyncHubIfEnabled(): Promise<void> {
  readRawBridgeConfig()
}

export async function stopLocalSyncHubServer(): Promise<void> {
  // No-op: servidor unificado externamente en PocketBase
}

export function hubGetDoc(_docId: string): any | null {
  return null
}

export function hubUpsertDoc(_docId: string, _payloadObj: any): void {
  // No-op
}

export function hubListDocsByPrefix(
  _prefix: string,
  _ordens: number[] = [-9998, -9999]
): { id: string; data: any }[] {
  return []
}

export function hubDeleteByPrefix(_prefix: string): void {
  // No-op
}

async function pingHubUrl(
  rawUrl: string,
  token: string,
  timeoutMs = 3500
): Promise<SyncBridgeTestResult & { backendMode?: 'pocketbase' | 'legacy' }> {
  const normalized = normalizeHubUrl(rawUrl)
  if (!normalized) {
    return { ok: false, url: '', message: 'URL vacía o inválida.' }
  }

  const start = Date.now()
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const headers: Record<string, string> = {}
    if (token) headers['x-bridge-token'] = token

    const res = await fetch(`${normalized}/api/sync/ping`, {
      method: 'GET',
      headers,
      signal: controller.signal
    })
    clearTimeout(timer)
    const latencyMs = Date.now() - start

    if (res.status === 401) {
      return {
        ok: false,
        url: normalized,
        latencyMs,
        message: 'PocketBase rechazó el token compartido (HTTP 401).'
      }
    }

    if (res.ok) {
      const json = (await res.json()) as any
      const isPocketBase = json?.mode === 'pocketbase'
      const engineLabel = isPocketBase ? 'PocketBase SQLite WAL' : 'Servidor Puente'
      return {
        ok: true,
        url: normalized,
        latencyMs,
        backendMode: isPocketBase ? 'pocketbase' : 'legacy',
        hostname: json?.hostname || engineLabel,
        docsCount: Number(json?.docsCount || 0),
        lastUpdatedAt: json?.lastUpdatedAt || null,
        message: `Conectado a ${engineLabel} en "${json?.hostname || normalized}" (${latencyMs} ms · ${Number(json?.docsCount || 0).toLocaleString('es-MX')} registros).`
      }
    }

    // Fallback de salud estándar de PocketBase (/api/health)
    const healthRes = await fetch(`${normalized}/api/health`, { method: 'GET' })
    if (healthRes.ok) {
      return {
        ok: true,
        url: normalized,
        latencyMs: Date.now() - start,
        backendMode: 'pocketbase',
        hostname: 'PocketBase',
        docsCount: 0,
        lastUpdatedAt: null,
        message: `PocketBase detectado en ${normalized} (verifica que la carpeta pb_hooks esté cargada).`
      }
    }

    return {
      ok: false,
      url: normalized,
      latencyMs,
      message: `El servidor respondió con código HTTP ${res.status}.`
    }
  } catch (err: any) {
    const latencyMs = Date.now() - start
    return {
      ok: false,
      url: normalized,
      latencyMs,
      message: `Sin respuesta de ${normalized}: ${
        err?.name === 'AbortError' ? 'Tiempo de espera agotado' : err?.message || 'Red no disponible'
      }`
    }
  }
}

function buildCandidateUrls(cfg: SyncBridgeRow): string[] {
  const list: string[] = []
  const add = (raw?: string | null) => {
    const n = normalizeHubUrl(raw)
    if (n && !list.includes(n)) list.push(n)
  }

  add(cfg.remote_hub_url)
  add(cfg.fallback_hub_url)
  add(DEFAULT_OWN_SERVER_URL)
  add(DEFAULT_TAILSCALE_PRIVATE_URL)
  add(`http://127.0.0.1:${DEFAULT_HUB_PORT}`)

  return list
}

export async function testSyncBridgeConnection(targetUrl?: string): Promise<SyncBridgeTestResult> {
  const cfg = readRawBridgeConfig()
  const token = cfg.shared_token || ''
  if (targetUrl && targetUrl.trim()) {
    return pingHubUrl(targetUrl, token, 4000)
  }

  const candidates = buildCandidateUrls(cfg)
  let lastResult: SyncBridgeTestResult = {
    ok: false,
    url: candidates[0] || DEFAULT_OWN_SERVER_URL,
    message: 'Sin respuesta.'
  }

  for (const url of candidates) {
    const res = await pingHubUrl(url, token, 3000)
    if (res.ok) return res
    if (url === candidates[0]) lastResult = res
  }
  return lastResult
}

export function invalidateCachedBridgeEndpoint() {
  cachedClientEndpoint = null
}

export async function resolveActiveSyncEndpoint(
  forceProbe = false
): Promise<ResolvedSyncEndpoint> {
  const cfg = readRawBridgeConfig()
  const token = cfg.shared_token || ''
  const candidates = buildCandidateUrls(cfg)

  if (!forceProbe && cachedClientEndpoint && Date.now() - cachedClientEndpoint.resolvedAt < 30000) {
    return {
      kind: 'remote_hub',
      baseUrl: cachedClientEndpoint.url,
      token,
      backendMode: cachedClientEndpoint.backendMode
    }
  }

  for (const url of candidates) {
    const test = await pingHubUrl(url, token, 6000)
    if (test.ok) {
      const backendMode = test.backendMode || 'pocketbase'
      cachedClientEndpoint = { url: test.url, backendMode, resolvedAt: Date.now() }
      return { kind: 'remote_hub', baseUrl: test.url, token, backendMode }
    }
  }

  cachedClientEndpoint = null
  return {
    kind: 'remote_hub',
    baseUrl: candidates[0] || DEFAULT_OWN_SERVER_URL,
    token,
    backendMode: 'pocketbase'
  }
}
