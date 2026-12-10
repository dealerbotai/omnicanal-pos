import type {
  AuditApiContract,
  AuthUserInput,
  CompanyDynamicConfig,
  SaveCompanyDynamicConfigInput,
  SaveTenantLicenseInput,
  SupportTicket,
  SupportTicketComment,
  SyncStatusSummary,
  SystemStatsSummary,
  TenantLicenseInfo,
  TicketPriority,
  TicketStatus,
  TicketType,
  UserAccountRow
} from '../../../../shared/types/contracts/platform.contract'

export type SystemHomeStats = SystemStatsSummary

export interface TicketScope {
  tenantId: string | null
  onlyCreatedBy?: string
}

export interface ITicketsRepositoryPort {
  list: (
    scope: TicketScope,
    filters: {
      q?: string
      status?: string
      type?: string
      priority?: string
      assignedTo?: string
      limit?: number
    }
  ) => Promise<SupportTicket[]>
  get: (scope: TicketScope, id: string) => Promise<SupportTicket | null>
  listComments: (
    ticketId: string,
    includeInternal: boolean,
    tenantId?: string
  ) => Promise<SupportTicketComment[]>
  create: (params: {
    tenantId: string
    title: string
    description?: string
    type: TicketType
    priority?: TicketPriority
    module?: string
    userId: string
    userName: string
  }) => Promise<SupportTicket>
  addComment: (params: {
    ticket: SupportTicket
    body: string
    isInternal: boolean
    userId: string
    userName: string
  }) => Promise<SupportTicket>
  update: (params: {
    ticket: SupportTicket
    status?: TicketStatus
    priority?: TicketPriority
    assignedTo?: string | null
    resolution?: string
    userId: string
    userName: string
  }) => Promise<SupportTicket>
  stats: (scope: TicketScope) => Promise<{
    total: number
    open: number
    in_progress: number
    waiting: number
    resolved: number
    closed: number
    critical: number
    unassigned: number
  }>
  listAgents: (
    tenantId: string | null
  ) => Promise<{ id: string; name: string; role: string }[]>
}

/**
 * Puertos segregados de persistencia para Plataforma, Seguridad, Licencias, Sync, Tickets y Configuración (DIP / ISP).
 */
export interface IPlatformRepository {
  readonly users: {
    list: (params: { tenantId: string }) => Promise<UserAccountRow[]>
    save: (params: AuthUserInput) => Promise<UserAccountRow | null>
  }
  readonly licenses: {
    list: () => Promise<TenantLicenseInfo[]>
    save: (input: SaveTenantLicenseInput) => Promise<TenantLicenseInfo>
    delete: (tenantId: string) => Promise<{ ok: boolean }>
  }
  readonly audit: AuditApiContract
  readonly sync: {
    queueSize: (params: { tenantId: string }) => Promise<number>
    getLocalStatus: (params: { tenantId: string }) => Promise<SyncStatusSummary>
    runLocalFlush: (params: { tenantId: string }) => Promise<{ processed: number }>
  }
  readonly system: {
    getStats: (tenantId: string) => Promise<SystemHomeStats>
    getCompanyConfig: (tenantId: string) => Promise<CompanyDynamicConfig>
    saveCompanyConfig: (
      params: SaveCompanyDynamicConfigInput & { tenantId: string }
    ) => Promise<CompanyDynamicConfig>
  }
  readonly tickets: ITicketsRepositoryPort
}
