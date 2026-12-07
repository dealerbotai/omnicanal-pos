import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Permission } from '../../../shared/auth/permissions'
import { recordAuditLog } from '../../db/repositories/audit.repo'
import {
  getSession,
  requireAuth,
  requirePermission,
  resolveTenantId,
  resolveWarehouseId
} from '../../security/auth'
import {
  enqueueCloudSync,
  recordTombstone,
  scheduleTenantCloudSync
} from '../../services/cloud-sync.service'

const MODULAR_IPC_CHANNELS = new Set<string>()

export function isModularIpcChannel(channel: string): boolean {
  return MODULAR_IPC_CHANNELS.has(channel)
}

export interface IpcMutationPolicy<TParams = unknown, TResult = unknown> {
  /** Nombre corto del módulo para bitácora (ej. 'sales') */
  module: string
  /** Código de acción legible (ej. 'CREATE', 'VOID', 'PAY_CREDIT') */
  action: string
  /** Tipo de entidad para cola cloud sync (ej. 'sales:create') */
  entityType?: string
  /** Operación lógica para cloud sync y severidad de auditoría */
  operation?: 'CREATE' | 'UPDATE' | 'DELETE'
  /** Tabla física en caso de borrado duro que requiera tombstone */
  tombstoneTable?: string
  /** Extractor opcional del ID de entidad afectada */
  resolveEntityId?: (params: TParams, result?: TResult) => string | undefined
}

export interface ModularIpcHandlerSpec<TParams = unknown, TResult = unknown> {
  channel: string
  permission?: Permission
  /** Si es `true`, exige sesión autenticada activa (`requireAuth()`) aunque no requiera permiso granular */
  requireSession?: boolean
  /** Si es `false`, no inyecta ni reescribe `tenantId` (ej. login, updater). Por defecto `true`. */
  tenantScoped?: boolean
  /** Propiedades del payload que deben normalizarse contra almacenes válidos del tenant */
  warehouseFields?: ReadonlyArray<'warehouseId' | 'fromWarehouseId' | 'toWarehouseId'>
  /** Política explícita de auditoría y sincronización (reemplaza heurísticas por Regex) */
  mutation?: IpcMutationPolicy<TParams, TResult>
}

function sanitizePayloadForAudit(data: unknown, depth = 0): unknown {
  if (!data || typeof data !== 'object') {
    if (typeof data === 'string' && data.length > 250) {
      return data.startsWith('data:') ? `[DataURI(${data.length} chars)]` : `${data.slice(0, 247)}...`
    }
    return data
  }
  if (Array.isArray(data)) {
    return `[Array(${data.length})]`
  }
  if (depth >= 2) {
    return `[Object(${Object.keys(data as Record<string, unknown>).length} keys)]`
  }
  const safe: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (/password|token|secret|pin|hash/i.test(k)) {
      safe[k] = '[RESERVADO]'
    } else if (/photo|image|logo|base64|audio/i.test(k) && v && typeof v === 'object') {
      safe[k] = Array.isArray(v)
        ? `[MediaArray(${v.length})]`
        : `[MediaObject(${Object.keys(v as Record<string, unknown>).length} keys)]`
    } else if (typeof v === 'string' && v.length > 250) {
      safe[k] = v.startsWith('data:') ? `[DataURI(${v.length} chars)]` : `${v.slice(0, 247)}...`
    } else if (Array.isArray(v)) {
      safe[k] = `[Array(${v.length})]`
    } else if (v && typeof v === 'object') {
      safe[k] = sanitizePayloadForAudit(v, depth + 1)
    } else {
      safe[k] = v
    }
  }
  return safe
}

/**
 * Registra un canal IPC con políticas explícitas y tipadas de seguridad, multi-tenancy,
 * auditoría y sincronización cloud (OCP + SRP).
 * Agregar un nuevo módulo o canal no requiere modificar `registry.ts` ni expresiones regulares.
 */
export function registerModularIpcHandler<TParams = any, TResult = any>(
  spec: ModularIpcHandlerSpec<TParams, TResult>,
  handler: (params: TParams, event: IpcMainInvokeEvent) => Promise<TResult> | TResult
): void {
  MODULAR_IPC_CHANNELS.add(spec.channel)
  const tenantScoped = spec.tenantScoped !== false
  const warehouseFields = spec.warehouseFields ?? ['warehouseId', 'fromWarehouseId', 'toWarehouseId']

  ipcMain.handle(spec.channel, async (event: IpcMainInvokeEvent, rawParams?: TParams) => {
    let resolvedTenant = ''
    let effectiveParams: any = rawParams

    if (tenantScoped) {
      resolvedTenant = resolveTenantId()
      if (rawParams === undefined || rawParams === null) {
        effectiveParams = { tenantId: resolvedTenant }
      } else if (typeof rawParams === 'object' && !Array.isArray(rawParams)) {
        const cloned: Record<string, any> = { ...(rawParams as Record<string, any>) }
        resolvedTenant = resolveTenantId(cloned.tenantId)
        cloned.tenantId = resolvedTenant

        for (const field of warehouseFields) {
          if (field in cloned && cloned[field]) {
            cloned[field] = resolveWarehouseId(resolvedTenant, cloned[field])
          }
        }
        effectiveParams = cloned
      }
    }

    if (spec.permission) {
      requirePermission(spec.permission)
    } else if (spec.requireSession) {
      requireAuth()
    }

    let result: TResult
    try {
      result = await handler(effectiveParams as TParams, event)
    } catch (err: any) {
      if (spec.mutation && resolvedTenant) {
        const currentSession = getSession()
        const entityId = String(
          spec.mutation.resolveEntityId?.(effectiveParams, undefined) ??
            effectiveParams?.id ??
            effectiveParams?.saleId ??
            spec.channel
        )
        try {
          recordAuditLog({
            tenantId: resolvedTenant,
            userId: currentSession?.userId || null,
            username: currentSession?.username || 'sistema',
            userRole: currentSession?.role || 'cajero',
            action: `${spec.mutation.action}_FALLIDA`,
            module: spec.mutation.module,
            severity: 'ERROR',
            entityType: spec.mutation.module,
            entityId,
            description: `Fallo al ejecutar ${spec.channel}: ${err?.message || 'Error desconocido'}`,
            details: { channel: spec.channel, error: String(err?.message || err) },
            status: 'failed'
          })
        } catch {
          // No alterar el error de negocio original
        }
      }
      throw err
    }

    if (spec.mutation && resolvedTenant && resolvedTenant !== 'system') {
      const isDelete = spec.mutation.operation === 'DELETE' || Boolean(spec.mutation.tombstoneTable)
      const entityId = String(
        spec.mutation.resolveEntityId?.(effectiveParams, result) ??
          effectiveParams?.id ??
          effectiveParams?.saleId ??
          (result as any)?.id ??
          spec.channel
      )

      if (spec.mutation.tombstoneTable && entityId) {
        recordTombstone(resolvedTenant, spec.mutation.tombstoneTable, entityId)
      }

      enqueueCloudSync({
        tenantId: resolvedTenant,
        entityType: spec.mutation.entityType || spec.channel.replace(/^pos:/, ''),
        entityId,
        operation: isDelete ? 'DELETE' : 'UPDATE',
        payload: { channel: spec.channel, id: entityId, ts: new Date().toISOString() }
      })
      scheduleTenantCloudSync(resolvedTenant, 700)

      const currentSession = getSession()
      try {
        recordAuditLog({
          tenantId: resolvedTenant,
          userId: currentSession?.userId || null,
          username: currentSession?.username || 'sistema',
          userRole: currentSession?.role || 'cajero',
          action: isDelete ? `ELIMINAR_${spec.mutation.action}` : spec.mutation.action,
          module: spec.mutation.module,
          severity: isDelete ? 'WARN' : 'INFO',
          entityType: spec.mutation.tombstoneTable || spec.mutation.module,
          entityId,
          description: `Acción ejecutada: ${spec.channel} en módulo ${spec.mutation.module}`,
          details: {
            channel: spec.channel,
            params: sanitizePayloadForAudit(effectiveParams),
            id: entityId
          },
          status: 'success'
        })
      } catch {
        // Silencioso para no interrumpir respuesta exitosa
      }
    }

    return result
  })
}
