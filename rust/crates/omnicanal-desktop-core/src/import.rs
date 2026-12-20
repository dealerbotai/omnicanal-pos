use crate::auth::{
    record_audit_log_conn, require_permission, resolve_tenant_id, resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::excel::{parse_csv, parse_excel_file};
use crate::products::variant_sku;
use crate::purchases::ean13_from_sku;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use rand::Rng;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const MIN_QTY: i32 = 4;
const MAX_QTY: i32 = 30;
const SOLD_OUT_RATIO: f64 = 0.12;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvImportResult {
    pub inserted: usize,
    pub updated: usize,
    pub skipped: usize,
    pub variants_created: usize,
    pub total: usize,
    pub products: usize,
    pub file: String,
    pub sep: String,
    pub header: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunCsvFbParams {
    pub tenant_id: Option<String>,
    pub warehouse_id: Option<String>,
    pub csv_path: String,
}

#[derive(Debug, Clone)]
struct VariantSpec {
    size: Option<String>,
    color: Option<String>,
    price: f64,
    custom_sku: Option<String>,
    explicit_qty: Option<f64>,
}

#[derive(Debug, Clone)]
struct GroupProduct {
    key: String,
    sku: String,
    barcode: Option<String>,
    name: String,
    description: Option<String>,
    image: Option<String>,
    link: Option<String>,
    brand: Option<String>,
    cost_price: f64,
    price: f64,
    label_line: Option<String>,
    label_subline: Option<String>,
    style_code: Option<String>,
    size_range: Option<String>,
    material_upper: Option<String>,
    material_lining: Option<String>,
    material_sole: Option<String>,
    model_code: Option<String>,
    internal_code: Option<String>,
    meta_obj: Option<Value>,
    variant_order: Vec<String>,
    variants: HashMap<String, VariantSpec>,
}

fn clean_opt(s: &str) -> Option<String> {
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

fn parse_price(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() {
        return 0.0;
    }
    let filtered: String = t
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '.' || *c == ',')
        .collect();
    if filtered.is_empty() {
        return 0.0;
    }
    let has_dot = filtered.contains('.');
    let has_comma = filtered.contains(',');
    let normalized = if has_dot && has_comma {
        filtered.replace(',', "")
    } else if has_comma {
        filtered.replace(',', ".")
    } else {
        filtered
    };
    match normalized.parse::<f64>() {
        Ok(n) if n.is_finite() => n,
        _ => 0.0,
    }
}

fn normalize_header(s: &str) -> String {
    let trimmed = s.trim().trim_start_matches('\u{FEFF}');
    let mut out = String::with_capacity(trimmed.len());
    for ch in trimmed.chars() {
        let mapped = match ch {
            'á' | 'à' | 'ä' | 'â' | 'ã' | 'Á' | 'À' | 'Ä' | 'Â' | 'Ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' | 'É' | 'È' | 'Ë' | 'Ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' | 'Í' | 'Ì' | 'Ï' | 'Î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'Ó' | 'Ò' | 'Ö' | 'Ô' | 'Õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' | 'Ú' | 'Ù' | 'Ü' | 'Û' => 'u',
            'ñ' | 'Ñ' => 'n',
            'ç' | 'Ç' => 'c',
            other => other.to_ascii_lowercase(),
        };
        out.push(mapped);
    }
    out
}

fn clean_numeric_code(v: &str) -> String {
    let t = v.trim();
    if let Some(dot_pos) = t.rfind('.') {
        let frac = &t[dot_pos + 1..];
        if !frac.is_empty() && frac.chars().all(|c| c == '0') {
            return t[..dot_pos].to_string();
        }
    }
    t.to_string()
}

fn detect_delimiter(first_line: &str) -> char {
    let mut commas = 0usize;
    let mut semis = 0usize;
    let mut in_quotes = false;
    for c in first_line.chars() {
        if c == '"' {
            in_quotes = !in_quotes;
        } else if !in_quotes && c == ',' {
            commas += 1;
        } else if !in_quotes && c == ';' {
            semis += 1;
        }
    }
    if semis > commas {
        ';'
    } else {
        ','
    }
}

fn clean_title(title: &str) -> String {
    let trimmed = title.trim();
    let lower = trimmed.to_ascii_lowercase();
    let prefix = "the budget for your ad-set is too low";
    if lower.starts_with(prefix) {
        if let Some(pos) = lower.find("per day") {
            let rest = &trimmed[pos + "per day".len()..];
            return rest.trim_start_matches('.').trim().to_string();
        }
        if let Some(pos) = lower.find("por día") {
            let rest = &trimmed[pos + "por día".len()..];
            return rest.trim_start_matches('.').trim().to_string();
        }
        if let Some(pos) = lower.find("por dia") {
            let rest = &trimmed[pos + "por dia".len()..];
            return rest.trim_start_matches('.').trim().to_string();
        }
    }
    trimmed.to_string()
}

fn random_qty(rng: &mut impl Rng) -> f64 {
    if rng.gen_bool(SOLD_OUT_RATIO) {
        0.0
    } else {
        rng.gen_range(MIN_QTY..=MAX_QTY) as f64
    }
}

fn distribute_stock(count: usize, rng: &mut impl Rng) -> Vec<f64> {
    if count == 0 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(count);
    let mut total_units = 0.0;
    for _ in 0..count {
        let q = random_qty(rng);
        total_units += q;
        out.push(q);
    }
    if total_units == 0.0 {
        out[0] = 12.0;
    }
    out
}

fn resolve_catalog_file_path(raw_input: &str) -> Result<PathBuf, DesktopError> {
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return Err(DesktopError::Business(
            "La ruta del archivo de catálogo es obligatoria".into(),
        ));
    }
    let cwd = std::env::current_dir().unwrap_or_default();
    let p = Path::new(trimmed);

    let mut candidates = Vec::new();
    if p.is_absolute() {
        candidates.push(p.to_path_buf());
    } else {
        candidates.push(cwd.join(p));
    }
    candidates.push(cwd.join("referencias").join(p));
    candidates.push(cwd.join("resources").join(p));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(p));
            candidates.push(dir.join("referencias").join(p));
            candidates.push(dir.join("resources").join(p));
        }
    }

    candidates
        .into_iter()
        .find(|c| c.is_file())
        .ok_or_else(|| {
            DesktopError::Business(format!("Archivo de catálogo no encontrado: {raw_input}"))
        })
}

fn excel_val_to_string(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.trim().to_string(),
        Value::Bool(b) => {
            if *b {
                "true".into()
            } else {
                "false".into()
            }
        }
        Value::Number(n) => n.to_string(),
        other => other.to_string(),
    }
}

fn set_inventory_conn(
    conn: &Connection,
    tenant_id: &str,
    warehouse_id: &str,
    product_id: &str,
    variant_id: &str,
    qty: f64,
) -> Result<String, DesktopError> {
    let safe_qty = if qty.is_finite() && qty >= 0.0 {
        qty
    } else {
        0.0
    };
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM inventory
             WHERE tenant_id = ?1 AND warehouse_id = ?2 AND product_id = ?3 AND variant_id = ?4
             LIMIT 1",
            params![tenant_id, warehouse_id, product_id, variant_id],
            |r| r.get(0),
        )
        .optional()?;

    if let Some(inv_id) = existing {
        conn.execute(
            "UPDATE inventory
             SET quantity_on_hand = ?1, quantity_available = ?1,
                 last_movement_at = datetime('now','utc'),
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE id = ?2 AND tenant_id = ?3",
            params![safe_qty, inv_id, tenant_id],
        )?;
        Ok(inv_id)
    } else {
        let inv_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO inventory (
                id, tenant_id, warehouse_id, product_id, variant_id,
                quantity_on_hand, quantity_reserved, quantity_available,
                min_stock, max_stock, reorder_point, last_movement_at, created_at, updated_at, version
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?6, 0, 0, 0, datetime('now','utc'), datetime('now','utc'), datetime('now','utc'), 1)",
            params![inv_id, tenant_id, warehouse_id, product_id, variant_id, safe_qty],
        )?;
        Ok(inv_id)
    }
}

pub fn run_csv_fb(
    engine: &DesktopEngine,
    input: &RunCsvFbParams,
) -> Result<CsvImportResult, DesktopError> {
    let sess = require_permission(engine, "import.run")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let file_path = resolve_catalog_file_path(&input.csv_path)?;
    let file_str = file_path.to_string_lossy().into_owned();

    let is_xlsx = file_path
        .extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("xlsx"))
        .unwrap_or(false);

    let (sep, rows): (String, Vec<Vec<String>>) = if is_xlsx {
        let wb = parse_excel_file(&file_str, None);
        if !wb.ok {
            return Err(DesktopError::Business(
                wb.error
                    .unwrap_or_else(|| "Error al leer el archivo .xlsx".into()),
            ));
        }
        let Some(sheet) = wb.active_sheet_data else {
            return Err(DesktopError::Business(
                "No se encontró ninguna hoja de cálculo en el archivo .xlsx".into(),
            ));
        };
        let mut all_rows = Vec::with_capacity(sheet.rows.len() + 1);
        all_rows.push(sheet.headers);
        for r in sheet.rows {
            let converted: Vec<String> = r.iter().map(excel_val_to_string).collect();
            if converted.iter().any(|c| !c.trim().is_empty()) {
                all_rows.push(converted);
            }
        }
        ("XLSX".to_string(), all_rows)
    } else {
        let bytes = std::fs::read(&file_path)?;
        let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&bytes);
        let raw = String::from_utf8_lossy(stripped);
        let first_line = raw.lines().next().unwrap_or("");
        let delim = detect_delimiter(first_line);
        let parsed: Vec<Vec<String>> = parse_csv(&raw, delim)
            .into_iter()
            .filter(|r| r.iter().any(|c| !c.trim().is_empty()))
            .collect();
        (delim.to_string(), parsed)
    };

    if rows.len() < 2 {
        return Err(DesktopError::Business(
            "Archivo vacío o sin datos".into(),
        ));
    }

    let header: Vec<String> = rows[0].iter().map(|h| normalize_header(h)).collect();
    let idx = |name: &str| -> Option<usize> {
        let norm = normalize_header(name);
        header.iter().position(|h| h == &norm)
    };
    let get = |row: &[String], keys: &[&str]| -> String {
        for k in keys {
            if let Some(i) = idx(k) {
                if let Some(val) = row.get(i) {
                    let t = val.trim();
                    if !t.is_empty() {
                        return t.to_string();
                    }
                }
            }
        }
        String::new()
    };

    let is_shoe_catalog = idx("codigo madre").is_some()
        || (idx("marca").is_some()
            && idx("estilo").is_some()
            && (idx("corte").is_some() || idx("numeracion").is_some()));

    let mut group_order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, GroupProduct> = HashMap::new();
    let mut skipped = 0usize;
    let mut total = 0usize;

    if is_shoe_catalog {
        for (i, row) in rows.iter().enumerate().skip(1) {
            if row.len() < 2 {
                skipped += 1;
                continue;
            }
            total += 1;

            let marca_raw = get(row, &["marca", "brand"]);
            let marca = if marca_raw.is_empty() {
                "General".to_string()
            } else {
                marca_raw
            };
            let codigo_madre = clean_numeric_code(&get(row, &["codigo madre", "internal_code"]));
            let sub_codigo =
                clean_numeric_code(&get(row, &["modelo - o sub codigo", "modelo", "sub codigo"]));
            let serie = get(row, &["serie", "barcode", "sku"]);
            let suc_nom = get(row, &["suc_nom", "sucursal"]);
            let talla = clean_numeric_code(&get(row, &["talla", "size"]));
            let pares = match get(row, &["pares", "qty", "cantidad"]).parse::<f64>() {
                Ok(n) if n.is_finite() && n >= 0.0 => n,
                _ => 1.0,
            };
            let genero = get(row, &["genero"]);
            let tipo_raw = get(row, &["tipo", "sublinea"]);
            let tipo = if tipo_raw.is_empty() {
                "Calzado".to_string()
            } else {
                tipo_raw
            };
            let estilo = clean_numeric_code(&get(row, &["estilo", "style_code"]));
            let linea = get(row, &["linea"]);
            let color_cor = get(row, &["colorcor", "color"]);
            let corte = get(row, &["corte", "material_upper"]);
            let forro = get(row, &["forro", "material_lining"]);
            let suela_nombre = get(row, &["suelanombre"]);
            let suela_material = get(row, &["suelamaterial", "suela", "material_sole"]);
            let color_sue = get(row, &["colorsue"]);
            let numeracion = get(row, &["numeracion", "corrida", "size_range"]);

            let explicit_cost = parse_price(&get(row, &["costo", "cost_price", "precio s/d"]));
            let explicit_price =
                parse_price(&get(row, &["precio", "sale_price", "precio venta"]));
            let default_cost = if explicit_cost > 0.0 {
                explicit_cost
            } else {
                180.0
            };
            let default_sale_price = if explicit_price > 0.0 {
                explicit_price
            } else {
                349.0
            };

            let group_key = if !sub_codigo.is_empty() {
                format!("MOD-{sub_codigo}")
            } else {
                let parts: Vec<&str> = [
                    marca.as_str(),
                    codigo_madre.as_str(),
                    estilo.as_str(),
                    color_cor.as_str(),
                    numeracion.as_str(),
                ]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect();
                if parts.is_empty() {
                    format!("SHOE-{i}")
                } else {
                    parts.join("-")
                }
            };

            let model_root = if !serie.is_empty() {
                // Quita sufijo estilo R\d+S\d+ al final si existe
                if let Some(r_pos) = serie.rfind(['R', 'r']) {
                    let tail = &serie[r_pos + 1..];
                    if let Some(s_pos) = tail.find(['S', 's']) {
                        let d1 = &tail[..s_pos];
                        let d2 = &tail[s_pos + 1..];
                        if !d1.is_empty()
                            && !d2.is_empty()
                            && d1.chars().all(|c| c.is_ascii_digit())
                            && d2.chars().all(|c| c.is_ascii_digit())
                        {
                            serie[..r_pos].to_string()
                        } else {
                            serie.clone()
                        }
                    } else {
                        serie.clone()
                    }
                } else {
                    serie.clone()
                }
            } else if !sub_codigo.is_empty() {
                sub_codigo.clone()
            } else {
                codigo_madre.clone()
            };

            if !groups.contains_key(&group_key) {
                let mut name_parts = Vec::new();
                name_parts.push(marca.clone());
                name_parts.push(tipo.clone());
                if !estilo.is_empty() {
                    name_parts.push(format!("Est. {estilo}"));
                }
                if !color_cor.is_empty() {
                    name_parts.push(color_cor.clone());
                }
                if !numeracion.is_empty() {
                    name_parts.push(format!("({numeracion})"));
                }
                let display_name = name_parts.join(" ");

                let mut desc_parts = Vec::new();
                if !genero.is_empty() {
                    desc_parts.push(format!("Género: {genero}"));
                }
                if !corte.is_empty() {
                    desc_parts.push(format!("Corte: {corte}"));
                }
                if !forro.is_empty() {
                    desc_parts.push(format!("Forro: {forro}"));
                }
                if !suela_material.is_empty() {
                    desc_parts.push(format!("Suela: {suela_material}"));
                }
                if !codigo_madre.is_empty() {
                    desc_parts.push(format!("Cód. Madre: {codigo_madre}"));
                }

                let barcode = if !serie.is_empty() {
                    serie.clone()
                } else {
                    ean13_from_sku(&group_key)
                };

                let mut meta_map = Map::new();
                meta_map.insert("marca".into(), json!(marca));
                meta_map.insert("codigoMadre".into(), json!(codigo_madre));
                meta_map.insert("subCodigo".into(), json!(sub_codigo));
                meta_map.insert("sucNom".into(), json!(suc_nom));
                meta_map.insert("genero".into(), json!(genero));
                meta_map.insert("tipo".into(), json!(tipo));
                meta_map.insert("estilo".into(), json!(estilo));
                meta_map.insert("linea".into(), json!(linea));
                meta_map.insert("colorCor".into(), json!(color_cor));
                meta_map.insert("corte".into(), json!(corte));
                meta_map.insert("forro".into(), json!(forro));
                meta_map.insert("suelaNombre".into(), json!(suela_nombre));
                meta_map.insert("suelaMaterial".into(), json!(suela_material));
                meta_map.insert("colorSue".into(), json!(color_sue));
                meta_map.insert("numeracion".into(), json!(numeracion));

                group_order.push(group_key.clone());
                groups.insert(
                    group_key.clone(),
                    GroupProduct {
                        key: group_key.clone(),
                        sku: group_key.clone(),
                        barcode: Some(barcode),
                        name: if display_name.is_empty() {
                            group_key.clone()
                        } else {
                            display_name
                        },
                        description: clean_opt(&desc_parts.join(" · ")),
                        image: None,
                        link: None,
                        brand: Some(marca.clone()),
                        cost_price: default_cost,
                        price: default_sale_price,
                        label_line: clean_opt(&linea).or(Some(marca)),
                        label_subline: Some(tipo),
                        style_code: clean_opt(&estilo),
                        size_range: clean_opt(&numeracion),
                        material_upper: clean_opt(&corte),
                        material_lining: clean_opt(&forro),
                        material_sole: clean_opt(&suela_material).or_else(|| clean_opt(&suela_nombre)),
                        model_code: clean_opt(&model_root),
                        internal_code: clean_opt(&codigo_madre).or_else(|| clean_opt(&sub_codigo)),
                        meta_obj: Some(Value::Object(meta_map)),
                        variant_order: Vec::new(),
                        variants: HashMap::new(),
                    },
                );
            }

            if !talla.is_empty() || !color_cor.is_empty() {
                let g = groups.get_mut(&group_key).unwrap();
                let combo_key = format!("{talla}||{color_cor}");
                if let Some(existing) = g.variants.get_mut(&combo_key) {
                    existing.explicit_qty = Some(existing.explicit_qty.unwrap_or(0.0) + pares);
                } else {
                    g.variant_order.push(combo_key.clone());
                    g.variants.insert(
                        combo_key,
                        VariantSpec {
                            size: clean_opt(&talla),
                            color: clean_opt(&color_cor),
                            price: default_sale_price,
                            custom_sku: clean_opt(&serie),
                            explicit_qty: Some(pares),
                        },
                    );
                }
            }
        }
    } else {
        let has_groups = idx("item_group_id").is_some();
        let has_dimensions =
            idx("size").is_some() || idx("color").is_some() || idx("talla").is_some();

        for (i, row) in rows.iter().enumerate().skip(1) {
            if row.len() < 2 {
                skipped += 1;
                continue;
            }
            total += 1;

            let id = get(row, &["id", "sku", "codigo", "model"]);
            let group_id = if has_groups {
                get(row, &["item_group_id"])
            } else {
                String::new()
            };
            let link = get(row, &["link"]);
            let key = if !group_id.is_empty() {
                group_id
            } else if !id.is_empty() {
                id
            } else if !link.is_empty() {
                link.clone()
            } else {
                format!("SKU-{i}")
            };
            let sku = key.clone();
            let title = clean_title(&get(row, &["title", "nombre", "name"]));
            let price = parse_price(&get(row, &["price", "precio", "sale_price"]));
            let desc = clean_opt(&get(row, &["description", "descripcion"]));
            let img = clean_opt(&get(row, &["image_link", "image", "imagen"]));
            let brand = clean_opt(&get(row, &["brand", "marca"]));

            if !groups.contains_key(&key) {
                group_order.push(key.clone());
                groups.insert(
                    key.clone(),
                    GroupProduct {
                        key: key.clone(),
                        sku: sku.clone(),
                        barcode: Some(ean13_from_sku(&sku)),
                        name: if title.is_empty() { sku } else { title },
                        description: desc,
                        image: img,
                        link: clean_opt(&link),
                        brand,
                        cost_price: 0.0,
                        price,
                        label_line: None,
                        label_subline: None,
                        style_code: None,
                        size_range: None,
                        material_upper: None,
                        material_lining: None,
                        material_sole: None,
                        model_code: None,
                        internal_code: None,
                        meta_obj: None,
                        variant_order: Vec::new(),
                        variants: HashMap::new(),
                    },
                );
            } else {
                let g = groups.get_mut(&key).unwrap();
                if g.description.is_none() {
                    g.description = desc;
                }
                if g.image.is_none() {
                    g.image = img;
                }
            }

            let size = get(row, &["size", "talla"]);
            let color = get(row, &["color", "colour"]);
            let g = groups.get_mut(&key).unwrap();
            if has_dimensions && (!size.is_empty() || !color.is_empty()) {
                let combo_key = format!("{size}||{color}");
                if !g.variants.contains_key(&combo_key) {
                    g.variant_order.push(combo_key.clone());
                    g.variants.insert(
                        combo_key,
                        VariantSpec {
                            size: clean_opt(&size),
                            color: clean_opt(&color),
                            price,
                            custom_sku: None,
                            explicit_qty: None,
                        },
                    );
                }
            }

            if price > 0.0 && (g.price <= 0.0 || price < g.price) {
                g.price = price;
            }
        }
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let warehouse_id = resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?;
    let mut rng = rand::thread_rng();

    let mut inserted = 0usize;
    let mut updated = 0usize;
    let mut variants_created = 0usize;
    let products_count = groups.len();
    let external_type = if is_shoe_catalog {
        "excel_catalog"
    } else {
        "facebook"
    };

    let tx = conn.transaction()?;

    for key in &group_order {
        let Some(g) = groups.get(key) else {
            continue;
        };

        let existing_pid: Option<String> = tx
            .query_row(
                "SELECT id FROM products WHERE tenant_id = ?1 AND sku = ?2 LIMIT 1",
                params![tenant_id, g.sku],
                |r| r.get(0),
            )
            .optional()?;

        let meta_str = match &g.meta_obj {
            Some(v) => v.to_string(),
            None => json!({
                "link": g.link,
                "image": g.image,
                "brand": g.brand,
            })
            .to_string(),
        };
        let barcode = g
            .barcode
            .clone()
            .unwrap_or_else(|| ean13_from_sku(&g.sku));
        let has_variants_int: i64 = if g.variants.is_empty() { 0 } else { 1 };
        let has_variants_opt: Option<i64> = if g.variants.is_empty() { None } else { Some(1) };

        let (pid, prod_op) = if let Some(ex_id) = existing_pid {
            tx.execute(
                "UPDATE products
                 SET name = ?1, description = ?2, cost_price = ?3, sale_price = ?4,
                     barcode = ?5, external_id = ?6, external_type = ?7, meta = ?8,
                     image_url = COALESCE(?9, image_url),
                     has_variants = COALESCE(?10, has_variants),
                     label_line = COALESCE(?11, label_line),
                     label_subline = COALESCE(?12, label_subline),
                     style_code = COALESCE(?13, style_code),
                     size_range = COALESCE(?14, size_range),
                     material_upper = COALESCE(?15, material_upper),
                     material_lining = COALESCE(?16, material_lining),
                     material_sole = COALESCE(?17, material_sole),
                     model_code = COALESCE(?18, model_code),
                     internal_code = COALESCE(?19, internal_code),
                     updated_at = datetime('now','utc'),
                     version = version + 1
                 WHERE id = ?20 AND tenant_id = ?21",
                params![
                    g.name,
                    g.description,
                    g.cost_price,
                    g.price,
                    barcode,
                    g.key,
                    external_type,
                    meta_str,
                    g.image,
                    has_variants_opt,
                    g.label_line,
                    g.label_subline,
                    g.style_code,
                    g.size_range,
                    g.material_upper,
                    g.material_lining,
                    g.material_sole,
                    g.model_code,
                    g.internal_code,
                    ex_id,
                    tenant_id,
                ],
            )?;
            updated += 1;
            (ex_id, "UPDATE")
        } else {
            let new_pid = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO products (
                    id, tenant_id, sku, barcode, name, description, cost_price, sale_price, tax_rate,
                    track_inventory, is_serialized, is_active, has_variants, image_url,
                    label_line, label_subline, style_code, size_range,
                    material_upper, material_lining, material_sole, model_code, internal_code,
                    external_id, external_type, meta, created_at, updated_at, version
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0,
                    1, 0, 1, ?9, ?10,
                    ?11, ?12, ?13, ?14,
                    ?15, ?16, ?17, ?18, ?19,
                    ?20, ?21, ?22, datetime('now','utc'), datetime('now','utc'), 1
                 )",
                params![
                    new_pid,
                    tenant_id,
                    g.sku,
                    barcode,
                    g.name,
                    g.description,
                    g.cost_price,
                    g.price,
                    has_variants_int,
                    g.image,
                    g.label_line,
                    g.label_subline,
                    g.style_code,
                    g.size_range,
                    g.material_upper,
                    g.material_lining,
                    g.material_sole,
                    g.model_code,
                    g.internal_code,
                    g.key,
                    external_type,
                    meta_str,
                ],
            )?;
            inserted += 1;
            (new_pid, "INSERT")
        };

        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "products",
            &pid,
            prod_op,
            json!({ "id": pid, "sku": g.sku }),
        );

        if !g.variants.is_empty() {
            tx.execute(
                "DELETE FROM inventory WHERE tenant_id = ?1 AND product_id = ?2 AND variant_id = ''",
                params![tenant_id, pid],
            )?;

            let mut ordered: Vec<&VariantSpec> = g
                .variant_order
                .iter()
                .filter_map(|k| g.variants.get(k))
                .collect();
            ordered.sort_by(|a, b| {
                let sa = a
                    .size
                    .as_deref()
                    .and_then(|s| s.parse::<f64>().ok())
                    .unwrap_or(0.0);
                let sb = b
                    .size
                    .as_deref()
                    .and_then(|s| s.parse::<f64>().ok())
                    .unwrap_or(0.0);
                sa.partial_cmp(&sb)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| {
                        a.color
                            .as_deref()
                            .unwrap_or("")
                            .cmp(b.color.as_deref().unwrap_or(""))
                    })
            });

            let combo_stock = distribute_stock(ordered.len(), &mut rng);
            for (ci, combo) in ordered.iter().enumerate() {
                let sz_key = combo.size.as_deref().unwrap_or("");
                let cl_key = combo.color.as_deref().unwrap_or("");
                let found_var: Option<String> = tx
                    .query_row(
                        "SELECT id FROM product_variants
                         WHERE tenant_id = ?1 AND product_id = ?2 AND IFNULL(size,'') = ?3 AND IFNULL(color,'') = ?4
                         LIMIT 1",
                        params![tenant_id, pid, sz_key, cl_key],
                        |r| r.get(0),
                    )
                    .optional()?;

                let (variant_id, var_op) = if let Some(vid) = found_var {
                    tx.execute(
                        "UPDATE product_variants
                         SET price_override = ?1,
                             sku = COALESCE(?2, sku),
                             updated_at = datetime('now','utc'),
                             version = version + 1
                         WHERE id = ?3 AND tenant_id = ?4",
                        params![combo.price, combo.custom_sku, vid, tenant_id],
                    )?;
                    (vid, "UPDATE")
                } else {
                    let vid = Uuid::new_v4().to_string();
                    let v_sku = combo
                        .custom_sku
                        .clone()
                        .unwrap_or_else(|| variant_sku(&g.sku, combo.size.as_deref(), combo.color.as_deref()));
                    tx.execute(
                        "INSERT INTO product_variants (
                            id, tenant_id, product_id, size, color, sku, price_override,
                            is_active, created_at, updated_at, version
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, datetime('now','utc'), datetime('now','utc'), 1)",
                        params![vid, tenant_id, pid, combo.size, combo.color, v_sku, combo.price],
                    )?;
                    variants_created += 1;
                    (vid, "INSERT")
                };

                enqueue_sync_queue_conn(
                    &tx,
                    &tenant_id,
                    "product_variants",
                    &variant_id,
                    var_op,
                    json!({ "id": variant_id, "productId": pid }),
                );

                let qty = combo.explicit_qty.unwrap_or(combo_stock[ci]);
                let inv_id = set_inventory_conn(&tx, &tenant_id, &warehouse_id, &pid, &variant_id, qty)?;
                enqueue_sync_queue_conn(
                    &tx,
                    &tenant_id,
                    "inventory",
                    &inv_id,
                    "UPDATE",
                    json!({ "id": inv_id, "productId": pid, "variantId": variant_id, "warehouseId": warehouse_id }),
                );
            }
        } else {
            let qty = random_qty(&mut rng);
            let inv_id = set_inventory_conn(&tx, &tenant_id, &warehouse_id, &pid, "", qty)?;
            enqueue_sync_queue_conn(
                &tx,
                &tenant_id,
                "inventory",
                &inv_id,
                "UPDATE",
                json!({ "id": inv_id, "productId": pid, "warehouseId": warehouse_id }),
            );
        }
    }

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "RUNCSVFB",
        "import",
        "INFO",
        Some("import"),
        None,
        &format!(
            "Importación de catálogo ({products_count} productos, {variants_created} variantes)"
        ),
        Some(json!({
            "file": file_str,
            "inserted": inserted,
            "updated": updated,
            "variantsCreated": variants_created,
            "warehouseId": warehouse_id,
        })),
        "success",
    );

    tx.commit()?;

    Ok(CsvImportResult {
        inserted,
        updated,
        skipped,
        variants_created,
        total,
        products: products_count,
        file: file_str,
        sep,
        header,
    })
}
