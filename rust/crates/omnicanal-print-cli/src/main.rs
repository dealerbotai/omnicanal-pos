use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use omnicanal_print::{
    build_cash_drawer_kick, build_escpos_receipt, compile_tspl_batch, compile_zpl_batch,
    list_system_printers, send_raw_bytes, LabelProtocol, LabelTemplateSpec, PrintTarget,
    ReceiptPrintSpec,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::io::Read;

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum PrintCommand {
    ListPrinters,
    PrintReceipt {
        #[serde(default)]
        target: Option<PrintTarget>,
        #[serde(default, alias = "previewOnly")]
        preview_only: bool,
        receipt: ReceiptPrintSpec,
    },
    PrintLabels {
        #[serde(default)]
        target: Option<PrintTarget>,
        #[serde(default, alias = "previewOnly")]
        preview_only: bool,
        #[serde(default = "default_protocol")]
        protocol: LabelProtocol,
        #[serde(default = "default_copies")]
        copies: u32,
        template: LabelTemplateSpec,
        rows: Vec<Map<String, Value>>,
    },
    KickDrawer {
        #[serde(default)]
        target: Option<PrintTarget>,
        #[serde(default, alias = "previewOnly")]
        preview_only: bool,
        #[serde(default)]
        pin: Option<u8>,
    },
}

fn default_protocol() -> LabelProtocol {
    LabelProtocol::Zpl
}

fn default_copies() -> u32 {
    1
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    printers: Option<Vec<omnicanal_print::SystemPrinterInfo>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes_written: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    payload_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    compiled_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn err_response(msg: impl Into<String>) -> CliResponse {
    CliResponse {
        ok: false,
        printers: None,
        bytes_written: None,
        payload_base64: None,
        compiled_text: None,
        error: Some(msg.into()),
    }
}

fn execute_command(cmd: PrintCommand) -> CliResponse {
    match cmd {
        PrintCommand::ListPrinters => match list_system_printers() {
            Ok(printers) => CliResponse {
                ok: true,
                printers: Some(printers),
                bytes_written: None,
                payload_base64: None,
                compiled_text: None,
                error: None,
            },
            Err(e) => err_response(e.to_string()),
        },
        PrintCommand::PrintReceipt {
            target,
            preview_only,
            receipt,
        } => {
            let bytes = build_escpos_receipt(&receipt);
            let b64 = BASE64.encode(&bytes);
            if preview_only {
                return CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(bytes.len()),
                    payload_base64: Some(b64),
                    compiled_text: None,
                    error: None,
                };
            }
            let Some(tgt) = target else {
                return err_response("Se requiere `target` para imprimir físicamente el ticket");
            };
            let title = format!("Omnicanal Ticket {}", receipt.sale_number);
            match send_raw_bytes(&tgt, &title, &bytes) {
                Ok(written) => CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(written),
                    payload_base64: Some(b64),
                    compiled_text: None,
                    error: None,
                },
                Err(e) => err_response(e.to_string()),
            }
        }
        PrintCommand::PrintLabels {
            target,
            preview_only,
            protocol,
            copies,
            template,
            rows,
        } => {
            let compiled = match protocol {
                LabelProtocol::Zpl => compile_zpl_batch(&template, &rows, copies),
                LabelProtocol::Tspl => compile_tspl_batch(&template, &rows, copies),
            };
            let bytes = compiled.as_bytes();
            if preview_only {
                return CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(bytes.len()),
                    payload_base64: None,
                    compiled_text: Some(compiled),
                    error: None,
                };
            }
            let Some(tgt) = target else {
                return err_response(
                    "Se requiere `target` para imprimir físicamente las etiquetas",
                );
            };
            match send_raw_bytes(&tgt, "Omnicanal Etiquetas", bytes) {
                Ok(written) => CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(written),
                    payload_base64: None,
                    compiled_text: Some(compiled),
                    error: None,
                },
                Err(e) => err_response(e.to_string()),
            }
        }
        PrintCommand::KickDrawer {
            target,
            preview_only,
            pin,
        } => {
            let bytes = build_cash_drawer_kick(pin.unwrap_or(2));
            let b64 = BASE64.encode(&bytes);
            if preview_only {
                return CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(bytes.len()),
                    payload_base64: Some(b64),
                    compiled_text: None,
                    error: None,
                };
            }
            let Some(tgt) = target else {
                return err_response("Se requiere `target` para abrir el cajón de dinero");
            };
            match send_raw_bytes(&tgt, "Omnicanal Cajon", &bytes) {
                Ok(written) => CliResponse {
                    ok: true,
                    printers: None,
                    bytes_written: Some(written),
                    payload_base64: Some(b64),
                    compiled_text: None,
                    error: None,
                },
                Err(e) => err_response(e.to_string()),
            }
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let resp = if args.iter().any(|a| a == "--list-printers") {
        execute_command(PrintCommand::ListPrinters)
    } else {
        let mut input = String::new();
        if let Err(e) = std::io::stdin().read_to_string(&mut input) {
            err_response(format!("Error leyendo stdin: {e}"))
        } else if input.trim().is_empty() {
            err_response("Entrada JSON vacía en stdin")
        } else {
            match serde_json::from_str::<PrintCommand>(&input) {
                Ok(cmd) => execute_command(cmd),
                Err(e) => err_response(format!("Comando JSON inválido: {e}")),
            }
        }
    };

    let ok = resp.ok;
    println!(
        "{}",
        serde_json::to_string(&resp).unwrap_or_else(|_| r#"{"ok":false,"error":"Serialize error"}"#.into())
    );
    if !ok {
        std::process::exit(1);
    }
}
