import type Database from 'better-sqlite3'
import type {
  IPlatformRepository,
  SystemHomeStats
} from '../../../core/persistence/ports/platform.repository.port'
import { getDb } from '../../client'
import { getAuditStats, listAuditLogs, recordAuditLog } from '../../repositories/audit.repo'
import { getCompanyConfig, saveCompanyConfig } from '../../repositories/company-config.repo'
import {
  deleteTenant,
  listTenantsWithLicenses,
  saveTenantWithLicense
} from '../../repositories/licenses.repo'
import { getStatus, queueSize, runNow } from '../../repositories/sync.repo'
import {
  addTicketComment,
  createTicket,
  getTicket,
  listTicketAgents,
  listTicketComments,
  listTickets,
  ticketStats,
  updateTicket
} from '../../repositories/tickets.repo'
import { listUsers, saveUser } from '../../repositories/users.repo'

export class SqlitePlatformRepository implements IPlatformRepository {
  constructor(private readonly resolveDb: () => Database.Database = getDb) {}

  public readonly users: IPlatformRepository['users'] = {
    list: async (params) => listUsers(params),
    save: async (params) => saveUser(params)
  }

  public readonly licenses: IPlatformRepository['licenses'] = {
    list: async () => listTenantsWithLicenses(),
    save: async (input) => saveTenantWithLicense(input),
    delete: async (tenantId) => deleteTenant(tenantId)
  }

  public readonly audit: IPlatformRepository['audit'] = {
    list: async (query) => listAuditLogs(query),
    record: async (input) => recordAuditLog(input),
    stats: async (params) => getAuditStats(params)
  }

  public readonly sync: IPlatformRepository['sync'] = {
    queueSize: async (params) => queueSize(params),
    getLocalStatus: async (params) => getStatus(params),
    runLocalFlush: async (params) => runNow(params)
  }

  public readonly system: IPlatformRepository['system'] = {
    getStats: async (tenantId: string): Promise<SystemHomeStats> => {
      const db = this.resolveDb()
      const products = db
        .prepare('SELECT COUNT(*) as c FROM products WHERE tenant_id=?')
        .get(tenantId) as { c: number } | undefined
      const units = db
        .prepare('SELECT IFNULL(SUM(quantity_on_hand),0) as s FROM inventory WHERE tenant_id=?')
        .get(tenantId) as { s: number } | undefined
      const lowStock = db
        .prepare(
          'SELECT COUNT(*) as c FROM inventory WHERE tenant_id=? AND min_stock > 0 AND quantity_available <= min_stock'
        )
        .get(tenantId) as { c: number } | undefined
      const today = db
        .prepare(
          `SELECT COUNT(*) as c, IFNULL(SUM(total_amount),0) as t FROM sales
           WHERE tenant_id=? AND status='paid' AND date(sold_at)=date('now','utc')`
        )
        .get(tenantId) as { c: number; t: number } | undefined
      const pendingSync = db
        .prepare(
          `SELECT COUNT(*) as c FROM sync_queue WHERE tenant_id=? AND status IN ('pending','failed')`
        )
        .get(tenantId) as { c: number } | undefined

      return {
        products: products?.c ?? 0,
        units: units?.s ?? 0,
        lowStock: lowStock?.c ?? 0,
        salesToday: today?.c ?? 0,
        salesTodayTotal: today?.t ?? 0,
        pendingSync: pendingSync?.c ?? 0
      }
    },
    getCompanyConfig: async (tenantId) => getCompanyConfig(tenantId),
    saveCompanyConfig: async (params) => saveCompanyConfig(params)
  }

  public readonly tickets: IPlatformRepository['tickets'] = {
    list: async (scope, filters) => listTickets(scope, filters),
    get: async (scope, id) => getTicket(scope, id),
    listComments: async (ticketId, includeInternal, tenantId) =>
      listTicketComments(ticketId, includeInternal, tenantId),
    create: async (params) => createTicket(params),
    addComment: async (params) => addTicketComment(params),
    update: async (params) => updateTicket(params),
    stats: async (scope) => ticketStats(scope),
    listAgents: async (tenantId) => listTicketAgents(tenantId)
  }
}
