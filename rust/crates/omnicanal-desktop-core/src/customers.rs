use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerCreditConfigDto {
    pub credit_terms: Vec<i64>,
    pub default_credit_days: i64,
    pub general_discount_percent: f64,
    pub wholesale_discount_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerRow {
    pub id: String,
    pub tenant_id: String,
    pub code: Option<String>,
    pub name: String,
    #[serde(rename = "type")]
    pub customer_type: String,
    pub customer_tier: String,
    pub discount_percent: f64,
    pub tax_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub credit_limit: f64,
    pub credit_days: i64,
    pub notes: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
    pub credit_balance: f64,
    pub open_credit_sales: i64,
    pub total_sales: f64,
    pub sales_count: i64,
    pub available_credit: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerRecentSaleSummary {
    pub id: String,
    pub sale_number: String,
    pub status: String,
    pub payment_method: Option<String>,
    pub subtotal: f64,
    pub discount_percent: f64,
    pub discount_amount: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub is_credit: i64,
    pub credit_days: i64,
    pub due_at: Option<String>,
    pub paid_amount: f64,
    pub balance_due: f64,
    pub sold_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerDetail {
    #[serde(flatten)]
    pub customer: CustomerRow,
    pub recent_sales: Vec<CustomerRecentSaleSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListCustomersParams {
    pub tenant_id: Option<String>,
    pub q: Option<String>,
    pub customer_tier: Option<String>,
    pub include_inactive: Option<bool>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetCustomerByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCustomerParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: Option<String>,
    pub name: String,
    #[serde(rename = "type")]
    pub customer_type: Option<String>,
    pub customer_tier: Option<String>,
    pub discount_percent: Option<f64>,
    pub tax_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub credit_limit: Option<f64>,
    pub credit_days: Option<i64>,
    pub notes: Option<String>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCreditConfigParams {
    pub tenant_id: Option<String>,
    pub credit_terms: Vec<i64>,
    pub default_credit_days: Option<i64>,
    pub general_discount_percent: Option<f64>,
    pub wholesale_discount_percent: Option<f64>,
}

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

const CUSTOMER_SELECT: &str = "SELECT c.id, c.tenant_id, c.code, c.name, c.type,
        IFNULL(c.customer_tier, 'general'),
        IFNULL(c.discount_percent, 0),
        c.tax_id, c.email, c.phone, c.address, c.city,
        IFNULL(c.credit_limit, 0),
        IFNULL(c.credit_days, 0),
        c.notes, c.is_active, c.created_at, c.updated_at,
        COALESCE((SELECT ROUND(SUM(s.balance_due), 2) FROM sales s WHERE s.tenant_id = c.tenant_id AND s.customer_id = c.id AND s.status IN ('open','partial')), 0),
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.tenant_id = c.tenant_id AND s.customer_id = c.id AND s.status IN ('open','partial')), 0),
        COALESCE((SELECT ROUND(SUM(s.total_amount), 2) FROM sales s WHERE s.tenant_id = c.tenant_id AND s.customer_id = c.id AND s.status IN ('paid','open','partial')), 0),
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.tenant_id = c.tenant_id AND s.customer_id = c.id AND s.status IN ('paid','open','partial')), 0)
     FROM customers c";

fn map_customer_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CustomerRow> {
    let credit_limit: f64 = r.get(12)?;
    let credit_balance: f64 = r.get(18)?;
    let available_credit = round2((credit_limit - credit_balance).max(0.0));
    Ok(CustomerRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        customer_type: r.get(4)?,
        customer_tier: r.get(5)?,
        discount_percent: r.get(6)?,
        tax_id: r.get(7)?,
        email: r.get(8)?,
        phone: r.get(9)?,
        address: r.get(10)?,
        city: r.get(11)?,
        credit_limit,
        credit_days: r.get(13)?,
        notes: r.get(14)?,
        is_active: r.get(15)?,
        created_at: r.get(16)?,
        updated_at: r.get(17)?,
        credit_balance,
        open_credit_sales: r.get(19)?,
        total_sales: r.get(20)?,
        sales_count: r.get(21)?,
        available_credit,
    })
}

fn next_customer_code(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM customers WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let code = format!("{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM customers WHERE tenant_id = ?1 AND code = ?2 LIMIT 1",
                params![tenant_id, code],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(code);
        }
        n += 1;
    }
}

fn get_customer_detail_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<CustomerDetail>, DesktopError> {
    let row = conn
        .query_row(
            &format!("{CUSTOMER_SELECT} WHERE c.tenant_id = ?1 AND c.id = ?2 LIMIT 1"),
            params![tenant_id, id],
            map_customer_row,
        )
        .optional()?;
    let Some(customer) = row else {
        return Ok(None);
    };

    let mut stmt = conn.prepare(
        "SELECT s.id, s.sale_number, s.status, s.payment_method,
                s.subtotal, IFNULL(s.discount_percent, 0), s.discount_amount,
                s.tax_amount, s.total_amount, IFNULL(s.is_credit, 0),
                IFNULL(s.credit_days, 0), s.due_at,
                IFNULL(s.paid_amount, s.total_amount), IFNULL(s.balance_due, 0),
                s.sold_at
         FROM sales s
         WHERE s.tenant_id = ?1 AND s.customer_id = ?2
         ORDER BY s.sold_at DESC
         LIMIT 30",
    )?;
    let rows = stmt.query_map(params![tenant_id, id], |r| {
        Ok(CustomerRecentSaleSummary {
            id: r.get(0)?,
            sale_number: r.get(1)?,
            status: r.get(2)?,
            payment_method: r.get(3)?,
            subtotal: r.get(4)?,
            discount_percent: r.get(5)?,
            discount_amount: r.get(6)?,
            tax_amount: r.get(7)?,
            total_amount: r.get(8)?,
            is_credit: r.get(9)?,
            credit_days: r.get(10)?,
            due_at: r.get(11)?,
            paid_amount: r.get(12)?,
            balance_due: r.get(13)?,
            sold_at: r.get(14)?,
        })
    })?;
    let mut recent_sales = Vec::new();
    for item in rows {
        recent_sales.push(item?);
    }

    Ok(Some(CustomerDetail {
        customer,
        recent_sales,
    }))
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListCustomersParams,
) -> Result<Vec<CustomerRow>, DesktopError> {
    let _ = require_permission(engine, "customers.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(150).clamp(1, 300);
    let offset = input.offset.unwrap_or(0).max(0);
    let include_inactive = input.include_inactive.unwrap_or(false);
    let tier = input
        .customer_tier
        .as_deref()
        .filter(|&t| t == "general" || t == "wholesale");
    let q = input.q.as_deref().unwrap_or("").trim();
    let like = format!("%{q}%");

    let mut where_parts = vec!["c.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];
    if !include_inactive {
        where_parts.push("c.is_active = 1".to_string());
    }
    if let Some(t) = tier {
        args.push(rusqlite::types::Value::Text(t.to_string()));
        where_parts.push(format!("IFNULL(c.customer_tier, 'general') = ?{}", args.len()));
    }
    if !q.is_empty() {
        args.push(rusqlite::types::Value::Text(like));
        let idx = args.len();
        where_parts.push(format!(
            "(c.name LIKE ?{idx} OR IFNULL(c.email,'') LIKE ?{idx} OR IFNULL(c.phone,'') LIKE ?{idx} OR IFNULL(c.tax_id,'') LIKE ?{idx} OR IFNULL(c.code,'') LIKE ?{idx})"
        ));
    }
    args.push(rusqlite::types::Value::Integer(limit));
    let lim_idx = args.len();
    args.push(rusqlite::types::Value::Integer(offset));
    let off_idx = args.len();

    let sql = format!(
        "{CUSTOMER_SELECT} WHERE {}
         ORDER BY CASE WHEN c.code = '0001' THEN 0 ELSE 1 END ASC, c.name ASC
         LIMIT ?{lim_idx} OFFSET ?{off_idx}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_customer_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetCustomerByIdParams,
) -> Result<Option<CustomerDetail>, DesktopError> {
    let _ = require_permission(engine, "customers.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_customer_detail_conn(&conn, &tenant_id, &input.id)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SaveCustomerParams,
) -> Result<CustomerDetail, DesktopError> {
    let sess = require_permission(engine, "customers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del cliente es obligatorio".into(),
        ));
    }

    let ctype = if input.customer_type.as_deref() == Some("business") {
        "business"
    } else {
        "individual"
    };
    let tier = if input.customer_tier.as_deref() == Some("wholesale") {
        "wholesale"
    } else {
        "general"
    };
    let discount_percent = round2(input.discount_percent.unwrap_or(0.0).clamp(0.0, 100.0));
    let credit_limit = round2(input.credit_limit.unwrap_or(0.0).max(0.0));
    let credit_days = input.credit_days.unwrap_or(0).max(0);
    let custom_code = clean_opt(input.code.as_deref());
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let customer_id = if let Some(existing_id) = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let existing_code: Option<Option<String>> = tx
            .query_row(
                "SELECT code FROM customers WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, existing_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(prev_code) = existing_code else {
            return Err(DesktopError::Business("Cliente no encontrado".into()));
        };
        let code = match custom_code.or(prev_code) {
            Some(c) if !c.is_empty() => c,
            _ => next_customer_code(&tx, &tenant_id)?,
        };
        tx.execute(
            "UPDATE customers
             SET code = ?1, name = ?2, type = ?3, customer_tier = ?4, discount_percent = ?5,
                 tax_id = ?6, email = ?7, phone = ?8, address = ?9, city = ?10,
                 credit_limit = ?11, credit_days = ?12, notes = ?13, is_active = ?14,
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?15 AND tenant_id = ?16",
            params![
                code,
                name,
                ctype,
                tier,
                discount_percent,
                clean_opt(input.tax_id.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.address.as_deref()),
                clean_opt(input.city.as_deref()),
                credit_limit,
                credit_days,
                clean_opt(input.notes.as_deref()),
                is_active,
                existing_id,
                tenant_id,
            ],
        )?;
        existing_id.to_string()
    } else {
        let new_id = Uuid::new_v4().to_string();
        let code = match custom_code {
            Some(c) => c,
            None => next_customer_code(&tx, &tenant_id)?,
        };
        tx.execute(
            "INSERT INTO customers (
                id, tenant_id, code, name, type, customer_tier, discount_percent,
                tax_id, email, phone, address, city, credit_limit, credit_days, notes, is_active,
                created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                code,
                name,
                ctype,
                tier,
                discount_percent,
                clean_opt(input.tax_id.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.address.as_deref()),
                clean_opt(input.city.as_deref()),
                credit_limit,
                credit_days,
                clean_opt(input.notes.as_deref()),
                is_active,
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
        "SAVE",
        "customers",
        "INFO",
        Some("customers"),
        Some(&customer_id),
        &format!("Cliente guardado: {name}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "customers:save",
        &customer_id,
        "UPDATE",
        json!({ "id": customer_id, "name": name }),
    );
    tx.commit()?;

    get_customer_detail_conn(&conn, &tenant_id, &customer_id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar el cliente".into()))
}

pub fn remove(
    engine: &DesktopEngine,
    input: &GetCustomerByIdParams,
) -> Result<Value, DesktopError> {
    let sess = require_permission(engine, "customers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let changes = conn.execute(
        "UPDATE customers SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business("Cliente no encontrado".into()));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_REMOVE",
        "customers",
        "WARN",
        Some("customers"),
        Some(&input.id),
        &format!("Cliente desactivado: {}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "customers:remove",
        &input.id,
        "UPDATE",
        json!({ "id": input.id }),
    );
    Ok(json!({ "ok": true, "id": input.id }))
}

fn read_tenant_settings_obj(conn: &Connection, tenant_id: &str) -> Result<Value, DesktopError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT settings FROM tenants WHERE id = ?1 LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    if let Some(txt) = raw {
        if let Ok(v @ Value::Object(_)) = serde_json::from_str::<Value>(&txt) {
            return Ok(v);
        }
    }
    Ok(json!({}))
}

pub fn get_credit_config(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<CustomerCreditConfigDto, DesktopError> {
    let _ = require_permission(engine, "customers.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let settings = read_tenant_settings_obj(&conn, &tenant_id)?;
    let cfg = settings.get("creditConfig").and_then(|v| v.as_object());

    let mut terms_set = BTreeSet::new();
    if let Some(arr) = cfg.and_then(|c| c.get("creditTerms")).and_then(|v| v.as_array()) {
        for v in arr {
            if let Some(n) = v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)) {
                if (1..=365).contains(&n) {
                    terms_set.insert(n);
                }
            }
        }
    }
    if terms_set.is_empty() {
        for d in [7, 15, 30, 45, 60, 90] {
            terms_set.insert(d);
        }
    }
    let credit_terms: Vec<i64> = terms_set.into_iter().collect();

    let requested_default = cfg
        .and_then(|c| c.get("defaultCreditDays"))
        .and_then(|v| v.as_i64());
    let default_credit_days = requested_default
        .filter(|d| credit_terms.contains(d))
        .unwrap_or_else(|| {
            if credit_terms.contains(&30) {
                30
            } else {
                credit_terms[0]
            }
        });

    let general_discount_percent = cfg
        .and_then(|c| c.get("generalDiscountPercent"))
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0)
        .clamp(0.0, 100.0);
    let wholesale_discount_percent = cfg
        .and_then(|c| c.get("wholesaleDiscountPercent"))
        .and_then(|v| v.as_f64())
        .unwrap_or(10.0)
        .clamp(0.0, 100.0);

    Ok(CustomerCreditConfigDto {
        credit_terms,
        default_credit_days,
        general_discount_percent: round2(general_discount_percent),
        wholesale_discount_percent: round2(wholesale_discount_percent),
    })
}

pub fn save_credit_config(
    engine: &DesktopEngine,
    input: &SaveCreditConfigParams,
) -> Result<CustomerCreditConfigDto, DesktopError> {
    let sess = require_permission(engine, "customers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let mut terms_set = BTreeSet::new();
    for &n in &input.credit_terms {
        if (1..=365).contains(&n) {
            terms_set.insert(n);
        }
    }
    if terms_set.is_empty() {
        return Err(DesktopError::Business(
            "Debes configurar al menos un plazo de crédito en días (ej. 15, 30, 60).".into(),
        ));
    }
    let credit_terms: Vec<i64> = terms_set.into_iter().collect();
    let default_credit_days = input
        .default_credit_days
        .filter(|d| credit_terms.contains(d))
        .unwrap_or(credit_terms[0]);
    let general_discount_percent = round2(input.general_discount_percent.unwrap_or(0.0).clamp(0.0, 100.0));
    let wholesale_discount_percent = round2(input.wholesale_discount_percent.unwrap_or(10.0).clamp(0.0, 100.0));

    let dto = CustomerCreditConfigDto {
        credit_terms,
        default_credit_days,
        general_discount_percent,
        wholesale_discount_percent,
    };

    {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let mut settings = read_tenant_settings_obj(&conn, &tenant_id)?;
        if let Some(obj) = settings.as_object_mut() {
            obj.insert("creditConfig".into(), serde_json::to_value(&dto)?);
        }
        conn.execute(
            "UPDATE tenants SET settings = ?1, updated_at = datetime('now','utc') WHERE id = ?2",
            params![settings.to_string(), tenant_id],
        )?;

        record_audit_log_conn(
            &conn,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "CREDITCONFIG_SAVE",
            "customers",
            "INFO",
            Some("tenants"),
            Some(&tenant_id),
            "Configuración de crédito y descuentos actualizada",
            None,
            "success",
        );
        enqueue_sync_queue_conn(
            &conn,
            &tenant_id,
            "customers:saveCreditConfig",
            &tenant_id,
            "UPDATE",
            json!({ "tenantId": tenant_id }),
        );
    }

    Ok(dto)
}
