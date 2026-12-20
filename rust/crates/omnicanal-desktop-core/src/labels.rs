use crate::auth::{record_audit_log_conn, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

// ----------------------------------------------------------------------------
// DTOs de Plantillas y Consultas Dinámicas (camelCase)
// ----------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTemplateRecord {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub description: Option<String>,
    pub width_mm: f64,
    pub height_mm: f64,
    pub orientation: String,
    pub is_default: i64,
    pub elements_json: String,
    pub query_config_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelsTenantParams {
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTemplateIdParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveLabelTemplateParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub width_mm: f64,
    pub height_mm: f64,
    pub orientation: Option<String>,
    pub is_default: Option<Value>,
    pub elements_json: String,
    pub query_config_json: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTemplateRemoveResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportQdfParams {
    pub tenant_id: Option<String>,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdfImportResult {
    pub template: LabelTemplateRecord,
    pub title: String,
    pub company: String,
    pub printer: Option<String>,
    pub port: Option<String>,
    pub data_source: Option<String>,
    pub sheet: Option<String>,
    pub source_fields: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicQueryConfig {
    pub warehouse_id: Option<String>,
    pub clearance_filter: Option<String>,
    pub stock_filter: Option<String>,
    pub search_query: Option<String>,
    pub size: Option<String>,
    pub color: Option<String>,
    pub min_price: Option<f64>,
    pub max_price: Option<f64>,
    pub sort_by: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteLabelQueryParams {
    pub tenant_id: Option<String>,
    pub config: Option<DynamicQueryConfig>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicLabelQueryResultRow {
    pub row_key: String,
    pub product_id: String,
    pub variant_id: Option<String>,
    pub product_name: String,
    pub sku: String,
    pub barcode: Option<String>,
    pub size: Option<String>,
    pub color: Option<String>,
    pub sale_price: f64,
    pub clearance_price: Option<f64>,
    pub effective_price: f64,
    pub is_clearance: i64,
    pub quantity_on_hand: f64,
    pub quantity_available: f64,
    pub warehouse_id: Option<String>,
    pub warehouse_code: Option<String>,
    pub warehouse_name: Option<String>,
    pub label_line: Option<String>,
    pub label_subline: Option<String>,
    pub style_code: Option<String>,
    pub size_range: Option<String>,
    pub material_upper: Option<String>,
    pub material_lining: Option<String>,
    pub material_sole: Option<String>,
    pub model_code: Option<String>,
    pub internal_code: Option<String>,
    pub image_url: Option<String>,
}

// ----------------------------------------------------------------------------
// Helpers y Presets Oficiales
// ----------------------------------------------------------------------------

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_is_default(val: &Option<Value>) -> i64 {
    match val {
        Some(Value::Bool(true)) => 1,
        Some(Value::Bool(false)) | None | Some(Value::Null) => 0,
        Some(Value::Number(n)) => {
            if n.as_i64().unwrap_or(0) != 0 || n.as_f64().unwrap_or(0.0) != 0.0 {
                1
            } else {
                0
            }
        }
        Some(Value::String(s)) => {
            let low = s.trim().to_ascii_lowercase();
            if low == "1" || low == "true" {
                1
            } else {
                0
            }
        }
        _ => 0,
    }
}

const TEMPLATE_SELECT: &str = "SELECT
    id, tenant_id, name, description, width_mm, height_mm,
    orientation, is_default, elements_json, query_config_json,
    created_at, updated_at
 FROM label_templates";

fn map_template_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<LabelTemplateRecord> {
    Ok(LabelTemplateRecord {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        name: r.get(2)?,
        description: r.get(3)?,
        width_mm: r.get(4)?,
        height_mm: r.get(5)?,
        orientation: r.get(6)?,
        is_default: r.get(7)?,
        elements_json: r.get(8)?,
        query_config_json: r.get(9)?,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
    })
}

struct PresetTemplateSeed {
    id: String,
    tenant_id: String,
    name: &'static str,
    description: &'static str,
    width_mm: f64,
    height_mm: f64,
    orientation: &'static str,
    is_default: i64,
    elements_json: String,
    query_config_json: String,
}

fn default_preset_templates(tenant_id: &str) -> Vec<PresetTemplateSeed> {
    vec![
        PresetTemplateSeed {
            id: format!("preset-calzado-50x30-{tenant_id}"),
            tenant_id: tenant_id.to_string(),
            name: "Calzado Eskinboots Oficial (50 × 30 mm)",
            description: "Plantilla técnica estándar para calzado: estilo destacado, corrida de tallas, materiales de piel, talla grande, código de barras Code-128 y bloque negro vertical.",
            width_mm: 50.0,
            height_mm: 30.0,
            orientation: "landscape",
            is_default: 1,
            elements_json: json!([
                {
                    "id": "el-inv-1",
                    "type": "inverted_block",
                    "name": "Bloque Código Interno",
                    "x": 43.5,
                    "y": 0.5,
                    "width": 6,
                    "height": 29,
                    "backgroundColor": "#000000",
                    "borderRadius": 0.6,
                    "field": "internalCode",
                    "staticText": "12815",
                    "fontFamily": "Impact",
                    "fontSize": 9,
                    "fontWeight": "bold",
                    "textAlign": "center",
                    "invertedTextColor": "#ffffff",
                    "rotation": 90
                },
                {
                    "id": "el-txt-line",
                    "type": "text",
                    "name": "Línea de Calzado",
                    "x": 1.5,
                    "y": 1,
                    "width": 25,
                    "height": 3.5,
                    "field": "labelLine",
                    "staticText": "PIEL CANELA",
                    "fontFamily": "Arial",
                    "fontSize": 7.5,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#000000"
                },
                {
                    "id": "el-txt-subline",
                    "type": "text",
                    "name": "Sublínea / Modelo",
                    "x": 1.5,
                    "y": 4.5,
                    "width": 25,
                    "height": 3.2,
                    "field": "labelSubline",
                    "staticText": "DESCANSO CASUAL",
                    "fontFamily": "Arial",
                    "fontSize": 6.5,
                    "fontWeight": "normal",
                    "textAlign": "left",
                    "color": "#333333"
                },
                {
                    "id": "el-txt-style",
                    "type": "text",
                    "name": "Código Estilo",
                    "x": 27,
                    "y": 1,
                    "width": 15,
                    "height": 6,
                    "field": "styleCode",
                    "staticText": "3954",
                    "fontFamily": "Impact",
                    "fontSize": 14,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#000000"
                },
                {
                    "id": "el-line-1",
                    "type": "line",
                    "name": "Separador Superior",
                    "x": 1.5,
                    "y": 8,
                    "width": 40.5,
                    "height": 0.3,
                    "borderColor": "#000000",
                    "borderWidth": 0.3
                },
                {
                    "id": "el-txt-mat-upper",
                    "type": "text",
                    "name": "Material Corte",
                    "x": 1.5,
                    "y": 9,
                    "width": 24,
                    "height": 2.8,
                    "field": "materialUpper",
                    "prefix": "Corte: ",
                    "staticText": "C/ Piel Borrego",
                    "fontFamily": "Arial",
                    "fontSize": 5.5,
                    "textAlign": "left",
                    "color": "#111111"
                },
                {
                    "id": "el-txt-mat-lining",
                    "type": "text",
                    "name": "Material Forro",
                    "x": 1.5,
                    "y": 11.8,
                    "width": 24,
                    "height": 2.8,
                    "field": "materialLining",
                    "prefix": "Forro: ",
                    "staticText": "S/ PU Transpirable",
                    "fontFamily": "Arial",
                    "fontSize": 5.5,
                    "textAlign": "left",
                    "color": "#111111"
                },
                {
                    "id": "el-txt-color",
                    "type": "text",
                    "name": "Color",
                    "x": 1.5,
                    "y": 14.6,
                    "width": 24,
                    "height": 3,
                    "field": "color",
                    "prefix": "Color: ",
                    "staticText": "NEGRO",
                    "fontFamily": "Arial",
                    "fontSize": 6,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#000000"
                },
                {
                    "id": "el-txt-size",
                    "type": "text",
                    "name": "Talla Destacada",
                    "x": 27,
                    "y": 9.5,
                    "width": 15,
                    "height": 9,
                    "field": "size",
                    "prefix": "T: ",
                    "staticText": "27.5",
                    "fontFamily": "Impact",
                    "fontSize": 18,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#000000"
                },
                {
                    "id": "el-bar-1",
                    "type": "barcode",
                    "name": "Código de Barras Code-128",
                    "x": 1.5,
                    "y": 19.5,
                    "width": 40.5,
                    "height": 7,
                    "field": "barcode",
                    "staticText": "1C2779R8S4",
                    "barcodeType": "code128",
                    "showHumanReadable": true,
                    "color": "#000000"
                },
                {
                    "id": "el-txt-model",
                    "type": "text",
                    "name": "Modelo Técnico",
                    "x": 1.5,
                    "y": 27.2,
                    "width": 22,
                    "height": 2.3,
                    "field": "modelCode",
                    "staticText": "1C2779-019",
                    "fontFamily": "Courier New",
                    "fontSize": 5,
                    "textAlign": "left",
                    "color": "#444444"
                },
                {
                    "id": "el-txt-price",
                    "type": "text",
                    "name": "Precio de Venta",
                    "x": 24,
                    "y": 26.8,
                    "width": 18,
                    "height": 2.7,
                    "field": "effectivePrice",
                    "prefix": "$ ",
                    "suffix": " MXN",
                    "staticText": "1,299.00",
                    "fontFamily": "Arial",
                    "fontSize": 6.5,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#000000"
                }
            ])
            .to_string(),
            query_config_json: json!({
                "warehouseId": "all",
                "clearanceFilter": "all",
                "stockFilter": "all",
                "sortBy": "name_asc",
                "limit": 100
            })
            .to_string(),
        },
        PresetTemplateSeed {
            id: format!("preset-remate-50x30-{tenant_id}"),
            tenant_id: tenant_id.to_string(),
            name: "Etiqueta de Remate / Liquidación (50 × 30 mm)",
            description: "Especial para productos castigados con badge destacado [REMATE], precio anterior tachado, precio final en grande y código de barras.",
            width_mm: 50.0,
            height_mm: 30.0,
            orientation: "landscape",
            is_default: 0,
            elements_json: json!([
                {
                    "id": "el-badge-rem",
                    "type": "badge",
                    "name": "Cinta Remate",
                    "x": 1.5,
                    "y": 1,
                    "width": 22,
                    "height": 5,
                    "staticText": "★ REMATE FINAL ★",
                    "badgeTone": "danger",
                    "fontFamily": "Arial",
                    "fontSize": 7.5,
                    "fontWeight": "bold",
                    "textAlign": "center",
                    "color": "#ffffff",
                    "backgroundColor": "#dc2626",
                    "borderRadius": 0.8
                },
                {
                    "id": "el-txt-sku",
                    "type": "text",
                    "name": "SKU y Talla",
                    "x": 25,
                    "y": 1.2,
                    "width": 23.5,
                    "height": 4.5,
                    "field": "sku",
                    "staticText": "BOT-3954-T27",
                    "fontFamily": "Courier New",
                    "fontSize": 7,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#111111"
                },
                {
                    "id": "el-txt-pname",
                    "type": "text",
                    "name": "Nombre del Producto",
                    "x": 1.5,
                    "y": 7,
                    "width": 47,
                    "height": 3.5,
                    "field": "productName",
                    "staticText": "Bota Casual Piel Canela",
                    "fontFamily": "Arial",
                    "fontSize": 7.5,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#000000"
                },
                {
                    "id": "el-txt-orig-price",
                    "type": "text",
                    "name": "Precio Antes",
                    "x": 1.5,
                    "y": 11.5,
                    "width": 22,
                    "height": 3.5,
                    "field": "salePrice",
                    "prefix": "Antes: $",
                    "staticText": "1,399.00",
                    "fontFamily": "Arial",
                    "fontSize": 7,
                    "textAlign": "left",
                    "color": "#666666"
                },
                {
                    "id": "el-txt-rem-price",
                    "type": "text",
                    "name": "Precio Liquidación",
                    "x": 24,
                    "y": 11,
                    "width": 24.5,
                    "height": 7.5,
                    "field": "effectivePrice",
                    "prefix": "$",
                    "suffix": "",
                    "staticText": "499.00",
                    "fontFamily": "Impact",
                    "fontSize": 16,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#dc2626"
                },
                {
                    "id": "el-rem-barcode",
                    "type": "barcode",
                    "name": "Código de Barras",
                    "x": 2,
                    "y": 19.5,
                    "width": 46,
                    "height": 8.5,
                    "field": "barcode",
                    "staticText": "REM200984712",
                    "barcodeType": "code128",
                    "showHumanReadable": true,
                    "color": "#000000"
                }
            ])
            .to_string(),
            query_config_json: json!({
                "warehouseId": "all",
                "clearanceFilter": "clearance_only",
                "stockFilter": "all",
                "sortBy": "price_asc",
                "limit": 100
            })
            .to_string(),
        },
        PresetTemplateSeed {
            id: format!("preset-gondola-100x50-{tenant_id}"),
            tenant_id: tenant_id.to_string(),
            name: "Góndola y Exhibidor de Tienda (100 × 50 mm)",
            description: "Etiqueta grande para estantería, repisa o caja máster con tipografía amplia para lectura rápida de clientes.",
            width_mm: 100.0,
            height_mm: 50.0,
            orientation: "landscape",
            is_default: 0,
            elements_json: json!([
                {
                    "id": "el-rect-border",
                    "type": "rect",
                    "name": "Marco Exterior",
                    "x": 1.5,
                    "y": 1.5,
                    "width": 97,
                    "height": 47,
                    "borderColor": "#000000",
                    "borderWidth": 0.6,
                    "borderRadius": 1.5,
                    "backgroundColor": "#ffffff"
                },
                {
                    "id": "el-brand-header",
                    "type": "text",
                    "name": "Marca Cabecera",
                    "x": 4,
                    "y": 3.5,
                    "width": 40,
                    "height": 4.5,
                    "staticText": "ESKINBOOTS · CALZADO FINO",
                    "fontFamily": "Arial",
                    "fontSize": 7.5,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#444444"
                },
                {
                    "id": "el-prod-name-big",
                    "type": "text",
                    "name": "Nombre de Calzado",
                    "x": 4,
                    "y": 9,
                    "width": 58,
                    "height": 8,
                    "field": "productName",
                    "staticText": "Bota Chelsea Canela",
                    "fontFamily": "Arial",
                    "fontSize": 14,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#000000"
                },
                {
                    "id": "el-info-details",
                    "type": "text",
                    "name": "Talla y Color",
                    "x": 4,
                    "y": 18,
                    "width": 58,
                    "height": 5,
                    "field": "size",
                    "prefix": "Talla: ",
                    "staticText": "27.0 · Piel Canela",
                    "fontFamily": "Arial",
                    "fontSize": 9.5,
                    "fontWeight": "normal",
                    "textAlign": "left",
                    "color": "#222222"
                },
                {
                    "id": "el-sku-loc",
                    "type": "text",
                    "name": "SKU y Sucursal",
                    "x": 4,
                    "y": 24,
                    "width": 58,
                    "height": 4,
                    "field": "sku",
                    "prefix": "SKU: ",
                    "staticText": "BOT-CHE-CAN-27",
                    "fontFamily": "Courier New",
                    "fontSize": 7.5,
                    "textAlign": "left",
                    "color": "#555555"
                },
                {
                    "id": "el-price-box",
                    "type": "rect",
                    "name": "Caja de Precio",
                    "x": 64,
                    "y": 4,
                    "width": 32,
                    "height": 22,
                    "backgroundColor": "#f8fafc",
                    "borderColor": "#cbd5e1",
                    "borderWidth": 0.4,
                    "borderRadius": 1
                },
                {
                    "id": "el-price-label",
                    "type": "text",
                    "name": "Etiqueta Precio",
                    "x": 66,
                    "y": 5.5,
                    "width": 28,
                    "height": 3,
                    "staticText": "PRECIO CONTADO",
                    "fontFamily": "Arial",
                    "fontSize": 6,
                    "fontWeight": "bold",
                    "textAlign": "center",
                    "color": "#64748b"
                },
                {
                    "id": "el-price-val",
                    "type": "text",
                    "name": "Valor Precio",
                    "x": 65,
                    "y": 10,
                    "width": 30,
                    "height": 12,
                    "field": "effectivePrice",
                    "prefix": "$",
                    "staticText": "1,299",
                    "fontFamily": "Impact",
                    "fontSize": 22,
                    "fontWeight": "bold",
                    "textAlign": "center",
                    "color": "#0f172a"
                },
                {
                    "id": "el-bar-big",
                    "type": "barcode",
                    "name": "Código de Barras EAN / 128",
                    "x": 4,
                    "y": 30,
                    "width": 92,
                    "height": 16,
                    "field": "barcode",
                    "staticText": "2001928347192",
                    "barcodeType": "code128",
                    "showHumanReadable": true,
                    "color": "#000000"
                }
            ])
            .to_string(),
            query_config_json: json!({
                "warehouseId": "all",
                "clearanceFilter": "all",
                "stockFilter": "in_stock",
                "sortBy": "name_asc",
                "limit": 100
            })
            .to_string(),
        },
        PresetTemplateSeed {
            id: format!("preset-mini-38x25-{tenant_id}"),
            tenant_id: tenant_id.to_string(),
            name: "Joyería / Accesorios Mini (38 × 25 mm)",
            description: "Etiqueta compacta para artículos pequeños, carteras, cinturones o calzado infantil.",
            width_mm: 38.0,
            height_mm: 25.0,
            orientation: "landscape",
            is_default: 0,
            elements_json: json!([
                {
                    "id": "el-mini-sku",
                    "type": "text",
                    "name": "SKU Mini",
                    "x": 1,
                    "y": 1,
                    "width": 22,
                    "height": 3,
                    "field": "sku",
                    "staticText": "CIN-PIEL-N36",
                    "fontFamily": "Courier New",
                    "fontSize": 6.5,
                    "fontWeight": "bold",
                    "textAlign": "left",
                    "color": "#000000"
                },
                {
                    "id": "el-mini-price",
                    "type": "text",
                    "name": "Precio Mini",
                    "x": 23,
                    "y": 1,
                    "width": 14,
                    "height": 4,
                    "field": "effectivePrice",
                    "prefix": "$",
                    "staticText": "350",
                    "fontFamily": "Impact",
                    "fontSize": 9,
                    "fontWeight": "bold",
                    "textAlign": "right",
                    "color": "#000000"
                },
                {
                    "id": "el-mini-name",
                    "type": "text",
                    "name": "Nombre Corto",
                    "x": 1,
                    "y": 4.8,
                    "width": 36,
                    "height": 3,
                    "field": "productName",
                    "staticText": "Cinturón Piel Vacuno",
                    "fontFamily": "Arial",
                    "fontSize": 6,
                    "textAlign": "left",
                    "color": "#333333"
                },
                {
                    "id": "el-mini-bar",
                    "type": "barcode",
                    "name": "Barcode Mini",
                    "x": 1,
                    "y": 8.5,
                    "width": 36,
                    "height": 15,
                    "field": "barcode",
                    "staticText": "200847192831",
                    "barcodeType": "code128",
                    "showHumanReadable": true,
                    "color": "#000000"
                }
            ])
            .to_string(),
            query_config_json: json!({
                "warehouseId": "all",
                "clearanceFilter": "all",
                "stockFilter": "all",
                "sortBy": "sku_asc",
                "limit": 100
            })
            .to_string(),
        },
    ]
}

// ----------------------------------------------------------------------------
// CRUD de Plantillas de Etiquetas
// ----------------------------------------------------------------------------

fn fetch_templates_conn(
    conn: &Connection,
    tenant_id: &str,
) -> Result<Vec<LabelTemplateRecord>, DesktopError> {
    let mut stmt = conn.prepare(&format!(
        "{TEMPLATE_SELECT} WHERE tenant_id = ?1 ORDER BY is_default DESC, name ASC"
    ))?;
    let rows = stmt.query_map(params![tenant_id], map_template_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn templates_list(
    engine: &DesktopEngine,
    input: &LabelsTenantParams,
) -> Result<Vec<LabelTemplateRecord>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let existing = fetch_templates_conn(&conn, &tenant_id)?;
    if existing.is_empty() && tenant_id == "eskinboots" {
        let presets = default_preset_templates(&tenant_id);
        let tx = conn.transaction()?;
        for p in &presets {
            tx.execute(
                "INSERT INTO label_templates (
                    id, tenant_id, name, description, width_mm, height_mm,
                    orientation, is_default, elements_json, query_config_json,
                    created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now','utc'), datetime('now','utc'))",
                params![
                    p.id,
                    p.tenant_id,
                    p.name,
                    p.description,
                    p.width_mm,
                    p.height_mm,
                    p.orientation,
                    p.is_default,
                    p.elements_json,
                    p.query_config_json,
                ],
            )?;
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "label_templates",
                &p.id,
                "CREATE",
                json!({ "id": p.id, "name": p.name }),
            );
        }
        tx.commit()?;
        return fetch_templates_conn(&conn, &tenant_id);
    }

    Ok(existing)
}

pub fn template_get(
    engine: &DesktopEngine,
    input: &LabelTemplateIdParams,
) -> Result<Option<LabelTemplateRecord>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let row = conn
        .query_row(
            &format!("{TEMPLATE_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
            params![tenant_id, input.id],
            map_template_row,
        )
        .optional()?;
    Ok(row)
}

fn save_template_tx(
    tx: &Connection,
    tenant_id: &str,
    id_opt: Option<&str>,
    name: &str,
    description: Option<&str>,
    width_mm: f64,
    height_mm: f64,
    orientation: &str,
    is_default: i64,
    elements_json: &str,
    query_config_json: &str,
) -> Result<(LabelTemplateRecord, &'static str), DesktopError> {
    let target_id = clean_opt(id_opt).unwrap_or_else(|| Uuid::new_v4().to_string());

    if is_default != 0 {
        tx.execute(
            "UPDATE label_templates SET is_default = 0 WHERE tenant_id = ?1",
            params![tenant_id],
        )?;
    }

    let exists: Option<String> = tx
        .query_row(
            "SELECT id FROM label_templates WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, target_id],
            |r| r.get(0),
        )
        .optional()?;

    let op = if exists.is_some() {
        tx.execute(
            "UPDATE label_templates
             SET name = ?1, description = ?2, width_mm = ?3, height_mm = ?4,
                 orientation = ?5, is_default = ?6, elements_json = ?7,
                 query_config_json = ?8, updated_at = datetime('now','utc')
             WHERE tenant_id = ?9 AND id = ?10",
            params![
                name,
                description,
                width_mm,
                height_mm,
                orientation,
                is_default,
                elements_json,
                query_config_json,
                tenant_id,
                target_id,
            ],
        )?;
        "UPDATE"
    } else {
        tx.execute(
            "INSERT INTO label_templates (
                id, tenant_id, name, description, width_mm, height_mm,
                orientation, is_default, elements_json, query_config_json,
                created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now','utc'), datetime('now','utc'))",
            params![
                target_id,
                tenant_id,
                name,
                description,
                width_mm,
                height_mm,
                orientation,
                is_default,
                elements_json,
                query_config_json,
            ],
        )?;
        "CREATE"
    };

    let saved = tx
        .query_row(
            &format!("{TEMPLATE_SELECT} WHERE tenant_id = ?1 AND id = ?2 LIMIT 1"),
            params![tenant_id, target_id],
            map_template_row,
        )
        .optional()?
        .ok_or_else(|| DesktopError::Business("Error al guardar la plantilla de etiqueta".into()))?;

    Ok((saved, op))
}

pub fn template_save(
    engine: &DesktopEngine,
    input: &SaveLabelTemplateParams,
) -> Result<LabelTemplateRecord, DesktopError> {
    let sess = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let clean_name = input.name.trim().to_string();
    if clean_name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre de la plantilla es obligatorio".into(),
        ));
    }
    let orientation = clean_opt(input.orientation.as_deref())
        .unwrap_or_else(|| "landscape".to_string());
    if !matches!(orientation.as_str(), "landscape" | "portrait") {
        return Err(DesktopError::Business(
            "Orientación inválida (usa 'landscape' o 'portrait')".into(),
        ));
    }
    let is_default = parse_is_default(&input.is_default);
    let description = clean_opt(input.description.as_deref());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let (saved, op) = save_template_tx(
        &tx,
        &tenant_id,
        input.id.as_deref(),
        &clean_name,
        description.as_deref(),
        input.width_mm,
        input.height_mm,
        &orientation,
        is_default,
        &input.elements_json,
        &input.query_config_json,
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TEMPLATES_SAVE",
        "labels",
        "INFO",
        Some("label_template"),
        Some(&saved.id),
        &format!("Plantilla de etiqueta guardada: {}", saved.name),
        Some(json!({ "id": saved.id, "widthMm": saved.width_mm, "heightMm": saved.height_mm })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "label_templates",
        &saved.id,
        op,
        json!({ "id": saved.id, "name": saved.name }),
    );
    tx.commit()?;

    Ok(saved)
}

pub fn template_remove(
    engine: &DesktopEngine,
    input: &LabelTemplateIdParams,
) -> Result<LabelTemplateRemoveResult, DesktopError> {
    let sess = require_permission(engine, "inventory.adjust")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    tx.execute(
        "DELETE FROM label_templates WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;
    record_tombstone_conn(&tx, &tenant_id, "label_templates", &input.id);

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TEMPLATES_REMOVE",
        "labels",
        "INFO",
        Some("label_template"),
        Some(&input.id),
        &format!("Plantilla de etiqueta eliminada: {}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "label_templates",
        &input.id,
        "DELETE",
        json!({ "id": input.id }),
    );
    tx.commit()?;

    Ok(LabelTemplateRemoveResult { ok: true })
}

// ----------------------------------------------------------------------------
// Parser Binario QDF (Label Matrix ANSI/Latin-1 Little Endian)
// ----------------------------------------------------------------------------

const MIL_TO_MM: f64 = 0.0254;
const HEADER_SEPARATOR: [u8; 9] = [0x1a, 0x08, 0x01, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00];
const ROTATION_BY_CODE: [i64; 4] = [0, 270, 180, 90];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum QdfObjectType {
    Text,
    Barcode,
    Image,
    Rect,
    Line,
}

impl QdfObjectType {
    fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Barcode => "barcode",
            Self::Image => "image",
            Self::Rect => "rect",
            Self::Line => "line",
        }
    }
}

struct QdfObject {
    offset: usize,
    obj_type: QdfObjectType,
    name: String,
    name_end: usize,
}

struct LenString {
    value: String,
    end: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QdfLabelElement {
    id: String,
    #[serde(rename = "type")]
    element_type: String,
    name: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    rotation: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    static_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    font_family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    font_size: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    font_weight: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    text_align: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    background_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    border_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    border_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    line_orientation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    barcode_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    show_human_readable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_fit: Option<String>,
}

struct ParsedQdf {
    title: String,
    company: String,
    printer: Option<String>,
    port: Option<String>,
    data_source: Option<String>,
    sheet: Option<String>,
    elements: Vec<QdfLabelElement>,
    source_fields: Vec<String>,
    width_mm: f64,
    height_mm: f64,
    warnings: Vec<String>,
}

fn qdf_field_map() -> HashMap<&'static str, &'static str> {
    HashMap::from([
        ("order number", "sku"),
        ("sku", "sku"),
        ("style", "styleCode"),
        ("style number", "styleCode"),
        ("estilo", "styleCode"),
        ("modelo", "modelCode"),
        ("model", "modelCode"),
        ("size", "size"),
        ("talla", "size"),
        ("color", "color"),
        ("width", "sizeRange"),
        ("corrida", "sizeRange"),
        ("style description", "productName"),
        ("descripcion", "productName"),
        ("descripción", "productName"),
        ("nombre", "productName"),
        ("barcode sku", "barcode"),
        ("barcode", "barcode"),
        ("codigo de barras", "barcode"),
        ("código de barras", "barcode"),
        ("barcode descriptor", "sku"),
        ("vendor name", "labelSubline"),
        ("total amount", "effectivePrice"),
        ("precio", "effectivePrice"),
        ("total amount1", "salePrice"),
        ("corte", "materialUpper"),
        ("forro", "materialLining"),
        ("suela", "materialSole"),
        ("lote", "internalCode"),
        ("case", "warehouseName"),
        ("sucursal", "warehouseName"),
        ("almacen", "warehouseName"),
        ("almacén", "warehouseName"),
        ("qty", "quantityAvailable"),
        ("cantidad", "quantityAvailable"),
        ("picture", "imageUrl"),
        ("imagen", "imageUrl"),
    ])
}

fn marker_object_type(marker: &[u8]) -> Option<QdfObjectType> {
    match marker {
        [0x0b, 0x00, 0x04, 0x00] => Some(QdfObjectType::Text),
        [0x11, 0x00, 0x03, 0x00] => Some(QdfObjectType::Barcode),
        [0x09, 0x00, 0x07, 0x00] => Some(QdfObjectType::Image),
        [0x09, 0x00, 0x06, 0x00] => Some(QdfObjectType::Rect),
        [0x08, 0x00, 0x08, 0x00] => Some(QdfObjectType::Line),
        _ => None,
    }
}

/// Decodifica bytes ANSI / Latin-1 (0x00..=0xFF) preservando acentos y ñ en UTF-8.
fn decode_ansi(buffer: &[u8], start: usize, end: usize) -> String {
    if start >= end || end > buffer.len() {
        return String::new();
    }
    buffer[start..end].iter().map(|&b| char::from(b)).collect()
}

fn is_printable(value: &str) -> bool {
    !value.is_empty()
        && value.chars().all(|ch| {
            let code = ch as u32;
            (32..=126).contains(&code)
                || (160..=255).contains(&code)
                || code == 9
                || code == 10
                || code == 13
        })
}

fn read_i32(buffer: &[u8], offset: usize) -> Option<i32> {
    if offset + 4 > buffer.len() {
        return None;
    }
    let bytes: [u8; 4] = buffer[offset..offset + 4].try_into().ok()?;
    Some(i32::from_le_bytes(bytes))
}

fn read_u32(buffer: &[u8], offset: usize) -> Option<u32> {
    if offset + 4 > buffer.len() {
        return None;
    }
    let bytes: [u8; 4] = buffer[offset..offset + 4].try_into().ok()?;
    Some(u32::from_le_bytes(bytes))
}

fn read_u16(buffer: &[u8], offset: usize) -> Option<u16> {
    if offset + 2 > buffer.len() {
        return None;
    }
    let bytes: [u8; 2] = buffer[offset..offset + 2].try_into().ok()?;
    Some(u16::from_le_bytes(bytes))
}

fn read_len_string(buffer: &[u8], offset: usize) -> Option<LenString> {
    let length = read_i32(buffer, offset)?;
    if !(0..=2000).contains(&length) {
        return None;
    }
    let start = offset + 4;
    let end = start + (length as usize);
    if end > buffer.len() {
        return None;
    }
    let value = decode_ansi(buffer, start, end);
    if !is_printable(&value) {
        return None;
    }
    Some(LenString { value, end })
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2_qdf(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn to_mm(value: Option<i32>, fallback: f64) -> f64 {
    match value {
        Some(v) if (0..=40000).contains(&v) => round1((v as f64) * MIL_TO_MM),
        _ => fallback,
    }
}

fn read_rotation(buffer: &[u8], offset: usize) -> Option<i64> {
    let val = read_i32(buffer, offset)?;
    if !(0..=3).contains(&val) {
        return None;
    }
    Some(ROTATION_BY_CODE[val as usize])
}

fn find_objects(buffer: &[u8]) -> Vec<QdfObject> {
    let mut objects = Vec::new();
    let mut offset = 0usize;
    while offset + 24 < buffer.len() {
        if let Some(obj_type) = marker_object_type(&buffer[offset..offset + 4]) {
            if read_u32(buffer, offset + 4) == Some(0) {
                if let Some(name_length) = read_i32(buffer, offset + 8) {
                    if (1..=200).contains(&name_length) {
                        let name_start = offset + 12;
                        let name_end = name_start + (name_length as usize);
                        if name_end + 40 <= buffer.len() {
                            let name = decode_ansi(buffer, name_start, name_end);
                            if is_printable(&name) {
                                objects.push(QdfObject {
                                    offset,
                                    obj_type,
                                    name,
                                    name_end,
                                });
                            }
                        }
                    }
                }
            }
        }
        offset += 1;
    }

    let mut deduped: Vec<QdfObject> = Vec::with_capacity(objects.len());
    for obj in objects {
        if !deduped
            .iter()
            .any(|item| item.offset.abs_diff(obj.offset) < 16)
        {
            deduped.push(obj);
        }
    }
    deduped
}

fn extract_strings(buffer: &[u8]) -> Vec<String> {
    let mut result = Vec::new();
    let mut offset = 0usize;
    while offset + 4 < buffer.len() {
        if let Some(len) = read_i32(buffer, offset) {
            if (1..=2000).contains(&len) {
                let end = offset + 4 + (len as usize);
                if end <= buffer.len() {
                    let candidate = decode_ansi(buffer, offset + 4, end);
                    if is_printable(&candidate) {
                        result.push(candidate);
                        offset = end;
                        continue;
                    }
                }
            }
        }
        offset += 1;
    }
    result
}

fn normalize_source_field(value: &str, field_map: &HashMap<&'static str, &'static str>) -> Option<String> {
    let mut cleaned = value.trim();
    if let Some(stripped) = cleaned.strip_prefix('[') {
        cleaned = stripped;
    }
    if let Some(stripped) = cleaned.strip_suffix(']') {
        cleaned = stripped;
    }
    let tail = cleaned.rsplit('.').next().unwrap_or("");
    let key = tail
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if key.is_empty() || key.chars().count() > 60 {
        return None;
    }
    if key.starts_with("hoja") || key.starts_with("sheet") {
        return None;
    }
    if key == "picture" || key == "image" {
        return Some("imageUrl".to_string());
    }
    field_map.get(key.as_str()).map(|s| (*s).to_string())
}

fn detect_source_fields(
    strings: &[String],
    field_map: &HashMap<&'static str, &'static str>,
) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut ordered = Vec::new();
    for value in strings {
        if let Some(field) = normalize_source_field(value, field_map) {
            if seen.insert(field.clone()) {
                ordered.push(field);
            }
        }
    }
    ordered
}

fn sample_values_from_header(
    strings: &[String],
    field_map: &HashMap<&'static str, &'static str>,
) -> HashMap<String, String> {
    let mut samples = HashMap::new();
    if strings.len() < 2 {
        return samples;
    }
    for idx in 0..(strings.len() - 1) {
        let label = strings[idx].trim().to_lowercase();
        if label == "barcode descriptor" {
            continue;
        }
        let Some(&field) = field_map.get(label.as_str()) else {
            continue;
        };
        let value = strings[idx + 1].trim();
        if value.is_empty()
            || value.chars().count() > 60
            || value.starts_with('[')
            || value.contains('\\')
        {
            continue;
        }
        samples.insert(field.to_string(), value.to_string());
    }
    samples
}

fn extract_bracket_field(cleaned: &str) -> Option<&str> {
    // 1. /\[[^\]]+\.([^\]\.]+)\]/
    let bytes = cleaned.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'[' {
            if let Some(rel_end) = cleaned[i + 1..].find(']') {
                let inner = &cleaned[i + 1..i + 1 + rel_end];
                if let Some(dot_pos) = inner.rfind('.') {
                    let prefix = &inner[..dot_pos];
                    let suffix = &inner[dot_pos + 1..];
                    if !prefix.is_empty() && !suffix.is_empty() {
                        return Some(suffix);
                    }
                }
                i += 1 + rel_end + 1;
                continue;
            }
        }
        i += 1;
    }

    // 2. /^\[([^\]]+)\]$/
    if cleaned.starts_with('[') && cleaned.ends_with(']') && cleaned.len() >= 3 {
        let inner = &cleaned[1..cleaned.len() - 1];
        if !inner.contains(']') {
            return Some(inner);
        }
    }
    None
}

fn bind_content(
    value: &str,
    field_map: &HashMap<&'static str, &'static str>,
) -> (Option<String>, Option<String>) {
    let mut cleaned = value.trim();
    if cleaned.starts_with('"') || cleaned.starts_with('\'') {
        cleaned = &cleaned[1..];
    }
    if cleaned.ends_with('"') || cleaned.ends_with('\'') {
        cleaned = &cleaned[..cleaned.len() - 1];
    }

    if let Some(token) = extract_bracket_field(cleaned) {
        if let Some(field) = normalize_source_field(token, field_map) {
            return (Some(field), None);
        }
    }
    if !cleaned.is_empty() && cleaned != "\"\"" {
        return (None, Some(cleaned.to_string()));
    }
    (None, None)
}

fn find_bytes(haystack: &[u8], needle: &[u8], start: usize) -> Option<usize> {
    if needle.is_empty() || start + needle.len() > haystack.len() {
        return None;
    }
    haystack[start..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|pos| start + pos)
}

fn read_null_terminated(buffer: &[u8], offset: usize) -> String {
    if offset >= buffer.len() {
        return String::new();
    }
    let mut end = offset;
    while end < buffer.len() && buffer[end] != 0 {
        end += 1;
    }
    if end == offset {
        return String::new();
    }
    let value = decode_ansi(buffer, offset, end).trim().to_string();
    if is_printable(&value) {
        value
    } else {
        String::new()
    }
}

fn metadata_from_header(
    buffer: &[u8],
    strings: &[String],
) -> (
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
) {
    let header_end = find_bytes(buffer, &HEADER_SEPARATOR, 0x1e);
    let start_marker = find_bytes(buffer, &[0x0d, 0x0a], 0);
    let mut title = "Label Matrix".to_string();

    if let (Some(sm), Some(he)) = (start_marker, header_end) {
        if sm > 0 && he > sm {
            let title_start = sm + 2;
            if let Some(title_end) = find_bytes(buffer, &[0x0d, 0x0a], title_start) {
                if title_end > title_start && title_end < he {
                    let parsed_title = decode_ansi(buffer, title_start, title_end)
                        .trim()
                        .to_string();
                    if !parsed_title.is_empty() {
                        title = parsed_title;
                    }
                }
            }
        }
    }

    let company = header_end
        .map(|he| read_null_terminated(buffer, he + HEADER_SEPARATOR.len()))
        .unwrap_or_default();

    let printer_prefixes = [
        "tsc",
        "zebra",
        "brother",
        "dymo",
        "sato",
        "honeywell",
        "datamax",
    ];
    let printer = strings
        .iter()
        .find(|value| {
            let low = value.to_ascii_lowercase();
            printer_prefixes.iter().any(|pref| {
                if let Some(rest) = low.strip_prefix(pref) {
                    rest.chars()
                        .next()
                        .map(|c| !c.is_ascii_alphanumeric() && c != '_')
                        .unwrap_or(true)
                } else {
                    false
                }
            })
        })
        .cloned();

    let port = strings
        .iter()
        .find(|value| {
            let low = value.to_ascii_lowercase();
            low.starts_with("usb")
                || low.starts_with("lpt")
                || low.starts_with("com")
                || low.starts_with("tcp")
        })
        .cloned();

    let raw_data_source = strings
        .iter()
        .find(|value| {
            let low = value.to_ascii_lowercase();
            low.contains("database=")
                || low.ends_with(".xls")
                || low.ends_with(".xlsx")
                || low.ends_with(".xlsm")
        })
        .or_else(|| {
            strings
                .iter()
                .find(|value| value.contains('\\') && value.contains(".xls"))
        });

    let data_source = raw_data_source.map(|ds| {
        if ds.to_ascii_lowercase().starts_with("excel") {
            if let Some(semi) = ds.find(';') {
                return ds[semi + 1..].to_string();
            }
        }
        ds.clone()
    });

    let raw_sheet = strings
        .iter()
        .find(|value| {
            value.ends_with('$')
                && value.len() > 1
                && !value.chars().any(|c| c.is_whitespace() || c == ']')
        })
        .cloned()
        .or_else(|| {
            strings
                .iter()
                .find(|value| value.contains("$."))
                .and_then(|value| {
                    let start = value.find('[')?;
                    let rest = &value[start + 1..];
                    let dollar = rest.find('$')?;
                    let candidate = &rest[..dollar];
                    if candidate.contains(']') || candidate.is_empty() {
                        None
                    } else {
                        Some(candidate.to_string())
                    }
                })
        });

    let sheet = raw_sheet.map(|s| {
        if s.ends_with('$') {
            s
        } else {
            format!("{s}$")
        }
    });

    (title, company, printer, port, data_source, sheet)
}

fn build_text_element(
    buffer: &[u8],
    object: &QdfObject,
    source_fields: &[String],
    samples: &HashMap<String, String>,
    field_map: &HashMap<&'static str, &'static str>,
    warnings: &mut Vec<String>,
) -> Option<QdfLabelElement> {
    let content = read_len_string(buffer, object.name_end + 36)?;
    let x = to_mm(read_i32(buffer, object.name_end + 12), 10.0);
    let raw_y = to_mm(read_i32(buffer, object.name_end + 16), 10.0);
    let rotation = read_rotation(buffer, object.name_end + 24);

    let font_string = read_len_string(buffer, content.end + 8);
    let size_raw = font_string
        .as_ref()
        .and_then(|fs| read_u16(buffer, fs.end));
    let font_size = match size_raw {
        Some(sr) if (20..=500).contains(&sr) => ((sr as f64) / 10.0).round() as i64,
        _ => 9,
    };

    let (field, static_text) = bind_content(&content.value, field_map);
    let visible = static_text
        .clone()
        .or_else(|| field.as_ref().and_then(|f| samples.get(f).cloned()))
        .or_else(|| field.clone())
        .unwrap_or_else(|| {
            if !source_fields.is_empty() {
                source_fields.join(" ")
            } else {
                content.value.clone()
            }
        });

    let vis_len = visible.chars().count() as f64;
    let estimated_width = (vis_len * (font_size as f64) * 0.4).clamp(8.0, 150.0);
    let estimated_height = (font_size as f64) * 0.45 + 2.0;
    let quarter_turn = matches!(rotation, Some(90) | Some(270));
    let width = round1(if quarter_turn {
        estimated_height
    } else {
        estimated_width
    });
    let height = round1(if quarter_turn {
        estimated_width
    } else {
        estimated_height
    });
    let y = if rotation == Some(270) {
        round1(raw_y - height).max(0.0)
    } else {
        raw_y
    };

    if let Some(rot) = rotation {
        if rot != 0 {
            warnings.push(format!("{}: rotación {rot}° detectada en el QDF", object.name));
        }
    }

    Some(QdfLabelElement {
        id: format!("qdf-{}", object.offset),
        element_type: "text".to_string(),
        name: object.name.clone(),
        x,
        y,
        width,
        height,
        rotation,
        field,
        static_text,
        font_family: Some(
            font_string
                .map(|fs| fs.value)
                .unwrap_or_else(|| "Arial".to_string()),
        ),
        font_size: Some(font_size),
        font_weight: Some("normal".to_string()),
        text_align: Some("left".to_string()),
        color: Some("#000000".to_string()),
        background_color: None,
        border_color: None,
        border_width: None,
        line_orientation: None,
        barcode_type: None,
        show_human_readable: None,
        image_fit: None,
    })
}

fn build_barcode_element(
    buffer: &[u8],
    object: &QdfObject,
    source_fields: &[String],
    samples: &HashMap<String, String>,
    field_map: &HashMap<&'static str, &'static str>,
    warnings: &mut Vec<String>,
) -> Option<QdfLabelElement> {
    let content = read_len_string(buffer, object.name_end + 36)?;
    let x = to_mm(read_i32(buffer, object.name_end + 12), 10.0);
    let raw_y = to_mm(read_i32(buffer, object.name_end + 16), 10.0);
    let rotation = read_rotation(buffer, object.name_end + 24);

    let (field, static_text) = bind_content(&content.value, field_map);
    let visible = static_text
        .clone()
        .or_else(|| field.as_ref().and_then(|f| samples.get(f).cloned()))
        .or_else(|| field.clone())
        .unwrap_or_else(|| {
            if !source_fields.is_empty() {
                source_fields.join(" ")
            } else {
                content.value.clone()
            }
        });

    let vis_len = visible.chars().count() as f64;
    let estimated_width = (vis_len * 7.0).clamp(80.0, 120.0);
    let quarter_turn = matches!(rotation, Some(90) | Some(270));
    let width = round1(if quarter_turn { 14.0 } else { estimated_width });
    let height = round1(if quarter_turn { estimated_width } else { 14.0 });
    let y = if rotation == Some(270) {
        round1(raw_y - height).max(0.0)
    } else {
        raw_y
    };

    if let Some(rot) = rotation {
        if rot != 0 {
            warnings.push(format!("{}: rotación {rot}° detectada en el QDF", object.name));
        }
    }

    Some(QdfLabelElement {
        id: format!("qdf-{}", object.offset),
        element_type: "barcode".to_string(),
        name: object.name.clone(),
        x,
        y,
        width,
        height,
        rotation,
        field,
        static_text,
        font_family: None,
        font_size: Some(8),
        font_weight: None,
        text_align: None,
        color: None,
        background_color: None,
        border_color: None,
        border_width: None,
        line_orientation: None,
        barcode_type: Some("code128".to_string()),
        show_human_readable: Some(true),
        image_fit: None,
    })
}

fn build_image_element(
    buffer: &[u8],
    object: &QdfObject,
    field_map: &HashMap<&'static str, &'static str>,
) -> QdfLabelElement {
    let x = to_mm(read_i32(buffer, object.name_end + 12), 10.0);
    let y = to_mm(read_i32(buffer, object.name_end + 16), 10.0);
    let width = to_mm(read_i32(buffer, object.name_end + 24), 30.0);
    let height = to_mm(read_i32(buffer, object.name_end + 28), 20.0);
    let sheet = read_len_string(buffer, object.name_end + 52).map(|s| s.value);
    let field_name = read_len_string(buffer, object.name_end + 66).map(|s| s.value);

    let (field, static_text) = match field_name {
        Some(fname) => {
            let expr = format!(
                "[{}.{}]",
                sheet.unwrap_or_else(|| "Hoja1$".to_string()),
                fname
            );
            bind_content(&expr, field_map)
        }
        None => (None, None),
    };

    QdfLabelElement {
        id: format!("qdf-{}", object.offset),
        element_type: "image".to_string(),
        name: object.name.clone(),
        x,
        y,
        width,
        height,
        rotation: None,
        field,
        static_text,
        font_family: None,
        font_size: None,
        font_weight: None,
        text_align: None,
        color: None,
        background_color: None,
        border_color: None,
        border_width: None,
        line_orientation: None,
        barcode_type: None,
        show_human_readable: None,
        image_fit: Some("contain".to_string()),
    }
}

fn build_shape_element(buffer: &[u8], object: &QdfObject) -> QdfLabelElement {
    let x1 = read_i32(buffer, object.name_end + 12).unwrap_or(0) as f64;
    let y1 = read_i32(buffer, object.name_end + 16).unwrap_or(0) as f64;
    let x2 = read_i32(buffer, object.name_end + 20).unwrap_or(0) as f64;
    let y2 = read_i32(buffer, object.name_end + 24).unwrap_or(0) as f64;
    let border_width = to_mm(read_i32(buffer, object.name_end + 28), 10.0).max(0.1);
    let x = round1(x1.min(x2) * MIL_TO_MM);
    let y = round1(y1.min(y2) * MIL_TO_MM);
    let width = round1((x2 - x1).abs() * MIL_TO_MM);
    let height = round1((y2 - y1).abs() * MIL_TO_MM);

    let (background_color, line_orientation) = if object.obj_type == QdfObjectType::Rect {
        (Some("transparent".to_string()), None)
    } else {
        let orient = if (x2 - x1).abs() < (y2 - y1).abs() {
            "vertical"
        } else {
            "horizontal"
        };
        (None, Some(orient.to_string()))
    };

    QdfLabelElement {
        id: format!("qdf-{}", object.offset),
        element_type: object.obj_type.as_str().to_string(),
        name: object.name.clone(),
        x,
        y,
        width,
        height,
        rotation: None,
        field: None,
        static_text: None,
        font_family: None,
        font_size: None,
        font_weight: None,
        text_align: None,
        color: None,
        background_color,
        border_color: Some("#000000".to_string()),
        border_width: Some(border_width),
        line_orientation,
        barcode_type: None,
        show_human_readable: None,
        image_fit: None,
    }
}

fn dimensions_from_header(buffer: &[u8], objects: &[QdfObject]) -> (f64, f64) {
    let limit = buffer.len().min(0xc00);
    let mut raw_max_x = 0i32;
    let mut raw_max_y = 0i32;

    for object in objects {
        let x = read_i32(buffer, object.name_end + 12)
            .unwrap_or(0)
            .saturating_abs();
        let y = read_i32(buffer, object.name_end + 16)
            .unwrap_or(0)
            .saturating_abs();
        raw_max_x = raw_max_x.max(x);
        raw_max_y = raw_max_y.max(y);

        if matches!(object.obj_type, QdfObjectType::Rect | QdfObjectType::Line) {
            let x2 = read_i32(buffer, object.name_end + 20)
                .unwrap_or(0)
                .saturating_abs();
            let y2 = read_i32(buffer, object.name_end + 24)
                .unwrap_or(0)
                .saturating_abs();
            raw_max_x = raw_max_x.max(x2);
            raw_max_y = raw_max_y.max(y2);
        }
    }

    let max_element_x = to_mm(Some(raw_max_x), 25.0).max(25.0);
    let max_element_y = to_mm(Some(raw_max_y), 25.0).max(25.0);

    let mut best: Option<(f64, f64, f64)> = None; // (width, height, score)
    let mut offset = 0x1eusize;
    while offset + 8 <= limit {
        if let (Some(first), Some(second)) = (read_i32(buffer, offset), read_i32(buffer, offset + 4))
        {
            if (500..=12000).contains(&first)
                && (500..=12000).contains(&second)
                && (first - second).abs() >= 100
            {
                let first_mm = round2_qdf((first as f64) * MIL_TO_MM);
                let second_mm = round2_qdf((second as f64) * MIL_TO_MM);
                let score = ((first_mm - max_element_x).abs() + (second_mm - max_element_y).abs())
                    .min((second_mm - max_element_x).abs() + (first_mm - max_element_y).abs());
                if best.map(|b| score < b.2).unwrap_or(true) {
                    best = Some((first_mm.max(second_mm), first_mm.min(second_mm), score));
                }
            }
        }
        offset += 1;
    }

    let long_side = best
        .map(|b| b.0)
        .unwrap_or_else(|| (max_element_y + 6.0).min(220.0));
    let short_side = best
        .map(|b| b.1)
        .unwrap_or_else(|| (max_element_x + 6.0).min(220.0));
    let is_landscape = max_element_x >= max_element_y;

    if is_landscape {
        (long_side, short_side)
    } else {
        (short_side, long_side)
    }
}

fn parse_qdf_bytes(buffer: &[u8]) -> ParsedQdf {
    let field_map = qdf_field_map();
    let mut warnings = Vec::new();
    let objects = find_objects(buffer);
    let strings = extract_strings(buffer);
    let source_fields = detect_source_fields(&strings, &field_map);
    let samples = sample_values_from_header(&strings, &field_map);

    if find_bytes(buffer, &HEADER_SEPARATOR, 0).is_none() {
        warnings.push("No se encontró el separador de cabecera QDF esperado".to_string());
    }
    if objects.is_empty() {
        warnings.push("No se encontraron objetos QDF reconocibles".to_string());
    }

    let mut elements = Vec::new();
    for object in &objects {
        let element = match object.obj_type {
            QdfObjectType::Text => build_text_element(
                buffer,
                object,
                &source_fields,
                &samples,
                &field_map,
                &mut warnings,
            ),
            QdfObjectType::Barcode => build_barcode_element(
                buffer,
                object,
                &source_fields,
                &samples,
                &field_map,
                &mut warnings,
            ),
            QdfObjectType::Image => Some(build_image_element(buffer, object, &field_map)),
            QdfObjectType::Rect | QdfObjectType::Line => Some(build_shape_element(buffer, object)),
        };

        if let Some(el) = element {
            elements.push(el);
        } else {
            warnings.push(format!("No se pudo interpretar el objeto {}", object.name));
        }
    }

    if source_fields.is_empty() {
        warnings.push("No se detectaron campos de datos dinámicos en el QDF".to_string());
    }

    let (width_mm, height_mm) = dimensions_from_header(buffer, &objects);
    let (title, company, printer, port, data_source, sheet) =
        metadata_from_header(buffer, &strings);

    ParsedQdf {
        title,
        company,
        printer,
        port,
        data_source,
        sheet,
        elements,
        source_fields,
        width_mm,
        height_mm,
        warnings,
    }
}

pub fn import_qdf(
    engine: &DesktopEngine,
    input: &ImportQdfParams,
) -> Result<QdfImportResult, DesktopError> {
    let sess = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let path = input.file_path.trim();
    if path.is_empty() {
        return Err(DesktopError::Business(
            "La ruta del archivo .qdf es obligatoria".into(),
        ));
    }
    let buffer = std::fs::read(path)?;
    let parsed = parse_qdf_bytes(&buffer);

    let query_config_json = json!({
        "warehouseId": "all",
        "clearanceFilter": "all",
        "stockFilter": "all",
        "sortBy": "sku_asc",
        "limit": 100
    })
    .to_string();
    let elements_json = serde_json::to_string(&parsed.elements)?;
    let orientation = if parsed.width_mm >= parsed.height_mm {
        "landscape"
    } else {
        "portrait"
    };
    let description = format!(
        "Importado de Label Matrix{} · {} campos",
        parsed
            .printer
            .as_deref()
            .map(|p| format!(" · {p}"))
            .unwrap_or_default(),
        parsed.source_fields.len()
    );

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let (template, op) = save_template_tx(
        &tx,
        &tenant_id,
        None,
        &parsed.title,
        Some(&description),
        parsed.width_mm,
        parsed.height_mm,
        orientation,
        0,
        &elements_json,
        &query_config_json,
    )?;

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "IMPORTQDF",
        "labels",
        "INFO",
        Some("label_template"),
        Some(&template.id),
        &format!("Plantilla QDF importada: {}", template.name),
        Some(json!({ "filePath": path, "elementsCount": parsed.elements.len() })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "label_templates",
        &template.id,
        op,
        json!({ "id": template.id, "name": template.name }),
    );
    tx.commit()?;

    Ok(QdfImportResult {
        template,
        title: parsed.title,
        company: parsed.company,
        printer: parsed.printer,
        port: parsed.port,
        data_source: parsed.data_source,
        sheet: parsed.sheet,
        source_fields: parsed.source_fields,
        warnings: parsed.warnings,
    })
}

// ----------------------------------------------------------------------------
// Motor de Cruce Dinámico por Clics (Visual Query Engine)
// ----------------------------------------------------------------------------

pub fn execute_query(
    engine: &DesktopEngine,
    input: &ExecuteLabelQueryParams,
) -> Result<Vec<DynamicLabelQueryResultRow>, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let cfg = input.config.clone().unwrap_or_default();

    let mut args: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(tenant_id)];
    let mut where_clauses = vec!["p.tenant_id = ?1".to_string(), "p.is_active = 1".to_string()];

    let wh_id = cfg
        .warehouse_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
        .map(str::to_string);

    let (inv_join, wh_join) = if let Some(ref wid) = wh_id {
        args.push(rusqlite::types::Value::Text(wid.clone()));
        let inv_wh_idx = args.len();
        args.push(rusqlite::types::Value::Text(wid.clone()));
        let wh_wh_idx = args.len();
        (
            format!(
                "LEFT JOIN inventory i
                 ON i.tenant_id = p.tenant_id
                AND i.product_id = p.id
                AND IFNULL(i.variant_id, '') = IFNULL(v.id, '')
                AND i.warehouse_id = ?{inv_wh_idx}"
            ),
            format!(
                "LEFT JOIN warehouses w ON w.tenant_id = p.tenant_id AND w.id = ?{wh_wh_idx}"
            ),
        )
    } else {
        (
            "LEFT JOIN (
                 SELECT tenant_id, product_id, variant_id,
                        MIN(warehouse_id) as warehouse_id,
                        SUM(quantity_on_hand) as quantity_on_hand,
                        SUM(quantity_available) as quantity_available
                 FROM inventory
                 WHERE tenant_id = ?1
                 GROUP BY tenant_id, product_id, variant_id
             ) i ON i.tenant_id = p.tenant_id
                AND i.product_id = p.id
                AND IFNULL(i.variant_id, '') = IFNULL(v.id, '')"
                .to_string(),
            "LEFT JOIN warehouses w ON w.tenant_id = p.tenant_id AND w.id = i.warehouse_id"
                .to_string(),
        )
    };

    match cfg.clearance_filter.as_deref() {
        Some("clearance_only") => where_clauses.push("IFNULL(p.is_clearance, 0) = 1".to_string()),
        Some("regular_only") => where_clauses.push("IFNULL(p.is_clearance, 0) = 0".to_string()),
        _ => {}
    }

    if let Some(sq) = clean_opt(cfg.search_query.as_deref()) {
        args.push(rusqlite::types::Value::Text(format!("%{sq}%")));
        let q_idx = args.len();
        where_clauses.push(format!(
            "(p.name LIKE ?{q_idx} OR p.sku LIKE ?{q_idx} OR IFNULL(v.sku,'') LIKE ?{q_idx} OR IFNULL(p.barcode,'') LIKE ?{q_idx} OR IFNULL(p.style_code,'') LIKE ?{q_idx} OR IFNULL(p.model_code,'') LIKE ?{q_idx} OR IFNULL(p.internal_code,'') LIKE ?{q_idx} OR IFNULL(v.size,'') LIKE ?{q_idx} OR IFNULL(v.color,'') LIKE ?{q_idx})"
        ));
    }

    if let Some(sz) = cfg
        .size
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        args.push(rusqlite::types::Value::Text(sz.to_string()));
        let idx = args.len();
        where_clauses.push(format!("v.size = ?{idx}"));
    }

    if let Some(col) = cfg
        .color
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        args.push(rusqlite::types::Value::Text(col.to_string()));
        let idx = args.len();
        where_clauses.push(format!("v.color = ?{idx}"));
    }

    if let Some(min_p) = cfg.min_price {
        if min_p.is_finite() && min_p >= 0.0 {
            args.push(rusqlite::types::Value::Real(min_p));
            let idx = args.len();
            where_clauses.push(format!(
                "COALESCE(CASE WHEN p.is_clearance = 1 AND p.clearance_price > 0 THEN p.clearance_price ELSE v.price_override END, p.sale_price) >= ?{idx}"
            ));
        }
    }

    if let Some(max_p) = cfg.max_price {
        if max_p.is_finite() && max_p > 0.0 {
            args.push(rusqlite::types::Value::Real(max_p));
            let idx = args.len();
            where_clauses.push(format!(
                "COALESCE(CASE WHEN p.is_clearance = 1 AND p.clearance_price > 0 THEN p.clearance_price ELSE v.price_override END, p.sale_price) <= ?{idx}"
            ));
        }
    }

    match cfg.stock_filter.as_deref() {
        Some("in_stock") => where_clauses.push("IFNULL(i.quantity_available, 0) > 0".to_string()),
        Some("out_of_stock") => {
            where_clauses.push("IFNULL(i.quantity_available, 0) <= 0".to_string())
        }
        _ => {}
    }

    let order_by = match cfg.sort_by.as_deref() {
        Some("name_desc") => "p.name DESC, v.size ASC",
        Some("sku_asc") => "COALESCE(v.sku, p.sku) ASC",
        Some("size_asc") => "v.size ASC, p.name ASC",
        Some("price_asc") => "effectivePrice ASC",
        Some("price_desc") => "effectivePrice DESC",
        Some("stock_desc") => "quantityAvailable DESC",
        _ => "p.name ASC, v.size ASC",
    };

    let limit = cfg.limit.unwrap_or(200).clamp(1, 500);
    args.push(rusqlite::types::Value::Integer(limit));
    let limit_idx = args.len();

    let query_sql = format!(
        "SELECT
            (p.id || '::' || IFNULL(v.id, '')) as rowKey,
            p.id as productId,
            v.id as variantId,
            p.name as productName,
            COALESCE(v.sku, p.sku) as sku,
            p.barcode as barcode,
            v.size as size,
            v.color as color,
            p.sale_price as salePrice,
            p.clearance_price as clearancePrice,
            CASE
              WHEN IFNULL(p.is_clearance, 0) = 1 AND p.clearance_price IS NOT NULL AND p.clearance_price > 0 THEN p.clearance_price
              WHEN v.price_override IS NOT NULL AND v.price_override > 0 THEN v.price_override
              ELSE p.sale_price
            END as effectivePrice,
            IFNULL(p.is_clearance, 0) as isClearance,
            IFNULL(i.quantity_on_hand, 0) as quantityOnHand,
            IFNULL(i.quantity_available, 0) as quantityAvailable,
            w.id as warehouseId,
            w.code as warehouseCode,
            w.name as warehouseName,
            p.label_line as labelLine,
            p.label_subline as labelSubline,
            p.style_code as styleCode,
            p.size_range as sizeRange,
            p.material_upper as materialUpper,
            p.material_lining as materialLining,
            p.material_sole as materialSole,
            p.model_code as modelCode,
            p.internal_code as internalCode,
            p.image_url as imageUrl
         FROM products p
         LEFT JOIN product_variants v ON v.tenant_id = p.tenant_id AND v.product_id = p.id AND v.is_active = 1
         {inv_join}
         {wh_join}
         WHERE {}
         ORDER BY {order_by}
         LIMIT ?{limit_idx}",
        where_clauses.join(" AND ")
    );

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut stmt = conn.prepare(&query_sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(DynamicLabelQueryResultRow {
            row_key: r.get(0)?,
            product_id: r.get(1)?,
            variant_id: r.get(2)?,
            product_name: r.get(3)?,
            sku: r.get(4)?,
            barcode: r.get(5)?,
            size: r.get(6)?,
            color: r.get(7)?,
            sale_price: r.get(8)?,
            clearance_price: r.get(9)?,
            effective_price: r.get(10)?,
            is_clearance: r.get(11)?,
            quantity_on_hand: r.get(12)?,
            quantity_available: r.get(13)?,
            warehouse_id: r.get(14)?,
            warehouse_code: r.get(15)?,
            warehouse_name: r.get(16)?,
            label_line: r.get(17)?,
            label_subline: r.get(18)?,
            style_code: r.get(19)?,
            size_range: r.get(20)?,
            material_upper: r.get(21)?,
            material_lining: r.get(22)?,
            material_sole: r.get(23)?,
            model_code: r.get(24)?,
            internal_code: r.get(25)?,
            image_url: r.get(26)?,
        })
    })?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}
