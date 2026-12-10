import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

/* ------------------------------- Alert ---------------------------------- */

type AlertVariant = 'error' | 'success' | 'warning' | 'info'

const ALERT: Record<AlertVariant, { box: string; icon: LucideIcon }> = {
  error: { box: 'bg-danger-soft border-danger-line text-danger-ink border-l-[3px] border-l-danger', icon: XCircle },
  success: { box: 'bg-success-soft border-success-line text-success-ink border-l-[3px] border-l-success', icon: CheckCircle2 },
  warning: { box: 'bg-warning-soft border-warning-line text-warning-ink border-l-[3px] border-l-warning', icon: AlertTriangle },
  info: { box: 'bg-info-soft border-info-line text-info-ink border-l-[3px] border-l-info', icon: Info }
}

export function Alert({
  variant = 'info',
  title,
  children,
  onRetry,
  onDismiss,
  className
}: {
  variant?: AlertVariant
  title?: ReactNode
  children: ReactNode
  onRetry?: () => void
  onDismiss?: () => void
  className?: string
}) {
  const conf = ALERT[variant]
  const Icon = conf.icon
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn('flex items-center gap-2.5 border rounded-card px-4 py-2.5 text-xs font-medium shadow-card transition-all duration-200', conf.box, className)}
    >
      <Icon size={16} className="shrink-0" />
      <div className="flex-1 min-w-0">
        {title ? <div className="font-bold mb-0.5">{title}</div> : null}
        <div>{children}</div>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="underline font-semibold cursor-pointer shrink-0 hover:opacity-80">
          Reintentar
        </button>
      ) : null}
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  )
}

/* ------------------------------- Badge ---------------------------------- */

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'danger' | 'warning' | 'info'

const TONE: Record<BadgeTone, { pill: string; dot: string }> = {
  neutral: { pill: 'data-status-pill--neutral', dot: 'bg-slate-400 dark:bg-slate-500' },
  brand: { pill: 'data-status-pill--info', dot: 'bg-brand-600 dark:bg-brand-400' },
  success: { pill: 'data-status-pill--success', dot: 'bg-success' },
  danger: { pill: 'data-status-pill--danger', dot: 'bg-danger' },
  warning: { pill: 'data-status-pill--warning', dot: 'bg-warning' },
  info: { pill: 'data-status-pill--info', dot: 'bg-info' }
}

export function Badge({
  tone = 'neutral',
  children,
  className
}: {
  tone?: BadgeTone
  children: ReactNode
  className?: string
}) {
  const conf = TONE[tone]
  return (
    <span
      className={cn(
        'data-status-pill select-none',
        conf.pill,
        className
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', conf.dot)} aria-hidden="true" />
      {children}
    </span>
  )
}

/* -------------------------------- Chip ----------------------------------- */

export type ChipVariant = 'default' | 'danger' | 'warning' | 'info' | 'success' | 'brand'

const CHIP_STYLE: Record<ChipVariant, string> = {
  default: 'bg-surface-muted text-ink-soft border-line-strong',
  danger: 'bg-danger-soft text-danger-ink border-danger-line/60',
  warning: 'bg-warning-soft text-warning-ink border-warning-line/60',
  info: 'bg-info-soft text-info-ink border-info-line/60',
  success: 'bg-success-soft text-success-ink border-success-line/60',
  brand: 'bg-brand-soft text-brand-700 dark:text-brand-300 border-brand-line/60'
}

/** Chip tipo cápsula Kusanali para filtros y etiquetas destacadas */
export function Chip({
  variant = 'default',
  children,
  className
}: {
  variant?: ChipVariant
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap select-none',
        CHIP_STYLE[variant],
        className
      )}
    >
      {children}
    </span>
  )
}

const SALE_STATUS: Record<string, { tone: BadgeTone; label: string }> = {
  paid: { tone: 'success', label: 'Pagada' },
  partial: { tone: 'warning', label: 'Parcial' },
  open: { tone: 'info', label: 'Abierta' },
  draft: { tone: 'neutral', label: 'Borrador' },
  void: { tone: 'danger', label: 'Anulada' },
  cancelled: { tone: 'danger', label: 'Cancelada' },
  refunded: { tone: 'warning', label: 'Devuelta' }
}

/** Estado de venta con etiqueta estructurada ERP. */
export function StatusBadge({ status }: { status: string }) {
  const conf = SALE_STATUS[status] ?? { tone: 'neutral' as BadgeTone, label: status }
  return <Badge tone={conf.tone}>{conf.label}</Badge>
}

/* ----------------------------- EmptyState -------------------------------- */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className
}: {
  icon?: LucideIcon
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center px-6 py-12', className)}>
      {Icon ? (
        <span className="h-12 w-12 rounded-xl border border-line bg-surface-muted text-brand-600 dark:text-brand-400 flex items-center justify-center shadow-card mb-3">
          <Icon size={22} />
        </span>
      ) : null}
      <p className="text-sm font-bold text-ink">{title}</p>
      {description ? <p className="mt-1 text-xs text-ink-muted max-w-sm">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

/* ------------------------------ Skeleton -------------------------------- */

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('relative block overflow-hidden rounded bg-surface-sunken', className)}
    >
      <span className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
    </span>
  )
}

export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="p-4 space-y-2.5" aria-hidden="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-4">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={cn('h-4', c === 0 ? 'w-24' : 'flex-1')} />
          ))}
        </div>
      ))}
    </div>
  )
}

/* ------------------------------- Spinner -------------------------------- */

export function Spinner({ label = 'Cargando', className }: { label?: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-xs font-medium text-ink-muted', className)} role="status">
      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
      {label}…
    </span>
  )
}
