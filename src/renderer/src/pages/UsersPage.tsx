import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Cloud, Eye, EyeOff, Layers, Plus, RotateCcw, ShieldCheck, Users } from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import {
  ALL_MODULE_IDS,
  MODULE_PERMISSIONS_DETAIL,
  ROLES,
  ROLE_KEYS,
  SYSTEM_MODULES,
  type Permission,
  type Role
} from '@shared/auth/permissions'
import { TENANT_ID, errMessage, fmtDateTime } from '../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'

type UserRow = {
  id: string
  username: string
  displayName: string | null
  role: Role
  isActive: number
  allowedModules?: string[] | null
  customPermissions?: string[] | null
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
}

const USER_GROUP_OPTIONS: TableGroupOption<UserRow>[] = [
  {
    value: 'role',
    label: 'Rol Base',
    key: (u) => ROLES[u.role]?.label ?? u.role ?? 'Sin rol'
  },
  {
    value: 'isActive',
    label: 'Estado',
    key: (u) => (u.isActive === 1 ? 'Activo' : 'Inactivo')
  }
]

const emptyForm = {
  id: '',
  username: '',
  displayName: '',
  role: 'cashier' as Role,
  password: '',
  isActive: true,
  allowedModules: [] as string[],
  customPermissions: [] as string[]
}

export function UsersPage() {
  const { can, session } = useAuth()
  const canManage = can('users.manage')
  const [users, setUsers] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ ...emptyForm })
  const [isNew, setIsNew] = useState(true)
  const [openForm, setOpenForm] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  // Módulos disponibles en la licencia de la empresa actual (o todos si es admin/superadmin)
  const isSuper = session?.role === 'superadmin' || session?.role === 'admin'
  const tenantLicensedModules =
    isSuper
      ? [...ALL_MODULE_IDS]
      : session?.tenantAllowedModules && session.tenantAllowedModules.length > 0
        ? session.tenantAllowedModules
        : session?.allowedModules && session.allowedModules.length > 0
          ? session.allowedModules
          : [...ALL_MODULE_IDS]
  const availableModules = isSuper
    ? [...SYSTEM_MODULES]
    : SYSTEM_MODULES.filter((m) => tenantLicensedModules.includes(m.id))

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setUsers((await window.posApi.auth.usersList({ tenantId: session?.tenantId || TENANT_ID })) as UserRow[])
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [session?.tenantId])

  useEffect(() => {
    void load()
  }, [load])

  function getDefaultModulesForRole(role: Role): string[] {
    if (role === 'admin' || role === 'supervisor') return [...tenantLicensedModules]
    if (role === 'cashier') {
      return tenantLicensedModules.filter((m) =>
        ['pos', 'sales', 'cash', 'customers', 'inventory', 'laundry', 'checador', 'help'].includes(m)
      )
    }
    return tenantLicensedModules.filter((m) => ['reports', 'inventory', 'sales', 'help'].includes(m))
  }

  function startCreate() {
    setIsNew(true)
    setNotice('')
    setError('')
    setShowPassword(false)
    const defRole: Role = 'cashier'
    setForm({
      ...emptyForm,
      role: defRole,
      allowedModules: getDefaultModulesForRole(defRole),
      customPermissions: [...ROLES[defRole].permissions]
    })
    setOpenForm(true)
  }

  function edit(u: UserRow) {
    setIsNew(false)
    setNotice('')
    setError('')
    setShowPassword(false)
    const mods =
      Array.isArray(u.allowedModules) && u.allowedModules.length > 0
        ? u.allowedModules.filter((m) => tenantLicensedModules.includes(m))
        : getDefaultModulesForRole(u.role)
    const perms =
      Array.isArray(u.customPermissions) && u.customPermissions.length > 0
        ? u.customPermissions
        : [...(ROLES[u.role]?.permissions || [])]
    setForm({
      id: u.id,
      username: u.username,
      displayName: u.displayName || '',
      role: u.role,
      password: '',
      isActive: u.isActive === 1,
      allowedModules: mods,
      customPermissions: perms
    })
    setOpenForm(true)
  }

  function handleRoleChange(nextRole: Role) {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      allowedModules: getDefaultModulesForRole(nextRole),
      customPermissions: [...ROLES[nextRole].permissions]
    }))
  }

  function toggleUserModule(modId: string) {
    setForm((prev) => {
      const exists = prev.allowedModules.includes(modId)
      const nextMods = exists
        ? prev.allowedModules.filter((m) => m !== modId)
        : [...prev.allowedModules, modId]
      const modPerms = (MODULE_PERMISSIONS_DETAIL[modId]?.permissions || []).map((p) => p.id)
      let nextPerms = [...prev.customPermissions]
      if (!exists && modPerms.length > 0) {
        // Al activar un módulo, habilitar su permiso de vista por defecto
        const viewPerm = modPerms[0]
        if (viewPerm && !nextPerms.includes(viewPerm)) nextPerms.push(viewPerm)
      } else if (exists && modPerms.length > 0) {
        nextPerms = nextPerms.filter((p) => !modPerms.includes(p as Permission))
      }
      return { ...prev, allowedModules: nextMods, customPermissions: nextPerms }
    })
  }

  function toggleUserPerm(permKey: string) {
    setForm((prev) => ({
      ...prev,
      customPermissions: prev.customPermissions.includes(permKey)
        ? prev.customPermissions.filter((p) => p !== permKey)
        : [...prev.customPermissions, permKey]
    }))
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canManage || saving) return
    setSaving(true)
    setNotice('')
    setError('')
    try {
      await window.posApi.auth.usersSave({
        tenantId: session?.tenantId || TENANT_ID,
        id: form.id || undefined,
        username: form.username,
        displayName: form.displayName,
        role: form.role,
        password: form.password || undefined,
        isActive: form.isActive,
        allowedModules: form.allowedModules,
        customPermissions: form.customPermissions as any
      })
      setNotice(
        isNew
          ? 'Usuario creado y sincronizado con las tablas de autenticación multiterminal.'
          : 'Permisos ACL y módulos del usuario actualizados y sincronizados.'
      )
      setOpenForm(false)
      setForm({ ...emptyForm })
      await load()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const selectedRole = ROLES[form.role]
  const selfDeactivate = !!session && form.id === session.userId && !form.isActive

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(users, USER_GROUP_OPTIONS)

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Usuarios y roles"
        subtitle="El acceso se controla por ACL: cada rol sólo ve y ejecuta los permisos asignados."
        actions={
          canManage ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={startCreate}>
              Nuevo usuario
            </Button>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <TableToolbar
          title="Usuarios"
          count={users.length}
          countLabel="registrados"
          icon={<Users size={15} />}
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={USER_GROUP_OPTIONS}
        />
        {loading && users.length === 0 ? (
          <SkeletonRows rows={4} cols={4} />
        ) : users.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Sin usuarios"
            description="Creá el primer usuario para dar acceso al sistema."
            action={
              canManage ? (
                <Button variant="primary" size="sm" onClick={startCreate}>
                  Nuevo usuario
                </Button>
              ) : null
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Usuario</TH>
                <TH>Nombre</TH>
                <TH>Rol Base</TH>
                <TH>Módulos & ACL</TH>
                <TH>Estado</TH>
                <TH className="data-cell-date">Último acceso</TH>
                {canManage ? <TH align="right" className="data-cell-actions">Acciones</TH> : null}
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={canManage ? 7 : 6}
                      onToggle={() => toggleGroup(row.key)}
                    />
                  )
                }
                const u = row.row
                const modCount =
                  Array.isArray(u.allowedModules) && u.allowedModules.length > 0
                    ? u.allowedModules.length
                    : availableModules.length
                const permCount =
                  Array.isArray(u.customPermissions) && u.customPermissions.length > 0
                    ? u.customPermissions.length
                    : ROLES[u.role]?.permissions.length || 0
                return (
                  <TR key={u.id}>
                    <TD className="data-cell-primary font-mono text-xs text-ink">@{u.username}</TD>
                    <TD>{u.displayName || '—'}</TD>
                    <TD>
                      <Badge tone="brand">{ROLES[u.role]?.label ?? u.role}</Badge>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold border border-brand-200">
                          {modCount} módulos
                        </span>
                        <span className="px-2 py-0.5 rounded bg-surface-sunken text-ink-soft font-mono">
                          {permCount} permisos ACL
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <Badge tone={u.isActive === 1 ? 'success' : 'neutral'}>
                        {u.isActive === 1 ? 'Activo' : 'Inactivo'}
                      </Badge>
                    </TD>
                    <TD className="data-cell-date nums">{fmtDateTime(u.lastLoginAt)}</TD>
                    {canManage ? (
                      <TD align="right" className="data-cell-actions">
                        <Button size="sm" variant="secondary" onClick={() => edit(u)}>
                          Configurar ACL / Editar
                        </Button>
                      </TD>
                    ) : null}
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Modal
        open={openForm && canManage}
        onClose={() => setOpenForm(false)}
        title={isNew ? 'Nuevo usuario' : `Editar @${form.username}`}
        description="El rol define los permisos; se aplican al iniciar sesión."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenForm(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="user-form" variant="primary" loading={saving}>
              {isNew ? 'Crear usuario' : 'Guardar cambios'}
            </Button>
          </>
        }
      >
        <form id="user-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          {error ? (
            <div className="sm:col-span-2">
              <Alert variant="error">{error}</Alert>
            </div>
          ) : null}
          <Field label="Usuario" required>
            <Input
              required
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="ana.lopez"
            />
          </Field>
          <Field label="Nombre completo">
            <Input
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="Ana López"
            />
          </Field>
          <Field label="Rol Base" hint={selectedRole.description}>
            <Select value={form.role} onChange={(e) => handleRoleChange(e.target.value as Role)}>
              {ROLE_KEYS.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Contraseña"
            required={isNew}
            hint={isNew ? 'Mínimo 6 caracteres.' : 'Dejala vacía para mantener la actual.'}
          >
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required={isNew}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="pr-11"
                placeholder={isNew ? 'mínimo 6 caracteres' : '••••••••'}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer"
              >
                {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </Field>

          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-line-strong accent-brand-600"
              />
              Usuario activo (puede iniciar sesión)
            </label>
            {selfDeactivate ? (
              <p className="mt-2 text-xs font-medium text-warning-ink">
                Estás desactivando tu propio usuario: no vas a poder volver a iniciar sesión.
              </p>
            ) : null}
          </div>

          <div className="sm:col-span-2 border-t border-line pt-3 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink">
                <Layers size={14} className="text-brand-600" />
                Asignación de Módulos y Permisos Granulares (ACL)
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      allowedModules: [...tenantLicensedModules],
                      customPermissions: [...ROLES.admin.permissions]
                    }))
                  }
                  className="text-[11px] font-medium px-2 py-0.5 rounded bg-brand-50 text-brand-700 border border-brand-200 hover:bg-brand-100 cursor-pointer"
                >
                  Habilitar Todos
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      allowedModules: getDefaultModulesForRole(prev.role),
                      customPermissions: [...ROLES[prev.role].permissions]
                    }))
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-surface-sunken text-ink-soft border border-line hover:text-ink cursor-pointer"
                >
                  <RotateCcw size={11} />
                  Restaurar del rol {selectedRole.label}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1">
              {availableModules.map((mod) => {
                const isModChecked = form.allowedModules.includes(mod.id)
                const detail = MODULE_PERMISSIONS_DETAIL[mod.id]
                return (
                  <div
                    key={mod.id}
                    className={`p-2.5 rounded-lg border transition-colors ${
                      isModChecked
                        ? 'bg-brand-50/50 border-brand-300'
                        : 'bg-surface border-line opacity-75'
                    }`}
                  >
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isModChecked}
                        onChange={() => toggleUserModule(mod.id)}
                        className="mt-0.5 h-4 w-4 rounded accent-brand-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-ink">{mod.name}</span>
                          {detail?.category ? (
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.2 rounded bg-surface-sunken text-ink-muted">
                              {detail.category}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[10px] text-ink-muted leading-tight mt-0.5">{mod.description}</p>
                      </div>
                    </label>

                    {isModChecked && detail && detail.permissions.length > 0 ? (
                      <div className="mt-2 pl-6 pt-1.5 border-t border-brand-200/60 flex flex-wrap gap-1.5">
                        {detail.permissions.map((perm) => {
                          const hasPerm = (form.customPermissions || []).includes(perm.id)
                          return (
                            <label
                              key={perm.id}
                              className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border cursor-pointer ${
                                hasPerm
                                  ? 'bg-white border-brand-300 text-brand-800 font-medium'
                                  : 'bg-surface-muted border-line text-ink-muted'
                              }`}
                              title={perm.label}
                            >
                              <input
                                type="checkbox"
                                checked={hasPerm}
                                onChange={() => toggleUserPerm(perm.id)}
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

            <div className="flex items-center gap-2 text-[11px] text-ink-muted bg-surface-muted px-3 py-2 rounded border border-line">
              <Cloud size={14} className="text-brand-600 shrink-0" />
              <span>
                Al guardar, este usuario se sincroniza automáticamente en las tablas de autenticación de la empresa para que pueda iniciar sesión desde cualquier otra terminal conectada.
              </span>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  )
}
