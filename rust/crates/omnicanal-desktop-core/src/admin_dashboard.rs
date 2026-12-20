use crate::auth::require_permission;
use crate::error::DesktopError;
use crate::DesktopEngine;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantOverviewItem {
    pub tenant_id: String,
    pub slug: String,
    pub company_name: String,
    pub plan: String,
    pub license_status: String,
    pub license_expires_at: Option<String>,
    pub active_users_count: i64,
    pub active_employees_count: i64,
    pub today_sales_amount: f64,
    pub today_sales_count: i64,
    pub month_sales_amount: f64,
    pub total_stock_units: f64,
    pub active_production_orders_count: i64,
    pub tannery_batches_in_progress_count: i64,
    #[serde(rename = "tanneryAvailableLeatherDm2")]
    pub tannery_available_leather_dm2: f64,
    pub tannery_pending_approvals_count: i64,
    pub today_attendance_count: i64,
    pub security_alerts_count: i64,
    pub last_activity_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminGlobalSummary {
    pub total_companies: usize,
    pub active_companies: usize,
    pub global_sales_today: f64,
    pub global_sales_month: f64,
    pub global_active_employees: i64,
    pub global_footwear_in_production: i64,
    #[serde(rename = "globalLeatherStockDm2")]
    pub global_leather_stock_dm2: f64,
    pub global_pending_chemical_approvals: i64,
    pub global_security_alerts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminMultiTenantDashboardResult {
    pub companies: Vec<TenantOverviewItem>,
    pub global_summary: AdminGlobalSummary,
}

struct TenantMetaRow {
    id: String,
    slug: String,
    name: String,
    plan: String,
    license_status: String,
    license_expires_at: Option<String>,
    created_at: String,
}

pub fn get_overview(engine: &DesktopEngine) -> Result<AdminMultiTenantDashboardResult, DesktopError> {
    let sess = require_permission(engine, "admin_dashboard.view")?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let is_super = sess.is_super_admin || sess.role == "superadmin";
    let tenants: Vec<TenantMetaRow> = if is_super {
        let mut stmt = conn.prepare(
            "SELECT id, slug, name, plan, license_status, license_expires_at, created_at
             FROM tenants
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(TenantMetaRow {
                id: r.get(0)?,
                slug: r.get(1)?,
                name: r.get(2)?,
                plan: r.get(3)?,
                license_status: r.get(4)?,
                license_expires_at: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        list
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, slug, name, plan, license_status, license_expires_at, created_at
             FROM tenants
             WHERE id = ?1
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map(params![sess.tenant_id], |r| {
            Ok(TenantMetaRow {
                id: r.get(0)?,
                slug: r.get(1)?,
                name: r.get(2)?,
                plan: r.get(3)?,
                license_status: r.get(4)?,
                license_expires_at: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        list
    };

    let now_utc = Utc::now();
    let today_start = format!("{} 00:00:00", now_utc.format("%Y-%m-%d"));
    let month_start = format!("{}-01 00:00:00", now_utc.format("%Y-%m"));

    let mut companies = Vec::with_capacity(tenants.len());

    for t in tenants {
        let tid = &t.id;

        let active_users_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM users WHERE tenant_id = ?1 AND is_active = 1",
            params![tid],
            |r| r.get(0),
        )?;

        let active_employees_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND status = 'active'",
            params![tid],
            |r| r.get(0),
        )?;

        let (today_sales_count, today_sales_amount): (i64, f64) = conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(total_amount), 0)
             FROM sales
             WHERE tenant_id = ?1 AND status = 'paid' AND sold_at >= ?2",
            params![tid, today_start],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;

        let month_sales_amount: f64 = conn.query_row(
            "SELECT COALESCE(SUM(total_amount), 0)
             FROM sales
             WHERE tenant_id = ?1 AND status = 'paid' AND sold_at >= ?2",
            params![tid, month_start],
            |r| r.get(0),
        )?;

        let total_stock_units: f64 = conn.query_row(
            "SELECT COALESCE(SUM(quantity_on_hand), 0) FROM inventory WHERE tenant_id = ?1",
            params![tid],
            |r| r.get(0),
        )?;

        let active_production_orders_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM production_orders
             WHERE tenant_id = ?1 AND status IN ('pending', 'scheduled', 'in_production')",
            params![tid],
            |r| r.get(0),
        )?;

        let tannery_batches_in_progress_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tannery_batches
             WHERE tenant_id = ?1 AND status = 'in_progress'",
            params![tid],
            |r| r.get(0),
        )?;

        let tannery_available_leather_dm2: f64 = conn.query_row(
            "SELECT COALESCE(SUM(available_dm2), 0) FROM tannery_outputs WHERE tenant_id = ?1",
            params![tid],
            |r| r.get(0),
        )?;

        let tannery_pending_approvals_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tannery_batch_consumptions
             WHERE tenant_id = ?1 AND approval_status = 'pending_supabase_approval'",
            params![tid],
            |r| r.get(0),
        )?;

        let today_attendance_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM biometric_logs
             WHERE tenant_id = ?1 AND action_type = 'ATTENDANCE_CHECKIN'
               AND event_timestamp >= ?2",
            params![tid, today_start],
            |r| r.get(0),
        )?;

        let security_alerts_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM system_audit_logs
             WHERE tenant_id = ?1 AND severity IN ('WARN', 'SECURITY', 'ERROR')
               AND created_at >= ?2",
            params![tid, today_start],
            |r| r.get(0),
        )?;

        let last_log_at: Option<String> = conn
            .query_row(
                "SELECT created_at FROM system_audit_logs
                 WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 1",
                params![tid],
                |r| r.get(0),
            )
            .optional()?;

        companies.push(TenantOverviewItem {
            tenant_id: t.id.clone(),
            slug: if t.slug.is_empty() { t.id.clone() } else { t.slug },
            company_name: if t.name.is_empty() {
                "Empresa".to_string()
            } else {
                t.name
            },
            plan: if t.plan.is_empty() {
                "business".to_string()
            } else {
                t.plan
            },
            license_status: if t.license_status.is_empty() {
                "active".to_string()
            } else {
                t.license_status
            },
            license_expires_at: t.license_expires_at,
            active_users_count,
            active_employees_count,
            today_sales_amount,
            today_sales_count,
            month_sales_amount,
            total_stock_units,
            active_production_orders_count,
            tannery_batches_in_progress_count,
            tannery_available_leather_dm2,
            tannery_pending_approvals_count,
            today_attendance_count,
            security_alerts_count,
            last_activity_at: last_log_at.or(Some(t.created_at)),
        });
    }

    let global_summary = AdminGlobalSummary {
        total_companies: companies.len(),
        active_companies: companies
            .iter()
            .filter(|c| c.license_status == "active")
            .count(),
        global_sales_today: companies.iter().map(|c| c.today_sales_amount).sum(),
        global_sales_month: companies.iter().map(|c| c.month_sales_amount).sum(),
        global_active_employees: companies.iter().map(|c| c.active_employees_count).sum(),
        global_footwear_in_production: companies
            .iter()
            .map(|c| c.active_production_orders_count)
            .sum(),
        global_leather_stock_dm2: companies
            .iter()
            .map(|c| c.tannery_available_leather_dm2)
            .sum(),
        global_pending_chemical_approvals: companies
            .iter()
            .map(|c| c.tannery_pending_approvals_count)
            .sum(),
        global_security_alerts: companies.iter().map(|c| c.security_alerts_count).sum(),
    };

    Ok(AdminMultiTenantDashboardResult {
        companies,
        global_summary,
    })
}
