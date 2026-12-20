use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use chrono::{Datelike, Duration, Local, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

// ============================================================================
// HELPERS INTERNOS
// ============================================================================

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn resolve_hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "omnicanal-pos".to_string())
}

fn ensure_laundry_cancellations_table_conn(conn: &Connection) -> Result<(), DesktopError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS laundry_cancellations (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          ticket_number TEXT NOT NULL,
          cancellation_type TEXT NOT NULL CHECK (cancellation_type IN ('ticket', 'item')),
          item_id TEXT,
          concept TEXT NOT NULL,
          amount REAL NOT NULL DEFAULT 0,
          machine_id TEXT,
          machine_code TEXT,
          workstation_id TEXT,
          user_id TEXT,
          username TEXT NOT NULL,
          reason TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
        );
        CREATE INDEX IF NOT EXISTS idx_laundry_cancellations_tenant ON laundry_cancellations(tenant_id, created_at DESC);",
    )?;
    Ok(())
}

fn next_consecutive_folio(
    conn: &Connection,
    tenant_id: &str,
    table: &str,
    column: &str,
    prefix: &str,
) -> Result<String, DesktopError> {
    let year = Local::now().year();
    let like_pattern = format!("{prefix}-{year}-%");
    let sql = format!(
        "SELECT {column} FROM {table} WHERE tenant_id = ?1 AND {column} LIKE ?2 ORDER BY {column} DESC LIMIT 1"
    );
    let last: Option<String> = conn
        .query_row(&sql, params![tenant_id, like_pattern], |r| r.get(0))
        .optional()?;

    let mut seq = 1u32;
    if let Some(last_val) = last {
        let parts: Vec<&str> = last_val.split('-').collect();
        if let Some(num_part) = parts.get(2) {
            if let Ok(parsed) = num_part.parse::<u32>() {
                seq = parsed + 1;
            }
        }
    }

    loop {
        let candidate = format!("{prefix}-{year}-{seq:04}");
        let check_sql = format!(
            "SELECT 1 FROM {table} WHERE tenant_id = ?1 AND {column} = ?2 LIMIT 1"
        );
        let exists: Option<i64> = conn
            .query_row(&check_sql, params![tenant_id, candidate], |r| r.get(0))
            .optional()?;
        if exists.is_none() {
            return Ok(candidate);
        }
        seq += 1;
    }
}

fn strip_group_subfolio(code: &str) -> String {
    let parts: Vec<&str> = code.split('-').collect();
    if parts.len() == 4
        && (parts[0] == "CIC" || parts[0] == "REN")
        && parts[1].len() == 4
        && parts[1].chars().all(|c| c.is_ascii_digit())
        && parts[2].len() == 4
        && parts[2].chars().all(|c| c.is_ascii_digit())
        && !parts[3].is_empty()
        && parts[3].chars().all(|c| c.is_ascii_digit())
    {
        return format!("{}-{}-{}", parts[0], parts[1], parts[2]);
    }
    code.to_string()
}

fn resolve_service_type(raw: Option<&str>, name: &str) -> String {
    match raw.map(str::trim) {
        Some("planchado") => "planchado".to_string(),
        Some("otro") => "otro".to_string(),
        Some("lavado") => "lavado".to_string(),
        _ => {
            if name.to_lowercase().contains("planch") {
                "planchado".to_string()
            } else {
                "lavado".to_string()
            }
        }
    }
}

fn resolve_payment_status_str(total: f64, paid: f64) -> String {
    if paid >= total {
        "paid".to_string()
    } else if paid > 0.0 {
        "partial".to_string()
    } else {
        "pending".to_string()
    }
}

// ============================================================================
// STRUCTS COMUNES Y DE ENTRADA (Deserialize camelCase)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryOkResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundrySaveResult {
    pub ok: bool,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetLaundryByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTenantParams {
    pub tenant_id: Option<String>,
    pub all_dates: Option<bool>,
}

// --- 1. Máquinas ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListMachinesParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMachineParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: String,
    pub brand: String,
    pub model: Option<String>,
    pub serial_number: Option<String>,
    pub capacity_kg: Option<f64>,
    pub machine_type: Option<String>,
    pub status: Option<String>,
    pub rental_price_cycle: Option<f64>,
    pub rental_price_hour: Option<f64>,
    pub rental_price_day: Option<f64>,
    pub rental_price_week: Option<f64>,
    pub rental_price_month: Option<f64>,
    pub deposit_amount: Option<f64>,
    pub location_in_store: Option<String>,
    pub purchase_date: Option<String>,
    pub last_maintenance_date: Option<String>,
    pub notes: Option<String>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaundryCurrentRentalSummary {
    pub id: String,
    pub rental_number: String,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_address: Option<String>,
    pub start_date: String,
    pub end_date: String,
    pub rental_status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryMachine {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub brand: String,
    pub model: Option<String>,
    pub serial_number: Option<String>,
    pub capacity_kg: f64,
    pub machine_type: String,
    pub status: String,
    pub rental_price_cycle: f64,
    pub rental_price_hour: f64,
    pub rental_price_day: f64,
    pub rental_price_week: f64,
    pub rental_price_month: f64,
    pub deposit_amount: f64,
    pub location_in_store: Option<String>,
    pub current_cycle_ends_at: Option<String>,
    pub current_customer_name: Option<String>,
    pub current_rental_id: Option<String>,
    pub purchase_date: Option<String>,
    pub last_maintenance_date: Option<String>,
    pub notes: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub current_rental: Option<LaundryCurrentRentalSummary>,
}

// --- 2. Rentas ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListRentalsParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
    pub all_dates: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRentalParams {
    pub tenant_id: Option<String>,
    pub machine_id: String,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_phone: String,
    pub customer_address: String,
    pub customer_notes: Option<String>,
    pub start_date: String,
    pub end_date: String,
    pub period_type: Option<String>,
    pub rental_amount: f64,
    pub deposit_amount: f64,
    pub delivery_fee: Option<f64>,
    pub paid_amount: Option<f64>,
    pub payment_status: Option<String>,
    pub payment_method: Option<String>,
    pub delivered_by: Option<String>,
    pub accessories_json: Option<String>,
    pub inspection_notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRentalStatusParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub rental_status: String,
    pub returned_date: Option<String>,
    pub deposit_returned: Option<f64>,
    pub collected_by: Option<String>,
    pub inspection_notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryRental {
    pub id: String,
    pub tenant_id: String,
    pub rental_number: String,
    pub machine_id: String,
    pub service_mode: String,
    pub cycle_duration_minutes: Option<i64>,
    pub cycles_count: Option<i64>,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_address: Option<String>,
    pub customer_notes: Option<String>,
    pub start_date: String,
    pub end_date: String,
    pub returned_date: Option<String>,
    pub period_type: String,
    pub rental_amount: f64,
    pub deposit_amount: f64,
    pub deposit_returned: f64,
    pub delivery_fee: f64,
    pub supplies_amount: f64,
    pub total_amount: f64,
    pub paid_amount: f64,
    pub payment_status: String,
    pub payment_method: String,
    pub rental_status: String,
    pub delivered_by: Option<String>,
    pub collected_by: Option<String>,
    pub accessories_json: Option<String>,
    pub inspection_notes: Option<String>,
    pub ticket_number: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_brand: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub machine_capacity_kg: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryRentalCreateResult {
    pub ok: bool,
    pub id: String,
    pub rental_number: String,
}

// --- 3. Servicios ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListServicesParams {
    pub tenant_id: Option<String>,
    pub include_inactive: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveServiceParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub name: String,
    pub service_type: Option<String>,
    pub unit: String,
    pub price: f64,
    pub estimated_hours: Option<f64>,
    pub description: Option<String>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryService {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub service_type: String,
    pub unit: String,
    pub price: f64,
    pub estimated_hours: f64,
    pub description: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

// --- 4. Órdenes ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListOrdersParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
    pub all_dates: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderItemInput {
    pub service_id: Option<String>,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrderParams {
    pub tenant_id: Option<String>,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_address: Option<String>,
    pub promised_at: Option<String>,
    pub notes: Option<String>,
    pub payment_method: Option<String>,
    pub paid_amount: Option<f64>,
    pub discount_amount: Option<f64>,
    pub items: Vec<OrderItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrderStatusParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub status: String,
    pub payment_status: Option<String>,
    pub paid_amount: Option<f64>,
    pub delivered_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryOrderItem {
    pub id: String,
    pub tenant_id: String,
    pub order_id: String,
    pub service_id: Option<String>,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub subtotal: f64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryOrder {
    pub id: String,
    pub tenant_id: String,
    pub order_number: String,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_address: Option<String>,
    pub status: String,
    pub payment_status: String,
    pub subtotal: f64,
    pub discount_amount: f64,
    pub total_amount: f64,
    pub paid_amount: f64,
    pub payment_method: Option<String>,
    pub promised_at: Option<String>,
    pub delivered_at: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub items: Vec<LaundryOrderItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item_count: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryOrderCreateResult {
    pub ok: bool,
    pub id: String,
    pub order_number: String,
}

// --- 5. KPIs, Dashboard y Reportes ---

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryMachineStats {
    pub total: i64,
    pub available: i64,
    pub rented: i64,
    pub maintenance: i64,
    pub occupancy_rate: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryRentalStats {
    pub active: i64,
    pub overdue: i64,
    pub expiring_today: i64,
    pub income: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryOrderStats {
    pub pending_received: i64,
    pub in_washing: i64,
    pub ready_to_deliver: i64,
    pub total_active: i64,
    pub revenue: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryStats {
    pub machines: LaundryMachineStats,
    pub rentals: LaundryRentalStats,
    pub orders: LaundryOrderStats,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTopService {
    pub service_id: Option<String>,
    pub name: String,
    pub orders_count: i64,
    pub total_qty: f64,
    pub total_amount: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryExpiringRental {
    pub id: String,
    pub rental_number: String,
    pub machine_code: String,
    pub machine_brand: String,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub end_date: String,
    pub total_amount: f64,
    pub balance_due: f64,
    pub is_overdue: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryUrgentOrder {
    pub id: String,
    pub order_number: String,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub status: String,
    pub promised_at: Option<String>,
    pub total_amount: f64,
    pub balance_due: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryDashboard {
    pub stats: LaundryStats,
    pub income_today: f64,
    pub income_month: f64,
    pub pending_collection: f64,
    pub top_services: Vec<LaundryTopService>,
    pub expiring_rentals: Vec<LaundryExpiringRental>,
    pub urgent_orders: Vec<LaundryUrgentOrder>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryReportsParams {
    pub tenant_id: Option<String>,
    #[serde(rename = "type")]
    pub report_type: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryReportPeriod {
    pub start_date: String,
    pub end_date: String,
    pub filter_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryReportPaymentMethods {
    pub cash: f64,
    pub card: f64,
    pub transfer: f64,
    pub other: f64,
    pub codi: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryReportSummary {
    pub total_billed: f64,
    pub total_collected: f64,
    pub total_pending: f64,
    pub rentals_count: i64,
    pub rentals_billed: f64,
    pub rentals_collected: f64,
    pub orders_count: i64,
    pub orders_billed: f64,
    pub orders_collected: f64,
    pub payment_methods: LaundryReportPaymentMethods,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryReportResult {
    pub period: LaundryReportPeriod,
    pub summary: LaundryReportSummary,
    pub rows: Vec<Value>,
}

// --- 6. Clientes de lavandería ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListLaundryCustomersParams {
    pub tenant_id: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryCustomerHistoryParams {
    pub tenant_id: Option<String>,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
    pub customer_phone: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveLaundryCustomerParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub name: String,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryCustomerItem {
    pub id: String,
    pub name: String,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub notes: Option<String>,
    pub total_rentals: i64,
    pub total_orders: i64,
    pub total_spent: f64,
    pub balance_due: f64,
    pub active_rentals_count: i64,
    pub active_orders_count: i64,
    pub last_activity_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryCustomerHistoryResult {
    pub rentals: Vec<LaundryRental>,
    pub orders: Vec<LaundryOrder>,
}

// --- 7. Insumos y ventas de insumos ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListSuppliesParams {
    pub tenant_id: Option<String>,
    pub search: Option<String>,
    pub category: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSupplyParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub cost_price: f64,
    pub sale_price: f64,
    pub stock: f64,
    pub min_stock: f64,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupplyItemInput {
    pub supply_id: String,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSupplySaleParams {
    pub tenant_id: Option<String>,
    pub customer_name: Option<String>,
    pub customer_phone: Option<String>,
    pub payment_method: Option<String>,
    pub payment_status: Option<String>,
    pub rental_id: Option<String>,
    pub order_id: Option<String>,
    pub notes: Option<String>,
    pub items: Vec<SupplyItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListSupplySalesParams {
    pub tenant_id: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub all_dates: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundrySupply {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub cost_price: f64,
    pub sale_price: f64,
    pub stock: f64,
    pub min_stock: f64,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundrySupplySaleItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub supply_id: String,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub subtotal: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundrySupplySale {
    pub id: String,
    pub tenant_id: String,
    pub sale_number: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ticket_number: Option<String>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub total_amount: f64,
    pub paid_amount: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payment_status: Option<String>,
    pub payment_method: String,
    pub rental_id: Option<String>,
    pub order_id: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub items: Vec<LaundrySupplySaleItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundrySupplySaleCreateResult {
    pub ok: bool,
    pub id: String,
    pub sale_number: String,
    pub ticket_number: String,
    pub total_amount: f64,
    pub sale: LaundrySupplySale,
}

// --- 8. Ciclos en local ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartCycleMachineInput {
    pub machine_id: String,
    pub duration_minutes: f64,
    pub rental_amount: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartInStoreCycleParams {
    pub tenant_id: Option<String>,
    pub machine_id: Option<String>,
    pub customer_name: Option<String>,
    pub customer_phone: Option<String>,
    pub duration_minutes: Option<f64>,
    pub rental_amount: Option<f64>,
    pub payment_method: Option<String>,
    pub payment_status: Option<String>,
    pub machines: Option<Vec<StartCycleMachineInput>>,
    pub supplies: Option<Vec<SupplyItemInput>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishInStoreCycleParams {
    pub tenant_id: Option<String>,
    pub machine_id: String,
    pub rental_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryStartInStoreCycleRentalItem {
    pub rental_id: String,
    pub rental_number: String,
    pub machine_id: String,
    pub machine_code: String,
    pub machine_brand: String,
    pub machine_type: String,
    pub capacity_kg: f64,
    pub location_in_store: Option<String>,
    pub duration_minutes: i64,
    pub rental_amount: f64,
    pub ends_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryStartInStoreCycleResult {
    pub ok: bool,
    pub rental_id: String,
    pub rental_number: String,
    pub ticket_number: String,
    pub ends_at: String,
    pub total_amount: f64,
    pub payment_status: String,
    pub rentals: Vec<LaundryStartInStoreCycleRentalItem>,
}

// --- 9. Caja de tickets por código de barras y cancelaciones ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketLookupParams {
    pub tenant_id: Option<String>,
    pub barcode: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPayableTicketsParams {
    pub tenant_id: Option<String>,
    pub status_filter: Option<String>,
    pub search: Option<String>,
    pub all_dates: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketPayParams {
    pub tenant_id: Option<String>,
    pub barcode: String,
    pub payment_method: String,
    pub amount_paid: Option<f64>,
    pub extra_supplies: Option<Vec<SupplyItemInput>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketCancelParams {
    pub tenant_id: Option<String>,
    pub ticket_number: String,
    pub reason: String,
    pub user_id: Option<String>,
    pub admin_user: String,
    pub admin_role: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemCancelParams {
    pub tenant_id: Option<String>,
    pub ticket_barcode: String,
    pub item_type: String,
    pub item_id: String,
    pub reason: String,
    pub user_id: Option<String>,
    pub admin_user: String,
    pub admin_role: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListCancellationsParams {
    pub tenant_id: Option<String>,
    pub shift_start_iso: Option<String>,
    pub today_only: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketUpdatePaymentMethodParams {
    pub tenant_id: Option<String>,
    pub ticket_barcode: String,
    pub new_payment_method: String,
    pub reason: Option<String>,
    pub user_id: Option<String>,
    pub admin_user: String,
    pub admin_role: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketMachineItem {
    pub rental_id: String,
    pub rental_number: String,
    pub machine_id: String,
    pub code: String,
    pub brand: String,
    pub model: Option<String>,
    pub machine_type: String,
    pub capacity_kg: f64,
    pub location_in_store: Option<String>,
    pub duration_minutes: i64,
    pub rental_amount: f64,
    pub rental_status: String,
    pub ends_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketSupplyItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sale_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sale_number: Option<String>,
    pub supply_id: String,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub subtotal: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketOrderItem {
    pub id: String,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub subtotal: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketLookupResult {
    pub barcode: String,
    pub ticket_type: String,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub created_at: String,
    pub operational_status: String,
    pub operational_status_label: String,
    pub payment_status: String,
    pub payment_method: String,
    pub rentals_subtotal: f64,
    pub supplies_subtotal: f64,
    pub services_subtotal: f64,
    pub total_amount: f64,
    pub paid_amount: f64,
    pub balance_due: f64,
    pub machines: Vec<LaundryTicketMachineItem>,
    pub supplies: Vec<LaundryTicketSupplyItem>,
    pub order_items: Vec<LaundryTicketOrderItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_order: Option<LaundryOrder>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_rental: Option<LaundryRental>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_supply_sale: Option<LaundrySupplySale>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketPayResult {
    pub ok: bool,
    pub ticket: LaundryTicketLookupResult,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketCancelResult {
    pub ok: bool,
    pub message: String,
    pub cancelled_amount: f64,
    pub machines_freed: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryItemCancelResult {
    pub ok: bool,
    pub message: String,
    pub cancelled_amount: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryCancellation {
    pub id: String,
    pub tenant_id: String,
    pub ticket_number: String,
    pub cancellation_type: String,
    pub item_id: Option<String>,
    pub concept: String,
    pub amount: f64,
    pub machine_id: Option<String>,
    pub machine_code: Option<String>,
    pub workstation_id: Option<String>,
    pub user_id: Option<String>,
    pub username: String,
    pub reason: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaundryTicketUpdatePaymentMethodResult {
    pub ok: bool,
    pub message: String,
    pub ticket: LaundryTicketLookupResult,
}

// ============================================================================
// MAPEOS DE FILAS SQLITE
// ============================================================================

const MACHINE_SELECT_COLS: &str = "m.id, m.tenant_id, m.code, m.brand, m.model, m.serial_number,
    IFNULL(m.capacity_kg, 16), IFNULL(m.machine_type, 'lavadora'), IFNULL(m.status, 'available'),
    IFNULL(m.rental_price_cycle, 45), IFNULL(m.rental_price_hour, 60), IFNULL(m.rental_price_day, 150),
    IFNULL(m.rental_price_week, 450), IFNULL(m.rental_price_month, 1200), IFNULL(m.deposit_amount, 0),
    m.location_in_store, m.current_cycle_ends_at, m.current_customer_name, m.current_rental_id,
    m.purchase_date, m.last_maintenance_date, m.notes, IFNULL(m.is_active, 1),
    m.created_at, m.updated_at, IFNULL(m.version, 1)";

fn map_machine_base(r: &rusqlite::Row<'_>) -> rusqlite::Result<LaundryMachine> {
    Ok(LaundryMachine {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        brand: r.get(3)?,
        model: r.get(4)?,
        serial_number: r.get(5)?,
        capacity_kg: r.get(6)?,
        machine_type: r.get(7)?,
        status: r.get(8)?,
        rental_price_cycle: r.get(9)?,
        rental_price_hour: r.get(10)?,
        rental_price_day: r.get(11)?,
        rental_price_week: r.get(12)?,
        rental_price_month: r.get(13)?,
        deposit_amount: r.get(14)?,
        location_in_store: r.get(15)?,
        current_cycle_ends_at: r.get(16)?,
        current_customer_name: r.get(17)?,
        current_rental_id: r.get(18)?,
        purchase_date: r.get(19)?,
        last_maintenance_date: r.get(20)?,
        notes: r.get(21)?,
        is_active: r.get(22)?,
        created_at: r.get(23)?,
        updated_at: r.get(24)?,
        version: r.get(25)?,
        current_rental: None,
    })
}

const RENTAL_SELECT_COLS: &str = "r.id, r.tenant_id, r.rental_number, r.machine_id,
    IFNULL(r.service_mode, 'in_store'), r.cycle_duration_minutes, r.cycles_count,
    r.customer_id, IFNULL(r.customer_name, 'Cliente en Local'), r.customer_phone, r.customer_address,
    r.customer_notes, r.start_date, r.end_date, r.returned_date, IFNULL(r.period_type, 'cycle'),
    IFNULL(r.rental_amount, 0), IFNULL(r.deposit_amount, 0), IFNULL(r.deposit_returned, 0),
    IFNULL(r.delivery_fee, 0), IFNULL(r.supplies_amount, 0), IFNULL(r.total_amount, 0),
    IFNULL(r.paid_amount, 0), IFNULL(r.payment_status, 'paid'), IFNULL(r.payment_method, 'cash'),
    IFNULL(r.rental_status, 'active'), r.delivered_by, r.collected_by, r.accessories_json,
    r.inspection_notes, r.ticket_number, r.created_at, r.updated_at, IFNULL(r.version, 1),
    m.code, m.brand, m.model, m.machine_type, m.location_in_store, m.capacity_kg";

fn map_rental_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<LaundryRental> {
    Ok(LaundryRental {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        rental_number: r.get(2)?,
        machine_id: r.get(3)?,
        service_mode: r.get(4)?,
        cycle_duration_minutes: r.get(5)?,
        cycles_count: r.get(6)?,
        customer_id: r.get(7)?,
        customer_name: r.get(8)?,
        customer_phone: r.get(9)?,
        customer_address: r.get(10)?,
        customer_notes: r.get(11)?,
        start_date: r.get(12)?,
        end_date: r.get(13)?,
        returned_date: r.get(14)?,
        period_type: r.get(15)?,
        rental_amount: r.get(16)?,
        deposit_amount: r.get(17)?,
        deposit_returned: r.get(18)?,
        delivery_fee: r.get(19)?,
        supplies_amount: r.get(20)?,
        total_amount: r.get(21)?,
        paid_amount: r.get(22)?,
        payment_status: r.get(23)?,
        payment_method: r.get(24)?,
        rental_status: r.get(25)?,
        delivered_by: r.get(26)?,
        collected_by: r.get(27)?,
        accessories_json: r.get(28)?,
        inspection_notes: r.get(29)?,
        ticket_number: r.get(30)?,
        created_at: r.get(31)?,
        updated_at: r.get(32)?,
        version: r.get(33)?,
        machine_code: r.get(34)?,
        machine_brand: r.get(35)?,
        machine_model: r.get(36)?,
        machine_type: r.get(37)?,
        machine_location: r.get(38)?,
        machine_capacity_kg: r.get(39)?,
    })
}

fn load_order_items_map(
    conn: &Connection,
    tenant_id: &str,
    order_ids: &[String],
) -> Result<HashMap<String, Vec<LaundryOrderItem>>, DesktopError> {
    let mut map: HashMap<String, Vec<LaundryOrderItem>> = HashMap::new();
    if order_ids.is_empty() {
        return Ok(map);
    }
    let placeholders = (0..order_ids.len())
        .map(|i| format!("?{}", i + 2))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT id, tenant_id, order_id, service_id, description, quantity, unit_price, subtotal, notes, created_at, updated_at
         FROM laundry_order_items
         WHERE tenant_id = ?1 AND order_id IN ({placeholders})"
    );
    let mut args: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(tenant_id.to_string())];
    for oid in order_ids {
        args.push(rusqlite::types::Value::Text(oid.clone()));
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(LaundryOrderItem {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            order_id: r.get(2)?,
            service_id: r.get(3)?,
            description: r.get(4)?,
            quantity: r.get(5)?,
            unit_price: r.get(6)?,
            subtotal: r.get(7)?,
            notes: r.get(8)?,
            created_at: r.get(9)?,
            updated_at: r.get(10)?,
        })
    })?;
    for r in rows {
        let item = r?;
        map.entry(item.order_id.clone()).or_default().push(item);
    }
    Ok(map)
}

fn load_order_by_id_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<LaundryOrder>, DesktopError> {
    let ord_opt = conn
        .query_row(
            "SELECT id, tenant_id, order_number, customer_id, customer_name, customer_phone, customer_address,
                    status, payment_status, subtotal, discount_amount, total_amount, paid_amount, payment_method,
                    promised_at, delivered_at, notes, created_at, updated_at, version
             FROM laundry_orders
             WHERE tenant_id = ?1 AND id = ?2
             LIMIT 1",
            params![tenant_id, id],
            |r| {
                Ok(LaundryOrder {
                    id: r.get(0)?,
                    tenant_id: r.get(1)?,
                    order_number: r.get(2)?,
                    customer_id: r.get(3)?,
                    customer_name: r.get(4)?,
                    customer_phone: r.get(5)?,
                    customer_address: r.get(6)?,
                    status: r.get(7)?,
                    payment_status: r.get(8)?,
                    subtotal: r.get(9)?,
                    discount_amount: r.get(10)?,
                    total_amount: r.get(11)?,
                    paid_amount: r.get(12)?,
                    payment_method: r.get(13)?,
                    promised_at: r.get(14)?,
                    delivered_at: r.get(15)?,
                    notes: r.get(16)?,
                    created_at: r.get(17)?,
                    updated_at: r.get(18)?,
                    version: r.get(19)?,
                    items: Vec::new(),
                    item_count: None,
                })
            },
        )
        .optional()?;

    let Some(mut order) = ord_opt else {
        return Ok(None);
    };
    let mut items_map = load_order_items_map(conn, tenant_id, &[order.id.clone()])?;
    order.items = items_map.remove(&order.id).unwrap_or_default();
    Ok(Some(order))
}

fn stats_conn(
    conn: &Connection,
    tenant_id: &str,
    all_dates: bool,
) -> Result<LaundryStats, DesktopError> {
    let today_cond = if !all_dates {
        " AND date(created_at, 'localtime') >= date('now', 'localtime')"
    } else {
        ""
    };

    let (m_total, m_avail, m_rented, m_maint): (i64, i64, i64, i64) = conn.query_row(
        "SELECT
           COUNT(*),
           COALESCE(SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'rented' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END), 0)
         FROM laundry_machines
         WHERE tenant_id = ?1 AND is_active = 1",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;

    let rental_sql = format!(
        "SELECT
           COUNT(*),
           COALESCE(SUM(CASE WHEN date(end_date) < date('now','localtime') THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN date(end_date) = date('now','localtime') THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(rental_amount + delivery_fee), 0)
         FROM laundry_rentals
         WHERE tenant_id = ?1 AND rental_status IN ('active', 'overdue') {today_cond}"
    );
    let (r_active, r_overdue, r_expiring, r_income): (i64, i64, i64, f64) =
        conn.query_row(&rental_sql, params![tenant_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?;

    let order_sql = format!(
        "SELECT
           COUNT(*),
           COALESCE(SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'washing' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(total_amount), 0)
         FROM laundry_orders
         WHERE tenant_id = ?1 AND status != 'cancelled' {today_cond}"
    );
    let (_o_total, o_rec, o_wash, o_ready, o_rev): (i64, i64, i64, i64, f64) =
        conn.query_row(&order_sql, params![tenant_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?;

    let occupancy_rate = if m_total > 0 {
        ((m_rented as f64 / m_total as f64) * 100.0).round() as i64
    } else {
        0
    };

    Ok(LaundryStats {
        machines: LaundryMachineStats {
            total: m_total,
            available: m_avail,
            rented: m_rented,
            maintenance: m_maint,
            occupancy_rate,
        },
        rentals: LaundryRentalStats {
            active: r_active,
            overdue: r_overdue,
            expiring_today: r_expiring,
            income: r_income,
        },
        orders: LaundryOrderStats {
            pending_received: o_rec,
            in_washing: o_wash,
            ready_to_deliver: o_ready,
            total_active: o_rec + o_wash + o_ready,
            revenue: o_rev,
        },
    })
}

fn lookup_ticket_conn(
    conn: &Connection,
    tenant_id: &str,
    raw_barcode: &str,
) -> Result<Option<LaundryTicketLookupResult>, DesktopError> {
    let mut code = raw_barcode.trim().to_ascii_uppercase();
    if code.is_empty() {
        return Ok(None);
    }

    code = strip_group_subfolio(&code);

    // Resolver por código de máquina (ej. LAV-01)
    let machine_row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT id, current_rental_id FROM laundry_machines WHERE tenant_id = ?1 AND UPPER(code) = ?2 LIMIT 1",
            params![tenant_id, code],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((machine_id, curr_rental_id)) = machine_row {
        let mut resolved: Option<(Option<String>, String)> = None;
        if let Some(ref rid) = curr_rental_id {
            resolved = conn
                .query_row(
                    "SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, rid],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
        }
        if resolved.is_none() {
            resolved = conn
                .query_row(
                    "SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ?1 AND machine_id = ?2 ORDER BY created_at DESC LIMIT 1",
                    params![tenant_id, machine_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
        }
        if let Some((tnum, rnum)) = resolved {
            let next = tnum.unwrap_or(rnum).trim().to_ascii_uppercase();
            if !next.is_empty() {
                code = next;
            }
        }
    }

    // Si es ticket de insumos INS-... vinculado a renta u orden, resolver al folio padre
    if code.starts_with("INS-") {
        let link: Option<(Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT rental_id, order_id FROM laundry_supply_sales WHERE tenant_id = ?1 AND UPPER(sale_number) = ?2 LIMIT 1",
                params![tenant_id, code],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((rental_id_opt, order_id_opt)) = link {
            if let Some(rid) = rental_id_opt {
                let parent: Option<(Option<String>, String)> = conn
                    .query_row(
                        "SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                        params![tenant_id, rid],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()?;
                if let Some((tnum, rnum)) = parent {
                    let next = tnum.unwrap_or(rnum).trim().to_ascii_uppercase();
                    if !next.is_empty() {
                        code = next;
                    }
                }
            } else if let Some(oid) = order_id_opt {
                let parent_ord: Option<String> = conn
                    .query_row(
                        "SELECT order_number FROM laundry_orders WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                        params![tenant_id, oid],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(onum) = parent_ord {
                    let next = onum.trim().to_ascii_uppercase();
                    if !next.is_empty() {
                        code = next;
                    }
                }
            }
        }
    }

    // 1. Ciclos en sala / rentas
    let like_group = format!("{code}-%");
    let rental_sql = format!(
        "SELECT {RENTAL_SELECT_COLS}
         FROM laundry_rentals r
         JOIN laundry_machines m ON r.machine_id = m.id AND m.tenant_id = r.tenant_id
         WHERE r.tenant_id = ?1
           AND (
             UPPER(COALESCE(r.ticket_number, '')) = ?2
             OR UPPER(r.rental_number) = ?2
             OR UPPER(r.rental_number) LIKE ?3
           )
         ORDER BY r.rental_number ASC"
    );
    let mut rental_rows = Vec::new();
    {
        let mut stmt = conn.prepare(&rental_sql)?;
        let rows = stmt.query_map(params![tenant_id, code, like_group], map_rental_row)?;
        for r in rows {
            rental_rows.push(r?);
        }
    }

    if !rental_rows.is_empty() {
        let first = rental_rows[0].clone();
        let barcode = first
            .ticket_number
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| first.rental_number.clone());

        let placeholders = (0..rental_rows.len())
            .map(|i| format!("?{}", i + 2))
            .collect::<Vec<_>>()
            .join(", ");
        let supply_sql = format!(
            "SELECT s.id, s.sale_number, s.created_at, i.supply_id, i.description, i.quantity, i.unit_price, i.subtotal
             FROM laundry_supply_sales s
             JOIN laundry_supply_sale_items i ON i.sale_id = s.id AND i.tenant_id = s.tenant_id
             WHERE s.tenant_id = ?1 AND s.rental_id IN ({placeholders})
             ORDER BY s.created_at ASC"
        );
        let mut s_args: Vec<rusqlite::types::Value> =
            vec![rusqlite::types::Value::Text(tenant_id.to_string())];
        for r in &rental_rows {
            s_args.push(rusqlite::types::Value::Text(r.id.clone()));
        }
        let mut supplies_list = Vec::new();
        {
            let mut s_stmt = conn.prepare(&supply_sql)?;
            let s_rows = s_stmt.query_map(rusqlite::params_from_iter(s_args), |r| {
                let qty: f64 = r.get::<_, Option<f64>>(5)?.unwrap_or(1.0);
                let price: f64 = r.get::<_, Option<f64>>(6)?.unwrap_or(0.0);
                let sub: f64 = r.get::<_, Option<f64>>(7)?.unwrap_or(qty * price);
                Ok(LaundryTicketSupplyItem {
                    sale_id: Some(r.get(0)?),
                    sale_number: Some(r.get(1)?),
                    created_at: Some(r.get(2)?),
                    supply_id: r.get(3)?,
                    description: r.get(4)?,
                    quantity: qty,
                    unit_price: price,
                    subtotal: sub,
                })
            })?;
            for sr in s_rows {
                supplies_list.push(sr?);
            }
        }

        if supplies_list.is_empty() {
            for r in &rental_rows {
                if let Some(ref acc_raw) = r.accessories_json {
                    if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(acc_raw) {
                        for it in arr {
                            let qty = it.get("quantity").and_then(|v| v.as_f64()).unwrap_or(1.0);
                            let price = it
                                .get("unitPrice")
                                .or_else(|| it.get("unit_price"))
                                .and_then(|v| v.as_f64())
                                .unwrap_or(0.0);
                            let sid = it
                                .get("supplyId")
                                .or_else(|| it.get("supply_id"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("sup")
                                .to_string();
                            let desc = it
                                .get("description")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Insumo")
                                .to_string();
                            supplies_list.push(LaundryTicketSupplyItem {
                                sale_id: None,
                                sale_number: None,
                                supply_id: sid,
                                description: desc,
                                quantity: qty,
                                unit_price: price,
                                subtotal: qty * price,
                                created_at: None,
                            });
                        }
                    }
                }
            }
        }

        let rentals_subtotal: f64 = rental_rows
            .iter()
            .map(|r| r.rental_amount + r.deposit_amount + r.delivery_fee)
            .sum();
        let supplies_subtotal: f64 = supplies_list.iter().map(|s| s.subtotal).sum();
        let total_amount = rentals_subtotal + supplies_subtotal;
        let all_marked_paid = !rental_rows.is_empty()
            && rental_rows.iter().all(|r| r.payment_status == "paid");
        let raw_paid_sum: f64 = rental_rows.iter().map(|r| r.paid_amount).sum();
        let paid_amount = if all_marked_paid {
            total_amount
        } else {
            total_amount.min(raw_paid_sum)
        };
        let balance_due = if all_marked_paid {
            0.0
        } else {
            (total_amount - paid_amount).max(0.0)
        };
        let payment_status = if all_marked_paid || balance_due <= 0.01 {
            "paid".to_string()
        } else if paid_amount > 0.0 {
            "partial".to_string()
        } else {
            "pending".to_string()
        };

        let any_active = rental_rows.iter().any(|r| r.rental_status == "active");
        let operational_status = if any_active {
            "active".to_string()
        } else if first.rental_status.is_empty() {
            "completed".to_string()
        } else {
            first.rental_status.clone()
        };
        let operational_status_label = if any_active {
            "En Lavado / Ciclo Activo".to_string()
        } else if first.rental_status == "cancelled" {
            "Cancelado".to_string()
        } else {
            "Ciclo Terminado / Ropa Lista".to_string()
        };

        let machines = rental_rows
            .iter()
            .map(|r| LaundryTicketMachineItem {
                rental_id: r.id.clone(),
                rental_number: r.rental_number.clone(),
                machine_id: r.machine_id.clone(),
                code: r.machine_code.clone().unwrap_or_default(),
                brand: r.machine_brand.clone().unwrap_or_default(),
                model: r.machine_model.clone(),
                machine_type: r
                    .machine_type
                    .clone()
                    .unwrap_or_else(|| "lavadora".to_string()),
                capacity_kg: r.machine_capacity_kg.unwrap_or(16.0),
                location_in_store: Some(
                    r.machine_location
                        .clone()
                        .unwrap_or_else(|| "Sala de Lavado".to_string()),
                ),
                duration_minutes: r.cycle_duration_minutes.unwrap_or(45),
                rental_amount: r.rental_amount,
                rental_status: r.rental_status.clone(),
                ends_at: Some(r.end_date.clone()),
            })
            .collect();

        return Ok(Some(LaundryTicketLookupResult {
            barcode,
            ticket_type: if first.service_mode == "in_store" {
                "cycle".to_string()
            } else {
                "rental".to_string()
            },
            customer_name: if first.customer_name.trim().is_empty() {
                "Cliente en Local".to_string()
            } else {
                first.customer_name.clone()
            },
            customer_phone: first.customer_phone.clone(),
            created_at: first.created_at.clone(),
            operational_status,
            operational_status_label,
            payment_status,
            payment_method: if first.payment_method.trim().is_empty() {
                "cash".to_string()
            } else {
                first.payment_method.clone()
            },
            rentals_subtotal,
            supplies_subtotal,
            services_subtotal: 0.0,
            total_amount,
            paid_amount,
            balance_due,
            machines,
            supplies: supplies_list,
            order_items: Vec::new(),
            raw_order: None,
            raw_rental: Some(first),
            raw_supply_sale: None,
        }));
    }

    // 2. Órdenes de servicio (LAV-...)
    let order_id_opt: Option<String> = conn
        .query_row(
            "SELECT id FROM laundry_orders WHERE tenant_id = ?1 AND UPPER(order_number) = ?2 LIMIT 1",
            params![tenant_id, code],
            |r| r.get(0),
        )
        .optional()?;

    if let Some(oid) = order_id_opt {
        if let Some(order) = load_order_by_id_conn(conn, tenant_id, &oid)? {
            let mut order_supply_rows = Vec::new();
            {
                let mut stmt = conn.prepare(
                    "SELECT s.id, s.sale_number, s.created_at, i.supply_id, i.description, i.quantity, i.unit_price, i.subtotal
                     FROM laundry_supply_sales s
                     JOIN laundry_supply_sale_items i ON i.sale_id = s.id AND i.tenant_id = s.tenant_id
                     WHERE s.tenant_id = ?1 AND s.order_id = ?2
                     ORDER BY s.created_at ASC",
                )?;
                let rows = stmt.query_map(params![tenant_id, order.id], |r| {
                    let qty: f64 = r.get::<_, Option<f64>>(5)?.unwrap_or(1.0);
                    let price: f64 = r.get::<_, Option<f64>>(6)?.unwrap_or(0.0);
                    let sub: f64 = r.get::<_, Option<f64>>(7)?.unwrap_or(qty * price);
                    Ok(LaundryTicketSupplyItem {
                        sale_id: Some(r.get(0)?),
                        sale_number: Some(r.get(1)?),
                        created_at: Some(r.get(2)?),
                        supply_id: r.get(3)?,
                        description: r.get(4)?,
                        quantity: qty,
                        unit_price: price,
                        subtotal: sub,
                    })
                })?;
                for r in rows {
                    order_supply_rows.push(r?);
                }
            }

            let services_subtotal: f64 = order.items.iter().map(|it| it.subtotal).sum();
            let supplies_subtotal: f64 = order_supply_rows.iter().map(|it| it.subtotal).sum();
            let total_amount = order.total_amount.max(services_subtotal + supplies_subtotal);
            let is_marked_paid = order.payment_status == "paid";
            let paid_amount = if is_marked_paid {
                total_amount
            } else {
                total_amount.min(order.paid_amount)
            };
            let balance_due = if is_marked_paid {
                0.0
            } else {
                (total_amount - paid_amount).max(0.0)
            };
            let payment_status = if is_marked_paid || balance_due <= 0.01 {
                "paid".to_string()
            } else if paid_amount > 0.0 {
                "partial".to_string()
            } else {
                "pending".to_string()
            };

            let status_label = match order.status.as_str() {
                "received" => "Recibida en Mostrador",
                "washing" => "En Proceso de Lavado",
                "ironed" => "Planchado Realizado",
                "ready" => "Lista para Entrega",
                "delivered" => "Entregada al Cliente",
                "cancelled" => "Cancelada",
                other => other,
            }
            .to_string();

            let order_items = order
                .items
                .iter()
                .map(|it| LaundryTicketOrderItem {
                    id: it.id.clone(),
                    description: it.description.clone(),
                    quantity: it.quantity,
                    unit_price: it.unit_price,
                    subtotal: it.subtotal,
                })
                .collect();

            return Ok(Some(LaundryTicketLookupResult {
                barcode: order.order_number.clone(),
                ticket_type: "order".to_string(),
                customer_name: if order.customer_name.trim().is_empty() {
                    "Cliente".to_string()
                } else {
                    order.customer_name.clone()
                },
                customer_phone: order.customer_phone.clone(),
                created_at: order.created_at.clone(),
                operational_status: order.status.clone(),
                operational_status_label: status_label,
                payment_status,
                payment_method: order
                    .payment_method
                    .clone()
                    .unwrap_or_else(|| "cash".to_string()),
                rentals_subtotal: 0.0,
                supplies_subtotal,
                services_subtotal,
                total_amount,
                paid_amount,
                balance_due,
                machines: Vec::new(),
                supplies: order_supply_rows,
                order_items,
                raw_order: Some(order),
                raw_rental: None,
                raw_supply_sale: None,
            }));
        }
    }

    // 3. Venta de insumos independiente (INS-...)
    let sale_opt = conn
        .query_row(
            "SELECT id, tenant_id, sale_number, customer_name, customer_phone, total_amount, paid_amount,
                    payment_method, rental_id, order_id, notes, created_at, updated_at
             FROM laundry_supply_sales
             WHERE tenant_id = ?1 AND UPPER(sale_number) = ?2
             LIMIT 1",
            params![tenant_id, code],
            |r| {
                Ok(LaundrySupplySale {
                    id: r.get(0)?,
                    tenant_id: r.get(1)?,
                    sale_number: r.get(2)?,
                    ticket_number: None,
                    customer_name: r.get(3)?,
                    customer_phone: r.get(4)?,
                    total_amount: r.get(5)?,
                    paid_amount: r.get(6)?,
                    payment_status: None,
                    payment_method: r.get(7)?,
                    rental_id: r.get(8)?,
                    order_id: r.get(9)?,
                    notes: r.get(10)?,
                    created_at: r.get(11)?,
                    updated_at: r.get(12)?,
                    items: Vec::new(),
                })
            },
        )
        .optional()?;

    if let Some(mut sale) = sale_opt {
        let mut items = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, supply_id, description, quantity, unit_price, subtotal
                 FROM laundry_supply_sale_items
                 WHERE tenant_id = ?1 AND sale_id = ?2",
            )?;
            let rows = stmt.query_map(params![tenant_id, sale.id], |r| {
                Ok(LaundrySupplySaleItem {
                    id: Some(r.get(0)?),
                    supply_id: r.get(1)?,
                    description: r.get(2)?,
                    quantity: r.get(3)?,
                    unit_price: r.get(4)?,
                    subtotal: r.get(5)?,
                })
            })?;
            for r in rows {
                items.push(r?);
            }
        }
        let total_amount = sale.total_amount;
        let paid_amount = sale.paid_amount;
        let balance_due = (total_amount - paid_amount).max(0.0);
        let payment_status = if balance_due <= 0.01 {
            "paid".to_string()
        } else if paid_amount > 0.0 {
            "partial".to_string()
        } else {
            "pending".to_string()
        };

        let ticket_supplies: Vec<LaundryTicketSupplyItem> = items
            .iter()
            .map(|it| LaundryTicketSupplyItem {
                sale_id: Some(sale.id.clone()),
                sale_number: Some(sale.sale_number.clone()),
                supply_id: it.supply_id.clone(),
                description: it.description.clone(),
                quantity: it.quantity,
                unit_price: it.unit_price,
                subtotal: it.subtotal,
                created_at: Some(sale.created_at.clone()),
            })
            .collect();
        sale.items = items;

        return Ok(Some(LaundryTicketLookupResult {
            barcode: sale.sale_number.clone(),
            ticket_type: "supply_sale".to_string(),
            customer_name: if sale.customer_name.trim().is_empty() {
                "Venta de Mostrador".to_string()
            } else {
                sale.customer_name.clone()
            },
            customer_phone: sale.customer_phone.clone(),
            created_at: sale.created_at.clone(),
            operational_status: "completed".to_string(),
            operational_status_label: "Venta de Insumos en Mostrador".to_string(),
            payment_status,
            payment_method: if sale.payment_method.trim().is_empty() {
                "cash".to_string()
            } else {
                sale.payment_method.clone()
            },
            rentals_subtotal: 0.0,
            supplies_subtotal: total_amount,
            services_subtotal: 0.0,
            total_amount,
            paid_amount,
            balance_due,
            machines: Vec::new(),
            supplies: ticket_supplies,
            order_items: Vec::new(),
            raw_order: None,
            raw_rental: None,
            raw_supply_sale: Some(sale),
        }));
    }

    Ok(None)
}

// ============================================================================
// 1. MÁQUINAS (4 funciones)
// ============================================================================

pub fn machines_list(
    engine: &DesktopEngine,
    input: &ListMachinesParams,
) -> Result<Vec<LaundryMachine>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["m.tenant_id = ?1".to_string(), "m.is_active = 1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];

    if let Some(status) = clean_opt(input.status.as_deref()) {
        if status != "all" {
            args.push(rusqlite::types::Value::Text(status));
            where_parts.push(format!("m.status = ?{}", args.len()));
        }
    }

    if let Some(search) = clean_opt(input.search.as_deref()) {
        let term = format!("%{search}%");
        args.push(rusqlite::types::Value::Text(term));
        let idx = args.len();
        where_parts.push(format!(
            "(m.code LIKE ?{idx} OR m.brand LIKE ?{idx} OR IFNULL(m.model,'') LIKE ?{idx} OR IFNULL(m.serial_number,'') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "SELECT {MACHINE_SELECT_COLS},
                (SELECT json_object(
                   'id', r.id,
                   'rental_number', r.rental_number,
                   'customer_name', r.customer_name,
                   'customer_phone', r.customer_phone,
                   'customer_address', r.customer_address,
                   'start_date', r.start_date,
                   'end_date', r.end_date,
                   'rental_status', r.rental_status
                 )
                 FROM laundry_rentals r
                 WHERE r.tenant_id = m.tenant_id
                   AND r.machine_id = m.id
                   AND r.rental_status IN ('active', 'overdue')
                   AND date(r.created_at, 'localtime') >= date('now', 'localtime')
                 ORDER BY r.created_at DESC
                 LIMIT 1
                ) as current_rental_json
         FROM laundry_machines m
         WHERE {}
         ORDER BY m.code ASC",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        let mut machine = map_machine_base(r)?;
        let json_opt: Option<String> = r.get(26)?;
        if let Some(raw_json) = json_opt {
            if let Ok(parsed) = serde_json::from_str::<LaundryCurrentRentalSummary>(&raw_json) {
                machine.current_rental = Some(parsed);
            }
        }
        if machine.status == "rented" && machine.current_rental.is_none() {
            machine.status = "available".to_string();
            machine.current_rental = None;
            machine.current_customer_name = None;
            machine.current_cycle_ends_at = None;
            machine.current_rental_id = None;
        }
        Ok(machine)
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn machines_get_by_id(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<Option<LaundryMachine>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sql = format!(
        "SELECT {MACHINE_SELECT_COLS} FROM laundry_machines m WHERE m.tenant_id = ?1 AND m.id = ?2 LIMIT 1"
    );
    let machine = conn
        .query_row(&sql, params![tenant_id, input.id], map_machine_base)
        .optional()?;
    Ok(machine)
}

pub fn machines_save(
    engine: &DesktopEngine,
    input: &SaveMachineParams,
) -> Result<LaundrySaveResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let code = input.code.trim().to_string();
    let brand = input.brand.trim().to_string();
    if code.is_empty() || brand.is_empty() {
        return Err(DesktopError::Business(
            "Código y marca de la máquina son obligatorios".into(),
        ));
    }

    let id = clean_opt(input.id.as_deref())
        .unwrap_or_else(|| format!("mach-{}", Uuid::new_v4()));
    let model = clean_opt(input.model.as_deref());
    let serial_number = clean_opt(input.serial_number.as_deref());
    let capacity_kg = input.capacity_kg.unwrap_or(16.0);
    let machine_type = clean_opt(input.machine_type.as_deref())
        .unwrap_or_else(|| "lavadora".to_string());
    let status_opt = clean_opt(input.status.as_deref());
    let price_cycle = input.rental_price_cycle.unwrap_or(45.0);
    let price_hour = input.rental_price_hour.unwrap_or(60.0);
    let price_day = input.rental_price_day.unwrap_or(150.0);
    let price_week = input.rental_price_week.unwrap_or(450.0);
    let price_month = input.rental_price_month.unwrap_or(1200.0);
    let deposit_amount = input.deposit_amount.unwrap_or(0.0);
    let location_in_store = clean_opt(input.location_in_store.as_deref())
        .unwrap_or_else(|| "Sala de Máquinas".to_string());
    let purchase_date = clean_opt(input.purchase_date.as_deref());
    let last_maintenance_date = clean_opt(input.last_maintenance_date.as_deref());
    let notes = clean_opt(input.notes.as_deref());
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing: Option<(String, Option<String>)> = tx
        .query_row(
            "SELECT id, current_rental_id FROM laundry_machines WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    if let Some((_eid, current_rental_id)) = existing {
        let is_clearing_status = matches!(
            status_opt.as_deref(),
            Some("available") | Some("maintenance")
        );
        if is_clearing_status {
            if let Some(ref crid) = current_rental_id {
                tx.execute(
                    "UPDATE laundry_rentals
                     SET rental_status = 'completed',
                         returned_date = datetime('now','utc'),
                         updated_at = datetime('now','utc'),
                         version = version + 1
                     WHERE tenant_id = ?1 AND id = ?2",
                    params![tenant_id, crid],
                )?;
            }
        }

        let clear_flag = if is_clearing_status { 1i64 } else { 0i64 };
        tx.execute(
            "UPDATE laundry_machines
             SET code = ?1,
                 brand = ?2,
                 model = ?3,
                 serial_number = ?4,
                 capacity_kg = ?5,
                 machine_type = ?6,
                 status = COALESCE(?7, status),
                 current_cycle_ends_at = CASE WHEN ?8 = 1 THEN NULL ELSE current_cycle_ends_at END,
                 current_customer_name = CASE WHEN ?8 = 1 THEN NULL ELSE current_customer_name END,
                 current_rental_id = CASE WHEN ?8 = 1 THEN NULL ELSE current_rental_id END,
                 rental_price_cycle = ?9,
                 rental_price_hour = ?10,
                 rental_price_day = ?11,
                 rental_price_week = ?12,
                 rental_price_month = ?13,
                 deposit_amount = ?14,
                 location_in_store = ?15,
                 purchase_date = ?16,
                 last_maintenance_date = ?17,
                 notes = ?18,
                 is_active = ?19,
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE tenant_id = ?20 AND id = ?21",
            params![
                code,
                brand,
                model,
                serial_number,
                capacity_kg,
                machine_type,
                status_opt,
                clear_flag,
                price_cycle,
                price_hour,
                price_day,
                price_week,
                price_month,
                deposit_amount,
                location_in_store,
                purchase_date,
                last_maintenance_date,
                notes,
                is_active,
                tenant_id,
                id,
            ],
        )?;
    } else {
        let initial_status = status_opt.unwrap_or_else(|| "available".to_string());
        tx.execute(
            "INSERT INTO laundry_machines (
               id, tenant_id, code, brand, model, serial_number, capacity_kg,
               machine_type, status, rental_price_cycle, rental_price_hour,
               rental_price_day, rental_price_week, rental_price_month,
               deposit_amount, location_in_store, purchase_date,
               last_maintenance_date, notes, is_active, created_at, updated_at, version
             ) VALUES (
               ?1, ?2, ?3, ?4, ?5, ?6, ?7,
               ?8, ?9, ?10, ?11,
               ?12, ?13, ?14,
               ?15, ?16, ?17,
               ?18, ?19, ?20, datetime('now','utc'), datetime('now','utc'), 1
             )",
            params![
                id,
                tenant_id,
                code,
                brand,
                model,
                serial_number,
                capacity_kg,
                machine_type,
                initial_status,
                price_cycle,
                price_hour,
                price_day,
                price_week,
                price_month,
                deposit_amount,
                location_in_store,
                purchase_date,
                last_maintenance_date,
                notes,
                is_active,
            ],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "MACHINES_SAVE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&id),
        &format!("Máquina guardada: {code} ({brand})"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:machinesSave",
        &id,
        "UPDATE",
        json!({ "id": id, "code": code }),
    );
    tx.commit()?;

    Ok(LaundrySaveResult { ok: true, id })
}

pub fn machines_delete(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE laundry_machines SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&tx, &tenant_id, "laundry_machines", &input.id);
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:machinesDelete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_MACHINES_DELETE",
        "laundry",
        "WARN",
        Some("laundry_machines"),
        Some(&input.id),
        &format!("Máquina eliminada/desactivada: {}", input.id),
        None,
        "success",
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

// ============================================================================
// 2. RENTAS (4 funciones)
// ============================================================================

pub fn rentals_list(
    engine: &DesktopEngine,
    input: &ListRentalsParams,
) -> Result<Vec<LaundryRental>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    conn.execute(
        "UPDATE laundry_rentals
         SET rental_status = 'overdue', updated_at = datetime('now','utc')
         WHERE tenant_id = ?1
           AND rental_status = 'active'
           AND date(end_date) < date('now','localtime')",
        params![tenant_id],
    )?;

    let mut where_parts = vec!["r.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];

    if !input.all_dates.unwrap_or(false) {
        where_parts.push("date(r.created_at, 'localtime') >= date('now', 'localtime')".to_string());
    }

    if let Some(status) = clean_opt(input.status.as_deref()) {
        if status != "all" {
            args.push(rusqlite::types::Value::Text(status));
            where_parts.push(format!("r.rental_status = ?{}", args.len()));
        }
    }

    if let Some(search) = clean_opt(input.search.as_deref()) {
        let term = format!("%{search}%");
        args.push(rusqlite::types::Value::Text(term));
        let idx = args.len();
        where_parts.push(format!(
            "(r.rental_number LIKE ?{idx} OR r.customer_name LIKE ?{idx} OR IFNULL(r.customer_phone,'') LIKE ?{idx} OR IFNULL(r.customer_address,'') LIKE ?{idx} OR IFNULL(m.code,'') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "SELECT {RENTAL_SELECT_COLS}
         FROM laundry_rentals r
         LEFT JOIN laundry_machines m ON m.id = r.machine_id AND m.tenant_id = r.tenant_id
         WHERE {}
         ORDER BY r.created_at DESC",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_rental_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn rentals_get_by_id(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<Option<LaundryRental>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sql = format!(
        "SELECT {RENTAL_SELECT_COLS}
         FROM laundry_rentals r
         LEFT JOIN laundry_machines m ON m.id = r.machine_id AND m.tenant_id = r.tenant_id
         WHERE r.tenant_id = ?1 AND r.id = ?2
         LIMIT 1"
    );
    let rental = conn
        .query_row(&sql, params![tenant_id, input.id], map_rental_row)
        .optional()?;
    Ok(rental)
}

pub fn rentals_create(
    engine: &DesktopEngine,
    input: &CreateRentalParams,
) -> Result<LaundryRentalCreateResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let id = format!("rent-{}", Uuid::new_v4());
    let customer_name = input.customer_name.trim().to_string();
    let customer_phone = input.customer_phone.trim().to_string();
    let customer_address = input.customer_address.trim().to_string();
    let customer_notes = clean_opt(input.customer_notes.as_deref());
    let period_type = clean_opt(input.period_type.as_deref()).unwrap_or_else(|| "days".to_string());
    let rental_amount = input.rental_amount;
    let deposit_amount = input.deposit_amount;
    let delivery_fee = input.delivery_fee.unwrap_or(0.0);
    let total_amount = rental_amount + deposit_amount + delivery_fee;
    let paid_amount = input.paid_amount.unwrap_or(total_amount);
    let payment_status = clean_opt(input.payment_status.as_deref())
        .unwrap_or_else(|| resolve_payment_status_str(total_amount, paid_amount));
    let payment_method =
        clean_opt(input.payment_method.as_deref()).unwrap_or_else(|| "cash".to_string());
    let delivered_by = clean_opt(input.delivered_by.as_deref());
    let accessories_json = clean_opt(input.accessories_json.as_deref());
    let inspection_notes = clean_opt(input.inspection_notes.as_deref());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let rental_number = next_consecutive_folio(&conn, &tenant_id, "laundry_rentals", "rental_number", "REN")?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO laundry_rentals (
           id, tenant_id, rental_number, machine_id, customer_id, customer_name,
           customer_phone, customer_address, customer_notes, start_date, end_date,
           period_type, rental_amount, deposit_amount, deposit_returned, delivery_fee,
           total_amount, paid_amount, payment_status, payment_method, rental_status,
           delivered_by, accessories_json, inspection_notes, created_at, updated_at, version
         ) VALUES (
           ?1, ?2, ?3, ?4, ?5, ?6,
           ?7, ?8, ?9, ?10, ?11,
           ?12, ?13, ?14, 0, ?15,
           ?16, ?17, ?18, ?19, 'active',
           ?20, ?21, ?22, datetime('now','utc'), datetime('now','utc'), 1
         )",
        params![
            id,
            tenant_id,
            rental_number,
            input.machine_id,
            clean_opt(input.customer_id.as_deref()),
            customer_name,
            customer_phone,
            customer_address,
            customer_notes,
            input.start_date,
            input.end_date,
            period_type,
            rental_amount,
            deposit_amount,
            delivery_fee,
            total_amount,
            paid_amount,
            payment_status,
            payment_method,
            delivered_by,
            accessories_json,
            inspection_notes,
        ],
    )?;

    tx.execute(
        "UPDATE laundry_machines
         SET status = 'rented', updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.machine_id],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "RENTALS_CREATE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&id),
        &format!("Renta creada: {rental_number}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:rentalsCreate",
        &id,
        "UPDATE",
        json!({ "id": id, "rentalNumber": rental_number }),
    );
    tx.commit()?;

    Ok(LaundryRentalCreateResult {
        ok: true,
        id,
        rental_number,
    })
}

pub fn rentals_update_status(
    engine: &DesktopEngine,
    input: &UpdateRentalStatusParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let machine_id: Option<String> = conn
        .query_row(
            "SELECT machine_id FROM laundry_rentals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(machine_id) = machine_id else {
        return Err(DesktopError::Business("Renta no encontrada".into()));
    };

    let returned_date = clean_opt(input.returned_date.as_deref()).or_else(|| {
        if input.rental_status == "completed" {
            Some(Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true))
        } else {
            None
        }
    });

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE laundry_rentals
         SET rental_status = ?1,
             returned_date = COALESCE(?2, returned_date),
             deposit_returned = COALESCE(?3, deposit_returned),
             collected_by = COALESCE(?4, collected_by),
             inspection_notes = COALESCE(?5, inspection_notes),
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?6 AND id = ?7",
        params![
            input.rental_status,
            returned_date,
            input.deposit_returned,
            clean_opt(input.collected_by.as_deref()),
            clean_opt(input.inspection_notes.as_deref()),
            tenant_id,
            input.id,
        ],
    )?;

    if input.rental_status == "completed" || input.rental_status == "cancelled" {
        tx.execute(
            "UPDATE laundry_machines
             SET status = 'available', updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, machine_id],
        )?;
    } else if input.rental_status == "active" || input.rental_status == "overdue" {
        tx.execute(
            "UPDATE laundry_machines
             SET status = 'rented', updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, machine_id],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "RENTALS_UPDATESTATUS",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&input.id),
        &format!("Estado de renta actualizado a {}", input.rental_status),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:rentalsUpdateStatus",
        &input.id,
        "UPDATE",
        json!({ "id": input.id, "rentalStatus": input.rental_status }),
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

// ============================================================================
// 3. CATÁLOGO DE SERVICIOS (3 funciones)
// ============================================================================

pub fn services_list(
    engine: &DesktopEngine,
    input: &ListServicesParams,
) -> Result<Vec<LaundryService>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let active_cond = if input.include_inactive.unwrap_or(false) {
        ""
    } else {
        " AND is_active = 1"
    };
    let sql = format!(
        "SELECT id, tenant_id, name, service_type, unit, price, estimated_hours, description, is_active, created_at, updated_at
         FROM laundry_services_catalog
         WHERE tenant_id = ?1 {active_cond}
         ORDER BY CASE COALESCE(service_type, 'lavado') WHEN 'lavado' THEN 1 WHEN 'planchado' THEN 2 ELSE 3 END, name ASC"
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        let name: String = r.get(2)?;
        let raw_st: Option<String> = r.get(3)?;
        let service_type = resolve_service_type(raw_st.as_deref(), &name);
        Ok(LaundryService {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            name,
            service_type,
            unit: r.get(4)?,
            price: r.get(5)?,
            estimated_hours: r.get(6)?,
            description: r.get(7)?,
            is_active: r.get(8)?,
            created_at: r.get(9)?,
            updated_at: r.get(10)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn services_save(
    engine: &DesktopEngine,
    input: &SaveServiceParams,
) -> Result<LaundrySaveResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del servicio es obligatorio".into(),
        ));
    }

    let id = clean_opt(input.id.as_deref()).unwrap_or_else(|| format!("srv-{}", Uuid::new_v4()));
    let service_type = resolve_service_type(input.service_type.as_deref(), &name);
    let estimated_hours = input.estimated_hours.unwrap_or(24.0);
    let description = clean_opt(input.description.as_deref());
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM laundry_services_catalog WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, id],
            |r| r.get(0),
        )
        .optional()?;

    if existing.is_some() {
        tx.execute(
            "UPDATE laundry_services_catalog
             SET name = ?1,
                 service_type = ?2,
                 unit = ?3,
                 price = ?4,
                 estimated_hours = ?5,
                 description = ?6,
                 is_active = ?7,
                 updated_at = datetime('now','utc')
             WHERE tenant_id = ?8 AND id = ?9",
            params![
                name,
                service_type,
                input.unit,
                input.price,
                estimated_hours,
                description,
                is_active,
                tenant_id,
                id,
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO laundry_services_catalog (
               id, tenant_id, name, service_type, unit, price, estimated_hours, description, is_active, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now','utc'), datetime('now','utc'))",
            params![
                id,
                tenant_id,
                name,
                service_type,
                input.unit,
                input.price,
                estimated_hours,
                description,
                is_active,
            ],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SERVICES_SAVE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&id),
        &format!("Servicio guardado: {name}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:servicesSave",
        &id,
        "UPDATE",
        json!({ "id": id, "name": name }),
    );
    tx.commit()?;

    Ok(LaundrySaveResult { ok: true, id })
}

pub fn services_delete(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE laundry_services_catalog SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&tx, &tenant_id, "laundry_services_catalog", &input.id);
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:servicesDelete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_SERVICES_DELETE",
        "laundry",
        "WARN",
        Some("laundry_services_catalog"),
        Some(&input.id),
        &format!("Servicio desactivado: {}", input.id),
        None,
        "success",
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

// ============================================================================
// 4. ÓRDENES LAV-YYYY-NNNN (4 funciones)
// ============================================================================

pub fn orders_list(
    engine: &DesktopEngine,
    input: &ListOrdersParams,
) -> Result<Vec<LaundryOrder>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["o.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id.clone())];

    if !input.all_dates.unwrap_or(false) {
        where_parts.push("date(o.created_at, 'localtime') >= date('now', 'localtime')".to_string());
    }

    if let Some(status) = clean_opt(input.status.as_deref()) {
        if status != "all" {
            args.push(rusqlite::types::Value::Text(status));
            where_parts.push(format!("o.status = ?{}", args.len()));
        }
    }

    if let Some(search) = clean_opt(input.search.as_deref()) {
        let term = format!("%{search}%");
        args.push(rusqlite::types::Value::Text(term));
        let idx = args.len();
        where_parts.push(format!(
            "(o.order_number LIKE ?{idx} OR o.customer_name LIKE ?{idx} OR IFNULL(o.customer_phone,'') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "SELECT o.id, o.tenant_id, o.order_number, o.customer_id, o.customer_name, o.customer_phone,
                o.customer_address, o.status, o.payment_status, o.subtotal, o.discount_amount,
                o.total_amount, o.paid_amount, o.payment_method, o.promised_at, o.delivered_at,
                o.notes, o.created_at, o.updated_at, o.version,
                (SELECT COUNT(*) FROM laundry_order_items i WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id) as item_count
         FROM laundry_orders o
         WHERE {}
         ORDER BY o.created_at DESC
         LIMIT 300",
        where_parts.join(" AND ")
    );

    let mut orders = Vec::new();
    {
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
            Ok(LaundryOrder {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                order_number: r.get(2)?,
                customer_id: r.get(3)?,
                customer_name: r.get(4)?,
                customer_phone: r.get(5)?,
                customer_address: r.get(6)?,
                status: r.get(7)?,
                payment_status: r.get(8)?,
                subtotal: r.get(9)?,
                discount_amount: r.get(10)?,
                total_amount: r.get(11)?,
                paid_amount: r.get(12)?,
                payment_method: r.get(13)?,
                promised_at: r.get(14)?,
                delivered_at: r.get(15)?,
                notes: r.get(16)?,
                created_at: r.get(17)?,
                updated_at: r.get(18)?,
                version: r.get(19)?,
                items: Vec::new(),
                item_count: Some(r.get(20)?),
            })
        })?;
        for r in rows {
            orders.push(r?);
        }
    }

    if orders.is_empty() {
        return Ok(orders);
    }

    let order_ids: Vec<String> = orders.iter().map(|o| o.id.clone()).collect();
    let mut items_map = load_order_items_map(&conn, &tenant_id, &order_ids)?;
    for ord in &mut orders {
        ord.items = items_map.remove(&ord.id).unwrap_or_default();
    }

    Ok(orders)
}

pub fn orders_get_by_id(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<Option<LaundryOrder>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    load_order_by_id_conn(&conn, &tenant_id, &input.id)
}

pub fn orders_create(
    engine: &DesktopEngine,
    input: &CreateOrderParams,
) -> Result<LaundryOrderCreateResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let customer_name = input.customer_name.trim().to_string();
    if customer_name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del cliente es obligatorio".into(),
        ));
    }

    let id = format!("lord-{}", Uuid::new_v4());
    let mut subtotal = 0.0;
    for it in &input.items {
        subtotal += it.quantity * it.unit_price;
    }
    let discount_amount = input.discount_amount.unwrap_or(0.0);
    let total_amount = (subtotal - discount_amount).max(0.0);
    let paid_amount = input.paid_amount.unwrap_or(0.0);
    let payment_status = resolve_payment_status_str(total_amount, paid_amount);
    let payment_method =
        clean_opt(input.payment_method.as_deref()).unwrap_or_else(|| "cash".to_string());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let order_number = next_consecutive_folio(&conn, &tenant_id, "laundry_orders", "order_number", "LAV")?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO laundry_orders (
           id, tenant_id, order_number, customer_id, customer_name, customer_phone,
           customer_address, status, payment_status, subtotal, discount_amount,
           total_amount, paid_amount, payment_method, promised_at, notes,
           created_at, updated_at, version
         ) VALUES (
           ?1, ?2, ?3, ?4, ?5, ?6,
           ?7, 'received', ?8, ?9, ?10,
           ?11, ?12, ?13, ?14, ?15,
           datetime('now','utc'), datetime('now','utc'), 1
         )",
        params![
            id,
            tenant_id,
            order_number,
            clean_opt(input.customer_id.as_deref()),
            customer_name,
            clean_opt(input.customer_phone.as_deref()),
            clean_opt(input.customer_address.as_deref()),
            payment_status,
            subtotal,
            discount_amount,
            total_amount,
            paid_amount,
            payment_method,
            clean_opt(input.promised_at.as_deref()),
            clean_opt(input.notes.as_deref()),
        ],
    )?;

    {
        let mut insert_item = tx.prepare(
            "INSERT INTO laundry_order_items (
               id, tenant_id, order_id, service_id, description, quantity, unit_price, subtotal, notes, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now','utc'), datetime('now','utc'))",
        )?;
        for it in &input.items {
            let item_id = format!("loi-{}", Uuid::new_v4());
            let qty = it.quantity;
            let price = it.unit_price;
            insert_item.execute(params![
                item_id,
                tenant_id,
                id,
                clean_opt(it.service_id.as_deref()),
                it.description.trim(),
                qty,
                price,
                qty * price,
                clean_opt(it.notes.as_deref()),
            ])?;
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ORDERS_CREATE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&id),
        &format!("Orden de lavandería creada: {order_number}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:ordersCreate",
        &id,
        "UPDATE",
        json!({ "id": id, "orderNumber": order_number }),
    );
    tx.commit()?;

    Ok(LaundryOrderCreateResult {
        ok: true,
        id,
        order_number,
    })
}

pub fn orders_update_status(
    engine: &DesktopEngine,
    input: &UpdateOrderStatusParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE laundry_orders
         SET status = ?1,
             payment_status = COALESCE(?2, payment_status),
             paid_amount = COALESCE(?3, paid_amount),
             delivered_at = COALESCE(?4, CASE
               WHEN ?1 = 'delivered' AND delivered_at IS NULL THEN datetime('now','utc')
               ELSE delivered_at
             END),
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?5 AND id = ?6",
        params![
            input.status,
            clean_opt(input.payment_status.as_deref()),
            input.paid_amount,
            clean_opt(input.delivered_at.as_deref()),
            tenant_id,
            input.id,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ORDERS_UPDATESTATUS",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&input.id),
        &format!("Estado de orden actualizado a {}", input.status),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:ordersUpdateStatus",
        &input.id,
        "UPDATE",
        json!({ "id": input.id, "status": input.status }),
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

// ============================================================================
// 5. KPIS Y ANALÍTICA (3 funciones)
// ============================================================================

pub fn stats(
    engine: &DesktopEngine,
    input: &LaundryTenantParams,
) -> Result<LaundryStats, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    stats_conn(&conn, &tenant_id, input.all_dates.unwrap_or(false))
}

pub fn dashboard(
    engine: &DesktopEngine,
    input: &LaundryTenantParams,
) -> Result<LaundryDashboard, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let all_dates = input.all_dates.unwrap_or(false);
    let stats_val = stats_conn(&conn, &tenant_id, all_dates)?;

    let today_cond = if !all_dates {
        " AND date(created_at, 'localtime') >= date('now', 'localtime')"
    } else {
        ""
    };
    let today_cond_o = if !all_dates {
        " AND date(o.created_at, 'localtime') >= date('now', 'localtime')"
    } else {
        ""
    };
    let today_cond_r = if !all_dates {
        " AND date(r.created_at, 'localtime') >= date('now', 'localtime')"
    } else {
        ""
    };

    let income_today: f64 = conn.query_row(
        "SELECT (
           COALESCE((SELECT SUM(paid_amount) FROM laundry_rentals WHERE tenant_id = ?1 AND date(created_at, 'localtime') = date('now', 'localtime')), 0) +
           COALESCE((SELECT SUM(paid_amount) FROM laundry_orders WHERE tenant_id = ?1 AND date(created_at, 'localtime') = date('now', 'localtime')), 0)
         )",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let income_month: f64 = conn.query_row(
        "SELECT (
           COALESCE((SELECT SUM(paid_amount) FROM laundry_rentals WHERE tenant_id = ?1 AND strftime('%Y-%m', created_at, 'localtime') = strftime('%Y-%m', 'now', 'localtime')), 0) +
           COALESCE((SELECT SUM(paid_amount) FROM laundry_orders WHERE tenant_id = ?1 AND strftime('%Y-%m', created_at, 'localtime') = strftime('%Y-%m', 'now', 'localtime')), 0)
         )",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let pending_sql = format!(
        "SELECT (
           COALESCE((SELECT SUM(total_amount - paid_amount) FROM laundry_rentals WHERE tenant_id = ?1 AND payment_status != 'paid' {today_cond}), 0) +
           COALESCE((SELECT SUM(total_amount - paid_amount) FROM laundry_orders WHERE tenant_id = ?1 AND payment_status != 'paid' {today_cond}), 0)
         )"
    );
    let pending_collection: f64 = conn.query_row(&pending_sql, params![tenant_id], |r| r.get(0))?;

    let top_sql = format!(
        "SELECT
           i.service_id,
           COALESCE(s.name, i.description),
           COUNT(DISTINCT i.order_id),
           COALESCE(SUM(i.quantity), 0),
           COALESCE(SUM(i.subtotal), 0)
         FROM laundry_order_items i
         JOIN laundry_orders o ON o.id = i.order_id AND o.tenant_id = i.tenant_id
         LEFT JOIN laundry_services_catalog s ON i.service_id = s.id AND s.tenant_id = i.tenant_id
         WHERE i.tenant_id = ?1 AND o.status != 'cancelled' {today_cond_o}
         GROUP BY i.service_id, COALESCE(s.name, i.description)
         ORDER BY SUM(i.subtotal) DESC
         LIMIT 5"
    );
    let mut top_services = Vec::new();
    {
        let mut stmt = conn.prepare(&top_sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok(LaundryTopService {
                service_id: r.get(0)?,
                name: r.get(1)?,
                orders_count: r.get(2)?,
                total_qty: r.get(3)?,
                total_amount: r.get(4)?,
            })
        })?;
        for r in rows {
            top_services.push(r?);
        }
    }

    let exp_sql = format!(
        "SELECT
           r.id,
           r.rental_number,
           m.code,
           m.brand,
           r.customer_name,
           r.customer_phone,
           r.end_date,
           r.total_amount,
           (r.total_amount - r.paid_amount),
           CASE WHEN date(r.end_date) < date('now', 'localtime') THEN 1 ELSE 0 END
         FROM laundry_rentals r
         JOIN laundry_machines m ON r.machine_id = m.id AND m.tenant_id = r.tenant_id
         WHERE r.tenant_id = ?1 AND r.rental_status IN ('active', 'overdue') {today_cond_r}
         ORDER BY r.end_date ASC
         LIMIT 6"
    );
    let mut expiring_rentals = Vec::new();
    {
        let mut stmt = conn.prepare(&exp_sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            let overdue_int: i64 = r.get(9)?;
            Ok(LaundryExpiringRental {
                id: r.get(0)?,
                rental_number: r.get(1)?,
                machine_code: r.get(2)?,
                machine_brand: r.get(3)?,
                customer_name: r.get(4)?,
                customer_phone: r.get(5)?,
                end_date: r.get(6)?,
                total_amount: r.get(7)?,
                balance_due: r.get(8)?,
                is_overdue: overdue_int != 0,
            })
        })?;
        for r in rows {
            expiring_rentals.push(r?);
        }
    }

    let urg_sql = format!(
        "SELECT
           o.id,
           o.order_number,
           o.customer_name,
           o.customer_phone,
           o.status,
           o.promised_at,
           o.total_amount,
           (o.total_amount - o.paid_amount)
         FROM laundry_orders o
         WHERE o.tenant_id = ?1 AND o.status IN ('received', 'washing', 'ironed', 'ready') {today_cond}
         ORDER BY CASE WHEN o.status = 'ready' THEN 1 WHEN o.status = 'ironed' THEN 2 WHEN o.status = 'washing' THEN 3 ELSE 4 END,
                  o.promised_at ASC
         LIMIT 6"
    );
    let mut urgent_orders = Vec::new();
    {
        let mut stmt = conn.prepare(&urg_sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok(LaundryUrgentOrder {
                id: r.get(0)?,
                order_number: r.get(1)?,
                customer_name: r.get(2)?,
                customer_phone: r.get(3)?,
                status: r.get(4)?,
                promised_at: r.get(5)?,
                total_amount: r.get(6)?,
                balance_due: r.get(7)?,
            })
        })?;
        for r in rows {
            urgent_orders.push(r?);
        }
    }

    Ok(LaundryDashboard {
        stats: stats_val,
        income_today,
        income_month,
        pending_collection,
        top_services,
        expiring_rentals,
        urgent_orders,
    })
}

pub fn reports(
    engine: &DesktopEngine,
    input: &LaundryReportsParams,
) -> Result<LaundryReportResult, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let filter_type = clean_opt(input.report_type.as_deref())
        .unwrap_or_else(|| "consolidated".to_string());
    let now = Local::now();
    let first_day_month = format!("{:04}-{:02}-01", now.year(), now.month());
    let today_str = now.format("%Y-%m-%d").to_string();
    let start_date = clean_opt(input.start_date.as_deref()).unwrap_or(first_day_month);
    let end_date = clean_opt(input.end_date.as_deref()).unwrap_or(today_str);

    let (r_cnt, r_billed, r_coll, r_cash, r_card, r_transf, r_other, r_codi): (
        i64,
        f64,
        f64,
        f64,
        f64,
        f64,
        f64,
        f64,
    ) = conn.query_row(
        "SELECT
           COUNT(*),
           COALESCE(SUM(total_amount), 0),
           COALESCE(SUM(paid_amount), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'card' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'transfer' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'other' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'codi' THEN paid_amount ELSE 0 END), 0)
         FROM laundry_rentals
         WHERE tenant_id = ?1
           AND date(created_at, 'localtime') >= ?2
           AND date(created_at, 'localtime') <= ?3",
        params![tenant_id, start_date, end_date],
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
            ))
        },
    )?;

    let (o_cnt, o_billed, o_coll, o_cash, o_card, o_transf, o_other, o_codi): (
        i64,
        f64,
        f64,
        f64,
        f64,
        f64,
        f64,
        f64,
    ) = conn.query_row(
        "SELECT
           COUNT(*),
           COALESCE(SUM(total_amount), 0),
           COALESCE(SUM(paid_amount), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'card' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'transfer' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'other' THEN paid_amount ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN payment_method = 'codi' THEN paid_amount ELSE 0 END), 0)
         FROM laundry_orders
         WHERE tenant_id = ?1
           AND date(created_at, 'localtime') >= ?2
           AND date(created_at, 'localtime') <= ?3
           AND status != 'cancelled'",
        params![tenant_id, start_date, end_date],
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
            ))
        },
    )?;

    let total_billed = r_billed + o_billed;
    let total_collected = r_coll + o_coll;
    let total_pending = (total_billed - total_collected).max(0.0);

    let mut rows: Vec<Value> = Vec::new();
    match filter_type.as_str() {
        "consolidated" => {
            let mut stmt_r = conn.prepare(
                "SELECT
                   r.id,
                   r.rental_number,
                   r.created_at,
                   r.customer_name,
                   r.customer_phone,
                   ('Renta ' || m.code || ' (' || m.brand || ' ' || COALESCE(m.model, '') || ')'),
                   r.total_amount,
                   r.paid_amount,
                   (r.total_amount - r.paid_amount),
                   r.rental_status,
                   r.payment_method
                 FROM laundry_rentals r
                 JOIN laundry_machines m ON r.machine_id = m.id AND m.tenant_id = r.tenant_id
                 WHERE r.tenant_id = ?1
                   AND date(r.created_at, 'localtime') >= ?2
                   AND date(r.created_at, 'localtime') <= ?3",
            )?;
            let r_iter = stmt_r.query_map(params![tenant_id, start_date, end_date], |r| {
                Ok(json!({
                    "kind": "renta",
                    "id": r.get::<_, String>(0)?,
                    "folio": r.get::<_, String>(1)?,
                    "date": r.get::<_, String>(2)?,
                    "customer": r.get::<_, String>(3)?,
                    "phone": r.get::<_, Option<String>>(4)?,
                    "concept": r.get::<_, String>(5)?,
                    "amount": r.get::<_, f64>(6)?,
                    "paid": r.get::<_, f64>(7)?,
                    "balance": r.get::<_, f64>(8)?,
                    "status": r.get::<_, String>(9)?,
                    "paymentMethod": r.get::<_, String>(10)?,
                }))
            })?;
            for item in r_iter {
                rows.push(item?);
            }

            let mut stmt_o = conn.prepare(
                "SELECT
                   o.id,
                   o.order_number,
                   o.created_at,
                   o.customer_name,
                   o.customer_phone,
                   o.total_amount,
                   o.paid_amount,
                   (o.total_amount - o.paid_amount),
                   o.status,
                   o.payment_method
                 FROM laundry_orders o
                 WHERE o.tenant_id = ?1
                   AND date(o.created_at, 'localtime') >= ?2
                   AND date(o.created_at, 'localtime') <= ?3",
            )?;
            let o_iter = stmt_o.query_map(params![tenant_id, start_date, end_date], |r| {
                Ok(json!({
                    "kind": "orden",
                    "id": r.get::<_, String>(0)?,
                    "folio": r.get::<_, String>(1)?,
                    "date": r.get::<_, String>(2)?,
                    "customer": r.get::<_, String>(3)?,
                    "phone": r.get::<_, Option<String>>(4)?,
                    "concept": "Servicios de Lavandería / Tintorería",
                    "amount": r.get::<_, f64>(5)?,
                    "paid": r.get::<_, f64>(6)?,
                    "balance": r.get::<_, f64>(7)?,
                    "status": r.get::<_, String>(8)?,
                    "paymentMethod": r.get::<_, Option<String>>(9)?,
                }))
            })?;
            for item in o_iter {
                rows.push(item?);
            }

            rows.sort_by(|a, b| {
                let da = a.get("date").and_then(|v| v.as_str()).unwrap_or("");
                let db = b.get("date").and_then(|v| v.as_str()).unwrap_or("");
                db.cmp(da)
            });
        }
        "machines" => {
            let mut stmt = conn.prepare(
                "SELECT
                   m.id,
                   m.code,
                   m.brand,
                   m.model,
                   m.machine_type,
                   m.capacity_kg,
                   m.status,
                   COUNT(r.id) as times_rented,
                   COALESCE(SUM(r.rental_amount), 0) as rental_revenue,
                   COALESCE(SUM(r.delivery_fee), 0) as delivery_revenue,
                   COALESCE(SUM(r.deposit_amount), 0) as deposits_held
                 FROM laundry_machines m
                 LEFT JOIN laundry_rentals r ON m.id = r.machine_id
                   AND r.tenant_id = ?1
                   AND date(r.created_at, 'localtime') >= ?2
                   AND date(r.created_at, 'localtime') <= ?3
                 WHERE m.tenant_id = ?1 AND m.is_active = 1
                 GROUP BY m.id
                 ORDER BY rental_revenue DESC, times_rented DESC",
            )?;
            let iter = stmt.query_map(params![tenant_id, start_date, end_date], |r| {
                Ok(json!({
                    "id": r.get::<_, String>(0)?,
                    "code": r.get::<_, String>(1)?,
                    "brand": r.get::<_, String>(2)?,
                    "model": r.get::<_, Option<String>>(3)?,
                    "machineType": r.get::<_, String>(4)?,
                    "capacityKg": r.get::<_, f64>(5)?,
                    "status": r.get::<_, String>(6)?,
                    "timesRented": r.get::<_, i64>(7)?,
                    "rentalRevenue": r.get::<_, f64>(8)?,
                    "deliveryRevenue": r.get::<_, f64>(9)?,
                    "depositsHeld": r.get::<_, f64>(10)?,
                }))
            })?;
            for item in iter {
                rows.push(item?);
            }
        }
        "services" => {
            let mut stmt = conn.prepare(
                "SELECT
                   s.id,
                   s.name,
                   s.unit,
                   s.price,
                   COUNT(DISTINCT i.order_id),
                   COALESCE(SUM(i.quantity), 0),
                   COALESCE(SUM(i.subtotal), 0) as total_revenue
                 FROM laundry_services_catalog s
                 LEFT JOIN laundry_order_items i ON s.id = i.service_id
                   AND i.tenant_id = ?1
                   AND date(i.created_at, 'localtime') >= ?2
                   AND date(i.created_at, 'localtime') <= ?3
                 WHERE s.tenant_id = ?1 AND s.is_active = 1
                 GROUP BY s.id
                 ORDER BY total_revenue DESC",
            )?;
            let iter = stmt.query_map(params![tenant_id, start_date, end_date], |r| {
                Ok(json!({
                    "id": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "unit": r.get::<_, String>(2)?,
                    "price": r.get::<_, f64>(3)?,
                    "timesOrdered": r.get::<_, i64>(4)?,
                    "totalVolume": r.get::<_, f64>(5)?,
                    "totalRevenue": r.get::<_, f64>(6)?,
                }))
            })?;
            for item in iter {
                rows.push(item?);
            }
        }
        "debts" => {
            let mut stmt_r = conn.prepare(
                "SELECT
                   r.id,
                   r.rental_number,
                   r.created_at,
                   r.customer_name,
                   r.customer_phone,
                   r.customer_address,
                   ('Renta ' || m.code || ' (' || m.brand || ')'),
                   r.total_amount,
                   r.paid_amount,
                   (r.total_amount - r.paid_amount),
                   r.end_date,
                   CASE WHEN date(r.end_date) < date('now', 'localtime') THEN 1 ELSE 0 END
                 FROM laundry_rentals r
                 JOIN laundry_machines m ON r.machine_id = m.id AND m.tenant_id = r.tenant_id
                 WHERE r.tenant_id = ?1 AND (r.total_amount - r.paid_amount) > 0",
            )?;
            let r_iter = stmt_r.query_map(params![tenant_id], |r| {
                Ok(json!({
                    "kind": "renta",
                    "id": r.get::<_, String>(0)?,
                    "folio": r.get::<_, String>(1)?,
                    "date": r.get::<_, String>(2)?,
                    "customer": r.get::<_, String>(3)?,
                    "phone": r.get::<_, Option<String>>(4)?,
                    "address": r.get::<_, Option<String>>(5)?,
                    "concept": r.get::<_, String>(6)?,
                    "amount": r.get::<_, f64>(7)?,
                    "paid": r.get::<_, f64>(8)?,
                    "balance": r.get::<_, f64>(9)?,
                    "dueDate": r.get::<_, String>(10)?,
                    "isOverdue": r.get::<_, i64>(11)?,
                }))
            })?;
            for item in r_iter {
                rows.push(item?);
            }

            let mut stmt_o = conn.prepare(
                "SELECT
                   o.id,
                   o.order_number,
                   o.created_at,
                   o.customer_name,
                   o.customer_phone,
                   o.customer_address,
                   o.total_amount,
                   o.paid_amount,
                   (o.total_amount - o.paid_amount),
                   o.promised_at,
                   CASE WHEN o.promised_at IS NOT NULL AND date(o.promised_at) < date('now', 'localtime') THEN 1 ELSE 0 END
                 FROM laundry_orders o
                 WHERE o.tenant_id = ?1 AND (o.total_amount - o.paid_amount) > 0 AND o.status != 'cancelled'",
            )?;
            let o_iter = stmt_o.query_map(params![tenant_id], |r| {
                Ok(json!({
                    "kind": "orden",
                    "id": r.get::<_, String>(0)?,
                    "folio": r.get::<_, String>(1)?,
                    "date": r.get::<_, String>(2)?,
                    "customer": r.get::<_, String>(3)?,
                    "phone": r.get::<_, Option<String>>(4)?,
                    "address": r.get::<_, Option<String>>(5)?,
                    "concept": "Servicios de Lavado / Planchado",
                    "amount": r.get::<_, f64>(6)?,
                    "paid": r.get::<_, f64>(7)?,
                    "balance": r.get::<_, f64>(8)?,
                    "dueDate": r.get::<_, Option<String>>(9)?,
                    "isOverdue": r.get::<_, i64>(10)?,
                }))
            })?;
            for item in o_iter {
                rows.push(item?);
            }

            rows.sort_by(|a, b| {
                let ba = a.get("balance").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let bb = b.get("balance").and_then(|v| v.as_f64()).unwrap_or(0.0);
                bb.partial_cmp(&ba).unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        _ => {}
    }

    Ok(LaundryReportResult {
        period: LaundryReportPeriod {
            start_date,
            end_date,
            filter_type,
        },
        summary: LaundryReportSummary {
            total_billed,
            total_collected,
            total_pending,
            rentals_count: r_cnt,
            rentals_billed: r_billed,
            rentals_collected: r_coll,
            orders_count: o_cnt,
            orders_billed: o_billed,
            orders_collected: o_coll,
            payment_methods: LaundryReportPaymentMethods {
                cash: r_cash + o_cash,
                card: r_card + o_card,
                transfer: r_transf + o_transf,
                other: r_other + o_other,
                codi: r_codi + o_codi,
            },
        },
        rows,
    })
}

// ============================================================================
// 6. CLIENTES DE LAVANDERÍA (3 funciones)
// ============================================================================

pub fn customers_list(
    engine: &DesktopEngine,
    input: &ListLaundryCustomersParams,
) -> Result<Vec<LaundryCustomerItem>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sql = "WITH distinct_customers AS (
        SELECT DISTINCT customer_name as name, customer_phone as phone, customer_address as address
        FROM laundry_rentals
        WHERE tenant_id = ?1
        UNION
        SELECT DISTINCT customer_name as name, customer_phone as phone, customer_address as address
        FROM laundry_orders
        WHERE tenant_id = ?1
        UNION
        SELECT name, phone, address
        FROM customers
        WHERE tenant_id = ?1 AND is_active = 1
      )
      SELECT
        COALESCE(c.id, 'cust-' || substr(hex(randomblob(6)), 1, 10)) as id,
        dc.name,
        dc.phone,
        dc.address,
        c.notes,
        (
          SELECT COUNT(*) FROM laundry_rentals r
          WHERE r.tenant_id = ?1 AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
        ) as totalRentals,
        (
          SELECT COUNT(*) FROM laundry_orders o
          WHERE o.tenant_id = ?1 AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
        ) as totalOrders,
        (
          COALESCE((
            SELECT SUM(total_amount) FROM laundry_rentals r
            WHERE r.tenant_id = ?1 AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
          ), 0) +
          COALESCE((
            SELECT SUM(total_amount) FROM laundry_orders o
            WHERE o.tenant_id = ?1 AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          ), 0)
        ) as totalSpent,
        (
          COALESCE((
            SELECT SUM(total_amount - paid_amount) FROM laundry_rentals r
            WHERE r.tenant_id = ?1 AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
          ), 0) +
          COALESCE((
            SELECT SUM(total_amount - paid_amount) FROM laundry_orders o
            WHERE o.tenant_id = ?1 AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          ), 0)
        ) as balanceDue,
        (
          SELECT COUNT(*) FROM laundry_rentals r
          WHERE r.tenant_id = ?1 AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
            AND r.rental_status IN ('active', 'overdue')
        ) as activeRentalsCount,
        (
          SELECT COUNT(*) FROM laundry_orders o
          WHERE o.tenant_id = ?1 AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
            AND o.status IN ('received', 'washing', 'ironed', 'ready')
        ) as activeOrdersCount,
        (
          SELECT MAX(d) FROM (
            SELECT MAX(created_at) as d FROM laundry_rentals r WHERE r.tenant_id = ?1 AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
            UNION ALL
            SELECT MAX(created_at) as d FROM laundry_orders o WHERE o.tenant_id = ?1 AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          )
        ) as lastActivityAt
      FROM distinct_customers dc
      LEFT JOIN customers c ON c.tenant_id = ?1 AND (c.name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND c.phone = dc.phone))
      WHERE dc.name IS NOT NULL AND dc.name != ''
      ORDER BY totalSpent DESC, dc.name ASC";

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        Ok(LaundryCustomerItem {
            id: r.get(0)?,
            name: r.get(1)?,
            phone: r.get(2)?,
            address: r.get(3)?,
            notes: r.get(4)?,
            total_rentals: r.get(5)?,
            total_orders: r.get(6)?,
            total_spent: r.get(7)?,
            balance_due: r.get(8)?,
            active_rentals_count: r.get(9)?,
            active_orders_count: r.get(10)?,
            last_activity_at: r.get(11)?,
        })
    })?;

    let q = input
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();

    let mut out = Vec::new();
    for item in rows {
        let row = item?;
        if !q.is_empty() {
            let match_name = row.name.to_lowercase().contains(&q);
            let match_phone = row
                .phone
                .as_deref()
                .map(|p| p.to_lowercase().contains(&q))
                .unwrap_or(false);
            let match_addr = row
                .address
                .as_deref()
                .map(|a| a.to_lowercase().contains(&q))
                .unwrap_or(false);
            if !match_name && !match_phone && !match_addr {
                continue;
            }
        }
        out.push(row);
    }
    Ok(out)
}

pub fn customer_history(
    engine: &DesktopEngine,
    input: &LaundryCustomerHistoryParams,
) -> Result<LaundryCustomerHistoryResult, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let name = input.customer_name.as_deref().unwrap_or("").trim().to_string();
    let phone = input.customer_phone.as_deref().unwrap_or("").trim().to_string();

    let mut args: Vec<rusqlite::types::Value> = vec![
        rusqlite::types::Value::Text(tenant_id.clone()),
        rusqlite::types::Value::Text(name),
    ];
    let (r_cond, o_cond) = if !phone.is_empty() {
        args.push(rusqlite::types::Value::Text(phone));
        (
            "r.tenant_id = ?1 AND (r.customer_name = ?2 OR r.customer_phone = ?3)",
            "o.tenant_id = ?1 AND (o.customer_name = ?2 OR o.customer_phone = ?3)",
        )
    } else {
        (
            "r.tenant_id = ?1 AND (r.customer_name = ?2)",
            "o.tenant_id = ?1 AND (o.customer_name = ?2)",
        )
    };

    let rental_sql = format!(
        "SELECT {RENTAL_SELECT_COLS}
         FROM laundry_rentals r
         JOIN laundry_machines m ON r.machine_id = m.id AND m.tenant_id = r.tenant_id
         WHERE {r_cond}
         ORDER BY r.created_at DESC"
    );
    let mut rentals = Vec::new();
    {
        let mut stmt = conn.prepare(&rental_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args.clone()), map_rental_row)?;
        for r in rows {
            rentals.push(r?);
        }
    }

    let order_sql = format!(
        "SELECT o.id, o.tenant_id, o.order_number, o.customer_id, o.customer_name, o.customer_phone,
                o.customer_address, o.status, o.payment_status, o.subtotal, o.discount_amount,
                o.total_amount, o.paid_amount, o.payment_method, o.promised_at, o.delivered_at,
                o.notes, o.created_at, o.updated_at, o.version
         FROM laundry_orders o
         WHERE {o_cond}
         ORDER BY o.created_at DESC"
    );
    let mut orders = Vec::new();
    {
        let mut stmt = conn.prepare(&order_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
            Ok(LaundryOrder {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                order_number: r.get(2)?,
                customer_id: r.get(3)?,
                customer_name: r.get(4)?,
                customer_phone: r.get(5)?,
                customer_address: r.get(6)?,
                status: r.get(7)?,
                payment_status: r.get(8)?,
                subtotal: r.get(9)?,
                discount_amount: r.get(10)?,
                total_amount: r.get(11)?,
                paid_amount: r.get(12)?,
                payment_method: r.get(13)?,
                promised_at: r.get(14)?,
                delivered_at: r.get(15)?,
                notes: r.get(16)?,
                created_at: r.get(17)?,
                updated_at: r.get(18)?,
                version: r.get(19)?,
                items: Vec::new(),
                item_count: None,
            })
        })?;
        for r in rows {
            orders.push(r?);
        }
    }

    if !orders.is_empty() {
        let oids: Vec<String> = orders.iter().map(|o| o.id.clone()).collect();
        let mut items_map = load_order_items_map(&conn, &tenant_id, &oids)?;
        for ord in &mut orders {
            ord.items = items_map.remove(&ord.id).unwrap_or_default();
        }
    }

    Ok(LaundryCustomerHistoryResult { rentals, orders })
}

pub fn customer_save(
    engine: &DesktopEngine,
    input: &SaveLaundryCustomerParams,
) -> Result<LaundrySaveResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del cliente es obligatorio".into(),
        ));
    }

    let phone = clean_opt(input.phone.as_deref());
    let address = clean_opt(input.address.as_deref());
    let notes = clean_opt(input.notes.as_deref());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let customer_id = if let Some(cid) = clean_opt(input.id.as_deref()) {
        if !cid.starts_with("cust-") {
            tx.execute(
                "UPDATE customers
                 SET name = ?1, phone = ?2, address = ?3, notes = ?4, updated_at = datetime('now','utc')
                 WHERE id = ?5 AND tenant_id = ?6",
                params![name, phone, address, notes, cid, tenant_id],
            )?;
            cid
        } else {
            let new_id = Uuid::new_v4().to_string();
            let code = format!("CLI-{}", &Uuid::new_v4().to_string()[..5].to_ascii_uppercase());
            tx.execute(
                "INSERT INTO customers (id, tenant_id, code, name, phone, address, notes, is_active, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now','utc'), datetime('now','utc'))",
                params![new_id, tenant_id, code, name, phone, address, notes],
            )?;
            new_id
        }
    } else {
        let new_id = Uuid::new_v4().to_string();
        let code = format!("CLI-{}", &Uuid::new_v4().to_string()[..5].to_ascii_uppercase());
        tx.execute(
            "INSERT INTO customers (id, tenant_id, code, name, phone, address, notes, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now','utc'), datetime('now','utc'))",
            params![new_id, tenant_id, code, name, phone, address, notes],
        )?;
        new_id
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CUSTOMERS_SAVE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&customer_id),
        &format!("Cliente de lavandería guardado: {name}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:customerSave",
        &customer_id,
        "UPDATE",
        json!({ "id": customer_id, "name": name }),
    );
    tx.commit()?;

    Ok(LaundrySaveResult {
        ok: true,
        id: customer_id,
    })
}

// ============================================================================
// 7. INSUMOS Y VENTAS DE INSUMOS (5 funciones)
// ============================================================================

pub fn supplies_list(
    engine: &DesktopEngine,
    input: &ListSuppliesParams,
) -> Result<Vec<LaundrySupply>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];

    if let Some(cat) = clean_opt(input.category.as_deref()) {
        if cat != "all" {
            args.push(rusqlite::types::Value::Text(cat));
            where_parts.push(format!("category = ?{}", args.len()));
        }
    }

    if let Some(search) = clean_opt(input.search.as_deref()) {
        let term = format!("%{}%", search.to_lowercase());
        args.push(rusqlite::types::Value::Text(term));
        let idx = args.len();
        where_parts.push(format!("(LOWER(code) LIKE ?{idx} OR LOWER(name) LIKE ?{idx})"));
    }

    let sql = format!(
        "SELECT id, tenant_id, code, name, category, unit, cost_price, sale_price, stock, min_stock, is_active, created_at, updated_at
         FROM laundry_supplies
         WHERE {}
         ORDER BY category ASC, name ASC",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(LaundrySupply {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            code: r.get(2)?,
            name: r.get(3)?,
            category: r.get(4)?,
            unit: r.get(5)?,
            cost_price: r.get(6)?,
            sale_price: r.get(7)?,
            stock: r.get(8)?,
            min_stock: r.get(9)?,
            is_active: r.get(10)?,
            created_at: r.get(11)?,
            updated_at: r.get(12)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn supplies_save(
    engine: &DesktopEngine,
    input: &SaveSupplyParams,
) -> Result<LaundrySaveResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let code = input.code.trim().to_ascii_uppercase();
    let name = input.name.trim().to_string();
    if code.is_empty() || name.is_empty() {
        return Err(DesktopError::Business(
            "Código y nombre del insumo son obligatorios".into(),
        ));
    }

    let id = clean_opt(input.id.as_deref()).unwrap_or_else(|| format!("sup-{}", Uuid::new_v4()));
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM laundry_supplies WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, id],
            |r| r.get(0),
        )
        .optional()?;

    if existing.is_some() {
        tx.execute(
            "UPDATE laundry_supplies
             SET code = ?1,
                 name = ?2,
                 category = ?3,
                 unit = ?4,
                 cost_price = ?5,
                 sale_price = ?6,
                 stock = ?7,
                 min_stock = ?8,
                 is_active = ?9,
                 updated_at = datetime('now','utc')
             WHERE tenant_id = ?10 AND id = ?11",
            params![
                code,
                name,
                input.category,
                input.unit,
                input.cost_price,
                input.sale_price,
                input.stock,
                input.min_stock,
                is_active,
                tenant_id,
                id,
            ],
        )?;
    } else {
        tx.execute(
            "INSERT INTO laundry_supplies (
               id, tenant_id, code, name, category, unit,
               cost_price, sale_price, stock, min_stock, is_active,
               created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now','utc'), datetime('now','utc'))",
            params![
                id,
                tenant_id,
                code,
                name,
                input.category,
                input.unit,
                input.cost_price,
                input.sale_price,
                input.stock,
                input.min_stock,
                is_active,
            ],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SUPPLIES_SAVE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&id),
        &format!("Insumo guardado: {code} - {name}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:suppliesSave",
        &id,
        "UPDATE",
        json!({ "id": id, "code": code }),
    );
    tx.commit()?;

    Ok(LaundrySaveResult { ok: true, id })
}

pub fn supplies_delete(
    engine: &DesktopEngine,
    input: &GetLaundryByIdParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE laundry_supplies SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_tombstone_conn(&tx, &tenant_id, "laundry_supplies", &input.id);
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:suppliesDelete",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ELIMINAR_SUPPLIES_DELETE",
        "laundry",
        "WARN",
        Some("laundry_supplies"),
        Some(&input.id),
        &format!("Insumo desactivado: {}", input.id),
        None,
        "success",
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

pub fn supplies_sale_create(
    engine: &DesktopEngine,
    input: &CreateSupplySaleParams,
) -> Result<LaundrySupplySaleCreateResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    if input.items.is_empty() {
        return Err(DesktopError::Business(
            "Debe agregar al menos un insumo para la venta".into(),
        ));
    }

    let sale_id = format!("ins-sale-{}", Uuid::new_v4());
    let customer_name = clean_opt(input.customer_name.as_deref())
        .unwrap_or_else(|| "Venta de Mostrador".to_string());
    let customer_phone = clean_opt(input.customer_phone.as_deref());
    let payment_method =
        clean_opt(input.payment_method.as_deref()).unwrap_or_else(|| "cash".to_string());
    let rental_id_opt = clean_opt(input.rental_id.as_deref());
    let order_id_opt = clean_opt(input.order_id.as_deref());
    let notes_opt = clean_opt(input.notes.as_deref());

    let is_paid_immediately = match clean_opt(input.payment_status.as_deref()).as_deref() {
        Some(ps) => ps == "paid",
        None => rental_id_opt.is_none(),
    };

    let total_amount: f64 = input
        .items
        .iter()
        .map(|it| it.quantity * it.unit_price)
        .sum();
    let paid_amount = if is_paid_immediately {
        total_amount
    } else {
        0.0
    };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let sale_number =
        next_consecutive_folio(&conn, &tenant_id, "laundry_supply_sales", "sale_number", "INS")?;

    let mut saved_items = Vec::with_capacity(input.items.len());
    let mut linked_ticket_number: Option<String> = None;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO laundry_supply_sales (
           id, tenant_id, sale_number, customer_name, customer_phone,
           total_amount, paid_amount, payment_method, rental_id, order_id, notes,
           created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now','utc'), datetime('now','utc'))",
        params![
            sale_id,
            tenant_id,
            sale_number,
            customer_name,
            customer_phone,
            total_amount,
            paid_amount,
            payment_method,
            rental_id_opt,
            order_id_opt,
            notes_opt,
        ],
    )?;

    for it in &input.items {
        let item_id = format!("ins-item-{}", Uuid::new_v4());
        let qty = it.quantity;
        let price = it.unit_price;
        let subtotal = qty * price;

        tx.execute(
            "INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                item_id,
                tenant_id,
                sale_id,
                it.supply_id,
                it.description,
                qty,
                price,
                subtotal,
            ],
        )?;

        tx.execute(
            "UPDATE laundry_supplies
             SET stock = MAX(0, stock - ?1), updated_at = datetime('now','utc')
             WHERE tenant_id = ?2 AND id = ?3",
            params![qty, tenant_id, it.supply_id],
        )?;

        saved_items.push(LaundrySupplySaleItem {
            id: Some(item_id),
            supply_id: it.supply_id.clone(),
            description: it.description.clone(),
            quantity: qty,
            unit_price: price,
            subtotal,
        });
    }

    if let Some(ref rid) = rental_id_opt {
        let rental_info: Option<(Option<String>, String, Option<String>, f64, f64, f64)> = tx
            .query_row(
                "SELECT ticket_number, rental_number, accessories_json,
                        IFNULL(supplies_amount, 0), IFNULL(total_amount, 0), IFNULL(paid_amount, 0)
                 FROM laundry_rentals
                 WHERE tenant_id = ?1 AND id = ?2
                 LIMIT 1",
                params![tenant_id, rid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?;

        if let Some((tnum, rnum, acc_json, old_sup, old_tot, old_paid)) = rental_info {
            linked_ticket_number = Some(tnum.unwrap_or(rnum));
            let mut merged: Vec<Value> = acc_json
                .as_deref()
                .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
                .unwrap_or_default();
            for it in &input.items {
                merged.push(json!({
                    "supplyId": it.supply_id,
                    "description": it.description,
                    "quantity": it.quantity,
                    "unitPrice": it.unit_price,
                }));
            }
            let new_sup = old_sup + total_amount;
            let new_tot = old_tot + total_amount;
            let new_paid = old_paid + paid_amount;
            let new_pay_status = resolve_payment_status_str(new_tot, new_paid);
            let merged_str = serde_json::to_string(&merged)?;

            tx.execute(
                "UPDATE laundry_rentals
                 SET supplies_amount = ?1,
                     total_amount = ?2,
                     paid_amount = ?3,
                     payment_status = ?4,
                     accessories_json = ?5,
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE tenant_id = ?6 AND id = ?7",
                params![new_sup, new_tot, new_paid, new_pay_status, merged_str, tenant_id, rid],
            )?;
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SUPPLIESSALES_CREATE",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&sale_id),
        &format!("Venta de insumos creada: {sale_number}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:suppliesSaleCreate",
        &sale_id,
        "UPDATE",
        json!({ "id": sale_id, "saleNumber": sale_number }),
    );
    tx.commit()?;

    let ticket_number = linked_ticket_number.unwrap_or_else(|| sale_number.clone());
    let created_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let sale = LaundrySupplySale {
        id: sale_id.clone(),
        tenant_id,
        sale_number: sale_number.clone(),
        ticket_number: Some(ticket_number.clone()),
        customer_name,
        customer_phone,
        total_amount,
        paid_amount,
        payment_status: Some(if is_paid_immediately {
            "paid".to_string()
        } else {
            "pending".to_string()
        }),
        payment_method,
        rental_id: rental_id_opt,
        order_id: order_id_opt,
        notes: notes_opt,
        created_at,
        updated_at: None,
        items: saved_items,
    };

    Ok(LaundrySupplySaleCreateResult {
        ok: true,
        id: sale_id,
        sale_number,
        ticket_number,
        total_amount,
        sale,
    })
}

pub fn supplies_sales_list(
    engine: &DesktopEngine,
    input: &ListSupplySalesParams,
) -> Result<Vec<LaundrySupplySale>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["s.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id.clone())];

    let effective_start = clean_opt(input.start_date.as_deref()).or_else(|| {
        if !input.all_dates.unwrap_or(false) {
            Some(Local::now().format("%Y-%m-%d").to_string())
        } else {
            None
        }
    });
    if let Some(sd) = effective_start {
        args.push(rusqlite::types::Value::Text(sd));
        where_parts.push(format!("date(s.created_at, 'localtime') >= ?{}", args.len()));
    }
    if let Some(ed) = clean_opt(input.end_date.as_deref()) {
        args.push(rusqlite::types::Value::Text(ed));
        where_parts.push(format!("date(s.created_at, 'localtime') <= ?{}", args.len()));
    }

    let sql = format!(
        "SELECT s.id, s.tenant_id, s.sale_number, s.customer_name, s.customer_phone,
                s.total_amount, s.paid_amount, s.payment_method, s.rental_id, s.order_id,
                s.notes, s.created_at, s.updated_at
         FROM laundry_supply_sales s
         WHERE {}
         ORDER BY s.created_at DESC",
        where_parts.join(" AND ")
    );

    let mut sales = Vec::new();
    {
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
            Ok(LaundrySupplySale {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                sale_number: r.get(2)?,
                ticket_number: None,
                customer_name: r.get(3)?,
                customer_phone: r.get(4)?,
                total_amount: r.get(5)?,
                paid_amount: r.get(6)?,
                payment_status: None,
                payment_method: r.get(7)?,
                rental_id: r.get(8)?,
                order_id: r.get(9)?,
                notes: r.get(10)?,
                created_at: r.get(11)?,
                updated_at: r.get(12)?,
                items: Vec::new(),
            })
        })?;
        for r in rows {
            sales.push(r?);
        }
    }

    if sales.is_empty() {
        return Ok(sales);
    }

    let placeholders = (0..sales.len())
        .map(|i| format!("?{}", i + 2))
        .collect::<Vec<_>>()
        .join(", ");
    let items_sql = format!(
        "SELECT id, sale_id, supply_id, description, quantity, unit_price, subtotal
         FROM laundry_supply_sale_items
         WHERE tenant_id = ?1 AND sale_id IN ({placeholders})"
    );
    let mut item_args: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(tenant_id)];
    for s in &sales {
        item_args.push(rusqlite::types::Value::Text(s.id.clone()));
    }
    let mut items_map: HashMap<String, Vec<LaundrySupplySaleItem>> = HashMap::new();
    {
        let mut stmt = conn.prepare(&items_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(item_args), |r| {
            let sid: String = r.get(1)?;
            let item = LaundrySupplySaleItem {
                id: Some(r.get(0)?),
                supply_id: r.get(2)?,
                description: r.get(3)?,
                quantity: r.get(4)?,
                unit_price: r.get(5)?,
                subtotal: r.get(6)?,
            };
            Ok((sid, item))
        })?;
        for r in rows {
            let (sid, item) = r?;
            items_map.entry(sid).or_default().push(item);
        }
    }

    for s in &mut sales {
        s.items = items_map.remove(&s.id).unwrap_or_default();
    }
    Ok(sales)
}

// ============================================================================
// 8. CICLOS EN LOCAL (2 funciones)
// ============================================================================

pub fn start_in_store_cycle(
    engine: &DesktopEngine,
    input: &StartInStoreCycleParams,
) -> Result<LaundryStartInStoreCycleResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let mut items: Vec<(String, i64, f64)> = Vec::new();
    if let Some(ref machines_in) = input.machines {
        for m in machines_in {
            let mid = m.machine_id.trim();
            if !mid.is_empty() {
                let dur = if m.duration_minutes > 0.0 {
                    m.duration_minutes.round() as i64
                } else {
                    45
                };
                items.push((mid.to_string(), dur, m.rental_amount));
            }
        }
    } else if let Some(ref mid) = input.machine_id {
        let mid = mid.trim();
        if !mid.is_empty() {
            let dur = input
                .duration_minutes
                .filter(|&d| d > 0.0)
                .map(|d| d.round() as i64)
                .unwrap_or(45);
            items.push((mid.to_string(), dur, input.rental_amount.unwrap_or(0.0)));
        }
    }

    if items.is_empty() {
        return Err(DesktopError::Business(
            "Debes seleccionar al menos una lavadora o secadora.".into(),
        ));
    }

    let now = Utc::now();
    let start_date = now.to_rfc3339_opts(SecondsFormat::Millis, true);

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let base_ticket_number =
        next_consecutive_folio(&conn, &tenant_id, "laundry_rentals", "rental_number", "CIC")?;

    struct PreparedMachine {
        machine_id: String,
        duration_minutes: i64,
        rental_amount: f64,
        code: String,
        brand: String,
        machine_type: String,
        capacity_kg: f64,
        location_in_store: Option<String>,
        rental_id: String,
        rental_number: String,
        end_date: String,
    }

    let mut prepared = Vec::with_capacity(items.len());
    for (idx, (mid, dur, amt)) in items.iter().enumerate() {
        let m_row: Option<(String, String, String, String, f64, Option<String>)> = conn
            .query_row(
                "SELECT code, brand, machine_type, status, IFNULL(capacity_kg, 16), location_in_store
                 FROM laundry_machines
                 WHERE tenant_id = ?1 AND id = ?2
                 LIMIT 1",
                params![tenant_id, mid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?;
        let Some((code, brand, mtype, status, cap_kg, loc)) = m_row else {
            return Err(DesktopError::Business(format!("Máquina no encontrada ({mid})")));
        };
        if status != "available" {
            let type_label = if mtype == "secadora" {
                "Secadora"
            } else {
                "Lavadora"
            };
            return Err(DesktopError::Business(format!(
                "La {type_label} {code} no está disponible (estatus: {status})"
            )));
        }
        let rental_id = format!("rent-{}", Uuid::new_v4());
        let end_date = (now + Duration::minutes(*dur)).to_rfc3339_opts(SecondsFormat::Millis, true);
        let rental_number = if items.len() == 1 {
            base_ticket_number.clone()
        } else {
            format!("{base_ticket_number}-{}", idx + 1)
        };
        prepared.push(PreparedMachine {
            machine_id: mid.clone(),
            duration_minutes: *dur,
            rental_amount: *amt,
            code,
            brand,
            machine_type: mtype,
            capacity_kg: cap_kg,
            location_in_store: loc,
            rental_id,
            rental_number,
            end_date,
        });
    }

    let customer_name = clean_opt(input.customer_name.as_deref())
        .unwrap_or_else(|| "Cliente en Local".to_string());
    let customer_phone = clean_opt(input.customer_phone.as_deref())
        .unwrap_or_else(|| "Mostrador".to_string());
    let payment_method =
        clean_opt(input.payment_method.as_deref()).unwrap_or_else(|| "cash".to_string());
    let is_paid_immediately = input.payment_status.as_deref() == Some("paid");
    let resolved_payment_status = if is_paid_immediately {
        "paid".to_string()
    } else {
        "pending".to_string()
    };

    let supplies = input.supplies.as_deref().unwrap_or(&[]);
    let supplies_amount: f64 = supplies.iter().map(|s| s.quantity * s.unit_price).sum();
    let total_rentals_amount: f64 = prepared.iter().map(|pm| pm.rental_amount).sum();
    let grand_total = total_rentals_amount + supplies_amount;
    let supplies_json_first = serde_json::to_string(
        &supplies
            .iter()
            .map(|s| {
                json!({
                    "supplyId": s.supply_id,
                    "description": s.description,
                    "quantity": s.quantity,
                    "unitPrice": s.unit_price,
                })
            })
            .collect::<Vec<_>>(),
    )?;

    let sale_num_opt = if !supplies.is_empty() {
        Some(next_consecutive_folio(
            &conn,
            &tenant_id,
            "laundry_supply_sales",
            "sale_number",
            "INS",
        )?)
    } else {
        None
    };

    let tx = conn.transaction()?;

    for (idx, pm) in prepared.iter().enumerate() {
        let row_sup_amt = if idx == 0 { supplies_amount } else { 0.0 };
        let row_total = pm.rental_amount + row_sup_amt;
        let row_paid = if is_paid_immediately { row_total } else { 0.0 };
        let type_label = if pm.machine_type == "secadora" {
            "Secadora"
        } else {
            "Lavadora"
        };
        let notes = format!(
            "Uso de {type_label} ({}) en sala (Ticket {base_ticket_number})",
            pm.code
        );
        let acc_json = if idx == 0 {
            supplies_json_first.as_str()
        } else {
            "[]"
        };

        tx.execute(
            "INSERT INTO laundry_rentals (
               id, tenant_id, rental_number, machine_id, service_mode,
               cycle_duration_minutes, cycles_count, customer_name, customer_phone,
               customer_address, customer_notes, start_date, end_date, period_type,
               rental_amount, deposit_amount, delivery_fee, supplies_amount, total_amount,
               paid_amount, payment_status, payment_method, rental_status,
               accessories_json, ticket_number, created_at, updated_at, version
             ) VALUES (
               ?1, ?2, ?3, ?4, 'in_store',
               ?5, 1, ?6, ?7,
               'En el Local', ?8, ?9, ?10, 'cycle',
               ?11, 0, 0, ?12, ?13,
               ?14, ?15, ?16, 'active',
               ?17, ?18, datetime('now','utc'), datetime('now','utc'), 1
             )",
            params![
                pm.rental_id,
                tenant_id,
                pm.rental_number,
                pm.machine_id,
                pm.duration_minutes,
                customer_name,
                customer_phone,
                notes,
                start_date,
                pm.end_date,
                pm.rental_amount,
                row_sup_amt,
                row_total,
                row_paid,
                resolved_payment_status,
                payment_method,
                acc_json,
                base_ticket_number,
            ],
        )?;

        tx.execute(
            "UPDATE laundry_machines
             SET status = 'rented',
                 current_cycle_ends_at = ?1,
                 current_customer_name = ?2,
                 current_rental_id = ?3,
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE tenant_id = ?4 AND id = ?5",
            params![pm.end_date, customer_name, pm.rental_id, tenant_id, pm.machine_id],
        )?;
    }

    if let Some(sale_num) = sale_num_opt {
        let sale_id = format!("ins-sale-{}", Uuid::new_v4());
        let sale_paid = if is_paid_immediately {
            supplies_amount
        } else {
            0.0
        };
        tx.execute(
            "INSERT INTO laundry_supply_sales (
               id, tenant_id, sale_number, customer_name, customer_phone,
               total_amount, paid_amount, payment_method, rental_id, notes,
               created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now','utc'), datetime('now','utc'))",
            params![
                sale_id,
                tenant_id,
                sale_num,
                customer_name,
                customer_phone,
                supplies_amount,
                sale_paid,
                payment_method,
                prepared[0].rental_id,
                format!("Insumos incluidos en ticket {base_ticket_number}"),
            ],
        )?;

        for it in supplies {
            let item_id = format!("item-{}", Uuid::new_v4());
            let qty = it.quantity;
            let price = it.unit_price;
            tx.execute(
                "INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item_id,
                    tenant_id,
                    sale_id,
                    it.supply_id,
                    it.description,
                    qty,
                    price,
                    qty * price,
                ],
            )?;
            tx.execute(
                "UPDATE laundry_supplies
                 SET stock = MAX(0, stock - ?1), updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![qty, tenant_id, it.supply_id],
            )?;
        }
    }

    let first_rental_id = prepared[0].rental_id.clone();
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CYCLE_START",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&first_rental_id),
        &format!("Ciclo en local iniciado: {base_ticket_number}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:startInStoreCycle",
        &first_rental_id,
        "UPDATE",
        json!({ "rentalId": first_rental_id, "ticketNumber": base_ticket_number }),
    );
    tx.commit()?;

    let mut max_ends_at = prepared[0].end_date.clone();
    for pm in &prepared {
        if pm.end_date > max_ends_at {
            max_ends_at = pm.end_date.clone();
        }
    }

    let rentals_out = prepared
        .into_iter()
        .map(|pm| LaundryStartInStoreCycleRentalItem {
            rental_id: pm.rental_id,
            rental_number: pm.rental_number,
            machine_id: pm.machine_id,
            machine_code: pm.code,
            machine_brand: pm.brand,
            machine_type: pm.machine_type,
            capacity_kg: pm.capacity_kg,
            location_in_store: pm.location_in_store,
            duration_minutes: pm.duration_minutes,
            rental_amount: pm.rental_amount,
            ends_at: pm.end_date,
        })
        .collect();

    Ok(LaundryStartInStoreCycleResult {
        ok: true,
        rental_id: first_rental_id,
        rental_number: base_ticket_number.clone(),
        ticket_number: base_ticket_number,
        ends_at: max_ends_at,
        total_amount: grand_total,
        payment_status: resolved_payment_status,
        rentals: rentals_out,
    })
}

pub fn finish_in_store_cycle(
    engine: &DesktopEngine,
    input: &FinishInStoreCycleParams,
) -> Result<LaundryOkResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let curr_rental_id: Option<Option<String>> = conn
        .query_row(
            "SELECT current_rental_id FROM laundry_machines WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.machine_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(curr_rid) = curr_rental_id else {
        return Err(DesktopError::Business("Máquina no encontrada".into()));
    };

    let target_rental_id = clean_opt(input.rental_id.as_deref()).or(curr_rid);

    let tx = conn.transaction()?;
    if let Some(ref rid) = target_rental_id {
        tx.execute(
            "UPDATE laundry_rentals
             SET rental_status = 'completed',
                 returned_date = datetime('now','utc'),
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, rid],
        )?;
    }

    tx.execute(
        "UPDATE laundry_machines
         SET status = 'available',
             current_cycle_ends_at = NULL,
             current_customer_name = NULL,
             current_rental_id = NULL,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.machine_id],
    )?;

    let entity_id = target_rental_id.as_deref().unwrap_or(&input.machine_id);
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CYCLE_FINISH",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(entity_id),
        &format!("Ciclo finalizado en máquina {}", input.machine_id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:finishInStoreCycle",
        entity_id,
        "UPDATE",
        json!({ "machineId": input.machine_id, "rentalId": target_rental_id }),
    );
    tx.commit()?;

    Ok(LaundryOkResult { ok: true })
}

// ============================================================================
// 9. CAJA DE TICKETS POR CÓDIGO DE BARRAS Y CANCELACIONES (7 funciones)
// ============================================================================

pub fn ticket_lookup(
    engine: &DesktopEngine,
    input: &TicketLookupParams,
) -> Result<Option<LaundryTicketLookupResult>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    lookup_ticket_conn(&conn, &tenant_id, &input.barcode)
}

pub fn tickets_payable_list(
    engine: &DesktopEngine,
    input: &ListPayableTicketsParams,
) -> Result<Vec<LaundryTicketLookupResult>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let filter = clean_opt(input.status_filter.as_deref())
        .unwrap_or_else(|| "pending_only".to_string());
    let q = input
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();
    let today_cond = if !input.all_dates.unwrap_or(false) {
        " AND date(created_at, 'localtime') >= date('now', 'localtime')"
    } else {
        ""
    };

    let mut all_codes = HashSet::new();
    let mut ordered_codes = Vec::new();
    let mut add_code = |c: String| {
        if !c.is_empty() && all_codes.insert(c.clone()) {
            ordered_codes.push(c);
        }
    };

    {
        let sql = format!(
            "SELECT COALESCE(ticket_number, rental_number) as code
             FROM laundry_rentals
             WHERE tenant_id = ?1 {today_cond}
             GROUP BY COALESCE(ticket_number, rental_number)
             ORDER BY MAX(created_at) DESC
             LIMIT 80"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| r.get::<_, String>(0))?;
        for r in rows {
            add_code(r?);
        }
    }

    {
        let sql = format!(
            "SELECT order_number
             FROM laundry_orders
             WHERE tenant_id = ?1 AND status != 'cancelled' {today_cond}
             ORDER BY created_at DESC
             LIMIT 50"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| r.get::<_, String>(0))?;
        for r in rows {
            add_code(r?);
        }
    }

    {
        let sql = format!(
            "SELECT sale_number
             FROM laundry_supply_sales
             WHERE tenant_id = ?1 AND rental_id IS NULL AND order_id IS NULL {today_cond}
             ORDER BY created_at DESC
             LIMIT 40"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![tenant_id], |r| r.get::<_, String>(0))?;
        for r in rows {
            add_code(r?);
        }
    }

    let mut tickets = Vec::new();
    for code in ordered_codes {
        let Some(info) = lookup_ticket_conn(&conn, &tenant_id, &code)? else {
            continue;
        };
        if filter == "pending_only" && info.payment_status == "paid" {
            continue;
        }
        if !q.is_empty() {
            let match_code = info.barcode.to_lowercase().contains(&q);
            let match_cust = info.customer_name.to_lowercase().contains(&q);
            let match_mach = info
                .machines
                .iter()
                .any(|m| m.code.to_lowercase().contains(&q));
            if !match_code && !match_cust && !match_mach {
                continue;
            }
        }
        tickets.push(info);
    }

    tickets.sort_by(|a, b| {
        let a_paid = a.payment_status == "paid";
        let b_paid = b.payment_status == "paid";
        match (a_paid, b_paid) {
            (false, true) => std::cmp::Ordering::Less,
            (true, false) => std::cmp::Ordering::Greater,
            _ => b.created_at.cmp(&a.created_at),
        }
    });

    Ok(tickets)
}

pub fn ticket_pay(
    engine: &DesktopEngine,
    input: &TicketPayParams,
) -> Result<LaundryTicketPayResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let current = lookup_ticket_conn(&conn, &tenant_id, &input.barcode)?.ok_or_else(|| {
        DesktopError::Business(format!(
            "No se encontró ningún ticket con el código de barras \"{}\"",
            input.barcode
        ))
    })?;

    let payment_method = if input.payment_method.trim().is_empty() {
        "cash".to_string()
    } else {
        input.payment_method.trim().to_string()
    };

    let extra_supplies = input.extra_supplies.as_deref().unwrap_or(&[]);
    let extra_sale_num = if !extra_supplies.is_empty() {
        Some(next_consecutive_folio(
            &conn,
            &tenant_id,
            "laundry_supply_sales",
            "sale_number",
            "INS",
        )?)
    } else {
        None
    };

    let tx = conn.transaction()?;

    let mut extra_total = 0.0;
    if !extra_supplies.is_empty() {
        for it in extra_supplies {
            extra_total += it.quantity * it.unit_price;
        }
        let sale_id = format!("ins-sale-{}", Uuid::new_v4());
        let sale_number = extra_sale_num.unwrap_or_else(|| format!("INS-{}", Uuid::new_v4()));
        let target_rental_id = current.machines.first().map(|m| m.rental_id.clone());
        let target_order_id = current.raw_order.as_ref().map(|o| o.id.clone());

        tx.execute(
            "INSERT INTO laundry_supply_sales (
               id, tenant_id, sale_number, customer_name, customer_phone,
               total_amount, paid_amount, payment_method, rental_id, order_id, notes,
               created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now','utc'), datetime('now','utc'))",
            params![
                sale_id,
                tenant_id,
                sale_number,
                current.customer_name,
                current.customer_phone,
                extra_total,
                extra_total,
                payment_method,
                target_rental_id,
                target_order_id,
                format!("Insumos agregados en Área de Cobro al liquidar ticket {}", current.barcode),
            ],
        )?;

        for it in extra_supplies {
            let item_id = format!("ins-item-{}", Uuid::new_v4());
            let qty = it.quantity;
            let price = it.unit_price;
            tx.execute(
                "INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    item_id,
                    tenant_id,
                    sale_id,
                    it.supply_id,
                    it.description,
                    qty,
                    price,
                    qty * price,
                ],
            )?;
            tx.execute(
                "UPDATE laundry_supplies
                 SET stock = MAX(0, stock - ?1), updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![qty, tenant_id, it.supply_id],
            )?;
        }

        if let Some(ref trid) = target_rental_id {
            tx.execute(
                "UPDATE laundry_rentals
                 SET supplies_amount = COALESCE(supplies_amount, 0) + ?1,
                     total_amount = total_amount + ?1,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![extra_total, tenant_id, trid],
            )?;
        } else if let Some(ref toid) = target_order_id {
            tx.execute(
                "UPDATE laundry_orders
                 SET total_amount = total_amount + ?1,
                     subtotal = subtotal + ?1,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![extra_total, tenant_id, toid],
            )?;
        }
    }

    let full_supplies_total = current.supplies_subtotal + extra_total;
    let full_grand_total = current.rentals_subtotal + current.services_subtotal + full_supplies_total;

    if current.ticket_type == "cycle" || current.ticket_type == "rental" {
        for (i, m) in current.machines.iter().enumerate() {
            if i == 0 {
                let first_row_total = m.rental_amount + full_supplies_total;
                tx.execute(
                    "UPDATE laundry_rentals
                     SET supplies_amount = ?1,
                         total_amount = MAX(total_amount, ?2),
                         paid_amount = MAX(total_amount, ?2),
                         payment_status = 'paid',
                         payment_method = ?3,
                         updated_at = datetime('now','utc'),
                         version = version + 1
                     WHERE tenant_id = ?4 AND id = ?5",
                    params![
                        full_supplies_total,
                        first_row_total,
                        payment_method,
                        tenant_id,
                        m.rental_id,
                    ],
                )?;
            } else {
                tx.execute(
                    "UPDATE laundry_rentals
                     SET paid_amount = total_amount,
                         payment_status = 'paid',
                         payment_method = ?1,
                         updated_at = datetime('now','utc'),
                         version = version + 1
                     WHERE tenant_id = ?2 AND id = ?3",
                    params![payment_method, tenant_id, m.rental_id],
                )?;
            }

            tx.execute(
                "UPDATE laundry_supply_sales
                 SET paid_amount = total_amount,
                     payment_method = ?1,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND rental_id = ?3",
                params![payment_method, tenant_id, m.rental_id],
            )?;
        }
    } else if current.ticket_type == "order" {
        if let Some(ref raw_ord) = current.raw_order {
            tx.execute(
                "UPDATE laundry_orders
                 SET total_amount = MAX(total_amount, ?1),
                     paid_amount = MAX(total_amount, ?1),
                     payment_status = 'paid',
                     payment_method = ?2,
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE tenant_id = ?3 AND id = ?4",
                params![full_grand_total, payment_method, tenant_id, raw_ord.id],
            )?;
            tx.execute(
                "UPDATE laundry_supply_sales
                 SET paid_amount = total_amount,
                     payment_method = ?1,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND order_id = ?3",
                params![payment_method, tenant_id, raw_ord.id],
            )?;
        }
    } else if current.ticket_type == "supply_sale" {
        if let Some(ref raw_sale) = current.raw_supply_sale {
            tx.execute(
                "UPDATE laundry_supply_sales
                 SET paid_amount = total_amount,
                     payment_method = ?1,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![payment_method, tenant_id, raw_sale.id],
            )?;
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TICKETS_PAY",
        "laundry",
        "INFO",
        Some("laundry"),
        Some(&current.barcode),
        &format!(
            "Ticket {} cobrado con {} (${:.2})",
            current.barcode, payment_method, full_grand_total
        ),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:ticketPay",
        &current.barcode,
        "UPDATE",
        json!({ "barcode": current.barcode, "paymentMethod": payment_method }),
    );
    tx.commit()?;

    let mut updated_ticket = lookup_ticket_conn(&conn, &tenant_id, &current.barcode)?
        .ok_or_else(|| DesktopError::Business("Error al recargar el ticket después del cobro".into()))?;
    updated_ticket.payment_status = "paid".to_string();
    updated_ticket.paid_amount = updated_ticket.total_amount;
    updated_ticket.balance_due = 0.0;

    Ok(LaundryTicketPayResult {
        ok: true,
        ticket: updated_ticket,
    })
}

pub fn ticket_cancel(
    engine: &DesktopEngine,
    input: &TicketCancelParams,
) -> Result<LaundryTicketCancelResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    ensure_laundry_cancellations_table_conn(&conn)?;

    let code = input.ticket_number.trim().to_ascii_uppercase();
    let workstation = resolve_hostname();
    let reason = input.reason.trim().to_string();
    let admin_user = if input.admin_user.trim().is_empty() {
        sess.username.clone()
    } else {
        input.admin_user.trim().to_string()
    };
    let admin_role = clean_opt(input.admin_role.as_deref())
        .unwrap_or_else(|| sess.role.clone());
    let actor_user_id = clean_opt(input.user_id.as_deref()).or_else(|| Some(sess.user_id.clone()));

    let mut rentals: Vec<(String, String, f64)> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, machine_id, IFNULL(total_amount, 0)
             FROM laundry_rentals
             WHERE tenant_id = ?1 AND (UPPER(COALESCE(ticket_number, '')) = ?2 OR UPPER(rental_number) = ?2)",
        )?;
        let rows = stmt.query_map(params![tenant_id, code], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
        for r in rows {
            rentals.push(r?);
        }
    }

    let order: Option<(String, f64)> = conn
        .query_row(
            "SELECT id, IFNULL(total_amount, 0)
             FROM laundry_orders
             WHERE tenant_id = ?1 AND UPPER(order_number) = ?2
             LIMIT 1",
            params![tenant_id, code],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let supply_sale: Option<(String, f64)> = conn
        .query_row(
            "SELECT id, IFNULL(total_amount, 0)
             FROM laundry_supply_sales
             WHERE tenant_id = ?1 AND UPPER(sale_number) = ?2
             LIMIT 1",
            params![tenant_id, code],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    if rentals.is_empty() && order.is_none() && supply_sale.is_none() {
        return Err(DesktopError::Business(format!(
            "No se encontró ningún ticket u orden con el folio \"{code}\"."
        )));
    }

    let mut total_cancelled_amount = 0.0;
    let mut machines_freed: Vec<String> = Vec::new();
    let mut machine_code_str = String::new();

    let tx = conn.transaction()?;

    if !rentals.is_empty() {
        let mut rental_ids = Vec::with_capacity(rentals.len());
        for (rid, mid, r_total) in &rentals {
            total_cancelled_amount += *r_total;
            rental_ids.push(rid.clone());

            let m_code_opt: Option<String> = tx
                .query_row(
                    "SELECT code FROM laundry_machines WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, mid],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(mcode) = m_code_opt {
                machines_freed.push(mcode);
                tx.execute(
                    "UPDATE laundry_machines
                     SET status = 'available',
                         current_rental_id = NULL,
                         current_cycle_ends_at = NULL,
                         current_customer_name = NULL,
                         updated_at = datetime('now','utc')
                     WHERE tenant_id = ?1 AND id = ?2",
                    params![tenant_id, mid],
                )?;
            }

            tx.execute(
                "UPDATE laundry_rentals
                 SET rental_status = 'cancelled', updated_at = datetime('now','utc')
                 WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, rid],
            )?;
        }

        let placeholders = (0..rental_ids.len())
            .map(|i| format!("?{}", i + 2))
            .collect::<Vec<_>>()
            .join(", ");
        let attached_sql = format!(
            "SELECT id FROM laundry_supply_sales WHERE tenant_id = ?1 AND rental_id IN ({placeholders})"
        );
        let mut a_args: Vec<rusqlite::types::Value> =
            vec![rusqlite::types::Value::Text(tenant_id.clone())];
        for rid in &rental_ids {
            a_args.push(rusqlite::types::Value::Text(rid.clone()));
        }
        let mut attached_sale_ids = Vec::new();
        {
            let mut stmt = tx.prepare(&attached_sql)?;
            let rows = stmt.query_map(rusqlite::params_from_iter(a_args), |r| r.get::<_, String>(0))?;
            for r in rows {
                attached_sale_ids.push(r?);
            }
        }

        for sid in attached_sale_ids {
            let mut s_items: Vec<(String, f64)> = Vec::new();
            {
                let mut stmt = tx.prepare(
                    "SELECT supply_id, quantity FROM laundry_supply_sale_items WHERE tenant_id = ?1 AND sale_id = ?2",
                )?;
                let rows = stmt.query_map(params![tenant_id, sid], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })?;
                for r in rows {
                    s_items.push(r?);
                }
            }
            for (sup_id, qty) in s_items {
                tx.execute(
                    "UPDATE laundry_supplies SET stock = stock + ?1, updated_at = datetime('now','utc') WHERE tenant_id = ?2 AND id = ?3",
                    params![qty, tenant_id, sup_id],
                )?;
            }
            tx.execute(
                "DELETE FROM laundry_supply_sale_items WHERE tenant_id = ?1 AND sale_id = ?2",
                params![tenant_id, sid],
            )?;
            tx.execute(
                "DELETE FROM laundry_supply_sales WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, sid],
            )?;
        }

        machine_code_str = if machines_freed.is_empty() {
            "Sala de Máquinas".to_string()
        } else {
            machines_freed.join(", ")
        };
    }

    if let Some((oid, o_total)) = order {
        total_cancelled_amount += o_total;
        tx.execute(
            "UPDATE laundry_orders SET status = 'cancelled', updated_at = datetime('now','utc') WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, oid],
        )?;
        machine_code_str = "Recepción / Mostrador".to_string();
    }

    if let Some((sid, s_total)) = supply_sale {
        total_cancelled_amount += s_total;
        let mut s_items: Vec<(String, f64)> = Vec::new();
        {
            let mut stmt = tx.prepare(
                "SELECT supply_id, quantity FROM laundry_supply_sale_items WHERE tenant_id = ?1 AND sale_id = ?2",
            )?;
            let rows = stmt.query_map(params![tenant_id, sid], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
            for r in rows {
                s_items.push(r?);
            }
        }
        for (sup_id, qty) in s_items {
            tx.execute(
                "UPDATE laundry_supplies SET stock = stock + ?1, updated_at = datetime('now','utc') WHERE tenant_id = ?2 AND id = ?3",
                params![qty, tenant_id, sup_id],
            )?;
        }
        tx.execute(
            "DELETE FROM laundry_supply_sale_items WHERE tenant_id = ?1 AND sale_id = ?2",
            params![tenant_id, sid],
        )?;
        tx.execute(
            "DELETE FROM laundry_supply_sales WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, sid],
        )?;
        machine_code_str = "Caja de Insumos".to_string();
    }

    let cancel_id = Uuid::new_v4().to_string();
    let final_machine_code = if machine_code_str.is_empty() {
        "N/A".to_string()
    } else {
        machine_code_str.clone()
    };

    tx.execute(
        "INSERT INTO laundry_cancellations (
           id, tenant_id, ticket_number, cancellation_type, concept, amount,
           machine_code, workstation_id, user_id, username, reason, created_at
         ) VALUES (?1, ?2, ?3, 'ticket', ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now','utc'))",
        params![
            cancel_id,
            tenant_id,
            code,
            format!("Cancelación completa de ticket {code}"),
            total_cancelled_amount,
            final_machine_code,
            workstation,
            actor_user_id,
            admin_user,
            reason,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        actor_user_id.as_deref(),
        &admin_user,
        &admin_role,
        "LAUNDRY_TICKET_CANCELLED",
        "laundry",
        "WARN",
        Some("laundry_ticket"),
        Some(&code),
        &format!(
            "Ticket {code} anulado por administrador {admin_user}. Identificador de equipo: {final_machine_code} (Estación: {workstation}). Monto anulado: ${total_cancelled_amount:.2}. Motivo: {reason}"
        ),
        Some(json!({
            "ticketNumber": code,
            "machineCode": final_machine_code,
            "workstation": workstation,
            "amount": total_cancelled_amount,
            "reason": reason,
            "machinesFreed": machines_freed,
        })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:ticketCancel",
        &code,
        "UPDATE",
        json!({ "ticketNumber": code, "cancelledAmount": total_cancelled_amount }),
    );
    tx.commit()?;

    Ok(LaundryTicketCancelResult {
        ok: true,
        message: format!(
            "Ticket {code} cancelado exitosamente. Se liberaron las máquinas y quedó registrado para el arqueo."
        ),
        cancelled_amount: total_cancelled_amount,
        machines_freed,
    })
}

pub fn item_cancel(
    engine: &DesktopEngine,
    input: &ItemCancelParams,
) -> Result<LaundryItemCancelResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    ensure_laundry_cancellations_table_conn(&conn)?;

    let code = input.ticket_barcode.trim().to_ascii_uppercase();
    let workstation = resolve_hostname();
    let reason = input.reason.trim().to_string();
    let admin_user = if input.admin_user.trim().is_empty() {
        sess.username.clone()
    } else {
        input.admin_user.trim().to_string()
    };
    let admin_role = clean_opt(input.admin_role.as_deref())
        .unwrap_or_else(|| sess.role.clone());
    let actor_user_id = clean_opt(input.user_id.as_deref()).or_else(|| Some(sess.user_id.clone()));

    let mut cancelled_amount = 0.0;
    let mut concept = String::new();
    let mut machine_code_str = String::new();

    let tx = conn.transaction()?;

    match input.item_type.as_str() {
        "order_item" => {
            let item: Option<(String, String, f64, f64)> = tx
                .query_row(
                    "SELECT order_id, description, quantity, IFNULL(subtotal, 0)
                     FROM laundry_order_items
                     WHERE tenant_id = ?1 AND id = ?2
                     LIMIT 1",
                    params![tenant_id, input.item_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?;
            let Some((order_id, description, quantity, subtotal)) = item else {
                return Err(DesktopError::Business(
                    "No se encontró el renglón de orden especificado.".into(),
                ));
            };
            cancelled_amount = subtotal;
            concept = format!("Eliminación de partida: {description} ({quantity}x)");
            machine_code_str = "Recepción / Mostrador".to_string();

            tx.execute(
                "UPDATE laundry_orders
                 SET subtotal = MAX(0, subtotal - ?1),
                     total_amount = MAX(0, total_amount - ?1),
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![cancelled_amount, tenant_id, order_id],
            )?;
            tx.execute(
                "DELETE FROM laundry_order_items WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, input.item_id],
            )?;
        }
        "supply_item" => {
            let item: Option<(String, String, String, f64, f64)> = tx
                .query_row(
                    "SELECT sale_id, supply_id, description, quantity, IFNULL(subtotal, 0)
                     FROM laundry_supply_sale_items
                     WHERE tenant_id = ?1 AND id = ?2
                     LIMIT 1",
                    params![tenant_id, input.item_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                )
                .optional()?;
            let Some((sale_id, supply_id, description, quantity, subtotal)) = item else {
                return Err(DesktopError::Business(
                    "No se encontró el insumo en el ticket.".into(),
                ));
            };
            cancelled_amount = subtotal;
            concept = format!("Eliminación de insumo: {description} ({quantity}x)");

            tx.execute(
                "UPDATE laundry_supplies
                 SET stock = stock + ?1, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![quantity, tenant_id, supply_id],
            )?;
            tx.execute(
                "UPDATE laundry_supply_sales
                 SET total_amount = MAX(0, total_amount - ?1), updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![cancelled_amount, tenant_id, sale_id],
            )?;
            tx.execute(
                "DELETE FROM laundry_supply_sale_items WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, input.item_id],
            )?;

            let linked_rental: Option<Option<String>> = tx
                .query_row(
                    "SELECT rental_id FROM laundry_supply_sales WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, sale_id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(Some(rid)) = linked_rental {
                let mcode: Option<String> = tx
                    .query_row(
                        "SELECT m.code
                         FROM laundry_rentals r
                         JOIN laundry_machines m ON m.id = r.machine_id AND m.tenant_id = r.tenant_id
                         WHERE r.tenant_id = ?1 AND r.id = ?2
                         LIMIT 1",
                        params![tenant_id, rid],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(mc) = mcode {
                    machine_code_str = mc;
                }
            }
        }
        "machine_item" => {
            let rental: Option<(String, String, f64)> = tx
                .query_row(
                    "SELECT id, machine_id, IFNULL(total_amount, 0)
                     FROM laundry_rentals
                     WHERE tenant_id = ?1 AND id = ?2
                     LIMIT 1",
                    params![tenant_id, input.item_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((rental_id, machine_id, r_total)) = rental else {
                return Err(DesktopError::Business(
                    "No se encontró la renta de máquina a retirar.".into(),
                ));
            };
            cancelled_amount = r_total;
            machine_code_str = tx
                .query_row(
                    "SELECT code FROM laundry_machines WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, machine_id],
                    |r| r.get(0),
                )
                .optional()?
                .unwrap_or_default();
            concept = format!("Retiro de máquina {machine_code_str} del ticket {code}");

            tx.execute(
                "UPDATE laundry_machines
                 SET status = 'available',
                     current_rental_id = NULL,
                     current_cycle_ends_at = NULL,
                     current_customer_name = NULL,
                     updated_at = datetime('now','utc')
                 WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, machine_id],
            )?;
            tx.execute(
                "UPDATE laundry_rentals
                 SET rental_status = 'cancelled', updated_at = datetime('now','utc')
                 WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, rental_id],
            )?;
        }
        other => {
            return Err(DesktopError::Business(format!(
                "Tipo de partida inválido: {other}"
            )));
        }
    }

    let cancel_id = Uuid::new_v4().to_string();
    let final_machine_code = if machine_code_str.is_empty() {
        "N/A".to_string()
    } else {
        machine_code_str
    };

    tx.execute(
        "INSERT INTO laundry_cancellations (
           id, tenant_id, ticket_number, cancellation_type, item_id, concept, amount,
           machine_code, workstation_id, user_id, username, reason, created_at
         ) VALUES (?1, ?2, ?3, 'item', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now','utc'))",
        params![
            cancel_id,
            tenant_id,
            code,
            input.item_id,
            concept,
            cancelled_amount,
            final_machine_code,
            workstation,
            actor_user_id,
            admin_user,
            reason,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        actor_user_id.as_deref(),
        &admin_user,
        &admin_role,
        "LAUNDRY_ITEM_CANCELLED",
        "laundry",
        "WARN",
        Some("laundry_item"),
        Some(&input.item_id),
        &format!(
            "Partida eliminada de ticket {code} (${cancelled_amount:.2}): {concept}. Identificador de equipo: {final_machine_code} (Estación: {workstation}). Motivo: {reason}"
        ),
        Some(json!({
            "ticketNumber": code,
            "itemId": input.item_id,
            "itemType": input.item_type,
            "machineCode": final_machine_code,
            "workstation": workstation,
            "amount": cancelled_amount,
            "concept": concept,
            "reason": reason,
        })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:itemCancel",
        &input.item_id,
        "UPDATE",
        json!({ "ticketBarcode": code, "itemId": input.item_id, "cancelledAmount": cancelled_amount }),
    );
    tx.commit()?;

    Ok(LaundryItemCancelResult {
        ok: true,
        message: format!(
            "Partida eliminada exitosamente (${cancelled_amount:.2}). Se registró en la auditoría para el arqueo."
        ),
        cancelled_amount,
    })
}

pub fn cancellations_list(
    engine: &DesktopEngine,
    input: &ListCancellationsParams,
) -> Result<Vec<LaundryCancellation>, DesktopError> {
    let _ = require_permission(engine, "laundry.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    ensure_laundry_cancellations_table_conn(&conn)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];

    if let Some(shift_iso) = clean_opt(input.shift_start_iso.as_deref()) {
        args.push(rusqlite::types::Value::Text(shift_iso));
        where_parts.push(format!("created_at >= ?{}", args.len()));
    } else if input.today_only != Some(false) {
        where_parts.push("date(created_at, 'localtime') >= date('now', 'localtime')".to_string());
    }

    let sql = format!(
        "SELECT id, tenant_id, ticket_number, cancellation_type, item_id, concept, amount,
                machine_id, machine_code, workstation_id, user_id, username, reason, created_at
         FROM laundry_cancellations
         WHERE {}
         ORDER BY created_at DESC",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(LaundryCancellation {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            ticket_number: r.get(2)?,
            cancellation_type: r.get(3)?,
            item_id: r.get(4)?,
            concept: r.get(5)?,
            amount: r.get(6)?,
            machine_id: r.get(7)?,
            machine_code: r.get(8)?,
            workstation_id: r.get(9)?,
            user_id: r.get(10)?,
            username: r.get(11)?,
            reason: r.get(12)?,
            created_at: r.get(13)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn ticket_update_payment_method(
    engine: &DesktopEngine,
    input: &TicketUpdatePaymentMethodParams,
) -> Result<LaundryTicketUpdatePaymentMethodResult, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let code = input.ticket_barcode.trim().to_ascii_uppercase();
    let new_method = input.new_payment_method.trim().to_string();
    let workstation = resolve_hostname();
    let reason = clean_opt(input.reason.as_deref()).unwrap_or_else(|| "Ajuste de caja".to_string());
    let admin_user = if input.admin_user.trim().is_empty() {
        sess.username.clone()
    } else {
        input.admin_user.trim().to_string()
    };
    let admin_role = clean_opt(input.admin_role.as_deref())
        .unwrap_or_else(|| sess.role.clone());
    let actor_user_id = clean_opt(input.user_id.as_deref()).or_else(|| Some(sess.user_id.clone()));

    let current_ticket = lookup_ticket_conn(&conn, &tenant_id, &code)?.ok_or_else(|| {
        DesktopError::Business(format!("No se encontró el ticket \"{code}\"."))
    })?;

    let prev_method = if current_ticket.payment_method.trim().is_empty() {
        "cash".to_string()
    } else {
        current_ticket.payment_method.clone()
    };
    let machine_code_str = current_ticket
        .machines
        .iter()
        .map(|m| m.code.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let machine_code_label = if machine_code_str.is_empty() {
        "N/A".to_string()
    } else {
        machine_code_str
    };

    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE laundry_rentals
         SET payment_method = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND (UPPER(COALESCE(ticket_number, '')) = ?3 OR UPPER(rental_number) = ?3)",
        params![new_method, tenant_id, code],
    )?;

    tx.execute(
        "UPDATE laundry_orders
         SET payment_method = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND UPPER(order_number) = ?3",
        params![new_method, tenant_id, code],
    )?;

    tx.execute(
        "UPDATE laundry_supply_sales
         SET payment_method = ?1, updated_at = datetime('now','utc')
         WHERE tenant_id = ?2 AND UPPER(sale_number) = ?3",
        params![new_method, tenant_id, code],
    )?;

    if !current_ticket.machines.is_empty() {
        let placeholders = (0..current_ticket.machines.len())
            .map(|i| format!("?{}", i + 3))
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "UPDATE laundry_supply_sales
             SET payment_method = ?1, updated_at = datetime('now','utc')
             WHERE tenant_id = ?2 AND rental_id IN ({placeholders})"
        );
        let mut args: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(new_method.clone()),
            rusqlite::types::Value::Text(tenant_id.clone()),
        ];
        for m in &current_ticket.machines {
            args.push(rusqlite::types::Value::Text(m.rental_id.clone()));
        }
        tx.execute(&sql, rusqlite::params_from_iter(args))?;
    }

    if let Some(ref raw_ord) = current_ticket.raw_order {
        tx.execute(
            "UPDATE laundry_supply_sales
             SET payment_method = ?1, updated_at = datetime('now','utc')
             WHERE tenant_id = ?2 AND order_id = ?3",
            params![new_method, tenant_id, raw_ord.id],
        )?;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        actor_user_id.as_deref(),
        &admin_user,
        &admin_role,
        "LAUNDRY_PAYMENT_METHOD_CHANGED",
        "laundry",
        "INFO",
        Some("laundry_ticket"),
        Some(&code),
        &format!(
            "Método de pago de ticket {code} cambiado de {} a {} por admin {admin_user}. Equipo: {machine_code_label} (Estación: {workstation}). Motivo: {reason}",
            prev_method.to_ascii_uppercase(),
            new_method.to_ascii_uppercase()
        ),
        Some(json!({
            "ticketNumber": code,
            "previousPaymentMethod": prev_method,
            "newPaymentMethod": new_method,
            "machineCode": machine_code_label,
            "workstation": workstation,
            "reason": reason,
        })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "laundry:ticketUpdatePaymentMethod",
        &code,
        "UPDATE",
        json!({ "ticketBarcode": code, "newPaymentMethod": new_method }),
    );
    tx.commit()?;

    let updated = lookup_ticket_conn(&conn, &tenant_id, &code)?.ok_or_else(|| {
        DesktopError::Business("Error al recargar el ticket después de actualizar el método de pago.".into())
    })?;

    Ok(LaundryTicketUpdatePaymentMethodResult {
        ok: true,
        message: format!(
            "Método de pago actualizado a {} exitosamente.",
            new_method.to_ascii_uppercase()
        ),
        ticket: updated,
    })
}
