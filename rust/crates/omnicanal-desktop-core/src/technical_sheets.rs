use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use uuid::Uuid;
use zip::ZipArchive;

const MAX_OTHER_IMAGES: usize = 6;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalSheetPartPhotos {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tubo: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chinela: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub talon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suela: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub other: Option<Vec<String>>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalSheetBomItem {
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub id: String,
    #[serde(default)]
    pub material_id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub material_code: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub description: String,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub consumption_per_pair: f64,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub unit: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub unit_cost: f64,
    #[serde(default)]
    pub waste_percentage: Option<f64>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub total_cost_per_pair: f64,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalSheetLaborItem {
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub id: String,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub concept: String,
    #[serde(default)]
    pub department: Option<String>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub cost_per_pair: f64,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalSheetIndirectCostItem {
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub id: String,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub concept: String,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub cost_per_pair: f64,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TechnicalSheetRow {
    pub id: String,
    pub tenant_id: String,
    pub product_id: Option<String>,
    pub model_name: String,
    pub folio: String,
    pub project_name: Option<String>,
    pub stage: Option<String>,
    pub design_id: Option<String>,
    pub customer_ref: Option<String>,
    pub color_name: Option<String>,
    pub line: Option<String>,
    pub last_code: Option<String>,
    pub gender: Option<String>,
    pub photos: TechnicalSheetPartPhotos,
    pub specifications: Value,
    pub bom_items: Vec<TechnicalSheetBomItem>,
    pub labor_items: Vec<TechnicalSheetLaborItem>,
    pub indirect_cost_items: Vec<TechnicalSheetIndirectCostItem>,
    pub total_materials_cost_per_pair: f64,
    pub total_labor_cost_per_pair: f64,
    pub total_indirect_cost_per_pair: f64,
    pub realizo_name: Option<String>,
    pub recibio_name: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTechnicalSheetsParams {
    pub tenant_id: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetTechnicalSheetByIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetTechnicalSheetByModelParams {
    pub tenant_id: Option<String>,
    pub model_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTechnicalSheetInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub product_id: Option<String>,
    #[serde(default, deserialize_with = "de_string_or_empty")]
    pub model_name: String,
    pub folio: Option<String>,
    pub project_name: Option<String>,
    pub stage: Option<String>,
    pub design_id: Option<String>,
    pub customer_ref: Option<String>,
    pub color_name: Option<String>,
    pub line: Option<String>,
    pub last_code: Option<String>,
    pub gender: Option<String>,
    pub photos: Option<TechnicalSheetPartPhotos>,
    pub specifications: Option<Value>,
    pub bom_items: Option<Vec<TechnicalSheetBomItem>>,
    pub labor_items: Option<Vec<TechnicalSheetLaborItem>>,
    pub indirect_cost_items: Option<Vec<TechnicalSheetIndirectCostItem>>,
    #[serde(default)]
    pub total_materials_cost_per_pair: Option<f64>,
    #[serde(default)]
    pub total_labor_cost_per_pair: Option<f64>,
    #[serde(default)]
    pub total_indirect_cost_per_pair: Option<f64>,
    pub realizo_name: Option<String>,
    pub recibio_name: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteTechnicalSheetResult {
    pub success: bool,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplodeTechnicalSheetParams {
    pub tenant_id: Option<String>,
    pub sheet_id: Option<String>,
    pub model_name: Option<String>,
    #[serde(default, deserialize_with = "de_f64_or_zero")]
    pub pairs_count: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplodedMaterialItem {
    pub material_id: Option<String>,
    pub material_code: String,
    pub description: String,
    pub category: String,
    pub unit: String,
    pub consumption_per_pair: f64,
    pub required_quantity: f64,
    pub stock_on_hand: f64,
    pub deficit: f64,
    pub status: String,
    pub unit_cost: f64,
    pub total_projected_cost: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialExplosionReport {
    pub model_name: String,
    pub folio: String,
    pub pairs_count: f64,
    pub total_items_count: usize,
    pub shortage_items_count: usize,
    pub total_projected_cost: f64,
    pub materials: Vec<ExplodedMaterialItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseWorkbookParams {
    pub tenant_id: Option<String>,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedWorkbookImages {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished: Option<String>,
    pub other: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedWorkbookSheet {
    pub sheet_name: String,
    pub text: String,
    pub images: ParsedWorkbookImages,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseTechnicalSheetsWorkbookResult {
    pub ok: bool,
    pub file_name: String,
    pub sheets: Vec<ParsedWorkbookSheet>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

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

fn non_empty_opt(v: Option<String>) -> Option<String> {
    v.filter(|s| !s.is_empty())
}

fn safe_parse_json<T: serde::de::DeserializeOwned>(raw: Option<String>, fallback: T) -> T {
    match raw {
        Some(s) if !s.trim().is_empty() => serde_json::from_str::<T>(&s).unwrap_or(fallback),
        _ => fallback,
    }
}

fn default_specs_map() -> Map<String, Value> {
    let mut root = Map::new();

    let mut muestras = Map::new();
    for k in ["marca", "talla", "moldura", "construccion", "corrida", "scallop"] {
        muestras.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("muestras".to_string(), Value::Object(muestras));
    root.insert("corte_detalle".to_string(), Value::Object(Map::new()));

    let mut corte = Map::new();
    for k in [
        "cintilla",
        "carnuza_chinela",
        "forro",
        "forro_tubos",
        "forro_talon",
        "aplicacion",
        "cubre_cierre",
        "forro_cubre_espinazo",
        "corbata",
        "forro_plantilla",
        "relleno_planta",
        "foleado",
        "piel_corte_1",
        "piel_corte_2",
        "piel_corte_3",
        "piel_corte_4",
        "piel_fondo",
        "entretela_tubo",
        "entretela_chinela",
        "entretela_talon",
        "entretela_c_seg",
        "pellon",
        "empalme",
        "rebajado_tubo",
        "rebajado_chinela",
        "rebajado_talon",
    ] {
        corte.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("corte".to_string(), Value::Object(corte));

    let mut bordados = Map::new();
    for k in [
        "bordado_tubo",
        "bordado_chinela",
        "bordado_calzador",
        "bordado_oreja",
        "bordado_logo",
        "laser_tubo",
        "hilo_bordado_tubo",
        "hilo_bordado_chinela",
        "hilo_bordado_calzador",
        "hilo_bordado_oreja",
        "hilo_logo",
        "hilo_armado",
        "hilo_sobrecostura",
        "armado_forro",
        "etiqueta_textil_der",
        "etiqueta_textil_izq",
        "refuerzo",
    ] {
        bordados.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("bordados".to_string(), Value::Object(bordados));

    let mut accesorios = Map::new();
    for k in [
        "vivo",
        "ribete",
        "estoperol",
        "herraje",
        "acc_1",
        "acc_2",
        "acc_3",
        "acc_4",
    ] {
        accesorios.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("accesorios".to_string(), Value::Object(accesorios));

    let mut suela_estructura = Map::new();
    for k in [
        "puntera",
        "planta",
        "contrafuerte",
        "casco",
        "suela",
        "cambrellon",
        "cerco",
        "herradura",
        "landis",
        "espinazo",
        "firme",
        "tacon",
        "stein",
        "acabado",
        "cierre",
        "cantos",
        "relleno_welt",
        "cubre_espinazo",
        "punta",
        "mesa_cerco",
        "mesa_tacon",
    ] {
        suela_estructura.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("suela_estructura".to_string(), Value::Object(suela_estructura));

    let mut empaque = Map::new();
    for k in [
        "plantilla",
        "transfer",
        "caja",
        "serigrafia",
        "bolsa",
        "soporte",
        "asadera",
        "papel_relleno",
        "relleno_chinela",
        "separador_caja",
        "papel_envolver",
        "adicionales",
        "colgante",
    ] {
        empaque.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("empaque".to_string(), Value::Object(empaque));

    let mut otros = Map::new();
    for k in [
        "grabado_suela",
        "serigrafia_tubo_delantero",
        "barranca",
        "notas",
    ] {
        otros.insert(k.to_string(), Value::String(String::new()));
    }
    root.insert("otros".to_string(), Value::Object(otros));

    root
}

fn merge_technical_sheet_specs(partial: Option<&Value>) -> Value {
    let mut merged = default_specs_map();
    if let Some(Value::Object(p_obj)) = partial {
        for (group, group_val) in p_obj {
            if group == "corte_detalle" {
                if let Value::Object(det_map) = group_val {
                    merged.insert(group.clone(), Value::Object(det_map.clone()));
                }
                continue;
            }
            if let Value::Object(p_group_map) = group_val {
                let target_map = merged
                    .entry(group.clone())
                    .or_insert_with(|| Value::Object(Map::new()));
                if let Value::Object(ref mut base_group_map) = target_map {
                    for (k, v) in p_group_map {
                        base_group_map.insert(k.clone(), v.clone());
                    }
                } else {
                    merged.insert(group.clone(), Value::Object(p_group_map.clone()));
                }
            }
        }
    }
    Value::Object(merged)
}

fn format_next_technical_sheet_folio(last_folio: Option<&str>) -> String {
    let mut next_num: u64 = 1;
    if let Some(raw) = last_folio {
        let mut digits = String::new();
        for ch in raw.chars() {
            if ch.is_ascii_digit() {
                digits.push(ch);
            } else if !digits.is_empty() {
                break;
            }
        }
        if !digits.is_empty() {
            if let Ok(parsed) = digits.parse::<u64>() {
                next_num = parsed + 1;
            }
        }
    }
    format!("FT-MDL-{next_num:03}")
}

fn calculate_bom_item_cost_per_pair(
    consumption_per_pair: f64,
    unit_cost: f64,
    waste_percentage: f64,
) -> f64 {
    let qty = if consumption_per_pair.is_finite() {
        consumption_per_pair
    } else {
        0.0
    };
    let cost = if unit_cost.is_finite() { unit_cost } else { 0.0 };
    let waste = if waste_percentage.is_finite() {
        waste_percentage
    } else {
        0.0
    };
    round2(qty * cost * (1.0 + waste / 100.0))
}

struct NormalizedCosting {
    bom_items: Vec<TechnicalSheetBomItem>,
    labor_items: Vec<TechnicalSheetLaborItem>,
    indirect_cost_items: Vec<TechnicalSheetIndirectCostItem>,
    total_materials_cost_per_pair: f64,
    total_labor_cost_per_pair: f64,
    total_indirect_cost_per_pair: f64,
}

fn calculate_technical_sheet_costing(
    raw_bom: Option<&[TechnicalSheetBomItem]>,
    raw_labor: Option<&[TechnicalSheetLaborItem]>,
    raw_indirect: Option<&[TechnicalSheetIndirectCostItem]>,
) -> NormalizedCosting {
    let mut total_materials = 0.0;
    let bom_items = raw_bom
        .unwrap_or(&[])
        .iter()
        .map(|item| {
            let consumption = if item.consumption_per_pair.is_finite() {
                item.consumption_per_pair
            } else {
                0.0
            };
            let unit_cost = if item.unit_cost.is_finite() {
                item.unit_cost
            } else {
                0.0
            };
            let waste = item
                .waste_percentage
                .filter(|w| w.is_finite())
                .unwrap_or(0.0);
            let total_cost_per_pair =
                calculate_bom_item_cost_per_pair(consumption, unit_cost, waste);
            total_materials = round2(total_materials + total_cost_per_pair);
            TechnicalSheetBomItem {
                id: item.id.clone(),
                material_id: item.material_id.clone(),
                material_code: item.material_code.clone(),
                description: item.description.clone(),
                category: item.category.clone(),
                consumption_per_pair: consumption,
                unit: item.unit.clone(),
                unit_cost,
                waste_percentage: Some(waste),
                total_cost_per_pair,
                notes: item.notes.clone(),
            }
        })
        .collect();

    let mut total_labor = 0.0;
    let labor_items = raw_labor
        .unwrap_or(&[])
        .iter()
        .map(|item| {
            let cost_per_pair = round2(item.cost_per_pair);
            total_labor = round2(total_labor + cost_per_pair);
            TechnicalSheetLaborItem {
                id: item.id.clone(),
                code: item.code.clone(),
                concept: item.concept.clone(),
                department: item.department.clone(),
                cost_per_pair,
                notes: item.notes.clone(),
            }
        })
        .collect();

    let mut total_indirect = 0.0;
    let indirect_cost_items = raw_indirect
        .unwrap_or(&[])
        .iter()
        .map(|item| {
            let cost_per_pair = round2(item.cost_per_pair);
            total_indirect = round2(total_indirect + cost_per_pair);
            TechnicalSheetIndirectCostItem {
                id: item.id.clone(),
                concept: item.concept.clone(),
                cost_per_pair,
                notes: item.notes.clone(),
            }
        })
        .collect();

    NormalizedCosting {
        bom_items,
        labor_items,
        indirect_cost_items,
        total_materials_cost_per_pair: total_materials,
        total_labor_cost_per_pair: total_labor,
        total_indirect_cost_per_pair: total_indirect,
    }
}

const FULL_COLS: &str = "id, tenant_id, product_id, model_name, folio, project_name, stage, design_id,
    customer_ref, color_name, line, last_code, gender,
    photos_json, specifications_json, bom_items_json, labor_items_json, indirect_cost_items_json,
    IFNULL(total_materials_cost_per_pair, 0), IFNULL(total_labor_cost_per_pair, 0), IFNULL(total_indirect_cost_per_pair, 0),
    realizo_name, recibio_name, notes, created_at, updated_at";

const SUMMARY_COLS: &str = "id, tenant_id, product_id, model_name, folio, project_name, stage, design_id,
    customer_ref, color_name, line, last_code, gender,
    NULL as photos_json, NULL as specifications_json,
    bom_items_json, labor_items_json, indirect_cost_items_json,
    IFNULL(total_materials_cost_per_pair, 0), IFNULL(total_labor_cost_per_pair, 0), IFNULL(total_indirect_cost_per_pair, 0),
    realizo_name, recibio_name, notes, created_at, updated_at";

fn map_technical_sheet_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<TechnicalSheetRow> {
    let photos_raw: Option<String> = r.get(13)?;
    let specs_raw: Option<String> = r.get(14)?;
    let bom_raw: Option<String> = r.get(15)?;
    let labor_raw: Option<String> = r.get(16)?;
    let indirect_raw: Option<String> = r.get(17)?;

    Ok(TechnicalSheetRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        product_id: non_empty_opt(r.get(2)?),
        model_name: r.get(3)?,
        folio: r.get(4)?,
        project_name: non_empty_opt(r.get(5)?),
        stage: non_empty_opt(r.get(6)?),
        design_id: non_empty_opt(r.get(7)?),
        customer_ref: non_empty_opt(r.get(8)?),
        color_name: non_empty_opt(r.get(9)?),
        line: non_empty_opt(r.get(10)?),
        last_code: non_empty_opt(r.get(11)?),
        gender: non_empty_opt(r.get(12)?),
        photos: safe_parse_json(photos_raw, TechnicalSheetPartPhotos::default()),
        specifications: safe_parse_json(specs_raw, json!({})),
        bom_items: safe_parse_json(bom_raw, Vec::new()),
        labor_items: safe_parse_json(labor_raw, Vec::new()),
        indirect_cost_items: safe_parse_json(indirect_raw, Vec::new()),
        total_materials_cost_per_pair: r.get(18)?,
        total_labor_cost_per_pair: r.get(19)?,
        total_indirect_cost_per_pair: r.get(20)?,
        realizo_name: non_empty_opt(r.get(21)?),
        recibio_name: non_empty_opt(r.get(22)?),
        notes: non_empty_opt(r.get(23)?),
        created_at: r.get(24)?,
        updated_at: r.get(25)?,
    })
}

fn get_by_id_conn(
    conn: &Connection,
    tenant_id: &str,
    id: &str,
) -> Result<Option<TechnicalSheetRow>, DesktopError> {
    conn.query_row(
        &format!(
            "SELECT {FULL_COLS} FROM product_technical_sheets WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"
        ),
        params![tenant_id, id],
        map_technical_sheet_row,
    )
    .optional()
    .map_err(DesktopError::from)
}

fn get_by_model_conn(
    conn: &Connection,
    tenant_id: &str,
    model_name: &str,
) -> Result<Option<TechnicalSheetRow>, DesktopError> {
    let trimmed = model_name.trim();
    conn.query_row(
        &format!(
            "SELECT {FULL_COLS} FROM product_technical_sheets WHERE tenant_id = ?1 AND LOWER(TRIM(model_name)) = LOWER(?2) LIMIT 1"
        ),
        params![tenant_id, trimmed],
        map_technical_sheet_row,
    )
    .optional()
    .map_err(DesktopError::from)
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListTechnicalSheetsParams,
) -> Result<Vec<TechnicalSheetRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let search = clean_opt(input.search.as_deref());

    let mut out = Vec::new();
    if let Some(term) = search {
        let like = format!("%{term}%");
        let mut stmt = conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM product_technical_sheets
             WHERE tenant_id = ?1 AND (
               model_name LIKE ?2 OR
               folio LIKE ?2 OR
               project_name LIKE ?2 OR
               customer_ref LIKE ?2 OR
               color_name LIKE ?2
             )
             ORDER BY model_name ASC"
        ))?;
        let rows = stmt.query_map(params![tenant_id, like], map_technical_sheet_row)?;
        for r in rows {
            out.push(r?);
        }
    } else {
        let mut stmt = conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM product_technical_sheets
             WHERE tenant_id = ?1
             ORDER BY model_name ASC"
        ))?;
        let rows = stmt.query_map(params![tenant_id], map_technical_sheet_row)?;
        for r in rows {
            out.push(r?);
        }
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    input: &GetTechnicalSheetByIdParams,
) -> Result<Option<TechnicalSheetRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_by_id_conn(&conn, &tenant_id, &input.id)
}

pub fn get_by_model(
    engine: &DesktopEngine,
    input: &GetTechnicalSheetByModelParams,
) -> Result<Option<TechnicalSheetRow>, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    get_by_model_conn(&conn, &tenant_id, &input.model_name)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SaveTechnicalSheetInput,
) -> Result<TechnicalSheetRow, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let clean_model_name = input.model_name.trim().to_string();
    if clean_model_name.is_empty() {
        return Err(DesktopError::Business(
            "Debes especificar el nombre o código del Modelo para la Ficha Técnica.".into(),
        ));
    }

    let costing = calculate_technical_sheet_costing(
        input.bom_items.as_deref(),
        input.labor_items.as_deref(),
        input.indirect_cost_items.as_deref(),
    );

    let is_update = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_some();
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let folio = match clean_opt(input.folio.as_deref()) {
        Some(f) => f,
        None => {
            let latest_folio: Option<String> = tx
                .query_row(
                    "SELECT folio FROM product_technical_sheets
                     WHERE tenant_id = ?1
                     ORDER BY created_at DESC LIMIT 1",
                    params![tenant_id],
                    |r| r.get(0),
                )
                .optional()?;
            format_next_technical_sheet_folio(latest_folio.as_deref())
        }
    };

    let stage = clean_opt(input.stage.as_deref()).unwrap_or_else(|| "Producción Activa".into());
    let photos_json = serde_json::to_string(&input.photos.clone().unwrap_or_default())?;
    let specs_json = serde_json::to_string(&merge_technical_sheet_specs(input.specifications.as_ref()))?;
    let bom_json = serde_json::to_string(&costing.bom_items)?;
    let labor_json = serde_json::to_string(&costing.labor_items)?;
    let indirect_json = serde_json::to_string(&costing.indirect_cost_items)?;

    tx.execute(
        "INSERT INTO product_technical_sheets (
            id, tenant_id, product_id, model_name, folio, project_name, stage,
            design_id, customer_ref, color_name, line, last_code, gender,
            photos_json, specifications_json, bom_items_json, labor_items_json, indirect_cost_items_json,
            total_materials_cost_per_pair, total_labor_cost_per_pair, total_indirect_cost_per_pair,
            realizo_name, recibio_name, notes, created_at, updated_at
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, ?11, ?12, ?13,
            ?14, ?15, ?16, ?17, ?18,
            ?19, ?20, ?21,
            ?22, ?23, ?24, ?25, ?26
         )
         ON CONFLICT(id) DO UPDATE SET
            product_id = excluded.product_id,
            model_name = excluded.model_name,
            folio = excluded.folio,
            project_name = excluded.project_name,
            stage = excluded.stage,
            design_id = excluded.design_id,
            customer_ref = excluded.customer_ref,
            color_name = excluded.color_name,
            line = excluded.line,
            last_code = excluded.last_code,
            gender = excluded.gender,
            photos_json = excluded.photos_json,
            specifications_json = excluded.specifications_json,
            bom_items_json = excluded.bom_items_json,
            labor_items_json = excluded.labor_items_json,
            indirect_cost_items_json = excluded.indirect_cost_items_json,
            total_materials_cost_per_pair = excluded.total_materials_cost_per_pair,
            total_labor_cost_per_pair = excluded.total_labor_cost_per_pair,
            total_indirect_cost_per_pair = excluded.total_indirect_cost_per_pair,
            realizo_name = excluded.realizo_name,
            recibio_name = excluded.recibio_name,
            notes = excluded.notes,
            updated_at = excluded.updated_at
         WHERE product_technical_sheets.tenant_id = excluded.tenant_id",
        params![
            id,
            tenant_id,
            clean_opt(input.product_id.as_deref()),
            clean_model_name,
            folio,
            clean_opt(input.project_name.as_deref()),
            stage,
            clean_opt(input.design_id.as_deref()),
            clean_opt(input.customer_ref.as_deref()),
            clean_opt(input.color_name.as_deref()),
            clean_opt(input.line.as_deref()),
            clean_opt(input.last_code.as_deref()),
            clean_opt(input.gender.as_deref()),
            photos_json,
            specs_json,
            bom_json,
            labor_json,
            indirect_json,
            costing.total_materials_cost_per_pair,
            costing.total_labor_cost_per_pair,
            costing.total_indirect_cost_per_pair,
            clean_opt(input.realizo_name.as_deref()),
            clean_opt(input.recibio_name.as_deref()),
            clean_opt(input.notes.as_deref()),
            now,
            now,
        ],
    )?;

    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "technical_sheet",
        &id,
        if is_update { "update" } else { "create" },
        json!({
            "id": id,
            "folio": folio,
            "modelName": clean_model_name,
            "totalMaterialsCostPerPair": costing.total_materials_cost_per_pair,
            "totalLaborCostPerPair": costing.total_labor_cost_per_pair,
            "totalIndirectCostPerPair": costing.total_indirect_cost_per_pair,
        }),
    );

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE",
        "technicalSheets",
        "INFO",
        Some("technicalSheets"),
        Some(&id),
        &format!("Ficha técnica guardada: {clean_model_name} ({folio})"),
        None,
        "success",
    );

    tx.commit()?;

    get_by_id_conn(&conn, &tenant_id, &id)?
        .ok_or_else(|| DesktopError::Business("No se pudo recuperar la ficha técnica guardada.".into()))
}

pub fn delete(
    engine: &DesktopEngine,
    input: &GetTechnicalSheetByIdParams,
) -> Result<DeleteTechnicalSheetResult, DesktopError> {
    let sess = require_permission(engine, "production.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let changes = tx.execute(
        "DELETE FROM product_technical_sheets WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    if changes > 0 {
        record_tombstone_conn(&tx, &tenant_id, "product_technical_sheets", &input.id);
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "technical_sheet",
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
            "DELETE",
            "technicalSheets",
            "WARN",
            Some("technicalSheets"),
            Some(&input.id),
            &format!("Ficha técnica eliminada: {}", input.id),
            None,
            "success",
        );
    }

    tx.commit()?;

    Ok(DeleteTechnicalSheetResult {
        success: changes > 0,
        id: input.id.clone(),
    })
}

fn find_material_stock_on_hand(
    conn: &Connection,
    tenant_id: &str,
    material_id: Option<&str>,
    material_code: Option<&str>,
) -> Result<f64, DesktopError> {
    if let Some(mid) = material_id.map(str::trim).filter(|s| !s.is_empty()) {
        let stock: Option<f64> = conn
            .query_row(
                "SELECT IFNULL(stock_on_hand, 0) FROM production_materials WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![tenant_id, mid],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(val) = stock {
            return Ok(if val.is_finite() { val } else { 0.0 });
        }
    }
    if let Some(code) = material_code.map(str::trim).filter(|s| !s.is_empty()) {
        let stock: Option<f64> = conn
            .query_row(
                "SELECT IFNULL(stock_on_hand, 0) FROM production_materials WHERE tenant_id = ?1 AND LOWER(code) = LOWER(?2) LIMIT 1",
                params![tenant_id, code],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(val) = stock {
            return Ok(if val.is_finite() { val } else { 0.0 });
        }
    }
    Ok(0.0)
}

pub fn explode(
    engine: &DesktopEngine,
    input: &ExplodeTechnicalSheetParams,
) -> Result<MaterialExplosionReport, DesktopError> {
    let _ = require_permission(engine, "production.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sheet = if let Some(sid) = clean_opt(input.sheet_id.as_deref()) {
        get_by_id_conn(&conn, &tenant_id, &sid)?
    } else if let Some(model) = clean_opt(input.model_name.as_deref()) {
        get_by_model_conn(&conn, &tenant_id, &model)?
    } else {
        None
    };

    let Some(sheet) = sheet else {
        let label = clean_opt(input.model_name.as_deref())
            .or_else(|| clean_opt(input.sheet_id.as_deref()))
            .unwrap_or_else(|| "el modelo solicitado".to_string());
        return Err(DesktopError::Business(format!(
            "No se encontró Ficha Técnica para {label}."
        )));
    };

    let pairs = if input.pairs_count.is_finite() && input.pairs_count >= 1.0 {
        input.pairs_count
    } else {
        1.0
    };

    let mut materials = Vec::with_capacity(sheet.bom_items.len());
    let mut total_projected_cost = 0.0;
    let mut shortage_count = 0usize;

    for item in &sheet.bom_items {
        let qty_per_pair = if item.consumption_per_pair.is_finite() {
            item.consumption_per_pair
        } else {
            0.0
        };
        let waste = item
            .waste_percentage
            .filter(|w| w.is_finite())
            .unwrap_or(0.0);
        let required_quantity = round4(qty_per_pair * pairs * (1.0 + waste / 100.0));
        let unit_cost = if item.unit_cost.is_finite() {
            item.unit_cost
        } else {
            0.0
        };
        let line_cost = round2(required_quantity * unit_cost);
        let stock_on_hand = find_material_stock_on_hand(
            &conn,
            &tenant_id,
            item.material_id.as_deref(),
            Some(&item.material_code),
        )?;
        let deficit = round4((required_quantity - stock_on_hand).max(0.0));
        let status = if deficit > 0.0 {
            shortage_count += 1;
            "deficit".to_string()
        } else {
            "available".to_string()
        };
        total_projected_cost = round2(total_projected_cost + line_cost);

        materials.push(ExplodedMaterialItem {
            material_id: item.material_id.clone(),
            material_code: item.material_code.clone(),
            description: item.description.clone(),
            category: item
                .category
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("General")
                .to_string(),
            unit: item.unit.clone(),
            consumption_per_pair: qty_per_pair,
            required_quantity,
            stock_on_hand,
            deficit,
            status,
            unit_cost,
            total_projected_cost: line_cost,
        });
    }

    Ok(MaterialExplosionReport {
        model_name: sheet.model_name,
        folio: sheet.folio,
        pairs_count: pairs,
        total_items_count: materials.len(),
        shortage_items_count: shortage_count,
        total_projected_cost: round2(total_projected_cost),
        materials,
    })
}

// ============================================================================
// Lector seguro de Libros Excel (.xlsx / .xlsm) sin crates XML externos
// ============================================================================

#[derive(Debug, Clone)]
enum XmlToken<'a> {
    Start {
        name: &'a str,
        attrs_raw: &'a str,
        self_closing: bool,
    },
    End {
        name: &'a str,
    },
    Text(&'a str),
    CData(&'a str),
}

fn strip_ns(tag_name: &str) -> &str {
    match tag_name.rsplit_once(':') {
        Some((_, local)) => local,
        None => tag_name,
    }
}

fn decode_xml_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let bytes = input.as_bytes();
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(rel_semi) = input[i..].find(';') {
                let entity = &input[i + 1..i + rel_semi];
                let decoded = match entity {
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "amp" => Some('&'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                        u32::from_str_radix(&entity[2..], 16)
                            .ok()
                            .and_then(char::from_u32)
                    }
                    _ if entity.starts_with('#') => {
                        entity[1..].parse::<u32>().ok().and_then(char::from_u32)
                    }
                    _ => None,
                };
                if let Some(ch) = decoded {
                    out.push(ch);
                    i += rel_semi + 1;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn tokenize_xml(xml: &str) -> Vec<XmlToken<'_>> {
    let mut tokens = Vec::new();
    let mut i = 0;
    let len = xml.len();

    while i < len {
        let rest = &xml[i..];
        let Some(lt_rel) = rest.find('<') else {
            if !rest.is_empty() {
                tokens.push(XmlToken::Text(rest));
            }
            break;
        };
        if lt_rel > 0 {
            tokens.push(XmlToken::Text(&rest[..lt_rel]));
        }
        i += lt_rel;
        let tag_rest = &xml[i..];

        if tag_rest.starts_with("<!--") {
            if let Some(end_rel) = tag_rest.find("-->") {
                i += end_rel + 3;
            } else {
                break;
            }
            continue;
        }
        if tag_rest.starts_with("<![CDATA[") {
            if let Some(end_rel) = tag_rest.find("]]>") {
                tokens.push(XmlToken::CData(&tag_rest[9..end_rel]));
                i += end_rel + 3;
            } else {
                break;
            }
            continue;
        }
        if tag_rest.starts_with("<?") {
            if let Some(end_rel) = tag_rest.find("?>") {
                i += end_rel + 2;
            } else {
                break;
            }
            continue;
        }

        // Buscar '>' fuera de comillas de atributos
        let mut quote: Option<u8> = None;
        let mut gt_pos: Option<usize> = None;
        for (idx, b) in tag_rest.bytes().enumerate().skip(1) {
            match quote {
                Some(q) => {
                    if b == q {
                        quote = None;
                    }
                }
                None => {
                    if b == b'"' || b == b'\'' {
                        quote = Some(b);
                    } else if b == b'>' {
                        gt_pos = Some(idx);
                        break;
                    }
                }
            }
        }
        let Some(gt_rel) = gt_pos else {
            break;
        };
        let inside = tag_rest[1..gt_rel].trim();
        i += gt_rel + 1;

        if inside.is_empty() || inside.starts_with('!') {
            continue;
        }
        if let Some(stripped) = inside.strip_prefix('/') {
            let name = stripped.split_whitespace().next().unwrap_or("");
            if !name.is_empty() {
                tokens.push(XmlToken::End { name });
            }
        } else {
            let self_closing = inside.ends_with('/');
            let body = if self_closing {
                inside[..inside.len() - 1].trim_end()
            } else {
                inside
            };
            let split_idx = body
                .find(|c: char| c.is_whitespace())
                .unwrap_or(body.len());
            let name = &body[..split_idx];
            let attrs_raw = &body[split_idx..];
            if !name.is_empty() {
                tokens.push(XmlToken::Start {
                    name,
                    attrs_raw,
                    self_closing,
                });
            }
        }
    }

    tokens
}

fn parse_xml_attrs(attrs_raw: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let bytes = attrs_raw.as_bytes();
    let len = bytes.len();
    let mut i = 0;

    while i < len {
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= len {
            break;
        }
        let name_start = i;
        while i < len && !bytes[i].is_ascii_whitespace() && bytes[i] != b'=' {
            i += 1;
        }
        let name = attrs_raw[name_start..i].trim();
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= len || bytes[i] != b'=' {
            continue;
        }
        i += 1;
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= len {
            break;
        }
        let val = if bytes[i] == b'"' || bytes[i] == b'\'' {
            let q = bytes[i];
            i += 1;
            let val_start = i;
            while i < len && bytes[i] != q {
                i += 1;
            }
            let slice = &attrs_raw[val_start..i];
            if i < len {
                i += 1;
            }
            decode_xml_entities(slice)
        } else {
            let val_start = i;
            while i < len && !bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            decode_xml_entities(&attrs_raw[val_start..i])
        };
        if !name.is_empty() {
            out.push((name.to_string(), val));
        }
    }
    out
}

fn get_attr<'a>(attrs: &'a [(String, String)], target: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(k, _)| k == target)
        .or_else(|| attrs.iter().find(|(k, _)| strip_ns(k) == target))
        .map(|(_, v)| v.as_str())
}

fn read_zip_bytes(archive: &mut ZipArchive<File>, entry_path: &str) -> Option<Vec<u8>> {
    if let Ok(mut entry) = archive.by_name(entry_path) {
        let mut buf = Vec::new();
        if entry.read_to_end(&mut buf).is_ok() {
            return Some(buf);
        }
        return None;
    }
    let len = archive.len();
    for idx in 0..len {
        if let Ok(mut entry) = archive.by_index(idx) {
            if entry.name().eq_ignore_ascii_case(entry_path) {
                let mut buf = Vec::new();
                if entry.read_to_end(&mut buf).is_ok() {
                    return Some(buf);
                }
                return None;
            }
        }
    }
    None
}

fn read_zip_text(archive: &mut ZipArchive<File>, entry_path: &str) -> Option<String> {
    read_zip_bytes(archive, entry_path)
        .map(|buf| String::from_utf8_lossy(&buf).into_owned())
}

fn normalize_posix_path(raw: &str) -> String {
    let normalized = raw.replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for seg in normalized.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

fn posix_dirname(path: &str) -> &str {
    match path.rfind('/') {
        Some(idx) => &path[..idx],
        None => "",
    }
}

fn posix_basename(path: &str) -> &str {
    match path.rfind('/') {
        Some(idx) => &path[idx + 1..],
        None => path,
    }
}

fn resolve_zip_target(base_dir: &str, target: &str) -> String {
    let clean_target = target.trim();
    if clean_target.starts_with('/') {
        return normalize_posix_path(clean_target.trim_start_matches('/'));
    }
    if base_dir == "xl" && clean_target.starts_with("xl/") {
        return normalize_posix_path(clean_target);
    }
    if base_dir.is_empty() {
        return normalize_posix_path(clean_target);
    }
    normalize_posix_path(&format!("{base_dir}/{clean_target}"))
}

#[derive(Debug, Clone)]
struct RelationshipInfo {
    target: String,
    rel_type: String,
}

fn parse_relationships(xml: &str) -> HashMap<String, RelationshipInfo> {
    let mut out = HashMap::new();
    for tok in tokenize_xml(xml) {
        if let XmlToken::Start {
            name, attrs_raw, ..
        } = tok
        {
            if strip_ns(name) == "Relationship" {
                let attrs = parse_xml_attrs(attrs_raw);
                if let Some(id) = get_attr(&attrs, "Id") {
                    let target = get_attr(&attrs, "Target").unwrap_or("").to_string();
                    let rel_type = get_attr(&attrs, "Type").unwrap_or("").to_string();
                    out.insert(id.to_string(), RelationshipInfo { target, rel_type });
                }
            }
        }
    }
    out
}

fn parse_shared_strings(xml: &str) -> Vec<String> {
    let mut strings = Vec::new();
    let mut in_si = false;
    let mut in_t = false;
    let mut in_rph = false;
    let mut current = String::new();

    for tok in tokenize_xml(xml) {
        match tok {
            XmlToken::Start {
                name, self_closing, ..
            } => {
                let local = strip_ns(name);
                match local {
                    "si" => {
                        in_si = true;
                        current.clear();
                        if self_closing {
                            strings.push(String::new());
                            in_si = false;
                        }
                    }
                    "rPh" if in_si => {
                        if !self_closing {
                            in_rph = true;
                        }
                    }
                    "t" if in_si && !in_rph => {
                        if !self_closing {
                            in_t = true;
                        }
                    }
                    _ => {}
                }
            }
            XmlToken::End { name } => match strip_ns(name) {
                "si" if in_si => {
                    strings.push(std::mem::take(&mut current));
                    in_si = false;
                    in_t = false;
                    in_rph = false;
                }
                "rPh" => in_rph = false,
                "t" => in_t = false,
                _ => {}
            },
            XmlToken::Text(t) if in_si && in_t && !in_rph => {
                current.push_str(&decode_xml_entities(t));
            }
            XmlToken::CData(t) if in_si && in_t && !in_rph => {
                current.push_str(t);
            }
            _ => {}
        }
    }
    strings
}

fn parse_cell_ref(cell_ref: &str) -> Option<(usize, usize)> {
    let mut col: usize = 0;
    let mut row: usize = 0;
    let mut seen_col = false;
    let mut seen_row = false;

    for ch in cell_ref.trim().chars() {
        if ch.is_ascii_alphabetic() && !seen_row {
            seen_col = true;
            let upper = ch.to_ascii_uppercase() as usize;
            col = col * 26 + (upper - ('A' as usize) + 1);
        } else if ch.is_ascii_digit() {
            seen_row = true;
            row = row * 10 + (ch as usize - '0' as usize);
        } else if ch == '$' {
            continue;
        } else {
            return None;
        }
    }

    if seen_col && seen_row && col > 0 && row > 0 {
        Some((row - 1, col - 1))
    } else {
        None
    }
}

fn parse_worksheet_rows(xml: &str, shared_strings: &[String]) -> Vec<Vec<String>> {
    let mut grid: BTreeMap<usize, BTreeMap<usize, String>> = BTreeMap::new();
    let mut cur_row_idx: usize = 0;
    let mut next_col_idx: usize = 0;

    let mut in_cell = false;
    let mut cell_type = String::new();
    let mut cell_row = 0usize;
    let mut cell_col = 0usize;
    let mut in_v = false;
    let mut in_is = false;
    let mut in_t = false;
    let mut v_buf = String::new();
    let mut is_buf = String::new();

    for tok in tokenize_xml(xml) {
        match tok {
            XmlToken::Start {
                name,
                attrs_raw,
                self_closing,
            } => {
                let local = strip_ns(name);
                match local {
                    "row" => {
                        let attrs = parse_xml_attrs(attrs_raw);
                        if let Some(r_attr) = get_attr(&attrs, "r") {
                            if let Ok(r_num) = r_attr.trim().parse::<usize>() {
                                if r_num > 0 {
                                    cur_row_idx = r_num - 1;
                                }
                            }
                        }
                        next_col_idx = 0;
                        if self_closing {
                            cur_row_idx += 1;
                        }
                    }
                    "c" => {
                        let attrs = parse_xml_attrs(attrs_raw);
                        let (r_idx, c_idx) = get_attr(&attrs, "r")
                            .and_then(parse_cell_ref)
                            .unwrap_or((cur_row_idx, next_col_idx));
                        cell_row = r_idx;
                        cell_col = c_idx;
                        next_col_idx = c_idx + 1;
                        cell_type = get_attr(&attrs, "t").unwrap_or("").to_string();
                        v_buf.clear();
                        is_buf.clear();
                        in_v = false;
                        in_is = false;
                        in_t = false;
                        in_cell = !self_closing;
                    }
                    "v" if in_cell && !self_closing => {
                        in_v = true;
                    }
                    "is" if in_cell && !self_closing => {
                        in_is = true;
                    }
                    "t" if in_cell && in_is && !self_closing => {
                        in_t = true;
                    }
                    _ => {}
                }
            }
            XmlToken::End { name } => match strip_ns(name) {
                "row" => {
                    cur_row_idx += 1;
                }
                "v" => in_v = false,
                "t" => in_t = false,
                "is" => in_is = false,
                "c" if in_cell => {
                    let val = match cell_type.as_str() {
                        "s" => v_buf
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|idx| shared_strings.get(idx))
                            .cloned()
                            .unwrap_or_default(),
                        "inlineStr" => is_buf.clone(),
                        "b" => match v_buf.trim() {
                            "1" => "TRUE".to_string(),
                            "0" => "FALSE".to_string(),
                            other => other.to_string(),
                        },
                        _ => v_buf.clone(),
                    };
                    if !val.is_empty() {
                        grid.entry(cell_row).or_default().insert(cell_col, val);
                    }
                    in_cell = false;
                }
                _ => {}
            },
            XmlToken::Text(t) if in_cell => {
                if in_v {
                    v_buf.push_str(&decode_xml_entities(t));
                } else if in_is && in_t {
                    is_buf.push_str(&decode_xml_entities(t));
                }
            }
            XmlToken::CData(t) if in_cell => {
                if in_v {
                    v_buf.push_str(t);
                } else if in_is && in_t {
                    is_buf.push_str(t);
                }
            }
            _ => {}
        }
    }

    let Some((&max_row, _)) = grid.iter().next_back() else {
        return Vec::new();
    };
    let mut rows = Vec::with_capacity(max_row + 1);
    for r in 0..=max_row {
        if let Some(cols_map) = grid.get(&r) {
            let max_col = cols_map.keys().next_back().copied().unwrap_or(0);
            let mut row_vec = vec![String::new(); max_col + 1];
            for (&c, v) in cols_map {
                row_vec[c] = v.clone();
            }
            rows.push(row_vec);
        } else {
            rows.push(Vec::new());
        }
    }
    rows
}

fn workbook_rows_to_clipboard_text(rows: &[Vec<String>]) -> String {
    rows.iter()
        .map(|row| {
            row.iter()
                .map(|cell| {
                    cell.chars()
                        .map(|ch| {
                            if ch == '\t' || ch == '\r' || ch == '\n' {
                                ' '
                            } else {
                                ch
                            }
                        })
                        .collect::<String>()
                })
                .collect::<Vec<_>>()
                .join("\t")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[derive(Debug, Clone)]
struct AnchorImage {
    row: usize,
    col: usize,
    media: String,
}

fn extract_drawing_anchors(
    drawing_xml: &str,
    drawing_dir: &str,
    drawing_rels: &HashMap<String, RelationshipInfo>,
) -> Vec<AnchorImage> {
    let mut images = Vec::new();
    let mut in_anchor = false;
    let mut anchor_tag = String::new();
    let mut in_from = false;
    let mut coord_tag: Option<&str> = None;
    let mut coord_buf = String::new();
    let mut zero_ext = false;
    let mut embed_id: Option<String> = None;
    let mut row_val: usize = 0;
    let mut col_val: usize = 0;

    for tok in tokenize_xml(drawing_xml) {
        match tok {
            XmlToken::Start {
                name,
                attrs_raw,
                self_closing,
            } => {
                let local = strip_ns(name);
                if matches!(local, "twoCellAnchor" | "oneCellAnchor" | "absoluteAnchor")
                    && !self_closing
                {
                    in_anchor = true;
                    anchor_tag = local.to_string();
                    in_from = false;
                    coord_tag = None;
                    coord_buf.clear();
                    zero_ext = false;
                    embed_id = None;
                    row_val = 0;
                    col_val = 0;
                    continue;
                }
                if !in_anchor {
                    continue;
                }
                match local {
                    "ext" => {
                        let attrs = parse_xml_attrs(attrs_raw);
                        if get_attr(&attrs, "cx") == Some("0")
                            || get_attr(&attrs, "cy") == Some("0")
                        {
                            zero_ext = true;
                        }
                    }
                    "blip" => {
                        let attrs = parse_xml_attrs(attrs_raw);
                        if let Some(eid) = attrs
                            .iter()
                            .find(|(k, _)| k.ends_with(":embed") || k == "embed")
                            .map(|(_, v)| v.as_str())
                        {
                            if !eid.is_empty() {
                                embed_id = Some(eid.to_string());
                            }
                        }
                    }
                    "from" if !self_closing => {
                        in_from = true;
                    }
                    "col" if in_from && !self_closing => {
                        coord_tag = Some("col");
                        coord_buf.clear();
                    }
                    "row" if in_from && !self_closing => {
                        coord_tag = Some("row");
                        coord_buf.clear();
                    }
                    _ => {}
                }
            }
            XmlToken::End { name } => {
                let local = strip_ns(name);
                if in_anchor && local == anchor_tag {
                    if !zero_ext {
                        if let Some(ref eid) = embed_id {
                            if let Some(rel) = drawing_rels.get(eid) {
                                images.push(AnchorImage {
                                    row: row_val,
                                    col: col_val,
                                    media: resolve_zip_target(drawing_dir, &rel.target),
                                });
                            }
                        }
                    }
                    in_anchor = false;
                } else if in_anchor {
                    match local {
                        "from" => in_from = false,
                        "col" if coord_tag == Some("col") => {
                            if let Ok(v) = coord_buf.trim().parse::<usize>() {
                                col_val = v;
                            }
                            coord_tag = None;
                        }
                        "row" if coord_tag == Some("row") => {
                            if let Ok(v) = coord_buf.trim().parse::<usize>() {
                                row_val = v;
                            }
                            coord_tag = None;
                        }
                        _ => {}
                    }
                }
            }
            XmlToken::Text(t) if in_anchor && coord_tag.is_some() => {
                coord_buf.push_str(t);
            }
            _ => {}
        }
    }

    images
}

fn media_to_data_url(archive: &mut ZipArchive<File>, media_path: &str) -> Option<String> {
    let bytes = read_zip_bytes(archive, media_path)?;
    if bytes.is_empty() {
        return None;
    }
    let ext = Path::new(media_path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return None,
    };
    Some(format!("data:{mime};base64,{}", BASE64.encode(&bytes)))
}

fn pick_sheet_images(
    archive: &mut ZipArchive<File>,
    mut anchors: Vec<AnchorImage>,
) -> ParsedWorkbookImages {
    anchors.sort_by_key(|a| (a.row, a.col));
    let mut seen_media = HashSet::new();
    let mut ordered = Vec::new();
    for anchor in anchors {
        if seen_media.insert(anchor.media.clone()) {
            ordered.push(anchor);
        }
    }

    let reference = ordered
        .iter()
        .find(|a| a.row >= 3 && a.row <= 24 && a.col <= 3)
        .or_else(|| ordered.iter().find(|a| a.row <= 24 && a.col <= 3));

    let finished = reference.and_then(|r| media_to_data_url(archive, &r.media));
    let ref_media = reference.map(|r| r.media.as_str());

    let mut other = Vec::new();
    for anchor in &ordered {
        if ref_media == Some(anchor.media.as_str()) {
            continue;
        }
        if let Some(url) = media_to_data_url(archive, &anchor.media) {
            other.push(url);
        }
        if other.len() >= MAX_OTHER_IMAGES {
            break;
        }
    }

    ParsedWorkbookImages { finished, other }
}

pub fn parse_workbook(
    engine: &DesktopEngine,
    input: &ParseWorkbookParams,
) -> Result<ParseTechnicalSheetsWorkbookResult, DesktopError> {
    let _ = require_permission(engine, "production.manage")?;
    let _ = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let path = Path::new(&input.file_path);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();

    if input.file_path.trim().is_empty() || !path.exists() {
        return Ok(ParseTechnicalSheetsWorkbookResult {
            ok: false,
            file_name,
            sheets: Vec::new(),
            error: Some("El archivo no existe o no es accesible.".into()),
        });
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "xlsx" && ext != "xlsm" {
        return Ok(ParseTechnicalSheetsWorkbookResult {
            ok: false,
            file_name,
            sheets: Vec::new(),
            error: Some("Solo se admiten libros Excel en formato .xlsx o .xlsm.".into()),
        });
    }

    let file = match File::open(path) {
        Ok(f) => f,
        Err(err) => {
            return Ok(ParseTechnicalSheetsWorkbookResult {
                ok: false,
                file_name,
                sheets: Vec::new(),
                error: Some(format!("No se pudo abrir el archivo Excel: {err}")),
            });
        }
    };

    let mut archive = match ZipArchive::new(file) {
        Ok(a) => a,
        Err(err) => {
            return Ok(ParseTechnicalSheetsWorkbookResult {
                ok: false,
                file_name,
                sheets: Vec::new(),
                error: Some(format!("No se pudo leer el archivo Excel: {err}")),
            });
        }
    };

    let workbook_xml = match read_zip_text(&mut archive, "xl/workbook.xml") {
        Some(xml) => xml,
        None => {
            return Ok(ParseTechnicalSheetsWorkbookResult {
                ok: false,
                file_name,
                sheets: Vec::new(),
                error: Some("No se encontró xl/workbook.xml en el archivo Excel.".into()),
            });
        }
    };

    let workbook_rels_xml = read_zip_text(&mut archive, "xl/_rels/workbook.xml.rels").unwrap_or_default();
    let workbook_rels = parse_relationships(&workbook_rels_xml);
    let shared_strings_xml = read_zip_text(&mut archive, "xl/sharedStrings.xml").unwrap_or_default();
    let shared_strings = if shared_strings_xml.is_empty() {
        Vec::new()
    } else {
        parse_shared_strings(&shared_strings_xml)
    };

    let mut sheet_entries: Vec<(String, String)> = Vec::new();
    for tok in tokenize_xml(&workbook_xml) {
        if let XmlToken::Start {
            name, attrs_raw, ..
        } = tok
        {
            if strip_ns(name) == "sheet" {
                let attrs = parse_xml_attrs(attrs_raw);
                let sheet_name = get_attr(&attrs, "name").unwrap_or("").to_string();
                let rid = attrs
                    .iter()
                    .find(|(k, _)| k.ends_with(":id") || k == "id")
                    .map(|(_, v)| v.as_str())
                    .unwrap_or("");
                if let Some(rel) = workbook_rels.get(rid) {
                    if !sheet_name.is_empty() && !rel.target.is_empty() {
                        sheet_entries.push((sheet_name, resolve_zip_target("xl", &rel.target)));
                    }
                }
            }
        }
    }

    let mut sheets = Vec::new();
    for (sheet_name, sheet_path) in sheet_entries {
        let Some(sheet_xml) = read_zip_text(&mut archive, &sheet_path) else {
            continue;
        };
        let rows = parse_worksheet_rows(&sheet_xml, &shared_strings);
        let has_content = rows
            .iter()
            .any(|row| row.iter().any(|cell| !cell.trim().is_empty()));
        if !has_content {
            continue;
        }

        let sheet_dir = posix_dirname(&sheet_path);
        let sheet_rels_path = if sheet_dir.is_empty() {
            format!("_rels/{}.rels", posix_basename(&sheet_path))
        } else {
            format!("{sheet_dir}/_rels/{}.rels", posix_basename(&sheet_path))
        };
        let sheet_rels_xml = read_zip_text(&mut archive, &sheet_rels_path).unwrap_or_default();
        let sheet_rels = parse_relationships(&sheet_rels_xml);

        let drawing_rel = sheet_rels
            .values()
            .find(|r| r.rel_type.ends_with("/drawing"));

        let images = if let Some(d_rel) = drawing_rel {
            let drawing_path = resolve_zip_target(sheet_dir, &d_rel.target);
            let drawing_dir = posix_dirname(&drawing_path);
            let drawing_xml = read_zip_text(&mut archive, &drawing_path).unwrap_or_default();
            let drawing_rels_path = if drawing_dir.is_empty() {
                format!("_rels/{}.rels", posix_basename(&drawing_path))
            } else {
                format!("{drawing_dir}/_rels/{}.rels", posix_basename(&drawing_path))
            };
            let drawing_rels_xml =
                read_zip_text(&mut archive, &drawing_rels_path).unwrap_or_default();
            let drawing_rels = parse_relationships(&drawing_rels_xml);
            let anchors = extract_drawing_anchors(&drawing_xml, drawing_dir, &drawing_rels);
            if anchors.is_empty() {
                ParsedWorkbookImages {
                    finished: None,
                    other: Vec::new(),
                }
            } else {
                pick_sheet_images(&mut archive, anchors)
            }
        } else {
            ParsedWorkbookImages {
                finished: None,
                other: Vec::new(),
            }
        };

        sheets.push(ParsedWorkbookSheet {
            sheet_name,
            text: workbook_rows_to_clipboard_text(&rows),
            images,
        });
    }

    Ok(ParseTechnicalSheetsWorkbookResult {
        ok: true,
        file_name,
        sheets,
        error: None,
    })
}
