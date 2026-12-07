import { useCallback, useEffect, useState } from 'react'
import { TENANT_ID, errMessage, getActiveWarehouse, setActiveWarehouse } from '../lib/helpers'

export type Warehouse = {
  id: string
  code: string
  name: string
  roleType: 'warehouse' | 'pos' | 'mixed'
  isDefault: number
  isActive: number
  skus?: number
  units?: number
}

export function useWarehouses() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const rows = ((await window.posApi.warehouses.list({ tenantId: TENANT_ID })) || []) as Warehouse[]
      setWarehouses(rows)
      if (rows.length > 0) {
        const currentWh = getActiveWarehouse()
        if (!rows.some((w) => w.id === currentWh)) {
          const def = rows.find((w) => w.isDefault === 1) || rows[0]
          setActiveWarehouse(def.id)
        }
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return { warehouses, loading, error, reload: load }
}
