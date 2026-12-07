import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { recordAuditLog } from '../db/repositories/audit.repo'
import { resolvePlatformService } from '../modules/platform/platform.service'
import { getSession, loginWithCloudSupport, logout } from '../security/auth'
import { syncQueueToSupabase } from '../services/cloud-sync.service'

export function registerAuthHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.auth.login,
      tenantScoped: false
    },
    async (params) => {
      try {
        const sess = await loginWithCloudSupport({
          username: params?.username,
          password: params?.password,
          tenantId: params?.tenantId,
          licenseKey: params?.licenseKey
        })
        recordAuditLog({
          tenantId: sess.tenantId,
          userId: sess.userId,
          username: sess.username,
          userRole: sess.role,
          action: 'LOGIN_EXITOSO',
          module: 'auth',
          severity: 'INFO',
          entityType: 'user',
          entityId: sess.userId,
          description: `Inicio de sesión exitoso: ${sess.displayName || sess.username} (${sess.role})`,
          details: { tenantId: sess.tenantId, username: sess.username, role: sess.role },
          status: 'success'
        })
        return sess
      } catch (err: any) {
        recordAuditLog({
          tenantId: params?.tenantId || 'eskinboots',
          username: params?.username || 'desconocido',
          userRole: 'anonimo',
          action: 'LOGIN_FALLIDO',
          module: 'auth',
          severity: 'SECURITY',
          entityType: 'auth',
          entityId: params?.username || null,
          description: `Intento de inicio de sesión rechazado: ${err?.message || 'Error de credenciales'}`,
          details: { username: params?.username, error: String(err?.message || err) },
          status: 'blocked'
        })
        throw err
      }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.auth.logout,
      tenantScoped: false
    },
    async () => {
      const prev = getSession()
      logout()
      if (prev) {
        recordAuditLog({
          tenantId: prev.tenantId,
          userId: prev.userId,
          username: prev.username,
          userRole: prev.role,
          action: 'LOGOUT',
          module: 'auth',
          severity: 'INFO',
          entityType: 'user',
          entityId: prev.userId,
          description: `Cierre de sesión de ${prev.username}`,
          status: 'success'
        })
      }
      return { ok: true }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.auth.session,
      tenantScoped: false
    },
    async () => getSession()
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.auth.usersList,
      permission: 'users.view'
    },
    (params) => resolvePlatformService().users.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.auth.usersSave,
      permission: 'users.manage',
      mutation: {
        module: 'auth',
        action: 'USERS_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p, res) => res?.id ?? p?.id
      }
    },
    async (params) => {
      const res = await resolvePlatformService().users.save(params)
      if (params.tenantId && params.tenantId !== 'system') {
        syncQueueToSupabase({ tenantId: params.tenantId, forceFull: true }).catch(() => {})
      }
      return res
    }
  )
}
