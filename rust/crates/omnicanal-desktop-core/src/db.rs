use crate::error::DesktopError;
use crate::passwords::hash_password;
use crate::permissions::ALL_MODULE_IDS;
use omnicanal_core::SYNC_TABLES_ORDERED;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const SCHEMA_SQL: &str = include_str!("../../../schema.sql");

/// Resuelve la ruta histórica `pos.db` compatible con Electron (`%APPDATA%\eskinboots-pos\pos.db`).
pub fn resolve_default_pos_db_path() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let trimmed = appdata.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("eskinboots-pos").join("pos.db");
            }
        }
    }
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("eskinboots-pos").join("pos.db");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("eskinboots-pos")
            .join("pos.db");
    }
    PathBuf::from("eskinboots-pos").join("pos.db")
}

fn try_seed_from_packaged_db(db_path: &Path) {
    if db_path.exists() {
        return;
    }
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources").join("seed-database.db"));
            candidates.push(dir.join("seed-database.db"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("resources").join("seed-database.db"));
    }
    for cand in candidates {
        if cand.exists() {
            if std::fs::copy(&cand, db_path).is_ok() {
                break;
            }
        }
    }
}

fn get_table_columns(conn: &Connection, table: &str) -> Result<HashSet<String>, DesktopError> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(1))?;
    let mut set = HashSet::new();
    for col in rows {
        set.insert(col?);
    }
    Ok(set)
}

fn add_column_if_missing(
    conn: &Connection,
    table: &str,
    column: &str,
    col_type: &str,
) -> Result<(), DesktopError> {
    let cols = get_table_columns(conn, table)?;
    if !cols.contains(column) {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {column} {col_type};"))?;
    }
    Ok(())
}

pub fn open_and_migrate_pos_db(db_path: &Path) -> Result<Connection, DesktopError> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    try_seed_from_packaged_db(db_path);

    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;
         PRAGMA busy_timeout = 5000;
         PRAGMA cache_size = -16000;",
    )?;

    run_migrations(&conn)?;
    seed_defaults(&conn)?;
    install_pb_outbox_triggers(&conn)?;
    Ok(conn)
}

fn run_migrations(conn: &Connection) -> Result<(), DesktopError> {
    conn.execute_batch(SCHEMA_SQL)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS product_technical_sheets (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          product_id TEXT,
          model_name TEXT NOT NULL,
          folio TEXT NOT NULL,
          project_name TEXT,
          stage TEXT,
          design_id TEXT,
          customer_ref TEXT,
          color_name TEXT,
          line TEXT,
          last_code TEXT,
          gender TEXT,
          photos_json TEXT,
          specifications_json TEXT,
          bom_items_json TEXT,
          labor_items_json TEXT,
          indirect_cost_items_json TEXT,
          total_materials_cost_per_pair REAL NOT NULL DEFAULT 0,
          total_labor_cost_per_pair REAL NOT NULL DEFAULT 0,
          total_indirect_cost_per_pair REAL NOT NULL DEFAULT 0,
          realizo_name TEXT,
          recibio_name TEXT,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_tech_sheets_tenant_model ON product_technical_sheets(tenant_id, model_name);
        CREATE INDEX IF NOT EXISTS idx_tech_sheets_product ON product_technical_sheets(tenant_id, product_id);
        CREATE INDEX IF NOT EXISTS idx_tech_sheets_folio ON product_technical_sheets(tenant_id, folio);",
    )?;

    let cols_to_ensure: &[(&str, &str, &str)] = &[
        ("product_technical_sheets", "labor_items_json", "TEXT"),
        ("product_technical_sheets", "total_labor_cost_per_pair", "REAL NOT NULL DEFAULT 0"),
        ("product_technical_sheets", "indirect_cost_items_json", "TEXT"),
        ("product_technical_sheets", "total_indirect_cost_per_pair", "REAL NOT NULL DEFAULT 0"),
        ("biometric_profiles", "employee_id", "TEXT"),
        ("biometric_logs", "employee_id", "TEXT"),
        ("biometric_logs", "employee_name", "TEXT"),
        ("products", "image_url", "TEXT"),
        ("products", "label_line", "TEXT"),
        ("products", "label_subline", "TEXT"),
        ("products", "style_code", "TEXT"),
        ("products", "size_range", "TEXT"),
        ("products", "material_upper", "TEXT"),
        ("products", "material_lining", "TEXT"),
        ("products", "material_sole", "TEXT"),
        ("products", "model_code", "TEXT"),
        ("products", "internal_code", "TEXT"),
        ("products", "is_clearance", "INTEGER NOT NULL DEFAULT 0"),
        ("products", "clearance_price", "REAL"),
        ("sale_items", "variant_id", "TEXT"),
        ("sale_items", "is_clearance", "INTEGER NOT NULL DEFAULT 0"),
        ("transfer_items", "variant_id", "TEXT"),
        ("product_variants", "price_override", "REAL"),
        ("product_variants", "image_url", "TEXT"),
        ("laundry_services_catalog", "service_type", "TEXT DEFAULT 'lavado'"),
        ("customers", "customer_tier", "TEXT NOT NULL DEFAULT 'general'"),
        ("customers", "discount_percent", "REAL NOT NULL DEFAULT 0"),
        ("customers", "credit_days", "INTEGER NOT NULL DEFAULT 0"),
        ("sales", "discount_percent", "REAL NOT NULL DEFAULT 0"),
        ("sales", "is_credit", "INTEGER NOT NULL DEFAULT 0"),
        ("sales", "credit_days", "INTEGER NOT NULL DEFAULT 0"),
        ("sales", "due_at", "TEXT"),
        ("sales", "paid_amount", "REAL NOT NULL DEFAULT 0"),
        ("sales", "balance_due", "REAL NOT NULL DEFAULT 0"),
        ("sales_channels", "api_key", "TEXT"),
        ("sales_channels", "api_secret", "TEXT"),
        ("sales_channels", "refresh_token", "TEXT"),
        ("sales_channels", "seller_id", "TEXT"),
        ("sales_channels", "last_sync_stats", "TEXT"),
        ("tenants", "plan", "TEXT NOT NULL DEFAULT 'business'"),
        ("tenants", "license_key", "TEXT"),
        ("tenants", "license_status", "TEXT NOT NULL DEFAULT 'active'"),
        ("tenants", "license_expires_at", "TEXT"),
        ("tenants", "allowed_modules", "TEXT"),
        ("tenants", "max_users", "INTEGER NOT NULL DEFAULT 5"),
        ("tenants", "max_warehouses", "INTEGER NOT NULL DEFAULT 3"),
        ("tenants", "supabase_sync_status", "TEXT"),
        ("users", "allowed_modules", "TEXT"),
        ("users", "custom_permissions", "TEXT"),
        ("hr_employees", "piece_unit", "TEXT DEFAULT 'par'"),
        ("laundry_machines", "rental_price_cycle", "REAL NOT NULL DEFAULT 45"),
        ("laundry_machines", "rental_price_hour", "REAL NOT NULL DEFAULT 60"),
        ("laundry_machines", "location_in_store", "TEXT"),
        ("laundry_machines", "current_cycle_ends_at", "TEXT"),
        ("laundry_machines", "current_customer_name", "TEXT"),
        ("laundry_machines", "current_rental_id", "TEXT"),
        ("production_supplier_invoices", "paid_amount", "REAL NOT NULL DEFAULT 0"),
        ("production_supplier_invoices", "balance_due", "REAL NOT NULL DEFAULT 0"),
        ("laundry_rentals", "service_mode", "TEXT NOT NULL DEFAULT 'in_store'"),
        ("laundry_rentals", "cycle_duration_minutes", "INTEGER DEFAULT 45"),
        ("laundry_rentals", "cycles_count", "INTEGER DEFAULT 1"),
        ("laundry_rentals", "supplies_amount", "REAL NOT NULL DEFAULT 0"),
        ("laundry_rentals", "ticket_number", "TEXT"),
        ("production_cards", "work_order_id", "TEXT"),
        ("production_cards", "work_order_folio", "TEXT"),
        ("production_cards", "model_key", "TEXT"),
        ("production_cards", "customers_breakdown_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("production_cards", "source_orders_folios", "TEXT"),
    ];

    for (tbl, col, ty) in cols_to_ensure {
        add_column_if_missing(conn, tbl, col, ty)?;
    }

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS sync_tombstones (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          table_name TEXT NOT NULL,
          record_id TEXT NOT NULL,
          deleted_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          UNIQUE(tenant_id, table_name, record_id)
        );
        CREATE INDEX IF NOT EXISTS idx_sync_tombstones_tenant ON sync_tombstones(tenant_id, table_name);

        CREATE TABLE IF NOT EXISTS sync_bridge_config (
          id TEXT PRIMARY KEY DEFAULT 'default',
          mode TEXT NOT NULL DEFAULT 'auto',
          hub_enabled INTEGER NOT NULL DEFAULT 0,
          hub_port INTEGER NOT NULL DEFAULT 4580,
          remote_hub_url TEXT NOT NULL DEFAULT '',
          fallback_hub_url TEXT NOT NULL DEFAULT '',
          shared_token TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
        );

        CREATE TABLE IF NOT EXISTS sync_hub_docs (
          id TEXT PRIMARY KEY,
          doc_id TEXT NOT NULL UNIQUE,
          mensaje TEXT NOT NULL,
          activo INTEGER NOT NULL DEFAULT 0,
          orden INTEGER NOT NULL DEFAULT -9999,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
        );

        CREATE TABLE IF NOT EXISTS pb_sync_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          applying_remote INTEGER NOT NULL DEFAULT 0
        );
        INSERT OR IGNORE INTO pb_sync_state (id, applying_remote) VALUES (1, 0);
        UPDATE pb_sync_state SET applying_remote = 1 WHERE id = 1;

        CREATE TABLE IF NOT EXISTS pb_sync_cursors (
          license_key TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          last_pulled_seq INTEGER NOT NULL DEFAULT 0,
          bootstrapped INTEGER NOT NULL DEFAULT 0,
          server_url TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
        );

        CREATE TABLE IF NOT EXISTS pb_sync_outbox (
          tenant_id TEXT NOT NULL,
          table_name TEXT NOT NULL,
          record_id TEXT NOT NULL,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          queued_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          PRIMARY KEY (tenant_id, table_name, record_id)
        );
        CREATE INDEX IF NOT EXISTS idx_pb_outbox_tenant ON pb_sync_outbox(tenant_id, queued_at);",
    )?;

    add_column_if_missing(conn, "codi_charges", "laundry_order_id", "TEXT")?;
    conn.execute_batch(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_codi_charges_tenant_order_live
         ON codi_charges(tenant_id, laundry_order_id)
         WHERE laundry_order_id IS NOT NULL AND status IN ('CREATED', 'PAID');",
    )?;
    Ok(())
}

fn seed_defaults(conn: &Connection) -> Result<(), DesktopError> {
    let all_mods_json = serde_json::to_string(ALL_MODULE_IDS)?;

    let sys_exists: Option<String> = conn
        .query_row("SELECT id FROM tenants WHERE id = 'system'", [], |r| r.get(0))
        .optional()?;
    if sys_exists.is_none() {
        conn.execute(
            "INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, allowed_modules, max_users, max_warehouses, created_at, updated_at)
             VALUES ('system', 'system', 'Sistema Omnicanal Master', 1, 'enterprise', 'OMNI-MASTER-GLOBAL-KEY', 'active', ?1, 999, 999, datetime('now','utc'), datetime('now','utc'))",
            params![all_mods_json],
        )?;
    }

    let super_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE username = 'superadmin' LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    if super_exists.is_none() {
        let super_id = if conn
            .query_row(
                "SELECT id FROM users WHERE id = 'user-superadmin'",
                [],
                |r| r.get::<_, String>(0),
            )
            .optional()?
            .is_some()
        {
            Uuid::new_v4().to_string()
        } else {
            "user-superadmin".to_string()
        };
        conn.execute(
            "INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
             VALUES (?1, 'system', 'superadmin', ?2, 'Super Administrador Global', 'superadmin', 1, ?3, datetime('now','utc'), datetime('now','utc'))",
            params![super_id, hash_password("omnipass321"), all_mods_json],
        )?;
    }

    let tenant_id = "eskinboots";
    let t_exists: Option<String> = conn
        .query_row("SELECT id FROM tenants WHERE id = ?1", params![tenant_id], |r| r.get(0))
        .optional()?;
    if t_exists.is_none() {
        conn.execute(
            "INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, license_expires_at, allowed_modules, max_users, max_warehouses, created_at, updated_at)
             VALUES (?1, 'eskinboots', 'Zapatería La Vencedora · EskinBoots', 1, 'business', 'OMNI-ESKIN-2026-PRO', 'active', datetime('now','utc','+1 year'), ?2, 10, 5, datetime('now','utc'), datetime('now','utc'))",
            params![tenant_id, all_mods_json],
        )?;
    }

    let lic_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM licenses WHERE tenant_id = ?1 LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    if lic_exists.is_none() {
        conn.execute(
            "INSERT INTO licenses (id, tenant_id, license_key, plan, status, allowed_modules, max_users, max_warehouses, valid_from, valid_until, created_at, updated_at)
             VALUES ('lic-eskinboots', ?1, 'OMNI-ESKIN-2026-PRO', 'business', 'active', ?2, 10, 5, datetime('now','utc'), datetime('now','utc','+1 year'), datetime('now','utc'), datetime('now','utc'))",
            params![tenant_id, all_mods_json],
        )?;
    }

    let wh_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM warehouses WHERE tenant_id = ?1 AND code = 'main' LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    if wh_exists.is_none() {
        conn.execute(
            "INSERT INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
             VALUES ('main', ?1, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))",
            params![tenant_id],
        )?;
    }

    let admin_exists: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE tenant_id = ?1 AND (username = 'admin' OR role = 'admin') LIMIT 1",
            params![tenant_id],
            |r| r.get(0),
        )
        .optional()?;
    if admin_exists.is_none() {
        let admin_id = if conn
            .query_row("SELECT id FROM users WHERE id = 'user-admin'", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .is_some()
        {
            Uuid::new_v4().to_string()
        } else {
            "user-admin".to_string()
        };
        conn.execute(
            "INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
             VALUES (?1, ?2, 'admin', ?3, 'Administrador', 'admin', 1, ?4, datetime('now','utc'), datetime('now','utc'))",
            params![admin_id, tenant_id, hash_password("admin123"), all_mods_json],
        )?;
    }

    Ok(())
}

fn install_pb_outbox_triggers(conn: &Connection) -> Result<(), DesktopError> {
    let mut ddl = String::new();
    for table in SYNC_TABLES_ORDERED {
        if *table == "system_audit_logs" {
            continue;
        }
        ddl.push_str(&format!(
            "CREATE TRIGGER IF NOT EXISTS trg_pb_ins_{table}
             AFTER INSERT ON \"{table}\"
             WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND NEW.tenant_id <> 'system'
             BEGIN
               INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
               VALUES (NEW.tenant_id, '{table}', NEW.id, 0, datetime('now','utc'))
               ON CONFLICT(tenant_id, table_name, record_id)
               DO UPDATE SET is_deleted = 0, queued_at = datetime('now','utc');
             END;

             CREATE TRIGGER IF NOT EXISTS trg_pb_upd_{table}
             AFTER UPDATE ON \"{table}\"
             WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND NEW.tenant_id <> 'system'
             BEGIN
               INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
               VALUES (NEW.tenant_id, '{table}', NEW.id, 0, datetime('now','utc'))
               ON CONFLICT(tenant_id, table_name, record_id)
               DO UPDATE SET is_deleted = 0, queued_at = datetime('now','utc');
             END;

             CREATE TRIGGER IF NOT EXISTS trg_pb_del_{table}
             AFTER DELETE ON \"{table}\"
             WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND OLD.tenant_id <> 'system'
             BEGIN
               INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
               VALUES (OLD.tenant_id, '{table}', OLD.id, 1, datetime('now','utc'))
               ON CONFLICT(tenant_id, table_name, record_id)
               DO UPDATE SET is_deleted = 1, queued_at = datetime('now','utc');
             END;\n"
        ));
    }
    ddl.push_str("UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1;");
    conn.execute_batch(&ddl)?;
    Ok(())
}
