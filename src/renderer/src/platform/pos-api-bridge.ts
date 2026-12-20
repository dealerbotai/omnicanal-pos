import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { PosApi } from '../../../shared/types/pos-api'

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>
}

interface TauriGlobalEvent {
  listen: <T = unknown>(
    event: string,
    handler: (ev: { event: string; payload: T }) => void
  ) => Promise<() => void>
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals
    __TAURI__?: {
      event?: TauriGlobalEvent
    }
  }
}

/**
 * Detecta si la aplicación corre dentro de Tauri v2 (Fase 2) en lugar de Electron.
 */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke)
}

/**
 * Convierte un canal IPC estilo Electron ('pos:sales:create') a nombre de comando Tauri ('pos_sales_create').
 */
export function channelToTauriCommand(channel: string): string {
  return channel.replace(/:/g, '_')
}

let cachedBridge: PosApi | null = null
let bridgeInstalled = false

function invokeTauriCommand(
  invoke: TauriInternals['invoke'],
  channel: string,
  params?: unknown
): Promise<unknown> {
  const command = channelToTauriCommand(channel)
  return invoke(command, params !== undefined ? { params } : {}).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    if (/Command .* not found/i.test(msg)) {
      throw new Error(
        `El canal "${channel}" (${command}) no está disponible en esta compilación nativa de Tauri v2.`
      )
    }
    throw err
  })
}

function subscribeTauriEvent<T = unknown>(
  channel: string,
  handler: (ev: { event: string; payload: T }) => void
): () => void {
  const evApi = typeof window !== 'undefined' ? window.__TAURI__?.event : undefined
  if (!evApi?.listen) return () => {}
  let disposed = false
  let unlistenFn: (() => void) | null = null
  evApi
    .listen<T>(channel, (ev) => {
      if (!disposed) handler(ev)
    })
    .then((fn) => {
      if (disposed) {
        fn()
      } else {
        unlistenFn = fn
      }
    })
    .catch(() => {})
  return () => {
    disposed = true
    if (unlistenFn) unlistenFn()
  }
}

function createTauriModuleProxy(
  namespace: string,
  channels: Record<string, string>,
  invoke: TauriInternals['invoke']
): Record<string, unknown> {
  const mod: Record<string, unknown> = {}
  for (const [method, channel] of Object.entries(channels)) {
    mod[method] = (params?: unknown) => invokeTauriCommand(invoke, channel, params)
  }
  if (namespace === 'windowControls') {
    mod.onStateChanged = (listener: (state: unknown) => void) =>
      subscribeTauriEvent('pos:window:state-changed', (ev) => listener(ev.payload))
  }
  return mod
}

/**
 * Puente único de acceso a `PosApi` preparado para la transición progresiva Electron -> Tauri v2.
 * Permite conservar el 100% de las pantallas React sin reescribir llamadas a `window.posApi`.
 */
export function getPosApi(): PosApi {
  if (typeof window !== 'undefined' && window.posApi) {
    return window.posApi
  }
  if (cachedBridge) {
    return cachedBridge
  }

  const internals = typeof window !== 'undefined' ? window.__TAURI_INTERNALS__ : undefined
  if (!internals?.invoke) {
    throw new Error('Ni window.posApi (Electron) ni __TAURI_INTERNALS__ (Tauri) están disponibles.')
  }

  const root: Record<string, unknown> = {
    ownServerConfig: { hubUrl: '', updateFeedUrl: '', bucketBaseUrl: '', token: '' },
    on: (channel: string, listener: (event: unknown, data: unknown) => void) =>
      subscribeTauriEvent(channel, (ev) => listener(ev, ev.payload))
  }

  for (const [namespace, methods] of Object.entries(IPC_CHANNELS)) {
    root[namespace] = createTauriModuleProxy(
      namespace,
      methods as Record<string, string>,
      internals.invoke
    )
  }

  cachedBridge = root as unknown as PosApi
  return cachedBridge
}

/**
 * Inyecta `window.posApi` / `window.api` automáticamente cuando la app corre bajo Tauri v2,
 * hidrata `ownServerConfig` y habilita arrastre de ventana sin bordes para `-webkit-app-region: drag`.
 */
export function installPosApiBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined') return
  if (window.posApi || !isTauriRuntime()) return

  bridgeInstalled = true
  const api = getPosApi()
  window.posApi = api
  ;(window as unknown as { api: PosApi }).api = api

  const invoke = window.__TAURI_INTERNALS__?.invoke
  if (invoke) {
    invoke<PosApi['ownServerConfig']>('pos_ownServer_getConfig')
      .then((cfg) => {
        if (cfg && typeof cfg === 'object') {
          api.ownServerConfig = cfg
        }
      })
      .catch(() => {})

    // Soporte nativo de arrastre para regiones `-webkit-app-region: drag` en Tauri (`decorations: false`)
    window.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0 || ev.detail >= 2) return
      const target = ev.target as HTMLElement | null
      if (!target) return
      if (target.closest('button, a, input, select, textarea, [role="button"], [data-no-drag]')) {
        return
      }
      let cur: HTMLElement | null = target
      while (cur && cur !== document.documentElement) {
        const appRegion = window.getComputedStyle(cur).getPropertyValue('-webkit-app-region').trim()
        if (appRegion === 'no-drag') return
        if (appRegion === 'drag') {
          invoke('pos_window_startDragging').catch(() => {})
          return
        }
        cur = cur.parentElement
      }
    })
  }
}
