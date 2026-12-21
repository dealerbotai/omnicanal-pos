use crate::auth::{require_auth, require_permission, resolve_tenant_id, resolve_warehouse_id};
use crate::error::DesktopError;
use crate::DesktopEngine;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantContextResult {
    pub tenant_id: String,
    pub warehouse_id: String,
    pub role_type: String,
    pub company_name: String,
    pub logo_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemHealthResult {
    pub ok: bool,
    pub version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemHomeStats {
    pub products: i64,
    pub units: f64,
    pub low_stock: i64,
    pub sales_today: i64,
    pub sales_today_total: f64,
    pub pending_sync: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyDynamicConfig {
    pub tenant_id: String,
    pub company_name: String,
    pub legal_name: String,
    pub slogan: String,
    pub tax_id: String,
    pub logo_data_url: Option<String>,
    pub letterhead_header: String,
    pub letterhead_subheader: String,
    pub letterhead_footer: String,
    pub ticket_header_lines: Vec<String>,
    pub ticket_footer_notice: String,
    pub address_line_1: String,
    pub address_line_2: String,
    pub city_state: String,
    pub phone_primary: String,
    pub phone_secondary: String,
    pub email: String,
    pub website: String,
    pub min_size: i64,
    pub max_size: i64,
    pub allow_half_sizes: bool,
    pub size_presets: Value,
    pub colors_catalog: Value,
    pub dynamic_params: Value,
    pub updated_at: Option<String>,
}

fn default_size_presets() -> Value {
    json!([
        { "id": "preset-12-14", "label": "12-14 Infantil (4·4·4 = 12p)", "minSize": 12, "maxSize": 14, "allowHalfSizes": false, "defaultDistribution": { "12": 4, "13": 4, "14": 4 } },
        { "id": "preset-15-17", "label": "15-17 Infantil (4·4·4 = 12p)", "minSize": 15, "maxSize": 17, "allowHalfSizes": false, "defaultDistribution": { "15": 4, "16": 4, "17": 4 } },
        { "id": "preset-18-21", "label": "18-21 Joven (3·3·3·3 = 12p)", "minSize": 18, "maxSize": 21, "allowHalfSizes": false, "defaultDistribution": { "18": 3, "19": 3, "20": 3, "21": 3 } },
        { "id": "preset-22-26", "label": "22-26 Dama (2·3·3·2·2 = 12p)", "minSize": 22, "maxSize": 26, "allowHalfSizes": true, "defaultDistribution": { "22": 2, "23": 3, "24": 3, "25": 2, "26": 2 } },
        { "id": "preset-25-29", "label": "25-29 Caballero (2·3·3·2·2 = 12p)", "minSize": 25, "maxSize": 29, "allowHalfSizes": true, "defaultDistribution": { "25": 2, "26": 3, "27": 3, "28": 2, "29": 2 } }
    ])
}

fn default_colors_catalog() -> Value {
    json!([
        { "id": "col-01", "code": "NEG", "name": "Negro Clásico", "hex": "#1e293b", "category": "Básicos", "isActive": true },
        { "id": "col-02", "code": "BLN", "name": "Blanco Nieve", "hex": "#f8fafc", "category": "Básicos", "isActive": true },
        { "id": "col-03", "code": "AZT-NEG", "name": "Azteca / Negro", "hex": "#334155", "category": "Huarache / Telar", "isActive": true },
        { "id": "col-04", "code": "AZT-SHE", "name": "Azteca / Shedron Naranja", "hex": "#c2410c", "category": "Huarache / Telar", "isActive": true },
        { "id": "col-05", "code": "MAL-PAS", "name": "Charol Malteada / Rosa Pastel", "hex": "#f472b6", "category": "Infantil Niña", "isActive": true },
        { "id": "col-06", "code": "SPD-AZU", "name": "Tira Lona / Spiderman Azul-Rojo", "hex": "#1d4ed8", "category": "Infantil Niño", "isActive": true },
        { "id": "col-07", "code": "MIEL", "name": "Miel / Vaqueta Natural", "hex": "#d97706", "category": "Pieles", "isActive": true },
        { "id": "col-08", "code": "CAFE", "name": "Café Chocolate", "hex": "#78350f", "category": "Pieles", "isActive": true },
        { "id": "col-09", "code": "MAR", "name": "Azul Marino", "hex": "#1e3a8a", "category": "Básicos", "isActive": true },
        { "id": "col-10", "code": "ORO", "name": "Gliter Oro / Champagne", "hex": "#eab308", "category": "Dama / Fiesta", "isActive": true }
    ])
}

fn default_dynamic_params() -> Value {
    json!([
        { "key": "iva_tasa_general", "label": "Tasa de IVA General (%)", "value": "16", "unit": "%", "category": "fiscal", "description": "Impuesto al Valor Agregado aplicado en compras y tickets gravados" },
        { "key": "moneda_base", "label": "Moneda Base de Operación", "value": "MXN", "unit": "ISO", "category": "fiscal", "description": "Divisa para POS, órdenes de compra y reportes" },
        { "key": "pares_por_caja_estandar", "label": "Pares por Caja / Lote Estándar", "value": "12", "unit": "pares", "category": "produccion", "description": "Cantidad predeterminada de pares por lote en Planta y Compras" },
        { "key": "capacidad_planta_semanal", "label": "Capacidad Instalada de Planta por Semana", "value": "1200", "unit": "pares/sem", "category": "produccion", "description": "Meta de producción semanal para cálculo de ocupación en Planta" },
        { "key": "descuento_mayorista_default", "label": "Descuento Predeterminado Mayorista", "value": "10", "unit": "%", "category": "comercial", "description": "Porcentaje sugerido al seleccionar un cliente mayorista en mostrador" },
        { "key": "dias_tolerancia_cambios", "label": "Plazo para Cambios y Garantías en Ticket", "value": "30", "unit": "días", "category": "operacion", "description": "Días impresos en la cláusula de garantía del ticket térmico" },
        { "key": "tolerancia_retardo_checador", "label": "Tolerancia de Entrada en Checador LFT", "value": "10", "unit": "minutos", "category": "rrhh", "description": "Minutos de tolerancia antes de marcar retardo en asistencia biométrica" },
        { "key": "prima_vacacional_lft", "label": "Prima Vacacional LFT", "value": "25", "unit": "%", "category": "rrhh", "description": "Porcentaje mínimo de prima vacacional conforme a la LFT" }
    ])
}

fn parse_tenant_settings(conn: &Connection, tenant_id: &str) -> Result<(Option<(String, String)>, Map<String, Value>), DesktopError> {
    let row: Option<(String, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT name, settings, updated_at FROM tenants WHERE id = ?1 LIMIT 1",
            params![tenant_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    let Some((t_name, raw_settings, t_updated)) = row else {
        return Ok((None, Map::new()));
    };
    let mut map = Map::new();
    if let Some(s) = raw_settings {
        if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&s) {
            map = obj;
        }
    }
    Ok((Some((t_name, t_updated.unwrap_or_default())), map))
}

pub fn load_company_config_conn(conn: &Connection, tenant_id: &str) -> Result<CompanyDynamicConfig, DesktopError> {
    let (tenant_meta, settings) = parse_tenant_settings(conn, tenant_id)?;
    let raw_cfg = settings
        .get("companyConfig")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let default_name = tenant_meta
        .as_ref()
        .map(|(n, _)| n.clone())
        .unwrap_or_else(|| {
            if tenant_id == "eskinboots" {
                "Zapatería La Vencedora · EskinBoots".to_string()
            } else {
                tenant_id.to_string()
            }
        });
    let str_or = |key: &str, fb: String| -> String {
        raw_cfg
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or(fb)
    };
    let ticket_lines = raw_cfg
        .get("ticketHeaderLines")
        .and_then(|v| v.as_array())
        .filter(|arr| !arr.is_empty())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect::<Vec<_>>()
        })
        .unwrap_or_else(|| {
            vec![
                default_name.clone(),
                "R.F.C. VEN260317AB9 · Régimen General de Ley".into(),
                "Sucursal Principal · Tel. (477) 762 51 30".into(),
                "León, Guanajuato · México".into(),
            ]
        });

    let company_name = str_or("companyName", default_name.clone());
    Ok(CompanyDynamicConfig {
        tenant_id: tenant_id.to_string(),
        company_name: company_name.clone(),
        legal_name: str_or("legalName", format!("{default_name} S.A. de C.V.")),
        slogan: str_or("slogan", "Vence y Convence · Garantía, Comodidad y Calidad".into()),
        tax_id: str_or("taxId", "VEN260317AB9".into()),
        logo_data_url: raw_cfg.get("logoDataUrl").and_then(|v| v.as_str()).map(str::to_string),
        letterhead_header: str_or(
            "letterheadHeader",
            "ZAPATERÍA LA VENCEDORA — FÁBRICA, DISTRIBUCIÓN MAYORISTA Y PUNTO DE VENTA OMNICANAL".into(),
        ),
        letterhead_subheader: str_or(
            "letterheadSubheader",
            "Av. María Morelos y Pavón No. 92, Teziutlán, Pue. · Planta León: Nevado de Toluca 414, Col. Piletas, León, Gto.".into(),
        ),
        letterhead_footer: str_or(
            "letterheadFooter",
            "Favor de verificar corridas, estilos y colores al recibir su mercancía. Documentación oficial generada por Omnicanal ERP.".into(),
        ),
        ticket_header_lines: ticket_lines,
        ticket_footer_notice: str_or(
            "ticketFooterNotice",
            "¡Gracias por su compra! Conserve este ticket para cambios o garantías dentro de los primeros 30 días presentando el calzado sin uso y en su caja original.".into(),
        ),
        address_line_1: str_or("addressLine1", "Nevado de Toluca 414, Col. Piletas".into()),
        address_line_2: str_or("addressLine2", "Avenida María Morelos y Pavón No. 92, Barrio de Ahuateno".into()),
        city_state: str_or("cityState", "León, Gto. / Teziutlán, Pue.".into()),
        phone_primary: str_or("phonePrimary", "(477) 762 51 30".into()),
        phone_secondary: str_or("phoneSecondary", "(231) 312 13 64".into()),
        email: str_or("email", "lavencedora_compras@hotmail.com".into()),
        website: str_or("website", "www.omnicanal-calzado.mx".into()),
        min_size: raw_cfg.get("minSize").and_then(|v| v.as_i64()).unwrap_or(10),
        max_size: raw_cfg.get("maxSize").and_then(|v| v.as_i64()).unwrap_or(32),
        allow_half_sizes: raw_cfg.get("allowHalfSizes").and_then(|v| v.as_bool()).unwrap_or(true),
        size_presets: raw_cfg
            .get("sizePresets")
            .filter(|v| v.as_array().map(|a| !a.is_empty()).unwrap_or(false))
            .cloned()
            .unwrap_or_else(default_size_presets),
        colors_catalog: raw_cfg
            .get("colorsCatalog")
            .filter(|v| v.as_array().map(|a| !a.is_empty()).unwrap_or(false))
            .cloned()
            .unwrap_or_else(default_colors_catalog),
        dynamic_params: raw_cfg
            .get("dynamicParams")
            .filter(|v| v.as_array().map(|a| !a.is_empty()).unwrap_or(false))
            .cloned()
            .unwrap_or_else(default_dynamic_params),
        updated_at: raw_cfg
            .get("updatedAt")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .or_else(|| tenant_meta.map(|(_, u)| u).filter(|u| !u.is_empty())),
    })
}

pub fn get_tenant_context(engine: &DesktopEngine) -> Result<TenantContextResult, DesktopError> {
    let tenant_id = resolve_tenant_id(engine, None)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, Some("main"))?;
    let cfg = load_company_config_conn(&conn, &tenant_id)?;
    Ok(TenantContextResult {
        tenant_id,
        warehouse_id,
        role_type: "mixed".into(),
        company_name: cfg.company_name,
        logo_data_url: cfg.logo_data_url,
    })
}

pub fn health() -> SystemHealthResult {
    SystemHealthResult {
        ok: true,
        version: "0.4.1-tauri-rust".into(),
    }
}

pub fn get_stats(engine: &DesktopEngine, requested_tenant: Option<&str>) -> Result<SystemHomeStats, DesktopError> {
    let _ = require_permission(engine, "home.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let products: i64 = conn.query_row(
        "SELECT COUNT(*) FROM products WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let units: f64 = conn.query_row(
        "SELECT IFNULL(SUM(quantity_on_hand), 0) FROM inventory WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let low_stock: i64 = conn.query_row(
        "SELECT COUNT(*) FROM inventory WHERE tenant_id = ?1 AND min_stock > 0 AND quantity_available <= min_stock",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let (sales_today, sales_today_total): (i64, f64) = conn.query_row(
        "SELECT COUNT(*), IFNULL(SUM(total_amount), 0) FROM sales WHERE tenant_id = ?1 AND status = 'paid' AND date(sold_at) = date('now','utc')",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let pending_sync: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sync_queue WHERE tenant_id = ?1 AND status IN ('pending','failed')",
        params![tenant_id],
        |r| r.get(0),
    )?;

    Ok(SystemHomeStats {
        products,
        units,
        low_stock,
        sales_today,
        sales_today_total,
        pending_sync,
    })
}

pub fn get_company_config(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<CompanyDynamicConfig, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    load_company_config_conn(&conn, &tenant_id)
}

pub fn save_company_config(
    engine: &DesktopEngine,
    patch: Value,
) -> Result<CompanyDynamicConfig, DesktopError> {
    let _ = require_permission(engine, "config.view")?;
    let requested = patch.get("tenantId").and_then(|v| v.as_str());
    let tenant_id = resolve_tenant_id(engine, requested)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let (tenant_meta, mut settings) = parse_tenant_settings(&conn, &tenant_id)?;
    let current = load_company_config_conn(&conn, &tenant_id)?;
    let mut merged = serde_json::to_value(&current)?;
    if let (Some(dst), Some(src)) = (merged.as_object_mut(), patch.as_object()) {
        for (k, v) in src {
            dst.insert(k.clone(), v.clone());
        }
        let min_s = dst
            .get("minSize")
            .and_then(|v| v.as_i64())
            .unwrap_or(current.min_size)
            .clamp(1, 50);
        let max_s = dst
            .get("maxSize")
            .and_then(|v| v.as_i64())
            .unwrap_or(current.max_size)
            .clamp(min_s, 60);
        dst.insert("minSize".into(), json!(min_s));
        dst.insert("maxSize".into(), json!(max_s));
        dst.insert("tenantId".into(), json!(tenant_id));
        dst.insert("updatedAt".into(), json!(Utc::now().to_rfc3339()));
    }

    let next_company_name = merged
        .get("companyName")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&current.company_name)
        .to_string();

    settings.insert("companyConfig".into(), merged);
    if tenant_meta.is_some() {
        let settings_json = serde_json::to_string(&settings)?;
        conn.execute(
            "UPDATE tenants SET name = COALESCE(?1, name), settings = ?2, updated_at = datetime('now','utc') WHERE id = ?3",
            params![next_company_name, settings_json, tenant_id],
        )?;
    }

    load_company_config_conn(&conn, &tenant_id)
}
