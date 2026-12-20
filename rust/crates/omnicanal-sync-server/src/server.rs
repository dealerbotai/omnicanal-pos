use crate::storage::{
    normalize_license_key, BatchPushItemInput, LicenseMeta, ShardedSyncStore, StorageError,
};
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::stream::{self, Stream};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;
use uuid::Uuid;

pub struct AppState {
    pub store: Arc<ShardedSyncStore>,
    pub expected_token: String,
    pub hostname: String,
    pub realtime_tx: broadcast::Sender<LicenseMeta>,
    pub sse_clients: RwLock<HashMap<String, bool>>,
}

impl AppState {
    pub fn new(store: Arc<ShardedSyncStore>, expected_token: String, hostname: String) -> Arc<Self> {
        let (realtime_tx, _) = broadcast::channel(256);
        Arc::new(Self {
            store,
            expected_token: expected_token.trim().to_string(),
            hostname,
            realtime_tx,
            sse_clients: RwLock::new(HashMap::new()),
        })
    }
}

fn check_auth(headers: &HeaderMap, expected: &str) -> Result<(), Response> {
    if expected.is_empty() {
        return Ok(());
    }
    let hdr = headers
        .get("x-bridge-token")
        .or_else(|| headers.get("x_bridge_token"))
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .unwrap_or("");
    let auth = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .unwrap_or("");
    let bearer = if auth.len() >= 7 && auth[..7].eq_ignore_ascii_case("bearer ") {
        auth[7..].trim()
    } else {
        ""
    };

    if hdr == expected || bearer == expected {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "ok": false,
                "error": "Token de acceso inválido."
            })),
        )
            .into_response())
    }
}

fn internal_err(e: impl std::fmt::Display) -> Response {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "ok": false, "error": e.to_string() })),
    )
        .into_response()
}

fn map_storage_err(e: StorageError) -> Response {
    internal_err(e)
}

async fn health_handler() -> impl IntoResponse {
    Json(json!({
        "code": 200,
        "message": "API is healthy.",
        "engine": "Omnicanal Rust Sync Engine"
    }))
}

async fn ping_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let store = Arc::clone(&state.store);
    let stats = tokio::task::spawn_blocking(move || store.ping_stats())
        .await
        .map_err(internal_err)?
        .map_err(map_storage_err)?;

    // CRÍTICO: "mode" DEBE ser "pocketbase" para mantener 100% compatibilidad con terminales v0.3.5 / v0.3.6.
    Ok(Json(json!({
        "ok": true,
        "mode": "pocketbase",
        "engine": "Omnicanal Rust Sync Engine (Sharded SQLite WAL)",
        "nativeRust": true,
        "hostname": state.hostname,
        "docsCount": stats.docs_count,
        "licensesCount": stats.licenses_count,
        "lastUpdatedAt": stats.last_updated_at
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LicensesQuery {
    license_key: Option<String>,
    slug: Option<String>,
}

async fn licenses_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<LicensesQuery>,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let store = Arc::clone(&state.store);
    let items = tokio::task::spawn_blocking(move || {
        store.list_licenses(q.license_key.as_deref(), q.slug.as_deref())
    })
    .await
    .map_err(internal_err)?
    .map_err(map_storage_err)?;

    Ok(Json(json!({
        "ok": true,
        "items": items
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeltaQuery {
    license_key: Option<String>,
    after_seq: Option<i64>,
    limit: Option<usize>,
}

async fn delta_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<DeltaQuery>,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let license_key = q
        .license_key
        .as_deref()
        .map(normalize_license_key)
        .unwrap_or_default();
    if license_key.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "licenseKey es requerido." })),
        )
            .into_response());
    }

    let after_seq = q.after_seq.unwrap_or(0).max(0);
    let limit = q.limit.unwrap_or(500).clamp(1, 1000);
    let store = Arc::clone(&state.store);
    let res = tokio::task::spawn_blocking(move || store.get_delta(&license_key, after_seq, limit))
        .await
        .map_err(internal_err)?
        .map_err(map_storage_err)?;

    Ok(Json(res))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchPushBody {
    license_key: Option<String>,
    canonical_tenant_id: Option<String>,
    tenant: Option<Value>,
    #[serde(default)]
    items: Vec<BatchPushItemInput>,
}

async fn batch_push_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<BatchPushBody>,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let license_key = body
        .license_key
        .as_deref()
        .map(normalize_license_key)
        .unwrap_or_default();
    if license_key.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "licenseKey es requerido." })),
        )
            .into_response());
    }

    let store = Arc::clone(&state.store);
    let canonical = body.canonical_tenant_id;
    let tenant = body.tenant;
    let items = body.items;
    let outcome = tokio::task::spawn_blocking(move || {
        store.batch_push(&license_key, canonical.as_deref(), tenant, &items)
    })
    .await
    .map_err(internal_err)?
    .map_err(map_storage_err)?;

    if outcome.should_notify_realtime {
        let _ = state.realtime_tx.send(outcome.license_meta);
    }

    Ok(Json(json!({
        "ok": true,
        "licenseKey": outcome.license_key,
        "savedCount": outcome.saved_count,
        "lastSeq": outcome.last_seq
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResetLicenseBody {
    license_key: Option<String>,
    #[serde(default)]
    delete_license_meta: bool,
}

async fn reset_license_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<ResetLicenseBody>,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let license_key = body
        .license_key
        .as_deref()
        .map(normalize_license_key)
        .unwrap_or_default();
    if license_key.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "licenseKey es requerido." })),
        )
            .into_response());
    }

    let store = Arc::clone(&state.store);
    let delete_meta = body.delete_license_meta;
    let key_clone = license_key.clone();
    let outcome = tokio::task::spawn_blocking(move || store.reset_license(&key_clone, delete_meta))
        .await
        .map_err(internal_err)?
        .map_err(map_storage_err)?;

    let notify_meta = outcome.license_meta.unwrap_or_else(|| LicenseMeta {
        license_key,
        canonical_tenant_id: String::new(),
        slug: String::new(),
        last_seq: 0,
        updated_at: Utc::now().to_rfc3339(),
        tenant: None,
    });
    let _ = state.realtime_tx.send(notify_meta);

    Ok(Json(json!({
        "ok": true,
        "deletedCount": outcome.deleted_count
    })))
}

struct SseClientGuard {
    state: Arc<AppState>,
    client_id: String,
}

impl Drop for SseClientGuard {
    fn drop(&mut self) {
        if let Ok(mut clients) = self.state.sse_clients.write() {
            clients.remove(&self.client_id);
        }
    }
}

async fn realtime_sse_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, Response> {
    check_auth(&headers, &state.expected_token)?;
    let client_id = Uuid::new_v4().to_string();
    if let Ok(mut clients) = state.sse_clients.write() {
        clients.insert(client_id.clone(), false);
    }

    let rx = state.realtime_tx.subscribe();
    let connect_id = client_id.clone();
    let initial_payload = json!({ "clientId": connect_id }).to_string();
    let initial = stream::once(async move {
        Ok::<Event, Infallible>(
            Event::default()
                .id(connect_id)
                .event("PB_CONNECT")
                .data(initial_payload),
        )
    });

    let guard = Arc::new(SseClientGuard {
        state: Arc::clone(&state),
        client_id: client_id.clone(),
    });
    let state_for_filter = Arc::clone(&state);

    let updates = BroadcastStream::new(rx).filter_map(move |msg| {
        let _keep_alive_guard = Arc::clone(&guard);
        let meta = match msg {
            Ok(m) => m,
            Err(_) => return None,
        };
        let subscribed = state_for_filter
            .sse_clients
            .read()
            .ok()
            .and_then(|c| c.get(&client_id).copied())
            .unwrap_or(false);
        if !subscribed {
            return None;
        }
        let payload = json!({
            "action": "update",
            "record": {
                "license_key": meta.license_key,
                "canonical_tenant_id": meta.canonical_tenant_id,
                "slug": meta.slug,
                "last_seq": meta.last_seq,
                "updated_at_iso": meta.updated_at
            }
        })
        .to_string();
        Some(Ok::<Event, Infallible>(
            Event::default()
                .event("omnicanal_licenses")
                .data(payload),
        ))
    });

    let combined = initial.chain(updates);
    Ok(Sse::new(combined).keep_alive(KeepAlive::new().interval(Duration::from_secs(20)).text("ping")))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RealtimeSubscribeBody {
    client_id: Option<String>,
    #[serde(default)]
    subscriptions: Vec<String>,
}

async fn realtime_subscribe_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<RealtimeSubscribeBody>,
) -> Result<impl IntoResponse, Response> {
    check_auth(&headers, &state.expected_token)?;
    let Some(client_id) = body.client_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "clientId requerido." })),
        )
            .into_response());
    };

    let wants_licenses = body
        .subscriptions
        .iter()
        .any(|s| s == "omnicanal_licenses" || s == "*");

    if let Ok(mut clients) = state.sse_clients.write() {
        if let Some(entry) = clients.get_mut(client_id) {
            *entry = wants_licenses;
        } else {
            clients.insert(client_id.to_string(), wants_licenses);
        }
    }

    Ok(StatusCode::NO_CONTENT)
}

pub fn build_router(state: Arc<AppState>, public_dir: Option<PathBuf>) -> Router {
    let mut app = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/sync/ping", get(ping_handler))
        .route("/api/omnicanal/licenses", get(licenses_handler))
        .route("/api/omnicanal/delta", get(delta_handler))
        .route("/api/omnicanal/batch-push", post(batch_push_handler))
        .route("/api/omnicanal/reset-license", post(reset_license_handler))
        .route(
            "/api/realtime",
            get(realtime_sse_handler).post(realtime_subscribe_handler),
        )
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(state);

    if let Some(pub_dir) = public_dir {
        let updates_dir = pub_dir.join("app-updates");
        let botas_dir = pub_dir.join("botas");
        let _ = std::fs::create_dir_all(&updates_dir);
        let _ = std::fs::create_dir_all(&botas_dir);
        app = app
            .nest_service("/app-updates", ServeDir::new(updates_dir))
            .nest_service("/botas", ServeDir::new(botas_dir));
    }

    app.layer(CompressionLayer::new())
        .layer(CorsLayer::permissive())
}
