const TENANT_KEY = 'pos.activeTenant'
const WAREHOUSE_KEY_PREFIX = 'pos.activeWarehouse'

export function getActiveTenant(): string {
  try {
    const saved = localStorage.getItem(TENANT_KEY)
    if (saved && saved !== 'system') return saved
  } catch {
    /* ignore */
  }
  return 'eskinboots'
}

export let TENANT_ID: string = getActiveTenant()

export function setActiveTenant(tenantId: string | null | undefined) {
  const next = tenantId && tenantId !== 'system' ? tenantId : 'eskinboots'
  TENANT_ID = next
  try {
    localStorage.setItem(TENANT_KEY, next)
  } catch {
    /* ignore */
  }
}

export function getActiveWarehouse(): string {
  const defaultWh = TENANT_ID === 'eskinboots' ? 'main' : `${TENANT_ID}-wh-main`
  try {
    const scoped = localStorage.getItem(`${WAREHOUSE_KEY_PREFIX}.${TENANT_ID}`)
    if (scoped) {
      if (TENANT_ID !== 'eskinboots' && scoped === 'main') return defaultWh
      return scoped
    }
    return defaultWh
  } catch {
    return defaultWh
  }
}

export function setActiveWarehouse(id: string) {
  try {
    localStorage.setItem(`${WAREHOUSE_KEY_PREFIX}.${TENANT_ID}`, id)
    localStorage.setItem(WAREHOUSE_KEY_PREFIX, id)
  } catch {
    /* ignore */
  }
}

const CURRENCY_FMT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function money(n: number | null | undefined): string {
  return CURRENCY_FMT.format(Number(n) || 0)
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100
}

export function errMessage(e: unknown): string {
  let m = (e as any)?.message || String(e) || 'Error inesperado'
  m = m.replace(/^Error invoking remote method '[^']+': /, '').replace(/^Error: /, '')
  return m
}

export function fmtDateTime(s?: string | null): string {
  if (!s) return '—'
  const str = String(s)
  return str.length >= 16 ? str.slice(0, 16) : str
}

export function fmtDate(s?: string | null): string {
  if (!s) return '—'
  const str = String(s)
  return str.length >= 10 ? str.slice(0, 10) : str
}

export function fmtTime(s?: string | null): string {
  if (!s) return '—'
  const str = String(s)
  return str.length >= 16 ? str.slice(11, 16) : str
}
