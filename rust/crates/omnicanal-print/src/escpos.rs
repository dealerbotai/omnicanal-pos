use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptItemSpec {
    pub name: String,
    #[serde(default)]
    pub sku: String,
    pub qty: f64,
    pub unit_price: f64,
    pub line_total: f64,
    #[serde(default)]
    pub is_clearance: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptPaymentSpec {
    pub method: String,
    pub amount: f64,
    #[serde(default)]
    pub reference: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptPrintSpec {
    pub company_name: String,
    #[serde(default)]
    pub branch_name: String,
    #[serde(default)]
    pub rfc: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    pub sale_number: String,
    pub sold_at: String,
    #[serde(default)]
    pub cashier_name: Option<String>,
    #[serde(default)]
    pub customer_name: Option<String>,
    #[serde(default = "default_paper_width")]
    pub paper_width_mm: u16,
    pub items: Vec<ReceiptItemSpec>,
    pub subtotal: f64,
    #[serde(default)]
    pub discount_amount: f64,
    #[serde(default)]
    pub tax_amount: f64,
    pub total_amount: f64,
    #[serde(default)]
    pub payments: Vec<ReceiptPaymentSpec>,
    #[serde(default)]
    pub cash_received: f64,
    #[serde(default)]
    pub change_amount: f64,
    #[serde(default)]
    pub is_credit: bool,
    #[serde(default)]
    pub balance_due: f64,
    #[serde(default)]
    pub footer_message: Option<String>,
    #[serde(default = "default_true")]
    pub cut_paper: bool,
    #[serde(default)]
    pub kick_drawer: bool,
    #[serde(default = "default_true")]
    pub print_barcode: bool,
}

fn default_paper_width() -> u16 {
    80
}

fn default_true() -> bool {
    true
}

/// Genera pulso ESC/POS para abrir el cajón de dinero conectado al puerto RJ11 de la impresora.
/// `pin`: 2 (por defecto, conector m=0) o 5 (conector m=1).
pub fn build_cash_drawer_kick(pin: u8) -> Vec<u8> {
    let connector = if pin == 5 { 1u8 } else { 0u8 };
    vec![0x1B, 0x70, connector, 0x19, 0xFA]
}

fn encode_cp1252(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    for ch in text.chars() {
        let b = match ch {
            '\u{0000}'..='\u{007F}' => ch as u8,
            '€' => 0x80,
            '•' => 0x95,
            '–' => 0x96,
            '—' => 0x97,
            '™' => 0x99,
            '¡' => 0xA1,
            '¢' => 0xA2,
            '£' => 0xA3,
            '¤' => 0xA4,
            '¥' => 0xA5,
            '°' => 0xB0,
            '±' => 0xB1,
            '½' => 0xBD,
            '¿' => 0xBF,
            'Á' => 0xC1,
            'É' => 0xC9,
            'Í' => 0xCD,
            'Ñ' => 0xD1,
            'Ó' => 0xD3,
            'Ú' => 0xDA,
            'Ü' => 0xDC,
            'á' => 0xE1,
            'é' => 0xE9,
            'í' => 0xED,
            'ñ' => 0xF1,
            'ó' => 0xF3,
            'ú' => 0xFA,
            'ü' => 0xFC,
            ' ' => b' ',
            _ => b'?',
        };
        out.push(b);
    }
    out
}

fn push_line(buf: &mut Vec<u8>, text: &str) {
    buf.extend_from_slice(&encode_cp1252(text));
    buf.push(b'\n');
}

fn format_two_cols(left: &str, right: &str, width: usize) -> String {
    let l_chars: Vec<char> = left.chars().collect();
    let r_chars: Vec<char> = right.chars().collect();
    if r_chars.len() >= width {
        return right.chars().take(width).collect();
    }
    let max_left = width.saturating_sub(r_chars.len() + 1);
    let truncated_left: String = l_chars.into_iter().take(max_left).collect();
    let spaces = width
        .saturating_sub(truncated_left.chars().count())
        .saturating_sub(r_chars.len());
    format!("{truncated_left}{}{right}", " ".repeat(spaces.max(1)))
}

fn format_money(v: f64) -> String {
    format!("${v:.2}")
}

fn payment_label(method: &str) -> &str {
    match method.to_ascii_lowercase().as_str() {
        "cash" => "Efectivo",
        "card" => "Tarjeta",
        "transfer" => "Transferencia",
        "deposit" => "Depósito",
        "codi" => "CoDi",
        "mixed" => "Mixto",
        "credit" => "Crédito",
        _ => method,
    }
}

pub fn build_escpos_receipt(spec: &ReceiptPrintSpec) -> Vec<u8> {
    let cols: usize = if spec.paper_width_mm <= 60 { 32 } else { 48 };
    let sep = "-".repeat(cols);
    let eq_sep = "=".repeat(cols);
    let mut buf: Vec<u8> = Vec::with_capacity(1024);

    // Inicializar impresora + Code Page 1252 (Latin-1 extendido)
    buf.extend_from_slice(&[0x1B, 0x40]); // ESC @
    buf.extend_from_slice(&[0x1B, 0x74, 0x10]); // ESC t 16 (WPC1252)

    // Encabezado centrado
    buf.extend_from_slice(&[0x1B, 0x61, 0x01]); // ESC a 1 (center)
    buf.extend_from_slice(&[0x1B, 0x45, 0x01]); // ESC E 1 (bold on)
    buf.extend_from_slice(&[0x1D, 0x21, 0x11]); // GS ! 0x11 (2x width & height)
    push_line(&mut buf, &spec.company_name);
    buf.extend_from_slice(&[0x1D, 0x21, 0x00]); // GS ! 0 (normal)
    buf.extend_from_slice(&[0x1B, 0x45, 0x00]); // bold off

    if !spec.branch_name.trim().is_empty() {
        push_line(&mut buf, spec.branch_name.trim());
    }
    if let Some(rfc) = &spec.rfc {
        if !rfc.trim().is_empty() {
            push_line(&mut buf, &format!("RFC: {}", rfc.trim()));
        }
    }
    if let Some(addr) = &spec.address {
        if !addr.trim().is_empty() {
            push_line(&mut buf, addr.trim());
        }
    }
    if let Some(phone) = &spec.phone {
        if !phone.trim().is_empty() {
            push_line(&mut buf, &format!("Tel: {}", phone.trim()));
        }
    }

    // Metadatos del ticket (alineado a la izquierda)
    buf.extend_from_slice(&[0x1B, 0x61, 0x00]); // ESC a 0 (left)
    push_line(&mut buf, &sep);
    push_line(&mut buf, &format!("Ticket: {}", spec.sale_number));
    push_line(&mut buf, &format!("Fecha : {}", spec.sold_at));
    if let Some(cashier) = &spec.cashier_name {
        if !cashier.trim().is_empty() {
            push_line(&mut buf, &format!("Cajero: {}", cashier.trim()));
        }
    }
    if let Some(customer) = &spec.customer_name {
        if !customer.trim().is_empty() {
            push_line(&mut buf, &format!("Cliente: {}", customer.trim()));
        }
    }
    push_line(&mut buf, &sep);

    // Partidas
    for item in &spec.items {
        let title = if item.is_clearance {
            format!("{} [REMATE]", item.name)
        } else {
            item.name.clone()
        };
        push_line(&mut buf, &title);
        let qty_str = if (item.qty.fract()).abs() < 0.001 {
            format!("{}", item.qty as i64)
        } else {
            format!("{:.2}", item.qty)
        };
        let detail_left = if item.sku.trim().is_empty() {
            format!("  {qty_str} x {}", format_money(item.unit_price))
        } else {
            format!("  [{}] {qty_str} x {}", item.sku.trim(), format_money(item.unit_price))
        };
        let detail_right = format_money(item.line_total);
        push_line(&mut buf, &format_two_cols(&detail_left, &detail_right, cols));
    }

    push_line(&mut buf, &sep);
    push_line(
        &mut buf,
        &format_two_cols("Subtotal:", &format_money(spec.subtotal), cols),
    );
    if spec.discount_amount > 0.001 {
        push_line(
            &mut buf,
            &format_two_cols("Descuento:", &format!("-{}", format_money(spec.discount_amount)), cols),
        );
    }
    if spec.tax_amount > 0.001 {
        push_line(
            &mut buf,
            &format_two_cols("IVA / Impuestos:", &format_money(spec.tax_amount), cols),
        );
    }

    buf.extend_from_slice(&[0x1B, 0x45, 0x01]); // bold on
    buf.extend_from_slice(&[0x1D, 0x21, 0x01]); // 2x height
    push_line(
        &mut buf,
        &format_two_cols("TOTAL:", &format_money(spec.total_amount), cols),
    );
    buf.extend_from_slice(&[0x1D, 0x21, 0x00]); // normal size
    buf.extend_from_slice(&[0x1B, 0x45, 0x00]); // bold off
    push_line(&mut buf, &eq_sep);

    // Pagos y cambio / crédito
    for p in &spec.payments {
        let label = format!("Pago ({}):", payment_label(&p.method));
        push_line(&mut buf, &format_two_cols(&label, &format_money(p.amount), cols));
        if let Some(ref_str) = &p.reference {
            if !ref_str.trim().is_empty() {
                push_line(&mut buf, &format!("  Ref: {}", ref_str.trim()));
            }
        }
    }
    if spec.cash_received > 0.001 {
        push_line(
            &mut buf,
            &format_two_cols("Recibido:", &format_money(spec.cash_received), cols),
        );
    }
    if spec.change_amount > 0.001 {
        push_line(
            &mut buf,
            &format_two_cols("Cambio:", &format_money(spec.change_amount), cols),
        );
    }
    if spec.is_credit {
        push_line(
            &mut buf,
            &format_two_cols("Saldo Crédito:", &format_money(spec.balance_due), cols),
        );
    }

    // Código de barras Code-128 del folio
    if spec.print_barcode && spec.sale_number.is_ascii() && spec.sale_number.len() <= 24 {
        let payload = format!("{{B{}", spec.sale_number);
        let bytes = payload.as_bytes();
        if bytes.len() <= 255 {
            buf.extend_from_slice(&[0x1B, 0x61, 0x01]); // center
            buf.extend_from_slice(&[0x1D, 0x48, 0x02]); // GS H 2 (HRI below)
            buf.extend_from_slice(&[0x1D, 0x68, 52]); // GS h 52 (height)
            buf.extend_from_slice(&[0x1D, 0x77, 0x02]); // GS w 2 (width)
            buf.extend_from_slice(&[0x1D, 0x6B, 73, bytes.len() as u8]); // GS k 73 (Code128)
            buf.extend_from_slice(bytes);
            buf.push(b'\n');
        }
    }

    // Pie de ticket
    buf.extend_from_slice(&[0x1B, 0x61, 0x01]); // center
    if let Some(footer) = &spec.footer_message {
        if !footer.trim().is_empty() {
            push_line(&mut buf, footer.trim());
        }
    } else {
        push_line(&mut buf, "¡Gracias por su compra!");
    }

    // Avance de papel para corte limpio
    buf.extend_from_slice(b"\n\n\n\n");

    if spec.cut_paper {
        buf.extend_from_slice(&[0x1D, 0x56, 0x42, 0x00]); // GS V 66 0 (partial cut)
    }
    if spec.kick_drawer {
        buf.extend_from_slice(&build_cash_drawer_kick(2));
    }

    buf
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_escpos_with_remate_cut_drawer_and_cp1252() {
        let spec = ReceiptPrintSpec {
            company_name: "Eskinboots León".into(),
            branch_name: "Sucursal Centro".into(),
            rfc: Some("ESK010101ABC".into()),
            address: None,
            phone: None,
            sale_number: "V-10045".into(),
            sold_at: "2026-12-17 10:30".into(),
            cashier_name: Some("María Peña".into()),
            customer_name: Some("Zapatería 25½".into()),
            paper_width_mm: 80,
            items: vec![ReceiptItemSpec {
                name: "Bota Vaquera 25½".into(),
                sku: "MOD-9239-25.5".into(),
                qty: 1.0,
                unit_price: 1200.0,
                line_total: 1200.0,
                is_clearance: true,
            }],
            subtotal: 1200.0,
            discount_amount: 0.0,
            tax_amount: 0.0,
            total_amount: 1200.0,
            payments: vec![ReceiptPaymentSpec {
                method: "cash".into(),
                amount: 1500.0,
                reference: None,
            }],
            cash_received: 1500.0,
            change_amount: 300.0,
            is_credit: false,
            balance_due: 0.0,
            footer_message: None,
            cut_paper: true,
            kick_drawer: true,
            print_barcode: true,
        };

        let raw = build_escpos_receipt(&spec);
        // Init ESC @
        assert_eq!(&raw[0..2], &[0x1B, 0x40]);
        // CP1252 select ESC t 16
        assert_eq!(&raw[2..5], &[0x1B, 0x74, 0x10]);
        // Contains [REMATE]
        assert!(raw.windows(8).any(|w| w == b"[REMATE]"));
        // Contains CP1252 ñ (0xF1) and ½ (0xBD)
        assert!(raw.contains(&0xF1));
        assert!(raw.contains(&0xBD));
        // Ends with partial cut + drawer pulse
        assert!(raw.windows(4).any(|w| w == [0x1D, 0x56, 0x42, 0x00]));
        assert!(raw.ends_with(&[0x1B, 0x70, 0x00, 0x19, 0xFA]));
    }
}
