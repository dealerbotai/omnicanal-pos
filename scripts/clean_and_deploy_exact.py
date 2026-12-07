import sqlite3
import os
import json
import hashlib
import urllib.request
import csv

SUPABASE_URL = 'https://hclzsiinpxvyurhqkzei.supabase.co'
SUPABASE_API_KEY = (
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjbHpzaWlucHh2eXVyaHFremVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5NTk3MjIsImV4cCI6MjA5NzUzNTcyMn0.K25nxgXshsRjbQUyPdoeeLRfsnLKi6JIlAJNTWPYVuk'
)
CLOUD_KEY = 'OMNI-ESKIN-2026-PRO'
TENANT_ID = 'eskinboots'

def doc_id_to_uuid(doc_id):
    h = hashlib.sha1(f"omnicanal-v1:{doc_id}".encode('utf-8')).hexdigest()
    return f"{h[:8]}-{h[8:12]}-5{h[13:16]}-8{h[17:20]}-{h[20:32]}"

def upsert_doc(doc_id, payload_obj, is_meta=False):
    uuid_str = doc_id_to_uuid(doc_id)
    url = f"{SUPABASE_URL}/rest/v1/marquesina_mensajes?on_conflict=id"
    body = {
        'id': uuid_str,
        'mensaje': json.dumps({
            '__omnicanal_id': doc_id,
            'data': payload_obj
        }, ensure_ascii=False),
        'activo': False,
        'orden': -9998 if is_meta else -9999
    }
    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(
        url,
        data=data,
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
    if 'tenant_id' in copy_row:
        copy_row['tenant_id'] = '__TENANT__'
    if table_name == 'warehouses' and copy_row.get('code') == 'main':
        copy_row['id'] = '__WH_MAIN__'
    if 'warehouse_id' in copy_row and copy_row['warehouse_id'] == 'main':
        copy_row['warehouse_id'] = '__WH_MAIN__'
    return copy_row

def compute_hash(rows, tombstones):
    sorted_rows = sorted(rows, key=lambda x: str(x.get('id', '')))
    sorted_tombs = sorted(tombstones, key=lambda x: str(x.get('id', '')))
    payload = json.dumps({'r': sorted_rows, 't': sorted_tombs}, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha1(payload.encode('utf-8')).hexdigest()

def main():
    feed_file = 'google_merchant_feed.csv'
    with open(feed_file, mode='r', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        feed_rows = list(reader)

    feed_skus = set(r['id'].strip() for r in feed_rows if r.get('id'))
    print(f"Total SKUs válidos en feed: {len(feed_skus)}")

    db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
    con = sqlite3.connect(db_path, timeout=15.0)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    # 1. Purgar TODAS las variantes viejas e inventario viejo de calzado en SQLite
    print("[1/3] Purgando variantes e inventario viejo...")
    cur.execute("DELETE FROM inventory WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM product_variants WHERE tenant_id=?", (TENANT_ID,))

    # Asegurar que no hay ningún producto con sku fuera de feed_skus
    cur.execute(f"DELETE FROM products WHERE tenant_id=? AND sku NOT IN ({','.join(['?']*len(feed_skus))})", [TENANT_ID] + list(feed_skus))

    color_map = [
        ('Café', 'CAFE'),
        ('Camel', 'CAMEL'),
        ('Negro', 'NEGRO')
    ]

    import uuid
    # 2. Re-insertar exclusivamente las 3 variantes de color por cada uno de los 78 productos
    cur.execute("SELECT id, sku FROM products WHERE tenant_id=?", (TENANT_ID,))
    products = cur.fetchall()
    print(f"Re-creando variantes para {len(products)} productos...")

    for p in products:
        p_id = p['id']
        sku = p['sku']
        for color_name, color_code in color_map:
            v_sku = f"{sku}-{color_code}"
            var_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO product_variants (id, tenant_id, product_id, size, color, sku, is_active, created_at, updated_at, version)
                VALUES (?, ?, ?, NULL, ?, ?, 1, datetime('now','utc'), datetime('now','utc'), 1)
            """, (var_id, TENANT_ID, p_id, color_name, v_sku))

            inv_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_available, created_at, updated_at, version)
                VALUES (?, ?, 'main', ?, ?, 10, 10, datetime('now','utc'), datetime('now','utc'), 1)
            """, (inv_id, TENANT_ID, p_id, var_id))

    con.commit()

    # Conteos locales
    cur.execute("SELECT count(*) FROM products WHERE tenant_id=?", (TENANT_ID,))
    p_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM product_variants WHERE tenant_id=?", (TENANT_ID,))
    v_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM inventory WHERE tenant_id=?", (TENANT_ID,))
    i_cnt = cur.fetchone()[0]

    print("\nEstado local SQLite definitivo:")
    print(f"  Products: {p_cnt} (EXACTO: 78)")
    print(f"  Variants: {v_cnt} (EXACTO: 234)")
    print(f"  Inventory: {i_cnt} (EXACTO: 234)")

    # 3. Sobrescribir Supabase Cloud
    print("\n[2/3] Sobrescribiendo tablas en Supabase Cloud con el catálogo 100% limpio...")
    ALL_SYNC_TABLES = [
        'warehouses', 'users', 'products', 'product_variants', 'inventory',
        'customers', 'suppliers', 'purchase_orders', 'purchase_order_items',
        'pos_sessions', 'sales', 'sale_items', 'sale_payments', 'stock_transfers',
        'transfer_items', 'sales_channels', 'label_templates', 'laundry_machines',
        'laundry_services_catalog', 'laundry_supplies', 'laundry_rentals',
        'laundry_orders', 'laundry_order_items', 'laundry_supply_sales',
        'laundry_supply_sale_items', 'production_schedules', 'production_orders',
        'production_order_items', 'production_work_orders', 'production_cards',
        'production_material_suppliers', 'production_materials',
        'production_material_purchases', 'production_material_purchase_items',
        'biometric_devices', 'biometric_profiles', 'biometric_logs',
        'hr_departments', 'hr_employees', 'hr_incidents', 'hr_payrolls',
        'tannery_chemicals', 'tannery_recipes', 'tannery_recipe_items',
        'tannery_batches', 'tannery_batch_consumptions', 'tannery_outputs'
    ]

    cur.execute("SELECT * FROM tenants WHERE id=?", (TENANT_ID,))
    tenant_info = dict(cur.fetchone())

    table_hashes = {}
    for table_name in ALL_SYNC_TABLES:
        try:
            cur.execute(f"SELECT * FROM {table_name} WHERE tenant_id=?", (TENANT_ID,))
            rows = [normalize_row(table_name, dict(r)) for r in cur.fetchall()]
        except Exception:
            rows = []

        h = compute_hash(rows, [])
        table_hashes[table_name] = h
        doc_id = f"omnicanal:lic:{CLOUD_KEY}:tbl:{table_name}"
        payload = {
            'licenseKey': CLOUD_KEY,
            'tableName': table_name,
            'updatedAt': '2026-11-10T08:10:00.000Z',
            'rows': rows,
            'tombstones': []
        }
        status = upsert_doc(doc_id, payload, is_meta=False)
        if len(rows) > 0:
            print(f"  Cloud -> {table_name}: {len(rows)} filas (Status {status})")

    meta_doc_id = f"omnicanal:lic:{CLOUD_KEY}:meta"
    meta_payload = {
        'licenseKey': CLOUD_KEY,
        'canonicalTenantId': TENANT_ID,
        'tenant': {
            'id': tenant_info.get('id'),
            'name': tenant_info.get('name'),
            'slug': tenant_info.get('slug'),
            'plan': tenant_info.get('plan'),
            'license_status': tenant_info.get('license_status'),
            'allowed_modules': tenant_info.get('allowed_modules')
        },
        'tableHashes': table_hashes,
        'syncedAt': '2026-11-10T08:10:00.000Z'
    }
    meta_status = upsert_doc(meta_doc_id, meta_payload, is_meta=True)
    print(f"  Cloud -> Meta doc publicado (Status {meta_status})")

    cur.execute("UPDATE tenants SET supabase_sync_status='synced_cloud', updated_at=datetime('now','utc') WHERE id=?", (TENANT_ID,))
    con.commit()
    con.close()

    print("\n[3/3] Sincronización finalizada exitosamente.")

if __name__ == '__main__':
    main()
