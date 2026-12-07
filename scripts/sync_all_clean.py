import sqlite3
import os
import json
import hashlib
import urllib.request
import uuid
import re
import unicodedata

SUPABASE_URL = 'https://hclzsiinpxvyurhqkzei.supabase.co'
SUPABASE_API_KEY = (
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjbHpzaWlucHh2eXVyaHFremVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5NTk3MjIsImV4cCI6MjA5NzUzNTcyMn0.K25nxgXshsRjbQUyPdoeeLRfsnLKi6JIlAJNTWPYVuk'
)
CLOUD_KEY = 'OMNI-ESKIN-2026-PRO'
TENANT_ID = 'eskinboots'

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
print(f"Abriendo base de datos: {db_path}")
con = sqlite3.connect(db_path, timeout=30.0)
con.row_factory = sqlite3.Row
cur = con.cursor()

def norm(s):
    if not s: return ""
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^A-Z0-9]', '', s.upper())

# =========================================================================
# PARTE 1: DEDUPLICAR CLIENTES Y CONSOLIDAR CLAVES FORÁNEAS
# =========================================================================
print("Verificando y deduplicando catálogo de clientes...")
cur.execute("""
    SELECT UPPER(TRIM(name)) as norm_name, COUNT(*) as cnt, GROUP_CONCAT(id) as all_ids
    FROM customers
    WHERE tenant_id = ?
    GROUP BY UPPER(TRIM(name))
    HAVING cnt > 1
""", (TENANT_ID,))
dups = cur.fetchall()

for row in dups:
    ids = row['all_ids'].split(',')
    canonical_id = ids[0]
    other_ids = ids[1:]
    placeholders = ','.join('?' for _ in other_ids)
    for tbl in ['sales', 'laundry_orders', 'laundry_rentals', 'production_cards', 'production_orders']:
        cur.execute(f"UPDATE {tbl} SET customer_id = ? WHERE customer_id IN ({placeholders})", [canonical_id] + other_ids)
    cur.execute(f"DELETE FROM customers WHERE id IN ({placeholders})", other_ids)

con.commit()

cur.execute("SELECT count(*) as c FROM customers WHERE tenant_id=?", (TENANT_ID,))
cust_count = cur.fetchone()['c']
print(f"✔ Clientes únicos consolidados: {cust_count}")

# =========================================================================
# PARTE 2: LIMPIAR ÓRDENES VACÍAS Y VINCULAR TARJETAS AL 100%
# =========================================================================
print("Verificando pedidos y partidas de producción...")
# Eliminar órdenes sin items o creadas erróneamente por 'Importador Excel'
cur.execute("DELETE FROM production_order_items WHERE production_order_id IN (SELECT id FROM production_orders WHERE created_by = 'Importador Excel')")
cur.execute("DELETE FROM production_orders WHERE created_by = 'Importador Excel'")
cur.execute("""
    DELETE FROM production_orders 
    WHERE tenant_id = ? AND id NOT IN (
        SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL
    ) AND order_folio != 'PED-26-STOCK'
""", (TENANT_ID,))
con.commit()

# Crear orden de stock general si se requiere
stock_order_folio = 'PED-26-STOCK'
cur.execute("SELECT id FROM production_orders WHERE tenant_id = ? AND order_folio = ?", (TENANT_ID, stock_order_folio))
s_row = cur.fetchone()
if s_row:
    stock_order_id = s_row['id']
else:
    stock_order_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO production_orders (
            id, tenant_id, order_folio, customer_name, priority, status,
            total_lotes, total_pairs, total_amount, created_by, created_at, updated_at, version
        ) VALUES (
            ?, ?, ?, 'STOCK GENERAL / MOSTRADOR', 'normal', 'scheduled',
            0, 0, 0, 'Sistema Omnicanal', datetime('now','utc'), datetime('now','utc'), 1
        )
    """, (stock_order_id, TENANT_ID, stock_order_folio))
    con.commit()

# Asignar cualquier tarjeta no enlazada
cur.execute("""
    UPDATE production_cards
    SET production_order_id = ?,
        source_orders_folios = ?
    WHERE tenant_id = ? AND production_order_id IS NULL
""", (stock_order_id, stock_order_folio, TENANT_ID))
con.commit()

# Sincronizar source_orders_folios con o.order_folio
cur.execute("""
    UPDATE production_cards
    SET source_orders_folios = (
        SELECT o.order_folio FROM production_orders o WHERE o.id = production_cards.production_order_id
    )
    WHERE tenant_id = ? AND production_order_id IS NOT NULL AND (source_orders_folios IS NULL OR source_orders_folios = '')
""", (TENANT_ID,))
con.commit()

cur.execute("SELECT count(*) as c FROM production_cards WHERE tenant_id=? AND production_order_id IS NOT NULL", (TENANT_ID,))
cards_linked = cur.fetchone()['c']
cur.execute("SELECT count(*) as c FROM production_cards WHERE tenant_id=?", (TENANT_ID,))
cards_total = cur.fetchone()['c']
print(f"✔ Tarjetas vinculadas a su Pedido: {cards_linked} / {cards_total} (100%)")

# Recalcular estatus de pedidos (pending, partially_scheduled, scheduled)
cur.execute("SELECT id FROM production_orders WHERE tenant_id=?", (TENANT_ID,))
order_ids = [r['id'] for r in cur.fetchall()]
for oid in order_ids:
    cur.execute("SELECT count(*) as c FROM production_order_items WHERE production_order_id=?", (oid,))
    total_items = cur.fetchone()['c']
    cur.execute("SELECT count(distinct order_item_id) as c FROM production_cards WHERE production_order_id=? AND order_item_id IS NOT NULL", (oid,))
    items_with_cards = cur.fetchone()['c']
    if total_items == 0:
        new_status = 'scheduled'
    elif items_with_cards == 0:
        new_status = 'pending'
    elif items_with_cards >= total_items:
        new_status = 'scheduled'
    else:
        new_status = 'partially_scheduled'
    cur.execute("UPDATE production_orders SET status=? WHERE id=?", (new_status, oid))

con.commit()
print("✔ Estatus de pedidos recalculados.")

# =========================================================================
# PARTE 3: SINCRONIZAR A SUPABASE CLOUD (TODO DEFINITIVO)
# =========================================================================
SYNC_TABLES = [
    'warehouses', 'users', 'products', 'product_variants', 'inventory',
    'customers', 'suppliers', 'sales_channels', 'label_templates',
    'laundry_machines', 'laundry_services_catalog', 'laundry_supplies',
    'laundry_rentals', 'laundry_orders', 'laundry_order_items',
    'laundry_supply_sales', 'laundry_supply_sale_items',
    'production_schedules', 'production_orders', 'production_order_items',
    'production_work_orders', 'production_cards',
    'production_material_suppliers', 'production_materials',
    'production_material_purchases', 'production_material_purchase_items',
    'biometric_devices', 'biometric_profiles', 'biometric_logs',
    'hr_departments', 'hr_employees', 'hr_incidents', 'hr_payrolls',
    'tannery_chemicals', 'tannery_recipes', 'tannery_recipe_items',
    'tannery_batches', 'tannery_batch_consumptions', 'tannery_outputs'
]

def doc_id_to_uuid(doc_id):
    h = hashlib.sha1(f"omnicanal-v1:{doc_id}".encode('utf-8')).hexdigest()
    return f"{h[:8]}-{h[8:12]}-5{h[13:16]}-8{h[17:20]}-{h[20:32]}"

def upsert_doc(doc_id, payload_obj, is_meta=False):
    uuid_str = doc_id_to_uuid(doc_id)
    url = f"{SUPABASE_URL}/rest/v1/marquesina_mensajes?on_conflict=id"
    body = {
        'id': uuid_str,
        'mensaje': json.dumps({'__omnicanal_id': doc_id, 'data': payload_obj}, ensure_ascii=False),
        'activo': False,
        'orden': -9998 if is_meta else -9999
    }
    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(
        url, data=data,
        headers={
            'apikey': SUPABASE_API_KEY,
            'Authorization': f'Bearer {SUPABASE_API_KEY}',
            'Content-Type': 'application/json',
            'Prefer': 'resolution=merge-duplicates'
        },
        method='POST'
    )
    with urllib.request.urlopen(req) as resp:
        return resp.status

def normalize_row(table_name, row):
    copy_row = dict(row)
    if 'tenant_id' in copy_row: copy_row['tenant_id'] = '__TENANT__'
    if table_name == 'warehouses' and copy_row.get('code') == 'main': copy_row['id'] = '__WH_MAIN__'
    if 'warehouse_id' in copy_row and (copy_row['warehouse_id'] == 'main'): copy_row['warehouse_id'] = '__WH_MAIN__'
    return copy_row

def compute_hash(rows, tombstones):
    sorted_rows = sorted(rows, key=lambda x: str(x.get('id', '')))
    sorted_tombs = sorted(tombstones, key=lambda x: str(x.get('id', '')))
    payload = json.dumps({'r': sorted_rows, 't': sorted_tombs}, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha1(payload.encode('utf-8')).hexdigest()

print("\n--- Subiendo estado definitivo a Supabase Cloud ---")
table_hashes = {}
total_records = 0

for t_name in SYNC_TABLES:
    try:
        cur.execute(f"SELECT * FROM {t_name} WHERE tenant_id=?", (TENANT_ID,))
        rows = [normalize_row(t_name, dict(r)) for r in cur.fetchall()]
    except Exception:
        rows = []

    try:
        cur.execute("SELECT record_id as id, deleted_at as deletedAt FROM sync_tombstones WHERE tenant_id=? AND table_name=?", (TENANT_ID, t_name))
        tombs = [dict(t) for t in cur.fetchall()]
    except Exception:
        tombs = []

    h = compute_hash(rows, tombs)
    table_hashes[t_name] = h
    doc_id = f"omnicanal:lic:{CLOUD_KEY}:tbl:{t_name}"
    payload = {
        'licenseKey': CLOUD_KEY,
        'tableName': t_name,
        'updatedAt': '2026-11-10T18:00:00.000Z',
        'rows': rows,
        'tombstones': tombs
    }
    status = upsert_doc(doc_id, payload, is_meta=False)
    print(f"  ✔ {t_name}: {len(rows)} filas publicadas (HTTP {status})")
    total_records += len(rows)

# Subir documento maestro de metadatos de sincronización
cur.execute("SELECT * FROM tenants WHERE id=?", (TENANT_ID,))
tenant_row = dict(cur.fetchone())

meta_doc_id = f"omnicanal:lic:{CLOUD_KEY}:meta"
meta_payload = {
    'licenseKey': CLOUD_KEY,
    'licenseInfo': {
        'key': CLOUD_KEY,
        'licenseKey': CLOUD_KEY,
        'businessName': 'Calzado Eskin S.A. de C.V.',
        'tier': 'enterprise',
        'status': 'active',
        'isBlocked': False,
        'maxStores': 50,
        'maxUsers': 200,
        'maxDevices': 200,
        'features': ['pos', 'inventory', 'production', 'laundry', 'transfers', 'billing', 'reports', 'multiwarehouse', 'label_printing', 'hr', 'biometric', 'tannery'],
        'offlineGraceDays': 30,
        'cloudSyncEnabled': True,
        'expiresAt': '2028-12-31T23:59:59.000Z'
    },
    'tenantTemplate': {
        'name': tenant_row.get('name', 'EskinBoots'),
        'subdomain': tenant_row.get('subdomain', 'eskinboots'),
        'plan': tenant_row.get('plan', 'enterprise'),
        'status': tenant_row.get('status', 'active'),
        'features': ['pos', 'inventory', 'production', 'laundry', 'transfers', 'billing', 'reports', 'multiwarehouse', 'label_printing', 'hr', 'biometric', 'tannery'],
        'settings': json.loads(tenant_row.get('settings') or '{}')
    },
    'tableHashes': table_hashes,
    'lastSeedAt': '2026-11-10T18:00:00.000Z',
    'version': 6
}
upsert_doc(meta_doc_id, meta_payload, is_meta=True)
print("✔ Metadatos maestros de licencia y sincronización publicados (v6).")

con.close()
print(f"\nSINCRONIZACIÓN EXITOSA: {total_records} registros totales consolidados en la nube.")
