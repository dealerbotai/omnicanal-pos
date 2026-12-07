import sqlite3
import json

db_path = r'C:\Users\gela6\AppData\Roaming\eskinboots-pos\pos.db'
con = sqlite3.connect(db_path)
cur = con.cursor()

cur.execute('PRAGMA foreign_keys=OFF')
cur.execute('BEGIN TRANSACTION')

# Check if production_orders already has partially_scheduled in check constraint
cur.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='production_orders'")
sql = cur.fetchone()[0]

if 'partially_scheduled' not in sql:
    cur.execute('''
    CREATE TABLE production_orders_new (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      order_folio TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      customer_city TEXT,
      customer_phone TEXT,
      schedule_id TEXT,
      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','alta','urgente')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partially_scheduled','scheduled','in_production','completed','cancelled')),
      total_lotes INTEGER NOT NULL DEFAULT 0,
      total_pairs INTEGER NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      promised_date TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','utc')),
      version INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
      FOREIGN KEY (schedule_id) REFERENCES production_schedules(id) ON DELETE SET NULL,
      CONSTRAINT uq_prod_orders_folio UNIQUE (tenant_id, order_folio)
    )
    ''')
    cur.execute('INSERT INTO production_orders_new SELECT * FROM production_orders')
    cur.execute('DROP TABLE production_orders')
    cur.execute('ALTER TABLE production_orders_new RENAME TO production_orders')
    cur.execute('CREATE INDEX IF NOT EXISTS idx_prod_orders_schedule ON production_orders(tenant_id, schedule_id)')
    cur.execute('CREATE INDEX IF NOT EXISTS idx_prod_orders_tenant_status ON production_orders(tenant_id, status)')

# Pre-calculate scheduled item IDs in Python (instant memory lookup)
cur.execute('SELECT order_item_id, customers_breakdown_json FROM production_cards')
scheduled_item_ids = set()
for oi_id, bd_json in cur.fetchall():
    if oi_id:
        scheduled_item_ids.add(oi_id)
    if bd_json:
        try:
            bd = json.loads(bd_json)
            for item in bd:
                if item.get('orderItemId'):
                    scheduled_item_ids.add(item['orderItemId'])
        except Exception:
            pass

# Get items grouped by order
cur.execute('SELECT production_order_id, id FROM production_order_items')
order_items_map = {}
for ord_id, it_id in cur.fetchall():
    if ord_id not in order_items_map:
        order_items_map[ord_id] = []
    order_items_map[ord_id].append(it_id)

cur.execute('SELECT id, status FROM production_orders')
orders = cur.fetchall()

partially_count = 0
scheduled_count = 0
pending_count = 0

for ord_id, current_st in orders:
    if current_st in ('in_production', 'completed', 'cancelled'):
        continue
    items = order_items_map.get(ord_id, [])
    total_items = len(items)
    sched_items = sum(1 for it_id in items if it_id in scheduled_item_ids)

    new_st = 'pending'
    if sched_items >= total_items and total_items > 0:
        new_st = 'scheduled'
        scheduled_count += 1
    elif sched_items > 0:
        new_st = 'partially_scheduled'
        partially_count += 1
    else:
        new_st = 'pending'
        pending_count += 1

    cur.execute('UPDATE production_orders SET status = ? WHERE id = ?', (new_st, ord_id))

con.commit()
cur.execute('PRAGMA foreign_keys=ON')
print(f'Migracion completada con exito: {scheduled_count} scheduled, {partially_count} partially_scheduled, {pending_count} pending')
con.close()
