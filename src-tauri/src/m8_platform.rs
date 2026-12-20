use omnicanal_desktop_core::admin_dashboard::{self, AdminMultiTenantDashboardResult};
use omnicanal_desktop_core::audit::{
    self, AuditListResult, AuditLogRow, AuditStatsParams, AuditStatsResult, ListAuditLogsQuery,
    RecordAuditLogInput,
};
use omnicanal_desktop_core::reports::{self, ReportsOverviewParams, ReportsOverviewResult};
use omnicanal_desktop_core::sync_client;
use omnicanal_desktop_core::tickets::{
    self, AddTicketCommentParams, CreateTicketParams, GetTicketByIdParams, ListTicketsParams,
    SupportTicket, TicketAgentRow, TicketDetailResult, TicketStatsResult, TicketsTenantParams,
    UpdateTicketParams,
};
use omnicanal_desktop_core::DesktopEngine;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::State;

type EngineState<'a> = State<'a, Arc<DesktopEngine>>;

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_params<T: serde::de::DeserializeOwned>(params: Option<Value>) -> Result<T, String> {
    let val = params.unwrap_or_else(|| json!({}));
    serde_json::from_value::<T>(val).map_err(|e| format!("Parámetros inválidos: {e}"))
}

fn spawn_ticket_sync(engine: &Arc<DesktopEngine>, tenant_id: &str) {
    if !tenant_id.is_empty() && tenant_id != "system" {
        let eng = Arc::clone(engine);
        let tid = tenant_id.to_string();
        tauri::async_runtime::spawn(async move {
            let _ = sync_client::run_sync_internal(&eng, Some(&tid), false).await;
        });
    }
}

// ----------------------------------------------------------------------------
// Reports (M8)
// ----------------------------------------------------------------------------

#[tauri::command]
pub fn pos_reports_overview(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<ReportsOverviewResult, String> {
    let input: ReportsOverviewParams = parse_params(params)?;
    reports::overview(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// Audit (M8)
// ----------------------------------------------------------------------------

#[tauri::command]
pub fn pos_audit_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<AuditListResult, String> {
    let query: ListAuditLogsQuery = parse_params(params)?;
    audit::list(&engine, &query).map_err(err_str)
}

#[tauri::command]
pub fn pos_audit_record(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<AuditLogRow, String> {
    let input: RecordAuditLogInput = parse_params(params)?;
    audit::record(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_audit_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<AuditStatsResult, String> {
    let input: AuditStatsParams = parse_params(params)?;
    audit::stats(&engine, &input).map_err(err_str)
}

// ----------------------------------------------------------------------------
// Admin Multi-Tenant Dashboard (M8)
// ----------------------------------------------------------------------------

#[tauri::command]
pub fn pos_adminDashboard_getOverview(
    engine: EngineState<'_>,
) -> Result<AdminMultiTenantDashboardResult, String> {
    admin_dashboard::get_overview(&engine).map_err(err_str)
}

// ----------------------------------------------------------------------------
// Support Tickets / Helpdesk (M8)
// ----------------------------------------------------------------------------

#[tauri::command]
pub fn pos_tickets_list(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<SupportTicket>, String> {
    let input: ListTicketsParams = parse_params(params)?;
    tickets::list(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_tickets_getById(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Option<TicketDetailResult>, String> {
    let input: GetTicketByIdParams = parse_params(params)?;
    tickets::get_by_id(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_tickets_create(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<SupportTicket, String> {
    let input: CreateTicketParams = parse_params(params)?;
    let created = tickets::create(&engine, &input).map_err(err_str)?;
    spawn_ticket_sync(&engine, &created.tenant_id);
    Ok(created)
}

#[tauri::command]
pub fn pos_tickets_addComment(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<SupportTicket, String> {
    let input: AddTicketCommentParams = parse_params(params)?;
    let updated = tickets::add_comment(&engine, &input).map_err(err_str)?;
    spawn_ticket_sync(&engine, &updated.tenant_id);
    Ok(updated)
}

#[tauri::command]
pub fn pos_tickets_update(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<SupportTicket, String> {
    let input: UpdateTicketParams = parse_params(params)?;
    let updated = tickets::update(&engine, &input).map_err(err_str)?;
    spawn_ticket_sync(&engine, &updated.tenant_id);
    Ok(updated)
}

#[tauri::command]
pub fn pos_tickets_stats(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<TicketStatsResult, String> {
    let input: TicketsTenantParams = parse_params(params)?;
    tickets::stats(&engine, &input).map_err(err_str)
}

#[tauri::command]
pub fn pos_tickets_agents(
    engine: EngineState<'_>,
    params: Option<Value>,
) -> Result<Vec<TicketAgentRow>, String> {
    let input: TicketsTenantParams = parse_params(params)?;
    tickets::agents(&engine, &input).map_err(err_str)
}
