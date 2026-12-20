use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryStockRow {
    pub inventory_id: String,
    pub tenant_id: String,
    pub warehouse_id: String,
    pub product_id: String,
    pub variant_id: String,
    pub sku: String,
    pub barcode: Option<String>,
    pub product_name: String,
    pub quantity_on_hand: f64,
    pub quantity_reserved: f64,
    pub quantity_available: f64,
    pub min_stock: f64,
    pub is_active: i64,
    pub track_inventory: i64,
    pub has_variants: i64,
    pub image_url: Option<String>,
    pub sale_price: f64,
    pub cost_price: f64,
    pub description: Option<String>,
    pub tax_rate: f64,
    pub location: Option<String>,
    pub price_override: Option<f64>,
    pub is_clearance: i64,
    pub clearance_price: Option<f64>,
    pub variant_sku: Option<String>,
    pub size: Option<String>,
    pub color: Option<String>,
    pub label_line: Option<String>,
    pub label_subline: Option<String>,
    pub style_code: Option<String>,
    pub size_range: Option<String>,
    pub material_upper: Option<String>,
    pub material_lining: Option<String>,
    pub material_sole: Option<String>,
    pub model_code: Option<String>,
    pub internal_code: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySkuRow {
    pub inventory_id: String,
    pub sku: String,
    pub product_name: String,
    pub quantity_available: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryAdjustResult {
    pub ok: bool,
    pub new_qty: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListByWarehouseParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetInventoryBySkuParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub sku: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdjustInventoryParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub product_id: String,
    pub variant_id: Option<String>,
    pub delta: f64,
}

pub fn list_by_warehouse(
    engine: &DesktopEngine,
    input: &ListByWarehouseParams,
) -> Result<Vec<InventoryStockRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let limit = input.limit.unwrap_or(50).clamp(1, 500);
    let offset = input.offset.unwrap_or(0).max(0);
    let like = format!("%{}%", input.q.as_deref().unwrap_or("").trim());

    let mut stmt = conn.prepare(
        "SELECT i.id, i.tenant_id, i.warehouse_id, i.product_id, i.variant_id,
                CASE WHEN i.variant_id = '' THEN p.sku ELSE p.sku || ' · ' || IFNULL(v.sku, '') END,
                p.barcode, p.name,
                IFNULL(i.quantity_on_hand, 0), IFNULL(i.quantity_reserved, 0), IFNULL(i.quantity_available, 0),
                IFNULL(i.min_stock, 0), p.is_active, p.track_inventory, p.has_variants,
                COALESCE(v.image_url, p.image_url), p.sale_price, p.cost_price, p.description, p.tax_rate,
                i.location, v.price_override, IFNULL(p.is_clearance, 0), p.clearance_price,
                v.sku, v.size, v.color,
                p.label_line, p.label_subline, p.style_code, p.size_range,
                p.material_upper, p.material_lining, p.material_sole, p.model_code, p.internal_code
         FROM inventory i
         JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
         LEFT JOIN product_variants v ON v.id = i.variant_id AND v.tenant_id = i.tenant_id
         WHERE i.tenant_id = ?1 AND i.warehouse_id = ?2
           AND (p.sku LIKE ?3 OR p.name LIKE ?3 OR IFNULL(v.sku,'') LIKE ?3
                OR IFNULL(v.size,'') LIKE ?3 OR IFNULL(p.style_code,'') LIKE ?3
                OR IFNULL(p.internal_code,'') LIKE ?3)
         ORDER BY p.name ASC, CAST(IFNULL(v.size,'0') AS REAL) ASC, IFNULL(v.color,'') ASC
         LIMIT ?4 OFFSET ?5",
    )?;

    let rows = stmt.query_map(params![tenant_id, warehouse_id, like, limit, offset], |r| {
        Ok(InventoryStockRow {
            inventory_id: r.get(0)?,
            tenant_id: r.get(1)?,
            warehouse_id: r.get(2)?,
            product_id: r.get(3)?,
            variant_id: r.get(4)?,
            sku: r.get(5)?,
            barcode: r.get(6)?,
            product_name: r.get(7)?,
            quantity_on_hand: r.get(8)?,
            quantity_reserved: r.get(9)?,
            quantity_available: r.get(10)?,
            min_stock: r.get(11)?,
            is_active: r.get(12)?,
            track_inventory: r.get(13)?,
            has_variants: r.get(14)?,
            image_url: r.get(15)?,
            sale_price: r.get(16)?,
            cost_price: r.get(17)?,
            description: r.get(18)?,
            tax_rate: r.get(19)?,
            location: r.get(20)?,
            price_override: r.get(21)?,
            is_clearance: r.get(22)?,
            clearance_price: r.get(23)?,
            variant_sku: r.get(24)?,
            size: r.get(25)?,
            color: r.get(26)?,
            label_line: r.get(27)?,
            label_subline: r.get(28)?,
            style_code: r.get(29)?,
            size_range: r.get(30)?,
            material_upper: r.get(31)?,
            material_lining: r.get(32)?,
            material_sole: r.get(33)?,
            model_code: r.get(34)?,
            internal_code: r.get(35)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn get_by_sku(
    engine: &DesktopEngine,
    input: &GetInventoryBySkuParams,
) -> Result<Option<InventorySkuRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let sku = input.sku.trim();

    let row = conn
        .query_row(
            "SELECT i.id, p.sku, p.name, IFNULL(i.quantity_available, 0)
             FROM inventory i
             JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
             WHERE i.tenant_id = ?1 AND i.warehouse_id = ?2 AND p.sku = ?3
             LIMIT 1",
            params![tenant_id, warehouse_id, sku],
            |r| {
                Ok(InventorySkuRow {
                    inventory_id: r.get(0)?,
                    sku: r.get(1)?,
                    product_name: r.get(2)?,
                    quantity_available: r.get(3)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn adjust(
    engine: &DesktopEngine,
    input: &AdjustInventoryParams,
) -> Result<InventoryAdjustResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let variant_id = input
        .variant_id
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let delta = if input.delta.is_finite() {
        input.delta
    } else {
        0.0
    };

    let existing: Option<(String, f64)> = conn
        .query_row(
            "SELECT id, IFNULL(quantity_on_hand, 0)
             FROM inventory
             WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4
             LIMIT 1",
            params![tenant_id, warehouse_id, input.product_id, variant_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let new_qty = if let Some((inv_id, current_qty)) = existing {
        let next = (current_qty + delta).max(0.0);
        conn.execute(
            "UPDATE inventory
             SET quantity_on_hand = ?1, quantity_available = ?1,
                 last_movement_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?2 AND tenant_id = ?3",
            params![next, inv_id, tenant_id],
        )?;
        next
    } else {
        let prod_exists: Option<String> = conn
            .query_row(
                "SELECT id FROM products WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, input.product_id],
                |r| r.get(0),
            )
            .optional()?;
        if prod_exists.is_none() {
            return Err(DesktopError::Business("Producto no encontrado".into()));
        }
        let next = delta.max(0.0);
        let new_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO inventory (
                id, tenant_id, warehouse_id, product_id, variant_id,
                quantity_on_hand, quantity_reserved, quantity_available,
                min_stock, max_stock, reorder_point, last_movement_at, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?6, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), datetime('now','utc'), 1)",
            params![new_id, tenant_id, warehouse_id, input.product_id, variant_id, next],
        )?;
        next
    };

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ADJUST",
        "inventory",
        "INFO",
        Some("inventory"),
        Some(&input.product_id),
        &format!("Ajuste de inventario ({delta:+}): nuevo stock {new_qty}"),
        Some(json!({ "warehouseId": warehouse_id, "productId": input.product_id, "variantId": variant_id, "delta": delta, "newQty": new_qty })),
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "inventory:adjust",
        &input.product_id,
        "UPDATE",
        json!({ "warehouseId": warehouse_id, "productId": input.product_id, "newQty": new_qty }),
    );

    Ok(InventoryAdjustResult { ok: true, new_qty })
}
