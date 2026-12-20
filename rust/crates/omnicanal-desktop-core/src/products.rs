use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, get_own_server_urls};
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProductRow {
    pub id: String,
    pub sku: String,
    pub barcode: Option<String>,
    pub name: String,
    pub sale_price: f64,
    pub cost_price: f64,
    pub tax_rate: f64,
    pub track_inventory: i64,
    pub has_variants: i64,
    pub image_url: Option<String>,
    pub label_line: Option<String>,
    pub label_subline: Option<String>,
    pub style_code: Option<String>,
    pub size_range: Option<String>,
    pub material_upper: Option<String>,
    pub material_lining: Option<String>,
    pub material_sole: Option<String>,
    pub model_code: Option<String>,
    pub internal_code: Option<String>,
    pub is_clearance: i64,
    pub clearance_price: Option<f64>,
    pub meta: Option<String>,
    pub quantity_on_hand: Option<f64>,
    pub quantity_available: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductVariantRow {
    pub id: String,
    pub product_id: String,
    pub size: Option<String>,
    pub color: Option<String>,
    pub sku: String,
    pub price_override: Option<f64>,
    pub image_url: Option<String>,
    pub is_active: i64,
    pub quantity_available: Option<f64>,
    pub quantity_on_hand: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBarcodeResult {
    pub ok: bool,
    pub product_id: String,
    pub barcode: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductLabelResult {
    pub ok: bool,
    pub product_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveVariantResult {
    pub ok: bool,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProductDetailsResult {
    pub ok: bool,
    pub product_id: String,
    pub product: Option<CatalogProductRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBucketImagesResult {
    pub ok: bool,
    pub matched_count: usize,
    pub total_count: usize,
    pub bucket_base_url: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListProductsParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetProductByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub warehouse_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantsListParams {
    pub tenant_id: Option<String>,
    pub product_id: String,
    pub warehouse_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantSaveParams {
    pub tenant_id: Option<String>,
    pub product_id: String,
    pub size: Option<String>,
    pub color: Option<String>,
    pub sku: Option<String>,
    pub price: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantRemoveParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBarcodeParams {
    pub tenant_id: Option<String>,
    pub product_id: String,
    pub barcode: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveLabelParams {
    pub tenant_id: Option<String>,
    pub product_id: String,
    pub label_line: Option<String>,
    pub label_subline: Option<String>,
    pub style_code: Option<String>,
    pub size_range: Option<String>,
    pub material_upper: Option<String>,
    pub material_lining: Option<String>,
    pub material_sole: Option<String>,
    pub model_code: Option<String>,
    pub internal_code: Option<String>,
    pub barcode: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleClearanceParams {
    pub tenant_id: Option<String>,
    pub product_id: String,
    pub is_clearance: bool,
    pub clearance_price: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBucketImagesParams {
    pub tenant_id: Option<String>,
    pub bucket_base_url: Option<String>,
}

pub fn variant_sku(product_sku: &str, size: Option<&str>, color: Option<&str>) -> String {
    let mut parts = vec![product_sku.trim().to_string()];
    if let Some(s) = size {
        let compact: String = s.chars().filter(|c| !c.is_whitespace()).collect();
        if !compact.is_empty() {
            parts.push(compact);
        }
    }
    if let Some(c) = color {
        let compact: String = c
            .chars()
            .filter(|ch| !ch.is_whitespace())
            .map(|ch| ch.to_ascii_uppercase())
            .take(3)
            .collect();
        if !compact.is_empty() {
            parts.push(compact);
        }
    }
    parts.join("-")
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn resolve_optional_warehouse(
    conn: &Connection,
    tenant_id: &str,
    raw: Option<&str>,
) -> Result<Option<String>, DesktopError> {
    let Some(req) = clean_opt(raw) else {
        return Ok(None);
    };
    Ok(Some(resolve_warehouse_id(conn, tenant_id, Some(&req))?))
}

fn map_catalog_product_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CatalogProductRow> {
    Ok(CatalogProductRow {
        id: r.get(0)?,
        sku: r.get(1)?,
        barcode: r.get(2)?,
        name: r.get(3)?,
        sale_price: r.get(4)?,
        cost_price: r.get(5)?,
        tax_rate: r.get(6)?,
        track_inventory: r.get(7)?,
        has_variants: r.get(8)?,
        image_url: r.get(9)?,
        label_line: r.get(10)?,
        label_subline: r.get(11)?,
        style_code: r.get(12)?,
        size_range: r.get(13)?,
        material_upper: r.get(14)?,
        material_lining: r.get(15)?,
        material_sole: r.get(16)?,
        model_code: r.get(17)?,
        internal_code: r.get(18)?,
        is_clearance: r.get(19)?,
        clearance_price: r.get(20)?,
        meta: r.get(21)?,
        quantity_on_hand: r.get(22)?,
        quantity_available: r.get(23)?,
    })
}

const PRODUCT_BASE_COLS: &str = "p.id, p.sku, p.barcode, p.name, p.sale_price, p.cost_price,
    p.tax_rate, p.track_inventory, p.has_variants, p.image_url,
    p.label_line, p.label_subline, p.style_code, p.size_range,
    p.material_upper, p.material_lining, p.material_sole,
    p.model_code, p.internal_code, IFNULL(p.is_clearance, 0), p.clearance_price, p.meta";

pub fn query_product_by_id_conn(
    conn: &Connection,
    tenant_id: &str,
    product_id: &str,
    warehouse_id: Option<&str>,
) -> Result<Option<CatalogProductRow>, DesktopError> {
    let row = if let Some(wh) = warehouse_id {
        conn.query_row(
            &format!(
                "SELECT {PRODUCT_BASE_COLS},
                        (SELECT IFNULL(SUM(i.quantity_on_hand), 0) FROM inventory i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.warehouse_id = ?1),
                        (SELECT IFNULL(SUM(i.quantity_available), 0) FROM inventory i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.warehouse_id = ?1)
                 FROM products p
                 WHERE p.tenant_id = ?2 AND p.id = ?3
                 LIMIT 1"
            ),
            params![wh, tenant_id, product_id],
            map_catalog_product_row,
        )
        .optional()?
    } else {
        conn.query_row(
            &format!(
                "SELECT {PRODUCT_BASE_COLS}, NULL, NULL
                 FROM products p
                 WHERE p.tenant_id = ?1 AND p.id = ?2
                 LIMIT 1"
            ),
            params![tenant_id, product_id],
            map_catalog_product_row,
        )
        .optional()?
    };
    Ok(row)
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListProductsParams,
) -> Result<Vec<CatalogProductRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_optional_warehouse(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let limit = input.limit.unwrap_or(50).clamp(1, 200);
    let offset = input.offset.unwrap_or(0).max(0);
    let q = input.q.as_deref().unwrap_or("").trim();
    let like = format!("%{q}%");

    let qty_sql = if warehouse_id.is_some() {
        "(SELECT IFNULL(SUM(i.quantity_on_hand), 0) FROM inventory i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.warehouse_id = ?1),
         (SELECT IFNULL(SUM(i.quantity_available), 0) FROM inventory i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id AND i.warehouse_id = ?1)"
    } else {
        "NULL, NULL"
    };

    let sql = if q.is_empty() {
        if warehouse_id.is_some() {
            format!(
                "SELECT {PRODUCT_BASE_COLS}, {qty_sql}
                 FROM products p
                 WHERE p.tenant_id = ?2 AND p.is_active = 1
                 ORDER BY p.name ASC LIMIT ?3 OFFSET ?4"
            )
        } else {
            format!(
                "SELECT {PRODUCT_BASE_COLS}, {qty_sql}
                 FROM products p
                 WHERE p.tenant_id = ?1 AND p.is_active = 1
                 ORDER BY p.name ASC LIMIT ?2 OFFSET ?3"
            )
        }
    } else if warehouse_id.is_some() {
        format!(
            "SELECT {PRODUCT_BASE_COLS}, {qty_sql}
             FROM products p
             WHERE p.tenant_id = ?2 AND p.is_active = 1
               AND (p.sku LIKE ?3 OR p.name LIKE ?3 OR IFNULL(p.barcode,'') LIKE ?3
                    OR IFNULL(p.style_code,'') LIKE ?3 OR IFNULL(p.internal_code,'') LIKE ?3)
             ORDER BY p.name ASC LIMIT ?4 OFFSET ?5"
        )
    } else {
        format!(
            "SELECT {PRODUCT_BASE_COLS}, {qty_sql}
             FROM products p
             WHERE p.tenant_id = ?1 AND p.is_active = 1
               AND (p.sku LIKE ?2 OR p.name LIKE ?2 OR IFNULL(p.barcode,'') LIKE ?2
                    OR IFNULL(p.style_code,'') LIKE ?2 OR IFNULL(p.internal_code,'') LIKE ?2)
             ORDER BY p.name ASC LIMIT ?3 OFFSET ?4"
        )
    };

    let mut stmt = conn.prepare(&sql)?;
    let mut out = Vec::new();
    match (warehouse_id, q.is_empty()) {
        (Some(wh), true) => {
            let rows = stmt.query_map(params![wh, tenant_id, limit, offset], map_catalog_product_row)?;
            for item in rows {
                out.push(item?);
            }
        }
        (Some(wh), false) => {
            let rows = stmt.query_map(params![wh, tenant_id, like, limit, offset], map_catalog_product_row)?;
            for item in rows {
                out.push(item?);
            }
        }
        (None, true) => {
            let rows = stmt.query_map(params![tenant_id, limit, offset], map_catalog_product_row)?;
            for item in rows {
                out.push(item?);
            }
        }
        (None, false) => {
            let rows = stmt.query_map(params![tenant_id, like, limit, offset], map_catalog_product_row)?;
            for item in rows {
                out.push(item?);
            }
        }
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetProductByIdParams,
) -> Result<Option<CatalogProductRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_optional_warehouse(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    query_product_by_id_conn(&conn, &tenant_id, &input.id, warehouse_id.as_deref())
}

pub fn variants_list(
    engine: &DesktopEngine,
    input: &VariantsListParams,
) -> Result<Vec<ProductVariantRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_optional_warehouse(&conn, &tenant_id, input.warehouse_id.as_deref())?;

    let mut out = Vec::new();
    if let Some(wh) = warehouse_id {
        let mut stmt = conn.prepare(
            "SELECT v.id, v.product_id, v.size, v.color, v.sku, v.price_override, v.image_url, v.is_active,
                    (SELECT IFNULL(SUM(i.quantity_available), 0) FROM inventory i WHERE i.tenant_id = v.tenant_id AND i.product_id = v.product_id AND i.variant_id = v.id AND i.warehouse_id = ?1),
                    (SELECT IFNULL(SUM(i.quantity_on_hand), 0) FROM inventory i WHERE i.tenant_id = v.tenant_id AND i.product_id = v.product_id AND i.variant_id = v.id AND i.warehouse_id = ?1)
             FROM product_variants v
             WHERE v.tenant_id = ?2 AND v.product_id = ?3 AND v.is_active = 1
             ORDER BY CAST(v.size AS REAL) ASC, v.color ASC",
        )?;
        let rows = stmt.query_map(params![wh, tenant_id, input.product_id], |r| {
            Ok(ProductVariantRow {
                id: r.get(0)?,
                product_id: r.get(1)?,
                size: r.get(2)?,
                color: r.get(3)?,
                sku: r.get(4)?,
                price_override: r.get(5)?,
                image_url: r.get(6)?,
                is_active: r.get(7)?,
                quantity_available: r.get(8)?,
                quantity_on_hand: r.get(9)?,
            })
        })?;
        for item in rows {
            out.push(item?);
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT v.id, v.product_id, v.size, v.color, v.sku, v.price_override, v.image_url, v.is_active,
                    NULL, NULL
             FROM product_variants v
             WHERE v.tenant_id = ?1 AND v.product_id = ?2 AND v.is_active = 1
             ORDER BY CAST(v.size AS REAL) ASC, v.color ASC",
        )?;
        let rows = stmt.query_map(params![tenant_id, input.product_id], |r| {
            Ok(ProductVariantRow {
                id: r.get(0)?,
                product_id: r.get(1)?,
                size: r.get(2)?,
                color: r.get(3)?,
                sku: r.get(4)?,
                price_override: r.get(5)?,
                image_url: r.get(6)?,
                is_active: r.get(7)?,
                quantity_available: r.get(8)?,
                quantity_on_hand: r.get(9)?,
            })
        })?;
        for item in rows {
            out.push(item?);
        }
    }
    Ok(out)
}

pub fn variant_save(
    engine: &DesktopEngine,
    input: &VariantSaveParams,
) -> Result<String, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let size = clean_opt(input.size.as_deref());
    let color = clean_opt(input.color.as_deref());
    if size.is_none() && color.is_none() {
        return Err(DesktopError::Business("Indica al menos talla o color".into()));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let prod: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT id, sku, has_variants FROM products WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
            params![tenant_id, input.product_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((_, prod_sku, has_variants)) = prod else {
        return Err(DesktopError::Business("Producto no encontrado".into()));
    };

    let existing: Option<(String, i64)> = conn
        .query_row(
            "SELECT id, is_active FROM product_variants
             WHERE tenant_id = ?1 AND product_id = ?2 AND IFNULL(size,'') = ?3 AND IFNULL(color,'') = ?4
             LIMIT 1",
            params![
                tenant_id,
                input.product_id,
                size.as_deref().unwrap_or(""),
                color.as_deref().unwrap_or("")
            ],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let price = input.price.filter(|p| p.is_finite());

    let variant_id = if let Some((existing_id, is_active)) = existing {
        if is_active == 0 {
            conn.execute(
                "UPDATE product_variants
                 SET is_active = 1, price_override = COALESCE(?1, price_override),
                     updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![price, tenant_id, existing_id],
            )?;
        }
        if has_variants == 0 {
            conn.execute(
                "UPDATE products SET has_variants = 1, updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, input.product_id],
            )?;
        }
        existing_id
    } else {
        let new_id = Uuid::new_v4().to_string();
        let sku = clean_opt(input.sku.as_deref())
            .unwrap_or_else(|| variant_sku(&prod_sku, size.as_deref(), color.as_deref()));

        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO product_variants (
                id, tenant_id, product_id, size, color, sku, price_override, is_active,
                created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now','utc'), datetime('now','utc'), 1)",
            params![new_id, tenant_id, input.product_id, size, color, sku, price],
        )?;
        if has_variants == 0 {
            tx.execute(
                "UPDATE products SET has_variants = 1, updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, input.product_id],
            )?;
        }
        let mut wh_stmt = tx.prepare("SELECT id FROM warehouses WHERE tenant_id = ?1 AND is_active = 1")?;
        let wh_ids: Vec<String> = wh_stmt
            .query_map(params![tenant_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(wh_stmt);
        for wh_id in wh_ids {
            tx.execute(
                "INSERT OR IGNORE INTO inventory (
                    id, tenant_id, warehouse_id, product_id, variant_id,
                    quantity_on_hand, quantity_reserved, quantity_available,
                    min_stock, max_stock, reorder_point, created_at, updated_at, version
                 ) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, 0, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), 1)",
                params![Uuid::new_v4().to_string(), tenant_id, wh_id, input.product_id, new_id],
            )?;
        }
        tx.commit()?;
        new_id
    };

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "VARIANTS_SAVE",
        "products",
        "INFO",
        Some("product_variants"),
        Some(&variant_id),
        &format!("Variante guardada para producto {}", input.product_id),
        Some(json!({ "productId": input.product_id, "variantId": variant_id, "size": size, "color": color })),
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:variants:save",
        &variant_id,
        "UPDATE",
        json!({ "productId": input.product_id, "variantId": variant_id }),
    );
    Ok(variant_id)
}

pub fn variant_remove(
    engine: &DesktopEngine,
    input: &VariantRemoveParams,
) -> Result<RemoveVariantResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let product_id: Option<String> = conn
        .query_row(
            "SELECT product_id FROM product_variants WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
            params![tenant_id, input.id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(product_id) = product_id else {
        return Err(DesktopError::Business("Variante no encontrada".into()));
    };

    conn.execute(
        "UPDATE product_variants SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    let remaining: i64 = conn.query_row(
        "SELECT COUNT(*) FROM product_variants WHERE tenant_id = ?1 AND product_id = ?2 AND is_active = 1",
        params![tenant_id, product_id],
        |r| r.get(0),
    )?;
    if remaining == 0 {
        conn.execute(
            "UPDATE products SET has_variants = 0, updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, product_id],
        )?;
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_VARIANTS_REMOVE",
        "products",
        "WARN",
        Some("product_variants"),
        Some(&input.id),
        &format!("Variante desactivada ({})", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:variants:remove",
        &input.id,
        "UPDATE",
        json!({ "id": input.id }),
    );
    Ok(RemoveVariantResult {
        ok: true,
        id: input.id.clone(),
    })
}

pub fn set_barcode(
    engine: &DesktopEngine,
    input: &SetBarcodeParams,
) -> Result<SetBarcodeResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let clean = input.barcode.trim().to_string();
    if clean.len() < 3
        || clean.len() > 40
        || !clean
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(DesktopError::Business(
            "El código debe tener de 3 a 40 caracteres (letras, números o guiones)".into(),
        ));
    }

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let dupe: Option<String> = conn
        .query_row(
            "SELECT id FROM products WHERE tenant_id = ?1 AND barcode = ?2 AND id <> ?3 LIMIT 1",
            params![tenant_id, clean, input.product_id],
            |r| r.get(0),
        )
        .optional()?;
    if dupe.is_some() {
        return Err(DesktopError::Business(
            "Ese código de barras ya está asignado a otro producto".into(),
        ));
    }

    let changes = conn.execute(
        "UPDATE products SET barcode = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND id = ?3",
        params![clean, tenant_id, input.product_id],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business("Producto no encontrado".into()));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SETBARCODE",
        "products",
        "INFO",
        Some("products"),
        Some(&input.product_id),
        &format!("Código de barras actualizado a {clean}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:setBarcode",
        &input.product_id,
        "UPDATE",
        json!({ "productId": input.product_id, "barcode": clean }),
    );
    Ok(SetBarcodeResult {
        ok: true,
        product_id: input.product_id.clone(),
        barcode: clean,
    })
}

pub fn save_label(
    engine: &DesktopEngine,
    input: &SaveLabelParams,
) -> Result<SaveProductLabelResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let changes = conn.execute(
        "UPDATE products
         SET label_line = ?1,
             label_subline = ?2,
             style_code = ?3,
             size_range = ?4,
             material_upper = ?5,
             material_lining = ?6,
             material_sole = COALESCE(?7, material_sole),
             model_code = ?8,
             internal_code = ?9,
             barcode = COALESCE(?10, barcode),
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?11 AND id = ?12",
        params![
            clean_opt(input.label_line.as_deref()),
            clean_opt(input.label_subline.as_deref()),
            clean_opt(input.style_code.as_deref()),
            clean_opt(input.size_range.as_deref()),
            clean_opt(input.material_upper.as_deref()),
            clean_opt(input.material_lining.as_deref()),
            clean_opt(input.material_sole.as_deref()),
            clean_opt(input.model_code.as_deref()),
            clean_opt(input.internal_code.as_deref()),
            clean_opt(input.barcode.as_deref()),
            tenant_id,
            input.product_id,
        ],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business("Producto no encontrado".into()));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "LABEL_SAVE",
        "products",
        "INFO",
        Some("products"),
        Some(&input.product_id),
        "Ficha de etiqueta de producto actualizada",
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:saveLabel",
        &input.product_id,
        "UPDATE",
        json!({ "productId": input.product_id }),
    );
    Ok(SaveProductLabelResult {
        ok: true,
        product_id: input.product_id.clone(),
    })
}

pub fn toggle_clearance(
    engine: &DesktopEngine,
    input: &ToggleClearanceParams,
) -> Result<Option<CatalogProductRow>, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let is_cl = if input.is_clearance { 1i64 } else { 0i64 };
    let price = input.clearance_price.filter(|&p| p.is_finite() && p > 0.0);

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let changes = conn.execute(
        "UPDATE products
         SET is_clearance = ?1,
             clearance_price = CASE WHEN ?1 = 1 THEN COALESCE(?2, clearance_price, sale_price) ELSE NULL END,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?3 AND id = ?4",
        params![is_cl, price, tenant_id, input.product_id],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business("Producto no encontrado".into()));
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CLEARANCE_TOGGLE",
        "products",
        "INFO",
        Some("products"),
        Some(&input.product_id),
        &format!("Remate {}: precio {:?}", if input.is_clearance { "activado" } else { "desactivado" }, price),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:toggleClearance",
        &input.product_id,
        "UPDATE",
        json!({ "productId": input.product_id, "isClearance": input.is_clearance }),
    );
    query_product_by_id_conn(&conn, &tenant_id, &input.product_id, None)
}

fn opt_str_flag(map: &Map<String, Value>, key: &str) -> (i64, Option<String>) {
    if let Some(val) = map.get(key) {
        let s = match val {
            Value::Null => None,
            Value::String(s) => clean_opt(Some(s.as_str())),
            other => clean_opt(Some(other.to_string().as_str())),
        };
        (1, s)
    } else {
        (0, None)
    }
}

pub fn update_details(
    engine: &DesktopEngine,
    raw: &Value,
) -> Result<UpdateProductDetailsResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let map = raw
        .as_object()
        .ok_or_else(|| DesktopError::Business("Parámetros inválidos para producto".into()))?;
    let req_tenant = map.get("tenantId").and_then(|v| v.as_str());
    let tenant_id = resolve_tenant_id(engine, req_tenant)?;
    let product_id = map
        .get("productId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| DesktopError::Business("productId es obligatorio".into()))?
        .to_string();

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_optional_warehouse(
        &conn,
        &tenant_id,
        map.get("warehouseId").and_then(|v| v.as_str()),
    )?;

    let existing_sku: Option<String> = conn
        .query_row(
            "SELECT sku FROM products WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, product_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(existing_sku) = existing_sku else {
        return Err(DesktopError::Business("Producto no encontrado".into()));
    };

    let next_sku = clean_opt(map.get("sku").and_then(|v| v.as_str()));
    if let Some(ref sku_val) = next_sku {
        if sku_val != &existing_sku {
            let dupe: Option<String> = conn
                .query_row(
                    "SELECT id FROM products WHERE tenant_id = ?1 AND sku = ?2 AND id <> ?3 LIMIT 1",
                    params![tenant_id, sku_val, product_id],
                    |r| r.get(0),
                )
                .optional()?;
            if dupe.is_some() {
                return Err(DesktopError::Business(format!(
                    "El SKU \"{sku_val}\" ya está registrado en otro producto"
                )));
            }
        }
    }

    let next_name = clean_opt(map.get("name").and_then(|v| v.as_str()));
    let sale_price = map.get("salePrice").and_then(|v| v.as_f64()).filter(|n| n.is_finite());
    let cost_price = map.get("costPrice").and_then(|v| v.as_f64()).filter(|n| n.is_finite());
    let tax_rate = map.get("taxRate").and_then(|v| v.as_f64()).filter(|n| n.is_finite());

    let (has_desc, desc) = opt_str_flag(map, "description");
    let (has_barcode, barcode) = opt_str_flag(map, "barcode");
    let (has_img, image_url) = opt_str_flag(map, "imageUrl");
    let (has_ll, label_line) = opt_str_flag(map, "labelLine");
    let (has_ls, label_subline) = opt_str_flag(map, "labelSubline");
    let (has_sc, style_code) = opt_str_flag(map, "styleCode");
    let (has_sr, size_range) = opt_str_flag(map, "sizeRange");
    let (has_mu, material_upper) = opt_str_flag(map, "materialUpper");
    let (has_ml, material_lining) = opt_str_flag(map, "materialLining");
    let (has_ms, material_sole) = opt_str_flag(map, "materialSole");
    let (has_mc, model_code) = opt_str_flag(map, "modelCode");
    let (has_ic, internal_code) = opt_str_flag(map, "internalCode");

    conn.execute(
        "UPDATE products
         SET name = COALESCE(?1, name),
             description = CASE WHEN ?2 = 1 THEN ?3 ELSE description END,
             sku = COALESCE(?4, sku),
             barcode = CASE WHEN ?5 = 1 THEN ?6 ELSE barcode END,
             sale_price = COALESCE(?7, sale_price),
             cost_price = COALESCE(?8, cost_price),
             tax_rate = COALESCE(?9, tax_rate),
             image_url = CASE WHEN ?10 = 1 THEN ?11 ELSE image_url END,
             label_line = CASE WHEN ?12 = 1 THEN ?13 ELSE label_line END,
             label_subline = CASE WHEN ?14 = 1 THEN ?15 ELSE label_subline END,
             style_code = CASE WHEN ?16 = 1 THEN ?17 ELSE style_code END,
             size_range = CASE WHEN ?18 = 1 THEN ?19 ELSE size_range END,
             material_upper = CASE WHEN ?20 = 1 THEN ?21 ELSE material_upper END,
             material_lining = CASE WHEN ?22 = 1 THEN ?23 ELSE material_lining END,
             material_sole = CASE WHEN ?24 = 1 THEN ?25 ELSE material_sole END,
             model_code = CASE WHEN ?26 = 1 THEN ?27 ELSE model_code END,
             internal_code = CASE WHEN ?28 = 1 THEN ?29 ELSE internal_code END,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?30 AND id = ?31",
        params![
            next_name,
            has_desc, desc,
            next_sku,
            has_barcode, barcode,
            sale_price,
            cost_price,
            tax_rate,
            has_img, image_url,
            has_ll, label_line,
            has_ls, label_subline,
            has_sc, style_code,
            has_sr, size_range,
            has_mu, material_upper,
            has_ml, material_lining,
            has_ms, material_sole,
            has_mc, model_code,
            has_ic, internal_code,
            tenant_id,
            product_id,
        ],
    )?;

    if map.contains_key("location") {
        if let Some(ref wh_id) = warehouse_id {
            let loc = clean_opt(map.get("location").and_then(|v| v.as_str()));
            conn.execute(
                "UPDATE inventory
                 SET location = ?1, last_movement_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND product_id = ?3 AND warehouse_id = ?4",
                params![loc, tenant_id, product_id, wh_id],
            )?;
        }
    }

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "UPDATEDETAILS",
        "products",
        "INFO",
        Some("products"),
        Some(&product_id),
        "Detalles de producto actualizados",
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "products:updateDetails",
        &product_id,
        "UPDATE",
        json!({ "productId": product_id }),
    );

    let product = query_product_by_id_conn(&conn, &tenant_id, &product_id, warehouse_id.as_deref())?;
    Ok(UpdateProductDetailsResult {
        ok: true,
        product_id,
        product,
    })
}

fn find_first_4_digits(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    for w in bytes.windows(4) {
        if w.iter().all(|b| b.is_ascii_digit()) {
            return String::from_utf8(w.to_vec()).ok();
        }
    }
    None
}

fn find_mod_digits(name: &str) -> Option<String> {
    let upper = name.to_ascii_uppercase();
    if let Some(pos) = upper.find("MOD") {
        let rest = upper[pos + 3..]
            .trim_start_matches(|c: char| c == '.' || c.is_ascii_whitespace());
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            return Some(digits);
        }
    }
    None
}

pub fn sync_bucket_images(
    engine: &DesktopEngine,
    input: &SyncBucketImagesParams,
) -> Result<SyncBucketImagesResult, DesktopError> {
    let _ = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let fallback_url = get_own_server_urls(engine)
        .ok()
        .map(|u| u.bucket_base_url)
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| "http://100.87.226.30:4580/botas/".to_string());

    let raw_base = clean_opt(input.bucket_base_url.as_deref()).unwrap_or(fallback_url);
    let slash_base = if raw_base.ends_with('/') {
        raw_base
    } else {
        format!("{raw_base}/")
    };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let rows: Vec<(String, String, String, Option<String>)> = {
        let mut stmt = conn.prepare(
            "SELECT id, sku, name, model_code FROM products WHERE tenant_id = ?1",
        )?;
        let iter = stmt.query_map(params![tenant_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?;
        iter.collect::<Result<Vec<_>, _>>()?
    };

    let total_count = rows.len();
    let mut matched_count = 0usize;
    let tx = conn.transaction()?;
    for (pid, sku_raw, name_raw, model_raw) in rows {
        let sku = sku_raw.trim();
        let name = name_raw.trim();
        let m_code = model_raw.as_deref().map(str::trim).unwrap_or("");

        let candidate_file = if sku.starts_with("MOD.") || sku.starts_with("MOD-") {
            Some(format!("{sku}.png"))
        } else if !m_code.is_empty() {
            if m_code.starts_with("MOD.") {
                Some(format!("{m_code}.png"))
            } else {
                Some(format!("MOD.{m_code}.png"))
            }
        } else if let Some(digits) = find_mod_digits(name)
            .or_else(|| find_first_4_digits(sku))
            .or_else(|| find_first_4_digits(name))
        {
            Some(format!("MOD.{digits}.png"))
        } else {
            None
        };

        if let Some(file) = candidate_file {
            let full_url = format!("{slash_base}{file}");
            tx.execute(
                "UPDATE products SET image_url = ?1, updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![full_url, tenant_id, pid],
            )?;
            matched_count += 1;
        }
    }
    tx.commit()?;

    Ok(SyncBucketImagesResult {
        ok: true,
        matched_count,
        total_count,
        bucket_base_url: slash_base,
        message: format!(
            "Se sincronizaron con éxito {matched_count} de {total_count} productos con las imágenes del bucket."
        ),
    })
}
