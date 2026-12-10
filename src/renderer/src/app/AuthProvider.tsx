import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthSession } from '@shared/types/pos-api'
import { can as roleCan, type Permission } from '@shared/auth/permissions'
import { errMessage, setActiveTenant } from '../lib/helpers'

type AuthContextValue = {
  session: AuthSession | null
  loading: boolean
  error: string
  isSuperAdmin: boolean
  login: (username: string, password: string, tenantId?: string, licenseKey?: string) => Promise<AuthSession>
  logout: () => Promise<void>
  can: (permission: Permission) => boolean
  hasModule: (moduleId: string) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    window.posApi.auth
      .session()
      .then((s) => {
        if (alive) {
          if (s?.tenantId) setActiveTenant(s.tenantId)
          setSession(s)
        }
      })
      .catch((e) => {
        if (alive) setError(errMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const login = useCallback(
    async (username: string, password: string, tenantId?: string, licenseKey?: string) => {
      setError('')
      const s = await window.posApi.auth.login({ username, password, tenantId, licenseKey })
      setActiveTenant(s.tenantId)
      setSession(s)
      return s
    },
    []
  )

  const logout = useCallback(async () => {
    await window.posApi.auth.logout()
    setActiveTenant('eskinboots')
    setSession(null)
  }, [])

  const can = useCallback(
    (permission: Permission) => {
      if (session?.isSuperAdmin || session?.role === 'superadmin') return true
      if (session?.permissions?.includes(permission)) return true
      return roleCan(session?.role ?? null, permission)
    },
    [session?.isSuperAdmin, session?.role, session?.permissions]
  )

  const hasModule = useCallback(
    (moduleId: string) => {
      if (!session) return false
      if (session.role === 'superadmin') return true
      if (!session.allowedModules || session.allowedModules.length === 0) return true
      // Service Desk es un módulo global de soporte: siempre disponible
      if (moduleId === 'tickets') return true
      if (
        moduleId === 'technical-sheets' &&
        (session.allowedModules.includes('production') ||
          session.allowedModules.includes('technical-sheets') ||
          session.role === 'admin')
      ) {
        return true
      }
      if (
        (moduleId === 'hr' || moduleId === 'checador') &&
        (session.role === 'admin' || session.role === 'supervisor') &&
        (session.allowedModules.includes(moduleId) ||
          session.tenantAllowedModules?.includes(moduleId) ||
          session.permissions.includes('hr.view'))
      ) {
        return true
      }
      if (
        (moduleId === 'assistant' || moduleId === 'copilot') &&
        (session.allowedModules.includes('assistant') ||
          session.allowedModules.includes('copilot') ||
          session.role === 'admin')
      ) {
        return true
      }
      return session.allowedModules.includes(moduleId) || session.allowedModules.includes('*')
    },
    [session]
  )

  const isSuperAdmin = session?.role === 'superadmin'

  const value = useMemo(
    () => ({ session, loading, error, isSuperAdmin, login, logout, can, hasModule }),
    [session, loading, error, isSuperAdmin, login, logout, can, hasModule]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
