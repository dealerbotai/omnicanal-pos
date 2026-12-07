import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import {
  SYSTEM_MODULES,
  ALL_MODULE_IDS,
  MODULE_PERMISSIONS_DETAIL,
  ROLES,
  type Permission
} from '@shared/auth/permissions'
import type { TenantLicenseInfo, SaveTenantLicenseInput } from '@shared/types/pos-api'
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  Spinner
} from '../components/ui'
import {
  Building2,
  Cloud,
  CloudOff,
  KeyRound,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  Wifi
} from 'lucide-react'

export function LicenseManagerPage() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  const [tenants, setTenants] = useState<TenantLicenseInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [search, setSearch] = useState('')

  // Estado de Supabase
  const [supabaseLoading, setSupabaseLoading] = useState(false)
  const [supabaseStatus, setSupabaseStatus] = useState<{
    tested: boolean
    ok: boolean
    message: string
    latencyMs?: number
  }>({ tested: false, ok: false, message: '' })

  // Modal de Empresa / Licencia
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalTab, setModalTab] = useState<'general' | 'admin' | 'modules'>('general')
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState('')

  // Form State
  const [formTenantId, setFormTenantId] = useState<string | undefined>(undefined)
  const [formSlug, setFormSlug] = useState('')
  const [formName, setFormName] = useState('')
  const [formIsActive, setFormIsActive] = useState(true)
  const [formPlan, setFormPlan] = useState<'trial' | 'starter' | 'business' | 'enterprise'>('business')
  const [formLicenseKey, setFormLicenseKey] = useState('')
  const [formLicenseStatus, setFormLicenseStatus] = useState<'active' | 'trial' | 'expired' | 'suspended'>('active')
  const [formExpiresAt, setFormExpiresAt] = useState('')
  const [formMaxUsers, setFormMaxUsers] = useState(5)
  const [formMaxWarehouses, setFormMaxWarehouses] = useState(3)
  const [formAllowedModules, setFormAllowedModules] = useState<string[]>([...ALL_MODULE_IDS])
  const [formAdminUsername, setFormAdminUsername] = useState('admin')
  const [formAdminDisplayName, setFormAdminDisplayName] = useState('')
  const [formAdminPassword, setFormAdminPassword] = useState('')
  const [formAdminPermissions, setFormAdminPermissions] = useState<Permission[]>([...ROLES.admin.permissions])

  useEffect(() => {
    loadTenants()
    testSupabase()
  }, [])

  async function loadTenants() {
    setLoading(true)
    setError('')
    try {
      const data = await window.posApi.licenses.list()
      setTenants(data)
    } catch (err: any) {
      setError(err?.message || 'Error al cargar empresas y licencias')
    } finally {
      setLoading(false)
    }
  }

  async function testSupabase() {
    setSupabaseLoading(true)
    try {
      const res = await window.posApi.licenses.testSupabase()
      setSupabaseStatus({
        tested: true,
        ok: res.ok,
        message: res.message,
        latencyMs: res.latencyMs
      })
    } catch (err: any) {
      setSupabaseStatus({
        tested: true,
        ok: false,
        message: err?.message || 'No se pudo contactar a PocketBase (Tailscale)'
      })
    } finally {
      setSupabaseLoading(false)
    }
  }

  async function handleSyncSupabase() {
    setSupabaseLoading(true)
    setError('')
    try {
      const res = await window.posApi.licenses.syncSupabase()
      if (res.ok) {
        setSuccessMsg(res.message)
        setTimeout(() => setSuccessMsg(''), 6000)
        loadTenants()
      } else {
        setError(res.message)
      }
    } catch (err: any) {
      setError(err?.message || 'Error en sincronización con PocketBase (Tailscale)')
    } finally {
      setSupabaseLoading(false)
    }
  }

  function handleOpenCreate() {
    setFormTenantId(undefined)
    setFormSlug('')
    setFormName('')
    setFormIsActive(true)
    setFormPlan('business')
    setFormLicenseKey(generateLocalKey('NUEVA'))
    setFormLicenseStatus('active')
    const nextYear = new Date()
    nextYear.setFullYear(nextYear.getFullYear() + 1)
    setFormExpiresAt(nextYear.toISOString().split('T')[0])
    setFormMaxUsers(5)
    setFormMaxWarehouses(3)
    setFormAllowedModules([...ALL_MODULE_IDS])
    setFormAdminUsername('admin')
    setFormAdminDisplayName('')
    setFormAdminPassword('admin123')
    setFormAdminPermissions([...ROLES.admin.permissions])
    setModalTab('general')
    setModalError('')
    setIsModalOpen(true)
  }

  function handleOpenEdit(t: TenantLicenseInfo) {
    setFormTenantId(t.id)
    setFormSlug(t.slug)
    setFormName(t.name)
    setFormIsActive(t.isActive)
    setFormPlan(t.plan)
    setFormLicenseKey(t.licenseKey || generateLocalKey(t.slug))
    setFormLicenseStatus(t.licenseStatus)
    setFormExpiresAt(t.licenseExpiresAt ? t.licenseExpiresAt.split('T')[0] : '')
    setFormMaxUsers(t.maxUsers)
    setFormMaxWarehouses(t.maxWarehouses)
    setFormAllowedModules(t.allowedModules && t.allowedModules.length > 0 ? t.allowedModules : [...ALL_MODULE_IDS])
    setFormAdminUsername(t.adminUser?.username || 'admin')
    setFormAdminDisplayName(t.adminUser?.displayName || '')
    setFormAdminPassword('') // Vacío para no sobreescribir salvo que escriba uno nuevo
    setFormAdminPermissions(
      t.adminUser?.customPermissions && t.adminUser.customPermissions.length > 0
        ? t.adminUser.customPermissions
        : [...ROLES.admin.permissions]
    )
    setModalTab('general')
    setModalError('')
    setIsModalOpen(true)
  }

  function generateLocalKey(slug: string) {
    const s = slug.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'OMNI'
    const p1 = Math.random().toString(36).substring(2, 6).toUpperCase()
    const p2 = Math.random().toString(36).substring(2, 6).toUpperCase()
    return `OMNI-${s}-${new Date().getFullYear()}-${p1}-${p2}`
  }

  function toggleModule(modId: string) {
    setFormAllowedModules((prev) => {
      const exists = prev.includes(modId)
      const next = exists ? prev.filter((id) => id !== modId) : [...prev, modId]
      // Sincronizar permisos granulares del módulo seleccionado con el Admin de la empresa
      const modPerms = (MODULE_PERMISSIONS_DETAIL[modId]?.permissions || []).map((p) => p.id)
      if (!exists && modPerms.length > 0) {
        setFormAdminPermissions((curr) => Array.from(new Set([...curr, ...modPerms])))
      } else if (exists && modPerms.length > 0) {
        setFormAdminPermissions((curr) => curr.filter((p) => !modPerms.includes(p)))
      }
      return next
    })
  }

  function toggleAdminPerm(permKey: Permission) {
    setFormAdminPermissions((prev) =>
      prev.includes(permKey) ? prev.filter((k) => k !== permKey) : [...prev, permKey]
    )
  }

  function selectPresetModules(type: 'all' | 'pos' | 'footwear' | 'factory_hr' | 'none') {
    if (type === 'all') {
      setFormAllowedModules([...ALL_MODULE_IDS])
      setFormAdminPermissions([...ROLES.admin.permissions])
    } else if (type === 'none') {
      setFormAllowedModules([])
    } else if (type === 'pos') {
      setFormAllowedModules(['pos', 'sales', 'cash', 'reports', 'inventory', 'customers', 'help'])
    } else if (type === 'footwear') {
      setFormAllowedModules([
        'pos',
        'sales',
        'cash',
        'reports',
        'inventory',
        'import',
        'label-designer',
        'purchases',
        'suppliers',
        'customers',
        'warehouses',
        'transfers',
        'assistant',
        'help'
      ])
    } else if (type === 'factory_hr') {
      setFormAllowedModules([
        'pos',
        'sales',
        'inventory',
        'label-designer',
        'production',
        'purchases',
        'suppliers',
        'customers',
        'warehouses',
        'checador',
        'hr',
        'users',
        'config',
        'help'
      ])
    }
  }

  async function handleSaveTenant(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setModalError('')
    try {
      const payload: SaveTenantLicenseInput = {
        tenantId: formTenantId,
        slug: formSlug,
        name: formName,
        isActive: formIsActive,
        plan: formPlan,
        licenseKey: formLicenseKey,
        licenseStatus: formLicenseStatus,
        licenseExpiresAt: formExpiresAt ? new Date(formExpiresAt).toISOString() : null,
        allowedModules: formAllowedModules,
        maxUsers: Number(formMaxUsers),
        maxWarehouses: Number(formMaxWarehouses),
        adminUsername: formAdminUsername,
        adminDisplayName: formAdminDisplayName,
        adminPassword: formAdminPassword || undefined,
        adminAllowedModules: formAllowedModules,
        adminCustomPermissions: formAdminPermissions
      }

      await window.posApi.licenses.save(payload)
      setIsModalOpen(false)
      setSuccessMsg(`Empresa y licencia guardadas correctamente.`)
      setTimeout(() => setSuccessMsg(''), 5000)
      loadTenants()
    } catch (err: any) {
      setModalError(err?.message || 'Error al guardar la empresa')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteTenant(tenantId: string, name: string) {
    if (!confirm(`¿Estás seguro de eliminar la empresa "${name}"? Esta acción no se puede deshacer.`)) {
      return
    }
    try {
      await window.posApi.licenses.delete({ tenantId })
      setSuccessMsg(`Empresa eliminada.`)
      setTimeout(() => setSuccessMsg(''), 4000)
      loadTenants()
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar la empresa')
    }
  }

  async function onLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  const filteredTenants = tenants.filter(
    (t) =>
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.slug.toLowerCase().includes(search.toLowerCase()) ||
      (t.licenseKey && t.licenseKey.toLowerCase().includes(search.toLowerCase()))
  )

  const activeCount = tenants.filter((t) => t.licenseStatus === 'active' && t.isActive).length
  const trialCount = tenants.filter((t) => t.licenseStatus === 'trial').length
  const expiredCount = tenants.filter((t) => t.licenseStatus === 'expired' || t.licenseStatus === 'suspended').length

  return (
    <div className="min-h-screen bg-surface-sunken flex flex-col select-none text-ink">
      {/* HEADER SUPERADMIN */}
      <header className="bg-slate-950 text-slate-100 border-b border-slate-800 px-6 py-3.5 shrink-0 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-indigo-500 to-brand-600 flex items-center justify-center text-white shadow-inner font-bold">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white">
                Administrador Maestro de Licencias & Empresas
              </h1>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold">
                Superadmin
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Control multitenant global · Enlazado con PocketBase en Tailscale
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Badge Conexión PocketBase */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-mono nums ${
              supabaseStatus.ok
                ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
                : 'bg-amber-950/60 border-amber-800 text-amber-300'
            }`}
            title={supabaseStatus.message}
          >
            {supabaseLoading ? (
              <RefreshCw size={14} className="animate-spin text-slate-400" />
            ) : supabaseStatus.ok ? (
              <Cloud size={14} className="text-emerald-400" />
            ) : (
              <CloudOff size={14} className="text-amber-400" />
            )}
            <span className="font-semibold">PocketBase:</span>
            <span>{supabaseStatus.ok ? 'Enlazado (Tailscale)' : 'Modo local'}</span>
            {supabaseStatus.latencyMs ? (
              <span className="text-[10px] text-slate-400">({supabaseStatus.latencyMs}ms)</span>
            ) : null}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={testSupabase}
            disabled={supabaseLoading}
            title="Probar conexión en tiempo real con PocketBase en Tailscale"
          >
            <Wifi size={14} />
            Ping
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleSyncSupabase}
            disabled={supabaseLoading}
            title="Sincronizar licencias y estados con PocketBase en Tailscale"
          >
            <RefreshCw size={14} className={supabaseLoading ? 'animate-spin' : ''} />
            Sincronizar Servidor
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenCreate}
            className="bg-brand-600 hover:bg-brand-500 text-white"
          >
            <Plus size={15} />
            Nueva Empresa
          </Button>

          <div className="h-5 w-px bg-slate-800" />

          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-xs font-semibold text-slate-300 hover:text-white px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            Ir al Launcher
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Cerrar sesión de Super Administrador"
            aria-label="Cerrar sesión de Super Administrador"
            className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* CONTENIDO PRINCIPAL */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">
        {error ? (
          <Alert variant="error" className="shadow-sm">
            {error}
          </Alert>
        ) : null}

        {successMsg ? (
          <Alert variant="success" className="shadow-sm">
            {successMsg}
          </Alert>
        ) : null}

        {/* TARJETAS DE RESUMEN */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 nums">
          <Card className="p-4 border-line bg-surface">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-ink-muted">Empresas Registradas</p>
                <p className="text-2xl font-bold text-ink mt-0.5">{tenants.length}</p>
              </div>
              <div className="h-10 w-10 rounded-lg bg-brand-soft text-brand-600 dark:text-brand-400 flex items-center justify-center">
                <Building2 size={20} aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card className="p-4 border-line bg-surface">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-ink-muted">Licencias Activas</p>
                <p className="text-2xl font-bold text-success-ink mt-0.5">{activeCount}</p>
              </div>
              <div className="h-10 w-10 rounded-lg bg-success-soft text-success-ink flex items-center justify-center">
                <ShieldCheck size={20} aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card className="p-4 border-line bg-surface">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-ink-muted">Periodo de Prueba</p>
                <p className="text-2xl font-bold text-warning-ink mt-0.5">{trialCount}</p>
              </div>
              <div className="h-10 w-10 rounded-lg bg-warning-soft text-warning-ink flex items-center justify-center">
                <KeyRound size={20} aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card className="p-4 border-line bg-surface">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-ink-muted">Inactivas / Vencidas</p>
                <p className="text-2xl font-bold text-danger-ink mt-0.5">{expiredCount}</p>
              </div>
              <div className="h-10 w-10 rounded-lg bg-danger-soft text-danger-ink flex items-center justify-center">
                <ShieldAlert size={20} aria-hidden="true" />
              </div>
            </div>
          </Card>
        </div>

        {/* BARRA DE BÚSQUEDA Y LISTADO */}
        <div className="bg-surface border border-line rounded-lg shadow-subtle overflow-hidden">
          <div className="p-4 border-b border-line flex items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <Input
                placeholder="Buscar por nombre, slug o clave de licencia…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
            <div className="text-xs text-ink-muted">
              Mostrando <span className="font-semibold text-ink">{filteredTenants.length}</span> de {tenants.length} empresas
            </div>
          </div>

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2">
              <Spinner label="Cargando empresas..." className="h-6 w-6" />
              <p className="text-xs text-ink-muted">Cargando empresas y licencias…</p>
            </div>
          ) : filteredTenants.length === 0 ? (
            <div className="py-16 text-center text-ink-muted text-xs">
              No se encontraron empresas con los criterios seleccionados.
            </div>
          ) : (
            <div className="divide-y divide-line overflow-x-auto">
              {filteredTenants.map((t) => {
                const modulesCount = t.allowedModules?.length || 0
                return (
                  <div
                    key={t.id}
                    className="p-4 sm:p-5 hover:bg-surface-sunken/60 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    {/* INFO EMPRESA */}
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-bold text-sm text-ink">{t.name}</span>
                        <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-sunken text-ink-muted border border-line">
                          slug: {t.slug}
                        </span>
                        <Badge
                          tone={
                            t.licenseStatus === 'active'
                              ? 'success'
                              : t.licenseStatus === 'trial'
                              ? 'warning'
                              : 'danger'
                          }
                          className="capitalize text-[10px]"
                        >
                          Licencia {t.licenseStatus}
                        </Badge>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-brand-50 text-brand-700 border border-brand-200">
                          Plan {t.plan}
                        </span>
                        {!t.isActive ? (
                          <Badge tone="danger" className="text-[10px]">
                            Desactivada
                          </Badge>
                        ) : null}
                      </div>

                      {/* CLAVE Y VIGENCIA */}
                      <div className="flex items-center gap-4 text-xs text-ink-muted flex-wrap">
                        <span className="font-mono bg-surface-sunken px-2 py-0.5 rounded border border-line select-all text-ink">
                          {t.licenseKey || 'Sin clave asignada'}
                        </span>
                        <span>
                          Vigencia:{' '}
                          <strong className="text-ink">
                            {t.licenseExpiresAt
                              ? new Date(t.licenseExpiresAt).toLocaleDateString('es-MX')
                              : 'Permanente'}
                          </strong>
                        </span>
                        <span>
                          Límites: <strong className="text-ink">{t.maxUsers} usuarios</strong> ·{' '}
                          <strong className="text-ink">{t.maxWarehouses} almacenes</strong>
                        </span>
                      </div>

                      {/* USUARIO ADMIN Y MÓDULOS */}
                      <div className="flex items-center gap-4 text-xs text-ink-muted pt-1 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded text-[11px] font-medium">
                          <User size={12} />
                          Admin: {t.adminUser ? `${t.adminUser.username} (${t.adminUser.displayName})` : 'Sin asignar'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[11px]">
                          <Layers size={12} />
                          Módulos autorizados: <strong>{modulesCount} de {SYSTEM_MODULES.length}</strong>
                        </span>
                      </div>
                    </div>

                    {/* ACCIONES */}
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenEdit(t)}
                        className="text-xs"
                      >
                        Gestionar Licencia & Módulos
                      </Button>
                      {t.slug !== 'eskinboots' && t.slug !== 'system' ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteTenant(t.id, t.name)}
                          title="Eliminar empresa"
                          className="p-1.5 rounded text-ink-muted hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 size={16} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </main>

      {/* MODAL CONFIGURACIÓN EMPRESA, LICENCIA Y MÓDULOS */}
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={formTenantId ? `Editar Empresa: ${formName}` : 'Crear Nueva Empresa & Asignar Licencia'}
        size="lg"
      >
        <form onSubmit={handleSaveTenant} className="space-y-4">
          {modalError ? (
            <Alert variant="error" className="text-xs">
              {modalError}
            </Alert>
          ) : null}

          {/* SELECTOR DE PESTAÑAS */}
          <div className="flex border-b border-line gap-2 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setModalTab('general')}
              className={`pb-2 px-3 border-b-2 transition-colors cursor-pointer ${
                modalTab === 'general'
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              1. Datos de Empresa & Licencia
            </button>
            <button
              type="button"
              onClick={() => setModalTab('admin')}
              className={`pb-2 px-3 border-b-2 transition-colors cursor-pointer ${
                modalTab === 'admin'
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              2. Usuario Administrador
            </button>
            <button
              type="button"
              onClick={() => setModalTab('modules')}
              className={`pb-2 px-3 border-b-2 transition-colors cursor-pointer ${
                modalTab === 'modules'
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              3. Módulos Autorizados ({formAllowedModules.length}/{SYSTEM_MODULES.length})
            </button>
          </div>

          {/* TAB 1: EMPRESA Y LICENCIA */}
          {modalTab === 'general' && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Razón Social / Nombre Comercial" required>
                  <Input
                    required
                    value={formName}
                    onChange={(e) => {
                      setFormName(e.target.value)
                      if (!formTenantId && !formSlug) {
                        setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '-'))
                      }
                    }}
                    placeholder="Ej. Zapatería El Triunfo"
                  />
                </Field>

                <Field label="Identificador Único (slug)" required hint="Sin espacios, en minúsculas">
                  <Input
                    required
                    disabled={!!formTenantId}
                    value={formSlug}
                    onChange={(e) => setFormSlug(e.target.value)}
                    placeholder="ej. zapateria-triunfo"
                    className="font-mono text-xs"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Plan Comercial" required>
                  <Select
                    value={formPlan}
                    onChange={(e) => setFormPlan(e.target.value as any)}
                  >
                    <option value="trial">Prueba Gratuita (Trial)</option>
                    <option value="starter">Plan Básico (Starter)</option>
                    <option value="business">Plan Negocio (Business)</option>
                    <option value="enterprise">Plan Corporativo (Enterprise)</option>
                  </Select>
                </Field>

                <Field label="Estado de Licencia" required>
                  <Select
                    value={formLicenseStatus}
                    onChange={(e) => setFormLicenseStatus(e.target.value as any)}
                  >
                    <option value="active">Activa</option>
                    <option value="trial">En Prueba</option>
                    <option value="expired">Vencida</option>
                    <option value="suspended">Suspendida</option>
                  </Select>
                </Field>

                <Field label="Fecha de Vencimiento">
                  <Input
                    type="date"
                    value={formExpiresAt}
                    onChange={(e) => setFormExpiresAt(e.target.value)}
                  />
                </Field>
              </div>

              <Field label="Clave de Licencia (License Key)" required>
                <div className="flex items-center gap-2">
                  <Input
                    required
                    value={formLicenseKey}
                    onChange={(e) => setFormLicenseKey(e.target.value)}
                    className="font-mono text-xs font-semibold"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setFormLicenseKey(generateLocalKey(formSlug || 'OMNI'))}
                  >
                    Regenerar
                  </Button>
                </div>
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Límite Máximo de Usuarios">
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={formMaxUsers}
                    onChange={(e) => setFormMaxUsers(Number(e.target.value))}
                  />
                </Field>

                <Field label="Límite Máximo de Almacenes / Nodos">
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={formMaxWarehouses}
                    onChange={(e) => setFormMaxWarehouses(Number(e.target.value))}
                  />
                </Field>
              </div>

              <div className="pt-2">
                <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="rounded text-brand-600 focus:ring-brand-500 h-4 w-4"
                  />
                  <span>Empresa Habilitada para Iniciar Sesión</span>
                </label>
              </div>
            </div>
          )}

          {/* TAB 2: USUARIO ADMINISTRADOR */}
          {modalTab === 'admin' && (
            <div className="space-y-4 pt-2">
              <div className="bg-brand-50 border border-brand-200 p-3 rounded-md text-xs text-brand-800">
                Este usuario tendrá rol <strong>Administrador</strong> dentro de la empresa para gestionar usuarios locales, sucursales y operaciones permitidas.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Usuario Administrador" required>
                  <Input
                    required
                    value={formAdminUsername}
                    onChange={(e) => setFormAdminUsername(e.target.value)}
                    placeholder="admin"
                    className="font-mono text-xs"
                  />
                </Field>

                <Field label="Nombre Completo / Titular">
                  <Input
                    value={formAdminDisplayName}
                    onChange={(e) => setFormAdminDisplayName(e.target.value)}
                    placeholder="Ej. Juan Pérez (Gerente)"
                  />
                </Field>
              </div>

              <Field
                label={formTenantId ? 'Nueva Contraseña (dejar en blanco para mantener la actual)' : 'Contraseña de Acceso'}
                required={!formTenantId}
                hint="Mínimo 6 caracteres"
              >
                <Input
                  type="password"
                  value={formAdminPassword}
                  onChange={(e) => setFormAdminPassword(e.target.value)}
                  placeholder={formTenantId ? '••••••••' : 'admin123'}
                  className="font-mono text-xs"
                />
              </Field>
            </div>
          )}

          {/* TAB 3: MÓDULOS AUTORIZADOS */}
          {modalTab === 'modules' && (
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-line">
                <span className="text-xs text-ink-muted">
                  Selecciona a qué módulos tendrá acceso el usuario y la empresa:
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => selectPresetModules('all')}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors"
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPresetModules('pos')}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors"
                  >
                    POS Esencial
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPresetModules('footwear')}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors cursor-pointer"
                  >
                    Calzado & Inventario
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPresetModules('factory_hr')}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 transition-colors cursor-pointer"
                  >
                    Fábrica + RRHH + Checador
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPresetModules('none')}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 transition-colors cursor-pointer"
                  >
                    Desmarcar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
                {SYSTEM_MODULES.map((mod) => {
                  const isChecked = formAllowedModules.includes(mod.id)
                  const detail = MODULE_PERMISSIONS_DETAIL[mod.id]
                  return (
                    <div
                      key={mod.id}
                      className={`flex flex-col gap-2 p-2.5 rounded-lg border transition-all ${
                        isChecked
                          ? 'bg-brand-50/60 border-brand-300 text-brand-900 shadow-sm'
                          : 'bg-surface border-line text-ink-muted hover:border-slate-300'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleModule(mod.id)}
                          className="mt-1 rounded text-brand-600 focus:ring-brand-500 h-4 w-4 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-xs text-ink">{mod.name}</span>
                            {detail?.category ? (
                              <span className="text-[9px] uppercase font-mono px-1.5 py-0.2 rounded bg-surface-sunken text-ink-muted">
                                {detail.category}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-ink-muted leading-tight mt-0.5 line-clamp-2">
                            {mod.description}
                          </p>
                        </div>
                      </label>

                      {/* Sub-permisos ACL granulares de este módulo */}
                      {isChecked && detail && detail.permissions.length > 0 ? (
                        <div className="pl-6 pt-1.5 border-t border-brand-200/60 flex flex-wrap gap-1.5">
                          {detail.permissions.map((perm) => {
                            const hasPerm = formAdminPermissions.includes(perm.id)
                            return (
                              <label
                                key={perm.id}
                                className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                                  hasPerm
                                    ? 'bg-white border-brand-300 text-brand-800 font-medium'
                                    : 'bg-surface-muted border-line text-ink-muted'
                                }`}
                                title={perm.label}
                              >
                                <input
                                  type="checkbox"
                                  checked={hasPerm}
                                  onChange={() => toggleAdminPerm(perm.id)}
                                  className="h-3 w-3 rounded accent-brand-600"
                                />
                                <span>{perm.label}</span>
                              </label>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* BOTONES DEL MODAL */}
          <div className="pt-4 border-t border-line flex items-center justify-between">
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
              Cancelar
            </Button>
            <div className="flex items-center gap-2">
              {modalTab !== 'modules' ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setModalTab(modalTab === 'general' ? 'admin' : 'modules')
                  }
                >
                  Siguiente paso
                </Button>
              ) : null}
              <Button type="submit" variant="primary" loading={saving}>
                Guardar Empresa & Licencia
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  )
}
