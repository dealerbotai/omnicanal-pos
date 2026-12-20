use crate::error::DesktopError;
use crate::passwords::{hash_password, verify_password};
use crate::permissions::{is_valid_role, role_permissions, ALL_MODULE_IDS};
use crate::DesktopEngine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSession {
    pub user_id: String,
    pub tenant_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub permissions: Vec<String>,
    pub custom_permissions: Option<Vec<String>>,
    pub last_login_at: Option<String>,
    pub allowed_modules: Vec<String>,
    pub tenant_allowed_modules: Vec<String>,
    pub is_super_admin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAccountRow {
    pub id: String,
    pub tenant_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    pub is_active: i64,
    pub allowed_modules: Option<Vec<String>>,
    pub custom_permissions: Option<Vec<String>>,
    pub last_login_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginParams {
    pub username: String,
    pub password: String,
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub license_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUserInput {
    pub tenant_id: Option<String>,
    pub id: Option<String>,
    pub username: String,
    pub display_name: Option<String>,
    pub role: String,
    pub password: Option<String>,
    pub is_active: Option<bool>,
    pub allowed_modules: Option<Vec<String>>,
    pub custom_permissions: Option<Vec<String>>,
}

struct CandidateUser {
    id: String,
    tenant_id: String,
    username: String,
    display_name: String,
    role: String,
    is_active: i64,
    password_hash: String,
    allowed_modules: Option<Vec<String>>,
    custom_permissions: Option<Vec<String>>,
    last_login_at: Option<String>,
}

fn safe_parse_str_list(raw: Option<String>) -> Option<Vec<String>> {
    let raw = raw?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    serde_json::from_str::<Vec<String>>(trimmed).ok()
}

fn find_target_tenant_id(conn: &Connection, key_or_slug: &str) -> Option<String> {
    let clean = key_or_slug.trim();
    if clean.is_empty() {
        return None;
    }
    let upper = clean.to_ascii_uppercase();
    conn.query_row(
        "SELECT t.id FROM tenants t
         LEFT JOIN licenses l ON l.tenant_id = t.id
         WHERE UPPER(TRIM(IFNULL(t.license_key,''))) = ?1
            OR UPPER(TRIM(IFNULL(l.license_key,''))) = ?1
            OR LOWER(t.slug) = LOWER(?2)
            OR LOWER(t.id) = LOWER(?2)
         LIMIT 1",
        params![upper, clean],
        |r| r.get(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn load_candidates(
    conn: &Connection,
    username: &str,
    tenant_id: Option<&str>,
    license_key: Option<&str>,
) -> Result<Vec<CandidateUser>, DesktopError> {
    let mut target_tenant = license_key
        .and_then(|k| find_target_tenant_id(conn, k))
        .or_else(|| tenant_id.and_then(|t| find_target_tenant_id(conn, t)));
    if target_tenant.is_none() {
        if let Some(t) = tenant_id.map(str::trim).filter(|s| !s.is_empty()) {
            target_tenant = Some(t.to_string());
        }
    }

    let mut out = Vec::new();
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<CandidateUser> {
        Ok(CandidateUser {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            username: r.get(2)?,
            display_name: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
            role: r.get(4)?,
            is_active: r.get(5)?,
            password_hash: r.get(6)?,
            allowed_modules: safe_parse_str_list(r.get(7)?),
            custom_permissions: safe_parse_str_list(r.get(8)?),
            last_login_at: r.get(9)?,
        })
    };

    if let Some(ref tid) = target_tenant {
        let mut stmt = conn.prepare(
            "SELECT id, tenant_id, username, display_name, role, is_active, password_hash, allowed_modules, custom_permissions, last_login_at
             FROM users WHERE tenant_id = ?1 AND username = ?2",
        )?;
        let rows = stmt.query_map(params![tid, username], map_row)?;
        for r in rows {
            out.push(r?);
        }
    }

    let mut stmt_other = conn.prepare(
        "SELECT u.id, u.tenant_id, u.username, u.display_name, u.role, u.is_active, u.password_hash, u.allowed_modules, u.custom_permissions, u.last_login_at
         FROM users u
         LEFT JOIN tenants t ON t.id = u.tenant_id
         WHERE u.username = ?1
         ORDER BY (u.role = 'superadmin') DESC,
                  (u.tenant_id <> 'eskinboots' AND u.tenant_id <> 'system') DESC,
                  t.created_at DESC",
    )?;
    let rows_other = stmt_other.query_map(params![username], map_row)?;
    for r in rows_other {
        let cand = r?;
        if !out.iter().any(|x| x.id == cand.id) {
            out.push(cand);
        }
    }
    Ok(out)
}

pub fn record_audit_log_conn(
    conn: &Connection,
    tenant_id: &str,
    user_id: Option<&str>,
    username: &str,
    user_role: &str,
    action: &str,
    module: &str,
    severity: &str,
    entity_type: Option<&str>,
    entity_id: Option<&str>,
    description: &str,
    details: Option<Value>,
    status: &str,
) {
    let id = Uuid::new_v4().to_string();
    let details_json = details.map(|v| v.to_string());
    let _ = conn.execute(
        "INSERT INTO system_audit_logs (
            id, tenant_id, user_id, username, user_role, action, module, severity,
            entity_type, entity_id, description, details_json, status, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, datetime('now','utc'))",
        params![
            id,
            tenant_id,
            user_id,
            username,
            user_role,
            action,
            module,
            severity,
            entity_type,
            entity_id,
            description,
            details_json,
            status
        ],
    );
}

pub fn login_local(engine: &DesktopEngine, params: &LoginParams) -> Result<AuthSession, DesktopError> {
    let clean_username = params.username.trim().to_ascii_lowercase();
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;

    let candidates = load_candidates(
        &conn,
        &clean_username,
        params.tenant_id.as_deref(),
        params.license_key.as_deref(),
    )?;

    let mut matched: Option<CandidateUser> = None;
    for cand in candidates {
        if cand.is_active == 1 && verify_password(&params.password, &cand.password_hash) {
            matched = Some(cand);
            break;
        }
    }

    let Some(user) = matched else {
        let fallback_tenant = params
            .tenant_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("eskinboots");
        record_audit_log_conn(
            &conn,
            fallback_tenant,
            None,
            if clean_username.is_empty() {
                "desconocido"
            } else {
                &clean_username
            },
            "anonimo",
            "LOGIN_FALLIDO",
            "auth",
            "SECURITY",
            Some("auth"),
            Some(&clean_username),
            "Intento de inicio de sesión rechazado: Usuario o contraseña incorrectos",
            None,
            "blocked",
        );
        return Err(DesktopError::Business(
            "Usuario o contraseña incorrectos".into(),
        ));
    };

    let tenant_row: Option<(String, i64, String, Option<String>)> = conn
        .query_row(
            "SELECT name, is_active, license_status, allowed_modules FROM tenants WHERE id = ?1",
            params![user.tenant_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;

    if user.role != "superadmin" {
        if let Some((t_name, t_active, lic_status, _)) = &tenant_row {
            if *t_active != 1 {
                return Err(DesktopError::Business(format!(
                    "La empresa \"{t_name}\" se encuentra inactiva. Contacte al administrador."
                )));
            }
            if lic_status == "suspended" {
                return Err(DesktopError::Business(format!(
                    "La licencia de la empresa \"{t_name}\" está suspendida."
                )));
            }
            if lic_status == "expired" {
                return Err(DesktopError::Business(format!(
                    "La licencia de la empresa \"{t_name}\" ha vencido."
                )));
            }
        }
    }

    let all_mods: Vec<String> = ALL_MODULE_IDS.iter().map(|s| (*s).to_string()).collect();
    let (tenant_allowed_modules, allowed_modules) = if user.role == "superadmin" {
        let mut mods = all_mods.clone();
        if !mods.iter().any(|m| m == "licenses") {
            mods.push("licenses".to_string());
        }
        (mods.clone(), mods)
    } else {
        let lic_raw: Option<String> = conn
            .query_row(
                "SELECT allowed_modules FROM licenses WHERE tenant_id = ?1 LIMIT 1",
                params![user.tenant_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();

        let mut t_mods = all_mods.clone();
        if let Some(parsed) = tenant_row
            .as_ref()
            .and_then(|t| safe_parse_str_list(t.3.clone()))
            .or_else(|| safe_parse_str_list(lic_raw.clone()))
        {
            if !parsed.is_empty() {
                if parsed.iter().any(|m| m == "*") {
                    t_mods = all_mods.clone();
                } else {
                    t_mods = parsed;
                }
            }
        }
        if let Some(lic_parsed) = safe_parse_str_list(lic_raw) {
            for m in lic_parsed {
                if !t_mods.contains(&m) {
                    t_mods.push(m);
                }
            }
        }

        let mut u_mods = t_mods.clone();
        if let Some(ref user_mods) = user.allowed_modules {
            if !user_mods.is_empty() {
                u_mods.retain(|m| user_mods.contains(m));
            }
        }
        (t_mods, u_mods)
    };

    let effective_permissions = if user.role == "superadmin" {
        role_permissions("superadmin")
    } else if let Some(ref cp) = user.custom_permissions {
        if !cp.is_empty() {
            cp.clone()
        } else {
            role_permissions(&user.role)
        }
    } else {
        role_permissions(&user.role)
    };

    let _ = conn.execute(
        "UPDATE users SET last_login_at = datetime('now','utc'), updated_at = datetime('now','utc') WHERE id = ?1",
        params![user.id],
    );

    let display_name = if user.display_name.trim().is_empty() {
        user.username.clone()
    } else {
        user.display_name.clone()
    };

    let sess = AuthSession {
        user_id: user.id.clone(),
        tenant_id: user.tenant_id.clone(),
        username: user.username.clone(),
        display_name: display_name.clone(),
        role: user.role.clone(),
        permissions: effective_permissions,
        custom_permissions: user.custom_permissions.clone(),
        last_login_at: user.last_login_at.clone(),
        allowed_modules,
        tenant_allowed_modules,
        is_super_admin: user.role == "superadmin",
    };

    record_audit_log_conn(
        &conn,
        &sess.tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "LOGIN_EXITOSO",
        "auth",
        "INFO",
        Some("user"),
        Some(&sess.user_id),
        &format!("Inicio de sesión exitoso (Tauri Rust): {display_name} ({})", sess.role),
        None,
        "success",
    );

    let mut sess_guard = engine.session.lock().map_err(|_| DesktopError::Poisoned)?;
    *sess_guard = Some(sess.clone());
    Ok(sess)
}

pub fn logout(engine: &DesktopEngine) -> Result<(), DesktopError> {
    let prev = {
        let mut sess_guard = engine.session.lock().map_err(|_| DesktopError::Poisoned)?;
        sess_guard.take()
    };
    if let Some(p) = prev {
        if let Ok(conn) = engine.conn.lock() {
            record_audit_log_conn(
                &conn,
                &p.tenant_id,
                Some(&p.user_id),
                &p.username,
                &p.role,
                "LOGOUT",
                "auth",
                "INFO",
                Some("user"),
                Some(&p.user_id),
                &format!("Cierre de sesión de {}", p.username),
                None,
                "success",
            );
        }
    }
    Ok(())
}

pub fn get_session(engine: &DesktopEngine) -> Result<Option<AuthSession>, DesktopError> {
    let current = {
        let guard = engine.session.lock().map_err(|_| DesktopError::Poisoned)?;
        guard.clone()
    };
    let Some(mut sess) = current else {
        return Ok(None);
    };

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let row: Option<(String, i64, Option<String>, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT role, is_active, allowed_modules, custom_permissions, display_name
             FROM users WHERE id = ?1 AND tenant_id = ?2 LIMIT 1",
            params![sess.user_id, sess.tenant_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;

    let Some((role, is_active, _u_mods, c_perms, disp)) = row else {
        drop(conn);
        let mut guard = engine.session.lock().map_err(|_| DesktopError::Poisoned)?;
        *guard = None;
        return Ok(None);
    };

    if is_active != 1 {
        drop(conn);
        let mut guard = engine.session.lock().map_err(|_| DesktopError::Poisoned)?;
        *guard = None;
        return Ok(None);
    }

    sess.role = role.clone();
    sess.is_super_admin = role == "superadmin";
    if let Some(d) = disp {
        if !d.trim().is_empty() {
            sess.display_name = d;
        }
    }
    let parsed_custom = safe_parse_str_list(c_perms);
    sess.permissions = if sess.is_super_admin {
        role_permissions("superadmin")
    } else if let Some(ref cp) = parsed_custom {
        if !cp.is_empty() {
            cp.clone()
        } else {
            role_permissions(&role)
        }
    } else {
        role_permissions(&role)
    };
    Ok(Some(sess))
}

pub fn require_auth(engine: &DesktopEngine) -> Result<AuthSession, DesktopError> {
    get_session(engine)?.ok_or(DesktopError::Unauthorized)
}

pub fn require_permission(
    engine: &DesktopEngine,
    permission: &str,
) -> Result<AuthSession, DesktopError> {
    let sess = require_auth(engine)?;
    if sess.is_super_admin || sess.permissions.iter().any(|p| p == permission) {
        Ok(sess)
    } else {
        Err(DesktopError::Forbidden(permission.to_string()))
    }
}

pub fn resolve_tenant_id(
    engine: &DesktopEngine,
    requested: Option<&str>,
) -> Result<String, DesktopError> {
    let sess_opt = get_session(engine)?;
    if let Some(sess) = sess_opt {
        if sess.is_super_admin {
            if let Some(req) = requested.map(str::trim).filter(|s| !s.is_empty()) {
                return Ok(req.to_string());
            }
            if sess.tenant_id != "system" && !sess.tenant_id.is_empty() {
                return Ok(sess.tenant_id);
            }
            return Ok("eskinboots".to_string());
        }
        return Ok(sess.tenant_id);
    }
    Ok(requested
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("eskinboots")
        .to_string())
}

pub fn resolve_warehouse_id(
    conn: &Connection,
    tenant_id: &str,
    requested: Option<&str>,
) -> Result<String, DesktopError> {
    if let Some(req) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        if req == "main" {
            let main_id: Option<String> = conn
                .query_row(
                    "SELECT id FROM warehouses WHERE tenant_id = ?1 AND code = 'main' LIMIT 1",
                    params![tenant_id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(id) = main_id {
                return Ok(id);
            }
        }
        let exact: Option<String> = conn
            .query_row(
                "SELECT id FROM warehouses WHERE tenant_id = ?1 AND (id = ?2 OR code = ?2) LIMIT 1",
                params![tenant_id, req],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = exact {
            return Ok(id);
        }
    }

    let default_wh: Option<String> = conn
        .query_row(
            "SELECT id FROM warehouses WHERE tenant_id = ?1 ORDER BY is_default DESC, (code = 'main') DESC, created_at ASC LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(default_wh.unwrap_or_else(|| {
        if tenant_id == "eskinboots" {
            "main".to_string()
        } else {
            format!("{tenant_id}-wh-main")
        }
    }))
}

pub fn list_users(
    engine: &DesktopEngine,
    requested_tenant: Option<&str>,
) -> Result<Vec<UserAccountRow>, DesktopError> {
    let _ = require_permission(engine, "users.view")?;
    let tenant_id = resolve_tenant_id(engine, requested_tenant)?;
    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut stmt = conn.prepare(
        "SELECT id, tenant_id, username, display_name, role, is_active, allowed_modules, custom_permissions, last_login_at, created_at, updated_at
         FROM users WHERE tenant_id = ?1 ORDER BY username ASC",
    )?;
    let rows = stmt.query_map(params![tenant_id], |r| {
        Ok(UserAccountRow {
            id: r.get(0)?,
            tenant_id: r.get(1)?,
            username: r.get(2)?,
            display_name: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
            role: r.get(4)?,
            is_active: r.get(5)?,
            allowed_modules: safe_parse_str_list(r.get(6)?),
            custom_permissions: safe_parse_str_list(r.get(7)?),
            last_login_at: r.get(8)?,
            created_at: r.get(9)?,
            updated_at: r.get(10)?,
        })
    })?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

pub fn save_user(
    engine: &DesktopEngine,
    input: &AuthUserInput,
) -> Result<Option<UserAccountRow>, DesktopError> {
    let sess = require_permission(engine, "users.manage")?;
    let tenant_id = resolve_tenant_id(engine, input.tenant_id.as_deref())?;
    let username = input.username.trim().to_ascii_lowercase();
    if username.len() < 3 || username.len() > 32 {
        return Err(DesktopError::Business(
            "El usuario debe tener de 3 a 32 caracteres".into(),
        ));
    }
    if !username
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
    {
        return Err(DesktopError::Business(
            "El usuario solo admite letras, números, ., _ o -".into(),
        ));
    }
    if !is_valid_role(&input.role) {
        return Err(DesktopError::Business("Rol inválido".into()));
    }
    if let Some(ref pwd) = input.password {
        if !pwd.is_empty() && pwd.len() < 6 {
            return Err(DesktopError::Business(
                "La contraseña debe tener al menos 6 caracteres".into(),
            ));
        }
    }

    let display_name = input
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&username)
        .to_string();
    let modules_json = input
        .allowed_modules
        .as_ref()
        .filter(|m| !m.is_empty())
        .map(serde_json::to_string)
        .transpose()?;
    let custom_perms_json = input
        .custom_permissions
        .as_ref()
        .filter(|p| !p.is_empty())
        .map(serde_json::to_string)
        .transpose()?;
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let dup: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE tenant_id = ?1 AND username = ?2 AND id <> ?3 LIMIT 1",
            params![tenant_id, username, input.id.as_deref().unwrap_or("")],
            |r| r.get(0),
        )
        .optional()?;
    if dup.is_some() {
        return Err(DesktopError::Business(format!(
            "Ya existe el usuario \"{username}\""
        )));
    }

    let user_id = if let Some(ref existing_id) = input.id {
        if let Some(ref pwd) = input.password {
            if !pwd.is_empty() {
                conn.execute(
                    "UPDATE users SET username=?1, display_name=?2, role=?3, is_active=?4, allowed_modules=?5, custom_permissions=?6, password_hash=?7, updated_at=datetime('now','utc')
                     WHERE id=?8 AND tenant_id=?9",
                    params![username, display_name, input.role, is_active, modules_json, custom_perms_json, hash_password(pwd), existing_id, tenant_id],
                )?;
            } else {
                conn.execute(
                    "UPDATE users SET username=?1, display_name=?2, role=?3, is_active=?4, allowed_modules=?5, custom_permissions=?6, updated_at=datetime('now','utc')
                     WHERE id=?7 AND tenant_id=?8",
                    params![username, display_name, input.role, is_active, modules_json, custom_perms_json, existing_id, tenant_id],
                )?;
            }
        } else {
            conn.execute(
                "UPDATE users SET username=?1, display_name=?2, role=?3, is_active=?4, allowed_modules=?5, custom_permissions=?6, updated_at=datetime('now','utc')
                 WHERE id=?7 AND tenant_id=?8",
                params![username, display_name, input.role, is_active, modules_json, custom_perms_json, existing_id, tenant_id],
            )?;
        }
        existing_id.clone()
    } else {
        let pwd = input
            .password
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| DesktopError::Business("La contraseña es obligatoria".into()))?;
        let new_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, custom_permissions, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now','utc'), datetime('now','utc'))",
            params![new_id, tenant_id, username, hash_password(pwd), display_name, input.role, is_active, modules_json, custom_perms_json],
        )?;
        new_id
    };

    record_audit_log_conn(
        &conn,
        &tenant_id,
        Some(&sess.user_id),
        &sess.username,
        &sess.role,
        "USERS_SAVE",
        "auth",
        "INFO",
        Some("user"),
        Some(&user_id),
        &format!("Usuario guardado: {username}"),
        None,
        "success",
    );

    let saved = conn
        .query_row(
            "SELECT id, tenant_id, username, display_name, role, is_active, allowed_modules, custom_permissions, last_login_at, created_at, updated_at
             FROM users WHERE id = ?1 AND tenant_id = ?2 LIMIT 1",
            params![user_id, tenant_id],
            |r| {
                Ok(UserAccountRow {
                    id: r.get(0)?,
                    tenant_id: r.get(1)?,
                    username: r.get(2)?,
                    display_name: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    role: r.get(4)?,
                    is_active: r.get(5)?,
                    allowed_modules: safe_parse_str_list(r.get(6)?),
                    custom_permissions: safe_parse_str_list(r.get(7)?),
                    last_login_at: r.get(8)?,
                    created_at: r.get(9)?,
                    updated_at: r.get(10)?,
                })
            },
        )
        .optional()?;
    Ok(saved)
}
