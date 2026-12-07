import { useEffect, useState } from 'react'
import { Grid2x2, LayoutList, Table2 } from 'lucide-react'
import { cn } from '../../lib/cn'

export type ViewMode = 'table' | 'list' | 'grid'

const ALL: { id: ViewMode; label: string; icon: typeof Table2 }[] = [
  { id: 'table', label: 'Tabla', icon: Table2 },
  { id: 'list', label: 'Lista', icon: LayoutList },
  { id: 'grid', label: 'Iconos', icon: Grid2x2 }
]

function load(storageKey: string | undefined, fallback: ViewMode): ViewMode {
  if (!storageKey) return fallback
  try {
    const v = localStorage.getItem(storageKey)
    if (v === 'table' || v === 'list' || v === 'grid') return v
  } catch {
    /* ignore */
  }
  return fallback
}

/**
 * Conmutador de densidad: tabla, lista o iconos.
 * `options` permite ofrecer sólo los formatos que tienen sentido en la pantalla.
 */
export function ViewModeToggle({
  value,
  onChange,
  options,
  className
}: {
  value: ViewMode
  onChange: (mode: ViewMode) => void
  options?: ViewMode[]
  className?: string
}) {
  const visible = options ? ALL.filter((o) => options.includes(o.id)) : ALL
  return (
    <div
      role="group"
      aria-label="Formato de vista"
      className={cn('inline-flex items-center gap-0.5 bg-surface-sunken border border-line rounded-lg p-0.5', className)}
    >
      {visible.map((opt) => {
        const Icon = opt.icon
        const active = value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            aria-label={opt.label}
            title={opt.label}
            onClick={() => onChange(opt.id)}
            className={cn(
              'h-7 w-8 inline-flex items-center justify-center rounded-md transition-colors duration-150 cursor-pointer',
              active ? 'bg-surface text-brand-700 shadow-sm' : 'text-ink-muted hover:text-ink'
            )}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}

/** Hook para usar el conmutador con memoria entre sesiones. */
export function useViewMode(storageKey?: string, fallback: ViewMode = 'table') {
  const [mode, setMode] = useState<ViewMode>(() => load(storageKey, fallback))
  useEffect(() => {
    if (!storageKey) return
    try {
      localStorage.setItem(storageKey, mode)
    } catch {
      /* ignore */
    }
  }, [storageKey, mode])
  return [mode, setMode] as const
}
