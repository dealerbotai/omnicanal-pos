use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarehouseRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub role_type: String,
    pub is_default: i64,
    pub is_active: i64,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub skus: i64,
    pub units: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListWarehousesParams {
    pub tenant_id: Option<String>,
    pub include_inactive: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveWarehouseParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: String,
    pub name: String,
    pub role_type: String,
    pub is_default: Option<bool>,
    pub is_active: Option<bool>,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListWarehousesParams,
) -> Result<Vec<WarehouseRow>, DesktopError> {
    let _ = require_permission(engine, "warehouses.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let include_inactive = input.include_inactive.unwrap_or(false);

    let where_clause = if include_inactive {
        "w.tenant_id = ?1"
    } else {
        "w.tenant_id = ?1 AND w.is_active = 1"
    };

    let sql = format!(
        "SELECT w.id, w.tenant_id, w.code, w.name, w.role_type,
                w.is_default, w.is_active, w.address, w.phone, w.email,
                w.created_at, w.updated_at,
                IFNULL(inv.skus, 0), IFNULL(inv.units, 0)
         FROM warehouses w
         LEFT JOIN (
             SELECT warehouse_id, COUNT(*) AS skus, IFNULL(SUM(quantity_on_hand), 0) AS units
             FROM inventory
             WHERE tenant_id = ?1
             GROUP BY warehouse_id
         ) inv ON inv.warehouse_id = w.id
         WHERE {where_clause}
         ORDER BY w.is_default DESC, w.name ASC"
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        Ok(WarehouseRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            code: r.get(2)?,
            name: r.get(3)?,
            role_type: r.get(4)?,
            is_default: r.get(5)?,
            is_active: r.get(6)?,
            address: r.get(7)?,
            phone: r.get(8)?,
            email: r.get(9)?,
            created_at: r.get(10)?,
            updated_at: r.get(11)?,
            skus: r.get(12)?,
            units: r.get(13)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SaveWarehouseParams,
) -> Result<WarehouseRow, DesktopError> {
    let sess = require_permission(engine, "warehouses.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let code = input.code.trim().to_string();
    let name = input.name.trim().to_string();
    if code.is_empty() {
        return Err(DesktopError::Business(
            "El código del almacén es obligatorio".into(),
        ));
    }
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del almacén es obligatorio".into(),
        ));
    }
    if !matches!(input.role_type.as_str(), "warehouse" | "pos" | "mixed") {
        return Err(DesktopError::Business("Rol de nodo inválido".into()));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let exclude_id = input.id.as_deref().unwrap_or("");
    let dupe: Option<String> = conn
        .query_row(
            "SELECT id FROM warehouses WHERE tenant_id = ?1 AND code = ?2 AND id <> ?3 LIMIT 1",
            params![tenant_id, code, exclude_id],
            |r| r.get(0),
        )
        .optional()?;
    if dupe.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe un nodo con el código \"{code}\""
        )));
    }

    let is_default = if input.is_default.unwrap_or(false) { 1i64 } else { 0i64 };
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };
    let addr = clean_opt(input.address.as_deref());
    let phone = clean_opt(input.phone.as_deref());
    let email = clean_opt(input.email.as_deref());

    let tx = conn.transaction()?;
    if is_default == 1 {
        tx.execute(
            "UPDATE warehouses SET is_default = 0, updated_at = datetime('now','utc') WHERE tenant_id = ?1",
            params![tenant_id],
        )?;
    }

    let wh_id = if let Some(existing_id) = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let exists: Option<String> = tx
            .query_row(
                "SELECT id FROM warehouses WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, existing_id],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(DesktopError::Business("Almacén no encontrado".into()));
        }
        tx.execute(
            "UPDATE warehouses
             SET code = ?1, name = ?2, role_type = ?3, is_default = ?4, is_active = ?5,
                 address = ?6, phone = ?7, email = ?8, updated_at = datetime('now','utc')
             WHERE id = ?9 AND tenant_id = ?10",
            params![
                code,
                name,
                input.role_type,
                is_default,
                is_active,
                addr,
                phone,
                email,
                existing_id,
                tenant_id
            ],
        )?;
        existing_id.to_string()
    } else {
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO warehouses (
                id, tenant_id, code, name, role_type, is_default, is_active,
                address, phone, email, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now','utc'), datetime('now','utc'))",
            params![
                new_id,
                tenant_id,
                code,
                name,
                input.role_type,
                is_default,
                is_active,
                addr,
                phone,
                email
            ],
        )?;
        new_id
    };
    tx.commit()?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE",
        "warehouses",
        "INFO",
        Some("warehouses"),
        Some(&wh_id),
        &format!("Almacén guardado: {name} ({code})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "warehouses:save",
        &wh_id,
        "UPDATE",
        json!({ "id": wh_id, "code": code }),
    );

    let saved = conn.query_row(
        "SELECT w.id, w.tenant_id, w.code, w.name, w.role_type,
                w.is_default, w.is_active, w.address, w.phone, w.email,
                w.created_at, w.updated_at,
                (SELECT COUNT(*) FROM inventory i WHERE i.tenant_id = w.tenant_id AND i.warehouse_id = w.id),
                (SELECT IFNULL(SUM(i.quantity_on_hand), 0) FROM inventory i WHERE i.tenant_id = w.tenant_id AND i.warehouse_id = w.id)
         FROM warehouses w
         WHERE w.tenant_id = ?1 AND w.id = ?2
         LIMIT 1",
        params![tenant_id, wh_id],
        |r| {
            Ok(WarehouseRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                code: r.get(2)?,
                name: r.get(3)?,
                role_type: r.get(4)?,
                is_default: r.get(5)?,
                is_active: r.get(6)?,
                address: r.get(7)?,
                phone: r.get(8)?,
                email: r.get(9)?,
                created_at: r.get(10)?,
                updated_at: r.get(11)?,
                skus: r.get(12)?,
                units: r.get(13)?,
            })
        },
    )?;
    Ok(saved)
}
