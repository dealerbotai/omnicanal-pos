//! M8 — Comandos Tauri de sistema (portapapeles, diálogos nativos, Excel y eventos de ventana).

use omnicanal_desktop_core::auth;
use omnicanal_desktop_core::excel::{self, ExcelWorkbookInfo, PredefinedExcelFile};
use omnicanal_desktop_core::native_dialogs;
use omnicanal_desktop_core::DesktopEngine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager, State, WebviewWindow, WindowEvent};

type EngineState<'a> = State<'a, Arc<DesktopEngine>>;

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, String> {
    let val = params.unwrap_or_else(|| json!({}));
    serde_json::from_value::<T>(val).map_err(|e| format!("Parámetros inválidos: {e}"))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowStateInfo {
    pub is_maximized: bool,
    pub is_full_screen: bool,
    pub is_mac: bool,
}

fn build_window_state(win: &WebviewWindow) -> WindowStateInfo {
    WindowStateInfo {
        is_maximized: win.is_maximized().unwrap_or(false),
        is_full_screen: win.is_fullscreen().unwrap_or(false),
        is_mac: cfg!(target_os = "macos"),
    }
}

fn attach_window_state_listener(win: &WebviewWindow) {
    let win_emit = win.clone();
    win.on_window_event(move |event| {
        if matches!(event, WindowEvent::Resized(_)) {
            let _ = win_emit.emit("pos:window:state-changed", build_window_state(&win_emit));
        }
    });
}

/// Registra listeners `WindowEvent::Resized` en las ventanas activas para emitir `pos:window:state-changed`.
pub fn install_window_state_events(app: &tauri::AppHandle) {
    for label in ["main", "excel-viewer", "checador-kiosk"] {
        if let Some(win) = app.get_webview_window(label) {
            attach_window_state_listener(&win);
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadClipboardParams {
    include_image: Option<bool>,
    include_text: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParseExcelParams {
    file_path: String,
    sheet_name: Option<String>,
}

#[tauri::command]
pub async fn pos_system_readClipboard(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    let parsed: ReadClipboardParams = parse_params(params)?;
    let include_text = parsed.include_text.unwrap_or(true);
    let include_image = parsed.include_image.unwrap_or(true);
    let content = tauri::async_runtime::spawn_blocking(move || {
        native_dialogs::read_clipboard(include_text, include_image)
    })
    .await
    .map_err(err_str)?;
    Ok(json!({
        "ok": true,
        "text": content.text,
        "imageDataUrl": content.image_data_url,
    }))
}

#[tauri::command]
pub async fn pos_system_getPredefinedExcelFiles(
    engine: EngineState<'_>,
) -> Result<Vec<PredefinedExcelFile>, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    tauri::async_runtime::spawn_blocking(excel::predefined_excel_files)
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn pos_system_pickImageDataUrl(engine: EngineState<'_>) -> Result<Value, String> {
    auth::require_permission(&engine, "config.view").map_err(err_str)?;
    tauri::async_runtime::spawn_blocking(|| {
        let Some(path) = native_dialogs::select_image_dialog()? else {
            return Ok(json!({ "ok": false, "canceled": true }));
        };
        let res = excel::pick_image_data_url_from_path(&path)?;
        serde_json::to_value(res).map_err(|e| e.to_string())
    })
    .await
    .map_err(err_str)?
}

#[tauri::command]
pub async fn pos_system_selectExcelFileDialog(engine: EngineState<'_>) -> Result<Value, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    tauri::async_runtime::spawn_blocking(|| {
        let Some(file_path) = native_dialogs::select_excel_dialog()? else {
            return Ok(json!({ "ok": false, "canceled": true }));
        };
        Ok(json!({ "ok": true, "canceled": false, "filePath": file_path }))
    })
    .await
    .map_err(err_str)?
}

#[tauri::command]
pub async fn pos_system_selectQdfFileDialog(engine: EngineState<'_>) -> Result<Value, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    tauri::async_runtime::spawn_blocking(|| {
        let Some(file_path) = native_dialogs::select_qdf_dialog()? else {
            return Ok(json!({ "ok": false, "canceled": true }));
        };
        Ok(json!({ "ok": true, "canceled": false, "filePath": file_path }))
    })
    .await
    .map_err(err_str)?
}

#[tauri::command]
pub fn pos_system_openExcelViewerWindow(
    app: tauri::AppHandle,
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    let file_path = params.as_ref().and_then(|v| match v {
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        Value::Object(map) => map
            .get("filePath")
            .and_then(|x| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        _ => None,
    });

    if let Some(existing) = app.get_webview_window("excel-viewer") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        if let Some(fp) = file_path {
            let _ = existing.emit("pos:excel:load-file", fp);
        }
        return Ok(json!({ "ok": true }));
    }

    let win = tauri::WebviewWindowBuilder::new(
        &app,
        "excel-viewer",
        tauri::WebviewUrl::App("index.html#/excel-viewer".into()),
    )
    .title("Visor de Hojas de Cálculo Excel — Omnicanal POS")
    .inner_size(1400.0, 900.0)
    .min_inner_size(960.0, 620.0)
    .decorations(false)
    .build()
    .map_err(err_str)?;

    attach_window_state_listener(&win);

    if let Some(fp) = file_path {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(650)).await;
            let _ = win.emit("pos:excel:load-file", fp);
        });
    }

    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn pos_system_parseExcelFile(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<ExcelWorkbookInfo, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    let input: ParseExcelParams = parse_params(params)?;
    tauri::async_runtime::spawn_blocking(move || {
        excel::parse_excel_file(&input.file_path, input.sheet_name.as_deref())
    })
    .await
    .map_err(err_str)
}
