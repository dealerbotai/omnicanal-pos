use crate::auth::{
    record_audit_log_conn, require_auth, require_permission, resolve_tenant_id,
};
use crate::error::DesktopError;
use crate::sales::{
    create_sale_conn, get_sale_detail_conn, CreateSaleInput, CreatedSaleItemSummary,
    CreatedSaleResult, SalePaymentInput,
};
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use chrono::{DateTime, Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;

const PEY_BASE_URL: &str = "https://api.pey.mx";
const PEY_QR_EXPIRATION_SECONDS: i64 = 600;
const AMOUNT_TOLERANCE: f64 = 0.01;
const DEFAULT_CONCEPT: &str = "Venta POS · CobroDirecto";

#[derive(Debug, Default)]
pub struct MockPeyState {
    pub counter: u64,
    pub transactions: HashMap<String, Vec<PeyQrTransaction>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeyAmountBreakdown {
    pub base: f64,
    #[serde(default)]
    pub tip: Option<f64>,
    #[serde(default)]
    pub fee: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeyQrTransaction {
    pub id: String,
    pub status: String,
    pub amount: f64,
    pub amount_breakdown: PeyAmountBreakdown,
    pub currency: String,
    pub payment_method: String,
    pub description: String,
    pub date_created: i64,
    #[serde(default)]
    pub date_paid: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeyTransaction {
    pub id: String,
    pub status: String,
    pub amount: f64,
    pub amount_breakdown: Option<PeyAmountBreakdown>,
    pub payable_type: String,
    pub payable_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodiChargePaymentDto {
    pub id: String,
    pub transaction_id: String,
    pub amount: f64,
    pub base_amount: Option<f64>,
    pub date_paid: Option<i64>,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodiChargeDto {
    pub id: String,
    pub tenant_id: String,
    pub sale_id: Option<String>,
    pub laundry_order_id: Option<String>,
    pub codi_qr_id: String,
    pub qr_string: String,
    pub qr_image_base64: Option<String>,
    pub amount: f64,
    pub concept: String,
    pub num_ref: String,
    pub status: String,
    pub mode: String,
    pub transaction_id: Option<String>,
    pub date_paid: Option<i64>,
    pub error_message: Option<String>,
    pub expires_at: String,
    pub created_at: String,
    pub extra_payments: Vec<CodiChargePaymentDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodiConfigInfo {
    pub mode: String,
    pub has_api_key: bool,
    pub api_key_source: Option<String>,
    pub bank_account_id: Option<String>,
    pub bank_account_source: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodiConnectionTestResult {
    pub ok: bool,
    pub mode: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryOrderItemDto {
    pub id: String,
    pub tenant_id: String,
    pub order_id: String,
    pub service_id: Option<String>,
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub subtotal: f64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaundryOrderDto {
    pub id: String,
    pub tenant_id: String,
    pub order_number: String,
    pub customer_id: Option<String>,
    pub customer_name: String,
    pub customer_phone: Option<String>,
    pub customer_address: Option<String>,
    pub status: String,
    pub payment_status: String,
    pub subtotal: f64,
    pub discount_amount: f64,
    pub total_amount: f64,
    pub paid_amount: f64,
    pub payment_method: Option<String>,
    pub promised_at: Option<String>,
    pub delivered_at: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
    pub items: Vec<LaundryOrderItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCodiChargeInput {
    pub tenant_id: Option<String>,
    pub amount: f64,
    pub concept: Option<String>,
    pub laundry_order_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodiChargeLookupInput {
    pub tenant_id: Option<String>,
    pub charge_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmCodiSaleInput {
    pub tenant_id: Option<String>,
    pub charge_id: String,
    pub sale: CreateSaleInput,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmLaundryOrderPaymentInput {
    pub tenant_id: Option<String>,
    pub charge_id: String,
    pub order_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCodiConfigInput {
    pub tenant_id: Option<String>,
    pub api_key: Option<String>,
    pub bank_account_id: Option<String>,
}

struct ResolvedCodiConfig {
    api_key: String,
    api_key_source: Option<String>,
    bank_account_id: String,
    bank_account_source: Option<String>,
    mode: String,
}

struct ChargeRow {
    id: String,
    tenant_id: String,
    sale_id: Option<String>,
    laundry_order_id: Option<String>,
    codi_qr_id: String,
    qr_string: String,
    qr_image_base64: Option<String>,
    amount: f64,
    concept: String,
    num_ref: String,
    status: String,
    mode: String,
    transaction_id: Option<String>,
    date_paid: Option<i64>,
    error_message: Option<String>,
    expires_at: String,
    created_at: String,
}

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn read_tenant_settings_obj(conn: &Connection, tenant_id: &str) -> Result<Value, DesktopError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT settings FROM tenants WHERE id = ?1 LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    if let Some(txt) = raw {
        if let Ok(v @ Value::Object(_)) = serde_json::from_str::<Value>(&txt) {
            return Ok(v);
        }
    }
    Ok(json!({}))
}

fn resolve_codi_config_conn(
    conn: &Connection,
    tenant_id: &str,
) -> Result<ResolvedCodiConfig, DesktopError> {
    let env_key = std::env::var("PEY_API_KEY")
        .unwrap_or_default()
        .trim()
        .to_string();
    let env_bank = std::env::var("PEY_BANK_ACCOUNT_ID")
        .unwrap_or_default()
        .trim()
        .to_string();
    let settings = read_tenant_settings_obj(conn, tenant_id)?;
    let stored_key = settings
        .get("peyApiKey")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let stored_bank = settings
        .get("peyBankAccountId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let (api_key, api_key_source) = if !env_key.is_empty() {
        (env_key, Some("env".to_string()))
    } else if !stored_key.is_empty() {
        (stored_key, Some("settings".to_string()))
    } else {
        (String::new(), None)
    };
    let (bank_account_id, bank_account_source) = if !env_bank.is_empty() {
        (env_bank, Some("env".to_string()))
    } else if !stored_bank.is_empty() {
        (stored_bank, Some("settings".to_string()))
    } else {
        (String::new(), None)
    };
    let mode = if api_key.is_empty() {
        "demo".to_string()
    } else {
        "real".to_string()
    };

    Ok(ResolvedCodiConfig {
        api_key,
        api_key_source,
        bank_account_id,
        bank_account_source,
        mode,
    })
}

fn get_charge_conn(
    conn: &Connection,
    tenant_id: &str,
    charge_id: &str,
) -> Result<Option<ChargeRow>, DesktopError> {
    conn.query_row(
        "SELECT id, tenant_id, sale_id, laundry_order_id, codi_qr_id, qr_string, qr_image_base64,
                amount, concept, num_ref, status, mode, transaction_id, date_paid, error_message,
                expires_at, created_at
         FROM codi_charges WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
        params![tenant_id, charge_id],
        |r| {
            Ok(ChargeRow {
                id: r.get(0)?,
                tenant_id: r.get(1)?,
                sale_id: r.get(2)?,
                laundry_order_id: r.get(3)?,
                codi_qr_id: r.get(4)?,
                qr_string: r.get(5)?,
                qr_image_base64: r.get(6)?,
                amount: r.get(7)?,
                concept: r.get(8)?,
                num_ref: r.get(9)?,
                status: r.get(10)?,
                mode: r.get(11)?,
                transaction_id: r.get(12)?,
                date_paid: r.get(13)?,
                error_message: r.get(14)?,
                expires_at: r.get(15)?,
                created_at: r.get(16)?,
            })
        },
    )
    .optional()
    .map_err(DesktopError::from)
}

fn to_charge_dto_conn(
    conn: &Connection,
    tenant_id: &str,
    row: ChargeRow,
) -> Result<CodiChargeDto, DesktopError> {
    let mut stmt = conn.prepare(
        "SELECT id, transaction_id, amount, base_amount, date_paid, is_primary
         FROM codi_charge_payments
         WHERE tenant_id = ?1 AND charge_id = ?2
         ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id, row.id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, f64>(2)?,
            r.get::<_, Option<f64>>(3)?,
            r.get::<_, Option<i64>>(4)?,
            r.get::<_, i64>(5)?,
        ))
    })?;
    let mut extra_payments = Vec::new();
    for item in rows {
        let (id, transaction_id, amount, base_amount, date_paid, is_primary) = item?;
        if is_primary == 0 {
            extra_payments.push(CodiChargePaymentDto {
                id,
                transaction_id,
                amount,
                base_amount,
                date_paid,
                is_primary: false,
            });
        }
    }
    Ok(CodiChargeDto {
        id: row.id,
        tenant_id: row.tenant_id,
        sale_id: row.sale_id,
        laundry_order_id: row.laundry_order_id,
        codi_qr_id: row.codi_qr_id,
        qr_string: row.qr_string,
        qr_image_base64: row.qr_image_base64,
        amount: row.amount,
        concept: row.concept,
        num_ref: row.num_ref,
        status: row.status,
        mode: row.mode,
        transaction_id: row.transaction_id,
        date_paid: row.date_paid,
        error_message: row.error_message,
        expires_at: row.expires_at,
        created_at: row.created_at,
        extra_payments,
    })
}

fn load_charge_dto_conn(
    conn: &Connection,
    tenant_id: &str,
    charge_id: &str,
) -> Result<CodiChargeDto, DesktopError> {
    let row = get_charge_conn(conn, tenant_id, charge_id)?
        .ok_or_else(|| DesktopError::Business("Cobro CoDi no encontrado".into()))?;
    to_charge_dto_conn(conn, tenant_id, row)
}

fn normalize_qr_image_base64(raw: Option<&str>) -> Option<String> {
    let trimmed = clean_opt(raw)?;
    if trimmed.starts_with("data:") {
        if let Some(idx) = trimmed.find(',') {
            return clean_opt(Some(&trimmed[idx + 1..]));
        }
    }
    Some(trimmed)
}

fn is_expired(expires_at: &str) -> bool {
    DateTime::parse_from_rfc3339(expires_at)
        .map(|dt| dt.with_timezone(&Utc) <= Utc::now())
        .unwrap_or(false)
}

async fn pey_create_qr_real(
    client: &reqwest::Client,
    api_key: &str,
    amount: f64,
    concept: &str,
    expiration: i64,
    num_ref: &str,
    generate_image: bool,
    bank_account_id: Option<&str>,
    tenant_id: Option<&str>,
) -> Result<(String, String, Option<String>), DesktopError> {
    let mut body = json!({
        "amount": amount,
        "concept": concept,
        "expiration": expiration,
        "numRef": num_ref,
        "generateImage": generate_image,
    });
    if let Some(bank) = bank_account_id.filter(|s| !s.is_empty()) {
        body["bankAccountId"] = json!(bank);
    }
    if let Some(tid) = tenant_id {
        body["metadata"] = json!({ "source": "cobrodirecto", "tenant": tid });
    }

    let resp = client
        .post(format!("{PEY_BASE_URL}/codi/qr"))
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| DesktopError::Network(format!("No se pudo contactar a la API de pey: {e}")))?;
    let status = resp.status();
    let payload: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let msg = payload
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("La API de pey respondió con HTTP {}", status.as_u16()));
        let err_type = payload
            .pointer("/error/type")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let extra = if err_type == "INVALID_STATE" {
            " — habilita el producto CoDi para esta llave/cuenta en el portal de pey."
        } else {
            ""
        };
        return Err(DesktopError::Business(format!("{msg}{extra}")));
    }
    let id = payload
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| DesktopError::Business("La API de pey devolvió un QR incompleto".into()))?
        .to_string();
    let qr_string = payload
        .get("qrString")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| DesktopError::Business("La API de pey devolvió un QR incompleto".into()))?
        .to_string();
    let qr_image = normalize_qr_image_base64(payload.get("qrImage").and_then(|v| v.as_str()));
    Ok((id, qr_string, qr_image))
}

async fn pey_list_qr_transactions_real(
    client: &reqwest::Client,
    api_key: &str,
    codi_qr_id: &str,
) -> Result<Vec<PeyQrTransaction>, DesktopError> {
    let resp = client
        .get(format!("{PEY_BASE_URL}/transaction/codi/qr/{codi_qr_id}"))
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|e| DesktopError::Network(format!("Error consultando QR CoDi en pey: {e}")))?;
    if !resp.status().is_success() {
        return Err(DesktopError::Network(format!(
            "Error HTTP {} consultando QR CoDi en pey",
            resp.status().as_u16()
        )));
    }
    let val: Value = resp.json().await.unwrap_or(Value::Null);
    let items_val = val.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(serde_json::from_value(items_val).unwrap_or_default())
}

async fn pey_get_transaction_real(
    client: &reqwest::Client,
    api_key: &str,
    txn_id: &str,
) -> Result<PeyTransaction, DesktopError> {
    let resp = client
        .get(format!("{PEY_BASE_URL}/transaction/{txn_id}"))
        .bearer_auth(api_key)
        .send()
        .await
        .map_err(|e| DesktopError::Network(format!("Error confirmando transacción pey: {e}")))?;
    if !resp.status().is_success() {
        return Err(DesktopError::Network(format!(
            "Error HTTP {} confirmando transacción pey",
            resp.status().as_u16()
        )));
    }
    resp.json::<PeyTransaction>()
        .await
        .map_err(|e| DesktopError::Network(e.to_string()))
}

fn load_laundry_order_conn(
    conn: &Connection,
    tenant_id: &str,
    order_id: &str,
) -> Result<Option<LaundryOrderDto>, DesktopError> {
    let row = conn
        .query_row(
            "SELECT id, tenant_id, order_number, customer_id, customer_name, customer_phone, customer_address,
                    status, payment_status, subtotal, discount_amount, total_amount, paid_amount, payment_method,
                    promised_at, delivered_at, notes, created_at, updated_at, version
             FROM laundry_orders WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, order_id],
            |r| {
                Ok(LaundryOrderDto {
                    id: r.get(0)?,
                    tenant_id: r.get(1)?,
                    order_number: r.get(2)?,
                    customer_id: r.get(3)?,
                    customer_name: r.get(4)?,
                    customer_phone: r.get(5)?,
                    customer_address: r.get(6)?,
                    status: r.get(7)?,
                    payment_status: r.get(8)?,
                    subtotal: r.get(9)?,
                    discount_amount: r.get(10)?,
                    total_amount: r.get(11)?,
                    paid_amount: r.get(12)?,
                    payment_method: r.get(13)?,
                    promised_at: r.get(14)?,
                    delivered_at: r.get(15)?,
                    notes: r.get(16)?,
                    created_at: r.get(17)?,
                    updated_at: r.get(18)?,
                    version: r.get(19)?,
                    items: Vec::new(),
                })
            },
        )
        .optional()?;
    let Some(mut order) = row else {
        return Ok(None);
    };
    let mut stmt = conn.prepare(
        "SELECT id, tenant_id, order_id, service_id, description, quantity, unit_price, subtotal, notes, created_at, updated_at
         FROM laundry_order_items WHERE tenant_id = ?1 AND order_id = ?2",
    )?;
    let rows = stmt.query_map(params![tenant_id, order_id], |r| {
        Ok(LaundryOrderItemDto {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            order_id: r.get(2)?,
            service_id: r.get(3)?,
            description: r.get(4)?,
            quantity: r.get(5)?,
            unit_price: r.get(6)?,
            subtotal: r.get(7)?,
            notes: r.get(8)?,
            created_at: r.get(9)?,
            updated_at: r.get(10)?,
        })
    })?;
    for item in rows {
        order.items.push(item?);
    }
    Ok(Some(order))
}

pub async fn create_charge(
    engine: &DesktopEngine,
    input: &CreateCodiChargeInput,
) -> Result<CodiChargeDto, DesktopError> {
    let sess = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let laundry_order_id = clean_opt(input.laundry_order_id.as_deref());

    let (amount, concept, cfg) = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let cfg = resolve_codi_config_conn(&conn, &tenant_id)?;

        let mut order_num_opt: Option<String> = None;
        let mut amount_calc = round2(input.amount);

        if let Some(ref oid) = laundry_order_id {
            let ord: Option<(String, String, f64, f64)> = conn
                .query_row(
                    "SELECT order_number, status, IFNULL(total_amount, 0), IFNULL(paid_amount, 0)
                     FROM laundry_orders WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                    params![tenant_id, oid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?;
            let Some((ord_num, st, total_amt, paid_amt)) = ord else {
                return Err(DesktopError::Business(
                    "Orden de lavandería no encontrada".into(),
                ));
            };
            if st == "cancelled" {
                return Err(DesktopError::Business("La orden está cancelada".into()));
            }
            let balance_due = round2(total_amt - paid_amt);
            if !(balance_due > 0.0) {
                return Err(DesktopError::Business("La orden ya está pagada".into()));
            }

            let existing_live_id: Option<String> = conn
                .query_row(
                    "SELECT id FROM codi_charges
                     WHERE tenant_id = ?1 AND laundry_order_id = ?2 AND status IN ('CREATED','PAID')
                     ORDER BY created_at DESC LIMIT 1",
                    params![tenant_id, oid],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(ex_id) = existing_live_id {
                return load_charge_dto_conn(&conn, &tenant_id, &ex_id);
            }
            order_num_opt = Some(ord_num);
            amount_calc = balance_due;
        }

        if !(amount_calc > 0.0) {
            return Err(DesktopError::Business(
                "El importe del cobro CoDi debe ser mayor a 0".into(),
            ));
        }
        let raw_concept = clean_opt(input.concept.as_deref())
            .or_else(|| order_num_opt.map(|n| format!("{n} · CobroDirecto")))
            .unwrap_or_else(|| DEFAULT_CONCEPT.to_string());
        let concept: String = raw_concept.chars().take(40).collect();
        (amount_calc, concept, cfg)
    };

    let ts_ms = Utc::now().timestamp_millis().to_string();
    let num_ref = if ts_ms.len() > 7 {
        ts_ms[ts_ms.len() - 7..].to_string()
    } else {
        ts_ms
    };
    let expires_at = (Utc::now() + Duration::seconds(PEY_QR_EXPIRATION_SECONDS)).to_rfc3339();

    let (codi_qr_id, qr_string, qr_image_base64) = if cfg.mode == "real" {
        pey_create_qr_real(
            &engine.http_client,
            &cfg.api_key,
            amount,
            &concept,
            PEY_QR_EXPIRATION_SECONDS,
            &num_ref,
            true,
            Some(&cfg.bank_account_id),
            Some(&tenant_id),
        )
        .await?
    } else {
        let mut mock = engine.codi_mock.lock().map_err(|_| DesktopError::Poisoned)?;
        mock.counter += 1;
        let rand_hex = Uuid::new_v4().to_string().replace('-', "")[..8].to_ascii_uppercase();
        let qid = format!("MOCK-{:04}-{rand_hex}", mock.counter);
        let qr_str = json!({ "TYP": 1, "v": "01", "ic": 0, "IDC": qid, "DEMO": true }).to_string();
        mock.transactions.insert(qid.clone(), Vec::new());
        (qid, qr_str, None)
    };

    let charge_id = Uuid::new_v4().to_string();
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    conn.execute(
        "INSERT INTO codi_charges (
            id, tenant_id, sale_id, laundry_order_id, codi_qr_id, qr_string, qr_image_base64,
            amount, concept, num_ref, status, mode, transaction_id, sale_claim, date_paid,
            error_message, expires_at, created_at, updated_at
         ) VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'CREATED', ?10, NULL, NULL, NULL, NULL, ?11, datetime('now','utc'), datetime('now','utc'))",
        params![
            charge_id,
            tenant_id,
            laundry_order_id,
            codi_qr_id,
            qr_string,
            qr_image_base64,
            amount,
            concept,
            num_ref,
            cfg.mode,
            expires_at,
        ],
    )?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "CHARGE_CREATE",
        "codi",
        "INFO",
        Some("codi_charges"),
        Some(&charge_id),
        &format!("Cobro CoDi creado ({}) por ${amount:.2}", cfg.mode),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "codi:createCharge",
        &charge_id,
        "CREATE",
        json!({ "id": charge_id, "amount": amount }),
    );

    load_charge_dto_conn(&conn, &tenant_id, &charge_id)
}

pub async fn get_charge_status(
    engine: &DesktopEngine,
    input: &CodiChargeLookupInput,
) -> Result<CodiChargeDto, DesktopError> {
    let _ = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let (row, cfg) = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let row = get_charge_conn(&conn, &tenant_id, &input.charge_id)?
            .ok_or_else(|| DesktopError::Business("Cobro CoDi no encontrado".into()))?;
        if row.status == "ERROR" || row.status == "EXPIRED" {
            return to_charge_dto_conn(&conn, &tenant_id, row);
        }
        if is_expired(&row.expires_at) {
            if row.status == "CREATED" {
                conn.execute(
                    "UPDATE codi_charges SET status = 'EXPIRED', updated_at = datetime('now','utc')
                     WHERE tenant_id = ?1 AND id = ?2 AND status = 'CREATED'",
                    params![tenant_id, input.charge_id],
                )?;
            }
            return load_charge_dto_conn(&conn, &tenant_id, &input.charge_id);
        }
        let cfg = resolve_codi_config_conn(&conn, &tenant_id)?;
        (row, cfg)
    };

    let mut paid_items: Vec<PeyQrTransaction> = if cfg.mode == "real" {
        pey_list_qr_transactions_real(&engine.http_client, &cfg.api_key, &row.codi_qr_id).await?
    } else {
        let mock = engine.codi_mock.lock().map_err(|_| DesktopError::Poisoned)?;
        mock.transactions
            .get(&row.codi_qr_id)
            .cloned()
            .unwrap_or_default()
    };

    paid_items.retain(|t| t.status == "PAID");
    paid_items.sort_by_key(|t| t.date_paid.unwrap_or(t.date_created));
    if paid_items.is_empty() {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        return load_charge_dto_conn(&conn, &tenant_id, &input.charge_id);
    }

    let mut confirmed_items = Vec::new();
    for item in paid_items {
        let ok = if cfg.mode == "real" {
            match pey_get_transaction_real(&engine.http_client, &cfg.api_key, &item.id).await {
                Ok(txn) => {
                    let base = txn
                        .amount_breakdown
                        .as_ref()
                        .map(|b| b.base)
                        .unwrap_or(txn.amount);
                    txn.status == "PAID"
                        && txn.payable_type == "API_CODI_QR"
                        && txn.payable_id == row.codi_qr_id
                        && (round2(base) - round2(row.amount)).abs() <= AMOUNT_TOLERANCE
                }
                Err(_) => false,
            }
        } else {
            let base = item.amount_breakdown.base;
            item.status == "PAID" && (round2(base) - round2(row.amount)).abs() <= AMOUNT_TOLERANCE
        };
        if ok {
            confirmed_items.push(item);
        }
    }

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let has_primary: i64 = conn.query_row(
        "SELECT COUNT(*) FROM codi_charge_payments WHERE tenant_id = ?1 AND charge_id = ?2 AND is_primary = 1",
        params![tenant_id, row.id],
        |r| r.get(0),
    )?;
    let mut primary_recorded = has_primary > 0;

    for item in confirmed_items {
        let is_primary = !primary_recorded;
        conn.execute(
            "INSERT OR IGNORE INTO codi_charge_payments (
                id, tenant_id, charge_id, transaction_id, amount, base_amount, date_paid, is_primary, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now','utc'))",
            params![
                Uuid::new_v4().to_string(),
                tenant_id,
                row.id,
                item.id,
                item.amount,
                item.amount_breakdown.base,
                item.date_paid,
                if is_primary { 1i64 } else { 0i64 },
            ],
        )?;
        if is_primary {
            let paid_ts = item.date_paid.unwrap_or_else(|| Utc::now().timestamp());
            conn.execute(
                "UPDATE codi_charges
                 SET status = 'PAID', transaction_id = ?1, date_paid = ?2, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?3 AND id = ?4 AND status = 'CREATED'",
                params![item.id, paid_ts, tenant_id, row.id],
            )?;
            primary_recorded = true;
        }
    }

    load_charge_dto_conn(&conn, &tenant_id, &input.charge_id)
}

pub async fn simulate_payment(
    engine: &DesktopEngine,
    input: &CodiChargeLookupInput,
) -> Result<CodiChargeDto, DesktopError> {
    let sess = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let (qr_id, amount) = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let cfg = resolve_codi_config_conn(&conn, &tenant_id)?;
        if cfg.mode != "demo" {
            return Err(DesktopError::Business(
                "La simulación de pago solo está disponible en modo demo (sin API key de pey)"
                    .into(),
            ));
        }
        let row = get_charge_conn(&conn, &tenant_id, &input.charge_id)?
            .ok_or_else(|| DesktopError::Business("Cobro CoDi no encontrado".into()))?;
        if row.status == "ERROR" || row.status == "EXPIRED" {
            return to_charge_dto_conn(&conn, &tenant_id, row);
        }
        if is_expired(&row.expires_at) {
            conn.execute(
                "UPDATE codi_charges SET status = 'EXPIRED', updated_at = datetime('now','utc')
                 WHERE tenant_id = ?1 AND id = ?2 AND status = 'CREATED'",
                params![tenant_id, input.charge_id],
            )?;
            return load_charge_dto_conn(&conn, &tenant_id, &input.charge_id);
        }
        record_audit_log_conn(
            &conn,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "CHARGE_SIMULATE_PAYMENT",
            "codi",
            "INFO",
            Some("codi_charges"),
            Some(&row.id),
            &format!("Pago CoDi demo simulado para {}", row.codi_qr_id),
            None,
            "success",
        );
        (row.codi_qr_id, row.amount)
    };

    {
        let mut mock = engine.codi_mock.lock().map_err(|_| DesktopError::Poisoned)?;
        mock.counter += 1;
        let now = Utc::now().timestamp();
        let rand_hex = Uuid::new_v4().to_string().replace('-', "")[..6].to_ascii_uppercase();
        let txn = PeyQrTransaction {
            id: format!("01MOCKTXN{:08}{rand_hex}", mock.counter),
            status: "PAID".into(),
            amount,
            amount_breakdown: PeyAmountBreakdown {
                base: amount,
                tip: Some(0.0),
                fee: Some(0.0),
            },
            currency: "MXN".into(),
            payment_method: "CODI".into(),
            description: "Pago simulado (modo demo)".into(),
            date_created: now,
            date_paid: Some(now),
        };
        mock.transactions.entry(qr_id).or_default().push(txn);
    }

    get_charge_status(engine, input).await
}

fn detail_to_created_sale(detail: crate::sales::SaleDetail) -> CreatedSaleResult {
    CreatedSaleResult {
        id: detail.summary.id,
        sale_number: detail.summary.sale_number,
        sold_at: Some(detail.summary.sold_at),
        status: detail.summary.status,
        payment_method: detail.summary.payment_method,
        payments: detail.payments,
        subtotal: detail.summary.subtotal,
        discount_percent: detail.summary.discount_percent,
        discount_amount: detail.summary.discount_amount,
        tax_amount: detail.summary.tax_amount.unwrap_or(0.0),
        total_amount: detail.summary.total_amount,
        cash_received: detail.summary.cash_received.unwrap_or(0.0),
        change_amount: detail.summary.change_amount.unwrap_or(0.0),
        is_credit: detail.summary.is_credit != 0,
        credit_days: detail.summary.credit_days,
        due_at: detail.summary.due_at,
        paid_amount: detail.summary.paid_amount,
        balance_due: detail.summary.balance_due,
        customer_id: detail.summary.customer_id,
        customer_name: detail.summary.customer_name,
        customer_code: detail.summary.customer_code,
        customer_tier: detail.summary.customer_tier,
        items: detail
            .items
            .into_iter()
            .map(|i| CreatedSaleItemSummary {
                product_id: i.product_id,
                sku: i.sku,
                name: i.display_name,
                qty: i.qty,
                price: i.price_unit,
                discount_amount: i.discount_amount,
                is_clearance: i.is_clearance,
                line_total: i.line_total,
            })
            .collect(),
    }
}

pub fn confirm_sale(
    engine: &DesktopEngine,
    input: &ConfirmCodiSaleInput,
) -> Result<CreatedSaleResult, DesktopError> {
    let sess = require_permission(engine, "pos.sale")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let charge = get_charge_conn(&conn, &tenant_id, &input.charge_id)?
        .ok_or_else(|| DesktopError::Business("Cobro CoDi no encontrado".into()))?;
    if charge.status != "PAID" {
        return Err(DesktopError::Business(
            "El cobro CoDi aún no está pagado".into(),
        ));
    }
    if let Some(ref existing_sale_id) = charge.sale_id {
        let existing = get_sale_detail_conn(&conn, &tenant_id, existing_sale_id)?
            .ok_or_else(|| DesktopError::Business("La venta vinculada al cobro ya no existe".into()))?;
        return Ok(detail_to_created_sale(existing));
    }

    let claim_token = Uuid::new_v4().to_string();
    let claimed = conn.execute(
        "UPDATE codi_charges SET sale_claim = ?1
         WHERE tenant_id = ?2 AND id = ?3 AND sale_id IS NULL AND sale_claim IS NULL",
        params![claim_token, tenant_id, input.charge_id],
    )?;
    if claimed != 1 {
        if let Some(reloaded) = get_charge_conn(&conn, &tenant_id, &input.charge_id)? {
            if let Some(ref sid) = reloaded.sale_id {
                if let Some(existing) = get_sale_detail_conn(&conn, &tenant_id, sid)? {
                    return Ok(detail_to_created_sale(existing));
                }
            }
        }
        return Err(DesktopError::Business(
            "El cobro ya está siendo registrado por otra operación; reintenta en unos segundos"
                .into(),
        ));
    }

    let mut sale_input = input.sale.clone();
    sale_input.tenant_id = Some(tenant_id.clone());
    sale_input.is_credit = Some(false);
    sale_input.payment_method = Some("codi".into());
    sale_input.cash_received = Some(0.0);
    sale_input.payments = Some(vec![SalePaymentInput {
        method: "codi".into(),
        amount: charge.amount,
        reference: Some(format!(
            "CoDi {}",
            charge.transaction_id.as_deref().unwrap_or(&charge.codi_qr_id)
        )),
    }]);

    match create_sale_conn(&mut conn, &sess, &tenant_id, &sale_input) {
        Ok(sale) => {
            conn.execute(
                "UPDATE codi_charges SET sale_id = ?1, sale_claim = NULL, updated_at = datetime('now','utc')
                 WHERE tenant_id = ?2 AND id = ?3",
                params![sale.id, tenant_id, input.charge_id],
            )?;
            record_audit_log_conn(
                &conn,
                &tenant_id,
                Some(&sess.user_id),
                &sess.username,
                &sess.role,
                "CODI_CONFIRM_SALE",
                "sales",
                "INFO",
                Some("sales"),
                Some(&sale.id),
                &format!("Venta CoDi confirmada: {}", sale.sale_number),
                None,
                "success",
            );
            Ok(sale)
        }
        Err(err) => {
            let _ = conn.execute(
                "UPDATE codi_charges SET sale_claim = NULL WHERE tenant_id = ?1 AND id = ?2 AND sale_claim = ?3",
                params![tenant_id, input.charge_id, claim_token],
            );
            Err(err)
        }
    }
}

pub fn confirm_laundry_order(
    engine: &DesktopEngine,
    input: &ConfirmLaundryOrderPaymentInput,
) -> Result<LaundryOrderDto, DesktopError> {
    let sess = require_permission(engine, "laundry.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let charge = get_charge_conn(&conn, &tenant_id, &input.charge_id)?
        .ok_or_else(|| DesktopError::Business("Cobro CoDi no encontrado".into()))?;
    if charge.status != "PAID" {
        return Err(DesktopError::Business(
            "El cobro CoDi aún no está pagado".into(),
        ));
    }
    if charge.sale_id.is_some() {
        return Err(DesktopError::Business(
            "El cobro CoDi ya está vinculado a una venta del POS".into(),
        ));
    }
    if let Some(ref linked_oid) = charge.laundry_order_id {
        if linked_oid != &input.order_id {
            return Err(DesktopError::Business(
                "El cobro CoDi ya está vinculado a otra orden de lavandería".into(),
            ));
        }
    }

    let order = load_laundry_order_conn(&conn, &tenant_id, &input.order_id)?
        .ok_or_else(|| DesktopError::Business("Orden de lavandería no encontrada".into()))?;
    if order.status == "cancelled" {
        return Err(DesktopError::Business("La orden está cancelada".into()));
    }
    if order.payment_status == "paid"
        && order.payment_method.as_deref() == Some("codi")
        && charge.laundry_order_id.as_deref() == Some(input.order_id.as_str())
    {
        return Ok(order);
    }

    let claim_token = Uuid::new_v4().to_string();
    let claimed = conn.execute(
        "UPDATE codi_charges SET sale_claim = ?1
         WHERE tenant_id = ?2 AND id = ?3 AND sale_id IS NULL AND sale_claim IS NULL
           AND (laundry_order_id IS NULL OR laundry_order_id = ?4)",
        params![claim_token, tenant_id, input.charge_id, input.order_id],
    )?;
    if claimed != 1 {
        if let Some(reloaded) = get_charge_conn(&conn, &tenant_id, &input.charge_id)? {
            if reloaded.laundry_order_id.as_deref() == Some(input.order_id.as_str()) {
                if let Some(already) = load_laundry_order_conn(&conn, &tenant_id, &input.order_id)? {
                    if already.payment_status == "paid"
                        && already.payment_method.as_deref() == Some("codi")
                    {
                        return Ok(already);
                    }
                }
            }
        }
        return Err(DesktopError::Business(
            "El cobro ya está siendo registrado por otra operación; reintenta en unos segundos"
                .into(),
        ));
    }

    let res: Result<LaundryOrderDto, DesktopError> = (|| {
        let tx = conn.transaction()?;
        tx.execute(
            "UPDATE laundry_orders
             SET payment_status = 'paid',
                 payment_method = 'codi',
                 paid_amount = total_amount,
                 updated_at = datetime('now','utc'),
                 version = version + 1
             WHERE tenant_id = ?1 AND id = ?2",
            params![tenant_id, input.order_id],
        )?;
        tx.execute(
            "UPDATE laundry_supply_sales
             SET paid_amount = total_amount,
                 payment_method = 'codi',
                 updated_at = datetime('now','utc')
             WHERE tenant_id = ?1 AND order_id = ?2",
            params![tenant_id, input.order_id],
        )?;
        tx.execute(
            "UPDATE codi_charges
             SET laundry_order_id = ?1, sale_claim = NULL, updated_at = datetime('now','utc')
             WHERE tenant_id = ?2 AND id = ?3",
            params![input.order_id, tenant_id, input.charge_id],
        )?;
        record_audit_log_conn(
            &tx,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "ORDERS_CODI_PAY",
            "laundry",
            "INFO",
            Some("laundry_orders"),
            Some(&input.order_id),
            &format!("Orden de lavandería {} liquidada con CoDi", input.order_id),
            None,
            "success",
        );
        enqueue_sync_queue_conn(
            &tx,
            &tenant_id,
            "codi:confirmLaundryOrder",
            &input.order_id,
            "UPDATE",
            json!({ "orderId": input.order_id, "paymentMethod": "codi" }),
        );
        tx.commit()?;
        load_laundry_order_conn(&conn, &tenant_id, &input.order_id)?
            .ok_or_else(|| DesktopError::Business("Orden de lavandería no encontrada".into()))
    })();

    if res.is_err() {
        let _ = conn.execute(
            "UPDATE codi_charges SET sale_claim = NULL WHERE tenant_id = ?1 AND id = ?2 AND sale_claim = ?3",
            params![tenant_id, input.charge_id, claim_token],
        );
    }
    res
}

pub fn get_config(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<CodiConfigInfo, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let cfg = resolve_codi_config_conn(&conn, &tenant_id)?;
    Ok(CodiConfigInfo {
        mode: cfg.mode,
        has_api_key: !cfg.api_key.is_empty(),
        api_key_source: cfg.api_key_source,
        bank_account_id: if cfg.bank_account_id.is_empty() {
            None
        } else {
            Some(cfg.bank_account_id)
        },
        bank_account_source: cfg.bank_account_source,
    })
}

pub fn save_config(
    engine: &DesktopEngine,
    input: &SaveCodiConfigInput,
) -> Result<CodiConfigInfo, DesktopError> {
    let _ = require_permission(engine, "config.view")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let cfg = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let mut settings = read_tenant_settings_obj(&conn, &tenant_id)?;
        if let Some(obj) = settings.as_object_mut() {
            if let Some(ref k) = input.api_key {
                let next = k.trim();
                if next.is_empty() {
                    obj.remove("peyApiKey");
                } else {
                    obj.insert("peyApiKey".into(), json!(next));
                }
            }
            if let Some(ref b) = input.bank_account_id {
                let next = b.trim();
                if next.is_empty() {
                    obj.remove("peyBankAccountId");
                } else {
                    obj.insert("peyBankAccountId".into(), json!(next));
                }
            }
        }
        // No se registra auditoría en saveConfig para nunca almacenar la llave en bitácora.
        conn.execute(
            "UPDATE tenants SET settings = ?1, updated_at = datetime('now','utc') WHERE id = ?2",
            params![settings.to_string(), tenant_id],
        )?;
        resolve_codi_config_conn(&conn, &tenant_id)?
    };
    Ok(CodiConfigInfo {
        mode: cfg.mode,
        has_api_key: !cfg.api_key.is_empty(),
        api_key_source: cfg.api_key_source,
        bank_account_id: if cfg.bank_account_id.is_empty() {
            None
        } else {
            Some(cfg.bank_account_id)
        },
        bank_account_source: cfg.bank_account_source,
    })
}

pub async fn test_connection(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<CodiConnectionTestResult, DesktopError> {
    let _ = require_permission(engine, "config.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let cfg = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        resolve_codi_config_conn(&conn, &tenant_id)?
    };
    if cfg.mode == "demo" {
        return Ok(CodiConnectionTestResult {
            ok: true,
            mode: "demo".into(),
            message: "Modo demo: no hay API key configurada. El QR y el pago son simulados; guarda la llave de pey para operar en modo real.".into(),
        });
    }
    match pey_create_qr_real(
        &engine.http_client,
        &cfg.api_key,
        0.0,
        "Prueba de conexión CoDi",
        360,
        "0",
        false,
        Some(&cfg.bank_account_id),
        None,
    )
    .await
    {
        Ok(_) => Ok(CodiConnectionTestResult {
            ok: true,
            mode: "real".into(),
            message: "Conexión correcta: la llave de pey puede generar QR CoDi.".into(),
        }),
        Err(err) => Ok(CodiConnectionTestResult {
            ok: false,
            mode: "real".into(),
            message: err.to_string(),
        }),
    }
}
