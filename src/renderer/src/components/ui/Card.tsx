import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { AreaHelpIconButton } from '../help/ContextualHelpModal'

export function Card({
  className,
  children,
  hoverable = false,
  as: Tag = 'section'
}: {
  className?: string
  children: ReactNode
  hoverable?: boolean
  as?: 'section' | 'div' | 'article'
}) {
  return (
    <Tag
      className={cn(
        'apple-glass-card bg-surface border border-line rounded-card shadow-card overflow-hidden transition-all duration-200',
        hoverable && 'hover:-translate-y-0.5 hover:shadow-md cursor-pointer',
        className
      )}
    >
      {children}
    </Tag>
  )
}

export function CardHeader({
  title,
  description,
  actions,
  className
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4 px-[20px] py-4 border-b border-line bg-surface-muted/80 transition-colors duration-150',
        className
      )}
    >
      <div className="min-w-0">
        <h3 className="text-[13px] font-bold tracking-tight text-ink truncate">{title}</h3>
        {description ? <p className="text-xs text-ink-muted mt-0.5">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
  )
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('p-[20px]', className)}>{children}</div>
}

export function CardFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 px-[20px] py-3 border-t border-line bg-surface-muted/80 transition-colors duration-150',
        className
      )}
    >
      {children}
    </div>
  )
}

/** Tarjeta métrica estilo Kusanali con delta porcentual */
export function CardMetric({
  label,
  value,
  delta,
  deltaType = 'neutral',
  className
}: {
  label: ReactNode
  value: ReactNode
  delta?: ReactNode
  deltaType?: 'up' | 'down' | 'neutral'
  className?: string
}) {
  const deltaColor =
    deltaType === 'up'
      ? 'text-success'
      : deltaType === 'down'
      ? 'text-danger'
      : 'text-ink-muted'

  return (
    <div
      className={cn(
        'bg-surface border border-line rounded-card p-3.5 shadow-card transition-colors duration-150',
        className
      )}
    >
      <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-1">{label}</div>
      <div className="text-2xl font-bold tracking-tight text-ink leading-tight nums">{value}</div>
      {delta ? (
        <div className={cn('text-xs font-medium mt-1.5 flex items-center gap-1 nums', deltaColor)}>
          {delta}
        </div>
      ) : null}
    </div>
  )
}

/** Tarjeta KPI ejecutiva con anclaje de acento lateral */
export function CardKpi({
  label,
  value,
  subtitle,
  accent,
  className
}: {
  label: ReactNode
  value: ReactNode
  subtitle?: ReactNode
  accent?: 'primary' | 'success' | 'warning' | 'danger' | 'info'
  className?: string
}) {
  const accentBorder = accent
    ? {
        primary: 'border-l-[3px] border-l-brand-600',
        success: 'border-l-[3px] border-l-success',
        warning: 'border-l-[3px] border-l-warning',
        danger: 'border-l-[3px] border-l-danger',
        info: 'border-l-[3px] border-l-info'
      }[accent]
    : ''

  return (
    <div
      className={cn(
        'bg-surface border border-line rounded-card p-4 shadow-card transition-colors duration-150',
        accentBorder,
        className
      )}
    >
      <div className="text-xs font-medium text-ink-soft mb-1">{label}</div>
      <div className="text-2xl font-bold tracking-tight text-ink nums">{value}</div>
      {subtitle ? <div className="text-[11px] text-ink-muted mt-1">{subtitle}</div> : null}
    </div>
  )
}

/** Encabezado de página estructurado con jerarquía clara y anclaje cromático */
export function PageHeader({
  title,
  subtitle,
  actions,
  helpSectionId,
  className
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  helpSectionId?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'apple-page-header flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-line',
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <span className="h-4.5 w-1 rounded-full bg-brand-600 shrink-0 shadow-sm" aria-hidden="true" />
          <h1 className="text-xl font-bold tracking-tight text-ink">{title}</h1>
        </div>
        {subtitle ? <p className="text-xs text-ink-muted mt-1 pl-3.5">{subtitle}</p> : null}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <AreaHelpIconButton sectionId={helpSectionId} />
        {actions}
      </div>
    </div>
  )
}
