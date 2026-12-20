use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use omnicanal_core::{evaluate_tannery_variance, TanneryVarianceOutcome};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

// ----------------------------------------------------------------------------
// Helpers de formato y validación
// ----------------------------------------------------------------------------

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn round4(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 10000.0).round() / 10000.0
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn now_iso_utc() -> String {
    chrono::Utc::now()
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn is_valid_chemical_category(cat: &str) -> bool {
    matches!(
        cat,
        "sal_conservacion"
            | "cal_pelambre"
            | "desencalante_rendido"
            | "acido_piquel"
            | "curtiente_cromo"
            | "recurtiente_vegetal"
            | "engrasante"
            | "anilina_colorante"
            | "acabado_laca"
            | "otro"
    )
}

fn is_valid_chemical_unit(unit: &str) -> bool {
    matches!(unit, "kg" | "litro")
}

fn is_valid_process_stage(stage: &str) -> bool {
    matches!(
        stage,
        "ribera_pelambre"
            | "piquel_curtido"
            | "recurtido_tenido_engrase"
            | "acabado"
            | "proceso_completo"
    )
}

fn is_valid_raw_type(raw_type: &str) -> bool {
    matches!(
        raw_type,
        "piel_cruda_salada" | "piel_fresca" | "wet_blue" | "crust"
    )
}

fn is_valid_quality_grade(grade: &str) -> bool {
    matches!(grade, "primera" | "segunda" | "tercera" | "retazo")
}

// ----------------------------------------------------------------------------
// DTOs de entrada y salida (camelCase)
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryTenantParams {
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTanneryBatchesParams {
    pub tenant_id: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryChemicalRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub stock_on_hand: f64,
    pub min_stock: f64,
    pub unit_cost: f64,
    pub supplier_name: Option<String>,
    pub safety_sheet: Option<String>,
    pub notes: Option<String>,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTanneryChemicalInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub stock_on_hand: Option<f64>,
    pub min_stock: Option<f64>,
    pub unit_cost: f64,
    pub supplier_name: Option<String>,
    pub safety_sheet: Option<String>,
    pub notes: Option<String>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryRecipeItemRow {
    pub id: String,
    pub tenant_id: String,
    pub recipe_id: String,
    pub chemical_id: String,
    pub chemical_code: String,
    pub chemical_name: String,
    pub stage_order: i64,
    pub stage_name: String,
    pub percentage_on_hide_weight: f64,
    pub temperature_c: Option<f64>,
    pub duration_minutes: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryRecipeRow {
    pub id: String,
    pub tenant_id: String,
    pub code: String,
    pub name: String,
    pub process_stage: String,
    pub raw_type: String,
    pub target_leather_type: String,
    pub target_calibre_mm: String,
    pub expected_yield_dm2_per_kg: f64,
    pub max_variance_pct: f64,
    pub estimated_labor_cost_per_kg: f64,
    pub estimated_overhead_per_kg: f64,
    pub notes: Option<String>,
    pub is_active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<TanneryRecipeItemRow>>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTanneryRecipeItemInput {
    pub chemical_id: String,
    pub chemical_code: Option<String>,
    pub chemical_name: Option<String>,
    pub stage_order: Option<i64>,
    pub stage_name: Option<String>,
    pub percentage_on_hide_weight: f64,
    pub temperature_c: Option<f64>,
    pub duration_minutes: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTanneryRecipeInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub code: String,
    pub name: String,
    pub process_stage: Option<String>,
    pub raw_type: Option<String>,
    pub target_leather_type: Option<String>,
    pub target_calibre_mm: Option<String>,
    pub expected_yield_dm2_per_kg: Option<f64>,
    pub max_variance_pct: Option<f64>,
    pub estimated_labor_cost_per_kg: Option<f64>,
    pub estimated_overhead_per_kg: Option<f64>,
    pub notes: Option<String>,
    pub is_active: Option<bool>,
    #[serde(default)]
    pub items: Vec<SaveTanneryRecipeItemInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryBatchConsumptionRow {
    pub id: String,
    pub tenant_id: String,
    pub batch_id: String,
    pub chemical_id: String,
    pub chemical_code: String,
    pub chemical_name: String,
    pub stage_name: String,
    pub unit: String,
    pub recipe_percentage: f64,
    pub theoretical_qty_kg: f64,
    pub actual_qty_kg: f64,
    pub variance_kg: f64,
    pub variance_pct: f64,
    pub max_allowed_variance_pct: f64,
    pub unit_cost: f64,
    pub theoretical_cost: f64,
    pub actual_cost: f64,
    pub requires_approval: bool,
    pub approval_status: String,
    pub approved_by: Option<String>,
    pub approved_at: Option<String>,
    pub approval_signature: Option<String>,
    pub justification: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryOutputRow {
    pub id: String,
    pub tenant_id: String,
    pub batch_id: String,
    pub batch_folio: String,
    pub output_folio: String,
    pub leather_sku: String,
    pub leather_name: String,
    pub calibre_mm: String,
    pub color: String,
    pub finish_type: String,
    pub quality_grade: String,
    pub hides_count: i64,
    pub output_dm2: f64,
    pub allocated_cost_total: f64,
    pub unit_cost_per_dm2: f64,
    pub production_material_id: Option<String>,
    pub synced_to_footwear_warehouse: bool,
    pub available_dm2: f64,
    pub consumed_by_cutting_dm2: f64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryBatchRow {
    pub id: String,
    pub tenant_id: String,
    pub batch_folio: String,
    pub raw_type: String,
    pub supplier_name: String,
    pub origin_rastro: Option<String>,
    pub hides_count: i64,
    pub input_weight_kg: f64,
    pub raw_cost_per_kg: f64,
    pub raw_total_cost: f64,
    pub recipe_id: Option<String>,
    pub recipe_code: Option<String>,
    pub recipe_name: Option<String>,
    pub drum_code: String,
    pub target_color: Option<String>,
    pub target_calibre_mm: Option<String>,
    pub target_finish: Option<String>,
    pub current_stage: String,
    pub status: String,
    pub theoretical_chemicals_cost: f64,
    pub actual_chemicals_cost: f64,
    pub labor_cost: f64,
    pub overhead_cost: f64,
    pub total_batch_cost: f64,
    pub expected_yield_dm2_per_kg: f64,
    pub expected_output_dm2: f64,
    pub actual_output_dm2: f64,
    pub yield_dm2_per_kg: f64,
    pub yield_efficiency_pct: f64,
    pub merma_dm2: f64,
    pub merma_pct: f64,
    pub unit_cost_per_dm2: f64,
    pub has_variance_alert: bool,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub consumptions: Option<Vec<TanneryBatchConsumptionRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outputs: Option<Vec<TanneryOutputRow>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTanneryBatchInput {
    pub tenant_id: Option<String>,
    pub batch_folio: Option<String>,
    pub raw_type: String,
    pub supplier_name: String,
    pub origin_rastro: Option<String>,
    pub hides_count: i64,
    pub input_weight_kg: f64,
    pub raw_cost_per_kg: f64,
    pub recipe_id: String,
    pub drum_code: String,
    pub target_color: Option<String>,
    pub target_calibre_mm: Option<String>,
    pub target_finish: Option<String>,
    pub notes: Option<String>,
    pub created_by: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryConsumptionEntryInput {
    pub consumption_id: String,
    pub actual_qty_kg: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordTanneryConsumptionsInput {
    pub tenant_id: Option<String>,
    pub batch_id: String,
    pub consumptions: Vec<TanneryConsumptionEntryInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproveTanneryVarianceParams {
    pub tenant_id: Option<String>,
    pub batch_id: String,
    pub consumption_id: String,
    pub approved_by: Option<String>,
    pub justification: String,
    pub signature: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryOutputEntryInput {
    pub quality_grade: String,
    pub hides_count: i64,
    pub output_dm2: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordTanneryOutputInput {
    pub tenant_id: Option<String>,
    pub batch_id: String,
    pub leather_name: String,
    pub calibre_mm: String,
    pub color: String,
    pub finish_type: String,
    pub notes: Option<String>,
    pub outputs: Vec<TanneryOutputEntryInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TanneryStatsSummary {
    pub active_batches_count: i64,
    pub blocked_batches_count: i64,
    pub completed_batches_count: i64,
    pub total_hides_processed: i64,
    pub total_raw_kg_processed: f64,
    pub total_produced_dm2: f64,
    pub average_yield_dm2_per_kg: f64,
    pub average_efficiency_pct: f64,
    pub average_merma_pct: f64,
    pub low_stock_chemicals_count: i64,
    pub pending_approvals_count: i64,
}

// ----------------------------------------------------------------------------
// Mappers SQLite internos
// ----------------------------------------------------------------------------

const CHEMICAL_SELECT: &str = "SELECT
    id, tenant_id, code, name, category, unit,
    stock_on_hand, min_stock, unit_cost, supplier_name, safety_sheet,
    notes, is_active, created_at, updated_at
 FROM tannery_chemicals";

fn map_chemical_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<TanneryChemicalRow> {
    Ok(TanneryChemicalRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        category: r.get(4)?,
        unit: r.get(5)?,
        stock_on_hand: r.get(6)?,
        min_stock: r.get(7)?,
        unit_cost: r.get(8)?,
        supplier_name: r.get(9)?,
        safety_sheet: r.get(10)?,
        notes: r.get(11)?,
        is_active: r.get::<_, i64>(12)? != 0,
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
    })
}

const RECIPE_SELECT: &str = "SELECT
    id, tenant_id, code, name, process_stage, raw_type,
    target_leather_type, target_calibre_mm, expected_yield_dm2_per_kg,
    max_variance_pct, estimated_labor_cost_per_kg, estimated_overhead_per_kg,
    notes, is_active, created_at, updated_at
 FROM tannery_recipes";

fn map_recipe_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<TanneryRecipeRow> {
    Ok(TanneryRecipeRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        code: r.get(2)?,
        name: r.get(3)?,
        process_stage: r.get(4)?,
        raw_type: r.get(5)?,
        target_leather_type: r.get(6)?,
        target_calibre_mm: r.get(7)?,
        expected_yield_dm2_per_kg: r.get(8)?,
        max_variance_pct: r.get(9)?,
        estimated_labor_cost_per_kg: r.get(10)?,
        estimated_overhead_per_kg: r.get(11)?,
        notes: r.get(12)?,
        is_active: r.get::<_, i64>(13)? != 0,
        items: None,
        created_at: r.get(14)?,
        updated_at: r.get(15)?,
    })
}

const BATCH_SELECT: &str = "SELECT
    id, tenant_id, batch_folio, raw_type, supplier_name, origin_rastro,
    hides_count, input_weight_kg, raw_cost_per_kg, raw_total_cost,
    recipe_id, recipe_code, recipe_name, drum_code, target_color,
    target_calibre_mm, target_finish, current_stage, status,
    theoretical_chemicals_cost, actual_chemicals_cost, labor_cost,
    overhead_cost, total_batch_cost, expected_yield_dm2_per_kg,
    expected_output_dm2, actual_output_dm2, yield_dm2_per_kg,
    yield_efficiency_pct, merma_dm2, merma_pct, unit_cost_per_dm2,
    has_variance_alert, started_at, completed_at, notes, created_by,
    created_at, updated_at
 FROM tannery_batches";

fn map_batch_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<TanneryBatchRow> {
    Ok(TanneryBatchRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        batch_folio: r.get(2)?,
        raw_type: r.get(3)?,
        supplier_name: r.get(4)?,
        origin_rastro: r.get(5)?,
        hides_count: r.get(6)?,
        input_weight_kg: r.get(7)?,
        raw_cost_per_kg: r.get(8)?,
        raw_total_cost: r.get(9)?,
        recipe_id: r.get(10)?,
        recipe_code: r.get(11)?,
        recipe_name: r.get(12)?,
        drum_code: r.get(13)?,
        target_color: r.get(14)?,
        target_calibre_mm: r.get(15)?,
        target_finish: r.get(16)?,
        current_stage: r.get(17)?,
        status: r.get(18)?,
        theoretical_chemicals_cost: r.get(19)?,
        actual_chemicals_cost: r.get(20)?,
        labor_cost: r.get(21)?,
        overhead_cost: r.get(22)?,
        total_batch_cost: r.get(23)?,
        expected_yield_dm2_per_kg: r.get(24)?,
        expected_output_dm2: r.get(25)?,
        actual_output_dm2: r.get(26)?,
        yield_dm2_per_kg: r.get(27)?,
        yield_efficiency_pct: r.get(28)?,
        merma_dm2: r.get(29)?,
        merma_pct: r.get(30)?,
        unit_cost_per_dm2: r.get(31)?,
        has_variance_alert: r.get::<_, i64>(32)? != 0,
        started_at: r.get(33)?,
        completed_at: r.get(34)?,
        notes: r.get(35)?,
        created_by: r.get(36)?,
        created_at: r.get(37)?,
        updated_at: r.get(38)?,
        consumptions: None,
        outputs: None,
    })
}

fn load_recipe_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<TanneryRecipeRow>, DesktopError> {
    let mut recipe = match conn
        .query_row(
            &format!("{RECIPE_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
            params![tenant_id, id],
            map_recipe_row,
        )
        .optional()?
    {
        Some(r) => r,
        None => return Ok(None),
    };

    let mut stmt = conn.prepare(
        "SELECT id, tenant_id, recipe_id, chemical_id, chemical_code, chemical_name,
                stage_order, stage_name, percentage_on_hide_weight, temperature_c,
                duration_minutes, notes
         FROM tannery_recipe_items
         WHERE tenant_id = ?1 AND recipe_id = ?2
         ORDER BY stage_order ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id, id], |r| {
        Ok(TanneryRecipeItemRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            recipe_id: r.get(2)?,
            chemical_id: r.get(3)?,
            chemical_code: r.get(4)?,
            chemical_name: r.get(5)?,
            stage_order: r.get(6)?,
            stage_name: r.get(7)?,
            percentage_on_hide_weight: r.get(8)?,
            temperature_c: r.get(9)?,
            duration_minutes: r.get(10)?,
            notes: r.get(11)?,
        })
    })?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item?);
    }
    recipe.items = Some(items);
    Ok(Some(recipe))
}

fn load_batch_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<TanneryBatchRow>, DesktopError> {
    let mut batch = match conn
        .query_row(
            &format!("{BATCH_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
            params![tenant_id, id],
            map_batch_row,
        )
        .optional()?
    {
        Some(b) => b,
        None => return Ok(None),
    };

    let mut cons_stmt = conn.prepare(
        "SELECT id, tenant_id, batch_id, chemical_id, chemical_code, chemical_name,
                stage_name, unit, recipe_percentage, theoretical_qty_kg, actual_qty_kg,
                variance_kg, variance_pct, max_allowed_variance_pct, unit_cost,
                theoretical_cost, actual_cost, requires_approval, approval_status,
                approved_by, approved_at, approval_signature, justification,
                created_at, updated_at
         FROM tannery_batch_consumptions
         WHERE tenant_id = ?1 AND batch_id = ?2
         ORDER BY chemical_name ASC",
    )?;
    let cons_rows = cons_stmt.query_map(params![tenant_id, id], |r| {
        Ok(TanneryBatchConsumptionRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            batch_id: r.get(2)?,
            chemical_id: r.get(3)?,
            chemical_code: r.get(4)?,
            chemical_name: r.get(5)?,
            stage_name: r.get(6)?,
            unit: r.get(7)?,
            recipe_percentage: r.get(8)?,
            theoretical_qty_kg: r.get(9)?,
            actual_qty_kg: r.get(10)?,
            variance_kg: r.get(11)?,
            variance_pct: r.get(12)?,
            max_allowed_variance_pct: r.get(13)?,
            unit_cost: r.get(14)?,
            theoretical_cost: r.get(15)?,
            actual_cost: r.get(16)?,
            requires_approval: r.get::<_, i64>(17)? != 0,
            approval_status: r.get(18)?,
            approved_by: r.get(19)?,
            approved_at: r.get(20)?,
            approval_signature: r.get(21)?,
            justification: r.get(22)?,
            created_at: r.get(23)?,
            updated_at: r.get(24)?,
        })
    })?;
    let mut consumptions = Vec::new();
    for item in cons_rows {
        consumptions.push(item?);
    }

    let mut out_stmt = conn.prepare(
        "SELECT id, tenant_id, batch_id, batch_folio, output_folio, leather_sku,
                leather_name, calibre_mm, color, finish_type, quality_grade,
                hides_count, output_dm2, allocated_cost_total, unit_cost_per_dm2,
                production_material_id, synced_to_footwear_warehouse, available_dm2,
                consumed_by_cutting_dm2, notes, created_at, updated_at
         FROM tannery_outputs
         WHERE tenant_id = ?1 AND batch_id = ?2
         ORDER BY quality_grade ASC",
    )?;
    let out_rows = out_stmt.query_map(params![tenant_id, id], |r| {
        Ok(TanneryOutputRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            batch_id: r.get(2)?,
            batch_folio: r.get(3)?,
            output_folio: r.get(4)?,
            leather_sku: r.get(5)?,
            leather_name: r.get(6)?,
            calibre_mm: r.get(7)?,
            color: r.get(8)?,
            finish_type: r.get(9)?,
            quality_grade: r.get(10)?,
            hides_count: r.get(11)?,
            output_dm2: r.get(12)?,
            allocated_cost_total: r.get(13)?,
            unit_cost_per_dm2: r.get(14)?,
            production_material_id: r.get(15)?,
            synced_to_footwear_warehouse: r.get::<_, i64>(16)? != 0,
            available_dm2: r.get(17)?,
            consumed_by_cutting_dm2: r.get(18)?,
            notes: r.get(19)?,
            created_at: r.get(20)?,
            updated_at: r.get(21)?,
        })
    })?;
    let mut outputs = Vec::new();
    for item in out_rows {
        outputs.push(item?);
    }

    batch.consumptions = Some(consumptions);
    batch.outputs = Some(outputs);
    Ok(Some(batch))
}

fn next_batch_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_batches WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let mut n = count + 1;
    loop {
        let folio = format!("LOTE-TAN-{n:04}");
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM tannery_batches WHERE tenant_id = ?1 AND batch_folio = ?2 LIMIT 1",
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

// ----------------------------------------------------------------------------
// 1. QUÍMICOS Y SALES DE TENERÍA
// ----------------------------------------------------------------------------

pub fn chemicals_list(
    engine: &DesktopEngine,
    input: &TanneryTenantParams,
) -> Result<Vec<TanneryChemicalRow>, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut stmt = conn.prepare(&format!(
        "{CHEMICAL_SELECT} WHERE tenant_id = ?1 ORDER BY category ASC, code ASC"
    ))?;
    let rows = stmt.query_map(params![tenant_id], map_chemical_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn chemical_save(
    engine: &DesktopEngine,
    input: &SaveTanneryChemicalInput,
) -> Result<TanneryChemicalRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let clean_code = input.code.trim().to_ascii_uppercase();
    let clean_name = input.name.trim().to_string();
    if clean_code.is_empty() {
        return Err(DesktopError::Business(
            "El código del químico es obligatorio.".into(),
        ));
    }
    if clean_name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del químico es obligatorio.".into(),
        ));
    }
    if !is_valid_chemical_category(&input.category) {
        return Err(DesktopError::Business(format!(
            "Categoría de químico inválida: {}",
            input.category
        )));
    }
    if !is_valid_chemical_unit(&input.unit) {
        return Err(DesktopError::Business(format!(
            "Unidad de químico inválida: {}",
            input.unit
        )));
    }

    let now = now_iso_utc();
    let stock_on_hand = input.stock_on_hand.unwrap_or(0.0);
    let min_stock = input.min_stock.unwrap_or(50.0);
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };
    let supplier_name = clean_opt(input.supplier_name.as_deref());
    let safety_sheet = clean_opt(input.safety_sheet.as_deref());
    let notes = clean_opt(input.notes.as_deref());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let requested_id = clean_opt(input.id.as_deref());
    let target_id = requested_id.clone().unwrap_or_else(|| Uuid::new_v4().to_string());

    let dup: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_chemicals WHERE tenant_id = ?1 AND code = ?2 AND id <> ?3 LIMIT 1",
            params![tenant_id, clean_code, target_id],
            |r| r.get(0),
        )
        .optional()?;
    if dup.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe un químico con el código \"{clean_code}\"."
        )));
    }

    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_chemicals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, target_id],
            |r| r.get(0),
        )
        .optional()?;

    let op = if existing.is_some() {
        tx.execute(
            "UPDATE tannery_chemicals
             SET code = ?1, name = ?2, category = ?3, unit = ?4, stock_on_hand = ?5,
                 min_stock = ?6, unit_cost = ?7, supplier_name = ?8, safety_sheet = ?9,
                 notes = ?10, is_active = ?11, updated_at = ?12, version = version + 1
             WHERE tenant_id = ?13 AND id = ?14",
            params![
                clean_code,
                clean_name,
                input.category,
                input.unit,
                stock_on_hand,
                min_stock,
                input.unit_cost,
                supplier_name,
                safety_sheet,
                notes,
                is_active,
                now,
                tenant_id,
                target_id,
            ],
        )?;
        "UPDATE"
    } else {
        tx.execute(
            "INSERT INTO tannery_chemicals (
                id, tenant_id, code, name, category, unit, stock_on_hand, min_stock,
                unit_cost, supplier_name, safety_sheet, notes, is_active, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                target_id,
                tenant_id,
                clean_code,
                clean_name,
                input.category,
                input.unit,
                stock_on_hand,
                min_stock,
                input.unit_cost,
                supplier_name,
                safety_sheet,
                notes,
                is_active,
                now,
                now,
            ],
        )?;
        "CREATE"
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE_CHEMICAL",
        "tannery",
        "INFO",
        Some("tannery_chemical"),
        Some(&target_id),
        &format!("Químico guardado: {clean_code} ({clean_name})"),
        Some(json!({ "code": clean_code, "unit": input.unit, "stockOnHand": stock_on_hand })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_chemicals",
        &target_id,
        op,
        json!({ "id": target_id, "code": clean_code }),
    );
    tx.commit()?;

    let saved = conn
        .query_row(
            &format!("{CHEMICAL_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
            params![tenant_id, target_id],
            map_chemical_row,
        )
        .optional()?
        .ok_or_else(|| DesktopError::Business("Error al guardar químico de tenería.".into()))?;
    Ok(saved)
}

// ----------------------------------------------------------------------------
// 2. RECETAS MAESTRAS DE CURTIDO Y ACABADO
// ----------------------------------------------------------------------------

pub fn recipes_list(
    engine: &DesktopEngine,
    input: &TanneryTenantParams,
) -> Result<Vec<TanneryRecipeRow>, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut stmt = conn.prepare(&format!(
        "{RECIPE_SELECT} WHERE tenant_id = ?1 ORDER BY code ASC"
    ))?;
    let rows = stmt.query_map(params![tenant_id], map_recipe_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn recipe_get(
    engine: &DesktopEngine,
    input: &TanneryIdParams,
) -> Result<Option<TanneryRecipeRow>, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    load_recipe_conn(&conn, &tenant_id, &input.id)
}

pub fn recipe_save(
    engine: &DesktopEngine,
    input: &SaveTanneryRecipeInput,
) -> Result<TanneryRecipeRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let clean_code = input.code.trim().to_ascii_uppercase();
    let clean_name = input.name.trim().to_string();
    if clean_code.is_empty() {
        return Err(DesktopError::Business(
            "El código de la receta es obligatorio.".into(),
        ));
    }
    if clean_name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre de la receta es obligatorio.".into(),
        ));
    }

    let process_stage = clean_opt(input.process_stage.as_deref())
        .unwrap_or_else(|| "proceso_completo".to_string());
    if !is_valid_process_stage(&process_stage) {
        return Err(DesktopError::Business(format!(
            "Etapa de proceso inválida: {process_stage}"
        )));
    }

    let raw_type =
        clean_opt(input.raw_type.as_deref()).unwrap_or_else(|| "wet_blue".to_string());
    if !is_valid_raw_type(&raw_type) {
        return Err(DesktopError::Business(format!(
            "Tipo de materia prima inválido: {raw_type}"
        )));
    }

    let target_leather_type = clean_opt(input.target_leather_type.as_deref())
        .unwrap_or_else(|| "Crazy Horse".to_string());
    let target_calibre_mm = clean_opt(input.target_calibre_mm.as_deref())
        .unwrap_or_else(|| "1.8 - 2.0 mm".to_string());
    let expected_yield = input.expected_yield_dm2_per_kg.unwrap_or(16.5);
    if !expected_yield.is_finite() || expected_yield <= 0.0 {
        return Err(DesktopError::Business(
            "El rendimiento esperado (dm2/kg) debe ser mayor a 0.".into(),
        ));
    }
    let max_variance_pct = input.max_variance_pct.unwrap_or(5.0);
    if !max_variance_pct.is_finite() || max_variance_pct < 0.0 {
        return Err(DesktopError::Business(
            "La variación máxima permitida (%) no puede ser negativa.".into(),
        ));
    }
    let est_labor = input.estimated_labor_cost_per_kg.unwrap_or(4.5);
    let est_overhead = input.estimated_overhead_per_kg.unwrap_or(2.0);
    let notes = clean_opt(input.notes.as_deref());
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };
    let now = now_iso_utc();

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let target_id = clean_opt(input.id.as_deref()).unwrap_or_else(|| Uuid::new_v4().to_string());

    let dup: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_recipes WHERE tenant_id = ?1 AND code = ?2 AND id <> ?3 LIMIT 1",
            params![tenant_id, clean_code, target_id],
            |r| r.get(0),
        )
        .optional()?;
    if dup.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe una receta con el código \"{clean_code}\"."
        )));
    }

    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_recipes WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, target_id],
            |r| r.get(0),
        )
        .optional()?;

    let op = if existing.is_some() {
        tx.execute(
            "UPDATE tannery_recipes
             SET code = ?1, name = ?2, process_stage = ?3, raw_type = ?4, target_leather_type = ?5,
                 target_calibre_mm = ?6, expected_yield_dm2_per_kg = ?7, max_variance_pct = ?8,
                 estimated_labor_cost_per_kg = ?9, estimated_overhead_per_kg = ?10, notes = ?11,
                 is_active = ?12, updated_at = ?13, version = version + 1
             WHERE tenant_id = ?14 AND id = ?15",
            params![
                clean_code,
                clean_name,
                process_stage,
                raw_type,
                target_leather_type,
                target_calibre_mm,
                expected_yield,
                max_variance_pct,
                est_labor,
                est_overhead,
                notes,
                is_active,
                now,
                tenant_id,
                target_id,
            ],
        )?;
        "UPDATE"
    } else {
        tx.execute(
            "INSERT INTO tannery_recipes (
                id, tenant_id, code, name, process_stage, raw_type, target_leather_type,
                target_calibre_mm, expected_yield_dm2_per_kg, max_variance_pct,
                estimated_labor_cost_per_kg, estimated_overhead_per_kg, notes, is_active,
                created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            params![
                target_id,
                tenant_id,
                clean_code,
                clean_name,
                process_stage,
                raw_type,
                target_leather_type,
                target_calibre_mm,
                expected_yield,
                max_variance_pct,
                est_labor,
                est_overhead,
                notes,
                is_active,
                now,
                now,
            ],
        )?;
        "CREATE"
    };

    // Registrar tombstones para items reemplazados y limpiar items de la receta del tenant
    {
        let mut old_stmt = tx.prepare(
            "SELECT id FROM tannery_recipe_items WHERE tenant_id = ?1 AND recipe_id = ?2",
        )?;
        let old_ids = old_stmt.query_map(params![tenant_id, target_id], |r| r.get::<_, String>(0))?;
        for old_id in old_ids {
            let oid = old_id?;
            record_tombstone_conn(&tx, &tenant_id, "tannery_recipe_items", &oid);
        }
    }
    tx.execute(
        "DELETE FROM tannery_recipe_items WHERE tenant_id = ?1 AND recipe_id = ?2",
        params![tenant_id, target_id],
    )?;

    let mut order_seq = 1i64;
    for item in &input.items {
        if !item.percentage_on_hide_weight.is_finite() || item.percentage_on_hide_weight <= 0.0 {
            return Err(DesktopError::Business(
                "El porcentaje sobre peso de piel en cada ingrediente debe ser mayor a 0.".into(),
            ));
        }

        let chem: Option<(String, String)> = tx
            .query_row(
                "SELECT code, name FROM tannery_chemicals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, item.chemical_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let (db_code, db_name) = chem.ok_or_else(|| {
            DesktopError::Business(format!(
                "Químico no encontrado en el catálogo del tenant: {}",
                item.chemical_id
            ))
        })?;

        let chem_code = clean_opt(item.chemical_code.as_deref()).unwrap_or(db_code);
        let chem_name = clean_opt(item.chemical_name.as_deref()).unwrap_or(db_name);
        let stage_order = item.stage_order.unwrap_or(order_seq);
        order_seq += 1;
        let stage_name = clean_opt(item.stage_name.as_deref())
            .unwrap_or_else(|| "Recurtido y Engrase".to_string());
        let temperature_c = item.temperature_c.unwrap_or(40.0);
        let duration_minutes = item.duration_minutes.unwrap_or(60);
        let item_notes = clean_opt(item.notes.as_deref());
        let item_id = Uuid::new_v4().to_string();

        tx.execute(
            "INSERT INTO tannery_recipe_items (
                id, tenant_id, recipe_id, chemical_id, chemical_code, chemical_name,
                stage_order, stage_name, percentage_on_hide_weight, temperature_c,
                duration_minutes, notes, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                item_id,
                tenant_id,
                target_id,
                item.chemical_id,
                chem_code,
                chem_name,
                stage_order,
                stage_name,
                item.percentage_on_hide_weight,
                temperature_c,
                duration_minutes,
                item_notes,
                now,
                now,
            ],
        )?;
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "tannery_recipe_items",
            &item_id,
            "CREATE",
            json!({ "id": item_id, "recipeId": target_id }),
        );
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE_RECIPE",
        "tannery",
        "INFO",
        Some("tannery_recipe"),
        Some(&target_id),
        &format!("Receta de tenería guardada: {clean_code} ({clean_name})"),
        Some(json!({ "code": clean_code, "itemsCount": input.items.len() })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_recipes",
        &target_id,
        op,
        json!({ "id": target_id, "code": clean_code }),
    );
    tx.commit()?;

    load_recipe_conn(&conn, &tenant_id, &target_id)?
        .ok_or_else(|| DesktopError::Business("Error al guardar receta de tenería.".into()))
}

// ----------------------------------------------------------------------------
// 3. LOTES / TAMBORES DE PRODUCCIÓN
// ----------------------------------------------------------------------------

pub fn batches_list(
    engine: &DesktopEngine,
    input: &ListTanneryBatchesParams,
) -> Result<Vec<TanneryBatchRow>, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let status_filter = clean_opt(input.status.as_deref());
    let mut out = Vec::new();
    if let Some(st) = status_filter {
        let mut stmt = conn.prepare(&format!(
            "{BATCH_SELECT} WHERE tenant_id = ?1 AND status = ?2 ORDER BY started_at DESC"
        ))?;
        let rows = stmt.query_map(params![tenant_id, st], map_batch_row)?;
        for row in rows {
            out.push(row?);
        }
    } else {
        let mut stmt = conn.prepare(&format!(
            "{BATCH_SELECT} WHERE tenant_id = ?1 ORDER BY started_at DESC"
        ))?;
        let rows = stmt.query_map(params![tenant_id], map_batch_row)?;
        for row in rows {
            out.push(row?);
        }
    }
    Ok(out)
}

pub fn batch_get(
    engine: &DesktopEngine,
    input: &TanneryIdParams,
) -> Result<Option<TanneryBatchRow>, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    load_batch_conn(&conn, &tenant_id, &input.id)
}

pub fn batch_create(
    engine: &DesktopEngine,
    input: &CreateTanneryBatchInput,
) -> Result<TanneryBatchRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    if !is_valid_raw_type(&input.raw_type) {
        return Err(DesktopError::Business(format!(
            "Tipo de materia prima inválido: {}",
            input.raw_type
        )));
    }
    let supplier_name = input.supplier_name.trim().to_string();
    if supplier_name.is_empty() {
        return Err(DesktopError::Business(
            "El proveedor de la piel es obligatorio.".into(),
        ));
    }
    if input.hides_count <= 0 {
        return Err(DesktopError::Business(
            "La cantidad de cueros debe ser mayor a 0.".into(),
        ));
    }
    if !input.input_weight_kg.is_finite() || input.input_weight_kg <= 0.0 {
        return Err(DesktopError::Business(
            "El peso de entrada (kg) debe ser mayor a 0.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let recipe = load_recipe_conn(&tx, &tenant_id, &input.recipe_id)?
        .ok_or_else(|| DesktopError::Business("Receta maestra de tenería no encontrada.".into()))?;

    let id = Uuid::new_v4().to_string();
    let now = now_iso_utc();
    let folio = match clean_opt(input.batch_folio.as_deref()) {
        Some(f) => f.to_ascii_uppercase(),
        None => next_batch_folio(&tx, &tenant_id)?,
    };

    let dup_folio: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_batches WHERE tenant_id = ?1 AND batch_folio = ?2 LIMIT 1",
            params![tenant_id, folio],
            |r| r.get(0),
        )
        .optional()?;
    if dup_folio.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe un lote con el folio \"{folio}\"."
        )));
    }

    let raw_total_cost = round2(input.input_weight_kg * input.raw_cost_per_kg);
    let labor_per_kg = if recipe.estimated_labor_cost_per_kg > 0.0 {
        recipe.estimated_labor_cost_per_kg
    } else {
        4.5
    };
    let overhead_per_kg = if recipe.estimated_overhead_per_kg > 0.0 {
        recipe.estimated_overhead_per_kg
    } else {
        2.0
    };
    let labor_cost = round2(input.input_weight_kg * labor_per_kg);
    let overhead_cost = round2(input.input_weight_kg * overhead_per_kg);
    let expected_output_dm2 = round2(input.input_weight_kg * recipe.expected_yield_dm2_per_kg);

    let drum_code = {
        let trimmed = input.drum_code.trim();
        if trimmed.is_empty() {
            "TAMBOR-01".to_string()
        } else {
            trimmed.to_string()
        }
    };
    let target_color =
        clean_opt(input.target_color.as_deref()).unwrap_or_else(|| "Tabaco Crazy".to_string());
    let target_calibre_mm = clean_opt(input.target_calibre_mm.as_deref())
        .unwrap_or_else(|| recipe.target_calibre_mm.clone());
    let target_finish = clean_opt(input.target_finish.as_deref())
        .unwrap_or_else(|| recipe.target_leather_type.clone());
    let origin_rastro = clean_opt(input.origin_rastro.as_deref());
    let notes = clean_opt(input.notes.as_deref());
    let created_by = clean_opt(input.created_by.as_deref()).or_else(|| {
        if sess.display_name.trim().is_empty() {
            Some(sess.username.clone())
        } else {
            Some(sess.display_name.clone())
        }
    });

    tx.execute(
        "INSERT INTO tannery_batches (
            id, tenant_id, batch_folio, raw_type, supplier_name, origin_rastro,
            hides_count, input_weight_kg, raw_cost_per_kg, raw_total_cost,
            recipe_id, recipe_code, recipe_name, drum_code, target_color,
            target_calibre_mm, target_finish, current_stage, status,
            theoretical_chemicals_cost, actual_chemicals_cost, labor_cost,
            overhead_cost, total_batch_cost, expected_yield_dm2_per_kg,
            expected_output_dm2, actual_output_dm2, yield_dm2_per_kg,
            yield_efficiency_pct, merma_dm2, merma_pct, unit_cost_per_dm2,
            has_variance_alert, started_at, notes, created_by, created_at, updated_at
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
            ?16, ?17, 'recepcion_crudo', 'in_progress',
            0, 0, ?18, ?19, ?20, ?21, ?22, 0, 0, 100, 0, 0, 0, 0, ?23, ?24, ?25, ?26, ?27
         )",
        params![
            id,
            tenant_id,
            folio,
            input.raw_type,
            supplier_name,
            origin_rastro,
            input.hides_count,
            input.input_weight_kg,
            input.raw_cost_per_kg,
            raw_total_cost,
            recipe.id,
            recipe.code,
            recipe.name,
            drum_code,
            target_color,
            target_calibre_mm,
            target_finish,
            labor_cost,
            overhead_cost,
            round2(raw_total_cost + labor_cost + overhead_cost),
            recipe.expected_yield_dm2_per_kg,
            expected_output_dm2,
            now,
            notes,
            created_by,
            now,
            now,
        ],
    )?;

    let mut theoretical_chemicals_cost = 0.0_f64;
    for item in recipe.items.unwrap_or_default() {
        let chem: Option<(String, f64)> = tx
            .query_row(
                "SELECT unit, unit_cost FROM tannery_chemicals WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, item.chemical_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (chem_unit, unit_cost) = chem.unwrap_or_else(|| ("kg".to_string(), 0.0));
        let theoretical_qty = round4((input.input_weight_kg * item.percentage_on_hide_weight) / 100.0);
        let theo_cost = round2(theoretical_qty * unit_cost);
        theoretical_chemicals_cost = round2(theoretical_chemicals_cost + theo_cost);

        let cons_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO tannery_batch_consumptions (
                id, tenant_id, batch_id, chemical_id, chemical_code, chemical_name,
                stage_name, unit, recipe_percentage, theoretical_qty_kg, actual_qty_kg,
                variance_kg, variance_pct, max_allowed_variance_pct, unit_cost,
                theoretical_cost, actual_cost, requires_approval, approval_status,
                created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, 0, ?12, ?13, ?14, ?15, 0, 'auto_approved', ?16, ?17)",
            params![
                cons_id,
                tenant_id,
                id,
                item.chemical_id,
                item.chemical_code,
                item.chemical_name,
                item.stage_name,
                chem_unit,
                item.percentage_on_hide_weight,
                theoretical_qty,
                theoretical_qty,
                recipe.max_variance_pct,
                unit_cost,
                theo_cost,
                theo_cost,
                now,
                now,
            ],
        )?;
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "tannery_batch_consumptions",
            &cons_id,
            "CREATE",
            json!({ "id": cons_id, "batchId": id }),
        );
    }

    let total_batch_cost =
        round2(raw_total_cost + theoretical_chemicals_cost + labor_cost + overhead_cost);
    tx.execute(
        "UPDATE tannery_batches
         SET theoretical_chemicals_cost = ?1,
             actual_chemicals_cost = ?2,
             total_batch_cost = ?3
         WHERE tenant_id = ?4 AND id = ?5",
        params![
            theoretical_chemicals_cost,
            theoretical_chemicals_cost,
            total_batch_cost,
            tenant_id,
            id,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CREATE_BATCH",
        "tannery",
        "INFO",
        Some("tannery_batch"),
        Some(&id),
        &format!("Lote de tenería creado: {folio}"),
        Some(json!({ "batchFolio": folio, "recipeId": recipe.id, "inputWeightKg": input.input_weight_kg })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_batches",
        &id,
        "CREATE",
        json!({ "id": id, "batchFolio": folio }),
    );
    tx.commit()?;

    load_batch_conn(&conn, &tenant_id, &id)?
        .ok_or_else(|| DesktopError::Business("Error al generar lote de tenería.".into()))
}

// ----------------------------------------------------------------------------
// 4. CONTROL DE CONSUMOS QUÍMICOS TEÓRICO VS REAL Y BLOQUEO POR VARIANZA (±5%)
// ----------------------------------------------------------------------------

pub fn batch_record_consumptions(
    engine: &DesktopEngine,
    input: &RecordTanneryConsumptionsInput,
) -> Result<TanneryBatchRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let now = now_iso_utc();

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let batch_info: Option<(f64, f64, f64, String)> = tx
        .query_row(
            "SELECT raw_total_cost, labor_cost, overhead_cost, status
             FROM tannery_batches WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.batch_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    let (raw_total_cost, labor_cost, overhead_cost, batch_status) = batch_info
        .ok_or_else(|| DesktopError::Business("Lote de tenería no encontrado.".into()))?;

    if batch_status == "cancelled" {
        return Err(DesktopError::Business(
            "No se pueden registrar consumos en un lote cancelado.".into(),
        ));
    }

    for entry in &input.consumptions {
        if !entry.actual_qty_kg.is_finite() || entry.actual_qty_kg < 0.0 {
            return Err(DesktopError::Business(
                "La cantidad real consumida de químico no puede ser negativa.".into(),
            ));
        }

        let cons_row: Option<(String, f64, f64, f64, f64, String)> = tx
            .query_row(
                "SELECT chemical_id, theoretical_qty_kg, actual_qty_kg, max_allowed_variance_pct, unit_cost, approval_status
                 FROM tannery_batch_consumptions
                 WHERE tenant_id = ?1 AND id = ?2 AND batch_id = ?3 LIMIT 1",
                params![tenant_id, entry.consumption_id, input.batch_id],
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

        let Some((
            chemical_id,
            theoretical_qty_kg,
            prev_actual_qty_kg,
            max_allowed_variance_pct,
            unit_cost,
            approval_status,
        )) = cons_row
        else {
            continue;
        };

        let actual_qty = entry.actual_qty_kg;
        let variance_kg = round4(actual_qty - theoretical_qty_kg);
        let variance_pct = if theoretical_qty_kg > 0.0 {
            round2(((actual_qty - theoretical_qty_kg) / theoretical_qty_kg) * 100.0)
        } else {
            0.0
        };
        let actual_cost = round2(actual_qty * unit_cost);

        let max_allowed = if max_allowed_variance_pct.is_finite() && max_allowed_variance_pct >= 0.0
        {
            max_allowed_variance_pct
        } else {
            5.0
        };

        // Evaluación BILATERAL de variación (> +límite ó < -límite).
        // Para el estándar ±5% se integra omnicanal_core::evaluate_tannery_variance.
        let exceeds = if theoretical_qty_kg > 0.0 {
            if (max_allowed - 5.0).abs() < 1e-9 {
                matches!(
                    evaluate_tannery_variance(theoretical_qty_kg, actual_qty),
                    Ok(TanneryVarianceOutcome::VarianceBlocked { .. })
                )
            } else {
                let raw_pct = ((actual_qty - theoretical_qty_kg) / theoretical_qty_kg) * 100.0;
                raw_pct.abs() > max_allowed + 1e-9
            }
        } else {
            false
        };

        let exceeds_flag: i64 = if exceeds { 1 } else { 0 };
        let req_approval_flag: i64 = if exceeds && approval_status != "approved_remote" {
            1
        } else {
            0
        };

        tx.execute(
            "UPDATE tannery_batch_consumptions
             SET actual_qty_kg = ?1,
                 variance_kg = ?2,
                 variance_pct = ?3,
                 actual_cost = ?4,
                 requires_approval = ?5,
                 approval_status = CASE
                   WHEN ?6 = 1 AND approval_status <> 'approved_remote' THEN 'pending_supabase_approval'
                   ELSE approval_status
                 END,
                 updated_at = ?7,
                 version = version + 1
             WHERE tenant_id = ?8 AND id = ?9 AND batch_id = ?10",
            params![
                actual_qty,
                variance_kg,
                variance_pct,
                actual_cost,
                req_approval_flag,
                exceeds_flag,
                now,
                tenant_id,
                entry.consumption_id,
                input.batch_id,
            ],
        )?;

        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "tannery_batch_consumptions",
            &entry.consumption_id,
            "UPDATE",
            json!({ "id": entry.consumption_id, "batchId": input.batch_id, "variancePct": variance_pct }),
        );

        let qty_diff = actual_qty - prev_actual_qty_kg;
        if qty_diff.abs() > 1e-9 {
            tx.execute(
                "UPDATE tannery_chemicals
                 SET stock_on_hand = MAX(0, stock_on_hand - ?1),
                     updated_at = ?2,
                     version = version + 1
                 WHERE tenant_id = ?3 AND id = ?4",
                params![qty_diff, now, tenant_id, chemical_id],
            )?;
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "tannery_chemicals",
                &chemical_id,
                "UPDATE",
                json!({ "id": chemical_id, "delta": -qty_diff }),
            );
        }
    }

    let total_actual_chem_cost: f64 = tx.query_row(
        "SELECT COALESCE(SUM(actual_cost), 0)
         FROM tannery_batch_consumptions
         WHERE tenant_id = ?1 AND batch_id = ?2",
        params![tenant_id, input.batch_id],
        |r| r.get(0),
    )?;

    let pending_count: i64 = tx.query_row(
        "SELECT COUNT(*)
         FROM tannery_batch_consumptions
         WHERE tenant_id = ?1 AND batch_id = ?2 AND approval_status = 'pending_supabase_approval'",
        params![tenant_id, input.batch_id],
        |r| r.get(0),
    )?;

    let has_block_flag: i64 = if pending_count > 0 { 1 } else { 0 };
    let total_cost = round2(raw_total_cost + total_actual_chem_cost + labor_cost + overhead_cost);

    tx.execute(
        "UPDATE tannery_batches
         SET actual_chemicals_cost = ?1,
             total_batch_cost = ?2,
             has_variance_alert = ?3,
             status = CASE WHEN ?4 = 1 THEN 'blocked_variance' ELSE status END,
             current_stage = CASE WHEN ?5 = 1 THEN 'bloqueado_variacion' ELSE current_stage END,
             updated_at = ?6,
             version = version + 1
         WHERE tenant_id = ?7 AND id = ?8",
        params![
            round2(total_actual_chem_cost),
            total_cost,
            has_block_flag,
            has_block_flag,
            has_block_flag,
            now,
            tenant_id,
            input.batch_id,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "RECORD_CONSUMPTIONS",
        "tannery",
        if has_block_flag == 1 { "WARN" } else { "INFO" },
        Some("tannery_batch"),
        Some(&input.batch_id),
        if has_block_flag == 1 {
            "Consumos registrados: lote bloqueado por variación fuera de tolerancia"
        } else {
            "Consumos químicos registrados dentro de tolerancia"
        },
        Some(json!({ "batchId": input.batch_id, "blocked": has_block_flag == 1 })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_batches",
        &input.batch_id,
        "UPDATE",
        json!({ "id": input.batch_id, "hasVarianceAlert": has_block_flag == 1 }),
    );
    tx.commit()?;

    load_batch_conn(&conn, &tenant_id, &input.batch_id)?.ok_or_else(|| {
        DesktopError::Business("Error al registrar consumos químicos de tenería.".into())
    })
}

// ----------------------------------------------------------------------------
// 5. AUTORIZACIÓN ADMINISTRATIVA ANTE VARIACIÓN DE QUÍMICOS
// ----------------------------------------------------------------------------

pub fn batch_approve_variance(
    engine: &DesktopEngine,
    input: &ApproveTanneryVarianceParams,
) -> Result<TanneryBatchRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let now = now_iso_utc();

    let approved_by = clean_opt(input.approved_by.as_deref()).unwrap_or_else(|| {
        if sess.display_name.trim().is_empty() {
            sess.username.clone()
        } else {
            sess.display_name.clone()
        }
    });
    let sig = clean_opt(input.signature.as_deref()).unwrap_or_else(|| {
        format!(
            "AUTH-APP-{:X}",
            chrono::Utc::now().timestamp_millis()
        )
    });
    let justification = input.justification.trim().to_string();

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let exists: Option<String> = tx
        .query_row(
            "SELECT id FROM tannery_batch_consumptions
             WHERE tenant_id = ?1 AND id = ?2 AND batch_id = ?3 LIMIT 1",
            params![tenant_id, input.consumption_id, input.batch_id],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(DesktopError::Business(
            "Registro de consumo químico no encontrado en el lote.".into(),
        ));
    }

    tx.execute(
        "UPDATE tannery_batch_consumptions
         SET approval_status = 'approved_remote',
             approved_by = ?1,
             approved_at = ?2,
             approval_signature = ?3,
             justification = ?4,
             requires_approval = 0,
             updated_at = ?5,
             version = version + 1
         WHERE tenant_id = ?6 AND id = ?7 AND batch_id = ?8",
        params![
            approved_by,
            now,
            sig,
            justification,
            now,
            tenant_id,
            input.consumption_id,
            input.batch_id,
        ],
    )?;

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_batch_consumptions",
        &input.consumption_id,
        "UPDATE",
        json!({ "id": input.consumption_id, "approvalStatus": "approved_remote" }),
    );

    let pending_count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM tannery_batch_consumptions
         WHERE tenant_id = ?1 AND batch_id = ?2 AND approval_status = 'pending_supabase_approval'",
        params![tenant_id, input.batch_id],
        |r| r.get(0),
    )?;

    if pending_count == 0 {
        tx.execute(
            "UPDATE tannery_batches
             SET status = 'in_progress',
                 current_stage = 'acabado_medicion',
                 has_variance_alert = 0,
                 updated_at = ?1,
                 version = version + 1
             WHERE tenant_id = ?2 AND id = ?3",
            params![now, tenant_id, input.batch_id],
        )?;
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "tannery_batches",
            &input.batch_id,
            "UPDATE",
            json!({ "id": input.batch_id, "status": "in_progress" }),
        );
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "APPROVE_CHEMICAL_VARIANCE",
        "tannery",
        "INFO",
        Some("tannery_batch"),
        Some(&input.batch_id),
        &format!("Variación aprobada por {approved_by} (firma: {sig})"),
        Some(json!({ "consumptionId": input.consumption_id, "pendingRemaining": pending_count })),
        "success",
    );
    tx.commit()?;

    load_batch_conn(&conn, &tenant_id, &input.batch_id)?
        .ok_or_else(|| DesktopError::Business("Error al autorizar variación de químicos.".into()))
}

// ----------------------------------------------------------------------------
// 6. MEDICIÓN DE SALIDA EN dm2, RENDIMIENTO (YIELD), MERMA Y ALMACÉN DE CORTE
// ----------------------------------------------------------------------------

pub fn batch_record_output(
    engine: &DesktopEngine,
    input: &RecordTanneryOutputInput,
) -> Result<TanneryBatchRow, DesktopError> {
    let sess = require_permission(engine, "tannery.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let now = now_iso_utc();

    let leather_name = input.leather_name.trim().to_string();
    let calibre_mm = input.calibre_mm.trim().to_string();
    let color = input.color.trim().to_string();
    let finish_type = input.finish_type.trim().to_string();

    if leather_name.is_empty() || color.is_empty() {
        return Err(DesktopError::Business(
            "El nombre de la piel y el color son obligatorios.".into(),
        ));
    }

    for out_item in &input.outputs {
        if !is_valid_quality_grade(&out_item.quality_grade) {
            return Err(DesktopError::Business(format!(
                "Grado de calidad inválido: {}",
                out_item.quality_grade
            )));
        }
    }

    let total_output_dm2 = round2(
        input
            .outputs
            .iter()
            .map(|o| if o.output_dm2.is_finite() { o.output_dm2.max(0.0) } else { 0.0 })
            .sum(),
    );
    if total_output_dm2 <= 0.0 {
        return Err(DesktopError::Business(
            "La medición de decímetros cuadrados (dm2) debe ser mayor a 0.".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let batch_row: Option<(String, String, f64, f64, f64, f64)> = tx
        .query_row(
            "SELECT batch_folio, status, input_weight_kg, expected_yield_dm2_per_kg,
                    expected_output_dm2, total_batch_cost
             FROM tannery_batches
             WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.batch_id],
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

    let (
        batch_folio,
        batch_status,
        input_weight_kg,
        expected_yield_raw,
        expected_output_dm2_raw,
        total_batch_cost,
    ) = batch_row
        .ok_or_else(|| DesktopError::Business("Lote de tenería no encontrado.".into()))?;

    if batch_status == "blocked_variance" {
        return Err(DesktopError::Business(
            "El lote está bloqueado por variación de químicos (> ±5%). Autoriza la variación antes de medir salida.".into(),
        ));
    }
    if batch_status == "cancelled" {
        return Err(DesktopError::Business(
            "No se puede registrar salida en un lote cancelado.".into(),
        ));
    }

    let input_kg = if input_weight_kg > 0.0 {
        input_weight_kg
    } else {
        1.0
    };
    let expected_yield = if expected_yield_raw > 0.0 {
        expected_yield_raw
    } else {
        16.5
    };
    let expected_output_dm2 = if expected_output_dm2_raw > 0.0 {
        expected_output_dm2_raw
    } else {
        round2(input_kg * expected_yield)
    };

    let actual_yield_dm2_per_kg = round2(total_output_dm2 / input_kg);
    let yield_efficiency_pct = round2((actual_yield_dm2_per_kg / expected_yield) * 100.0);
    let merma_dm2 = round2(expected_output_dm2 - total_output_dm2).max(0.0);
    let merma_pct = if expected_output_dm2 > 0.0 {
        round2((merma_dm2 / expected_output_dm2) * 100.0)
    } else {
        0.0
    };
    let real_unit_cost_per_dm2 = round4(total_batch_cost / total_output_dm2);

    // Limpiar salidas previas si se está re-midiendo y registrar tombstones
    {
        let mut old_out = tx.prepare(
            "SELECT id FROM tannery_outputs WHERE tenant_id = ?1 AND batch_id = ?2",
        )?;
        let old_ids =
            old_out.query_map(params![tenant_id, input.batch_id], |r| r.get::<_, String>(0))?;
        for old_id in old_ids {
            record_tombstone_conn(&tx, &tenant_id, "tannery_outputs", &old_id?);
        }
    }
    tx.execute(
        "DELETE FROM tannery_outputs WHERE tenant_id = ?1 AND batch_id = ?2",
        params![tenant_id, input.batch_id],
    )?;

    let color_slug = color
        .to_ascii_uppercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("-");

    let mut idx = 1usize;
    for out_item in &input.outputs {
        let dm2 = if out_item.output_dm2.is_finite() {
            out_item.output_dm2
        } else {
            0.0
        };
        if dm2 <= 0.0 {
            continue;
        }

        let out_folio = format!("{batch_folio}-MED-{idx:02}");
        idx += 1;
        let grade_upper = out_item.quality_grade.to_ascii_uppercase();
        let leather_sku = format!("PIEL-{color_slug}-{grade_upper}");
        let allocated_cost = round2(dm2 * real_unit_cost_per_dm2);
        let mat_name = format!("{leather_name} ({color} · {grade_upper})");
        let mat_notes = format!(
            "Generado automáticamente por Tenería desde {batch_folio}. Rendimiento: {actual_yield_dm2_per_kg} dm2/kg. Calibre: {calibre_mm}."
        );

        // Insertar o sumar en production_materials (category = 'corte', unit = 'dm2')
        let existing_mat: Option<(String, f64)> = tx
            .query_row(
                "SELECT id, stock_on_hand FROM production_materials
                 WHERE tenant_id = ?1 AND code = ?2 LIMIT 1",
                params![tenant_id, leather_sku],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let prod_mat_id = if let Some((mat_id, prev_stock)) = existing_mat {
            let new_stock = round2(prev_stock + dm2);
            tx.execute(
                "UPDATE production_materials
                 SET name = ?1, category = 'corte', unit = 'dm2', color = ?2,
                     stock_on_hand = ?3, cost_unit = ?4, notes = ?5,
                     is_active = 1, updated_at = datetime('now','utc'), version = version + 1
                 WHERE tenant_id = ?6 AND id = ?7",
                params![
                    mat_name,
                    color,
                    new_stock,
                    round2(real_unit_cost_per_dm2),
                    mat_notes,
                    tenant_id,
                    mat_id,
                ],
            )?;
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "production_materials",
                &mat_id,
                "UPDATE",
                json!({ "id": mat_id, "code": leather_sku, "stockOnHand": new_stock }),
            );
            mat_id
        } else {
            let mat_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO production_materials (
                    id, tenant_id, code, name, category, unit, color, size_range,
                    stock_on_hand, stock_reserved, min_stock, reorder_point, cost_unit,
                    yield_per_pair, default_supplier_id, warehouse_location, notes,
                    is_active, created_at, updated_at, version
                 ) VALUES (
                    ?1, ?2, ?3, ?4, 'corte', 'dm2', ?5, NULL,
                    ?6, 0, 20, 40, ?7,
                    1, NULL, 'Almacén Insumos · Pasillo A', ?8,
                    1, datetime('now','utc'), datetime('now','utc'), 1
                 )",
                params![
                    mat_id,
                    tenant_id,
                    leather_sku,
                    mat_name,
                    color,
                    round2(dm2),
                    round2(real_unit_cost_per_dm2),
                    mat_notes,
                ],
            )?;
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "production_materials",
                &mat_id,
                "CREATE",
                json!({ "id": mat_id, "code": leather_sku, "stockOnHand": round2(dm2) }),
            );
            mat_id
        };

        let out_id = Uuid::new_v4().to_string();
        let hides = if out_item.hides_count > 0 {
            out_item.hides_count
        } else {
            1
        };
        let out_notes = clean_opt(out_item.notes.as_deref());

        tx.execute(
            "INSERT INTO tannery_outputs (
                id, tenant_id, batch_id, batch_folio, output_folio, leather_sku,
                leather_name, calibre_mm, color, finish_type, quality_grade,
                hides_count, output_dm2, allocated_cost_total, unit_cost_per_dm2,
                production_material_id, synced_to_footwear_warehouse, available_dm2,
                consumed_by_cutting_dm2, notes, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 1, ?17, 0, ?18, ?19, ?20)",
            params![
                out_id,
                tenant_id,
                input.batch_id,
                batch_folio,
                out_folio,
                leather_sku,
                leather_name,
                calibre_mm,
                color,
                finish_type,
                out_item.quality_grade,
                hides,
                dm2,
                allocated_cost,
                real_unit_cost_per_dm2,
                prod_mat_id,
                dm2,
                out_notes,
                now,
                now,
            ],
        )?;
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "tannery_outputs",
            &out_id,
            "CREATE",
            json!({ "id": out_id, "batchId": input.batch_id, "outputDm2": dm2 }),
        );
    }

    let batch_notes = clean_opt(input.notes.as_deref());
    tx.execute(
        "UPDATE tannery_batches
         SET current_stage = 'terminado_liberado',
             status = 'completed',
             actual_output_dm2 = ?1,
             yield_dm2_per_kg = ?2,
             yield_efficiency_pct = ?3,
             merma_dm2 = ?4,
             merma_pct = ?5,
             unit_cost_per_dm2 = ?6,
             notes = COALESCE(?7, notes),
             completed_at = ?8,
             updated_at = ?9,
             version = version + 1
         WHERE tenant_id = ?10 AND id = ?11",
        params![
            total_output_dm2,
            actual_yield_dm2_per_kg,
            yield_efficiency_pct,
            merma_dm2,
            merma_pct,
            real_unit_cost_per_dm2,
            batch_notes,
            now,
            now,
            tenant_id,
            input.batch_id,
        ],
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "RECORD_OUTPUT",
        "tannery",
        "INFO",
        Some("tannery_batch"),
        Some(&input.batch_id),
        &format!("Salida de tenería medida y liberada: {total_output_dm2} dm2 ({batch_folio})"),
        Some(json!({ "totalOutputDm2": total_output_dm2, "yieldDm2PerKg": actual_yield_dm2_per_kg })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "tannery_batches",
        &input.batch_id,
        "UPDATE",
        json!({ "id": input.batch_id, "status": "completed", "actualOutputDm2": total_output_dm2 }),
    );
    tx.commit()?;

    load_batch_conn(&conn, &tenant_id, &input.batch_id)?
        .ok_or_else(|| DesktopError::Business("Error al medir salida de piel.".into()))
}

// ----------------------------------------------------------------------------
// 7. KPIs Y RESUMEN GENERAL DE TENERÍA
// ----------------------------------------------------------------------------

pub fn stats(
    engine: &DesktopEngine,
    input: &TanneryTenantParams,
) -> Result<TanneryStatsSummary, DesktopError> {
    let _ = require_permission(engine, "tannery.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let active_batches: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_batches WHERE tenant_id = ?1 AND status = 'in_progress'",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let blocked_batches: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_batches WHERE tenant_id = ?1 AND status = 'blocked_variance'",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let completed_batches: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_batches WHERE tenant_id = ?1 AND status = 'completed'",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let (total_hides, total_kg, total_dm2, avg_yield, avg_eff, avg_merma): (
        i64,
        f64,
        f64,
        f64,
        f64,
        f64,
    ) = conn.query_row(
        "SELECT
            COALESCE(SUM(hides_count), 0),
            COALESCE(SUM(input_weight_kg), 0),
            COALESCE(SUM(actual_output_dm2), 0),
            COALESCE(AVG(NULLIF(yield_dm2_per_kg, 0)), 0),
            COALESCE(AVG(NULLIF(yield_efficiency_pct, 0)), 100),
            COALESCE(AVG(merma_pct), 0)
         FROM tannery_batches
         WHERE tenant_id = ?1",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
    )?;

    let low_stock_chem: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_chemicals
         WHERE tenant_id = ?1 AND is_active = 1 AND stock_on_hand <= min_stock",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let pending_approvals: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tannery_batch_consumptions
         WHERE tenant_id = ?1 AND approval_status = 'pending_supabase_approval'",
        params![tenant_id],
        |r| r.get(0),
    )?;

    Ok(TanneryStatsSummary {
        active_batches_count: active_batches,
        blocked_batches_count: blocked_batches,
        completed_batches_count: completed_batches,
        total_hides_processed: total_hides,
        total_raw_kg_processed: round2(total_kg),
        total_produced_dm2: round2(total_dm2),
        average_yield_dm2_per_kg: round2(avg_yield),
        average_efficiency_pct: round2(avg_eff),
        average_merma_pct: round2(avg_merma),
        low_stock_chemicals_count: low_stock_chem,
        pending_approvals_count: pending_approvals,
    })
}
