use crate::auth::{require_permission, resolve_tenant_id, resolve_warehouse_id};
use crate::error::DesktopError;
use crate::DesktopEngine;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsOverviewParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    #[serde(default)]
    pub top_limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsRange {
    pub from: Option<String>,
    pub to: Option<String>,
    pub warehouse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesByDayRow {
    pub day: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesByPaymentRow {
    pub method: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesByWarehouseRow {
    pub warehouse_code: String,
    pub warehouse_name: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsSales {
    pub tickets: i64,
    pub paid: i64,
    pub voided: i64,
    pub subtotal: f64,
    pub tax: f64,
    pub total: f64,
    pub ticket_avg: f64,
    pub by_day: Vec<SalesByDayRow>,
    pub by_payment: Vec<SalesByPaymentRow>,
    pub by_warehouse: Vec<SalesByWarehouseRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchasesBySupplierRow {
    pub supplier_name: String,
    pub orders: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchasesByStatusRow {
    pub status: String,
    pub orders: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsPurchases {
    pub orders: i64,
    pub received_total: f64,
    pub pending_total: f64,
    pub by_supplier: Vec<PurchasesBySupplierRow>,
    pub by_status: Vec<PurchasesByStatusRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryByWarehouseRow {
    pub warehouse_code: String,
    pub warehouse_name: String,
    pub role_type: String,
    pub skus: i64,
    pub units: f64,
    pub cost_value: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LowStockRow {
    pub product_id: String,
    pub product_name: String,
    pub sku: String,
    pub variant_id: String,
    pub warehouse_code: String,
    pub quantity_available: f64,
    pub min_stock: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsInventory {
    pub skus: i64,
    pub units: f64,
    pub cost_value: f64,
    pub retail_value: f64,
    pub margin: f64,
    pub by_warehouse: Vec<InventoryByWarehouseRow>,
    pub low_stock: Vec<LowStockRow>,
    pub out_of_stock: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopProductRow {
    pub product_id: String,
    pub product_name: String,
    pub sku: String,
    pub qty: f64,
    pub revenue: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopCustomerRow {
    pub customer_name: String,
    pub tickets: i64,
    pub total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsCounts {
    pub customers: i64,
    pub customers_active: i64,
    pub suppliers: i64,
    pub suppliers_active: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportsOverviewResult {
    pub range: ReportsRange,
    pub sales: ReportsSales,
    pub purchases: ReportsPurchases,
    pub inventory: ReportsInventory,
    pub top_products: Vec<TopProductRow>,
    pub top_customers: Vec<TopCustomerRow>,
    pub counts: ReportsCounts,
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn build_filters(
    alias: &str,
    date_col: &str,
    tenant_id: &str,
    warehouse_id: Option<&str>,
    from: Option<&str>,
    to: Option<&str>,
) -> (String, Vec<SqlValue>) {
    let mut where_parts = vec![format!("{alias}.tenant_id = ?1")];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];

    if let Some(wh) = warehouse_id {
        args.push(SqlValue::Text(wh.to_string()));
        where_parts.push(format!("{alias}.warehouse_id = ?{}", args.len()));
    }
    if let Some(f) = from {
        args.push(SqlValue::Text(f.to_string()));
        where_parts.push(format!("{alias}.{date_col} >= ?{}", args.len()));
    }
    if let Some(t) = to {
        args.push(SqlValue::Text(t.to_string()));
        where_parts.push(format!(
            "{alias}.{date_col} < datetime(?{}, '+1 day')",
            args.len()
        ));
    }

    (where_parts.join(" AND "), args)
}

pub fn overview_conn(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: Option<&str>,
    from: Option<&str>,
    to: Option<&str>,
    top_limit: i64,
) -> Result<ReportsOverviewResult, DesktopError> {
    let top_limit = top_limit.clamp(1, 50);

    let (s_clause, s_args) = build_filters("s", "sold_at", tenant_id, warehouse_id, from, to);

    let (tickets, total, subtotal, tax, voided, paid): (i64, f64, f64, f64, i64, i64) = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) as tickets,
                        IFNULL(SUM(CASE WHEN s.status='paid' THEN s.total_amount ELSE 0 END), 0) as total,
                        IFNULL(SUM(CASE WHEN s.status='paid' THEN s.subtotal ELSE 0 END), 0) as subtotal,
                        IFNULL(SUM(CASE WHEN s.status='paid' THEN s.tax_amount ELSE 0 END), 0) as tax,
                        IFNULL(SUM(CASE WHEN s.status='void' THEN 1 ELSE 0 END), 0) as voided,
                        IFNULL(SUM(CASE WHEN s.status='paid' THEN 1 ELSE 0 END), 0) as paid
                 FROM sales s WHERE {s_clause}"
            ),
            rusqlite::params_from_iter(s_args.iter().cloned()),
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )?;

    let mut sales_by_day = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT IFNULL(date(s.sold_at), '') as day, COUNT(*) as tickets, IFNULL(SUM(s.total_amount), 0) as total
             FROM sales s WHERE {s_clause} AND s.status='paid'
             GROUP BY date(s.sold_at) ORDER BY day DESC LIMIT 30"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(s_args.iter().cloned()), |r| {
            Ok(SalesByDayRow {
                day: r.get(0)?,
                tickets: r.get(1)?,
                total: r.get(2)?,
            })
        })?;
        for row in rows {
            sales_by_day.push(row?);
        }
    }

    let mut sales_by_payment = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT IFNULL(s.payment_method, 'other') as method, COUNT(*) as tickets, IFNULL(SUM(s.total_amount), 0) as total
             FROM sales s WHERE {s_clause} AND s.status='paid'
             GROUP BY IFNULL(s.payment_method, 'other') ORDER BY total DESC"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(s_args.iter().cloned()), |r| {
            Ok(SalesByPaymentRow {
                method: r.get(0)?,
                tickets: r.get(1)?,
                total: r.get(2)?,
            })
        })?;
        for row in rows {
            sales_by_payment.push(row?);
        }
    }

    let mut sales_by_warehouse = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT w.code as warehouseCode, w.name as warehouseName, COUNT(*) as tickets, IFNULL(SUM(s.total_amount), 0) as total
             FROM sales s JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id
             WHERE {s_clause} AND s.status='paid'
             GROUP BY s.warehouse_id ORDER BY total DESC"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(s_args.iter().cloned()), |r| {
            Ok(SalesByWarehouseRow {
                warehouse_code: r.get(0)?,
                warehouse_name: r.get(1)?,
                tickets: r.get(2)?,
                total: r.get(3)?,
            })
        })?;
        for row in rows {
            sales_by_warehouse.push(row?);
        }
    }

    let (p_clause, p_args) =
        build_filters("po", "created_at", tenant_id, warehouse_id, from, to);

    let (orders, received_total, pending_total): (i64, f64, f64) = conn.query_row(
        &format!(
            "SELECT COUNT(*) as orders,
                    IFNULL(SUM(CASE WHEN po.status='received' THEN po.total_amount ELSE 0 END), 0) as receivedTotal,
                    IFNULL(SUM(CASE WHEN po.status IN ('draft','ordered','partial') THEN po.total_amount ELSE 0 END), 0) as pendingTotal
             FROM purchase_orders po WHERE {p_clause}"
        ),
        rusqlite::params_from_iter(p_args.iter().cloned()),
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;

    let mut purchases_by_supplier = Vec::new();
    {
        let mut args_lim = p_args.clone();
        args_lim.push(SqlValue::Integer(top_limit));
        let lim_idx = args_lim.len();
        let mut stmt = conn.prepare(&format!(
            "SELECT IFNULL(s.name, '(sin proveedor)') as supplierName, COUNT(*) as orders,
                    IFNULL(SUM(po.total_amount), 0) as total
             FROM purchase_orders po
             LEFT JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
             WHERE {p_clause} AND po.status <> 'cancelled'
             GROUP BY po.supplier_id ORDER BY total DESC LIMIT ?{lim_idx}"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args_lim), |r| {
            Ok(PurchasesBySupplierRow {
                supplier_name: r.get(0)?,
                orders: r.get(1)?,
                total: r.get(2)?,
            })
        })?;
        for row in rows {
            purchases_by_supplier.push(row?);
        }
    }

    let mut purchases_by_status = Vec::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT po.status, COUNT(*) as orders, IFNULL(SUM(po.total_amount), 0) as total
             FROM purchase_orders po WHERE {p_clause}
             GROUP BY po.status ORDER BY orders DESC"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(p_args), |r| {
            Ok(PurchasesByStatusRow {
                status: r.get(0)?,
                orders: r.get(1)?,
                total: r.get(2)?,
            })
        })?;
        for row in rows {
            purchases_by_status.push(row?);
        }
    }

    let mut top_products = Vec::new();
    {
        let mut args_lim = s_args.clone();
        args_lim.push(SqlValue::Integer(top_limit));
        let lim_idx = args_lim.len();
        let mut stmt = conn.prepare(&format!(
            "SELECT si.product_id as productId, p.name as productName, p.sku,
                    IFNULL(SUM(si.quantity), 0) as qty, IFNULL(SUM(si.line_total), 0) as revenue
             FROM sale_items si
             JOIN sales s ON s.id = si.sale_id AND s.tenant_id = si.tenant_id
             JOIN products p ON p.id = si.product_id AND p.tenant_id = si.tenant_id
             WHERE {s_clause} AND s.status='paid'
             GROUP BY si.product_id ORDER BY revenue DESC LIMIT ?{lim_idx}"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args_lim), |r| {
            Ok(TopProductRow {
                product_id: r.get(0)?,
                product_name: r.get(1)?,
                sku: r.get(2)?,
                qty: r.get(3)?,
                revenue: r.get(4)?,
            })
        })?;
        for row in rows {
            top_products.push(row?);
        }
    }

    let mut top_customers = Vec::new();
    {
        let mut args_lim = s_args;
        args_lim.push(SqlValue::Integer(top_limit));
        let lim_idx = args_lim.len();
        let mut stmt = conn.prepare(&format!(
            "SELECT IFNULL(c.name, '(sin cliente)') as customerName, COUNT(*) as tickets,
                    IFNULL(SUM(s.total_amount), 0) as total
             FROM sales s
             LEFT JOIN customers c ON c.id = s.customer_id AND c.tenant_id = s.tenant_id
             WHERE {s_clause} AND s.status='paid'
             GROUP BY s.customer_id ORDER BY total DESC LIMIT ?{lim_idx}"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args_lim), |r| {
            Ok(TopCustomerRow {
                customer_name: r.get(0)?,
                tickets: r.get(1)?,
                total: r.get(2)?,
            })
        })?;
        for row in rows {
            top_customers.push(row?);
        }
    }

    let mut inv_where = vec!["i.tenant_id = ?1".to_string()];
    let mut inv_args = vec![SqlValue::Text(tenant_id.to_string())];
    if let Some(wh) = warehouse_id {
        inv_args.push(SqlValue::Text(wh.to_string()));
        inv_where.push(format!("i.warehouse_id = ?{}", inv_args.len()));
    }
    let inv_clause = inv_where.join(" AND ");

    let (skus, units, cost_value, retail_value): (i64, f64, f64, f64) = conn.query_row(
        &format!(
            "SELECT COUNT(*) as skus, IFNULL(SUM(i.quantity_on_hand), 0) as units,
                    IFNULL(SUM(i.quantity_on_hand * p.cost_price), 0) as costValue,
                    IFNULL(SUM(i.quantity_on_hand * COALESCE(v.price_override, p.sale_price)), 0) as retailValue
             FROM inventory i
             JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
             LEFT JOIN product_variants v ON v.id = i.variant_id AND v.tenant_id = i.tenant_id
             WHERE {inv_clause} AND i.quantity_on_hand > 0"
        ),
        rusqlite::params_from_iter(inv_args.iter().cloned()),
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;

    let mut inventory_by_warehouse = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT w.code as warehouseCode, w.name as warehouseName, w.role_type as roleType,
                    COUNT(*) as skus, IFNULL(SUM(i.quantity_on_hand), 0) as units,
                    IFNULL(SUM(i.quantity_on_hand * p.cost_price), 0) as costValue
             FROM inventory i
             JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
             JOIN warehouses w ON w.id = i.warehouse_id AND w.tenant_id = i.tenant_id
             WHERE i.tenant_id = ?1 AND i.quantity_on_hand > 0
             GROUP BY i.warehouse_id ORDER BY units DESC",
        )?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok(InventoryByWarehouseRow {
                warehouse_code: r.get(0)?,
                warehouse_name: r.get(1)?,
                role_type: r.get(2)?,
                skus: r.get(3)?,
                units: r.get(4)?,
                cost_value: r.get(5)?,
            })
        })?;
        for row in rows {
            inventory_by_warehouse.push(row?);
        }
    }

    let mut low_stock = Vec::new();
    {
        let mut args_lim = inv_args.clone();
        args_lim.push(SqlValue::Integer(top_limit));
        let lim_idx = args_lim.len();
        let mut stmt = conn.prepare(&format!(
            "SELECT i.product_id as productId, p.name as productName, p.sku,
                    IFNULL(i.variant_id, '') as variantId, w.code as warehouseCode,
                    i.quantity_available as quantityAvailable, i.min_stock as minStock
             FROM inventory i
             JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
             JOIN warehouses w ON w.id = i.warehouse_id AND w.tenant_id = i.tenant_id
             WHERE {inv_clause} AND i.min_stock > 0 AND i.quantity_available <= i.min_stock
             ORDER BY (i.min_stock - i.quantity_available) DESC, p.name ASC
             LIMIT ?{lim_idx}"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args_lim), |r| {
            Ok(LowStockRow {
                product_id: r.get(0)?,
                product_name: r.get(1)?,
                sku: r.get(2)?,
                variant_id: r.get(3)?,
                warehouse_code: r.get(4)?,
                quantity_available: r.get(5)?,
                min_stock: r.get(6)?,
            })
        })?;
        for row in rows {
            low_stock.push(row?);
        }
    }

    let out_of_stock: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) as c FROM inventory i WHERE {inv_clause} AND i.quantity_on_hand <= 0"
        ),
        rusqlite::params_from_iter(inv_args),
        |r| r.get(0),
    )?;

    let (customers, customers_active): (i64, i64) = conn.query_row(
        "SELECT COUNT(*) as total, IFNULL(SUM(CASE WHEN is_active=1 THEN 1 ELSE 0 END), 0) as active
         FROM customers WHERE tenant_id = ?1",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let (suppliers, suppliers_active): (i64, i64) = conn.query_row(
        "SELECT COUNT(*) as total, IFNULL(SUM(CASE WHEN is_active=1 THEN 1 ELSE 0 END), 0) as active
         FROM suppliers WHERE tenant_id = ?1",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let ticket_avg = if paid > 0 {
        round2(total / (paid as f64))
    } else {
        0.0
    };

    Ok(ReportsOverviewResult {
        range: ReportsRange {
            from: from.map(str::to_string),
            to: to.map(str::to_string),
            warehouse_id: warehouse_id.map(str::to_string),
        },
        sales: ReportsSales {
            tickets,
            paid,
            voided,
            subtotal,
            tax,
            total,
            ticket_avg,
            by_day: sales_by_day,
            by_payment: sales_by_payment,
            by_warehouse: sales_by_warehouse,
        },
        purchases: ReportsPurchases {
            orders,
            received_total,
            pending_total,
            by_supplier: purchases_by_supplier,
            by_status: purchases_by_status,
        },
        inventory: ReportsInventory {
            skus,
            units,
            cost_value,
            retail_value,
            margin: round2(retail_value - cost_value),
            by_warehouse: inventory_by_warehouse,
            low_stock,
            out_of_stock,
        },
        top_products,
        top_customers,
        counts: ReportsCounts {
            customers,
            customers_active,
            suppliers,
            suppliers_active,
        },
    })
}

pub fn overview(
    engine: &DesktopEngine,
    params_in: &ReportsOverviewParams,
) -> Result<ReportsOverviewResult, DesktopError> {
    let _ = require_permission(engine, "reports.view")?;
    let tenant_id = resolve_tenant_id(engine, params_in.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let resolved_wh = match clean_opt(params_in.warehouse_id.as_deref()) {
        Some(raw) => Some(resolve_warehouse_id(&conn, &tenant_id, Some(&raw))?),
        None => None,
    };
    let from = clean_opt(params_in.from.as_deref());
    let to = clean_opt(params_in.to.as_deref());
    let top_limit = params_in.top_limit.unwrap_or(10);

    overview_conn(
        &conn,
        &tenant_id,
        resolved_wh.as_deref(),
        from.as_deref(),
        to.as_deref(),
        top_limit,
    )
}
