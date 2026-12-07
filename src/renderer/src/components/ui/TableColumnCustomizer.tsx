import { useState, useEffect, useMemo, ReactNode } from 'react'
import {
  Settings,
  Check,
  RotateCcw,
  Search,
  X,
  Layers,
  Link2,
  CheckSquare,
  Square
} from 'lucide-react'

export interface ColumnDef {
  id: string
  label: string
  /** 'base' para campos directos de la entidad, 'relation' para campos que vinculan otras tablas (+) */
  category?: 'base' | 'relation'
  /** Nombre de la tabla foránea/relacionada (ej. "Clientes", "Semana OP", "Proveedores", "Fichas Técnicas") */
  relationTable?: string
  /** Descripción o detalle del campo */
  description?: string
  /** Visible por defecto */
  defaultVisible?: boolean
  /** Bloqueado (no se puede desmarcar, ej: # o Checkbox de selección) */
  locked?: boolean
}

interface TableColumnManagerOptions {
  tableId: string
  tableName: string
  columns: ColumnDef[]
}

export function useTableColumnManager({
  tableId,
  tableName,
  columns
}: TableColumnManagerOptions) {
  const storageKey = `omni_tbl_cols_v1_${tableId}`

  // Cargar columnas guardadas en localStorage o usar defaults
  const [visibleColIds, setVisibleColIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Asegurarse de que las columnas locked siempre estén
          const lockedIds = columns.filter((c) => c.locked).map((c) => c.id)
          return Array.from(new Set([...lockedIds, ...parsed]))
        }
      }
    } catch {
      // Ignorar error de parsing
    }
    return columns.filter((c) => c.defaultVisible !== false).map((c) => c.id)
  })

  const [modalOpen, setModalOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Sincronizar en localStorage cuando cambie
  const saveColumns = (newIds: string[]) => {
    setVisibleColIds(newIds)
    try {
      localStorage.setItem(storageKey, JSON.stringify(newIds))
    } catch {
      // localStorage no disponible
    }
  }

  const isColVisible = (colId: string): boolean => {
    return visibleColIds.includes(colId)
  }

  const toggleColumn = (colId: string) => {
    const col = columns.find((c) => c.id === colId)
    if (col?.locked) return
    if (visibleColIds.includes(colId)) {
      saveColumns(visibleColIds.filter((id) => id !== colId))
    } else {
      saveColumns([...visibleColIds, colId])
    }
  }

  const selectAll = () => {
    saveColumns(columns.map((c) => c.id))
  }

  const selectOnlyBase = () => {
    const lockedIds = columns.filter((c) => c.locked).map((c) => c.id)
    const baseIds = columns.filter((c) => c.category !== 'relation').map((c) => c.id)
    saveColumns(Array.from(new Set([...lockedIds, ...baseIds])))
  }

  const resetToDefault = () => {
    const defaultIds = columns.filter((c) => c.defaultVisible !== false).map((c) => c.id)
    saveColumns(defaultIds)
  }

  const filteredColumns = useMemo(() => {
    if (!searchQuery.trim()) return columns
    const q = searchQuery.toLowerCase()
    return columns.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        (c.relationTable && c.relationTable.toLowerCase().includes(q)) ||
        (c.description && c.description.toLowerCase().includes(q))
    )
  }, [columns, searchQuery])

  const baseColumns = useMemo(
    () => filteredColumns.filter((c) => c.category !== 'relation'),
    [filteredColumns]
  )

  const relationColumns = useMemo(
    () => filteredColumns.filter((c) => c.category === 'relation'),
    [filteredColumns]
  )

  const renderGearButton = (className?: string) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setModalOpen(true)
      }}
      className={`inline-flex items-center justify-center p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer select-none group ${
        className || ''
      }`}
      title="Personalizar campos y columnas relacionadas (+)"
      aria-label={`Personalizar columnas de ${tableName}`}
    >
      <Settings
        size={13}
        className="text-slate-500 dark:text-slate-400 group-hover:rotate-45 transition-transform"
      />
    </button>
  )

  const renderModal = () => {
    if (!modalOpen) return null

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs select-none animate-in fade-in duration-150">
        <div
          className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-950/80 dark:text-brand-300">
                <Settings size={18} />
              </div>
              <div>
                <h3 className="text-xs font-black tracking-tight text-slate-800 dark:text-slate-100 uppercase">
                  Personalizar Columnas: {tableName}
                </h3>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Selecciona qué campos visualizar o agrega columnas complejas relacionadas (+)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Search bar & quick toggles */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar campos o tablas relacionadas..."
                className="w-full pl-8 pr-3 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={selectAll}
                className="erp-btn !py-0.5 !px-2 font-semibold"
                title="Mostrar todas las columnas"
              >
                Todas
              </button>
              <button
                type="button"
                onClick={selectOnlyBase}
                className="erp-btn !py-0.5 !px-2 font-semibold"
                title="Mostrar solo columnas base"
              >
                Solo Base
              </button>
              <button
                type="button"
                onClick={resetToDefault}
                className="erp-btn !py-0.5 !px-2 text-slate-600 dark:text-slate-300"
                title="Restablecer vista por defecto"
              >
                <RotateCcw size={11} />
                <span>Por Defecto</span>
              </button>
            </div>
          </div>

          {/* Body with columns lists */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* Categoría: Campos Principales de la Tabla */}
            {baseColumns.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300 text-[11px] uppercase tracking-wider">
                    <Layers size={13} className="text-slate-500" />
                    <span>Campos Base de la Tabla</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">
                    {baseColumns.filter((c) => visibleColIds.includes(c.id)).length} de{' '}
                    {baseColumns.length} visibles
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {baseColumns.map((col) => {
                    const isChecked = visibleColIds.includes(col.id)
                    return (
                      <label
                        key={col.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border transition-all cursor-pointer select-none ${
                          isChecked
                            ? 'bg-slate-50 dark:bg-slate-800/70 border-brand-300 dark:border-brand-700 text-slate-900 dark:text-slate-100'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={col.locked}
                          onChange={() => toggleColumn(col.id)}
                          className="mt-0.5 text-brand-600 rounded focus:ring-brand-500"
                        />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="font-semibold text-xs flex items-center gap-1">
                            <span>{col.label}</span>
                            {col.locked && (
                              <span className="text-[9px] font-mono font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/50 px-1 rounded">
                                Fijo
                              </span>
                            )}
                          </div>
                          {col.description && (
                            <p className="text-[10px] text-slate-400 truncate mt-0.5">
                              {col.description}
                            </p>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Categoría: Columnas Complejas Relacionadas (+) */}
            {relationColumns.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between pb-1 border-b border-indigo-200 dark:border-indigo-800/80">
                  <div className="flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-400 text-[11px] uppercase tracking-wider">
                    <Link2 size={13} className="text-indigo-600" />
                    <span>Columnas Complejas Relacionadas con otras Tablas (+)</span>
                  </div>
                  <span className="text-[10px] font-mono text-indigo-500 font-bold">
                    {relationColumns.filter((c) => visibleColIds.includes(c.id)).length} de{' '}
                    {relationColumns.length} activas
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {relationColumns.map((col) => {
                    const isChecked = visibleColIds.includes(col.id)
                    return (
                      <label
                        key={col.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border transition-all cursor-pointer select-none ${
                          isChecked
                            ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-950 dark:text-indigo-100 shadow-xs'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleColumn(col.id)}
                          className="mt-0.5 text-indigo-600 rounded focus:ring-indigo-500"
                        />
                        <div className="min-w-0 flex-1 leading-tight">
                          <div className="font-bold text-xs flex items-center justify-between gap-1">
                            <span>{col.label}</span>
                            {col.relationTable && (
                              <span className="text-[9px] font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-900/80 px-1.5 py-0.2 rounded border border-indigo-300 dark:border-indigo-700 shrink-0">
                                + {col.relationTable}
                              </span>
                            )}
                          </div>
                          {col.description && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {col.description}
                            </p>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {filteredColumns.length === 0 && (
              <div className="py-8 text-center text-slate-400">
                No se encontraron campos que coincidan con &quot;{searchQuery}&quot;.
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 shrink-0">
            <span className="text-[11px] font-semibold text-slate-500">
              {visibleColIds.length} columnas visibles en tabla
            </span>

            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="erp-btn erp-btn-primary font-bold px-4"
            >
              <Check size={13} />
              <span>Guardar y Aplicar</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return {
    visibleColIds,
    visibleColumns: visibleColIds,
    isColVisible,
    openModal: () => setModalOpen(true),
    renderGearButton,
    renderModal
  }
}
