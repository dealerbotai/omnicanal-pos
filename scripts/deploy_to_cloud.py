import sqlite3
import os
import json
import hashlib
import urllib.request
import urllib.error

SUPABASE_URL = 'https://hclzsiinpxvyurhqkzei.supabase.co'
SUPABASE_API_KEY = (
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjbHpzaWlucHh2eXVyaHFremVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5NTk3MjIsImV4cCI6MjA5NzUzNTcyMn0.K25nxgXshsRjbQUyPdoeeLRfsnLKi6JIlAJNTWPYVuk'
)

CLOUD_KEY = 'OMNI-ESKIN-2026-PRO'
TENANT_ID = 'eskinboots'

SYNC_TABLES = [
    'warehouses',
    'users',
    'products',
    'product_variants',
    'inventory',
    'customers',
    'suppliers',
    'purchase_orders',
    'purchase_order_items',
    'pos_sessions',
    'sales',
    'sale_items',
    'sale_payments',
    'stock_transfers',
    'transfer_items',
    'sales_channels',
    'label_templates',
    'laundry_machines',
    'laundry_services_catalog',
    'laundry_supplies',
    'laundry_rentals',
    'laundry_orders',
    'laundry_order_items',
    'laundry_supply_sales',
    'laundry_supply_sale_items',
    'production_schedules',
    'production_orders',
    'production_order_items',
    'production_work_orders',
    'production_cards',
    'production_material_suppliers',
    'production_materials',
    'production_material_purchases',
    'production_material_purchase_items',
    'biometric_devices',
    'biometric_profiles',
    'biometric_logs',
    'hr_departments',
    'hr_employees',
    'hr_incidents',
    'hr_payrolls',
    'tannery_chemicals',
    'tannery_recipes',
    'tannery_recipe_items',
    'tannery_batches',
    'tannery_batch_consumptions',
    'tannery_outputs'
]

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
    if 'warehouse_id' in copy_row and (copy_row['warehouse_id'] == 'main'):
        copy_row['warehouse_id'] = '__WH_MAIN__'
    return copy_row

def compute_hash(rows, tombstones):
    sorted_rows = sorted(rows, key=lambda x: str(x.get('id', '')))
    sorted_tombs = sorted(tombstones, key=lambda x: str(x.get('id', '')))
    payload = json.dumps({'r': sorted_rows, 't': sorted_tombs}, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha1(payload.encode('utf-8')).hexdigest()

def main():
    db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    print(f"[1/3] Preparando sincronización a la nube desde: {db_path}")

    # Obtener info del tenant
    cur.execute("SELECT * FROM tenants WHERE id=?", (TENANT_ID,))
    tenant_row = dict(cur.fetchone())

    table_hashes = {}
    uploaded_tables = 0
    total_records = 0

    for table_name in SYNC_TABLES:
        try:
            cur.execute(f"SELECT * FROM {table_name} WHERE tenant_id=?", (TENANT_ID,))
            rows = [normalize_row(table_name, dict(r)) for r in cur.fetchall()]
        except Exception:
            rows = []

        try:
            cur.execute("SELECT record_id as id, deleted_at as deletedAt FROM sync_tombstones WHERE tenant_id=? AND table_name=?", (TENANT_ID, table_name))
            tombs = [dict(t) for t in cur.fetchall()]
        except Exception:
            tombs = []

        h = compute_hash(rows, tombs)
        table_hashes[table_name] = h
        doc_id = f"omnicanal:lic:{CLOUD_KEY}:tbl:{table_name}"

        payload = {
            'licenseKey': CLOUD_KEY,
            'tableName': table_name,
            'updatedAt': '2026-11-10T07:44:00.000Z',
            'rows': rows,
            'tombstones': tombs
        }

        try:
            status = upsert_doc(doc_id, payload, is_meta=False)
            if len(rows) > 0:
                print(f"  -> {table_name}: {len(rows)} filas subidas a Supabase (Status {status})")
                total_records += len(rows)
            uploaded_tables += 1
        except Exception as e:
            print(f"  Error al subir {table_name}: {e}")

    # Subir documento de metadatos de la licencia
    meta_doc_id = f"omnicanal:lic:{CLOUD_KEY}:meta"
    meta_payload = {
        'licenseKey': CLOUD_KEY,
        'canonicalTenantId': TENANT_ID,
        'tenant': {
            'id': tenant_row.get('id'),
            'name': tenant_row.get('name'),
            'slug': tenant_row.get('slug'),
            'plan': tenant_row.get('plan'),
            'license_status': tenant_row.get('license_status'),
            'allowed_modules': tenant_row.get('allowed_modules')
        },
        'tableHashes': table_hashes,
        'syncedAt': '2026-11-10T07:44:00.000Z'
    }

    print("\n[2/3] Subiendo metadatos maestros de licencia a Supabase...")
    meta_status = upsert_doc(meta_doc_id, meta_payload, is_meta=True)
    print(f"  Meta doc publicado con éxito (Status {meta_status})")

    # Marcar tenant local como sincronizado
    cur.execute("UPDATE tenants SET supabase_sync_status='synced_cloud', updated_at=datetime('now','utc') WHERE id=?", (TENANT_ID,))
    con.commit()
    con.close()

    print(f"\n[3/3] Despliegue en la nube finalizado: {total_records} registros desplegados en Supabase Cloud para EskinBoots.")

if __name__ == '__main__':
    main()
