import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import {
  addTicketComment,
  createTicket,
  getTicket,
  listTicketAgents,
  listTicketComments,
  listTickets,
  ticketStats,
  updateTicket,
  type TicketScope
} from '../db/repositories/tickets.repo'
import { requireAuth } from '../security/auth'
import { scheduleTenantCloudSync } from '../services/cloud-sync.service'

function realTenant(sessionTenant: string | undefined, fallback: string): string {
  return sessionTenant && sessionTenant !== 'system' ? sessionTenant : fallback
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
function resolveScope(tenantId: string): { scope: TicketScope; canManage: boolean } {
  const s = requireAuth()
  const canManage = s.isSuperAdmin || s.permissions.includes('tickets.manage')
  if (s.isSuperAdmin) return { scope: { tenantId: null }, canManage }
  if (canManage) return { scope: { tenantId: s.tenantId || tenantId }, canManage }
  return { scope: { tenantId: s.tenantId || tenantId, onlyCreatedBy: s.userId }, canManage }
}

export function registerTicketsHandlers(): void {
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.list, permission: 'tickets.create' },
    (params: any) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params.tenantId)
      const effective: TicketScope =
        params?.mine && canManage ? { ...scope, onlyCreatedBy: s.userId } : scope
      return listTickets(effective, {
        q: params?.q,
        status: params?.status,
        type: params?.type,
        priority: params?.priority,
        assignedTo: params?.assignedToMe && canManage ? s.userId : undefined,
        limit: params?.limit
      })
    }
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.getById, permission: 'tickets.create' },
    (params: any) => {
      const { scope, canManage } = resolveScope(params.tenantId)
      const ticket = getTicket(scope, String(params?.id || ''))
      if (!ticket) return null
      return { ticket, comments: listTicketComments(ticket.id, canManage) }
    }
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.create, permission: 'tickets.create' },
    (params: any) => {
      const s = requireAuth()
      return syncSoon(createTicket({
        tenantId: realTenant(s.tenantId, params.tenantId),
        title: String(params?.title || ''),
        description: params?.description,
        type: params?.type,
        priority: params?.priority,
        module: params?.module,
        userId: s.userId,
        userName: s.displayName || s.username
      }))
    }
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.addComment, permission: 'tickets.create' },
    (params: any) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params.tenantId)
      const ticket = getTicket(scope, String(params?.id || ''))
      if (!ticket) throw new Error('Ticket no encontrado')
      return syncSoon(addTicketComment({
        ticket,
        body: String(params?.body || ''),
        isInternal: canManage && !!params?.isInternal,
        userId: s.userId,
        userName: s.displayName || s.username
      }))
    }
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.update, permission: 'tickets.create' },
    (params: any) => {
      const s = requireAuth()
      const { scope, canManage } = resolveScope(params.tenantId)
      const ticket = getTicket(scope, String(params?.id || ''))
      if (!ticket) throw new Error('Ticket no encontrado')
      if (!canManage) {
        // El solicitante solo puede cerrar su ticket o reabrirlo.
        const onlyStatus = Object.keys(params).every((k) => ['tenantId', 'id', 'status'].includes(k))
        const allowed = params.status === 'closed' || params.status === 'open'
        if (!onlyStatus || !allowed) throw new Error('Permiso denegado: tickets.manage')
      }
      return syncSoon(updateTicket({
        ticket,
        status: params?.status,
        priority: params?.priority,
        assignedTo: params?.assignedTo,
        resolution: params?.resolution,
        userId: s.userId,
        userName: s.displayName || s.username
      }))
    }
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.stats, permission: 'tickets.manage' },
    (params: any) => ticketStats(resolveScope(params?.tenantId).scope)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.tickets.agents, permission: 'tickets.manage' },
    (params: any) => listTicketAgents(resolveScope(params?.tenantId).scope.tenantId)
  )
}
