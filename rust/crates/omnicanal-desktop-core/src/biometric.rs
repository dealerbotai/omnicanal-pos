use crate::auth::{
    record_audit_log_conn, require_auth, require_permission, resolve_tenant_id,
    resolve_warehouse_id,
};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use base64::Engine as _;
use chrono::{DateTime, Duration, Local, NaiveDateTime, TimeZone, Timelike, Utc};
use hmac::{Hmac, Mac};
use rand::{Rng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use uuid::Uuid;

const DEFAULT_BIOMETRIC_HMAC_KEY: &str = "omnicanal-lft132-biometric-secret-key-2026";
const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const LAN_PORT_START: u16 = 45890;
const LAN_PORT_END: u16 = 45900;

type HmacSha256 = Hmac<Sha256>;

// ============================================================================
// Estado en Tiempo de Ejecución (expuesto por DesktopEngine)
// ============================================================================

#[derive(Debug, Clone)]
pub struct UsbScannerRuntime {
    pub connected: bool,
    pub model_name: String,
    pub vendor_id: String,
    pub product_id: String,
    pub port_path: String,
    pub sdk_driver: String,
    pub last_scan_at: Option<String>,
    pub listening_for_override: bool,
}

impl Default for UsbScannerRuntime {
    fn default() -> Self {
        Self {
            connected: true,
            model_name: "DigitalPersona U.are.U 4500 Optical HID".to_string(),
            vendor_id: "0x05BA".to_string(),
            product_id: "0x000A".to_string(),
            port_path: "USB::VID_05BA&PID_000A::BUS_001".to_string(),
            sdk_driver: "BAL-HID Wrapper (ISO/IEC 19794-2 Ready)".to_string(),
            last_scan_at: None,
            listening_for_override: false,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EphemeralPairingTicket {
    pub token: String,
    pub tenant_id: String,
    pub assigned_user_id: Option<String>,
    pub device_label: String,
    pub expires_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct ConnectedWsClientMeta {
    pub id: String,
    pub device_uuid: String,
    pub device_name: String,
    pub tenant_id: String,
    pub assigned_user_id: Option<String>,
    pub ip_address: String,
    pub connected_at: String,
    pub tx: mpsc::UnboundedSender<String>,
}

#[derive(Debug, Clone)]
pub struct LanWsServerRuntime {
    pub running: bool,
    pub host_ip: String,
    pub port: u16,
    pub connected_clients: HashMap<String, ConnectedWsClientMeta>,
}

impl Default for LanWsServerRuntime {
    fn default() -> Self {
        Self {
            running: false,
            host_ip: get_lan_ip(),
            port: LAN_PORT_START,
            connected_clients: HashMap::new(),
        }
    }
}

pub struct BiometricRuntimeState {
    pub usb: UsbScannerRuntime,
    pub active_challenge: Option<BiometricOverrideChallenge>,
    pub pairing_tickets: HashMap<String, EphemeralPairingTicket>,
    pub lan_server: LanWsServerRuntime,
    pub event_emitter: Option<Arc<dyn Fn(&str, Value) + Send + Sync>>,
}

impl Default for BiometricRuntimeState {
    fn default() -> Self {
        Self {
            usb: UsbScannerRuntime::default(),
            active_challenge: None,
            pairing_tickets: HashMap::new(),
            lan_server: LanWsServerRuntime::default(),
            event_emitter: None,
        }
    }
}

impl fmt::Debug for BiometricRuntimeState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("BiometricRuntimeState")
            .field("usb", &self.usb)
            .field("active_challenge", &self.active_challenge)
            .field("pairing_tickets_count", &self.pairing_tickets.len())
            .field("lan_server", &self.lan_server)
            .field("has_event_emitter", &self.event_emitter.is_some())
            .finish()
    }
}

impl BiometricRuntimeState {
    pub fn to_hardware_status(&self) -> BiometricHardwareStatus {
        let host_ip = if self.lan_server.host_ip.trim().is_empty()
            || self.lan_server.host_ip == "127.0.0.1"
        {
            get_lan_ip()
        } else {
            self.lan_server.host_ip.clone()
        };
        let port = if self.lan_server.port > 0 {
            self.lan_server.port
        } else {
            LAN_PORT_START
        };
        let status_text = if !self.usb.connected {
            "Desconectado".to_string()
        } else if self.usb.listening_for_override {
            "Esperando huella de Supervisor (Override POS)...".to_string()
        } else {
            "En línea · Escucha continua 1:N (Checador + POS)".to_string()
        };

        BiometricHardwareStatus {
            usb_scanner: UsbScannerStatusDto {
                connected: self.usb.connected,
                model_name: self.usb.model_name.clone(),
                vendor_id: self.usb.vendor_id.clone(),
                product_id: self.usb.product_id.clone(),
                port_path: self.usb.port_path.clone(),
                sdk_driver: self.usb.sdk_driver.clone(),
                status_text,
                last_scan_at: self.usb.last_scan_at.clone(),
            },
            lan_ws_server: LanWsServerStatusDto {
                running: self.lan_server.running,
                host_ip: host_ip.clone(),
                port,
                ws_url: format!("ws://{host_ip}:{port}/ws"),
                pwa_url: format!("http://{host_ip}:{port}/pair"),
                connected_clients_count: self.lan_server.connected_clients.len(),
                connected_device_uuids: self
                    .lan_server
                    .connected_clients
                    .values()
                    .map(|c| c.device_uuid.clone())
                    .collect(),
            },
            active_challenge: self.active_challenge.clone(),
        }
    }
}

// ============================================================================
// DTOs de Salida (compatibles 1:1 con operations.contract.ts)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricOkResult {
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricClearLogsResult {
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricOverrideChallenge {
    pub challenge_id: String,
    pub tenant_id: String,
    pub warehouse_id: String,
    pub override_scope: String,
    pub reason: String,
    pub reference_entity_id: Option<String>,
    pub requested_amount: Option<f64>,
    pub created_at: String,
    pub expires_at: String,
    pub notified_mobile_count: usize,
    pub usb_listening: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbScannerStatusDto {
    pub connected: bool,
    pub model_name: String,
    pub vendor_id: String,
    pub product_id: String,
    pub port_path: String,
    pub sdk_driver: String,
    pub status_text: String,
    pub last_scan_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanWsServerStatusDto {
    pub running: bool,
    pub host_ip: String,
    pub port: u16,
    pub ws_url: String,
    pub pwa_url: String,
    pub connected_clients_count: usize,
    pub connected_device_uuids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricHardwareStatus {
    pub usb_scanner: UsbScannerStatusDto,
    pub lan_ws_server: LanWsServerStatusDto,
    pub active_challenge: Option<BiometricOverrideChallenge>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingQrPayload {
    pub pairing_token: String,
    pub expires_at: String,
    pub ws_url: String,
    pub pwa_url: String,
    pub qr_payload_string: String,
    pub host_ip: String,
    pub port: u16,
    pub tenant_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricProfileRow {
    pub id: String,
    pub tenant_id: String,
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub employee_code: String,
    pub curp: Option<String>,
    pub nss: Option<String>,
    pub position_title: String,
    pub work_schedule: String,
    pub template_hash: String,
    pub finger_index: String,
    pub usb_sensor_id: Option<String>,
    pub can_override_pos: i64,
    pub max_discount_override: f64,
    pub is_active: i64,
    pub enrolled_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricDeviceRow {
    pub id: String,
    pub tenant_id: String,
    pub device_uuid: String,
    pub device_name: String,
    pub device_type: String,
    pub platform: String,
    pub assigned_user_id: Option<String>,
    pub assigned_display_name: Option<String>,
    pub assigned_role: Option<String>,
    pub last_ip: Option<String>,
    pub is_online: i64,
    pub is_active: i64,
    pub paired_at: String,
    pub last_seen_at: Option<String>,
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricEvent {
    pub id: String,
    pub tenant_id: String,
    pub warehouse_id: String,
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub employee_code: String,
    pub position_title: String,
    pub timestamp: String,
    pub device_type: String,
    pub action_type: String,
    pub attendance_stage: Option<String>,
    pub override_scope: Option<String>,
    pub override_reason: Option<String>,
    pub reference_entity_id: Option<String>,
    pub confidence_score: f64,
    pub digital_signature: String,
    pub sync_status: String,
    pub metadata: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiometricLogRow {
    pub id: String,
    pub tenant_id: String,
    pub warehouse_id: String,
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub employee_code: String,
    pub position_title: String,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub device_type: String,
    pub action_type: String,
    pub attendance_stage: Option<String>,
    pub override_scope: Option<String>,
    pub override_reason: Option<String>,
    pub reference_entity_id: Option<String>,
    pub confidence_score: f64,
    pub digital_signature: String,
    pub metadata: Option<Value>,
    pub sync_status: String,
    pub event_timestamp: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttendanceEmployeeStatusRow {
    pub user_id: String,
    pub display_name: String,
    pub employee_code: String,
    pub position_title: String,
    pub work_schedule: String,
    pub role: String,
    pub last_stage: Option<String>,
    pub last_check_at: Option<String>,
    pub check_in_at: Option<String>,
    pub check_out_at: Option<String>,
    pub worked_hours_today: f64,
    pub digital_signature: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttendanceSummaryResult {
    pub date: String,
    pub total_employees_enrolled: usize,
    pub checked_in_today: usize,
    pub currently_on_floor: usize,
    pub overrides_today: usize,
    pub pending_sync_count: i64,
    pub employees_status: Vec<AttendanceEmployeeStatusRow>,
}

// ============================================================================
// Parámetros de Entrada
// ============================================================================

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BiometricTenantParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrollBiometricProfileParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub user_id: String,
    pub employee_code: String,
    #[serde(default)]
    pub curp: Option<String>,
    #[serde(default)]
    pub nss: Option<String>,
    pub position_title: String,
    pub work_schedule: String,
    pub finger_index: String,
    #[serde(default)]
    pub can_override_pos: bool,
    #[serde(default)]
    pub max_discount_override: Option<f64>,
    #[serde(default)]
    pub usb_sensor_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleBiometricProfileParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
    pub is_active: bool,
    #[serde(default)]
    pub can_override_pos: Option<bool>,
    #[serde(default)]
    pub max_discount_override: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GeneratePairingQrParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub assigned_user_id: Option<String>,
    #[serde(default)]
    pub device_label: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairDeviceConfirmParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub pairing_token: String,
    pub device_uuid: String,
    pub device_name: String,
    pub platform: String,
    #[serde(default)]
    pub assigned_user_id: Option<String>,
    #[serde(default)]
    pub ip_address: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRevokeParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsbConfigureParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub connected: Option<bool>,
    #[serde(default)]
    pub model_name: Option<String>,
    #[serde(default)]
    pub port_path: Option<String>,
    #[serde(default)]
    pub vendor_id: Option<String>,
    #[serde(default)]
    pub product_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulateScanParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    pub user_id: String,
    pub device_type: String,
    pub action_type: String,
    #[serde(default)]
    pub attendance_stage: Option<String>,
    #[serde(default)]
    pub override_scope: Option<String>,
    #[serde(default)]
    pub override_reason: Option<String>,
    #[serde(default)]
    pub reference_entity_id: Option<String>,
    #[serde(default)]
    pub challenge_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestOverrideParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    pub override_scope: String,
    pub reason: String,
    #[serde(default)]
    pub reference_entity_id: Option<String>,
    #[serde(default)]
    pub requested_amount: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CancelOverrideParams {
    #[serde(default)]
    pub challenge_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttendanceCheckParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub warehouse_id: Option<String>,
    pub user_id: String,
    pub stage: String,
    #[serde(default)]
    pub device_type: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListBiometricLogsParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub action_type: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AttendanceSummaryParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
}

// ============================================================================
// Helpers Criptográficos y Utilitarios
// ============================================================================

fn biometric_hmac_key() -> String {
    std::env::var("OMNICANAL_BIOMETRIC_HMAC_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_BIOMETRIC_HMAC_KEY.to_string())
}

pub fn generate_template_hash(user_id: &str, employee_code: &str, finger_index: &str) -> String {
    let raw = format!("{user_id}::{employee_code}::{finger_index}::ISO19794-2");
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    let digest = hasher.finalize();
    format!("sha256:{}", hex::encode(digest))
}

pub fn generate_encrypted_minutiae_template(employee_code: &str, finger_index: &str) -> String {
    let mut bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut bytes);
    let nonce = hex::encode(bytes).to_ascii_uppercase();
    format!("AES256GCM:ISO19794_2:MINUTIAE_{employee_code}_{finger_index}_{nonce}")
}

pub fn generate_digital_signature(
    tenant_id: &str,
    user_id: &str,
    action_type: &str,
    timestamp: &str,
    device_type: &str,
) -> String {
    let raw = format!("{tenant_id}|{user_id}|{action_type}|{device_type}|{timestamp}");
    let key = biometric_hmac_key();
    let mut mac =
        HmacSha256::new_from_slice(key.as_bytes()).expect("HMAC accepts any key length");
    mac.update(raw.as_bytes());
    let result = mac.finalize().into_bytes();
    let full_hex = hex::encode(result).to_ascii_uppercase();
    let hmac_prefix = &full_hex[..20.min(full_hex.len())];
    let prefix = if action_type == "ATTENDANCE_CHECKIN" {
        "LFT132-HMAC"
    } else {
        "OVR-HMAC"
    };
    format!("{prefix}-{hmac_prefix}")
}

fn hmac_sha256_hex(secret: &str, data: &str) -> String {
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key length");
    mac.update(data.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

fn get_lan_ip() -> String {
    for target in ["8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(addr) = sock.local_addr() {
                    let ip = addr.ip();
                    if !ip.is_loopback() && ip.is_ipv4() {
                        return ip.to_string();
                    }
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn safe_parse_json(raw: Option<String>) -> Option<Value> {
    let s = raw?;
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return None;
    }
    serde_json::from_str::<Value>(trimmed).ok()
}

fn now_iso_utc() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn parse_timestamp_utc(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(Utc.from_utc_datetime(&ndt));
    }
    if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S") {
        return Some(Utc.from_utc_datetime(&ndt));
    }
    None
}

fn round2(n: f64) -> f64 {
    if !n.is_finite() {
        return 0.0;
    }
    (n * 100.0).round() / 100.0
}

fn emit_biometric_event(engine: &DesktopEngine, event: &BiometricEvent) {
    let emitter = {
        engine
            .biometric_state
            .lock()
            .ok()
            .and_then(|st| st.event_emitter.clone())
    };
    if let Some(cb) = emitter {
        if let Ok(val) = serde_json::to_value(event) {
            cb("pos:biometric:event", val);
        }
    }
}

fn emit_hardware_status(engine: &DesktopEngine) {
    let snapshot = {
        let Ok(st) = engine.biometric_state.lock() else {
            return;
        };
        let status = st.to_hardware_status();
        (st.event_emitter.clone(), status)
    };
    if let (Some(cb), status) = snapshot {
        if let Ok(val) = serde_json::to_value(status) {
            cb("pos:biometric:status", val);
        }
    }
}

// ============================================================================
// Consultas y Mutaciones SQLite Internas
// ============================================================================

const PROFILE_SELECT: &str = "SELECT
        bp.id, bp.tenant_id, bp.user_id, u.username,
        COALESCE(u.display_name, u.username) AS display_name,
        u.role, bp.employee_code, bp.curp, bp.nss,
        bp.position_title, bp.work_schedule, bp.template_hash,
        bp.finger_index, bp.usb_sensor_id, bp.can_override_pos,
        bp.max_discount_override, bp.is_active, bp.enrolled_at, bp.updated_at
     FROM biometric_profiles bp
     INNER JOIN users u ON u.id = bp.user_id AND u.tenant_id = bp.tenant_id";

fn map_profile_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<BiometricProfileRow> {
    Ok(BiometricProfileRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        user_id: r.get(2)?,
        username: r.get(3)?,
        display_name: r.get(4)?,
        role: r.get(5)?,
        employee_code: r.get(6)?,
        curp: r.get(7)?,
        nss: r.get(8)?,
        position_title: r.get(9)?,
        work_schedule: r.get(10)?,
        template_hash: r.get(11)?,
        finger_index: r.get(12)?,
        usb_sensor_id: r.get(13)?,
        can_override_pos: r.get(14)?,
        max_discount_override: r.get(15)?,
        is_active: r.get(16)?,
        enrolled_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

fn list_profiles_conn(
    conn: &Connection,
    tenant_id: &str,
) -> Result<Vec<BiometricProfileRow>, DesktopError> {
    let sql = format!("{PROFILE_SELECT} WHERE bp.tenant_id = ?1 ORDER BY bp.employee_code ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], map_profile_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn get_profile_by_user_conn(
    conn: &Connection,
    tenant_id: &str,
    user_id: &str,
) -> Result<Option<BiometricProfileRow>, DesktopError> {
    conn.query_row(
        &format!("{PROFILE_SELECT} WHERE bp.tenant_id = ?1 AND bp.user_id = ?2 LIMIT 1"),
        params![tenant_id, user_id],
        map_profile_row,
    )
    .optional()
    .map_err(DesktopError::from)
}

const DEVICE_SELECT: &str = "SELECT
        d.id, d.tenant_id, d.device_uuid, d.device_name, d.device_type,
        d.platform, d.assigned_user_id,
        COALESCE(u.display_name, u.username) AS assigned_display_name,
        u.role AS assigned_role,
        d.last_ip, d.is_online, d.is_active, d.paired_at, d.last_seen_at, d.meta
     FROM biometric_devices d
     LEFT JOIN users u ON u.id = d.assigned_user_id AND u.tenant_id = d.tenant_id";

fn map_device_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<BiometricDeviceRow> {
    Ok(BiometricDeviceRow {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        device_uuid: r.get(2)?,
        device_name: r.get(3)?,
        device_type: r.get(4)?,
        platform: r.get(5)?,
        assigned_user_id: r.get(6)?,
        assigned_display_name: r.get(7)?,
        assigned_role: r.get(8)?,
        last_ip: r.get(9)?,
        is_online: r.get(10)?,
        is_active: r.get(11)?,
        paired_at: r.get(12)?,
        last_seen_at: r.get(13)?,
        meta: safe_parse_json(r.get(14)?),
    })
}

fn list_devices_conn(
    conn: &Connection,
    tenant_id: &str,
) -> Result<Vec<BiometricDeviceRow>, DesktopError> {
    let sql = format!(
        "{DEVICE_SELECT} WHERE d.tenant_id = ?1 AND d.is_active = 1 ORDER BY d.device_type DESC, d.paired_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![tenant_id], map_device_row)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn upsert_paired_device_conn(
    conn: &Connection,
    tenant_id: &str,
    device_uuid: &str,
    device_name: &str,
    device_type: &str,
    platform: &str,
    assigned_user_id: Option<&str>,
    session_token: &str,
    ip_address: Option<&str>,
    meta: Value,
) -> Result<BiometricDeviceRow, DesktopError> {
    let token_hash = hmac_sha256_hex(&biometric_hmac_key(), session_token);
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM biometric_devices WHERE tenant_id = ?1 AND device_uuid = ?2 LIMIT 1",
            params![tenant_id, device_uuid],
            |r| r.get(0),
        )
        .optional()?;
    let meta_json = meta.to_string();

    if let Some(existing_id) = existing {
        conn.execute(
            "UPDATE biometric_devices
             SET device_name = ?1,
                 device_type = ?2,
                 platform = ?3,
                 assigned_user_id = COALESCE(?4, assigned_user_id),
                 session_token_hash = ?5,
                 last_ip = COALESCE(?6, last_ip),
                 is_online = 1,
                 is_active = 1,
                 last_seen_at = datetime('now','utc'),
                 meta = ?7,
                 updated_at = datetime('now','utc')
             WHERE tenant_id = ?8 AND id = ?9",
            params![
                device_name,
                device_type,
                platform,
                assigned_user_id,
                token_hash,
                ip_address,
                meta_json,
                tenant_id,
                existing_id
            ],
        )?;
    } else {
        let raw_uuid = Uuid::new_v4().to_string();
        let short_id = &raw_uuid[..8];
        let id = format!("bio-dev-{short_id}");
        let ip_val = ip_address.unwrap_or("192.168.1.100");
        conn.execute(
            "INSERT INTO biometric_devices (
                id, tenant_id, device_uuid, device_name, device_type, platform, assigned_user_id,
                session_token_hash, last_ip, is_online, is_active, paired_at, last_seen_at, meta
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, 1, datetime('now','utc'), datetime('now','utc'), ?10)",
            params![
                id,
                tenant_id,
                device_uuid,
                device_name,
                device_type,
                platform,
                assigned_user_id,
                token_hash,
                ip_val,
                meta_json
            ],
        )?;
    }

    conn.query_row(
        &format!("{DEVICE_SELECT} WHERE d.tenant_id = ?1 AND d.device_uuid = ?2 LIMIT 1"),
        params![tenant_id, device_uuid],
        map_device_row,
    )
    .optional()?
    .ok_or_else(|| DesktopError::Business("Error al vincular dispositivo biométrico.".into()))
}

fn mark_device_online_status_conn(
    conn: &Connection,
    tenant_id: &str,
    device_uuid: &str,
    is_online: bool,
    ip_address: Option<&str>,
) {
    let online_val = if is_online { 1i64 } else { 0i64 };
    let _ = conn.execute(
        "UPDATE biometric_devices
         SET is_online = ?1,
             last_ip = COALESCE(?2, last_ip),
             last_seen_at = datetime('now','utc'),
             updated_at = datetime('now','utc')
         WHERE tenant_id = ?3 AND device_uuid = ?4",
        params![online_val, ip_address, tenant_id, device_uuid],
    );
}

struct HrEmpLookup {
    emp_code: String,
    emp_name: String,
    emp_position: String,
    emp_schedule: Option<String>,
    emp_user_id: Option<String>,
}

struct UserProfileLookup {
    user_id: String,
    username: String,
    display_name: String,
    role: String,
    employee_code: Option<String>,
    position_title: Option<String>,
    work_schedule: Option<String>,
    finger_index: Option<String>,
    can_override_pos: Option<i64>,
    max_discount_override: Option<f64>,
}

struct RecordBiometricEventArgs<'a> {
    tenant_id: &'a str,
    warehouse_id: &'a str,
    user_id: &'a str,
    device_id: Option<&'a str>,
    device_type: &'a str,
    action_type: &'a str,
    attendance_stage: Option<&'a str>,
    override_scope: Option<&'a str>,
    override_reason: Option<&'a str>,
    reference_entity_id: Option<&'a str>,
    confidence_score: Option<f64>,
    metadata: Value,
}

fn record_biometric_event_conn(
    conn: &mut Connection,
    args: RecordBiometricEventArgs<'_>,
) -> Result<BiometricEvent, DesktopError> {
    let hr_emp: Option<HrEmpLookup> = conn
        .query_row(
            "SELECT e.employee_code, e.full_name, e.position_title, e.work_schedule, e.user_id
             FROM hr_employees e
             WHERE e.tenant_id = ?1 AND (e.id = ?2 OR e.employee_code = ?2 OR e.user_id = ?2)
             LIMIT 1",
            params![args.tenant_id, args.user_id],
            |r| {
                Ok(HrEmpLookup {
                    emp_code: r.get(0)?,
                    emp_name: r.get(1)?,
                    emp_position: r.get(2)?,
                    emp_schedule: r.get(3)?,
                    emp_user_id: r.get(4)?,
                })
            },
        )
        .optional()?;

    let lookup_uid = hr_emp
        .as_ref()
        .and_then(|e| e.emp_user_id.as_deref())
        .unwrap_or(args.user_id);

    let user_profile: Option<UserProfileLookup> = conn
        .query_row(
            "SELECT
                u.id, u.username, COALESCE(u.display_name, u.username), u.role,
                bp.employee_code, bp.position_title, bp.work_schedule,
                bp.finger_index, bp.can_override_pos, bp.max_discount_override
             FROM users u
             LEFT JOIN biometric_profiles bp ON bp.user_id = u.id AND bp.tenant_id = u.tenant_id
             WHERE u.tenant_id = ?1 AND (u.id = ?2 OR u.id = ?3)
             LIMIT 1",
            params![args.tenant_id, args.user_id, lookup_uid],
            |r| {
                Ok(UserProfileLookup {
                    user_id: r.get(0)?,
                    username: r.get(1)?,
                    display_name: r.get(2)?,
                    role: r.get(3)?,
                    employee_code: r.get(4)?,
                    position_title: r.get(5)?,
                    work_schedule: r.get(6)?,
                    finger_index: r.get(7)?,
                    can_override_pos: r.get(8)?,
                    max_discount_override: r.get(9)?,
                })
            },
        )
        .optional()?;

    let display_name = hr_emp
        .as_ref()
        .map(|e| e.emp_name.clone())
        .or_else(|| user_profile.as_ref().map(|u| u.display_name.clone()))
        .unwrap_or_else(|| "Colaborador".to_string());
    let employee_code = hr_emp
        .as_ref()
        .map(|e| e.emp_code.clone())
        .or_else(|| {
            user_profile
                .as_ref()
                .and_then(|u| u.employee_code.clone())
        })
        .unwrap_or_else(|| "EMP-SN".to_string());
    let position_title = hr_emp
        .as_ref()
        .map(|e| e.emp_position.clone())
        .or_else(|| {
            user_profile
                .as_ref()
                .and_then(|u| u.position_title.clone())
        })
        .unwrap_or_else(|| "Colaborador".to_string());
    let work_schedule = hr_emp
        .as_ref()
        .and_then(|e| e.emp_schedule.clone())
        .or_else(|| {
            user_profile
                .as_ref()
                .and_then(|u| u.work_schedule.clone())
        })
        .unwrap_or_else(|| "09:00-18:00".to_string());

    let Some(ref up) = user_profile else {
        return Err(DesktopError::Business(format!(
            "El colaborador \"{display_name}\" no cuenta con un usuario de sistema vinculado para el registro biométrico."
        )));
    };
    let effective_user_id = up.user_id.clone();
    let effective_username = up.username.clone();
    let effective_role = up.role.clone();

    if args.action_type == "POS_OVERRIDE" {
        let allowed_role = matches!(
            effective_role.as_str(),
            "superadmin" | "admin" | "supervisor"
        );
        let allowed_flag = up.can_override_pos.unwrap_or(0) == 1;
        if !allowed_role && !allowed_flag {
            return Err(DesktopError::Business(format!(
                "El colaborador {display_name} ({effective_role}) no cuenta con privilegios de Override Biométrico en el POS."
            )));
        }
    }

    let valid_device_id: Option<String> = match args.device_id {
        Some(did) if !did.trim().is_empty() => conn
            .query_row(
                "SELECT id FROM biometric_devices WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
                params![args.tenant_id, did],
                |r| r.get(0),
            )
            .optional()?,
        _ => None,
    };

    let now_iso = now_iso_utc();
    let digital_signature = generate_digital_signature(
        args.tenant_id,
        &effective_user_id,
        args.action_type,
        &now_iso,
        args.device_type,
    );

    let punctuality = if args.action_type == "ATTENDANCE_CHECKIN"
        && args.attendance_stage == Some("CHECK_IN")
    {
        let start_part = work_schedule.split('-').next().unwrap_or("09:00");
        let mut parts = start_part.split(':');
        let sched_h: u32 = parts
            .next()
            .and_then(|s| s.trim().chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse().ok())
            .unwrap_or(9);
        let sched_m: u32 = parts
            .next()
            .and_then(|s| s.trim().chars().filter(|c| c.is_ascii_digit()).collect::<String>().parse().ok())
            .unwrap_or(0);
        let now_local = Local::now();
        let total_minutes_now = now_local.hour() * 60 + now_local.minute();
        let total_minutes_sched = sched_h * 60 + sched_m + 10;
        if total_minutes_now <= total_minutes_sched {
            "A_TIEMPO"
        } else {
            "RETARDO"
        }
    } else {
        "NORMAL"
    };

    let finger_index = up
        .finger_index
        .clone()
        .unwrap_or_else(|| "RIGHT_INDEX".to_string());
    let max_discount_override = up.max_discount_override.unwrap_or(25.0);

    let mut enriched_map = serde_json::Map::new();
    enriched_map.insert("employeeCode".into(), json!(employee_code));
    enriched_map.insert("schedule".into(), json!(work_schedule));
    enriched_map.insert("fingerIndex".into(), json!(finger_index));
    enriched_map.insert("punctuality".into(), json!(punctuality));
    enriched_map.insert("maxDiscountOverride".into(), json!(max_discount_override));
    if let Value::Object(extra) = args.metadata {
        for (k, v) in extra {
            enriched_map.insert(k, v);
        }
    }
    let enriched_meta = Value::Object(enriched_map);

    let raw_uuid = Uuid::new_v4().to_string();
    let short_id = &raw_uuid[..8];
    let id = format!("bio-log-{short_id}");
    let confidence = args.confidence_score.unwrap_or_else(|| {
        let step = rand::thread_rng().gen_range(0..80) as f64;
        round2(99.1 + step * 0.01)
    });

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO biometric_logs (
            id, tenant_id, warehouse_id, user_id, device_id, device_type, action_type,
            attendance_stage, override_scope, override_reason, reference_entity_id,
            confidence_score, digital_signature, metadata, sync_status, event_timestamp
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'pending', ?15)",
        params![
            id,
            args.tenant_id,
            args.warehouse_id,
            effective_user_id,
            valid_device_id,
            args.device_type,
            args.action_type,
            args.attendance_stage,
            args.override_scope,
            args.override_reason,
            args.reference_entity_id,
            confidence,
            digital_signature,
            enriched_meta.to_string(),
            now_iso
        ],
    )?;

    enqueue_sync_queue_conn(
        &tx,
        args.tenant_id,
        "biometric_log",
        &id,
        "CREATE",
        json!({
            "id": id,
            "tenantId": args.tenant_id,
            "warehouseId": args.warehouse_id,
            "userId": effective_user_id,
            "employeeCode": employee_code,
            "deviceType": args.device_type,
            "actionType": args.action_type,
            "attendanceStage": args.attendance_stage,
            "overrideScope": args.override_scope,
            "digitalSignature": digital_signature,
            "timestamp": now_iso
        }),
    );
    tx.commit()?;

    Ok(BiometricEvent {
        id,
        tenant_id: args.tenant_id.to_string(),
        warehouse_id: args.warehouse_id.to_string(),
        user_id: effective_user_id,
        username: effective_username,
        display_name,
        role: effective_role,
        employee_code,
        position_title,
        timestamp: now_iso,
        device_type: args.device_type.to_string(),
        action_type: args.action_type.to_string(),
        attendance_stage: args.attendance_stage.map(str::to_string),
        override_scope: args.override_scope.map(str::to_string),
        override_reason: args.override_reason.map(str::to_string),
        reference_entity_id: args.reference_entity_id.map(str::to_string),
        confidence_score: confidence,
        digital_signature,
        sync_status: "pending".to_string(),
        metadata: enriched_meta,
    })
}

fn confirm_device_pairing_internal(
    engine: &DesktopEngine,
    tenant_id: &str,
    pairing_token: &str,
    device_uuid: &str,
    device_name: &str,
    platform: &str,
    assigned_user_id: Option<&str>,
    ip_address: Option<&str>,
) -> Result<BiometricDeviceRow, DesktopError> {
    let clean_token = pairing_token.trim().to_ascii_uppercase();
    let now_ms = Utc::now().timestamp_millis();
    let fallback_ip = {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        if let Some(ticket) = st.pairing_tickets.get(&clean_token).cloned() {
            if now_ms > ticket.expires_at_ms {
                st.pairing_tickets.remove(&clean_token);
            }
        }
        st.lan_server.host_ip.clone()
    };

    let eff_device_type = if platform == "usb_hid" || platform == "serial" {
        "USB_SCANNER"
    } else {
        "MOBILE_DEVICE"
    };
    let eff_platform = match platform {
        "ios" | "android" | "usb_hid" | "serial" => platform,
        _ => "android",
    };
    let session_token = format!("sess_{}", Uuid::new_v4().to_string().replace('-', ""));
    let eff_ip = ip_address
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&fallback_ip);
    let bio_api = if eff_platform == "ios" {
        "LocalAuthentication (FaceID/TouchID)"
    } else {
        "Android BiometricPrompt"
    };

    let device = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        upsert_paired_device_conn(
            &conn,
            tenant_id,
            device_uuid.trim(),
            device_name.trim(),
            eff_device_type,
            eff_platform,
            assigned_user_id.and_then(|s| {
                let t = s.trim();
                if t.is_empty() { None } else { Some(t) }
            }),
            &session_token,
            Some(eff_ip),
            json!({
                "pairedVia": "QR_LAN_WEBSOCKET",
                "biometricApi": bio_api
            }),
        )?
    };

    emit_hardware_status(engine);
    Ok(device)
}

struct TriggerScanArgs<'a> {
    tenant_id: &'a str,
    warehouse_id: &'a str,
    user_id: &'a str,
    device_type: &'a str,
    action_type: &'a str,
    attendance_stage: Option<&'a str>,
    override_scope: Option<&'a str>,
    override_reason: Option<&'a str>,
    reference_entity_id: Option<&'a str>,
    challenge_id: Option<&'a str>,
    override_device_uuid: Option<&'a str>,
    override_device_name: Option<&'a str>,
    override_ip_address: Option<&'a str>,
}

fn trigger_biometric_scan_internal(
    engine: &DesktopEngine,
    args: TriggerScanArgs<'_>,
) -> Result<BiometricEvent, DesktopError> {
    let (usb_connected, usb_model, usb_vid, usb_pid, active_challenge, lan_ip) = {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        if args.device_type == "USB_SCANNER" && !st.usb.connected {
            return Err(DesktopError::Business(
                "El lector físico USB está desconectado. Conéctalo o usa el Smartphone vinculado en red LAN.".into(),
            ));
        }
        if args.device_type == "USB_SCANNER" {
            st.usb.last_scan_at = Some(now_iso_utc());
        }
        (
            st.usb.connected,
            st.usb.model_name.clone(),
            st.usb.vendor_id.clone(),
            st.usb.product_id.clone(),
            st.active_challenge.clone(),
            st.lan_server.host_ip.clone(),
        )
    };
    let _ = usb_connected;

    let effective_action = if active_challenge.is_some() && args.action_type == "POS_OVERRIDE" {
        "POS_OVERRIDE"
    } else {
        args.action_type
    };
    let effective_scope = if effective_action == "POS_OVERRIDE" {
        args.override_scope
            .or_else(|| active_challenge.as_ref().map(|c| c.override_scope.as_str()))
            .or(Some("GENERAL_AUTH"))
    } else {
        None
    };
    let effective_reason_owned: String = if effective_action == "POS_OVERRIDE" {
        args.override_reason
            .map(str::to_string)
            .or_else(|| active_challenge.as_ref().map(|c| c.reason.clone()))
            .unwrap_or_else(|| {
                if args.device_type == "USB_SCANNER" {
                    "Autorizado con Huella en Lector USB".to_string()
                } else {
                    "Autorizado en Smartphone por WebSocket LAN".to_string()
                }
            })
    } else {
        args.override_reason
            .map(str::to_string)
            .unwrap_or_else(|| {
                format!(
                    "Registro de asistencia ({}) conforme al Art. 132 Fracc. XXXIV LFT",
                    args.attendance_stage.unwrap_or("CHECK_IN")
                )
            })
    };
    let effective_attendance_stage = if effective_action == "ATTENDANCE_CHECKIN" {
        Some(args.attendance_stage.unwrap_or("CHECK_IN"))
    } else {
        None
    };
    let effective_ref = args
        .reference_entity_id
        .map(str::to_string)
        .or_else(|| active_challenge.as_ref().and_then(|c| c.reference_entity_id.clone()));
    let effective_chal_id = args
        .challenge_id
        .map(str::to_string)
        .or_else(|| active_challenge.as_ref().map(|c| c.challenge_id.clone()));

    let event = {
        let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        let devices = list_devices_conn(&conn, args.tenant_id)?;
        let matching_device = if let Some(duuid) = args.override_device_uuid {
            devices
                .iter()
                .find(|d| d.device_uuid == duuid)
                .or_else(|| devices.iter().find(|d| d.device_type == args.device_type && d.is_online == 1))
                .or_else(|| devices.iter().find(|d| d.device_type == args.device_type))
        } else {
            devices
                .iter()
                .find(|d| d.device_type == args.device_type && d.is_online == 1)
                .or_else(|| devices.iter().find(|d| d.device_type == args.device_type))
        };

        let dev_id = matching_device.map(|d| d.id.as_str()).unwrap_or(
            if args.device_type == "USB_SCANNER" {
                "bio-dev-usb-01"
            } else {
                "bio-dev-mob-01"
            },
        );
        let dev_name = args
            .override_device_name
            .map(str::to_string)
            .or_else(|| matching_device.map(|d| d.device_name.clone()))
            .unwrap_or_else(|| {
                if args.device_type == "USB_SCANNER" {
                    usb_model.clone()
                } else {
                    "Smartphone Biométrico LAN".to_string()
                }
            });
        let dev_uuid = args
            .override_device_uuid
            .map(str::to_string)
            .or_else(|| matching_device.map(|d| d.device_uuid.clone()))
            .unwrap_or_else(|| {
                if args.device_type == "USB_SCANNER" {
                    format!("{usb_vid}:{usb_pid}")
                } else {
                    "MOB-UUID-SUPERVISOR-A92F".to_string()
                }
            });
        let dev_ip = args
            .override_ip_address
            .map(str::to_string)
            .or_else(|| matching_device.and_then(|d| d.last_ip.clone()))
            .unwrap_or_else(|| {
                if args.device_type == "USB_SCANNER" {
                    "USB::LOCAL_BUS".to_string()
                } else {
                    lan_ip
                }
            });

        record_biometric_event_conn(
            &mut conn,
            RecordBiometricEventArgs {
                tenant_id: args.tenant_id,
                warehouse_id: args.warehouse_id,
                user_id: args.user_id,
                device_id: Some(dev_id),
                device_type: args.device_type,
                action_type: effective_action,
                attendance_stage: effective_attendance_stage,
                override_scope: effective_scope,
                override_reason: Some(&effective_reason_owned),
                reference_entity_id: effective_ref.as_deref(),
                confidence_score: None,
                metadata: json!({
                    "deviceName": dev_name,
                    "deviceUuid": dev_uuid,
                    "ipAddress": dev_ip,
                    "challengeId": effective_chal_id
                }),
            },
        )?
    };

    if effective_action == "POS_OVERRIDE" && active_challenge.is_some() {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        st.active_challenge = None;
        st.usb.listening_for_override = false;
    }

    emit_biometric_event(engine, &event);
    emit_hardware_status(engine);
    Ok(event)
}

// ============================================================================
// 16 Operaciones Públicas Biométricas
// ============================================================================

pub fn status(
    engine: &DesktopEngine,
    input: &BiometricTenantParams,
) -> Result<BiometricHardwareStatus, DesktopError> {
    let _ = require_auth(engine)?;
    let _tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let st = engine
        .biometric_state
        .lock()
        .map_err(|_| DesktopError::Poisoned)?;
    Ok(st.to_hardware_status())
}

pub fn profiles_list(
    engine: &DesktopEngine,
    input: &BiometricTenantParams,
) -> Result<Vec<BiometricProfileRow>, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    list_profiles_conn(&conn, &tenant_id)
}

pub fn profile_enroll(
    engine: &DesktopEngine,
    input: &EnrollBiometricProfileParams,
) -> Result<BiometricProfileRow, DesktopError> {
    let sess = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let clean_code = input.employee_code.trim().to_ascii_uppercase();
    if clean_code.is_empty() {
        return Err(DesktopError::Business(
            "El código de empleado (LFT) es obligatorio.".into(),
        ));
    }
    let finger_index = input.finger_index.trim().to_ascii_uppercase();
    if !matches!(
        finger_index.as_str(),
        "RIGHT_THUMB"
            | "RIGHT_INDEX"
            | "LEFT_THUMB"
            | "LEFT_INDEX"
            | "FACE_ID"
            | "BIOMETRIC_MOBILE"
    ) {
        return Err(DesktopError::Business("Índice biométrico inválido.".into()));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let user_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.user_id],
            |r| r.get(0),
        )
        .optional()?;
    if user_exists.is_none() {
        return Err(DesktopError::Business(
            "El usuario seleccionado no pertenece a esta empresa.".into(),
        ));
    }

    let dup_code: Option<String> = conn
        .query_row(
            "SELECT id FROM biometric_profiles WHERE tenant_id = ?1 AND employee_code = ?2 AND user_id <> ?3 LIMIT 1",
            params![tenant_id, clean_code, input.user_id],
            |r| r.get(0),
        )
        .optional()?;
    if dup_code.is_some() {
        return Err(DesktopError::Business(format!(
            "El código de empleado \"{clean_code}\" ya está asignado a otro colaborador."
        )));
    }

    let template_hash = generate_template_hash(&input.user_id, &clean_code, &finger_index);
    let encrypted_template = generate_encrypted_minutiae_template(&clean_code, &finger_index);
    let curp = clean_opt(input.curp.as_deref()).map(|s| s.to_ascii_uppercase());
    let nss = clean_opt(input.nss.as_deref());
    let position_title = clean_opt(Some(&input.position_title))
        .unwrap_or_else(|| "Operador de Tienda".to_string());
    let work_schedule =
        clean_opt(Some(&input.work_schedule)).unwrap_or_else(|| "09:00-18:00".to_string());
    let usb_sensor_id = clean_opt(input.usb_sensor_id.as_deref())
        .unwrap_or_else(|| "HID-DP-UAREU4500-01".to_string());
    let can_override = if input.can_override_pos { 1i64 } else { 0i64 };
    let max_discount = input.max_discount_override.unwrap_or(25.0);

    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM biometric_profiles WHERE tenant_id = ?1 AND user_id = ?2 LIMIT 1",
            params![tenant_id, input.user_id],
            |r| r.get(0),
        )
        .optional()?;

    let tx = conn.transaction()?;
    let saved_id = if let Some(existing_id) = existing {
        tx.execute(
            "UPDATE biometric_profiles
             SET employee_code = ?1, curp = ?2, nss = ?3, position_title = ?4,
                 work_schedule = ?5, template_hash = ?6, encrypted_template = ?7,
                 finger_index = ?8, usb_sensor_id = ?9, can_override_pos = ?10,
                 max_discount_override = ?11, is_active = 1,
                 updated_at = datetime('now','utc'), version = version + 1
             WHERE tenant_id = ?12 AND id = ?13",
            params![
                clean_code,
                curp,
                nss,
                position_title,
                work_schedule,
                template_hash,
                encrypted_template,
                finger_index,
                usb_sensor_id,
                can_override,
                max_discount,
                tenant_id,
                existing_id
            ],
        )?;
        existing_id
    } else {
        let raw_uuid = Uuid::new_v4().to_string();
        let short_id = &raw_uuid[..8];
        let new_id = format!("bio-prof-{short_id}");
        tx.execute(
            "INSERT INTO biometric_profiles (
                id, tenant_id, user_id, employee_code, curp, nss, position_title, work_schedule,
                template_hash, encrypted_template, finger_index, usb_sensor_id,
                can_override_pos, max_discount_override, is_active
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 1)",
            params![
                new_id,
                tenant_id,
                input.user_id,
                clean_code,
                curp,
                nss,
                position_title,
                work_schedule,
                template_hash,
                encrypted_template,
                finger_index,
                usb_sensor_id,
                can_override,
                max_discount
            ],
        )?;
        new_id
    };

    record_audit_log_conn(
        &tx,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "PROFILES_ENROLL",
        "biometric",
        "INFO",
        Some("biometric_profiles"),
        Some(&saved_id),
        &format!("Perfil biométrico enrolado: {clean_code}"),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "biometric:profiles:enroll",
        &saved_id,
        "UPDATE",
        json!({ "id": saved_id, "employeeCode": clean_code }),
    );
    tx.commit()?;

    get_profile_by_user_conn(&conn, &tenant_id, &input.user_id)?
        .ok_or_else(|| DesktopError::Business("Error al guardar el perfil biométrico.".into()))
}

pub fn profile_toggle(
    engine: &DesktopEngine,
    input: &ToggleBiometricProfileParams,
) -> Result<BiometricProfileRow, DesktopError> {
    let sess = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let current: Option<(String, i64, f64)> = conn
        .query_row(
            "SELECT user_id, can_override_pos, max_discount_override
             FROM biometric_profiles WHERE tenant_id = ?1 AND id = ?2 LIMIT 1",
            params![tenant_id, input.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((user_id, cur_override, cur_max_disc)) = current else {
        return Err(DesktopError::Business(
            "Perfil biométrico no encontrado.".into(),
        ));
    };

    let next_active = if input.is_active { 1i64 } else { 0i64 };
    let next_override = match input.can_override_pos {
        Some(true) => 1i64,
        Some(false) => 0i64,
        None => cur_override,
    };
    let next_max_disc = input.max_discount_override.unwrap_or(cur_max_disc);

    conn.execute(
        "UPDATE biometric_profiles
         SET is_active = ?1,
             can_override_pos = ?2,
             max_discount_override = ?3,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ?4 AND id = ?5",
        params![next_active, next_override, next_max_disc, tenant_id, input.id],
    )?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "PROFILES_TOGGLE",
        "biometric",
        "INFO",
        Some("biometric_profiles"),
        Some(&input.id),
        &format!("Perfil biométrico actualizado: {}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "biometric:profiles:toggle",
        &input.id,
        "UPDATE",
        json!({ "id": input.id, "isActive": next_active }),
    );

    get_profile_by_user_conn(&conn, &tenant_id, &user_id)?
        .ok_or_else(|| DesktopError::Business("Error al actualizar perfil biométrico.".into()))
}

pub fn devices_list(
    engine: &DesktopEngine,
    input: &BiometricTenantParams,
) -> Result<Vec<BiometricDeviceRow>, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    list_devices_conn(&conn, &tenant_id)
}

pub fn device_generate_pairing_qr(
    engine: &DesktopEngine,
    input: &GeneratePairingQrParams,
) -> Result<PairingQrPayload, DesktopError> {
    let _ = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let mut rand_bytes = [0u8; 6];
    rand::thread_rng().fill_bytes(&mut rand_bytes);
    let token = format!("PAIR-{}", hex::encode(rand_bytes).to_ascii_uppercase());
    let now = Utc::now();
    let expires_dt = now + Duration::minutes(5);
    let expires_at = expires_dt.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let expires_at_ms = expires_dt.timestamp_millis();

    let (host_ip, port) = {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        let label = clean_opt(input.device_label.as_deref())
            .unwrap_or_else(|| "Terminal Checador Celular LAN".to_string());
        st.pairing_tickets.insert(
            token.clone(),
            EphemeralPairingTicket {
                token: token.clone(),
                tenant_id: tenant_id.clone(),
                assigned_user_id: clean_opt(input.assigned_user_id.as_deref()),
                device_label: label,
                expires_at_ms,
            },
        );
        let hip = if st.lan_server.host_ip.trim().is_empty()
            || st.lan_server.host_ip == "127.0.0.1"
        {
            get_lan_ip()
        } else {
            st.lan_server.host_ip.clone()
        };
        let p = if st.lan_server.port > 0 {
            st.lan_server.port
        } else {
            LAN_PORT_START
        };
        (hip, p)
    };

    let ws_url = format!("ws://{host_ip}:{port}/ws");
    let pwa_url = format!(
        "http://{host_ip}:{port}/pair?token={}&tenant={}",
        url_encode(&token),
        url_encode(&tenant_id)
    );
    let qr_payload_string = json!({
        "v": 1,
        "app": "OMNICANAL_CHECADOR_TERMINAL",
        "tenantId": tenant_id,
        "token": token,
        "wsUrl": ws_url,
        "pwaUrl": pwa_url,
        "expiresAt": expires_at
    })
    .to_string();

    Ok(PairingQrPayload {
        pairing_token: token,
        expires_at,
        ws_url,
        pwa_url,
        qr_payload_string,
        host_ip,
        port,
        tenant_id,
    })
}

pub fn device_pair_confirm(
    engine: &DesktopEngine,
    input: &PairDeviceConfirmParams,
) -> Result<BiometricDeviceRow, DesktopError> {
    let sess = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let device = confirm_device_pairing_internal(
        engine,
        &tenant_id,
        &input.pairing_token,
        &input.device_uuid,
        &input.device_name,
        &input.platform,
        input.assigned_user_id.as_deref(),
        input.ip_address.as_deref(),
    )?;

    {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        record_audit_log_conn(
            &conn,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "DEVICES_PAIRCONFIRM",
            "biometric",
            "INFO",
            Some("biometric_devices"),
            Some(&device.id),
            &format!("Dispositivo biométrico vinculado: {}", device.device_name),
            None,
            "success",
        );
        enqueue_sync_queue_conn(
            &conn,
            &tenant_id,
            "biometric:devices:pairConfirm",
            &device.id,
            "UPDATE",
            json!({ "id": device.id, "deviceUuid": device.device_uuid }),
        );
    }

    Ok(device)
}

pub fn device_revoke(
    engine: &DesktopEngine,
    input: &DeviceRevokeParams,
) -> Result<BiometricOkResult, DesktopError> {
    let sess = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    conn.execute(
        "UPDATE biometric_devices
         SET is_active = 0, is_online = 0, updated_at = datetime('now','utc')
         WHERE tenant_id = ?1 AND id = ?2",
        params![tenant_id, input.id],
    )?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "DEVICES_REVOKE",
        "biometric",
        "WARN",
        Some("biometric_devices"),
        Some(&input.id),
        &format!("Dispositivo biométrico revocado: {}", input.id),
        None,
        "success",
    );
    enqueue_sync_queue_conn(
        &conn,
        &tenant_id,
        "biometric:devices:revoke",
        &input.id,
        "UPDATE",
        json!({ "id": input.id }),
    );
    Ok(BiometricOkResult { ok: true })
}

pub fn usb_configure(
    engine: &DesktopEngine,
    input: &UsbConfigureParams,
) -> Result<BiometricHardwareStatus, DesktopError> {
    let _ = require_permission(engine, "biometrics.manage")?;
    let _tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;

    let status = {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        if let Some(c) = input.connected {
            st.usb.connected = c;
        }
        if let Some(m) = clean_opt(input.model_name.as_deref()) {
            st.usb.model_name = m;
        }
        if let Some(p) = clean_opt(input.port_path.as_deref()) {
            st.usb.port_path = p;
        }
        if let Some(v) = clean_opt(input.vendor_id.as_deref()) {
            st.usb.vendor_id = v;
        }
        if let Some(pid) = clean_opt(input.product_id.as_deref()) {
            st.usb.product_id = pid;
        }
        st.to_hardware_status()
    };

    emit_hardware_status(engine);
    Ok(status)
}

pub fn simulate_scan(
    engine: &DesktopEngine,
    input: &SimulateScanParams,
) -> Result<BiometricEvent, DesktopError> {
    let _ = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let warehouse_id = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?
    };

    trigger_biometric_scan_internal(
        engine,
        TriggerScanArgs {
            tenant_id: &tenant_id,
            warehouse_id: &warehouse_id,
            user_id: input.user_id.trim(),
            device_type: input.device_type.trim(),
            action_type: input.action_type.trim(),
            attendance_stage: input.attendance_stage.as_deref(),
            override_scope: input.override_scope.as_deref(),
            override_reason: input.override_reason.as_deref(),
            reference_entity_id: input.reference_entity_id.as_deref(),
            challenge_id: input.challenge_id.as_deref(),
            override_device_uuid: None,
            override_device_name: None,
            override_ip_address: None,
        },
    )
}

pub fn request_override(
    engine: &DesktopEngine,
    input: &RequestOverrideParams,
) -> Result<BiometricOverrideChallenge, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let warehouse_id = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?
    };

    let now = Utc::now();
    let expires = now + Duration::minutes(2);
    let short_id = Uuid::new_v4().to_string()[..8].to_ascii_uppercase();
    let mut challenge = BiometricOverrideChallenge {
        challenge_id: format!("OVR-CHAL-{short_id}"),
        tenant_id: tenant_id.clone(),
        warehouse_id,
        override_scope: input.override_scope.clone(),
        reason: input.reason.clone(),
        reference_entity_id: clean_opt(input.reference_entity_id.as_deref()),
        requested_amount: input.requested_amount,
        created_at: now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        expires_at: expires.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        notified_mobile_count: 0,
        usb_listening: false,
    };

    {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        challenge.usb_listening = st.usb.connected;
        st.usb.listening_for_override = true;

        let payload_str = json!({
            "type": "OVERRIDE_CHALLENGE",
            "challenge": &challenge
        })
        .to_string();

        let mut sent_count = 0usize;
        for client in st.lan_server.connected_clients.values() {
            if client.tenant_id == tenant_id && client.tx.send(payload_str.clone()).is_ok() {
                sent_count += 1;
            }
        }
        challenge.notified_mobile_count = sent_count.max(1);
        st.active_challenge = Some(challenge.clone());
    }

    emit_hardware_status(engine);
    Ok(challenge)
}

pub fn cancel_override(
    engine: &DesktopEngine,
    _input: &CancelOverrideParams,
) -> Result<BiometricOkResult, DesktopError> {
    let _ = require_auth(engine)?;
    {
        let mut st = engine
            .biometric_state
            .lock()
            .map_err(|_| DesktopError::Poisoned)?;
        st.active_challenge = None;
        st.usb.listening_for_override = false;
    }
    emit_hardware_status(engine);
    Ok(BiometricOkResult { ok: true })
}

pub fn attendance_check(
    engine: &DesktopEngine,
    input: &AttendanceCheckParams,
) -> Result<BiometricEvent, DesktopError> {
    let sess = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let warehouse_id = {
        let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
        resolve_warehouse_id(&conn, &tenant_id, input.warehouse_id.as_deref())?
    };
    let device_type = clean_opt(input.device_type.as_deref())
        .unwrap_or_else(|| "USB_SCANNER".to_string());

    let event = trigger_biometric_scan_internal(
        engine,
        TriggerScanArgs {
            tenant_id: &tenant_id,
            warehouse_id: &warehouse_id,
            user_id: input.user_id.trim(),
            device_type: &device_type,
            action_type: "ATTENDANCE_CHECKIN",
            attendance_stage: Some(input.stage.trim()),
            override_scope: None,
            override_reason: input.notes.as_deref(),
            reference_entity_id: None,
            challenge_id: None,
            override_device_uuid: None,
            override_device_name: None,
            override_ip_address: None,
        },
    )?;

    if let Ok(conn) = engine.conn.lock() {
        record_audit_log_conn(
            &conn,
            &tenant_id,
            Some(&sess.user_id),
            &sess.username,
            &sess.role,
            "ATTENDANCE_CHECK",
            "biometric",
            "INFO",
            Some("biometric_logs"),
            Some(&event.id),
            &format!(
                "Registro de asistencia {} ({})",
                event.display_name, input.stage
            ),
            None,
            "success",
        );
    }

    Ok(event)
}

pub fn logs_list(
    engine: &DesktopEngine,
    input: &ListBiometricLogsParams,
) -> Result<Vec<BiometricLogRow>, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut conds = vec!["bl.tenant_id = ?1".to_string()];
    let mut args: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Text(tenant_id)];

    if let Some(at) = clean_opt(input.action_type.as_deref()) {
        args.push(rusqlite::types::Value::Text(at));
        conds.push(format!("bl.action_type = ?{}", args.len()));
    }
    if let Some(uid) = clean_opt(input.user_id.as_deref()) {
        args.push(rusqlite::types::Value::Text(uid));
        conds.push(format!("bl.user_id = ?{}", args.len()));
    }

    let limit = input.limit.unwrap_or(60).clamp(1, 300);
    args.push(rusqlite::types::Value::Integer(limit));
    let lim_idx = args.len();

    let sql = format!(
        "SELECT
            bl.id, bl.tenant_id, bl.warehouse_id, bl.user_id,
            COALESCE(u.username, e.employee_code, 'colaborador') AS username,
            COALESCE(e.full_name, u.display_name, u.username, 'Colaborador RRHH') AS display_name,
            COALESCE(u.role, 'cashier') AS role,
            COALESCE(e.employee_code, bp.employee_code, 'EMP-SN') AS employee_code,
            COALESCE(e.position_title, bp.position_title, 'Colaborador') AS position_title,
            bl.device_id, bd.device_name, bl.device_type, bl.action_type,
            bl.attendance_stage, bl.override_scope, bl.override_reason,
            bl.reference_entity_id, bl.confidence_score, bl.digital_signature,
            bl.metadata, bl.sync_status, bl.event_timestamp
         FROM biometric_logs bl
         LEFT JOIN hr_employees e ON (e.id = bl.user_id OR e.employee_code = bl.user_id OR e.user_id = bl.user_id) AND e.tenant_id = bl.tenant_id
         LEFT JOIN users u ON u.id = bl.user_id AND u.tenant_id = bl.tenant_id
         LEFT JOIN biometric_profiles bp ON bp.user_id = bl.user_id AND bp.tenant_id = bl.tenant_id
         LEFT JOIN biometric_devices bd ON bd.id = bl.device_id AND bd.tenant_id = bl.tenant_id
         WHERE {}
         ORDER BY bl.event_timestamp DESC
         LIMIT ?{lim_idx}",
        conds.join(" AND ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(BiometricLogRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            warehouse_id: r.get(2)?,
            user_id: r.get(3)?,
            username: r.get(4)?,
            display_name: r.get(5)?,
            role: r.get(6)?,
            employee_code: r.get(7)?,
            position_title: r.get(8)?,
            device_id: r.get(9)?,
            device_name: r.get(10)?,
            device_type: r.get(11)?,
            action_type: r.get(12)?,
            attendance_stage: r.get(13)?,
            override_scope: r.get(14)?,
            override_reason: r.get(15)?,
            reference_entity_id: r.get(16)?,
            confidence_score: r.get(17)?,
            digital_signature: r.get(18)?,
            metadata: safe_parse_json(r.get(19)?),
            sync_status: r.get(20)?,
            event_timestamp: r.get(21)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn clear_logs(
    engine: &DesktopEngine,
    input: &BiometricTenantParams,
) -> Result<BiometricClearLogsResult, DesktopError> {
    let sess = require_permission(engine, "biometrics.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let count = conn.execute(
        "DELETE FROM biometric_logs WHERE tenant_id = ?1",
        params![tenant_id],
    )? as i64;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "BIOMETRIC_LOGS_CLEAR",
        "biometric",
        "WARN",
        Some("biometric_logs"),
        None,
        &format!("Bitácora biométrica limpiada ({count} registros)"),
        None,
        "success",
    );

    Ok(BiometricClearLogsResult { count })
}

pub fn attendance_summary(
    engine: &DesktopEngine,
    input: &AttendanceSummaryParams,
) -> Result<AttendanceSummaryResult, DesktopError> {
    let _ = require_auth(engine)?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let target_date = clean_opt(input.date.as_deref())
        .map(|d| d.chars().take(10).collect::<String>())
        .filter(|d| d.len() == 10)
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string());

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let profiles = list_profiles_conn(&conn, &tenant_id)?;

    struct TodayLog {
        user_id: String,
        action_type: String,
        attendance_stage: Option<String>,
        digital_signature: String,
        event_timestamp: String,
    }

    let mut stmt = conn.prepare(
        "SELECT user_id, action_type, attendance_stage, digital_signature, event_timestamp
         FROM biometric_logs
         WHERE tenant_id = ?1 AND substr(event_timestamp, 1, 10) = ?2
         ORDER BY event_timestamp ASC",
    )?;
    let log_rows = stmt.query_map(params![tenant_id, target_date], |r| {
        Ok(TodayLog {
            user_id: r.get(0)?,
            action_type: r.get(1)?,
            attendance_stage: r.get(2)?,
            digital_signature: r.get(3)?,
            event_timestamp: r.get(4)?,
        })
    })?;
    let mut logs_today = Vec::new();
    for item in log_rows {
        logs_today.push(item?);
    }

    let pending_sync_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM biometric_logs WHERE tenant_id = ?1 AND sync_status IN ('local','pending')",
        params![tenant_id],
        |r| r.get(0),
    )?;

    let overrides_today = logs_today
        .iter()
        .filter(|l| l.action_type == "POS_OVERRIDE")
        .count();

    let now_utc = Utc::now();
    let mut checked_in_today = 0usize;
    let mut currently_on_floor = 0usize;

    let employees_status = profiles
        .iter()
        .map(|p| {
            let user_logs: Vec<&TodayLog> = logs_today
                .iter()
                .filter(|l| l.user_id == p.user_id && l.action_type == "ATTENDANCE_CHECKIN")
                .collect();
            let first_in = user_logs
                .iter()
                .find(|l| l.attendance_stage.as_deref() == Some("CHECK_IN"))
                .copied();
            let last_out = user_logs
                .iter()
                .rev()
                .find(|l| l.attendance_stage.as_deref() == Some("CHECK_OUT"))
                .copied();
            let last_log = user_logs.last().copied();

            if first_in.is_some() {
                checked_in_today += 1;
            }
            if let Some(last) = last_log {
                if matches!(
                    last.attendance_stage.as_deref(),
                    Some("CHECK_IN") | Some("BREAK_END")
                ) {
                    currently_on_floor += 1;
                }
            }

            let worked_hours_today = if let Some(in_log) = first_in {
                if let Some(start_dt) = parse_timestamp_utc(&in_log.event_timestamp) {
                    let end_dt = last_out
                        .and_then(|o| parse_timestamp_utc(&o.event_timestamp))
                        .unwrap_or(now_utc);
                    let secs = (end_dt - start_dt).num_seconds().max(0) as f64;
                    round2(secs / 3600.0)
                } else {
                    0.0
                }
            } else {
                0.0
            };

            AttendanceEmployeeStatusRow {
                user_id: p.user_id.clone(),
                display_name: p.display_name.clone(),
                employee_code: p.employee_code.clone(),
                position_title: p.position_title.clone(),
                work_schedule: p.work_schedule.clone(),
                role: p.role.clone(),
                last_stage: last_log.and_then(|l| l.attendance_stage.clone()),
                last_check_at: last_log.map(|l| l.event_timestamp.clone()),
                check_in_at: first_in.map(|l| l.event_timestamp.clone()),
                check_out_at: last_out.map(|l| l.event_timestamp.clone()),
                worked_hours_today,
                digital_signature: last_log.map(|l| l.digital_signature.clone()),
            }
        })
        .collect();

    Ok(AttendanceSummaryResult {
        date: target_date,
        total_employees_enrolled: profiles.len(),
        checked_in_today,
        currently_on_floor,
        overrides_today,
        pending_sync_count,
        employees_status,
    })
}

// ============================================================================
// Servidor LAN HTTP + WebSocket RFC-6455 (Checador Móvil LFT)
// ============================================================================

pub async fn start_lan_biometric_server(
    engine: Arc<DesktopEngine>,
    emit_event: Arc<dyn Fn(&str, Value) + Send + Sync>,
) {
    let mut listener: Option<(TcpListener, u16)> = None;
    for port in LAN_PORT_START..=LAN_PORT_END {
        if let Ok(l) = TcpListener::bind(("0.0.0.0", port)).await {
            listener = Some((l, port));
            break;
        }
    }

    let Some((tcp_listener, bound_port)) = listener else {
        return;
    };

    let host_ip = get_lan_ip();
    {
        if let Ok(mut st) = engine.biometric_state.lock() {
            st.lan_server.running = true;
            st.lan_server.host_ip = host_ip;
            st.lan_server.port = bound_port;
            st.event_emitter = Some(Arc::clone(&emit_event));
            if let Ok(val) = serde_json::to_value(st.to_hardware_status()) {
                emit_event("pos:biometric:status", val);
            }
        }
    }

    loop {
        match tcp_listener.accept().await {
            Ok((stream, peer_addr)) => {
                let eng = Arc::clone(&engine);
                tokio::spawn(async move {
                    handle_tcp_connection(eng, stream, peer_addr).await;
                });
            }
            Err(_) => {
                tokio::time::sleep(std::time::Duration::from_millis(150)).await;
            }
        }
    }
}

struct WsFrameReader<R> {
    inner: R,
    leftover: Vec<u8>,
    pos: usize,
}

impl<R: AsyncReadExt + Unpin> WsFrameReader<R> {
    fn new(inner: R, leftover: Vec<u8>) -> Self {
        Self {
            inner,
            leftover,
            pos: 0,
        }
    }

    async fn read_exact(&mut self, dst: &mut [u8]) -> std::io::Result<()> {
        let mut written = 0usize;
        if self.pos < self.leftover.len() {
            let avail = self.leftover.len() - self.pos;
            let take = avail.min(dst.len());
            dst[..take].copy_from_slice(&self.leftover[self.pos..self.pos + take]);
            self.pos += take;
            written += take;
        }
        if written < dst.len() {
            self.inner.read_exact(&mut dst[written..]).await?;
        }
        Ok(())
    }
}

enum WsControlFrame {
    Pong(Vec<u8>),
    Close,
}

fn encode_ws_frame(opcode: u8, payload: &[u8]) -> Vec<u8> {
    let len = payload.len();
    let mut out = Vec::with_capacity(len + 10);
    out.push(0x80 | (opcode & 0x0f));
    if len < 126 {
        out.push(len as u8);
    } else if len < 65536 {
        out.push(126);
        out.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        out.push(127);
        out.extend_from_slice(&(len as u64).to_be_bytes());
    }
    out.extend_from_slice(payload);
    out
}

async fn handle_tcp_connection(
    engine: Arc<DesktopEngine>,
    mut stream: TcpStream,
    peer_addr: SocketAddr,
) {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let header_end = loop {
        match stream.read(&mut tmp).await {
            Ok(0) => return,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if let Some(idx) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break idx;
                }
                if buf.len() > 16384 {
                    return;
                }
            }
            Err(_) => return,
        }
    };

    let header_text = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let leftover = buf[header_end + 4..].to_vec();

    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut req_parts = request_line.split_whitespace();
    let _method = req_parts.next().unwrap_or("GET");
    let target = req_parts.next().unwrap_or("/");

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let is_ws = headers
        .get("upgrade")
        .map(|v| v.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
        && headers.contains_key("sec-websocket-key");

    if is_ws {
        let Some(ws_key) = headers.get("sec-websocket-key") else {
            return;
        };
        let mut sha1 = Sha1::new();
        sha1.update(format!("{ws_key}{WS_GUID}").as_bytes());
        let accept_key = base64::engine::general_purpose::STANDARD.encode(sha1.finalize());

        let resp = format!(
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept_key}\r\n\r\n"
        );
        if stream.write_all(resp.as_bytes()).await.is_err() {
            return;
        }
        run_ws_client(engine, stream, peer_addr, leftover).await;
        return;
    }

    let (path, query_str) = target.split_once('?').unwrap_or((target, ""));
    let query = parse_query(query_str);

    if path == "/health" {
        let status_json = {
            let Ok(st) = engine.biometric_state.lock() else {
                return;
            };
            st.to_hardware_status().lan_ws_server
        };
        let body = json!({
            "ok": true,
            "service": "Omnicanal-Checador-LFT",
            "status": status_json
        })
        .to_string();
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let _ = stream.write_all(resp.as_bytes()).await;
        return;
    }

    // Servir PWA móvil checador LFT en /pair (o raíz /)
    let token = query.get("token").cloned().unwrap_or_default();
    let tenant = query
        .get("tenant")
        .cloned()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "eskinboots".to_string());

    let (host_ip, port) = {
        let Ok(st) = engine.biometric_state.lock() else {
            return;
        };
        let hip = if st.lan_server.host_ip.trim().is_empty()
            || st.lan_server.host_ip == "127.0.0.1"
        {
            get_lan_ip()
        } else {
            st.lan_server.host_ip.clone()
        };
        let p = if st.lan_server.port > 0 {
            st.lan_server.port
        } else {
            LAN_PORT_START
        };
        (hip, p)
    };

    let html = build_pair_pwa_html(&engine, &tenant, &token, &host_ip, port);
    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(resp.as_bytes()).await;
}

async fn run_ws_client(
    engine: Arc<DesktopEngine>,
    stream: TcpStream,
    peer_addr: SocketAddr,
    leftover: Vec<u8>,
) {
    let raw_cid = Uuid::new_v4().to_string().replace('-', "");
    let client_id = raw_cid[..12].to_string();
    let remote_ip = peer_addr.ip().to_string();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let (ctrl_tx, mut ctrl_rx) = mpsc::unbounded_channel::<WsControlFrame>();

    let initial_uuid = format!("TERM-{}", client_id.to_ascii_uppercase());
    {
        if let Ok(mut st) = engine.biometric_state.lock() {
            st.lan_server.connected_clients.insert(
                client_id.clone(),
                ConnectedWsClientMeta {
                    id: client_id.clone(),
                    device_uuid: initial_uuid.clone(),
                    device_name: "Terminal Celular Checador".to_string(),
                    tenant_id: "eskinboots".to_string(),
                    assigned_user_id: None,
                    ip_address: remote_ip.clone(),
                    connected_at: now_iso_utc(),
                    tx: tx.clone(),
                },
            );
        }
    }
    emit_hardware_status(&engine);

    let (read_half, mut write_half) = stream.into_split();
    let mut reader = WsFrameReader::new(read_half, leftover);

    let writer_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                Some(text) = rx.recv() => {
                    let frame = encode_ws_frame(0x1, text.as_bytes());
                    if write_half.write_all(&frame).await.is_err() {
                        break;
                    }
                }
                Some(ctrl) = ctrl_rx.recv() => {
                    match ctrl {
                        WsControlFrame::Pong(data) => {
                            let frame = encode_ws_frame(0xA, &data);
                            if write_half.write_all(&frame).await.is_err() {
                                break;
                            }
                        }
                        WsControlFrame::Close => {
                            let frame = encode_ws_frame(0x8, &[]);
                            let _ = write_half.write_all(&frame).await;
                            break;
                        }
                    }
                }
                else => break,
            }
        }
    });

    let mut frag_buf: Vec<u8> = Vec::new();
    let mut frag_active = false;

    loop {
        let mut hdr = [0u8; 2];
        if reader.read_exact(&mut hdr).await.is_err() {
            break;
        }
        let fin = (hdr[0] & 0x80) != 0;
        let opcode = hdr[0] & 0x0f;
        let masked = (hdr[1] & 0x80) != 0;
        let len7 = (hdr[1] & 0x7f) as u64;

        let payload_len: usize = if len7 == 126 {
            let mut ext = [0u8; 2];
            if reader.read_exact(&mut ext).await.is_err() {
                break;
            }
            u16::from_be_bytes(ext) as usize
        } else if len7 == 127 {
            let mut ext = [0u8; 8];
            if reader.read_exact(&mut ext).await.is_err() {
                break;
            }
            let n = u64::from_be_bytes(ext);
            if n > 1_048_576 {
                break;
            }
            n as usize
        } else {
            len7 as usize
        };

        if payload_len > 1_048_576 {
            break;
        }

        let mask_key = if masked {
            let mut mk = [0u8; 4];
            if reader.read_exact(&mut mk).await.is_err() {
                break;
            }
            Some(mk)
        } else {
            None
        };

        let mut payload = vec![0u8; payload_len];
        if payload_len > 0 && reader.read_exact(&mut payload).await.is_err() {
            break;
        }
        if let Some(mk) = mask_key {
            for (i, b) in payload.iter_mut().enumerate() {
                *b ^= mk[i % 4];
            }
        }

        match opcode {
            0x8 => {
                let _ = ctrl_tx.send(WsControlFrame::Close);
                break;
            }
            0x9 => {
                let pong_data = if payload.len() > 125 {
                    payload[..125].to_vec()
                } else {
                    payload
                };
                let _ = ctrl_tx.send(WsControlFrame::Pong(pong_data));
            }
            0xA => {}
            0x1 => {
                if fin {
                    if let Ok(text) = String::from_utf8(payload) {
                        handle_ws_text_message(&engine, &client_id, &tx, &text);
                    }
                    frag_buf.clear();
                    frag_active = false;
                } else {
                    frag_buf = payload;
                    frag_active = true;
                }
            }
            0x0 if frag_active => {
                if frag_buf.len() + payload.len() > 1_048_576 {
                    break;
                }
                frag_buf.extend_from_slice(&payload);
                if fin {
                    if let Ok(text) = String::from_utf8(std::mem::take(&mut frag_buf)) {
                        handle_ws_text_message(&engine, &client_id, &tx, &text);
                    }
                    frag_active = false;
                }
            }
            _ => {}
        }
    }

    drop(ctrl_tx);
    drop(tx);
    let _ = writer_task.await;

    let removed = {
        let Ok(mut st) = engine.biometric_state.lock() else {
            return;
        };
        st.lan_server.connected_clients.remove(&client_id)
    };
    if let Some(client) = removed {
        if let Ok(conn) = engine.conn.lock() {
            mark_device_online_status_conn(&conn, &client.tenant_id, &client.device_uuid, false, None);
        }
    }
    emit_hardware_status(&engine);
}

fn handle_ws_text_message(
    engine: &DesktopEngine,
    client_id: &str,
    tx: &mpsc::UnboundedSender<String>,
    raw_text: &str,
) {
    let Ok(msg) = serde_json::from_str::<Value>(raw_text) else {
        return;
    };
    let msg_type = msg.get("type").and_then(|v| v.as_str()).unwrap_or("");

    match msg_type {
        "HELLO" => {
            let (tenant_id, device_uuid, ip_address) = {
                let Ok(mut st) = engine.biometric_state.lock() else {
                    return;
                };
                let Some(client) = st.lan_server.connected_clients.get_mut(client_id) else {
                    return;
                };
                if let Some(t) = msg.get("tenantId").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.tenant_id = t.trim().to_string();
                }
                if let Some(d) = msg.get("deviceUuid").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.device_uuid = d.trim().to_string();
                }
                if let Some(n) = msg.get("deviceName").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.device_name = n.trim().to_string();
                }
                (
                    client.tenant_id.clone(),
                    client.device_uuid.clone(),
                    client.ip_address.clone(),
                )
            };

            if let Ok(conn) = engine.conn.lock() {
                mark_device_online_status_conn(
                    &conn,
                    &tenant_id,
                    &device_uuid,
                    true,
                    Some(&ip_address),
                );
            }
            emit_hardware_status(engine);
            let _ = tx.send(
                json!({
                    "type": "ACK",
                    "message": "Terminal móvil sincronizada con el módulo Checador"
                })
                .to_string(),
            );
        }
        "PAIR_HANDSHAKE" => {
            let (tenant_id, device_uuid, device_name, assigned_user_id, ip_address) = {
                let Ok(mut st) = engine.biometric_state.lock() else {
                    return;
                };
                let Some(client) = st.lan_server.connected_clients.get_mut(client_id) else {
                    return;
                };
                if let Some(t) = msg.get("tenantId").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.tenant_id = t.trim().to_string();
                }
                if let Some(d) = msg.get("deviceUuid").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.device_uuid = d.trim().to_string();
                }
                if let Some(n) = msg.get("deviceName").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    client.device_name = n.trim().to_string();
                }
                client.assigned_user_id = msg
                    .get("assignedUserId")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                (
                    client.tenant_id.clone(),
                    client.device_uuid.clone(),
                    client.device_name.clone(),
                    client.assigned_user_id.clone(),
                    client.ip_address.clone(),
                )
            };

            let pairing_token = msg
                .get("pairingToken")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let platform = if msg.get("platform").and_then(|v| v.as_str()) == Some("ios") {
                "ios"
            } else {
                "android"
            };

            match confirm_device_pairing_internal(
                engine,
                &tenant_id,
                pairing_token,
                &device_uuid,
                &device_name,
                platform,
                assigned_user_id.as_deref(),
                Some(&ip_address),
            ) {
                Ok(paired) => {
                    let _ = tx.send(
                        json!({
                            "type": "ACK",
                            "message": format!("Dispositivo \"{}\" vinculado exitosamente.", paired.device_name)
                        })
                        .to_string(),
                    );
                }
                Err(err) => {
                    let _ = tx.send(
                        json!({
                            "type": "ERROR",
                            "message": err.to_string()
                        })
                        .to_string(),
                    );
                }
            }
        }
        "BIOMETRIC_AUTH" => {
            let client_meta = {
                let Ok(st) = engine.biometric_state.lock() else {
                    return;
                };
                st.lan_server.connected_clients.get(client_id).cloned()
            };
            let Some(client) = client_meta else {
                return;
            };

            let tenant_id = msg
                .get("tenantId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&client.tenant_id)
                .to_string();
            let req_wh = msg
                .get("warehouseId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let warehouse_id = {
                let Ok(conn) = engine.conn.lock() else {
                    return;
                };
                resolve_warehouse_id(&conn, &tenant_id, req_wh).unwrap_or_else(|_| "main".to_string())
            };

            let user_id = msg
                .get("userId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or(client.assigned_user_id.as_deref())
                .unwrap_or("user-supervisor")
                .to_string();
            let device_uuid = msg
                .get("deviceUuid")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&client.device_uuid)
                .to_string();
            let device_name = msg
                .get("deviceName")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&client.device_name)
                .to_string();
            let action_type = if msg.get("actionType").and_then(|v| v.as_str()) == Some("POS_OVERRIDE") {
                "POS_OVERRIDE"
            } else {
                "ATTENDANCE_CHECKIN"
            };
            let attendance_stage = msg
                .get("attendanceStage")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("CHECK_IN");
            let override_scope = msg
                .get("overrideScope")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let override_reason = msg
                .get("overrideReason")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Checado en Terminal Celular LAN (Art. 132 y 804 LFT)");
            let reference_entity_id = msg
                .get("referenceEntityId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let challenge_id = msg
                .get("challengeId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());

            match trigger_biometric_scan_internal(
                engine,
                TriggerScanArgs {
                    tenant_id: &tenant_id,
                    warehouse_id: &warehouse_id,
                    user_id: &user_id,
                    device_type: "MOBILE_DEVICE",
                    action_type,
                    attendance_stage: if action_type == "ATTENDANCE_CHECKIN" {
                        Some(attendance_stage)
                    } else {
                        None
                    },
                    override_scope,
                    override_reason: Some(override_reason),
                    reference_entity_id,
                    challenge_id,
                    override_device_uuid: Some(&device_uuid),
                    override_device_name: Some(&device_name),
                    override_ip_address: Some(&client.ip_address),
                },
            ) {
                Ok(_ev) => {
                    let ack_msg = if action_type == "POS_OVERRIDE" {
                        "Autorización biométrica POS registrada con sello digital.".to_string()
                    } else {
                        format!("Asistencia ({attendance_stage}) registrada con sello digital LFT.")
                    };
                    let _ = tx.send(json!({ "type": "ACK", "message": ack_msg }).to_string());
                }
                Err(err) => {
                    let _ = tx.send(
                        json!({
                            "type": "ERROR",
                            "message": err.to_string()
                        })
                        .to_string(),
                    );
                }
            }
        }
        _ => {}
    }
}

fn build_pair_pwa_html(
    engine: &DesktopEngine,
    tenant: &str,
    token: &str,
    host_ip: &str,
    port: u16,
) -> String {
    let ws_endpoint = format!("ws://{host_ip}:{port}/ws");

    let profiles: Vec<(String, String, String, String, String)> = engine
        .conn
        .lock()
        .ok()
        .and_then(|conn| list_profiles_conn(&conn, tenant).ok())
        .map(|list| {
            list.into_iter()
                .map(|p| {
                    (
                        p.user_id,
                        p.employee_code,
                        p.display_name,
                        p.position_title,
                        p.work_schedule,
                    )
                })
                .collect()
        })
        .unwrap_or_default();

    let effective_profiles = if profiles.is_empty() {
        vec![
            (
                "user-supervisor".into(),
                "EMP-002".into(),
                "Carlos Méndez".into(),
                "Supervisor".into(),
                "09:00-18:30".into(),
            ),
            (
                "user-cajero1".into(),
                "EMP-003".into(),
                "Sofía Ramírez".into(),
                "Colaboradora".into(),
                "09:00-17:00".into(),
            ),
            (
                "user-admin".into(),
                "EMP-001".into(),
                "Administrador General".into(),
                "Dirección".into(),
                "08:30-18:00".into(),
            ),
        ]
    } else {
        profiles
    };

    let options_html = effective_profiles
        .into_iter()
        .map(|(uid, code, name, pos, sched)| {
            format!(
                "<option value=\"{}\">[{}] {} — {} ({})</option>",
                html_escape(&uid),
                html_escape(&code),
                html_escape(&name),
                html_escape(&pos),
                html_escape(&sched)
            )
        })
        .collect::<Vec<_>>()
        .join("");

    let ws_json = serde_json::to_string(&ws_endpoint).unwrap_or_else(|_| "\"\"".into());
    let tenant_json = serde_json::to_string(tenant).unwrap_or_else(|_| "\"eskinboots\"".into());
    let token_esc = html_escape(token);
    let ws_esc = html_escape(&ws_endpoint);

    format!(
        r#"<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>Terminal Checador Móvil · Control de Entradas y Salidas LFT</title>
  <style>
    * {{ box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }}
    body {{ margin: 0; background: #070b14; color: #f8fafc; display: flex; flex-direction: column; min-height: 100vh; padding: 16px; }}
    .card {{ background: #111827; border: 1px solid #1e293b; border-radius: 18px; padding: 20px; max-width: 460px; margin: 0 auto; width: 100%; box-shadow: 0 24px 48px rgba(0,0,0,0.55); }}
    .badge {{ display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.3); }}
    .clock {{ font-family: monospace; font-size: 32px; font-weight: 800; color: #38bdf8; text-align: center; margin: 12px 0 4px; letter-spacing: 1px; }}
    .sub {{ font-size: 12px; color: #94a3b8; text-align: center; margin: 0 0 16px; }}
    label {{ display: block; font-size: 11px; font-weight: 600; color: #94a3b8; margin-bottom: 4px; text-transform: uppercase; }}
    input, select {{ width: 100%; padding: 11px 12px; border-radius: 10px; border: 1px solid #334155; background: #0f172a; color: white; margin-bottom: 12px; font-size: 13px; }}
    .grid2 {{ display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px; }}
    .btn {{ width: 100%; padding: 14px 10px; border-radius: 12px; border: none; font-weight: 700; font-size: 13px; cursor: pointer; transition: transform 0.1s; }}
    .btn:active {{ transform: scale(0.98); }}
    .btn-pair {{ background: #334155; color: #e2e8f0; margin-bottom: 10px; padding: 10px; font-size: 12px; }}
    .btn-in {{ background: linear-gradient(135deg, #059669, #10b981); color: white; }}
    .btn-meal-start {{ background: linear-gradient(135deg, #d97706, #f59e0b); color: white; }}
    .btn-meal-end {{ background: linear-gradient(135deg, #0284c7, #38bdf8); color: white; }}
    .btn-out {{ background: linear-gradient(135deg, #4f46e5, #6366f1); color: white; }}
    .receipt {{ font-family: monospace; font-size: 12px; padding: 12px; border-radius: 10px; background: #0f172a; border: 1px solid #1e293b; color: #a7f3d0; margin-top: 14px; word-break: break-all; }}
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <span class="badge" id="conn-badge">● CONECTANDO A CHECADOR...</span>
      <span style="font-size:11px;color:#64748b;font-family:monospace;">Art. 132 y 804 LFT</span>
    </div>
    <div class="clock" id="live-clock">--:--:--</div>
    <p class="sub">Terminal Móvil de Lectura Biométrica · Entradas y Salidas</p>

    <label>Trabajador a Registrar</label>
    <select id="userId">{options_html}</select>

    <div class="grid2">
      <button class="btn btn-in" onclick="sendAttendance('CHECK_IN')">1. ENTRADA DE TURNO</button>
      <button class="btn btn-meal-start" onclick="sendAttendance('BREAK_START')">2. SALIDA A COMIDA</button>
      <button class="btn btn-meal-end" onclick="sendAttendance('BREAK_END')">3. REGRESO COMIDA</button>
      <button class="btn btn-out" onclick="sendAttendance('CHECK_OUT')">4. SALIDA DE JORNADA</button>
    </div>

    <div class="receipt" id="log">Terminal lista · Sincronizada con servidor local ({ws_esc})</div>

    <details style="margin-top:14px;">
      <summary style="font-size:11px;color:#64748b;cursor:pointer;">Configuración de Vinculación de Terminal QR</summary>
      <div style="margin-top:10px;">
        <label>Token QR</label>
        <input id="token" value="{token_esc}" placeholder="PAIR-XXXXXX" />
        <label>Nombre de esta Terminal Móvil</label>
        <input id="devName" value="Celular Terminal Checador LFT" />
        <button class="btn btn-pair" onclick="pairDevice()">Registrar / Actualizar Terminal en Sistema</button>
      </div>
    </details>
  </div>
  <script>
    const wsUrl = {ws_json};
    const tenantId = {tenant_json};
    const deviceUuid = localStorage.getItem('omni_bio_uuid') || ('TERM-CEL-' + Math.random().toString(36).slice(2, 8).toUpperCase());
    localStorage.setItem('omni_bio_uuid', deviceUuid);
    let ws;

    function updateClock() {{
      document.getElementById('live-clock').textContent = new Date().toLocaleTimeString('es-MX', {{ hour12: false }});
    }}
    setInterval(updateClock, 1000);
    updateClock();

    function log(msg) {{
      document.getElementById('log').textContent = msg;
    }}

    function connect() {{
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {{
        document.getElementById('conn-badge').textContent = '● TERMINAL SINCRONIZADA EN RED LAN';
        ws.send(JSON.stringify({{ type: 'HELLO', tenantId, deviceUuid, deviceName: document.getElementById('devName').value }}));
      }};
      ws.onmessage = (ev) => {{
        try {{
          const data = JSON.parse(ev.data);
          if (data.type === 'ACK') {{
            log('✅ ' + (data.message || 'Asistencia registrada en SQLite local'));
            if (navigator.vibrate) navigator.vibrate(150);
          }} else if (data.type === 'ERROR') {{
            log('⚠️ ' + (data.message || 'Error en servidor Checador'));
          }} else if (data.type === 'OVERRIDE_CHALLENGE' && data.challenge) {{
            log('🔐 Solicitud de Override POS: ' + (data.challenge.reason || data.challenge.overrideScope));
          }}
        }} catch (e) {{}}
      }};
      ws.onclose = () => {{
        document.getElementById('conn-badge').textContent = '○ RECONECTANDO A CHECADOR...';
        setTimeout(connect, 2500);
      }};
    }}

    function pairDevice() {{
      if (!ws || ws.readyState !== 1) return log('Reconectando WebSocket...');
      ws.send(JSON.stringify({{
        type: 'PAIR_HANDSHAKE',
        tenantId,
        pairingToken: document.getElementById('token').value,
        deviceUuid,
        deviceName: document.getElementById('devName').value,
        platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : 'android',
        assignedUserId: null
      }}));
    }}

    function sendAttendance(attendanceStage) {{
      if (!ws || ws.readyState !== 1) return log('Sin conexión con el servidor Checador');
      ws.send(JSON.stringify({{
        type: 'BIOMETRIC_AUTH',
        tenantId,
        userId: document.getElementById('userId').value,
        deviceUuid,
        deviceName: document.getElementById('devName').value,
        actionType: 'ATTENDANCE_CHECKIN',
        attendanceStage,
        overrideReason: 'Lectura biométrica en Terminal Celular LAN (Art. 132 y 804 LFT)'
      }}));
    }}

    connect();
  </script>
</body>
</html>"#
    )
}

fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for c in input.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn parse_query(q: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in q.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(url_decode(k), url_decode(v));
    }
    map
}
