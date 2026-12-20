use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use uuid::Uuid;

// ============================================================================
// Helpers de redondeo, normalización y deserialización tolerante
// ============================================================================

fn round1(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 10.0).round() / 10.0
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

fn clean_str_opt(v: Option<String>) -> Option<String> {
    v.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    })
}

fn de_f64_or_zero<'de, D>(deserializer: D) -> Result<f64, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<f64>::deserialize(deserializer)?.unwrap_or(0.0))
}

fn de_string_or_empty<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(deserializer)?.unwrap_or_default())
}

fn push_sql_text(args: &mut Vec<SqlValue>, val: impl Into<String>) -> usize {
    args.push(SqlValue::Text(val.into()));
    args.len()
}

fn push_sql_int(args: &mut Vec<SqlValue>, val: i64) -> usize {
    args.push(SqlValue::Integer(val));
    args.len()
}

fn is_check_constraint_err(err: &rusqlite::Error) -> bool {
    let msg = err.to_string().to_ascii_lowercase();
    msg.contains("check constraint")
}

fn now_iso_utc() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn strip_accents_lower(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.trim().chars() {
        let mapped = match ch {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' | 'Á' | 'À' | 'Ä' | 'Â' | 'Ã' | 'Å' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'Ó' | 'Ò' | 'Ö' | 'Ô' | 'Õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            'ç' | 'Ç' => 'c',
            other => {
                for lc in other.to_lowercase() {
                    out.push(lc);
                }
                continue;
            }
        };
        out.push(mapped);
    }
    out
}

// ============================================================================
// Tipos de Contrato (camelCase idéntico a production.contract.ts)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OkResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrdersListParams {
    pub tenant_id: Option<String>,
    pub customer_id: Option<String>,
    pub schedule_id: Option<String>,
    pub status: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionOrderItemInput {
    pub line_number: Option<i64>,
    pub product_id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub marca: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub modelo: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub estilo: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub color: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub material_corte: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub material_forro: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub material_suela: String,
    pub horma: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub corrida: String,
    #[serde(default)]
    pub lotes_count: f64,
    #[serde(default)]
    pub tallas: HashMap<String, f64>,
    pub unit_price: Option<f64>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionOrderInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub order_folio: Option<String>,
    pub customer_id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub customer_name: String,
    pub customer_city: Option<String>,
    pub customer_phone: Option<String>,
    pub schedule_id: Option<String>,
    pub priority: Option<String>,
    pub status: Option<String>,
    pub promised_date: Option<String>,
    pub notes: Option<String>,
    pub generate_cards: Option<bool>,
    #[serde(default)]
    pub items: Vec<ProductionOrderItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrderStatusParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionOrderItemRow {
    pub id: String,
    pub tenant_id: String,
    pub production_order_id: String,
    pub line_number: i64,
    pub product_id: Option<String>,
    pub marca: String,
    pub modelo: String,
    pub estilo: String,
    pub color: String,
    pub material_corte: String,
    pub material_forro: String,
    pub material_suela: String,
    pub horma: Option<String>,
    pub corrida: String,
    pub lotes_count: i64,
    pub tallas_json: String,
    pub tallas: HashMap<String, f64>,
    pub pairs_per_lote: i64,
    pub total_pairs: i64,
    pub unit_price: f64,
    pub subtotal: f64,
    pub notes: Option<String>,
    pub card_folio: Option<String>,
    pub card_id: Option<String>,
    pub card_stage: Option<String>,
    pub item_schedule_id: Option<String>,
    pub item_week_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionOrderRow {
    pub id: String,
    pub tenant_id: String,
    pub order_folio: String,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_city: Option<String>,
    pub customer_phone: Option<String>,
    pub schedule_id: Option<String>,
    pub schedule_code: Option<String>,
    pub schedule_label: Option<String>,
    pub priority: String,
    pub status: String,
    pub total_lotes: i64,
    pub total_pairs: i64,
    pub total_amount: f64,
    pub promised_date: Option<String>,
    pub notes: Option<String>,
    pub cards_count: usize,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionOrderDetail {
    #[serde(flatten)]
    pub order: ProductionOrderRow,
    pub items: Vec<ProductionOrderItemRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulesListParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub year: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionScheduleInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub week_code: String,
    #[serde(default)]
    pub year: i64,
    #[serde(default)]
    pub week_number: i64,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub label: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub start_date: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub end_date: String,
    #[serde(default)]
    pub capacity_pairs: i64,
    pub status: Option<String>,
    pub supervisor_name: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionScheduleRow {
    pub id: String,
    pub tenant_id: String,
    pub week_code: String,
    pub year: i64,
    pub week_number: i64,
    pub label: String,
    pub start_date: String,
    pub end_date: String,
    pub capacity_pairs: i64,
    pub scheduled_pairs: i64,
    pub completed_pairs: i64,
    pub orders_count: i64,
    pub cards_count: i64,
    pub status: String,
    pub supervisor_name: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionCustomerBreakdownItem {
    pub order_id: String,
    pub order_folio: String,
    pub order_item_id: String,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_city: Option<String>,
    pub lotes_count: i64,
    pub tallas: HashMap<String, f64>,
    pub total_pairs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionWorkOrderSourceOrder {
    pub order_id: String,
    pub order_folio: String,
    pub customer_name: String,
    pub total_pairs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionWorkOrderRow {
    pub id: String,
    pub tenant_id: String,
    pub work_order_folio: String,
    pub schedule_id: String,
    pub week_code: String,
    pub week_label: String,
    pub title: String,
    pub status: String,
    pub customers_count: i64,
    pub customers_summary: String,
    pub source_orders_json: String,
    pub source_orders: Vec<ProductionWorkOrderSourceOrder>,
    pub models_count: i64,
    pub cards_count: i64,
    pub total_lotes: i64,
    pub total_pairs: i64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub cards: Vec<ProductionCardRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionCardRow {
    pub id: String,
    pub tenant_id: String,
    pub folio: String,
    pub barcode: String,
    pub schedule_id: String,
    pub week_code: String,
    pub week_label: String,
    pub week_start_date: String,
    pub week_end_date: String,
    pub work_order_id: Option<String>,
    pub work_order_folio: Option<String>,
    pub production_order_id: String,
    pub order_folio: String,
    pub order_item_id: String,
    pub model_key: Option<String>,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_city: Option<String>,
    pub customers_breakdown_json: String,
    pub customers_breakdown: Vec<ProductionCustomerBreakdownItem>,
    pub source_orders_folios: Option<String>,
    pub priority: String,
    pub marca: String,
    pub modelo: String,
    pub estilo: String,
    pub color: String,
    pub material_corte: String,
    pub material_forro: String,
    pub material_suela: String,
    pub horma: Option<String>,
    pub corrida: String,
    pub lotes_count: i64,
    pub tallas_json: String,
    pub tallas: HashMap<String, f64>,
    pub total_pairs: i64,
    pub current_stage: String,
    pub stage_history_json: String,
    pub printed_count: i64,
    pub last_printed_at: Option<String>,
    pub promised_date: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionScheduleDetail {
    #[serde(flatten)]
    pub schedule: ProductionScheduleRow,
    pub orders: Vec<ProductionOrderDetail>,
    pub work_orders: Vec<ProductionWorkOrderRow>,
    pub cards: Vec<ProductionCardRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignOrdersToScheduleParams {
    pub tenant_id: Option<String>,
    pub schedule_id: String,
    pub order_ids: Option<Vec<String>>,
    pub item_ids: Option<Vec<String>>,
    pub work_order_title: Option<String>,
    pub notes: Option<String>,
    pub item_notes: Option<HashMap<String, String>>,
    pub generate_cards: Option<bool>,
    pub manual_card_folios: Option<HashMap<String, String>>,
    pub manual_card_folio: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkOrdersListParams {
    pub tenant_id: Option<String>,
    pub schedule_id: Option<String>,
    pub q: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardsListParams {
    pub tenant_id: Option<String>,
    pub schedule_id: Option<String>,
    pub work_order_id: Option<String>,
    pub order_id: Option<String>,
    pub stage: Option<String>,
    pub order_by: Option<String>,
    pub q: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCardStageParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub stage: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCardSpecsParams {
    pub tenant_id: Option<String>,
    pub card_id: String,
    pub modelo: Option<String>,
    pub material_corte: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCardSpecsResult {
    pub card: ProductionCardRow,
    pub updated_order_item: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardsMarkPrintedParams {
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub card_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardsMarkPrintedResult {
    pub ok: bool,
    pub count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsParams {
    pub tenant_id: Option<String>,
    pub schedule_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StageCountPair {
    pub cards: i64,
    pub pairs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionStatsSummary {
    pub pending_orders_count: i64,
    pub pending_pairs_total: i64,
    pub active_schedules_count: i64,
    pub work_orders_count: i64,
    pub scheduled_pairs_this_week: i64,
    pub total_cards_active: i64,
    pub cards_completed_count: i64,
    pub low_stock_materials_count: i64,
    pub shortage_materials_count: usize,
    pub by_stage: HashMap<String, StageCountPair>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialSuppliersListParams {
    pub tenant_id: Option<String>,
    pub q: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionMaterialSupplierInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub name: String,
    pub specialty: Option<String>,
    pub contact_name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub lead_time_days: Option<i64>,
    pub payment_terms: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialSupplierRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub specialty: String,
    pub contact_name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub lead_time_days: i64,
    pub payment_terms: Option<String>,
    pub notes: Option<String>,
    pub is_active: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialsListParams {
    pub tenant_id: Option<String>,
    pub category: Option<String>,
    pub q: Option<String>,
    pub only_low_stock: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionMaterialInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub name: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub category: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub unit: String,
    pub color: Option<String>,
    pub size_range: Option<String>,
    pub stock_on_hand: Option<f64>,
    pub min_stock: Option<f64>,
    pub reorder_point: Option<f64>,
    pub cost_unit: Option<f64>,
    pub yield_per_pair: Option<f64>,
    pub default_supplier_id: Option<String>,
    pub warehouse_location: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdjustMaterialStockParams {
    pub tenant_id: Option<String>,
    pub id: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub delta: f64,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub color: Option<String>,
    pub size_range: Option<String>,
    pub stock_on_hand: f64,
    pub stock_reserved: f64,
    pub stock_available: f64,
    pub min_stock: f64,
    pub reorder_point: f64,
    pub cost_unit: f64,
    pub yield_per_pair: f64,
    pub default_supplier_id: Option<String>,
    pub default_supplier_name: Option<String>,
    pub default_supplier_phone: Option<String>,
    pub warehouse_location: Option<String>,
    pub notes: Option<String>,
    pub is_active: i64,
    pub is_low_stock: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialPurchasesListParams {
    pub tenant_id: Option<String>,
    pub supplier_id: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMaterialPurchaseItemInput {
    pub material_id: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub quantity_ordered: f64,
    pub unit_cost: Option<f64>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionMaterialPurchaseInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub supplier_id: String,
    pub schedule_id: Option<String>,
    pub expected_date: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub items: Vec<SaveMaterialPurchaseItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveMaterialPurchaseItemInput {
    pub item_id: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub quantity_to_receive: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveMaterialPurchaseParams {
    pub tenant_id: Option<String>,
    pub id: String,
    pub received_by: Option<String>,
    pub items: Option<Vec<ReceiveMaterialPurchaseItemInput>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialPurchaseItemRow {
    pub id: String,
    pub tenant_id: String,
    pub purchase_id: String,
    pub material_id: String,
    pub material_code: String,
    pub material_name: String,
    pub category: String,
    pub unit: String,
    pub quantity_ordered: f64,
    pub quantity_received: f64,
    pub unit_cost: f64,
    pub line_total: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialPurchaseRow {
    pub id: String,
    pub tenant_id: String,
    pub po_folio: String,
    pub supplier_id: String,
    pub supplier_name: String,
    pub supplier_phone: Option<String>,
    pub schedule_id: Option<String>,
    pub week_code: Option<String>,
    pub status: String,
    pub subtotal: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub expected_date: Option<String>,
    pub received_at: Option<String>,
    pub received_by: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub items: Vec<ProductionMaterialPurchaseItemRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialRequirementsParams {
    pub tenant_id: Option<String>,
    pub schedule_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialRequirementItem {
    pub material_id: Option<String>,
    pub material_code: String,
    pub material_name: String,
    pub category: String,
    pub unit: String,
    pub yield_per_pair: f64,
    pub total_pairs_demanding: i64,
    pub required_qty: f64,
    pub stock_on_hand: f64,
    pub pending_ordered_qty: f64,
    pub shortage_qty: f64,
    pub suggested_order_qty: f64,
    pub estimated_purchase_cost: f64,
    pub cost_unit: f64,
    pub status: String,
    pub default_supplier_id: Option<String>,
    pub default_supplier_name: Option<String>,
    pub default_supplier_phone: Option<String>,
    pub demanded_by_models: Vec<String>,
    pub demanded_by_orders: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialRequirementsReport {
    pub schedule_id: Option<String>,
    pub week_code: Option<String>,
    pub week_label: Option<String>,
    pub total_pairs_analyzed: i64,
    pub total_requirements_count: usize,
    pub shortages_count: usize,
    pub total_estimated_purchase_cost: f64,
    pub items: Vec<ProductionMaterialRequirementItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialDispatchesListParams {
    pub tenant_id: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDispatchItemInput {
    pub material_id: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub quantity: f64,
    pub unit_cost: Option<f64>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProductionMaterialDispatchInput {
    pub tenant_id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub destination_area: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub reason: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub justification: String,
    pub requested_by: Option<String>,
    pub dispatched_by: Option<String>,
    pub schedule_id: Option<String>,
    pub work_order_folio: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub items: Vec<CreateDispatchItemInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialDispatchItemRow {
    pub id: String,
    pub tenant_id: String,
    pub dispatch_id: String,
    pub material_id: String,
    pub material_code: String,
    pub material_name: String,
    pub category: String,
    pub unit: String,
    pub quantity: f64,
    pub unit_cost: f64,
    pub line_total: f64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMaterialDispatchRow {
    pub id: String,
    pub tenant_id: String,
    pub dispatch_folio: String,
    pub destination_area: String,
    pub reason: String,
    pub justification: String,
    pub requested_by: Option<String>,
    pub dispatched_by: Option<String>,
    pub schedule_id: Option<String>,
    pub work_order_folio: Option<String>,
    pub total_items: i64,
    pub total_quantity: f64,
    pub total_cost: f64,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub items: Vec<ProductionMaterialDispatchItemRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupplierInvoicesListParams {
    pub tenant_id: Option<String>,
    pub q: Option<String>,
    pub method: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionSupplierInvoiceRow {
    pub id: String,
    pub tenant_id: String,
    pub entry_num: Option<i64>,
    pub receptor: Option<String>,
    pub method: String,
    pub status: String,
    pub invoice_date: String,
    pub supplier_name: String,
    pub legal_name: Option<String>,
    pub folio: Option<String>,
    pub format: Option<String>,
    pub purchase_order_num: Option<String>,
    pub description: String,
    pub quantity: f64,
    pub unit: Option<String>,
    pub unit_cost: f64,
    pub subtotal: f64,
    pub tax_percent: f64,
    pub tax_amount: f64,
    pub total_amount: f64,
    pub paid_amount: f64,
    pub balance_due: f64,
    pub observations: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionSupplierInvoicesResult {
    pub rows: Vec<ProductionSupplierInvoiceRow>,
    pub total: i64,
    pub total_amount: f64,
    pub total_invoiced: f64,
    pub total_remision: f64,
    pub total_paid: f64,
    pub total_balance: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionSupplierInvoiceInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub entry_num: Option<i64>,
    pub receptor: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub method: String,
    pub status: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub invoice_date: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub supplier_name: String,
    pub legal_name: Option<String>,
    pub folio: Option<String>,
    pub format: Option<String>,
    pub purchase_order_num: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub description: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub quantity: f64,
    pub unit: Option<String>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub unit_cost: f64,
    pub subtotal: Option<f64>,
    pub tax_percent: Option<f64>,
    pub tax_amount: Option<f64>,
    pub total_amount: Option<f64>,
    pub paid_amount: Option<f64>,
    pub balance_due: Option<f64>,
    pub observations: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterSupplierInvoicePaymentParams {
    pub tenant_id: Option<String>,
    pub invoice_id: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub amount: f64,
    pub paid_at: Option<String>,
    pub payment_method: Option<String>,
    pub reference: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceworkRatesListParams {
    pub tenant_id: Option<String>,
    pub department: Option<String>,
    pub model_type: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionPieceworkRateRow {
    pub id: String,
    pub tenant_id: String,
    pub department: String,
    pub model_type: String,
    pub fraction_number: i64,
    pub fraction_name: String,
    pub price_per_pair: f64,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceworkLogsListParams {
    pub tenant_id: Option<String>,
    pub week_number: Option<i64>,
    pub employee_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionPieceworkLogRow {
    pub id: String,
    pub tenant_id: String,
    pub employee_id: Option<String>,
    pub employee_name: String,
    pub week_number: i64,
    pub year: i64,
    pub cedula: Option<String>,
    pub period_label: Option<String>,
    pub department: String,
    pub fraction_number: Option<i64>,
    pub fraction_name: Option<String>,
    pub model_name: Option<String>,
    pub lote_number: Option<String>,
    pub pairs_count: f64,
    pub rate_per_pair: f64,
    pub total_amount: f64,
    pub date_logged: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepartmentProgressListParams {
    pub tenant_id: Option<String>,
    pub week_number: Option<i64>,
    pub department: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionDepartmentProgressRow {
    pub id: String,
    pub tenant_id: String,
    pub department: String,
    pub week_number: Option<i64>,
    pub year: i64,
    pub day_of_week: Option<String>,
    pub client_name: Option<String>,
    pub lote_number: Option<String>,
    pub pairs_count: f64,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PiochasListParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
    pub q: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionPiochaRow {
    pub id: String,
    pub tenant_id: String,
    pub folio: String,
    pub date_reported: Option<String>,
    pub order_number: Option<String>,
    pub style_number: Option<String>,
    pub style_description: Option<String>,
    pub department: String,
    pub model: Option<String>,
    pub size: Option<String>,
    pub width: Option<String>,
    pub pairs_count: f64,
    pub lote_number: Option<String>,
    pub defect_reason: Option<String>,
    pub charge_amount: f64,
    pub responsible_person: Option<String>,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProductionPiochaInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub folio: Option<String>,
    pub date_reported: Option<String>,
    pub order_number: Option<String>,
    pub style_number: Option<String>,
    pub style_description: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub department: String,
    pub model: Option<String>,
    pub size: Option<String>,
    pub width: Option<String>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub pairs_count: f64,
    pub lote_number: Option<String>,
    pub defect_reason: Option<String>,
    pub charge_amount: Option<f64>,
    pub responsible_person: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsParams {
    pub tenant_id: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub schedule_id: Option<String>,
    pub customer_name: Option<String>,
    pub modelo: Option<String>,
    pub stage: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsPeriod {
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSummary {
    pub total_cards: i64,
    pub total_pairs: i64,
    pub total_lotes: i64,
    pub unique_models: i64,
    pub unique_customers: i64,
    pub completed_cards: i64,
    pub in_progress_cards: i64,
    pub scheduled_cards: i64,
    pub completion_rate_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsMetrics {
    pub avg_pairs_per_week: i64,
    pub avg_pairs_per_lote: f64,
    pub in_progress_pairs: i64,
    pub completed_pairs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsStageEntry {
    pub stage: String,
    pub label: String,
    pub cards_count: i64,
    pub pairs_count: i64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsWeeklyVolumeEntry {
    pub week_code: String,
    pub label: String,
    pub year: i64,
    pub cards_count: i64,
    pub pairs_count: i64,
    pub lotes_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsDetailedScheduleEntry {
    pub schedule_id: String,
    pub week_code: String,
    pub label: String,
    pub year: i64,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub status: String,
    pub cards_count: i64,
    pub pairs_count: i64,
    pub lotes_count: i64,
    pub completion_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsModelEntry {
    pub modelo: String,
    pub estilo: String,
    pub color: String,
    pub material_corte: String,
    pub cards_count: i64,
    pub total_pairs: i64,
    pub total_lotes: i64,
    pub percent_of_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsCustomerEntry {
    pub customer_name: String,
    pub city: Option<String>,
    pub cards_count: i64,
    pub total_pairs: i64,
    pub total_lotes: i64,
    pub percent_of_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsMaterialCorteEntry {
    pub material: String,
    pub cards_count: i64,
    pub total_pairs: i64,
    pub percent_of_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSizeCurveEntry {
    pub talla: String,
    pub pairs_count: i64,
    pub percent_of_total: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsScheduleFilter {
    pub id: String,
    pub week_code: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsAvailableFilters {
    pub schedules: Vec<AnalyticsScheduleFilter>,
    pub customers: Vec<String>,
    pub models: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionAnalyticsReport {
    pub period: AnalyticsPeriod,
    pub summary: AnalyticsSummary,
    pub metrics: AnalyticsMetrics,
    pub by_stage: Vec<AnalyticsStageEntry>,
    pub weekly_volume: Vec<AnalyticsWeeklyVolumeEntry>,
    pub detailed_schedules: Vec<AnalyticsDetailedScheduleEntry>,
    pub top_models: Vec<AnalyticsModelEntry>,
    pub all_models: Vec<AnalyticsModelEntry>,
    pub top_customers: Vec<AnalyticsCustomerEntry>,
    pub all_customers: Vec<AnalyticsCustomerEntry>,
    pub by_material_corte: Vec<AnalyticsMaterialCorteEntry>,
    pub size_curve: Vec<AnalyticsSizeCurveEntry>,
    pub available_filters: AnalyticsAvailableFilters,
}

// ============================================================================
// Lógica pura de dominio (Tallas, Consolidación, Talonario 0..999, Netting CxP)
// ============================================================================

fn parse_tallas_json(json_str: Option<&str>) -> HashMap<String, f64> {
    let mut out = HashMap::new();
    let Some(raw) = json_str.map(str::trim).filter(|s| !s.is_empty()) else {
        return out;
    };
    if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(raw) {
        for (k, v) in map {
            let n = v.as_f64().unwrap_or(0.0);
            if n > 0.0 && n.is_finite() {
                out.insert(k, n);
            }
        }
    }
    out
}

fn parse_customers_breakdown(json_str: Option<&str>) -> Vec<ProductionCustomerBreakdownItem> {
    let Some(raw) = json_str.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<ProductionCustomerBreakdownItem>>(raw).unwrap_or_default()
}

fn norm_model_part(s: &str) -> String {
    s.trim()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_uppercase()
}

fn build_model_consolidation_key(
    marca: &str,
    estilo: &str,
    modelo: &str,
    color: &str,
    material_corte: &str,
    material_forro: &str,
    material_suela: &str,
) -> String {
    let m = if marca.trim().is_empty() {
        "NOVA KIDS"
    } else {
        marca
    };
    let e = if estilo.trim().is_empty() {
        modelo
    } else {
        estilo
    };
    [
        norm_model_part(m),
        norm_model_part(e),
        norm_model_part(color),
        norm_model_part(material_corte),
        norm_model_part(material_forro),
        norm_model_part(material_suela),
    ]
    .join("|")
}

fn resolve_next_card_talonario_folio(
    occupied_in_week: &HashSet<i64>,
    last_folio_num: Option<i64>,
) -> String {
    let mut next_num = match last_folio_num {
        Some(n) if (0..999).contains(&n) => n + 1,
        _ => 1,
    };
    let mut attempts = 0;
    while occupied_in_week.contains(&next_num) && attempts < 1000 {
        next_num = if next_num >= 999 { 1 } else { next_num + 1 };
        attempts += 1;
    }
    next_num.to_string()
}

fn next_order_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_orders WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("PED-PROD-{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM production_orders WHERE tenant_id = ?1 AND order_folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

fn next_work_order_folio(
    conn: &Connection,
    tenant_id: &str,
    week_number: i64,
    year: i64,
) -> Result<String, DesktopError> {
    let yr_str = year.to_string();
    let yr_short = if yr_str.len() >= 2 {
        &yr_str[yr_str.len() - 2..]
    } else {
        &yr_str
    };
    let prefix = format!("OP-{yr_short}S{week_number:02}-");
    let like = format!("{prefix}%");
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_work_orders WHERE tenant_id = ?1 AND work_order_folio LIKE ?2",
        params![tenant_id, like],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("{prefix}{n:03}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM production_work_orders WHERE tenant_id = ?1 AND work_order_folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

fn next_card_folio(
    conn: &Connection,
    tenant_id: &str,
    schedule_id: Option<&str>,
) -> Result<String, DesktopError> {
    let mut occupied = HashSet::new();
    if let Some(sid) = schedule_id {
        let mut stmt = conn.prepare(
            "SELECT CAST(folio AS INTEGER) FROM production_cards
             WHERE tenant_id = ?1 AND schedule_id = ?2 AND folio GLOB '[0-9]*'",
        )?;
        let rows = stmt.query_map(params![tenant_id, sid], |r| r.get::<_, i64>(0))?;
        for r in rows {
            let v = r?;
            if (0..=999).contains(&v) {
                occupied.insert(v);
            }
        }
    }
    let last_num: Option<i64> = conn
        .query_row(
            "SELECT CAST(folio AS INTEGER) FROM production_cards
             WHERE tenant_id = ?1 AND folio GLOB '[0-9]*'
             ORDER BY created_at DESC LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(resolve_next_card_talonario_folio(&occupied, last_num))
}

#[derive(Clone)]
struct CardLinkInfo {
    card_id: String,
    card_folio: String,
    card_stage: String,
    item_schedule_id: Option<String>,
    item_week_code: Option<String>,
}

struct TenantCardLookup {
    cards_by_order_id: HashMap<String, HashSet<String>>,
    card_by_order_item_id: HashMap<String, CardLinkInfo>,
}

fn build_tenant_card_lookup(
    conn: &Connection,
    tenant_id: &str,
) -> Result<TenantCardLookup, DesktopError> {
    let mut cards_by_order_id: HashMap<String, HashSet<String>> = HashMap::new();
    let mut card_by_order_item_id: HashMap<String, CardLinkInfo> = HashMap::new();

    let mut stmt = conn.prepare(
        "SELECT c.id, c.folio, c.current_stage, c.schedule_id, s.week_code,
                c.production_order_id, c.order_item_id, c.customers_breakdown_json
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.tenant_id = c.tenant_id AND s.id = c.schedule_id
         WHERE c.tenant_id = ?1",
    )?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, Option<String>>(6)?,
            r.get::<_, Option<String>>(7)?,
        ))
    })?;

    for row in rows {
        let (
            cid,
            folio,
            stage,
            sched_id,
            week_code,
            prod_order_id,
            order_item_id,
            breakdown_json,
        ) = row?;
        let info = CardLinkInfo {
            card_id: cid.clone(),
            card_folio: folio,
            card_stage: stage,
            item_schedule_id: clean_str_opt(sched_id),
            item_week_code: clean_str_opt(week_code),
        };

        if let Some(oid) = clean_str_opt(prod_order_id) {
            cards_by_order_id.entry(oid).or_default().insert(cid.clone());
        }
        if let Some(oiid) = clean_str_opt(order_item_id) {
            card_by_order_item_id
                .entry(oiid)
                .or_insert_with(|| info.clone());
        }
        if let Some(ref raw_bd) = breakdown_json {
            if raw_bd != "[]" {
                for entry in parse_customers_breakdown(Some(raw_bd)) {
                    if !entry.order_id.is_empty() {
                        cards_by_order_id
                            .entry(entry.order_id)
                            .or_default()
                            .insert(cid.clone());
                    }
                    if !entry.order_item_id.is_empty() {
                        card_by_order_item_id
                            .entry(entry.order_item_id)
                            .or_insert_with(|| info.clone());
                    }
                }
            }
        }
    }

    Ok(TenantCardLookup {
        cards_by_order_id,
        card_by_order_item_id,
    })
}

const ORDER_BASE_SELECT: &str = "
  SELECT
    o.id,
    o.tenant_id,
    o.order_folio,
    o.customer_id,
    o.customer_name,
    o.customer_city,
    o.customer_phone,
    o.schedule_id,
    s.week_code,
    s.label,
    o.priority,
    o.status,
    IFNULL(o.total_lotes, 0),
    IFNULL(o.total_pairs, 0),
    IFNULL(o.total_amount, 0),
    o.promised_date,
    o.notes,
    o.created_at,
    o.updated_at
  FROM production_orders o
  LEFT JOIN production_schedules s ON s.id = o.schedule_id AND s.tenant_id = o.tenant_id
";

fn map_order_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionOrderRow> {
    Ok(ProductionOrderRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        order_folio: r.get(2)?,
        customer_id: r.get(3)?,
        customer_name: r.get(4)?,
        customer_city: r.get(5)?,
        customer_phone: r.get(6)?,
        schedule_id: r.get(7)?,
        schedule_code: r.get(8)?,
        schedule_label: r.get(9)?,
        priority: r.get(10)?,
        status: r.get(11)?,
        total_lotes: r.get(12)?,
        total_pairs: r.get(13)?,
        total_amount: r.get(14)?,
        promised_date: r.get(15)?,
        notes: r.get(16)?,
        cards_count: 0,
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

fn load_order_items_conn(
    conn: &Connection,
    tenant_id: &str,
    order_id: &str,
    lookup: &TenantCardLookup,
) -> Result<Vec<ProductionOrderItemRow>, DesktopError> {
    let mut stmt = conn.prepare(
        "SELECT
           i.id, i.tenant_id, i.production_order_id, i.line_number, i.product_id,
           i.marca, i.modelo, i.estilo, i.color, i.material_corte, i.material_forro, i.material_suela,
           i.horma, i.corrida, i.lotes_count, i.tallas_json, i.pairs_per_lote, i.total_pairs,
           i.unit_price, i.subtotal, i.notes
         FROM production_order_items i
         WHERE i.tenant_id = ?1 AND i.production_order_id = ?2
         ORDER BY i.line_number ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id, order_id], |r| {
        let id: String = r.get(0)?;
        let tallas_json: String = r.get(15)?;
        let tallas = parse_tallas_json(Some(&tallas_json));
        let linked = lookup.card_by_order_item_id.get(&id);
        Ok(ProductionOrderItemRow {
            id,
            tenant_id: r.get(1)?,
            production_order_id: r.get(2)?,
            line_number: r.get(3)?,
            product_id: r.get(4)?,
            marca: r.get(5)?,
            modelo: r.get(6)?,
            estilo: r.get(7)?,
            color: r.get(8)?,
            material_corte: r.get(9)?,
            material_forro: r.get(10)?,
            material_suela: r.get(11)?,
            horma: r.get(12)?,
            corrida: r.get(13)?,
            lotes_count: r.get(14)?,
            tallas_json,
            tallas,
            pairs_per_lote: r.get(16)?,
            total_pairs: r.get(17)?,
            unit_price: r.get(18)?,
            subtotal: r.get(19)?,
            notes: r.get(20)?,
            card_folio: linked.map(|l| l.card_folio.clone()),
            card_id: linked.map(|l| l.card_id.clone()),
            card_stage: linked.map(|l| l.card_stage.clone()),
            item_schedule_id: linked.and_then(|l| l.item_schedule_id.clone()),
            item_week_code: linked.and_then(|l| l.item_week_code.clone()),
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

fn orders_list_conn(
    conn: &Connection,
    tenant_id: &str,
    input: &OrdersListParams,
) -> Result<Vec<ProductionOrderRow>, DesktopError> {
    let limit = input.limit.unwrap_or(150).clamp(1, 300);
    let mut where_parts = vec!["o.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];

    if let Some(cid) = clean_opt(input.customer_id.as_deref()) {
        let idx = push_sql_text(&mut args, cid);
        where_parts.push(format!("o.customer_id = ?{idx}"));
    }
    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        if sid == "unscheduled" {
            where_parts.push("o.schedule_id IS NULL".to_string());
        } else {
            let idx = push_sql_text(&mut args, sid);
            where_parts.push(format!("o.schedule_id = ?{idx}"));
        }
    }
    if let Some(st) = clean_opt(input.status.as_deref()) {
        let idx = push_sql_text(&mut args, st);
        where_parts.push(format!("o.status = ?{idx}"));
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(o.order_folio LIKE ?{idx} OR o.customer_name LIKE ?{idx} OR EXISTS (
              SELECT 1 FROM production_order_items i
              WHERE i.production_order_id = o.id AND i.tenant_id = o.tenant_id
                AND (i.estilo LIKE ?{idx} OR i.modelo LIKE ?{idx} OR i.material_corte LIKE ?{idx} OR i.material_suela LIKE ?{idx})
            ))"
        ));
    }
    let lim_idx = push_sql_int(&mut args, limit);

    let sql = format!(
        "{ORDER_BASE_SELECT}
         WHERE {}
         ORDER BY
           CASE o.priority WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END ASC,
           o.created_at DESC
         LIMIT ?{lim_idx}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), map_order_row)?;
    let mut orders = Vec::new();
    for r in rows {
        orders.push(r?);
    }
    if orders.is_empty() {
        return Ok(orders);
    }
    let lookup = build_tenant_card_lookup(conn, tenant_id)?;
    for o in &mut orders {
        o.cards_count = lookup
            .cards_by_order_id
            .get(&o.id)
            .map(|s| s.len())
            .unwrap_or(0);
    }
    Ok(orders)
}

fn order_get_by_id_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<ProductionOrderDetail>, DesktopError> {
    let mut order = conn
        .query_row(
            &format!("{ORDER_BASE_SELECT} WHERE o.tenant_id = ?1 AND o.id = ?2"),
            params![tenant_id, id],
            map_order_row,
        )
        .optional()?;
    let Some(ref mut ord) = order else {
        return Ok(None);
    };
    let lookup = build_tenant_card_lookup(conn, tenant_id)?;
    ord.cards_count = lookup
        .cards_by_order_id
        .get(&ord.id)
        .map(|s| s.len())
        .unwrap_or(0);
    let items = load_order_items_conn(conn, tenant_id, &ord.id, &lookup)?;
    Ok(Some(ProductionOrderDetail {
        order: ord.clone(),
        items,
    }))
}

const CARD_SELECT: &str = "
  SELECT
    c.id,
    c.tenant_id,
    c.folio,
    c.barcode,
    c.schedule_id,
    s.week_code,
    s.label,
    s.start_date,
    s.end_date,
    c.work_order_id,
    c.work_order_folio,
    c.production_order_id,
    IFNULL(o.order_folio, ''),
    c.order_item_id,
    c.model_key,
    c.customer_id,
    c.customer_name,
    c.customer_city,
    c.customers_breakdown_json,
    c.source_orders_folios,
    c.priority,
    c.marca,
    c.modelo,
    c.estilo,
    c.color,
    c.material_corte,
    c.material_forro,
    c.material_suela,
    c.horma,
    c.corrida,
    c.lotes_count,
    c.tallas_json,
    c.total_pairs,
    c.current_stage,
    c.stage_history_json,
    c.printed_count,
    c.last_printed_at,
    c.promised_date,
    c.notes,
    c.created_at,
    c.updated_at
  FROM production_cards c
  JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
  LEFT JOIN production_orders o ON o.id = c.production_order_id AND o.tenant_id = c.tenant_id
";

fn map_card_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionCardRow> {
    let customers_breakdown_json: String = r.get(18)?;
    let tallas_json: String = r.get(31)?;
    let customers_breakdown = parse_customers_breakdown(Some(&customers_breakdown_json));
    let tallas = parse_tallas_json(Some(&tallas_json));
    Ok(ProductionCardRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        folio: r.get(2)?,
        barcode: r.get(3)?,
        schedule_id: r.get(4)?,
        week_code: r.get(5)?,
        week_label: r.get(6)?,
        week_start_date: r.get(7)?,
        week_end_date: r.get(8)?,
        work_order_id: r.get(9)?,
        work_order_folio: r.get(10)?,
        production_order_id: r.get(11)?,
        order_folio: r.get(12)?,
        order_item_id: r.get(13)?,
        model_key: r.get(14)?,
        customer_id: r.get(15)?,
        customer_name: r.get(16)?,
        customer_city: r.get(17)?,
        customers_breakdown_json,
        customers_breakdown,
        source_orders_folios: r.get(19)?,
        priority: r.get(20)?,
        marca: r.get(21)?,
        modelo: r.get(22)?,
        estilo: r.get(23)?,
        color: r.get(24)?,
        material_corte: r.get(25)?,
        material_forro: r.get(26)?,
        material_suela: r.get(27)?,
        horma: r.get(28)?,
        corrida: r.get(29)?,
        lotes_count: r.get(30)?,
        tallas_json,
        tallas,
        total_pairs: r.get(32)?,
        current_stage: r.get(33)?,
        stage_history_json: r.get(34)?,
        printed_count: r.get(35)?,
        last_printed_at: r.get(36)?,
        promised_date: r.get(37)?,
        notes: r.get(38)?,
        created_at: r.get(39)?,
        updated_at: r.get(40)?,
    })
}

fn cards_list_conn(
    conn: &Connection,
    tenant_id: &str,
    input: &CardsListParams,
) -> Result<Vec<ProductionCardRow>, DesktopError> {
    let mut where_parts = vec!["c.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];

    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        let idx = push_sql_text(&mut args, sid);
        where_parts.push(format!("c.schedule_id = ?{idx}"));
    }
    if let Some(woid) = clean_opt(input.work_order_id.as_deref()) {
        let idx = push_sql_text(&mut args, woid);
        where_parts.push(format!("c.work_order_id = ?{idx}"));
    }
    if let Some(oid) = clean_opt(input.order_id.as_deref()) {
        let idx1 = push_sql_text(&mut args, oid.clone());
        let idx2 = push_sql_text(&mut args, format!("%{oid}%"));
        where_parts.push(format!(
            "(c.production_order_id = ?{idx1} OR c.customers_breakdown_json LIKE ?{idx2})"
        ));
    }
    if let Some(st) = clean_opt(input.stage.as_deref()) {
        let idx = push_sql_text(&mut args, st);
        where_parts.push(format!("c.current_stage = ?{idx}"));
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(c.folio LIKE ?{idx} OR IFNULL(c.work_order_folio,'') LIKE ?{idx}
              OR c.customer_name LIKE ?{idx} OR c.estilo LIKE ?{idx} OR c.modelo LIKE ?{idx}
              OR c.material_corte LIKE ?{idx} OR c.material_suela LIKE ?{idx}
              OR IFNULL(c.source_orders_folios, IFNULL(o.order_folio, '')) LIKE ?{idx})"
        ));
    }

    let order_sql = if input.order_by.as_deref() == Some("date_desc") {
        "ORDER BY datetime(c.created_at) DESC, CAST(c.folio AS INTEGER) DESC"
    } else {
        "ORDER BY CAST(c.folio AS INTEGER) ASC, c.folio ASC"
    };

    let sql = format!(
        "{CARD_SELECT} WHERE {} {order_sql}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), map_card_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
fn build_or_sync_work_order_and_consolidated_cards(
    conn: &Connection,
    tenant_id: &str,
    schedule_id: &str,
    target_order_ids: &[String],
    custom_work_order_title: Option<&str>,
    custom_notes: Option<&str>,
    target_item_ids: Option<&[String]>,
    manual_card_folios: Option<&HashMap<String, String>>,
    manual_card_folio: Option<&str>,
) -> Result<Option<String>, DesktopError> {
    let clean_item_ids: Vec<String> = target_item_ids.unwrap_or(&[]).to_vec();
    if schedule_id.is_empty() || (target_order_ids.is_empty() && clean_item_ids.is_empty()) {
        return Ok(None);
    }

    let schedule: Option<(String, String, i64, i64, String)> = conn
        .query_row(
            "SELECT id, week_code, year, week_number, label
             FROM production_schedules WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, schedule_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;
    let Some((sched_id, sched_week_code, sched_year, sched_week_number, _sched_label)) = schedule
    else {
        return Ok(None);
    };

    struct RawItemJoin {
        id: String,
        production_order_id: String,
        marca: String,
        modelo: String,
        estilo: String,
        color: String,
        material_corte: String,
        material_forro: String,
        material_suela: String,
        horma: Option<String>,
        corrida: String,
        lotes_count: i64,
        tallas_json: String,
        total_pairs: i64,
        notes: Option<String>,
        order_folio: String,
        customer_id: Option<String>,
        customer_name: String,
        customer_city: Option<String>,
        priority: String,
        promised_date: Option<String>,
    }

    let mut order_items = Vec::new();
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];
    let in_clause = if !clean_item_ids.is_empty() {
        let ph: Vec<String> = clean_item_ids
            .iter()
            .map(|id| format!("?{}", push_sql_text(&mut args, id.clone())))
            .collect();
        format!("i.id IN ({})", ph.join(","))
    } else {
        let ph: Vec<String> = target_order_ids
            .iter()
            .map(|id| format!("?{}", push_sql_text(&mut args, id.clone())))
            .collect();
        format!("i.production_order_id IN ({})", ph.join(","))
    };

    let sql_items = format!(
        "SELECT i.id, i.production_order_id, i.marca, i.modelo, i.estilo, i.color,
                i.material_corte, i.material_forro, i.material_suela, i.horma, i.corrida,
                i.lotes_count, i.tallas_json, i.total_pairs, i.notes,
                o.order_folio, o.customer_id, o.customer_name, o.customer_city, o.priority, o.promised_date
         FROM production_order_items i
         JOIN production_orders o ON o.id = i.production_order_id AND o.tenant_id = i.tenant_id
         WHERE i.tenant_id = ?1 AND {in_clause}
         ORDER BY o.created_at ASC, i.line_number ASC"
    );
    let mut stmt = conn.prepare(&sql_items)?;
    let rows = stmt.query_map(params_from_iter(args), |r| {
        Ok(RawItemJoin {
            id: r.get(0)?,
            production_order_id: r.get(1)?,
            marca: r.get(2)?,
            modelo: r.get(3)?,
            estilo: r.get(4)?,
            color: r.get(5)?,
            material_corte: r.get(6)?,
            material_forro: r.get(7)?,
            material_suela: r.get(8)?,
            horma: r.get(9)?,
            corrida: r.get(10)?,
            lotes_count: r.get(11)?,
            tallas_json: r.get(12)?,
            total_pairs: r.get(13)?,
            notes: r.get(14)?,
            order_folio: r.get(15)?,
            customer_id: r.get(16)?,
            customer_name: r.get(17)?,
            customer_city: r.get(18)?,
            priority: r.get(19)?,
            promised_date: r.get(20)?,
        })
    })?;
    for r in rows {
        order_items.push(r?);
    }
    drop(stmt);
    if order_items.is_empty() {
        return Ok(None);
    }

    let mut distinct_order_ids = Vec::new();
    let mut seen_oids = HashSet::new();
    for it in &order_items {
        if seen_oids.insert(it.production_order_id.clone()) {
            distinct_order_ids.push(it.production_order_id.clone());
        }
    }

    struct RawOrderHeader {
        id: String,
        order_folio: String,
        customer_name: String,
        total_pairs: i64,
        notes: Option<String>,
    }

    let mut ord_args = vec![SqlValue::Text(tenant_id.to_string())];
    let ord_ph: Vec<String> = distinct_order_ids
        .iter()
        .map(|id| format!("?{}", push_sql_text(&mut ord_args, id.clone())))
        .collect();
    let sql_orders = format!(
        "SELECT id, order_folio, customer_name, IFNULL(total_pairs, 0), notes
         FROM production_orders
         WHERE tenant_id = ?1 AND id IN ({})",
        ord_ph.join(",")
    );
    let mut ord_stmt = conn.prepare(&sql_orders)?;
    let ord_rows = ord_stmt.query_map(params_from_iter(ord_args), |r| {
        Ok(RawOrderHeader {
            id: r.get(0)?,
            order_folio: r.get(1)?,
            customer_name: r.get(2)?,
            total_pairs: r.get(3)?,
            notes: r.get(4)?,
        })
    })?;
    let mut orders = Vec::new();
    for r in ord_rows {
        orders.push(r?);
    }
    drop(ord_stmt);
    if orders.is_empty() {
        return Ok(None);
    }

    struct ConsolidatedGroup {
        model_key: String,
        first_order_id: String,
        first_order_item_id: String,
        marca: String,
        modelo: String,
        estilo: String,
        color: String,
        material_corte: String,
        material_forro: String,
        material_suela: String,
        horma: String,
        corridas: Vec<String>,
        total_lotes: i64,
        total_pairs: i64,
        aggregated_tallas: HashMap<String, f64>,
        customers_breakdown: Vec<ProductionCustomerBreakdownItem>,
        order_folios: Vec<String>,
        customer_names: Vec<String>,
        customer_cities: Vec<String>,
        highest_priority: String,
        earliest_promised_date: Option<String>,
        notes_list: Vec<String>,
    }

    let priority_rank = |p: &str| match p {
        "urgente" => 3,
        "alta" => 2,
        _ => 1,
    };

    let mut groups_order: Vec<String> = Vec::new();
    let mut groups_map: HashMap<String, ConsolidatedGroup> = HashMap::new();

    for row in &order_items {
        let model_key = build_model_consolidation_key(
            &row.marca,
            &row.estilo,
            &row.modelo,
            &row.color,
            &row.material_corte,
            &row.material_forro,
            &row.material_suela,
        );
        let row_tallas = parse_tallas_json(Some(&row.tallas_json));
        let lotes = row.lotes_count.max(1);

        let mut item_pairs_by_size: HashMap<String, f64> = HashMap::new();
        let mut item_total_pairs: i64 = 0;
        for (sz, qty_per_lote) in &row_tallas {
            let total_for_size = (qty_per_lote * (lotes as f64)).round() as i64;
            if total_for_size > 0 {
                item_pairs_by_size.insert(sz.clone(), total_for_size as f64);
                item_total_pairs += total_for_size;
            }
        }
        if item_total_pairs == 0 {
            item_total_pairs = row.total_pairs;
        }

        if !groups_map.contains_key(&model_key) {
            groups_order.push(model_key.clone());
            groups_map.insert(
                model_key.clone(),
                ConsolidatedGroup {
                    model_key: model_key.clone(),
                    first_order_id: row.production_order_id.clone(),
                    first_order_item_id: row.id.clone(),
                    marca: row.marca.clone(),
                    modelo: row.modelo.clone(),
                    estilo: row.estilo.clone(),
                    color: row.color.clone(),
                    material_corte: row.material_corte.clone(),
                    material_forro: row.material_forro.clone(),
                    material_suela: row.material_suela.clone(),
                    horma: row
                        .horma
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or("Estándar")
                        .to_string(),
                    corridas: Vec::new(),
                    total_lotes: 0,
                    total_pairs: 0,
                    aggregated_tallas: HashMap::new(),
                    customers_breakdown: Vec::new(),
                    order_folios: Vec::new(),
                    customer_names: Vec::new(),
                    customer_cities: Vec::new(),
                    highest_priority: if row.priority.trim().is_empty() {
                        "normal".to_string()
                    } else {
                        row.priority.clone()
                    },
                    earliest_promised_date: row.promised_date.clone(),
                    notes_list: Vec::new(),
                },
            );
        }

        let grp = groups_map.get_mut(&model_key).unwrap();
        if !row.corrida.is_empty() && !grp.corridas.contains(&row.corrida) {
            grp.corridas.push(row.corrida.clone());
        }
        grp.total_lotes += lotes;
        grp.total_pairs += item_total_pairs;
        for (sz, pairs_qty) in &item_pairs_by_size {
            *grp.aggregated_tallas.entry(sz.clone()).or_insert(0.0) += *pairs_qty;
        }
        if !grp.order_folios.contains(&row.order_folio) {
            grp.order_folios.push(row.order_folio.clone());
        }
        if !row.customer_name.is_empty() && !grp.customer_names.contains(&row.customer_name) {
            grp.customer_names.push(row.customer_name.clone());
        }
        if let Some(ref city) = row.customer_city {
            if !city.is_empty() && !grp.customer_cities.contains(city) {
                grp.customer_cities.push(city.clone());
            }
        }
        if priority_rank(&row.priority) > priority_rank(&grp.highest_priority) {
            grp.highest_priority = row.priority.clone();
        }
        if let Some(ref pd) = row.promised_date {
            if grp
                .earliest_promised_date
                .as_deref()
                .map(|cur| pd.as_str() < cur)
                .unwrap_or(true)
            {
                grp.earliest_promised_date = Some(pd.clone());
            }
        }
        if let Some(ref n) = row.notes {
            if !n.is_empty() && !grp.notes_list.contains(n) {
                grp.notes_list.push(n.clone());
            }
        }
        grp.customers_breakdown.push(ProductionCustomerBreakdownItem {
            order_id: row.production_order_id.clone(),
            order_folio: row.order_folio.clone(),
            order_item_id: row.id.clone(),
            customer_id: row.customer_id.clone(),
            customer_name: row.customer_name.clone(),
            customer_city: row.customer_city.clone(),
            lotes_count: lotes,
            tallas: item_pairs_by_size,
            total_pairs: item_total_pairs,
        });
    }

    let mut unique_customer_names = Vec::new();
    for o in &orders {
        if !unique_customer_names.contains(&o.customer_name) {
            unique_customer_names.push(o.customer_name.clone());
        }
    }
    let source_orders_payload: Vec<ProductionWorkOrderSourceOrder> = orders
        .iter()
        .map(|o| ProductionWorkOrderSourceOrder {
            order_id: o.id.clone(),
            order_folio: o.order_folio.clone(),
            customer_name: o.customer_name.clone(),
            total_pairs: o.total_pairs,
        })
        .collect();

    let work_order_total_lotes: i64 = groups_map.values().map(|g| g.total_lotes).sum();
    let work_order_total_pairs: i64 = groups_map.values().map(|g| g.total_pairs).sum();

    let work_order_id = Uuid::new_v4().to_string();
    let work_order_folio =
        next_work_order_folio(conn, tenant_id, sched_week_number, sched_year)?;
    let default_title = if orders.len() > 1 {
        format!(
            "Orden Consolidada ({} Pedidos · {} Clientes)",
            orders.len(),
            unique_customer_names.len()
        )
    } else {
        format!(
            "Orden de Producción · {} ({})",
            orders[0].order_folio, orders[0].customer_name
        )
    };
    let final_title = clean_opt(custom_work_order_title).unwrap_or(default_title);
    let final_wo_notes = clean_opt(custom_notes).or_else(|| {
        let joined: Vec<String> = orders
            .iter()
            .filter_map(|o| clean_opt(o.notes.as_deref()))
            .collect();
        if joined.is_empty() {
            None
        } else {
            Some(joined.join(" | "))
        }
    });

    conn.execute(
        "INSERT INTO production_work_orders (
            id, tenant_id, work_order_folio, schedule_id, title, status,
            customers_count, customers_summary, source_orders_json,
            models_count, total_lotes, total_pairs, notes,
            created_at, updated_at, version
         ) VALUES (?1, ?2, ?3, ?4, ?5, 'scheduled', ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now','utc'), datetime('now','utc'), 1)",
        params![
            work_order_id,
            tenant_id,
            work_order_folio,
            sched_id,
            final_title,
            unique_customer_names.len() as i64,
            unique_customer_names.join(" · "),
            serde_json::to_string(&source_orders_payload)?,
            groups_map.len() as i64,
            work_order_total_lotes,
            work_order_total_pairs,
            final_wo_notes,
        ],
    )?;

    let mut manual_card_index: i64 = 0;
    for key in groups_order {
        let grp = groups_map.get(&key).unwrap();
        for bd in &grp.customers_breakdown {
            conn.execute(
                "DELETE FROM production_cards
                 WHERE tenant_id = ?1
                   AND (order_item_id = ?2 OR (production_order_id = ?3 AND model_key = ?4))
                   AND current_stage = 'programado'",
                params![tenant_id, bd.order_item_id, bd.order_id, grp.model_key],
            )?;
        }

        let card_id = Uuid::new_v4().to_string();
        let mut folio = String::new();
        if let Some(mcf_map) = manual_card_folios {
            for bd in &grp.customers_breakdown {
                if let Some(val) = mcf_map.get(&bd.order_item_id).and_then(|s| clean_opt(Some(s))) {
                    folio = val;
                    break;
                }
            }
            if folio.is_empty() {
                if let Some(val) = mcf_map.get(&grp.model_key).and_then(|s| clean_opt(Some(s))) {
                    folio = val;
                }
            }
        }
        if folio.is_empty() {
            if let Some(base) = clean_opt(manual_card_folio) {
                if let Ok(base_num) = base.parse::<i64>() {
                    let cycled = (base_num + manual_card_index).rem_euclid(1000);
                    folio = cycled.to_string();
                } else {
                    folio = if manual_card_index == 0 {
                        base
                    } else {
                        format!("{base}{}", manual_card_index + 1)
                    };
                }
            }
        }
        manual_card_index += 1;

        if folio.is_empty() {
            folio = next_card_folio(conn, tenant_id, Some(&sched_id))?;
        }

        let existing_in_week: Option<String> = conn
            .query_row(
                "SELECT id FROM production_cards WHERE tenant_id = ?1 AND schedule_id = ?2 AND folio = ?3 LIMIT 1",
                params![tenant_id, sched_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(existing_cid) = existing_in_week {
            if existing_cid != card_id {
                let mut candidate = folio.parse::<i64>().unwrap_or(0) + 1;
                if candidate > 999 || candidate <= 0 {
                    candidate = 1;
                }
                for _ in 0..1000 {
                    let cand_str = candidate.to_string();
                    let clash: Option<i64> = conn
                        .query_row(
                            "SELECT 1 FROM production_cards WHERE tenant_id = ?1 AND schedule_id = ?2 AND folio = ?3 LIMIT 1",
                            params![tenant_id, sched_id, cand_str],
                            |r| r.get(0),
                        )
                        .optional()?;
                    if clash.is_none() {
                        folio = cand_str;
                        break;
                    }
                    candidate = if candidate >= 999 { 1 } else { candidate + 1 };
                }
            }
        }

        let clean_barcode: String = folio
            .chars()
            .filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
            .collect();
        let barcode = if clean_barcode.is_empty() {
            format!("TJ{}", Utc::now().timestamp_millis().rem_euclid(1_000_000))
        } else {
            clean_barcode
        };

        let mut sorted_sizes: Vec<f64> = grp
            .aggregated_tallas
            .keys()
            .filter_map(|s| s.parse::<f64>().ok())
            .filter(|n| n.is_finite())
            .collect();
        sorted_sizes.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let format_size = |n: f64| -> String {
            if (n.fract()).abs() < 1e-9 {
                format!("{}", n as i64)
            } else {
                format!("{n}")
            }
        };
        let corrida_display = if sorted_sizes.len() > 1 {
            format!(
                "{} - {}",
                format_size(sorted_sizes[0]),
                format_size(sorted_sizes[sorted_sizes.len() - 1])
            )
        } else if !grp.corridas.is_empty() {
            grp.corridas.join(" / ")
        } else {
            "15 - 21".to_string()
        };

        let customer_display = if grp.customer_names.len() > 1 {
            format!(
                "Varios Clientes ({}): {}",
                grp.customer_names.len(),
                grp.customer_names.join(", ")
            )
        } else {
            grp.customer_names
                .first()
                .cloned()
                .unwrap_or_else(|| "Cliente General".to_string())
        };
        let customer_city = if grp.customer_cities.is_empty() {
            None
        } else {
            Some(grp.customer_cities.join(" · "))
        };
        let folios_display = grp.order_folios.join(", ");
        let single_customer_id = if grp.customers_breakdown.len() == 1 {
            grp.customers_breakdown[0].customer_id.clone()
        } else {
            None
        };
        let history = serde_json::to_string(&json!([
            {
                "stage": "programado",
                "timestamp": now_iso_utc(),
                "note": format!("Generada en Orden de Producción {work_order_folio} ({sched_week_code}) · Pedidos: {folios_display}")
            }
        ]))?;
        let card_notes = if grp.notes_list.is_empty() {
            None
        } else {
            Some(grp.notes_list.join(" · "))
        };

        conn.execute(
            "INSERT INTO production_cards (
                id, tenant_id, folio, barcode, schedule_id, work_order_id, work_order_folio,
                production_order_id, order_item_id, model_key,
                customer_id, customer_name, customer_city, customers_breakdown_json, source_orders_folios,
                priority, marca, modelo, estilo, color,
                material_corte, material_forro, material_suela, horma, corrida,
                lotes_count, tallas_json, total_pairs,
                current_stage, stage_history_json, printed_count, promised_date, notes,
                created_at, updated_at, version
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7,
                ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19, ?20,
                ?21, ?22, ?23, ?24, ?25,
                ?26, ?27, ?28,
                'programado', ?29, 0, ?30, ?31,
                datetime('now','utc'), datetime('now','utc'), 1
             )",
            params![
                card_id,
                tenant_id,
                folio,
                barcode,
                sched_id,
                work_order_id,
                work_order_folio,
                grp.first_order_id,
                grp.first_order_item_id,
                grp.model_key,
                single_customer_id,
                customer_display,
                customer_city,
                serde_json::to_string(&grp.customers_breakdown)?,
                folios_display,
                grp.highest_priority,
                grp.marca,
                grp.modelo,
                grp.estilo,
                grp.color,
                grp.material_corte,
                grp.material_forro,
                grp.material_suela,
                grp.horma,
                corrida_display,
                grp.total_lotes,
                serde_json::to_string(&grp.aggregated_tallas)?,
                grp.total_pairs,
                history,
                grp.earliest_promised_date,
                card_notes,
            ],
        )?;
    }

    Ok(Some(work_order_id))
}

// ============================================================================
// 1. Pedidos de Producción (5 funciones públicas)
// ============================================================================

pub fn orders_list(
    engine: &DesktopEngine,
    input: &OrdersListParams,
) -> Result<Vec<ProductionOrderRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    orders_list_conn(&conn, &tenant_id, input)
}

pub fn order_get_by_id(
    engine: &DesktopEngine,
    input: &IdParams,
) -> Result<Option<ProductionOrderDetail>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    order_get_by_id_conn(&conn, &tenant_id, &input.id)
}

pub fn order_save(
    engine: &DesktopEngine,
    input: &SaveProductionOrderInput,
) -> Result<ProductionOrderDetail, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let customer_name = input.customer_name.trim().to_string();
    if customer_name.is_empty() {
        return Err(DesktopError::Business(
            "Selecciona o escribe el nombre del cliente que solicita el pedido.".into(),
        ));
    }

    struct PreparedOrderItem {
        line_number: i64,
        product_id: Option<String>,
        marca: String,
        modelo: String,
        estilo: String,
        color: String,
        material_corte: String,
        material_forro: String,
        material_suela: String,
        horma: String,
        corrida: String,
        lotes_count: i64,
        tallas_json: String,
        pairs_per_lote: i64,
        total_pairs: i64,
        unit_price: f64,
        subtotal: f64,
        notes: Option<String>,
    }

    let mut prepared_items = Vec::new();
    let mut total_lotes: i64 = 0;
    let mut total_pairs: i64 = 0;
    let mut total_amount: f64 = 0.0;

    for it in &input.items {
        let sum_tallas: f64 = it.tallas.values().map(|v| if v.is_finite() { *v } else { 0.0 }).sum();
        let has_style_or_model = !it.estilo.trim().is_empty() || !it.modelo.trim().is_empty();
        if !has_style_or_model || sum_tallas <= 0.0 || it.lotes_count <= 0.0 {
            continue;
        }
        let lotes_count = (it.lotes_count.round() as i64).max(1);
        let mut clean_tallas: HashMap<String, i64> = HashMap::new();
        let mut pairs_per_lote: i64 = 0;
        for (sz, qty) in &it.tallas {
            let n = (if qty.is_finite() { qty.round() as i64 } else { 0 }).max(0);
            if n > 0 {
                clean_tallas.insert(sz.clone(), n);
                pairs_per_lote += n;
            }
        }
        let line_pairs = lotes_count * pairs_per_lote;
        let unit_price = round2(it.unit_price.unwrap_or(0.0));
        let subtotal = round2((line_pairs as f64) * unit_price);

        total_lotes += lotes_count;
        total_pairs += line_pairs;
        total_amount = round2(total_amount + subtotal);

        let estilo = clean_opt(Some(&it.estilo)).unwrap_or_else(|| "S/E".to_string());
        let modelo = clean_opt(Some(&it.modelo))
            .unwrap_or_else(|| format!("Huarache Est. {estilo}"));

        prepared_items.push(PreparedOrderItem {
            line_number: (prepared_items.len() + 1) as i64,
            product_id: clean_opt(it.product_id.as_deref()),
            marca: clean_opt(Some(&it.marca)).unwrap_or_else(|| "Nova Kids".to_string()),
            modelo,
            estilo,
            color: clean_opt(Some(&it.color)).unwrap_or_else(|| "Estándar".to_string()),
            material_corte: clean_opt(Some(&it.material_corte))
                .unwrap_or_else(|| "Sintético".to_string()),
            material_forro: clean_opt(Some(&it.material_forro))
                .unwrap_or_else(|| "Sintético".to_string()),
            material_suela: clean_opt(Some(&it.material_suela))
                .unwrap_or_else(|| "Ranil".to_string()),
            horma: clean_opt(it.horma.as_deref()).unwrap_or_else(|| "Estándar".to_string()),
            corrida: clean_opt(Some(&it.corrida)).unwrap_or_else(|| "15 - 17".to_string()),
            lotes_count,
            tallas_json: serde_json::to_string(&clean_tallas)?,
            pairs_per_lote,
            total_pairs: line_pairs,
            unit_price,
            subtotal,
            notes: clean_opt(it.notes.as_deref()),
        });
    }

    if prepared_items.is_empty() {
        return Err(DesktopError::Business(
            "Agrega al menos un modelo con materiales y puntos (tallas) mayores a cero para registrar el pedido.".into(),
        ));
    }

    let schedule_id = clean_opt(input.schedule_id.as_deref());
    let status = clean_opt(input.status.as_deref()).unwrap_or_else(|| {
        if schedule_id.is_some() {
            "scheduled".to_string()
        } else {
            "pending".to_string()
        }
    });
    let priority = clean_opt(input.priority.as_deref()).unwrap_or_else(|| "normal".to_string());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let is_update = clean_opt(input.id.as_deref()).is_some();
    let (order_id, order_folio) = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let existing_folio: Option<String> = tx
            .query_row(
                "SELECT order_folio FROM production_orders WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, existing_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(prev_folio) = existing_folio else {
            return Err(DesktopError::Business(
                "Pedido de producción no encontrado.".into(),
            ));
        };
        let folio = clean_opt(input.order_folio.as_deref()).unwrap_or(prev_folio);

        tx.execute(
            "UPDATE production_orders SET
               order_folio = ?1, customer_id = ?2, customer_name = ?3, customer_city = ?4, customer_phone = ?5,
               schedule_id = ?6, priority = ?7, status = ?8, total_lotes = ?9, total_pairs = ?10, total_amount = ?11,
               promised_date = ?12, notes = ?13, updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?14 AND id = ?15",
            params![
                folio,
                clean_opt(input.customer_id.as_deref()),
                customer_name,
                clean_opt(input.customer_city.as_deref()),
                clean_opt(input.customer_phone.as_deref()),
                schedule_id,
                priority,
                status,
                total_lotes,
                total_pairs,
                total_amount,
                clean_opt(input.promised_date.as_deref()),
                clean_opt(input.notes.as_deref()),
                tenant_id,
                existing_id,
            ],
        )?;
        tx.execute(
            "DELETE FROM production_cards WHERE tenant_id = ?1 AND production_order_id = ?2",
            params![tenant_id, existing_id],
        )?;
        tx.execute(
            "DELETE FROM production_order_items WHERE tenant_id = ?1 AND production_order_id = ?2",
            params![tenant_id, existing_id],
        )?;
        (existing_id, folio)
    } else {
        let new_id = Uuid::new_v4().to_string();
        let folio = match clean_opt(input.order_folio.as_deref()) {
            Some(f) => f,
            None => next_order_folio(&tx, &tenant_id)?,
        };
        tx.execute(
            "INSERT INTO production_orders (
                id, tenant_id, order_folio, customer_id, customer_name, customer_city, customer_phone,
                schedule_id, priority, status, total_lotes, total_pairs, total_amount,
                promised_date, notes, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                folio,
                clean_opt(input.customer_id.as_deref()),
                customer_name,
                clean_opt(input.customer_city.as_deref()),
                clean_opt(input.customer_phone.as_deref()),
                schedule_id,
                priority,
                status,
                total_lotes,
                total_pairs,
                total_amount,
                clean_opt(input.promised_date.as_deref()),
                clean_opt(input.notes.as_deref()),
            ],
        )?;
        (new_id, folio)
    };

    for p in &prepared_items {
        tx.execute(
            "INSERT INTO production_order_items (
                id, tenant_id, production_order_id, line_number, product_id,
                marca, modelo, estilo, color, material_corte, material_forro, material_suela,
                horma, corrida, lotes_count, tallas_json, pairs_per_lote, total_pairs,
                unit_price, subtotal, notes, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, datetime('now','utc'), datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                order_id,
                p.line_number,
                p.product_id,
                p.marca,
                p.modelo,
                p.estilo,
                p.color,
                p.material_corte,
                p.material_forro,
                p.material_suela,
                p.horma,
                p.corrida,
                p.lotes_count,
                p.tallas_json,
                p.pairs_per_lote,
                p.total_pairs,
                p.unit_price,
                p.subtotal,
                p.notes,
            ],
        )?;
    }

    if let Some(ref sid) = schedule_id {
        if input.generate_cards != Some(false) {
            build_or_sync_work_order_and_consolidated_cards(
                &tx,
                &tenant_id,
                sid,
                &[order_id.clone()],
                None,
                None,
                None,
                None,
                None,
            )?;
        }
    }

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "production_order",
        &order_id,
        if is_update { "update" } else { "create" },
        json!({
            "id": order_id,
            "orderFolio": order_folio,
            "totalPairs": total_pairs,
            "status": status,
        }),
    );

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ORDERS_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&order_id),
        &format!("Pedido de producción guardado: {order_folio} ({customer_name})"),
        None,
        "success",
    );

    tx.commit()?;

    order_get_by_id_conn(&conn, &tenant_id, &order_id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar el pedido guardado.".into()))
}

pub fn order_update_status(
    engine: &DesktopEngine,
    input: &UpdateOrderStatusParams,
) -> Result<ProductionOrderDetail, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let changes = tx.execute(
        "UPDATE production_orders
         SET status = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND id = ?3",
        params![input.status, tenant_id, input.id],
    )?;
    if changes == 0 {
        return Err(DesktopError::Business(
            "Pedido de producción no encontrado.".into(),
        ));
    }

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "production_order",
        &input.id,
        "update",
        json!({ "id": input.id, "status": input.status }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "ORDERS_UPDATESTATUS",
        "production",
        "INFO",
        Some("production"),
        Some(&input.id),
        &format!("Estado de pedido actualizado a {}", input.status),
        None,
        "success",
    );
    tx.commit()?;

    order_get_by_id_conn(&conn, &tenant_id, &input.id)?
        .ok_or_else(|| DesktopError::Business("Pedido de producción no encontrado.".into()))
}

pub fn order_delete(
    engine: &DesktopEngine,
    input: &IdParams,
) -> Result<OkResult, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let changes = tx.execute(
        "DELETE FROM production_orders WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;
    if changes > 0 {
        record_tombstone_conn(&tx, &tenant_id, "production_orders", &input.id);
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "production_order",
            &input.id,
            "delete",
            json!({ "id": input.id }),
        );
        record_audit_log_conn(
            &tx,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "ORDERS_DELETE",
            "production",
            "WARN",
            Some("production"),
            Some(&input.id),
            &format!("Pedido de producción eliminado: {}", input.id),
            None,
            "success",
        );
    }
    tx.commit()?;
    Ok(OkResult { ok: true })
}

// ============================================================================
// 2. Programación Semanal, Órdenes de Trabajo, Tarjetas Viajeras y Stats
// ============================================================================

const SCHEDULE_SELECT: &str = "
  SELECT
    s.id,
    s.tenant_id,
    s.week_code,
    s.year,
    s.week_number,
    s.label,
    s.start_date,
    s.end_date,
    s.capacity_pairs,
    COALESCE(
      NULLIF((
        SELECT SUM(o.total_pairs) FROM production_orders o
        WHERE o.tenant_id = s.tenant_id AND o.schedule_id = s.id AND o.status != 'cancelled'
      ), 0),
      (
        SELECT SUM(c.total_pairs) FROM production_cards c
        WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id
      ),
      0
    ),
    COALESCE((
      SELECT SUM(c.total_pairs) FROM production_cards c
      WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id AND c.current_stage = 'terminado'
    ), 0),
    (SELECT COUNT(*) FROM production_orders o WHERE o.tenant_id = s.tenant_id AND o.schedule_id = s.id AND o.status != 'cancelled'),
    (SELECT COUNT(*) FROM production_cards c WHERE c.tenant_id = s.tenant_id AND c.schedule_id = s.id),
    s.status,
    s.supervisor_name,
    s.notes,
    s.created_at,
    s.updated_at
  FROM production_schedules s
";

fn map_schedule_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionScheduleRow> {
    Ok(ProductionScheduleRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        week_code: r.get(2)?,
        year: r.get(3)?,
        week_number: r.get(4)?,
        label: r.get(5)?,
        start_date: r.get(6)?,
        end_date: r.get(7)?,
        capacity_pairs: r.get(8)?,
        scheduled_pairs: r.get(9)?,
        completed_pairs: r.get(10)?,
        orders_count: r.get(11)?,
        cards_count: r.get(12)?,
        status: r.get(13)?,
        supervisor_name: r.get(14)?,
        notes: r.get(15)?,
        created_at: r.get(16)?,
        updated_at: r.get(17)?,
    })
}

fn work_orders_list_conn(
    conn: &Connection,
    tenant_id: &str,
    input: &WorkOrdersListParams,
) -> Result<Vec<ProductionWorkOrderRow>, DesktopError> {
    let mut where_parts = vec!["w.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];

    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        let idx = push_sql_text(&mut args, sid);
        where_parts.push(format!("w.schedule_id = ?{idx}"));
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(w.work_order_folio LIKE ?{idx} OR w.title LIKE ?{idx} OR w.customers_summary LIKE ?{idx} OR w.source_orders_json LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "SELECT
           w.id, w.tenant_id, w.work_order_folio, w.schedule_id,
           s.week_code, s.label, w.title, w.status,
           w.customers_count, w.customers_summary, w.source_orders_json, w.models_count,
           (SELECT COUNT(*) FROM production_cards c WHERE c.tenant_id = w.tenant_id AND c.work_order_id = w.id),
           w.total_lotes, w.total_pairs, w.notes, w.created_at, w.updated_at
         FROM production_work_orders w
         JOIN production_schedules s ON s.id = w.schedule_id AND s.tenant_id = w.tenant_id
         WHERE {}
         ORDER BY w.created_at DESC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, String>(7)?,
            r.get::<_, i64>(8)?,
            r.get::<_, String>(9)?,
            r.get::<_, String>(10)?,
            r.get::<_, i64>(11)?,
            r.get::<_, i64>(12)?,
            r.get::<_, i64>(13)?,
            r.get::<_, i64>(14)?,
            r.get::<_, Option<String>>(15)?,
            r.get::<_, String>(16)?,
            r.get::<_, String>(17)?,
        ))
    })?;

    let mut out = Vec::new();
    for item in rows {
        let (
            id,
            t_id,
            wo_folio,
            sched_id,
            week_code,
            week_label,
            title,
            status,
            customers_count,
            customers_summary,
            source_orders_json,
            models_count,
            cards_count,
            total_lotes,
            total_pairs,
            notes,
            created_at,
            updated_at,
        ) = item?;
        let source_orders: Vec<ProductionWorkOrderSourceOrder> =
            serde_json::from_str(&source_orders_json).unwrap_or_default();
        let cards = cards_list_conn(
            conn,
            tenant_id,
            &CardsListParams {
                tenant_id: Some(tenant_id.to_string()),
                schedule_id: Some(sched_id.clone()),
                work_order_id: Some(id.clone()),
                order_id: None,
                stage: None,
                order_by: None,
                q: None,
            },
        )?;
        out.push(ProductionWorkOrderRow {
            id,
            tenant_id: t_id,
            work_order_folio: wo_folio,
            schedule_id: sched_id,
            week_code,
            week_label,
            title,
            status,
            customers_count,
            customers_summary,
            source_orders_json,
            source_orders,
            models_count,
            cards_count,
            total_lotes,
            total_pairs,
            notes,
            created_at,
            updated_at,
            cards,
        });
    }
    Ok(out)
}

fn schedule_get_by_id_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<ProductionScheduleDetail>, DesktopError> {
    let schedule = conn
        .query_row(
            &format!("{SCHEDULE_SELECT} WHERE s.tenant_id = ?1 AND s.id = ?2"),
            params![tenant_id, id],
            map_schedule_row,
        )
        .optional()?;
    let Some(schedule) = schedule else {
        return Ok(None);
    };

    let order_rows = orders_list_conn(
        conn,
        tenant_id,
        &OrdersListParams {
            tenant_id: Some(tenant_id.to_string()),
            customer_id: None,
            schedule_id: Some(schedule.id.clone()),
            status: None,
            q: None,
            limit: Some(200),
        },
    )?;
    let lookup = build_tenant_card_lookup(conn, tenant_id)?;
    let mut orders = Vec::with_capacity(order_rows.len());
    for o in order_rows {
        let items = load_order_items_conn(conn, tenant_id, &o.id, &lookup)?;
        orders.push(ProductionOrderDetail { order: o, items });
    }

    let work_orders = work_orders_list_conn(
        conn,
        tenant_id,
        &WorkOrdersListParams {
            tenant_id: Some(tenant_id.to_string()),
            schedule_id: Some(schedule.id.clone()),
            q: None,
        },
    )?;
    let cards = cards_list_conn(
        conn,
        tenant_id,
        &CardsListParams {
            tenant_id: Some(tenant_id.to_string()),
            schedule_id: Some(schedule.id.clone()),
            work_order_id: None,
            order_id: None,
            stage: None,
            order_by: None,
            q: None,
        },
    )?;

    Ok(Some(ProductionScheduleDetail {
        schedule,
        orders,
        work_orders,
        cards,
    }))
}

pub fn schedules_list(
    engine: &DesktopEngine,
    input: &SchedulesListParams,
) -> Result<Vec<ProductionScheduleRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["s.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(st) = clean_opt(input.status.as_deref()) {
        let idx = push_sql_text(&mut args, st);
        where_parts.push(format!("s.status = ?{idx}"));
    }
    if let Some(yr) = input.year {
        if yr > 0 {
            let idx = push_sql_int(&mut args, yr);
            where_parts.push(format!("s.year = ?{idx}"));
        }
    }

    let sql = format!(
        "{SCHEDULE_SELECT} WHERE {} ORDER BY s.year DESC, s.week_number DESC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), map_schedule_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn schedule_get_by_id(
    engine: &DesktopEngine,
    input: &IdParams,
) -> Result<Option<ProductionScheduleDetail>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    schedule_get_by_id_conn(&conn, &tenant_id, &input.id)
}

pub fn schedule_save(
    engine: &DesktopEngine,
    input: &SaveProductionScheduleInput,
) -> Result<ProductionScheduleDetail, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let week_code = input.week_code.trim().to_uppercase();
    let label = input.label.trim().to_string();
    if week_code.is_empty() || label.is_empty() {
        return Err(DesktopError::Business(
            "Completa la clave y el nombre de la semana laboral.".into(),
        ));
    }
    let year = if input.year > 0 { input.year } else { 2026 };
    let week_number = if input.week_number > 0 {
        input.week_number
    } else {
        1
    };
    let capacity_pairs = if input.capacity_pairs > 0 {
        input.capacity_pairs.max(100)
    } else {
        1200
    };
    let status = clean_opt(input.status.as_deref()).unwrap_or_else(|| "open".to_string());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        tx.execute(
            "UPDATE production_schedules SET
               week_code = ?1, year = ?2, week_number = ?3, label = ?4,
               start_date = ?5, end_date = ?6, capacity_pairs = ?7, status = ?8,
               supervisor_name = ?9, notes = ?10, updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?11 AND id = ?12",
            params![
                week_code,
                year,
                week_number,
                label,
                input.start_date,
                input.end_date,
                capacity_pairs,
                status,
                clean_opt(input.supervisor_name.as_deref()),
                clean_opt(input.notes.as_deref()),
                tenant_id,
                existing_id,
            ],
        )?;
        existing_id
    } else {
        let existing_by_code: Option<String> = tx
            .query_row(
                "SELECT id FROM production_schedules WHERE tenant_id = ?1 AND week_code = ?2 LIMIT 1",
                params![tenant_id, week_code],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(found_id) = existing_by_code {
            tx.execute(
                "UPDATE production_schedules SET
                   year = ?1, week_number = ?2, label = ?3, start_date = ?4, end_date = ?5,
                   capacity_pairs = ?6, status = ?7, supervisor_name = ?8, notes = ?9,
                   updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?10 AND id = ?11",
                params![
                    year,
                    week_number,
                    label,
                    input.start_date,
                    input.end_date,
                    capacity_pairs,
                    status,
                    clean_opt(input.supervisor_name.as_deref()),
                    clean_opt(input.notes.as_deref()),
                    tenant_id,
                    found_id,
                ],
            )?;
            found_id
        } else {
            let new_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO production_schedules (
                   id, tenant_id, week_code, year, week_number, label,
                   start_date, end_date, capacity_pairs, status, supervisor_name, notes,
                   created_at, updated_at, version
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now','utc'), datetime('now','utc'), 1)",
                params![
                    new_id,
                    tenant_id,
                    week_code,
                    year,
                    week_number,
                    label,
                    input.start_date,
                    input.end_date,
                    capacity_pairs,
                    status,
                    clean_opt(input.supervisor_name.as_deref()),
                    clean_opt(input.notes.as_deref()),
                ],
            )?;
            new_id
        }
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SCHEDULES_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&id),
        &format!("Semana laboral guardada: {week_code} ({label})"),
        None,
        "success",
    );
    tx.commit()?;

    schedule_get_by_id_conn(&conn, &tenant_id, &id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar la semana laboral.".into()))
}

pub fn schedule_assign_orders(
    engine: &DesktopEngine,
    input: &AssignOrdersToScheduleParams,
) -> Result<ProductionScheduleDetail, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let clean_order_ids: Vec<String> = {
        let mut seen = HashSet::new();
        input
            .order_ids
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .filter_map(|s| clean_opt(Some(s)))
            .filter(|s| seen.insert(s.clone()))
            .collect()
    };
    let clean_item_ids: Vec<String> = {
        let mut seen = HashSet::new();
        input
            .item_ids
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .filter_map(|s| clean_opt(Some(s)))
            .filter(|s| seen.insert(s.clone()))
            .collect()
    };
    if clean_order_ids.is_empty() && clean_item_ids.is_empty() {
        return Err(DesktopError::Business(
            "Selecciona al menos una partida de calzado o pedido para programar y asignar su tarjeta de producción.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let sched_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM production_schedules WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.schedule_id],
            |r| r.get(0),
        )
        .optional()?;
    if sched_exists.is_none() {
        return Err(DesktopError::Business(
            "La semana laboral seleccionada no existe.".into(),
        ));
    }

    let tx = conn.transaction()?;

    if let Some(ref item_notes) = input.item_notes {
        for (item_id, note_val) in item_notes {
            let clean_note = clean_opt(Some(note_val));
            tx.execute(
                "UPDATE production_order_items SET notes = ?1, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![clean_note, tenant_id, item_id],
            )?;
            tx.execute(
                "UPDATE production_cards SET notes = ?1, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND (order_item_id = ?3 OR customers_breakdown_json LIKE ?4)",
                params![clean_note, tenant_id, item_id, format!("%{item_id}%")],
            )?;
        }
    }

    let mut touched_order_ids: HashSet<String> = clean_order_ids.iter().cloned().collect();
    if !clean_item_ids.is_empty() {
        let mut args = vec![SqlValue::Text(tenant_id.clone())];
        let ph: Vec<String> = clean_item_ids
            .iter()
            .map(|id| format!("?{}", push_sql_text(&mut args, id.clone())))
            .collect();
        let sql = format!(
            "SELECT DISTINCT production_order_id FROM production_order_items
             WHERE tenant_id = ?1 AND id IN ({})",
            ph.join(",")
        );
        let mut stmt = tx.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(args), |r| r.get::<_, String>(0))?;
        let mut distinct_orders = Vec::new();
        for r in rows {
            let oid = r?;
            touched_order_ids.insert(oid.clone());
            distinct_orders.push(oid);
        }
        drop(stmt);
        for oid in distinct_orders {
            tx.execute(
                "UPDATE production_orders SET
                   schedule_id = ?1,
                   status = CASE WHEN status = 'pending' THEN 'scheduled' ELSE status END,
                   updated_at = datetime('now','utc'),
                   version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![input.schedule_id, tenant_id, oid],
            )?;
        }
    } else {
        for oid in &clean_order_ids {
            tx.execute(
                "UPDATE production_orders SET
                   schedule_id = ?1,
                   status = CASE WHEN status = 'pending' THEN 'scheduled' ELSE status END,
                   updated_at = datetime('now','utc'),
                   version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![input.schedule_id, tenant_id, oid],
            )?;
        }
    }

    if input.generate_cards != Some(false) {
        build_or_sync_work_order_and_consolidated_cards(
            &tx,
            &tenant_id,
            &input.schedule_id,
            &clean_order_ids,
            input.work_order_title.as_deref(),
            input.notes.as_deref(),
            Some(&clean_item_ids),
            input.manual_card_folios.as_ref(),
            input.manual_card_folio.as_deref(),
        )?;
    }

    let card_lookup = build_tenant_card_lookup(&tx, &tenant_id)?;
    for oid in &touched_order_ids {
        let mut stmt = tx.prepare(
            "SELECT id FROM production_order_items WHERE tenant_id = ?1 AND production_order_id = ?2",
        )?;
        let item_rows = stmt.query_map(params![tenant_id, oid], |r| r.get::<_, String>(0))?;
        let mut total_items = 0usize;
        let mut sched_items = 0usize;
        for it in item_rows {
            let iid = it?;
            total_items += 1;
            if card_lookup.card_by_order_item_id.contains_key(&iid) {
                sched_items += 1;
            }
        }
        drop(stmt);

        let new_st = if total_items > 0 && sched_items >= total_items {
            "scheduled"
        } else if sched_items > 0 {
            "partially_scheduled"
        } else {
            "pending"
        };

        let res = tx.execute(
            "UPDATE production_orders SET
               schedule_id = ?1,
               status = CASE WHEN status IN ('pending','partially_scheduled','scheduled') THEN ?2 ELSE status END,
               updated_at = datetime('now','utc'),
               version = version + 1
             WHERE tenant_id = ?3 AND id = ?4",
            params![input.schedule_id, new_st, tenant_id, oid],
        );
        if let Err(err) = res {
            if new_st == "partially_scheduled" && is_check_constraint_err(&err) {
                tx.execute(
                    "UPDATE production_orders SET
                       schedule_id = ?1,
                       status = CASE WHEN status IN ('pending','scheduled') THEN 'scheduled' ELSE status END,
                       updated_at = datetime('now','utc'),
                       version = version + 1
                     WHERE tenant_id = ?2 AND id = ?3",
                    params![input.schedule_id, tenant_id, oid],
                )?;
            } else {
                return Err(err.into());
            }
        }
    }

    tx.execute(
        "UPDATE production_schedules SET
           status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END,
           updated_at = datetime('now','utc')
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.schedule_id],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SCHEDULES_ASSIGNORDERS",
        "production",
        "INFO",
        Some("production"),
        Some(&input.schedule_id),
        &format!("Pedidos/partidas programados en semana {}", input.schedule_id),
        None,
        "success",
    );
    tx.commit()?;

    schedule_get_by_id_conn(&conn, &tenant_id, &input.schedule_id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar la semana laboral.".into()))
}

pub fn work_orders_list(
    engine: &DesktopEngine,
    input: &WorkOrdersListParams,
) -> Result<Vec<ProductionWorkOrderRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    work_orders_list_conn(&conn, &tenant_id, input)
}

pub fn cards_list(
    engine: &DesktopEngine,
    input: &CardsListParams,
) -> Result<Vec<ProductionCardRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    cards_list_conn(&conn, &tenant_id, input)
}

pub fn card_update_stage(
    engine: &DesktopEngine,
    input: &UpdateCardStageParams,
) -> Result<ProductionCardRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let existing: Option<(Option<String>, Option<String>, String, String)> = conn
        .query_row(
            "SELECT work_order_id, production_order_id, customers_breakdown_json, stage_history_json
             FROM production_cards WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    let Some((work_order_id, production_order_id, breakdown_json, stage_history_json)) = existing
    else {
        return Err(DesktopError::Business(
            "Tarjeta de producción no encontrada.".into(),
        ));
    };

    let mut history: Vec<Value> = serde_json::from_str(&stage_history_json).unwrap_or_default();
    let note = clean_opt(input.notes.as_deref())
        .unwrap_or_else(|| format!("Avance a departamento: {}", input.stage));
    history.push(json!({
        "stage": input.stage,
        "timestamp": now_iso_utc(),
        "note": note,
    }));

    let breakdown = parse_customers_breakdown(Some(&breakdown_json));
    let mut affected_order_ids: Vec<String> = Vec::new();
    let mut seen_oids = HashSet::new();
    if let Some(oid) = clean_str_opt(production_order_id) {
        if seen_oids.insert(oid.clone()) {
            affected_order_ids.push(oid);
        }
    }
    for b in breakdown {
        if !b.order_id.is_empty() && seen_oids.insert(b.order_id.clone()) {
            affected_order_ids.push(b.order_id);
        }
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE production_cards SET
           current_stage = ?1,
           stage_history_json = ?2,
           updated_at = datetime('now','utc'),
           version = version + 1
         WHERE tenant_id = ?3 AND id = ?4",
        params![
            input.stage,
            serde_json::to_string(&history)?,
            tenant_id,
            input.id,
        ],
    )?;

    if let Some(ref woid) = clean_str_opt(work_order_id) {
        let mut stmt = tx.prepare(
            "SELECT current_stage FROM production_cards WHERE tenant_id = ?1 AND work_order_id = ?2",
        )?;
        let stages: Vec<String> = stmt
            .query_map(params![tenant_id, woid], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        if !stages.is_empty() {
            let all_done = stages.iter().all(|s| s == "terminado");
            let any_started = stages.iter().any(|s| s != "programado");
            let wo_status = if all_done {
                "completed"
            } else if any_started {
                "in_production"
            } else {
                "scheduled"
            };
            tx.execute(
                "UPDATE production_work_orders SET status = ?1, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![wo_status, tenant_id, woid],
            )?;
        }
    }

    for ord_id in affected_order_ids {
        let mut stmt = tx.prepare(
            "SELECT current_stage FROM production_cards
             WHERE tenant_id = ?1 AND (production_order_id = ?2 OR customers_breakdown_json LIKE ?3)",
        )?;
        let stages: Vec<String> = stmt
            .query_map(params![tenant_id, ord_id, format!("%{ord_id}%")], |r| {
                r.get(0)
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        if !stages.is_empty() {
            let all_done = stages.iter().all(|s| s == "terminado");
            let any_started = stages.iter().any(|s| s != "programado");
            let next_order_status = if all_done {
                "completed"
            } else if any_started {
                "in_production"
            } else {
                "scheduled"
            };
            tx.execute(
                "UPDATE production_orders SET status = ?1, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![next_order_status, tenant_id, ord_id],
            )?;
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CARDS_UPDATESTAGE",
        "production",
        "INFO",
        Some("production"),
        Some(&input.id),
        &format!("Tarjeta {} avanzada a {}", input.id, input.stage),
        None,
        "success",
    );
    tx.commit()?;

    conn.query_row(
        &format!("{CARD_SELECT} WHERE c.tenant_id = ?1 AND c.id = ?2"),
        params![tenant_id, input.id],
        map_card_row,
    )
    .map_err(DesktopError::from)
}

pub fn card_update_specs(
    engine: &DesktopEngine,
    input: &UpdateCardSpecsParams,
) -> Result<UpdateCardSpecsResult, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let existing: Option<(Option<String>, String, String, String, String)> = conn
        .query_row(
            "SELECT order_item_id, customers_breakdown_json, modelo, material_corte, color
             FROM production_cards WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.card_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;
    let Some((order_item_id, breakdown_json, prev_modelo, prev_corte, prev_color)) = existing
    else {
        return Err(DesktopError::Business(
            "Tarjeta de producción no encontrada.".into(),
        ));
    };

    let new_modelo = input
        .modelo
        .as_deref()
        .map(|s| s.trim().to_string())
        .unwrap_or(prev_modelo);
    let new_corte = input
        .material_corte
        .as_deref()
        .map(|s| s.trim().to_string())
        .unwrap_or(prev_corte);
    let new_color = input
        .color
        .as_deref()
        .map(|s| s.trim().to_string())
        .unwrap_or(prev_color);

    let mut item_ids = HashSet::new();
    if let Some(oiid) = clean_str_opt(order_item_id) {
        item_ids.insert(oiid);
    }
    for bd in parse_customers_breakdown(Some(&breakdown_json)) {
        if !bd.order_item_id.is_empty() {
            item_ids.insert(bd.order_item_id);
        }
    }

    let mut updated_order_item = false;
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE production_cards
         SET modelo = ?1, material_corte = ?2, color = ?3, updated_at = datetime('now','utc')
         WHERE tenant_id = ?4 AND id = ?5",
        params![new_modelo, new_corte, new_color, tenant_id, input.card_id],
    )?;

    for item_id in item_ids {
        tx.execute(
            "UPDATE production_order_items
             SET modelo = ?1, material_corte = ?2, color = ?3, updated_at = datetime('now','utc')
             WHERE tenant_id = ?4 AND id = ?5",
            params![new_modelo, new_corte, new_color, tenant_id, item_id],
        )?;
        updated_order_item = true;
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CARDS_UPDATESPECS",
        "production",
        "INFO",
        Some("production"),
        Some(&input.card_id),
        &format!("Especificaciones de tarjeta actualizadas: {}", input.card_id),
        None,
        "success",
    );
    tx.commit()?;

    let card = conn.query_row(
        &format!("{CARD_SELECT} WHERE c.tenant_id = ?1 AND c.id = ?2"),
        params![tenant_id, input.card_id],
        map_card_row,
    )?;

    Ok(UpdateCardSpecsResult {
        card,
        updated_order_item,
    })
}

pub fn cards_mark_printed(
    engine: &DesktopEngine,
    input: &CardsMarkPrintedParams,
) -> Result<CardsMarkPrintedResult, DesktopError> {
    let sess = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    if input.card_ids.is_empty() {
        return Ok(CardsMarkPrintedResult { ok: true, count: 0 });
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;
    for id in &input.card_ids {
        tx.execute(
            "UPDATE production_cards SET
               printed_count = printed_count + 1,
               last_printed_at = datetime('now','utc'),
               updated_at = datetime('now','utc')
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, id],
        )?;
    }
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CARDS_MARKPRINTED",
        "production",
        "INFO",
        Some("production"),
        input.card_ids.first().map(|s| s.as_str()),
        &format!("Tarjetas marcadas como impresas: {}", input.card_ids.len()),
        None,
        "success",
    );
    tx.commit()?;
    Ok(CardsMarkPrintedResult {
        ok: true,
        count: input.card_ids.len(),
    })
}

pub fn stats(
    engine: &DesktopEngine,
    input: &StatsParams,
) -> Result<ProductionStatsSummary, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let (pending_orders_count, pending_pairs_total): (i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(total_pairs), 0)
         FROM production_orders
         WHERE tenant_id = ?1 AND (schedule_id IS NULL OR status = 'pending')",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;

    let active_schedules_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_schedules
         WHERE tenant_id = ?1 AND status IN ('open','in_progress')",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let mut wo_where = vec!["tenant_id = ?1".to_string(), "status != 'cancelled'".to_string()];
    let mut wo_args = vec![SqlValue::Text(tenant_id.clone())];
    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        let idx = push_sql_text(&mut wo_args, sid);
        wo_where.push(format!("schedule_id = ?{idx}"));
    }
    let work_orders_count: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) FROM production_work_orders WHERE {}",
            wo_where.join(" AND ")
        ),
        params_from_iter(wo_args),
        |r| r.get(0),
    )?;

    let mut st_where = vec!["tenant_id = ?1".to_string()];
    let mut st_args = vec![SqlValue::Text(tenant_id.clone())];
    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        let idx = push_sql_text(&mut st_args, sid);
        st_where.push(format!("schedule_id = ?{idx}"));
    }
    let mut st_stmt = conn.prepare(&format!(
        "SELECT current_stage, COUNT(*), COALESCE(SUM(total_pairs), 0)
         FROM production_cards WHERE {} GROUP BY current_stage",
        st_where.join(" AND ")
    ))?;
    let st_rows = st_stmt.query_map(params_from_iter(st_args), |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
        ))
    })?;
    let mut stage_counts: HashMap<String, (i64, i64)> = HashMap::new();
    for r in st_rows {
        let (st, c, p) = r?;
        stage_counts.insert(st, (c, p));
    }

    let stages = [
        "programado",
        "corte",
        "pespunte",
        "montado",
        "ensuelado",
        "adorno_empaque",
        "terminado",
    ];
    let mut by_stage = HashMap::new();
    let mut total_cards_active = 0i64;
    let mut scheduled_pairs_this_week = 0i64;
    let mut cards_completed_count = 0i64;

    for st in stages {
        let (cards, pairs) = stage_counts.get(st).copied().unwrap_or((0, 0));
        by_stage.insert(st.to_string(), StageCountPair { cards, pairs });
        scheduled_pairs_this_week += pairs;
        if st == "terminado" {
            cards_completed_count += cards;
        } else {
            total_cards_active += cards;
        }
    }

    let low_stock_materials_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_materials
         WHERE tenant_id = ?1 AND is_active = 1 AND stock_on_hand <= reorder_point",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let req_report = calculate_material_requirements_conn(&conn, &tenant_id, None)?;

    Ok(ProductionStatsSummary {
        pending_orders_count,
        pending_pairs_total,
        active_schedules_count,
        work_orders_count,
        scheduled_pairs_this_week,
        total_cards_active,
        cards_completed_count,
        low_stock_materials_count,
        shortage_materials_count: req_report.shortages_count,
        by_stage,
    })
}

// ============================================================================
// 3. Almacén de Insumos de Producción y MRP (11 funciones públicas)
// ============================================================================

pub fn material_suppliers_list(
    engine: &DesktopEngine,
    input: &MaterialSuppliersListParams,
) -> Result<Vec<ProductionMaterialSupplierRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string(), "is_active = 1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(code LIKE ?{idx} OR name LIKE ?{idx} OR specialty LIKE ?{idx} OR IFNULL(contact_name,'') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "SELECT id, tenant_id, code, name, specialty, contact_name, phone, email,
                address, city, lead_time_days, payment_terms, notes, is_active, created_at, updated_at
         FROM production_material_suppliers
         WHERE {} ORDER BY name ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), |r| {
        Ok(ProductionMaterialSupplierRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            code: r.get(2)?,
            name: r.get(3)?,
            specialty: r.get(4)?,
            contact_name: r.get(5)?,
            phone: r.get(6)?,
            email: r.get(7)?,
            address: r.get(8)?,
            city: r.get(9)?,
            lead_time_days: r.get(10)?,
            payment_terms: r.get(11)?,
            notes: r.get(12)?,
            is_active: r.get(13)?,
            created_at: r.get(14)?,
            updated_at: r.get(15)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn material_supplier_save(
    engine: &DesktopEngine,
    input: &SaveProductionMaterialSupplierInput,
) -> Result<ProductionMaterialSupplierRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "Ingresa el nombre del proveedor de insumos.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let code = match clean_opt(input.code.as_deref()) {
        Some(c) => c.to_uppercase(),
        None => {
            let count: i64 = tx.query_row(
                "SELECT COUNT(*) FROM production_material_suppliers WHERE tenant_id = ?1",
                params![tenant_id],
                |r| r.get(0),
            )?;
            format!("PROV-INS-{:03}", count + 1)
        }
    };
    let specialty = clean_opt(input.specialty.as_deref())
        .unwrap_or_else(|| "Pieles, Sintéticos y Suelas".to_string());
    let city = clean_opt(input.city.as_deref()).unwrap_or_else(|| "León, Gto.".to_string());
    let lead_time_days = input.lead_time_days.unwrap_or(3).max(1);
    let payment_terms = clean_opt(input.payment_terms.as_deref())
        .unwrap_or_else(|| "Contado / 15 días".to_string());

    let id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        tx.execute(
            "UPDATE production_material_suppliers SET
               code = ?1, name = ?2, specialty = ?3, contact_name = ?4, phone = ?5, email = ?6,
               address = ?7, city = ?8, lead_time_days = ?9, payment_terms = ?10, notes = ?11,
               updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?12 AND id = ?13",
            params![
                code,
                name,
                specialty,
                clean_opt(input.contact_name.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.address.as_deref()),
                city,
                lead_time_days,
                payment_terms,
                clean_opt(input.notes.as_deref()),
                tenant_id,
                existing_id,
            ],
        )?;
        existing_id
    } else {
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO production_material_suppliers (
               id, tenant_id, code, name, specialty, contact_name, phone, email,
               address, city, lead_time_days, payment_terms, notes, is_active,
               created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                code,
                name,
                specialty,
                clean_opt(input.contact_name.as_deref()),
                clean_opt(input.phone.as_deref()),
                clean_opt(input.email.as_deref()),
                clean_opt(input.address.as_deref()),
                city,
                lead_time_days,
                payment_terms,
                clean_opt(input.notes.as_deref()),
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
        "MATERIALSUPPLIERS_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&id),
        &format!("Proveedor de insumos guardado: {name}"),
        None,
        "success",
    );
    tx.commit()?;

    conn.query_row(
        "SELECT id, tenant_id, code, name, specialty, contact_name, phone, email,
                address, city, lead_time_days, payment_terms, notes, is_active, created_at, updated_at
         FROM production_material_suppliers WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, id],
        |r| {
            Ok(ProductionMaterialSupplierRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                code: r.get(2)?,
                name: r.get(3)?,
                specialty: r.get(4)?,
                contact_name: r.get(5)?,
                phone: r.get(6)?,
                email: r.get(7)?,
                address: r.get(8)?,
                city: r.get(9)?,
                lead_time_days: r.get(10)?,
                payment_terms: r.get(11)?,
                notes: r.get(12)?,
                is_active: r.get(13)?,
                created_at: r.get(14)?,
                updated_at: r.get(15)?,
            })
        },
    )
    .map_err(DesktopError::from)
}

const MATERIAL_SELECT: &str = "
  SELECT
    m.id,
    m.tenant_id,
    m.code,
    m.name,
    m.category,
    m.unit,
    m.color,
    m.size_range,
    m.stock_on_hand,
    m.stock_reserved,
    MAX(0, m.stock_on_hand - m.stock_reserved),
    m.min_stock,
    m.reorder_point,
    m.cost_unit,
    m.yield_per_pair,
    m.default_supplier_id,
    s.name,
    s.phone,
    m.warehouse_location,
    m.notes,
    m.is_active,
    m.created_at,
    m.updated_at
  FROM production_materials m
  LEFT JOIN production_material_suppliers s ON s.id = m.default_supplier_id AND s.tenant_id = m.tenant_id
";

fn map_material_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionMaterialRow> {
    let stock_on_hand: f64 = r.get(8)?;
    let reorder_point: f64 = r.get(12)?;
    Ok(ProductionMaterialRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        category: r.get(4)?,
        unit: r.get(5)?,
        color: r.get(6)?,
        size_range: r.get(7)?,
        stock_on_hand,
        stock_reserved: r.get(9)?,
        stock_available: r.get(10)?,
        min_stock: r.get(11)?,
        reorder_point,
        cost_unit: r.get(13)?,
        yield_per_pair: r.get(14)?,
        default_supplier_id: r.get(15)?,
        default_supplier_name: r.get(16)?,
        default_supplier_phone: r.get(17)?,
        warehouse_location: r.get(18)?,
        notes: r.get(19)?,
        is_active: r.get(20)?,
        is_low_stock: stock_on_hand <= reorder_point,
        created_at: r.get(21)?,
        updated_at: r.get(22)?,
    })
}

fn materials_list_conn(
    conn: &Connection,
    tenant_id: &str,
    input: &MaterialsListParams,
) -> Result<Vec<ProductionMaterialRow>, DesktopError> {
    let mut where_parts = vec!["m.tenant_id = ?1".to_string(), "m.is_active = 1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];

    if let Some(cat) = clean_opt(input.category.as_deref()) {
        let idx = push_sql_text(&mut args, cat);
        where_parts.push(format!("m.category = ?{idx}"));
    }
    if input.only_low_stock == Some(true) {
        where_parts.push("m.stock_on_hand <= m.reorder_point".to_string());
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(m.code LIKE ?{idx} OR m.name LIKE ?{idx} OR IFNULL(m.color,'') LIKE ?{idx} OR IFNULL(s.name,'') LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "{MATERIAL_SELECT}
         WHERE {}
         ORDER BY
           CASE m.category
             WHEN 'corte' THEN 1
             WHEN 'forro' THEN 2
             WHEN 'suela' THEN 3
             WHEN 'planta' THEN 4
             WHEN 'pegamento_quimico' THEN 5
             WHEN 'herraje_adorno' THEN 6
             ELSE 7
           END ASC,
           m.name ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), map_material_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn materials_list(
    engine: &DesktopEngine,
    input: &MaterialsListParams,
) -> Result<Vec<ProductionMaterialRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    materials_list_conn(&conn, &tenant_id, input)
}

pub fn material_save(
    engine: &DesktopEngine,
    input: &SaveProductionMaterialInput,
) -> Result<ProductionMaterialRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "Ingresa el nombre del insumo o material.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;
    let is_update = clean_opt(input.id.as_deref()).is_some();

    let code = match clean_opt(input.code.as_deref()) {
        Some(c) => c.to_uppercase(),
        None => {
            let count: i64 = tx.query_row(
                "SELECT COUNT(*) FROM production_materials WHERE tenant_id = ?1",
                params![tenant_id],
                |r| r.get(0),
            )?;
            format!("INS-{:04}", count + 1)
        }
    };

    let category = clean_opt(Some(&input.category)).unwrap_or_else(|| "corte".to_string());
    let unit = clean_opt(Some(&input.unit)).unwrap_or_else(|| "dm2".to_string());
    let stock_on_hand = round2(input.stock_on_hand.unwrap_or(0.0));
    let min_stock = round2(input.min_stock.unwrap_or(20.0));
    let reorder_point = round2(input.reorder_point.unwrap_or_else(|| (min_stock * 1.5).max(40.0)));
    let cost_unit = round2(input.cost_unit.unwrap_or(0.0));
    let yield_per_pair = round2(input.yield_per_pair.unwrap_or(1.0)).max(0.01);
    let warehouse_location = clean_opt(input.warehouse_location.as_deref())
        .unwrap_or_else(|| "Almacén Insumos · Pasillo A".to_string());

    let id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        tx.execute(
            "UPDATE production_materials SET
               code = ?1, name = ?2, category = ?3, unit = ?4, color = ?5, size_range = ?6,
               stock_on_hand = ?7, min_stock = ?8, reorder_point = ?9, cost_unit = ?10, yield_per_pair = ?11,
               default_supplier_id = ?12, warehouse_location = ?13, notes = ?14,
               updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?15 AND id = ?16",
            params![
                code,
                name,
                category,
                unit,
                clean_opt(input.color.as_deref()),
                clean_opt(input.size_range.as_deref()),
                stock_on_hand,
                min_stock,
                reorder_point,
                cost_unit,
                yield_per_pair,
                clean_opt(input.default_supplier_id.as_deref()),
                warehouse_location,
                clean_opt(input.notes.as_deref()),
                tenant_id,
                existing_id,
            ],
        )?;
        existing_id
    } else {
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO production_materials (
               id, tenant_id, code, name, category, unit, color, size_range,
               stock_on_hand, stock_reserved, min_stock, reorder_point, cost_unit, yield_per_pair,
               default_supplier_id, warehouse_location, notes, is_active,
               created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 1, datetime('now','utc'), datetime('now','utc'), 1)",
            params![
                new_id,
                tenant_id,
                code,
                name,
                category,
                unit,
                clean_opt(input.color.as_deref()),
                clean_opt(input.size_range.as_deref()),
                stock_on_hand,
                min_stock,
                reorder_point,
                cost_unit,
                yield_per_pair,
                clean_opt(input.default_supplier_id.as_deref()),
                warehouse_location,
                clean_opt(input.notes.as_deref()),
            ],
        )?;
        new_id
    };

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "production_material",
        &id,
        if is_update { "update" } else { "create" },
        json!({ "id": id, "code": code, "stockOnHand": stock_on_hand }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "MATERIALS_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&id),
        &format!("Insumo guardado: {code} ({name})"),
        None,
        "success",
    );
    tx.commit()?;

    conn.query_row(
        &format!("{MATERIAL_SELECT} WHERE m.tenant_id = ?1 AND m.id = ?2"),
        params![tenant_id, id],
        map_material_row,
    )
    .map_err(DesktopError::from)
}

pub fn material_adjust(
    engine: &DesktopEngine,
    input: &AdjustMaterialStockParams,
) -> Result<ProductionMaterialRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing: Option<f64> = tx
        .query_row(
            "SELECT stock_on_hand FROM production_materials WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(cur_stock) = existing else {
        return Err(DesktopError::Business(
            "Insumo no encontrado en Almacén de Insumos.".into(),
        ));
    };

    let delta = if input.delta.is_finite() {
        input.delta
    } else {
        0.0
    };
    let new_stock = round2(cur_stock + delta).max(0.0);
    tx.execute(
        "UPDATE production_materials SET
           stock_on_hand = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND id = ?3",
        params![new_stock, tenant_id, input.id],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "MATERIALS_ADJUST",
        "production",
        "INFO",
        Some("production"),
        Some(&input.id),
        &format!(
            "Stock de insumo {} ajustado ({delta:+.2} -> {new_stock:.2}){}",
            input.id,
            clean_opt(input.reason.as_deref())
                .map(|r| format!(": {r}"))
                .unwrap_or_default()
        ),
        None,
        "success",
    );
    tx.commit()?;

    conn.query_row(
        &format!("{MATERIAL_SELECT} WHERE m.tenant_id = ?1 AND m.id = ?2"),
        params![tenant_id, input.id],
        map_material_row,
    )
    .map_err(DesktopError::from)
}

fn next_material_po_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_material_purchases WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("OC-INS-{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM production_material_purchases WHERE tenant_id = ?1 AND po_folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

fn material_purchases_list_conn(
    conn: &Connection,
    tenant_id: &str,
    supplier_id: Option<&str>,
    status: Option<&str>,
    only_id: Option<&str>,
) -> Result<Vec<ProductionMaterialPurchaseRow>, DesktopError> {
    let mut where_parts = vec!["p.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];
    if let Some(sid) = clean_opt(supplier_id) {
        let idx = push_sql_text(&mut args, sid);
        where_parts.push(format!("p.supplier_id = ?{idx}"));
    }
    if let Some(st) = clean_opt(status) {
        let idx = push_sql_text(&mut args, st);
        where_parts.push(format!("p.status = ?{idx}"));
    }
    if let Some(oid) = clean_opt(only_id) {
        let idx = push_sql_text(&mut args, oid);
        where_parts.push(format!("p.id = ?{idx}"));
    }

    let sql = format!(
        "SELECT
           p.id, p.tenant_id, p.po_folio, p.supplier_id, p.supplier_name, s.phone,
           p.schedule_id, sc.week_code, p.status, p.subtotal, p.tax_amount, p.total_amount,
           p.expected_date, p.received_at, p.received_by, p.notes, p.created_at, p.updated_at
         FROM production_material_purchases p
         LEFT JOIN production_material_suppliers s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
         LEFT JOIN production_schedules sc ON sc.id = p.schedule_id AND sc.tenant_id = p.tenant_id
         WHERE {}
         ORDER BY p.created_at DESC",
        where_parts.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), |r| {
        Ok(ProductionMaterialPurchaseRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            po_folio: r.get(2)?,
            supplier_id: r.get(3)?,
            supplier_name: r.get(4)?,
            supplier_phone: r.get(5)?,
            schedule_id: r.get(6)?,
            week_code: r.get(7)?,
            status: r.get(8)?,
            subtotal: r.get(9)?,
            tax_amount: r.get(10)?,
            total_amount: r.get(11)?,
            expected_date: r.get(12)?,
            received_at: r.get(13)?,
            received_by: r.get(14)?,
            notes: r.get(15)?,
            created_at: r.get(16)?,
            updated_at: r.get(17)?,
            items: Vec::new(),
        })
    })?;

    let mut purchases = Vec::new();
    for r in rows {
        purchases.push(r?);
    }
    if purchases.is_empty() {
        return Ok(purchases);
    }

    let mut item_args = vec![SqlValue::Text(tenant_id.to_string())];
    let ph: Vec<String> = purchases
        .iter()
        .map(|p| format!("?{}", push_sql_text(&mut item_args, p.id.clone())))
        .collect();
    let sql_items = format!(
        "SELECT id, tenant_id, purchase_id, material_id, material_code, material_name,
                category, unit, quantity_ordered, quantity_received, unit_cost, line_total, notes
         FROM production_material_purchase_items
         WHERE tenant_id = ?1 AND purchase_id IN ({})",
        ph.join(", ")
    );
    let mut item_stmt = conn.prepare(&sql_items)?;
    let item_rows = item_stmt.query_map(params_from_iter(item_args), |r| {
        Ok(ProductionMaterialPurchaseItemRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            purchase_id: r.get(2)?,
            material_id: r.get(3)?,
            material_code: r.get(4)?,
            material_name: r.get(5)?,
            category: r.get(6)?,
            unit: r.get(7)?,
            quantity_ordered: r.get(8)?,
            quantity_received: r.get(9)?,
            unit_cost: r.get(10)?,
            line_total: r.get(11)?,
            notes: r.get(12)?,
        })
    })?;

    let mut by_po: HashMap<String, Vec<ProductionMaterialPurchaseItemRow>> = HashMap::new();
    for ir in item_rows {
        let item = ir?;
        by_po.entry(item.purchase_id.clone()).or_default().push(item);
    }
    for p in &mut purchases {
        p.items = by_po.remove(&p.id).unwrap_or_default();
    }
    Ok(purchases)
}

pub fn material_purchases_list(
    engine: &DesktopEngine,
    input: &MaterialPurchasesListParams,
) -> Result<Vec<ProductionMaterialPurchaseRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    material_purchases_list_conn(
        &conn,
        &tenant_id,
        input.supplier_id.as_deref(),
        input.status.as_deref(),
        None,
    )
}

pub fn material_purchase_save(
    engine: &DesktopEngine,
    input: &SaveProductionMaterialPurchaseInput,
) -> Result<ProductionMaterialPurchaseRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let valid_items: Vec<&SaveMaterialPurchaseItemInput> = input
        .items
        .iter()
        .filter(|it| !it.material_id.trim().is_empty() && it.quantity_ordered > 0.0)
        .collect();
    if valid_items.is_empty() {
        return Err(DesktopError::Business(
            "Agrega al menos un insumo con cantidad a pedir mayor a cero.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let supplier: Option<(String, String)> = tx
        .query_row(
            "SELECT id, name FROM production_material_suppliers WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.supplier_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((supplier_id, supplier_name)) = supplier else {
        return Err(DesktopError::Business(
            "Selecciona un proveedor de insumos válido.".into(),
        ));
    };

    struct PreparedLine {
        material_id: String,
        material_code: String,
        material_name: String,
        category: String,
        unit: String,
        quantity_ordered: f64,
        unit_cost: f64,
        line_total: f64,
        notes: Option<String>,
    }

    let mut subtotal = 0.0;
    let mut prepared_lines = Vec::with_capacity(valid_items.len());
    for it in valid_items {
        let mat: Option<(String, String, String, String, String, f64)> = tx
            .query_row(
                "SELECT id, code, name, category, unit, cost_unit
                 FROM production_materials WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, it.material_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .optional()?;
        let Some((mat_id, mat_code, mat_name, mat_cat, mat_unit, mat_cost)) = mat else {
            return Err(DesktopError::Business(
                "Uno de los insumos seleccionados no existe.".into(),
            ));
        };
        let qty = round2(it.quantity_ordered);
        let cost = round2(it.unit_cost.unwrap_or(mat_cost));
        let line_total = round2(qty * cost);
        subtotal = round2(subtotal + line_total);
        prepared_lines.push(PreparedLine {
            material_id: mat_id,
            material_code: mat_code,
            material_name: mat_name,
            category: mat_cat,
            unit: mat_unit,
            quantity_ordered: qty,
            unit_cost: cost,
            line_total,
            notes: clean_opt(it.notes.as_deref()),
        });
    }

    let po_id = clean_opt(input.id.as_deref()).unwrap_or_else(|| Uuid::new_v4().to_string());
    let po_folio = next_material_po_folio(&tx, &tenant_id)?;
    let expected_date = clean_opt(input.expected_date.as_deref())
        .unwrap_or_else(|| (Utc::now() + Duration::days(3)).format("%Y-%m-%d").to_string());

    tx.execute(
        "INSERT INTO production_material_purchases (
           id, tenant_id, po_folio, supplier_id, supplier_name, schedule_id,
           status, subtotal, tax_amount, total_amount, expected_date, notes,
           created_at, updated_at, version
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'ordered', ?7, 0, ?8, ?9, ?10, datetime('now','utc'), datetime('now','utc'), 1)",
        params![
            po_id,
            tenant_id,
            po_folio,
            supplier_id,
            supplier_name,
            clean_opt(input.schedule_id.as_deref()),
            subtotal,
            subtotal,
            expected_date,
            clean_opt(input.notes.as_deref()),
        ],
    )?;

    for l in prepared_lines {
        tx.execute(
            "INSERT INTO production_material_purchase_items (
               id, tenant_id, purchase_id, material_id, material_code, material_name,
               category, unit, quantity_ordered, quantity_received, unit_cost, line_total, notes,
               created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11, ?12, datetime('now','utc'), datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                po_id,
                l.material_id,
                l.material_code,
                l.material_name,
                l.category,
                l.unit,
                l.quantity_ordered,
                l.unit_cost,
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
        "MATERIALPURCHASES_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&po_id),
        &format!("Orden de compra de insumos creada: {po_folio}"),
        None,
        "success",
    );
    tx.commit()?;

    material_purchases_list_conn(&conn, &tenant_id, None, None, Some(&po_id))?
        .into_iter()
        .next()
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar la orden de compra.".into()))
}

pub fn material_purchase_receive(
    engine: &DesktopEngine,
    input: &ReceiveMaterialPurchaseParams,
) -> Result<ProductionMaterialPurchaseRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let po_status: Option<String> = conn
        .query_row(
            "SELECT status FROM production_material_purchases WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(status) = po_status else {
        return Err(DesktopError::Business(
            "Orden de compra de insumos no encontrada.".into(),
        ));
    };
    if status == "received" {
        return Err(DesktopError::Business(
            "Esta orden de compra de insumos ya fue recibida en su totalidad en el almacén.".into(),
        ));
    }

    let mut stmt = conn.prepare(
        "SELECT id, material_id, quantity_ordered, IFNULL(quantity_received, 0), unit_cost
         FROM production_material_purchase_items
         WHERE tenant_id = ?1 AND purchase_id = ?2",
    )?;
    let items: Vec<(String, String, f64, f64, f64)> = stmt
        .query_map(params![tenant_id, input.id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let tx = conn.transaction()?;

    if let Some(ref req_items) = input.items {
        if !req_items.is_empty() {
            let mut receive_map = HashMap::new();
            for req in req_items {
                receive_map.insert(req.item_id.clone(), req.quantity_to_receive.max(0.0));
            }
            for (item_id, mat_id, _qty_ord, qty_rec, unit_cost) in &items {
                let qty_to_receive = receive_map.get(item_id).copied().unwrap_or(0.0);
                if qty_to_receive > 0.0 {
                    let new_rec = qty_rec + qty_to_receive;
                    tx.execute(
                        "UPDATE production_materials SET
                           stock_on_hand = stock_on_hand + ?1,
                           cost_unit = CASE WHEN ?2 > 0 THEN ?2 ELSE cost_unit END,
                           updated_at = datetime('now','utc'),
                           version = version + 1
                         WHERE tenant_id = ?3 AND id = ?4",
                        params![qty_to_receive, unit_cost, tenant_id, mat_id],
                    )?;
                    tx.execute(
                        "UPDATE production_material_purchase_items SET
                           quantity_received = ?1, updated_at = datetime('now','utc')
                         WHERE tenant_id = ?2 AND id = ?3",
                        params![new_rec, tenant_id, item_id],
                    )?;
                }
            }
        } else {
            for (item_id, mat_id, qty_ord, qty_rec, unit_cost) in &items {
                let pending = (qty_ord - qty_rec).max(0.0);
                if pending > 0.0 {
                    tx.execute(
                        "UPDATE production_materials SET
                           stock_on_hand = stock_on_hand + ?1,
                           cost_unit = CASE WHEN ?2 > 0 THEN ?2 ELSE cost_unit END,
                           updated_at = datetime('now','utc'),
                           version = version + 1
                         WHERE tenant_id = ?3 AND id = ?4",
                        params![pending, unit_cost, tenant_id, mat_id],
                    )?;
                    tx.execute(
                        "UPDATE production_material_purchase_items SET
                           quantity_received = ?1, updated_at = datetime('now','utc')
                         WHERE tenant_id = ?2 AND id = ?3",
                        params![qty_ord, tenant_id, item_id],
                    )?;
                }
            }
        }
    } else {
        for (item_id, mat_id, qty_ord, qty_rec, unit_cost) in &items {
            let pending = (qty_ord - qty_rec).max(0.0);
            if pending > 0.0 {
                tx.execute(
                    "UPDATE production_materials SET
                       stock_on_hand = stock_on_hand + ?1,
                       cost_unit = CASE WHEN ?2 > 0 THEN ?2 ELSE cost_unit END,
                       updated_at = datetime('now','utc'),
                       version = version + 1
                     WHERE tenant_id = ?3 AND id = ?4",
                    params![pending, unit_cost, tenant_id, mat_id],
                )?;
                tx.execute(
                    "UPDATE production_material_purchase_items SET
                       quantity_received = ?1, updated_at = datetime('now','utc')
                     WHERE tenant_id = ?2 AND id = ?3",
                    params![qty_ord, tenant_id, item_id],
                )?;
            }
        }
    }

    let mut check_stmt = tx.prepare(
        "SELECT quantity_ordered, IFNULL(quantity_received, 0)
         FROM production_material_purchase_items
         WHERE tenant_id = ?1 AND purchase_id = ?2",
    )?;
    let updated_items: Vec<(f64, f64)> = check_stmt
        .query_map(params![tenant_id, input.id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(check_stmt);

    let all_completed = !updated_items.is_empty() && updated_items.iter().all(|(o, r)| *r >= *o);
    let any_received = updated_items.iter().any(|(_, r)| *r > 0.0);
    let new_status = if all_completed {
        "received"
    } else if any_received {
        "partially_received"
    } else {
        "ordered"
    };
    let received_by = clean_opt(input.received_by.as_deref())
        .unwrap_or_else(|| "Almacenista de Insumos".to_string());

    let upd_res = tx.execute(
        "UPDATE production_material_purchases SET
           status = ?1,
           received_at = CASE WHEN ?1 = 'received' THEN datetime('now','utc') ELSE COALESCE(received_at, datetime('now','utc')) END,
           received_by = ?2,
           updated_at = datetime('now','utc'),
           version = version + 1
         WHERE tenant_id = ?3 AND id = ?4",
        params![new_status, received_by, tenant_id, input.id],
    );
    if let Err(err) = upd_res {
        if new_status == "partially_received" && is_check_constraint_err(&err) {
            tx.execute(
                "UPDATE production_material_purchases SET
                   status = 'partial',
                   received_at = COALESCE(received_at, datetime('now','utc')),
                   received_by = ?1,
                   updated_at = datetime('now','utc'),
                   version = version + 1
                 WHERE tenant_id = ?2 AND id = ?3",
                params![received_by, tenant_id, input.id],
            )?;
        } else {
            return Err(err.into());
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "MATERIALPURCHASES_RECEIVE",
        "production",
        "INFO",
        Some("production"),
        Some(&input.id),
        &format!("Recepción de orden de compra de insumos {} ({new_status})", input.id),
        None,
        "success",
    );
    tx.commit()?;

    material_purchases_list_conn(&conn, &tenant_id, None, None, Some(&input.id))?
        .into_iter()
        .next()
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar la orden de compra.".into()))
}

fn calculate_material_requirements_conn(
    conn: &Connection,
    tenant_id: &str,
    schedule_id: Option<&str>,
) -> Result<ProductionMaterialRequirementsReport, DesktopError> {
    let clean_sid = clean_opt(schedule_id);
    let schedule_info: Option<(String, String, String)> = if let Some(ref sid) = clean_sid {
        conn.query_row(
            "SELECT id, week_code, label FROM production_schedules WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, sid],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
    } else {
        None
    };

    let mut where_orders = vec![
        "o.tenant_id = ?1".to_string(),
        "o.status NOT IN ('completed','cancelled')".to_string(),
    ];
    let mut order_args = vec![SqlValue::Text(tenant_id.to_string())];
    if let Some(ref sid) = clean_sid {
        let idx = push_sql_text(&mut order_args, sid.clone());
        where_orders.push(format!("o.schedule_id = ?{idx}"));
    }

    struct ActiveDemandItem {
        total_pairs: i64,
        estilo: String,
        color: String,
        material_corte: String,
        material_forro: String,
        material_suela: String,
        corrida: String,
        order_folio: String,
        customer_name: String,
    }

    let sql_active = format!(
        "SELECT i.total_pairs, i.estilo, i.color, i.material_corte, i.material_forro,
                i.material_suela, i.corrida, o.order_folio, o.customer_name
         FROM production_order_items i
         JOIN production_orders o ON o.id = i.production_order_id AND o.tenant_id = i.tenant_id
         WHERE {}",
        where_orders.join(" AND ")
    );
    let mut stmt_active = conn.prepare(&sql_active)?;
    let active_items: Vec<ActiveDemandItem> = stmt_active
        .query_map(params_from_iter(order_args), |r| {
            Ok(ActiveDemandItem {
                total_pairs: r.get(0)?,
                estilo: r.get(1)?,
                color: r.get(2)?,
                material_corte: r.get(3)?,
                material_forro: r.get(4)?,
                material_suela: r.get(5)?,
                corrida: r.get(6)?,
                order_folio: r.get(7)?,
                customer_name: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let catalog_materials = materials_list_conn(
        conn,
        tenant_id,
        &MaterialsListParams {
            tenant_id: Some(tenant_id.to_string()),
            category: None,
            q: None,
            only_low_stock: None,
        },
    )?;

    let mut po_stmt = conn.prepare(
        "SELECT i.material_id, SUM(i.quantity_ordered - i.quantity_received)
         FROM production_material_purchase_items i
         JOIN production_material_purchases p ON p.id = i.purchase_id AND p.tenant_id = i.tenant_id
         WHERE p.tenant_id = ?1 AND p.status IN ('ordered','partial','partially_received')
         GROUP BY i.material_id",
    )?;
    let mut pending_by_mat_id: HashMap<String, f64> = HashMap::new();
    for r in po_stmt.query_map(params![tenant_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
    })? {
        let (mid, qty) = r?;
        pending_by_mat_id.insert(mid, qty);
    }

    struct DemandBucket {
        material: Option<ProductionMaterialRow>,
        fallback_name: String,
        fallback_category: String,
        fallback_unit: String,
        fallback_yield: f64,
        total_pairs_demanding: i64,
        models: Vec<String>,
        orders: Vec<String>,
    }

    let mut buckets: HashMap<String, DemandBucket> = HashMap::new();

    let match_catalog = |category: &str, spec_name: &str| -> Option<ProductionMaterialRow> {
        let target = strip_accents_lower(spec_name);
        if target.is_empty() {
            return None;
        }
        for c in catalog_materials.iter().filter(|m| m.category == category) {
            let c_name = strip_accents_lower(&c.name);
            let c_color = strip_accents_lower(c.color.as_deref().unwrap_or(""));
            if c_name == target || c_name.contains(&target) || target.contains(&c_name) {
                return Some(c.clone());
            }
            if !c_color.is_empty()
                && target.contains(&c_color)
                && c_name
                    .split(' ')
                    .any(|w| w.len() > 3 && target.contains(w))
            {
                return Some(c.clone());
            }
        }
        None
    };

    let push_unique = |vec: &mut Vec<String>, val: String| {
        if !vec.contains(&val) {
            vec.push(val);
        }
    };

    let mut total_pairs_analyzed = 0i64;
    for it in &active_items {
        if it.total_pairs <= 0 {
            continue;
        }
        total_pairs_analyzed += it.total_pairs;
        let model_label = format!("Est. {} ({})", it.estilo, it.color);
        let order_label = format!("{} ({})", it.order_folio, it.customer_name);

        // 1. Corte
        let mat_corte = match_catalog("corte", &it.material_corte);
        let key_corte = mat_corte
            .as_ref()
            .map(|m| format!("MAT_{}", m.id))
            .unwrap_or_else(|| format!("RAW_corte_{}", strip_accents_lower(&it.material_corte)));
        let b_corte = buckets.entry(key_corte).or_insert_with(|| DemandBucket {
            material: mat_corte,
            fallback_name: format!("Corte {}", it.material_corte),
            fallback_category: "corte".to_string(),
            fallback_unit: "dm2".to_string(),
            fallback_yield: 18.0,
            total_pairs_demanding: 0,
            models: Vec::new(),
            orders: Vec::new(),
        });
        b_corte.total_pairs_demanding += it.total_pairs;
        push_unique(&mut b_corte.models, model_label.clone());
        push_unique(&mut b_corte.orders, order_label.clone());

        // 2. Forro
        let mat_forro = match_catalog("forro", &it.material_forro);
        let key_forro = mat_forro
            .as_ref()
            .map(|m| format!("MAT_{}", m.id))
            .unwrap_or_else(|| format!("RAW_forro_{}", strip_accents_lower(&it.material_forro)));
        let b_forro = buckets.entry(key_forro).or_insert_with(|| DemandBucket {
            material: mat_forro,
            fallback_name: format!("Forro {}", it.material_forro),
            fallback_category: "forro".to_string(),
            fallback_unit: "dm2".to_string(),
            fallback_yield: 12.0,
            total_pairs_demanding: 0,
            models: Vec::new(),
            orders: Vec::new(),
        });
        b_forro.total_pairs_demanding += it.total_pairs;
        push_unique(&mut b_forro.models, model_label.clone());
        push_unique(&mut b_forro.orders, order_label.clone());

        // 3. Suela
        let suela_spec = format!("{} {}", it.material_suela, it.corrida).trim().to_string();
        let mat_suela = match_catalog("suela", &suela_spec)
            .or_else(|| match_catalog("suela", &it.material_suela));
        let key_suela = mat_suela
            .as_ref()
            .map(|m| format!("MAT_{}", m.id))
            .unwrap_or_else(|| format!("RAW_suela_{}", strip_accents_lower(&it.material_suela)));
        let b_suela = buckets.entry(key_suela).or_insert_with(|| DemandBucket {
            material: mat_suela,
            fallback_name: format!("Suela {} ({})", it.material_suela, it.corrida),
            fallback_category: "suela".to_string(),
            fallback_unit: "par".to_string(),
            fallback_yield: 1.0,
            total_pairs_demanding: 0,
            models: Vec::new(),
            orders: Vec::new(),
        });
        b_suela.total_pairs_demanding += it.total_pairs;
        push_unique(&mut b_suela.models, model_label);
        push_unique(&mut b_suela.orders, order_label);
    }

    if total_pairs_analyzed > 0 {
        for m in &catalog_materials {
            if matches!(
                m.category.as_str(),
                "pegamento_quimico" | "empaque" | "planta"
            ) {
                let key_trans = format!("MAT_{}", m.id);
                buckets.entry(key_trans).or_insert_with(|| DemandBucket {
                    material: Some(m.clone()),
                    fallback_name: m.name.clone(),
                    fallback_category: m.category.clone(),
                    fallback_unit: m.unit.clone(),
                    fallback_yield: m.yield_per_pair,
                    total_pairs_demanding: total_pairs_analyzed,
                    models: vec!["Todos los modelos programados".to_string()],
                    orders: vec!["Consolidado general".to_string()],
                });
            }
        }
    }

    for m in &catalog_materials {
        let key_mat = format!("MAT_{}", m.id);
        if !buckets.contains_key(&key_mat) && m.stock_on_hand <= m.reorder_point {
            buckets.insert(
                key_mat,
                DemandBucket {
                    material: Some(m.clone()),
                    fallback_name: m.name.clone(),
                    fallback_category: m.category.clone(),
                    fallback_unit: m.unit.clone(),
                    fallback_yield: m.yield_per_pair,
                    total_pairs_demanding: 0,
                    models: vec!["Stock mínimo de seguridad en Almacén de Insumos".to_string()],
                    orders: vec!["Reposición de Almacén".to_string()],
                },
            );
        }
    }

    let mut report_items = Vec::with_capacity(buckets.len());
    let mut shortages_count = 0usize;
    let mut total_estimated_purchase_cost = 0.0;

    for b in buckets.into_values() {
        let yield_per_pair = b
            .material
            .as_ref()
            .map(|m| m.yield_per_pair)
            .unwrap_or(b.fallback_yield);
        let required_qty = round2((b.total_pairs_demanding as f64) * yield_per_pair);
        let stock_on_hand = b
            .material
            .as_ref()
            .map(|m| round2(m.stock_available))
            .unwrap_or(0.0);
        let pending_ordered_qty = b
            .material
            .as_ref()
            .and_then(|m| pending_by_mat_id.get(&m.id).copied())
            .map(round2)
            .unwrap_or(0.0);
        let min_safety = b.material.as_ref().map(|m| m.min_stock).unwrap_or(20.0);
        let cost_unit = b.material.as_ref().map(|m| m.cost_unit).unwrap_or(25.0);

        let net_shortage = round2(required_qty - stock_on_hand).max(0.0);
        let low_stock_deficit = match b.material.as_ref() {
            Some(m) if stock_on_hand - required_qty < m.reorder_point => {
                round2(m.reorder_point + required_qty - stock_on_hand).max(0.0)
            }
            _ => 0.0,
        };

        let status = if b.material.is_none() {
            "unregistered_material"
        } else if net_shortage > 0.0 {
            "shortage"
        } else if let Some(ref m) = b.material {
            if stock_on_hand - required_qty <= m.reorder_point {
                "low_warning"
            } else {
                "sufficient"
            }
        } else {
            "sufficient"
        };

        let suggested_order_qty = if net_shortage > 0.0 {
            round2(net_shortage + min_safety)
        } else if low_stock_deficit > 0.0 {
            round2(low_stock_deficit)
        } else {
            0.0
        };
        let estimated_purchase_cost = round2(suggested_order_qty * cost_unit);

        if matches!(
            status,
            "shortage" | "unregistered_material" | "low_warning"
        ) {
            shortages_count += 1;
            total_estimated_purchase_cost =
                round2(total_estimated_purchase_cost + estimated_purchase_cost);
        }

        report_items.push(ProductionMaterialRequirementItem {
            material_id: b.material.as_ref().map(|m| m.id.clone()),
            material_code: b
                .material
                .as_ref()
                .map(|m| m.code.clone())
                .unwrap_or_else(|| "SIN-ALTA".to_string()),
            material_name: b
                .material
                .as_ref()
                .map(|m| m.name.clone())
                .unwrap_or(b.fallback_name),
            category: b
                .material
                .as_ref()
                .map(|m| m.category.clone())
                .unwrap_or(b.fallback_category),
            unit: b
                .material
                .as_ref()
                .map(|m| m.unit.clone())
                .unwrap_or(b.fallback_unit),
            yield_per_pair,
            total_pairs_demanding: b.total_pairs_demanding,
            required_qty,
            stock_on_hand,
            pending_ordered_qty,
            shortage_qty: net_shortage,
            suggested_order_qty,
            estimated_purchase_cost,
            cost_unit,
            status: status.to_string(),
            default_supplier_id: b
                .material
                .as_ref()
                .and_then(|m| m.default_supplier_id.clone()),
            default_supplier_name: b
                .material
                .as_ref()
                .and_then(|m| m.default_supplier_name.clone())
                .or_else(|| Some("Por asignar proveedor de insumos".to_string())),
            default_supplier_phone: b
                .material
                .as_ref()
                .and_then(|m| m.default_supplier_phone.clone()),
            demanded_by_models: b.models,
            demanded_by_orders: b.orders,
        });
    }

    let rank_status = |s: &str| match s {
        "shortage" => 0,
        "unregistered_material" => 1,
        "low_warning" => 2,
        _ => 3,
    };
    report_items.sort_by(|a, b| {
        rank_status(&a.status)
            .cmp(&rank_status(&b.status))
            .then_with(|| {
                b.shortage_qty
                    .partial_cmp(&a.shortage_qty)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    Ok(ProductionMaterialRequirementsReport {
        schedule_id: schedule_info
            .as_ref()
            .map(|s| s.0.clone())
            .or(clean_sid),
        week_code: schedule_info.as_ref().map(|s| s.1.clone()),
        week_label: Some(
            schedule_info
                .map(|s| s.2)
                .unwrap_or_else(|| "Todos los pedidos de producción activos".to_string()),
        ),
        total_pairs_analyzed,
        total_requirements_count: report_items.len(),
        shortages_count,
        total_estimated_purchase_cost,
        items: report_items,
    })
}

pub fn material_requirements(
    engine: &DesktopEngine,
    input: &MaterialRequirementsParams,
) -> Result<ProductionMaterialRequirementsReport, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    calculate_material_requirements_conn(&conn, &tenant_id, input.schedule_id.as_deref())
}

fn next_material_dispatch_folio(
    conn: &Connection,
    tenant_id: &str,
) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM production_material_dispatches WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("VALE-INS-{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM production_material_dispatches WHERE tenant_id = ?1 AND dispatch_folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(folio);
        }
        n += 1;
    }
}

fn material_dispatches_list_conn(
    conn: &Connection,
    tenant_id: &str,
    limit: i64,
    only_id: Option<&str>,
) -> Result<Vec<ProductionMaterialDispatchRow>, DesktopError> {
    let limit = limit.clamp(1, 500);
    let mut where_parts = vec!["d.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.to_string())];
    if let Some(oid) = clean_opt(only_id) {
        let idx = push_sql_text(&mut args, oid);
        where_parts.push(format!("d.id = ?{idx}"));
    }
    let lim_idx = push_sql_int(&mut args, limit);

    let sql = format!(
        "SELECT d.id, d.tenant_id, d.dispatch_folio, d.destination_area, d.reason, d.justification,
                d.requested_by, d.dispatched_by, d.schedule_id, d.work_order_folio,
                d.total_items, d.total_quantity, d.total_cost, d.status, d.notes, d.created_at, d.updated_at
         FROM production_material_dispatches d
         WHERE {}
         ORDER BY d.created_at DESC
         LIMIT ?{lim_idx}",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(args), |r| {
        Ok(ProductionMaterialDispatchRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            dispatch_folio: r.get(2)?,
            destination_area: r.get(3)?,
            reason: r.get(4)?,
            justification: r.get(5)?,
            requested_by: r.get(6)?,
            dispatched_by: r.get(7)?,
            schedule_id: r.get(8)?,
            work_order_folio: r.get(9)?,
            total_items: r.get(10)?,
            total_quantity: r.get(11)?,
            total_cost: r.get(12)?,
            status: r.get(13)?,
            notes: r.get(14)?,
            created_at: r.get(15)?,
            updated_at: r.get(16)?,
            items: Vec::new(),
        })
    })?;
    let mut dispatches = Vec::new();
    for r in rows {
        dispatches.push(r?);
    }
    if dispatches.is_empty() {
        return Ok(dispatches);
    }

    let mut item_args = vec![SqlValue::Text(tenant_id.to_string())];
    let ph: Vec<String> = dispatches
        .iter()
        .map(|d| format!("?{}", push_sql_text(&mut item_args, d.id.clone())))
        .collect();
    let sql_items = format!(
        "SELECT i.id, i.tenant_id, i.dispatch_id, i.material_id, i.material_code, i.material_name,
                i.category, i.unit, i.quantity, i.unit_cost, i.line_total, i.notes, i.created_at, i.updated_at
         FROM production_material_dispatch_items i
         WHERE i.tenant_id = ?1 AND i.dispatch_id IN ({})
         ORDER BY i.created_at ASC",
        ph.join(", ")
    );
    let mut item_stmt = conn.prepare(&sql_items)?;
    let item_rows = item_stmt.query_map(params_from_iter(item_args), |r| {
        Ok(ProductionMaterialDispatchItemRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            dispatch_id: r.get(2)?,
            material_id: r.get(3)?,
            material_code: r.get(4)?,
            material_name: r.get(5)?,
            category: r.get(6)?,
            unit: r.get(7)?,
            quantity: r.get(8)?,
            unit_cost: r.get(9)?,
            line_total: r.get(10)?,
            notes: r.get(11)?,
            created_at: r.get(12)?,
            updated_at: r.get(13)?,
        })
    })?;

    let mut by_dispatch: HashMap<String, Vec<ProductionMaterialDispatchItemRow>> = HashMap::new();
    for ir in item_rows {
        let item = ir?;
        by_dispatch
            .entry(item.dispatch_id.clone())
            .or_default()
            .push(item);
    }
    for d in &mut dispatches {
        d.items = by_dispatch.remove(&d.id).unwrap_or_default();
    }
    Ok(dispatches)
}

pub fn material_dispatches_list(
    engine: &DesktopEngine,
    input: &MaterialDispatchesListParams,
) -> Result<Vec<ProductionMaterialDispatchRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    material_dispatches_list_conn(&conn, &tenant_id, input.limit.unwrap_or(100), None)
}

pub fn material_dispatch_create(
    engine: &DesktopEngine,
    input: &CreateProductionMaterialDispatchInput,
) -> Result<ProductionMaterialDispatchRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let justification = input.justification.trim().to_string();
    if justification.is_empty() {
        return Err(DesktopError::Business(
            "La justificación para la salida de material es obligatoria.".into(),
        ));
    }
    let destination_area = input.destination_area.trim().to_string();
    if destination_area.is_empty() {
        return Err(DesktopError::Business(
            "El área de destino / departamento que recibe es obligatoria.".into(),
        ));
    }
    if input.items.is_empty() {
        return Err(DesktopError::Business(
            "Debe agregar al menos una partida a la salida de material.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    struct PreparedDispatchItem {
        id: String,
        material_id: String,
        material_code: String,
        material_name: String,
        category: String,
        unit: String,
        quantity: f64,
        unit_cost: f64,
        line_total: f64,
        notes: Option<String>,
    }

    let mut prepared_items = Vec::with_capacity(input.items.len());
    let mut total_quantity = 0.0;
    let mut total_cost = 0.0;

    for it in &input.items {
        let mat: Option<(String, String, String, String, String, f64)> = tx
            .query_row(
                "SELECT id, code, name, category, unit, cost_unit
                 FROM production_materials WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, it.material_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .optional()?;
        let Some((mat_id, mat_code, mat_name, mat_cat, mat_unit, mat_cost)) = mat else {
            return Err(DesktopError::Business(format!(
                "Insumo con ID {} no existe en el catálogo de materiales.",
                it.material_id
            )));
        };
        let qty = round2(it.quantity);
        if qty <= 0.0 {
            return Err(DesktopError::Business(format!(
                "La cantidad a retirar para el material \"{mat_name}\" debe ser mayor a 0."
            )));
        }
        let unit_cost = round2(it.unit_cost.unwrap_or(mat_cost));
        let line_total = round2(qty * unit_cost);
        total_quantity = round2(total_quantity + qty);
        total_cost = round2(total_cost + line_total);

        prepared_items.push(PreparedDispatchItem {
            id: Uuid::new_v4().to_string(),
            material_id: mat_id,
            material_code: mat_code,
            material_name: mat_name,
            category: mat_cat,
            unit: mat_unit,
            quantity: qty,
            unit_cost,
            line_total,
            notes: clean_opt(it.notes.as_deref()),
        });
    }

    let dispatch_id = Uuid::new_v4().to_string();
    let folio = next_material_dispatch_folio(&tx, &tenant_id)?;
    let reason = clean_opt(Some(&input.reason)).unwrap_or_else(|| "Consumo a Producción".into());

    tx.execute(
        "INSERT INTO production_material_dispatches (
           id, tenant_id, dispatch_folio, destination_area, reason, justification,
           requested_by, dispatched_by, schedule_id, work_order_folio,
           total_items, total_quantity, total_cost, status, notes,
           created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'completed', ?14, datetime('now','utc'), datetime('now','utc'))",
        params![
            dispatch_id,
            tenant_id,
            folio,
            destination_area,
            reason,
            justification,
            clean_opt(input.requested_by.as_deref()),
            clean_opt(input.dispatched_by.as_deref()),
            clean_opt(input.schedule_id.as_deref()),
            clean_opt(input.work_order_folio.as_deref()),
            prepared_items.len() as i64,
            total_quantity,
            total_cost,
            clean_opt(input.notes.as_deref()),
        ],
    )?;

    for item in &prepared_items {
        tx.execute(
            "INSERT INTO production_material_dispatch_items (
               id, tenant_id, dispatch_id, material_id, material_code, material_name,
               category, unit, quantity, unit_cost, line_total, notes,
               created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now','utc'), datetime('now','utc'))",
            params![
                item.id,
                tenant_id,
                dispatch_id,
                item.material_id,
                item.material_code,
                item.material_name,
                item.category,
                item.unit,
                item.quantity,
                item.unit_cost,
                item.line_total,
                item.notes,
            ],
        )?;
        tx.execute(
            "UPDATE production_materials SET
               stock_on_hand = MAX(0, ROUND(stock_on_hand - ?1, 2)),
               updated_at = datetime('now','utc'),
               version = version + 1
             WHERE tenant_id = ?2 AND id = ?3",
            params![item.quantity, tenant_id, item.material_id],
        )?;
    }

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "production_material_dispatch",
        &dispatch_id,
        "create",
        json!({
            "id": dispatch_id,
            "dispatchFolio": folio,
            "totalCost": total_cost,
        }),
    );
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "MATERIALDISPATCHES_CREATE",
        "production",
        "INFO",
        Some("production"),
        Some(&dispatch_id),
        &format!("Vale de salida de insumos creado: {folio} ({destination_area})"),
        None,
        "success",
    );
    tx.commit()?;

    material_dispatches_list_conn(&conn, &tenant_id, 10, Some(&dispatch_id))?
        .into_iter()
        .next()
        .ok_or_else(|| DesktopError::Business("Error al recuperar la salida de material creada.".into()))
}

// ============================================================================
// 4. Control de Planta: CxP Facturas/Remisiones, Destajos, Avances y Piochas
// ============================================================================

fn status_from_balance(balance_due: f64) -> &'static str {
    let val = round2(balance_due);
    if val.abs() < 0.005 {
        "pagado"
    } else if val > 0.0 {
        "pendiente"
    } else {
        "saldo_a_favor"
    }
}

fn supplier_net_key(value: &str) -> String {
    value
        .trim()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_uppercase()
}

fn apply_supplier_invoice_netting(
    conn: &Connection,
    tenant_id: &str,
) -> Result<(), DesktopError> {
    struct RawInv {
        id: String,
        supplier_name: String,
        invoice_date: String,
        entry_num: Option<i64>,
        total_amount: f64,
        paid_amount: f64,
        stored_balance: Option<f64>,
        stored_status: String,
    }

    let mut stmt = conn.prepare(
        "SELECT id, supplier_name, invoice_date, entry_num,
                IFNULL(total_amount, 0), IFNULL(paid_amount, 0), balance_due, IFNULL(status, '')
         FROM production_supplier_invoices
         WHERE tenant_id = ?1",
    )?;
    let rows: Vec<RawInv> = stmt
        .query_map(params![tenant_id], |r| {
            Ok(RawInv {
                id: r.get(0)?,
                supplier_name: r.get(1)?,
                invoice_date: r.get(2)?,
                entry_num: r.get(3)?,
                total_amount: r.get(4)?,
                paid_amount: r.get(5)?,
                stored_balance: r.get(6)?,
                stored_status: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut grouped: HashMap<String, Vec<&RawInv>> = HashMap::new();
    for r in &rows {
        let key = format!("{tenant_id}::{}", supplier_net_key(&r.supplier_name));
        grouped.entry(key).or_default().push(r);
    }

    let mut net_results: HashMap<String, (f64, &'static str)> = HashMap::new();
    for mut list in grouped.into_values() {
        list.sort_by(|a, b| {
            a.invoice_date
                .cmp(&b.invoice_date)
                .then_with(|| {
                    let ea = a.entry_num.map(|n| n.to_string()).unwrap_or_default();
                    let eb = b.entry_num.map(|n| n.to_string()).unwrap_or_default();
                    ea.cmp(&eb)
                })
                .then_with(|| a.id.cmp(&b.id))
        });

        let mut net_by_row: HashMap<String, f64> = HashMap::new();
        let mut credit_lots: Vec<(String, f64)> = Vec::new();

        for row in list {
            let raw = round2(round2(row.total_amount) - round2(row.paid_amount));
            let mut used = 0.0;
            while raw - used > 0.005 && !credit_lots.is_empty() {
                let take = credit_lots[0].1.min(round2(raw - used));
                credit_lots[0].1 = round2(credit_lots[0].1 - take);
                used = round2(used + take);
                let lot_id = credit_lots[0].0.clone();
                let updated_lot_bal = round2(net_by_row.get(&lot_id).copied().unwrap_or(0.0) + take);
                net_by_row.insert(lot_id, updated_lot_bal);
                if credit_lots[0].1 <= 0.005 {
                    credit_lots.remove(0);
                }
            }
            let net = round2(raw - used);
            net_by_row.insert(row.id.clone(), net);
            if net < -0.005 {
                credit_lots.push((row.id.clone(), round2(-net)));
            }
        }

        for (id, bal) in net_by_row {
            net_results.insert(id, (bal, status_from_balance(bal)));
        }
    }

    for row in &rows {
        if let Some(&(bal, st)) = net_results.get(&row.id) {
            let stored_bal = row.stored_balance.map(round2);
            if stored_bal != Some(bal) || row.stored_status.trim() != st {
                conn.execute(
                    "UPDATE production_supplier_invoices
                     SET balance_due = ?1, status = ?2, updated_at = datetime('now','utc')
                     WHERE id = ?3 AND tenant_id = ?4",
                    params![bal, st, row.id, tenant_id],
                )?;
            }
        }
    }
    Ok(())
}

fn map_supplier_invoice_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionSupplierInvoiceRow> {
    let total_amount = round2(r.get::<_, f64>(19)?);
    let paid_amount = round2(r.get::<_, f64>(20)?);
    let raw_balance: Option<f64> = r.get(21)?;
    let balance_due = match raw_balance {
        Some(b) => round2(b),
        None => round2(total_amount - paid_amount),
    };
    let status = status_from_balance(balance_due).to_string();
    Ok(ProductionSupplierInvoiceRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        entry_num: r.get(2)?,
        receptor: r.get(3)?,
        method: r.get(4)?,
        status,
        invoice_date: r.get(5)?,
        supplier_name: r.get(6)?,
        legal_name: r.get(7)?,
        folio: r.get(8)?,
        format: r.get(9)?,
        purchase_order_num: r.get(10)?,
        description: r.get(11)?,
        quantity: r.get(12)?,
        unit: r.get(13)?,
        unit_cost: r.get(14)?,
        subtotal: r.get(15)?,
        tax_percent: r.get(16)?,
        tax_amount: r.get(17)?,
        total_amount,
        paid_amount,
        balance_due,
        observations: r.get(22)?,
        created_at: r.get(23)?,
        updated_at: r.get(24)?,
    })
}

const SUPPLIER_INVOICE_SELECT: &str = "
  SELECT id, tenant_id, entry_num, receptor, method, invoice_date, supplier_name, legal_name,
         folio, format, purchase_order_num, description, IFNULL(quantity, 0), unit,
         IFNULL(unit_cost, 0), IFNULL(subtotal, 0), IFNULL(tax_percent, 0), IFNULL(tax_amount, 0),
         status, IFNULL(total_amount, 0), IFNULL(paid_amount, 0), balance_due,
         observations, created_at, updated_at
  FROM production_supplier_invoices
";

fn get_supplier_invoice_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<ProductionSupplierInvoiceRow, DesktopError> {
    conn.query_row(
        &format!("{SUPPLIER_INVOICE_SELECT} WHERE tenant_id = ?1 AND id = ?2"),
        params![tenant_id, id],
        map_supplier_invoice_row,
    )
    .optional()?
    .ok_or_else(|| DesktopError::Business("Factura/remisión no encontrada.".into()))
}

pub fn supplier_invoices_list(
    engine: &DesktopEngine,
    input: &SupplierInvoicesListParams,
) -> Result<ProductionSupplierInvoicesResult, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    {
        let tx = conn.transaction()?;
        apply_supplier_invoice_netting(&tx, &tenant_id)?;
        tx.commit()?;
    }

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(m) = clean_opt(input.method.as_deref()) {
        if m != "all" {
            let idx = push_sql_text(&mut args, m.to_uppercase());
            where_parts.push(format!("method = ?{idx}"));
        }
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(supplier_name LIKE ?{idx} OR IFNULL(legal_name,'') LIKE ?{idx} OR IFNULL(folio,'') LIKE ?{idx}
              OR description LIKE ?{idx} OR IFNULL(purchase_order_num,'') LIKE ?{idx} OR id LIKE ?{idx})"
        ));
    }

    let where_clause = where_parts.join(" AND ");
    let (total, total_amount, total_invoiced, total_remision, total_paid, total_balance): (
        i64,
        f64,
        f64,
        f64,
        f64,
        f64,
    ) = conn.query_row(
        &format!(
            "SELECT COUNT(*),
                    COALESCE(SUM(total_amount), 0),
                    COALESCE(SUM(CASE WHEN method = 'FACTURA' THEN total_amount ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN method = 'REMISION' THEN total_amount ELSE 0 END), 0),
                    COALESCE(SUM(COALESCE(paid_amount, 0)), 0),
                    COALESCE(SUM(COALESCE(balance_due, total_amount - COALESCE(paid_amount, 0))), 0)
             FROM production_supplier_invoices WHERE {where_clause}"
        ),
        params_from_iter(args.clone()),
        |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        },
    )?;

    let limit = input.limit.unwrap_or(200).clamp(1, 1000);
    let offset = input.offset.unwrap_or(0).max(0);
    let lim_idx = push_sql_int(&mut args, limit);
    let off_idx = push_sql_int(&mut args, offset);

    let sql = format!(
        "{SUPPLIER_INVOICE_SELECT} WHERE {where_clause}
         ORDER BY invoice_date DESC, entry_num DESC, id DESC
         LIMIT ?{lim_idx} OFFSET ?{off_idx}"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(args), map_supplier_invoice_row)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(ProductionSupplierInvoicesResult {
        rows,
        total,
        total_amount,
        total_invoiced,
        total_remision,
        total_paid,
        total_balance,
    })
}

pub fn supplier_invoice_save(
    engine: &DesktopEngine,
    input: &SaveProductionSupplierInvoiceInput,
) -> Result<ProductionSupplierInvoiceRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let method = match input.method.trim().to_ascii_uppercase().as_str() {
        "FACTURA" => "FACTURA",
        _ => "REMISION",
    };
    let subtotal = round2(
        input
            .subtotal
            .unwrap_or_else(|| input.quantity * input.unit_cost),
    );
    let tax_pct = input
        .tax_percent
        .unwrap_or(if method == "FACTURA" { 0.16 } else { 0.0 });
    let tax_amt = round2(input.tax_amount.unwrap_or(subtotal * tax_pct));
    let total_amt = round2(input.total_amount.unwrap_or(subtotal + tax_amt));

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing_id = clean_opt(input.id.as_deref());
    let paid_amt = if let Some(ref eid) = existing_id {
        let prev_paid: Option<f64> = tx
            .query_row(
                "SELECT IFNULL(paid_amount, 0) FROM production_supplier_invoices WHERE tenant_id = ?1 AND id = ?2",
                params![tenant_id, eid],
                |r| r.get(0),
            )
            .optional()?;
        let Some(prev) = prev_paid else {
            return Err(DesktopError::Business(
                "Factura/remisión no encontrada.".into(),
            ));
        };
        round2(input.paid_amount.unwrap_or(prev))
    } else {
        round2(input.paid_amount.unwrap_or(0.0))
    };

    let balance_due = round2(total_amt - paid_amt);
    let status = status_from_balance(balance_due);
    let id = if let Some(eid) = existing_id {
        tx.execute(
            "UPDATE production_supplier_invoices SET
               entry_num = ?1, receptor = ?2, method = ?3, status = ?4, invoice_date = ?5,
               supplier_name = ?6, legal_name = ?7, folio = ?8, format = ?9, purchase_order_num = ?10,
               description = ?11, quantity = ?12, unit = ?13, unit_cost = ?14, subtotal = ?15,
               tax_percent = ?16, tax_amount = ?17, total_amount = ?18, paid_amount = ?19, balance_due = ?20,
               observations = ?21, updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?22 AND id = ?23",
            params![
                input.entry_num,
                clean_opt(input.receptor.as_deref()),
                method,
                status,
                input.invoice_date,
                input.supplier_name,
                clean_opt(input.legal_name.as_deref()),
                clean_opt(input.folio.as_deref()),
                clean_opt(input.format.as_deref()),
                clean_opt(input.purchase_order_num.as_deref()),
                input.description,
                input.quantity,
                clean_opt(input.unit.as_deref()),
                input.unit_cost,
                subtotal,
                tax_pct,
                tax_amt,
                total_amt,
                paid_amt,
                balance_due,
                clean_opt(input.observations.as_deref()),
                tenant_id,
                eid,
            ],
        )?;
        eid
    } else {
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO production_supplier_invoices (
               id, tenant_id, entry_num, receptor, method, status, invoice_date,
               supplier_name, legal_name, folio, format, purchase_order_num,
               description, quantity, unit, unit_cost, subtotal, tax_percent,
               tax_amount, total_amount, paid_amount, balance_due, observations
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)",
            params![
                new_id,
                tenant_id,
                input.entry_num,
                clean_opt(input.receptor.as_deref()),
                method,
                status,
                input.invoice_date,
                input.supplier_name,
                clean_opt(input.legal_name.as_deref()),
                clean_opt(input.folio.as_deref()),
                clean_opt(input.format.as_deref()),
                clean_opt(input.purchase_order_num.as_deref()),
                input.description,
                input.quantity,
                clean_opt(input.unit.as_deref()),
                input.unit_cost,
                subtotal,
                tax_pct,
                tax_amt,
                total_amt,
                paid_amt,
                balance_due,
                clean_opt(input.observations.as_deref()),
            ],
        )?;
        new_id
    };

    apply_supplier_invoice_netting(&tx, &tenant_id)?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SUPPLIERINVOICES_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&id),
        &format!("Factura/remisión guardada: {} ({})", input.supplier_name, id),
        None,
        "success",
    );
    tx.commit()?;

    get_supplier_invoice_conn(&conn, &tenant_id, &id)
}

pub fn supplier_invoice_register_payment(
    engine: &DesktopEngine,
    input: &RegisterSupplierInvoicePaymentParams,
) -> Result<ProductionSupplierInvoiceRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let amount = round2(input.amount);
    if !(amount > 0.0) {
        return Err(DesktopError::Business(
            "El monto del pago debe ser mayor a 0.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let existing: Option<(f64, Option<String>)> = tx
        .query_row(
            "SELECT IFNULL(paid_amount, 0), observations
             FROM production_supplier_invoices WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.invoice_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((paid_amount, prev_obs_opt)) = existing else {
        return Err(DesktopError::Business(
            "Factura/remisión no encontrada.".into(),
        ));
    };

    let new_paid = round2(paid_amount + amount);
    tx.execute(
        "UPDATE production_supplier_invoices SET
           paid_amount = ?1, updated_at = datetime('now','utc'), version = version + 1
         WHERE tenant_id = ?2 AND id = ?3",
        params![new_paid, tenant_id, input.invoice_id],
    )?;

    apply_supplier_invoice_netting(&tx, &tenant_id)?;
    let final_row = get_supplier_invoice_conn(&tx, &tenant_id, &input.invoice_id)?;

    let paid_at = clean_opt(input.paid_at.as_deref())
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string());
    let mut parts = vec![format!("Pago {paid_at}: ${amount:.2}")];
    if let Some(pm) = clean_opt(input.payment_method.as_deref()) {
        parts.push(pm);
    }
    if let Some(ref_str) = clean_opt(input.reference.as_deref()) {
        parts.push(format!("Ref: {ref_str}"));
    }
    if let Some(notes) = clean_opt(input.notes.as_deref()) {
        parts.push(notes);
    }
    parts.push(format!("Saldo neto: ${:.2}", final_row.balance_due));
    let log_line = parts.join(" | ");
    let prev_obs = prev_obs_opt.unwrap_or_default().trim().to_string();
    let observations = if prev_obs.is_empty() {
        log_line
    } else {
        format!("{prev_obs}\n{log_line}")
    };

    tx.execute(
        "UPDATE production_supplier_invoices SET
           observations = ?1, updated_at = datetime('now','utc')
         WHERE tenant_id = ?2 AND id = ?3",
        params![observations, tenant_id, input.invoice_id],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SUPPLIERINVOICES_REGISTERPAYMENT",
        "production",
        "INFO",
        Some("production"),
        Some(&input.invoice_id),
        &format!("Pago registrado en factura/remisión {}: ${amount:.2}", input.invoice_id),
        None,
        "success",
    );
    tx.commit()?;

    get_supplier_invoice_conn(&conn, &tenant_id, &input.invoice_id)
}

pub fn piecework_rates_list(
    engine: &DesktopEngine,
    input: &PieceworkRatesListParams,
) -> Result<Vec<ProductionPieceworkRateRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(dept) = clean_opt(input.department.as_deref()) {
        let idx = push_sql_text(&mut args, dept);
        where_parts.push(format!("department = ?{idx}"));
    }
    if let Some(mt) = clean_opt(input.model_type.as_deref()) {
        let idx = push_sql_text(&mut args, mt);
        where_parts.push(format!("model_type = ?{idx}"));
    }

    let sql = format!(
        "SELECT id, tenant_id, department, model_type, fraction_number, fraction_name,
                price_per_pair, notes, created_at
         FROM production_piecework_rates
         WHERE {} ORDER BY model_type, fraction_number ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(args), |r| {
            Ok(ProductionPieceworkRateRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                department: r.get(2)?,
                model_type: r.get(3)?,
                fraction_number: r.get(4)?,
                fraction_name: r.get(5)?,
                price_per_pair: r.get(6)?,
                notes: r.get(7)?,
                created_at: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn piecework_logs_list(
    engine: &DesktopEngine,
    input: &PieceworkLogsListParams,
) -> Result<Vec<ProductionPieceworkLogRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(wk) = input.week_number {
        if wk > 0 {
            let idx = push_sql_int(&mut args, wk);
            where_parts.push(format!("week_number = ?{idx}"));
        }
    }
    if let Some(emp) = clean_opt(input.employee_name.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{emp}%"));
        where_parts.push(format!("employee_name LIKE ?{idx}"));
    }

    let sql = format!(
        "SELECT id, tenant_id, employee_id, employee_name, week_number, year, cedula,
                period_label, department, fraction_number, fraction_name, model_name,
                lote_number, pairs_count, rate_per_pair, total_amount, date_logged, created_at
         FROM production_piecework_logs
         WHERE {} ORDER BY week_number DESC, employee_name ASC, lote_number ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(args), |r| {
            Ok(ProductionPieceworkLogRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                employee_id: r.get(2)?,
                employee_name: r.get(3)?,
                week_number: r.get(4)?,
                year: r.get(5)?,
                cedula: r.get(6)?,
                period_label: r.get(7)?,
                department: r.get(8)?,
                fraction_number: r.get(9)?,
                fraction_name: r.get(10)?,
                model_name: r.get(11)?,
                lote_number: r.get(12)?,
                pairs_count: r.get(13)?,
                rate_per_pair: r.get(14)?,
                total_amount: r.get(15)?,
                date_logged: r.get(16)?,
                created_at: r.get(17)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn department_progress_list(
    engine: &DesktopEngine,
    input: &DepartmentProgressListParams,
) -> Result<Vec<ProductionDepartmentProgressRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(wk) = input.week_number {
        if wk > 0 {
            let idx = push_sql_int(&mut args, wk);
            where_parts.push(format!("week_number = ?{idx}"));
        }
    }
    if let Some(dept) = clean_opt(input.department.as_deref()) {
        let idx = push_sql_text(&mut args, dept);
        where_parts.push(format!("department = ?{idx}"));
    }

    let sql = format!(
        "SELECT id, tenant_id, department, week_number, year, day_of_week,
                client_name, lote_number, pairs_count, notes, created_at
         FROM production_department_progress
         WHERE {} ORDER BY department ASC, lote_number ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(args), |r| {
            Ok(ProductionDepartmentProgressRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                department: r.get(2)?,
                week_number: r.get(3)?,
                year: r.get(4)?,
                day_of_week: r.get(5)?,
                client_name: r.get(6)?,
                lote_number: r.get(7)?,
                pairs_count: r.get(8)?,
                notes: r.get(9)?,
                created_at: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn map_piocha_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ProductionPiochaRow> {
    Ok(ProductionPiochaRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        folio: r.get(2)?,
        date_reported: r.get(3)?,
        order_number: r.get(4)?,
        style_number: r.get(5)?,
        style_description: r.get(6)?,
        department: r.get(7)?,
        model: r.get(8)?,
        size: r.get(9)?,
        width: r.get(10)?,
        pairs_count: r.get(11)?,
        lote_number: r.get(12)?,
        defect_reason: r.get(13)?,
        charge_amount: r.get(14)?,
        responsible_person: r.get(15)?,
        status: r.get(16)?,
        created_at: r.get(17)?,
    })
}

const PIOCHA_SELECT: &str = "
  SELECT id, tenant_id, folio, date_reported, order_number, style_number, style_description,
         department, model, size, width, pairs_count, lote_number, defect_reason,
         charge_amount, responsible_person, status, created_at
  FROM production_piochas
";

pub fn piochas_list(
    engine: &DesktopEngine,
    input: &PiochasListParams,
) -> Result<Vec<ProductionPiochaRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_parts = vec!["tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id)];
    if let Some(st) = clean_opt(input.status.as_deref()) {
        if st != "all" {
            let idx = push_sql_text(&mut args, st);
            where_parts.push(format!("status = ?{idx}"));
        }
    }
    if let Some(q) = clean_opt(input.q.as_deref()) {
        let idx = push_sql_text(&mut args, format!("%{q}%"));
        where_parts.push(format!(
            "(folio LIKE ?{idx} OR IFNULL(order_number,'') LIKE ?{idx} OR IFNULL(style_number,'') LIKE ?{idx}
              OR IFNULL(defect_reason,'') LIKE ?{idx} OR department LIKE ?{idx})"
        ));
    }

    let sql = format!(
        "{PIOCHA_SELECT} WHERE {} ORDER BY date_reported DESC, folio DESC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(args), map_piocha_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn piocha_save(
    engine: &DesktopEngine,
    input: &SaveProductionPiochaInput,
) -> Result<ProductionPiochaRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let department = clean_opt(Some(&input.department))
        .unwrap_or_else(|| "Producción General".to_string());
    let status = clean_opt(input.status.as_deref()).unwrap_or_else(|| "pendiente".to_string());
    let charge_amount = input.charge_amount.unwrap_or(0.0);

    let id = if let Some(existing_id) = clean_opt(input.id.as_deref()) {
        let folio = clean_opt(input.folio.as_deref())
            .unwrap_or_else(|| "PIO-2026-NUEVA".to_string());
        tx.execute(
            "UPDATE production_piochas SET
               folio = ?1, date_reported = ?2, order_number = ?3, style_number = ?4,
               style_description = ?5, department = ?6, model = ?7, size = ?8, width = ?9,
               pairs_count = ?10, lote_number = ?11, defect_reason = ?12, charge_amount = ?13,
               responsible_person = ?14, status = ?15, version = version + 1
             WHERE tenant_id = ?16 AND id = ?17",
            params![
                folio,
                clean_opt(input.date_reported.as_deref()),
                clean_opt(input.order_number.as_deref()),
                clean_opt(input.style_number.as_deref()),
                clean_opt(input.style_description.as_deref()),
                department,
                clean_opt(input.model.as_deref()),
                clean_opt(input.size.as_deref()),
                clean_opt(input.width.as_deref()),
                input.pairs_count,
                clean_opt(input.lote_number.as_deref()),
                clean_opt(input.defect_reason.as_deref()),
                charge_amount,
                clean_opt(input.responsible_person.as_deref()),
                status,
                tenant_id,
                existing_id,
            ],
        )?;
        existing_id
    } else {
        let new_id = Uuid::new_v4().to_string();
        let folio = match clean_opt(input.folio.as_deref()) {
            Some(f) => f,
            None => {
                let count: i64 = tx.query_row(
                    "SELECT COUNT(*) FROM production_piochas WHERE tenant_id = ?1",
                    params![tenant_id],
                    |r| r.get(0),
                )?;
                format!("PIO-2026-{:03}", count + 1)
            }
        };
        let date_reported = clean_opt(input.date_reported.as_deref())
            .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string());
        tx.execute(
            "INSERT INTO production_piochas (
               id, tenant_id, folio, date_reported, order_number, style_number,
               style_description, department, model, size, width, pairs_count,
               lote_number, defect_reason, charge_amount, responsible_person, status
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                new_id,
                tenant_id,
                folio,
                date_reported,
                clean_opt(input.order_number.as_deref()),
                clean_opt(input.style_number.as_deref()),
                clean_opt(input.style_description.as_deref()),
                department,
                clean_opt(input.model.as_deref()),
                clean_opt(input.size.as_deref()),
                clean_opt(input.width.as_deref()),
                input.pairs_count,
                clean_opt(input.lote_number.as_deref()),
                clean_opt(input.defect_reason.as_deref()),
                charge_amount,
                clean_opt(input.responsible_person.as_deref()),
                status,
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
        "PIOCHAS_SAVE",
        "production",
        "INFO",
        Some("production"),
        Some(&id),
        &format!("Piocha guardada: {id}"),
        None,
        "success",
    );
    tx.commit()?;

    conn.query_row(
        &format!("{PIOCHA_SELECT} WHERE tenant_id = ?1 AND id = ?2"),
        params![tenant_id, id],
        map_piocha_row,
    )
    .map_err(DesktopError::from)
}

// ============================================================================
// 5. Analítica Global de Producción (Volúmenes físicos, sin precios)
// ============================================================================

pub fn analytics(
    engine: &DesktopEngine,
    input: &AnalyticsParams,
) -> Result<ProductionAnalyticsReport, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut where_cards = vec!["c.tenant_id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(tenant_id.clone())];

    let start_date = clean_opt(input.start_date.as_deref());
    let end_date = clean_opt(input.end_date.as_deref());

    let period_label = match (&start_date, &end_date) {
        (Some(sd), Some(ed)) => {
            let i1 = push_sql_text(&mut args, format!("{sd} 00:00:00"));
            let i2 = push_sql_text(&mut args, format!("{ed} 23:59:59"));
            let i3 = push_sql_text(&mut args, ed.clone());
            let i4 = push_sql_text(&mut args, sd.clone());
            where_cards.push(format!(
                "( (c.created_at >= ?{i1} AND c.created_at <= ?{i2}) OR (s.start_date <= ?{i3} AND s.end_date >= ?{i4}) )"
            ));
            format!("Del {sd} al {ed}")
        }
        (Some(sd), None) => {
            let i1 = push_sql_text(&mut args, format!("{sd} 00:00:00"));
            let i2 = push_sql_text(&mut args, sd.clone());
            where_cards.push(format!("(c.created_at >= ?{i1} OR s.end_date >= ?{i2})"));
            format!("Desde {sd}")
        }
        (None, Some(ed)) => {
            let i1 = push_sql_text(&mut args, format!("{ed} 23:59:59"));
            let i2 = push_sql_text(&mut args, ed.clone());
            where_cards.push(format!("(c.created_at <= ?{i1} OR s.start_date <= ?{i2})"));
            format!("Hasta {ed}")
        }
        (None, None) => "Histórico Completo (Toda la Operación)".to_string(),
    };

    if let Some(sid) = clean_opt(input.schedule_id.as_deref()) {
        let idx = push_sql_text(&mut args, sid);
        where_cards.push(format!("c.schedule_id = ?{idx}"));
    }
    if let Some(cn) = clean_opt(input.customer_name.as_deref()) {
        let idx = push_sql_text(&mut args, cn);
        where_cards.push(format!("UPPER(TRIM(c.customer_name)) = UPPER(TRIM(?{idx}))"));
    }
    if let Some(md) = clean_opt(input.modelo.as_deref()) {
        let idx = push_sql_text(&mut args, md);
        where_cards.push(format!("UPPER(TRIM(c.modelo)) = UPPER(TRIM(?{idx}))"));
    }
    if let Some(st) = clean_opt(input.stage.as_deref()) {
        let idx = push_sql_text(&mut args, st);
        where_cards.push(format!("c.current_stage = ?{idx}"));
    }

    let where_sql = where_cards.join(" AND ");

    // 1. Resumen global
    let (
        total_cards,
        total_pairs,
        total_lotes,
        unique_models,
        unique_customers,
        completed_cards,
        in_progress_cards,
        scheduled_cards,
    ): (i64, i64, i64, i64, i64, i64, i64, i64) = conn.query_row(
        &format!(
            "SELECT
               COUNT(c.id),
               IFNULL(SUM(c.total_pairs), 0),
               IFNULL(SUM(c.lotes_count), 0),
               COUNT(DISTINCT UPPER(TRIM(c.modelo))),
               COUNT(DISTINCT UPPER(TRIM(c.customer_name))),
               IFNULL(SUM(CASE WHEN c.current_stage = 'terminado' THEN 1 ELSE 0 END), 0),
               IFNULL(SUM(CASE WHEN c.current_stage NOT IN ('programado', 'terminado') THEN 1 ELSE 0 END), 0),
               IFNULL(SUM(CASE WHEN c.current_stage = 'programado' THEN 1 ELSE 0 END), 0)
             FROM production_cards c
             LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
             WHERE {where_sql}"
        ),
        params_from_iter(args.clone()),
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

    let completion_rate_percent = if total_cards > 0 {
        round1(((completed_cards as f64) / (total_cards as f64)) * 100.0)
    } else {
        0.0
    };

    // 2. Desglose por Etapas
    let mut st_stmt = conn.prepare(&format!(
        "SELECT c.current_stage, COUNT(c.id), IFNULL(SUM(c.total_pairs), 0)
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
         WHERE {where_sql}
         GROUP BY c.current_stage"
    ))?;
    let mut stage_map: HashMap<String, (i64, i64)> = HashMap::new();
    for r in st_stmt.query_map(params_from_iter(args.clone()), |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
        ))
    })? {
        let (st, c, p) = r?;
        stage_map.insert(st, (c, p));
    }

    let ordered_stages: &[(&str, &str)] = &[
        ("programado", "1. Programado / En Espera"),
        ("corte", "2. Corte y Suajado"),
        ("pespunte", "3. Pespunte y Costura"),
        ("montado", "4. Montado en Horma"),
        ("ensuelado", "5. Ensuelado y Pegado"),
        ("adorno_empaque", "6. Adorno y Empaque"),
        ("terminado", "7. Terminado / Almacén PT"),
    ];
    let by_stage: Vec<AnalyticsStageEntry> = ordered_stages
        .iter()
        .map(|&(st, label)| {
            let (cards_count, pairs_count) = stage_map.get(st).copied().unwrap_or((0, 0));
            let percent = if total_pairs > 0 {
                round1(((pairs_count as f64) / (total_pairs as f64)) * 100.0)
            } else {
                0.0
            };
            AnalyticsStageEntry {
                stage: st.to_string(),
                label: label.to_string(),
                cards_count,
                pairs_count,
                percent,
            }
        })
        .collect();

    // 3. Producción semanal
    let mut wk_stmt = conn.prepare(&format!(
        "SELECT s.id, s.week_code, s.label, s.year, s.start_date, s.end_date, s.status,
                COUNT(c.id), IFNULL(SUM(c.total_pairs), 0), IFNULL(SUM(c.lotes_count), 0),
                IFNULL(SUM(CASE WHEN c.current_stage = 'terminado' THEN 1 ELSE 0 END), 0)
         FROM production_schedules s
         JOIN production_cards c ON c.schedule_id = s.id AND c.tenant_id = s.tenant_id
         WHERE {where_sql}
         GROUP BY s.id
         ORDER BY s.year ASC, CAST(SUBSTR(s.week_code, 5) AS INTEGER) ASC"
    ))?;
    let mut weekly_volume = Vec::new();
    let mut detailed_schedules = Vec::new();
    for r in wk_stmt.query_map(params_from_iter(args.clone()), |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, Option<i64>>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, Option<String>>(6)?,
            r.get::<_, i64>(7)?,
            r.get::<_, i64>(8)?,
            r.get::<_, i64>(9)?,
            r.get::<_, i64>(10)?,
        ))
    })? {
        let (sid, wcode, lbl_opt, yr_opt, sdate, edate, st_opt, cards_c, pairs_c, lotes_c, comp_c) =
            r?;
        let label = lbl_opt.filter(|s| !s.is_empty()).unwrap_or_else(|| wcode.clone());
        let year = yr_opt.unwrap_or(2026);
        let completion_percent = if cards_c > 0 {
            round1(((comp_c as f64) / (cards_c as f64)) * 100.0)
        } else {
            0.0
        };
        weekly_volume.push(AnalyticsWeeklyVolumeEntry {
            week_code: wcode.clone(),
            label: label.clone(),
            year,
            cards_count: cards_c,
            pairs_count: pairs_c,
            lotes_count: lotes_c,
        });
        detailed_schedules.push(AnalyticsDetailedScheduleEntry {
            schedule_id: sid,
            week_code: wcode,
            label,
            year,
            start_date: sdate,
            end_date: edate,
            status: st_opt.unwrap_or_else(|| "active".to_string()),
            cards_count: cards_c,
            pairs_count: pairs_c,
            lotes_count: lotes_c,
            completion_percent,
        });
    }

    // 4. Modelos
    let mut mod_stmt = conn.prepare(&format!(
        "SELECT c.modelo, c.estilo, c.color, c.material_corte,
                COUNT(c.id), IFNULL(SUM(c.total_pairs), 0), IFNULL(SUM(c.lotes_count), 0)
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
         WHERE {where_sql}
         GROUP BY UPPER(TRIM(c.modelo)), UPPER(TRIM(c.estilo)), UPPER(TRIM(c.color))
         ORDER BY 6 DESC"
    ))?;
    let all_models: Vec<AnalyticsModelEntry> = mod_stmt
        .query_map(params_from_iter(args.clone()), |r| {
            let tp: i64 = r.get(5)?;
            let pct = if total_pairs > 0 {
                round1(((tp as f64) / (total_pairs as f64)) * 100.0)
            } else {
                0.0
            };
            Ok(AnalyticsModelEntry {
                modelo: r.get(0)?,
                estilo: r.get(1)?,
                color: r.get(2)?,
                material_corte: r.get(3)?,
                cards_count: r.get(4)?,
                total_pairs: tp,
                total_lotes: r.get(6)?,
                percent_of_total: pct,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let top_models: Vec<AnalyticsModelEntry> = all_models.iter().take(10).cloned().collect();

    // 5. Clientes
    let mut cust_stmt = conn.prepare(&format!(
        "SELECT c.customer_name, MAX(c.customer_city),
                COUNT(c.id), IFNULL(SUM(c.total_pairs), 0), IFNULL(SUM(c.lotes_count), 0)
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
         WHERE {where_sql}
         GROUP BY UPPER(TRIM(c.customer_name))
         ORDER BY 4 DESC"
    ))?;
    let all_customers: Vec<AnalyticsCustomerEntry> = cust_stmt
        .query_map(params_from_iter(args.clone()), |r| {
            let tp: i64 = r.get(3)?;
            let pct = if total_pairs > 0 {
                round1(((tp as f64) / (total_pairs as f64)) * 100.0)
            } else {
                0.0
            };
            Ok(AnalyticsCustomerEntry {
                customer_name: r.get(0)?,
                city: r.get(1)?,
                cards_count: r.get(2)?,
                total_pairs: tp,
                total_lotes: r.get(4)?,
                percent_of_total: pct,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let top_customers: Vec<AnalyticsCustomerEntry> =
        all_customers.iter().take(10).cloned().collect();

    // 6. Material de corte
    let mut mat_stmt = conn.prepare(&format!(
        "SELECT UPPER(TRIM(c.material_corte)), COUNT(c.id), IFNULL(SUM(c.total_pairs), 0)
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
         WHERE {where_sql}
         GROUP BY UPPER(TRIM(c.material_corte))
         ORDER BY 3 DESC
         LIMIT 10"
    ))?;
    let by_material_corte: Vec<AnalyticsMaterialCorteEntry> = mat_stmt
        .query_map(params_from_iter(args.clone()), |r| {
            let mat: Option<String> = r.get(0)?;
            let tp: i64 = r.get(2)?;
            let pct = if total_pairs > 0 {
                round1(((tp as f64) / (total_pairs as f64)) * 100.0)
            } else {
                0.0
            };
            Ok(AnalyticsMaterialCorteEntry {
                material: mat.filter(|s| !s.is_empty()).unwrap_or_else(|| "NO ESPECIFICADO".to_string()),
                cards_count: r.get(1)?,
                total_pairs: tp,
                percent_of_total: pct,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // 7. Curva de tallas
    let mut tallas_stmt = conn.prepare(&format!(
        "SELECT c.tallas_json
         FROM production_cards c
         LEFT JOIN production_schedules s ON s.id = c.schedule_id AND s.tenant_id = c.tenant_id
         WHERE {where_sql}"
    ))?;
    let mut size_acc: BTreeMap<String, i64> = BTreeMap::new();
    for r in tallas_stmt.query_map(params_from_iter(args), |r| r.get::<_, Option<String>>(0))? {
        let json_opt = r?;
        for (sz, qty) in parse_tallas_json(json_opt.as_deref()) {
            let q = qty.round() as i64;
            if q > 0 {
                *size_acc.entry(sz).or_insert(0) += q;
            }
        }
    }
    let mut sorted_sizes: Vec<(String, i64)> = size_acc.into_iter().collect();
    sorted_sizes.sort_by(|(a, _), (b, _)| {
        match (a.parse::<f64>(), b.parse::<f64>()) {
            (Ok(na), Ok(nb)) => na.partial_cmp(&nb).unwrap_or(std::cmp::Ordering::Equal),
            _ => a.cmp(b),
        }
    });
    let size_curve: Vec<AnalyticsSizeCurveEntry> = sorted_sizes
        .into_iter()
        .map(|(talla, pairs_count)| {
            let pct = if total_pairs > 0 {
                round1(((pairs_count as f64) / (total_pairs as f64)) * 100.0)
            } else {
                0.0
            };
            AnalyticsSizeCurveEntry {
                talla,
                pairs_count,
                percent_of_total: pct,
            }
        })
        .collect();

    // 8. Métricas
    let avg_pairs_per_week = if !weekly_volume.is_empty() {
        ((total_pairs as f64) / (weekly_volume.len() as f64)).round() as i64
    } else {
        0
    };
    let avg_pairs_per_lote = if total_lotes > 0 {
        round1((total_pairs as f64) / (total_lotes as f64))
    } else {
        0.0
    };
    let completed_pairs = by_stage
        .iter()
        .find(|s| s.stage == "terminado")
        .map(|s| s.pairs_count)
        .unwrap_or(0);
    let in_progress_pairs = total_pairs - completed_pairs;

    // 9. Filtros disponibles
    let mut f_sched_stmt = conn.prepare(
        "SELECT id, week_code, label FROM production_schedules
         WHERE tenant_id = ?1
         ORDER BY year ASC, CAST(SUBSTR(week_code, 5) AS INTEGER) ASC",
    )?;
    let filter_schedules = f_sched_stmt
        .query_map(params![tenant_id], |r| {
            Ok(AnalyticsScheduleFilter {
                id: r.get(0)?,
                week_code: r.get(1)?,
                label: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut f_cust_stmt = conn.prepare(
        "SELECT DISTINCT customer_name FROM production_cards
         WHERE tenant_id = ?1 AND customer_name IS NOT NULL AND customer_name <> ''
         ORDER BY customer_name ASC",
    )?;
    let filter_customers = f_cust_stmt
        .query_map(params![tenant_id], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    let mut f_mod_stmt = conn.prepare(
        "SELECT DISTINCT modelo FROM production_cards
         WHERE tenant_id = ?1 AND modelo IS NOT NULL AND modelo <> ''
         ORDER BY modelo ASC",
    )?;
    let filter_models = f_mod_stmt
        .query_map(params![tenant_id], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(ProductionAnalyticsReport {
        period: AnalyticsPeriod {
            start_date,
            end_date,
            label: period_label,
        },
        summary: AnalyticsSummary {
            total_cards,
            total_pairs,
            total_lotes,
            unique_models,
            unique_customers,
            completed_cards,
            in_progress_cards,
            scheduled_cards,
            completion_rate_percent,
        },
        metrics: AnalyticsMetrics {
            avg_pairs_per_week,
            avg_pairs_per_lote,
            in_progress_pairs,
            completed_pairs,
        },
        by_stage,
        weekly_volume,
        detailed_schedules,
        top_models,
        all_models,
        top_customers,
        all_customers,
        by_material_corte,
        size_curve,
        available_filters: AnalyticsAvailableFilters {
            schedules: filter_schedules,
            customers: filter_customers,
            models: filter_models,
        },
    })
}
