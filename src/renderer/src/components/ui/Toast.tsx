import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X, XCircle, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'

export type ToastVariant = 'success' | 'error' | 'warning' | 'info'

export interface ToastItem {
  id: string
  variant: ToastVariant
  title: string
  description?: string
  durationMs?: number
}

const EVENT_NAME = 'omnicanal:toast'

export function notifyToast(item: Omit<ToastItem, 'id'>): void {
  if (typeof window === 'undefined') return
  const detail: ToastItem = {
    ...item,
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  }
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT_NAME, { detail }))
}

export const toast = {
  success: (title: string, description?: string) =>
    notifyToast({ variant: 'success', title, description, durationMs: 3400 }),
  error: (title: string, description?: string) =>
    notifyToast({ variant: 'error', title, description, durationMs: 5500 }),
  warning: (title: string, description?: string) =>
    notifyToast({ variant: 'warning', title, description, durationMs: 4200 }),
  info: (title: string, description?: string) =>
    notifyToast({ variant: 'info', title, description, durationMs: 3400 })
}

const META: Record<ToastVariant, { icon: LucideIcon; accent: string; iconColor: string }> = {
  success: {
    icon: CheckCircle2,
    accent: 'border-l-[3px] border-l-emerald-500',
    iconColor: 'text-emerald-600 dark:text-emerald-400'
  },
  error: {
    icon: XCircle,
    accent: 'border-l-[3px] border-l-rose-500',
    iconColor: 'text-rose-600 dark:text-rose-400'
  },
  warning: {
    icon: AlertTriangle,
    accent: 'border-l-[3px] border-l-amber-500',
    iconColor: 'text-amber-600 dark:text-amber-400'
  },
  info: {
    icon: Info,
    accent: 'border-l-[3px] border-l-blue-500',
    iconColor: 'text-blue-600 dark:text-blue-400'
  }
}

export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([])

  useEffect(() => {
    function onToast(e: Event) {
      const custom = e as CustomEvent<ToastItem>
      if (!custom.detail) return
      const next = custom.detail
      setItems((prev) => [...prev.slice(-4), next])

      const duration = next.durationMs ?? 3600
      if (duration > 0) {
        window.setTimeout(() => {
          setItems((prev) => prev.filter((t) => t.id !== next.id))
        }, duration)
      }
    }

    window.addEventListener(EVENT_NAME, onToast)
    return () => window.removeEventListener(EVENT_NAME, onToast)
  }, [])

  if (items.length === 0) return null

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-8 right-4 z-[90] flex flex-col gap-2 w-full max-w-sm pointer-events-none"
    >
      {items.map((item) => {
        const meta = META[item.variant]
        const Icon = meta.icon
        return (
          <div
            key={item.id}
            role={item.variant === 'error' ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 bg-surface border border-line rounded-lg px-3.5 py-2.5 shadow-pop animate-fade-in',
              meta.accent
            )}
          >
            <Icon size={16} className={cn('shrink-0 mt-0.5', meta.iconColor)} aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-ink leading-snug">{item.title}</p>
              {item.description ? (
                <p className="text-[11px] text-ink-soft mt-0.5 leading-relaxed break-words">
                  {item.description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setItems((prev) => prev.filter((t) => t.id !== item.id))}
              aria-label="Cerrar notificación"
              className="p-1 -m-1 rounded text-ink-muted hover:text-ink hover:bg-surface-sunken transition-colors cursor-pointer shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
