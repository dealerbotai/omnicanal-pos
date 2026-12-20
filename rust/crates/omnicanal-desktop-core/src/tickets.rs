use crate::auth::{record_audit_log_conn, require_permission, AuthSession};
use crate::error::DesktopError;
use crate::sync_client::enqueue_sync_queue_conn;
use crate::DesktopEngine;
use chrono::Utc;
use rand::Rng;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::json;
use uuid::Uuid;

pub const TICKET_TYPES: &[&str] = &[
    "incident",
    "change_request",
    "area_request",
    "anomaly",
    "support",
];
pub const TICKET_PRIORITIES: &[&str] = &["low", "medium", "high", "critical"];
pub const TICKET_STATUSES: &[&str] = &["open", "in_progress", "waiting", "resolved", "closed"];

const TICKET_SELECT: &str = "SELECT t.id, t.tenant_id, tn.name, t.folio, t.type, t.priority,
    t.status, t.title, t.description, t.module, t.created_by,
    t.created_by_name, t.assigned_to, t.assigned_to_name,
    t.resolution, t.created_at, t.updated_at, t.resolved_at,
    (SELECT COUNT(*) FROM support_ticket_comments c WHERE c.ticket_id = t.id AND c.tenant_id = t.tenant_id AND c.kind = 'comment')
  FROM support_tickets t
  LEFT JOIN tenants tn ON tn.id = t.tenant_id";

/// `tenant_id = None` -> ámbito global (todas las empresas), solo para superadmin.
#[derive(Debug, Clone)]
pub struct TicketScope {
    pub tenant_id: Option<String>,
    pub only_created_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportTicket {
    pub id: String,
    pub tenant_id: String,
    pub tenant_name: Option<String>,
    pub folio: String,
    #[serde(rename = "type")]
    pub ticket_type: String,
    pub priority: String,
    pub status: String,
    pub title: String,
    pub description: Option<String>,
    pub module: Option<String>,
    pub created_by: String,
    pub created_by_name: Option<String>,
    pub assigned_to: Option<String>,
    pub assigned_to_name: Option<String>,
    pub resolution: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub resolved_at: Option<String>,
    pub comment_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportTicketComment {
    pub id: String,
    pub ticket_id: String,
    pub kind: String,
    pub author_id: Option<String>,
    pub author_name: Option<String>,
    pub body: String,
    pub is_internal: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketDetailResult {
    pub ticket: SupportTicket,
    pub comments: Vec<SupportTicketComment>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TicketStatsResult {
    pub total: i64,
    pub open: i64,
    pub in_progress: i64,
    pub waiting: i64,
    pub resolved: i64,
    pub closed: i64,
    pub critical: i64,
    pub unassigned: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketAgentRow {
    pub id: String,
    pub name: String,
    pub role: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTicketsParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default, rename = "type")]
    pub ticket_type: Option<String>,
    #[serde(default)]
    pub priority: Option<String>,
    #[serde(default)]
    pub mine: Option<bool>,
    #[serde(default)]
    pub assigned_to_me: Option<bool>,
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetTicketByIdParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTicketParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub ticket_type: String,
    #[serde(default)]
    pub priority: Option<String>,
    #[serde(default)]
    pub module: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTicketCommentParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
    pub body: String,
    #[serde(default)]
    pub is_internal: Option<bool>,
}

fn deserialize_double_option<'de, D>(deserializer: D) -> Result<Option<Option<String>>, D::Error>
where
    D: Deserializer<'de>,
{
    Ok(Some(Option::<String>::deserialize(deserializer)?))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTicketParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
    pub id: String,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub priority: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub assigned_to: Option<Option<String>>,
    #[serde(default)]
    pub resolution: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketsTenantParams {
    #[serde(default)]
    pub tenant_id: Option<String>,
}

fn clean_opt(v: Option<&str>) -> Option<String> {
    v.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn real_tenant(session_tenant: &str, fallback: Option<&str>) -> String {
    let st = session_tenant.trim();
    if !st.is_empty() && st != "system" {
        return st.to_string();
    }
    clean_opt(fallback).unwrap_or_else(|| "eskinboots".to_string())
}

fn resolve_scope(sess: &AuthSession, requested_tenant: Option<&str>) -> (TicketScope, bool) {
    let can_manage = sess.is_super_admin || sess.permissions.iter().any(|p| p == "tickets.manage");
    if sess.is_super_admin {
        return (
            TicketScope {
                tenant_id: None,
                only_created_by: None,
            },
            true,
        );
    }
    let tid = clean_opt(Some(&sess.tenant_id)).or_else(|| clean_opt(requested_tenant));
    if can_manage {
        (
            TicketScope {
                tenant_id: tid,
                only_created_by: None,
            },
            true,
        )
    } else {
        (
            TicketScope {
                tenant_id: tid,
                only_created_by: Some(sess.user_id.clone()),
            },
            false,
        )
    }
}

fn scope_where(scope: &TicketScope, where_parts: &mut Vec<String>, args: &mut Vec<SqlValue>) {
    if let Some(ref tid) = scope.tenant_id {
        args.push(SqlValue::Text(tid.clone()));
        where_parts.push(format!("t.tenant_id = ?{}", args.len()));
    }
    if let Some(ref uid) = scope.only_created_by {
        args.push(SqlValue::Text(uid.clone()));
        where_parts.push(format!("t.created_by = ?{}", args.len()));
    }
}

fn map_ticket_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<SupportTicket> {
    Ok(SupportTicket {
        id: r.get(0)?,
        tenant_id: r.get(1)?,
        tenant_name: r.get(2)?,
        folio: r.get(3)?,
        ticket_type: r.get(4)?,
        priority: r.get(5)?,
        status: r.get(6)?,
        title: r.get(7)?,
        description: r.get(8)?,
        module: r.get(9)?,
        created_by: r.get(10)?,
        created_by_name: r.get(11)?,
        assigned_to: r.get(12)?,
        assigned_to_name: r.get(13)?,
        resolution: r.get(14)?,
        created_at: r.get(15)?,
        updated_at: r.get(16)?,
        resolved_at: r.get(17)?,
        comment_count: r.get::<_, Option<i64>>(18)?.unwrap_or(0),
    })
}

fn get_ticket_conn(
    conn: &Connection,
    scope: &TicketScope,
    id: &str,
) -> Result<Option<SupportTicket>, DesktopError> {
    let mut where_parts = vec!["t.id = ?1".to_string()];
    let mut args = vec![SqlValue::Text(id.to_string())];
    scope_where(scope, &mut where_parts, &mut args);

    let sql = format!("{TICKET_SELECT} WHERE {}", where_parts.join(" AND "));
    Ok(conn
        .query_row(&sql, rusqlite::params_from_iter(args), map_ticket_row)
        .optional()?)
}

fn list_ticket_comments_conn(
    conn: &Connection,
    ticket_id: &str,
    include_internal: bool,
    tenant_id: &str,
) -> Result<Vec<SupportTicketComment>, DesktopError> {
    let mut where_parts = vec!["ticket_id = ?1".to_string(), "tenant_id = ?2".to_string()];
    if !include_internal {
        where_parts.push("is_internal = 0".to_string());
    }
    let sql = format!(
        "SELECT id, ticket_id, kind, author_id, author_name, body, is_internal, created_at
         FROM support_ticket_comments
         WHERE {}
         ORDER BY created_at ASC, rowid ASC",
        where_parts.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![ticket_id, tenant_id], |r| {
        Ok(SupportTicketComment {
            id: r.get(0)?,
            ticket_id: r.get(1)?,
            kind: r.get(2)?,
            author_id: r.get(3)?,
            author_name: r.get(4)?,
            body: r.get(5)?,
            is_internal: r.get::<_, i64>(6)? != 0,
            created_at: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn insert_comment_conn(
    conn: &Connection,
    ticket_id: &str,
    tenant_id: &str,
    kind: &str,
    author_id: Option<&str>,
    author_name: Option<&str>,
    body: &str,
    is_internal: bool,
) -> Result<String, DesktopError> {
    let cid = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO support_ticket_comments (id, ticket_id, tenant_id, kind, author_id, author_name, body, is_internal)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            cid,
            ticket_id,
            tenant_id,
            kind,
            author_id,
            author_name,
            body,
            if is_internal { 1i64 } else { 0i64 }
        ],
    )?;
    Ok(cid)
}

/// Folio único offline-safe: TK-AAMMDD-XXXX con sufijo aleatorio y validación por `tenant_id`.
fn next_folio(conn: &Connection, tenant_id: &str) -> Result<String, DesktopError> {
    let ymd = Utc::now().format("%y%m%d").to_string();
    const ALPHANUM: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let mut rng = rand::thread_rng();
    for _ in 0..10 {
        let suffix: String = (0..4)
            .map(|_| {
                let idx = rng.gen_range(0..ALPHANUM.len());
                ALPHANUM[idx] as char
            })
            .collect();
        let folio = format!("TK-{ymd}-{suffix}");
        let hit: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM support_tickets WHERE tenant_id = ?1 AND folio = ?2 LIMIT 1",
                params![tenant_id, folio],
                |r| r.get(0),
            )
            .optional()?;
        if hit.is_none() {
            return Ok(folio);
        }
    }
    let fallback: String = Uuid::new_v4()
        .simple()
        .to_string()
        .chars()
        .take(6)
        .collect::<String>()
        .to_ascii_uppercase();
    Ok(format!("TK-{ymd}-{fallback}"))
}

pub fn list(
    engine: &DesktopEngine,
    params_in: &ListTicketsParams,
) -> Result<Vec<SupportTicket>, DesktopError> {
    let sess = require_permission(engine, "tickets.create")?;
    let (scope, can_manage) = resolve_scope(&sess, params_in.tenant_id.as_deref());
    let effective = if params_in.mine.unwrap_or(false) && can_manage {
        TicketScope {
            tenant_id: scope.tenant_id.clone(),
            only_created_by: Some(sess.user_id.clone()),
        }
    } else {
        scope
    };

    let mut where_parts = Vec::new();
    let mut args = Vec::new();
    scope_where(&effective, &mut where_parts, &mut args);

    if let Some(status) = clean_opt(params_in.status.as_deref()) {
        if status == "active" {
            where_parts.push("t.status IN ('open','in_progress','waiting')".to_string());
        } else if TICKET_STATUSES.contains(&status.as_str()) {
            args.push(SqlValue::Text(status));
            where_parts.push(format!("t.status = ?{}", args.len()));
        }
    }

    if let Some(tt) = clean_opt(params_in.ticket_type.as_deref()) {
        if TICKET_TYPES.contains(&tt.as_str()) {
            args.push(SqlValue::Text(tt));
            where_parts.push(format!("t.type = ?{}", args.len()));
        }
    }

    if let Some(prio) = clean_opt(params_in.priority.as_deref()) {
        if TICKET_PRIORITIES.contains(&prio.as_str()) {
            args.push(SqlValue::Text(prio));
            where_parts.push(format!("t.priority = ?{}", args.len()));
        }
    }

    if params_in.assigned_to_me.unwrap_or(false) && can_manage {
        args.push(SqlValue::Text(sess.user_id.clone()));
        where_parts.push(format!("t.assigned_to = ?{}", args.len()));
    }

    if let Some(q) = clean_opt(params_in.q.as_deref()) {
        args.push(SqlValue::Text(format!("%{q}%")));
        let idx = args.len();
        where_parts.push(format!(
            "(t.title LIKE ?{idx} OR t.folio LIKE ?{idx} OR IFNULL(t.description,'') LIKE ?{idx} OR IFNULL(t.created_by_name,'') LIKE ?{idx})"
        ));
    }

    let limit = params_in.limit.unwrap_or(200).clamp(1, 500);
    args.push(SqlValue::Integer(limit));
    let lim_idx = args.len();

    let where_sql = if where_parts.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", where_parts.join(" AND "))
    };

    let sql = format!(
        "{TICKET_SELECT}
         {where_sql}
         ORDER BY CASE t.status WHEN 'closed' THEN 2 WHEN 'resolved' THEN 1 ELSE 0 END,
                  CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  t.created_at DESC
         LIMIT ?{lim_idx}"
    );

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), map_ticket_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn get_by_id(
    engine: &DesktopEngine,
    params_in: &GetTicketByIdParams,
) -> Result<Option<TicketDetailResult>, DesktopError> {
    let sess = require_permission(engine, "tickets.create")?;
    let (scope, can_manage) = resolve_scope(&sess, params_in.tenant_id.as_deref());
    let id = params_in.id.trim();
    if id.is_empty() {
        return Ok(None);
    }

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let Some(ticket) = get_ticket_conn(&conn, &scope, id)? else {
        return Ok(None);
    };
    let comments = list_ticket_comments_conn(&conn, &ticket.id, can_manage, &ticket.tenant_id)?;
    Ok(Some(TicketDetailResult { ticket, comments }))
}

pub fn create(
    engine: &DesktopEngine,
    params_in: &CreateTicketParams,
) -> Result<SupportTicket, DesktopError> {
    let sess = require_permission(engine, "tickets.create")?;
    let tenant_id = real_tenant(&sess.tenant_id, params_in.tenant_id.as_deref());

    let title = params_in.title.trim();
    if title.chars().count() < 4 {
        return Err(DesktopError::Business(
            "El título debe tener al menos 4 caracteres".into(),
        ));
    }
    let ticket_type = params_in.ticket_type.trim();
    if !TICKET_TYPES.contains(&ticket_type) {
        return Err(DesktopError::Business("Tipo de ticket inválido".into()));
    }
    let priority = params_in
        .priority
        .as_deref()
        .map(str::trim)
        .filter(|p| TICKET_PRIORITIES.contains(p))
        .unwrap_or("medium");

    let title_sliced: String = title.chars().take(200).collect();
    let description_val = clean_opt(params_in.description.as_deref())
        .map(|s| s.chars().take(5000).collect::<String>());
    let module_val =
        clean_opt(params_in.module.as_deref()).map(|s| s.chars().take(80).collect::<String>());
    let user_name = if sess.display_name.trim().is_empty() {
        sess.username.clone()
    } else {
        sess.display_name.clone()
    };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let id = Uuid::new_v4().to_string();
    let folio = next_folio(&conn, &tenant_id)?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO support_tickets
          (id, tenant_id, folio, type, priority, status, title, description, module, created_by, created_by_name)
         VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            tenant_id,
            folio,
            ticket_type,
            priority,
            title_sliced,
            description_val,
            module_val,
            sess.user_id,
            user_name
        ],
    )?;
    let ev_id = insert_comment_conn(
        &tx,
        &id,
        &tenant_id,
        "event",
        Some(&sess.user_id),
        Some(&user_name),
        "Ticket creado",
        false,
    )?;
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "support_tickets",
        &id,
        "CREATE",
        json!({ "id": id, "folio": folio }),
    );
    enqueue_sync_queue_conn(
        &tx,
        &tenant_id,
        "support_ticket_comments",
        &ev_id,
        "CREATE",
        json!({ "id": ev_id, "ticketId": id }),
    );
    tx.commit()?;

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TICKET_CREATE",
        "tickets",
        "INFO",
        Some("tickets"),
        Some(&id),
        &format!("Ticket creado: {folio}"),
        Some(json!({
            "id": id,
            "folio": folio,
            "type": ticket_type,
            "priority": priority
        })),
        "success",
    );

    let created = get_ticket_conn(
        &conn,
        &TicketScope {
            tenant_id: Some(tenant_id),
            only_created_by: None,
        },
        &id,
    )?
    .ok_or_else(|| DesktopError::Business("No se pudo recuperar el ticket creado".into()))?;
    Ok(created)
}

pub fn add_comment(
    engine: &DesktopEngine,
    params_in: &AddTicketCommentParams,
) -> Result<SupportTicket, DesktopError> {
    let sess = require_permission(engine, "tickets.create")?;
    let (scope, can_manage) = resolve_scope(&sess, params_in.tenant_id.as_deref());
    let body = params_in.body.trim();
    if body.is_empty() {
        return Err(DesktopError::Business(
            "El comentario no puede estar vacío".into(),
        ));
    }
    let body_sliced: String = body.chars().take(5000).collect();
    let is_internal = can_manage && params_in.is_internal.unwrap_or(false);
    let user_name = if sess.display_name.trim().is_empty() {
        sess.username.clone()
    } else {
        sess.display_name.clone()
    };

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let ticket = get_ticket_conn(&conn, &scope, params_in.id.trim())?
        .ok_or_else(|| DesktopError::Business("Ticket no encontrado".into()))?;

    let tx = conn.transaction()?;
    let comment_id = insert_comment_conn(
        &tx,
        &ticket.id,
        &ticket.tenant_id,
        "comment",
        Some(&sess.user_id),
        Some(&user_name),
        &body_sliced,
        is_internal,
    )?;
    tx.execute(
        "UPDATE support_tickets SET updated_at = datetime('now','utc') WHERE id = ?1 AND tenant_id = ?2",
        params![ticket.id, ticket.tenant_id],
    )?;
    enqueue_sync_queue_conn(
        &tx,
        &ticket.tenant_id,
        "support_ticket_comments",
        &comment_id,
        "CREATE",
        json!({ "id": comment_id, "ticketId": ticket.id }),
    );
    enqueue_sync_queue_conn(
        &tx,
        &ticket.tenant_id,
        "support_tickets",
        &ticket.id,
        "UPDATE",
        json!({ "id": ticket.id }),
    );
    tx.commit()?;

    record_audit_log_conn(
        &conn,
        &ticket.tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TICKET_COMMENT",
        "tickets",
        "INFO",
        Some("tickets"),
        Some(&ticket.id),
        &format!("Comentario agregado en ticket {}", ticket.folio),
        Some(json!({
            "id": ticket.id,
            "commentId": comment_id,
            "isInternal": is_internal
        })),
        "success",
    );

    let updated = get_ticket_conn(
        &conn,
        &TicketScope {
            tenant_id: Some(ticket.tenant_id),
            only_created_by: None,
        },
        &ticket.id,
    )?
    .ok_or_else(|| DesktopError::Business("Ticket no encontrado".into()))?;
    Ok(updated)
}

pub fn update(
    engine: &DesktopEngine,
    params_in: &UpdateTicketParams,
) -> Result<SupportTicket, DesktopError> {
    let sess = require_permission(engine, "tickets.create")?;
    let (scope, can_manage) = resolve_scope(&sess, params_in.tenant_id.as_deref());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let t = get_ticket_conn(&conn, &scope, params_in.id.trim())?
        .ok_or_else(|| DesktopError::Business("Ticket no encontrado".into()))?;

    if !can_manage {
        let has_other_fields = params_in.priority.is_some()
            || params_in.assigned_to.is_some()
            || params_in.resolution.is_some();
        let allowed_status = matches!(params_in.status.as_deref(), Some("open") | Some("closed"));
        if has_other_fields || !allowed_status {
            return Err(DesktopError::Forbidden("tickets.manage".into()));
        }
    }

    let mut sets = vec!["updated_at = datetime('now','utc')".to_string()];
    let mut args: Vec<SqlValue> = Vec::new();
    let mut events: Vec<String> = Vec::new();

    if let Some(ref raw_status) = params_in.status {
        let st = raw_status.trim();
        if !st.is_empty() && st != t.status {
            if !TICKET_STATUSES.contains(&st) {
                return Err(DesktopError::Business("Estado inválido".into()));
            }
            args.push(SqlValue::Text(st.to_string()));
            sets.push(format!("status = ?{}", args.len()));
            if st == "resolved" || st == "closed" {
                if t.resolved_at.is_none() {
                    sets.push("resolved_at = datetime('now','utc')".to_string());
                }
            } else {
                sets.push("resolved_at = NULL".to_string());
            }
            events.push(format!("Estado: {} → {st}", t.status));
        }
    }

    if let Some(ref raw_prio) = params_in.priority {
        let pr = raw_prio.trim();
        if !pr.is_empty() && pr != t.priority {
            if !TICKET_PRIORITIES.contains(&pr) {
                return Err(DesktopError::Business("Prioridad inválida".into()));
            }
            args.push(SqlValue::Text(pr.to_string()));
            sets.push(format!("priority = ?{}", args.len()));
            events.push(format!("Prioridad: {} → {pr}", t.priority));
        }
    }

    if let Some(ref assigned_opt) = params_in.assigned_to {
        let next_assigned = clean_opt(assigned_opt.as_deref());
        if next_assigned != t.assigned_to {
            if let Some(ref agent_id) = next_assigned {
                let agent: Option<(String, String)> = conn
                    .query_row(
                        "SELECT id, COALESCE(display_name, username)
                         FROM users
                         WHERE id = ?1 AND is_active = 1 AND (tenant_id = ?2 OR role = 'superadmin')
                         LIMIT 1",
                        params![agent_id, t.tenant_id],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()?;
                let Some((aid, aname)) = agent else {
                    return Err(DesktopError::Business(
                        "Usuario asignado no encontrado".into(),
                    ));
                };
                args.push(SqlValue::Text(aid));
                sets.push(format!("assigned_to = ?{}", args.len()));
                args.push(SqlValue::Text(aname.clone()));
                sets.push(format!("assigned_to_name = ?{}", args.len()));
                events.push(format!("Asignado a {aname}"));
                let status_omitted = params_in
                    .status
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .is_none();
                if t.status == "open" && status_omitted {
                    sets.push("status = 'in_progress'".to_string());
                    events.push("Estado: open → in_progress".to_string());
                }
            } else {
                sets.push("assigned_to = NULL".to_string());
                sets.push("assigned_to_name = NULL".to_string());
                events.push("Asignación removida".to_string());
            }
        }
    }

    if let Some(ref raw_res) = params_in.resolution {
        let trimmed = raw_res.trim();
        if trimmed != t.resolution.as_deref().unwrap_or("") {
            let res_val = if trimmed.is_empty() {
                SqlValue::Null
            } else {
                SqlValue::Text(trimmed.chars().take(5000).collect())
            };
            args.push(res_val);
            sets.push(format!("resolution = ?{}", args.len()));
            events.push("Resolución actualizada".to_string());
        }
    }

    if events.is_empty() {
        return Ok(t);
    }

    let user_name = if sess.display_name.trim().is_empty() {
        sess.username.clone()
    } else {
        sess.display_name.clone()
    };

    args.push(SqlValue::Text(t.id.clone()));
    let id_idx = args.len();
    args.push(SqlValue::Text(t.tenant_id.clone()));
    let tid_idx = args.len();

    let tx = conn.transaction()?;
    tx.execute(
        &format!(
            "UPDATE support_tickets SET {} WHERE id = ?{id_idx} AND tenant_id = ?{tid_idx}",
            sets.join(", ")
        ),
        rusqlite::params_from_iter(args),
    )?;

    for body in &events {
        let ev_id = insert_comment_conn(
            &tx,
            &t.id,
            &t.tenant_id,
            "event",
            Some(&sess.user_id),
            Some(&user_name),
            body,
            false,
        )?;
        enqueue_sync_queue_conn(
            &tx,
            &t.tenant_id,
            "support_ticket_comments",
            &ev_id,
            "CREATE",
            json!({ "id": ev_id, "ticketId": t.id }),
        );
    }

    enqueue_sync_queue_conn(
        &tx,
        &t.tenant_id,
        "support_tickets",
        &t.id,
        "UPDATE",
        json!({ "id": t.id }),
    );
    tx.commit()?;

    record_audit_log_conn(
        &conn,
        &t.tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "TICKET_UPDATE",
        "tickets",
        "INFO",
        Some("tickets"),
        Some(&t.id),
        &format!("Ticket actualizado {}: {}", t.folio, events.join("; ")),
        Some(json!({ "id": t.id, "events": events })),
        "success",
    );

    let updated = get_ticket_conn(
        &conn,
        &TicketScope {
            tenant_id: Some(t.tenant_id),
            only_created_by: None,
        },
        &t.id,
    )?
    .ok_or_else(|| DesktopError::Business("Ticket no encontrado".into()))?;
    Ok(updated)
}

pub fn stats(
    engine: &DesktopEngine,
    params_in: &TicketsTenantParams,
) -> Result<TicketStatsResult, DesktopError> {
    let sess = require_permission(engine, "tickets.manage")?;
    let (scope, _) = resolve_scope(&sess, params_in.tenant_id.as_deref());
    let mut where_parts = Vec::new();
    let mut args = Vec::new();
    scope_where(&scope, &mut where_parts, &mut args);

    let where_sql = if where_parts.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", where_parts.join(" AND "))
    };

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let res = conn.query_row(
        &format!(
            "SELECT COUNT(*) as total,
                    COALESCE(SUM(status = 'open'), 0),
                    COALESCE(SUM(status = 'in_progress'), 0),
                    COALESCE(SUM(status = 'waiting'), 0),
                    COALESCE(SUM(status = 'resolved'), 0),
                    COALESCE(SUM(status = 'closed'), 0),
                    COALESCE(SUM(priority = 'critical' AND status IN ('open','in_progress','waiting')), 0),
                    COALESCE(SUM(assigned_to IS NULL AND status IN ('open','in_progress','waiting')), 0)
             FROM support_tickets t {where_sql}"
        ),
        rusqlite::params_from_iter(args),
        |r| {
            Ok(TicketStatsResult {
                total: r.get(0)?,
                open: r.get(1)?,
                in_progress: r.get(2)?,
                waiting: r.get(3)?,
                resolved: r.get(4)?,
                closed: r.get(5)?,
                critical: r.get(6)?,
                unassigned: r.get(7)?,
            })
        },
    )?;
    Ok(res)
}

pub fn agents(
    engine: &DesktopEngine,
    params_in: &TicketsTenantParams,
) -> Result<Vec<TicketAgentRow>, DesktopError> {
    let sess = require_permission(engine, "tickets.manage")?;
    let (scope, _) = resolve_scope(&sess, params_in.tenant_id.as_deref());
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let mut out = Vec::new();
    if let Some(tid) = scope.tenant_id {
        let mut stmt = conn.prepare(
            "SELECT id, COALESCE(display_name, username) as name, role
             FROM users
             WHERE is_active = 1 AND role IN ('superadmin','admin','supervisor')
               AND (tenant_id = ?1 OR role = 'superadmin')
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map(params![tid], |r| {
            Ok(TicketAgentRow {
                id: r.get(0)?,
                name: r.get(1)?,
                role: r.get(2)?,
            })
        })?;
        for row in rows {
            out.push(row?);
        }
    } else {
        let mut stmt = conn.prepare(
            "SELECT id, COALESCE(display_name, username) as name, role
             FROM users
             WHERE is_active = 1 AND role IN ('superadmin','admin','supervisor')
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(TicketAgentRow {
                id: r.get(0)?,
                name: r.get(1)?,
                role: r.get(2)?,
            })
        })?;
        for row in rows {
            out.push(row?);
        }
    }

    Ok(out)
}
