use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::passwords::hash_password;
use crate::permissions::is_valid_role;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use chrono::{Datelike, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

// ============================================================================
// DTOs de Salida (compatibles 1:1 con operations.contract.ts)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrOkResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrDepartmentRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub manager_name: Option<String>,
    pub description: Option<String>,
    pub employees_count: i64,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrEmployeeRow {
    pub id: String,
    pub tenant_id: String,
    pub employee_code: String,
    pub user_id: Option<String>,
    pub username: Option<String>,
    pub department_id: Option<String>,
    pub department_name: Option<String>,
    pub warehouse_id: Option<String>,
    pub warehouse_name: Option<String>,
    pub first_name: String,
    pub last_name: String,
    pub full_name: String,
    pub curp: Option<String>,
    pub rfc: Option<String>,
    pub nss: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub emergency_contact_name: Option<String>,
    pub emergency_contact_phone: Option<String>,
    pub position_title: String,
    pub contract_type: String,
    pub payment_period: String,
    pub base_salary: f64,
    pub daily_salary: f64,
    pub piece_rate: f64,
    pub piece_unit: Option<String>,
    pub work_schedule: Option<String>,
    pub hire_date: String,
    pub termination_date: Option<String>,
    pub bank_name: Option<String>,
    pub bank_clabe: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrIncidentRow {
    pub id: String,
    pub tenant_id: String,
    pub folio: String,
    pub employee_id: String,
    pub employee_code: Option<String>,
    pub employee_name: Option<String>,
    pub department_name: Option<String>,
    pub position_title: Option<String>,
    pub incident_type: String,
    pub start_date: String,
    pub end_date: String,
    pub days_count: f64,
    pub amount: f64,
    pub status: String,
    pub reason: String,
    pub approved_by: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HrPayrollItemLine {
    pub employee_id: String,
    pub employee_code: String,
    pub full_name: String,
    #[serde(default)]
    pub position_title: String,
    #[serde(default)]
    pub department_name: String,
    #[serde(default)]
    pub contract_type: Option<String>,
    #[serde(default)]
    pub payment_period: Option<String>,
    #[serde(default)]
    pub worked_days: f64,
    #[serde(default)]
    pub daily_salary: f64,
    #[serde(default)]
    pub base_pay: f64,
    #[serde(default)]
    pub pieces_produced: Option<f64>,
    #[serde(default)]
    pub piece_rate: Option<f64>,
    #[serde(default)]
    pub piece_unit: Option<String>,
    #[serde(default)]
    pub piecework_pay: Option<f64>,
    #[serde(default)]
    pub bonuses: f64,
    #[serde(default)]
    pub overtime_pay: f64,
    #[serde(default)]
    pub deductions: f64,
    #[serde(default)]
    pub deduction_concept: Option<String>,
    #[serde(default)]
    pub deduction_notes: Option<String>,
    #[serde(default)]
    pub net_pay: f64,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrPayrollRow {
    pub id: String,
    pub tenant_id: String,
    pub folio: String,
    pub period_label: String,
    pub period_type: String,
    pub start_date: String,
    pub end_date: String,
    pub employees_count: i64,
    pub total_perceptions: f64,
    pub total_deductions: f64,
    pub total_net: f64,
    pub status: String,
    pub items: Vec<HrPayrollItemLine>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub paid_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HrStatsSummary {
    pub active_employees: i64,
    pub on_leave_employees: i64,
    pub departments_count: i64,
    pub open_incidents: i64,
    pub weekly_payroll_estimate: f64,
    pub biometric_enrolled_count: i64,
    pub payroll_employees_count: i64,
    pub piecework_employees_count: i64,
    pub freelance_employees_count: i64,
}

// ============================================================================
// Parámetros de Entrada
// ============================================================================

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HrTenantParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveHrDepartmentParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    pub name: String,
    #[serde(default)]
    pub manager_name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HrEntityIdParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListHrEmployeesParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub department_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveHrEmployeeParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub employee_code: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub department_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub curp: Option<String>,
    #[serde(default)]
    pub rfc: Option<String>,
    #[serde(default)]
    pub nss: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub emergency_contact_name: Option<String>,
    #[serde(default)]
    pub emergency_contact_phone: Option<String>,
    #[serde(default)]
    pub position_title: Option<String>,
    #[serde(default)]
    pub contract_type: Option<String>,
    #[serde(default)]
    pub payment_period: Option<String>,
    #[serde(default)]
    pub base_salary: Option<f64>,
    #[serde(default)]
    pub daily_salary: Option<f64>,
    #[serde(default)]
    pub piece_rate: Option<f64>,
    #[serde(default)]
    pub piece_unit: Option<String>,
    #[serde(default)]
    pub work_schedule: Option<String>,
    #[serde(default)]
    pub hire_date: Option<String>,
    #[serde(default)]
    pub termination_date: Option<String>,
    #[serde(default)]
    pub bank_name: Option<String>,
    #[serde(default)]
    pub bank_clabe: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub create_system_user: Option<bool>,
    #[serde(default)]
    pub system_username: Option<String>,
    #[serde(default)]
    pub system_password: Option<String>,
    #[serde(default)]
    pub system_role: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListHrIncidentsParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub employee_id: Option<String>,
    #[serde(default)]
    pub incident_type: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveHrIncidentParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub id: Option<String>,
    pub employee_id: String,
    pub incident_type: String,
    pub start_date: String,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub days_count: Option<f64>,
    #[serde(default)]
    pub amount: Option<f64>,
    #[serde(default)]
    pub status: Option<String>,
    pub reason: String,
    #[serde(default)]
    pub approved_by: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveHrPayrollParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub id: Option<String>,
    pub period_label: String,
    pub period_type: String,
    pub start_date: String,
    pub end_date: String,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub items: Option<Vec<HrPayrollItemLine>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateHrPayrollStatusParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
    pub status: String,
}

// ============================================================================
// Helpers Internos
// ============================================================================

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn clean_upper_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_uppercase())
}

const DEPT_SELECT: &str = "SELECT d.id, d.tenant_id, d.code, d.name,
        d.manager_name, d.description, d.is_active, d.created_at, d.updated_at,
        (SELECT COUNT(*) FROM hr_employees e WHERE e.tenant_id = d.tenant_id AND e.department_id = d.id AND e.is_active = 1) AS employees_count
     FROM hr_departments d";

fn map_dept_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<HrDepartmentRow> {
    Ok(HrDepartmentRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        manager_name: r.get(4)?,
        description: r.get(5)?,
        is_active: r.get(6)?,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
        employees_count: r.get::<_, Option<i64>>(9)?.unwrap_or(0),
    })
}

const EMP_SELECT: &str = "SELECT e.id, e.tenant_id, e.employee_code,
        e.user_id, u.username,
        e.department_id, d.name,
        e.warehouse_id, w.name,
        e.first_name, e.last_name, e.full_name,
        e.curp, e.rfc, e.nss, e.phone, e.email, e.address,
        e.emergency_contact_name, e.emergency_contact_phone,
        e.position_title, e.contract_type, e.payment_period,
        e.base_salary, e.daily_salary, e.piece_rate,
        IFNULL(e.piece_unit, 'par'),
        e.work_schedule, e.hire_date, e.termination_date,
        e.bank_name, e.bank_clabe, e.status, e.notes,
        e.is_active, e.created_at, e.updated_at
     FROM hr_employees e
     LEFT JOIN hr_departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
     LEFT JOIN warehouses w ON w.id = e.warehouse_id AND w.tenant_id = e.tenant_id
     LEFT JOIN users u ON u.id = e.user_id AND u.tenant_id = e.tenant_id";

fn map_emp_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<HrEmployeeRow> {
    Ok(HrEmployeeRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        employee_code: r.get(2)?,
        user_id: r.get(3)?,
        username: r.get(4)?,
        department_id: r.get(5)?,
        department_name: r.get(6)?,
        warehouse_id: r.get(7)?,
        warehouse_name: r.get(8)?,
        first_name: r.get(9)?,
        last_name: r.get(10)?,
        full_name: r.get(11)?,
        curp: r.get(12)?,
        rfc: r.get(13)?,
        nss: r.get(14)?,
        phone: r.get(15)?,
        email: r.get(16)?,
        address: r.get(17)?,
        emergency_contact_name: r.get(18)?,
        emergency_contact_phone: r.get(19)?,
        position_title: r.get(20)?,
        contract_type: r.get(21)?,
        payment_period: r.get(22)?,
        base_salary: r.get(23)?,
        daily_salary: r.get(24)?,
        piece_rate: r.get(25)?,
        piece_unit: r.get(26)?,
        work_schedule: r.get(27)?,
        hire_date: r.get(28)?,
        termination_date: r.get(29)?,
        bank_name: r.get(30)?,
        bank_clabe: r.get(31)?,
        status: r.get(32)?,
        notes: r.get(33)?,
        is_active: r.get(34)?,
        created_at: r.get(35)?,
        updated_at: r.get(36)?,
    })
}

const INCIDENT_SELECT: &str = "SELECT i.id, i.tenant_id, i.folio, i.employee_id,
        e.employee_code, e.full_name, d.name, e.position_title,
        i.incident_type, i.start_date, i.end_date,
        i.days_count, i.amount, i.status, i.reason,
        i.approved_by, i.notes, i.created_at, i.updated_at
     FROM hr_incidents i
     JOIN hr_employees e ON e.id = i.employee_id AND e.tenant_id = i.tenant_id
     LEFT JOIN hr_departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id";

fn map_incident_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<HrIncidentRow> {
    Ok(HrIncidentRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        folio: r.get(2)?,
        employee_id: r.get(3)?,
        employee_code: r.get(4)?,
        employee_name: r.get(5)?,
        department_name: r.get(6)?,
        position_title: r.get(7)?,
        incident_type: r.get(8)?,
        start_date: r.get(9)?,
        end_date: r.get(10)?,
        days_count: r.get(11)?,
        amount: r.get(12)?,
        status: r.get(13)?,
        reason: r.get(14)?,
        approved_by: r.get(15)?,
        notes: r.get(16)?,
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

const PAYROLL_SELECT: &str = "SELECT id, tenant_id, folio, period_label,
        period_type, start_date, end_date,
        employees_count, total_perceptions,
        total_deductions, total_net,
        status, items_json, notes, created_by,
        paid_at, created_at, updated_at
     FROM hr_payrolls";

fn map_payroll_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<HrPayrollRow> {
    let items_raw: Option<String> = r.get(12)?;
    let items: Vec<HrPayrollItemLine> = items_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<HrPayrollItemLine>>(s).ok())
        .unwrap_or_default();
    Ok(HrPayrollRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        folio: r.get(2)?,
        period_label: r.get(3)?,
        period_type: r.get(4)?,
        start_date: r.get(5)?,
        end_date: r.get(6)?,
        employees_count: r.get(7)?,
        total_perceptions: r.get(8)?,
        total_deductions: r.get(9)?,
        total_net: r.get(10)?,
        status: r.get(11)?,
        items,
        notes: r.get(13)?,
        created_by: r.get(14)?,
        paid_at: r.get(15)?,
        created_at: r.get(16)?,
        updated_at: r.get(17)?,
    })
}

fn list_employees_conn(
    conn: &Connection,
    tenant_id: &str,
    department_id: Option<&str>,
    status: Option<&str>,
    q: Option<&str>,
) -> Result<Vec<HrEmployeeRow>, DesktopError> {
    let mut where_parts = vec![
        "e.tenant_id = ?1".to_string(),
        "e.is_active = 1".to_string(),
    ];
    let mut args: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(tenant_id.to_string())];

    if let Some(dept) = clean_opt(department_id) {
        args.push(rusqlite::types::Value::Text(dept));
        where_parts.push(format!("e.department_id = ?{}", args.len()));
    }
    if let Some(st) = clean_opt(status) {
        args.push(rusqlite::types::Value::Text(st));
        where_parts.push(format!("e.status = ?{}", args.len()));
    }
    if let Some(search) = clean_opt(q) {
        args.push(rusqlite::types::Value::Text(format!("%{search}%")));
        let idx = args.len();
        where_parts.push(format!(
            "(e.full_name LIKE ?{idx} OR e.employee_code LIKE ?{idx} OR IFNULL(e.position_title, '') LIKE ?{idx} OR IFNULL(e.curp, '') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "{EMP_SELECT} WHERE {} ORDER BY e.employee_code ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_emp_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn list_incidents_conn(
    conn: &Connection,
    tenant_id: &str,
    employee_id: Option<&str>,
    incident_type: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<HrIncidentRow>, DesktopError> {
    let mut where_parts = vec!["i.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(tenant_id.to_string())];

    if let Some(emp) = clean_opt(employee_id) {
        args.push(rusqlite::types::Value::Text(emp));
        where_parts.push(format!("i.employee_id = ?{}", args.len()));
    }
    if let Some(itype) = clean_opt(incident_type) {
        args.push(rusqlite::types::Value::Text(itype));
        where_parts.push(format!("i.incident_type = ?{}", args.len()));
    }
    if let Some(st) = clean_opt(status) {
        args.push(rusqlite::types::Value::Text(st));
        where_parts.push(format!("i.status = ?{}", args.len()));
    }

    let sql = format!(
        "{INCIDENT_SELECT} WHERE {} ORDER BY i.start_date DESC, i.created_at DESC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_incident_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn next_employee_code(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let mut stmt = conn.prepare("SELECT employee_code FROM hr_employees WHERE tenant_id = ?1")?;
    let rows = stmt.query_map(params![tenant_id], |r| r.get::<_, String>(0))?;
    let mut existing = Vec::new();
    let mut max_num: usize = 0;
    for item in rows {
        let code = item?;
        let digits: String = code
            .chars()
            .skip_while(|c| !c.is_ascii_digit())
            .take_while(|c| c.is_ascii_digit())
            .collect();
        if let Ok(n) = digits.parse::<usize>() {
            if n > max_num {
                max_num = n;
            }
        }
        existing.push(code.to_ascii_uppercase());
    }
    let mut n = if max_num > 0 {
        max_num + 1
    } else {
        existing.len() + 1
    };
    loop {
        let candidate = format!("EMP-{n:03}");
        if !existing.iter().any(|c| c == &candidate) {
            return Ok(candidate);
        }
        n += 1;
    }
}

fn next_incident_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_incidents WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("INC-{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM hr_incidents WHERE tenant_id = ?1 AND folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

fn next_payroll_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_payrolls WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let year = Utc::now().year();
    let mut n = count + 1;
    loop {
        let folio = format!("NOM-{year}-{n:03}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM hr_payrolls WHERE tenant_id = ?1 AND folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

// ============================================================================
// 14 Operaciones Públicas RR.HH.
// ============================================================================

pub fn departments_list(
    engine: &DesktopEngine,
    input: &HrTenantParams,
) -> Result<Vec<HrDepartmentRow>, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sql = format!(
        "{DEPT_SELECT} WHERE d.tenant_id = ?1 AND d.is_active = 1 ORDER BY d.code ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], map_dept_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn department_save(
    engine: &DesktopEngine,
    input: &SaveHrDepartmentParams,
) -> Result<HrDepartmentRow, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del departamento es obligatorio".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let code = match clean_upper_opt(input.code.as_deref()) {
        Some(c) => c,
        None => {
            let count: i64 = conn.query_row(
                "SELECT COUNT(*) FROM hr_departments WHERE tenant_id = ?1",
                params![tenant_id],
                |r| r.get(0),
            )?;
            let mut n = count + 1;
            loop {
                let cand = format!("DEP-{n:02}");
                let exists: Option<i64> = conn
                    .query_row(
                        "SELECT 1 FROM hr_departments WHERE tenant_id = ?1 AND code = ?2 LIMIT 1",
                        params![tenant_id, cand],
                        |r| r.get(0),
                    )
                    .optional()?;
                if exists.is_none() {
                    break cand;
                }
                n += 1;
            }
        }
    };

    let manager_name = clean_opt(input.manager_name.as_deref());
    let description = clean_opt(input.description.as_deref());
    let is_active = if input.is_active == Some(false) {
        0i64
    } else {
        1i64
    };

    let tx = conn.transaction()?;
    let saved_id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let changed = tx.execute(
            "UPDATE hr_departments SET
                code = ?1, name = ?2, manager_name = ?3, description = ?4,
                is_active = ?5, updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?6 AND tenant_id = ?7",
            params![
                code,
                name,
                manager_name,
                description,
                is_active,
                existing_id,
                tenant_id
            ],
        )?;
        if changed == 0 {
            return Err(DesktopError::Business(
                "Departamento no encontrado".into(),
            ));
        }
        existing_id
    } else {
        let existing_by_code: Option<String> = tx
            .query_row(
                "SELECT id FROM hr_departments WHERE tenant_id = ?1 AND code = ?2 LIMIT 1",
                params![tenant_id, code],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(found_id) = existing_by_code {
            tx.execute(
                "UPDATE hr_departments SET
                    name = ?1, manager_name = ?2, description = ?3, is_active = 1,
                    updated_at = datetime('now','utc'), version = version + 1
                 WHERE id = ?4 AND tenant_id = ?5",
                params![name, manager_name, description, found_id, tenant_id],
            )?;
            found_id
        } else {
            let new_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO hr_departments (
                    id, tenant_id, code, name, manager_name, description, is_active, created_at, updated_at, version
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, datetime('now','utc'), datetime('now','utc'), 1)",
                params![new_id, tenant_id, code, name, manager_name, description],
            )?;
            new_id
        }
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "DEPARTMENTS_SAVE",
        "hr",
        "INFO",
        Some("hr_departments"),
        Some(&saved_id),
        &format!("Departamento RR.HH. guardado: {name} ({code})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "hr:departments:save",
        &saved_id,
        "UPDATE",
        json!({ "id": saved_id, "code": code }),
    );
    tx.commit()?;

    conn.query_row(
        &format!("{DEPT_SELECT} WHERE d.tenant_id = ?1 AND d.id = ?2 LIMIT 1"),
        params![tenant_id, saved_id],
        map_dept_row,
    )
    .map_err(DesktopError::from)
}

pub fn department_delete(
    engine: &DesktopEngine,
    input: &HrEntityIdParams,
) -> Result<HrOkResult, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    conn.execute(
        "UPDATE hr_departments SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&conn, &tenant_id, "hr_departments", &input.id);
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "hr:departments:delete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_DEPARTMENTS_DELETE",
        "hr",
        "WARN",
        Some("hr_departments"),
        Some(&input.id),
        &format!("Departamento RR.HH. eliminado: {}", input.id),
        None,
        "success",
    );
    Ok(HrOkResult { ok: true })
}

pub fn employees_list(
    engine: &DesktopEngine,
    input: &ListHrEmployeesParams,
) -> Result<Vec<HrEmployeeRow>, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    list_employees_conn(
        &conn,
        &tenant_id,
        input.department_id.as_deref(),
        input.status.as_deref(),
        input.q.as_deref(),
    )
}

pub fn employee_get_by_id(
    engine: &DesktopEngine,
    input: &HrEntityIdParams,
) -> Result<Option<HrEmployeeRow>, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    conn.query_row(
        &format!("{EMP_SELECT} WHERE e.tenant_id = ?1 AND e.id = ?2 LIMIT 1"),
        params![tenant_id, input.id],
        map_emp_row,
    )
    .optional()
    .map_err(DesktopError::from)
}

pub fn employee_save(
    engine: &DesktopEngine,
    input: &SaveHrEmployeeParams,
) -> Result<HrEmployeeRow, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let first_name = input.first_name.trim().to_string();
    let last_name = input.last_name.trim().to_string();
    if first_name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del colaborador es obligatorio".into(),
        ));
    }
    let full_name = if last_name.is_empty() {
        first_name.clone()
    } else {
        format!("{first_name} {last_name}")
    };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let employee_code = match clean_upper_opt(input.employee_code.as_deref()) {
        Some(c) => c,
        None => next_employee_code(&conn, &tenant_id)?,
    };

    let warehouse_id = if let Some(wh_req) = clean_opt(input.warehouse_id.as_deref()) {
        Some(resolve_warehouse_id(&conn, &tenant_id, Some(&wh_req))?)
    } else {
        None
    };

    let contract_type = clean_opt(input.contract_type.as_deref())
        .unwrap_or_else(|| "indeterminado".to_string());
    let payment_period = clean_opt(input.payment_period.as_deref()).unwrap_or_else(|| {
        if contract_type == "destajo" {
            "destajo".to_string()
        } else {
            "semanal".to_string()
        }
    });
    let base_salary = input.base_salary.unwrap_or(0.0).max(0.0);
    let divisor = match payment_period.as_str() {
        "semanal" => 7.0,
        "quincenal" => 15.0,
        _ => 30.0,
    };
    let daily_salary = if contract_type == "destajo" && base_salary == 0.0 {
        0.0
    } else if let Some(ds) = input.daily_salary.filter(|&v| v > 0.0) {
        ds
    } else {
        round2(base_salary / divisor)
    };
    let piece_rate = input.piece_rate.unwrap_or(0.0).max(0.0);
    let piece_unit = clean_opt(input.piece_unit.as_deref()).unwrap_or_else(|| {
        if contract_type == "freelance" || contract_type == "honorarios" {
            "entregable".to_string()
        } else {
            "par".to_string()
        }
    });
    let hire_date = clean_opt(input.hire_date.as_deref())
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string());

    let position_title = clean_opt(input.position_title.as_deref())
        .unwrap_or_else(|| "Operador General".to_string());
    let work_schedule = clean_opt(input.work_schedule.as_deref())
        .unwrap_or_else(|| "L-S 09:00 - 18:00".to_string());
    let status = clean_opt(input.status.as_deref()).unwrap_or_else(|| "active".to_string());

    let department_id = clean_opt(input.department_id.as_deref());
    let curp = clean_upper_opt(input.curp.as_deref());
    let rfc = clean_upper_opt(input.rfc.as_deref());
    let nss = clean_opt(input.nss.as_deref());
    let phone = clean_opt(input.phone.as_deref());
    let email = clean_opt(input.email.as_deref());
    let address = clean_opt(input.address.as_deref());
    let emergency_contact_name = clean_opt(input.emergency_contact_name.as_deref());
    let emergency_contact_phone = clean_opt(input.emergency_contact_phone.as_deref());
    let termination_date = clean_opt(input.termination_date.as_deref());
    let bank_name = clean_opt(input.bank_name.as_deref());
    let bank_clabe = clean_opt(input.bank_clabe.as_deref());
    let notes = clean_opt(input.notes.as_deref());

    let tx = conn.transaction()?;

    let mut linked_user_id = clean_opt(input.user_id.as_deref());
    if input.create_system_user == Some(true) {
        if let Some(clean_user) = clean_opt(input.system_username.as_deref())
            .map(|u| u.to_ascii_lowercase())
        {
            let existing_user: Option<String> = tx
                .query_row(
                    "SELECT id FROM users WHERE tenant_id = ?1 AND username = ?2 LIMIT 1",
                    params![tenant_id, clean_user],
                    |r| r.get(0),
                )
                .optional()?;

            let role = clean_opt(input.system_role.as_deref())
                .filter(|r| is_valid_role(r))
                .unwrap_or_else(|| "cashier".to_string());

            if let Some(uid) = existing_user {
                if let Some(raw_pwd) = clean_opt(input.system_password.as_deref()) {
                    tx.execute(
                        "UPDATE users SET password_hash = ?1, display_name = ?2, role = ?3, updated_at = datetime('now','utc')
                         WHERE id = ?4 AND tenant_id = ?5",
                        params![hash_password(&raw_pwd), full_name, role, uid, tenant_id],
                    )?;
                }
                linked_user_id = Some(uid);
            } else {
                let new_user_id = Uuid::new_v4().to_string();
                let raw_pwd = clean_opt(input.system_password.as_deref())
                    .unwrap_or_else(|| "123456".to_string());
                tx.execute(
                    "INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, datetime('now','utc'), datetime('now','utc'))",
                    params![
                        new_user_id,
                        tenant_id,
                        clean_user,
                        hash_password(&raw_pwd),
                        full_name,
                        role
                    ],
                )?;
                linked_user_id = Some(new_user_id);
            }
        }
    }

    let saved_id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let changed = tx.execute(
            "UPDATE hr_employees SET
                employee_code = ?1, user_id = ?2, department_id = ?3, warehouse_id = ?4,
                first_name = ?5, last_name = ?6, full_name = ?7,
                curp = ?8, rfc = ?9, nss = ?10, phone = ?11, email = ?12, address = ?13,
                emergency_contact_name = ?14, emergency_contact_phone = ?15,
                position_title = ?16, contract_type = ?17, payment_period = ?18,
                base_salary = ?19, daily_salary = ?20, piece_rate = ?21, piece_unit = ?22,
                work_schedule = ?23, hire_date = ?24, termination_date = ?25,
                bank_name = ?26, bank_clabe = ?27, status = ?28, notes = ?29,
                updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?30 AND tenant_id = ?31",
            params![
                employee_code,
                linked_user_id,
                department_id,
                warehouse_id,
                first_name,
                last_name,
                full_name,
                curp,
                rfc,
                nss,
                phone,
                email,
                address,
                emergency_contact_name,
                emergency_contact_phone,
                position_title,
                contract_type,
                payment_period,
                base_salary,
                daily_salary,
                piece_rate,
                piece_unit,
                work_schedule,
                hire_date,
                termination_date,
                bank_name,
                bank_clabe,
                status,
                notes,
                existing_id,
                tenant_id
            ],
        )?;
        if changed == 0 {
            return Err(DesktopError::Business("Colaborador no encontrado".into()));
        }
        existing_id
    } else {
        let existing_by_code: Option<String> = tx
            .query_row(
                "SELECT id FROM hr_employees WHERE tenant_id = ?1 AND employee_code = ?2 LIMIT 1",
                params![tenant_id, employee_code],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(found_id) = existing_by_code {
            tx.execute(
                "UPDATE hr_employees SET
                    user_id = COALESCE(?1, user_id), department_id = ?2, warehouse_id = ?3,
                    first_name = ?4, last_name = ?5, full_name = ?6,
                    curp = ?7, rfc = ?8, nss = ?9, phone = ?10, email = ?11, address = ?12,
                    position_title = ?13, contract_type = ?14, payment_period = ?15,
                    base_salary = ?16, daily_salary = ?17, piece_rate = ?18, piece_unit = ?19,
                    work_schedule = ?20, hire_date = ?21, status = ?22, is_active = 1,
                    updated_at = datetime('now','utc'), version = version + 1
                 WHERE id = ?23 AND tenant_id = ?24",
                params![
                    linked_user_id,
                    department_id,
                    warehouse_id,
                    first_name,
                    last_name,
                    full_name,
                    curp,
                    rfc,
                    nss,
                    phone,
                    email,
                    address,
                    position_title,
                    contract_type,
                    payment_period,
                    base_salary,
                    daily_salary,
                    piece_rate,
                    piece_unit,
                    work_schedule,
                    hire_date,
                    status,
                    found_id,
                    tenant_id
                ],
            )?;
            found_id
        } else {
            let new_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO hr_employees (
                    id, tenant_id, employee_code, user_id, department_id, warehouse_id,
                    first_name, last_name, full_name, curp, rfc, nss, phone, email, address,
                    emergency_contact_name, emergency_contact_phone,
                    position_title, contract_type, payment_period,
                    base_salary, daily_salary, piece_rate, piece_unit, work_schedule,
                    hire_date, termination_date, bank_name, bank_clabe,
                    status, notes, is_active, created_at, updated_at, version
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6,
                    ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                    ?16, ?17,
                    ?18, ?19, ?20,
                    ?21, ?22, ?23, ?24, ?25,
                    ?26, ?27, ?28, ?29,
                    ?30, ?31, 1, datetime('now','utc'), datetime('now','utc'), 1
                 )",
                params![
                    new_id,
                    tenant_id,
                    employee_code,
                    linked_user_id,
                    department_id,
                    warehouse_id,
                    first_name,
                    last_name,
                    full_name,
                    curp,
                    rfc,
                    nss,
                    phone,
                    email,
                    address,
                    emergency_contact_name,
                    emergency_contact_phone,
                    position_title,
                    contract_type,
                    payment_period,
                    base_salary,
                    daily_salary,
                    piece_rate,
                    piece_unit,
                    work_schedule,
                    hire_date,
                    termination_date,
                    bank_name,
                    bank_clabe,
                    status,
                    notes
                ],
            )?;
            new_id
        }
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "EMPLOYEES_SAVE",
        "hr",
        "INFO",
        Some("hr_employees"),
        Some(&saved_id),
        &format!("Colaborador guardado: {full_name} ({employee_code})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "hr:employees:save",
        &saved_id,
        "UPDATE",
        json!({ "id": saved_id, "employeeCode": employee_code }),
    );
    tx.commit()?;

    conn.query_row(
        &format!("{EMP_SELECT} WHERE e.tenant_id = ?1 AND e.id = ?2 LIMIT 1"),
        params![tenant_id, saved_id],
        map_emp_row,
    )
    .map_err(DesktopError::from)
}

pub fn employee_delete(
    engine: &DesktopEngine,
    input: &HrEntityIdParams,
) -> Result<HrOkResult, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    conn.execute(
        "UPDATE hr_employees SET is_active = 0, status = 'terminated', updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&conn, &tenant_id, "hr_employees", &input.id);
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "hr:employees:delete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_EMPLOYEES_DELETE",
        "hr",
        "WARN",
        Some("hr_employees"),
        Some(&input.id),
        &format!("Colaborador dado de baja: {}", input.id),
        None,
        "success",
    );
    Ok(HrOkResult { ok: true })
}

pub fn incidents_list(
    engine: &DesktopEngine,
    input: &ListHrIncidentsParams,
) -> Result<Vec<HrIncidentRow>, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    list_incidents_conn(
        &conn,
        &tenant_id,
        input.employee_id.as_deref(),
        input.incident_type.as_deref(),
        input.status.as_deref(),
    )
}

pub fn incident_save(
    engine: &DesktopEngine,
    input: &SaveHrIncidentParams,
) -> Result<HrIncidentRow, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let employee_id = input.employee_id.trim().to_string();
    if employee_id.is_empty() {
        return Err(DesktopError::Business("Selecciona el colaborador".into()));
    }
    let reason = input.reason.trim().to_string();
    if reason.is_empty() {
        return Err(DesktopError::Business(
            "El motivo o concepto de la incidencia es obligatorio".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let emp_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM hr_employees WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, employee_id],
            |r| r.get(0),
        )
        .optional()?;
    if emp_exists.is_none() {
        return Err(DesktopError::Business(
            "El colaborador no pertenece a esta empresa".into(),
        ));
    }

    let end_date = clean_opt(input.end_date.as_deref())
        .unwrap_or_else(|| input.start_date.trim().to_string());
    let days_count = input.days_count.unwrap_or(1.0).max(0.0);
    let amount = input.amount.unwrap_or(0.0);
    let status = clean_opt(input.status.as_deref()).unwrap_or_else(|| "approved".to_string());
    let approved_by = clean_opt(input.approved_by.as_deref());
    let notes = clean_opt(input.notes.as_deref());

    let tx = conn.transaction()?;
    let saved_id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let changed = tx.execute(
            "UPDATE hr_incidents SET
                employee_id = ?1, incident_type = ?2, start_date = ?3, end_date = ?4,
                days_count = ?5, amount = ?6, status = ?7, reason = ?8, approved_by = ?9, notes = ?10,
                updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?11 AND tenant_id = ?12",
            params![
                employee_id,
                input.incident_type,
                input.start_date,
                end_date,
                days_count,
                amount,
                status,
                reason,
                approved_by,
                notes,
                existing_id,
                tenant_id
            ],
        )?;
        if changed == 0 {
            return Err(DesktopError::Business("Incidencia no encontrada".into()));
        }
        existing_id
    } else {
        let folio = next_incident_folio(&tx, &tenant_id)?;
        let new_id = Uuid::new_v4().to_string();
        let eff_approved = approved_by.unwrap_or_else(|| "Recursos Humanos".to_string());
        tx.execute(
            "INSERT INTO hr_incidents (
                id, tenant_id, folio, employee_id, incident_type,
                start_date, end_date, days_count, amount, status,
                reason, approved_by, notes, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                folio,
                employee_id,
                input.incident_type,
                input.start_date,
                end_date,
                days_count,
                amount,
                status,
                reason,
                eff_approved,
                notes
            ],
        )?;
        new_id
    };

    if input.incident_type == "vacation" || input.incident_type == "incapacity" {
        tx.execute(
            "UPDATE hr_employees SET status = 'on_leave', updated_at = datetime('now','utc')
             WHERE id = ?1 AND tenant_id = ?2",
            params![employee_id, tenant_id],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "INCIDENTS_SAVE",
        "hr",
        "INFO",
        Some("hr_incidents"),
        Some(&saved_id),
        &format!("Incidencia RR.HH. guardada: {} ({})", input.incident_type, saved_id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "hr:incidents:save",
        &saved_id,
        "UPDATE",
        json!({ "id": saved_id, "employeeId": employee_id }),
    );
    tx.commit()?;

    conn.query_row(
        &format!("{INCIDENT_SELECT} WHERE i.tenant_id = ?1 AND i.id = ?2 LIMIT 1"),
        params![tenant_id, saved_id],
        map_incident_row,
    )
    .map_err(DesktopError::from)
}

pub fn incident_delete(
    engine: &DesktopEngine,
    input: &HrEntityIdParams,
) -> Result<HrOkResult, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    conn.execute(
        "DELETE FROM hr_incidents WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&conn, &tenant_id, "hr_incidents", &input.id);
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "hr:incidents:delete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_INCIDENTS_DELETE",
        "hr",
        "WARN",
        Some("hr_incidents"),
        Some(&input.id),
        &format!("Incidencia RR.HH. eliminada: {}", input.id),
        None,
        "success",
    );
    Ok(HrOkResult { ok: true })
}

pub fn payrolls_list(
    engine: &DesktopEngine,
    input: &HrTenantParams,
) -> Result<Vec<HrPayrollRow>, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sql = format!(
        "{PAYROLL_SELECT} WHERE tenant_id = ?1 ORDER BY start_date DESC, created_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], map_payroll_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn payroll_save(
    engine: &DesktopEngine,
    input: &SaveHrPayrollParams,
) -> Result<HrPayrollRow, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let period_label = input.period_label.trim().to_string();
    if period_label.is_empty() {
        return Err(DesktopError::Business(
            "La etiqueta del periodo de nómina es obligatoria".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut items = input.items.clone().unwrap_or_default();
    if items.is_empty() {
        let employees: Vec<HrEmployeeRow> =
            list_employees_conn(&conn, &tenant_id, None, None, None)?
                .into_iter()
                .filter(|e| e.status != "terminated")
                .collect();
        let incidents = list_incidents_conn(&conn, &tenant_id, None, None, None)?;
        let default_days = match input.period_type.as_str() {
            "semanal" => 7.0,
            "quincenal" => 15.0,
            _ => 30.0,
        };

        items = employees
            .into_iter()
            .map(|emp| {
                let emp_incidents: Vec<&HrIncidentRow> = incidents
                    .iter()
                    .filter(|inc| {
                        inc.employee_id == emp.id
                            && inc.status != "rejected"
                            && inc.start_date.as_str() >= input.start_date.as_str()
                            && inc.start_date.as_str() <= input.end_date.as_str()
                    })
                    .collect();

                let absence_days: f64 = emp_incidents
                    .iter()
                    .filter(|i| i.incident_type == "absence")
                    .map(|i| i.days_count)
                    .sum();
                let worked_days = if emp.contract_type == "destajo" {
                    0.0
                } else {
                    (default_days - absence_days).max(0.0)
                };

                let base_pay = if emp.contract_type == "freelance"
                    || emp.contract_type == "honorarios"
                    || emp.contract_type == "destajo"
                {
                    round2(emp.base_salary)
                } else {
                    round2(worked_days * emp.daily_salary)
                };

                let piecework_incidents: Vec<&&HrIncidentRow> = emp_incidents
                    .iter()
                    .filter(|i| {
                        i.incident_type == "piecework" || i.incident_type == "freelance_fee"
                    })
                    .collect();
                let pieces_produced: f64 = piecework_incidents.iter().map(|i| i.days_count).sum();
                let piece_rate = emp.piece_rate;
                let piecework_pay = round2(
                    piecework_incidents
                        .iter()
                        .map(|i| {
                            if i.amount > 0.0 {
                                i.amount
                            } else {
                                i.days_count * piece_rate
                            }
                        })
                        .sum(),
                );

                let bonuses: f64 = emp_incidents
                    .iter()
                    .filter(|i| i.incident_type == "bonus")
                    .map(|i| i.amount)
                    .sum();
                let overtime_pay: f64 = emp_incidents
                    .iter()
                    .filter(|i| i.incident_type == "overtime")
                    .map(|i| i.amount)
                    .sum();
                let deduction_incs: Vec<&&HrIncidentRow> = emp_incidents
                    .iter()
                    .filter(|i| i.incident_type == "deduction" || i.incident_type == "absence")
                    .collect();
                let deductions = round2(
                    deduction_incs
                        .iter()
                        .map(|i| {
                            if i.incident_type == "absence" && emp.contract_type != "destajo" {
                                i.days_count * emp.daily_salary
                            } else {
                                i.amount
                            }
                        })
                        .sum(),
                );
                let deduction_concept = if deduction_incs.is_empty() {
                    String::new()
                } else {
                    deduction_incs
                        .iter()
                        .filter_map(|i| {
                            let r = i.reason.trim();
                            if !r.is_empty() {
                                Some(r.to_string())
                            } else if i.incident_type == "absence" {
                                Some("Falta / Retardo LFT".to_string())
                            } else {
                                Some("Descuento".to_string())
                            }
                        })
                        .collect::<Vec<_>>()
                        .join(", ")
                };
                let net_pay = round2(base_pay + piecework_pay + bonuses + overtime_pay - deductions)
                    .max(0.0);

                HrPayrollItemLine {
                    employee_id: emp.id,
                    employee_code: emp.employee_code,
                    full_name: emp.full_name,
                    position_title: emp.position_title,
                    department_name: emp
                        .department_name
                        .unwrap_or_else(|| "General".to_string()),
                    contract_type: Some(emp.contract_type),
                    payment_period: Some(emp.payment_period),
                    worked_days,
                    daily_salary: emp.daily_salary,
                    base_pay,
                    pieces_produced: Some(pieces_produced),
                    piece_rate: Some(piece_rate),
                    piece_unit: Some(emp.piece_unit.unwrap_or_else(|| "par".to_string())),
                    piecework_pay: Some(piecework_pay),
                    bonuses,
                    overtime_pay,
                    deductions,
                    deduction_concept: Some(deduction_concept),
                    deduction_notes: None,
                    net_pay,
                    notes: None,
                }
            })
            .collect();
    }

    let total_perceptions = round2(
        items
            .iter()
            .map(|l| l.base_pay + l.piecework_pay.unwrap_or(0.0) + l.bonuses + l.overtime_pay)
            .sum(),
    );
    let total_deductions = round2(items.iter().map(|l| l.deductions).sum());
    let total_net = round2(items.iter().map(|l| l.net_pay).sum());
    let items_json = serde_json::to_string(&items)?;
    let employees_count = items.len() as i64;
    let notes = clean_opt(input.notes.as_deref());

    let tx = conn.transaction()?;
    let saved_id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let changed = tx.execute(
            "UPDATE hr_payrolls SET
                period_label = ?1, period_type = ?2, start_date = ?3, end_date = ?4,
                employees_count = ?5, total_perceptions = ?6, total_deductions = ?7, total_net = ?8,
                items_json = ?9, notes = ?10, updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?11 AND tenant_id = ?12",
            params![
                period_label,
                input.period_type,
                input.start_date,
                input.end_date,
                employees_count,
                total_perceptions,
                total_deductions,
                total_net,
                items_json,
                notes,
                existing_id,
                tenant_id
            ],
        )?;
        if changed == 0 {
            return Err(DesktopError::Business(
                "Periodo de nómina no encontrado".into(),
            ));
        }
        existing_id
    } else {
        let folio = next_payroll_folio(&tx, &tenant_id)?;
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO hr_payrolls (
                id, tenant_id, folio, period_label, period_type, start_date, end_date,
                employees_count, total_perceptions, total_deductions, total_net,
                status, items_json, notes, created_by, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'open', ?12, ?13, 'Recursos Humanos', datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                folio,
                period_label,
                input.period_type,
                input.start_date,
                input.end_date,
                employees_count,
                total_perceptions,
                total_deductions,
                total_net,
                items_json,
                notes
            ],
        )?;
        new_id
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "PAYROLLS_SAVE",
        "hr",
        "INFO",
        Some("hr_payrolls"),
        Some(&saved_id),
        &format!("Nómina RR.HH. guardada: {period_label}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "hr:payrolls:save",
        &saved_id,
        "UPDATE",
        json!({ "id": saved_id, "periodLabel": period_label }),
    );
    tx.commit()?;

    conn.query_row(
        &format!("{PAYROLL_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
        params![tenant_id, saved_id],
        map_payroll_row,
    )
    .map_err(DesktopError::from)
}

pub fn payroll_update_status(
    engine: &DesktopEngine,
    input: &UpdateHrPayrollStatusParams,
) -> Result<HrPayrollRow, DesktopError> {
    let sess = require_permission(engine, "hr.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let status = input.status.trim().to_string();
    if !matches!(status.as_str(), "open" | "closed" | "paid" | "cancelled") {
        return Err(DesktopError::Business("Estado de nómina inválido".into()));
    }

    let paid_at = if status == "paid" {
        Some(Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
    } else {
        None
    };

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let changed = conn.execute(
        "UPDATE hr_payrolls SET
            status = ?1, paid_at = COALESCE(?2, paid_at),
            updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?3 AND id = ?4",
        params![status, paid_at, tenant_id, input.id],
    )?;
    if changed == 0 {
        return Err(DesktopError::Business(
            "Periodo de nómina no encontrado".into(),
        ));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "PAYROLLS_UPDATESTATUS",
        "hr",
        "INFO",
        Some("hr_payrolls"),
        Some(&input.id),
        &format!("Estado de nómina actualizado a {status}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "hr:payrolls:updateStatus",
        &input.id,
        "UPDATE",
        json!({ "id": input.id, "status": status }),
    );

    conn.query_row(
        &format!("{PAYROLL_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
        params![tenant_id, input.id],
        map_payroll_row,
    )
    .map_err(DesktopError::from)
}

pub fn stats(
    engine: &DesktopEngine,
    input: &HrTenantParams,
) -> Result<HrStatsSummary, DesktopError> {
    let _ = require_permission(engine, "hr.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let active_employees: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status = 'active'",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let on_leave_employees: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status = 'on_leave'",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let departments_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_departments WHERE tenant_id = ?1 AND is_active = 1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let open_incidents: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_incidents WHERE tenant_id = ?1 AND status IN ('pending','approved')",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let weekly_salary_sum: f64 = conn.query_row(
        "SELECT IFNULL(SUM(daily_salary * 7), 0) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status IN ('active','on_leave')",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let biometric_enrolled_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM biometric_profiles WHERE tenant_id = ?1 AND is_active = 1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let payroll_employees_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('indeterminado','temporal','prueba')",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let piecework_employees_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('destajo','mixto')",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let freelance_employees_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM hr_employees WHERE tenant_id = ?1 AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('freelance','honorarios')",
        params![tenant_id],
        |r| r.get(0),
    )?;

    Ok(HrStatsSummary {
        active_employees,
        on_leave_employees,
        departments_count,
        open_incidents,
        weekly_payroll_estimate: round2(weekly_salary_sum),
        biometric_enrolled_count,
        payroll_employees_count,
        piecework_employees_count,
        freelance_employees_count,
    })
}
