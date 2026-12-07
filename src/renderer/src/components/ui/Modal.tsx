import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'

const SIZES = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  '2xl': 'max-w-6xl',
  full: 'max-w-[97vw]'
} as const

export type ModalProps = {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  headerActions?: ReactNode
  size?: keyof typeof SIZES
  closeOnBackdrop?: boolean
}

/**
 * Modal accesible: cierra con Escape o con el botón visible, atrapa el foco
 * mientras está abierto, bloquea el scroll de fondo y se anuncia como diálogo.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  headerActions,
  size = 'md',
  closeOnBackdrop = true
}: ModalProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab' || !boxRef.current) return
      // Trampa de foco: el tab no se escapa del diálogo.
      const nodes = boxRef.current.querySelectorAll<HTMLElement>(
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
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => {
      const target = boxRef.current?.querySelector<HTMLElement>('[data-autofocus]')
      target?.focus()
    }, 30)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
      window.clearTimeout(timer)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs animate-fade-in"
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative w-full bg-surface border border-line rounded-card shadow-pop animate-pop-in flex flex-col max-h-[90vh] overflow-hidden',
          SIZES[size]
        )}
      >
        <div className="flex items-center justify-between gap-4 px-[20px] py-4 border-b border-line bg-surface-muted/60 shrink-0">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-bold text-ink">
              {title}
            </h2>
            {description ? <p className="text-xs text-ink-muted mt-0.5">{description}</p> : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="p-1.5 -m-1.5 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer shrink-0 transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-[20px] overflow-y-auto">{children}</div>

        {footer ? (
          <div className="px-[20px] py-3 border-t border-line bg-surface-muted/60 flex items-center justify-end gap-2">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}
