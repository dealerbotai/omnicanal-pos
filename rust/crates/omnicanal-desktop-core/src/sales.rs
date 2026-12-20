use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id, AuthSession,
};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use chrono::{Duration, Utc};
use omnicanal_core::validate_line_discount;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleItemInput {
    pub product_id: String,
    pub qty: f64,
    pub price_unit: Option<f64>,
    pub variant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SalePaymentInput {
    pub method: String,
    pub amount: f64,
    pub reference: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SalePayment {
    pub method: String,
    pub amount: f64,
    pub reference: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSaleInput {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub customer_id: Option<String>,
    pub discount_percent: Option<f64>,
    pub is_credit: Option<bool>,
    pub credit_days: Option<i64>,
    pub payment_method: Option<String>,
    pub payments: Option<Vec<SalePaymentInput>>,
    pub cash_received: Option<f64>,
    pub notes: Option<String>,
    pub items: Vec<SaleItemInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedSaleItemSummary {
    pub product_id: String,
    pub sku: String,
    pub name: String,
    pub qty: f64,
    pub price: f64,
    pub discount_amount: f64,
    pub is_clearance: i64,
    pub line_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedSaleResult {
    pub id: String,
    pub sale_number: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sold_at: Option<String>,
    pub status: String,
    pub payment_method: String,
    pub payments: Vec<SalePayment>,
    pub subtotal: f64,
    pub discount_percent: f64,
    pub discount_amount: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub cash_received: f64,
    pub change_amount: f64,
    pub is_credit: bool,
    pub credit_days: i64,
    pub due_at: Option<String>,
    pub paid_amount: f64,
    pub balance_due: f64,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
    pub customer_code: Option<String>,
    pub customer_tier: String,
    pub items: Vec<CreatedSaleItemSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleDetailItem {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub sku: String,
    pub name: String,
    pub display_name: String,
    pub qty: f64,
    pub price_unit: f64,
    pub discount_amount: f64,
    pub is_clearance: i64,
    pub line_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleSummaryRow {
    pub id: String,
    pub sale_number: String,
    pub status: String,
    pub payment_method: String,
    pub subtotal: f64,
    pub discount_percent: f64,
    pub discount_amount: f64,
    pub tax_amount: Option<f64>,
    pub total_amount: f64,
    pub cash_received: Option<f64>,
    pub change_amount: Option<f64>,
    pub is_credit: i64,
    pub credit_days: i64,
    pub due_at: Option<String>,
    pub paid_amount: f64,
    pub balance_due: f64,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
    pub customer_code: Option<String>,
    pub customer_tier: String,
    pub sync_status: String,
    pub sold_at: String,
    pub voided_at: Option<String>,
    pub void_reason: Option<String>,
    pub warehouse_id: Option<String>,
    pub warehouse_code: Option<String>,
    pub warehouse_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleDetail {
    #[serde(flatten)]
    pub summary: SaleSummaryRow,
    pub items: Vec<SaleDetailItem>,
    pub payments: Vec<SalePayment>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetSaleByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListRecentSalesParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListSalesParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub customer_id: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub status: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidSaleParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidSaleResult {
    pub ok: bool,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesSummaryParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesByPaymentItem {
    pub method: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesByDayItem {
    pub day: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesSummaryResult {
    pub tickets: i64,
    pub paid: i64,
    pub credit_tickets: i64,
    pub credit_pending: f64,
    pub discount_total: f64,
    pub voided: i64,
    pub subtotal: f64,
    pub tax: f64,
    pub total: f64,
    pub ticket_avg: f64,
    pub by_payment: Vec<SalesByPaymentItem>,
    pub by_day: Vec<SalesByDayItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterCreditPaymentParams {
    pub tenant_id: Option<String>,
    pub sale_id: String,
    pub method: String,
    pub amount: f64,
    pub reference: Option<String>,
}

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn clamp_discount_percent(raw: Option<f64>) -> f64 {
    round2(raw.unwrap_or(0.0)).clamp(0.0, 100.0)
}

fn is_valid_payment_method(method: &str) -> bool {
    matches!(
        method,
        "cash" | "card" | "transfer" | "deposit" | "other" | "codi"
    )
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn next_sale_number(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sales WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let suffix = Uuid::new_v4().to_string()[..4].to_ascii_uppercase();
        let num = format!("V{n:06}-{suffix}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM sales WHERE tenant_id = ?1 AND sale_number = ?2 LIMIT 1",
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

pub(crate) fn get_sale_detail_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<SaleDetail>, DesktopError> {
    let sale_opt = conn
        .query_row(
            "SELECT s.id, s.sale_number, s.status, IFNULL(s.payment_method, 'cash'),
                    s.subtotal, IFNULL(s.discount_percent, 0), IFNULL(s.discount_amount, 0),
                    s.tax_amount, s.total_amount, s.cash_received, s.change_amount,
                    IFNULL(s.is_credit, 0), IFNULL(s.credit_days, 0), s.due_at,
                    CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END,
                    CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END,
                    s.customer_id, c.name, c.code, IFNULL(c.customer_tier, 'general'),
                    s.sync_status, s.sold_at, s.voided_at, s.void_reason,
                    s.warehouse_id, w.code, w.name
             FROM sales s
             LEFT JOIN customers c ON c.id = s.customer_id AND c.tenant_id = s.tenant_id
             LEFT JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id
             WHERE s.tenant_id = ?1 AND s.id = ?2
             LIMIT 1",
            params![tenant_id, id],
            |r| {
                Ok(SaleSummaryRow {
                    id: r.get(0)?,
                    sale_number: r.get(1)?,
                    status: r.get(2)?,
                    payment_method: r.get(3)?,
                    subtotal: r.get(4)?,
                    discount_percent: r.get(5)?,
                    discount_amount: r.get(6)?,
                    tax_amount: r.get(7)?,
                    total_amount: r.get(8)?,
                    cash_received: r.get(9)?,
                    change_amount: r.get(10)?,
                    is_credit: r.get(11)?,
                    credit_days: r.get(12)?,
                    due_at: r.get(13)?,
                    paid_amount: r.get(14)?,
                    balance_due: r.get(15)?,
                    customer_id: r.get(16)?,
                    customer_name: r.get(17)?,
                    customer_code: r.get(18)?,
                    customer_tier: r.get(19)?,
                    sync_status: r.get(20)?,
                    sold_at: r.get(21)?,
                    voided_at: r.get(22)?,
                    void_reason: r.get(23)?,
                    warehouse_id: r.get(24)?,
                    warehouse_code: r.get(25)?,
                    warehouse_name: r.get(26)?,
                })
            },
        )
        .optional()?;
    let Some(summary) = sale_opt else {
        return Ok(None);
    };

    let mut items_stmt = conn.prepare(
        "SELECT si.product_id, si.variant_id, p.sku, p.name,
                TRIM(p.name || CASE WHEN si.variant_id IS NOT NULL AND si.variant_id <> '' THEN
                     ' · ' || TRIM(IFNULL('T' || NULLIF(v.size,''), '') || ' ' || IFNULL(v.color,'')) ELSE '' END),
                si.quantity, si.price_unit, IFNULL(si.discount_amount, 0),
                IFNULL(si.is_clearance, 0), si.line_total
         FROM sale_items si
         JOIN products p ON p.id = si.product_id AND p.tenant_id = si.tenant_id
         LEFT JOIN product_variants v ON v.id = si.variant_id AND v.tenant_id = si.tenant_id
         WHERE si.sale_id = ?1 AND si.tenant_id = ?2
         ORDER BY si.line_number ASC",
    )?;
    let items_rows = items_stmt.query_map(params![id, tenant_id], |r| {
        Ok(SaleDetailItem {
            product_id: r.get(0)?,
            variant_id: r.get(1)?,
            sku: r.get(2)?,
            name: r.get(3)?,
            display_name: r.get(4)?,
            qty: r.get(5)?,
            price_unit: r.get(6)?,
            discount_amount: r.get(7)?,
            is_clearance: r.get(8)?,
            line_total: r.get(9)?,
        })
    })?;
    let mut items = Vec::new();
    for item in items_rows {
        items.push(item?);
    }

    let mut pay_stmt = conn.prepare(
        "SELECT method, amount, reference, created_at
         FROM sale_payments WHERE sale_id = ?1 AND tenant_id = ?2 ORDER BY created_at ASC",
    )?;
    let pay_rows = pay_stmt.query_map(params![id, tenant_id], |r| {
        Ok(SalePayment {
            method: r.get(0)?,
            amount: r.get(1)?,
            reference: r.get(2)?,
            created_at: r.get(3)?,
        })
    })?;
    let mut payments = Vec::new();
    for item in pay_rows {
        payments.push(item?);
    }

    Ok(Some(SaleDetail {
        summary,
        items,
        payments,
    }))
}

pub(crate) fn create_sale_conn(
    conn: &mut Connection,
    sess: &AuthSession,
    tenant_id: &str,
    input: &CreateSaleInput,
) -> Result<CreatedSaleResult, DesktopError> {
    if input.items.is_empty() {
        return Err(DesktopError::Business("La venta no tiene productos".into()));
    }

    struct AggItem {
        product_id: String,
        variant_id: Option<String>,
        qty: f64,
        explicit_price_unit: Option<f64>,
    }
    let mut agg_order = Vec::<String>::new();
    let mut agg_map = HashMap::<String, AggItem>::new();
    for it in &input.items {
        if it.product_id.trim().is_empty() || !(it.qty > 0.0) {
            return Err(DesktopError::Business(
                "Cantidad inválida en el carrito".into(),
            ));
        }
        let vid = clean_opt(it.variant_id.as_deref());
        let key = format!("{}::{}", it.product_id, vid.as_deref().unwrap_or(""));
        if let Some(prev) = agg_map.get_mut(&key) {
            prev.qty += it.qty;
            if prev.explicit_price_unit.is_none() && it.price_unit.is_some() {
                prev.explicit_price_unit = it.price_unit;
            }
        } else {
            agg_order.push(key.clone());
            agg_map.insert(
                key,
                AggItem {
                    product_id: it.product_id.clone(),
                    variant_id: vid,
                    qty: it.qty,
                    explicit_price_unit: it.price_unit,
                },
            );
        }
    }

    let discount_percent = clamp_discount_percent(input.discount_percent);
    let is_credit = input.is_credit.unwrap_or(false);
    let warehouse_id = resolve_warehouse_id(conn, tenant_id, input.warehouse_id.as_deref())?;

    let tx = conn.transaction()?;

    struct CustomerSnap {
        id: String,
        code: Option<String>,
        name: String,
        customer_tier: String,
        credit_limit: f64,
        credit_days: i64,
    }
    let customer = if let Some(ref cid) = clean_opt(input.customer_id.as_deref()) {
        let row: Option<CustomerSnap> = tx
            .query_row(
                "SELECT id, code, name, IFNULL(customer_tier, 'general'),
                        IFNULL(credit_limit, 0), IFNULL(credit_days, 0)
                 FROM customers WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, cid],
                |r| {
                    Ok(CustomerSnap {
                        id: r.get(0)?,
                        code: r.get(1)?,
                        name: r.get(2)?,
                        customer_tier: r.get(3)?,
                        credit_limit: r.get(4)?,
                        credit_days: r.get(5)?,
                    })
                },
            )
            .optional()?;
        if row.is_none() {
            return Err(DesktopError::Business(
                "El cliente seleccionado no existe".into(),
            ));
        }
        row
    } else {
        None
    };

    struct PersistLine {
        id: String,
        product_id: String,
        variant_id: Option<String>,
        sku: String,
        name: String,
        line_number: i64,
        qty: f64,
        price_unit: f64,
        cost_unit: f64,
        discount_amount: f64,
        is_clearance: i64,
        tax_rate: f64,
        tax_amount: f64,
        line_subtotal: f64,
        line_total: f64,
        track_inventory: bool,
        inventory_id: Option<String>,
    }

    let mut subtotal = 0.0;
    let mut discount_amount = 0.0;
    let mut tax_amount = 0.0;
    let mut lines = Vec::<PersistLine>::new();
    let mut line_num = 1i64;

    for key in &agg_order {
        let item = &agg_map[key];
        let prod: Option<(String, String, f64, f64, f64, i64, i64, i64, Option<f64>)> = tx
            .query_row(
                "SELECT sku, name, IFNULL(sale_price, 0), IFNULL(cost_price, 0), IFNULL(tax_rate, 0),
                        track_inventory, has_variants, IFNULL(is_clearance, 0), clearance_price
                 FROM products WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, item.product_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                        r.get(8)?,
                    ))
                },
            )
            .optional()?;
        let Some((
            prod_sku,
            prod_name,
            base_sale_price,
            cost_price,
            tax_rate,
            track_inv_i,
            has_variants_i,
            is_clearance_i,
            clearance_price,
        )) = prod
        else {
            return Err(DesktopError::Business(format!(
                "Producto no encontrado ({})",
                item.product_id
            )));
        };

        let track_inventory = track_inv_i != 0;
        let has_variants = has_variants_i != 0;
        let is_clearance = is_clearance_i != 0;

        let mut variant_sku: Option<String> = None;
        let mut variant_price_override: Option<f64> = None;
        let mut display_name = prod_name.clone();

        if let Some(ref vid) = item.variant_id {
            let var: Option<(Option<String>, Option<String>, String, Option<f64>)> = tx
                .query_row(
                    "SELECT size, color, sku, price_override FROM product_variants
                     WHERE tenant_id = ?1 AND id = ?2 AND product_id = ?3 AND is_active = 1 LIMIT 1",
                    params![tenant_id, vid, item.product_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?;
            let Some((sz, cl, vsku, p_ov)) = var else {
                return Err(DesktopError::Business(format!(
                    "Variante no encontrada para {prod_name}"
                )));
            };
            variant_sku = Some(vsku);
            variant_price_override = p_ov;
            let mut label_parts = Vec::new();
            if let Some(s) = sz.filter(|s| !s.is_empty()) {
                label_parts.push(format!("T{s}"));
            }
            if let Some(c) = cl.filter(|c| !c.is_empty()) {
                label_parts.push(c);
            }
            if !label_parts.is_empty() {
                display_name = format!("{prod_name} · {}", label_parts.join(" "));
            }
        } else if has_variants {
            return Err(DesktopError::Business(format!(
                "Selecciona talla y color de {prod_name}"
            )));
        }

        let inv: Option<(String, f64)> = tx
            .query_row(
                "SELECT id, IFNULL(quantity_available, 0) FROM inventory
                 WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4 LIMIT 1",
                params![
                    tenant_id,
                    warehouse_id,
                    item.product_id,
                    item.variant_id.as_deref().unwrap_or("")
                ],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        if track_inventory {
            let Some((_, avail)) = &inv else {
                return Err(DesktopError::Business(format!(
                    "Sin inventario registrado para {display_name}"
                )));
            };
            if *avail < item.qty - 0.0001 {
                return Err(DesktopError::Business(format!(
                    "Stock insuficiente para {display_name} (disponible: {avail})"
                )));
            }
        }

        let unit_price = if is_clearance && clearance_price.is_some() {
            clearance_price.unwrap()
        } else if let Some(explicit) = item.explicit_price_unit {
            explicit
        } else if let Some(ov) = variant_price_override {
            ov
        } else {
            base_sale_price
        };

        let gross_sub = round2(item.qty * unit_price);
        let line_disc = if is_clearance {
            0.0
        } else {
            round2((gross_sub * discount_percent) / 100.0)
        };
        validate_line_discount(is_clearance, line_disc, 0.0)
            .map_err(|e| DesktopError::Business(e.to_string()))?;

        let net_sub = round2(gross_sub - line_disc);
        let line_tax = round2((net_sub * tax_rate) / 100.0);
        let line_tot = round2(net_sub + line_tax);

        subtotal = round2(subtotal + gross_sub);
        discount_amount = round2(discount_amount + line_disc);
        tax_amount = round2(tax_amount + line_tax);

        lines.push(PersistLine {
            id: Uuid::new_v4().to_string(),
            product_id: item.product_id.clone(),
            variant_id: item.variant_id.clone(),
            sku: variant_sku.unwrap_or(prod_sku),
            name: display_name,
            line_number: line_num,
            qty: item.qty,
            price_unit: unit_price,
            cost_unit: cost_price,
            discount_amount: line_disc,
            is_clearance: if is_clearance { 1 } else { 0 },
            tax_rate,
            tax_amount: line_tax,
            line_subtotal: net_sub,
            line_total: line_tot,
            track_inventory,
            inventory_id: inv.map(|x| x.0),
        });
        line_num += 1;
    }

    let total = round2(subtotal - discount_amount + tax_amount);

    struct PaymentPlan {
        payments: Vec<SalePayment>,
        status: String,
        payment_method: String,
        cash_tendered: f64,
        change: f64,
        paid_amount: f64,
        balance_due: f64,
        credit_days: i64,
        due_at: Option<String>,
    }

    let plan = if is_credit {
        let Some(ref cust) = customer else {
            return Err(DesktopError::Business(
                "Debes seleccionar un cliente registrado para otorgar una venta a crédito.".into(),
            ));
        };
        let raw_payments: Vec<SalePayment> = input
            .payments
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .filter(|p| !p.method.trim().is_empty() && p.amount > 0.0)
            .map(|p| SalePayment {
                method: p.method.clone(),
                amount: round2(p.amount).min(total),
                reference: clean_opt(p.reference.as_deref()),
                created_at: None,
            })
            .collect();
        for p in &raw_payments {
            if !is_valid_payment_method(&p.method) {
                return Err(DesktopError::Business(format!(
                    "Forma de pago no válida para abono inicial: {}",
                    p.method
                )));
            }
        }
        let paid_amount = round2(raw_payments.iter().map(|p| p.amount).sum::<f64>()).min(total);
        let balance_due = round2((total - paid_amount).max(0.0));

        if balance_due > 0.009 {
            let limit = cust.credit_limit;
            if limit <= 0.0 {
                return Err(DesktopError::Business(format!(
                    "El cliente \"{}\" no tiene línea de crédito autorizada (límite $0.00). Configura su límite en el módulo Clientes.",
                    cust.name
                )));
            }
            let open_balance: f64 = tx.query_row(
                "SELECT COALESCE(ROUND(SUM(balance_due), 2), 0) FROM sales
                 WHERE tenant_id = ?1 AND customer_id = ?2 AND status IN ('open', 'partial')",
                params![tenant_id, cust.id],
                |r| r.get(0),
            )?;
            let available_credit = round2((limit - open_balance).max(0.0));
            if balance_due > available_credit + 0.01 {
                return Err(DesktopError::Business(format!(
                    "Límite de crédito excedido para \"{}\". Disponible: ${:.2}, saldo solicitado a crédito: ${:.2}.",
                    cust.name, available_credit, balance_due
                )));
            }
        }

        let credit_days = input
            .credit_days
            .filter(|&d| d > 0)
            .unwrap_or_else(|| if cust.credit_days > 0 { cust.credit_days } else { 30 })
            .max(1);
        let due_at = Some(
            (Utc::now() + Duration::days(credit_days))
                .format("%Y-%m-%d")
                .to_string(),
        );
        let status = if balance_due <= 0.009 {
            "paid"
        } else if paid_amount > 0.0 {
            "partial"
        } else {
            "open"
        }
        .to_string();
        let payment_method = if balance_due > 0.009 {
            "credit".to_string()
        } else if raw_payments.len() == 1 {
            raw_payments[0].method.clone()
        } else {
            "mixed".to_string()
        };
        let cash_applied = round2(
            raw_payments
                .iter()
                .filter(|p| p.method == "cash")
                .map(|p| p.amount)
                .sum(),
        );
        let tendered = input.cash_received.unwrap_or(0.0);
        let cash_tendered = round2(if tendered > 0.0 { tendered } else { cash_applied });
        let change = if cash_applied > 0.0 && cash_tendered > cash_applied {
            round2(cash_tendered - cash_applied)
        } else {
            0.0
        };

        PaymentPlan {
            payments: raw_payments,
            status,
            payment_method,
            cash_tendered,
            change,
            paid_amount,
            balance_due,
            credit_days,
            due_at,
        }
    } else {
        let mut list: Vec<SalePayment> = input
            .payments
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .filter(|p| !p.method.trim().is_empty() && p.amount > 0.0)
            .map(|p| SalePayment {
                method: p.method.clone(),
                amount: round2(p.amount),
                reference: clean_opt(p.reference.as_deref()),
                created_at: None,
            })
            .collect();
        if list.is_empty() {
            let fallback = clean_opt(input.payment_method.as_deref())
                .unwrap_or_else(|| "cash".to_string());
            if !is_valid_payment_method(&fallback) {
                return Err(DesktopError::Business(format!(
                    "Forma de pago no válida: {fallback}"
                )));
            }
            list.push(SalePayment {
                method: fallback,
                amount: total,
                reference: None,
                created_at: None,
            });
        } else {
            for p in &list {
                if !is_valid_payment_method(&p.method) {
                    return Err(DesktopError::Business(format!(
                        "Forma de pago no válida: {}",
                        p.method
                    )));
                }
            }
            let paid = round2(list.iter().map(|p| p.amount).sum());
            if paid < round2(total - 0.01) {
                return Err(DesktopError::Business(format!(
                    "El pago está incompleto: faltan {}",
                    round2(total - paid)
                )));
            }
        }
        let cash_applied = round2(
            list.iter()
                .filter(|p| p.method == "cash")
                .map(|p| p.amount)
                .sum(),
        );
        let tendered = input.cash_received.unwrap_or(0.0);
        let cash_tendered = round2(if tendered > 0.0 { tendered } else { cash_applied });
        let change = round2((cash_tendered - total).max(0.0));
        let payment_method = if list.len() == 1 {
            list[0].method.clone()
        } else {
            "mixed".to_string()
        };

        PaymentPlan {
            payments: list,
            status: "paid".into(),
            payment_method,
            cash_tendered,
            change,
            paid_amount: total,
            balance_due: 0.0,
            credit_days: 0,
            due_at: None,
        }
    };

    let sale_id = Uuid::new_v4().to_string();
    let sale_number = next_sale_number(&tx, tenant_id)?;
    let pos_session_id: Option<String> = tx
        .query_row(
            "SELECT id FROM pos_sessions WHERE tenant_id = ?1 AND warehouse_id = ?2 AND status = 'open'
             ORDER BY opened_at DESC LIMIT 1",
            params![tenant_id, warehouse_id],
            |r| r.get(0),
        )
        .optional()?;
    let notes = clean_opt(input.notes.as_deref());

    tx.execute(
        "INSERT INTO sales (
            id, tenant_id, warehouse_id, pos_session_id, sale_number, status, payment_method,
            subtotal, discount_percent, discount_amount, tax_amount, total_amount,
            cash_received, change_amount, is_credit, credit_days, due_at, paid_amount, balance_due,
            customer_id, cashier_user_id, notes, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, datetime('now','utc'), datetime('now','utc'))",
        params![
            sale_id,
            tenant_id,
            warehouse_id,
            pos_session_id,
            sale_number,
            plan.status,
            plan.payment_method,
            subtotal,
            discount_percent,
            discount_amount,
            tax_amount,
            total,
            plan.cash_tendered,
            plan.change,
            if is_credit { 1i64 } else { 0i64 },
            plan.credit_days,
            plan.due_at,
            plan.paid_amount,
            plan.balance_due,
            customer.as_ref().map(|c| c.id.as_str()),
            sess.user_id,
            notes,
        ],
    )?;

    for line in &lines {
        tx.execute(
            "INSERT INTO sale_items (
                id, tenant_id, sale_id, product_id, variant_id, line_number, quantity,
                price_unit, cost_unit, discount_amount, is_clearance, tax_rate, tax_amount,
                line_subtotal, line_total, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now','utc'), datetime('now','utc'))",
            params![
                line.id,
                tenant_id,
                sale_id,
                line.product_id,
                line.variant_id,
                line.line_number,
                line.qty,
                line.price_unit,
                line.cost_unit,
                line.discount_amount,
                line.is_clearance,
                line.tax_rate,
                line.tax_amount,
                line.line_subtotal,
                line.line_total,
            ],
        )?;
        if line.track_inventory {
            if let Some(ref inv_id) = line.inventory_id {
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
        }
    }

    for payment in &plan.payments {
        tx.execute(
            "INSERT INTO sale_payments (id, tenant_id, sale_id, method, amount, reference, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                sale_id,
                payment.method,
                payment.amount,
                payment.reference,
            ],
        )?;
    }

    let sold_at: Option<String> = tx
        .query_row(
            "SELECT sold_at FROM sales WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, sale_id],
            |r| r.get(0),
        )
        .optional()?;

    record_audit_log_conn(
        &tx,
        tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CREATE",
        "sales",
        "INFO",
        Some("sales"),
        Some(&sale_id),
        &format!("Venta registrada {sale_number} por ${total:.2}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        tenant_id,
        "sales:create",
        &sale_id,
        "CREATE",
        json!({
            "saleId": sale_id,
            "saleNumber": sale_number,
            "totalAmount": total,
            "isCredit": is_credit,
            "balanceDue": plan.balance_due,
        }),
    );
    tx.commit()?;

    Ok(CreatedSaleResult {
        id: sale_id,
        sale_number,
        sold_at,
        status: plan.status,
        payment_method: plan.payment_method,
        payments: plan.payments,
        subtotal,
        discount_percent,
        discount_amount,
        tax_amount,
        total_amount: total,
        cash_received: plan.cash_tendered,
        change_amount: plan.change,
        is_credit,
        credit_days: plan.credit_days,
        due_at: plan.due_at,
        paid_amount: plan.paid_amount,
        balance_due: plan.balance_due,
        customer_id: customer.as_ref().map(|c| c.id.clone()),
        customer_name: customer.as_ref().map(|c| c.name.clone()),
        customer_code: customer.as_ref().and_then(|c| c.code.clone()),
        customer_tier: customer
            .as_ref()
            .map(|c| c.customer_tier.clone())
            .unwrap_or_else(|| "general".to_string()),
        items: lines
            .into_iter()
            .map(|l| CreatedSaleItemSummary {
                product_id: l.product_id,
                sku: l.sku,
                name: l.name,
                qty: l.qty,
                price: l.price_unit,
                discount_amount: l.discount_amount,
                is_clearance: l.is_clearance,
                line_total: l.line_total,
            })
            .collect(),
    })
}

pub fn create(
    engine: &DesktopEngine,
    input: &CreateSaleInput,
) -> Result<CreatedSaleResult, DesktopError> {
    let sess = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    create_sale_conn(&mut conn, &sess, &tenant_id, input)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetSaleByIdParams,
) -> Result<Option<SaleDetail>, DesktopError> {
    let _ = require_permission(engine, "sales.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_sale_detail_conn(&conn, &tenant_id, &input.id)
}

pub fn list_recent(
    engine: &DesktopEngine,
    input: &ListRecentSalesParams,
) -> Result<Vec<SaleSummaryRow>, DesktopError> {
    let _ = require_permission(engine, "sales.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(10).clamp(1, 100);
    let warehouse_id = match clean_opt(input.warehouse_id.as_deref()) {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(&raw))?),
        None => None,
    };

    let base = "SELECT s.id, s.sale_number, s.status, IFNULL(s.payment_method, 'cash'),
                       s.subtotal, IFNULL(s.discount_percent, 0), IFNULL(s.discount_amount, 0),
                       s.tax_amount, s.total_amount, s.cash_received, s.change_amount,
                       IFNULL(s.is_credit, 0), IFNULL(s.credit_days, 0), s.due_at,
                       CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END,
                       CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END,
                       s.customer_id, c.name, c.code, IFNULL(c.customer_tier, 'general'),
                       s.sync_status, s.sold_at, s.voided_at, s.void_reason,
                       s.warehouse_id, w.code, w.name
                FROM sales s
                LEFT JOIN customers c ON c.id = s.customer_id AND c.tenant_id = s.tenant_id
                LEFT JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id";

    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<SaleSummaryRow> {
        Ok(SaleSummaryRow {
            id: r.get(0)?,
            sale_number: r.get(1)?,
            status: r.get(2)?,
            payment_method: r.get(3)?,
            subtotal: r.get(4)?,
            discount_percent: r.get(5)?,
            discount_amount: r.get(6)?,
            tax_amount: r.get(7)?,
            total_amount: r.get(8)?,
            cash_received: r.get(9)?,
            change_amount: r.get(10)?,
            is_credit: r.get(11)?,
            credit_days: r.get(12)?,
            due_at: r.get(13)?,
            paid_amount: r.get(14)?,
            balance_due: r.get(15)?,
            customer_id: r.get(16)?,
            customer_name: r.get(17)?,
            customer_code: r.get(18)?,
            customer_tier: r.get(19)?,
            sync_status: r.get(20)?,
            sold_at: r.get(21)?,
            voided_at: r.get(22)?,
            void_reason: r.get(23)?,
            warehouse_id: r.get(24)?,
            warehouse_code: r.get(25)?,
            warehouse_name: r.get(26)?,
        })
    };

    let mut out = Vec::new();
    if let Some(wh) = warehouse_id {
        let mut stmt = conn.prepare(&format!(
            "{base} WHERE s.tenant_id = ?1 AND s.warehouse_id = ?2 ORDER BY s.sold_at DESC LIMIT ?3"
        ))?;
        let rows = stmt.query_map(params![tenant_id, wh, limit], map_row)?;
        for item in rows {
            out.push(item?);
        }
    } else {
        let mut stmt = conn.prepare(&format!(
            "{base} WHERE s.tenant_id = ?1 ORDER BY s.sold_at DESC LIMIT ?2"
        ))?;
        let rows = stmt.query_map(params![tenant_id, limit], map_row)?;
        for item in rows {
            out.push(item?);
        }
    }
    Ok(out)
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListSalesParams,
) -> Result<Vec<SaleSummaryRow>, DesktopError> {
    let _ = require_permission(engine, "sales.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let limit = input.limit.unwrap_or(50).clamp(1, 200);
    let offset = input.offset.unwrap_or(0).max(0);
    let warehouse_id = match clean_opt(input.warehouse_id.as_deref()) {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(&raw))?),
        None => None,
    };

    let mut where_parts = vec!["s.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];
    if let Some(wh) = warehouse_id {
        args.push(rusqlite::types::Value::Text(wh));
        where_parts.push(format!("s.warehouse_id = ?{}", args.len()));
    }
    if let Some(cid) = clean_opt(input.customer_id.as_deref()) {
        args.push(rusqlite::types::Value::Text(cid));
        where_parts.push(format!("s.customer_id = ?{}", args.len()));
    }
    if let Some(from) = clean_opt(input.from.as_deref()) {
        args.push(rusqlite::types::Value::Text(from));
        where_parts.push(format!("s.sold_at >= ?{}", args.len()));
    }
    if let Some(to) = clean_opt(input.to.as_deref()) {
        args.push(rusqlite::types::Value::Text(to));
        where_parts.push(format!("s.sold_at < datetime(?{}, '+1 day')", args.len()));
    }
    if let Some(st) = clean_opt(input.status.as_deref()) {
        if st == "credit" {
            where_parts.push("s.status IN ('open', 'partial')".to_string());
        } else {
            args.push(rusqlite::types::Value::Text(st));
            where_parts.push(format!("s.status = ?{}", args.len()));
        }
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        args.push(rusqlite::types::Value::Text(format!("%{q}%")));
        let idx = args.len();
        where_parts.push(format!(
            "(s.sale_number LIKE ?{idx} OR IFNULL(s.payment_method,'') LIKE ?{idx} OR IFNULL(c.name,'') LIKE ?{idx} OR IFNULL(c.code,'') LIKE ?{idx})"
        ));
    }

    args.push(rusqlite::types::Value::Integer(limit));
    let lim_idx = args.len();
    args.push(rusqlite::types::Value::Integer(offset));
    let off_idx = args.len();

    let sql = format!(
        "SELECT s.id, s.sale_number, s.status, IFNULL(s.payment_method, 'cash'),
                s.subtotal, IFNULL(s.discount_percent, 0), IFNULL(s.discount_amount, 0),
                s.tax_amount, s.total_amount, s.cash_received, s.change_amount,
                IFNULL(s.is_credit, 0), IFNULL(s.credit_days, 0), s.due_at,
                CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.paid_amount, 0) ELSE s.total_amount END,
                CASE WHEN IFNULL(s.is_credit, 0) = 1 THEN IFNULL(s.balance_due, 0) ELSE 0 END,
                s.customer_id, c.name, c.code, IFNULL(c.customer_tier, 'general'),
                s.sync_status, s.sold_at, s.voided_at, s.void_reason,
                s.warehouse_id, w.code, w.name
         FROM sales s
         JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id
         LEFT JOIN customers c ON c.id = s.customer_id AND c.tenant_id = s.tenant_id
         WHERE {}
         ORDER BY s.sold_at DESC
         LIMIT ?{lim_idx} OFFSET ?{off_idx}",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(SaleSummaryRow {
            id: r.get(0)?,
            sale_number: r.get(1)?,
            status: r.get(2)?,
            payment_method: r.get(3)?,
            subtotal: r.get(4)?,
            discount_percent: r.get(5)?,
            discount_amount: r.get(6)?,
            tax_amount: r.get(7)?,
            total_amount: r.get(8)?,
            cash_received: r.get(9)?,
            change_amount: r.get(10)?,
            is_credit: r.get(11)?,
            credit_days: r.get(12)?,
            due_at: r.get(13)?,
            paid_amount: r.get(14)?,
            balance_due: r.get(15)?,
            customer_id: r.get(16)?,
            customer_name: r.get(17)?,
            customer_code: r.get(18)?,
            customer_tier: r.get(19)?,
            sync_status: r.get(20)?,
            sold_at: r.get(21)?,
            voided_at: r.get(22)?,
            void_reason: r.get(23)?,
            warehouse_id: r.get(24)?,
            warehouse_code: r.get(25)?,
            warehouse_name: r.get(26)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn summary(
    engine: &DesktopEngine,
    input: &SalesSummaryParams,
) -> Result<SalesSummaryResult, DesktopError> {
    let _ = require_permission(engine, "sales.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = match clean_opt(input.warehouse_id.as_deref()) {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(&raw))?),
        None => None,
    };

    let mut where_parts = vec!["s.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];
    if let Some(wh) = warehouse_id {
        args.push(rusqlite::types::Value::Text(wh));
        where_parts.push(format!("s.warehouse_id = ?{}", args.len()));
    }
    if let Some(from) = clean_opt(input.from.as_deref()) {
        args.push(rusqlite::types::Value::Text(from));
        where_parts.push(format!("s.sold_at >= ?{}", args.len()));
    }
    if let Some(to) = clean_opt(input.to.as_deref()) {
        args.push(rusqlite::types::Value::Text(to));
        where_parts.push(format!("s.sold_at < datetime(?{}, '+1 day')", args.len()));
    }
    let clause = where_parts.join(" AND ");

    let (tickets, total, subtotal, discount_total, tax, credit_pending, credit_tickets, voided, paid): (
        i64,
        f64,
        f64,
        f64,
        f64,
        f64,
        i64,
        i64,
        i64,
    ) = conn.query_row(
        &format!(
            "SELECT COUNT(*),
                    IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.total_amount ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.subtotal ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN IFNULL(s.discount_amount,0) ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status IN ('paid','open','partial') THEN s.tax_amount ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status IN ('open','partial') THEN IFNULL(s.balance_due,0) ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status IN ('open','partial') THEN 1 ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status = 'void' THEN 1 ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN s.status = 'paid' THEN 1 ELSE 0 END), 0)
             FROM sales s WHERE {clause}"
        ),
        rusqlite::params_from_iter(args.clone()),
        |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            ))
        },
    )?;

    let mut by_pay_stmt = conn.prepare(&format!(
        "SELECT IFNULL(s.payment_method, 'other'), COUNT(*), IFNULL(SUM(s.total_amount), 0)
         FROM sales s WHERE {clause} AND s.status IN ('paid','open','partial')
         GROUP BY IFNULL(s.payment_method, 'other') ORDER BY 3 DESC"
    ))?;
    let by_pay_rows = by_pay_stmt.query_map(rusqlite::params_from_iter(args.clone()), |r| {
        Ok(SalesByPaymentItem {
            method: r.get(0)?,
            tickets: r.get(1)?,
            total: r.get(2)?,
        })
    })?;
    let mut by_payment = Vec::new();
    for item in by_pay_rows {
        by_payment.push(item?);
    }

    let mut by_day_stmt = conn.prepare(&format!(
        "SELECT date(s.sold_at), COUNT(*), IFNULL(SUM(s.total_amount), 0)
         FROM sales s WHERE {clause} AND s.status IN ('paid','open','partial')
         GROUP BY date(s.sold_at) ORDER BY 1 DESC LIMIT 30"
    ))?;
    let by_day_rows = by_day_stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(SalesByDayItem {
            day: r.get(0)?,
            tickets: r.get(1)?,
            total: r.get(2)?,
        })
    })?;
    let mut by_day = Vec::new();
    for item in by_day_rows {
        by_day.push(item?);
    }

    let active_tickets = paid + credit_tickets;
    let ticket_avg = if active_tickets > 0 {
        round2(total / active_tickets as f64)
    } else {
        0.0
    };

    Ok(SalesSummaryResult {
        tickets,
        paid,
        credit_tickets,
        credit_pending,
        discount_total,
        voided,
        subtotal,
        tax,
        total,
        ticket_avg,
        by_payment,
        by_day,
    })
}

pub fn void_sale(
    engine: &DesktopEngine,
    input: &VoidSaleParams,
) -> Result<VoidSaleResult, DesktopError> {
    let sess = require_permission(engine, "sales.void")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let tx = conn.transaction()?;
    let sale: Option<(String, String)> = tx
        .query_row(
            "SELECT warehouse_id, status FROM sales WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((warehouse_id, status)) = sale else {
        return Err(DesktopError::Business("Venta no encontrada".into()));
    };
    if status == "void" {
        return Err(DesktopError::Business("La venta ya está anulada".into()));
    }

    let reason = clean_opt(input.reason.as_deref());
    tx.execute(
        "UPDATE sales
         SET status = 'void',
             balance_due = 0,
             voided_at = datetime('now','utc'),
             void_reason = ?1,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE id = ?2 AND tenant_id = ?3",
        params![reason, input.id, tenant_id],
    )?;

    let items: Vec<(String, String, f64)> = {
        let mut stmt = tx.prepare(
            "SELECT product_id, IFNULL(variant_id, ''), quantity
             FROM sale_items WHERE sale_id = ?1 AND tenant_id = ?2",
        )?;
        let rows = stmt.query_map(params![input.id, tenant_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    for (pid, vid, qty) in items {
        tx.execute(
            "UPDATE inventory
             SET quantity_on_hand = quantity_on_hand + ?1,
                 quantity_available = quantity_available + ?1,
                 last_movement_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE tenant_id = ?2 AND warehouse_id = ?3 AND product_id = ?4 AND variant_id = ?5",
            params![qty, tenant_id, warehouse_id, pid, vid],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "VOID",
        "sales",
        "INFO",
        Some("sales"),
        Some(&input.id),
        &format!("Venta anulada ({})", input.id),
        reason.as_ref().map(|r| json!({ "reason": r })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "sales:void",
        &input.id,
        "UPDATE",
        json!({ "saleId": input.id, "status": "void" }),
    );
    tx.commit()?;

    Ok(VoidSaleResult {
        ok: true,
        id: input.id.clone(),
    })
}

pub fn pay_credit(
    engine: &DesktopEngine,
    input: &RegisterCreditPaymentParams,
) -> Result<Option<SaleDetail>, DesktopError> {
    let sess = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let method = if input.method.trim().is_empty() {
        "cash".to_string()
    } else {
        input.method.trim().to_string()
    };
    if !is_valid_payment_method(&method) {
        return Err(DesktopError::Business(format!(
            "Forma de pago no válida: {method}"
        )));
    }
    let raw_amount = round2(input.amount);
    if raw_amount <= 0.0 {
        return Err(DesktopError::Business(
            "El importe del abono debe ser mayor a $0.00".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let sale: Option<(String, f64, f64, f64)> = tx
        .query_row(
            "SELECT status, total_amount, IFNULL(paid_amount, 0), IFNULL(balance_due, 0)
             FROM sales WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    let Some((status, total_amount, cur_paid, cur_balance)) = sale else {
        return Err(DesktopError::Business("Venta no encontrada".into()));
    };
    if status == "void" {
        return Err(DesktopError::Business(
            "No se puede abonar a una venta anulada".into(),
        ));
    }
    if cur_balance <= 0.009 {
        return Err(DesktopError::Business(
            "Esta venta ya se encuentra liquidada en su totalidad".into(),
        ));
    }

    let apply_amount = cur_balance.min(raw_amount);
    let new_paid_amount = round2(cur_paid + apply_amount);
    let new_balance_due = round2((total_amount - new_paid_amount).max(0.0));
    let new_status = if new_balance_due <= 0.009 {
        "paid"
    } else {
        "partial"
    };

    tx.execute(
        "INSERT INTO sale_payments (id, tenant_id, sale_id, method, amount, reference, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now','utc'))",
        params![
            Uuid::new_v4().to_string(),
            tenant_id,
            input.sale_id,
            method,
            apply_amount,
            clean_opt(input.reference.as_deref()),
        ],
    )?;
    tx.execute(
        "UPDATE sales
         SET paid_amount = ?1,
             balance_due = ?2,
             status = ?3,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE id = ?4 AND tenant_id = ?5",
        params![
            new_paid_amount,
            new_balance_due,
            new_status,
            input.sale_id,
            tenant_id
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "PAYCREDIT",
        "sales",
        "INFO",
        Some("sales"),
        Some(&input.sale_id),
        &format!("Abono a crédito ${apply_amount:.2} ({method})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "sales:payCredit",
        &input.sale_id,
        "UPDATE",
        json!({
            "saleId": input.sale_id,
            "status": new_status,
            "paidAmount": new_paid_amount,
            "balanceDue": new_balance_due,
        }),
    );
    tx.commit()?;

    get_sale_detail_conn(&conn, &tenant_id, &input.sale_id)
}
