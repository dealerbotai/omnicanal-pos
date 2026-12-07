import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Lock, User } from 'lucide-react'
import backgroundImage from '../../../../background.png'
import { useAuth } from '../app/AuthProvider'
import { defaultLanding } from '../app/workspaces'
import { errMessage } from '../lib/helpers'
import { Alert, Button } from '../components/ui'
import type { TenantLicenseInfo } from '@shared/types/pos-api'

export function LoginPage() {
  const { login, session, loading: loadingSession } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [selectedTenantId, setSelectedTenantId] = useState('')
  const [customLicenseKey, setCustomLicenseKey] = useState('')
  const [tenants, setTenants] = useState<TenantLicenseInfo[]>([])
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    window.posApi?.licenses
      ?.list?.()
      .then((rows) => {
        if (Array.isArray(rows)) {
          setTenants(rows.filter((t) => t.isActive))
        }
      })
      .catch(() => {})
  }, [])

  if (session) return <Navigate to={defaultLanding(session.role)} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      const isCloudLink = selectedTenantId === '__CLOUD_LICENSE__'
      const tenantParam = !isCloudLink && selectedTenantId ? selectedTenantId : undefined
      const licenseParam = isCloudLink && customLicenseKey.trim() ? customLicenseKey.trim() : undefined
      const next = await login(username, password, tenantParam, licenseParam)
      navigate(defaultLanding(next.role), { replace: true })
    } catch (err) {
      setError(errMessage(err))
      setPassword('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-macos relative min-h-screen flex flex-col justify-between overflow-hidden select-none">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-40 -top-48 h-[30rem] w-[30rem] rounded-full bg-blue-600/30 blur-3xl" />
        <div className="absolute -right-48 top-1/4 h-[34rem] w-[34rem] rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="absolute -bottom-52 right-0 h-[32rem] w-[32rem] rounded-full bg-fuchsia-500/20 blur-3xl" />
        <div className="absolute bottom-0 right-1/3 h-72 w-72 rounded-full bg-orange-400/15 blur-3xl" />
      </div>

      <div className="fixed left-4 top-4 z-20 flex items-center gap-2" aria-hidden="true">
        <span className="h-3 w-3 rounded-full bg-[#FF5F56] shadow-[inset_0_1px_1px_rgba(255,255,255,0.35)]" />
        <span className="h-3 w-3 rounded-full bg-[#FFBD2E] shadow-[inset_0_1px_1px_rgba(255,255,255,0.35)]" />
        <span className="h-3 w-3 rounded-full bg-[#27C93F] shadow-[inset_0_1px_1px_rgba(255,255,255,0.35)]" />
      </div>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-16">
        <div className="mx-auto my-auto w-full max-w-[420px] rounded-[28px] border border-white/20 bg-gradient-to-b from-white/15 to-white/5 p-8 shadow-[0_24px_60px_rgba(0,0,0,0.45)] backdrop-blur-2xl backdrop-saturate-150 sm:p-10">
          <img
            src={backgroundImage}
            alt="Omnicanal POS — Operado por BARRANCA BOOTS"
            className="mx-auto block h-auto w-full max-w-[340px] object-contain drop-shadow-[0_12px_28px_rgba(0,0,0,0.28)]"
          />

          <div className="mt-7 text-center">
            <h1 className="text-lg font-semibold text-white">Consola Central de Operaciones</h1>
            <p className="mt-1 text-xs text-slate-300">Inicia sesión para acceder al sistema</p>
          </div>

          <form onSubmit={onSubmit} className="mt-6">
            {error ? (
              <Alert variant="error" className="mb-4 border-red-400/20 bg-red-500/10 text-red-200">
                {error}
              </Alert>
            ) : null}

            <div className="relative">
              <User
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                name="username"
                autoComplete="username"
                autoFocus
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-11 w-full rounded-xl border border-white/10 bg-black/25 pl-10 pr-4 text-sm text-white placeholder-slate-400 transition-colors hover:border-white/20 focus:border-blue-400/60 focus:outline-none"
                placeholder="Usuario"
              />
            </div>

            <div className="relative mt-3">
              <Lock
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-xl border border-white/10 bg-black/25 pl-10 pr-11 text-sm text-white placeholder-slate-400 transition-colors hover:border-white/20 focus:border-blue-400/60 focus:outline-none"
                placeholder="Contraseña"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={showPassword}
                title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                {showPassword ? (
                  <EyeOff size={17} aria-hidden="true" />
                ) : (
                  <Eye size={17} aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-white/20 bg-white/10 accent-blue-500"
                />
                <span>Recordar usuario</span>
              </label>
              <button type="button" className="text-slate-300 transition hover:text-white">
                Olvidé mi contraseña
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={submitting}
              disabled={loadingSession}
              className="mt-6 h-11 w-full rounded-full border-0 bg-gradient-to-b from-[#2B8CFF] to-[#0A66E6] text-sm font-semibold text-white shadow-lg shadow-blue-600/30 transition hover:brightness-110"
            >
              {submitting ? 'Verificando y sincronizando.' : 'Acceder al Sistema'}
            </Button>

            <div className="hidden" aria-hidden="true">
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
              >
                <option value="">Automático (según usuario)</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.slug})
                  </option>
                ))}
                <option value="__CLOUD_LICENSE__">Usar licencia compartida</option>
              </select>

              {selectedTenantId === '__CLOUD_LICENSE__' ? (
                <input
                  name="licenseKey"
                  required
                  value={customLicenseKey}
                  onChange={(e) => setCustomLicenseKey(e.target.value)}
                  placeholder="OMNI-XXXX-2026-XXXX"
                />
              ) : null}
            </div>
          </form>
        </div>
      </main>

      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <p className="text-[11px] text-slate-400">
          Omnicanal POS • Versión 2.4.0 • © 2026 Todos los derechos reservados
        </p>
        <div className="flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/10 px-3 py-1 backdrop-blur-md">
          <span
            className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
            aria-hidden="true"
          />
          <span className="text-[11px] text-slate-200">Conexión segura</span>
        </div>
      </footer>
    </div>
  )
}
