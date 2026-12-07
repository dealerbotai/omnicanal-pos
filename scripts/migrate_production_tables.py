import sqlite3
import os

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
print(f"Connecting to database: {db_path}")

con = sqlite3.connect(db_path, timeout=15.0)
cur = con.cursor()

# 1. Add image_url to product_variants if missing
cur.execute("PRAGMA table_info(product_variants)")
var_cols = [r[1] for r in cur.fetchall()]
if 'image_url' not in var_cols:
    print("Adding image_url column to product_variants...")
    cur.execute("ALTER TABLE product_variants ADD COLUMN image_url TEXT")
    con.commit()
    print("Column image_url added to product_variants.")
else:
    print("image_url column already exists in product_variants.")

# 2. Check production_cards foreign keys and nullability
cur.execute("PRAGMA table_info(production_cards)")
card_info = {r[1]: r for r in cur.fetchall()}

# Recreate production_cards if production_order_id is NOT NULL
if card_info.get('production_order_id', [0, 0, 0, 0])[3] == 1:
    print("Recreating production_cards with nullable production_order_id & order_item_id...")
    cur.execute("PRAGMA foreign_keys = OFF")
    cur.execute("""
    CREATE TABLE production_cards_v2 (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      folio TEXT NOT NULL,
      barcode TEXT NOT NULL,
      schedule_id TEXT NOT NULL,
      work_order_id TEXT,
      work_order_folio TEXT,
      production_order_id TEXT,
      order_item_id TEXT,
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
      CONSTRAINT uq_prod_cards_schedule_folio UNIQUE (tenant_id, schedule_id, folio)
    )
    """)
    cur.execute("DROP TABLE production_cards")
    cur.execute("ALTER TABLE production_cards_v2 RENAME TO production_cards")
    con.commit()
    print("production_cards recreated successfully.")

# 3. Ensure production_orders and production_order_items are empty as requested
print("Ensuring production_orders and production_order_items are empty...")
cur.execute("DELETE FROM production_order_items WHERE tenant_id='eskinboots'")
cur.execute("DELETE FROM production_orders WHERE tenant_id='eskinboots'")
con.commit()
print("production_orders and production_order_items are now empty.")

con.close()
print("Migration completed.")
