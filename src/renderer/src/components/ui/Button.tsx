import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'success'
  | 'subtle'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'icon'

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-focus text-white border border-focus shadow-sm hover:bg-[#1d4ed8] hover:border-[#1d4ed8] hover:shadow-[0_4px_12px_rgba(37,99,235,0.24)] active:translate-y-0',
  secondary:
    'bg-surface text-label border border-line-strong shadow-sm hover:bg-surface-sunken hover:text-ink hover:border-slate-400 active:translate-y-0',
  outline:
    'bg-surface text-label border border-line-strong shadow-sm hover:bg-surface-sunken hover:text-ink hover:border-slate-400 active:translate-y-0',
  ghost:
    'bg-transparent text-label border border-transparent hover:bg-surface-sunken hover:text-ink active:translate-y-0',
  subtle:
    'bg-brand-soft text-brand-700 dark:text-brand-300 border border-brand-line/60 hover:bg-brand-100 dark:hover:bg-brand-200/20 active:translate-y-0',
  danger:
    'bg-danger text-white border border-danger-ink/80 shadow-sm hover:bg-danger-ink hover:shadow-[0_4px_12px_rgba(220,38,38,0.24)] active:translate-y-0',
  success:
    'bg-success text-white border border-success-ink/80 shadow-sm hover:bg-success-ink active:translate-y-0'
}

const SIZE: Record<ButtonSize, string> = {
  xs: 'h-[30px] px-3 text-[12px] gap-1.5 rounded-control font-medium',
  sm: 'h-[34px] px-3 text-[13px] gap-1.5 rounded-control font-medium',
  md: 'h-[36px] px-4 text-[14px] gap-2 rounded-control font-medium',
  lg: 'h-[40px] px-5 text-[14px] gap-2.5 rounded-control font-medium',
  icon: 'h-[34px] w-[34px] justify-center rounded-control font-medium'
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
  fullWidth?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  fullWidth = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center font-medium transition-all duration-200',
        'cursor-pointer select-none active:translate-y-0',
        'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:shadow-none',
        SIZE[size],
        VARIANT[variant],
        fullWidth && 'w-full justify-center',
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" /> : icon}
      {children}
    </button>
  )
}
