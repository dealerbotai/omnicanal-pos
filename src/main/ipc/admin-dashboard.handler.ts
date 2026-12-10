import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'
import { requireAuth } from '../security/auth'

export function registerAdminDashboardHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.adminDashboard.getOverview,
      permission: 'admin_dashboard.view',
      tenantScoped: false
    },
    async () => {
      const session = requireAuth()
      const overview = await resolveChannelsAndReportsService().adminDashboard.getOverview()
      if (session.isSuperAdmin) {
        return overview
      }
      const scopedCompanies = overview.companies.filter((c) => c.tenantId === session.tenantId)
      return {
        companies: scopedCompanies,
        globalSummary: {
          totalCompanies: scopedCompanies.length,
          activeCompanies: scopedCompanies.filter((c) => c.licenseStatus === 'active').length,
          globalSalesToday: scopedCompanies.reduce((acc, c) => acc + c.todaySalesAmount, 0),
          globalSalesMonth: scopedCompanies.reduce((acc, c) => acc + c.monthSalesAmount, 0),
          globalActiveEmployees: scopedCompanies.reduce(
            (acc, c) => acc + c.activeEmployeesCount,
            0
          ),
          globalFootwearInProduction: scopedCompanies.reduce(
            (acc, c) => acc + c.activeProductionOrdersCount,
            0
          ),
          globalLeatherStockDm2: scopedCompanies.reduce(
            (acc, c) => acc + c.tanneryAvailableLeatherDm2,
            0
          ),
          globalPendingChemicalApprovals: scopedCompanies.reduce(
            (acc, c) => acc + c.tanneryPendingApprovalsCount,
            0
          ),
          globalSecurityAlerts: scopedCompanies.reduce((acc, c) => acc + c.securityAlertsCount, 0)
        }
      }
    }
  )
}
