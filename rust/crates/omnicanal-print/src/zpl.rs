use crate::labels_model::{dots_per_mm, resolve_element_text, LabelTemplateSpec};
use serde_json::{Map, Value};

fn zpl_rotation(deg: Option<i32>) -> char {
    match deg.unwrap_or(0).rem_euclid(360) {
        90 => 'R',
        180 => 'I',
        270 => 'B',
        _ => 'N',
    }
}

fn pt_to_dots(pt: Option<f64>, dpm: f64) -> i64 {
    let pt_val = pt.unwrap_or(9.0).max(5.0);
    // 1 pt = 0.3528 mm
    ((pt_val * 0.3528) * dpm).round().max(14.0) as i64
}

fn sanitize_zpl_data(input: &str) -> String {
    input.replace('^', " ").replace('~', " ")
}

/// Compila un lote de etiquetas a comandos ZPL II listos para impresoras Zebra / térmicas RAW.
pub fn compile_zpl_batch(
    template: &LabelTemplateSpec,
    rows: &[Map<String, Value>],
    copies_per_row: u32,
) -> String {
    let dpm = dots_per_mm(template.dpi);
    let pw = (template.width_mm.max(10.0) * dpm).round() as i64;
    let ll = (template.height_mm.max(10.0) * dpm).round() as i64;
    let copies = copies_per_row.max(1);

    let mut out = String::new();
    for row in rows {
        out.push_str("^XA\r\n");
        out.push_str("^CI28\r\n"); // UTF-8
        out.push_str(&format!("^PW{pw}\r\n^LL{ll}\r\n^LH0,0\r\n"));

        for el in &template.elements {
            if el.hidden.unwrap_or(false) {
                continue;
            }
            let x = (el.x.max(0.0) * dpm).round() as i64;
            let y = (el.y.max(0.0) * dpm).round() as i64;
            let w = (el.width.max(0.5) * dpm).round().max(2.0) as i64;
            let h = (el.height.max(0.5) * dpm).round().max(2.0) as i64;
            let rot = zpl_rotation(el.rotation);

            match el.kind.as_str() {
                "text" | "badge" => {
                    let text = sanitize_zpl_data(&resolve_element_text(el, row));
                    if text.is_empty() {
                        continue;
                    }
                    let font_h = pt_to_dots(el.font_size, dpm);
                    let font_w = ((font_h as f64) * 0.85).round() as i64;
                    let align = match el.text_align.as_deref() {
                        Some("center") => "C",
                        Some("right") => "R",
                        _ => "L",
                    };
                    out.push_str(&format!(
                        "^FO{x},{y}^A0{rot},{font_h},{font_w}^FB{w},2,0,{align},0^FD{text}^FS\r\n"
                    ));
                }
                "inverted_block" => {
                    out.push_str(&format!("^FO{x},{y}^GB{w},{h},{h},B,0^FS\r\n"));
                    let text = sanitize_zpl_data(&resolve_element_text(el, row));
                    if !text.is_empty() {
                        let font_h = pt_to_dots(el.font_size, dpm);
                        let font_w = ((font_h as f64) * 0.85).round() as i64;
                        out.push_str(&format!(
                            "^FO{x},{y}^FR^A0{rot},{font_h},{font_w}^FD{text}^FS\r\n"
                        ));
                    }
                }
                "rect" => {
                    let border = ((el.border_width.unwrap_or(0.35)) * dpm).round().max(1.0) as i64;
                    out.push_str(&format!("^FO{x},{y}^GB{w},{h},{border},B,0^FS\r\n"));
                }
                "line" => {
                    let vertical = el.line_orientation.as_deref() == Some("vertical") || h > w;
                    if vertical {
                        let thick = w.clamp(1, 16);
                        out.push_str(&format!("^FO{x},{y}^GB{thick},{h},{thick},B,0^FS\r\n"));
                    } else {
                        let thick = h.clamp(1, 16);
                        out.push_str(&format!("^FO{x},{y}^GB{w},{thick},{thick},B,0^FS\r\n"));
                    }
                }
                "barcode" => {
                    let code = sanitize_zpl_data(&resolve_element_text(el, row));
                    if code.is_empty() {
                        continue;
                    }
                    let hr = if el.show_human_readable.unwrap_or(true) {
                        'Y'
                    } else {
                        'N'
                    };
                    let bh = h.clamp(24, 180);
                    let module_w = if template.dpi >= 300 { 3 } else { 2 };
                    if el.barcode_type.as_deref() == Some("ean13") {
                        out.push_str(&format!(
                            "^FO{x},{y}^BY{module_w}^BE{rot},{bh},{hr},N^FD{code}^FS\r\n"
                        ));
                    } else {
                        out.push_str(&format!(
                            "^FO{x},{y}^BY{module_w}^BC{rot},{bh},{hr},N,N^FD{code}^FS\r\n"
                        ));
                    }
                }
                "qr" => {
                    let data = sanitize_zpl_data(&resolve_element_text(el, row));
                    if data.is_empty() {
                        continue;
                    }
                    let mag = ((w.min(h) / 25).clamp(2, 8)) as i64;
                    out.push_str(&format!("^FO{x},{y}^BQN,2,{mag}^FDQA,{data}^FS\r\n"));
                }
                _ => {}
            }
        }

        out.push_str(&format!("^PQ{copies},0,1,Y\r\n^XZ\r\n"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::labels_model::LabelElementSpec;
    use serde_json::json;

    #[test]
    fn compiles_zpl_with_half_size_and_inverted_block() {
        let tpl = LabelTemplateSpec {
            name: "Calzado 50x30".into(),
            width_mm: 50.0,
            height_mm: 30.0,
            dpi: 203,
            elements: vec![
                LabelElementSpec {
                    id: "inv".into(),
                    kind: "inverted_block".into(),
                    name: "Bloque".into(),
                    x: 43.5,
                    y: 0.5,
                    width: 6.0,
                    height: 29.0,
                    rotation: Some(90),
                    hidden: None,
                    field: Some("internalCode".into()),
                    static_text: Some("12815".into()),
                    prefix: None,
                    suffix: None,
                    font_size: Some(9.0),
                    font_weight: None,
                    text_align: None,
                    border_width: None,
                    line_orientation: None,
                    barcode_type: None,
                    show_human_readable: None,
                },
                LabelElementSpec {
                    id: "sz".into(),
                    kind: "text".into(),
                    name: "Talla".into(),
                    x: 2.0,
                    y: 8.0,
                    width: 15.0,
                    height: 8.0,
                    rotation: None,
                    hidden: None,
                    field: Some("size".into()),
                    static_text: None,
                    prefix: Some("T: ".into()),
                    suffix: None,
                    font_size: Some(14.0),
                    font_weight: None,
                    text_align: Some("left".into()),
                    border_width: None,
                    line_orientation: None,
                    barcode_type: None,
                    show_human_readable: None,
                },
                LabelElementSpec {
                    id: "bc".into(),
                    kind: "barcode".into(),
                    name: "CB".into(),
                    x: 2.0,
                    y: 18.0,
                    width: 38.0,
                    height: 9.0,
                    rotation: None,
                    hidden: None,
                    field: Some("barcode".into()),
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
        row.insert("internalCode".into(), json!("99123"));
        row.insert("size".into(), json!("25.5"));
        row.insert("barcode".into(), json!("7501234567890"));

        let zpl = compile_zpl_batch(&tpl, &[row], 2);
        assert!(zpl.contains("^XA"));
        assert!(zpl.contains("^CI28"));
        assert!(zpl.contains("^FR"));
        assert!(zpl.contains("T: 25½"));
        assert!(zpl.contains("^BCN,"));
        assert!(zpl.contains("^PQ2,0,1,Y"));
        assert!(zpl.contains("^XZ"));
    }
}
