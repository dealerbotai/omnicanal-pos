import type { HTMLAttributes, ReactNode, ThHTMLAttributes, TdHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

type Align = 'left' | 'right' | 'center'
const ALIGN: Record<Align, string> = { left: 'text-left', right: 'text-right', center: 'text-center' }

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="apple-table-wrap data-table-wrap w-full overflow-x-auto">
      <table className={cn('data-table w-full text-[13px] border-collapse nums', className)}>{children}</table>
    </div>
  )
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="bg-surface-muted text-ink-muted font-semibold border-b border-line transition-colors duration-150">
      {children}
    </thead>
  )
}

export function TBody({ children, className }: { children: ReactNode; className?: string }) {
  return <tbody className={cn('bg-surface divide-y divide-line/70 transition-colors duration-150', className)}>{children}</tbody>
}

export function TFoot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <tfoot
      className={cn(
        'sticky bottom-0 z-10 bg-surface-muted text-ink font-semibold border-t-2 border-line nums shadow-[0_-1px_0_rgb(var(--line-default))]',
        className
      )}
    >
      {children}
    </tfoot>
  )
}

export function TR({
  children,
  className,
  clickable = false,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { clickable?: boolean }) {
  return (
    <tr
      className={cn(
        'transition-colors duration-100 hover:bg-surface-muted/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600',
        clickable && 'cursor-pointer',
        className
      )}
      {...rest}
    >
      {children}
    </tr>
  )
}

export function TH({
  children,
  align = 'left',
  className,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { align?: Align }) {
  return (
    <th
      scope="col"
      className={cn(
        'sticky top-0 z-10 bg-surface-muted px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted whitespace-nowrap select-none',
        ALIGN[align],
        className
      )}
      {...rest}
    >
      {children}
    </th>
  )
}

export function TD({
  children,
  align = 'left',
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { align?: Align }) {
  return (
    <td
      className={cn('px-3.5 py-2.5 text-[13px] text-ink align-middle font-normal nums', ALIGN[align], className)}
      {...rest}
    >
      {children}
    </td>
  )
}

/** Celda contable/importe estilo ERP: alineada a la derecha, monoespaciada y tabular. */
export function TDMoney({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <TD
      align="right"
      className={cn('data-cell-num nums font-mono text-[13px] font-medium text-ink whitespace-nowrap', className)}
    >
      {children}
    </TD>
  )
}
