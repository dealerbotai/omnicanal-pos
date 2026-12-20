use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use omnicanal_sync_server::import_pb::import_from_pocketbase_db;
use omnicanal_sync_server::server::{build_router, AppState};
use omnicanal_sync_server::storage::ShardedSyncStore;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use tower::ServiceExt;

fn temp_dir(tag: &str) -> PathBuf {
    let mut p = std::env::temp_dir();
    p.push(format!("omni-rust-test-{tag}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&p).unwrap();
    p
}

async fn read_json(res: axum::response::Response) -> (StatusCode, Value) {
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let val: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, val)
}

#[tokio::test]
async fn full_sync_protocol_auth_idempotency_sharding_and_reset() {
    let dir = temp_dir("proto");
    let store = Arc::new(ShardedSyncStore::open(&dir).unwrap());
    let state = AppState::new(Arc::clone(&store), "SECRET-TOKEN".into(), "TEST-HOST".into());
    let app = build_router(state, None);

    // 1. Auth 401 sin token y 200 con token válido
    let (st_unauth, _) = read_json(
        app.clone()
            .oneshot(Request::builder().uri("/api/sync/ping").body(Body::empty()).unwrap())
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_unauth, StatusCode::UNAUTHORIZED);

    let (st_ping, ping_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .uri("/api/sync/ping")
                    .header("x-bridge-token", "SECRET-TOKEN")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_ping, StatusCode::OK);
    assert_eq!(ping_json["mode"], "pocketbase");
    assert_eq!(ping_json["nativeRust"], true);

    // 2. batch-push inicial para LIC-A
    let push_body = json!({
        "licenseKey": "lic-a",
        "canonicalTenantId": "tenant-a",
        "tenant": { "id": "tenant-a", "slug": "zapateria-a", "name": "Zapatería A" },
        "items": [
            {
                "tableName": "products",
                "recordId": "p1",
                "isDeleted": false,
                "row": { "id": "p1", "name": "Bota 25½", "price": 1200 }
            },
            {
                "tableName": "products",
                "recordId": "p2",
                "isDeleted": false,
                "row": { "id": "p2", "price": 900, "name": "Botín" }
            }
        ]
    });

    let (st_push1, push1_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/omnicanal/batch-push")
                    .header("x-bridge-token", "SECRET-TOKEN")
                    .header("content-type", "application/json")
                    .body(Body::from(push_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_push1, StatusCode::OK);
    assert_eq!(push1_json["savedCount"], 2);
    assert_eq!(push1_json["lastSeq"], 2);

    // 3. Reenviar mismas filas con claves en distinto orden -> savedCount == 0, lastSeq == 2
    let push_dup = json!({
        "licenseKey": "LIC-A",
        "items": [
            {
                "tableName": "products",
                "recordId": "p1",
                "isDeleted": false,
                "row": { "price": 1200, "id": "p1", "name": "Bota 25½" }
            }
        ]
    });
    let (st_push2, push2_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/omnicanal/batch-push")
                    .header("authorization", "Bearer SECRET-TOKEN")
                    .header("content-type", "application/json")
                    .body(Body::from(push_dup.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_push2, StatusCode::OK);
    assert_eq!(push2_json["savedCount"], 0);
    assert_eq!(push2_json["lastSeq"], 2);

    // 4. Delta paginado limit=1
    let (st_d1, d1_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .uri("/api/omnicanal/delta?licenseKey=LIC-A&afterSeq=0&limit=1")
                    .header("x-bridge-token", "SECRET-TOKEN")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_d1, StatusCode::OK);
    assert_eq!(d1_json["hasMore"], true);
    assert_eq!(d1_json["nextSeq"], 1);
    assert_eq!(d1_json["items"].as_array().unwrap().len(), 1);

    // 5. Aislamiento entre LIC-A y LIC-B
    let push_b = json!({
        "licenseKey": "LIC-B",
        "canonicalTenantId": "tenant-b",
        "items": [
            { "tableName": "products", "recordId": "pb1", "isDeleted": false, "row": { "id": "pb1" } }
        ]
    });
    let (st_b, b_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/omnicanal/batch-push")
                    .header("x-bridge-token", "SECRET-TOKEN")
                    .header("content-type", "application/json")
                    .body(Body::from(push_b.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_b, StatusCode::OK);
    assert_eq!(b_json["lastSeq"], 1);

    // 6. Reset license LIC-A no afecta LIC-B
    let (st_rst, rst_json) = read_json(
        app.clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/omnicanal/reset-license")
                    .header("x-bridge-token", "SECRET-TOKEN")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"licenseKey":"LIC-A","deleteLicenseMeta":false}"#))
                    .unwrap(),
            )
            .await
            .unwrap(),
    )
    .await;
    assert_eq!(st_rst, StatusCode::OK);
    assert_eq!(rst_json["deletedCount"], 2);

    let (st_db, db_json) = read_json(
        app.oneshot(
            Request::builder()
                .uri("/api/omnicanal/delta?licenseKey=LIC-B&afterSeq=0&limit=10")
                .header("x-bridge-token", "SECRET-TOKEN")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap(),
    )
    .await;
    assert_eq!(st_db, StatusCode::OK);
    assert_eq!(db_json["items"].as_array().unwrap().len(), 1);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn imports_simulated_pocketbase_sqlite_db() {
    let dir = temp_dir("pbimport");
    let pb_db = dir.join("pb_data_sim.db");
    {
        let conn = Connection::open(&pb_db).unwrap();
        conn.execute_batch(
            "CREATE TABLE omnicanal_licenses (
                license_key TEXT, canonical_tenant_id TEXT, slug TEXT,
                tenant_json TEXT, last_seq INTEGER, updated_at_iso TEXT
            );
            CREATE TABLE omnicanal_records (
                sync_key TEXT, license_key TEXT, table_name TEXT, record_id TEXT,
                row_json TEXT, is_deleted INTEGER, seq INTEGER, updated_at_iso TEXT
            );",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO omnicanal_licenses VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                "ESKIN-001",
                "eskinboots",
                "eskinboots",
                r#"{"id":"eskinboots","slug":"eskinboots"}"#,
                7,
                "2026-12-17T00:00:00Z"
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO omnicanal_records VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                "ESKIN-001::sales::s1",
                "ESKIN-001",
                "sales",
                "s1",
                r#"{"id":"s1","total_amount":1500}"#,
                0,
                7,
                "2026-12-17T00:00:00Z"
            ],
        )
        .unwrap();
    }

    let store_dir = dir.join("rust_sync");
    let store = ShardedSyncStore::open(&store_dir).unwrap();
    let summary = import_from_pocketbase_db(&store, &pb_db).unwrap();
    assert_eq!(summary.licenses_imported, 1);
    assert_eq!(summary.records_imported, 1);

    let delta = store.get_delta("ESKIN-001", 0, 100).unwrap();
    assert_eq!(delta.remote_last_seq, 7);
    assert_eq!(delta.items.len(), 1);
    assert_eq!(delta.items[0].record_id, "s1");

    let _ = std::fs::remove_dir_all(&dir);
}
