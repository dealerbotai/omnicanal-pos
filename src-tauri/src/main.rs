#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![allow(non_snake_case)]

mod m8_assistant;
mod m8_channels;
mod m8_platform;
mod m8_system;

use omnicanal_desktop_core::auth::{self, AuthUserInput, LoginParams};
use omnicanal_desktop_core::{
    biometric, hr, labels, laundry, production, tannery, technical_sheets, DesktopEngine,
};
use omnicanal_desktop_core::codi::{
    self, CodiChargeLookupInput, ConfirmCodiSaleInput, ConfirmLaundryOrderPaymentInput,
    CreateCodiChargeInput, SaveCodiConfigInput,
};
use omnicanal_desktop_core::customers::{
    self, GetCustomerByIdParams, ListCustomersParams, SaveCreditConfigParams, SaveCustomerParams,
};
use omnicanal_desktop_core::direct_print::{
    self, KickCashDrawerDirectParams, PrintLabelsBatchDirectParams, PrintSaleReceiptDirectParams,
};
use omnicanal_desktop_core::inventory::{
    self, AdjustInventoryParams, GetInventoryBySkuParams, ListByWarehouseParams,
};
use omnicanal_desktop_core::licenses::{self, SaveTenantLicenseInput};
use omnicanal_desktop_core::products::{
    self, GetProductByIdParams, ListProductsParams, SaveLabelParams, SetBarcodeParams,
    SyncBucketImagesParams, ToggleClearanceParams, VariantRemoveParams, VariantSaveParams,
    VariantsListParams,
};
use omnicanal_desktop_core::purchases::{
    self, GetPurchaseByIdParams, ListPurchasesParams, SavePurchaseParams,
};
use omnicanal_desktop_core::sales::{
    self, CreateSaleInput, GetSaleByIdParams, ListRecentSalesParams, ListSalesParams,
    RegisterCreditPaymentParams, SalesSummaryParams, VoidSaleParams,
};
use omnicanal_desktop_core::sessions::{
    self, CloseSessionParams, GetOpenSessionParams, ListSessionsParams, OpenSessionParams,
    SessionDetailParams,
};
use omnicanal_desktop_core::suppliers::{
    self, GetSupplierByIdParams, ListSuppliersParams, SaveSupplierParams,
};
use omnicanal_desktop_core::sync_client::{self, SaveSyncBridgeConfigInput};
use omnicanal_desktop_core::system;
use omnicanal_desktop_core::transfers::{
    self, CreateTransferParams, ListTransfersParams, TransferActionParams,
};
use omnicanal_desktop_core::warehouses::{self, ListWarehousesParams, SaveWarehouseParams};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager, State, WebviewWindow};

type EngineState<'a> = State<'a, Arc<DesktopEngine>>;

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, String> {
    let val = params.unwrap_or_else(|| json!({}));
    serde_json::from_value::<T>(val).map_err(|e| format!("Parámetros inválidos: {e}"))
}

fn extract_str(params: &Option<Value>, key: &str) -> Option<String> {
    params
        .as_ref()
        .and_then(|v| v.get(key))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn spawn_bg_sync(engine: &Arc<DesktopEngine>, force_full: bool) {
    if let Ok(Some(sess)) = auth::get_session(engine) {
        if sess.tenant_id != "system" {
            let eng = Arc::clone(engine);
            let tid = sess.tenant_id;
            tauri::async_runtime::spawn(async move {
                let _ = sync_client::run_sync_internal(&eng, Some(&tid), force_full).await;
            });
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowStateInfo {
    is_maximized: bool,
    is_full_screen: bool,
    is_mac: bool,
}

fn build_window_state(win: &WebviewWindow) -> WindowStateInfo {
    WindowStateInfo {
        is_maximized: win.is_maximized().unwrap_or(false),
        is_full_screen: win.is_fullscreen().unwrap_or(false),
        is_mac: cfg!(target_os = "macos"),
    }
}

// ----------------------------------------------------------------------------
// Window Controls & OwnServer
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_window_state(window: WebviewWindow) -> WindowStateInfo {
    build_window_state(&window)
}

#[tauri::command]
fn pos_window_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(err_str)
}

#[tauri::command]
fn pos_window_toggleMaximize(window: WebviewWindow) -> Result<WindowStateInfo, String> {
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(err_str)?;
    } else if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(err_str)?;
    } else {
        window.maximize().map_err(err_str)?;
    }
    Ok(build_window_state(&window))
}

#[tauri::command]
fn pos_window_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(err_str)
}

#[tauri::command]
fn pos_window_startDragging(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(err_str)
}

#[tauri::command]
fn pos_ownServer_getConfig(
    engine: EngineState<'_>,
) -> Result<sync_client::OwnServerConfigInfo, String> {
    sync_client::get_own_server_urls(&engine).map_err(err_str)
}

// ----------------------------------------------------------------------------
// Auth & Users (M5)
// ----------------------------------------------------------------------------

#[tauri::command]
async fn pos_auth_login(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<auth::AuthSession, String> {
    let input: LoginParams = parse_params(params)?;
    let sess = auth::login_local(&engine, &input).map_err(err_str)?;
    if sess.tenant_id != "system" {
        let eng = Arc::clone(&engine);
        let tid = sess.tenant_id.clone();
        tauri::async_runtime::spawn(async move {
            let _ = sync_client::run_sync_internal(&eng, Some(&tid), true).await;
        });
    }
    Ok(sess)
}

#[tauri::command]
fn pos_auth_logout(engine: EngineState<'_>) -> Result<Value, String> {
    auth::logout(&engine).map_err(err_str)?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
fn pos_auth_session(engine: EngineState<'_>) -> Result<Option<auth::AuthSession>, String> {
    auth::get_session(&engine).map_err(err_str)
}

#[tauri::command]
fn pos_auth_users_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<auth::UserAccountRow>, String> {
    let tid = extract_str(&params, "tenantId");
    auth::list_users(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
async fn pos_auth_users_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<auth::UserAccountRow>, String> {
    let input: AuthUserInput = parse_params(params)?;
    let saved = auth::save_user(&engine, &input).map_err(err_str)?;
    if let Some(ref tid) = input.tenant_id {
        if tid != "system" {
            let eng = Arc::clone(&engine);
            let tid_c = tid.clone();
            tauri::async_runtime::spawn(async move {
                let _ = sync_client::run_sync_internal(&eng, Some(&tid_c), false).await;
            });
        }
    }
    Ok(saved)
}

// ----------------------------------------------------------------------------
// System (M5; file dialogs pendientes en Ola M8)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_system_getTenantContext(
    engine: EngineState<'_>,
) -> Result<system::TenantContextResult, String> {
    system::get_tenant_context(&engine).map_err(err_str)
}

#[tauri::command]
fn pos_system_health() -> system::SystemHealthResult {
    system::health()
}

#[tauri::command]
fn pos_system_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<system::SystemHomeStats, String> {
    let tid = extract_str(&params, "tenantId");
    system::get_stats(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
fn pos_system_getCompanyConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<system::CompanyDynamicConfig, String> {
    let tid = extract_str(&params, "tenantId");
    system::get_company_config(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
fn pos_system_saveCompanyConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<system::CompanyDynamicConfig, String> {
    let patch = params.unwrap_or_else(|| json!({}));
    system::save_company_config(&engine, patch).map_err(err_str)
}

// ----------------------------------------------------------------------------
// Licenses & Sync & DirectPrint (M5)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_licenses_list(engine: EngineState<'_>) -> Result<Vec<licenses::TenantLicenseInfo>, String> {
    licenses::list_licenses(&engine).map_err(err_str)
}

#[tauri::command]
async fn pos_licenses_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<licenses::TenantLicenseInfo, String> {
    let input: SaveTenantLicenseInput = parse_params(params)?;
    let saved = licenses::save_license(&engine, &input).map_err(err_str)?;
    let eng = Arc::clone(&engine);
    let tid = saved.id.clone();
    tauri::async_runtime::spawn(async move {
        let _ = sync_client::run_sync_internal(&eng, Some(&tid), true).await;
    });
    Ok(saved)
}

#[tauri::command]
fn pos_licenses_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let tid = extract_str(&params, "tenantId")
        .ok_or_else(|| "tenantId es requerido".to_string())?;
    let ok = licenses::delete_license(&engine, &tid).map_err(err_str)?;
    Ok(json!({ "ok": ok }))
}

#[tauri::command]
async fn pos_licenses_testSupabase(engine: EngineState<'_>) -> Result<Value, String> {
    auth::require_permission(&engine, "licenses.view").map_err(err_str)?;
    let test = sync_client::test_bridge_connection(&engine, None)
        .await
        .map_err(err_str)?;
    Ok(json!({
        "ok": test.ok,
        "status": if test.ok { "connected" } else { "offline" },
        "projectRef": test.url,
        "message": test.message,
        "latencyMs": test.latency_ms
    }))
}

#[tauri::command]
async fn pos_licenses_syncSupabase(engine: EngineState<'_>) -> Result<Value, String> {
    auth::require_permission(&engine, "licenses.manage").map_err(err_str)?;
    let res = sync_client::run_sync_internal(&engine, Some("eskinboots"), false)
        .await
        .map_err(err_str)?;
    Ok(json!({
        "ok": res.cloud.ok,
        "syncedCount": res.processed + res.pulled,
        "message": res.cloud.message
    }))
}

#[tauri::command]
fn pos_sync_queueSize(engine: EngineState<'_>, params: Option<Value>) -> Result<i64, String> {
    let tid = extract_str(&params, "tenantId");
    sync_client::queue_size(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
async fn pos_sync_getStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sync_client::SyncStatusResult, String> {
    let tid = extract_str(&params, "tenantId");
    sync_client::get_status(&engine, tid.as_deref())
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn pos_sync_runNow(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sync_client::SyncRunResult, String> {
    let tid = extract_str(&params, "tenantId");
    let force_full = params
        .as_ref()
        .and_then(|v| v.get("forceFull"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    sync_client::run_sync_now(&engine, tid.as_deref(), force_full)
        .await
        .map_err(err_str)
}

#[tauri::command]
fn pos_sync_getBridgeConfig(
    engine: EngineState<'_>,
) -> Result<sync_client::SyncBridgeConfigInfo, String> {
    sync_client::get_bridge_config(&engine).map_err(err_str)
}

#[tauri::command]
fn pos_sync_saveBridgeConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sync_client::SyncBridgeConfigInfo, String> {
    let input: SaveSyncBridgeConfigInput = parse_params(params)?;
    sync_client::save_bridge_config(&engine, &input).map_err(err_str)
}

#[tauri::command]
async fn pos_sync_testBridgeConnection(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sync_client::SyncBridgeTestResult, String> {
    let url = extract_str(&params, "url");
    sync_client::test_bridge_connection(&engine, url)
        .await
        .map_err(err_str)
}

#[tauri::command]
fn pos_directPrint_listPrinters(
    engine: EngineState<'_>,
) -> Result<direct_print::DirectPrintStatusResult, String> {
    direct_print::list_printers(&engine).map_err(err_str)
}

#[tauri::command]
fn pos_directPrint_printSaleReceipt(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<direct_print::DirectPrintJobResult, String> {
    let input: PrintSaleReceiptDirectParams = parse_params(params)?;
    direct_print::print_sale_receipt(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_directPrint_printLabelsBatch(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<direct_print::DirectPrintJobResult, String> {
    let input: PrintLabelsBatchDirectParams = parse_params(params)?;
    direct_print::print_labels_batch(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_directPrint_kickCashDrawer(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<direct_print::DirectPrintJobResult, String> {
    let input: KickCashDrawerDirectParams = parse_params(params)?;
    direct_print::kick_cash_drawer(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// M6 — Inventory
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_inventory_listByWarehouse(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<inventory::InventoryStockRow>, String> {
    let input: ListByWarehouseParams = parse_params(params)?;
    inventory::list_by_warehouse(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_inventory_getBySku(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<inventory::InventorySkuRow>, String> {
    let input: GetInventoryBySkuParams = parse_params(params)?;
    inventory::get_by_sku(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_inventory_adjust(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<inventory::InventoryAdjustResult, String> {
    let input: AdjustInventoryParams = parse_params(params)?;
    let res = inventory::adjust(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

// ----------------------------------------------------------------------------
// M6 — Products & Variants
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_products_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<products::CatalogProductRow>, String> {
    let input: ListProductsParams = parse_params(params)?;
    products::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_products_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<products::CatalogProductRow>, String> {
    let input: GetProductByIdParams = parse_params(params)?;
    products::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_products_updateDetails(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<products::UpdateProductDetailsResult, String> {
    let raw = params.unwrap_or_else(|| json!({}));
    let res = products::update_details(&engine, &raw).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_syncBucketImages(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<products::SyncBucketImagesResult, String> {
    let input: SyncBucketImagesParams = parse_params(params)?;
    let res = products::sync_bucket_images(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_variants_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<products::ProductVariantRow>, String> {
    let input: VariantsListParams = parse_params(params)?;
    products::variants_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_products_variants_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<String, String> {
    let input: VariantSaveParams = parse_params(params)?;
    let res = products::variant_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_variants_remove(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<products::RemoveVariantResult, String> {
    let input: VariantRemoveParams = parse_params(params)?;
    let res = products::variant_remove(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_setBarcode(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<products::SetBarcodeResult, String> {
    let input: SetBarcodeParams = parse_params(params)?;
    let res = products::set_barcode(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_saveLabel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<products::SaveProductLabelResult, String> {
    let input: SaveLabelParams = parse_params(params)?;
    let res = products::save_label(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_products_toggleClearance(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<products::CatalogProductRow>, String> {
    let input: ToggleClearanceParams = parse_params(params)?;
    let res = products::toggle_clearance(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

// ----------------------------------------------------------------------------
// M6 — Warehouses & Transfers
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_warehouses_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<warehouses::WarehouseRow>, String> {
    let input: ListWarehousesParams = parse_params(params)?;
    warehouses::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_warehouses_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<warehouses::WarehouseRow, String> {
    let input: SaveWarehouseParams = parse_params(params)?;
    let res = warehouses::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_transfers_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<transfers::StockTransferRow>, String> {
    let input: ListTransfersParams = parse_params(params)?;
    transfers::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_transfers_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<transfers::StockTransferRow, String> {
    let input: CreateTransferParams = parse_params(params)?;
    let res = transfers::create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_transfers_receive(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<transfers::StockTransferRow, String> {
    let input: TransferActionParams = parse_params(params)?;
    let res = transfers::receive(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_transfers_cancel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<transfers::StockTransferRow, String> {
    let input: TransferActionParams = parse_params(params)?;
    let res = transfers::cancel(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

// ----------------------------------------------------------------------------
// M6 — Sessions (Caja)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_sessions_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<sessions::PosCashSessionRow>, String> {
    let input: ListSessionsParams = parse_params(params)?;
    sessions::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sessions_getOpen(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<sessions::PosCashSessionRow>, String> {
    let input: GetOpenSessionParams = parse_params(params)?;
    sessions::get_open(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sessions_open(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sessions::PosCashSessionDetail, String> {
    let input: OpenSessionParams = parse_params(params)?;
    let res = sessions::open(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_sessions_close(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sessions::PosCashSessionDetail, String> {
    let input: CloseSessionParams = parse_params(params)?;
    let res = sessions::close(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_sessions_detail(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<sessions::PosCashSessionDetail>, String> {
    let input: SessionDetailParams = parse_params(params)?;
    sessions::detail(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// M6 — Sales & Credit
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_sales_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sales::CreatedSaleResult, String> {
    let input: CreateSaleInput = parse_params(params)?;
    let res = sales::create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_sales_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<sales::SaleDetail>, String> {
    let input: GetSaleByIdParams = parse_params(params)?;
    sales::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sales_listRecent(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<sales::SaleSummaryRow>, String> {
    let input: ListRecentSalesParams = parse_params(params)?;
    sales::list_recent(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sales_void(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sales::VoidSaleResult, String> {
    let input: VoidSaleParams = parse_params(params)?;
    let res = sales::void_sale(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_sales_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<sales::SaleSummaryRow>, String> {
    let input: ListSalesParams = parse_params(params)?;
    sales::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sales_summary(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sales::SalesSummaryResult, String> {
    let input: SalesSummaryParams = parse_params(params)?;
    sales::summary(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_sales_payCredit(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<sales::SaleDetail>, String> {
    let input: RegisterCreditPaymentParams = parse_params(params)?;
    let res = sales::pay_credit(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

// ----------------------------------------------------------------------------
// M6 — Customers & Suppliers & Purchases
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_customers_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<customers::CustomerRow>, String> {
    let input: ListCustomersParams = parse_params(params)?;
    customers::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_customers_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<customers::CustomerDetail>, String> {
    let input: GetCustomerByIdParams = parse_params(params)?;
    customers::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_customers_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<customers::CustomerDetail, String> {
    let input: SaveCustomerParams = parse_params(params)?;
    let res = customers::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_customers_remove(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let input: GetCustomerByIdParams = parse_params(params)?;
    let res = customers::remove(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_customers_getCreditConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<customers::CustomerCreditConfigDto, String> {
    let tid = extract_str(&params, "tenantId");
    customers::get_credit_config(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
fn pos_customers_saveCreditConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<customers::CustomerCreditConfigDto, String> {
    let input: SaveCreditConfigParams = parse_params(params)?;
    let res = customers::save_credit_config(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_suppliers_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<suppliers::SupplierRow>, String> {
    let input: ListSuppliersParams = parse_params(params)?;
    suppliers::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_suppliers_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<suppliers::SupplierRow>, String> {
    let input: GetSupplierByIdParams = parse_params(params)?;
    suppliers::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_suppliers_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<suppliers::SupplierRow, String> {
    let input: SaveSupplierParams = parse_params(params)?;
    let res = suppliers::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_suppliers_remove(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Value, String> {
    let input: GetSupplierByIdParams = parse_params(params)?;
    let res = suppliers::remove(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_purchases_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<purchases::PurchaseOrderRow>, String> {
    let input: ListPurchasesParams = parse_params(params)?;
    purchases::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_purchases_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<purchases::PurchaseOrderDetail>, String> {
    let input: GetPurchaseByIdParams = parse_params(params)?;
    purchases::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_purchases_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<purchases::PurchaseOrderDetail, String> {
    let input: SavePurchaseParams = parse_params(params)?;
    let res = purchases::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_purchases_receive(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<purchases::PurchaseOrderDetail, String> {
    let input: GetPurchaseByIdParams = parse_params(params)?;
    let res = purchases::receive(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_purchases_cancel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<purchases::PurchaseOrderDetail, String> {
    let input: GetPurchaseByIdParams = parse_params(params)?;
    let res = purchases::cancel(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

// ----------------------------------------------------------------------------
// M6 — CobroDirecto (CoDi vía pey)
// ----------------------------------------------------------------------------

#[tauri::command]
async fn pos_codi_createCharge(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiChargeDto, String> {
    let input: CreateCodiChargeInput = parse_params(params)?;
    let res = codi::create_charge(&engine, &input).await.map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
async fn pos_codi_getChargeStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiChargeDto, String> {
    let input: CodiChargeLookupInput = parse_params(params)?;
    codi::get_charge_status(&engine, &input).await.map_err(err_str)
}

#[tauri::command]
async fn pos_codi_simulatePayment(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiChargeDto, String> {
    let input: CodiChargeLookupInput = parse_params(params)?;
    let res = codi::simulate_payment(&engine, &input).await.map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_codi_confirmSale(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<sales::CreatedSaleResult, String> {
    let input: ConfirmCodiSaleInput = parse_params(params)?;
    let res = codi::confirm_sale(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_codi_confirmLaundryOrder(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::LaundryOrderDto, String> {
    let input: ConfirmLaundryOrderPaymentInput = parse_params(params)?;
    let res = codi::confirm_laundry_order(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_codi_getConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiConfigInfo, String> {
    let tid = extract_str(&params, "tenantId");
    codi::get_config(&engine, tid.as_deref()).map_err(err_str)
}

#[tauri::command]
fn pos_codi_saveConfig(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiConfigInfo, String> {
    let input: SaveCodiConfigInput = parse_params(params)?;
    codi::save_config(&engine, &input).map_err(err_str)
}

#[tauri::command]
async fn pos_codi_testConnection(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<codi::CodiConnectionTestResult, String> {
    let tid = extract_str(&params, "tenantId");
    codi::test_connection(&engine, tid.as_deref())
        .await
        .map_err(err_str)
}

// ----------------------------------------------------------------------------
// M7 — Tannery (Tenería ±5%) & Labels (Etiquetas QDF)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_tannery_chemicals_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<tannery::TanneryChemicalRow>, String> {
    let input: tannery::TanneryTenantParams = parse_params(params)?;
    tannery::chemicals_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_tannery_chemicals_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryChemicalRow, String> {
    let input: tannery::SaveTanneryChemicalInput = parse_params(params)?;
    let res = tannery::chemical_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_recipes_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<tannery::TanneryRecipeRow>, String> {
    let input: tannery::TanneryTenantParams = parse_params(params)?;
    tannery::recipes_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_tannery_recipes_get(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<tannery::TanneryRecipeRow>, String> {
    let input: tannery::TanneryIdParams = parse_params(params)?;
    tannery::recipe_get(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_tannery_recipes_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryRecipeRow, String> {
    let input: tannery::SaveTanneryRecipeInput = parse_params(params)?;
    let res = tannery::recipe_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_batches_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<tannery::TanneryBatchRow>, String> {
    let input: tannery::ListTanneryBatchesParams = parse_params(params)?;
    tannery::batches_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_tannery_batches_get(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<tannery::TanneryBatchRow>, String> {
    let input: tannery::TanneryIdParams = parse_params(params)?;
    tannery::batch_get(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_tannery_batches_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryBatchRow, String> {
    let input: tannery::CreateTanneryBatchInput = parse_params(params)?;
    let res = tannery::batch_create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_batches_recordConsumptions(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryBatchRow, String> {
    let input: tannery::RecordTanneryConsumptionsInput = parse_params(params)?;
    let res = tannery::batch_record_consumptions(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_batches_approveVariance(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryBatchRow, String> {
    let input: tannery::ApproveTanneryVarianceParams = parse_params(params)?;
    let res = tannery::batch_approve_variance(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_batches_recordOutput(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryBatchRow, String> {
    let input: tannery::RecordTanneryOutputInput = parse_params(params)?;
    let res = tannery::batch_record_output(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_tannery_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<tannery::TanneryStatsSummary, String> {
    let input: tannery::TanneryTenantParams = parse_params(params)?;
    tannery::stats(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_labels_templates_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<labels::LabelTemplateRecord>, String> {
    let input: labels::LabelsTenantParams = parse_params(params)?;
    labels::templates_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_labels_templates_get(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<labels::LabelTemplateRecord>, String> {
    let input: labels::LabelTemplateIdParams = parse_params(params)?;
    labels::template_get(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_labels_templates_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<labels::LabelTemplateRecord, String> {
    let input: labels::SaveLabelTemplateParams = parse_params(params)?;
    let res = labels::template_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_labels_templates_remove(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<labels::LabelTemplateRemoveResult, String> {
    let input: labels::LabelTemplateIdParams = parse_params(params)?;
    let res = labels::template_remove(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_labels_templates_importQdf(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<labels::QdfImportResult, String> {
    let input: labels::ImportQdfParams = parse_params(params)?;
    let res = labels::import_qdf(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_labels_query_execute(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<labels::DynamicLabelQueryResultRow>, String> {
    let input: labels::ExecuteLabelQueryParams = parse_params(params)?;
    labels::execute_query(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// M7 — HR & Biometric (RR.HH. LFT & Checador USB / WebSocket LAN)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_hr_departments_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<hr::HrDepartmentRow>, String> {
    let input: hr::HrTenantParams = parse_params(params)?;
    hr::departments_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_hr_departments_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrDepartmentRow, String> {
    let input: hr::SaveHrDepartmentParams = parse_params(params)?;
    let res = hr::department_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_departments_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrOkResult, String> {
    let input: hr::HrEntityIdParams = parse_params(params)?;
    let res = hr::department_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_employees_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<hr::HrEmployeeRow>, String> {
    let input: hr::ListHrEmployeesParams = parse_params(params)?;
    hr::employees_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_hr_employees_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<hr::HrEmployeeRow>, String> {
    let input: hr::HrEntityIdParams = parse_params(params)?;
    hr::employee_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_hr_employees_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrEmployeeRow, String> {
    let input: hr::SaveHrEmployeeParams = parse_params(params)?;
    let force_full = input.create_system_user.unwrap_or(false);
    let res = hr::employee_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, force_full);
    Ok(res)
}

#[tauri::command]
fn pos_hr_employees_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrOkResult, String> {
    let input: hr::HrEntityIdParams = parse_params(params)?;
    let res = hr::employee_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_incidents_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<hr::HrIncidentRow>, String> {
    let input: hr::ListHrIncidentsParams = parse_params(params)?;
    hr::incidents_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_hr_incidents_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrIncidentRow, String> {
    let input: hr::SaveHrIncidentParams = parse_params(params)?;
    let res = hr::incident_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_incidents_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrOkResult, String> {
    let input: hr::HrEntityIdParams = parse_params(params)?;
    let res = hr::incident_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_payrolls_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<hr::HrPayrollRow>, String> {
    let input: hr::HrTenantParams = parse_params(params)?;
    hr::payrolls_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_hr_payrolls_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrPayrollRow, String> {
    let input: hr::SaveHrPayrollParams = parse_params(params)?;
    let res = hr::payroll_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_payrolls_updateStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrPayrollRow, String> {
    let input: hr::UpdateHrPayrollStatusParams = parse_params(params)?;
    let res = hr::payroll_update_status(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_hr_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<hr::HrStatsSummary, String> {
    let input: hr::HrTenantParams = parse_params(params)?;
    hr::stats(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_status(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricHardwareStatus, String> {
    let input: biometric::BiometricTenantParams = parse_params(params)?;
    biometric::status(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_profiles_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<biometric::BiometricProfileRow>, String> {
    let input: biometric::BiometricTenantParams = parse_params(params)?;
    biometric::profiles_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_profiles_enroll(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricProfileRow, String> {
    let input: biometric::EnrollBiometricProfileParams = parse_params(params)?;
    let res = biometric::profile_enroll(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_biometric_profiles_toggle(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricProfileRow, String> {
    let input: biometric::ToggleBiometricProfileParams = parse_params(params)?;
    let res = biometric::profile_toggle(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_biometric_devices_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<biometric::BiometricDeviceRow>, String> {
    let input: biometric::BiometricTenantParams = parse_params(params)?;
    biometric::devices_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_devices_generateQr(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::PairingQrPayload, String> {
    let input: biometric::GeneratePairingQrParams = parse_params(params)?;
    biometric::device_generate_pairing_qr(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_devices_pairConfirm(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricDeviceRow, String> {
    let input: biometric::PairDeviceConfirmParams = parse_params(params)?;
    let res = biometric::device_pair_confirm(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_biometric_devices_revoke(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricOkResult, String> {
    let input: biometric::DeviceRevokeParams = parse_params(params)?;
    let res = biometric::device_revoke(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_biometric_usb_configure(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricHardwareStatus, String> {
    let input: biometric::UsbConfigureParams = parse_params(params)?;
    biometric::usb_configure(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_simulateScan(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricEvent, String> {
    let input: biometric::SimulateScanParams = parse_params(params)?;
    biometric::simulate_scan(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_override_request(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricOverrideChallenge, String> {
    let input: biometric::RequestOverrideParams = parse_params(params)?;
    biometric::request_override(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_override_cancel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricOkResult, String> {
    let input: biometric::CancelOverrideParams = parse_params(params)?;
    biometric::cancel_override(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_attendance_check(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricEvent, String> {
    let input: biometric::AttendanceCheckParams = parse_params(params)?;
    let res = biometric::attendance_check(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_biometric_logs_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<biometric::BiometricLogRow>, String> {
    let input: biometric::ListBiometricLogsParams = parse_params(params)?;
    biometric::logs_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_logs_clear(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::BiometricClearLogsResult, String> {
    let input: biometric::BiometricTenantParams = parse_params(params)?;
    biometric::clear_logs(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_attendance_summary(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<biometric::AttendanceSummaryResult, String> {
    let input: biometric::AttendanceSummaryParams = parse_params(params)?;
    biometric::attendance_summary(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_biometric_openKioskWindow(
    app: tauri::AppHandle,
    engine: EngineState<'_>,
) -> Result<Value, String> {
    auth::require_auth(&engine).map_err(err_str)?;
    if let Some(existing) = app.get_webview_window("checador-kiosk") {
        let _ = existing.unminimize();
        let _ = existing.set_fullscreen(true);
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(json!({ "ok": true }));
    }
    tauri::WebviewWindowBuilder::new(
        &app,
        "checador-kiosk",
        tauri::WebviewUrl::App("index.html#/checador-ventana".into()),
    )
    .title("Checador LFT — Ventana Operativa en Tiempo Real")
    .decorations(false)
    .fullscreen(true)
    .build()
    .map_err(err_str)?;
    Ok(json!({ "ok": true }))
}

// ----------------------------------------------------------------------------
// M7 — Technical Sheets (Fichas Técnicas BOM + Parseo Workbook Excel)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_technicalSheets_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<technical_sheets::TechnicalSheetRow>, String> {
    let input: technical_sheets::ListTechnicalSheetsParams = parse_params(params)?;
    technical_sheets::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_technicalSheets_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<technical_sheets::TechnicalSheetRow>, String> {
    let input: technical_sheets::GetTechnicalSheetByIdParams = parse_params(params)?;
    technical_sheets::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_technicalSheets_getByModel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<technical_sheets::TechnicalSheetRow>, String> {
    let input: technical_sheets::GetTechnicalSheetByModelParams = parse_params(params)?;
    technical_sheets::get_by_model(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_technicalSheets_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<technical_sheets::TechnicalSheetRow, String> {
    let input: technical_sheets::SaveTechnicalSheetInput = parse_params(params)?;
    let res = technical_sheets::save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_technicalSheets_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<technical_sheets::DeleteTechnicalSheetResult, String> {
    let input: technical_sheets::GetTechnicalSheetByIdParams = parse_params(params)?;
    let res = technical_sheets::delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_technicalSheets_explode(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<technical_sheets::MaterialExplosionReport, String> {
    let input: technical_sheets::ExplodeTechnicalSheetParams = parse_params(params)?;
    technical_sheets::explode(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_technicalSheets_parseWorkbook(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<technical_sheets::ParseTechnicalSheetsWorkbookResult, String> {
    let input: technical_sheets::ParseWorkbookParams = parse_params(params)?;
    technical_sheets::parse_workbook(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// M7 — Production (35 operaciones de planta, MRP, CxP, destajos y piochas)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_production_orders_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionOrderRow>, String> {
    let input: production::OrdersListParams = parse_params(params)?;
    production::orders_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_orders_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<production::ProductionOrderDetail>, String> {
    let input: production::IdParams = parse_params(params)?;
    production::order_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_orders_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionOrderDetail, String> {
    let input: production::SaveProductionOrderInput = parse_params(params)?;
    let res = production::order_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_orders_updateStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionOrderDetail, String> {
    let input: production::UpdateOrderStatusParams = parse_params(params)?;
    let res = production::order_update_status(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_orders_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::OkResult, String> {
    let input: production::IdParams = parse_params(params)?;
    let res = production::order_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_schedules_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionScheduleRow>, String> {
    let input: production::SchedulesListParams = parse_params(params)?;
    production::schedules_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_schedules_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<production::ProductionScheduleDetail>, String> {
    let input: production::IdParams = parse_params(params)?;
    production::schedule_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_schedules_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionScheduleDetail, String> {
    let input: production::SaveProductionScheduleInput = parse_params(params)?;
    let res = production::schedule_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_schedules_assignOrders(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionScheduleDetail, String> {
    let input: production::AssignOrdersToScheduleParams = parse_params(params)?;
    let res = production::schedule_assign_orders(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_workOrders_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionWorkOrderRow>, String> {
    let input: production::WorkOrdersListParams = parse_params(params)?;
    production::work_orders_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_cards_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionCardRow>, String> {
    let input: production::CardsListParams = parse_params(params)?;
    production::cards_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_cards_updateStage(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionCardRow, String> {
    let input: production::UpdateCardStageParams = parse_params(params)?;
    let res = production::card_update_stage(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_cards_updateSpecs(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::UpdateCardSpecsResult, String> {
    let input: production::UpdateCardSpecsParams = parse_params(params)?;
    let res = production::card_update_specs(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_cards_markPrinted(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::CardsMarkPrintedResult, String> {
    let input: production::CardsMarkPrintedParams = parse_params(params)?;
    let res = production::cards_mark_printed(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionStatsSummary, String> {
    let input: production::StatsParams = parse_params(params)?;
    production::stats(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materials_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionMaterialRow>, String> {
    let input: production::MaterialsListParams = parse_params(params)?;
    production::materials_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materials_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialRow, String> {
    let input: production::SaveProductionMaterialInput = parse_params(params)?;
    let res = production::material_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_materials_adjust(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialRow, String> {
    let input: production::AdjustMaterialStockParams = parse_params(params)?;
    let res = production::material_adjust(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_materialSuppliers_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionMaterialSupplierRow>, String> {
    let input: production::MaterialSuppliersListParams = parse_params(params)?;
    production::material_suppliers_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materialSuppliers_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialSupplierRow, String> {
    let input: production::SaveProductionMaterialSupplierInput = parse_params(params)?;
    let res = production::material_supplier_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_materialPurchases_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionMaterialPurchaseRow>, String> {
    let input: production::MaterialPurchasesListParams = parse_params(params)?;
    production::material_purchases_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materialPurchases_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialPurchaseRow, String> {
    let input: production::SaveProductionMaterialPurchaseInput = parse_params(params)?;
    let res = production::material_purchase_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_materialPurchases_receive(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialPurchaseRow, String> {
    let input: production::ReceiveMaterialPurchaseParams = parse_params(params)?;
    let res = production::material_purchase_receive(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_materials_requirements(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialRequirementsReport, String> {
    let input: production::MaterialRequirementsParams = parse_params(params)?;
    production::material_requirements(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materialDispatches_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionMaterialDispatchRow>, String> {
    let input: production::MaterialDispatchesListParams = parse_params(params)?;
    production::material_dispatches_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_materialDispatches_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionMaterialDispatchRow, String> {
    let input: production::CreateProductionMaterialDispatchInput = parse_params(params)?;
    let res = production::material_dispatch_create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_supplierInvoices_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionSupplierInvoicesResult, String> {
    let input: production::SupplierInvoicesListParams = parse_params(params)?;
    production::supplier_invoices_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_supplierInvoices_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionSupplierInvoiceRow, String> {
    let input: production::SaveProductionSupplierInvoiceInput = parse_params(params)?;
    let res = production::supplier_invoice_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_supplierInvoices_registerPayment(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionSupplierInvoiceRow, String> {
    let input: production::RegisterSupplierInvoicePaymentParams = parse_params(params)?;
    let res = production::supplier_invoice_register_payment(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_pieceworkRates_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionPieceworkRateRow>, String> {
    let input: production::PieceworkRatesListParams = parse_params(params)?;
    production::piecework_rates_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_pieceworkLogs_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionPieceworkLogRow>, String> {
    let input: production::PieceworkLogsListParams = parse_params(params)?;
    production::piecework_logs_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_departmentProgress_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionDepartmentProgressRow>, String> {
    let input: production::DepartmentProgressListParams = parse_params(params)?;
    production::department_progress_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_piochas_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<production::ProductionPiochaRow>, String> {
    let input: production::PiochasListParams = parse_params(params)?;
    production::piochas_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_production_piochas_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionPiochaRow, String> {
    let input: production::SaveProductionPiochaInput = parse_params(params)?;
    let res = production::piocha_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_production_analytics(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<production::ProductionAnalyticsReport, String> {
    let input: production::AnalyticsParams = parse_params(params)?;
    production::analytics(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// M7 — Laundry (35 operaciones de lavandería, rentas, ciclos y tickets)
// ----------------------------------------------------------------------------

#[tauri::command]
fn pos_laundry_machines_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryMachine>, String> {
    let input: laundry::ListMachinesParams = parse_params(params)?;
    laundry::machines_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_machines_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<laundry::LaundryMachine>, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    laundry::machines_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_machines_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundrySaveResult, String> {
    let input: laundry::SaveMachineParams = parse_params(params)?;
    let res = laundry::machines_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_machines_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    let res = laundry::machines_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_rentals_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryRental>, String> {
    let input: laundry::ListRentalsParams = parse_params(params)?;
    laundry::rentals_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_rentals_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<laundry::LaundryRental>, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    laundry::rentals_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_rentals_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryRentalCreateResult, String> {
    let input: laundry::CreateRentalParams = parse_params(params)?;
    let res = laundry::rentals_create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_rentals_updateStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::UpdateRentalStatusParams = parse_params(params)?;
    let res = laundry::rentals_update_status(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_services_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryService>, String> {
    let input: laundry::ListServicesParams = parse_params(params)?;
    laundry::services_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_services_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundrySaveResult, String> {
    let input: laundry::SaveServiceParams = parse_params(params)?;
    let res = laundry::services_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_services_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    let res = laundry::services_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_orders_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryOrder>, String> {
    let input: laundry::ListOrdersParams = parse_params(params)?;
    laundry::orders_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_orders_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<laundry::LaundryOrder>, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    laundry::orders_get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_orders_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOrderCreateResult, String> {
    let input: laundry::CreateOrderParams = parse_params(params)?;
    let res = laundry::orders_create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_orders_updateStatus(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::UpdateOrderStatusParams = parse_params(params)?;
    let res = laundry::orders_update_status(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryStats, String> {
    let input: laundry::LaundryTenantParams = parse_params(params)?;
    laundry::stats(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_dashboard(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryDashboard, String> {
    let input: laundry::LaundryTenantParams = parse_params(params)?;
    laundry::dashboard(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_reports(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryReportResult, String> {
    let input: laundry::LaundryReportsParams = parse_params(params)?;
    laundry::reports(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_customers_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryCustomerItem>, String> {
    let input: laundry::ListLaundryCustomersParams = parse_params(params)?;
    laundry::customers_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_customers_history(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryCustomerHistoryResult, String> {
    let input: laundry::LaundryCustomerHistoryParams = parse_params(params)?;
    laundry::customer_history(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_customers_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundrySaveResult, String> {
    let input: laundry::SaveLaundryCustomerParams = parse_params(params)?;
    let res = laundry::customer_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_supplies_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundrySupply>, String> {
    let input: laundry::ListSuppliesParams = parse_params(params)?;
    laundry::supplies_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_supplies_save(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundrySaveResult, String> {
    let input: laundry::SaveSupplyParams = parse_params(params)?;
    let res = laundry::supplies_save(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_supplies_delete(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::GetLaundryByIdParams = parse_params(params)?;
    let res = laundry::supplies_delete(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_supplies_sale_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundrySupplySaleCreateResult, String> {
    let input: laundry::CreateSupplySaleParams = parse_params(params)?;
    let res = laundry::supplies_sale_create(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_supplies_sales_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundrySupplySale>, String> {
    let input: laundry::ListSupplySalesParams = parse_params(params)?;
    laundry::supplies_sales_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_cycle_start(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryStartInStoreCycleResult, String> {
    let input: laundry::StartInStoreCycleParams = parse_params(params)?;
    let res = laundry::start_in_store_cycle(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_cycle_finish(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryOkResult, String> {
    let input: laundry::FinishInStoreCycleParams = parse_params(params)?;
    let res = laundry::finish_in_store_cycle(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_ticket_lookup(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<laundry::LaundryTicketLookupResult>, String> {
    let input: laundry::TicketLookupParams = parse_params(params)?;
    laundry::ticket_lookup(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_ticket_payableList(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryTicketLookupResult>, String> {
    let input: laundry::ListPayableTicketsParams = parse_params(params)?;
    laundry::tickets_payable_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_ticket_pay(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryTicketPayResult, String> {
    let input: laundry::TicketPayParams = parse_params(params)?;
    let res = laundry::ticket_pay(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_ticket_cancel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryTicketCancelResult, String> {
    let input: laundry::TicketCancelParams = parse_params(params)?;
    let res = laundry::ticket_cancel(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_item_cancel(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryItemCancelResult, String> {
    let input: laundry::ItemCancelParams = parse_params(params)?;
    let res = laundry::item_cancel(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

#[tauri::command]
fn pos_laundry_cancellations_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<laundry::LaundryCancellation>, String> {
    let input: laundry::ListCancellationsParams = parse_params(params)?;
    laundry::cancellations_list(&engine, &input).map_err(err_str)
}

#[tauri::command]
fn pos_laundry_ticket_updatePaymentMethod(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<laundry::LaundryTicketUpdatePaymentMethodResult, String> {
    let input: laundry::TicketUpdatePaymentMethodParams = parse_params(params)?;
    let res = laundry::ticket_update_payment_method(&engine, &input).map_err(err_str)?;
    spawn_bg_sync(&engine, false);
    Ok(res)
}

fn main() {
    let engine = DesktopEngine::open_default()
        .expect("No se pudo inicializar la base de datos SQLite local (pos.db)");

    tauri::Builder::default()
        .manage(Arc::clone(&engine))
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let eng = Arc::clone(&engine);
            let bio_handle = app.handle().clone();
            let bio_eng = Arc::clone(&engine);
            tauri::async_runtime::spawn(biometric::start_lan_biometric_server(
                bio_eng,
                Arc::new(move |ev, payload| {
                    let _ = bio_handle.emit(ev, payload);
                }),
            ));
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(3)).await;
                let mut interval = tokio::time::interval(Duration::from_secs(45));
                loop {
                    interval.tick().await;
                    let is_online = sync_client::check_online_status(&eng).await.is_some();
                    let _ = app_handle.emit("pos:network:status", json!({ "isOnline": is_online }));
                    if is_online {
                        if let Ok(Some(sess)) = auth::get_session(&eng) {
                            if sess.tenant_id != "system" {
                                let _ = sync_client::run_sync_internal(&eng, Some(&sess.tenant_id), false).await;
                            }
                        }
                    }
                }
            });
            m8_system::install_window_state_events(app.handle());
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.maximize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // M5 — Core plataforma
            pos_window_state,
            pos_window_minimize,
            pos_window_toggleMaximize,
            pos_window_close,
            pos_window_startDragging,
            pos_ownServer_getConfig,
            pos_auth_login,
            pos_auth_logout,
            pos_auth_session,
            pos_auth_users_list,
            pos_auth_users_save,
            pos_system_getTenantContext,
            pos_system_health,
            pos_system_stats,
            pos_system_getCompanyConfig,
            pos_system_saveCompanyConfig,
            m8_system::pos_system_readClipboard,
            m8_system::pos_system_getPredefinedExcelFiles,
            m8_system::pos_system_pickImageDataUrl,
            m8_system::pos_system_selectExcelFileDialog,
            m8_system::pos_system_selectQdfFileDialog,
            m8_system::pos_system_openExcelViewerWindow,
            m8_system::pos_system_parseExcelFile,
            pos_licenses_list,
            pos_licenses_save,
            pos_licenses_delete,
            pos_licenses_testSupabase,
            pos_licenses_syncSupabase,
            pos_sync_queueSize,
            pos_sync_getStatus,
            pos_sync_runNow,
            pos_sync_getBridgeConfig,
            pos_sync_saveBridgeConfig,
            pos_sync_testBridgeConnection,
            pos_directPrint_listPrinters,
            pos_directPrint_printSaleReceipt,
            pos_directPrint_printLabelsBatch,
            pos_directPrint_kickCashDrawer,
            // M6 — Inventory & Products
            pos_inventory_listByWarehouse,
            pos_inventory_getBySku,
            pos_inventory_adjust,
            pos_products_list,
            pos_products_getById,
            pos_products_updateDetails,
            pos_products_syncBucketImages,
            pos_products_variants_list,
            pos_products_variants_save,
            pos_products_variants_remove,
            pos_products_setBarcode,
            pos_products_saveLabel,
            pos_products_toggleClearance,
            // M6 — Warehouses & Transfers
            pos_warehouses_list,
            pos_warehouses_save,
            pos_transfers_list,
            pos_transfers_create,
            pos_transfers_receive,
            pos_transfers_cancel,
            // M6 — Sessions
            pos_sessions_list,
            pos_sessions_getOpen,
            pos_sessions_open,
            pos_sessions_close,
            pos_sessions_detail,
            // M6 — Sales & Credit
            pos_sales_create,
            pos_sales_getById,
            pos_sales_listRecent,
            pos_sales_void,
            pos_sales_list,
            pos_sales_summary,
            pos_sales_payCredit,
            // M6 — Customers & Suppliers & Purchases
            pos_customers_list,
            pos_customers_getById,
            pos_customers_save,
            pos_customers_remove,
            pos_customers_getCreditConfig,
            pos_customers_saveCreditConfig,
            pos_suppliers_list,
            pos_suppliers_getById,
            pos_suppliers_save,
            pos_suppliers_remove,
            pos_purchases_list,
            pos_purchases_getById,
            pos_purchases_save,
            pos_purchases_receive,
            pos_purchases_cancel,
            // M6 — CobroDirecto CoDi
            pos_codi_createCharge,
            pos_codi_getChargeStatus,
            pos_codi_simulatePayment,
            pos_codi_confirmSale,
            pos_codi_confirmLaundryOrder,
            pos_codi_getConfig,
            pos_codi_saveConfig,
            pos_codi_testConnection,
            // M7 — Tannery & Labels
            pos_tannery_chemicals_list,
            pos_tannery_chemicals_save,
            pos_tannery_recipes_list,
            pos_tannery_recipes_get,
            pos_tannery_recipes_save,
            pos_tannery_batches_list,
            pos_tannery_batches_get,
            pos_tannery_batches_create,
            pos_tannery_batches_recordConsumptions,
            pos_tannery_batches_approveVariance,
            pos_tannery_batches_recordOutput,
            pos_tannery_stats,
            pos_labels_templates_list,
            pos_labels_templates_get,
            pos_labels_templates_save,
            pos_labels_templates_remove,
            pos_labels_templates_importQdf,
            pos_labels_query_execute,
            // M7 — HR & Biometric
            pos_hr_departments_list,
            pos_hr_departments_save,
            pos_hr_departments_delete,
            pos_hr_employees_list,
            pos_hr_employees_getById,
            pos_hr_employees_save,
            pos_hr_employees_delete,
            pos_hr_incidents_list,
            pos_hr_incidents_save,
            pos_hr_incidents_delete,
            pos_hr_payrolls_list,
            pos_hr_payrolls_save,
            pos_hr_payrolls_updateStatus,
            pos_hr_stats,
            pos_biometric_status,
            pos_biometric_profiles_list,
            pos_biometric_profiles_enroll,
            pos_biometric_profiles_toggle,
            pos_biometric_devices_list,
            pos_biometric_devices_generateQr,
            pos_biometric_devices_pairConfirm,
            pos_biometric_devices_revoke,
            pos_biometric_usb_configure,
            pos_biometric_simulateScan,
            pos_biometric_override_request,
            pos_biometric_override_cancel,
            pos_biometric_attendance_check,
            pos_biometric_logs_list,
            pos_biometric_logs_clear,
            pos_biometric_attendance_summary,
            pos_biometric_openKioskWindow,
            // M7 — Technical Sheets
            pos_technicalSheets_list,
            pos_technicalSheets_getById,
            pos_technicalSheets_getByModel,
            pos_technicalSheets_save,
            pos_technicalSheets_delete,
            pos_technicalSheets_explode,
            pos_technicalSheets_parseWorkbook,
            // M7 — Production
            pos_production_orders_list,
            pos_production_orders_getById,
            pos_production_orders_save,
            pos_production_orders_updateStatus,
            pos_production_orders_delete,
            pos_production_schedules_list,
            pos_production_schedules_getById,
            pos_production_schedules_save,
            pos_production_schedules_assignOrders,
            pos_production_workOrders_list,
            pos_production_cards_list,
            pos_production_cards_updateStage,
            pos_production_cards_updateSpecs,
            pos_production_cards_markPrinted,
            pos_production_stats,
            pos_production_materials_list,
            pos_production_materials_save,
            pos_production_materials_adjust,
            pos_production_materialSuppliers_list,
            pos_production_materialSuppliers_save,
            pos_production_materialPurchases_list,
            pos_production_materialPurchases_save,
            pos_production_materialPurchases_receive,
            pos_production_materials_requirements,
            pos_production_materialDispatches_list,
            pos_production_materialDispatches_create,
            pos_production_supplierInvoices_list,
            pos_production_supplierInvoices_save,
            pos_production_supplierInvoices_registerPayment,
            pos_production_pieceworkRates_list,
            pos_production_pieceworkLogs_list,
            pos_production_departmentProgress_list,
            pos_production_piochas_list,
            pos_production_piochas_save,
            pos_production_analytics,
            // M7 — Laundry
            pos_laundry_machines_list,
            pos_laundry_machines_getById,
            pos_laundry_machines_save,
            pos_laundry_machines_delete,
            pos_laundry_rentals_list,
            pos_laundry_rentals_getById,
            pos_laundry_rentals_create,
            pos_laundry_rentals_updateStatus,
            pos_laundry_services_list,
            pos_laundry_services_save,
            pos_laundry_services_delete,
            pos_laundry_orders_list,
            pos_laundry_orders_getById,
            pos_laundry_orders_create,
            pos_laundry_orders_updateStatus,
            pos_laundry_stats,
            pos_laundry_dashboard,
            pos_laundry_reports,
            pos_laundry_customers_list,
            pos_laundry_customers_history,
            pos_laundry_customers_save,
            pos_laundry_supplies_list,
            pos_laundry_supplies_save,
            pos_laundry_supplies_delete,
            pos_laundry_supplies_sale_create,
            pos_laundry_supplies_sales_list,
            pos_laundry_cycle_start,
            pos_laundry_cycle_finish,
            pos_laundry_ticket_lookup,
            pos_laundry_ticket_payableList,
            pos_laundry_ticket_pay,
            pos_laundry_ticket_cancel,
            pos_laundry_item_cancel,
            pos_laundry_cancellations_list,
            pos_laundry_ticket_updatePaymentMethod,
            // M8 — Channels, Import & Export
            m8_channels::pos_channels_list,
            m8_channels::pos_channels_save,
            m8_channels::pos_channels_remove,
            m8_channels::pos_channels_testConnection,
            m8_channels::pos_channels_syncNow,
            m8_channels::pos_channels_exportMetaCatalogCsv,
            m8_channels::pos_channels_saveMetaCatalogFile,
            m8_channels::pos_import_runCsvFb,
            m8_channels::pos_export_saveCsv,
            // M8 — Reports, Audit, Admin Dashboard & Tickets
            m8_platform::pos_reports_overview,
            m8_platform::pos_audit_list,
            m8_platform::pos_audit_record,
            m8_platform::pos_audit_stats,
            m8_platform::pos_adminDashboard_getOverview,
            m8_platform::pos_tickets_list,
            m8_platform::pos_tickets_getById,
            m8_platform::pos_tickets_create,
            m8_platform::pos_tickets_addComment,
            m8_platform::pos_tickets_update,
            m8_platform::pos_tickets_stats,
            m8_platform::pos_tickets_agents,
            // M8 — OmniAsistente & Auto-Updater
            m8_assistant::pos_assistant_getConfig,
            m8_assistant::pos_assistant_saveConfig,
            m8_assistant::pos_assistant_askText,
            m8_assistant::pos_assistant_askAudio,
            m8_assistant::pos_updater_check,
            m8_assistant::pos_updater_download,
            m8_assistant::pos_updater_install,
        ])
        .run(tauri::generate_context!())
        .expect("Error ejecutando Omnicanal POS (Tauri v2)");
}
