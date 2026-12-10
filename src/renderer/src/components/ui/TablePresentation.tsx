import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ClipboardList, Search } from 'lucide-react'
import { cn } from '../../lib/cn'

export type TableGroupOption<T> = {
  value: string
  label: string
  key: (row: T) => string
}

export type TableGroupedRow<T> =
  | { kind: 'row'; index: number; row: T }
  | {
      kind: 'group'
      key: string
      label: string
      count: number
      total: number
      hasTotal: boolean
      collapsed: boolean
    }

export type TableToolbarSearch = {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  width?: string
}

export type TableToolbarProps = {
  title: ReactNode
  count?: number
  countLabel?: string
  icon?: ReactNode
  primaryAction?: ReactNode
  search?: TableToolbarSearch
  filters?: ReactNode
  groupBy?: string
  onGroupByChange?: (value: string) => void
  groupOptions?: { value: string; label: string }[]
  groupLabel?: string
  gear?: ReactNode
}

export function useTableGrouping<T>(
  rows: T[],
  options: TableGroupOption<T>[],
  totalAccessor?: (row: T) => number
) {
  const [groupBy, setGroupBy] = useState('none')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const optionsRef = useRef(options)
  optionsRef.current = options
  const totalAccessorRef = useRef(totalAccessor)
  totalAccessorRef.current = totalAccessor

  const groupedRows = useMemo<TableGroupedRow<T>[]>(() => {
    if (groupBy === 'none') {
      return rows.map((row, index) => ({ kind: 'row', index, row }))
    }

    const option = optionsRef.current.find((item) => item.value === groupBy)
    if (!option) {
      return rows.map((row, index) => ({ kind: 'row', index, row }))
    }

    const buckets = new Map<string, T[]>()
    for (const row of rows) {
      const key = option.key(row) || 'Sin dato'
      const current = buckets.get(key) || []
      current.push(row)
      buckets.set(key, current)
    }

    const accessor = totalAccessorRef.current

    return Array.from(buckets.entries()).flatMap(([key, items]) => {
      const isCollapsed = Boolean(collapsed[key])
      return [
        {
          kind: 'group' as const,
          key,
          label: key,
          count: items.length,
          total: accessor
            ? items.reduce((sum, row) => sum + (accessor(row) || 0), 0)
            : 0,
          hasTotal: Boolean(accessor),
          collapsed: isCollapsed
        },
        ...(isCollapsed
          ? []
          : items.map((row, index) => ({ kind: 'row' as const, index, row })))
      ]
    })
  }, [rows, groupBy, collapsed])

  const changeGroupBy = (value: string) => {
    setGroupBy(value)
    setCollapsed({})
  }

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return { groupBy, changeGroupBy, groupedRows, toggleGroup }
}

export function TableGroupRow({
  group,
  colSpan,
  onToggle,
  sumLabel = 'Total'
}: {
  group: Extract<TableGroupedRow<unknown>, { kind: 'group' }>
  colSpan: number
  onToggle: () => void
  sumLabel?: string
}) {
  return (
    <tr className="!bg-[#F1F5F9] dark:!bg-slate-800/70 border-b border-slate-200/70 dark:border-slate-800">
      <td colSpan={Math.max(1, colSpan)} className="py-2 px-3.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex w-full cursor-pointer items-center gap-2 text-left text-[13px] font-semibold text-[#0F172A] dark:text-slate-100"
        >
          {group.collapsed ? (
            <ChevronRight size={14} className="shrink-0 text-slate-500" />
          ) : (
            <ChevronDown size={14} className="shrink-0 text-slate-500" />
          )}
          <span>{group.label}</span>
          <span className="data-status-pill data-status-pill--neutral text-[11px]">
            {group.count}
          </span>
          {group.hasTotal && (
            <span className="ml-auto flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {sumLabel}
              <span className="font-mono text-[13px] font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {group.total.toLocaleString()}
              </span>
            </span>
          )}
        </button>
      </td>
    </tr>
  )
}

export function TableToolbar({
  title,
  count,
  countLabel = 'registros',
  icon,
  primaryAction,
  search,
  filters,
  groupBy,
  onGroupByChange,
  groupOptions,
  groupLabel = 'Agrupar por:',
  gear
}: TableToolbarProps) {
  const groupSelectId = useId()
  const hasGrouping = Boolean(groupOptions && groupOptions.length && onGroupByChange)
  const hasTrailing = hasGrouping || Boolean(gear)

  return (
    <div className="apple-toolbar px-4 pt-3 pb-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
            {icon ?? <ClipboardList size={15} />}
          </div>
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">{title}</h3>
            {count !== undefined && (
              <span className="data-status-pill data-status-pill--neutral text-[11px]">
                {count} {countLabel}
              </span>
            )}
          </div>
        </div>
        {primaryAction}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {search && (
          <div className="relative">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder={search.placeholder}
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
              className={cn(
                'h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563EB]',
                search.width || 'w-[280px]'
              )}
            />
          </div>
        )}
        {filters}
        {hasTrailing && (
          <div className={cn('flex items-center gap-2', (search || filters) && 'ml-auto')}>
            {hasGrouping && (
              <>
                <label
                  htmlFor={groupSelectId}
                  className="whitespace-nowrap text-[12px] font-medium text-slate-500 dark:text-slate-400"
                >
                  {groupLabel}
                </label>
                <select
                  id={groupSelectId}
                  value={groupBy}
                  onChange={(event) => onGroupByChange?.(event.target.value)}
                  className="h-9 w-[170px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#2563EB] cursor-pointer"
                >
                  <option value="none">Sin agrupar</option>
                  {groupOptions?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </>
            )}
            {gear}
          </div>
        )}
      </div>
    </div>
  )
}
