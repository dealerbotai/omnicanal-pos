use omnicanal_desktop_core::auth::{login_local, LoginParams};
use omnicanal_desktop_core::channels::{
    export_meta_catalog_csv, list as list_channels, remove as remove_channel,
    save as save_channel, ExportMetaCatalogParams, ListChannelsParams, RemoveChannelParams,
    SaveChannelParams,
};
use omnicanal_desktop_core::export::{safe_file_name, write_csv_utf8_bom};
use omnicanal_desktop_core::import::{run_csv_fb, RunCsvFbParams};
use omnicanal_desktop_core::DesktopEngine;
use rusqlite::params;
use std::path::PathBuf;
use uuid::Uuid;

fn temp_db_path() -> PathBuf {
    let mut p = std::env::temp_dir();
    p.push(format!("omni-m8-channels-{}.db", Uuid::new_v4()));
    p
}

#[test]
fn m8_channels_crud_tombstone_meta_clearance_import_and_export_bom() {
    let db_path = temp_db_path();
    let engine = DesktopEngine::open_at_path(&db_path).expect("open & migrate pos.db");

    let sess = login_local(
        &engine,
        &LoginParams {
            username: "admin".into(),
            password: "admin123".into(),
            tenant_id: Some("eskinboots".into()),
            license_key: None,
        },
    )
    .expect("admin login");
    assert_eq!(sess.tenant_id, "eskinboots");

    // 1. CRUD completo de canal + tombstone en remove
    let created = save_channel(
        &engine,
        &SaveChannelParams {
            tenant_id: None,
            id: None,
            platform: "woocommerce".into(),
            name: "Tienda Web Oficial".into(),
            store_url: Some("https://eskinboots.com".into()),
            access_token: None,
            api_key: Some("ck_test_123".into()),
            api_secret: Some("cs_secret_456".into()),
            refresh_token: None,
            seller_id: None,
            warehouse_id: Some("main".into()),
            is_active: Some(true),
        },
    )
    .expect("save channel")
    .expect("channel row");
    assert_eq!(created.platform, "woocommerce");
    assert_eq!(created.name, "Tienda Web Oficial");
    assert_eq!(created.has_token, 1);

    let listed = list_channels(&engine, &ListChannelsParams { tenant_id: None }).expect("list");
    assert!(listed.iter().any(|c| c.id == created.id));

    // Editar conservando credenciales cuando vienen vacías
    let updated = save_channel(
        &engine,
        &SaveChannelParams {
            tenant_id: None,
            id: Some(created.id.clone()),
            platform: "woocommerce".into(),
            name: "Tienda Web Eskinboots".into(),
            store_url: Some("https://eskinboots.com".into()),
            access_token: None,
            api_key: None,
            api_secret: None,
            refresh_token: None,
            seller_id: None,
            warehouse_id: Some("main".into()),
            is_active: Some(true),
        },
    )
    .expect("update channel")
    .expect("updated row");
    assert_eq!(updated.name, "Tienda Web Eskinboots");
    assert_eq!(updated.api_key.as_deref(), Some("ck_test_123"));
    assert_eq!(updated.has_token, 1);

    let removed = remove_channel(
        &engine,
        &RemoveChannelParams {
            tenant_id: None,
            id: created.id.clone(),
        },
    )
    .expect("remove channel");
    assert!(removed.ok);

    {
        let conn = engine.conn.lock().unwrap();
        let tomb_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sync_tombstones WHERE tenant_id = ?1 AND table_name = 'sales_channels' AND record_id = ?2",
                params!["eskinboots", created.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(tomb_count, 1, "debe registrar tombstone en sales_channels");
    }

    // 2. Importación CSV estilo Facebook en temp_dir (con medios puntos y variantes)
    let mut csv_path = std::env::temp_dir();
    csv_path.push(format!("omni-fb-import-{}.csv", Uuid::new_v4()));
    let fb_csv = concat!(
        "id,item_group_id,title,description,price,size,color,brand,image_link,link\n",
        "BOTA-01-25.5,BOTA-01,\"The budget for your Ad-Set is too low. It must be at least $50 per day. Bota Vaquera Rodeo\",\"Piel vacuno artesanal\",1850.00,25.5,Café,Eskinboots,https://eskinboots.com/img/bota01.jpg,https://eskinboots.com/p/bota01\n",
        "BOTA-01-26,BOTA-01,\"Bota Vaquera Rodeo\",\"Piel vacuno artesanal\",1850.00,26,Café,Eskinboots,https://eskinboots.com/img/bota01.jpg,https://eskinboots.com/p/bota01\n"
    );
    std::fs::write(&csv_path, fb_csv).expect("write temp fb csv");

    let imported = run_csv_fb(
        &engine,
        &RunCsvFbParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            csv_path: csv_path.to_string_lossy().into_owned(),
        },
    )
    .expect("run_csv_fb");
    assert_eq!(imported.inserted, 1);
    assert_eq!(imported.variants_created, 2);
    assert_eq!(imported.products, 1);
    assert_eq!(imported.sep, ",");

    // 3. Marcar el producto importado en remate (is_clearance = 1 + clearance_price) y exportar CSV Meta
    {
        let conn = engine.conn.lock().unwrap();
        conn.execute(
            "UPDATE products SET is_clearance = 1, clearance_price = 1299.50 WHERE tenant_id = ?1 AND sku = 'BOTA-01'",
            params!["eskinboots"],
        )
        .expect("set clearance");
    }

    let meta = export_meta_catalog_csv(
        &engine,
        &ExportMetaCatalogParams {
            tenant_id: None,
            warehouse_id: Some("main".into()),
            store_base_url: Some("https://eskinboots.com".into()),
            brand_name: Some("Eskinboots".into()),
            currency: Some("MXN".into()),
        },
    )
    .expect("export meta catalog csv");
    assert_eq!(meta.row_count, 2);
    assert!(meta.csv.contains("1850.00 MXN"));
    assert!(meta.csv.contains("1299.50 MXN"));
    assert!(meta
        .preview_rows
        .iter()
        .all(|r| r.sale_price == "1299.50 MXN" && r.price == "1850.00 MXN"));
    assert!(meta.preview_rows.iter().any(|r| r.size == "25.5"));

    // 4. write_csv_utf8_bom y safe_file_name
    assert_eq!(safe_file_name("reporte:ventas/2026"), "reporte-ventas-2026.csv");
    let mut out_csv_path = std::env::temp_dir();
    out_csv_path.push(format!("omni-export-bom-{}.csv", Uuid::new_v4()));
    let written = write_csv_utf8_bom(
        &engine,
        &out_csv_path.to_string_lossy(),
        &meta.csv,
    )
    .expect("write_csv_utf8_bom");
    let raw_bytes = std::fs::read(&written).expect("read exported csv");
    assert!(
        raw_bytes.starts_with(&[0xEF, 0xBB, 0xBF]),
        "el archivo exportado debe comenzar con BOM UTF-8"
    );

    let _ = std::fs::remove_file(&csv_path);
    let _ = std::fs::remove_file(&out_csv_path);
    let _ = std::fs::remove_file(&db_path);
}
