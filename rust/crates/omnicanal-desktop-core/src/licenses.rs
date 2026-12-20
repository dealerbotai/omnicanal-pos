use crate::auth::{get_session, require_permission};
use crate::error::DesktopError;
use crate::passwords::hash_password;
use crate::permissions::ALL_MODULE_IDS;
use crate::DesktopEngine;
use chrono::{Duration, Utc};
use rand::Rng;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantAdminSummary {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub is_active: bool,
    pub allowed_modules: Option<Vec<String>>,
    pub custom_permissions: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantLicenseInfo {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub is_active: bool,
    pub plan: String,
    pub license_key: Option<String>,
    pub license_status: String,
    pub license_expires_at: Option<String>,
    pub allowed_modules: Vec<String>,
    pub max_users: i64,
    pub max_warehouses: i64,
    pub admin_user: Option<TenantAdminSummary>,
    pub created_at: String,
    pub updated_at: String,
    pub supabase_sync_status: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTenantLicenseInput {
    pub tenant_id: Option<String>,
    pub slug: String,
    pub name: String,
    pub is_active: Option<bool>,
    pub plan: Option<String>,
    pub license_key: Option<String>,
    pub license_status: Option<String>,
    pub license_expires_at: Option<String>,
    pub allowed_modules: Option<Vec<String>>,
    pub max_users: Option<i64>,
    pub max_warehouses: Option<i64>,
    pub admin_username: Option<String>,
    pub admin_password: Option<String>,
    pub admin_display_name: Option<String>,
    pub admin_allowed_modules: Option<Vec<String>>,
    pub admin_custom_permissions: Option<Vec<String>>,
}

fn parse_str_list(raw: Option<String>, fallback: Vec<String>) -> Vec<String> {
    if let Some(s) = raw {
        if let Ok(v) = serde_json::from_str::<Vec<String>>(&s) {
            return v;
        }
    }
    fallback
}

fn generate_license_key(slug: &str, plan: &str) -> String {
    let clean_slug: String = slug
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(6)
        .collect::<String>()
        .to_ascii_uppercase();
    let clean_slug = if clean_slug.is_empty() {
        "OMNI".to_string()
    } else {
        clean_slug
    };
    let clean_plan: String = plan
        .chars()
        .take(4)
        .collect::<String>()
        .to_ascii_uppercase();
    let mut rng = rand::thread_rng();
    let mut part = || -> String {
        (0..4)
            .map(|_| {
                let idx = rng.gen_range(0..36);
                char::from_digit(idx, 36).unwrap_or('X').to_ascii_uppercase()
            })
            .collect()
    };
    let year = Utc::now().format("%Y");
    let p1 = part();
    let p2 = part();
    format!("OMNI-{clean_slug}-{clean_plan}-{year}-{p1}-{p2}")
}

fn list_all_tenants_conn(conn: &Connection) -> Result<Vec<TenantLicenseInfo>, DesktopError> {
    let all_mods: Vec<String> = ALL_MODULE_IDS.iter().map(|s| (*s).to_string()).collect();
    let mut stmt = conn.prepare(
        "SELECT id, slug, name, is_active, plan, license_key, license_status, license_expires_at,
                allowed_modules, max_users, max_warehouses, supabase_sync_status, created_at, updated_at
         FROM tenants WHERE id <> 'system' ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, Option<String>>(6)?,
            r.get::<_, Option<String>>(7)?,
            r.get::<_, Option<String>>(8)?,
            r.get::<_, Option<i64>>(9)?,
            r.get::<_, Option<i64>>(10)?,
            r.get::<_, Option<String>>(11)?,
            r.get::<_, String>(12)?,
            r.get::<_, String>(13)?,
        ))
    })?;

    let mut out = Vec::new();
    for item in rows {
        let (
            id,
            slug,
            name,
            is_active,
            plan,
            license_key,
            license_status,
            license_expires_at,
            allowed_modules_raw,
            max_users,
            max_warehouses,
            sync_status,
            created_at,
            updated_at,
        ) = item?;
        let tenant_mods = parse_str_list(allowed_modules_raw, all_mods.clone());

        let admin_row: Option<(String, String, Option<String>, i64, Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT id, username, display_name, is_active, allowed_modules, custom_permissions
                 FROM users WHERE tenant_id = ?1 AND role = 'admin' ORDER BY created_at ASC LIMIT 1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?;

        let admin_user = admin_row.map(|(aid, uname, dname, a_active, a_mods, a_perms)| {
            TenantAdminSummary {
                id: aid,
                username: uname.clone(),
                display_name: dname.unwrap_or(uname),
                is_active: a_active == 1,
                allowed_modules: Some(parse_str_list(a_mods, tenant_mods.clone())),
                custom_permissions: a_perms.and_then(|p| serde_json::from_str(&p).ok()),
            }
        });

        out.push(TenantLicenseInfo {
            id,
            slug,
            name,
            is_active: is_active == 1,
            plan: plan.unwrap_or_else(|| "business".into()),
            license_key,
            license_status: license_status.unwrap_or_else(|| "active".into()),
            license_expires_at,
            allowed_modules: tenant_mods,
            max_users: max_users.unwrap_or(5),
            max_warehouses: max_warehouses.unwrap_or(3),
            admin_user,
            created_at,
            updated_at,
            supabase_sync_status: Some(sync_status.unwrap_or_else(|| "synced_local".into())),
        });
    }
    Ok(out)
}

pub fn list_licenses(engine: &DesktopEngine) -> Result<Vec<TenantLicenseInfo>, DesktopError> {
    let sess = get_session(engine)?;
    let can_see_secrets = sess
        .as_ref()
        .map(|s| s.is_super_admin || s.permissions.iter().any(|p| p == "licenses.view"))
        .unwrap_or(false);

    let conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let mut rows = list_all_tenants_conn(&conn)?;
    if !can_see_secrets {
        for r in &mut rows {
            r.license_key = None;
            r.admin_user = None;
        }
    }
    Ok(rows)
}

pub fn save_license(
    engine: &DesktopEngine,
    input: &SaveTenantLicenseInput,
) -> Result<TenantLicenseInfo, DesktopError> {
    let _ = require_permission(engine, "licenses.manage")?;
    let clean_slug = input.slug.trim().to_ascii_lowercase().replace(' ', "-");
    let clean_name = input.name.trim().to_string();
    if clean_slug.is_empty() {
        return Err(DesktopError::Business(
            "El identificador (slug) de la empresa es obligatorio".into(),
        ));
    }
    if clean_name.is_empty() {
        return Err(DesktopError::Business(
            "La razón social o nombre comercial es obligatorio".into(),
        ));
    }

    let all_mods: Vec<String> = ALL_MODULE_IDS.iter().map(|s| (*s).to_string()).collect();
    let mods_list = input
        .allowed_modules
        .as_ref()
        .filter(|m| !m.is_empty())
        .cloned()
        .unwrap_or(all_mods);
    let mods_json = serde_json::to_string(&mods_list)?;
    let plan = input
        .plan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("business")
        .to_string();
    let license_key = input
        .license_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| generate_license_key(&clean_slug, &plan));
    let license_status = input
        .license_status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("active")
        .to_string();
    let max_users = input.max_users.unwrap_or(5).max(1);
    let max_warehouses = input.max_warehouses.unwrap_or(3).max(1);
    let is_active = if input.is_active == Some(false) { 0i64 } else { 1i64 };
    let expires_at = input
        .license_expires_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| (Utc::now() + Duration::days(365)).to_rfc3339());

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    let tenant_id = if let Some(ref tid) = input.tenant_id {
        let exists: Option<String> = tx
            .query_row("SELECT id FROM tenants WHERE id = ?1", params![tid], |r| r.get(0))
            .optional()?;
        if exists.is_none() {
            return Err(DesktopError::Business("Empresa no encontrada".into()));
        }
        let dup: Option<String> = tx
            .query_row(
                "SELECT id FROM tenants WHERE slug = ?1 AND id <> ?2",
                params![clean_slug, tid],
                |r| r.get(0),
            )
            .optional()?;
        if dup.is_some() {
            return Err(DesktopError::Business(format!(
                "El slug \"{clean_slug}\" ya está en uso por otra empresa"
            )));
        }
        tx.execute(
            "UPDATE tenants SET slug=?1, name=?2, is_active=?3, plan=?4, license_key=?5, license_status=?6,
             license_expires_at=?7, allowed_modules=?8, max_users=?9, max_warehouses=?10, updated_at=datetime('now','utc')
             WHERE id=?11",
            params![clean_slug, clean_name, is_active, plan, license_key, license_status, expires_at, mods_json, max_users, max_warehouses, tid],
        )?;
        tid.clone()
    } else {
        let dup: Option<String> = tx
            .query_row(
                "SELECT id FROM tenants WHERE slug = ?1",
                params![clean_slug],
                |r| r.get(0),
            )
            .optional()?;
        if dup.is_some() {
            return Err(DesktopError::Business(format!(
                "Ya existe una empresa con el identificador \"{clean_slug}\""
            )));
        }
        let tid = clean_slug.clone();
        tx.execute(
            "INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, license_expires_at, allowed_modules, max_users, max_warehouses, supabase_sync_status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'ready_for_cloud', datetime('now','utc'), datetime('now','utc'))",
            params![tid, clean_slug, clean_name, is_active, plan, license_key, license_status, expires_at, mods_json, max_users, max_warehouses],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
             VALUES (?1, ?2, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))",
            params![format!("{tid}-wh-main"), tid],
        )?;
        tid
    };

    let lic_id: Option<String> = tx
        .query_row(
            "SELECT id FROM licenses WHERE tenant_id = ?1 LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(lid) = lic_id {
        tx.execute(
            "UPDATE licenses SET license_key=?1, plan=?2, status=?3, allowed_modules=?4, max_users=?5, max_warehouses=?6, valid_until=?7, updated_at=datetime('now','utc') WHERE id=?8",
            params![license_key, plan, license_status, mods_json, max_users, max_warehouses, expires_at, lid],
        )?;
    } else {
        tx.execute(
            "INSERT INTO licenses (id, tenant_id, license_key, plan, status, allowed_modules, max_users, max_warehouses, valid_from, valid_until, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now','utc'), ?9, datetime('now','utc'), datetime('now','utc'))",
            params![Uuid::new_v4().to_string(), tenant_id, license_key, plan, license_status, mods_json, max_users, max_warehouses, expires_at],
        )?;
    }

    if let Some(ref raw_admin_user) = input.admin_username {
        let admin_user = raw_admin_user.trim().to_ascii_lowercase();
        if !admin_user.is_empty() {
            let admin_display = input
                .admin_display_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("Admin {clean_name}"));
            let admin_mods = input
                .admin_allowed_modules
                .as_ref()
                .filter(|m| !m.is_empty())
                .map(serde_json::to_string)
                .transpose()?
                .unwrap_or_else(|| mods_json.clone());
            let admin_perms = input
                .admin_custom_permissions
                .as_ref()
                .filter(|p| !p.is_empty())
                .map(serde_json::to_string)
                .transpose()?;

            let current_admin: Option<String> = tx
                .query_row(
                    "SELECT id FROM users WHERE tenant_id = ?1 AND role = 'admin' LIMIT 1",
                    params![tenant_id],
                    |r| r.get(0),
                )
                .optional()?;

            if let Some(aid) = current_admin {
                if let Some(ref pwd) = input.admin_password {
                    if pwd.trim().len() >= 6 {
                        tx.execute(
                            "UPDATE users SET username=?1, display_name=?2, password_hash=?3, allowed_modules=?4, custom_permissions=COALESCE(?5, custom_permissions), updated_at=datetime('now','utc') WHERE id=?6",
                            params![admin_user, admin_display, hash_password(pwd.trim()), admin_mods, admin_perms, aid],
                        )?;
                    } else {
                        tx.execute(
                            "UPDATE users SET username=?1, display_name=?2, allowed_modules=?3, custom_permissions=COALESCE(?4, custom_permissions), updated_at=datetime('now','utc') WHERE id=?5",
                            params![admin_user, admin_display, admin_mods, admin_perms, aid],
                        )?;
                    }
                } else {
                    tx.execute(
                        "UPDATE users SET username=?1, display_name=?2, allowed_modules=?3, custom_permissions=COALESCE(?4, custom_permissions), updated_at=datetime('now','utc') WHERE id=?5",
                        params![admin_user, admin_display, admin_mods, admin_perms, aid],
                    )?;
                }
            } else {
                let raw_pwd = input
                    .admin_password
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("admin123");
                if raw_pwd.len() < 6 {
                    return Err(DesktopError::Business(
                        "La contraseña del administrador debe tener mínimo 6 caracteres".into(),
                    ));
                }
                tx.execute(
                    "INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, custom_permissions, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'admin', 1, ?6, ?7, datetime('now','utc'), datetime('now','utc'))",
                    params![Uuid::new_v4().to_string(), tenant_id, admin_user, hash_password(raw_pwd), admin_display, admin_mods, admin_perms],
                )?;
            }
        }
    }

    tx.commit()?;
    let list = list_all_tenants_conn(&conn)?;
    list.into_iter()
        .find(|t| t.id == tenant_id)
        .ok_or_else(|| DesktopError::Business("Error recuperando la empresa guardada".into()))
}

pub fn delete_license(engine: &DesktopEngine, tenant_id: &str) -> Result<bool, DesktopError> {
    let _ = require_permission(engine, "licenses.manage")?;
    let tid = tenant_id.trim();
    if tid.is_empty() || tid == "system" || tid == "eskinboots" {
        return Err(DesktopError::Business(
            "No es posible eliminar las empresas principales del sistema".into(),
        ));
    }

    let mut conn = engine.conn.lock().map_err(|_| DesktopError::Poisoned)?;
    let tx = conn.transaction()?;

    // Borrado ordenado de tablas hijas para respetar FKs sin errores
    let tables = [
        "codi_charge_payments",
        "codi_webhook_events",
        "codi_charges",
        "sale_payments",
        "sale_items",
        "sales",
        "pos_sessions",
        "transfer_items",
        "stock_transfers",
        "purchase_order_items",
        "purchase_orders",
        "inventory",
        "product_variants",
        "products",
        "sales_channels",
        "label_templates",
        "laundry_supply_sale_items",
        "laundry_supply_sales",
        "laundry_supplies",
        "laundry_order_items",
        "laundry_orders",
        "laundry_rentals",
        "laundry_machines",
        "laundry_services_catalog",
        "production_piochas",
        "production_department_progress",
        "production_piecework_logs",
        "production_piecework_rates",
        "production_supplier_invoices",
        "production_material_dispatch_items",
        "production_material_dispatches",
        "production_cards",
        "production_work_orders",
        "production_order_items",
        "production_orders",
        "production_schedules",
        "production_material_purchase_items",
        "production_material_purchases",
        "production_materials",
        "production_material_suppliers",
        "tannery_outputs",
        "tannery_batch_consumptions",
        "tannery_batches",
        "tannery_recipe_items",
        "tannery_recipes",
        "tannery_chemicals",
        "product_technical_sheets",
        "biometric_logs",
        "biometric_devices",
        "biometric_profiles",
        "hr_payrolls",
        "hr_incidents",
        "hr_employees",
        "hr_departments",
        "support_ticket_comments",
        "support_tickets",
        "system_audit_logs",
        "customers",
        "suppliers",
        "pb_sync_outbox",
        "sync_queue",
        "sync_tombstones",
        "users",
        "warehouses",
        "licenses",
    ];
    for tbl in tables {
        let _ = tx.execute(&format!("DELETE FROM {tbl} WHERE tenant_id = ?1"), params![tid]);
    }
    let _ = tx.execute("DELETE FROM pb_sync_cursors WHERE tenant_id = ?1", params![tid]);
    tx.execute("DELETE FROM tenants WHERE id = ?1", params![tid])?;
    tx.commit()?;
    Ok(true)
}
