use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTransferItemRow {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub sku: String,
    pub name: String,
    pub quantity: f64,
    pub size: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockTransferRow {
    pub id: String,
    pub transfer_number: String,
    pub status: String,
    pub from_warehouse_id: String,
    pub from_code: String,
    pub from_name: String,
    pub to_warehouse_id: String,
    pub to_code: String,
    pub to_name: String,
    pub notes: Option<String>,
    pub created_at: String,
    pub received_at: Option<String>,
    pub cancelled_at: Option<String>,
    pub items: Vec<StockTransferItemRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTransfersParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferItemInput {
    pub product_id: String,
    pub qty: f64,
    pub variant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTransferParams {
    pub tenant_id: Option<String>,
    pub from_warehouse_id: String,
    pub to_warehouse_id: String,
    pub items: Vec<TransferItemInput>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferActionParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

fn round_qty(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 1000.0).round() / 1000.0
}

fn next_transfer_number(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM stock_transfers WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let suffix = Uuid::new_v4().to_string()[..4].to_ascii_uppercase();
        let num = format!("T{n:06}-{suffix}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM stock_transfers WHERE tenant_id = ?1 AND transfer_number = ?2 LIMIT 1",
                params![tenant_id, num],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(num);
        }
        n += 1;
    }
}

fn load_transfer_items(
    conn: &Connection,
    tenant_id: &str,
    transfer_id: &str,
) -> Result<Vec<StockTransferItemRow>, DesktopError> {
    let mut stmt = conn.prepare(
        "SELECT ti.product_id, ti.variant_id,
                CASE WHEN ti.variant_id IS NULL OR ti.variant_id = '' THEN p.sku ELSE IFNULL(v.sku, p.sku) END,
                p.name, ti.quantity, v.size, v.color
         FROM transfer_items ti
         JOIN products p ON p.id = ti.product_id AND p.tenant_id = ti.tenant_id
         LEFT JOIN product_variants v ON v.id = ti.variant_id AND v.tenant_id = ti.tenant_id
         WHERE ti.tenant_id = ?1 AND ti.transfer_id = ?2
         ORDER BY p.name ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id, transfer_id], |r| {
        Ok(StockTransferItemRow {
            product_id: r.get(0)?,
            variant_id: r.get(1)?,
            sku: r.get(2)?,
            name: r.get(3)?,
            quantity: r.get(4)?,
            size: r.get(5)?,
            color: r.get(6)?,
        })
    })?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item?);
    }
    Ok(items)
}

fn get_transfer_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<StockTransferRow>, DesktopError> {
    let row = conn
        .query_row(
            "SELECT t.id, t.transfer_number, t.status,
                    t.from_warehouse_id, fw.code, fw.name,
                    t.to_warehouse_id, tw.code, tw.name,
                    t.notes, t.created_at, t.received_at, t.cancelled_at
             FROM stock_transfers t
             JOIN warehouses fw ON fw.id = t.from_warehouse_id AND fw.tenant_id = t.tenant_id
             JOIN warehouses tw ON tw.id = t.to_warehouse_id AND tw.tenant_id = t.tenant_id
             WHERE t.tenant_id = ?1 AND t.id = ?2
             LIMIT 1",
            params![tenant_id, id],
            |r| {
                Ok(StockTransferRow {
                    id: r.get(0)?,
                    transfer_number: r.get(1)?,
                    status: r.get(2)?,
                    from_warehouse_id: r.get(3)?,
                    from_code: r.get(4)?,
                    from_name: r.get(5)?,
                    to_warehouse_id: r.get(6)?,
                    to_code: r.get(7)?,
                    to_name: r.get(8)?,
                    notes: r.get(9)?,
                    created_at: r.get(10)?,
                    received_at: r.get(11)?,
                    cancelled_at: r.get(12)?,
                    items: Vec::new(),
                })
            },
        )
        .optional()?;

    let Some(mut transfer) = row else {
        return Ok(None);
    };
    transfer.items = load_transfer_items(conn, tenant_id, &transfer.id)?;
    Ok(Some(transfer))
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListTransfersParams,
) -> Result<Vec<StockTransferRow>, DesktopError> {
    let _ = require_permission(engine, "transfers.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(50).clamp(1, 200);
    let status = input
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut out = Vec::new();
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<StockTransferRow> {
        Ok(StockTransferRow {
            id: r.get(0)?,
            transfer_number: r.get(1)?,
            status: r.get(2)?,
            from_warehouse_id: r.get(3)?,
            from_code: r.get(4)?,
            from_name: r.get(5)?,
            to_warehouse_id: r.get(6)?,
            to_code: r.get(7)?,
            to_name: r.get(8)?,
            notes: r.get(9)?,
            created_at: r.get(10)?,
            received_at: r.get(11)?,
            cancelled_at: r.get(12)?,
            items: Vec::new(),
        })
    };

    if let Some(st) = status {
        let mut stmt = conn.prepare(
            "SELECT t.id, t.transfer_number, t.status,
                    t.from_warehouse_id, fw.code, fw.name,
                    t.to_warehouse_id, tw.code, tw.name,
                    t.notes, t.created_at, t.received_at, t.cancelled_at
             FROM stock_transfers t
             JOIN warehouses fw ON fw.id = t.from_warehouse_id AND fw.tenant_id = t.tenant_id
             JOIN warehouses tw ON tw.id = t.to_warehouse_id AND tw.tenant_id = t.tenant_id
             WHERE t.tenant_id = ?1 AND t.status = ?2
             ORDER BY t.created_at DESC
             LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![tenant_id, st, limit], map_row)?;
        for item in rows {
            out.push(item?);
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT t.id, t.transfer_number, t.status,
                    t.from_warehouse_id, fw.code, fw.name,
                    t.to_warehouse_id, tw.code, tw.name,
                    t.notes, t.created_at, t.received_at, t.cancelled_at
             FROM stock_transfers t
             JOIN warehouses fw ON fw.id = t.from_warehouse_id AND fw.tenant_id = t.tenant_id
             JOIN warehouses tw ON tw.id = t.to_warehouse_id AND tw.tenant_id = t.tenant_id
             WHERE t.tenant_id = ?1
             ORDER BY t.created_at DESC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![tenant_id, limit], map_row)?;
        for item in rows {
            out.push(item?);
        }
    }

    for tr in &mut out {
        tr.items = load_transfer_items(&conn, &tenant_id, &tr.id)?;
    }
    Ok(out)
}

pub fn create(
    engine: &DesktopEngine,
    input: &CreateTransferParams,
) -> Result<StockTransferRow, DesktopError> {
    let sess = require_permission(engine, "transfers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let from_id = resolve_warehouse_id(&conn, &tenant_id, Some(&input.from_warehouse_id))?;
    let to_id = resolve_warehouse_id(&conn, &tenant_id, Some(&input.to_warehouse_id))?;
    if from_id == to_id {
        return Err(DesktopError::Business(
            "El origen y el destino deben ser distintos".into(),
        ));
    }

    let from_wh: Option<(String, String)> = conn
        .query_row(
            "SELECT code, name FROM warehouses WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
            params![tenant_id, from_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((from_code, from_name)) = from_wh else {
        return Err(DesktopError::Business("Almacén de origen inválido".into()));
    };

    let to_wh: Option<(String, String)> = conn
        .query_row(
            "SELECT code, name FROM warehouses WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
            params![tenant_id, to_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((to_code, _)) = to_wh else {
        return Err(DesktopError::Business("Almacén de destino inválido".into()));
    };

    struct AggLine {
        product_id: String,
        variant_id: Option<String>,
        qty: f64,
    }
    let mut agg_order = Vec::<String>::new();
    let mut agg_map = HashMap::<String, AggLine>::new();
    for it in &input.items {
        let qty = round_qty(it.qty);
        if it.product_id.trim().is_empty() || qty <= 0.0 {
            continue;
        }
        let var_clean = it
            .variant_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let key = format!("{}::{}", it.product_id, var_clean.as_deref().unwrap_or(""));
        if let Some(prev) = agg_map.get_mut(&key) {
            prev.qty = round_qty(prev.qty + qty);
        } else {
            agg_order.push(key.clone());
            agg_map.insert(
                key,
                AggLine {
                    product_id: it.product_id.clone(),
                    variant_id: var_clean,
                    qty,
                },
            );
        }
    }
    if agg_order.is_empty() {
        return Err(DesktopError::Business(
            "La transferencia no tiene productos".into(),
        ));
    }

    let transfer_id = Uuid::new_v4().to_string();
    let number = next_transfer_number(&conn, &tenant_id)?;
    let notes = input
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let tx = conn.transaction()?;
    let mut details = Vec::new();
    for key in &agg_order {
        let line = &agg_map[key];
        let prod: Option<(String, String, i64, i64)> = tx
            .query_row(
                "SELECT sku, name, track_inventory, has_variants
                 FROM products WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
                params![tenant_id, line.product_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((prod_sku, prod_name, track_inv, has_variants)) = prod else {
            return Err(DesktopError::Business(format!(
                "Producto no encontrado ({})",
                line.product_id
            )));
        };

        let mut variant_sku_sel: Option<String> = None;
        let mut display_name = prod_name.clone();
        if let Some(ref vid) = line.variant_id {
            let var: Option<(Option<String>, Option<String>, String)> = tx
                .query_row(
                    "SELECT size, color, sku FROM product_variants
                     WHERE tenant_id = ?1 AND id = ?2 AND product_id = ?3 AND is_active = 1 LIMIT 1",
                    params![tenant_id, vid, line.product_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((size, color, vsku)) = var else {
                return Err(DesktopError::Business(format!(
                    "Variante no encontrada para {prod_name}"
                )));
            };
            variant_sku_sel = Some(vsku);
            let mut label_parts = Vec::new();
            if let Some(sz) = size.filter(|s| !s.is_empty()) {
                label_parts.push(format!("T{sz}"));
            }
            if let Some(cl) = color.filter(|s| !s.is_empty()) {
                label_parts.push(cl);
            }
            if !label_parts.is_empty() {
                display_name = format!("{prod_name} · {}", label_parts.join(" "));
            }
        } else if has_variants != 0 {
            return Err(DesktopError::Business(format!(
                "Selecciona talla y color de {prod_name}"
            )));
        }

        if track_inv != 0 {
            let var_key = line.variant_id.as_deref().unwrap_or("");
            let inv: Option<(String, f64)> = tx
                .query_row(
                    "SELECT id, IFNULL(quantity_available, 0) FROM inventory
                     WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4
                     LIMIT 1",
                    params![tenant_id, from_id, line.product_id, var_key],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let Some((inv_id, avail)) = inv else {
                return Err(DesktopError::Business(format!(
                    "Sin inventario de {display_name} en {from_name}"
                )));
            };
            if avail < line.qty - 0.0001 {
                return Err(DesktopError::Business(format!(
                    "Stock insuficiente de {display_name} en {from_name} (disponible: {avail})"
                )));
            }
            tx.execute(
                "UPDATE inventory
                 SET quantity_on_hand = quantity_on_hand - ?1,
                     quantity_available = quantity_available - ?1,
                     last_movement_at = datetime('now','utc'),
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE id = ?2 AND tenant_id = ?3",
                params![line.qty, inv_id, tenant_id],
            )?;
        }

        details.push(format!(
            "{} x{}",
            variant_sku_sel.unwrap_or(prod_sku),
            line.qty
        ));
    }

    tx.execute(
        "INSERT INTO stock_transfers (
            id, tenant_id, transfer_number, from_warehouse_id, to_warehouse_id, status, notes, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, 'transit', ?6, datetime('now','utc'), datetime('now','utc'))",
        params![transfer_id, tenant_id, number, from_id, to_id, notes],
    )?;

    for key in &agg_order {
        let line = &agg_map[key];
        tx.execute(
            "INSERT INTO transfer_items (
                id, tenant_id, transfer_id, product_id, variant_id, quantity, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now','utc'), datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                transfer_id,
                line.product_id,
                line.variant_id,
                line.qty
            ],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CREATE",
        "transfers",
        "INFO",
        Some("stock_transfers"),
        Some(&transfer_id),
        &format!("Traspaso creado {number}: {}", details.join(", ")),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "transfers:create",
        &transfer_id,
        "CREATE",
        json!({ "transferId": transfer_id, "number": number, "from": from_code, "to": to_code }),
    );
    tx.commit()?;

    get_transfer_conn(&conn, &tenant_id, &transfer_id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar el traspaso".into()))
}

fn move_transfer(
    engine: &DesktopEngine,
    input: &TransferActionParams,
    next: &str,
) -> Result<StockTransferRow, DesktopError> {
    let sess = require_permission(engine, "transfers.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let tx = conn.transaction()?;
    let tr: Option<(String, String, String)> = tx
        .query_row(
            "SELECT status, from_warehouse_id, to_warehouse_id
             FROM stock_transfers WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((status, from_w, to_w)) = tr else {
        return Err(DesktopError::Business("Transferencia no encontrada".into()));
    };
    if status != "transit" {
        return Err(DesktopError::Business(if status == "received" {
            "La transferencia ya fue recibida".into()
        } else {
            "La transferencia ya está cancelada".into()
        }));
    }

    let items: Vec<(String, String, f64)> = {
        let mut stmt = tx.prepare(
            "SELECT product_id, IFNULL(variant_id, ''), quantity
             FROM transfer_items WHERE transfer_id = ?1 AND tenant_id = ?2",
        )?;
        let rows = stmt.query_map(params![input.id, tenant_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    if next == "received" {
        for (pid, vid, qty) in &items {
            let inv_id: Option<String> = tx
                .query_row(
                    "SELECT id FROM inventory
                     WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4 LIMIT 1",
                    params![tenant_id, to_w, pid, vid],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(iid) = inv_id {
                tx.execute(
                    "UPDATE inventory
                     SET quantity_on_hand = quantity_on_hand + ?1,
                         quantity_available = quantity_available + ?1,
                         last_movement_at = datetime('now','utc'),
                         updated_at = datetime('now','utc'),
                         version = version + 1
                     WHERE id = ?2 AND tenant_id = ?3",
                    params![qty, iid, tenant_id],
                )?;
            } else {
                tx.execute(
                    "INSERT INTO inventory (
                        id, tenant_id, warehouse_id, product_id, variant_id,
                        quantity_on_hand, quantity_reserved, quantity_available,
                        min_stock, max_stock, reorder_point, last_movement_at, created_at, updated_at, version
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?6, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), datetime('now','utc'), 1)",
                    params![Uuid::new_v4().to_string(), tenant_id, to_w, pid, vid, qty],
                )?;
            }
        }
        tx.execute(
            "UPDATE stock_transfers
             SET status = 'received', received_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?1 AND tenant_id = ?2",
            params![input.id, tenant_id],
        )?;
    } else {
        for (pid, vid, qty) in &items {
            tx.execute(
                "UPDATE inventory
                 SET quantity_on_hand = quantity_on_hand + ?1,
                     quantity_available = quantity_available + ?1,
                     last_movement_at = datetime('now','utc'),
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE tenant_id = ?2 AND warehouse_id = ?3 AND product_id = ?4 AND variant_id = ?5",
                params![qty, tenant_id, from_w, pid, vid],
            )?;
        }
        tx.execute(
            "UPDATE stock_transfers
             SET status = 'cancelled', cancelled_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?1 AND tenant_id = ?2",
            params![input.id, tenant_id],
        )?;
    }

    let action = if next == "received" { "RECEIVE" } else { "CANCEL" };
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        action,
        "transfers",
        "INFO",
        Some("stock_transfers"),
        Some(&input.id),
        &format!("Traspaso {} marcado como {next}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        if next == "received" {
            "transfers:receive"
        } else {
            "transfers:cancel"
        },
        &input.id,
        "UPDATE",
        json!({ "transferId": input.id, "status": next }),
    );
    tx.commit()?;

    get_transfer_conn(&conn, &tenant_id, &input.id)?
        .ok_or_else(|| DesktopError::Business("Transferencia no encontrada".into()))
}

pub fn receive(
    engine: &DesktopEngine,
    input: &TransferActionParams,
) -> Result<StockTransferRow, DesktopError> {
    move_transfer(engine, input, "received")
}

pub fn cancel(
    engine: &DesktopEngine,
    input: &TransferActionParams,
) -> Result<StockTransferRow, DesktopError> {
    move_transfer(engine, input, "cancelled")
}
