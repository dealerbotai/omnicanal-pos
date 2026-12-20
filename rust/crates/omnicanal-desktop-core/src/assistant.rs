//! OmniAsistente (M8): config en `tenants.settings`, herramientas SQLite, Groq / Gemini (REST) y
//! motor determinista `offline_local` (obligatorio ante cualquier error). Sin SDK ni IA local pesada.

use crate::auth::{require_auth, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::DesktopEngine;
use base64::Engine as _;
use rusqlite::{params, Connection};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::time::Duration;

const DEFAULT_GEMINI_MODEL: &str = "gemini-2.5-flash";
const DEFAULT_GROQ_MODEL: &str = "llama-3.3-70b-versatile";
const GROQ_CHAT_URL: &str = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_WHISPER_URL: &str = "https://api.groq.com/openai/v1/audio/transcriptions";
const REQUEST_TIMEOUT_SECS: u64 = 45;

// ───────────────────────── Tipos públicos (contrato platform.contract.ts) ─────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssistantConfig {
    pub provider: String,
    pub configured: bool,
    pub masked_key: String,
    pub groq_masked_key: String,
    pub has_gemini_key: bool,
    pub has_groq_key: bool,
    pub model: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Highlight {
    pub label: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingTransferItem {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub sku: String,
    pub name: String,
    pub qty: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingTransferPayload {
    pub tenant_id: String,
    pub from_warehouse_id: String,
    pub from_warehouse_name: String,
    pub to_warehouse_id: String,
    pub to_warehouse_name: String,
    pub items: Vec<PendingTransferItem>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantPendingAction {
    #[serde(rename = "type")]
    pub action_type: String,
    pub title: String,
    pub summary: String,
    pub payload: PendingTransferPayload,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
pub enum AssistantIntent {
    #[serde(rename = "STOCK_QUERY")]
    StockQuery,
    #[serde(rename = "PRODUCT_SEARCH")]
    ProductSearch,
    #[serde(rename = "TRANSFER_DRAFT")]
    TransferDraft,
    #[serde(rename = "SALES_REPORT")]
    SalesReport,
    #[serde(rename = "GENERAL_HELP")]
    GeneralHelp,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OmniAssistantResponse {
    pub ok: bool,
    /// 'gemini' | 'groq' | 'offline_local'
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcription: Option<String>,
    pub reply: String,
    pub intent: AssistantIntent,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub highlights: Option<Vec<Highlight>>,
    pub pending_action: Option<AssistantPendingAction>,
}

fn double_option<'de, D, T>(d: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(d).map(Some)
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAssistantConfigParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssistantConfigParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub provider: Option<String>,
    /// `None` = no enviado; `Some(None)` = null explícito (equivale a vaciar).
    #[serde(default, deserialize_with = "double_option")]
    pub api_key: Option<Option<String>>,
    #[serde(default, deserialize_with = "double_option")]
    pub groq_api_key: Option<Option<String>>,
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskTextParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    #[serde(default)]
    pub text: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskAudioParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    #[serde(default)]
    pub audio_base64: String,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub prompt_text: Option<String>,
}

// ───────────────────────── Config (tenants.settings JSON) ─────────────────────────

fn read_tenant_settings(conn: &Connection, tenant_id: &str) -> Map<String, Value> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT settings FROM tenants WHERE id = ?1",
            params![tenant_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten();
    match raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}

fn write_tenant_settings(
    conn: &Connection,
    tenant_id: &str,
    settings: &Map<String, Value>,
) -> Result<(), DesktopError> {
    let json = serde_json::to_string(&Value::Object(settings.clone()))?;
    conn.execute(
        "UPDATE tenants SET settings = ?1, updated_at = datetime('now','utc') WHERE id = ?2",
        params![json, tenant_id],
    )?;
    Ok(())
}

fn setting_str(settings: &Map<String, Value>, key: &str) -> String {
    settings
        .get(key)
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

fn env_key(names: &[&str]) -> String {
    for n in names {
        if let Ok(v) = std::env::var(n) {
            let t = v.trim();
            if !t.is_empty() {
                return t.to_string();
            }
        }
    }
    String::new()
}

fn env_gemini_key() -> String {
    env_key(&["GEMINI_API_KEY", "GOOGLE_API_KEY"])
}

fn env_groq_key() -> String {
    env_key(&["GROQ_API_KEY"])
}

pub fn mask_key(key: &str) -> String {
    if key.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = key.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let head: String = chars[..4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••••••{tail}")
}

fn preferred_provider(settings: &Map<String, Value>, gemini_key: &str, groq_key: &str) -> String {
    match setting_str(settings, "assistantProvider").as_str() {
        "gemini" => "gemini".into(),
        "groq" => "groq".into(),
        _ => {
            if !groq_key.is_empty() && gemini_key.is_empty() {
                "groq".into()
            } else {
                "gemini".into()
            }
        }
    }
}

/// Función pura: construye la config visible a partir de settings del tenant y claves de entorno.
pub fn build_config(
    settings: &Map<String, Value>,
    env_gemini: &str,
    env_groq: &str,
) -> AssistantConfig {
    let db_gemini = setting_str(settings, "geminiApiKey");
    let db_groq = setting_str(settings, "groqApiKey");
    let gemini_key = if db_gemini.is_empty() { env_gemini.trim().to_string() } else { db_gemini.clone() };
    let groq_key = if db_groq.is_empty() { env_groq.trim().to_string() } else { db_groq.clone() };
    let provider = preferred_provider(settings, &gemini_key, &groq_key);
    let active_key = if provider == "groq" { &groq_key } else { &gemini_key };
    let default_model = if provider == "groq" { DEFAULT_GROQ_MODEL } else { DEFAULT_GEMINI_MODEL };
    let db_has_active = if provider == "groq" { !db_groq.is_empty() } else { !db_gemini.is_empty() };
    let any_key = if !active_key.is_empty() {
        active_key.clone()
    } else if !gemini_key.is_empty() {
        gemini_key.clone()
    } else {
        groq_key.clone()
    };
    let model = setting_str(settings, "assistantModel");
    AssistantConfig {
        provider,
        configured: !any_key.is_empty(),
        masked_key: mask_key(&any_key),
        groq_masked_key: mask_key(&groq_key),
        has_gemini_key: !gemini_key.is_empty(),
        has_groq_key: !groq_key.is_empty(),
        model: if model.is_empty() { default_model.to_string() } else { model },
        source: if db_has_active {
            "tenant_db".into()
        } else if !active_key.is_empty() {
            "env".into()
        } else {
            "none".into()
        },
    }
}

/// Aplica los cambios de `saveConfig` sobre el JSON de settings (función pura).
pub fn apply_save_config(settings: &mut Map<String, Value>, p: &SaveAssistantConfigParams) {
    if let Some(prov) = p.provider.as_deref() {
        if prov == "gemini" || prov == "groq" {
            settings.insert("assistantProvider".into(), json!(prov));
        }
    }
    if let Some(api_key) = &p.api_key {
        let trimmed = api_key.as_deref().unwrap_or("").trim().to_string();
        if trimmed.starts_with("gsk_") {
            settings.insert("groqApiKey".into(), json!(trimmed));
            settings.insert("assistantProvider".into(), json!("groq"));
        } else if !trimmed.is_empty() {
            settings.insert("geminiApiKey".into(), json!(trimmed));
        } else if setting_str(settings, "assistantProvider") != "groq" {
            settings.remove("geminiApiKey");
        }
    }
    if let Some(groq) = &p.groq_api_key {
        let trimmed = groq.as_deref().unwrap_or("").trim().to_string();
        if trimmed.is_empty() {
            settings.remove("groqApiKey");
        } else {
            settings.insert("groqApiKey".into(), json!(trimmed));
        }
    }
    if let Some(model) = p.model.as_deref() {
        let t = model.trim();
        if !t.is_empty() {
            settings.insert("assistantModel".into(), json!(t));
        }
    }
}

pub fn get_config(
    engine: &DesktopEngine,
    input: &GetAssistantConfigParams,
) -> Result<AssistantConfig, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let settings = read_tenant_settings(&conn, &tenant_id);
    Ok(build_config(&settings, &env_gemini_key(), &env_groq_key()))
}

pub fn save_config(
    engine: &DesktopEngine,
    input: &SaveAssistantConfigParams,
) -> Result<AssistantConfig, DesktopError> {
    let _ = require_permission(engine, "config.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut settings = read_tenant_settings(&conn, &tenant_id);
    apply_save_config(&mut settings, input);
    write_tenant_settings(&conn, &tenant_id, &settings)?;
    Ok(build_config(&settings, &env_gemini_key(), &env_groq_key()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    Groq,
    Gemini,
}

/// Selección de proveedor (pura): `None` => modo offline_local.
pub fn choose_provider(preferred: &str, gemini_key: &str, groq_key: &str) -> Option<Provider> {
    let has_g = !gemini_key.is_empty();
    let has_q = !groq_key.is_empty();
    let use_groq = (preferred == "groq" && has_q) || (preferred == "gemini" && !has_g && has_q);
    let use_gemini = (preferred == "gemini" && has_g) || (preferred == "groq" && !has_q && has_g);
    if use_groq {
        Some(Provider::Groq)
    } else if use_gemini {
        Some(Provider::Gemini)
    } else {
        None
    }
}

// ───────────────────────── Formato ─────────────────────────

/// Formato similar a `toLocaleString('es-MX')`: miles con coma, hasta 3 decimales.
pub fn fmt_mx(n: f64) -> String {
    if !n.is_finite() {
        return "0".into();
    }
    let neg = n < 0.0;
    let rounded = (n.abs() * 1000.0).round() / 1000.0;
    let mut s = format!("{:.3}", rounded);
    while s.ends_with('0') {
        s.pop();
    }
    if s.ends_with('.') {
        s.pop();
    }
    let (int_part, frac) = match s.split_once('.') {
        Some((a, b)) => (a.to_string(), Some(b.to_string())),
        None => (s.clone(), None),
    };
    let len = int_part.len();
    let mut out = String::new();
    for (i, c) in int_part.chars().enumerate() {
        if i > 0 && (len - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    if let Some(f) = frac {
        out.push('.');
        out.push_str(&f);
    }
    if neg && rounded != 0.0 {
        format!("-{out}")
    } else {
        out
    }
}

fn val_str(v: &Value, key: &str) -> String {
    match v.get(key) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn val_f64(v: &Value, key: &str) -> Option<f64> {
    match v.get(key) {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

// ───────────────────────── Herramientas (SQL directo con tenant_id = ?) ─────────────────────────

#[derive(Debug, Clone)]
struct Wh {
    id: String,
    code: String,
    name: String,
    role_type: String,
}

#[derive(Debug, Clone)]
struct StockItem {
    product_id: String,
    variant_id: String,
    sku: String,
    product_name: String,
    size: Option<String>,
    color: Option<String>,
    available: f64,
    on_hand: f64,
    price: f64,
}

pub struct ToolExec {
    pub result: Value,
    pub pending_action: Option<AssistantPendingAction>,
    pub highlights: Option<Vec<Highlight>>,
}

fn hl(label: &str, value: impl Into<String>) -> Highlight {
    Highlight { label: label.to_string(), value: value.into() }
}

fn list_active_warehouses(conn: &Connection, tenant_id: &str) -> Result<Vec<Wh>, DesktopError> {
    let mut stmt = conn.prepare(
        "SELECT id, code, name, IFNULL(role_type, '') FROM warehouses
         WHERE tenant_id = ?1 AND is_active = 1
         ORDER BY is_default DESC, name ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        Ok(Wh { id: r.get(0)?, code: r.get(1)?, name: r.get(2)?, role_type: r.get(3)? })
    })?;
    Ok(rows.filter_map(Result::ok).collect())
}

fn stock_rows(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
    q: &str,
    limit: i64,
) -> Result<Vec<StockItem>, DesktopError> {
    let like = format!("%{}%", q.trim());
    let mut stmt = conn.prepare(
        "SELECT i.product_id, i.variant_id,
                COALESCE(NULLIF(v.sku, ''), p.sku), p.name, v.size, v.color,
                IFNULL(i.quantity_available, 0), IFNULL(i.quantity_on_hand, 0),
                COALESCE(v.price_override, p.sale_price, 0)
         FROM inventory i
         JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
         LEFT JOIN product_variants v ON v.id = i.variant_id AND v.tenant_id = i.tenant_id
         WHERE i.tenant_id = ?1 AND i.warehouse_id = ?2
           AND (p.sku LIKE ?3 OR p.name LIKE ?3 OR IFNULL(p.barcode,'') LIKE ?3
                OR IFNULL(v.sku,'') LIKE ?3 OR IFNULL(v.size,'') LIKE ?3
                OR IFNULL(p.style_code,'') LIKE ?3 OR IFNULL(p.internal_code,'') LIKE ?3)
         ORDER BY p.name ASC, CAST(IFNULL(v.size,'0') AS REAL) ASC, IFNULL(v.color,'') ASC
         LIMIT ?4",
    )?;
    let rows = stmt.query_map(params![tenant_id, warehouse_id, like, limit], |r| {
        Ok(StockItem {
            product_id: r.get(0)?,
            variant_id: r.get(1)?,
            sku: r.get(2)?,
            product_name: r.get(3)?,
            size: r.get(4)?,
            color: r.get(5)?,
            available: r.get(6)?,
            on_hand: r.get(7)?,
            price: r.get(8)?,
        })
    })?;
    Ok(rows.filter_map(Result::ok).collect())
}

fn tool_stock(conn: &Connection, tenant_id: &str, args: &Value) -> Result<ToolExec, DesktopError> {
    let warehouses = list_active_warehouses(conn, tenant_id)?;
    let query = val_str(args, "busqueda");
    let target = val_str(args, "almacen").to_lowercase();
    let filtered: Vec<&Wh> = if target.is_empty() {
        warehouses.iter().collect()
    } else {
        warehouses
            .iter()
            .filter(|w| {
                w.id.to_lowercase() == target
                    || w.code.to_lowercase().contains(&target)
                    || w.name.to_lowercase().contains(&target)
            })
            .collect()
    };
    let wh_list: Vec<&Wh> = if filtered.is_empty() { warehouses.iter().collect() } else { filtered };

    let mut breakdown: Vec<Value> = Vec::new();
    let mut total = 0.0_f64;
    for wh in wh_list {
        for it in stock_rows(conn, tenant_id, &wh.id, &query, 15)? {
            total += it.available;
            breakdown.push(json!({
                "almacen": format!("{} ({})", wh.code, wh.name),
                "sku": it.sku,
                "producto": it.product_name,
                "talla": it.size,
                "color": it.color,
                "disponible": it.available,
                "enMano": it.on_hand,
                "precio": it.price,
            }));
        }
    }
    let count = breakdown.len();
    let shown: Vec<Value> = breakdown.into_iter().take(25).collect();
    Ok(ToolExec {
        result: json!({
            "busqueda": if query.is_empty() { "general".to_string() } else { query.clone() },
            "totalUnidadesDisponibles": total,
            "registros": shown,
            "almacenesActivos": warehouses.iter().map(|w| json!({
                "id": w.id, "codigo": w.code, "nombre": w.name, "rol": w.role_type
            })).collect::<Vec<_>>(),
        }),
        pending_action: None,
        highlights: Some(vec![
            hl("Búsqueda", if query.is_empty() { "General".to_string() } else { query }),
            hl("Unidades disponibles", fmt_mx(total)),
            hl("Coincidencias", count.to_string()),
        ]),
    })
}

fn tool_product_search(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
    args: &Value,
) -> Result<ToolExec, DesktopError> {
    let query = val_str(args, "busqueda");
    let like = format!("%{}%", query);
    let mut stmt = conn.prepare(
        "SELECT p.id, p.sku, p.barcode, p.name, p.sale_price, p.has_variants,
                (SELECT IFNULL(SUM(i.quantity_available), 0) FROM inventory i
                  WHERE i.tenant_id = p.tenant_id AND i.warehouse_id = ?2 AND i.product_id = p.id)
         FROM products p
         WHERE p.tenant_id = ?1 AND p.is_active = 1
           AND (p.sku LIKE ?3 OR p.name LIKE ?3 OR IFNULL(p.barcode,'') LIKE ?3
                OR IFNULL(p.style_code,'') LIKE ?3 OR IFNULL(p.internal_code,'') LIKE ?3)
         ORDER BY p.name ASC LIMIT 12",
    )?;
    let prods: Vec<(String, String, Option<String>, String, f64, i64, f64)> = stmt
        .query_map(params![tenant_id, warehouse_id, like], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?))
        })?
        .filter_map(Result::ok)
        .collect();

    let mut enriched: Vec<Value> = Vec::new();
    for (id, sku, barcode, name, price, has_variants, avail) in prods {
        let mut variants: Vec<Value> = Vec::new();
        if has_variants != 0 {
            let mut vs = conn.prepare(
                "SELECT v.id, v.sku, v.size, v.color,
                        (SELECT IFNULL(SUM(i.quantity_available), 0) FROM inventory i
                          WHERE i.tenant_id = v.tenant_id AND i.warehouse_id = ?3
                            AND i.product_id = v.product_id AND i.variant_id = v.id)
                 FROM product_variants v
                 WHERE v.tenant_id = ?1 AND v.product_id = ?2
                 ORDER BY CAST(IFNULL(v.size,'0') AS REAL) ASC, IFNULL(v.color,'') ASC
                 LIMIT 60",
            )?;
            let rows = vs.query_map(params![tenant_id, id, warehouse_id], |r| {
                Ok(json!({
                    "variantId": r.get::<_, String>(0)?,
                    "sku": r.get::<_, Option<String>>(1)?,
                    "talla": r.get::<_, Option<String>>(2)?,
                    "color": r.get::<_, Option<String>>(3)?,
                    "disponible": r.get::<_, f64>(4)?,
                }))
            })?;
            variants = rows.filter_map(Result::ok).collect();
        }
        enriched.push(json!({
            "id": id, "sku": sku, "codigoBarras": barcode, "nombre": name,
            "precioVenta": price, "disponibleAlmacenActivo": avail, "variantes": variants,
        }));
    }
    let n = enriched.len();
    Ok(ToolExec {
        result: json!({ "almacenActivo": warehouse_id, "productos": enriched }),
        pending_action: None,
        highlights: Some(vec![
            hl("Productos encontrados", n.to_string()),
            hl("Almacén consultado", warehouse_id),
        ]),
    })
}

fn find_wh<'a>(warehouses: &'a [Wh], q: &str) -> Option<&'a Wh> {
    let q = q.trim().to_lowercase();
    if q.is_empty() {
        return None;
    }
    warehouses.iter().find(|w| {
        w.id.to_lowercase() == q
            || w.code.to_lowercase() == q
            || w.name.to_lowercase().contains(&q)
            || w.code.to_lowercase().contains(&q)
    })
}

fn tool_transfer_draft(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
    args: &Value,
) -> Result<ToolExec, DesktopError> {
    let warehouses = list_active_warehouses(conn, tenant_id)?;
    let sku_or_name = val_str(args, "productoOSku");
    let qty = val_f64(args, "cantidad").unwrap_or(1.0).max(1.0);
    let origen_q = {
        let o = val_str(args, "almacenOrigen");
        if o.is_empty() { warehouse_id.to_string() } else { o }
    };
    let destino_q = val_str(args, "almacenDestino");
    let talla_q = val_str(args, "talla").to_lowercase();
    let color_q = val_str(args, "color").to_lowercase();

    let from_wh = find_wh(&warehouses, &origen_q)
        .or_else(|| warehouses.iter().find(|w| w.id == warehouse_id))
        .or_else(|| warehouses.first());
    let to_wh = find_wh(&warehouses, &destino_q)
        .or_else(|| warehouses.iter().find(|w| Some(w.id.as_str()) != from_wh.map(|f| f.id.as_str())));

    let (from_wh, to_wh) = match (from_wh, to_wh) {
        (Some(f), Some(t)) if f.id != t.id => (f, t),
        _ => {
            return Ok(ToolExec {
                result: json!({
                    "ok": false,
                    "error": "Se requieren al menos dos almacenes distintos (origen y destino) para preparar una transferencia.",
                    "almacenesDisponibles": warehouses.iter().map(|w| json!({
                        "id": w.id, "codigo": w.code, "nombre": w.name
                    })).collect::<Vec<_>>(),
                }),
                pending_action: None,
                highlights: None,
            })
        }
    };

    let candidates = stock_rows(conn, tenant_id, &from_wh.id, &sku_or_name, 20)?;
    let mut matched: Option<StockItem> = candidates.first().cloned();
    if candidates.len() > 1 && (!talla_q.is_empty() || !color_q.is_empty()) {
        if let Some(refined) = candidates.iter().find(|c| {
            (talla_q.is_empty() || c.size.clone().unwrap_or_default().to_lowercase() == talla_q)
                && (color_q.is_empty()
                    || c.color.clone().unwrap_or_default().to_lowercase().contains(&color_q))
        }) {
            matched = Some(refined.clone());
        }
    }

    if matched.is_none() {
        // Catálogo general aunque aún no tenga fila en inventory.
        let like = format!("%{}%", sku_or_name);
        let prod: Option<(String, String, String)> = conn
            .query_row(
                "SELECT id, sku, name FROM products
                 WHERE tenant_id = ?1 AND is_active = 1 AND (sku LIKE ?2 OR name LIKE ?2 OR IFNULL(barcode,'') LIKE ?2)
                 ORDER BY name ASC LIMIT 1",
                params![tenant_id, like],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .ok();
        match prod {
            None => {
                return Ok(ToolExec {
                    result: json!({
                        "ok": false,
                        "error": format!("No se encontró ningún producto que coincida con \"{}\" en el almacén {}.", sku_or_name, from_wh.name),
                    }),
                    pending_action: None,
                    highlights: None,
                })
            }
            Some((id, sku, name)) => {
                matched = Some(StockItem {
                    product_id: id,
                    variant_id: String::new(),
                    sku,
                    product_name: name,
                    size: None,
                    color: None,
                    available: 0.0,
                    on_hand: 0.0,
                    price: 0.0,
                });
            }
        }
    }
    let m = matched.expect("match presente");

    let display_name = [
        Some(m.product_name.clone()),
        m.size.clone().filter(|s| !s.is_empty()).map(|s| format!("T{s}")),
        m.color.clone().filter(|s| !s.is_empty()),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" · ");

    let notes = {
        let n = val_str(args, "notas");
        if n.is_empty() { "Generado por OmniAsistente".to_string() } else { n }
    };
    let pending = AssistantPendingAction {
        action_type: "create_transfer".into(),
        title: "Confirmar Transferencia de Stock".into(),
        summary: format!(
            "Trasladar {} u. de {} ({}) desde {} hacia {}",
            fmt_mx(qty), display_name, m.sku, from_wh.name, to_wh.name
        ),
        payload: PendingTransferPayload {
            tenant_id: tenant_id.to_string(),
            from_warehouse_id: from_wh.id.clone(),
            from_warehouse_name: format!("{} — {}", from_wh.code, from_wh.name),
            to_warehouse_id: to_wh.id.clone(),
            to_warehouse_name: format!("{} — {}", to_wh.code, to_wh.name),
            items: vec![PendingTransferItem {
                product_id: m.product_id.clone(),
                variant_id: if m.variant_id.is_empty() { None } else { Some(m.variant_id.clone()) },
                sku: m.sku.clone(),
                name: display_name.clone(),
                qty,
            }],
            notes: Some(notes),
        },
    };

    Ok(ToolExec {
        result: json!({
            "ok": true,
            "mensaje": "Borrador de transferencia listo para confirmación del operador.",
            "origen": format!("{} ({})", from_wh.code, from_wh.name),
            "destino": format!("{} ({})", to_wh.code, to_wh.name),
            "producto": display_name,
            "sku": m.sku,
            "cantidadSolicitada": qty,
            "stockDisponibleEnOrigen": m.available,
        }),
        pending_action: Some(pending),
        highlights: Some(vec![
            hl("Origen → Destino", format!("{} → {}", from_wh.code, to_wh.code)),
            hl("Producto", format!("{} (x{})", m.sku, fmt_mx(qty))),
            hl("Stock en origen", format!("{} disp.", fmt_mx(m.available))),
        ]),
    })
}

fn tool_sales_report(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
    args: &Value,
) -> Result<ToolExec, DesktopError> {
    let only_active = args.get("soloAlmacenActivo").and_then(Value::as_bool).unwrap_or(false);
    let wh_filter: Option<&str> = if only_active { Some(warehouse_id) } else { None };
    let from = val_str(args, "desde");
    let to = val_str(args, "hasta");

    let (paid, total): (i64, f64) = conn.query_row(
        "SELECT COUNT(*), IFNULL(SUM(total_amount), 0) FROM sales
         WHERE tenant_id = ?1 AND status = 'paid'
           AND (?2 IS NULL OR warehouse_id = ?2)
           AND (?3 = '' OR date(sold_at) >= ?3)
           AND (?4 = '' OR date(sold_at) <= ?4)",
        params![tenant_id, wh_filter, from, to],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let ticket_avg = if paid > 0 { total / paid as f64 } else { 0.0 };

    let (skus, units, cost_value, retail_value, low_stock, out_of_stock): (i64, f64, f64, f64, i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), IFNULL(SUM(i.quantity_on_hand), 0),
                    IFNULL(SUM(i.quantity_on_hand * IFNULL(p.cost_price, 0)), 0),
                    IFNULL(SUM(i.quantity_on_hand * IFNULL(p.sale_price, 0)), 0),
                    IFNULL(SUM(CASE WHEN i.quantity_available > 0 AND i.quantity_available <= i.min_stock AND i.min_stock > 0 THEN 1 ELSE 0 END), 0),
                    IFNULL(SUM(CASE WHEN i.quantity_available <= 0 THEN 1 ELSE 0 END), 0)
             FROM inventory i
             JOIN products p ON p.id = i.product_id AND p.tenant_id = i.tenant_id
             WHERE i.tenant_id = ?1 AND p.is_active = 1 AND p.track_inventory = 1
               AND (?2 IS NULL OR i.warehouse_id = ?2)",
            params![tenant_id, wh_filter],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .unwrap_or((0, 0.0, 0.0, 0.0, 0, 0));

    // Top productos (tolerante: si el esquema de partidas difiere, queda vacío).
    let top_products: Vec<Value> = (|| -> Result<Vec<Value>, rusqlite::Error> {
        let mut stmt = conn.prepare(
            "SELECT si.product_name, IFNULL(SUM(si.quantity), 0) AS q
             FROM sale_items si JOIN sales s ON s.id = si.sale_id AND s.tenant_id = si.tenant_id
             WHERE s.tenant_id = ?1 AND s.status = 'paid' AND (?2 IS NULL OR s.warehouse_id = ?2)
               AND (?3 = '' OR date(s.sold_at) >= ?3) AND (?4 = '' OR date(s.sold_at) <= ?4)
             GROUP BY si.product_name ORDER BY q DESC LIMIT 5",
        )?;
        let rows = stmt.query_map(params![tenant_id, wh_filter, from, to], |r| {
            Ok(json!({ "nombre": r.get::<_, Option<String>>(0)?, "unidades": r.get::<_, f64>(1)? }))
        })?;
        Ok(rows.filter_map(Result::ok).collect())
    })()
    .unwrap_or_default();

    let in_transit: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM transfers WHERE tenant_id = ?1 AND status IN ('transit','in_transit')",
            params![tenant_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(ToolExec {
        result: json!({
            "ventas": { "total": total, "paid": paid, "ticketAvg": ticket_avg },
            "inventarioGlobal": {
                "skus": skus, "unidadesTotales": units, "valorCosto": cost_value,
                "valorVenta": retail_value, "alertasBajoStock": low_stock, "agotados": out_of_stock
            },
            "topProductos": top_products,
            "transferenciasEnTransito": in_transit,
        }),
        pending_action: None,
        highlights: Some(vec![
            hl("Ventas pagadas", format!("${}", fmt_mx(total))),
            hl("Tickets", paid.to_string()),
            hl("Unidades en stock", fmt_mx(units)),
        ]),
    })
}

fn find_manual_path() -> Option<PathBuf> {
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            starts.push(dir.to_path_buf());
        }
    }
    for s in starts {
        let mut cur: Option<&std::path::Path> = Some(s.as_path());
        for _ in 0..6 {
            let Some(dir) = cur else { break };
            let cand = dir.join("docs").join("MANUAL_USUARIO.md");
            if cand.is_file() {
                return Some(cand);
            }
            cur = dir.parent();
        }
    }
    None
}

/// Selecciona las secciones `## ` más relevantes del manual (función pura).
pub fn select_manual_sections(raw: &str, query: &str, max: usize) -> Vec<String> {
    let sections: Vec<&str> = raw.split("\n## ").collect();
    let cleaned: String = query
        .to_lowercase()
        .chars()
        .map(|c| if "¿?¡!.,;:".contains(c) { ' ' } else { c })
        .collect();
    let tokens: Vec<&str> = cleaned.split_whitespace().filter(|t| t.chars().count() >= 3).collect();
    let mut scored: Vec<(usize, String)> = sections
        .iter()
        .enumerate()
        .map(|(idx, sec)| {
            let lower = sec.to_lowercase();
            let score = tokens.iter().filter(|t| lower.contains(*t)).count() * 2;
            let text = if idx == 0 { sec.trim().to_string() } else { format!("## {}", sec.trim()) };
            (score, text)
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0));
    let best: Vec<String> = scored.iter().filter(|s| s.0 > 0).take(max).map(|s| s.1.clone()).collect();
    if best.is_empty() {
        scored.into_iter().take(max).map(|s| s.1).collect()
    } else {
        best
    }
}

fn tool_manual(args: &Value) -> ToolExec {
    let tema = val_str(args, "tema");
    let Some(path) = find_manual_path() else {
        return ToolExec {
            result: json!({
                "disponible": false,
                "mensaje": "El archivo docs/MANUAL_USUARIO.md aún se está generando por el Agente Documentador."
            }),
            pending_action: None,
            highlights: None,
        };
    };
    let raw = std::fs::read_to_string(&path).unwrap_or_default();
    let chosen = select_manual_sections(&raw, &tema, 2);
    let n = chosen.len();
    ToolExec {
        result: json!({
            "disponible": true,
            "archivo": "docs/MANUAL_USUARIO.md",
            "seccionesRelevantes": chosen,
        }),
        pending_action: None,
        highlights: Some(vec![hl("Fuente", "Manual de Usuario"), hl("Secciones", n.to_string())]),
    }
}

/// Ejecuta una herramienta contra SQLite. Nunca falla: los errores se devuelven en `result.error`.
pub fn execute_tool(
    engine: &DesktopEngine,
    tenant_id: &str,
    warehouse_id: &str,
    name: &str,
    args: &Value,
) -> ToolExec {
    let run = || -> Result<ToolExec, DesktopError> {
        if name == "consultarManualOperativo" {
            return Ok(tool_manual(args));
        }
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        match name {
            "consultarStockMultialmacen" => tool_stock(&conn, tenant_id, args),
            "buscarProductoOSku" => tool_product_search(&conn, tenant_id, warehouse_id, args),
            "prepararBorradorTransferencia" => tool_transfer_draft(&conn, tenant_id, warehouse_id, args),
            "resumenVentasYReportes" => tool_sales_report(&conn, tenant_id, warehouse_id, args),
            other => Ok(ToolExec {
                result: json!({ "error": format!("Herramienta desconocida: {other}") }),
                pending_action: None,
                highlights: None,
            }),
        }
    };
    match run() {
        Ok(x) => x,
        Err(e) => ToolExec {
            result: json!({ "error": e.to_string() }),
            pending_action: None,
            highlights: None,
        },
    }
}

fn intent_for_tool(name: &str) -> Option<AssistantIntent> {
    match name {
        "consultarStockMultialmacen" => Some(AssistantIntent::StockQuery),
        "buscarProductoOSku" => Some(AssistantIntent::ProductSearch),
        "prepararBorradorTransferencia" => Some(AssistantIntent::TransferDraft),
        "resumenVentasYReportes" => Some(AssistantIntent::SalesReport),
        _ => None,
    }
}

// ───────────────────────── Declaración de herramientas ─────────────────────────

/// (nombre, descripción, [(prop, tipo, descripción)], requeridos)
type ToolSpec = (&'static str, &'static str, Vec<(&'static str, &'static str, &'static str)>, Vec<&'static str>);

fn tool_specs() -> Vec<ToolSpec> {
    vec![
        (
            "consultarStockMultialmacen",
            "Consulta las existencias (stock disponible y en mano) de un producto, SKU, talla o modelo en todos los almacenes/sucursales del tenant o en un almacén específico.",
            vec![
                ("busqueda", "string", "SKU, nombre del producto, código de barras, talla o modelo a buscar."),
                ("almacen", "string", "Opcional. Código o nombre del almacén/sucursal a filtrar."),
            ],
            vec![],
        ),
        (
            "buscarProductoOSku",
            "Busca productos en el catálogo activo del tenant incluyendo precios, código de barras y desglose de variantes (tallas y colores).",
            vec![("busqueda", "string", "Texto libre, SKU, código o nombre del producto.")],
            vec!["busqueda"],
        ),
        (
            "prepararBorradorTransferencia",
            "Prepara un borrador seguro de transferencia de stock entre un almacén de origen (ej. CEDIS) y un almacén de destino (sucursal/POS) para que el usuario lo confirme con un clic.",
            vec![
                ("productoOSku", "string", "SKU o nombre del producto que se desea transferir."),
                ("cantidad", "number", "Cantidad de unidades a transferir."),
                ("almacenOrigen", "string", "Código o nombre del almacén de origen."),
                ("almacenDestino", "string", "Código o nombre del almacén de destino."),
                ("talla", "string", "Opcional. Talla de la variante si aplica."),
                ("color", "string", "Opcional. Color de la variante si aplica."),
                ("notas", "string", "Opcional. Notas o motivo del traspaso."),
            ],
            vec!["productoOSku", "cantidad"],
        ),
        (
            "resumenVentasYReportes",
            "Obtiene el resumen ejecutivo de ventas, tickets promedio, productos más vendidos, valor del inventario, alertas de bajo stock y transferencias en tránsito.",
            vec![
                ("desde", "string", "Fecha inicial opcional en formato YYYY-MM-DD."),
                ("hasta", "string", "Fecha final opcional en formato YYYY-MM-DD."),
                ("soloAlmacenActivo", "boolean", "Si es true, filtra únicamente por el almacén activo de la sesión."),
            ],
            vec![],
        ),
        (
            "consultarManualOperativo",
            "Consulta el Manual de Usuario Oficial (docs/MANUAL_USUARIO.md) cuando el operador pregunta cómo usar un módulo, cómo hacer un procedimiento (ej. corte de caja, etiquetas Code-128, recepción de compras, traspasos) o qué atajo de teclado usar.",
            vec![("tema", "string", "Módulo, procedimiento, atajo o duda operativa a buscar en el manual de usuario.")],
            vec!["tema"],
        ),
    ]
}

fn spec_parameters(props: &[(&str, &str, &str)], required: &[&str], upper_types: bool) -> Value {
    let mut p = Map::new();
    for (k, t, d) in props {
        let ty = if upper_types { t.to_uppercase() } else { t.to_string() };
        p.insert((*k).to_string(), json!({ "type": ty, "description": d }));
    }
    let mut obj = json!({
        "type": if upper_types { "OBJECT" } else { "object" },
        "properties": Value::Object(p),
    });
    if !required.is_empty() {
        obj["required"] = json!(required);
    }
    obj
}

pub fn groq_tools() -> Value {
    Value::Array(
        tool_specs()
            .iter()
            .map(|(name, desc, props, req)| {
                let mut params = spec_parameters(props, req, false);
                if params.get("required").is_none() {
                    params["required"] = json!([]);
                }
                json!({ "type": "function", "function": { "name": name, "description": desc, "parameters": params } })
            })
            .collect(),
    )
}

pub fn gemini_function_declarations() -> Value {
    Value::Array(
        tool_specs()
            .iter()
            .map(|(name, desc, props, req)| {
                json!({ "name": name, "description": desc, "parameters": spec_parameters(props, req, true) })
            })
            .collect(),
    )
}

// ───────────────────────── Motor offline determinista ─────────────────────────

/// Detecta "transferir 5 de SKU" (función pura, equivalente al regex del servicio TS).
pub fn parse_transfer_command(lower: &str) -> Option<(f64, String)> {
    let toks: Vec<&str> = lower.split_whitespace().collect();
    let verbs = ["transferir", "transfiere", "manda", "enviar", "traspasa", "mover"];
    for (i, t) in toks.iter().enumerate() {
        let word = t.trim_matches(|c: char| !c.is_alphanumeric());
        if !verbs.contains(&word) {
            continue;
        }
        let Some(qty) = toks.get(i + 1).and_then(|x| x.parse::<u32>().ok()) else { continue };
        let mut j = i + 2;
        if matches!(toks.get(j), Some(&"piezas") | Some(&"unidades") | Some(&"pares") | Some(&"u") | Some(&"u.")) {
            j += 1;
        }
        if matches!(toks.get(j), Some(&"de") | Some(&"del")) {
            j += 1;
        }
        if let Some(raw) = toks.get(j) {
            let sku: String = raw
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if !sku.is_empty() {
                return Some((qty as f64, sku));
            }
        }
    }
    None
}

/// Limpia la consulta de stock quitando una palabra de relleno inicial (función pura).
pub fn clean_stock_search(text: &str) -> String {
    let t = text.trim().trim_start_matches(|c| c == '¿' || c == '¡');
    let fillers = [
        "cuanto", "cuánto", "hay", "stock", "existencia", "buscar", "busca", "precio", "de", "del",
        "en", "el", "la", "los", "las", "tienes",
    ];
    let mut it = t.splitn(2, char::is_whitespace);
    let first = it.next().unwrap_or("");
    let rest = it.next();
    let out = match rest {
        Some(r) if fillers.contains(&first.to_lowercase().as_str()) => r.trim_start(),
        _ => t,
    };
    out.replace('?', "").trim().to_string()
}

fn is_manual_query(lower: &str) -> bool {
    ["como ", "cómo ", "manual", "ayuda", "atajo", "tecla", "tutorial", "pasos para", "donde ", "dónde ", "etiqueta"]
        .iter()
        .any(|k| lower.contains(k))
}

fn is_sales_query(lower: &str) -> bool {
    ["venta", "vendid", "reporte", "corte", "resumen", "merma", "ingreso", "ticket"]
        .iter()
        .any(|k| lower.contains(k))
}

fn offline_response(
    intent: AssistantIntent,
    reply: String,
    highlights: Option<Vec<Highlight>>,
    pending: Option<AssistantPendingAction>,
    transcription: Option<String>,
) -> OmniAssistantResponse {
    OmniAssistantResponse {
        ok: true,
        mode: "offline_local".into(),
        transcription,
        reply,
        intent,
        highlights,
        pending_action: pending,
    }
}

pub fn run_offline_local(
    engine: &DesktopEngine,
    tenant_id: &str,
    warehouse_id: &str,
    prompt_text: &str,
    is_audio: bool,
) -> OmniAssistantResponse {
    let text = prompt_text.trim();
    let lower = text.to_lowercase();

    if is_audio && text.is_empty() {
        return offline_response(
            AssistantIntent::GeneralHelp,
            "Recibí tu nota de voz, pero para procesar audio nativo con IA necesitas configurar tu GEMINI_API_KEY en el módulo Configuración → OmniAsistente. Mientras tanto, puedes escribirme por texto tus consultas de stock, ventas, transferencias o dudas del manual de usuario.".into(),
            None,
            None,
            Some("(Audio recibido en modo local sin API Key de Gemini)".into()),
        );
    }

    // 0. Manual de usuario
    if is_manual_query(&lower) {
        let ex = execute_tool(engine, tenant_id, warehouse_id, "consultarManualOperativo", &json!({ "tema": text }));
        let disponible = ex.result.get("disponible").and_then(Value::as_bool).unwrap_or(false);
        if let Some(first) = ex
            .result
            .get("seccionesRelevantes")
            .and_then(Value::as_array)
            .and_then(|a| a.first())
            .and_then(Value::as_str)
        {
            if disponible {
                let snippet: String = first.chars().take(900).collect();
                return offline_response(
                    AssistantIntent::GeneralHelp,
                    format!("Guía operativa encontrada en el Manual de Usuario:\n\n{snippet}"),
                    ex.highlights.clone(),
                    None,
                    None,
                );
            }
        }
    }

    // 1. Ventas / reportes
    if is_sales_query(&lower) {
        let ex = execute_tool(engine, tenant_id, warehouse_id, "resumenVentasYReportes", &json!({}));
        let v = &ex.result["ventas"];
        let inv = &ex.result["inventarioGlobal"];
        let g = |x: &Value, k: &str| x.get(k).and_then(Value::as_f64).unwrap_or(0.0);
        let reply = if ex.result.get("error").is_some() {
            format!(
                "No pude generar el resumen local: {}",
                ex.result["error"].as_str().unwrap_or("error desconocido")
            )
        } else {
            format!(
                "📊 Resumen operativo local (Tenant: {}):\n• Ventas acumuladas pagadas: ${} MXN en {} tickets (Ticket prom.: ${}).\n• Inventario activo: {} unidades distribuidas en {} registros.\n• Alertas: {} con stock bajo y {} transferencias en tránsito.",
                tenant_id,
                fmt_mx(g(v, "total")),
                fmt_mx(g(v, "paid")),
                fmt_mx(g(v, "ticketAvg")),
                fmt_mx(g(inv, "unidadesTotales")),
                fmt_mx(g(inv, "skus")),
                fmt_mx(g(inv, "alertasBajoStock")),
                fmt_mx(ex.result.get("transferenciasEnTransito").and_then(Value::as_f64).unwrap_or(0.0)),
            )
        };
        return offline_response(AssistantIntent::SalesReport, reply, ex.highlights, None, None);
    }

    // 2. Transferencias
    let parsed = parse_transfer_command(&lower);
    if parsed.is_some() || lower.contains("transfer") {
        let (qty, sku_query) = match parsed {
            Some((q, s)) => (q, s),
            None => {
                let stripped: Vec<&str> = text
                    .split_whitespace()
                    .filter(|w| !w.to_lowercase().starts_with("transfer"))
                    .collect();
                (1.0, stripped.join(" "))
            }
        };
        let ex = execute_tool(
            engine,
            tenant_id,
            warehouse_id,
            "prepararBorradorTransferencia",
            &json!({ "productoOSku": sku_query, "cantidad": qty }),
        );
        let ok = ex.result.get("ok").and_then(Value::as_bool).unwrap_or(false);
        let reply = if ok {
            format!(
                "He preparado el borrador para trasladar {} u. de {} desde {} hacia {}. Revisa la tarjeta inferior y presiona \"Confirmar Transferencia\" para aplicarlo.",
                fmt_mx(ex.result["cantidadSolicitada"].as_f64().unwrap_or(qty)),
                ex.result["producto"].as_str().unwrap_or(""),
                ex.result["origen"].as_str().unwrap_or(""),
                ex.result["destino"].as_str().unwrap_or(""),
            )
        } else {
            ex.result["error"].as_str().unwrap_or("No se pudo preparar la transferencia.").to_string()
        };
        return offline_response(AssistantIntent::TransferDraft, reply, ex.highlights, ex.pending_action, None);
    }

    // 3. Stock por defecto
    let clean = clean_stock_search(text);
    let ex = execute_tool(engine, tenant_id, warehouse_id, "consultarStockMultialmacen", &json!({ "busqueda": clean }));
    let regs = ex.result.get("registros").and_then(Value::as_array).cloned().unwrap_or_default();
    if regs.is_empty() {
        let names = ex
            .result
            .get("almacenesActivos")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|w| w["nombre"].as_str()).collect::<Vec<_>>().join(", "))
            .unwrap_or_default();
        let shown = if clean.is_empty() { text.to_string() } else { clean };
        return offline_response(
            AssistantIntent::StockQuery,
            format!("No encontré existencias registradas para \"{shown}\". Almacenes activos en este nodo: {names}."),
            ex.highlights,
            None,
            None,
        );
    }
    let lines = regs
        .iter()
        .take(5)
        .map(|r| {
            format!(
                "• [{}] {} ({}): {} disp. — ${}",
                r["almacen"].as_str().unwrap_or(""),
                r["producto"].as_str().unwrap_or(""),
                r["sku"].as_str().unwrap_or(""),
                fmt_mx(r["disponible"].as_f64().unwrap_or(0.0)),
                fmt_mx(r["precio"].as_f64().unwrap_or(0.0)),
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    offline_response(
        AssistantIntent::StockQuery,
        format!(
            "Existencias encontradas ({} u. disponibles en total):\n{}",
            fmt_mx(ex.result["totalUnidadesDisponibles"].as_f64().unwrap_or(0.0)),
            lines
        ),
        ex.highlights,
        None,
        None,
    )
}

// ───────────────────────── Proveedores cloud (REST) ─────────────────────────

struct RunCtx<'a> {
    engine: &'a DesktopEngine,
    tenant_id: String,
    warehouse_id: String,
    user_role: String,
    user_name: String,
    prompt_text: Option<String>,
    audio_base64: Option<String>,
    audio_mime: String,
}

fn warehouse_summary(engine: &DesktopEngine, tenant_id: &str) -> String {
    let Ok(conn) = engine.conn.lock() else { return String::new() };
    list_active_warehouses(&conn, tenant_id)
        .unwrap_or_default()
        .iter()
        .map(|w| format!("{} ({}, id={}, rol={})", w.code, w.name, w.id, w.role_type))
        .collect::<Vec<_>>()
        .join("; ")
}

fn trunc(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

async fn groq_whisper(
    client: &reqwest::Client,
    key: &str,
    audio_b64: &str,
    mime: &str,
) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_b64.trim())
        .map_err(|e| format!("Audio base64 inválido: {e}"))?;
    let ext = if mime.contains("ogg") {
        "ogg"
    } else if mime.contains("mp4") {
        "m4a"
    } else {
        "webm"
    };
    let ctype = if mime.is_empty() { "audio/webm" } else { mime };
    let boundary = format!("----omnicanal{}", uuid::Uuid::new_v4().simple());
    let mut body: Vec<u8> = Vec::new();
    for (k, v) in [
        ("model", "whisper-large-v3-turbo"),
        ("language", "es"),
        ("response_format", "json"),
    ] {
        body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n").as_bytes(),
        );
    }
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"voice-note.{ext}\"\r\nContent-Type: {ctype}\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let res = client
        .post(GROQ_WHISPER_URL)
        .bearer_auth(key)
        .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Groq Whisper: {e}"))?;
    let status = res.status();
    if !status.is_success() {
        let t = res.text().await.unwrap_or_default();
        return Err(format!("Groq Whisper HTTP {}: {}", status.as_u16(), trunc(&t, 160)));
    }
    let data: Value = res.json().await.map_err(|e| format!("Groq Whisper JSON: {e}"))?;
    Ok(data["text"].as_str().unwrap_or("").trim().to_string())
}

async fn run_groq(
    client: &reqwest::Client,
    key: &str,
    model_name: &str,
    ctx: &RunCtx<'_>,
) -> Result<OmniAssistantResponse, String> {
    let mut transcription: Option<String> = None;
    let mut effective = ctx.prompt_text.clone().unwrap_or_default().trim().to_string();
    if let Some(audio) = ctx.audio_base64.as_deref().filter(|a| !a.is_empty()) {
        let t = groq_whisper(client, key, audio, &ctx.audio_mime).await?;
        if effective.is_empty() {
            effective = if t.is_empty() { "Dame un resumen rápido del estado operativo.".into() } else { t.clone() };
        }
        transcription = Some(t);
    }

    let system_prompt = [
        "Eres OmniAsistente, el copiloto operativo de un sistema POS y ERP Multialmacén (Offline-First).".to_string(),
        format!(
            "Contexto actual de sesión: Tenant=\"{}\", Almacén Activo=\"{}\", Operador=\"{}\" (Rol=\"{}\").",
            ctx.tenant_id, ctx.warehouse_id, ctx.user_name, ctx.user_role
        ),
        format!("Almacenes registrados en el tenant: {}.", warehouse_summary(ctx.engine, &ctx.tenant_id)),
        "Reglas estrictas:".to_string(),
        "1. Usa siempre las herramientas provistas (consultarStockMultialmacen, buscarProductoOSku, prepararBorradorTransferencia, resumenVentasYReportes, consultarManualOperativo) para consultar datos reales de SQLite o del Manual de Usuario antes de responder.".to_string(),
        "2. Nunca inventes SKUs ni cantidades. Sé conciso, claro y orientado a operación rápida de mostrador o almacén (CEDIS).".to_string(),
    ]
    .join("\n");

    let model = if model_name.starts_with("gemini") || model_name.is_empty() {
        DEFAULT_GROQ_MODEL.to_string()
    } else {
        model_name.to_string()
    };
    let mut messages: Vec<Value> = vec![
        json!({ "role": "system", "content": system_prompt }),
        json!({ "role": "user", "content": if effective.is_empty() { "Hola, dame un resumen operativo.".to_string() } else { effective } }),
    ];
    let tools = groq_tools();
    let mut pending: Option<AssistantPendingAction> = None;
    let mut highlights: Option<Vec<Highlight>> = None;
    let mut intent = AssistantIntent::GeneralHelp;

    for _ in 0..3 {
        let res = client
            .post(GROQ_CHAT_URL)
            .bearer_auth(key)
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .json(&json!({
                "model": model, "messages": messages, "tools": tools,
                "tool_choice": "auto", "temperature": 0.15
            }))
            .send()
            .await
            .map_err(|e| format!("Groq Chat: {e}"))?;
        let status = res.status();
        if !status.is_success() {
            let t = res.text().await.unwrap_or_default();
            return Err(format!("Groq Chat HTTP {}: {}", status.as_u16(), trunc(&t, 180)));
        }
        let data: Value = res.json().await.map_err(|e| format!("Groq Chat JSON: {e}"))?;
        let choice = data["choices"][0]["message"].clone();
        if choice.is_null() {
            break;
        }
        let calls = choice["tool_calls"].as_array().cloned().unwrap_or_default();
        if calls.is_empty() {
            let content = choice["content"].as_str().unwrap_or("").trim().to_string();
            return Ok(OmniAssistantResponse {
                ok: true,
                mode: "groq".into(),
                transcription,
                reply: if content.is_empty() { "Operación procesada correctamente.".into() } else { content },
                intent,
                highlights,
                pending_action: pending,
            });
        }
        messages.push(choice);
        for tc in calls {
            let fn_name = tc["function"]["name"].as_str().unwrap_or("").to_string();
            let args: Value = tc["function"]["arguments"]
                .as_str()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_else(|| json!({}));
            if let Some(i) = intent_for_tool(&fn_name) {
                intent = i;
            }
            let ex = execute_tool(ctx.engine, &ctx.tenant_id, &ctx.warehouse_id, &fn_name, &args);
            if ex.pending_action.is_some() {
                pending = ex.pending_action;
            }
            if ex.highlights.is_some() {
                highlights = ex.highlights;
            }
            messages.push(json!({
                "role": "tool",
                "tool_call_id": tc["id"],
                "name": fn_name,
                "content": ex.result.to_string(),
            }));
        }
    }

    Ok(OmniAssistantResponse {
        ok: true,
        mode: "groq".into(),
        transcription,
        reply: "Se completó la consulta en Groq LPU. Revisa los indicadores adjuntos.".into(),
        intent,
        highlights,
        pending_action: pending,
    })
}

/// Extrae "[Transcripción]: ..." de la primera línea (función pura).
pub fn split_transcription(raw: &str) -> (Option<String>, String) {
    let first_line_end = raw.find('\n').unwrap_or(raw.len());
    let first = &raw[..first_line_end];
    let lower = first.to_lowercase();
    for tag in ["[transcripción]:", "[transcripcion]:"] {
        if lower.starts_with(tag) {
            let t = first[tag.len()..].trim().to_string();
            let rest = raw[first_line_end..].trim().to_string();
            return (Some(t), rest);
        }
    }
    (None, raw.trim().to_string())
}

async fn run_gemini(
    client: &reqwest::Client,
    key: &str,
    model_setting: &str,
    ctx: &RunCtx<'_>,
) -> Result<OmniAssistantResponse, String> {
    let model = if model_setting.starts_with("gemini") { model_setting } else { DEFAULT_GEMINI_MODEL };
    let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");

    let system_instruction = [
        "Eres OmniAsistente, el copiloto operativo multimodal de un sistema POS y ERP Multialmacén (Offline-First).".to_string(),
        format!(
            "Contexto actual de sesión: Tenant=\"{}\", Almacén Activo=\"{}\", Operador=\"{}\" (Rol=\"{}\").",
            ctx.tenant_id, ctx.warehouse_id, ctx.user_name, ctx.user_role
        ),
        format!("Almacenes registrados en el tenant: {}.", warehouse_summary(ctx.engine, &ctx.tenant_id)),
        "Reglas estrictas:".to_string(),
        "1. Si recibes un audio (nota de voz Push-to-Talk del operador), inicia tu respuesta incluyendo en la primera línea: \"[Transcripción]: <lo que dijo el usuario>\" y luego responde a su solicitud.".to_string(),
        "2. Usa siempre las herramientas provistas (consultarStockMultialmacen, buscarProductoOSku, prepararBorradorTransferencia, resumenVentasYReportes, consultarManualOperativo) para consultar datos reales de SQLite o del Manual de Usuario antes de responder.".to_string(),
        "3. Nunca inventes SKUs ni cantidades. Sé conciso, claro y orientado a operación rápida de mostrador o almacén (CEDIS).".to_string(),
    ]
    .join("\n");

    let prompt = ctx.prompt_text.clone().unwrap_or_default().trim().to_string();
    let mut user_parts: Vec<Value> = Vec::new();
    if let Some(audio) = ctx.audio_base64.as_deref().filter(|a| !a.is_empty()) {
        user_parts.push(json!({ "inlineData": { "mimeType": ctx.audio_mime, "data": audio } }));
        user_parts.push(json!({ "text": if prompt.is_empty() {
            "Escucha esta instrucción de voz del operador, transcríbela en la primera línea como \"[Transcripción]: ...\" y ejecuta la herramienta correspondiente.".to_string()
        } else { prompt } }));
    } else {
        user_parts.push(json!({ "text": if prompt.is_empty() {
            "Hola, dame un resumen rápido del estado operativo.".to_string()
        } else { prompt } }));
    }

    let mut contents: Vec<Value> = vec![json!({ "role": "user", "parts": user_parts })];
    let decls = gemini_function_declarations();
    let mut pending: Option<AssistantPendingAction> = None;
    let mut highlights: Option<Vec<Highlight>> = None;
    let mut intent = AssistantIntent::GeneralHelp;

    for _ in 0..3 {
        let res = client
            .post(&url)
            .header("x-goog-api-key", key)
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .json(&json!({
                "systemInstruction": { "parts": [{ "text": system_instruction }] },
                "contents": contents,
                "tools": [{ "functionDeclarations": decls }],
                "generationConfig": { "temperature": 0.15 }
            }))
            .send()
            .await
            .map_err(|e| format!("Gemini: {e}"))?;
        let status = res.status();
        if !status.is_success() {
            let t = res.text().await.unwrap_or_default();
            return Err(format!("Gemini HTTP {}: {}", status.as_u16(), trunc(&t, 180)));
        }
        let data: Value = res.json().await.map_err(|e| format!("Gemini JSON: {e}"))?;
        let cand_content = data["candidates"][0]["content"].clone();
        let parts = cand_content["parts"].as_array().cloned().unwrap_or_default();
        let calls: Vec<&Value> = parts.iter().filter(|p| p.get("functionCall").is_some()).collect();

        if calls.is_empty() {
            let raw: String = parts
                .iter()
                .filter_map(|p| p["text"].as_str())
                .collect::<Vec<_>>()
                .join("")
                .trim()
                .to_string();
            let (transcription, clean) = split_transcription(&raw);
            return Ok(OmniAssistantResponse {
                ok: true,
                mode: "gemini".into(),
                transcription,
                reply: if clean.is_empty() { "Operación procesada correctamente.".into() } else { clean },
                intent,
                highlights,
                pending_action: pending,
            });
        }

        contents.push(if cand_content.is_null() { json!({ "role": "model", "parts": parts }) } else { cand_content.clone() });

        let mut responses: Vec<Value> = Vec::new();
        for call in calls {
            let fc = &call["functionCall"];
            let fn_name = fc["name"].as_str().unwrap_or("").to_string();
            let args = if fc["args"].is_object() { fc["args"].clone() } else { json!({}) };
            if let Some(i) = intent_for_tool(&fn_name) {
                intent = i;
            }
            let ex = execute_tool(ctx.engine, &ctx.tenant_id, &ctx.warehouse_id, &fn_name, &args);
            if ex.pending_action.is_some() {
                pending = ex.pending_action;
            }
            if ex.highlights.is_some() {
                highlights = ex.highlights;
            }
            responses.push(json!({ "functionResponse": { "name": fn_name, "response": ex.result } }));
        }
        contents.push(json!({ "role": "user", "parts": responses }));
    }

    Ok(OmniAssistantResponse {
        ok: true,
        mode: "gemini".into(),
        transcription: None,
        reply: "Se completó la consulta de herramientas. Revisa los indicadores adjuntos.".into(),
        intent,
        highlights,
        pending_action: pending,
    })
}

// ───────────────────────── Orquestador ─────────────────────────

async fn run_omni_assistant(ctx: RunCtx<'_>) -> OmniAssistantResponse {
    let is_audio = ctx.audio_base64.as_deref().map(|a| !a.is_empty()).unwrap_or(false);
    let prompt = ctx.prompt_text.clone().unwrap_or_default();

    let (settings, gemini_key, groq_key) = {
        match ctx.engine.conn.lock() {
            Ok(conn) => {
                let s = read_tenant_settings(&conn, &ctx.tenant_id);
                let g = {
                    let d = setting_str(&s, "geminiApiKey");
                    if d.is_empty() { env_gemini_key() } else { d }
                };
                let q = {
                    let d = setting_str(&s, "groqApiKey");
                    if d.is_empty() { env_groq_key() } else { d }
                };
                (s, g, q)
            }
            Err(_) => (Map::new(), env_gemini_key(), env_groq_key()),
        }
    };

    let preferred = preferred_provider(&settings, &gemini_key, &groq_key);
    let model_setting = setting_str(&settings, "assistantModel");
    let offline = |note: Option<String>| {
        let mut r = run_offline_local(ctx.engine, &ctx.tenant_id, &ctx.warehouse_id, &prompt, is_audio);
        if let Some(n) = note {
            r.reply = format!("{}\n\n(Nota: Se respondió en modo Offline-First local debido a: {})", r.reply, n);
        }
        r
    };

    match choose_provider(&preferred, &gemini_key, &groq_key) {
        None => offline(None),
        Some(Provider::Groq) => {
            let model = if model_setting.is_empty() { DEFAULT_GROQ_MODEL } else { model_setting.as_str() };
            match run_groq(&ctx.engine.http_client, &groq_key, model, &ctx).await {
                Ok(r) => r,
                Err(e) => offline(Some(e)),
            }
        }
        Some(Provider::Gemini) => {
            match run_gemini(&ctx.engine.http_client, &gemini_key, &model_setting, &ctx).await {
                Ok(r) => r,
                Err(e) => offline(Some(e)),
            }
        }
    }
}

fn resolve_warehouse(requested: &Option<String>) -> String {
    requested
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main")
        .to_string()
}

pub async fn ask_text(
    engine: &DesktopEngine,
    input: &AskTextParams,
) -> Result<OmniAssistantResponse, DesktopError> {
    let sess = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    Ok(run_omni_assistant(RunCtx {
        engine,
        tenant_id,
        warehouse_id: resolve_warehouse(&input.warehouse_id),
        user_role: sess.role.clone(),
        user_name: if sess.display_name.trim().is_empty() { sess.username.clone() } else { sess.display_name.clone() },
        prompt_text: Some(input.text.clone()),
        audio_base64: None,
        audio_mime: "audio/webm".into(),
    })
    .await)
}

pub async fn ask_audio(
    engine: &DesktopEngine,
    input: &AskAudioParams,
) -> Result<OmniAssistantResponse, DesktopError> {
    let sess = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    Ok(run_omni_assistant(RunCtx {
        engine,
        tenant_id,
        warehouse_id: resolve_warehouse(&input.warehouse_id),
        user_role: sess.role.clone(),
        user_name: if sess.display_name.trim().is_empty() { sess.username.clone() } else { sess.display_name.clone() },
        prompt_text: input.prompt_text.clone(),
        audio_base64: if input.audio_base64.is_empty() { None } else { Some(input.audio_base64.clone()) },
        audio_mime: input
            .mime_type
            .clone()
            .filter(|m| !m.trim().is_empty())
            .unwrap_or_else(|| "audio/webm".into()),
    })
    .await)
}
