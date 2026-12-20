use crate::auth::{require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::system::load_company_config_conn;
use crate::DesktopEngine;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use omnicanal_print::{
    build_cash_drawer_kick, build_escpos_receipt, compile_tspl_batch, compile_zpl_batch,
    list_system_printers, send_raw_bytes, LabelElementSpec, LabelProtocol, LabelTemplateSpec,
    PrintTarget, ReceiptItemSpec, ReceiptPaymentSpec, ReceiptPrintSpec, SystemPrinterInfo,
};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectPrintStatusResult {
    pub available: bool,
    pub engine: String,
    pub binary_path: Option<String>,
    pub printers: Vec<SystemPrinterInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectPrintJobResult {
    pub ok: bool,
    pub engine: String,
    pub bytes_written: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payload_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compiled_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintSaleReceiptDirectParams {
    pub tenant_id: Option<String>,
    pub sale_id: String,
    pub target: Option<PrintTarget>,
    pub paper_width_mm: Option<u16>,
    pub cut_paper: Option<bool>,
    pub kick_drawer: Option<bool>,
    pub print_barcode: Option<bool>,
    #[serde(default)]
    pub preview_only: bool,
    pub footer_message: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineLabelTemplate {
    pub name: Option<String>,
    pub width_mm: f64,
    pub height_mm: f64,
    pub elements_json: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintLabelsBatchDirectParams {
    pub tenant_id: Option<String>,
    pub template_id: Option<String>,
    pub template: Option<InlineLabelTemplate>,
    #[serde(default)]
    pub rows: Vec<Map<String, Value>>,
    pub protocol: Option<LabelProtocol>,
    pub dpi: Option<u16>,
    pub copies: Option<u32>,
    pub target: Option<PrintTarget>,
    #[serde(default)]
    pub preview_only: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KickCashDrawerDirectParams {
    pub target: Option<PrintTarget>,
    pub pin: Option<u8>,
    #[serde(default)]
    pub preview_only: bool,
}

pub fn list_printers(engine: &DesktopEngine) -> Result<DirectPrintStatusResult, DesktopError> {
    let _ = require_permission(engine, "pos.view")?;
    match list_system_printers() {
        Ok(printers) => Ok(DirectPrintStatusResult {
            available: true,
            engine: "rust_native_winspool".into(),
            binary_path: Some("embedded-in-process".into()),
            printers,
            error: None,
        }),
        Err(err) => Ok(DirectPrintStatusResult {
            available: false,
            engine: "rust_native_winspool".into(),
            binary_path: Some("embedded-in-process".into()),
            printers: Vec::new(),
            error: Some(err.to_string()),
        }),
    }
}

pub fn print_sale_receipt(
    engine: &DesktopEngine,
    params: &PrintSaleReceiptDirectParams,
) -> Result<DirectPrintJobResult, DesktopError> {
    let _ = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, params.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let sale_row: Option<(
        String,
        String,
        f64,
        f64,
        f64,
        f64,
        f64,
        f64,
        i64,
        f64,
        Option<String>,
        Option<String>,
    )> = conn
        .query_row(
            "SELECT s.sale_number, s.sold_at, s.subtotal, s.discount_amount, s.tax_amount, s.total_amount,
                    s.cash_received, s.change_amount, s.is_credit, s.balance_due, c.name, w.name
             FROM sales s
             LEFT JOIN customers c ON c.id = s.customer_id AND c.tenant_id = s.tenant_id
             LEFT JOIN warehouses w ON w.id = s.warehouse_id AND w.tenant_id = s.tenant_id
             WHERE s.id = ?1 AND s.tenant_id = ?2 LIMIT 1",
            params![params.sale_id, tenant_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                    r.get(10)?,
                    r.get(11)?,
                ))
            },
        )
        .optional()?;

    let Some((
        sale_number,
        sold_at,
        subtotal,
        discount_amount,
        tax_amount,
        total_amount,
        cash_received,
        change_amount,
        is_credit,
        balance_due,
        customer_name,
        branch_name,
    )) = sale_row
    else {
        return Err(DesktopError::Business(
            "Venta no encontrada para este tenant".into(),
        ));
    };

    let mut item_stmt = conn.prepare(
        "SELECT si.product_name, IFNULL(p.sku, ''), si.quantity, si.unit_price, si.line_total, IFNULL(si.is_clearance, 0)
         FROM sale_items si
         LEFT JOIN products p ON p.id = si.product_id AND p.tenant_id = si.tenant_id
         WHERE si.sale_id = ?1 AND si.tenant_id = ?2",
    )?;
    let items: Vec<ReceiptItemSpec> = item_stmt
        .query_map(params![params.sale_id, tenant_id], |r| {
            Ok(ReceiptItemSpec {
                name: r.get(0)?,
                sku: r.get(1)?,
                qty: r.get(2)?,
                unit_price: r.get(3)?,
                line_total: r.get(4)?,
                is_clearance: r.get::<_, i64>(5)? == 1,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut pay_stmt = conn.prepare(
        "SELECT method, amount, reference FROM sale_payments WHERE sale_id = ?1 AND tenant_id = ?2",
    )?;
    let payments: Vec<ReceiptPaymentSpec> = pay_stmt
        .query_map(params![params.sale_id, tenant_id], |r| {
            Ok(ReceiptPaymentSpec {
                method: r.get(0)?,
                amount: r.get(1)?,
                reference: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let company = load_company_config_conn(&conn, &tenant_id)?;
    let spec = ReceiptPrintSpec {
        company_name: company.company_name,
        branch_name: branch_name.unwrap_or_else(|| "Sucursal Principal".into()),
        rfc: Some(company.tax_id),
        address: Some(company.address_line_1),
        phone: Some(company.phone_primary),
        sale_number: sale_number.clone(),
        sold_at,
        cashier_name: None,
        customer_name,
        paper_width_mm: params.paper_width_mm.unwrap_or(80),
        items,
        subtotal,
        discount_amount,
        tax_amount,
        total_amount,
        payments,
        cash_received,
        change_amount,
        is_credit: is_credit == 1,
        balance_due,
        footer_message: params
            .footer_message
            .clone()
            .or(Some(company.ticket_footer_notice)),
        cut_paper: params.cut_paper.unwrap_or(true),
        kick_drawer: params.kick_drawer.unwrap_or(false),
        print_barcode: params.print_barcode.unwrap_or(true),
    };

    let bytes = build_escpos_receipt(&spec);
    let b64 = BASE64.encode(&bytes);
    if params.preview_only {
        return Ok(DirectPrintJobResult {
            ok: true,
            engine: "rust_native_winspool".into(),
            bytes_written: bytes.len(),
            payload_base64: Some(b64),
            compiled_text: None,
            message: Some("Ticket ESC/POS generado nativamente en Rust.".into()),
        });
    }

    let Some(ref target) = params.target else {
        return Err(DesktopError::Business(
            "Se requiere `target` para imprimir físicamente el ticket".into(),
        ));
    };
    let written = send_raw_bytes(target, &format!("Omnicanal Ticket {sale_number}"), &bytes)?;
    Ok(DirectPrintJobResult {
        ok: true,
        engine: "rust_native_winspool".into(),
        bytes_written: written,
        payload_base64: Some(b64),
        compiled_text: None,
        message: Some("Ticket impreso directamente.".into()),
    })
}

pub fn print_labels_batch(
    engine: &DesktopEngine,
    params: &PrintLabelsBatchDirectParams,
) -> Result<DirectPrintJobResult, DesktopError> {
    let _ = require_permission(engine, "inventory.view")?;
    let tenant_id = resolve_tenant_id(engine, params.tenant_id.as_deref())?;
    if params.rows.is_empty() {
        return Err(DesktopError::Business(
            "Se requiere al menos una fila de etiqueta para imprimir".into(),
        ));
    }

    let inline_tpl = if let Some(ref t) = params.template {
        t.clone()
    } else if let Some(ref tid) = params.template_id {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let row: Option<(String, f64, f64, String)> = conn
            .query_row(
                "SELECT name, width_mm, height_mm, elements_json FROM label_templates WHERE id = ?1 AND tenant_id = ?2 LIMIT 1",
                params![tid, tenant_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        let Some((name, width_mm, height_mm, elements_json)) = row else {
            return Err(DesktopError::Business(
                "Plantilla de etiqueta no encontrada para este tenant".into(),
            ));
        };
        InlineLabelTemplate {
            name: Some(name),
            width_mm,
            height_mm,
            elements_json,
        }
    } else {
        return Err(DesktopError::Business(
            "Se requiere `template` o `templateId`".into(),
        ));
    };

    let elements: Vec<LabelElementSpec> =
        serde_json::from_str(&inline_tpl.elements_json).unwrap_or_default();
    let tpl_spec = LabelTemplateSpec {
        name: inline_tpl.name.unwrap_or_else(|| "Etiqueta".into()),
        width_mm: inline_tpl.width_mm,
        height_mm: inline_tpl.height_mm,
        dpi: params.dpi.unwrap_or(203),
        elements,
    };

    let protocol = params.protocol.unwrap_or(LabelProtocol::Zpl);
    let copies = params.copies.unwrap_or(1).max(1);
    let compiled = match protocol {
        LabelProtocol::Zpl => compile_zpl_batch(&tpl_spec, &params.rows, copies),
        LabelProtocol::Tspl => compile_tspl_batch(&tpl_spec, &params.rows, copies),
    };
    let bytes = compiled.as_bytes();

    if params.preview_only {
        return Ok(DirectPrintJobResult {
            ok: true,
            engine: "rust_native_winspool".into(),
            bytes_written: bytes.len(),
            payload_base64: None,
            compiled_text: Some(compiled),
            message: Some("Etiquetas compiladas nativamente en Rust.".into()),
        });
    }

    let Some(ref target) = params.target else {
        return Err(DesktopError::Business(
            "Se requiere `target` para imprimir físicamente las etiquetas".into(),
        ));
    };
    let written = send_raw_bytes(target, "Omnicanal Etiquetas", bytes)?;
    Ok(DirectPrintJobResult {
        ok: true,
        engine: "rust_native_winspool".into(),
        bytes_written: written,
        payload_base64: None,
        compiled_text: Some(compiled),
        message: Some("Etiquetas impresas directamente.".into()),
    })
}

pub fn kick_cash_drawer(
    engine: &DesktopEngine,
    params: &KickCashDrawerDirectParams,
) -> Result<DirectPrintJobResult, DesktopError> {
    let _ = require_permission(engine, "pos.sale")?;
    let bytes = build_cash_drawer_kick(params.pin.unwrap_or(2));
    let b64 = BASE64.encode(&bytes);
    if params.preview_only {
        return Ok(DirectPrintJobResult {
            ok: true,
            engine: "rust_native_winspool".into(),
            bytes_written: bytes.len(),
            payload_base64: Some(b64),
            compiled_text: None,
            message: Some("Pulso de cajón generado nativamente en Rust.".into()),
        });
    }
    let Some(ref target) = params.target else {
        return Err(DesktopError::Business(
            "Se requiere `target` para abrir el cajón de dinero".into(),
        ));
    };
    let written = send_raw_bytes(target, "Omnicanal Cajon", &bytes)?;
    Ok(DirectPrintJobResult {
        ok: true,
        engine: "rust_native_winspool".into(),
        bytes_written: written,
        payload_base64: Some(b64),
        compiled_text: None,
        message: Some("Pulso enviado al cajón.".into()),
    })
}
