import { getDb } from '../db/client'

export interface OwnServerUrls {
  hubUrl: string
  updateFeedUrl: string
  bucketBaseUrl: string
  token: string
}

interface BridgeRow {
  remote_hub_url: string
  fallback_hub_url: string
  shared_token: string
}

export const DEFAULT_OWN_SERVER_URL = 'https://desktop-d7sa38d.tailc35b6f.ts.net'
export const DEFAULT_TAILSCALE_PRIVATE_URL = 'http://100.87.226.30:4580'

function normalizeUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return /:\d+$/.test(trimmed) ? `http://${trimmed}` : `http://${trimmed}:4580`
}

/**
 * Todas las instancias de Omnicanal operan como pares idénticos apuntando
 * al nodo PocketBase en la red Tailscale (con fallback automático).
 */
export function getOwnServerUrls(): OwnServerUrls {
  let row: BridgeRow | null = null
  try {
    row = getDb()
      .prepare(
        "SELECT remote_hub_url, fallback_hub_url, shared_token FROM sync_bridge_config WHERE id = 'default'"
      )
      .get() as BridgeRow | null
  } catch {
    row = null
  }

  const hubUrl =
    normalizeUrl(row?.remote_hub_url) ||
    normalizeUrl(row?.fallback_hub_url) ||
    DEFAULT_OWN_SERVER_URL

  return {
    hubUrl,
    updateFeedUrl: hubUrl ? `${hubUrl}/app-updates/` : '',
    bucketBaseUrl: hubUrl ? `${hubUrl}/botas/` : '',
    token: String(row?.shared_token || '')
  }
}
