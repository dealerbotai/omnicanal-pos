import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { NAV_ITEMS } from '../app/navigation'
import { WORKSPACES, type WorkspaceId } from '../app/workspaces'

const FUNCTION_KEYS = new Set(NAV_ITEMS.map((i) => i.shortcut).filter(Boolean))

const WORKSPACE_BY_KEY: Record<string, WorkspaceId> = {
  '1': 'pos',
  '2': 'inventory',
  '3': 'commercial',
  '4': 'logistics',
  '5': 'system',
  '6': 'production',
  '7': 'checador',
  '8': 'laundry'
}

type ShortcutHandlers = {
  can: (permission: (typeof NAV_ITEMS)[number]['permission']) => boolean
}

/**
 * Atajos globales:
 * - Ctrl+1: Punto de Venta y Cajas
 * - Ctrl+2: Inventarios y Calzado
 * - Ctrl+3: Comercial y Proveedores
 * - Ctrl+4: Multialmacén y Sucursales
 * - Ctrl+5: Configuración y Sistema
 * - F1–F12: Saltan al módulo específico activando automáticamente su área respectiva.
 */
export function useFunctionShortcuts({ can }: ShortcutHandlers) {
  const navigate = useNavigate()
  const canRef = useRef(can)
  const navigateRef = useRef(navigate)

  canRef.current = can
  navigateRef.current = navigate

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && WORKSPACE_BY_KEY[e.key]) {
        e.preventDefault()
        e.stopPropagation()
        navigateRef.current(WORKSPACES[WORKSPACE_BY_KEY[e.key]].landing)
        return
      }

      const key = e.key
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
      if (!FUNCTION_KEYS.has(key)) return

      const item = NAV_ITEMS.find((i) => i.shortcut === key)
      if (!item) return
      if (!canRef.current(item.permission)) return

      e.preventDefault()
      e.stopPropagation()
      navigateRef.current(item.to)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
