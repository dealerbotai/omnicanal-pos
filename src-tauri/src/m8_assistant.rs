//! M8 — Comandos Tauri para OmniAsistente y Auto-Updater nativo.

use omnicanal_desktop_core::assistant::{
    self, AskAudioParams, AskTextParams, AssistantConfig, GetAssistantConfigParams,
    OmniAssistantResponse, SaveAssistantConfigParams,
};
use omnicanal_desktop_core::{updater, DesktopEngine};
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{Emitter, State};

type EngineState<'a> = State<'a, Arc<DesktopEngine>>;

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, String> {
    let val = params.unwrap_or_else(|| json!({}));
    serde_json::from_value::<T>(val).map_err(|e| format!("Parámetros inválidos: {e}"))
}

#[tauri::command]
pub fn pos_assistant_getConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<AssistantConfig, String> {
    let input: GetAssistantConfigParams = parse_params(params)?;
    assistant::get_config(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_assistant_saveConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<AssistantConfig, String> {
    let input: SaveAssistantConfigParams = parse_params(params)?;
    assistant::save_config(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub async fn pos_assistant_askText(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<OmniAssistantResponse, String> {
    let input: AskTextParams = parse_params(params)?;
    assistant::ask_text(&engine, &input).await.map_err(err_str)
}

#[tauri::command]
pub async fn pos_assistant_askAudio(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<OmniAssistantResponse, String> {
    let input: AskAudioParams = parse_params(params)?;
    assistant::ask_audio(&engine, &input).await.map_err(err_str)
}

#[tauri::command]
pub async fn pos_updater_check(
    app: tauri::AppHandle,
    engine: EngineState<'_>,
) -> Result<Value, String> {
    let app_emit = app.clone();
    updater::check(&engine, env!("CARGO_PKG_VERSION"), move |payload| {
        let _ = app_emit.emit("pos:updater:status", payload);
    })
    .await
    .map_err(err_str)
}

#[tauri::command]
pub async fn pos_updater_download(
    app: tauri::AppHandle,
    engine: EngineState<'_>,
) -> Result<Value, String> {
    let app_emit = app.clone();
    updater::download(&engine, move |payload| {
        let _ = app_emit.emit("pos:updater:status", payload);
    })
    .await
    .map_err(err_str)
}

#[tauri::command]
pub fn pos_updater_install(
    app: tauri::AppHandle,
    engine: EngineState<'_>,
) -> Result<Value, String> {
    let res = updater::install(&engine).map_err(err_str)?;
    app.exit(0);
    Ok(res)
}
