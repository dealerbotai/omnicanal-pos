use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupplierRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub contact_name: Option<String>,
    pub tax_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub website: Option<String>,
    pub notes: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListSuppliersParams {
    pub tenant_id: Option<String>,
    pub q: Option<String>,
    pub include_inactive: Option<bool>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetSupplierByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSupplierParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub name: String,
    pub contact_name: Option<String>,
    pub tax_id: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub website: Option<String>,
    pub notes: Option<String>,
    pub is_active: Option<bool>,
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

const SUPPLIER_SELECT: &str = "SELECT s.id, s.tenant_id, IFNULL(s.code, ''), s.name,
        s.contact_name, s.tax_id, s.email, s.phone, s.address, s.city,
        s.website, s.notes, s.is_active, s.created_at, s.updated_at
     FROM suppliers s";

fn map_supplier_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<SupplierRow> {
    Ok(SupplierRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        contact_name: r.get(4)?,
        tax_id: r.get(5)?,
        email: r.get(6)?,
        phone: r.get(7)?,
        address: r.get(8)?,
        city: r.get(9)?,
        website: r.get(10)?,
        notes: r.get(11)?,
        is_active: r.get(12)?,
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
    })
}

fn next_supplier_code(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM suppliers WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let code = format!("PRV{n:05}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM suppliers WHERE tenant_id = ?1 AND code = ?2 LIMIT 1",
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

pub fn list(
    engine: &DesktopEngine,
    input: &ListSuppliersParams,
) -> Result<Vec<SupplierRow>, DesktopError> {
    let _ = require_permission(engine, "suppliers.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(100).clamp(1, 300);
    let offset = input.offset.unwrap_or(0).max(0);
    let include_inactive = input.include_inactive.unwrap_or(false);
    let q = input.q.as_deref().unwrap_or("").trim();
    let like = format!("%{q}%");

    let mut where_parts = vec!["s.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];
    if !include_inactive {
        where_parts.push("s.is_active = 1".to_string());
    }
    if !q.is_empty() {
        args.push(rusqlite::types::Value::Text(like));
        let idx = args.len();
        where_parts.push(format!(
            "(s.name LIKE ?{idx} OR IFNULL(s.contact_name,'') LIKE ?{idx} OR IFNULL(s.email,'') LIKE ?{idx} OR IFNULL(s.phone,'') LIKE ?{idx} OR IFNULL(s.tax_id,'') LIKE ?{idx})"
        ));
    }
    args.push(rusqlite::types::Value::Integer(limit));
    let lim_idx = args.len();
    args.push(rusqlite::types::Value::Integer(offset));
    let off_idx = args.len();

    let sql = format!(
        "{SUPPLIER_SELECT} WHERE {} ORDER BY s.name ASC LIMIT ?{lim_idx} OFFSET ?{off_idx}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_supplier_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetSupplierByIdParams,
) -> Result<Option<SupplierRow>, DesktopError> {
    let _ = require_permission(engine, "suppliers.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let row = conn
        .query_row(
            &format!("{SUPPLIER_SELECT} WHERE s.tenant_id = ?1 AND s.id = ?2 LIMIT 1"),
            params![tenant_id, input.id],
            map_supplier_row,
        )
        .optional()?;
    Ok(row)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SaveSupplierParams,
) -> Result<SupplierRow, DesktopError> {
    let sess = require_permission(engine, "suppliers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del proveedor es obligatorio".into(),
        ));
    }
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let sup_id = if let Some(existing_id) = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let exists: Option<String> = tx
            .query_row(
                "SELECT id FROM suppliers WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, existing_id],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(DesktopError::Business("Proveedor no encontrado".into()));
        }
        tx.execute(
            "UPDATE suppliers
             SET name = ?1, contact_name = ?2, tax_id = ?3, email = ?4, phone = ?5,
                 address = ?6, city = ?7, website = ?8, notes = ?9, is_active = ?10,
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?11 AND tenant_id = ?12",
            params![
                name,
                clean_opt(input.contact_name.as_deref()),
                clean_opt(input.tax_id.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.address.as_deref()),
                clean_opt(input.city.as_deref()),
                clean_opt(input.website.as_deref()),
                clean_opt(input.notes.as_deref()),
                is_active,
                existing_id,
                tenant_id,
            ],
        )?;
        existing_id.to_string()
    } else {
        let new_id = Uuid::new_v4().to_string();
        let code = next_supplier_code(&tx, &tenant_id)?;
        tx.execute(
            "INSERT INTO suppliers (
                id, tenant_id, code, name, contact_name, tax_id, email, phone, address, city,
                website, notes, is_active, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                code,
                name,
                clean_opt(input.contact_name.as_deref()),
                clean_opt(input.tax_id.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.address.as_deref()),
                clean_opt(input.city.as_deref()),
                clean_opt(input.website.as_deref()),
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
        "suppliers",
        "INFO",
        Some("suppliers"),
        Some(&sup_id),
        &format!("Proveedor guardado: {name}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "suppliers:save",
        &sup_id,
        "UPDATE",
        json!({ "id": sup_id, "name": name }),
    );
    tx.commit()?;

    conn.query_row(
        &format!("{SUPPLIER_SELECT} WHERE s.tenant_id = ?1 AND s.id = ?2 LIMIT 1"),
        params![tenant_id, sup_id],
        map_supplier_row,
    )
    .map_err(DesktopError::from)
}

pub fn remove(
    engine: &DesktopEngine,
    input: &GetSupplierByIdParams,
) -> Result<Value, DesktopError> {
    let sess = require_permission(engine, "suppliers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let changes = conn.execute(
        "UPDATE suppliers SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business("Proveedor no encontrado".into()));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_REMOVE",
        "suppliers",
        "WARN",
        Some("suppliers"),
        Some(&input.id),
        &format!("Proveedor desactivado: {}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "suppliers:remove",
        &input.id,
        "UPDATE",
        json!({ "id": input.id }),
    );
    Ok(json!({ "ok": true, "id": input.id }))
}
