//! M8 — Auto-Updater nativo sobre el servidor propio (`{feed}/latest.yml` + instalador NSIS).
//! Fuente TS: `src/main/ipc/updater.handler.ts`, `src/main/services/own-server.config.ts` y
//! `UpdaterApiContract` en `src/shared/types/contracts/platform.contract.ts`.

use crate::auth::require_auth;
use crate::error::DesktopError;
use crate::sync_client;
use crate::DesktopEngine;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha512};
use std::cmp::Ordering;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

#[derive(Debug, Clone, Default)]
pub struct UpdaterRuntimeState {
    pub latest: Option<UpdateManifest>,
    pub downloaded_path: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateManifest {
    pub version: String,
    pub path: String,
    pub sha512: Option<String>,
    pub release_date: Option<String>,
    pub source_url: String,
}

fn unquote_yaml(raw: &str) -> String {
    let t = raw.trim();
    if t.len() >= 2 && t.starts_with('\'') && t.ends_with('\'') {
        return t[1..t.len() - 1].replace("''", "'");
    }
    if t.len() >= 2 && t.starts_with('"') && t.ends_with('"') {
        return t[1..t.len() - 1].replace("\\\"", "\"");
    }
    t.to_string()
}

/// Parsea `latest.yml` generado por electron-builder sin depender de `serde_yaml`.
pub fn parse_latest_yml(yml: &str, source_url: &str) -> Option<UpdateManifest> {
    let mut version: Option<String> = None;
    let mut top_path: Option<String> = None;
    let mut nested_url: Option<String> = None;
    let mut top_sha512: Option<String> = None;
    let mut nested_sha512: Option<String> = None;
    let mut release_date: Option<String> = None;

    for raw_line in yml.lines() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let is_indented = line.starts_with(' ') || line.starts_with('\t') || trimmed.starts_with("- ");
        let clean = trimmed.strip_prefix("- ").map(str::trim).unwrap_or(trimmed);
        let Some((key, val)) = clean.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let val = unquote_yaml(val);
        if val.is_empty() {
            continue;
        }
        match (key, is_indented) {
            ("version", false) => version = Some(val),
            ("path", false) => top_path = Some(val),
            ("url", false) if top_path.is_none() => top_path = Some(val),
            ("url", true) if nested_url.is_none() => nested_url = Some(val),
            ("sha512", false) => top_sha512 = Some(val),
            ("sha512", true) if nested_sha512.is_none() => nested_sha512 = Some(val),
            ("releaseDate", _) if release_date.is_none() => release_date = Some(val),
            _ => {}
        }
    }

    let version = version.filter(|s| !s.is_empty())?;
    let path = top_path.or(nested_url).filter(|s| !s.is_empty())?;
    Some(UpdateManifest {
        version,
        path,
        sha512: top_sha512.or(nested_sha512),
        release_date,
        source_url: source_url.to_string(),
    })
}

fn split_semver(raw: &str) -> Option<(Vec<u64>, Option<String>)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let no_build = trimmed.split('+').next().unwrap_or(trimmed);
    let (core_str, pre) = match no_build.split_once('-') {
        Some((c, p)) => (c, Some(p.to_string())),
        None => (no_build, None),
    };
    let mut nums = Vec::new();
    for part in core_str.split('.') {
        let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() {
            return None;
        }
        nums.push(digits.parse::<u64>().ok()?);
    }
    if nums.is_empty() {
        return None;
    }
    Some((nums, pre))
}

fn cmp_prerelease(a: &Option<String>, b: &Option<String>) -> Ordering {
    match (a, b) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(pa), Some(pb)) => {
            let ia: Vec<&str> = pa.split('.').collect();
            let ib: Vec<&str> = pb.split('.').collect();
            for (xa, xb) in ia.iter().zip(ib.iter()) {
                let ord = match (xa.parse::<u64>(), xb.parse::<u64>()) {
                    (Ok(na), Ok(nb)) => na.cmp(&nb),
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    (Err(_), Err(_)) => xa.cmp(xb),
                };
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            ia.len().cmp(&ib.len())
        }
    }
}

/// Compara dos versiones SemVer (`candidate > current`).
pub fn is_newer_semver(candidate: &str, current: &str) -> bool {
    let Some((cand_core, cand_pre)) = split_semver(candidate) else {
        return false;
    };
    let Some((curr_core, curr_pre)) = split_semver(current) else {
        return false;
    };
    let max_len = cand_core.len().max(curr_core.len());
    for i in 0..max_len {
        let a = *cand_core.get(i).unwrap_or(&0);
        let b = *curr_core.get(i).unwrap_or(&0);
        if a != b {
            return a > b;
        }
    }
    cmp_prerelease(&cand_pre, &curr_pre) == Ordering::Greater
}

fn emit_error<F: Fn(Value)>(on_status: &F, message: &str) -> Value {
    on_status(json!({
        "status": "error",
        "message": message,
    }));
    json!({
        "ok": false,
        "message": message,
    })
}

fn resolve_installer_url(manifest: &UpdateManifest, feed_url: &str) -> String {
    let lower = manifest.path.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return manifest.path.clone();
    }
    let base = if !feed_url.trim().is_empty() {
        feed_url.trim_end_matches('/')
    } else {
        manifest
            .source_url
            .rsplit_once('/')
            .map(|(b, _)| b)
            .unwrap_or("")
    };
    format!("{}/{}", base, manifest.path.trim_start_matches('/'))
}

fn sanitize_installer_filename(path_str: &str) -> String {
    let base = path_str
        .split(['/', '\\'])
        .next_back()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Omnicanal-POS-Update.exe");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() {
        "Omnicanal-POS-Update.exe".to_string()
    } else {
        clean
    }
}

pub async fn check<F: Fn(Value)>(
    engine: &DesktopEngine,
    current_version: &str,
    on_status: F,
) -> Result<Value, DesktopError> {
    let _ = require_auth(engine)?;
    on_status(json!({
        "status": "checking",
        "message": "Buscando actualizaciones...",
    }));

    let urls = sync_client::get_own_server_urls(engine)?;
    let feed = urls.update_feed_url.trim_end_matches('/');
    if feed.is_empty() {
        return Ok(emit_error(
            &on_status,
            "No hay URL de actualizaciones configurada en el Servidor Propio.",
        ));
    }
    let latest_url = format!("{feed}/latest.yml");

    let mut req = engine
        .http_client
        .get(&latest_url)
        .timeout(Duration::from_secs(15));
    if !urls.token.trim().is_empty() {
        req = req.header("x-bridge-token", urls.token.trim());
    }

    let resp = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            return Ok(emit_error(
                &on_status,
                &format!("Error al verificar actualización desde el Servidor Propio: {e}"),
            ));
        }
    };
    if !resp.status().is_success() {
        return Ok(emit_error(
            &on_status,
            &format!("El servidor respondió HTTP {} al consultar latest.yml.", resp.status()),
        ));
    }

    let body = match resp.text().await {
        Ok(t) => t,
        Err(e) => {
            return Ok(emit_error(
                &on_status,
                &format!("Error leyendo manifiesto latest.yml: {e}"),
            ));
        }
    };

    let Some(manifest) = parse_latest_yml(&body, &latest_url) else {
        return Ok(emit_error(
            &on_status,
            "El manifiesto latest.yml no contiene versión o archivo instalador válido.",
        ));
    };

    if is_newer_semver(&manifest.version, current_version) {
        {
            let mut state = engine.updater_state.lock().map_err(|_| DesktopError::Poisoned)?;
            let changed = state
                .latest
                .as_ref()
                .map(|m| m.version != manifest.version)
                .unwrap_or(true);
            if changed {
                state.downloaded_path = None;
            }
            state.latest = Some(manifest.clone());
        }
        on_status(json!({
            "status": "available",
            "version": manifest.version,
            "releaseDate": manifest.release_date,
            "message": format!("Nueva versión {} disponible.", manifest.version),
        }));
        Ok(json!({
            "ok": true,
            "updateInfo": manifest,
        }))
    } else {
        {
            let mut state = engine.updater_state.lock().map_err(|_| DesktopError::Poisoned)?;
            state.latest = None;
            state.downloaded_path = None;
        }
        on_status(json!({
            "status": "not-available",
            "version": current_version,
            "message": "El sistema está en la última versión.",
        }));
        Ok(json!({
            "ok": true,
            "updateInfo": Value::Null,
        }))
    }
}

pub async fn download<F: Fn(Value)>(
    engine: &DesktopEngine,
    on_status: F,
) -> Result<Value, DesktopError> {
    let _ = require_auth(engine)?;
    let manifest = {
        let state = engine.updater_state.lock().map_err(|_| DesktopError::Poisoned)?;
        state.latest.clone()
    };
    let Some(manifest) = manifest else {
        return Ok(emit_error(
            &on_status,
            "No hay una actualización disponible en caché. Verifica actualizaciones primero.",
        ));
    };

    let urls = sync_client::get_own_server_urls(engine)?;
    let download_url = resolve_installer_url(&manifest, &urls.update_feed_url);

    on_status(json!({
        "status": "downloading",
        "percent": 0,
        "message": "Iniciando descarga...",
    }));

    let mut req = engine
        .http_client
        .get(&download_url)
        .timeout(Duration::from_secs(300));
    if !urls.token.trim().is_empty() {
        req = req.header("x-bridge-token", urls.token.trim());
    }

    let mut resp = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            return Ok(emit_error(
                &on_status,
                &format!("Error al descargar actualización desde el Servidor Propio: {e}"),
            ));
        }
    };
    if !resp.status().is_success() {
        return Ok(emit_error(
            &on_status,
            &format!("Error HTTP {} al descargar instalador.", resp.status()),
        ));
    }

    let total = resp.content_length().unwrap_or(0);
    let file_name = sanitize_installer_filename(&manifest.path);
    let dest_path = std::env::temp_dir().join(format!("omnicanal-update-{file_name}"));
    let mut file = match tokio::fs::File::create(&dest_path).await {
        Ok(f) => f,
        Err(e) => {
            return Ok(emit_error(
                &on_status,
                &format!("No se pudo crear el archivo temporal de actualización: {e}"),
            ));
        }
    };

    let mut hasher = Sha512::new();
    let mut transferred: u64 = 0;
    let mut last_percent: u64 = 0;

    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                if let Err(e) = file.write_all(&chunk).await {
                    let _ = tokio::fs::remove_file(&dest_path).await;
                    return Ok(emit_error(
                        &on_status,
                        &format!("Error al escribir instalador en disco: {e}"),
                    ));
                }
                hasher.update(&chunk);
                transferred += chunk.len() as u64;
                if total > 0 {
                    let pct = ((transferred.saturating_mul(100)) / total).min(100);
                    if pct >= last_percent + 5 || pct == 100 {
                        last_percent = pct;
                        on_status(json!({
                            "status": "downloading",
                            "percent": pct,
                            "transferred": transferred,
                            "total": total,
                            "message": format!("Descargando actualización: {pct}%"),
                        }));
                    }
                }
            }
            Ok(None) => break,
            Err(e) => {
                let _ = tokio::fs::remove_file(&dest_path).await;
                return Ok(emit_error(
                    &on_status,
                    &format!("Error durante la descarga de la actualización: {e}"),
                ));
            }
        }
    }

    if let Err(e) = file.flush().await {
        let _ = tokio::fs::remove_file(&dest_path).await;
        return Ok(emit_error(
            &on_status,
            &format!("Error finalizando escritura del instalador: {e}"),
        ));
    }

    if let Some(expected_sha) = manifest
        .sha512
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let actual_b64 = STANDARD.encode(hasher.finalize());
        if actual_b64 != expected_sha {
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Ok(emit_error(
                &on_status,
                "La verificación SHA-512 del instalador descargado no coincide.",
            ));
        }
    }

    {
        let mut state = engine.updater_state.lock().map_err(|_| DesktopError::Poisoned)?;
        state.downloaded_path = Some(dest_path);
    }

    on_status(json!({
        "status": "downloaded",
        "version": manifest.version,
        "message": "Actualización descargada. Lista para reiniciar.",
    }));

    Ok(json!({ "ok": true }))
}

pub fn install(engine: &DesktopEngine) -> Result<Value, DesktopError> {
    let _ = require_auth(engine)?;
    let path = {
        let state = engine.updater_state.lock().map_err(|_| DesktopError::Poisoned)?;
        state.downloaded_path.clone()
    };
    let Some(path) = path else {
        return Err(DesktopError::Business(
            "No hay ningún instalador descargado listo para aplicar.".into(),
        ));
    };
    if !path.is_file() {
        return Err(DesktopError::Business(
            "El archivo instalador descargado ya no existe en disco.".into(),
        ));
    }
    Command::new(&path).arg("/S").spawn()?;
    Ok(json!({ "ok": true }))
}
