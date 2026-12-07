import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'

const DRAWER_WIDTHS = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-xl',
  xl: 'max-w-2xl'
} as const

export type DrawerProps = {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  headerActions?: ReactNode
  size?: keyof typeof DRAWER_WIDTHS
  closeOnBackdrop?: boolean
}

/**
 * Panel lateral deslizante (Slide-over Drawer) estilo ERP empresarial:
 * permite inspeccionar o editar un registro manteniendo visible el contexto de la tabla izquierda.
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  headerActions,
  size = 'md',
  closeOnBackdrop = true
}: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const nodes = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )
      if (nodes.length === 0) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')
      target?.focus()
    }, 30)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      window.clearTimeout(timer)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-950/35 backdrop-blur-[1px] animate-fade-in"
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative h-full w-full bg-surface border-l border-line shadow-pop flex flex-col overflow-hidden transition-transform duration-200',
          DRAWER_WIDTHS[size]
        )}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line bg-surface-muted/70 shrink-0">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-bold text-ink truncate">
              {title}
            </h2>
            {description ? (
              <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{description}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel"
              title="Cerrar (Esc)"
              className="p-1.5 -m-1 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer transition-colors"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">{children}</div>

        {footer ? (
          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-line bg-surface-muted/70 shrink-0">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}
