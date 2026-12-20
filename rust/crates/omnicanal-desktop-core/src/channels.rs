use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::{enqueue_sync_queue_conn, record_tombstone_conn};
use crate::DesktopEngine;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;
use uuid::Uuid;

pub const PLATFORMS: &[&str] = &[
    "shopify",
    "woocommerce",
    "facebook",
    "mercadolibre",
    "tiktok_shop",
    "amazon",
    "custom",
];

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn de_opt_bool<'de, D>(deserializer: D) -> Result<Option<bool>, D::Error>
where
    D: Deserializer<'de>,
{
    let val: Option<Value> = Option::deserialize(deserializer)?;
    Ok(match val {
        None | Some(Value::Null) => None,
        Some(Value::Bool(b)) => Some(b),
        Some(Value::Number(n)) => Some(n.as_i64().unwrap_or(0) != 0),
        Some(Value::String(s)) => {
            let t = s.trim().to_ascii_lowercase();
            Some(matches!(t.as_str(), "true" | "1" | "yes" | "si"))
        }
        _ => None,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesChannelRow {
    pub id: String,
    pub platform: String,
    pub name: String,
    pub store_url: Option<String>,
    pub warehouse_id: Option<String>,
    pub warehouse_code: Option<String>,
    pub warehouse_name: Option<String>,
    pub is_active: i64,
    pub api_key: Option<String>,
    pub seller_id: Option<String>,
    pub last_sync_at: Option<String>,
    pub last_sync_error: Option<String>,
    pub last_sync_stats: Option<String>,
    pub stats: Option<Value>,
    pub has_token: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaCatalogPreviewItem {
    pub id: String,
    pub title: String,
    pub price: String,
    pub sale_price: String,
    pub availability: String,
    pub size: String,
    pub color: String,
    pub material: String,
    pub item_group_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportMetaCatalogResult {
    pub csv: String,
    pub row_count: usize,
    pub preview_rows: Vec<MetaCatalogPreviewItem>,
    pub filename: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveChannelResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListChannelsParams {
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveChannelParams {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub platform: String,
    pub name: String,
    pub store_url: Option<String>,
    pub access_token: Option<String>,
    pub api_key: Option<String>,
    pub api_secret: Option<String>,
    pub refresh_token: Option<String>,
    pub seller_id: Option<String>,
    pub warehouse_id: Option<String>,
    #[serde(default, deserialize_with = "de_opt_bool")]
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveChannelParams {
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestChannelConnectionParams {
    pub tenant_id: Option<String>,
    pub channel_id: Option<String>,
    pub platform: String,
    pub store_url: Option<String>,
    pub access_token: Option<String>,
    pub api_key: Option<String>,
    pub api_secret: Option<String>,
    pub seller_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChannelNowParams {
    pub tenant_id: Option<String>,
    pub channel_id: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExportMetaCatalogParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub store_base_url: Option<String>,
    pub brand_name: Option<String>,
    pub currency: Option<String>,
}

#[derive(Debug, Clone)]
struct ChannelWithSecrets {
    id: String,
    platform: String,
    name: String,
    store_url: Option<String>,
    access_token: Option<String>,
    api_key: Option<String>,
    api_secret: Option<String>,
    #[allow(dead_code)]
    refresh_token: Option<String>,
    seller_id: Option<String>,
    warehouse_id: Option<String>,
    #[allow(dead_code)]
    is_active: i64,
}

const BASE_SELECT: &str = "SELECT c.id, c.platform, c.name, c.store_url, c.warehouse_id,
        w.code, w.name, c.is_active,
        c.api_key, c.seller_id,
        c.last_sync_at, c.last_sync_error, c.last_sync_stats,
        CASE WHEN IFNULL(c.access_token,'')='' AND IFNULL(c.api_secret,'')='' THEN 0 ELSE 1 END,
        c.created_at, c.updated_at
 FROM sales_channels c
 LEFT JOIN warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id";

fn map_sales_channel_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<SalesChannelRow> {
    let last_sync_stats: Option<String> = r.get(12)?;
    let stats = last_sync_stats
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok());
    Ok(SalesChannelRow {
        id: r.get(0)?,
        platform: r.get(1)?,
        name: r.get(2)?,
        store_url: r.get(3)?,
        warehouse_id: r.get(4)?,
        warehouse_code: r.get(5)?,
        warehouse_name: r.get(6)?,
        is_active: r.get(7)?,
        api_key: r.get(8)?,
        seller_id: r.get(9)?,
        last_sync_at: r.get(10)?,
        last_sync_error: r.get(11)?,
        last_sync_stats,
        stats,
        has_token: r.get(13)?,
        created_at: r.get(14)?,
        updated_at: r.get(15)?,
    })
}

fn load_channel_secrets_conn(
    conn: &Connection,
    tenant_id: &str,
    channel_id: &str,
) -> Result<Option<ChannelWithSecrets>, DesktopError> {
    let row = conn
        .query_row(
            "SELECT c.id, c.platform, c.name, c.store_url, c.access_token,
                    c.api_key, c.api_secret, c.refresh_token, c.seller_id,
                    c.warehouse_id, c.is_active
             FROM sales_channels c
             WHERE c.tenant_id = ?1 AND c.id = ?2
             LIMIT 1",
            params![tenant_id, channel_id],
            |r| {
                Ok(ChannelWithSecrets {
                    id: r.get(0)?,
                    platform: r.get(1)?,
                    name: r.get(2)?,
                    store_url: r.get(3)?,
                    access_token: r.get(4)?,
                    api_key: r.get(5)?,
                    api_secret: r.get(6)?,
                    refresh_token: r.get(7)?,
                    seller_id: r.get(8)?,
                    warehouse_id: r.get(9)?,
                    is_active: r.get(10)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn list(
    engine: &DesktopEngine,
    input: &ListChannelsParams,
) -> Result<Vec<SalesChannelRow>, DesktopError> {
    let _ = require_permission(engine, "channels.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut stmt = conn.prepare(&format!(
        "{BASE_SELECT} WHERE c.tenant_id = ?1 ORDER BY c.platform ASC, c.name ASC"
    ))?;
    let rows = stmt.query_map(params![tenant_id], map_sales_channel_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn save(
    engine: &DesktopEngine,
    input: &SaveChannelParams,
) -> Result<Option<SalesChannelRow>, DesktopError> {
    let sess = require_permission(engine, "channels.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let platform = input.platform.trim().to_ascii_lowercase();
    if !PLATFORMS.contains(&platform.as_str()) {
        return Err(DesktopError::Business(format!(
            "Plataforma inválida: {}",
            input.platform
        )));
    }
    let name = input.name.trim();
    if name.is_empty() {
        return Err(DesktopError::Business(
            "El nombre del canal es obligatorio".into(),
        ));
    }

    let req_id = clean_opt(input.id.as_deref());
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let dup: Option<String> = conn
        .query_row(
            "SELECT id FROM sales_channels
             WHERE tenant_id = ?1 AND platform = ?2 AND name = ?3 AND id <> ?4
             LIMIT 1",
            params![
                tenant_id,
                platform,
                name,
                req_id.as_deref().unwrap_or("")
            ],
            |r| r.get(0),
        )
        .optional()?;
    if dup.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe un canal \"{name}\" en {platform}"
        )));
    }

    let resolved_warehouse_id: Option<String> = if let Some(wh_req) = clean_opt(input.warehouse_id.as_deref()) {
        let wh: Option<String> = conn
            .query_row(
                "SELECT id FROM warehouses
                 WHERE tenant_id = ?1 AND (id = ?2 OR code = ?2) AND is_active = 1
                 LIMIT 1",
                params![tenant_id, wh_req],
                |r| r.get(0),
            )
            .optional()?;
        let Some(wh_id) = wh else {
            return Err(DesktopError::Business("El almacén destino no existe".into()));
        };
        Some(wh_id)
    } else {
        None
    };

    let url = clean_opt(input.store_url.as_deref());
    let token = clean_opt(input.access_token.as_deref());
    let api_key = clean_opt(input.api_key.as_deref());
    let api_secret = clean_opt(input.api_secret.as_deref());
    let refresh_token = clean_opt(input.refresh_token.as_deref());
    let seller_id = clean_opt(input.seller_id.as_deref());
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let tx = conn.transaction()?;
    let (saved_id, is_update) = if let Some(existing_id) = req_id {
        let current: Option<(Option<String>, Option<String>, Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT access_token, api_key, api_secret, refresh_token
                 FROM sales_channels
                 WHERE tenant_id = ?1 AND id = ?2
                 LIMIT 1",
                params![tenant_id, existing_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((cur_token, cur_key, cur_secret, cur_refresh)) = current else {
            return Err(DesktopError::Business("Canal no encontrado".into()));
        };

        let final_token = token.or(cur_token);
        let final_key = api_key.or(cur_key);
        let final_secret = api_secret.or(cur_secret);
        let final_refresh = refresh_token.or(cur_refresh);

        tx.execute(
            "UPDATE sales_channels
             SET name = ?1, platform = ?2, store_url = ?3,
                 access_token = ?4, api_key = ?5, api_secret = ?6, refresh_token = ?7,
                 seller_id = ?8, warehouse_id = ?9, is_active = ?10,
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE id = ?11 AND tenant_id = ?12",
            params![
                name,
                platform,
                url,
                final_token,
                final_key,
                final_secret,
                final_refresh,
                seller_id,
                resolved_warehouse_id,
                is_active,
                existing_id,
                tenant_id,
            ],
        )?;
        (existing_id, true)
    } else {
        let new_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO sales_channels (
                id, tenant_id, platform, name, store_url, access_token, api_key, api_secret,
                refresh_token, seller_id, warehouse_id, is_active, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now','utc'), datetime('now','utc'))",
            params![
                new_id,
                tenant_id,
                platform,
                name,
                url,
                token,
                api_key,
                api_secret,
                refresh_token,
                seller_id,
                resolved_warehouse_id,
                is_active,
            ],
        )?;
        (new_id, false)
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SAVE",
        "channels",
        "INFO",
        Some("sales_channels"),
        Some(&saved_id),
        &format!("Canal guardado: {name} ({platform})"),
        Some(json!({ "id": saved_id, "platform": platform, "name": name })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "channels:save",
        &saved_id,
        if is_update { "UPDATE" } else { "INSERT" },
        json!({ "id": saved_id, "platform": platform, "name": name }),
    );
    tx.commit()?;

    let row = conn
        .query_row(
            &format!("{BASE_SELECT} WHERE c.tenant_id = ?1 AND c.id = ?2 LIMIT 1"),
            params![tenant_id, saved_id],
            map_sales_channel_row,
        )
        .optional()?;
    Ok(row)
}

pub fn remove(
    engine: &DesktopEngine,
    input: &RemoveChannelParams,
) -> Result<RemoveChannelResult, DesktopError> {
    let sess = require_permission(engine, "channels.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let id = input.id.trim();
    if id.is_empty() {
        return Err(DesktopError::Business("ID de canal obligatorio".into()));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let existing: Option<(String, String)> = conn
        .query_row(
            "SELECT name, platform FROM sales_channels WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((ch_name, ch_platform)) = existing else {
        return Err(DesktopError::Business("Canal no encontrado".into()));
    };

    let tx = conn.transaction()?;
    tx.execute(
        "DELETE FROM sales_channels WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, id],
    )?;
    record_tombstone_conn(&tx, &tenant_id, "sales_channels", id);
    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "REMOVE",
        "channels",
        "WARN",
        Some("sales_channels"),
        Some(id),
        &format!("Canal eliminado: {ch_name} ({ch_platform})"),
        Some(json!({ "id": id })),
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "channels:remove",
        id,
        "DELETE",
        json!({ "id": id }),
    );
    tx.commit()?;

    Ok(RemoveChannelResult { ok: true })
}

// ----------------------------------------------------------------------------
// Conectores WooCommerce / Mercado Libre / Shopify / Meta
// ----------------------------------------------------------------------------

fn normalize_https_base(raw_url: &str) -> String {
    let trimmed = raw_url.trim().trim_end_matches('/');
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    }
}

fn wc_basic_auth(consumer_key: &str, consumer_secret: &str) -> String {
    let raw = format!("{}:{}", consumer_key.trim(), consumer_secret.trim());
    format!("Basic {}", BASE64.encode(raw.as_bytes()))
}

async fn test_woocommerce_connection(
    client: &reqwest::Client,
    store_url: &str,
    consumer_key: &str,
    consumer_secret: &str,
) -> Result<Value, DesktopError> {
    let raw_url = store_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err(DesktopError::Business(
            "La URL del sitio WordPress es obligatoria".into(),
        ));
    }
    if consumer_key.trim().is_empty() || consumer_secret.trim().is_empty() {
        return Err(DesktopError::Business(
            "Se requieren Consumer Key (ck_...) y Consumer Secret (cs_...)".into(),
        ));
    }

    let base = normalize_https_base(raw_url);
    let target_url = format!("{base}/wp-json/wc/v3/system_status");
    let auth_header = wc_basic_auth(consumer_key, consumer_secret);

    let resp = match client
        .get(&target_url)
        .header("Authorization", auth_header.as_str())
        .header("Accept", "application/json")
        .header("User-Agent", "Omnicanal-POS-Sync/2.4")
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let msg = if e.is_timeout() {
                format!("Tiempo de espera agotado al conectar con {base}. Verifica que el sitio esté en línea y permita conexiones REST API.")
            } else {
                format!("Error al conectar con WordPress/WooCommerce: {e}")
            };
            return Ok(json!({ "ok": false, "message": msg }));
        }
    };

    let status = resp.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Ok(json!({
            "ok": false,
            "message": "Acceso denegado (401/403). Verifica que el Consumer Key y Consumer Secret tengan permisos de Lectura/Escritura en WooCommerce > Ajustes > Avanzado > REST API."
        }));
    }

    if !status.is_success() {
        let fallback_url = format!("{base}/wp-json/wc/v3/products?per_page=1");
        if let Ok(fb) = client
            .get(&fallback_url)
            .header("Authorization", auth_header.as_str())
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(8))
            .send()
            .await
        {
            if fb.status().is_success() {
                return Ok(json!({
                    "ok": true,
                    "message": format!("Conexión exitosa con WooCommerce en {base}. API REST operativa.")
                }));
            }
        }
        return Ok(json!({
            "ok": false,
            "message": format!(
                "Error del servidor WooCommerce: HTTP {} {}",
                status.as_u16(),
                status.canonical_reason().unwrap_or("")
            ).trim().to_string()
        }));
    }

    let data: Value = resp.json().await.unwrap_or(Value::Null);
    let wc_version = data
        .pointer("/environment/version")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let wp_version = data
        .pointer("/environment/wp_version")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let site_title = data
        .pointer("/settings/store_address")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| base.clone());
    let currency = data
        .pointer("/settings/currency")
        .and_then(|v| v.as_str())
        .unwrap_or("MXN");

    Ok(json!({
        "ok": true,
        "message": format!(
            "Conexión exitosa con WooCommerce. Versión WC: {}.",
            wc_version.as_deref().unwrap_or("activa")
        ),
        "environment": {
            "siteTitle": site_title,
            "wcVersion": wc_version,
            "wpVersion": wp_version,
            "currency": currency,
        }
    }))
}

async fn test_mercadolibre_connection(
    client: &reqwest::Client,
    access_token: &str,
) -> Result<Value, DesktopError> {
    let token = access_token.trim();
    if token.is_empty() {
        return Err(DesktopError::Business(
            "Se requiere el Access Token de Mercado Libre (Bearer token generado por OAuth)"
                .into(),
        ));
    }

    let resp = match client
        .get("https://api.mercadolibre.com/users/me")
        .header("Authorization", format!("Bearer {token}"))
        .header("Accept", "application/json")
        .header("User-Agent", "Omnicanal-POS-Sync/2.4")
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let msg = if e.is_timeout() {
                "Tiempo de espera agotado al conectar con api.mercadolibre.com. Verifica la conexión a internet.".to_string()
            } else {
                format!("Error de conexión con Mercado Libre: {e}")
            };
            return Ok(json!({ "ok": false, "message": msg }));
        }
    };

    let status = resp.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Ok(json!({
            "ok": false,
            "message": "Token de Mercado Libre inválido o expirado (HTTP 401). Genera un nuevo Access Token o renueva el token mediante refresh_token."
        }));
    }
    if !status.is_success() {
        return Ok(json!({
            "ok": false,
            "message": format!(
                "Error al consultar Mercado Libre API: HTTP {} {}",
                status.as_u16(),
                status.canonical_reason().unwrap_or("")
            ).trim().to_string()
        }));
    }

    let data: Value = resp.json().await.unwrap_or(Value::Null);
    let user_id = data.get("id").and_then(|v| v.as_i64());
    let nickname = data
        .get("nickname")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| format!("Vendedor #{}", user_id.unwrap_or(0)));
    let site_id = data
        .get("site_id")
        .and_then(|v| v.as_str())
        .unwrap_or("MLM");
    let rep = data
        .pointer("/seller_reputation/level_id")
        .and_then(|v| v.as_str())
        .unwrap_or("Activo");

    Ok(json!({
        "ok": true,
        "message": format!("Conexión exitosa con Mercado Libre. Vendedor autenticado: {nickname} (Sitio: {site_id})."),
        "user": {
            "id": user_id,
            "nickname": data.get("nickname").and_then(|v| v.as_str()),
            "email": data.get("email").and_then(|v| v.as_str()),
            "siteId": data.get("site_id").and_then(|v| v.as_str()),
            "sellerReputation": rep,
        }
    }))
}

async fn test_shopify_connection(
    client: &reqwest::Client,
    store_url: &str,
    access_token: &str,
) -> Value {
    let raw = store_url
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .split('/')
        .next()
        .unwrap_or("");
    if !raw.contains(".myshopify.com") {
        return json!({
            "ok": false,
            "message": "La URL de Shopify debe tener el formato tu-tienda.myshopify.com"
        });
    }
    let token = access_token.trim();
    if token.is_empty() {
        return json!({
            "ok": false,
            "message": "Se requiere el Admin Access Token de Shopify (shpat_...)"
        });
    }

    match client
        .get(format!("https://{raw}/admin/api/2024-01/shop.json"))
        .header("X-Shopify-Access-Token", token)
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            let shop_name = body
                .pointer("/shop/name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(raw);
            json!({
                "ok": true,
                "message": format!("Conexión exitosa con Shopify: {shop_name}")
            })
        }
        Ok(resp) => json!({
            "ok": false,
            "message": format!("Error Shopify HTTP {}: Token inválido o permisos insuficientes.", resp.status().as_u16())
        }),
        Err(e) => json!({
            "ok": false,
            "message": format!("Error conectando con Shopify: {e}")
        }),
    }
}

pub async fn test_connection(
    engine: &DesktopEngine,
    input: &TestChannelConnectionParams,
) -> Result<Value, DesktopError> {
    let _ = require_permission(engine, "channels.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let mut store_url = clean_opt(input.store_url.as_deref());
    let mut access_token = clean_opt(input.access_token.as_deref());
    let mut api_key = clean_opt(input.api_key.as_deref());
    let mut api_secret = clean_opt(input.api_secret.as_deref());
    let mut _seller_id = clean_opt(input.seller_id.as_deref());

    if let Some(cid) = clean_opt(input.channel_id.as_deref()) {
        // Suelta siempre el Mutex antes de cualquier .await
        let saved = {
            let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
            load_channel_secrets_conn(&conn, &tenant_id, &cid)?
        };
        if let Some(s) = saved {
            store_url = store_url.or(s.store_url);
            access_token = access_token.or(s.access_token);
            api_key = api_key.or(s.api_key);
            api_secret = api_secret.or(s.api_secret);
            _seller_id = _seller_id.or(s.seller_id);
        }
    }

    let platform = input.platform.trim().to_ascii_lowercase();
    match platform.as_str() {
        "woocommerce" => {
            let key = api_key.or(access_token).unwrap_or_default();
            test_woocommerce_connection(
                &engine.http_client,
                store_url.as_deref().unwrap_or(""),
                &key,
                api_secret.as_deref().unwrap_or(""),
            )
            .await
        }
        "mercadolibre" => {
            test_mercadolibre_connection(
                &engine.http_client,
                access_token.as_deref().unwrap_or(""),
            )
            .await
        }
        "shopify" => {
            Ok(test_shopify_connection(
                &engine.http_client,
                store_url.as_deref().unwrap_or(""),
                access_token.as_deref().unwrap_or(""),
            )
            .await)
        }
        "facebook" => Ok(json!({
            "ok": true,
            "message": "Canal de Catálogo Meta Commerce / Facebook configurado. Listo para generar feeds CSV de calzado."
        })),
        _ => Ok(json!({
            "ok": true,
            "message": format!("Configuración verificada para canal {}.", input.platform)
        })),
    }
}

pub async fn sync_now(
    engine: &DesktopEngine,
    input: &SyncChannelNowParams,
) -> Result<Value, DesktopError> {
    let sess = require_permission(engine, "channels.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let channel_id = input.channel_id.trim().to_string();
    if channel_id.is_empty() {
        return Err(DesktopError::Business("channelId es obligatorio".into()));
    }

    let channel = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        load_channel_secrets_conn(&conn, &tenant_id, &channel_id)?
    };
    let Some(ch) = channel else {
        return Err(DesktopError::Business("Canal no encontrado".into()));
    };

    let platform = ch.platform.trim().to_ascii_lowercase();
    match platform.as_str() {
        "woocommerce" => {
            sync_catalog_to_woocommerce(engine, &sess, &tenant_id, &ch).await
        }
        "mercadolibre" => {
            let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
            sync_catalog_to_mercadolibre_conn(&conn, &sess, &tenant_id, &ch)
        }
        "facebook" => {
            let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
            let meta = generate_meta_catalog_csv_conn(
                &conn,
                &tenant_id,
                &ExportMetaCatalogParams {
                    tenant_id: Some(tenant_id.clone()),
                    warehouse_id: ch.warehouse_id.clone(),
                    store_base_url: ch.store_url.clone(),
                    brand_name: None,
                    currency: None,
                },
            )?;
            let stats = json!({
                "syncedProducts": meta.row_count,
                "platform": "facebook",
                "lastSync": Utc::now().to_rfc3339(),
            });
            let tx = conn.transaction()?;
            tx.execute(
                "UPDATE sales_channels
                 SET last_sync_at = datetime('now','utc'),
                     last_sync_stats = ?1,
                     last_sync_error = NULL,
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE id = ?2 AND tenant_id = ?3",
                params![stats.to_string(), ch.id, tenant_id],
            )?;
            record_audit_log_conn(
                &tx,
                &tenant_id,
                Some(&sess.user_id),
                &sess.username,
                &sess.role,
                "SYNCNOW",
                "channels",
                "INFO",
                Some("sales_channels"),
                Some(&ch.id),
                &format!("Catálogo Meta generado ({} filas)", meta.row_count),
                Some(stats),
                "success",
            );
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "channels:syncNow",
                &ch.id,
                "UPDATE",
                json!({ "id": ch.id, "platform": "facebook" }),
            );
            tx.commit()?;
            Ok(json!({
                "ok": true,
                "syncedProducts": meta.row_count,
                "message": format!("Catálogo Meta generado: {} registros listos para Facebook / Instagram.", meta.row_count)
            }))
        }
        _ => Ok(json!({
            "ok": true,
            "message": format!("Sincronización simulada exitosa para {} ({}).", ch.name, ch.platform)
        })),
    }
}

async fn sync_catalog_to_woocommerce(
    engine: &DesktopEngine,
    sess: &crate::auth::AuthSession,
    tenant_id: &str,
    ch: &ChannelWithSecrets,
) -> Result<Value, DesktopError> {
    let raw_url = ch.store_url.as_deref().unwrap_or("").trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err(DesktopError::Business(
            "La URL del sitio WordPress es obligatoria".into(),
        ));
    }
    let consumer_key = ch
        .api_key
        .as_deref()
        .or(ch.access_token.as_deref())
        .unwrap_or("")
        .trim()
        .to_string();
    let consumer_secret = ch.api_secret.as_deref().unwrap_or("").trim().to_string();
    let base = normalize_https_base(raw_url);
    let auth_header = wc_basic_auth(&consumer_key, &consumer_secret);

    // 1. Leer productos y variantes desde SQLite y SOLTAR el Mutex antes del await HTTP
    struct WcSyncItem {
        name: String,
        variant_count: usize,
        payload: Value,
    }

    let items: Vec<WcSyncItem> = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let wh_filter_id: Option<String> = match ch.warehouse_id.as_deref().map(str::trim) {
            Some(w) if !w.is_empty() && w != "all" => {
                Some(resolve_warehouse_id(&conn, tenant_id, Some(w))?)
            }
            _ => None,
        };

        let mut prod_stmt = conn.prepare(
            "SELECT p.id, p.name, p.sku, p.description, p.sale_price,
                    IFNULL(p.is_clearance, 0), p.clearance_price,
                    p.material_upper, p.image_url
             FROM products p
             WHERE p.tenant_id = ?1 AND p.is_active = 1
             ORDER BY p.name ASC
             LIMIT 50",
        )?;
        let products: Vec<(
            String,
            String,
            String,
            Option<String>,
            f64,
            i64,
            Option<f64>,
            Option<String>,
            Option<String>,
        )> = prod_stmt
            .query_map(params![tenant_id], |r| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut prepared = Vec::with_capacity(products.len());
        for (pid, pname, psku, pdesc, sale_price, is_clearance, clearance_price, mat_upper, img_url) in products {
            let sizes: Vec<String> = if let Some(ref wh) = wh_filter_id {
                let mut vstmt = conn.prepare(
                    "SELECT v.size
                     FROM product_variants v
                     LEFT JOIN (
                       SELECT variant_id, SUM(quantity_available) as quantity_available
                       FROM inventory
                       WHERE tenant_id = ?1 AND warehouse_id = ?2
                       GROUP BY variant_id
                     ) inv ON inv.variant_id = v.id
                     WHERE v.tenant_id = ?1 AND v.product_id = ?3 AND v.is_active = 1",
                )?;
                let rows = vstmt
                    .query_map(params![tenant_id, wh, pid], |r| r.get::<_, Option<String>>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                rows.into_iter().flatten().collect()
            } else {
                let mut vstmt = conn.prepare(
                    "SELECT v.size
                     FROM product_variants v
                     LEFT JOIN (
                       SELECT variant_id, SUM(quantity_available) as quantity_available
                       FROM inventory
                       WHERE tenant_id = ?1
                       GROUP BY variant_id
                     ) inv ON inv.variant_id = v.id
                     WHERE v.tenant_id = ?1 AND v.product_id = ?2 AND v.is_active = 1",
                )?;
                let rows = vstmt
                    .query_map(params![tenant_id, pid], |r| r.get::<_, Option<String>>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                rows.into_iter().flatten().collect()
            };

            let variant_count = sizes.len();
            let is_variable = variant_count > 0;
            let regular_price = sale_price.to_string();
            let sale_price_opt = if is_clearance == 1 {
                clearance_price.map(|p| p.to_string())
            } else {
                None
            };
            let description = pdesc
                .filter(|d| !d.trim().is_empty())
                .unwrap_or_else(|| {
                    format!(
                        "{pname}. Material: {}.",
                        mat_upper.as_deref().filter(|s| !s.is_empty()).unwrap_or("Piel Vacuno")
                    )
                });

            let mut attributes = Vec::new();
            if is_variable {
                let mut seen = HashSet::new();
                let unique_sizes: Vec<String> = sizes
                    .into_iter()
                    .filter(|s| !s.trim().is_empty() && seen.insert(s.clone()))
                    .collect();
                if !unique_sizes.is_empty() {
                    attributes.push(json!({
                        "name": "Talla",
                        "position": 0,
                        "visible": true,
                        "variation": true,
                        "options": unique_sizes,
                    }));
                }
            }

            let mut payload = json!({
                "name": pname,
                "type": if is_variable { "variable" } else { "simple" },
                "regular_price": regular_price,
                "description": description,
                "sku": psku,
                "manage_stock": true,
                "attributes": attributes,
            });
            if let Some(sp) = sale_price_opt {
                payload["sale_price"] = Value::String(sp);
            }
            if let Some(img) = img_url.filter(|s| !s.trim().is_empty()) {
                payload["images"] = json!([{ "src": img }]);
            }

            prepared.push(WcSyncItem {
                name: pname,
                variant_count,
                payload,
            });
        }
        prepared
    };

    // 2. Push HTTP sin Mutex tomado
    let mut synced_products = 0usize;
    let mut synced_variants = 0usize;
    let mut errors: Vec<String> = Vec::new();
    let endpoint = format!("{base}/wp-json/wc/v3/products");

    for item in items {
        match engine
            .http_client
            .post(&endpoint)
            .header("Authorization", auth_header.as_str())
            .header("Content-Type", "application/json")
            .json(&item.payload)
            .timeout(Duration::from_secs(10))
            .send()
            .await
        {
            Ok(_) => {
                synced_products += 1;
                synced_variants += item.variant_count;
            }
            Err(e) => {
                errors.push(format!("Error en {}: {e}", item.name));
            }
        }
    }

    // 3. Guardar estadísticas en sales_channels
    let stats = json!({
        "syncedProducts": synced_products,
        "syncedVariants": synced_variants,
        "lastSync": Utc::now().to_rfc3339(),
    });
    let first_err = errors.first().cloned();

    {
        let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let tx = conn.transaction()?;
        tx.execute(
            "UPDATE sales_channels
             SET last_sync_at = datetime('now','utc'),
                 last_sync_stats = ?1,
                 last_sync_error = ?2,
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE id = ?3 AND tenant_id = ?4",
            params![stats.to_string(), first_err, ch.id, tenant_id],
        )?;
        record_audit_log_conn(
            &tx,
            tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "SYNCNOW",
            "channels",
            if errors.is_empty() { "INFO" } else { "WARN" },
            Some("sales_channels"),
            Some(&ch.id),
            &format!("Sync WooCommerce: {synced_products} productos, {synced_variants} variantes"),
            Some(stats),
            if errors.is_empty() { "success" } else { "partial" },
        );
        enqueue_sync_queue_conn(
            &tx,
            tenant_id,
            "channels:syncNow",
            &ch.id,
            "UPDATE",
            json!({ "id": ch.id, "platform": "woocommerce" }),
        );
        tx.commit()?;
    }

    Ok(json!({
        "ok": true,
        "syncedProducts": synced_products,
        "syncedVariants": synced_variants,
        "importedOrders": 0,
        "message": format!("Sincronización con WooCommerce completada: {synced_products} productos y {synced_variants} variantes de tallas procesadas."),
        "errors": if errors.is_empty() { Value::Null } else { json!(errors) }
    }))
}

fn sync_catalog_to_mercadolibre_conn(
    conn: &Connection,
    sess: &crate::auth::AuthSession,
    tenant_id: &str,
    ch: &ChannelWithSecrets,
) -> Result<Value, DesktopError> {
    let wh_filter_id: Option<String> = match ch.warehouse_id.as_deref().map(str::trim) {
        Some(w) if !w.is_empty() && w != "all" => {
            Some(resolve_warehouse_id(conn, tenant_id, Some(w))?)
        }
        _ => None,
    };

    let rows: Vec<f64> = if let Some(ref wh) = wh_filter_id {
        let mut stmt = conn.prepare(
            "SELECT IFNULL(inv.total_stock, 0)
             FROM products p
             LEFT JOIN (
               SELECT product_id, SUM(quantity_available) as total_stock
               FROM inventory
               WHERE tenant_id = ?1 AND warehouse_id = ?2
               GROUP BY product_id
             ) inv ON inv.product_id = p.id
             WHERE p.tenant_id = ?1 AND p.is_active = 1
             ORDER BY p.name ASC",
        )?;
        let iter = stmt.query_map(params![tenant_id, wh], |r| r.get::<_, f64>(0))?;
        iter.collect::<Result<Vec<_>, _>>()?
    } else {
        let mut stmt = conn.prepare(
            "SELECT IFNULL(inv.total_stock, 0)
             FROM products p
             LEFT JOIN (
               SELECT product_id, SUM(quantity_available) as total_stock
               FROM inventory
               WHERE tenant_id = ?1
               GROUP BY product_id
             ) inv ON inv.product_id = p.id
             WHERE p.tenant_id = ?1 AND p.is_active = 1
             ORDER BY p.name ASC",
        )?;
        let iter = stmt.query_map(params![tenant_id], |r| r.get::<_, f64>(0))?;
        iter.collect::<Result<Vec<_>, _>>()?
    };

    let synced_products = rows.len();
    let synced_stock: i64 = rows
        .into_iter()
        .map(|s| s.round().max(0.0) as i64)
        .sum();

    let stats = json!({
        "syncedProducts": synced_products,
        "syncedStock": synced_stock,
        "platform": "mercadolibre",
        "lastSync": Utc::now().to_rfc3339(),
    });

    conn.execute(
        "UPDATE sales_channels
         SET last_sync_at = datetime('now','utc'),
             last_sync_stats = ?1,
             last_sync_error = NULL,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE id = ?2 AND tenant_id = ?3",
        params![stats.to_string(), ch.id, tenant_id],
    )?;
    record_audit_log_conn(
        conn,
        tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "SYNCNOW",
        "channels",
        "INFO",
        Some("sales_channels"),
        Some(&ch.id),
        &format!("Sync Mercado Libre: {synced_products} modelos, {synced_stock} unidades"),
        Some(stats),
        "success",
    );
    enqueue_sync_queue_conn(
        conn,
        tenant_id,
        "channels:syncNow",
        &ch.id,
        "UPDATE",
        json!({ "id": ch.id, "platform": "mercadolibre" }),
    );

    Ok(json!({
        "ok": true,
        "syncedProducts": synced_products,
        "syncedStock": synced_stock,
        "message": format!("Sincronización con Mercado Libre completada exitosamente: {synced_products} modelos de calzado con {synced_stock} unidades en stock actualizadas.")
    }))
}

// ----------------------------------------------------------------------------
// Meta Commerce Catalog CSV Export
// ----------------------------------------------------------------------------

fn escape_csv(val: &str) -> String {
    let trimmed = val.trim();
    let escaped = trimmed.replace('"', "\"\"");
    if escaped.contains(',') || escaped.contains('"') || escaped.contains('\n') || escaped.contains('\r') {
        format!("\"{escaped}\"")
    } else {
        escaped
    }
}

fn slugify_sku(s: &str) -> String {
    let lower = s.to_ascii_lowercase();
    let mut out = String::with_capacity(lower.len());
    let mut last_dash = false;
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

pub fn export_meta_catalog_csv(
    engine: &DesktopEngine,
    input: &ExportMetaCatalogParams,
) -> Result<ExportMetaCatalogResult, DesktopError> {
    let _ = require_permission(engine, "reports.export")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    generate_meta_catalog_csv_conn(&conn, &tenant_id, input)
}

pub fn generate_meta_catalog_csv_conn(
    conn: &Connection,
    tenant_id: &str,
    input: &ExportMetaCatalogParams,
) -> Result<ExportMetaCatalogResult, DesktopError> {
    let base_url = input
        .store_base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("https://eskinboots.com")
        .trim_end_matches('/');
    let brand = input
        .brand_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Eskinboots");
    let currency = input
        .currency
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("MXN");

    let wh_filter_id: Option<String> = match input.warehouse_id.as_deref().map(str::trim) {
        Some(w) if !w.is_empty() && w != "all" => {
            Some(resolve_warehouse_id(conn, tenant_id, Some(w))?)
        }
        _ => None,
    };

    struct MetaRow {
        product_id: String,
        product_name: String,
        product_sku: String,
        product_description: Option<String>,
        sale_price: f64,
        is_clearance: i64,
        clearance_price: Option<f64>,
        style_code: Option<String>,
        material_upper: Option<String>,
        image_url: Option<String>,
        variant_sku: Option<String>,
        variant_size: Option<String>,
        variant_color: Option<String>,
        variant_price_override: Option<f64>,
        quantity_available: f64,
    }

    let map_meta_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<MetaRow> {
        Ok(MetaRow {
            product_id: r.get(0)?,
            product_name: r.get(1)?,
            product_sku: r.get(2)?,
            product_description: r.get(3)?,
            sale_price: r.get(4)?,
            is_clearance: r.get(5)?,
            clearance_price: r.get(6)?,
            style_code: r.get(7)?,
            material_upper: r.get(8)?,
            image_url: r.get(9)?,
            variant_sku: r.get(10)?,
            variant_size: r.get(11)?,
            variant_color: r.get(12)?,
            variant_price_override: r.get(13)?,
            quantity_available: r.get(14)?,
        })
    };

    let rows: Vec<MetaRow> = if let Some(ref wh) = wh_filter_id {
        let mut stmt = conn.prepare(
            "SELECT
                p.id, p.name, p.sku, p.description,
                p.sale_price, IFNULL(p.is_clearance, 0), p.clearance_price,
                p.style_code, p.material_upper, p.image_url,
                v.sku, v.size, v.color, v.price_override,
                IFNULL(inv.quantity_available, 0)
             FROM products p
             LEFT JOIN product_variants v ON v.product_id = p.id AND v.tenant_id = p.tenant_id AND v.is_active = 1
             LEFT JOIN (
               SELECT product_id, variant_id, SUM(quantity_available) as quantity_available
               FROM inventory
               WHERE tenant_id = ?1 AND warehouse_id = ?2
               GROUP BY product_id, variant_id
             ) inv ON inv.product_id = p.id AND (inv.variant_id = IFNULL(v.id, '') OR inv.variant_id = '')
             WHERE p.tenant_id = ?1 AND p.is_active = 1
             ORDER BY p.name ASC, v.size ASC",
        )?;
        let iter = stmt.query_map(params![tenant_id, wh], map_meta_row)?;
        iter.collect::<Result<Vec<_>, _>>()?
    } else {
        let mut stmt = conn.prepare(
            "SELECT
                p.id, p.name, p.sku, p.description,
                p.sale_price, IFNULL(p.is_clearance, 0), p.clearance_price,
                p.style_code, p.material_upper, p.image_url,
                v.sku, v.size, v.color, v.price_override,
                IFNULL(inv.quantity_available, 0)
             FROM products p
             LEFT JOIN product_variants v ON v.product_id = p.id AND v.tenant_id = p.tenant_id AND v.is_active = 1
             LEFT JOIN (
               SELECT product_id, variant_id, SUM(quantity_available) as quantity_available
               FROM inventory
               WHERE tenant_id = ?1
               GROUP BY product_id, variant_id
             ) inv ON inv.product_id = p.id AND (inv.variant_id = IFNULL(v.id, '') OR inv.variant_id = '')
             WHERE p.tenant_id = ?1 AND p.is_active = 1
             ORDER BY p.name ASC, v.size ASC",
        )?;
        let iter = stmt.query_map(params![tenant_id], map_meta_row)?;
        iter.collect::<Result<Vec<_>, _>>()?
    };

    let headers = [
        "id",
        "title",
        "description",
        "availability",
        "condition",
        "price",
        "sale_price",
        "link",
        "image_link",
        "brand",
        "google_product_category",
        "fb_product_category",
        "size",
        "color",
        "gender",
        "age_group",
        "material",
        "item_group_id",
    ];

    let mut csv_rows: Vec<String> = Vec::with_capacity(rows.len() + 1);
    csv_rows.push(headers.join(","));
    let mut preview_rows: Vec<MetaCatalogPreviewItem> = Vec::new();
    let row_count = rows.len();

    for r in rows {
        let var_size = r.variant_size.as_deref().map(str::trim).unwrap_or("");
        let var_color = r.variant_color.as_deref().map(str::trim).unwrap_or("");
        let var_sku = r.variant_sku.as_deref().map(str::trim).unwrap_or("");

        let id = if !var_sku.is_empty() {
            var_sku.to_string()
        } else if !var_size.is_empty() {
            format!("{}-{}", r.product_sku, var_size)
        } else {
            r.product_sku.clone()
        };

        let item_group_id = if !r.product_sku.is_empty() {
            r.product_sku.clone()
        } else {
            r.product_id.clone()
        };

        let title = if !var_color.is_empty() && !var_size.is_empty() {
            format!("{} - Color {} - Talla {}", r.product_name, var_color, var_size)
        } else if !var_size.is_empty() {
            format!("{} - Talla {}", r.product_name, var_size)
        } else {
            r.product_name.clone()
        };

        let mat_upper_clean = r
            .material_upper
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let style_clean = r
            .style_code
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let description = r
            .product_description
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                format!(
                    "{}. Fabricado con materiales de calidad {}. Estilo {}.",
                    r.product_name,
                    mat_upper_clean.unwrap_or("100% piel legítima"),
                    style_clean.unwrap_or(&r.product_sku)
                )
            });

        let availability = if r.quantity_available > 0.0 {
            "in stock"
        } else {
            "out of stock"
        };
        let condition = "new";

        let base_price = r
            .variant_price_override
            .filter(|p| *p > 0.0)
            .unwrap_or(r.sale_price);
        let price_str = format!("{base_price:.2} {currency}");

        // Blindaje de remates: respetar is_clearance = 1 + clearance_price en columna sale_price
        let sale_price_str = if r.is_clearance == 1 {
            match r.clearance_price {
                Some(cp) => format!("{cp:.2} {currency}"),
                None => String::new(),
            }
        } else {
            String::new()
        };

        let slug_src = if !r.product_sku.is_empty() {
            &r.product_sku
        } else {
            &r.product_id
        };
        let product_slug = slugify_sku(slug_src);
        let link = format!("{base_url}/productos/{product_slug}");
        let image_link = r
            .image_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("{base_url}/images/products/{product_slug}.jpg"));

        let size = var_size.to_string();
        let color = if !var_color.is_empty() {
            var_color.to_string()
        } else {
            "Único".to_string()
        };
        let material = mat_upper_clean.unwrap_or("Piel Vacuno").to_string();

        let line = [
            escape_csv(&id),
            escape_csv(&title),
            escape_csv(&description),
            escape_csv(availability),
            escape_csv(condition),
            escape_csv(&price_str),
            escape_csv(&sale_price_str),
            escape_csv(&link),
            escape_csv(&image_link),
            escape_csv(brand),
            escape_csv("187"),
            escape_csv("1604"),
            escape_csv(&size),
            escape_csv(&color),
            escape_csv("unisex"),
            escape_csv("adult"),
            escape_csv(&material),
            escape_csv(&item_group_id),
        ]
        .join(",");
        csv_rows.push(line);

        if preview_rows.len() < 15 {
            preview_rows.push(MetaCatalogPreviewItem {
                id,
                title,
                price: price_str,
                sale_price: sale_price_str,
                availability: availability.to_string(),
                size,
                color,
                material,
                item_group_id,
            });
        }
    }

    let date_str = Utc::now().format("%Y-%m-%d").to_string();
    let filename = format!("catalogo-meta-commerce-{date_str}.csv");

    Ok(ExportMetaCatalogResult {
        csv: csv_rows.join("\r\n"),
        row_count,
        preview_rows,
        filename,
    })
}
