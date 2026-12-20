use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PosCashSessionSaleSummary {
    pub id: String,
    pub sale_number: String,
    pub status: String,
    pub payment_method: Option<String>,
    pub subtotal: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub sold_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PosCashSessionRow {
    pub id: String,
    pub warehouse_id: String,
    pub warehouse_code: String,
    pub warehouse_name: String,
    pub cashier_name: String,
    pub status: String,
    pub opening_float: f64,
    pub cash_total: f64,
    pub card_total: f64,
    pub transfer_total: f64,
    pub other_total: f64,
    pub sales_count: i64,
    pub sales_total: f64,
    pub expected_cash: Option<f64>,
    pub counted_cash: Option<f64>,
    pub difference: Option<f64>,
    pub notes: Option<String>,
    pub opened_at: String,
    pub closed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PosCashSessionDetail {
    #[serde(flatten)]
    pub session: PosCashSessionRow,
    pub sales: Vec<PosCashSessionSaleSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListSessionsParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetOpenSessionParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub cashier_name: String,
    pub opening_float: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseSessionParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub counted_cash: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetailParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

const SESSION_SELECT: &str = "SELECT s.id, s.warehouse_id, w.code, w.name,
        IFNULL(s.cashier_name, ''), s.status, IFNULL(s.opening_float, 0),
        IFNULL(s.cash_total, 0), IFNULL(s.card_total, 0), IFNULL(s.transfer_total, 0), IFNULL(s.other_total, 0),
        IFNULL(s.sales_count, 0), IFNULL(s.sales_total, 0), s.expected_cash,
        s.counted_cash, s.difference, s.notes, s.opened_at, s.closed_at
     FROM pos_sessions s
     JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id";

fn map_session_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<PosCashSessionRow> {
    Ok(PosCashSessionRow {
        id: r.get(0)?,
        warehouse_id: r.get(1)?,
        warehouse_code: r.get(2)?,
        warehouse_name: r.get(3)?,
        cashier_name: r.get(4)?,
        status: r.get(5)?,
        opening_float: r.get(6)?,
        cash_total: r.get(7)?,
        card_total: r.get(8)?,
        transfer_total: r.get(9)?,
        other_total: r.get(10)?,
        sales_count: r.get(11)?,
        sales_total: r.get(12)?,
        expected_cash: r.get(13)?,
        counted_cash: r.get(14)?,
        difference: r.get(15)?,
        notes: r.get(16)?,
        opened_at: r.get(17)?,
        closed_at: r.get(18)?,
    })
}

fn get_open_session_conn(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
) -> Result<Option<PosCashSessionRow>, DesktopError> {
    let row = conn
        .query_row(
            &format!("{SESSION_SELECT} WHERE s.tenant_id = ?1 AND s.warehouse_id = ?2 AND s.status = 'open' ORDER BY s.opened_at DESC LIMIT 1"),
            params![tenant_id, warehouse_id],
            map_session_row,
        )
        .optional()?;
    Ok(row)
}

fn get_session_detail_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<PosCashSessionDetail>, DesktopError> {
    let row = conn
        .query_row(
            &format!("{SESSION_SELECT} WHERE s.tenant_id = ?1 AND s.id = ?2 LIMIT 1"),
            params![tenant_id, id],
            map_session_row,
        )
        .optional()?;
    let Some(session) = row else {
        return Ok(None);
    };

    let mut stmt = conn.prepare(
        "SELECT id, sale_number, status, payment_method, subtotal, tax_amount, total_amount, sold_at
         FROM sales
         WHERE tenant_id = ?1 AND pos_session_id = ?2
         ORDER BY sold_at DESC
         LIMIT 200",
    )?;
    let rows = stmt.query_map(params![tenant_id, session.id], |r| {
        Ok(PosCashSessionSaleSummary {
            id: r.get(0)?,
            sale_number: r.get(1)?,
            status: r.get(2)?,
            payment_method: r.get(3)?,
            subtotal: r.get(4)?,
            tax_amount: r.get(5)?,
            total_amount: r.get(6)?,
            sold_at: r.get(7)?,
        })
    })?;
    let mut sales = Vec::new();
    for item in rows {
        sales.push(item?);
    }

    Ok(Some(PosCashSessionDetail { session, sales }))
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListSessionsParams,
) -> Result<Vec<PosCashSessionRow>, DesktopError> {
    let _ = require_permission(engine, "cash.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(30).clamp(1, 200);

    let warehouse_id = match input
        .warehouse_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(raw))?),
        None => None,
    };

    let mut out = Vec::new();
    if let Some(wh_id) = warehouse_id {
        let mut stmt = conn.prepare(&format!(
            "{SESSION_SELECT} WHERE s.tenant_id = ?1 AND s.warehouse_id = ?2 ORDER BY s.opened_at DESC LIMIT ?3"
        ))?;
        let rows = stmt.query_map(params![tenant_id, wh_id, limit], map_session_row)?;
        for item in rows {
            out.push(item?);
        }
    } else {
        let mut stmt = conn.prepare(&format!(
            "{SESSION_SELECT} WHERE s.tenant_id = ?1 ORDER BY s.opened_at DESC LIMIT ?2"
        ))?;
        let rows = stmt.query_map(params![tenant_id, limit], map_session_row)?;
        for item in rows {
            out.push(item?);
        }
    }
    Ok(out)
}

pub fn get_open(
    engine: &DesktopEngine,
    input: &GetOpenSessionParams,
) -> Result<Option<PosCashSessionRow>, DesktopError> {
    let _ = require_permission(engine, "cash.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    get_open_session_conn(&conn, &tenant_id, &warehouse_id)
}

pub fn detail(
    engine: &DesktopEngine,
    input: &SessionDetailParams,
) -> Result<Option<PosCashSessionDetail>, DesktopError> {
    let _ = require_permission(engine, "cash.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_session_detail_conn(&conn, &tenant_id, &input.id)
}

pub fn open(
    engine: &DesktopEngine,
    input: &OpenSessionParams,
) -> Result<PosCashSessionDetail, DesktopError> {
    let sess = require_permission(engine, "cash.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let cashier = input.cashier_name.trim().to_string();
    if cashier.is_empty() {
        return Err(DesktopError::Business("Indica el nombre del cajero".into()));
    }

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let wh_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM warehouses WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
            params![tenant_id, warehouse_id],
            |r| r.get(0),
        )
        .optional()?;
    if wh_exists.is_none() {
        return Err(DesktopError::Business("Punto de venta inválido".into()));
    }

    if get_open_session_conn(&conn, &tenant_id, &warehouse_id)?.is_some() {
        return Err(DesktopError::Business(
            "Ya hay una caja abierta en este punto de venta".into(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let opening_float = round2(input.opening_float);
    conn.execute(
        "INSERT INTO pos_sessions (
            id, tenant_id, warehouse_id, cashier_name, status, opening_float, opened_at, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, 'open', ?5, datetime('now','utc'), datetime('now','utc'), datetime('now','utc'))",
        params![id, tenant_id, warehouse_id, cashier, opening_float],
    )?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "OPEN",
        "sessions",
        "INFO",
        Some("pos_sessions"),
        Some(&id),
        &format!("Apertura de caja por {cashier} con fondo ${opening_float:.2}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "sessions:open",
        &id,
        "CREATE",
        json!({ "id": id, "warehouseId": warehouse_id, "openingFloat": opening_float }),
    );

    get_session_detail_conn(&conn, &tenant_id, &id)?
        .ok_or_else(|| DesktopError::Business("No se pudo cargar la sesión abierta".into()))
}

pub fn close(
    engine: &DesktopEngine,
    input: &CloseSessionParams,
) -> Result<PosCashSessionDetail, DesktopError> {
    let sess = require_permission(engine, "cash.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let tx = conn.transaction()?;
    let row: Option<(String, f64)> = tx
        .query_row(
            "SELECT status, IFNULL(opening_float, 0)
             FROM pos_sessions WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((status, opening_float)) = row else {
        return Err(DesktopError::Business("Caja no encontrada".into()));
    };
    if status != "open" {
        return Err(DesktopError::Business("La caja ya está cerrada".into()));
    }

    let pay_rows: Vec<(String, f64)> = {
        let mut stmt = tx.prepare(
            "SELECT sp.method, sp.amount
             FROM sale_payments sp
             JOIN sales sa ON sa.id = sp.sale_id AND sa.tenant_id = sp.tenant_id
             WHERE sa.tenant_id = ?1 AND sa.pos_session_id = ?2 AND sa.status = 'paid'",
        )?;
        let rows = stmt.query_map(params![tenant_id, input.id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    let mut cash = 0.0;
    let mut card = 0.0;
    let mut transfer = 0.0;
    let mut other = 0.0;

    if !pay_rows.is_empty() {
        for (method, amount) in pay_rows {
            let amt = round2(amount);
            match method.as_str() {
                "cash" => cash += amt,
                "card" => card += amt,
                "transfer" | "deposit" => transfer += amt,
                _ => other += amt,
            }
        }
    } else {
        let mut stmt = tx.prepare(
            "SELECT IFNULL(payment_method, 'other'), IFNULL(total_amount, 0)
             FROM sales WHERE tenant_id = ?1 AND pos_session_id = ?2 AND status = 'paid'",
        )?;
        let rows = stmt.query_map(params![tenant_id, input.id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
        })?;
        for r in rows {
            let (method, amount) = r?;
            match method.as_str() {
                "cash" => cash += amount,
                "card" => card += amount,
                "transfer" | "deposit" => transfer += amount,
                _ => other += amount,
            }
        }
    }

    let (sales_count, sales_total): (i64, f64) = tx.query_row(
        "SELECT COUNT(*), IFNULL(SUM(total_amount), 0)
         FROM sales WHERE tenant_id = ?1 AND pos_session_id = ?2 AND status = 'paid'",
        params![tenant_id, input.id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let cash_r = round2(cash);
    let card_r = round2(card);
    let transfer_r = round2(transfer);
    let other_r = round2(other);
    let total_r = round2(sales_total);
    let expected_cash = round2(opening_float + cash_r);
    let counted_cash = round2(input.counted_cash);
    let difference = round2(counted_cash - expected_cash);
    let notes = input
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    tx.execute(
        "UPDATE pos_sessions
         SET status = 'closed',
             closed_at = datetime('now','utc'),
             cash_total = ?1,
             card_total = ?2,
             transfer_total = ?3,
             other_total = ?4,
             sales_count = ?5,
             sales_total = ?6,
             expected_cash = ?7,
             counted_cash = ?8,
             difference = ?9,
             notes = ?10,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE id = ?11 AND tenant_id = ?12",
        params![
            cash_r,
            card_r,
            transfer_r,
            other_r,
            sales_count,
            total_r,
            expected_cash,
            counted_cash,
            difference,
            notes,
            input.id,
            tenant_id,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CLOSE",
        "sessions",
        "INFO",
        Some("pos_sessions"),
        Some(&input.id),
        &format!("Corte de caja {}: esperado ${expected_cash:.2}, contado ${counted_cash:.2}, dif ${difference:.2}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "sessions:close",
        &input.id,
        "UPDATE",
        json!({ "id": input.id, "expectedCash": expected_cash, "countedCash": counted_cash, "difference": difference }),
    );
    tx.commit()?;

    get_session_detail_conn(&conn, &tenant_id, &input.id)?
        .ok_or_else(|| DesktopError::Business("Caja no encontrada".into()))
}
