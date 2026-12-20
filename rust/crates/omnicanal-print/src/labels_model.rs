use omnicanal_core::format_footwear_size;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LabelProtocol {
    Zpl,
    Tspl,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelElementSpec {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub rotation: Option<i32>,
    #[serde(default)]
    pub hidden: Option<bool>,
    #[serde(default)]
    pub field: Option<String>,
    #[serde(default)]
    pub static_text: Option<String>,
    #[serde(default)]
    pub prefix: Option<String>,
    #[serde(default)]
    pub suffix: Option<String>,
    #[serde(default)]
    pub font_size: Option<f64>,
    #[serde(default)]
    pub font_weight: Option<String>,
    #[serde(default)]
    pub text_align: Option<String>,
    #[serde(default)]
    pub border_width: Option<f64>,
    #[serde(default)]
    pub line_orientation: Option<String>,
    #[serde(default)]
    pub barcode_type: Option<String>,
    #[serde(default)]
    pub show_human_readable: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTemplateSpec {
    #[serde(default)]
    pub name: String,
    pub width_mm: f64,
    pub height_mm: f64,
    #[serde(default = "default_dpi")]
    pub dpi: u16,
    #[serde(default)]
    pub elements: Vec<LabelElementSpec>,
}

fn default_dpi() -> u16 {
    203
}

pub fn dots_per_mm(dpi: u16) -> f64 {
    if dpi >= 300 {
        12.0
    } else {
        8.0
    }
}

pub fn resolve_element_text(el: &LabelElementSpec, row: &Map<String, Value>) -> String {
    let raw_val = if let Some(field) = el.field.as_deref().map(str::trim).filter(|f| !f.is_empty())
    {
        match row.get(field) {
            Some(Value::String(s)) => {
                if field == "size" {
                    format_footwear_size(s)
                } else {
                    s.clone()
                }
            }
            Some(Value::Number(n)) => {
                if field == "size" {
                    format_footwear_size(&n.to_string())
                } else if field.to_ascii_lowercase().contains("price") {
                    format!("{:.2}", n.as_f64().unwrap_or(0.0))
                } else {
                    n.to_string()
                }
            }
            Some(Value::Bool(b)) => b.to_string(),
            _ => el.static_text.clone().unwrap_or_default(),
        }
    } else {
        el.static_text.clone().unwrap_or_default()
    };

    if raw_val.trim().is_empty() {
        return String::new();
    }

    let prefix = el.prefix.as_deref().unwrap_or("");
    let suffix = el.suffix.as_deref().unwrap_or("");
    format!("{prefix}{raw_val}{suffix}")
}
