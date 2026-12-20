//! M8 — Diálogos nativos y portapapeles sin plugins de Tauri.
//! En Windows se usa PowerShell oculto (STA) con System.Windows.Forms; en otros SO los
//! diálogos devuelven `None` (cancelado) y el portapapeles vacío.
//! Todas las funciones son BLOQUEANTES: ejecutarlas con `spawn_blocking`.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardContent {
    pub text: String,
    pub image_data_url: Option<String>,
}

/// Escapa una cadena para literal de PowerShell entre comillas simples.
pub fn ps_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Construye el filtro de WinForms: `Etiqueta|*.a;*.b|Todos los Archivos|*.*`.
pub fn build_filter(label: &str, extensions: &[&str], include_all: bool) -> String {
    let patterns: Vec<String> = extensions.iter().map(|e| format!("*.{e}")).collect();
    let mut filter = format!("{}|{}", label.replace('|', "/"), patterns.join(";"));
    if include_all {
        filter.push_str("|Todos los Archivos|*.*");
    }
    filter
}

pub fn build_open_file_script(title: &str, filter: &str) -> String {
    format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n\
         $ProgressPreference = 'SilentlyContinue'\n\
         Add-Type -AssemblyName System.Windows.Forms\n\
         $owner = New-Object System.Windows.Forms.Form\n\
         $owner.TopMost = $true\n\
         $owner.ShowInTaskbar = $false\n\
         $owner.StartPosition = 'CenterScreen'\n\
         $d = New-Object System.Windows.Forms.OpenFileDialog\n\
         $d.Title = {title}\n\
         $d.Filter = {filter}\n\
         $d.Multiselect = $false\n\
         $d.CheckFileExists = $true\n\
         if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.FileName) }}\n\
         $owner.Dispose()\n",
        title = ps_single_quote(title),
        filter = ps_single_quote(filter)
    )
}

pub fn build_save_file_script(title: &str, default_filename: &str, filter: &str) -> String {
    format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n\
         $ProgressPreference = 'SilentlyContinue'\n\
         Add-Type -AssemblyName System.Windows.Forms\n\
         $owner = New-Object System.Windows.Forms.Form\n\
         $owner.TopMost = $true\n\
         $owner.ShowInTaskbar = $false\n\
         $owner.StartPosition = 'CenterScreen'\n\
         $d = New-Object System.Windows.Forms.SaveFileDialog\n\
         $d.Title = {title}\n\
         $d.FileName = {default_filename}\n\
         $d.Filter = {filter}\n\
         $d.OverwritePrompt = $true\n\
         $d.AddExtension = $true\n\
         if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.FileName) }}\n\
         $owner.Dispose()\n",
        title = ps_single_quote(title),
        default_filename = ps_single_quote(default_filename),
        filter = ps_single_quote(filter)
    )
}

#[cfg(windows)]
fn run_powershell(script: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    // -EncodedCommand: UTF-16LE en Base64 (evita problemas de comillas/codificación).
    let utf16: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let encoded = STANDARD.encode(utf16);
    let mut cmd = Command::new("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-WindowStyle",
        "Hidden",
        "-EncodedCommand",
        &encoded,
    ]);
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let out = cmd
        .output()
        .map_err(|e| format!("No se pudo ejecutar PowerShell: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(not(windows))]
fn run_powershell(_script: &str) -> Result<String, String> {
    let _ = &STANDARD;
    Err("PowerShell no disponible en este sistema operativo".into())
}

/// Abre un diálogo "Abrir archivo". `Ok(None)` = cancelado (o SO sin soporte).
pub fn open_file_dialog(
    title: &str,
    filter_label: &str,
    extensions: &[&str],
    include_all: bool,
) -> Result<Option<String>, String> {
    if !cfg!(windows) {
        return Ok(None);
    }
    let script = build_open_file_script(title, &build_filter(filter_label, extensions, include_all));
    let out = run_powershell(&script)?;
    let path = out.trim().trim_start_matches('\u{feff}').to_string();
    Ok(if path.is_empty() { None } else { Some(path) })
}

pub fn select_image_dialog() -> Result<Option<String>, String> {
    open_file_dialog(
        "Seleccionar Logotipo de la Empresa",
        "Imágenes (PNG, JPG, WEBP, SVG)",
        &["png", "jpg", "jpeg", "webp", "svg"],
        false,
    )
}

pub fn select_excel_dialog() -> Result<Option<String>, String> {
    open_file_dialog(
        "Seleccionar Archivo de Hoja de Cálculo (Excel / CSV)",
        "Libros de Excel (*.xlsx, *.xlsm, *.xls, *.csv)",
        &["xlsx", "xlsm", "xls", "csv"],
        true,
    )
}

pub fn select_qdf_dialog() -> Result<Option<String>, String> {
    open_file_dialog(
        "Importar diseño de Label Matrix (.qdf)",
        "Diseños Label Matrix (*.qdf)",
        &["qdf"],
        true,
    )
}

/// Abre un diálogo "Guardar archivo". `Ok(None)` = cancelado (o SO sin soporte).
pub fn save_file_dialog(
    title: &str,
    default_filename: &str,
    filter_label: &str,
    extensions: &[&str],
) -> Result<Option<String>, String> {
    if !cfg!(windows) {
        return Ok(None);
    }
    let exts = if extensions.is_empty() {
        &["*"][..]
    } else {
        extensions
    };
    let script = build_save_file_script(
        title,
        default_filename,
        &build_filter(filter_label, exts, true),
    );
    let out = run_powershell(&script)?;
    let path = out.trim().trim_start_matches('\u{feff}').to_string();
    Ok(if path.is_empty() { None } else { Some(path) })
}

pub fn build_clipboard_script(include_text: bool, include_image: bool) -> String {
    let mut s = String::from(
        "$ProgressPreference = 'SilentlyContinue'\n\
         Add-Type -AssemblyName System.Windows.Forms\n\
         Add-Type -AssemblyName System.Drawing\n",
    );
    if include_text {
        s.push_str(
            "try { $t = [System.Windows.Forms.Clipboard]::GetText(); \
             if ($t) { [Console]::Out.WriteLine('T:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t))) } } catch {}\n",
        );
    }
    if include_image {
        s.push_str(
            "try { $img = [System.Windows.Forms.Clipboard]::GetImage(); \
             if ($img) { \
               $max = 1000; $w = $img.Width; $h = $img.Height; $bmp = $img; \
               if ($w -gt $max -or $h -gt $max) { \
                 if ($w -ge $h) { $nw = $max; $nh = [int][Math]::Max(1, [Math]::Round($h * $max / $w)) } \
                 else { $nh = $max; $nw = [int][Math]::Max(1, [Math]::Round($w * $max / $h)) } \
                 $bmp = New-Object System.Drawing.Bitmap($img, $nw, $nh) } \
               $ms = New-Object System.IO.MemoryStream; \
               $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); \
               [Console]::Out.WriteLine('I:' + [Convert]::ToBase64String($ms.ToArray())) } } catch {}\n",
        );
    }
    s
}

/// Parsea la salida del script de portapapeles (líneas `T:<b64>` / `I:<b64 png>`).
pub fn parse_clipboard_output(out: &str) -> ClipboardContent {
    let mut content = ClipboardContent::default();
    for line in out.lines() {
        let line = line.trim();
        if let Some(b64) = line.strip_prefix("T:") {
            if let Ok(bytes) = STANDARD.decode(b64) {
                content.text = String::from_utf8_lossy(&bytes).into_owned();
            }
        } else if let Some(b64) = line.strip_prefix("I:") {
            if !b64.is_empty() {
                content.image_data_url = Some(format!("data:image/png;base64,{b64}"));
            }
        }
    }
    content
}

pub fn read_clipboard(include_text: bool, include_image: bool) -> ClipboardContent {
    if !cfg!(windows) || (!include_text && !include_image) {
        return ClipboardContent::default();
    }
    match run_powershell(&build_clipboard_script(include_text, include_image)) {
        Ok(out) => parse_clipboard_output(&out),
        Err(_) => ClipboardContent::default(),
    }
}
