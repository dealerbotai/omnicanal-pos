use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::products::variant_sku;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseOrderItemRow {
    pub id: String,
    pub product_id: Option<String>,
    pub variant_id: Option<String>,
    pub sku: Option<String>,
    pub product_name: Option<String>,
    pub size: Option<String>,
    pub color: Option<String>,
    pub label_line: Option<String>,
    pub label_subline: Option<String>,
    pub style_code: Option<String>,
    pub size_range: Option<String>,
    pub material_upper: Option<String>,
    pub material_lining: Option<String>,
    pub material_sole: Option<String>,
    pub internal_code: Option<String>,
    pub model_code: Option<String>,
    pub product_meta: Option<String>,
    pub line_number: i64,
    pub description: Option<String>,
    pub pack_size: Option<f64>,
    pub quantity: f64,
    pub quantity_received: f64,
    pub unit_cost: f64,
    pub discount_amount: f64,
    pub tax_rate: f64,
    pub tax_amount: f64,
    pub line_subtotal: f64,
    pub line_total: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseOrderRow {
    pub id: String,
    pub tenant_id: String,
    pub order_number: String,
    pub supplier_id: Option<String>,
    pub supplier_name: Option<String>,
    pub supplier_code: Option<String>,
    pub supplier_email: Option<String>,
    pub supplier_phone: Option<String>,
    pub supplier_address: Option<String>,
    pub supplier_city: Option<String>,
    pub warehouse_id: String,
    pub warehouse_code: String,
    pub warehouse_name: String,
    pub warehouse_address: Option<String>,
    pub warehouse_phone: Option<String>,
    pub warehouse_email: Option<String>,
    pub status: String,
    pub currency: String,
    pub subtotal: f64,
    pub discount_amount: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub expected_at: Option<String>,
    pub received_at: Option<String>,
    pub cancelled_at: Option<String>,
    pub notes: Option<String>,
    pub meta: Option<String>,
    pub sync_status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseOrderDetail {
    #[serde(flatten)]
    pub order: PurchaseOrderRow,
    pub items: Vec<PurchaseOrderItemRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPurchasesParams {
    pub tenant_id: Option<String>,
    pub supplier_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub status: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetPurchaseByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemShoeMeta {
    pub row_key: Option<String>,
    pub marca: Option<String>,
    pub tipo: Option<String>,
    pub estilo: Option<String>,
    pub color: Option<String>,
    pub corte: Option<String>,
    pub suela: Option<String>,
    pub cajas: Option<f64>,
    pub size: Option<String>,
    pub pairs_per_box: Option<f64>,
    #[serde(rename = "precioSD")]
    pub precio_sd: Option<f64>,
    pub desc_por_par: Option<f64>,
    #[serde(rename = "precioCD")]
    pub precio_cd: Option<f64>,
    pub size_range: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemInput {
    pub product_id: Option<String>,
    pub variant_id: Option<String>,
    pub size: Option<String>,
    pub color: Option<String>,
    pub quantity: f64,
    pub unit_cost: Option<f64>,
    pub discount_amount: Option<f64>,
    pub tax_rate: Option<f64>,
    pub pack_size: Option<f64>,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub shoe_meta: Option<PurchaseItemShoeMeta>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePurchaseParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub order_number: Option<String>,
    pub supplier_id: Option<String>,
    pub warehouse_id: String,
    pub status: Option<String>,
    pub expected_at: Option<String>,
    pub notes: Option<String>,
    pub meta: Option<String>,
    pub items: Vec<PurchaseItemInput>,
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

pub fn ean13_from_sku(sku: &str) -> String {
    let upper = if sku.trim().is_empty() {
        "PRODUCTO".to_string()
    } else {
        sku.to_ascii_uppercase()
    };
    let mut hash: u32 = 5381;
    for code_unit in upper.encode_utf16() {
        hash = hash
            .wrapping_shl(5)
            .wrapping_add(hash)
            .wrapping_add(code_unit as u32);
    }
    let body = format!("{:09}", hash % 1_000_000_000);
    let extra = format!("{}", upper.encode_utf16().count() % 10);
    let base12 = format!("200{body}{extra}");
    let digits: Vec<u32> = base12.chars().filter_map(|c| c.to_digit(10)).take(12).collect();
    let sum: u32 = digits
        .iter()
        .enumerate()
        .map(|(i, &d)| d * if i % 2 == 0 { 1 } else { 3 })
        .sum();
    let check = (10 - (sum % 10)) % 10;
    format!("{base12}{check}")
}

fn clean_sku_part(raw: Option<&str>) -> String {
    raw.unwrap_or("")
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect()
}

fn next_order_number(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM purchase_orders WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let suffix = Uuid::new_v4().to_string()[..4].to_ascii_uppercase();
        let num = format!("OC{n:06}-{suffix}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM purchase_orders WHERE tenant_id = ?1 AND order_number = ?2 LIMIT 1",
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

const ORDER_SELECT: &str = "SELECT po.id, po.tenant_id, po.order_number,
        po.supplier_id, s.name, s.code, s.email, s.phone, s.address, s.city,
        po.warehouse_id, w.code, w.name, w.address, w.phone, w.email,
        po.status, po.currency, po.subtotal, po.discount_amount, po.tax_amount, po.total_amount,
        po.expected_at, po.received_at, po.cancelled_at, po.notes, po.meta, po.sync_status,
        po.created_at, po.updated_at
     FROM purchase_orders po
     LEFT JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
     JOIN warehouses w ON w.id = po.warehouse_id AND w.tenant_id = po.tenant_id";

fn map_purchase_order_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<PurchaseOrderRow> {
    Ok(PurchaseOrderRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        order_number: r.get(2)?,
        supplier_id: r.get(3)?,
        supplier_name: r.get(4)?,
        supplier_code: r.get(5)?,
        supplier_email: r.get(6)?,
        supplier_phone: r.get(7)?,
        supplier_address: r.get(8)?,
        supplier_city: r.get(9)?,
        warehouse_id: r.get(10)?,
        warehouse_code: r.get(11)?,
        warehouse_name: r.get(12)?,
        warehouse_address: r.get(13)?,
        warehouse_phone: r.get(14)?,
        warehouse_email: r.get(15)?,
        status: r.get(16)?,
        currency: r.get(17)?,
        subtotal: r.get(18)?,
        discount_amount: r.get(19)?,
        tax_amount: r.get(20)?,
        total_amount: r.get(21)?,
        expected_at: r.get(22)?,
        received_at: r.get(23)?,
        cancelled_at: r.get(24)?,
        notes: r.get(25)?,
        meta: r.get(26)?,
        sync_status: r.get(27)?,
        created_at: r.get(28)?,
        updated_at: r.get(29)?,
    })
}

fn load_purchase_items(
    conn: &Connection,
    tenant_id: &str,
    po_id: &str,
) -> Result<Vec<PurchaseOrderItemRow>, DesktopError> {
    let mut stmt = conn.prepare(
        "SELECT poi.id, poi.product_id, poi.variant_id,
                CASE WHEN poi.product_id IS NULL THEN NULL
                     WHEN poi.variant_id IS NULL OR poi.variant_id = '' THEN p.sku
                     ELSE IFNULL(v.sku, p.sku) END,
                p.name, v.size, v.color,
                p.label_line, p.label_subline, p.style_code, p.size_range,
                p.material_upper, p.material_lining, p.material_sole, p.internal_code,
                p.model_code, p.meta,
                poi.line_number, poi.description, poi.pack_size,
                poi.quantity, poi.quantity_received, poi.unit_cost,
                poi.discount_amount, poi.tax_rate, poi.tax_amount,
                poi.line_subtotal, poi.line_total, poi.notes
         FROM purchase_order_items poi
         LEFT JOIN products p ON p.id = poi.product_id AND p.tenant_id = poi.tenant_id
         LEFT JOIN product_variants v ON v.id = poi.variant_id AND v.tenant_id = poi.tenant_id
         WHERE poi.tenant_id = ?1 AND poi.purchase_order_id = ?2
         ORDER BY poi.line_number ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id, po_id], |r| {
        Ok(PurchaseOrderItemRow {
            id: r.get(0)?,
            product_id: r.get(1)?,
            variant_id: r.get(2)?,
            sku: r.get(3)?,
            product_name: r.get(4)?,
            size: r.get(5)?,
            color: r.get(6)?,
            label_line: r.get(7)?,
            label_subline: r.get(8)?,
            style_code: r.get(9)?,
            size_range: r.get(10)?,
            material_upper: r.get(11)?,
            material_lining: r.get(12)?,
            material_sole: r.get(13)?,
            internal_code: r.get(14)?,
            model_code: r.get(15)?,
            product_meta: r.get(16)?,
            line_number: r.get(17)?,
            description: r.get(18)?,
            pack_size: r.get(19)?,
            quantity: r.get(20)?,
            quantity_received: r.get(21)?,
            unit_cost: r.get(22)?,
            discount_amount: r.get(23)?,
            tax_rate: r.get(24)?,
            tax_amount: r.get(25)?,
            line_subtotal: r.get(26)?,
            line_total: r.get(27)?,
            notes: r.get(28)?,
        })
    })?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item?);
    }
    Ok(items)
}

fn get_purchase_detail_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<PurchaseOrderDetail>, DesktopError> {
    let row = conn
        .query_row(
            &format!("{ORDER_SELECT} WHERE po.tenant_id = ?1 AND po.id = ?2 LIMIT 1"),
            params![tenant_id, id],
            map_purchase_order_row,
        )
        .optional()?;
    let Some(order) = row else {
        return Ok(None);
    };
    let items = load_purchase_items(conn, tenant_id, &order.id)?;
    Ok(Some(PurchaseOrderDetail { order, items }))
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListPurchasesParams,
) -> Result<Vec<PurchaseOrderRow>, DesktopError> {
    let _ = require_permission(engine, "purchases.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(100).clamp(1, 300);
    let offset = input.offset.unwrap_or(0).max(0);

    let warehouse_id = match clean_opt(input.warehouse_id.as_deref()) {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(&raw))?),
        None => None,
    };

    let mut where_parts = vec!["po.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];

    if let Some(sup) = clean_opt(input.supplier_id.as_deref()) {
        args.push(rusqlite::types::Value::Text(sup));
        where_parts.push(format!("po.supplier_id = ?{}", args.len()));
    }
    if let Some(wh) = warehouse_id {
        args.push(rusqlite::types::Value::Text(wh));
        where_parts.push(format!("po.warehouse_id = ?{}", args.len()));
    }
    if let Some(st) = clean_opt(input.status.as_deref()) {
        args.push(rusqlite::types::Value::Text(st));
        where_parts.push(format!("po.status = ?{}", args.len()));
    }
    if let Some(from) = clean_opt(input.from.as_deref()) {
        args.push(rusqlite::types::Value::Text(from));
        where_parts.push(format!("po.created_at >= ?{}", args.len()));
    }
    if let Some(to) = clean_opt(input.to.as_deref()) {
        args.push(rusqlite::types::Value::Text(to));
        where_parts.push(format!("po.created_at < datetime(?{}, '+1 day')", args.len()));
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        args.push(rusqlite::types::Value::Text(format!("%{q}%")));
        let idx = args.len();
        where_parts.push(format!(
            "(po.order_number LIKE ?{idx} OR IFNULL(s.name,'') LIKE ?{idx})"
        ));
    }
    args.push(rusqlite::types::Value::Integer(limit));
    let lim_idx = args.len();
    args.push(rusqlite::types::Value::Integer(offset));
    let off_idx = args.len();

    let sql = format!(
        "{ORDER_SELECT} WHERE {} ORDER BY po.created_at DESC LIMIT ?{lim_idx} OFFSET ?{off_idx}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_purchase_order_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetPurchaseByIdParams,
) -> Result<Option<PurchaseOrderDetail>, DesktopError> {
    let _ = require_permission(engine, "purchases.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_purchase_detail_conn(&conn, &tenant_id, &input.id)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SavePurchaseParams,
) -> Result<PurchaseOrderDetail, DesktopError> {
    let sess = require_permission(engine, "purchases.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    if input.warehouse_id.trim().is_empty() {
        return Err(DesktopError::Business(
            "Selecciona el almacén de destino".into(),
        ));
    }

    let valid_items: Vec<&PurchaseItemInput> = input
        .items
        .iter()
        .filter(|i| {
            let has_id = clean_opt(i.product_id.as_deref()).is_some();
            let has_shoe = i
                .shoe_meta
                .as_ref()
                .map(|m| clean_opt(m.estilo.as_deref()).is_some() || clean_opt(m.marca.as_deref()).is_some())
                .unwrap_or(false);
            (has_id || has_shoe) && round2(i.quantity) > 0.0
        })
        .collect();
    if valid_items.is_empty() {
        return Err(DesktopError::Business(
            "El pedido no tiene productos ni tallas con cantidad mayor a cero".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, Some(&input.warehouse_id))?;
    let tx = conn.transaction()?;

    struct BuiltLine {
        product_id: String,
        variant_id: Option<String>,
        description: String,
        pack_size: Option<f64>,
        quantity: f64,
        unit_cost: f64,
        discount_amount: f64,
        tax_rate: f64,
        tax_amount: f64,
        line_subtotal: f64,
        line_total: f64,
        notes: Option<String>,
    }

    let mut built_lines = Vec::new();
    let mut subtotal = 0.0;
    let mut discount_total = 0.0;
    let mut tax_total = 0.0;

    for it in valid_items {
        struct ProdInfo {
            id: String,
            sku: String,
            name: String,
            cost_price: f64,
            tax_rate: f64,
            has_variants: i64,
        }

        let load_prod_by_id = |id: &str| -> Result<Option<ProdInfo>, DesktopError> {
            tx.query_row(
                "SELECT id, sku, name, cost_price, tax_rate, has_variants
                 FROM products WHERE tenant_id = ?1 AND id = ?2 AND is_active = 1 LIMIT 1",
                params![tenant_id, id],
                |r| {
                    Ok(ProdInfo {
                        id: r.get(0)?,
                        sku: r.get(1)?,
                        name: r.get(2)?,
                        cost_price: r.get(3)?,
                        tax_rate: r.get(4)?,
                        has_variants: r.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(DesktopError::from)
        };

        let mut prod_opt: Option<ProdInfo> = match clean_opt(it.product_id.as_deref()) {
            Some(ref pid) => load_prod_by_id(pid)?,
            None => None,
        };

        if prod_opt.is_none() {
            if let Some(ref sm) = it.shoe_meta {
                let raw_parts: Vec<String> = [
                    clean_sku_part(Some(sm.marca.as_deref().unwrap_or("CALZ"))),
                    clean_sku_part(Some(sm.estilo.as_deref().unwrap_or("000"))),
                    clean_sku_part(Some(sm.color.as_deref().unwrap_or("STD"))),
                    clean_sku_part(sm.size_range.as_deref()),
                ]
                .into_iter()
                .filter(|p| !p.is_empty())
                .collect();
                let auto_sku = if raw_parts.is_empty() {
                    format!("MOD-{}", chrono::Utc::now().timestamp_millis())
                } else {
                    raw_parts.join("-")
                };

                prod_opt = tx
                    .query_row(
                        "SELECT id, sku, name, cost_price, tax_rate, has_variants
                         FROM products WHERE tenant_id = ?1 AND sku = ?2 LIMIT 1",
                        params![tenant_id, auto_sku],
                        |r| {
                            Ok(ProdInfo {
                                id: r.get(0)?,
                                sku: r.get(1)?,
                                name: r.get(2)?,
                                cost_price: r.get(3)?,
                                tax_rate: r.get(4)?,
                                has_variants: r.get(5)?,
                            })
                        },
                    )
                    .optional()?;

                if prod_opt.is_none() {
                    let new_pid = Uuid::new_v4().to_string();
                    let name_parts: Vec<String> = [
                        clean_opt(sm.marca.as_deref()),
                        clean_opt(sm.tipo.as_deref()),
                        clean_opt(sm.estilo.as_deref()).map(|e| format!("Est. {e}")),
                        clean_opt(sm.color.as_deref()),
                        clean_opt(sm.size_range.as_deref()).map(|sr| format!("({sr})")),
                    ]
                    .into_iter()
                    .flatten()
                    .collect();
                    let prod_name = if name_parts.is_empty() {
                        auto_sku.clone()
                    } else {
                        name_parts.join(" ")
                    };
                    let unit_cost_guess = round2(it.unit_cost.or(sm.precio_sd).unwrap_or(0.0));
                    let sale_price_guess = if unit_cost_guess > 0.0 {
                        round2(unit_cost_guess * 1.8)
                    } else {
                        299.0
                    };
                    let desc = format!(
                        "Corte: {} · Suela: {}",
                        clean_opt(sm.corte.as_deref()).unwrap_or_else(|| "—".into()),
                        clean_opt(sm.suela.as_deref()).unwrap_or_else(|| "—".into())
                    );
                    let meta_json = json!({
                        "marca": sm.marca,
                        "tipo": sm.tipo,
                        "estilo": sm.estilo,
                        "colorCor": sm.color,
                        "corte": sm.corte,
                        "suelaMaterial": sm.suela,
                        "numeracion": sm.size_range,
                    })
                    .to_string();

                    tx.execute(
                        "INSERT INTO products (
                            id, tenant_id, sku, barcode, name, description, cost_price, sale_price, tax_rate,
                            track_inventory, is_serialized, is_active, has_variants,
                            label_line, label_subline, style_code, size_range, material_upper, material_sole, meta,
                            created_at, updated_at, version
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, 1, 0, 1, 1, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now','utc'), datetime('now','utc'), 1)",
                        params![
                            new_pid,
                            tenant_id,
                            auto_sku,
                            ean13_from_sku(&auto_sku),
                            prod_name,
                            desc,
                            unit_cost_guess,
                            sale_price_guess,
                            clean_opt(sm.marca.as_deref()),
                            clean_opt(sm.tipo.as_deref()),
                            clean_opt(sm.estilo.as_deref()),
                            clean_opt(sm.size_range.as_deref()),
                            clean_opt(sm.corte.as_deref()),
                            clean_opt(sm.suela.as_deref()),
                            meta_json,
                        ],
                    )?;
                    prod_opt = load_prod_by_id(&new_pid)?;
                }
            }
        }

        let Some(prod) = prod_opt else {
            return Err(DesktopError::Business(format!(
                "Producto no encontrado ({})",
                it.product_id.as_deref().unwrap_or("sin ID")
            )));
        };

        let target_size = clean_opt(it.size.as_deref())
            .or_else(|| it.shoe_meta.as_ref().and_then(|m| clean_opt(m.size.as_deref())));
        let target_color = clean_opt(it.color.as_deref())
            .or_else(|| it.shoe_meta.as_ref().and_then(|m| clean_opt(m.color.as_deref())));

        let (variant_id, variant_label): (Option<String>, String) =
            if let Some(vid) = clean_opt(it.variant_id.as_deref()) {
                let row: Option<(Option<String>, Option<String>)> = tx
                    .query_row(
                        "SELECT size, color FROM product_variants
                         WHERE tenant_id = ?1 AND id = ?2 AND product_id = ?3 AND is_active = 1 LIMIT 1",
                        params![tenant_id, vid, prod.id],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()?;
                let Some((sz, cl)) = row else {
                    return Err(DesktopError::Business(format!(
                        "Variante no encontrada para {}",
                        prod.name
                    )));
                };
                let mut parts = Vec::new();
                if let Some(s) = sz.filter(|s| !s.is_empty()) {
                    parts.push(format!("T{s}"));
                }
                if let Some(c) = cl.filter(|c| !c.is_empty()) {
                    parts.push(c);
                }
                (Some(vid), parts.join(" "))
            } else if target_size.is_some() || target_color.is_some() {
                let sz_str = target_size.as_deref().unwrap_or("");
                let cl_str = target_color.as_deref().unwrap_or("");
                let found_exact: Option<(String, Option<String>, Option<String>)> = tx
                    .query_row(
                        "SELECT id, size, color FROM product_variants
                         WHERE tenant_id = ?1 AND product_id = ?2 AND IFNULL(size,'') = ?3 AND IFNULL(color,'') = ?4
                         LIMIT 1",
                        params![tenant_id, prod.id, sz_str, cl_str],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()?;

                let chosen = if let Some(ex) = found_exact {
                    ex
                } else {
                    let by_size: Option<(String, Option<String>, Option<String>)> = tx
                        .query_row(
                            "SELECT id, size, color FROM product_variants
                             WHERE tenant_id = ?1 AND product_id = ?2 AND IFNULL(size,'') = ?3 LIMIT 1",
                            params![tenant_id, prod.id, sz_str],
                            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                        )
                        .optional()?;

                    let matches_color = by_size.as_ref().map(|(_, _, b_cl)| {
                        cl_str.is_empty()
                            || b_cl
                                .as_deref()
                                .map(|c| c.is_empty() || c.eq_ignore_ascii_case(cl_str))
                                .unwrap_or(true)
                    });

                    if matches_color == Some(true) {
                        by_size.unwrap()
                    } else {
                        let new_vid = Uuid::new_v4().to_string();
                        let v_sku = variant_sku(&prod.sku, target_size.as_deref(), target_color.as_deref());
                        tx.execute(
                            "INSERT INTO product_variants (
                                id, tenant_id, product_id, size, color, sku, price_override, is_active,
                                created_at, updated_at, version
                             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 1, datetime('now','utc'), datetime('now','utc'), 1)",
                            params![new_vid, tenant_id, prod.id, target_size, target_color, v_sku],
                        )?;
                        tx.execute(
                            "UPDATE products SET has_variants = 1 WHERE tenant_id = ?1 AND id = ?2",
                            params![tenant_id, prod.id],
                        )?;
                        (new_vid, target_size.clone(), target_color.clone())
                    }
                };
                let mut parts = Vec::new();
                if let Some(s) = chosen.1.filter(|s| !s.is_empty()) {
                    parts.push(format!("T{s}"));
                }
                if let Some(c) = chosen.2.filter(|c| !c.is_empty()) {
                    parts.push(c);
                }
                (Some(chosen.0), parts.join(" "))
            } else if prod.has_variants != 0 {
                return Err(DesktopError::Business(format!(
                    "Selecciona talla y color de {}",
                    prod.name
                )));
            } else {
                (None, String::new())
            };

        let description = clean_opt(it.description.as_deref()).unwrap_or_else(|| {
            if variant_label.is_empty() {
                prod.name.clone()
            } else {
                format!("{} · {variant_label}", prod.name)
            }
        });
        let quantity = round2(it.quantity);
        let unit_cost = round2(it.unit_cost.unwrap_or(prod.cost_price));
        let gross = round2(quantity * unit_cost);
        let discount = round2(it.discount_amount.unwrap_or(0.0).max(0.0)).min(gross);
        let line_subtotal = round2(gross - discount);
        let tax_rate = it.tax_rate.unwrap_or(prod.tax_rate);
        let tax_amount = round2((line_subtotal * tax_rate) / 100.0);
        let line_total = round2(line_subtotal + tax_amount);
        subtotal = round2(subtotal + gross);
        discount_total = round2(discount_total + discount);
        tax_total = round2(tax_total + tax_amount);

        let pack_size = it
            .pack_size
            .or_else(|| it.shoe_meta.as_ref().and_then(|m| m.cajas));
        let notes = if let Some(ref sm) = it.shoe_meta {
            Some(serde_json::to_string(sm)?)
        } else {
            clean_opt(it.notes.as_deref())
        };

        built_lines.push(BuiltLine {
            product_id: prod.id,
            variant_id,
            description,
            pack_size,
            quantity,
            unit_cost,
            discount_amount: discount,
            tax_rate,
            tax_amount,
            line_subtotal,
            line_total,
            notes,
        });
    }

    let total_amount = round2(subtotal - discount_total + tax_total);
    let status = if input.status.as_deref() == Some("draft") {
        "draft"
    } else {
        "ordered"
    };
    let supplier_id = clean_opt(input.supplier_id.as_deref());
    let expected_at = clean_opt(input.expected_at.as_deref());
    let notes = clean_opt(input.notes.as_deref());
    let meta = clean_opt(input.meta.as_deref());

    let (order_id, order_number) = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let existing_st: Option<(String, String)> = tx
            .query_row(
                "SELECT order_number, status FROM purchase_orders WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, existing_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((ord_num, cur_status)) = existing_st else {
            return Err(DesktopError::Business("Pedido no encontrado".into()));
        };
        if cur_status == "received" || cur_status == "cancelled" {
            return Err(DesktopError::Business(
                "No se puede editar un pedido recibido o cancelado".into(),
            ));
        }
        tx.execute(
            "UPDATE purchase_orders
             SET supplier_id = ?1, warehouse_id = ?2, status = ?3, subtotal = ?4, discount_amount = ?5,
                 tax_amount = ?6, total_amount = ?7, expected_at = ?8, notes = ?9,
                 meta = COALESCE(?10, meta), updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?11 AND tenant_id = ?12",
            params![
                supplier_id,
                warehouse_id,
                status,
                subtotal,
                discount_total,
                tax_total,
                total_amount,
                expected_at,
                notes,
                meta,
                existing_id,
                tenant_id,
            ],
        )?;
        tx.execute(
            "DELETE FROM purchase_order_items WHERE tenant_id = ?1 AND purchase_order_id = ?2",
            params![tenant_id, existing_id],
        )?;
        (existing_id, ord_num)
    } else {
        let new_id = Uuid::new_v4().to_string();
        let ord_num = match clean_opt(input.order_number.as_deref()) {
            Some(custom) => custom,
            None => next_order_number(&tx, &tenant_id)?,
        };
        tx.execute(
            "INSERT INTO purchase_orders (
                id, tenant_id, order_number, supplier_id, warehouse_id, status,
                subtotal, discount_amount, tax_amount, total_amount, expected_at, notes, meta,
                created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                ord_num,
                supplier_id,
                warehouse_id,
                status,
                subtotal,
                discount_total,
                tax_total,
                total_amount,
                expected_at,
                notes,
                meta,
            ],
        )?;
        (new_id, ord_num)
    };

    for (idx, l) in built_lines.iter().enumerate() {
        tx.execute(
            "INSERT INTO purchase_order_items (
                id, tenant_id, purchase_order_id, product_id, variant_id, line_number,
                description, pack_size, quantity, unit_cost, discount_amount, tax_rate, tax_amount,
                line_subtotal, line_total, notes, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, datetime('now','utc'), datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                order_id,
                l.product_id,
                l.variant_id,
                (idx + 1) as i64,
                l.description,
                l.pack_size,
                l.quantity,
                l.unit_cost,
                l.discount_amount,
                l.tax_rate,
                l.tax_amount,
                l.line_subtotal,
                l.line_total,
                l.notes,
            ],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE",
        "purchases",
        "INFO",
        Some("purchase_orders"),
        Some(&order_id),
        &format!("Orden de compra guardada: {order_number} (${total_amount:.2})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "purchases:save",
        &order_id,
        if input.id.is_some() { "UPDATE" } else { "CREATE" },
        json!({ "purchaseId": order_id, "orderNumber": order_number, "totalAmount": total_amount }),
    );
    tx.commit()?;

    get_purchase_detail_conn(&conn, &tenant_id, &order_id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar el pedido".into()))
}

fn move_purchase(
    engine: &DesktopEngine,
    input: &GetPurchaseByIdParams,
    next: &str,
) -> Result<PurchaseOrderDetail, DesktopError> {
    let sess = require_permission(engine, "purchases.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let tx = conn.transaction()?;
    let po: Option<(String, String)> = tx
        .query_row(
            "SELECT status, warehouse_id FROM purchase_orders WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((status, warehouse_id)) = po else {
        return Err(DesktopError::Business("Pedido no encontrado".into()));
    };
    if status == "received" {
        return Err(DesktopError::Business("El pedido ya fue recibido".into()));
    }
    if status == "cancelled" {
        return Err(DesktopError::Business("El pedido ya está cancelado".into()));
    }

    if next == "received" {
        let items: Vec<(Option<String>, String, f64, f64)> = {
            let mut stmt = tx.prepare(
                "SELECT product_id, IFNULL(variant_id, ''), quantity, unit_cost
                 FROM purchase_order_items WHERE tenant_id = ?1 AND purchase_order_id = ?2",
            )?;
            let rows = stmt.query_map(params![tenant_id, input.id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        };

        for (pid_opt, vid, qty, unit_cost) in items {
            let Some(pid) = pid_opt else {
                continue;
            };
            let track: Option<i64> = tx
                .query_row(
                    "SELECT track_inventory FROM products WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, pid],
                    |r| r.get(0),
                )
                .optional()?;
            if track.unwrap_or(0) != 0 {
                let inv_id: Option<String> = tx
                    .query_row(
                        "SELECT id FROM inventory
                         WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4 LIMIT 1",
                        params![tenant_id, warehouse_id, pid, vid],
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
                        params![Uuid::new_v4().to_string(), tenant_id, warehouse_id, pid, vid, qty],
                    )?;
                }
            }
            if unit_cost > 0.0 {
                tx.execute(
                    "UPDATE products SET cost_price = ?1, updated_at = datetime('now','utc'), version = version + 1
                     WHERE tenant_id = ?2 AND id = ?3",
                    params![unit_cost, tenant_id, pid],
                )?;
            }
        }

        tx.execute(
            "UPDATE purchase_order_items SET quantity_received = quantity, updated_at = datetime('now','utc')
             WHERE tenant_id = ?1 AND purchase_order_id = ?2",
            params![tenant_id, input.id],
        )?;
        tx.execute(
            "UPDATE purchase_orders
             SET status = 'received', received_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?1 AND tenant_id = ?2",
            params![input.id, tenant_id],
        )?;
    } else {
        tx.execute(
            "UPDATE purchase_orders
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
        "purchases",
        "INFO",
        Some("purchase_orders"),
        Some(&input.id),
        &format!("Orden de compra {} marcada como {next}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        if next == "received" {
            "purchases:receive"
        } else {
            "purchases:cancel"
        },
        &input.id,
        "UPDATE",
        json!({ "purchaseId": input.id, "status": next }),
    );
    tx.commit()?;

    get_purchase_detail_conn(&conn, &tenant_id, &input.id)?
        .ok_or_else(|| DesktopError::Business("Pedido no encontrado".into()))
}

pub fn receive(
    engine: &DesktopEngine,
    input: &GetPurchaseByIdParams,
) -> Result<PurchaseOrderDetail, DesktopError> {
    move_purchase(engine, input, "received")
}

pub fn cancel(
    engine: &DesktopEngine,
    input: &GetPurchaseByIdParams,
) -> Result<PurchaseOrderDetail, DesktopError> {
    move_purchase(engine, input, "cancelled")
}
