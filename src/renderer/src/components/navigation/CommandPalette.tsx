import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Boxes,
  CornerDownLeft,
  LayoutGrid,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Table2,
  X,
  type LucideIcon
} from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { NAV_ITEMS } from '../../app/navigation'
import { useTheme } from '../../hooks/useTheme'
import { TENANT_ID, getActiveWarehouse, money } from '../../lib/helpers'
import { toast } from '../ui/Toast'

interface CommandEntry {
  id: string
  title: string
  subtitle: string
  section: 'Navegación' | 'Acciones Rápidas' | 'Productos Encontrados'
  shortcut?: string
  icon: LucideIcon
  run: () => void
}

export function CommandPalette({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}) {
  const { session, can, hasModule, isSuperAdmin } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [productHits, setProductHits] = useState<
    Array<{ id: string; sku: string; name: string; salePrice: number; quantityAvailable?: number | null }>
  >([])
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
      setProductHits([])
      return
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(timer)
  }, [open])

  // Búsqueda rápida de productos por SKU o nombre al escribir 2+ caracteres
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < 2 || !can('inventory.view')) {
      setProductHits([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      const tenantId = session?.tenantId || TENANT_ID
      const warehouseId = getActiveWarehouse()
      window.posApi?.products
        ?.list?.({ tenantId, q, warehouseId, limit: 5 })
        .then((rows: any[]) => {
          if (!cancelled && Array.isArray(rows)) {
            setProductHits(rows.slice(0, 5))
          }
        })
        .catch(() => {})
    }, 150)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query, session?.tenantId, can])

  const baseEntries = useMemo<CommandEntry[]>(() => {
    const entries: CommandEntry[] = [
      {
        id: 'nav:launcher',
        title: 'Consola Central (Launcher)',
        subtitle: 'Resumen de indicadores del día y todos los módulos',
        section: 'Navegación',
        icon: LayoutGrid,
        run: () => navigate('/')
      }
    ]

    for (const item of NAV_ITEMS) {
      const modId = item.to.replace(/^\//, '')
      if (!can(item.permission) || !hasModule(modId)) continue
      entries.push({
        id: `nav:${item.to}`,
        title: item.label,
        subtitle: `${item.group} · ${item.fullLabel}`,
        section: 'Navegación',
        shortcut: item.shortcut || undefined,
        icon: item.icon,
        run: () => navigate(item.to)
      })
    }

    if (isSuperAdmin && can('licenses.view') && !entries.some((e) => e.id === 'nav:/licenses')) {
      entries.push({
        id: 'nav:/licenses',
        title: 'Empresas y Licencias',
        subtitle: 'Administración global de licencias y razones sociales',
        section: 'Navegación',
        icon: LayoutGrid,
        run: () => navigate('/licenses')
      })
    }

    entries.push(
      {
        id: 'act:assistant',
        title: 'Abrir Asistente Operativo',
        subtitle: 'Consultar existencias, ventas o traspasos por texto o voz',
        section: 'Acciones Rápidas',
        shortcut: 'Ctrl+Esp',
        icon: Sparkles,
        run: () => window.dispatchEvent(new CustomEvent('omni-assistant:open'))
      },
      {
        id: 'act:excel',
        title: 'Abrir Visor de Hojas Excel',
        subtitle: 'Inspeccionar archivos .xlsx y .csv en ventana independiente',
        section: 'Acciones Rápidas',
        icon: Table2,
        run: () => {
          window.posApi?.system?.openExcelViewerWindow?.()
        }
      },
      {
        id: 'act:sync',
        title: 'Sincronizar Datos Ahora',
        subtitle: 'Enviar y recibir cambios pendientes con el servidor',
        section: 'Acciones Rápidas',
        icon: RefreshCw,
        run: () => {
          const tenantId = session?.tenantId || TENANT_ID
          toast.info('Sincronizando datos…', 'Verificando cambios con el servidor.')
          window.posApi?.sync
            ?.runNow?.({ tenantId } as any)
            .then((res: any) => {
              if (res?.ok) {
                toast.success('Sincronización completada', res.message || 'Datos al día.')
              } else {
                toast.warning('Modo local activo', res?.message || 'Cambios resguardados en este equipo.')
              }
            })
            .catch(() => {
              toast.warning('Sin conexión remota', 'Tus operaciones siguen respaldadas localmente.')
            })
        }
      },
      {
        id: 'act:theme',
        title: theme === 'dark' ? 'Cambiar a Tema Claro' : 'Cambiar a Tema Oscuro',
        subtitle: 'Alternar apariencia visual de la estación',
        section: 'Acciones Rápidas',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => toggleTheme()
      },
      {
        id: 'act:help',
        title: 'Abrir Manual Operativo',
        subtitle: 'Guías paso a paso y atajos de teclado',
        section: 'Acciones Rápidas',
        shortcut: 'F1',
        icon: BookOpen,
        run: () => navigate('/help')
      }
    )

    return entries
  }, [can, hasModule, isSuperAdmin, navigate, session?.tenantId, theme, toggleTheme])

  const filteredEntries = useMemo<CommandEntry[]>(() => {
    const q = query.toLowerCase().trim()
    const matchedBase = !q
      ? baseEntries
      : baseEntries.filter(
          (e) =>
            e.title.toLowerCase().includes(q) ||
            e.subtitle.toLowerCase().includes(q) ||
            (e.shortcut && e.shortcut.toLowerCase().includes(q))
        )

    const productEntries: CommandEntry[] = productHits.map((p) => ({
      id: `prod:${p.id}`,
      title: `${p.name} (${p.sku})`,
      subtitle: `Precio: ${money(p.salePrice)}${
        p.quantityAvailable != null ? ` · Disponible: ${p.quantityAvailable}` : ''
      } — Ir a Inventario`,
      section: 'Productos Encontrados',
      icon: Boxes,
      run: () => navigate('/inventory')
    }))

    return [...productEntries, ...matchedBase]
  }, [baseEntries, navigate, productHits, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, productHits.length])

  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((i) => (filteredEntries.length > 0 ? (i + 1) % filteredEntries.length : 0))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((i) =>
          filteredEntries.length > 0 ? (i - 1 + filteredEntries.length) % filteredEntries.length : 0
        )
        return
      }
      if (e.key === 'Enter' && filteredEntries[activeIndex]) {
        e.preventDefault()
        const target = filteredEntries[activeIndex]
        onClose()
        target.run()
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, activeIndex, filteredEntries, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center pt-[11vh] px-4">
      <div
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px] animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscador rápido y comandos del sistema"
        className="relative w-full max-w-xl bg-surface border border-line rounded-xl shadow-pop overflow-hidden animate-pop-in flex flex-col max-h-[72vh]"
      >
        {/* Barra de Búsqueda */}
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-line bg-surface">
          <Search size={16} className="text-brand-600 dark:text-brand-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir a módulo, buscar SKU/producto o ejecutar acción…"
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted outline-none border-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded text-ink-muted hover:text-ink cursor-pointer"
              aria-label="Limpiar"
            >
              <X size={14} />
            </button>
          ) : null}
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono text-ink-muted bg-surface-muted border border-line">
            Esc
          </kbd>
        </div>

        {/* Lista de Resultados */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              No se encontraron módulos ni productos para &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredEntries.map((entry, idx) => {
              const Icon = entry.icon
              const active = idx === activeIndex
              const prevSection = idx > 0 ? filteredEntries[idx - 1].section : null
              const showSectionHeader = entry.section !== prevSection

              return (
                <div key={entry.id}>
                  {showSectionHeader ? (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      {entry.section}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onClose()
                      entry.run()
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-brand-soft text-brand-800 dark:text-slate-100'
                        : 'text-ink hover:bg-surface-muted'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        size={16}
                        className={
                          active
                            ? 'text-brand-600 dark:text-brand-400 shrink-0'
                            : 'text-ink-muted shrink-0'
                        }
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{entry.title}</p>
                        <p className="text-[11px] text-ink-muted truncate">{entry.subtitle}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.shortcut ? (
                        <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono text-ink-muted bg-surface border border-line">
                          {entry.shortcut}
                        </kbd>
                      ) : null}
                      {active ? (
                        <ArrowRight size={13} className="text-brand-600 dark:text-brand-400" />
                      ) : null}
                    </div>
                  </button>
                </div>
              )
            })
          )}
        </div>

        {/* Pie de Ayuda de Teclado */}
        <div className="px-4 py-2 border-t border-line bg-surface-muted/80 flex items-center justify-between text-[11px] text-ink-muted">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft size={11} /> Ejecutar
            </span>
            <span>↑↓ Navegar</span>
          </div>
          <span className="font-mono text-[10px]">Ctrl+K en cualquier pantalla</span>
        </div>
      </div>
    </div>
  )
}
