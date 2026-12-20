use crate::auth::{require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::DesktopEngine;
use omnicanal_core::SYNC_TABLES_ORDERED;
use reqwest::header::{HeaderMap, HeaderValue};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

const DEFAULT_HUB_PORT: i64 = 4580;
const DEFAULT_OWN_SERVER_URL: &str = "https://desktop-d7sa38d.tailc35b6f.ts.net";
const DEFAULT_TAILSCALE_PRIVATE_URL: &str = "http://100.87.226.30:4580";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnServerConfigInfo {
    pub hub_url: String,
    pub update_feed_url: String,
    pub bucket_base_url: String,
    pub token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBridgeConfigInfo {
    pub mode: String,
    pub hub_enabled: bool,
    pub hub_port: i64,
    pub remote_hub_url: String,
    pub fallback_hub_url: String,
    pub shared_token: String,
    pub server_running: bool,
    pub server_port: Option<i64>,
    pub server_error: Option<String>,
    pub hostname: String,
    pub tailscale_ip: Option<String>,
    pub tailscale_url: Option<String>,
    pub lan_ips: Vec<String>,
    pub lan_urls: Vec<String>,
    pub docs_count: i64,
    pub last_updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSyncBridgeConfigInput {
    pub hub_port: Option<i64>,
    pub remote_hub_url: Option<String>,
    pub fallback_hub_url: Option<String>,
    pub shared_token: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBridgeTestResult {
    pub ok: bool,
    pub url: String,
    pub latency_ms: Option<u64>,
    pub hostname: Option<String>,
    pub docs_count: Option<i64>,
    pub last_updated_at: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRecentItem {
    pub id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub operation: String,
    pub status: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatusResult {
    pub pending: i64,
    pub by_status: HashMap<String, i64>,
    pub last_error: Option<String>,
    pub last_attempt_at: Option<String>,
    pub recent: Vec<SyncRecentItem>,
    pub is_online: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSyncResult {
    pub ok: bool,
    pub is_online: bool,
    pub processed_count: usize,
    pub pulled_count: usize,
    pub pending_count: i64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRunResult {
    pub processed: usize,
    pub pulled: usize,
    pub cloud: CloudSyncResult,
}

fn normalize_hub_url(raw: Option<&str>, default_port: i64) -> String {
    let trimmed = raw.unwrap_or("").trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.to_ascii_lowercase().starts_with("http://")
        || trimmed.to_ascii_lowercase().starts_with("https://")
    {
        return trimmed.to_string();
    }
    let has_port = trimmed
        .rsplit(':')
        .next()
        .map(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        .unwrap_or(false);
    if has_port {
        format!("http://{trimmed}")
    } else {
        format!("http://{trimmed}:{default_port}")
    }
}

fn read_raw_bridge(conn: &Connection) -> (i64, String, String, String) {
    let row: Option<(i64, String, String, String)> = conn
        .query_row(
            "SELECT hub_port, remote_hub_url, fallback_hub_url, shared_token FROM sync_bridge_config WHERE id = 'default' LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .ok()
        .flatten();
    row.unwrap_or_else(|| (DEFAULT_HUB_PORT, String::new(), String::new(), String::new()))
}

fn resolve_hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "omnicanal-pos".to_string())
}

fn build_headers(token: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    let trimmed = token.trim();
    if !trimmed.is_empty() {
        if let Ok(val) = HeaderValue::from_str(trimmed) {
            headers.insert("x-bridge-token", val);
        }
    }
    headers
}

pub fn get_own_server_urls(engine: &DesktopEngine) -> Result<OwnServerConfigInfo, DesktopError> {
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let (port, remote, fallback, token) = read_raw_bridge(&conn);
    let hub_url = [
        normalize_hub_url(Some(&remote), port),
        normalize_hub_url(Some(&fallback), port),
        DEFAULT_OWN_SERVER_URL.to_string(),
    ]
    .into_iter()
    .find(|u| !u.is_empty())
    .unwrap_or_default();

    Ok(OwnServerConfigInfo {
        update_feed_url: if hub_url.is_empty() {
            String::new()
        } else {
            format!("{hub_url}/app-updates/")
        },
        bucket_base_url: if hub_url.is_empty() {
            String::new()
        } else {
            format!("{hub_url}/botas/")
        },
        hub_url,
        token,
    })
}

pub fn get_bridge_config(engine: &DesktopEngine) -> Result<SyncBridgeConfigInfo, DesktopError> {
    let _ = require_permission(engine, "sync.view")?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let (port, remote, fallback, token) = read_raw_bridge(&conn);
    let effective_remote = {
        let n = normalize_hub_url(Some(&remote), port);
        if n.is_empty() {
            DEFAULT_OWN_SERVER_URL.to_string()
        } else {
            n
        }
    };
    let (docs_count, last_updated_at): (i64, Option<String>) = conn
        .query_row(
            "SELECT IFNULL(SUM(last_pulled_seq), 0), MAX(updated_at) FROM pb_sync_cursors",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((0, None));

    Ok(SyncBridgeConfigInfo {
        mode: "client".into(),
        hub_enabled: false,
        hub_port: if port > 0 { port } else { DEFAULT_HUB_PORT },
        remote_hub_url: effective_remote,
        fallback_hub_url: fallback,
        shared_token: token,
        server_running: false,
        server_port: None,
        server_error: None,
        hostname: resolve_hostname(),
        tailscale_ip: None,
        tailscale_url: None,
        lan_ips: Vec::new(),
        lan_urls: Vec::new(),
        docs_count,
        last_updated_at,
    })
}

pub fn save_bridge_config(
    engine: &DesktopEngine,
    input: &SaveSyncBridgeConfigInput,
) -> Result<SyncBridgeConfigInfo, DesktopError> {
    let _ = require_permission(engine, "sync.run")?;
    {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let (cur_port, cur_remote, cur_fallback, cur_token) = read_raw_bridge(&conn);
        let next_port = input
            .hub_port
            .filter(|&p| (1024..=65535).contains(&p))
            .unwrap_or(if cur_port > 0 { cur_port } else { DEFAULT_HUB_PORT });
        let next_remote = match &input.remote_hub_url {
            Some(u) => {
                let n = normalize_hub_url(Some(u), next_port);
                if n.is_empty() {
                    DEFAULT_OWN_SERVER_URL.to_string()
                } else {
                    n
                }
            }
            None => {
                let n = normalize_hub_url(Some(&cur_remote), next_port);
                if n.is_empty() {
                    DEFAULT_OWN_SERVER_URL.to_string()
                } else {
                    n
                }
            }
        };
        let next_fallback = match &input.fallback_hub_url {
            Some(u) => normalize_hub_url(Some(u), next_port),
            None => cur_fallback,
        };
        let next_token = match &input.shared_token {
            Some(t) => t.trim().to_string(),
            None => cur_token,
        };

        conn.execute(
            "INSERT INTO sync_bridge_config (id, mode, hub_enabled, hub_port, remote_hub_url, fallback_hub_url, shared_token, updated_at)
             VALUES ('default', 'client', 0, ?1, ?2, ?3, ?4, datetime('now','utc'))
             ON CONFLICT(id) DO UPDATE SET
               mode = 'client', hub_enabled = 0,
               hub_port = excluded.hub_port,
               remote_hub_url = excluded.remote_hub_url,
               fallback_hub_url = excluded.fallback_hub_url,
               shared_token = excluded.shared_token,
               updated_at = datetime('now','utc')",
            params![next_port, next_remote, next_fallback, next_token],
        )?;
    }
    get_bridge_config(engine)
}

fn build_candidate_urls(conn: &Connection) -> (Vec<String>, String) {
    let (port, remote, fallback, token) = read_raw_bridge(conn);
    let mut urls = Vec::new();
    let mut add = |raw: &str| {
        let n = normalize_hub_url(Some(raw), port);
        if !n.is_empty() && !urls.contains(&n) {
            urls.push(n);
        }
    };
    add(&remote);
    add(&fallback);
    add(DEFAULT_OWN_SERVER_URL);
    add(DEFAULT_TAILSCALE_PRIVATE_URL);
    add(&format!("http://127.0.0.1:{DEFAULT_HUB_PORT}"));
    (urls, token)
}

async fn ping_hub_url(
    client: &reqwest::Client,
    base_url: &str,
    token: &str,
) -> SyncBridgeTestResult {
    let started = Instant::now();
    let res = client
        .get(format!("{base_url}/api/sync/ping"))
        .headers(build_headers(token))
        .timeout(Duration::from_millis(4500))
        .send()
        .await;

    let latency_ms = started.elapsed().as_millis() as u64;
    match res {
        Ok(resp) => {
            if resp.status().as_u16() == 401 {
                return SyncBridgeTestResult {
                    ok: false,
                    url: base_url.to_string(),
                    latency_ms: Some(latency_ms),
                    hostname: None,
                    docs_count: None,
                    last_updated_at: None,
                    message: "El servidor rechazó el token compartido (HTTP 401).".into(),
                };
            }
            if resp.status().is_success() {
                let json: Value = resp.json().await.unwrap_or(Value::Null);
                let mode = json.get("mode").and_then(|v| v.as_str()).unwrap_or("");
                let is_pb = mode == "pocketbase" || mode == "rust_delta";
                let engine_label = json
                    .get("engine")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(if is_pb {
                        "PocketBase SQLite WAL"
                    } else {
                        "Servidor Puente"
                    })
                    .to_string();
                let hostname = json
                    .get("hostname")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&engine_label)
                    .to_string();
                let docs_count = json.get("docsCount").and_then(|v| v.as_i64()).unwrap_or(0);
                let last_updated = json
                    .get("lastUpdatedAt")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                return SyncBridgeTestResult {
                    ok: true,
                    url: base_url.to_string(),
                    latency_ms: Some(latency_ms),
                    hostname: Some(hostname.clone()),
                    docs_count: Some(docs_count),
                    last_updated_at: last_updated,
                    message: format!(
                        "Conectado a {engine_label} en \"{hostname}\" ({latency_ms} ms · {docs_count} registros)."
                    ),
                };
            }
            SyncBridgeTestResult {
                ok: false,
                url: base_url.to_string(),
                latency_ms: Some(latency_ms),
                hostname: None,
                docs_count: None,
                last_updated_at: None,
                message: format!("El servidor respondió con código HTTP {}", resp.status().as_u16()),
            }
        }
        Err(err) => SyncBridgeTestResult {
            ok: false,
            url: base_url.to_string(),
            latency_ms: Some(latency_ms),
            hostname: None,
            docs_count: None,
            last_updated_at: None,
            message: format!("Sin respuesta de {base_url}: {err}"),
        },
    }
}

pub async fn test_bridge_connection(
    engine: &DesktopEngine,
    target_url: Option<String>,
) -> Result<SyncBridgeTestResult, DesktopError> {
    let _ = require_permission(engine, "sync.view")?;
    let (candidates, token) = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        build_candidate_urls(&conn)
    };

    if let Some(raw) = target_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let norm = normalize_hub_url(Some(raw), DEFAULT_HUB_PORT);
        return Ok(ping_hub_url(&engine.http_client, &norm, &token).await);
    }

    let mut first_fail: Option<SyncBridgeTestResult> = None;
    for url in candidates {
        let res = ping_hub_url(&engine.http_client, &url, &token).await;
        if res.ok {
            return Ok(res);
        }
        if first_fail.is_none() {
            first_fail = Some(res);
        }
    }
    Ok(first_fail.unwrap_or(SyncBridgeTestResult {
        ok: false,
        url: DEFAULT_OWN_SERVER_URL.into(),
        latency_ms: None,
        hostname: None,
        docs_count: None,
        last_updated_at: None,
        message: "Sin respuesta del servidor.".into(),
    }))
}

pub async fn check_online_status(engine: &DesktopEngine) -> Option<(String, String)> {
    let (candidates, token) = {
        let Ok(conn) = engine.conn.lock() else {
            return None;
        };
        build_candidate_urls(&conn)
    };
    for url in candidates {
        let res = ping_hub_url(&engine.http_client, &url, &token).await;
        if res.ok {
            return Some((url, token));
        }
    }
    None
}

pub fn queue_size(engine: &DesktopEngine, requested_tenant: Option<&str>) -> Result<i64, DesktopError> {
    let _ = require_permission(engine, "sync.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let q_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sync_queue WHERE tenant_id = ?1 AND status IN ('pending','failed')",
        params![tenant_id],
        |r| r.get(0),
    )?;
    let outbox_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM pb_sync_outbox WHERE tenant_id = ?1",
        params![tenant_id],
        |r| r.get(0),
    )?;
    Ok(q_count.max(outbox_count))
}

pub async fn get_status(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<SyncStatusResult, DesktopError> {
    let _ = require_permission(engine, "sync.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let is_online = check_online_status(engine).await.is_some();

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut by_status = HashMap::new();
    let mut pending = 0i64;
    {
        let mut stmt = conn.prepare(
            "SELECT status, COUNT(*) FROM sync_queue WHERE tenant_id = ?1 GROUP BY status",
        )?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (st, cnt) = r?;
            if st == "pending" || st == "failed" {
                pending += cnt;
            }
            by_status.insert(st, cnt);
        }
    }

    let last_err: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT last_error, last_attempt_at FROM sync_queue WHERE tenant_id = ?1 AND last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1",
            params![tenant_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let mut recent = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, entity_type, entity_id, operation, status, attempts, last_error, updated_at
             FROM sync_queue WHERE tenant_id = ?1 ORDER BY updated_at DESC LIMIT 20",
        )?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok(SyncRecentItem {
                id: r.get(0)?,
                entity_type: r.get(1)?,
                entity_id: r.get(2)?,
                operation: r.get(3)?,
                status: r.get(4)?,
                attempts: r.get(5)?,
                last_error: r.get(6)?,
                updated_at: r.get(7)?,
            })
        })?;
        for r in rows {
            recent.push(r?);
        }
    }

    Ok(SyncStatusResult {
        pending,
        by_status,
        last_error: last_err.as_ref().and_then(|x| x.0.clone()),
        last_attempt_at: last_err.and_then(|x| x.1),
        recent,
        is_online,
    })
}

fn table_cols(conn: &Connection, table: &str, cache: &mut HashMap<String, HashSet<String>>) -> HashSet<String> {
    if let Some(c) = cache.get(table) {
        return c.clone();
    }
    let mut set = HashSet::new();
    if let Ok(mut stmt) = conn.prepare(&format!("PRAGMA table_info(\"{table}\")")) {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) {
            for col in rows.flatten() {
                set.insert(col);
            }
        }
    }
    cache.insert(table.to_string(), set.clone());
    set
}

fn sqlite_val_to_json(v: rusqlite::types::Value) -> Value {
    match v {
        rusqlite::types::Value::Null => Value::Null,
        rusqlite::types::Value::Integer(i) => json!(i),
        rusqlite::types::Value::Real(f) => json!(f),
        rusqlite::types::Value::Text(s) => Value::String(s),
        rusqlite::types::Value::Blob(b) => json!(b),
    }
}

fn json_to_sqlite_param(v: &Value) -> rusqlite::types::Value {
    match v {
        Value::Null => rusqlite::types::Value::Null,
        Value::Bool(b) => rusqlite::types::Value::Integer(if *b { 1 } else { 0 }),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                rusqlite::types::Value::Integer(i)
            } else if let Some(f) = n.as_f64() {
                rusqlite::types::Value::Real(f)
            } else {
                rusqlite::types::Value::Text(n.to_string())
            }
        }
        Value::String(s) => rusqlite::types::Value::Text(s.clone()),
        other => rusqlite::types::Value::Text(other.to_string()),
    }
}

fn normalize_row_for_cloud(table_name: &str, mut row: Map<String, Value>, main_wh_id: &str) -> Value {
    if row.contains_key("tenant_id") {
        row.insert("tenant_id".into(), Value::String("__TENANT__".into()));
    }
    if table_name == "warehouses" && row.get("code").and_then(|v| v.as_str()) == Some("main") {
        row.insert("id".into(), Value::String("__WH_MAIN__".into()));
    }
    for field in ["warehouse_id", "from_warehouse_id", "to_warehouse_id"] {
        if let Some(val) = row.get(field).and_then(|v| v.as_str()) {
            if val == main_wh_id || val == "main" {
                row.insert(field.into(), Value::String("__WH_MAIN__".into()));
            }
        }
    }
    Value::Object(row)
}

fn denormalize_row_from_cloud(
    table_name: &str,
    mut row: Map<String, Value>,
    tenant_id: &str,
    main_wh_id: &str,
) -> Map<String, Value> {
    if row.contains_key("tenant_id") {
        row.insert("tenant_id".into(), Value::String(tenant_id.into()));
    }
    if table_name == "warehouses"
        && (row.get("id").and_then(|v| v.as_str()) == Some("__WH_MAIN__")
            || row.get("code").and_then(|v| v.as_str()) == Some("main"))
    {
        row.insert("id".into(), Value::String(main_wh_id.into()));
    }
    for field in ["warehouse_id", "from_warehouse_id", "to_warehouse_id"] {
        if let Some(val) = row.get(field).and_then(|v| v.as_str()) {
            if val == "__WH_MAIN__" || val == "main" {
                row.insert(field.into(), Value::String(main_wh_id.into()));
            }
        }
    }
    row
}

pub fn enqueue_sync_queue_conn(
    conn: &Connection,
    tenant_id: &str,
    entity_type: &str,
    entity_id: &str,
    operation: &str,
    payload: Value,
) {
    if tenant_id == "system" || tenant_id.trim().is_empty() {
        return;
    }
    let id = uuid::Uuid::new_v4().to_string();
    let payload_str = payload.to_string();
    let _ = conn.execute(
        "INSERT INTO sync_queue (
            id, tenant_id, entity_type, entity_id, operation, payload, status, attempts, max_attempts,
            created_at, updated_at, version
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', 0, 10, datetime('now','utc'), datetime('now','utc'), 1)",
        params![id, tenant_id, entity_type, entity_id, operation, payload_str],
    );
}

pub fn record_tombstone_conn(
    conn: &Connection,
    tenant_id: &str,
    table_name: &str,
    record_id: &str,
) {
    if tenant_id == "system" || tenant_id.trim().is_empty() || record_id.trim().is_empty() {
        return;
    }
    let id = format!("{tenant_id}::{table_name}::{record_id}");
    let _ = conn.execute(
        "INSERT OR REPLACE INTO sync_tombstones (id, tenant_id, table_name, record_id, deleted_at)
         VALUES (?1, ?2, ?3, ?4, datetime('now','utc'))",
        params![id, tenant_id, table_name, record_id],
    );
}

pub async fn run_sync_now(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
    force_full: bool,
) -> Result<SyncRunResult, DesktopError> {
    let _ = require_permission(engine, "sync.run")?;
    run_sync_internal(engine, requested_tenant, force_full).await
}

pub async fn run_sync_internal(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
    force_full: bool,
) -> Result<SyncRunResult, DesktopError> {
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    if tenant_id == "system" {
        return Ok(SyncRunResult {
            processed: 0,
            pulled: 0,
            cloud: CloudSyncResult {
                ok: true,
                is_online: true,
                processed_count: 0,
                pulled_count: 0,
                pending_count: 0,
                message: "Cuenta maestra del sistema.".into(),
            },
        });
    }

    let Some((base_url, token)) = check_online_status(engine).await else {
        let pending = queue_size(engine, Some(&tenant_id)).unwrap_or(0);
        return Ok(SyncRunResult {
            processed: 0,
            pulled: 0,
            cloud: CloudSyncResult {
                ok: false,
                is_online: false,
                processed_count: 0,
                pulled_count: 0,
                pending_count: pending,
                message: "Modo local sin internet: tus datos están protegidos en SQLite local.".into(),
            },
        });
    };

    // Obtener metadata de licencia y almacén main del tenant
    let (cloud_key, main_wh_id, tenant_meta, mut current_seq) = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let t_row: Option<(String, String, i64, String, Option<String>, String, Option<String>, Option<String>, i64, i64, Option<String>)> = conn
            .query_row(
                "SELECT id, slug, is_active, name, license_key, license_status, license_expires_at, allowed_modules, max_users, max_warehouses, settings
                 FROM tenants WHERE id = ?1 LIMIT 1",
                params![tenant_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?, r.get(10)?)),
            )
            .optional()?;
        let Some((tid, slug, is_act, name, lkey, lstat, lexp, amods, musers, mwh, settings)) = t_row else {
            return Err(DesktopError::Business(format!("Empresa \"{tenant_id}\" no encontrada")));
        };
        let lic_fallback: Option<String> = conn
            .query_row(
                "SELECT license_key FROM licenses WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 1",
                params![tid],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let cloud_key = lkey
            .or(lic_fallback)
            .unwrap_or_else(|| tid.clone())
            .trim()
            .to_ascii_uppercase();
        let main_wh: String = conn
            .query_row(
                "SELECT id FROM warehouses WHERE tenant_id = ?1 AND code = 'main' LIMIT 1",
                params![tid],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_else(|| if tid == "eskinboots" { "main".into() } else { format!("{tid}-wh-main") });

        let cursor_seq: i64 = conn
            .query_row(
                "SELECT last_pulled_seq FROM pb_sync_cursors WHERE license_key = ?1 AND server_url = ?2",
                params![cloud_key, base_url],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0);

        let meta = json!({
            "id": tid,
            "slug": slug,
            "name": name,
            "is_active": is_act,
            "license_key": cloud_key,
            "license_status": lstat,
            "license_expires_at": lexp,
            "allowed_modules": amods,
            "max_users": musers,
            "max_warehouses": mwh,
            "settings": settings
        });
        (cloud_key, main_wh, meta, if force_full { 0 } else { cursor_seq })
    };

    // 1. PULL INCREMENTAL DESDE RUST SYNC SERVER
    let mut pulled_count = 0usize;
    loop {
        let resp = engine
            .http_client
            .get(format!("{base_url}/api/omnicanal/delta"))
            .headers(build_headers(&token))
            .query(&[
                ("licenseKey", cloud_key.as_str()),
                ("afterSeq", &current_seq.to_string()),
                ("limit", "500"),
            ])
            .send()
            .await
            .map_err(|e| DesktopError::Network(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(DesktopError::Network(format!(
                "Error DELTA HTTP {}",
                resp.status().as_u16()
            )));
        }

        let delta: Value = resp
            .json()
            .await
            .map_err(|e| DesktopError::Network(e.to_string()))?;
        let remote_last_seq = delta.get("remoteLastSeq").and_then(|v| v.as_i64()).unwrap_or(0);
        if remote_last_seq == 0 && current_seq > 0 {
            current_seq = 0;
            break;
        }

        let items = delta
            .get("items")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if !items.is_empty() {
            let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
            let mut cols_cache = HashMap::new();
            let tx = conn.transaction()?;
            tx.execute_batch("PRAGMA foreign_keys = OFF; UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1;")?;

            for item in &items {
                let table_name = item.get("tableName").and_then(|v| v.as_str()).unwrap_or("");
                let record_id = item.get("recordId").and_then(|v| v.as_str()).unwrap_or("");
                let is_del = item.get("isDeleted").and_then(|v| v.as_bool()).unwrap_or(false);
                if !SYNC_TABLES_ORDERED.contains(&table_name) || record_id.is_empty() {
                    continue;
                }
                if is_del {
                    let _ = tx.execute(
                        &format!("DELETE FROM \"{table_name}\" WHERE id = ?1 AND tenant_id = ?2"),
                        params![record_id, tenant_id],
                    );
                    pulled_count += 1;
                } else if let Some(Value::Object(row_obj)) = item.get("row") {
                    let denorm = denormalize_row_from_cloud(table_name, row_obj.clone(), &tenant_id, &main_wh_id);
                    let valid = table_cols(&tx, table_name, &mut cols_cache);
                    let cols: Vec<String> = denorm
                        .keys()
                        .filter(|k| valid.contains(*k))
                        .cloned()
                        .collect();
                    if !cols.is_empty() {
                        let placeholders = (1..=cols.len())
                            .map(|i| format!("?{i}"))
                            .collect::<Vec<_>>()
                            .join(", ");
                        let updates = cols
                            .iter()
                            .filter(|c| c.as_str() != "id")
                            .map(|c| format!("\"{c}\" = excluded.\"{c}\""))
                            .collect::<Vec<_>>()
                            .join(", ");
                        let sql = if updates.is_empty() {
                            format!(
                                "INSERT OR IGNORE INTO \"{table_name}\" ({}) VALUES ({placeholders})",
                                cols.iter().map(|c| format!("\"{c}\"")).collect::<Vec<_>>().join(", ")
                            )
                        } else {
                            format!(
                                "INSERT INTO \"{table_name}\" ({}) VALUES ({placeholders}) ON CONFLICT(id) DO UPDATE SET {updates}",
                                cols.iter().map(|c| format!("\"{c}\"")).collect::<Vec<_>>().join(", ")
                            )
                        };
                        let vals: Vec<rusqlite::types::Value> = cols
                            .iter()
                            .map(|c| json_to_sqlite_param(denorm.get(c).unwrap_or(&Value::Null)))
                            .collect();
                        let _ = tx.execute(&sql, rusqlite::params_from_iter(vals));
                        pulled_count += 1;
                    }
                }
            }

            tx.execute_batch("UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1; PRAGMA foreign_keys = ON;")?;
            tx.commit()?;
        }

        let next_seq = delta.get("nextSeq").and_then(|v| v.as_i64()).unwrap_or(current_seq);
        if next_seq > current_seq {
            current_seq = next_seq;
        }
        let has_more = delta.get("hasMore").and_then(|v| v.as_bool()).unwrap_or(false);
        if !has_more || items.is_empty() {
            break;
        }
    }

    // 2. PUSH DE OUTBOX LOCAL HACIA RUST SYNC SERVER
    let push_items: Vec<(String, String, bool, Value)> = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let mut outbox = Vec::new();
        let mut stmt = conn.prepare(
            "SELECT table_name, record_id, is_deleted FROM pb_sync_outbox WHERE tenant_id = ?1 ORDER BY queued_at ASC LIMIT 400",
        )?;
        let rows = stmt.query_map(params![tenant_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? != 0))
        })?;
        for r in rows {
            outbox.push(r?);
        }

        let mut prepared = Vec::new();
        for (tbl, rid, is_del) in outbox {
            if !SYNC_TABLES_ORDERED.contains(&tbl.as_str()) {
                continue;
            }
            if is_del {
                prepared.push((tbl, rid, true, Value::Null));
                continue;
            }
            let mut row_stmt = conn.prepare(&format!(
                "SELECT * FROM \"{tbl}\" WHERE id = ?1 AND tenant_id = ?2 LIMIT 1"
            ))?;
            let col_names: Vec<String> =
                row_stmt.column_names().iter().map(|s| s.to_string()).collect();
            let row_opt: Option<Map<String, Value>> = row_stmt
                .query_row(params![rid, tenant_id], |r| {
                    let mut map = Map::new();
                    for (idx, cname) in col_names.iter().enumerate() {
                        let val = r.get_ref(idx)?.into();
                        map.insert(cname.clone(), sqlite_val_to_json(val));
                    }
                    Ok(map)
                })
                .optional()?;
            if let Some(map) = row_opt {
                let norm = normalize_row_for_cloud(&tbl, map, &main_wh_id);
                prepared.push((tbl, rid, false, norm));
            } else {
                prepared.push((tbl, rid, true, Value::Null));
            }
        }
        prepared
    };

    let mut processed_count = 0usize;
    if !push_items.is_empty() {
        let payload_items: Vec<Value> = push_items
            .iter()
            .map(|(tbl, rid, is_del, row)| {
                json!({
                    "tableName": tbl,
                    "recordId": rid,
                    "isDeleted": is_del,
                    "row": if *is_del { Value::Null } else { row.clone() }
                })
            })
            .collect();

        let resp = engine
            .http_client
            .post(format!("{base_url}/api/omnicanal/batch-push"))
            .headers(build_headers(&token))
            .json(&json!({
                "licenseKey": cloud_key,
                "canonicalTenantId": tenant_id,
                "tenant": tenant_meta,
                "items": payload_items
            }))
            .send()
            .await
            .map_err(|e| DesktopError::Network(e.to_string()))?;

        if resp.status().is_success() {
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            let last_seq = body.get("lastSeq").and_then(|v| v.as_i64()).unwrap_or(current_seq);
            current_seq = current_seq.max(last_seq);
            processed_count = push_items.len();

            let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
            let tx = conn.transaction()?;
            for (tbl, rid, _, _) in &push_items {
                tx.execute(
                    "DELETE FROM pb_sync_outbox WHERE tenant_id = ?1 AND table_name = ?2 AND record_id = ?3",
                    params![tenant_id, tbl, rid],
                )?;
            }
            tx.execute(
                "UPDATE sync_queue SET status = 'processed', attempts = attempts + 1, last_attempt_at = datetime('now','utc'), processed_at = datetime('now','utc'), updated_at = datetime('now','utc'), last_error = NULL
                 WHERE tenant_id = ?1 AND status IN ('pending','failed')",
                params![tenant_id],
            )?;
            tx.commit()?;
        }
    }

    {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        conn.execute(
            "INSERT INTO pb_sync_cursors (license_key, tenant_id, last_pulled_seq, bootstrapped, server_url, updated_at)
             VALUES (?1, ?2, ?3, 1, ?4, datetime('now','utc'))
             ON CONFLICT(license_key) DO UPDATE SET
               tenant_id = excluded.tenant_id,
               last_pulled_seq = MAX(pb_sync_cursors.last_pulled_seq, excluded.last_pulled_seq),
               bootstrapped = 1,
               server_url = excluded.server_url,
               updated_at = datetime('now','utc')",
            params![cloud_key, tenant_id, current_seq, base_url],
        )?;
        let _ = conn.execute(
            "UPDATE tenants SET supabase_sync_status = 'synced_cloud' WHERE id = ?1",
            params![tenant_id],
        );
    }

    let pending_count = queue_size(engine, Some(&tenant_id)).unwrap_or(0);
    Ok(SyncRunResult {
        processed: processed_count,
        pulled: pulled_count,
        cloud: CloudSyncResult {
            ok: true,
            is_online: true,
            processed_count,
            pulled_count,
            pending_count,
            message: format!("Sincronizado al día ({cloud_key})."),
        },
    })
}
