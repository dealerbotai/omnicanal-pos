import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react'
import type { TourStep } from './tour-data'

type TourRect = { top: number; left: number; width: number; height: number }

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function ScreenOnboardingTour({
  open,
  onClose,
  steps,
  routeKey
}: {
  open: boolean
  onClose: () => void
  steps: TourStep[]
  routeKey: string
}) {
  const [available, setAvailable] = useState<TourStep[]>([])
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<TourRect | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const current = available[index]

  const markSeen = useCallback(() => {
    try {
      window.localStorage.setItem(`omni.onboarding.seen.${routeKey}`, '1')
    } catch {
      /* noop */
    }
  }, [routeKey])

  const close = useCallback(() => {
    markSeen()
    onClose()
  }, [markSeen, onClose])

  useEffect(() => {
    if (!open) return
    setAvailable(steps)
    setIndex(0)
  }, [open, steps])

  const findTarget = useCallback((target: string): HTMLElement | null => {
    try {
      return document.querySelector<HTMLElement>(`[data-tour="${target}"]`)
    } catch {
      return null
    }
  }, [])

  const measure = useCallback(() => {
    if (!open || !current) {
      setRect(null)
      return
    }
    const el = findTarget(current.target) || findTarget('page-content')
    if (!el) {
      setRect(null)
      return
    }
    const box = el.getBoundingClientRect()
    setRect({ top: box.top, left: box.left, width: box.width, height: box.height })
  }, [open, current, findTarget])

  useEffect(() => {
    if (!open || !current) return
    const el = findTarget(current.target)
    if (el) {
      const box = el.getBoundingClientRect()
      const inView = box.top >= 80 && box.bottom <= window.innerHeight - 80
      if (!inView) {
        el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
    }
    measure()
    const followUp = window.setTimeout(measure, prefersReducedMotion() ? 0 : 250)
    const raf = window.requestAnimationFrame(measure)
    return () => {
      window.clearTimeout(followUp)
      window.cancelAnimationFrame(raf)
    }
  }, [open, current, measure, findTarget])

  useEffect(() => {
    if (!open) return
    const onViewportChange = () => measure()
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    const interval = window.setInterval(measure, 450)
    return () => {
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
      window.clearInterval(interval)
    }
  }, [open, measure])

  const next = useCallback(() => {
    if (index < available.length - 1) {
      setIndex(index + 1)
      return
    }
    markSeen()
    onClose()
  }, [index, available.length, markSeen, onClose])

  const prev = useCallback(() => {
    setIndex((value) => Math.max(0, value - 1))
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
        event.preventDefault()
        next()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        prev()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close, next, prev])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusTimer = window.setTimeout(() => cardRef.current?.focus(), 60)
    return () => {
      document.body.style.overflow = previousOverflow
      window.clearTimeout(focusTimer)
    }
  }, [open, index])

  const cardStyle = useMemo<CSSProperties>(() => {
    const width = typeof window === 'undefined' ? 380 : Math.min(390, window.innerWidth - 32)
    if (typeof window === 'undefined') {
      return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width }
    }
    if (!rect) {
      return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width }
    }
    const estimatedHeight = 250
    const gap = 16
    const below = rect.top + rect.height + gap
    const above = rect.top - estimatedHeight - gap
    let top: number
    if (below + estimatedHeight <= window.innerHeight - 16 || above < 16) {
      top = Math.min(below, Math.max(16, window.innerHeight - estimatedHeight - 16))
    } else {
      top = Math.max(16, above)
    }
    const left = Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 16))
    return { top, left, width }
  }, [rect])

  if (!open) return null

  const total = available.length

  return (
    <div
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-label="Onboarding interactivo de la pantalla"
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-[12px] ring-2 ring-cyan-400/90"
          style={{
            top: Math.max(0, rect.top - 6),
            left: Math.max(0, rect.left - 6),
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: '0 0 0 100vmax rgba(2, 6, 23, 0.78)'
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/80" />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        className="absolute z-10 rounded-2xl border border-cyan-400/40 bg-slate-900 p-4 text-slate-100 shadow-2xl outline-none"
        style={cardStyle}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-300">
              <Compass size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                Onboarding
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate">{routeKey}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Cerrar onboarding"
          >
            <X size={16} />
          </button>
        </div>

        {total === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">
              Esta pantalla todavía no tiene pasos de onboarding configurados.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={close}
                className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-1 text-sm font-bold text-white">
              {index + 1}. {current?.title}
            </div>
            <p className="text-xs leading-relaxed text-slate-300">{current?.body}</p>

            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {available.map((_, dot) => (
                  <span
                    key={dot}
                    className={`h-1.5 rounded-full transition-all ${
                      dot === index ? 'w-5 bg-cyan-400' : 'w-1.5 bg-slate-600'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {index + 1} / {total}
              </span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-700/70 pt-3">
              <button
                type="button"
                onClick={close}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                Saltar
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={prev}
                  disabled={index === 0}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-600 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={14} />
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={next}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500"
                >
                  {index === total - 1 ? 'Finalizar' : 'Siguiente'}
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
