use crate::labels_model::{dots_per_mm, resolve_element_text, LabelTemplateSpec};
use serde_json::{Map, Value};

fn tspl_rotation(deg: Option<i32>) -> i32 {
    match deg.unwrap_or(0).rem_euclid(360) {
        90 => 90,
        180 => 180,
        270 => 270,
        _ => 0,
    }
}

fn sanitize_tspl_quoted(input: &str) -> String {
    input.replace('"', "'").replace('\r', " ").replace('\n', " ")
}

/// Compila un lote de etiquetas a comandos TSPL2 para impresoras TSC / Xprinter / Godex en modo TSC.
pub fn compile_tspl_batch(
    template: &LabelTemplateSpec,
    rows: &[Map<String, Value>],
    copies_per_row: u32,
) -> String {
    let dpm = dots_per_mm(template.dpi);
    let copies = copies_per_row.max(1);
    let mut out = String::new();

    for row in rows {
        out.push_str(&format!(
            "SIZE {:.1} mm, {:.1} mm\r\nGAP 2 mm, 0 mm\r\nDIRECTION 1\r\nCODEPAGE UTF-8\r\nCLS\r\n",
            template.width_mm.max(10.0),
            template.height_mm.max(10.0)
        ));

        for el in &template.elements {
            if el.hidden.unwrap_or(false) {
                continue;
            }
            let x = (el.x.max(0.0) * dpm).round() as i64;
            let y = (el.y.max(0.0) * dpm).round() as i64;
            let w = (el.width.max(0.5) * dpm).round().max(2.0) as i64;
            let h = (el.height.max(0.5) * dpm).round().max(2.0) as i64;
            let rot = tspl_rotation(el.rotation);

            match el.kind.as_str() {
                "text" | "badge" => {
                    let text = sanitize_tspl_quoted(&resolve_element_text(el, row));
                    if text.is_empty() {
                        continue;
                    }
                    let pt = el.font_size.unwrap_or(9.0);
                    let scale = if pt >= 16.0 { 2 } else { 1 };
                    let font = if pt >= 12.0 { "3" } else { "2" };
                    out.push_str(&format!(
                        "TEXT {x},{y},\"{font}\",{rot},{scale},{scale},\"{text}\"\r\n"
                    ));
                }
                "inverted_block" => {
                    out.push_str(&format!("BAR {x},{y},{w},{h}\r\n"));
                    let text = sanitize_tspl_quoted(&resolve_element_text(el, row));
                    if !text.is_empty() {
                        out.push_str(&format!("TEXT {x},{y},\"2\",{rot},1,1,\"{text}\"\r\n"));
                    }
                }
                "rect" => {
                    let thick = ((el.border_width.unwrap_or(0.35)) * dpm).round().max(1.0) as i64;
                    out.push_str(&format!(
                        "BOX {x},{y},{},{},{thick}\r\n",
                        x + w,
                        y + h
                    ));
                }
                "line" => {
                    out.push_str(&format!("BAR {x},{y},{w},{h}\r\n"));
                }
                "barcode" => {
                    let code = sanitize_tspl_quoted(&resolve_element_text(el, row));
                    if code.is_empty() {
                        continue;
                    }
                    let hr = if el.show_human_readable.unwrap_or(true) {
                        1
                    } else {
                        0
                    };
                    let bh = h.clamp(24, 180);
                    let kind = if el.barcode_type.as_deref() == Some("ean13") {
                        "EAN13"
                    } else {
                        "128"
                    };
                    out.push_str(&format!(
                        "BARCODE {x},{y},\"{kind}\",{bh},{hr},{rot},2,4,\"{code}\"\r\n"
                    ));
                }
                "qr" => {
                    let data = sanitize_tspl_quoted(&resolve_element_text(el, row));
                    if data.is_empty() {
                        continue;
                    }
                    out.push_str(&format!("QRCODE {x},{y},L,4,A,{rot},\"{data}\"\r\n"));
                }
                _ => {}
            }
        }

        out.push_str(&format!("PRINT {copies},1\r\n"));
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::labels_model::LabelElementSpec;
    use serde_json::json;

    #[test]
    fn compiles_tspl_batch_for_50x30_label() {
        let tpl = LabelTemplateSpec {
            name: "TSPL".into(),
            width_mm: 50.0,
            height_mm: 30.0,
            dpi: 203,
            elements: vec![
                LabelElementSpec {
                    id: "inv".into(),
                    kind: "inverted_block".into(),
                    name: "B".into(),
                    x: 42.0,
                    y: 1.0,
                    width: 6.0,
                    height: 28.0,
                    rotation: None,
                    hidden: None,
                    field: None,
                    static_text: Some("12815".into()),
                    prefix: None,
                    suffix: None,
                    font_size: None,
                    font_weight: None,
                    text_align: None,
                    border_width: None,
                    line_orientation: None,
                    barcode_type: None,
                    show_human_readable: None,
                },
                LabelElementSpec {
                    id: "bc".into(),
                    kind: "barcode".into(),
                    name: "BC".into(),
                    x: 2.0,
                    y: 16.0,
                    width: 35.0,
                    height: 8.0,
                    rotation: None,
                    hidden: None,
                    field: Some("sku".into()),
                    static_text: None,
                    prefix: None,
                    suffix: None,
                    font_size: None,
                    font_weight: None,
                    text_align: None,
                    border_width: None,
                    line_orientation: None,
                    barcode_type: Some("code128".into()),
                    show_human_readable: Some(true),
                },
            ],
        };

        let mut row = Map::new();
        row.insert("sku".into(), json!("ESK-9239-25.5"));
        let tspl = compile_tspl_batch(&tpl, &[row], 1);
        assert!(tspl.contains("SIZE 50.0 mm, 30.0 mm"));
        assert!(tspl.contains("BAR 336,8,48,224"));
        assert!(tspl.contains("BARCODE 16,128,\"128\","));
        assert!(tspl.contains("PRINT 1,1"));
    }
}
