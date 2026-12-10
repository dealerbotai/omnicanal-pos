import { useEffect, useState } from 'react'

type WindowStateInfo = {
  isMaximized: boolean
  isFullScreen: boolean
  isMac: boolean
}

/**
 * Semáforo de ventana estilo macOS (cerrar / minimizar / maximizar).
 *
 * En macOS el sistema dibuja los tres puntos nativos (titleBarStyle: hiddenInset),
 * por lo que este componente solo reserva el espacio para que no se encimen con la
 * interfaz. En Windows/Linux la ventana es sin marco y estos botones son funcionales.
 */
export function TrafficLights({ className = '' }: { className?: string }) {
  const api = typeof window !== 'undefined' ? window.posApi?.windowControls : undefined
  const [state, setState] = useState<WindowStateInfo | null>(() =>
    typeof navigator !== 'undefined'
      ? { isMaximized: false, isFullScreen: false, isMac: /Mac/i.test(navigator.userAgent) }
      : null
  )

  useEffect(() => {
    if (!api) return
    let alive = true
    api
      .state()
      .then((next) => {
        if (alive && next) setState(next)
      })
      .catch(() => {})
    const off = api.onStateChanged?.((next) => {
      if (alive) setState(next)
    })
    return () => {
      alive = false
      off?.()
    }
  }, [api])

  if (!api) return null

  if (state?.isMac) {
    return <div className={`w-[68px] h-3 shrink-0 ${className}`} aria-hidden="true" />
  }

  const maximized = Boolean(state?.isMaximized || state?.isFullScreen)

  return (
    <div
      className={`traffic-lights group flex items-center gap-2 shrink-0 ${className}`}
      role="group"
      aria-label="Controles de ventana"
    >
      <button
        type="button"
        onClick={() => void api.close()}
        title="Cerrar"
        aria-label="Cerrar ventana"
        className="tl-dot tl-red"
      >
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" />
        </svg>
      </button>
      <button
        type="button"
        onClick={() => void api.minimize()}
        title="Minimizar"
        aria-label="Minimizar ventana"
        className="tl-dot tl-yellow"
      >
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 5h5" />
        </svg>
      </button>
      <button
        type="button"
        onClick={() => void api.toggleMaximize()}
        title={maximized ? 'Restaurar' : 'Maximizar'}
        aria-label={maximized ? 'Restaurar ventana' : 'Maximizar ventana'}
        className="tl-dot tl-green"
      >
        <svg viewBox="0 0 10 10" aria-hidden="true">
          {maximized ? (
            <path d="M2.8 3.4h3.8v3.8H2.8zM3.4 2.8h3.8v3.8" />
          ) : (
            <path d="M2.6 3h4.8v4.8H2.6z" />
          )}
        </svg>
      </button>
    </div>
  )
}
