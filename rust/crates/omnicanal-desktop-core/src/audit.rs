use crate::auth::{require_auth, require_permission, resolve_tenant_id};
use crate::error::DesktopError;
use crate::DesktopEngine;
use chrono::{SecondsFormat, Utc};
use rusqlite::params;
use rusqlite::types::Value as SqlValue;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogRow {
    pub id: String,
    pub tenant_id: String,
    pub user_id: Option<String>,
    pub username: String,
    pub user_role: String,
    pub action: String,
    pub module: String,
    pub severity: String,
    pub entity_type: Option<String>,
    pub entity_id: Option<String>,
    pub description: String,
    pub details_json: Option<String>,
    pub ip_address: Option<String>,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAuditLogsQuery {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub module: Option<String>,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditListResult {
    pub items: Vec<AuditLogRow>,
    pub total: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordAuditLogInput {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub user_role: Option<String>,
    pub action: String,
    pub module: String,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub entity_type: Option<String>,
    #[serde(default)]
    pub entity_id: Option<String>,
    pub description: String,
    #[serde(default)]
    pub details: Option<Value>,
    #[serde(default)]
    pub ip_address: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditStatsParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditStatsResult {
    pub total_logs: i64,
    pub info_count: i64,
    pub warn_count: i64,
    pub security_count: i64,
    pub error_count: i64,
    #[serde(rename = "recent24hCount")]
    pub recent_24h_count: i64,
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn normalize_severity(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("WARN") => "WARN",
        Some("SECURITY") => "SECURITY",
        Some("ERROR") => "ERROR",
        _ => "INFO",
    }
}

fn normalize_status(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("failed") => "failed",
        Some("blocked") => "blocked",
        _ => "success",
    }
}

pub fn list(
    engine: &DesktopEngine,
    query: &ListAuditLogsQuery,
) -> Result<AuditListResult, DesktopError> {
    let _ = require_permission(engine, "audit.view")?;
    let tenant_id = resolve_tenant_id(engine, query.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let raw_limit = query.limit.unwrap_or(50);
    let limit = (if raw_limit <= 0 { 50 } else { raw_limit }).clamp(1, 200);
    let offset = query.offset.unwrap_or(0).max(0);

    let mut where_clauses = vec!["tenant_id = ?1".to_string()];
    let mut args: Vec<SqlValue> = vec![SqlValue::Text(tenant_id)];

    if let Some(module) = clean_opt(query.module.as_deref()) {
        if module != "all" {
            args.push(SqlValue::Text(module));
            where_clauses.push(format!("module = ?{}", args.len()));
        }
    }

    if let Some(severity) = clean_opt(query.severity.as_deref()) {
        if severity != "all" {
            args.push(SqlValue::Text(severity));
            where_clauses.push(format!("severity = ?{}", args.len()));
        }
    }

    if let Some(username) = clean_opt(query.username.as_deref()) {
        args.push(SqlValue::Text(format!("%{username}%")));
        where_clauses.push(format!("username LIKE ?{}", args.len()));
    }

    if let Some(search) = clean_opt(query.search.as_deref()) {
        args.push(SqlValue::Text(format!("%{search}%")));
        let idx = args.len();
        where_clauses.push(format!(
            "(description LIKE ?{idx} OR action LIKE ?{idx} OR IFNULL(entity_id, '') LIKE ?{idx})"
        ));
    }

    if let Some(start_date) = clean_opt(query.start_date.as_deref()) {
        args.push(SqlValue::Text(start_date));
        where_clauses.push(format!("created_at >= ?{}", args.len()));
    }

    if let Some(end_raw) = clean_opt(query.end_date.as_deref()) {
        let end_bound = if end_raw.len() == 10 {
            format!("{end_raw}T23:59:59.999Z")
        } else {
            end_raw
        };
        args.push(SqlValue::Text(end_bound));
        where_clauses.push(format!("created_at <= ?{}", args.len()));
    }

    let where_str = where_clauses.join(" AND ");

    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM system_audit_logs WHERE {where_str}"),
        rusqlite::params_from_iter(args.iter().cloned()),
        |r| r.get(0),
    )?;

    args.push(SqlValue::Integer(limit));
    let lim_idx = args.len();
    args.push(SqlValue::Integer(offset));
    let off_idx = args.len();

    let mut stmt = conn.prepare(&format!(
        "SELECT id, tenant_id, user_id, username, user_role,
                action, module, severity, entity_type, entity_id,
                description, details_json, ip_address, status, created_at
         FROM system_audit_logs
         WHERE {where_str}
         ORDER BY created_at DESC
         LIMIT ?{lim_idx} OFFSET ?{off_idx}"
    ))?;

    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        Ok(AuditLogRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            user_id: r.get(2)?,
            username: r.get(3)?,
            user_role: r.get(4)?,
            action: r.get(5)?,
            module: r.get(6)?,
            severity: r.get(7)?,
            entity_type: r.get(8)?,
            entity_id: r.get(9)?,
            description: r.get(10)?,
            details_json: r.get(11)?,
            ip_address: r.get(12)?,
            status: r.get(13)?,
            created_at: r.get(14)?,
        })
    })?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }

    Ok(AuditListResult { items, total })
}

pub fn record(
    engine: &DesktopEngine,
    input: &RecordAuditLogInput,
) -> Result<AuditLogRow, DesktopError> {
    let sess = require_auth(engine)?;
    let tenant_id = if sess.is_super_admin {
        clean_opt(input.tenant_id.as_deref()).unwrap_or_else(|| sess.tenant_id.clone())
    } else {
        sess.tenant_id.clone()
    };

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    let severity = normalize_severity(input.severity.as_deref()).to_string();
    let status = normalize_status(input.status.as_deref()).to_string();
    let details_json = match &input.details {
        Some(v) if !v.is_null() => Some(v.to_string()),
        _ => None,
    };
    let entity_type = clean_opt(input.entity_type.as_deref());
    let entity_id = clean_opt(input.entity_id.as_deref());
    let ip_address = clean_opt(input.ip_address.as_deref());
    let user_id = Some(sess.user_id.clone());

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    conn.execute(
        "INSERT INTO system_audit_logs (
            id, tenant_id, user_id, username, user_role, action, module, severity,
            entity_type, entity_id, description, details_json, ip_address, status, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            id,
            tenant_id,
            user_id,
            sess.username,
            sess.role,
            input.action.trim(),
            input.module.trim(),
            severity,
            entity_type,
            entity_id,
            input.description.trim(),
            details_json,
            ip_address,
            status,
            now
        ],
    )?;

    Ok(AuditLogRow {
        id,
        tenant_id,
        user_id,
        username: sess.username,
        user_role: sess.role,
        action: input.action.trim().to_string(),
        module: input.module.trim().to_string(),
        severity,
        entity_type,
        entity_id,
        description: input.description.trim().to_string(),
        details_json,
        ip_address,
        status,
        created_at: now,
    })
}

pub fn stats(
    engine: &DesktopEngine,
    params_in: &AuditStatsParams,
) -> Result<AuditStatsResult, DesktopError> {
    let _ = require_permission(engine, "audit.view")?;
    let tenant_id = resolve_tenant_id(engine, params_in.tenant_id.as_deref())?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let (total_logs, info_count, warn_count, security_count, error_count, recent_24h_count): (
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = conn.query_row(
        "SELECT
            COUNT(*) as total,
            COALESCE(SUM(CASE WHEN severity = 'INFO' THEN 1 ELSE 0 END), 0) as infoC,
            COALESCE(SUM(CASE WHEN severity = 'WARN' THEN 1 ELSE 0 END), 0) as warnC,
            COALESCE(SUM(CASE WHEN severity = 'SECURITY' THEN 1 ELSE 0 END), 0) as secC,
            COALESCE(SUM(CASE WHEN severity = 'ERROR' THEN 1 ELSE 0 END), 0) as errC,
            COALESCE(SUM(CASE WHEN created_at >= datetime('now','-1 day') THEN 1 ELSE 0 END), 0) as recentC
         FROM system_audit_logs
         WHERE tenant_id = ?1",
        params![tenant_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
    )?;

    Ok(AuditStatsResult {
        total_logs,
        info_count,
        warn_count,
        security_count,
        error_count,
        recent_24h_count,
    })
}
