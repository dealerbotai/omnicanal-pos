import { getDb } from '../client'

export type TenantOverviewItem = {
  tenantId: string
  slug: string
  companyName: string
  plan: string
  licenseStatus: string
  licenseExpiresAt?: string | null
  activeUsersCount: number
  activeEmployeesCount: number
  todaySalesAmount: number
  todaySalesCount: number
  monthSalesAmount: number
  totalStockUnits: number
  activeProductionOrdersCount: number
  tanneryBatchesInProgressCount: number
  tanneryAvailableLeatherDm2: number
  tanneryPendingApprovalsCount: number
  todayAttendanceCount: number
  securityAlertsCount: number
  lastActivityAt?: string | null
}

export type AdminMultiTenantDashboardResult = {
  companies: TenantOverviewItem[]
  globalSummary: {
    totalCompanies: number
    activeCompanies: number
    globalSalesToday: number
    globalSalesMonth: number
    globalActiveEmployees: number
    globalFootwearInProduction: number
    globalLeatherStockDm2: number
    globalPendingChemicalApprovals: number
    globalSecurityAlerts: number
  }
}

export function getAdminMultiTenantDashboard(): AdminMultiTenantDashboardResult {
  const db = getDb()

  const tenants = db
    .prepare(
      `SELECT id, slug, name, plan, license_status as licenseStatus,
              license_expires_at as licenseExpiresAt, created_at as createdAt
       FROM tenants
       ORDER BY name ASC`
    )
    .all() as any[]

  const companies: TenantOverviewItem[] = []

  let globalSalesToday = 0
  let globalSalesMonth = 0
  let globalActiveEmployees = 0
  let globalFootwearInProduction = 0
  let globalLeatherStockDm2 = 0
  let globalPendingChemicalApprovals = 0
  let globalSecurityAlerts = 0

  const nowUtc = new Date()
  const todayStart = `${nowUtc.toISOString().slice(0, 10)} 00:00:00`
  const monthStart = `${nowUtc.toISOString().slice(0, 7)}-01 00:00:00`

  for (const t of tenants) {
    const tId = t.id

    // 1. Usuarios activos
    const usersCount = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE tenant_id = ? AND is_active = 1').get(tId) as any
    )?.c || 0

    // 2. Colaboradores activos en RRHH
    const employeesCount = (
      db.prepare("SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND status = 'active'").get(tId) as any
    )?.c || 0

    // 3. Ventas de hoy (sargable sobre idx_sales_tenant_status_sold_at)
    const salesTodayRow = db
      .prepare(
        `SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as total
         FROM sales
         WHERE tenant_id = ? AND status = 'paid'
           AND sold_at >= ?`
      )
      .get(tId, todayStart) as any
    const todaySalesAmount = Number(salesTodayRow?.total || 0)
    const todaySalesCount = Number(salesTodayRow?.count || 0)

    // 4. Ventas del mes
    const salesMonthRow = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as total
         FROM sales
         WHERE tenant_id = ? AND status = 'paid'
           AND sold_at >= ?`
      )
      .get(tId, monthStart) as any
    const monthSalesAmount = Number(salesMonthRow?.total || 0)

    // 5. Inventario total en piezas/pares
    const stockRow = db
      .prepare('SELECT COALESCE(SUM(quantity_on_hand), 0) as total FROM inventory WHERE tenant_id = ?')
      .get(tId) as any
    const totalStockUnits = Number(stockRow?.total || 0)

    // 6. Pedidos de calzado en producción activos
    const prodOrdersCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM production_orders
           WHERE tenant_id = ? AND status IN ('pending', 'scheduled', 'in_production')`
        )
        .get(tId) as any
    )?.c || 0

    // 7. Tenería: Lotes en proceso
    const tanneryBatchesCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM tannery_batches
           WHERE tenant_id = ? AND status = 'in_progress'`
        )
        .get(tId) as any
    )?.c || 0

    // 8. Tenería: Inventario disponible en dm2
    const leatherStockRow = db
      .prepare(
        `SELECT COALESCE(SUM(available_dm2), 0) as total
         FROM tannery_outputs
         WHERE tenant_id = ?`
      )
      .get(tId) as any
    const tanneryAvailableLeatherDm2 = Number(leatherStockRow?.total || 0)

    // 9. Tenería: Aprobaciones pendientes de químicos
    const pendingChemCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM tannery_batch_consumptions
           WHERE tenant_id = ? AND approval_status = 'pending_supabase_approval'`
        )
        .get(tId) as any
    )?.c || 0

    // 10. Checadas del día (RRHH)
    const attendanceCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM biometric_logs
           WHERE tenant_id = ? AND action_type = 'ATTENDANCE_CHECKIN'
             AND event_timestamp >= ?`
        )
        .get(tId, todayStart) as any
    )?.c || 0

    // 11. Alertas de seguridad en auditoría
    const alertsCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM system_audit_logs
           WHERE tenant_id = ? AND severity IN ('WARN', 'SECURITY', 'ERROR')
             AND created_at >= ?`
        )
        .get(tId, todayStart) as any
    )?.c || 0

    // 12. Última actividad registrada
    const lastLog = db
      .prepare(
        `SELECT created_at as createdAt FROM system_audit_logs
         WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1`
      )
      .get(tId) as any

    companies.push({
      tenantId: t.id,
      slug: t.slug || t.id,
      companyName: t.name || 'Empresa',
      plan: t.plan || 'business',
      licenseStatus: t.licenseStatus || 'active',
      licenseExpiresAt: t.licenseExpiresAt,
      activeUsersCount: usersCount,
      activeEmployeesCount: employeesCount,
      todaySalesAmount,
      todaySalesCount,
      monthSalesAmount,
      totalStockUnits,
      activeProductionOrdersCount: prodOrdersCount,
      tanneryBatchesInProgressCount: tanneryBatchesCount,
      tanneryAvailableLeatherDm2,
      tanneryPendingApprovalsCount: pendingChemCount,
      todayAttendanceCount: attendanceCount,
      securityAlertsCount: alertsCount,
      lastActivityAt: lastLog?.createdAt || t.createdAt
    })

    globalSalesToday += todaySalesAmount
    globalSalesMonth += monthSalesAmount
    globalActiveEmployees += employeesCount
    globalFootwearInProduction += prodOrdersCount
    globalLeatherStockDm2 += tanneryAvailableLeatherDm2
    globalPendingChemicalApprovals += pendingChemCount
    globalSecurityAlerts += alertsCount
  }

  return {
    companies,
    globalSummary: {
      totalCompanies: companies.length,
      activeCompanies: companies.filter((c) => c.licenseStatus === 'active').length,
      globalSalesToday,
      globalSalesMonth,
      globalActiveEmployees,
      globalFootwearInProduction,
      globalLeatherStockDm2,
      globalPendingChemicalApprovals,
      globalSecurityAlerts
    }
  }
}
