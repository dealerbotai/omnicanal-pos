#![allow(non_snake_case)]

use omnicanal_desktop_core::auth;
use omnicanal_desktop_core::channels::{
    self, ExportMetaCatalogParams, ExportMetaCatalogResult, ListChannelsParams, RemoveChannelParams,
    RemoveChannelResult, SalesChannelRow, SaveChannelParams, SyncChannelNowParams,
    TestChannelConnectionParams,
};
use omnicanal_desktop_core::export;
use omnicanal_desktop_core::import::{self, CsvImportResult, RunCsvFbParams};
use omnicanal_desktop_core::{native_dialogs, sync_client, DesktopEngine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::State;

type EngineState<'a> = State<'a, Arc<DesktopEngine>>;

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, String> {
    let val = params.unwrap_or_else(|| json!({}));
    serde_json::from_value::<T>(val).map_err(|e| format!("Parámetros inválidos: {e}"))
}

fn extract_str(params: &Option<Value>, key: &str) -> Option<String> {
    params
        .as_ref()
        .and_then(|v| v.get(key))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn spawn_bg_sync(engine: &Arc<DesktopEngine>, force_full: bool) {
    if let Ok(Some(sess)) = auth::get_session(engine) {
        if sess.tenant_id != "system" {
            let eng = Arc::clone(engine);
            let tid = sess.tenant_id;
            tauri::async_runtime::spawn(async move {
                let _ = sync_client::run_sync_internal(&eng, Some(&tid), force_full).await;
            });
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveCsvParams {
    #[serde(default)]
    filename: Option<String>,
    #[serde(default)]
    csv: Option<Value>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    path: Option<String>,
}

#[tauri::command]
pub fn pos_channels_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<SalesChannelRow>, String> {
    let input: ListChannelsParams = parse_params(params)?;
    channels::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_channels_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<SalesChannelRow>, String> {
    let input: SaveChannelParams = parse_params(params)?;
    let res = channels::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
pub fn pos_channels_remove(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<RemoveChannelResult, String> {
    let input: RemoveChannelParams = parse_params(params)?;
    let res = channels::remove(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
pub async fn pos_channels_testConnection(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let input: TestChannelConnectionParams = parse_params(params)?;
    channels::test_connection(&engine, &input)
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn pos_channels_syncNow(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let input: SyncChannelNowParams = parse_params(params)?;
    let res = channels::sync_now(&engine, &input).await.map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
pub fn pos_channels_exportMetaCatalogCsv(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<ExportMetaCatalogResult, String> {
    let input: ExportMetaCatalogParams = parse_params(params)?;
    channels::export_meta_catalog_csv(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub async fn pos_channels_saveMetaCatalogFile(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let explicit_path = extract_str(&params, "path");
    let input: ExportMetaCatalogParams = parse_params(params)?;
    let catalog = channels::export_meta_catalog_csv(&engine, &input).map_err(err_str)?;

    let target_path = if let Some(p) = explicit_path {
        p
    } else {
        let default_name = catalog.filename.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            native_dialogs::save_file_dialog(
                "Guardar Catálogo para Facebook e Instagram (Meta Commerce)",
                &default_name,
                "CSV para Catálogo de Meta",
                &["csv"],
            )
        })
        .await
        .map_err(err_str)??;

        let Some(p) = picked else {
            return Ok(json!({ "ok": false, "canceled": true }));
        };
        p
    };

    export::write_csv_utf8_bom(&engine, &target_path, &catalog.csv).map_err(err_str)?;
    Ok(json!({
        "ok": true,
        "path": target_path,
        "rowCount": catalog.row_count,
        "filename": catalog.filename
    }))
}

#[tauri::command]
pub fn pos_import_runCsvFb(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<CsvImportResult, String> {
    let input: RunCsvFbParams = parse_params(params)?;
    let res = import::run_csv_fb(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
pub async fn pos_export_saveCsv(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    auth::require_permission(&engine, "reports.export").map_err(err_str)?;
    let input: SaveCsvParams = parse_params(params)?;
    let csv_str = match input.csv {
        Some(Value::String(s)) => s,
        _ => return Err("No hay datos para exportar".into()),
    };

    let explicit_path = input
        .path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let target_path = if let Some(p) = explicit_path {
        p
    } else {
        let suggested = export::safe_file_name(input.filename.as_deref().unwrap_or("export"));
        let title = input
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Exportar CSV")
            .to_string();

        let picked = tauri::async_runtime::spawn_blocking(move || {
            native_dialogs::save_file_dialog(&title, &suggested, "CSV", &["csv"])
        })
        .await
        .map_err(err_str)??;

        let Some(p) = picked else {
            return Ok(json!({ "ok": false, "canceled": true }));
        };
        p
    };

    export::write_csv_utf8_bom(&engine, &target_path, &csv_str).map_err(err_str)?;
    Ok(json!({
        "ok": true,
        "path": target_path
    }))
}
