use crate::auth::require_permission;
use crate::error::DesktopError;
use crate::DesktopEngine;
use std::path::Path;

pub fn safe_file_name(name: &str) -> String {
    let raw = if name.trim().is_empty() {
        "export"
    } else {
        name
    };
    let mut sanitized = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for ch in raw.chars() {
        if matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            if !prev_dash {
                sanitized.push('-');
                prev_dash = true;
            }
        } else {
            sanitized.push(ch);
            prev_dash = false;
        }
    }
    let base = sanitized.trim();
    let base = if base.is_empty() { "export" } else { base };
    if base.to_ascii_lowercase().ends_with(".csv") {
        base.to_string()
    } else {
        format!("{base}.csv")
    }
}

pub fn write_csv_utf8_bom(
    engine: &DesktopEngine,
    file_path: &str,
    csv: &str,
) -> Result<String, DesktopError> {
    let _ = require_permission(engine, "reports.export")?;
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err(DesktopError::Business(
            "Ruta de archivo CSV inválida".into(),
        ));
    }

    let path = Path::new(trimmed);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let content = format!("\u{FEFF}{csv}");
    std::fs::write(path, content.as_bytes())?;
    Ok(trimmed.to_string())
}
