//! M8 — Lectura nativa de libros Excel (.xlsx/.xlsm) y CSV, archivos predefinidos
//! y conversión de imágenes a data URL. Sin dependencias nuevas (solo `zip`, `base64`, `serde`).
//! Contrato: `ExcelWorkbookInfo` / `PredefinedExcelFile` de `platform.contract.ts`.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{Number, Value};
use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelSheetData {
    pub sheet_name: String,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<Value>>,
    pub total_rows: usize,
    pub total_cols: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelWorkbookInfo {
    pub ok: bool,
    pub file_path: String,
    pub file_name: String,
    pub file_size: u64,
    pub sheet_names: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_sheet_data: Option<ExcelSheetData>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PredefinedExcelFile {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDataUrlResult {
    pub ok: bool,
    pub data_url: String,
    pub filename: String,
}

// ----------------------------------------------------------------------------
// Utilidades puras
// ----------------------------------------------------------------------------

pub fn mime_for_extension(ext: &str) -> &'static str {
    match ext.trim_start_matches('.').to_ascii_lowercase().as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "image/jpeg",
    }
}

fn file_name_of(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Lee una imagen del disco y la devuelve como data URL (sin redimensionar).
pub fn pick_image_data_url_from_path(path: &str) -> Result<ImageDataUrlResult, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("No se pudo leer la imagen: {e}"))?;
    let ext = Path::new(path)
        .extension()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mime = mime_for_extension(&ext);
    Ok(ImageDataUrlResult {
        ok: true,
        data_url: format!("data:{mime};base64,{}", STANDARD.encode(&bytes)),
        filename: file_name_of(path),
    })
}

fn downloads_dir() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_default();
    home.join("Downloads")
}

pub fn predefined_excel_files() -> Vec<PredefinedExcelFile> {
    let cwd = std::env::current_dir().unwrap_or_default();
    predefined_excel_files_from(&cwd, &downloads_dir())
}

pub fn predefined_excel_files_from(cwd: &Path, downloads: &Path) -> Vec<PredefinedExcelFile> {
    let candidates: [(&str, Vec<PathBuf>, &str); 2] = [
        (
            "Barranca Boots Consolidado (166 Hojas)",
            vec![
                cwd.join("Consolidado_Barranca_Boots.xlsx"),
                downloads.join("Barranca_Boots_Consolidado.xlsx"),
                downloads.join("Consolidado_Barranca_Boots.xlsx"),
            ],
            "Pedidos de clientes, 3,196 facturas/remisiones COREM, tabulador de destajos LFT, avances de planta y piochas.",
        ),
        (
            "Inventario Materiales Octubre 2026",
            vec![
                cwd.join("INVENTARIO  MATERIALES 2026 OCT.xlsx"),
                downloads.join("INVENTARIO  MATERIALES 2026 OCT.xlsx"),
            ],
            "Catálogo de materias primas e insumos industriales de calzado con precios y clasificaciones.",
        ),
    ];
    let mut found = Vec::new();
    for (name, paths, description) in candidates {
        if let Some(hit) = paths.iter().find(|p| p.is_file()) {
            let size = std::fs::metadata(hit).map(|m| m.len()).unwrap_or(0);
            found.push(PredefinedExcelFile {
                name: name.to_string(),
                path: hit.to_string_lossy().into_owned(),
                size,
                description: description.to_string(),
            });
        }
    }
    found
}

// ----------------------------------------------------------------------------
// CSV (RFC 4180)
// ----------------------------------------------------------------------------

pub fn parse_csv(text: &str, delimiter: char) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut field_started = false;
    let mut chars = text.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(ch);
            }
            continue;
        }
        if ch == '"' && field.is_empty() {
            in_quotes = true;
            field_started = true;
        } else if ch == delimiter {
            row.push(std::mem::take(&mut field));
            field_started = true;
        } else if ch == '\r' || ch == '\n' {
            if ch == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            if field_started || !field.is_empty() || !row.is_empty() {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            } else {
                rows.push(Vec::new());
            }
            field_started = false;
        } else {
            field.push(ch);
            field_started = true;
        }
    }
    if field_started || !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

fn detect_delimiter(text: &str) -> char {
    let first = text.lines().next().unwrap_or("");
    let count = |c: char| first.chars().filter(|x| *x == c).count();
    let (comma, semi, tab) = (count(','), count(';'), count('\t'));
    if semi > comma && semi >= tab {
        ';'
    } else if tab > comma && tab > semi {
        '\t'
    } else {
        ','
    }
}

// ----------------------------------------------------------------------------
// XML mínimo
// ----------------------------------------------------------------------------

enum Ev {
    Start {
        name: String,
        attrs: Vec<(String, String)>,
        self_closing: bool,
    },
    End(String),
    Text(String),
}

fn local_name(name: &str) -> &str {
    name.rsplit_once(':').map(|(_, l)| l).unwrap_or(name)
}

fn decode_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let tail = &rest[pos..];
        if let Some(semi) = tail.find(';') {
            let ent = &tail[1..semi];
            let dec = match ent {
                "lt" => Some('<'),
                "gt" => Some('>'),
                "amp" => Some('&'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                    u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32)
                }
                _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(c) = dec {
                out.push(c);
                rest = &tail[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &tail[1..];
    }
    out.push_str(rest);
    out
}

fn parse_attrs(s: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut rest = s.trim_start();
    while let Some(eq) = rest.find('=') {
        let key = rest[..eq].trim().to_string();
        let after = rest[eq + 1..].trim_start();
        let Some(q) = after.chars().next().filter(|c| *c == '"' || *c == '\'') else {
            break;
        };
        let body = &after[1..];
        let Some(end) = body.find(q) else { break };
        out.push((key, decode_entities(&body[..end])));
        rest = body[end + 1..].trim_start();
    }
    out
}

fn attr<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(k, _)| k == key)
        .or_else(|| attrs.iter().find(|(k, _)| local_name(k) == key))
        .map(|(_, v)| v.as_str())
}

fn scan_xml(xml: &str) -> Vec<Ev> {
    let mut evs = Vec::new();
    let mut i = 0usize;
    let len = xml.len();
    while i < len {
        let rest = &xml[i..];
        if !rest.starts_with('<') {
            let end = rest.find('<').unwrap_or(rest.len());
            evs.push(Ev::Text(decode_entities(&rest[..end])));
            i += end;
            continue;
        }
        if rest.starts_with("<!--") {
            i += rest.find("-->").map(|p| p + 3).unwrap_or(rest.len());
            continue;
        }
        if rest.starts_with("<![CDATA[") {
            let end = rest.find("]]>").unwrap_or(rest.len());
            evs.push(Ev::Text(rest[9..end.max(9)].to_string()));
            i += (end + 3).min(rest.len());
            continue;
        }
        if rest.starts_with("<?") || rest.starts_with("<!") {
            i += rest.find('>').map(|p| p + 1).unwrap_or(rest.len());
            continue;
        }
        let mut quote: Option<u8> = None;
        let mut gt: Option<usize> = None;
        for (idx, b) in rest.bytes().enumerate().skip(1) {
            match quote {
                Some(q) => {
                    if b == q {
                        quote = None;
                    }
                }
                None => {
                    if b == b'"' || b == b'\'' {
                        quote = Some(b);
                    } else if b == b'>' {
                        gt = Some(idx);
                        break;
                    }
                }
            }
        }
        let Some(gt) = gt else { break };
        let inside = rest[1..gt].trim();
        i += gt + 1;
        if inside.is_empty() {
            continue;
        }
        if let Some(stripped) = inside.strip_prefix('/') {
            evs.push(Ev::End(local_name(stripped.trim()).to_string()));
        } else {
            let self_closing = inside.ends_with('/');
            let body = if self_closing {
                inside[..inside.len() - 1].trim_end()
            } else {
                inside
            };
            let split = body.find(char::is_whitespace).unwrap_or(body.len());
            evs.push(Ev::Start {
                name: local_name(&body[..split]).to_string(),
                attrs: parse_attrs(&body[split..]),
                self_closing,
            });
        }
    }
    evs
}

// ----------------------------------------------------------------------------
// XLSX
// ----------------------------------------------------------------------------

fn read_entry(archive: &mut ZipArchive<File>, name: &str) -> Option<String> {
    let mut buf = Vec::new();
    if let Ok(mut e) = archive.by_name(name) {
        e.read_to_end(&mut buf).ok()?;
        return Some(String::from_utf8_lossy(&buf).into_owned());
    }
    let idx = (0..archive.len()).find(|&i| {
        archive
            .by_index(i)
            .map(|e| e.name().eq_ignore_ascii_case(name))
            .unwrap_or(false)
    })?;
    let mut e = archive.by_index(idx).ok()?;
    e.read_to_end(&mut buf).ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn normalize_target(target: &str) -> String {
    let t = target.trim().replace('\\', "/");
    let full = if let Some(abs) = t.strip_prefix('/') {
        abs.to_string()
    } else if t.starts_with("xl/") {
        t
    } else {
        format!("xl/{t}")
    };
    let mut parts: Vec<&str> = Vec::new();
    for seg in full.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

fn parse_shared_strings(xml: &str) -> Vec<String> {
    let mut out = Vec::new();
    let (mut in_si, mut in_t, mut in_rph) = (false, false, false);
    let mut cur = String::new();
    for ev in scan_xml(xml) {
        match ev {
            Ev::Start { name, self_closing, .. } => match name.as_str() {
                "si" => {
                    cur.clear();
                    if self_closing {
                        out.push(String::new());
                    } else {
                        in_si = true;
                    }
                }
                "rPh" if in_si && !self_closing => in_rph = true,
                "t" if in_si && !in_rph && !self_closing => in_t = true,
                _ => {}
            },
            Ev::End(name) => match name.as_str() {
                "si" if in_si => {
                    out.push(std::mem::take(&mut cur));
                    in_si = false;
                    in_t = false;
                    in_rph = false;
                }
                "rPh" => in_rph = false,
                "t" => in_t = false,
                _ => {}
            },
            Ev::Text(t) if in_si && in_t && !in_rph => cur.push_str(&t),
            _ => {}
        }
    }
    out
}

fn parse_cell_ref(r: &str) -> Option<(usize, usize)> {
    let (mut col, mut row) = (0usize, 0usize);
    let (mut seen_col, mut seen_row) = (false, false);
    for ch in r.trim().chars() {
        if ch.is_ascii_alphabetic() && !seen_row {
            seen_col = true;
            col = col * 26 + (ch.to_ascii_uppercase() as usize - 'A' as usize + 1);
        } else if ch.is_ascii_digit() {
            seen_row = true;
            row = row * 10 + (ch as usize - '0' as usize);
        } else if ch != '$' {
            return None;
        }
    }
    if seen_col && seen_row && col > 0 && row > 0 {
        Some((row - 1, col - 1))
    } else {
        None
    }
}

fn number_value(raw: &str) -> Value {
    let t = raw.trim();
    match t.parse::<f64>() {
        Ok(n) if n.is_finite() => {
            if n.fract() == 0.0 && n.abs() < 1e15 {
                Value::from(n as i64)
            } else {
                Number::from_f64(n).map(Value::Number).unwrap_or_else(|| Value::String(t.into()))
            }
        }
        _ => Value::String(raw.to_string()),
    }
}

fn parse_worksheet_rows(xml: &str, shared: &[String]) -> Vec<Vec<Value>> {
    let mut grid: BTreeMap<usize, BTreeMap<usize, Value>> = BTreeMap::new();
    let (mut cur_row, mut next_col) = (0usize, 0usize);
    let (mut in_cell, mut in_v, mut in_is, mut in_t) = (false, false, false, false);
    let (mut cell_row, mut cell_col) = (0usize, 0usize);
    let mut cell_type = String::new();
    let (mut v_buf, mut is_buf) = (String::new(), String::new());

    for ev in scan_xml(xml) {
        match ev {
            Ev::Start { name, attrs, self_closing } => match name.as_str() {
                "row" => {
                    if let Some(n) = attr(&attrs, "r").and_then(|r| r.trim().parse::<usize>().ok()) {
                        if n > 0 {
                            cur_row = n - 1;
                        }
                    }
                    next_col = 0;
                    if self_closing {
                        cur_row += 1;
                    }
                }
                "c" => {
                    let (r, c) = attr(&attrs, "r")
                        .and_then(parse_cell_ref)
                        .unwrap_or((cur_row, next_col));
                    cell_row = r;
                    cell_col = c;
                    next_col = c + 1;
                    cell_type = attr(&attrs, "t").unwrap_or("").to_string();
                    v_buf.clear();
                    is_buf.clear();
                    in_v = false;
                    in_is = false;
                    in_t = false;
                    in_cell = !self_closing;
                }
                "v" if in_cell && !self_closing => in_v = true,
                "is" if in_cell && !self_closing => in_is = true,
                "t" if in_cell && in_is && !self_closing => in_t = true,
                _ => {}
            },
            Ev::End(name) => match name.as_str() {
                "row" => cur_row += 1,
                "v" => in_v = false,
                "t" => in_t = false,
                "is" => in_is = false,
                "c" if in_cell => {
                    let val = match cell_type.as_str() {
                        "s" => Value::String(
                            v_buf
                                .trim()
                                .parse::<usize>()
                                .ok()
                                .and_then(|i| shared.get(i))
                                .cloned()
                                .unwrap_or_default(),
                        ),
                        "inlineStr" => Value::String(is_buf.clone()),
                        "b" => Value::Bool(v_buf.trim() == "1"),
                        "str" | "e" | "d" => Value::String(v_buf.clone()),
                        _ => {
                            if v_buf.trim().is_empty() {
                                Value::String(String::new())
                            } else {
                                number_value(&v_buf)
                            }
                        }
                    };
                    if val != Value::String(String::new()) {
                        grid.entry(cell_row).or_default().insert(cell_col, val);
                    }
                    in_cell = false;
                }
                _ => {}
            },
            Ev::Text(t) if in_cell => {
                if in_v {
                    v_buf.push_str(&t);
                } else if in_is && in_t {
                    is_buf.push_str(&t);
                }
            }
            _ => {}
        }
    }

    let Some((&max_row, _)) = grid.iter().next_back() else {
        return Vec::new();
    };
    let mut rows = Vec::with_capacity(max_row + 1);
    for r in 0..=max_row {
        match grid.get(&r) {
            Some(cols) => {
                let max_col = cols.keys().next_back().copied().unwrap_or(0);
                let mut v = vec![Value::String(String::new()); max_col + 1];
                for (c, val) in cols {
                    v[*c] = val.clone();
                }
                rows.push(v);
            }
            None => rows.push(Vec::new()),
        }
    }
    rows
}

fn cell_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.trim().to_string(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// Construye headers (fila 0) + filas rellenadas al ancho máximo (equivalente a `defval: ''`).
pub fn build_sheet_data(sheet_name: &str, mut raw: Vec<Vec<Value>>) -> ExcelSheetData {
    let width = raw.iter().map(Vec::len).max().unwrap_or(0);
    for r in raw.iter_mut() {
        r.resize(width, Value::String(String::new()));
    }
    let headers: Vec<String> = if raw.is_empty() {
        Vec::new()
    } else {
        raw[0]
            .iter()
            .enumerate()
            .map(|(i, h)| {
                let t = cell_text(h);
                if t.is_empty() {
                    format!("Columna {}", i + 1)
                } else {
                    t
                }
            })
            .collect()
    };
    let rows: Vec<Vec<Value>> = if raw.is_empty() { Vec::new() } else { raw.split_off(1) };
    ExcelSheetData {
        sheet_name: sheet_name.to_string(),
        total_rows: rows.len(),
        total_cols: headers.len(),
        headers,
        rows,
    }
}

fn parse_xlsx(path: &str, sheet_name: Option<&str>) -> Result<(Vec<String>, ExcelSheetData), String> {
    let file = File::open(path).map_err(|e| format!("{e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Archivo XLSX inválido: {e}"))?;
    let wb_xml = read_entry(&mut archive, "xl/workbook.xml")
        .ok_or_else(|| "El libro no contiene xl/workbook.xml".to_string())?;
    let rels_xml = read_entry(&mut archive, "xl/_rels/workbook.xml.rels").unwrap_or_default();

    let mut rels: HashMap<String, String> = HashMap::new();
    for ev in scan_xml(&rels_xml) {
        if let Ev::Start { name, attrs, .. } = ev {
            if name == "Relationship" {
                if let (Some(id), Some(t)) = (attr(&attrs, "Id"), attr(&attrs, "Target")) {
                    rels.insert(id.to_string(), t.to_string());
                }
            }
        }
    }

    // (nombre, ruta interna)
    let mut sheets: Vec<(String, String)> = Vec::new();
    for ev in scan_xml(&wb_xml) {
        if let Ev::Start { name, attrs, .. } = ev {
            if name == "sheet" {
                let sname = attr(&attrs, "name").unwrap_or("").to_string();
                let rid = attrs
                    .iter()
                    .find(|(k, _)| k == "r:id" || k.ends_with(":id"))
                    .map(|(_, v)| v.as_str());
                let target = rid
                    .and_then(|id| rels.get(id))
                    .map(|t| normalize_target(t))
                    .unwrap_or_else(|| format!("xl/worksheets/sheet{}.xml", sheets.len() + 1));
                sheets.push((sname, target));
            }
        }
    }
    let names: Vec<String> = sheets.iter().map(|(n, _)| n.clone()).collect();

    let chosen: Option<&(String, String)> = match sheet_name {
        Some(n) => sheets.iter().find(|(sn, _)| sn == n),
        None => sheets.first(),
    };
    let shown_name = sheet_name
        .map(str::to_string)
        .or_else(|| sheets.first().map(|(n, _)| n.clone()))
        .unwrap_or_else(|| "Hoja1".to_string());

    let Some((_, sheet_path)) = chosen else {
        return Ok((names, build_sheet_data(&shown_name, Vec::new())));
    };
    let shared = read_entry(&mut archive, "xl/sharedStrings.xml")
        .map(|x| parse_shared_strings(&x))
        .unwrap_or_default();
    let sheet_xml = read_entry(&mut archive, sheet_path)
        .ok_or_else(|| format!("No se encontró la hoja interna {sheet_path}"))?;
    let rows = parse_worksheet_rows(&sheet_xml, &shared);
    Ok((names, build_sheet_data(&shown_name, rows)))
}

// ----------------------------------------------------------------------------
// API pública
// ----------------------------------------------------------------------------

fn failure(file_path: &str, file_name: String, size: u64, error: String) -> ExcelWorkbookInfo {
    ExcelWorkbookInfo {
        ok: false,
        file_path: file_path.to_string(),
        file_name,
        file_size: size,
        sheet_names: Vec::new(),
        active_sheet_data: None,
        error: Some(error),
    }
}

/// Lee un libro .xlsx/.xlsm o .csv. Con `sheet_name` informado `sheet_names` va vacío
/// (mismo comportamiento que el handler Electron).
pub fn parse_excel_file(file_path: &str, sheet_name: Option<&str>) -> ExcelWorkbookInfo {
    let sheet_name = sheet_name.filter(|s| !s.is_empty());
    let path = Path::new(file_path);
    if file_path.is_empty() || !path.is_file() {
        return failure(
            file_path,
            String::new(),
            0,
            "El archivo especificado no existe o la ruta no es accesible.".into(),
        );
    }
    let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let file_name = file_name_of(file_path);
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    let mut magic = [0u8; 4];
    if let Ok(mut f) = File::open(path) {
        let _ = f.read(&mut magic);
    }

    let result: Result<(Vec<String>, ExcelSheetData), String> = if matches!(ext.as_str(), "csv" | "tsv" | "txt") {
        std::fs::read(path)
            .map_err(|e| format!("{e}"))
            .map(|bytes| {
                let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&bytes);
                let text = String::from_utf8_lossy(bytes).into_owned();
                let delim = if ext == "tsv" { '\t' } else { detect_delimiter(&text) };
                let rows: Vec<Vec<Value>> = parse_csv(&text, delim)
                    .into_iter()
                    .map(|r| r.into_iter().map(Value::String).collect())
                    .collect();
                (vec!["Sheet1".to_string()], build_sheet_data("Sheet1", rows))
            })
    } else if &magic[..2] == b"PK" {
        parse_xlsx(file_path, sheet_name)
    } else if ext == "xls" || magic == [0xD0, 0xCF, 0x11, 0xE0] {
        Err("El formato .xls binario (Excel 97-2003) no está soportado; guárdalo como .xlsx o .csv.".into())
    } else {
        Err(format!("Formato de archivo no soportado: .{ext}"))
    };

    match result {
        Ok((names, data)) => ExcelWorkbookInfo {
            ok: true,
            file_path: file_path.to_string(),
            file_name,
            file_size: size,
            sheet_names: if sheet_name.is_some() { Vec::new() } else { names },
            active_sheet_data: Some(data),
            error: None,
        },
        Err(e) => failure(
            file_path,
            file_name,
            size,
            format!("Error al leer archivo Excel: {e}"),
        ),
    }
}
