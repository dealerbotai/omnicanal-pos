import { useEffect, useRef } from 'react'

type Options = {
  /** Se llama cuando se detecta un código completo (terminado en Enter). */
  onScan: (code: string) => void
  enabled?: boolean
  /** Máximo de ms entre teclas para considerar que es un lector, no una persona. */
  maxGapMs?: number
  /** Largo mínimo del código leído. */
  minLength?: number
}

function isEditable(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null
  if (!node) return false
  const tag = node.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable
}

/**
 * Soporte de lector de códigos de barras por teclado (los lectores USB se
 * comportan como un teclado que escribe muy rápido y termina con Enter).
 *
 * Si el foco está en un campo de texto se ignora: ahí el lector escribe
 * dentro del campo y la propia pantalla resuelve el Enter.
 */
export function useBarcodeScanner({ onScan, enabled = true, maxGapMs = 60, minLength = 4 }: Options) {
  const buffer = useRef('')
  const lastAt = useRef(0)
  const handler = useRef(onScan)
  handler.current = onScan

  useEffect(() => {
    if (!enabled) return

    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (isEditable(e.target)) return

      const now = Date.now()
      if (now - lastAt.current > maxGapMs) buffer.current = ''
      lastAt.current = now

      if (e.key === 'Enter') {
        const code = buffer.current.trim()
        buffer.current = ''
        if (code.length >= minLength) {
          e.preventDefault()
          handler.current(code)
        }
        return
      }
      if (e.key.length === 1) buffer.current += e.key
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, maxGapMs, minLength])
}
