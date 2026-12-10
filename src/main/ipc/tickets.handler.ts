import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  SupportTicket,
  TicketsApiContract
} from '../../shared/types/contracts/platform.contract'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import type { TicketScope } from '../core/persistence/ports/platform.repository.port'
import { resolvePlatformService } from '../modules/platform/platform.service'
import { requireAuth } from '../security/auth'
import { scheduleTenantCloudSync } from '../services/cloud-sync.service'

function realTenant(sessionTenant: string | undefined, fallback?: string): string {
  return sessionTenant && sessionTenant !== 'system' ? sessionTenant : fallback || 'eskinboots'
}

function syncSoon<T extends { tenantId: string }>(ticket: T): T {
  if (ticket.tenantId && ticket.tenantId !== 'system') scheduleTenantCloudSync(ticket.tenantId, 700)
  return ticket
}

/**
 * Ámbito de visibilidad:
 * - Superadmin: todas las empresas (mesa de ayuda global).
 * - `tickets.manage`: todos los tickets de su empresa.
 * - Resto: solo los tickets que creó.
 */
function resolveScope(tenantId?: string): { scope: TicketScope; canManage: boolean } {
  const s = requireAuth()
  const canManage = Boolean(s.isSuperAdmin || s.permissions.includes('tickets.manage'))
  if (s.isSuperAdmin) return { scope: { tenantId: null }, canManage }
  if (canManage) return { scope: { tenantId: s.tenantId || tenantId || null }, canManage }
  return {
    scope: { tenantId: s.tenantId || tenantId || null, onlyCreatedBy: s.userId },
    canManage
  }
}

export function registerTicketsHandlers(): void {
  registerModularIpcHandler<NonNullable<Parameters<TicketsApiContract['list']>[0]>>(
    { channel: IPC_CHANNELS.tickets.list, permission: 'tickets.create' },
    (params) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params?.tenantId)
      const effective: TicketScope =
        params?.mine && canManage ? { ...scope, onlyCreatedBy: s.userId } : scope
      return resolvePlatformService().tickets.list(effective, {
        q: params?.q,
        status: params?.status,
        type: params?.type,
        priority: params?.priority,
        assignedTo: params?.assignedToMe && canManage ? s.userId : undefined,
        limit: params?.limit
      })
    }
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['getById']>[0]>(
    { channel: IPC_CHANNELS.tickets.getById, permission: 'tickets.create' },
    async (params) => {
      const { scope, canManage } = resolveScope(params?.tenantId)
      const ticketsPort = resolvePlatformService().tickets
      const ticket = await ticketsPort.get(scope, String(params?.id || ''))
      if (!ticket) return null
      const comments = await ticketsPort.listComments(ticket.id, canManage, ticket.tenantId)
      return { ticket, comments }
    }
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['create']>[0], SupportTicket>(
    {
      channel: IPC_CHANNELS.tickets.create,
      permission: 'tickets.create',
      mutation: {
        module: 'tickets',
        action: 'TICKET_CREATE',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    async (params) => {
      const s = requireAuth()
      const created = await resolvePlatformService().tickets.create({
        tenantId: realTenant(s.tenantId, params?.tenantId),
        title: String(params?.title || ''),
        description: params?.description,
        type: params?.type,
        priority: params?.priority,
        module: params?.module,
        userId: s.userId,
        userName: s.displayName || s.username
      })
      return syncSoon(created)
    }
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['addComment']>[0], SupportTicket>(
    {
      channel: IPC_CHANNELS.tickets.addComment,
      permission: 'tickets.create',
      mutation: {
        module: 'tickets',
        action: 'TICKET_COMMENT',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    async (params) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params?.tenantId)
      const ticketsPort = resolvePlatformService().tickets
      const ticket = await ticketsPort.get(scope, String(params?.id || ''))
      if (!ticket) throw new Error('Ticket no encontrado')
      const updated = await ticketsPort.addComment({
        ticket,
        body: String(params?.body || ''),
        isInternal: canManage && !!params?.isInternal,
        userId: s.userId,
        userName: s.displayName || s.username
      })
      return syncSoon(updated)
    }
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['update']>[0], SupportTicket>(
    {
      channel: IPC_CHANNELS.tickets.update,
      permission: 'tickets.create',
      mutation: {
        module: 'tickets',
        action: 'TICKET_UPDATE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    async (params) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params?.tenantId)
      const ticketsPort = resolvePlatformService().tickets
      const ticket = await ticketsPort.get(scope, String(params?.id || ''))
      if (!ticket) throw new Error('Ticket no encontrado')
      if (!canManage) {
        // El solicitante solo puede cerrar su ticket o reabrirlo.
        const onlyStatus = Object.keys(params || {}).every((k) =>
          ['tenantId', 'id', 'status'].includes(k)
        )
        const allowed = params?.status === 'closed' || params?.status === 'open'
        if (!onlyStatus || !allowed) throw new Error('Permiso denegado: tickets.manage')
      }
      const updated = await ticketsPort.update({
        ticket,
        status: params?.status,
        priority: params?.priority,
        assignedTo: params?.assignedTo,
        resolution: params?.resolution,
        userId: s.userId,
        userName: s.displayName || s.username
      })
      return syncSoon(updated)
    }
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['stats']>[0]>(
    { channel: IPC_CHANNELS.tickets.stats, permission: 'tickets.manage' },
    (params) => resolvePlatformService().tickets.stats(resolveScope(params?.tenantId).scope)
  )

  registerModularIpcHandler<Parameters<TicketsApiContract['agents']>[0]>(
    { channel: IPC_CHANNELS.tickets.agents, permission: 'tickets.manage' },
    (params) =>
      resolvePlatformService().tickets.listAgents(resolveScope(params?.tenantId).scope.tenantId)
  )
}
