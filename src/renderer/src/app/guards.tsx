import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ROLES, type Permission } from '@shared/auth/permissions'
import { useAuth } from './AuthProvider'

function Splash({ label }: { label: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 text-sm text-gray-500">{label}</div>
  )
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Splash label="Cargando sesión…" />
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  return <>{children}</>
}

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can, hasModule, session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Splash label="Verificando permisos…" />
  if (!session) return <Navigate to="/login" replace />
  const modId = location.pathname.replace(/^\//, '').split('/')[0]
  if (!can(permission) || (modId && !hasModule(modId))) {
    return (
      <div className="p-6 max-w-2xl">
        <div className="border border-amber-200 bg-amber-50 rounded-md p-4">
          <h2 className="font-semibold text-amber-900">Acceso restringido</h2>
          <p className="text-sm text-amber-800 mt-1">
            Tu rol <strong>{ROLES[session.role].label}</strong> no tiene permisos habilitados para acceder a esta sección (
            <code className="font-mono">{permission}</code>).
          </p>
          <Link to="/" className="inline-block mt-3 text-sm font-medium text-amber-900 underline">
            Volver al inicio
          </Link>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
