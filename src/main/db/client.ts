import Database from 'better-sqlite3'
import { app } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import schemaSql from './schema.sql?raw'
import { SYNC_TABLES_ORDERED } from './sync-tables'
import { hashPassword } from '../security/passwords'
import { ALL_MODULE_IDS } from '../../shared/auth/permissions'
import {
  saveProductionMaterial,
  saveProductionMaterialPurchase,
  saveProductionMaterialSupplier
} from './repositories/production.repo'
import {
  saveHrDepartment,
  saveHrEmployee,
  saveHrIncident,
  saveHrPayroll
} from './repositories/hr.repo'
import {
  saveTanneryChemical,
  saveTanneryRecipe,
  createTanneryBatch,
  recordTanneryOutput
} from './repositories/tannery.repo'

let db: Database.Database | null = null

export function getDb(): Database.Database {
  if (db) return db
  const userData = app.getPath('userData')
  if (!fs.existsSync(userData)) fs.mkdirSync(userData, { recursive: true })
  const dbPath = path.join(userData, 'pos.db')

  // Si no existe la base de datos en esta terminal, sembrar con el Master Golden Record preempaquetado
  if (!fs.existsSync(dbPath)) {
    const candidates = [
      path.join(process.resourcesPath || '', 'resources', 'seed-database.db'),
      path.join(process.resourcesPath || '', 'seed-database.db'),
      path.join(app.getAppPath(), 'resources', 'seed-database.db'),
      path.join(__dirname, '../../resources/seed-database.db')
    ]
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        try {
          fs.copyFileSync(c, dbPath)
          console.log(`[Database] Sembrada base de datos inicial desde: ${c}`)
          break
        } catch (err) {
          console.error('[Database] Error al copiar seed-database:', err)
        }
      }
    }
  }

  db = new Database(dbPath)
  const totalRamMb = Math.round(os.totalmem() / (1024 * 1024))
  const lowMemoryHost = totalRamMb <= 6144
  db.pragma('foreign_keys = ON')
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('temp_store = MEMORY')
  db.pragma('busy_timeout = 5000')
  // Ajuste adaptativo de RAM: 16 MB caché / 64 MB mmap en equipos <= 6 GB RAM para evitar paginación a disco
  db.pragma(lowMemoryHost ? 'cache_size = -16000' : 'cache_size = -32000')
  db.pragma(lowMemoryHost ? 'mmap_size = 67108864' : 'mmap_size = 134217728')
  runMigrations(db)
  seedDefaults(db)
  // seedReferenceCatalogAndOrder(db) // Desactivado: El catálogo se repoblará desde cero sin importar datos de prueba antiguos
  seedLaundryDefaults(db)
  seedRetroactiveDryers(db)
  seedBiometricDefaults(db)
  seedProductionDefaults(db)
  seedHrDefaults(db)
  seedTanneryDefaults(db)
  runDatabaseMaintenance(db)
  installPocketBaseOutboxTriggers(db)
  return db
}

function runMigrations(db: Database.Database) {
  migrationColCache = new Map()
  try {
    db.exec(schemaSql)
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_technical_sheets (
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
    CREATE INDEX IF NOT EXISTS idx_tech_sheets_folio ON product_technical_sheets(tenant_id, folio);
  `)
  addColumnIfMissing(db, 'product_technical_sheets', 'labor_items_json', 'TEXT')
  addColumnIfMissing(db, 'product_technical_sheets', 'total_labor_cost_per_pair', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'product_technical_sheets', 'indirect_cost_items_json', 'TEXT')
  addColumnIfMissing(db, 'product_technical_sheets', 'total_indirect_cost_per_pair', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'biometric_profiles', 'employee_id', 'TEXT')
  addColumnIfMissing(db, 'biometric_logs', 'employee_id', 'TEXT')
  addColumnIfMissing(db, 'biometric_logs', 'employee_name', 'TEXT')
  addColumnIfMissing(db, 'products', 'image_url', 'TEXT')
  addColumnIfMissing(db, 'products', 'label_line', 'TEXT')
  addColumnIfMissing(db, 'products', 'label_subline', 'TEXT')
  addColumnIfMissing(db, 'products', 'style_code', 'TEXT')
  addColumnIfMissing(db, 'products', 'size_range', 'TEXT')
  addColumnIfMissing(db, 'products', 'material_upper', 'TEXT')
  addColumnIfMissing(db, 'products', 'material_lining', 'TEXT')
  addColumnIfMissing(db, 'products', 'material_sole', 'TEXT')
  addColumnIfMissing(db, 'products', 'model_code', 'TEXT')
  addColumnIfMissing(db, 'products', 'internal_code', 'TEXT')
  addColumnIfMissing(db, 'products', 'is_clearance', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'products', 'clearance_price', 'REAL')
  addColumnIfMissing(db, 'sale_items', 'variant_id', 'TEXT')
  addColumnIfMissing(db, 'sale_items', 'is_clearance', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'transfer_items', 'variant_id', 'TEXT')
  addColumnIfMissing(db, 'product_variants', 'price_override', 'REAL')
  addColumnIfMissing(db, 'product_variants', 'image_url', 'TEXT')
  addColumnIfMissing(db, 'laundry_services_catalog', 'service_type', "TEXT DEFAULT 'lavado'")
  addColumnIfMissing(db, 'customers', 'customer_tier', "TEXT NOT NULL DEFAULT 'general'")
  addColumnIfMissing(db, 'customers', 'discount_percent', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'customers', 'credit_days', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales', 'discount_percent', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales', 'is_credit', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales', 'credit_days', 'INTEGER NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales', 'due_at', 'TEXT')
  addColumnIfMissing(db, 'sales', 'paid_amount', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales', 'balance_due', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'sales_channels', 'api_key', 'TEXT')
  addColumnIfMissing(db, 'sales_channels', 'api_secret', 'TEXT')
  addColumnIfMissing(db, 'sales_channels', 'refresh_token', 'TEXT')
  addColumnIfMissing(db, 'sales_channels', 'seller_id', 'TEXT')
  addColumnIfMissing(db, 'sales_channels', 'last_sync_stats', 'TEXT')
  addColumnIfMissing(db, 'tenants', 'plan', "TEXT NOT NULL DEFAULT 'business'")
  addColumnIfMissing(db, 'tenants', 'license_key', 'TEXT')
  addColumnIfMissing(db, 'tenants', 'license_status', "TEXT NOT NULL DEFAULT 'active'")
  addColumnIfMissing(db, 'tenants', 'license_expires_at', 'TEXT')
  addColumnIfMissing(db, 'tenants', 'allowed_modules', 'TEXT')
  addColumnIfMissing(db, 'tenants', 'max_users', 'INTEGER NOT NULL DEFAULT 5')
  addColumnIfMissing(db, 'tenants', 'max_warehouses', 'INTEGER NOT NULL DEFAULT 3')
  addColumnIfMissing(db, 'tenants', 'supabase_sync_status', 'TEXT')
  addColumnIfMissing(db, 'users', 'allowed_modules', 'TEXT')
  addColumnIfMissing(db, 'users', 'custom_permissions', 'TEXT')
  addColumnIfMissing(db, 'hr_employees', 'piece_unit', "TEXT DEFAULT 'par'")
  addColumnIfMissing(db, 'laundry_machines', 'rental_price_cycle', 'REAL NOT NULL DEFAULT 45')
  addColumnIfMissing(db, 'laundry_machines', 'rental_price_hour', 'REAL NOT NULL DEFAULT 60')
  addColumnIfMissing(db, 'laundry_machines', 'location_in_store', 'TEXT')
  addColumnIfMissing(db, 'laundry_machines', 'current_cycle_ends_at', 'TEXT')
  addColumnIfMissing(db, 'laundry_machines', 'current_customer_name', 'TEXT')
  addColumnIfMissing(db, 'laundry_machines', 'current_rental_id', 'TEXT')
  addColumnIfMissing(db, 'production_supplier_invoices', 'paid_amount', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'production_supplier_invoices', 'balance_due', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'laundry_rentals', 'service_mode', "TEXT NOT NULL DEFAULT 'in_store'")
  addColumnIfMissing(db, 'laundry_rentals', 'cycle_duration_minutes', 'INTEGER DEFAULT 45')
  addColumnIfMissing(db, 'laundry_rentals', 'cycles_count', 'INTEGER DEFAULT 1')
  addColumnIfMissing(db, 'laundry_rentals', 'supplies_amount', 'REAL NOT NULL DEFAULT 0')
  addColumnIfMissing(db, 'laundry_rentals', 'ticket_number', 'TEXT')
  addColumnIfMissing(db, 'production_cards', 'work_order_id', 'TEXT')
  addColumnIfMissing(db, 'production_cards', 'work_order_folio', 'TEXT')
  addColumnIfMissing(db, 'production_cards', 'model_key', 'TEXT')
  addColumnIfMissing(db, 'production_cards', 'customers_breakdown_json', "TEXT NOT NULL DEFAULT '[]'")
  addColumnIfMissing(db, 'production_cards', 'source_orders_folios', 'TEXT')
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_tombstones (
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
    CREATE INDEX IF NOT EXISTS idx_sync_hub_docs_orden ON sync_hub_docs(orden);
  `)
  rebuildSalesChannelsIfOldConstraint(db)
  rebuildInventoryIfMissingVariant(db)
  rebuildSalePaymentsIfMissingCodi(db)
  ensureCodiLaundryOrderLink(db)
  rebuildUsersIfMissingSuperadmin(db)
  rebuildLaundryRentalsIfMissingCyclePeriod(db)
  ensureLaundryPaymentMethodsAcceptCodi(db)
  rebuildProductionCardsIfOldConstraint(db)

  db.exec(`
    CREATE TABLE IF NOT EXISTS production_material_dispatches (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      dispatch_folio TEXT NOT NULL,
      destination_area TEXT NOT NULL,
      reason TEXT NOT NULL,
      justification TEXT NOT NULL,
      requested_by TEXT,
      dispatched_by TEXT,
      schedule_id TEXT,
      work_order_folio TEXT,
      total_items INTEGER NOT NULL DEFAULT 0,
      total_quantity REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','cancelled')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      version INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
      CONSTRAINT uq_prod_mat_dispatch_folio UNIQUE (tenant_id, dispatch_folio)
    );
    CREATE INDEX IF NOT EXISTS idx_prod_mat_dispatches_tenant ON production_material_dispatches(tenant_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS production_material_dispatch_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      dispatch_id TEXT NOT NULL,
      material_id TEXT NOT NULL,
      material_code TEXT NOT NULL,
      material_name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      quantity REAL NOT NULL CHECK (quantity > 0),
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
      FOREIGN KEY (dispatch_id) REFERENCES production_material_dispatches(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES production_materials(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_prod_mat_dispatch_items_dispatch ON production_material_dispatch_items(dispatch_id);
    CREATE INDEX IF NOT EXISTS idx_prod_mat_dispatch_items_tenant ON production_material_dispatch_items(tenant_id, dispatch_id);
    CREATE INDEX IF NOT EXISTS idx_prod_order_items_tenant_order ON production_order_items(tenant_id, production_order_id, line_number);
    CREATE INDEX IF NOT EXISTS idx_prod_cards_tenant_item ON production_cards(tenant_id, order_item_id);
    CREATE INDEX IF NOT EXISTS idx_sale_items_tenant_sale ON sale_items(tenant_id, sale_id);
    CREATE INDEX IF NOT EXISTS idx_po_items_tenant_order ON purchase_order_items(tenant_id, purchase_order_id);
    CREATE INDEX IF NOT EXISTS idx_transfer_items_tenant_transfer ON transfer_items(tenant_id, transfer_id);
    CREATE INDEX IF NOT EXISTS idx_laundry_order_items_tenant_order ON laundry_order_items(tenant_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_laundry_supply_sale_items_tenant_sale ON laundry_supply_sale_items(tenant_id, sale_id);
    CREATE INDEX IF NOT EXISTS idx_licenses_tenant_created ON licenses(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_prod_mat_purchase_items_tenant ON production_material_purchase_items(tenant_id, purchase_id);
    CREATE INDEX IF NOT EXISTS idx_tannery_recipe_items_tenant ON tannery_recipe_items(tenant_id, recipe_id);
    CREATE INDEX IF NOT EXISTS idx_sync_tombstones_deleted_at ON sync_tombstones(deleted_at);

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
    CREATE INDEX IF NOT EXISTS idx_pb_outbox_tenant ON pb_sync_outbox(tenant_id, queued_at);

    CREATE INDEX IF NOT EXISTS idx_sales_tenant_sold_at ON sales(tenant_id, sold_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_tenant_wh_sold_at ON sales(tenant_id, warehouse_id, sold_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_tenant_status_sold_at ON sales(tenant_id, status, sold_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_tenant_session_status ON sales(tenant_id, pos_session_id, status);
    CREATE INDEX IF NOT EXISTS idx_products_tenant_barcode ON products(tenant_id, barcode);
    CREATE INDEX IF NOT EXISTS idx_products_tenant_active_name ON products(tenant_id, is_active, name);
    CREATE INDEX IF NOT EXISTS idx_variants_tenant_sku ON product_variants(tenant_id, sku);
    CREATE INDEX IF NOT EXISTS idx_sale_items_tenant_product ON sale_items(tenant_id, product_id);
    CREATE INDEX IF NOT EXISTS idx_pos_sessions_tenant_opened ON pos_sessions(tenant_id, opened_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sync_queue_status_updated ON sync_queue(status, updated_at);
    CREATE INDEX IF NOT EXISTS idx_sync_queue_tenant_status_created ON sync_queue(tenant_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_laundry_orders_tenant_created ON laundry_orders(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_laundry_orders_tenant_pay_created ON laundry_orders(tenant_id, payment_status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_ticket ON laundry_rentals(tenant_id, ticket_number);
    CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_machine_status ON laundry_rentals(tenant_id, machine_id, rental_status);
    CREATE INDEX IF NOT EXISTS idx_prod_orders_tenant_created ON production_orders(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_prod_cards_tenant_barcode ON production_cards(tenant_id, barcode);
    CREATE INDEX IF NOT EXISTS idx_prod_cards_tenant_stage ON production_cards(tenant_id, current_stage);
    CREATE INDEX IF NOT EXISTS idx_biometric_logs_tenant_ts ON biometric_logs(tenant_id, event_timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created ON system_audit_logs(action, created_at);
  `)
  } finally {
    migrationColCache = null
  }
}

function installPocketBaseOutboxTriggers(db: Database.Database) {
  try {
    const ddl: string[] = []
    for (const table of SYNC_TABLES_ORDERED) {
      // No generar tráfico continuo por accesos informativos en bitácora si no es requerido,
      // aunque system_audit_logs es pequeño ahora; excluirlo de triggers evita ruido innecesario
      if (table === 'system_audit_logs') continue
      ddl.push(`
        CREATE TRIGGER IF NOT EXISTS trg_pb_ins_${table}
        AFTER INSERT ON "${table}"
        WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND NEW.tenant_id <> 'system'
        BEGIN
          INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
          VALUES (NEW.tenant_id, '${table}', NEW.id, 0, datetime('now','utc'))
          ON CONFLICT(tenant_id, table_name, record_id)
          DO UPDATE SET is_deleted = 0, queued_at = datetime('now','utc');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_pb_upd_${table}
        AFTER UPDATE ON "${table}"
        WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND NEW.tenant_id <> 'system'
        BEGIN
          INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
          VALUES (NEW.tenant_id, '${table}', NEW.id, 0, datetime('now','utc'))
          ON CONFLICT(tenant_id, table_name, record_id)
          DO UPDATE SET is_deleted = 0, queued_at = datetime('now','utc');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_pb_del_${table}
        AFTER DELETE ON "${table}"
        WHEN (SELECT applying_remote FROM pb_sync_state WHERE id = 1) = 0 AND OLD.tenant_id <> 'system'
        BEGIN
          INSERT INTO pb_sync_outbox (tenant_id, table_name, record_id, is_deleted, queued_at)
          VALUES (OLD.tenant_id, '${table}', OLD.id, 1, datetime('now','utc'))
          ON CONFLICT(tenant_id, table_name, record_id)
          DO UPDATE SET is_deleted = 1, queued_at = datetime('now','utc');
        END;
      `)
    }
    ddl.push('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1;')
    db.exec(ddl.join('\n'))
  } catch (err) {
    console.warn('[Database] Error instalando triggers de sincronización PocketBase:', err)
    try {
      db.prepare('UPDATE pb_sync_state SET applying_remote = 0 WHERE id = 1').run()
    } catch {}
  }
}

function runDatabaseMaintenance(db: Database.Database) {
  try {
    // 1. Depurar tombstones antiguos (>14 días) que ya fueron propagados para evitar escaneos masivos
    db.prepare("DELETE FROM sync_tombstones WHERE deleted_at < datetime('now', '-14 days')").run()
    // 2. Depurar cola de sincronización ya procesada (>7 días)
    db.prepare("DELETE FROM sync_queue WHERE status = 'processed' AND updated_at < datetime('now', '-7 days')").run()
    // 3. Limpiar payloads pesados (ej. imágenes Base64 heredadas) incrustados accidentalmente en bitácora
    db.prepare(
      `UPDATE system_audit_logs
       SET details_json = '{"truncated":true,"note":"Payload pesado compactado por mantenimiento"}'
       WHERE details_json IS NOT NULL AND LENGTH(details_json) > 4096`
    ).run()
    // 4. Retener solo últimos 14 días de eventos informativos repetitivos de navegación (ACCESO_MODULO)
    db.prepare(
      "DELETE FROM system_audit_logs WHERE action = 'ACCESO_MODULO' AND created_at < datetime('now', '-14 days')"
    ).run()
    db.pragma('optimize')
    db.pragma('wal_checkpoint(PASSIVE)')
  } catch (err) {
    console.warn('[Database] Mantenimiento preventivo omitido parcialmente:', err)
  }
}

function rebuildProductionCardsIfOldConstraint(db: Database.Database) {
  try {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='production_cards'")
      .get() as any
    if (row?.sql && row.sql.includes('uq_prod_cards_folio')) {
      db.pragma('foreign_keys = OFF')
      db.exec(`
        BEGIN;
        CREATE TABLE production_cards_v2 (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          folio TEXT NOT NULL,
          barcode TEXT NOT NULL,
          schedule_id TEXT NOT NULL,
          work_order_id TEXT,
          work_order_folio TEXT,
          production_order_id TEXT NOT NULL,
          order_item_id TEXT NOT NULL,
          model_key TEXT,
          customer_id TEXT,
          customer_name TEXT NOT NULL,
          customer_city TEXT,
          customers_breakdown_json TEXT NOT NULL DEFAULT '[]',
          source_orders_folios TEXT,
          priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','alta','urgente')),
          marca TEXT NOT NULL,
          modelo TEXT NOT NULL,
          estilo TEXT NOT NULL,
          color TEXT NOT NULL,
          material_corte TEXT NOT NULL,
          material_forro TEXT NOT NULL,
          material_suela TEXT NOT NULL,
          horma TEXT,
          corrida TEXT NOT NULL,
          lotes_count INTEGER NOT NULL DEFAULT 1,
          tallas_json TEXT NOT NULL,
          total_pairs INTEGER NOT NULL DEFAULT 12,
          current_stage TEXT NOT NULL DEFAULT 'programado' CHECK (
            current_stage IN ('programado','corte','pespunte','montado','ensuelado','adorno_empaque','terminado')
          ),
          stage_history_json TEXT NOT NULL DEFAULT '[]',
          printed_count INTEGER NOT NULL DEFAULT 0,
          last_printed_at TEXT,
          promised_date TEXT,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          version INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
          FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE CASCADE,
          FOREIGN KEY (work_order_id) REFERENCES production_work_orders(id) ON DELETE CASCADE,
          FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE CASCADE,
          FOREIGN KEY (order_item_id) REFERENCES production_order_items(id) ON DELETE CASCADE,
          CONSTRAINT uq_prod_cards_schedule_folio UNIQUE (tenant_id, schedule_id, folio)
        );
        INSERT INTO production_cards_v2 SELECT * FROM production_cards;
        DROP TABLE production_cards;
        ALTER TABLE production_cards_v2 RENAME TO production_cards;
        CREATE INDEX IF NOT EXISTS idx_prod_cards_schedule ON production_cards(tenant_id, schedule_id, current_stage);
        CREATE INDEX IF NOT EXISTS idx_prod_cards_work_order ON production_cards(tenant_id, work_order_id);
        CREATE INDEX IF NOT EXISTS idx_prod_cards_order ON production_cards(tenant_id, production_order_id);
        COMMIT;
      `)
      db.pragma('foreign_keys = ON')
    }
  } catch (e) {
    console.error('Error migrating production_cards constraint:', e)
  }
}

function rebuildLaundryRentalsIfMissingCyclePeriod(db: Database.Database) {
  try {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='laundry_rentals'").get() as any
    if (row?.sql && !row.sql.includes("'cycle'")) {
      db.pragma('foreign_keys = OFF')
      db.exec(`
        BEGIN;
        CREATE TABLE laundry_rentals_v2 (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          rental_number TEXT NOT NULL,
          machine_id TEXT NOT NULL,
          service_mode TEXT NOT NULL DEFAULT 'in_store' CHECK (service_mode IN ('in_store','delivery')),
          cycle_duration_minutes INTEGER DEFAULT 45,
          cycles_count INTEGER DEFAULT 1,
          customer_id TEXT,
          customer_name TEXT NOT NULL DEFAULT 'Cliente en Local',
          customer_phone TEXT,
          customer_address TEXT,
          customer_notes TEXT,
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          returned_date TEXT,
          period_type TEXT NOT NULL DEFAULT 'cycle' CHECK (period_type IN ('cycle','hour','days','week','month','custom')),
          rental_amount REAL NOT NULL DEFAULT 0,
          deposit_amount REAL NOT NULL DEFAULT 0,
          deposit_returned REAL NOT NULL DEFAULT 0,
          delivery_fee REAL NOT NULL DEFAULT 0,
          supplies_amount REAL NOT NULL DEFAULT 0,
          total_amount REAL NOT NULL DEFAULT 0,
          paid_amount REAL NOT NULL DEFAULT 0,
          payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('pending','partial','paid')),
          payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','card','transfer','other','codi')),
          rental_status TEXT NOT NULL DEFAULT 'active' CHECK (rental_status IN ('active','completed','overdue','cancelled')),
          delivered_by TEXT,
          collected_by TEXT,
          accessories_json TEXT,
          inspection_notes TEXT,
          ticket_number TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          version INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
          FOREIGN KEY (machine_id) REFERENCES laundry_machines(id) ON DELETE RESTRICT,
          FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
          CONSTRAINT uq_laundry_rentals_number UNIQUE (tenant_id, rental_number)
        );
        INSERT INTO laundry_rentals_v2 (
          id, tenant_id, rental_number, machine_id, service_mode,
          cycle_duration_minutes, cycles_count, customer_id,
          customer_name, customer_phone, customer_address, customer_notes,
          start_date, end_date, returned_date, period_type, rental_amount,
          deposit_amount, deposit_returned, delivery_fee, supplies_amount, total_amount, paid_amount,
          payment_status, payment_method, rental_status, delivered_by, collected_by,
          accessories_json, inspection_notes, ticket_number, created_at, updated_at, version
        )
        SELECT
          id, tenant_id, rental_number, machine_id, service_mode,
          cycle_duration_minutes, cycles_count, customer_id,
          customer_name, customer_phone, customer_address, customer_notes,
          start_date, end_date, returned_date, period_type, rental_amount,
          deposit_amount, deposit_returned, delivery_fee, supplies_amount, total_amount, paid_amount,
          payment_status, payment_method, rental_status, delivered_by, collected_by,
          accessories_json, inspection_notes, ticket_number, created_at, updated_at, version
        FROM laundry_rentals;
        DROP TABLE laundry_rentals;
        ALTER TABLE laundry_rentals_v2 RENAME TO laundry_rentals;
        CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_status ON laundry_rentals(tenant_id, rental_status);
        CREATE INDEX IF NOT EXISTS idx_laundry_rentals_dates ON laundry_rentals(tenant_id, start_date, end_date);
        COMMIT;
      `)
      db.pragma('foreign_keys = ON')
    }
  } catch (e) {
    console.error('Error migrating laundry_rentals table for cycle period:', e)
  }
}

/**
 * CobroDirecto · Lavandería: `laundry_rentals.payment_method` y
 * `laundry_supply_sales.payment_method` aceptan 'codi' (lo escribe
 * `applyCodiPayment`). Las bases existentes tienen el CHECK viejo; se
 * reconstruye cada tabla (12 pasos de SQLite) conservando todas las filas.
 * Idempotente: si la definición ya incluye 'codi', no hace nada.
 */
function ensureLaundryPaymentMethodsAcceptCodi(db: Database.Database): void {
  const targets: {
    table: string
    columns: string[]
    createSql: string
    indexes: string[]
  }[] = [
    {
      table: 'laundry_rentals',
      columns: [
        'id', 'tenant_id', 'rental_number', 'machine_id', 'service_mode',
        'cycle_duration_minutes', 'cycles_count', 'customer_id',
        'customer_name', 'customer_phone', 'customer_address', 'customer_notes',
        'start_date', 'end_date', 'returned_date', 'period_type',
        'rental_amount', 'deposit_amount', 'deposit_returned', 'delivery_fee',
        'supplies_amount', 'total_amount', 'paid_amount',
        'payment_status', 'payment_method', 'rental_status',
        'delivered_by', 'collected_by', 'accessories_json', 'inspection_notes',
        'ticket_number', 'created_at', 'updated_at', 'version'
      ],
      createSql: `CREATE TABLE laundry_rentals_v2 (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        rental_number TEXT NOT NULL,
        machine_id TEXT NOT NULL,
        service_mode TEXT NOT NULL DEFAULT 'in_store' CHECK (service_mode IN ('in_store','delivery')),
        cycle_duration_minutes INTEGER DEFAULT 45,
        cycles_count INTEGER DEFAULT 1,
        customer_id TEXT,
        customer_name TEXT NOT NULL DEFAULT 'Cliente en Local',
        customer_phone TEXT,
        customer_address TEXT,
        customer_notes TEXT,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        returned_date TEXT,
        period_type TEXT NOT NULL DEFAULT 'cycle' CHECK (period_type IN ('cycle','hour','days','week','month','custom')),
        rental_amount REAL NOT NULL DEFAULT 0,
        deposit_amount REAL NOT NULL DEFAULT 0,
        deposit_returned REAL NOT NULL DEFAULT 0,
        delivery_fee REAL NOT NULL DEFAULT 0,
        supplies_amount REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        paid_amount REAL NOT NULL DEFAULT 0,
        payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('pending','partial','paid')),
        payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','card','transfer','other','codi')),
        rental_status TEXT NOT NULL DEFAULT 'active' CHECK (rental_status IN ('active','completed','overdue','cancelled')),
        delivered_by TEXT,
        collected_by TEXT,
        accessories_json TEXT,
        inspection_notes TEXT,
        ticket_number TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
        version INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
        FOREIGN KEY (machine_id) REFERENCES laundry_machines(id) ON DELETE RESTRICT,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
        CONSTRAINT uq_laundry_rentals_number UNIQUE (tenant_id, rental_number)
      );`,
      indexes: [
        `CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_status ON laundry_rentals(tenant_id, rental_status)`,
        `CREATE INDEX IF NOT EXISTS idx_laundry_rentals_dates ON laundry_rentals(tenant_id, start_date, end_date)`,
        `CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_ticket ON laundry_rentals(tenant_id, ticket_number)`,
        `CREATE INDEX IF NOT EXISTS idx_laundry_rentals_tenant_machine_status ON laundry_rentals(tenant_id, machine_id, rental_status)`
      ]
    },
    {
      table: 'laundry_supply_sales',
      columns: [
        'id', 'tenant_id', 'sale_number', 'customer_name', 'customer_phone',
        'total_amount', 'paid_amount', 'payment_method', 'rental_id',
        'order_id', 'notes', 'created_at', 'updated_at'
      ],
      createSql: `CREATE TABLE laundry_supply_sales_v2 (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        sale_number TEXT NOT NULL,
        customer_name TEXT NOT NULL DEFAULT 'Venta de Mostrador',
        customer_phone TEXT,
        total_amount REAL NOT NULL DEFAULT 0,
        paid_amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','card','transfer','other','codi')),
        rental_id TEXT,
        order_id TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
        FOREIGN KEY (rental_id) REFERENCES laundry_rentals(id) ON DELETE SET NULL,
        FOREIGN KEY (order_id) REFERENCES laundry_orders(id) ON DELETE SET NULL,
        CONSTRAINT uq_laundry_supply_sales_number UNIQUE (tenant_id, sale_number)
      );`,
      indexes: [
        `CREATE INDEX IF NOT EXISTS idx_laundry_supply_sales_tenant ON laundry_supply_sales(tenant_id, created_at)`
      ]
    }
  ]

  for (const target of targets) {
    try {
      const row = db
        .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name=?`)
        .get(target.table) as { sql?: string } | undefined
      if (!row?.sql || row.sql.includes("'codi'")) continue
      const columnList = target.columns.join(', ')
      db.pragma('foreign_keys = OFF')
      try {
        db.exec(
          `BEGIN;
           ${target.createSql}
           INSERT INTO ${target.table}_v2 (${columnList})
             SELECT ${columnList} FROM ${target.table};
           DROP TABLE ${target.table};
           ALTER TABLE ${target.table}_v2 RENAME TO ${target.table};
           ${target.indexes.map((sql) => `${sql};`).join('\n')}
           COMMIT;`
        )
      } finally {
        db.pragma('foreign_keys = ON')
      }
    } catch (e) {
      console.error(`Error migrando ${target.table} para aceptar pagos CoDi:`, e)
    }
  }
}

function rebuildUsersIfMissingSuperadmin(db: Database.Database) {  try {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get() as any
    if (row?.sql && !row.sql.includes("'superadmin'")) {
      db.pragma('foreign_keys = OFF')
      db.exec(`
        BEGIN;
        CREATE TABLE users_v2 (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          username TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          display_name TEXT,
          role TEXT NOT NULL CHECK (role IN ('superadmin','admin','supervisor','cashier','viewer')),
          is_active INTEGER NOT NULL DEFAULT 1,
          allowed_modules TEXT,
          last_login_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
          CONSTRAINT uq_users_tenant_username UNIQUE (tenant_id, username)
        );
        INSERT INTO users_v2 (id, tenant_id, username, password_hash, display_name, role, is_active, last_login_at, created_at, updated_at)
        SELECT id, tenant_id, username, password_hash, display_name, role, is_active, last_login_at, created_at, updated_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_v2 RENAME TO users;
        COMMIT;
      `)
      db.pragma('foreign_keys = ON')
    }
  } catch (e) {
    console.error('Error migrating users table for superadmin:', e)
  }
}

function rebuildSalesChannelsIfOldConstraint(db: Database.Database) {
  try {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sales_channels'").get() as any
    if (row?.sql && row.sql.includes("'facebook')")) {
      db.pragma('foreign_keys = OFF')
      db.exec(`
        BEGIN;
        CREATE TABLE sales_channels_v2 (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          platform TEXT NOT NULL CHECK (platform IN ('shopify','woocommerce','facebook','mercadolibre','tiktok_shop','amazon','custom')),
          name TEXT NOT NULL,
          store_url TEXT,
          access_token TEXT,
          api_key TEXT,
          api_secret TEXT,
          refresh_token TEXT,
          seller_id TEXT,
          warehouse_id TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_sync_at TEXT,
          last_sync_error TEXT,
          last_sync_stats TEXT,
          meta TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
          version INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
          FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL,
          CONSTRAINT uq_channels_tenant_platform_name UNIQUE (tenant_id, platform, name)
        );
        INSERT INTO sales_channels_v2 (id, tenant_id, platform, name, store_url, access_token, warehouse_id, is_active, last_sync_at, last_sync_error, meta, created_at, updated_at, version)
        SELECT id, tenant_id, platform, name, store_url, access_token, warehouse_id, is_active, last_sync_at, last_sync_error, meta, created_at, updated_at, version FROM sales_channels;
        DROP TABLE sales_channels;
        ALTER TABLE sales_channels_v2 RENAME TO sales_channels;
        COMMIT;
      `)
      db.pragma('foreign_keys = ON')
    }
  } catch (e) {
    console.error('Error migrating sales_channels constraint:', e)
  }
}

let migrationColCache: Map<string, Set<string>> | null = null

function addColumnIfMissing(db: Database.Database, table: string, column: string, type: string) {
  let colSet = migrationColCache?.get(table)
  if (!colSet) {
    const cols = db.pragma(`table_info(${table})`) as { name: string }[]
    colSet = new Set(cols.map((c) => c.name))
    migrationColCache?.set(table, colSet)
  }
  if (!colSet.has(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    colSet.add(column)
  }
}

function rebuildInventoryIfMissingVariant(db: Database.Database) {
  const cols = db.pragma('table_info(inventory)') as { name: string }[]
  if (cols.some((c) => c.name === 'variant_id')) return
  db.pragma('foreign_keys = OFF')
  db.exec(
    `BEGIN;
     CREATE TABLE inventory_v2 (
       id TEXT PRIMARY KEY,
       tenant_id TEXT NOT NULL,
       warehouse_id TEXT NOT NULL,
       product_id TEXT NOT NULL,
       variant_id TEXT NOT NULL DEFAULT '',
       quantity_on_hand REAL NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
       quantity_reserved REAL NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
       quantity_available REAL NOT NULL DEFAULT 0,
       min_stock REAL NOT NULL DEFAULT 0,
       max_stock REAL NOT NULL DEFAULT 0,
       reorder_point REAL NOT NULL DEFAULT 0,
       location TEXT,
       lot_number TEXT,
       expiry_date TEXT,
       last_movement_at TEXT,
       created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
       version INTEGER NOT NULL DEFAULT 1,
       FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
       FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
       FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
       CONSTRAINT uq_inventory_tenant_wh_product UNIQUE (tenant_id, warehouse_id, product_id, variant_id)
     );
     INSERT INTO inventory_v2 (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_reserved,
                               quantity_available, min_stock, max_stock, reorder_point, location, lot_number, expiry_date,
                               last_movement_at, created_at, updated_at, version)
       SELECT id, tenant_id, warehouse_id, product_id, '', quantity_on_hand, quantity_reserved,
              quantity_available, min_stock, max_stock, reorder_point, location, lot_number, expiry_date,
              last_movement_at, created_at, updated_at, version
       FROM inventory;
     DROP TABLE inventory;
     ALTER TABLE inventory_v2 RENAME TO inventory;
     CREATE INDEX IF NOT EXISTS idx_inv_tenant_wh ON inventory(tenant_id, warehouse_id);
     CREATE INDEX IF NOT EXISTS idx_inv_tenant_prod ON inventory(tenant_id, product_id);
     COMMIT;`
  )
  db.pragma('foreign_keys = ON')
}

function ensureCodiLaundryOrderLink(db: Database.Database) {
  // CobroDirecto · Lavandería: vínculo cobro CoDi ↔ orden de servicio
  // (LAV-...). Las bases existentes no tienen la columna; se agrega de forma
  // idempotente junto con el índice único parcial que impide dos cobros vivos
  // para la misma orden. Si el QR expiró, la orden puede generar uno nuevo.
  addColumnIfMissing(db, 'codi_charges', 'laundry_order_id', 'TEXT')
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_codi_charges_tenant_order_live
       ON codi_charges(tenant_id, laundry_order_id)
       WHERE laundry_order_id IS NOT NULL AND status IN ('CREATED', 'PAID')`
  )
}

function rebuildSalePaymentsIfMissingCodi(db: Database.Database) {
  // CobroDirecto: sale_payments.method acepta 'codi'. Las bases existentes
  // tienen el CHECK viejo ('cash','card','transfer','deposit','other'); si la
  // definición actual no incluye 'codi', se reconstruye la tabla (12 pasos
  // de SQLite) conservando todas las filas. Idempotente: si ya incluye
  // 'codi' (base nueva o migración ya aplicada) no hace nada.
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='sale_payments'`)
    .get() as { sql?: string } | undefined
  if (!row?.sql || row.sql.includes("'codi'")) return
  db.pragma('foreign_keys = OFF')
  try {
    db.exec(
      `BEGIN;
       CREATE TABLE sale_payments_v2 (
         id TEXT PRIMARY KEY,
         tenant_id TEXT NOT NULL,
         sale_id TEXT NOT NULL,
         method TEXT NOT NULL CHECK (method IN ('cash','card','transfer','deposit','other','codi')),
         amount REAL NOT NULL DEFAULT 0,
         reference TEXT,
         created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
         FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
         FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
       );
       INSERT INTO sale_payments_v2 (id, tenant_id, sale_id, method, amount, reference, created_at)
         SELECT id, tenant_id, sale_id, method, amount, reference, created_at FROM sale_payments;
       DROP TABLE sale_payments;
       ALTER TABLE sale_payments_v2 RENAME TO sale_payments;
       CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
       CREATE INDEX IF NOT EXISTS idx_sale_payments_tenant ON sale_payments(tenant_id, method);
       COMMIT;`
    )
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

function seedDefaults(db: Database.Database) {
  // 1. Tenant Maestro / Global para Superadministración
  const sysTenant = db.prepare('SELECT id FROM tenants WHERE id=?').get('system')
  if (!sysTenant) {
    db.prepare(
      `INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, allowed_modules, max_users, max_warehouses, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run('system', 'system', 'Sistema Omnicanal Master', 1, 'enterprise', 'OMNI-MASTER-GLOBAL-KEY', 'active', JSON.stringify(ALL_MODULE_IDS), 999, 999)
  }

  // 2. Super Usuario Local: superadmin / omnipass321
  const superUser = db
    .prepare('SELECT id, role, is_active, allowed_modules FROM users WHERE username=?')
    .get('superadmin') as
    | { id: string; role: string; is_active: number; allowed_modules: string | null }
    | undefined
  const expectedSuperModules = JSON.stringify(ALL_MODULE_IDS)
  if (!superUser) {
    const superPasswordHash = hashPassword('omnipass321')
    const existingSuperId = db.prepare('SELECT id FROM users WHERE id=?').get('user-superadmin')
    const superId = existingSuperId ? uuidv4() : 'user-superadmin'
    db.prepare(
      `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run(
      superId,
      'system',
      'superadmin',
      superPasswordHash,
      'Super Administrador Local',
      'superadmin',
      1,
      expectedSuperModules
    )
  } else if (
    superUser.role !== 'superadmin' ||
    superUser.is_active !== 1 ||
    superUser.allowed_modules !== expectedSuperModules
  ) {
    db.prepare(
      `UPDATE users SET role='superadmin', is_active=1, allowed_modules=?, updated_at=datetime('now','utc') WHERE id=?`
    ).run(expectedSuperModules, superUser.id)
  }

  // 3. Tenant Operativo Inicial: EskinBoots
  const tenantId = 'eskinboots'
  const exists = db.prepare('SELECT id FROM tenants WHERE id=?').get(tenantId)
  if (!exists) {
    db.prepare(
      `INSERT INTO tenants (id, slug, name, is_active, plan, license_key, license_status, allowed_modules, max_users, max_warehouses, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run(
      tenantId,
      'eskinboots',
      'EskinBoots',
      1,
      'business',
      'OMNI-ESKIN-2026-PRO',
      'active',
      JSON.stringify(ALL_MODULE_IDS),
      10,
      5
    )
  } else {
    // Si ya existía sin plan/módulos o se agregaron módulos nuevos, sincronizarlos
    db.prepare(
      `UPDATE tenants SET
         plan = COALESCE(plan, 'business'),
         license_key = COALESCE(license_key, 'OMNI-ESKIN-2026-PRO'),
         license_status = COALESCE(license_status, 'active'),
         allowed_modules = ?
       WHERE id IN ('eskinboots', 'system')`
    ).run(JSON.stringify(ALL_MODULE_IDS))

    db.prepare(
      `UPDATE users SET allowed_modules = ? WHERE (tenant_id = 'eskinboots' AND (username = 'admin' OR role = 'admin')) OR username = 'superadmin'`
    ).run(JSON.stringify(ALL_MODULE_IDS))
  }

  // Asegurar registro en tabla de licencias para EskinBoots
  const lic = db.prepare('SELECT id FROM licenses WHERE tenant_id=?').get(tenantId)
  if (!lic) {
    db.prepare(
      `INSERT INTO licenses (id, tenant_id, license_key, plan, status, allowed_modules, max_users, max_warehouses, valid_from, valid_until, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc','+1 year'),datetime('now','utc'),datetime('now','utc'))`
    ).run('lic-eskinboots', tenantId, 'OMNI-ESKIN-2026-PRO', 'business', 'active', JSON.stringify(ALL_MODULE_IDS), 10, 5)
  }

  const wh = db.prepare('SELECT id FROM warehouses WHERE tenant_id=? AND code=?').get(tenantId, 'main')
  if (!wh) {
    db.prepare(
      `INSERT INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run('main', tenantId, 'main', 'Almacén Principal', 'mixed', 1, 1)
  }

  const admin = db.prepare('SELECT id FROM users WHERE tenant_id=? AND (username=? OR role=?)').get(tenantId, 'admin', 'admin')
  if (!admin) {
    const existingAdminId = db.prepare('SELECT id FROM users WHERE id=?').get('user-admin')
    const adminId = existingAdminId ? uuidv4() : 'user-admin'
    db.prepare(
      `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
    ).run(adminId, tenantId, 'admin', hashPassword('admin123'), 'Administrador', 'admin', 1, JSON.stringify(ALL_MODULE_IDS))
  }
}

function seedLaundryDefaults(db: Database.Database) {
  try {
    const tenantId = 'eskinboots'
    const countMachines = (db.prepare('SELECT COUNT(*) as count FROM laundry_machines WHERE tenant_id=?').get(tenantId) as any)?.count || 0
    if (countMachines === 0) {
      const insertMachine = db.prepare(`
        INSERT INTO laundry_machines (
          id, tenant_id, code, brand, model, serial_number, capacity_kg, machine_type,
          status, rental_price_day, rental_price_week, rental_price_month, deposit_amount,
          purchase_date, notes, is_active
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
      `)
      insertMachine.run('m-01', tenantId, 'LAV-01', 'Whirlpool', 'Xpert System 17kg', 'WP-782910', 17, 'lavadora', 'available', 150, 450, 1200, 500, '2025-01-15', 'Carga superior con agitador Double Action')
      insertMachine.run('m-02', tenantId, 'LAV-02', 'Mabe', 'Aqua Saver Green 19kg', 'MB-993812', 19, 'lavadora', 'available', 170, 500, 1350, 500, '2025-02-10', 'Ahorradora de agua, ciclo sanitizado')
      insertMachine.run('m-03', tenantId, 'LAV-03', 'Maytag', 'Commercial Grade 20kg', 'MY-102938', 20, 'lavadora', 'available', 200, 600, 1600, 600, '2025-03-01', 'Uso rudo comercial, motor PowerWash')
      insertMachine.run('m-04', tenantId, 'LAV-04', 'Easy', 'Doble Tina 14kg', 'EA-450192', 14, 'doble_tina', 'available', 130, 380, 1000, 400, '2025-04-05', 'Doble tina con centrifugado rápido 5 min')
      insertMachine.run('m-05', tenantId, 'LAV-05', 'Samsung', 'Digital Inverter 18kg', 'SM-884102', 18, 'lavadora', 'available', 180, 520, 1400, 500, '2025-05-12', 'Motor inverter silencioso con Magic Dispenser')
    }

    const countServices = (db.prepare('SELECT COUNT(*) as count FROM laundry_services_catalog WHERE tenant_id=?').get(tenantId) as any)?.count || 0
    if (countServices === 0) {
      const insertService = db.prepare(`
        INSERT INTO laundry_services_catalog (id, tenant_id, name, unit, price, estimated_hours, description, is_active)
        VALUES (?,?,?,?,?,?,?,1)
      `)
      insertService.run('srv-01', tenantId, 'Lavado y Secado x Kilo', 'kg', 24, 24, 'Lavado con jabón biodegradable, suavizante y secado completo listo para doblar.')
      insertService.run('srv-02', tenantId, 'Edredón Individual / Matrimonial', 'pieza', 95, 24, 'Lavado profundo con desmanchado y secado esponjado.')
      insertService.run('srv-03', tenantId, 'Edredón Queen / King Size', 'pieza', 130, 24, 'Lavado en tina de gran capacidad, secado y empacado al vacío o en bolsa.')
      insertService.run('srv-04', tenantId, 'Planchado de Docena (Camisas/Pantalones)', 'docena', 110, 24, 'Planchado a vapor industrial con entrega en gancho.')
      insertService.run('srv-05', tenantId, 'Lavado y Desinfección de Tenis / Calzado', 'pieza', 85, 48, 'Limpieza a detalle de corte, suela y plantillas con secado antibacteriano.')
    }

    // Insumos de Lavandería (Jabón Oriental, Ganchos, Bolsas negras, etc.)
    const countSupplies = (db.prepare('SELECT COUNT(*) as count FROM laundry_supplies WHERE tenant_id=?').get(tenantId) as any)?.count || 0
    if (countSupplies === 0) {
      const insSupply = db.prepare(`
        INSERT INTO laundry_supplies (id, tenant_id, code, name, category, unit, cost_price, sale_price, stock, min_stock, is_active)
        VALUES (?,?,?,?,?,?,?,?,?,?,1)
      `)
      insSupply.run('sup-01', tenantId, 'INS-01', 'Jabón Oriental en Barra 400g', 'detergente', 'pieza', 11, 18, 60, 10)
      insSupply.run('sup-02', tenantId, 'INS-02', 'Bolsa Negra Jumbo Lavandería (Pieza)', 'bolsa', 'pieza', 2.5, 5, 250, 20)
      insSupply.run('sup-03', tenantId, 'INS-03', 'Bolsa Negra Jumbo (Paquete 10 pzas)', 'bolsa', 'paquete', 22, 45, 40, 5)
      insSupply.run('sup-04', tenantId, 'INS-04', 'Ganchos / Perchas de Alambre Reforzado (Docena)', 'gancho', 'docena', 10, 20, 50, 10)
      insSupply.run('sup-05', tenantId, 'INS-05', 'Ganchos / Perchas Plásticas Uso Rudo (Docena)', 'gancho', 'docena', 20, 38, 30, 5)
      insSupply.run('sup-06', tenantId, 'INS-06', 'Detergente Biodegradable Concentrado (Porción 1 Ciclo)', 'detergente', 'porcion', 6, 12, 120, 15)
      insSupply.run('sup-07', tenantId, 'INS-07', 'Suavizante de Telas Aroma Fresco (Porción 1 Ciclo)', 'aditivo', 'porcion', 5, 10, 120, 15)
      insSupply.run('sup-08', tenantId, 'INS-08', 'Desmanchador Líquido Ropa Color (Porción)', 'aditivo', 'porcion', 5, 10, 80, 10)
      insSupply.run('sup-09', tenantId, 'INS-09', 'Bolsa Transparente Cubre-Ropa para Gancho', 'bolsa', 'pieza', 1.8, 4, 180, 20)
    }

    // Asegurar ubicación en local y tarifas por ciclo para máquinas
    db.prepare(`
      UPDATE laundry_machines
      SET location_in_store = CASE
        WHEN code = 'LAV-01' THEN 'Bahía 1 (Sala Frontal)'
        WHEN code = 'LAV-02' THEN 'Bahía 2 (Sala Frontal)'
        WHEN code = 'LAV-03' THEN 'Bahía 3 (Uso Rudo)'
        WHEN code = 'LAV-04' THEN 'Bahía 4 (Doble Tina)'
        WHEN code = 'LAV-05' THEN 'Bahía 5 (Inverter)'
        ELSE 'Sala de Máquinas'
      END,
      rental_price_cycle = COALESCE(NULLIF(rental_price_cycle, 0), 45),
      rental_price_hour = COALESCE(NULLIF(rental_price_hour, 0), 60)
      WHERE tenant_id = ? AND (location_in_store IS NULL OR location_in_store = '')
    `).run(tenantId)
  } catch (err) {
    console.error('Error seeding laundry defaults:', err)
  }
}

function seedRetroactiveDryers(db: Database.Database) {
  try {
    // Limpiar datos que hayan sido auto-sembrados por error en empresas distintas a eskinboots
    const otherTenants = db
      .prepare("SELECT id FROM tenants WHERE id NOT IN ('eskinboots', 'system')")
      .all() as { id: string }[]
    for (const ot of otherTenants) {
      db.prepare(
        `DELETE FROM laundry_machines
         WHERE tenant_id = ? AND id IN (?, ?, ?, ?)
           AND id NOT IN (SELECT DISTINCT machine_id FROM laundry_rentals WHERE tenant_id = ?)`
      ).run(ot.id, `m-sec-01-${ot.id}`, `m-sec-02-${ot.id}`, `m-sec-03-${ot.id}`, `m-sec-04-${ot.id}`, ot.id)
      db.prepare(
        `DELETE FROM laundry_supplies
         WHERE tenant_id = ? AND id = ?
           AND id NOT IN (SELECT DISTINCT supply_id FROM laundry_supply_sale_items WHERE tenant_id = ?)`
      ).run(ot.id, `sup-10-${ot.id}`, ot.id)
      db.prepare(
        `DELETE FROM laundry_services_catalog
         WHERE tenant_id = ? AND id = ?
           AND id NOT IN (SELECT DISTINCT service_id FROM laundry_order_items WHERE tenant_id = ? AND service_id IS NOT NULL)`
      ).run(ot.id, `srv-06-${ot.id}`, ot.id)
    }

    const tenantIds = ['eskinboots']

    for (const tId of tenantIds) {
      // 1. Verificar si ya existen secadoras para este tenant
      const dryerCount = (
        db.prepare("SELECT COUNT(*) as count FROM laundry_machines WHERE tenant_id = ? AND machine_type = 'secadora'").get(tId) as any
      )?.count || 0

      if (dryerCount === 0) {
        const insertMachine = db.prepare(`
          INSERT INTO laundry_machines (
            id, tenant_id, code, brand, model, serial_number, capacity_kg, machine_type,
            status, rental_price_day, rental_price_week, rental_price_month, deposit_amount,
            purchase_date, notes, is_active, location_in_store, rental_price_cycle, rental_price_hour
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'secadora', 'available', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `)

        insertMachine.run(
          `m-sec-01-${tId}`, tId, 'SEC-01', 'Whirlpool', 'Supreme Care Gas 18kg', 'WP-SEC-7101',
          18, 160, 480, 1250, 500, '2025-06-01', 'Secadora a gas de secado rápido y sensor de humedad óptimo',
          'Bahía Secado S-01 (Gas)', 45, 60
        )
        insertMachine.run(
          `m-sec-02-${tId}`, tId, 'SEC-02', 'Mabe', 'Sensor Dry Eléctrica 19kg', 'MB-SEC-8202',
          19, 170, 500, 1350, 500, '2025-06-15', 'Secadora eléctrica con control de temperatura y tambor porcelanizado',
          'Bahía Secado S-02 (Eléctrica)', 45, 60
        )
        insertMachine.run(
          `m-sec-03-${tId}`, tId, 'SEC-03', 'Maytag', 'Commercial Grade 20kg', 'MY-SEC-9303',
          20, 200, 600, 1600, 600, '2025-07-01', 'Secadora industrial para alta demanda y cobertores pesados',
          'Bahía Secado S-03 (Uso Rudo)', 50, 65
        )
        insertMachine.run(
          `m-sec-04-${tId}`, tId, 'SEC-04', 'Samsung', 'HeatPump Inverter 17kg', 'SM-SEC-4404',
          17, 180, 520, 1400, 500, '2025-07-20', 'Secadora inverter de alta eficiencia y cuidado de ropa delicada',
          'Bahía Secado S-04 (Inverter)', 45, 60
        )
      }

      // 2. Asegurar existencia de insumo para secado (toallitas antiestáticas)
      const supplyCount = (
        db.prepare("SELECT COUNT(*) as count FROM laundry_supplies WHERE tenant_id = ? AND code = 'INS-10'").get(tId) as any
      )?.count || 0
      if (supplyCount === 0) {
        db.prepare(`
          INSERT INTO laundry_supplies (id, tenant_id, code, name, category, unit, cost_price, sale_price, stock, min_stock, is_active)
          VALUES (?, ?, 'INS-10', 'Toallitas Antiestáticas / Suavizante para Secadora (Caja 2 pzas)', 'aditivo', 'paquete', 4, 10, 80, 15, 1)
        `).run(`sup-10-${tId}`, tId)
      }

      // 3. Asegurar existencia de servicio de secado en catálogo
      const serviceCount = (
        db.prepare("SELECT COUNT(*) as count FROM laundry_services_catalog WHERE tenant_id = ? AND id = 'srv-06'").get(tId) as any
      )?.count || 0
      if (serviceCount === 0) {
        db.prepare(`
          INSERT OR IGNORE INTO laundry_services_catalog (id, tenant_id, name, unit, price, estimated_hours, description, is_active)
          VALUES (?, ?, 'Ciclo de Secado Express en Sala (15-20kg)', 'servicio', 45, 1, 'Secado rápido en secadora industrial de gas o eléctrica con temperatura regulada.', 1)
        `).run(`srv-06-${tId}`, tId)
      }

      // 4. Actualizar tarifas base si alguna secadora quedó en 0
      db.prepare(`
        UPDATE laundry_machines
        SET rental_price_cycle = COALESCE(NULLIF(rental_price_cycle, 0), 45),
            rental_price_hour = COALESCE(NULLIF(rental_price_hour, 0), 60)
        WHERE tenant_id = ? AND machine_type = 'secadora'
      `).run(tId)
    }
  } catch (err) {
    console.error('Error seeding retroactive dryers:', err)
  }
}

function seedBiometricDefaults(db: Database.Database) {
  try {
    const tenantId = 'eskinboots'
    // Asegurar que 'checador' esté incluido en allowed_modules de eskinboots y system
    const tenantsRows = db
      .prepare("SELECT id, allowed_modules FROM tenants WHERE id IN ('eskinboots', 'system')")
      .all() as { id: string; allowed_modules: string | null }[]
    for (const t of tenantsRows) {
      if (t.allowed_modules) {
        try {
          const parsed = JSON.parse(t.allowed_modules)
          if (Array.isArray(parsed) && !parsed.includes('checador') && !parsed.includes('*')) {
            parsed.push('checador')
            db.prepare('UPDATE tenants SET allowed_modules = ? WHERE id = ?').run(JSON.stringify(parsed), t.id)
          }
        } catch {
          // ignore
        }
      }
    }

    const usersRows = db
      .prepare("SELECT id, allowed_modules FROM users WHERE tenant_id IN ('eskinboots', 'system')")
      .all() as { id: string; allowed_modules: string | null }[]
    for (const u of usersRows) {
      if (u.allowed_modules) {
        try {
          const parsed = JSON.parse(u.allowed_modules)
          if (Array.isArray(parsed) && !parsed.includes('checador') && !parsed.includes('*')) {
            parsed.push('checador')
            db.prepare('UPDATE users SET allowed_modules = ? WHERE id = ?').run(JSON.stringify(parsed), u.id)
          }
        } catch {
          // ignore
        }
      }
    }

    // Asegurar que existan usuarios de Supervisor y Cajero para pruebas de LFT y Overrides
    const supExists = db.prepare('SELECT id FROM users WHERE tenant_id = ? AND username = ?').get(tenantId, 'supervisor') as { id: string } | undefined
    const supUserId = supExists?.id || (db.prepare('SELECT id FROM users WHERE id = ?').get('user-supervisor') ? uuidv4() : 'user-supervisor')
    if (!supExists) {
      db.prepare(
        `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
         VALUES (?, ?, 'supervisor', ?, 'Carlos Méndez · Supervisor Piso', 'supervisor', 1, ?, datetime('now','utc'), datetime('now','utc'))`
      ).run(supUserId, tenantId, hashPassword('super123'), JSON.stringify(ALL_MODULE_IDS))
    }

    const cashExists = db.prepare('SELECT id FROM users WHERE tenant_id = ? AND username = ?').get(tenantId, 'cajero1') as { id: string } | undefined
    const cashUserId = cashExists?.id || (db.prepare('SELECT id FROM users WHERE id = ?').get('user-cajero1') ? uuidv4() : 'user-cajero1')
    if (!cashExists) {
      db.prepare(
        `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, allowed_modules, created_at, updated_at)
         VALUES (?, ?, 'cajero1', ?, 'Sofía Ramírez · Cajera Principal', 'cashier', 1, ?, datetime('now','utc'), datetime('now','utc'))`
      ).run(cashUserId, tenantId, hashPassword('caja123'), JSON.stringify(ALL_MODULE_IDS))
    }

    const adminRow = db.prepare('SELECT id FROM users WHERE tenant_id = ? AND (username = ? OR role = ?)').get(tenantId, 'admin', 'admin') as { id: string } | undefined
    const adminUserId = adminRow?.id || 'user-admin'

    // Sembrar perfiles biométricos si no existen
    const countProfiles = (db.prepare('SELECT COUNT(*) as count FROM biometric_profiles WHERE tenant_id = ?').get(tenantId) as any)?.count || 0
    if (countProfiles === 0) {
      const insProfile = db.prepare(`
        INSERT INTO biometric_profiles (
          id, tenant_id, user_id, employee_code, curp, nss, position_title, work_schedule,
          template_hash, encrypted_template, finger_index, usb_sensor_id, can_override_pos, max_discount_override, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `)

      insProfile.run(
        'bio-prof-admin',
        tenantId,
        adminUserId,
        'EMP-001',
        'GOMA880412HDFR09',
        '44908812345',
        'Director / Administrador General',
        '08:30-18:00',
        'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a01',
        'AES256GCM:ISO19794_2:MINUTIAE_TPL_EMP001_ADMIN_VERIFIED_V2',
        'RIGHT_INDEX',
        'HID-DP-UAREU4500-01',
        1,
        50
      )

      insProfile.run(
        'bio-prof-supervisor',
        tenantId,
        supUserId,
        'EMP-002',
        'MEMC910722MDFN04',
        '51910754321',
        'Supervisor de Piso y Cajas',
        '09:00-18:30',
        'sha256:4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf02',
        'AES256GCM:ISO19794_2:MINUTIAE_TPL_EMP002_SUPERVISOR_VERIFIED_V2',
        'RIGHT_THUMB',
        'HID-DP-UAREU4500-01',
        1,
        25
      )

      insProfile.run(
        'bio-prof-cashier',
        tenantId,
        cashUserId,
        'EMP-003',
        'RAMS971103MDFR08',
        '62971198765',
        'Cajera Turno Matutino',
        '09:00-17:00',
        'sha256:ef2d127de37b942baad06145e54b0c619a1f22327b2ebbcfbec78f5564afe303',
        'AES256GCM:ISO19794_2:MINUTIAE_TPL_EMP003_CASHIER_VERIFIED_V2',
        'RIGHT_INDEX',
        'HID-DP-UAREU4500-01',
        0,
        0
      )
    }

    // Sembrar dispositivos vinculados iniciales
    const countDevices = (db.prepare('SELECT COUNT(*) as count FROM biometric_devices WHERE tenant_id = ?').get(tenantId) as any)?.count || 0
    if (countDevices === 0) {
      const insDev = db.prepare(`
        INSERT INTO biometric_devices (
          id, tenant_id, device_uuid, device_name, device_type, platform, assigned_user_id,
          session_token_hash, last_ip, is_online, is_active, last_seen_at, meta
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now','utc'), ?)
      `)

      insDev.run(
        'bio-dev-usb-01',
        tenantId,
        'HID-VID05BA-PID000A-SN4500',
        'DigitalPersona U.are.U 4500 Optical HID',
        'USB_SCANNER',
        'usb_hid',
        null,
        'usb_hardware_trusted_local_bus',
        'USB::BUS-001::DEV-004',
        1,
        JSON.stringify({ vendorId: '0x05BA', productId: '0x000A', dpi: 512, sdk: 'Node-HID / DP-Minutiae' })
      )

      insDev.run(
        'bio-dev-mob-01',
        tenantId,
        'MOB-UUID-SUPERVISOR-A92F',
        'iPhone 15 Pro · Supervisor Carlos Méndez',
        'MOBILE_DEVICE',
        'ios',
        supUserId,
        'hmac_sha256_tok_98a76b54c3210fed',
        '192.168.1.142',
        1,
        JSON.stringify({ biometricApi: 'LocalAuthentication / FaceID + TouchID', pwaVersion: '2.1.0' })
      )
    }

    // Asegurar que no existan registros ficticios o falsos en la bitácora del checador
    db.prepare("DELETE FROM biometric_logs WHERE id IN ('bio-log-01', 'bio-log-02', 'bio-log-03') OR digital_signature LIKE 'LFT132-HMAC-%'").run()
  } catch (err) {
    console.error('Error seeding biometric defaults:', err)
  }
}

function seedProductionDefaults(db: Database.Database) {
  try {
    const tenantId = 'eskinboots'

    // 1. Sembrar Proveedores de Insumos del Almacén de Insumos (Independientes)
    const countMatSups =
      (
        db
          .prepare('SELECT COUNT(*) as c FROM production_material_suppliers WHERE tenant_id = ?')
          .get(tenantId) as any
      )?.c || 0

    let supPielesId = 'mat-sup-01'
    let supSuelasId = 'mat-sup-02'
    let supQuimicosId = 'mat-sup-03'

    if (countMatSups === 0) {
      const s1 = saveProductionMaterialSupplier({
        tenantId,
        code: 'PROV-INS-001',
        name: 'Curtiduría y Sintéticos del Bajío S.A.',
        specialty: 'Cortes Sintéticos, Charol, Textil Azteca y Forros',
        contactName: 'Ing. Roberto Villalobos',
        phone: '(477) 714 88 90',
        email: 'ventas@sinteticosbajio.com.mx',
        address: 'Blvd. Hilario Medina 1420, Col. Killian',
        city: 'León, Gto.',
        leadTimeDays: 2,
        paymentTerms: 'Crédito 15 días',
        notes: 'Proveedor principal de cortes Azteca, Charol Malteada y Forro Porcino/Sintético.'
      })
      supPielesId = s1.id

      const s2 = saveProductionMaterialSupplier({
        tenantId,
        code: 'PROV-INS-002',
        name: 'Suelas e Inyecciones Ranil de León',
        specialty: 'Suelas Ranil, TR, PVC y Huella Infantil',
        contactName: 'Lic. Mariana Montes',
        phone: '(477) 329 44 10',
        email: 'pedidos@suelasranil.mx',
        address: 'Calle Purísima 508, Ciudad Industrial',
        city: 'León, Gto.',
        leadTimeDays: 3,
        paymentTerms: 'Crédito 30 días',
        notes: 'Especialistas en suela Ranil para huarache y sandalia infantil.'
      })
      supSuelasId = s2.id

      const s3 = saveProductionMaterialSupplier({
        tenantId,
        code: 'PROV-INS-003',
        name: 'Adhesivos, Plantas y Empaques Industriales',
        specialty: 'Pegamento PU, Halógeno, Hebillas y Cajas de Calzado',
        contactName: 'Sr. Gerardo Fonseca',
        phone: '(477) 761 09 22',
        email: 'contacto@adhesivosleoneses.com',
        address: 'Av. Tecnológico 310, Julián de Obregón',
        city: 'León, Gto.',
        leadTimeDays: 1,
        paymentTerms: 'Contado',
        notes: 'Entrega inmediata de pegamentos y cajas armables.'
      })
      supQuimicosId = s3.id
    } else {
      const rows = db
        .prepare('SELECT id, code FROM production_material_suppliers WHERE tenant_id = ?')
        .all(tenantId) as any[]
      supPielesId = rows[0]?.id || supPielesId
      supSuelasId = rows[1]?.id || rows[0]?.id || supSuelasId
      supQuimicosId = rows[2]?.id || rows[0]?.id || supQuimicosId
    }

    // 2. Sembrar Catálogo Inicial en el Almacén de Insumos (algunos con stock suficiente y otros con stock bajo/faltante para demostrar alertas de compra)
    const countMats =
      (
        db
          .prepare('SELECT COUNT(*) as c FROM production_materials WHERE tenant_id = ?')
          .get(tenantId) as any
      )?.c || 0

    let matAztecaNegroId = ''
    let matSuela1517Id = ''

    if (countMats === 0) {
      const m1 = saveProductionMaterial({
        tenantId,
        code: 'INS-COR-001',
        name: 'Corte Azteca/Negro c/ Tira Lona Spiderman',
        category: 'corte',
        unit: 'dm2',
        color: 'Azteca/Negro',
        stockOnHand: 950, // Alcanza para ~52 pares (18 dm2/par), faltará cuando se piden 96+ pares
        minStock: 300,
        reorderPoint: 600,
        costUnit: 1.85,
        yieldPerPair: 18,
        defaultSupplierId: supPielesId,
        warehouseLocation: 'Almacén Insumos · Estante A-01',
        notes: 'Textil telar Azteca Negro de alta resistencia para Estilo 201.'
      })
      matAztecaNegroId = m1.id

      saveProductionMaterial({
        tenantId,
        code: 'INS-COR-002',
        name: 'Corte Charol Malteada Pastel',
        category: 'corte',
        unit: 'dm2',
        color: 'Rosa Pastel / Malteada',
        stockOnHand: 420, // Stock bajo intencional para activar alerta de compra de insumo
        minStock: 250,
        reorderPoint: 500,
        costUnit: 2.1,
        yieldPerPair: 16,
        defaultSupplierId: supPielesId,
        warehouseLocation: 'Almacén Insumos · Estante A-02',
        notes: 'Charol sintético suave para estilos infantiles 011 y 037.'
      })

      saveProductionMaterial({
        tenantId,
        code: 'INS-COR-003',
        name: 'Corte Azteca/Shedron Naranja',
        category: 'corte',
        unit: 'dm2',
        color: 'Shedron / Naranja',
        stockOnHand: 2800,
        minStock: 400,
        reorderPoint: 800,
        costUnit: 1.85,
        yieldPerPair: 18,
        defaultSupplierId: supPielesId,
        warehouseLocation: 'Almacén Insumos · Estante A-03',
        notes: 'Corte para estilo 928.'
      })

      saveProductionMaterial({
        tenantId,
        code: 'INS-FOR-001',
        name: 'Forro Sintético Transpirable Antomic',
        category: 'forro',
        unit: 'dm2',
        color: 'Natural / Miel',
        stockOnHand: 4500,
        minStock: 800,
        reorderPoint: 1500,
        costUnit: 0.95,
        yieldPerPair: 12,
        defaultSupplierId: supPielesId,
        warehouseLocation: 'Almacén Insumos · Estante B-01',
        notes: 'Forro general para línea de huarache.'
      })

      saveProductionMaterial({
        tenantId,
        code: 'INS-SUE-001',
        name: 'Suela Ranil Antiderrapante (Corrida 12 - 14)',
        category: 'suela',
        unit: 'par',
        color: 'Caramelo / Negro',
        sizeRange: '12 - 14',
        stockOnHand: 60, // Bajo para disparar requerimiento de compra cuando hay +96 pares
        minStock: 48,
        reorderPoint: 96,
        costUnit: 18.5,
        yieldPerPair: 1,
        defaultSupplierId: supSuelasId,
        warehouseLocation: 'Almacén Insumos · Rack Suelas C-01',
        notes: 'Suela Ranil flexible punto 12 al 14.'
      })

      const mSuela2 = saveProductionMaterial({
        tenantId,
        code: 'INS-SUE-002',
        name: 'Suela Ranil Antiderrapante (Corrida 15 - 17)',
        category: 'suela',
        unit: 'par',
        color: 'Caramelo / Negro',
        sizeRange: '15 - 17',
        stockOnHand: 180,
        minStock: 48,
        reorderPoint: 96,
        costUnit: 21.0,
        yieldPerPair: 1,
        defaultSupplierId: supSuelasId,
        warehouseLocation: 'Almacén Insumos · Rack Suelas C-02',
        notes: 'Suela Ranil punto 15 al 17.'
      })
      matSuela1517Id = mSuela2.id

      saveProductionMaterial({
        tenantId,
        code: 'INS-SUE-003',
        name: 'Suela Ranil Antiderrapante (Corrida 18 - 21)',
        category: 'suela',
        unit: 'par',
        color: 'Caramelo / Negro',
        sizeRange: '18 - 21',
        stockOnHand: 160,
        minStock: 48,
        reorderPoint: 96,
        costUnit: 24.0,
        yieldPerPair: 1,
        defaultSupplierId: supSuelasId,
        warehouseLocation: 'Almacén Insumos · Rack Suelas C-03',
        notes: 'Suela Ranil punto 18 al 21.'
      })

      saveProductionMaterial({
        tenantId,
        code: 'INS-QUI-001',
        name: 'Pegamento Poliuretano Soldador Calzado',
        category: 'pegamento_quimico',
        unit: 'litro',
        color: 'Transparente',
        stockOnHand: 18,
        minStock: 10,
        reorderPoint: 15,
        costUnit: 145.0,
        yieldPerPair: 0.04,
        defaultSupplierId: supQuimicosId,
        warehouseLocation: 'Almacén Insumos · Gabinete Químicos D-01',
        notes: 'Pegamento de ensuelado de alta adherencia.'
      })

      saveProductionMaterial({
        tenantId,
        code: 'INS-EMP-001',
        name: 'Caja Individual Impresa Nova Kids + Papel China',
        category: 'empaque',
        unit: 'pieza',
        color: 'Full Color',
        stockOnHand: 350,
        minStock: 150,
        reorderPoint: 250,
        costUnit: 4.8,
        yieldPerPair: 1,
        defaultSupplierId: supQuimicosId,
        warehouseLocation: 'Almacén Insumos · Mezanine Empaque E-01',
        notes: 'Caja individual para empaque final.'
      })

      // Sembrar 1 Orden de Compra de Insumos de ejemplo
      if (matAztecaNegroId && matSuela1517Id) {
        saveProductionMaterialPurchase({
          tenantId,
          supplierId: supPielesId,
          expectedDate: '2026-11-08',
          notes: 'Reposición programada de sintéticos para Semana 45',
          items: [
            {
              materialId: matAztecaNegroId,
              quantityOrdered: 1200,
              unitCost: 1.85,
              notes: 'Rollos Azteca Negro 1.40m'
            }
          ]
        })
      }
    }

    // 3. Sembrado de datos de producción iniciales (los horarios y pedidos reales se cargan desde Excel / captura directa)
  } catch (err) {
    console.error('Error seeding production defaults:', err)
  }
}

function seedHrDefaults(db: Database.Database) {
  try {
    const tenantId = 'eskinboots'
    const countEmps =
      (db.prepare('SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ?').get(tenantId) as any)?.c || 0
    if (countEmps > 0) return

    const depProd = saveHrDepartment({
      tenantId,
      code: 'DEP-PROD',
      name: 'Planta Producción, Corte y Pespunte',
      managerName: 'Ing. Arturo Mendoza',
      description: 'Personal operativo de fábrica (Nómina fija, Destajo por par y Esquema Mixto).'
    })

    const depVentas = saveHrDepartment({
      tenantId,
      code: 'DEP-VTAS',
      name: 'Ventas y Sucursales POS',
      managerName: 'Lic. Valeria Ríos',
      description: 'Cajeros, asesores de piso y encargados de sucursal.'
    })

    const depExternos = saveHrDepartment({
      tenantId,
      code: 'DEP-FREE',
      name: 'Diseño, Modelaje y Freelancers Externos',
      managerName: 'Dirección Creativa',
      description: 'Colaboradores externos por honorarios, desarrollo de hormas, marketing y fotografía.'
    })

    const whRow = db.prepare('SELECT id FROM warehouses WHERE tenant_id=?').get(tenantId) as { id: string } | undefined
    const defaultWarehouseId = whRow?.id || 'main'

    // 1. Trabajador de Nómina Fija (Sueldo Base Semanal)
    const emp1 = saveHrEmployee({
      tenantId,
      employeeCode: 'EMP-001',
      departmentId: depProd.id,
      warehouseId: defaultWarehouseId,
      firstName: 'Arturo',
      lastName: 'Mendoza Salazar',
      positionTitle: 'Supervisor de Planta y Calidad',
      contractType: 'indeterminado',
      paymentPeriod: 'semanal',
      baseSalary: 3850,
      dailySalary: 550,
      pieceRate: 0,
      pieceUnit: 'par',
      workSchedule: 'L-S 08:00 - 17:00',
      hireDate: '2024-02-15',
      curp: 'MESA850412HGTRRA09',
      rfc: 'MESA8504129A1',
      nss: '11988472610',
      phone: '4771234501',
      bankName: 'BBVA',
      bankClabe: '012225001928374651',
      notes: 'Esquema Nómina Fija LFT con prestaciones de ley.'
    })

    // 2. Trabajadora de Nómina Fija (Ventas POS)
    saveHrEmployee({
      tenantId,
      employeeCode: 'EMP-002',
      departmentId: depVentas.id,
      warehouseId: defaultWarehouseId,
      firstName: 'Valeria',
      lastName: 'Ríos Castellanos',
      positionTitle: 'Encargada de Tienda y Caja',
      contractType: 'indeterminado',
      paymentPeriod: 'semanal',
      baseSalary: 2800,
      dailySalary: 400,
      pieceRate: 0,
      pieceUnit: 'par',
      workSchedule: 'L-D 10:00 - 19:00 (Descanso Martes)',
      hireDate: '2024-06-01',
      curp: 'RICV920821MGTLSA04',
      rfc: 'RICV920821KL8',
      nss: '11928374655',
      phone: '4772345602',
      bankName: 'Banorte',
      bankClabe: '072225009182736450',
      notes: 'Esquema Nómina Fija + bonos de puntualidad y ventas.'
    })

    // 3. Trabajador a DESTAJO Puro (Cortador de Piel/Sintético por Par)
    const empDestajo1 = saveHrEmployee({
      tenantId,
      employeeCode: 'EMP-003',
      departmentId: depProd.id,
      warehouseId: defaultWarehouseId,
      firstName: 'José Guadalupe',
      lastName: 'Hernández Lira',
      positionTitle: 'Maestro Cortador (Destajo)',
      contractType: 'destajo',
      paymentPeriod: 'destajo',
      baseSalary: 0,
      dailySalary: 0,
      pieceRate: 14.5,
      pieceUnit: 'par',
      workSchedule: 'L-V 08:00 - 18:00 (Por Lotes)',
      hireDate: '2024-09-10',
      curp: 'HELG881212HGTNRA01',
      rfc: 'HELG8812127B2',
      nss: '11882736451',
      phone: '4778901234',
      bankName: 'Santander',
      bankClabe: '014225008172635490',
      notes: 'Pago 100% a Destajo: $14.50 MXN por par cortado según tarjetas de producción.'
    })

    // 4. Trabajadora en Esquema MIXTO (Sueldo Base Garantía + Destajo por Pespunte)
    const empMixto = saveHrEmployee({
      tenantId,
      employeeCode: 'EMP-004',
      departmentId: depProd.id,
      warehouseId: defaultWarehouseId,
      firstName: 'María del Carmen',
      lastName: 'Gómez Ornelas',
      positionTitle: 'Encargada de Pespunte y Adorno',
      contractType: 'mixto',
      paymentPeriod: 'semanal',
      baseSalary: 1400,
      dailySalary: 200,
      pieceRate: 11.0,
      pieceUnit: 'par',
      workSchedule: 'L-S 08:00 - 17:00',
      hireDate: '2025-01-12',
      curp: 'GOOC900716MGTMRA08',
      rfc: 'GOOC900716P19',
      nss: '11901827364',
      phone: '4775559876',
      bankName: 'BBVA',
      bankClabe: '012225005544332211',
      notes: 'Esquema Mixto: Sueldo base garantía ($1,400/sem) + $11.00 MXN por par pespuntado.'
    })

    // 5. Colaborador FREELANCER / Honorarios (Modelista y Fotografía de Catálogo)
    const empFreelance = saveHrEmployee({
      tenantId,
      employeeCode: 'FREE-001',
      departmentId: depExternos.id,
      warehouseId: defaultWarehouseId,
      firstName: 'Sebastián',
      lastName: 'Villaseñor Prado',
      positionTitle: 'Modelista 3D & Diseñador Freelance',
      contractType: 'freelance',
      paymentPeriod: 'proyecto',
      baseSalary: 2500,
      dailySalary: 0,
      pieceRate: 650,
      pieceUnit: 'entregable',
      workSchedule: 'Remoto / Por Entregable',
      hireDate: '2025-03-01',
      rfc: 'VIPS940310AB3',
      phone: '4773332211',
      email: 'sebastian.design@estudio3d.mx',
      bankName: 'Nu México / SPEI',
      bankClabe: '638180000192837465',
      notes: 'Freelance externo: Iguala base por colección ($2,500) + $650 por ficha técnica/graduación de corrida entregada.'
    })

    const today = new Date().toISOString().slice(0, 10)

    // Registrar tickets de destajo e incidencias de muestra para la semana activa
    saveHrIncident({
      tenantId,
      employeeId: empDestajo1.id,
      incidentType: 'piecework',
      startDate: today,
      endDate: today,
      daysCount: 240, // 240 pares cortados (20 lotes de 12 pares)
      amount: 240 * 14.5, // $3,480.00
      status: 'approved',
      reason: 'Corte de 20 lotes (240 pares) Estilos 201 y 037 - Semana 45',
      approvedBy: 'Ing. Arturo Mendoza',
      notes: 'Tarjetas de producción verificadas en departamento de Corte.'
    })

    saveHrIncident({
      tenantId,
      employeeId: empMixto.id,
      incidentType: 'piecework',
      startDate: today,
      endDate: today,
      daysCount: 180, // 180 pares pespuntados
      amount: 180 * 11.0, // $1,980.00
      status: 'approved',
      reason: 'Pespunte de 15 lotes (180 pares) Estilo 201 Spiderman',
      approvedBy: 'Ing. Arturo Mendoza'
    })

    saveHrIncident({
      tenantId,
      employeeId: empFreelance.id,
      incidentType: 'freelance_fee',
      startDate: today,
      endDate: today,
      daysCount: 2, // 2 entregables de modelaje/ficha técnica
      amount: 2 * 650, // $1,300.00
      status: 'approved',
      reason: 'Entrega de graduación de patrones Estilo 928 y render catálogo',
      approvedBy: 'Dirección General'
    })

    saveHrIncident({
      tenantId,
      employeeId: emp1.id,
      incidentType: 'bonus',
      startDate: today,
      endDate: today,
      daysCount: 1,
      amount: 450,
      status: 'approved',
      reason: 'Bono de productividad y cumplimiento de meta semanal de planta',
      approvedBy: 'Dirección General'
    })

    // Generar una pre-nómina inicial que combina Nómina + Destajo + Freelance
    saveHrPayroll({
      tenantId,
      periodLabel: 'Semana 45 · Nómina, Destajo y Freelancers',
      periodType: 'semanal',
      startDate: today,
      endDate: today,
      notes: 'Corte semanal integrando sueldos fijos de planta/tienda, destajo por pares producidos y entregables freelance.'
    })
  } catch (err) {
    console.error('Error seeding HR defaults:', err)
  }
}

function seedTanneryDefaults(db: Database.Database) {
  try {
    const tenantId = 'eskinboots'

    // 1. Catálogo inicial de Químicos y Sales de Tenería
    const countChems = (
      db.prepare('SELECT COUNT(*) as c FROM tannery_chemicals WHERE tenant_id = ?').get(tenantId) as any
    )?.c || 0

    let cCromoId = 'chem-cromo-01'
    let cQuebrachoId = 'chem-quebracho-02'
    let cAceiteId = 'chem-aceite-03'
    let cAnilinaId = 'chem-anilina-04'
    let cAcidoId = 'chem-acido-05'

    if (countChems === 0) {
      saveTanneryChemical({
        tenantId,
        code: 'Q-SAL-01',
        name: 'Sal de Mar Gruesa Especial Saladero',
        category: 'sal_conservacion',
        unit: 'kg',
        stockOnHand: 4500,
        minStock: 1000,
        unitCost: 3.2,
        supplierName: 'Salinera de Colima S.A.',
        notes: 'Para salado y conservación de piel fresca en descarne.'
      })
      const c2 = saveTanneryChemical({
        tenantId,
        code: 'Q-CROMO-01',
        name: 'Sulfato Básico de Cromo 33% Bas.',
        category: 'curtiente_cromo',
        unit: 'kg',
        stockOnHand: 1850,
        minStock: 400,
        unitCost: 48.5,
        supplierName: 'Química Industrial de León',
        notes: 'Agente curtiente principal para piel Wet-Blue hidrófuga y flexible.'
      })
      cCromoId = c2.id

      const c3 = saveTanneryChemical({
        tenantId,
        code: 'Q-QUEB-01',
        name: 'Extracto de Quebracho y Mimosa Atomizado',
        category: 'recurtiente_vegetal',
        unit: 'kg',
        stockOnHand: 920,
        minStock: 250,
        unitCost: 36.0,
        supplierName: 'Taninos y Extractos Sudamericanos',
        notes: 'Recurtido vegetal que aporta plenitud, cuerpo y flor firme para bota.'
      })
      cQuebrachoId = c3.id

      const c4 = saveTanneryChemical({
        tenantId,
        code: 'Q-OIL-01',
        name: 'Aceite Sulfonado y Cera Hidrofugante',
        category: 'engrasante',
        unit: 'kg',
        stockOnHand: 680,
        minStock: 150,
        unitCost: 65.0,
        supplierName: 'Especialidades Grasas Bajío',
        notes: 'Engrase para toque graso y efecto pull-up típico de bota vaquera.'
      })
      cAceiteId = c4.id

      const c5 = saveTanneryChemical({
        tenantId,
        code: 'Q-DYE-01',
        name: 'Anilina Marrón Tabaco Concentrada',
        category: 'anilina_colorante',
        unit: 'kg',
        stockOnHand: 140,
        minStock: 30,
        unitCost: 195.0,
        supplierName: 'Colorantes y Pigmentos de México',
        notes: 'Teñido penetrante a bombo para fondo uniforme.'
      })
      cAnilinaId = c5.id

      const c6 = saveTanneryChemical({
        tenantId,
        code: 'Q-ACID-01',
        name: 'Ácido Fórmico 85% Grado Tenería',
        category: 'acido_piquel',
        unit: 'kg',
        stockOnHand: 520,
        minStock: 120,
        unitCost: 28.0,
        supplierName: 'Química Industrial de León',
        notes: 'Fijación de anilinas y recurtientes mediante descenso de pH a 3.6.'
      })
      cAcidoId = c6.id
    }

    // 2. Receta Maestra de Demostración
    const countRecipes = (
      db.prepare('SELECT COUNT(*) as c FROM tannery_recipes WHERE tenant_id = ?').get(tenantId) as any
    )?.c || 0

    let recipeId = 'rec-crazy-01'
    if (countRecipes === 0) {
      const rec = saveTanneryRecipe({
        tenantId,
        code: 'REC-CRAZY-01',
        name: 'Crazy Horse Tabaco Rústico 1.8-2.0mm',
        processStage: 'proceso_completo',
        rawType: 'wet_blue',
        targetLeatherType: 'Crazy Horse Pull-Up',
        targetCalibreMm: '1.8 - 2.0 mm',
        expectedYieldDm2PerKg: 16.5,
        maxVariancePct: 5.0,
        estimatedLaborCostPerKg: 4.8,
        estimatedOverheadPerKg: 2.2,
        notes: 'Fórmula maestra de recurtido, teñido y engrase con ceras calientes para bota rústica de alta resistencia.',
        items: [
          {
            chemicalId: cCromoId,
            chemicalCode: 'Q-CROMO-01',
            chemicalName: 'Sulfato Básico de Cromo 33%',
            stageOrder: 1,
            stageName: 'Recurtido y Fijación',
            percentageOnHideWeight: 3.5,
            temperatureC: 38,
            durationMinutes: 90
          },
          {
            chemicalId: cQuebrachoId,
            chemicalCode: 'Q-QUEB-01',
            chemicalName: 'Extracto de Quebracho Atomizado',
            stageOrder: 2,
            stageName: 'Recurtido Vegetal de Llenado',
            percentageOnHideWeight: 5.0,
            temperatureC: 40,
            durationMinutes: 120
          },
          {
            chemicalId: cAceiteId,
            chemicalCode: 'Q-OIL-01',
            chemicalName: 'Aceite Sulfonado Hidrofugante',
            stageOrder: 3,
            stageName: 'Engrase y Toque Graso',
            percentageOnHideWeight: 6.5,
            temperatureC: 50,
            durationMinutes: 90
          },
          {
            chemicalId: cAnilinaId,
            chemicalCode: 'Q-DYE-01',
            chemicalName: 'Anilina Marrón Tabaco Concentrada',
            stageOrder: 4,
            stageName: 'Teñido Penetrante a Bombo',
            percentageOnHideWeight: 1.2,
            temperatureC: 50,
            durationMinutes: 60
          },
          {
            chemicalId: cAcidoId,
            chemicalCode: 'Q-ACID-01',
            chemicalName: 'Ácido Fórmico 85%',
            stageOrder: 5,
            stageName: 'Fijación de Baño pH 3.6',
            percentageOnHideWeight: 1.0,
            temperatureC: 45,
            durationMinutes: 45
          }
        ]
      })
      recipeId = rec.id
    }

    // 3. Lotes iniciales de Tenería (1 terminado y medido con rendimiento dm2 y 1 en proceso)
    const countBatches = (
      db.prepare('SELECT COUNT(*) as c FROM tannery_batches WHERE tenant_id = ?').get(tenantId) as any
    )?.c || 0

    if (countBatches === 0) {
      // Lote 1: Terminado y Medido en dm2 (Traspasado a Almacén de Insumos de Calzado)
      const b1 = createTanneryBatch({
        tenantId,
        batchFolio: 'LOTE-TAN-001',
        rawType: 'wet_blue',
        supplierName: 'Curtidos y Saladeros San Francisco S.A.',
        originRastro: 'Rastro TIF 104 Lagos de Moreno',
        hidesCount: 60,
        inputWeightKg: 1200,
        rawCostPerKg: 34.5,
        recipeId,
        drumCode: 'BOMBO-02',
        targetColor: 'Tabaco Crazy',
        targetCalibreMm: '1.8 - 2.0 mm',
        targetFinish: 'Crazy Horse',
        notes: 'Piel Wet-Blue de primera calidad sin marcas de garrapata para corrida de bota vaquera exportación.',
        createdBy: 'Ing. Salvador Durán'
      })

      // Registrar medición real en dm2 para Lote 1 (Cálculo de Yield y absorción por Corte de Calzado)
      recordTanneryOutput({
        tenantId,
        batchId: b1.id,
        leatherName: 'Piel Vacuna Crazy Horse Tabaco',
        calibreMm: '1.8 - 2.0 mm',
        color: 'Tabaco Crazy',
        finishType: 'Crazy Horse Pull-Up',
        outputs: [
          {
            qualityGrade: 'primera',
            hidesCount: 42,
            outputDm2: 14280, // ~340 dm2 por cuero
            notes: 'Cueros limpios de excelente cuerpo y flor libre de defectos.'
          },
          {
            qualityGrade: 'segunda',
            hidesCount: 15,
            outputDm2: 4850,
            notes: 'Ligeras venas en flancos, ideal para cortes traseros y tubos de bota.'
          },
          {
            qualityGrade: 'retazo',
            hidesCount: 3,
            outputDm2: 720,
            notes: 'Recortes perimetrales de descarne utilizables para tiras de talón y vivos.'
          }
        ],
        notes: 'Medición electrónica en máquina de rodillos calibrada. Rendimiento obtenido: 16.54 dm2/kg.'
      })

      // Lote 2: En Proceso (Tambor activo)
      createTanneryBatch({
        tenantId,
        batchFolio: 'LOTE-TAN-002',
        rawType: 'wet_blue',
        supplierName: 'Distribuidora de Cueros del Centro',
        originRastro: 'Rastro Municipal de León',
        hidesCount: 45,
        inputWeightKg: 950,
        rawCostPerKg: 35.0,
        recipeId,
        drumCode: 'BOMBO-01',
        targetColor: 'Nogal Envejecido',
        targetCalibreMm: '1.8 - 2.0 mm',
        targetFinish: 'Crazy Horse',
        notes: 'Lote en etapa de recurtido y engrase con ceras calientes.',
        createdBy: 'Ing. Salvador Durán'
      })
    }
  } catch (err) {
    console.error('Error seeding Tannery defaults:', err)
  }
}
