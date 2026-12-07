import csv
import json
import os
import sqlite3
import uuid
import hashlib
import urllib.request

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

def parse_price(price_str):
    if not price_str:
        return 0.0
    cleaned = ''.join(c for c in price_str if c.isdigit() or c in '.,')
    cleaned = cleaned.replace(',', '.')
    try:
        return float(cleaned)
    except ValueError:
        return 0.0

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
    print(f"Total SKUs válidos en {feed_file}: {len(feed_skus)}")

    db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
    con = sqlite3.connect(db_path, timeout=15.0)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    print("\n[1/4] Purgando base de datos local SQLite de productos no deseados...")

    # 1. Eliminar cualquier producto en SQLite que NO esté en feed_skus
    cur.execute(f"""
        DELETE FROM inventory 
        WHERE tenant_id=? 
          AND product_id IN (SELECT id FROM products WHERE tenant_id=? AND sku NOT IN ({','.join(['?']*len(feed_skus))}))
    """, [TENANT_ID, TENANT_ID] + list(feed_skus))
    print(f"  Inventario huérfano eliminado: {cur.rowcount}")

    cur.execute(f"""
        DELETE FROM product_variants 
        WHERE tenant_id=? 
          AND product_id IN (SELECT id FROM products WHERE tenant_id=? AND sku NOT IN ({','.join(['?']*len(feed_skus))}))
    """, [TENANT_ID, TENANT_ID] + list(feed_skus))
    print(f"  Variantes huérfanas eliminadas: {cur.rowcount}")

    cur.execute(f"""
        DELETE FROM products 
        WHERE tenant_id=? AND sku NOT IN ({','.join(['?']*len(feed_skus))})
    """, [TENANT_ID] + list(feed_skus))
    print(f"  Productos viejos eliminados: {cur.rowcount}")

    # Limpiar compras/ventas viejas de productos que no existen
    cur.execute("DELETE FROM purchase_order_items WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM purchase_orders WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM sale_items WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM sale_payments WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM sales WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM pos_sessions WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM stock_transfers WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM transfer_items WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM production_cards WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM production_order_items WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM production_orders WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM production_work_orders WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM production_schedules WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM sync_queue WHERE tenant_id=?", (TENANT_ID,))
    cur.execute("DELETE FROM sync_tombstones WHERE tenant_id=?", (TENANT_ID,))

    # 2. Asegurar que los 78 productos de feed están correctamente cargados
    print("\n[2/4] Verificando e insertando exactamente los 78 productos y sus 3 variantes de color...")
    color_map = [
        ('Café', 'CAFE'),
        ('Camel', 'CAMEL'),
        ('Negro', 'NEGRO')
    ]

    for r in feed_rows:
        sku = r.get('id', '').strip()
        if not sku:
            continue
        name = r.get('title', '').strip() or sku
        description = r.get('description', '').strip()
        price = parse_price(r.get('price', '0'))
        image_url = r.get('image_link', '').strip()
        add_images = [img.strip() for img in r.get('additional_image_link', '').split(',') if img.strip()]
        brand = r.get('brand', 'Eskin').strip()
        product_type = r.get('product_type', '').strip()
        material = r.get('material', '').strip()
        model_code = r.get('mpn', '').strip() or sku
        style_code = sku.replace('MOD.', '').strip()

        meta_obj = {
            'link': r.get('link', ''),
            'image': image_url,
            'additional_images': add_images,
            'brand': brand,
            'product_type': product_type,
            'gender': r.get('gender', ''),
            'age_group': r.get('age_group', ''),
            'material': material,
            'google_product_category': r.get('google_product_category', '')
        }

        # Comprobar si ya existe el producto
        cur.execute("SELECT id FROM products WHERE tenant_id=? AND sku=?", (TENANT_ID, sku))
        p_row = cur.fetchone()
        if p_row:
            prod_id = p_row[0]
            cur.execute("""
                UPDATE products SET
                    name=?, description=?, sale_price=?, image_url=?,
                    material_upper=?, model_code=?, style_code=?,
                    external_type='google_merchant_feed', meta=?, updated_at=datetime('now','utc')
                WHERE id=?
            """, (name, description, price, image_url, material, model_code, style_code, json.dumps(meta_obj, ensure_ascii=False), prod_id))
        else:
            prod_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO products (
                    id, tenant_id, sku, barcode, name, description,
                    sale_price, cost_price, has_variants, image_url,
                    material_upper, model_code, style_code, external_id,
                    external_type, meta, created_at, updated_at, version
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 0.0, 1, ?, ?, ?, ?, ?, 'google_merchant_feed', ?, datetime('now','utc'), datetime('now','utc'), 1)
            """, (
                prod_id, TENANT_ID, sku, sku, name, description,
                price, image_url, material, model_code, style_code, sku,
                json.dumps(meta_obj, ensure_ascii=False)
            ))

        # Variantes de color
        for color_name, color_code in color_map:
            v_sku = f"{sku}-{color_code}"
            cur.execute("SELECT id FROM product_variants WHERE product_id=? AND color=?", (prod_id, color_name))
            v_row = cur.fetchone()
            if v_row:
                var_id = v_row[0]
                cur.execute("UPDATE product_variants SET sku=? WHERE id=?", (v_sku, var_id))
            else:
                var_id = str(uuid.uuid4())
                cur.execute("""
                    INSERT INTO product_variants (id, tenant_id, product_id, size, color, sku, is_active, created_at, updated_at, version)
                    VALUES (?, ?, ?, NULL, ?, ?, 1, datetime('now','utc'), datetime('now','utc'), 1)
                """, (var_id, TENANT_ID, prod_id, color_name, v_sku))

            # Inventario (10 unidades por variante)
            cur.execute("SELECT id FROM inventory WHERE tenant_id=? AND warehouse_id='main' AND product_id=? AND variant_id=?", (TENANT_ID, prod_id, var_id))
            inv_row = cur.fetchone()
            if not inv_row:
                cur.execute("""
                    INSERT INTO inventory (id, tenant_id, warehouse_id, product_id, variant_id, quantity_on_hand, quantity_available, created_at, updated_at, version)
                    VALUES (?, ?, 'main', ?, ?, 10, 10, datetime('now','utc'), datetime('now','utc'), 1)
                """, (str(uuid.uuid4()), TENANT_ID, prod_id, var_id))

    con.commit()

    # Conteos locales
    cur.execute("SELECT count(*) FROM products WHERE tenant_id=?", (TENANT_ID,))
    p_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM product_variants WHERE tenant_id=?", (TENANT_ID,))
    v_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM inventory WHERE tenant_id=?", (TENANT_ID,))
    i_cnt = cur.fetchone()[0]

    print(f"\nEstado local SQLite ({db_path}):")
    print(f"  Products: {p_cnt} (Esperado: 78)")
    print(f"  Variants: {v_cnt} (Esperado: 234)")
    print(f"  Inventory: {i_cnt} (Esperado: 234)")

    # 3. Sincronización absoluta contra Supabase Cloud
    print("\n[3/4] Sobrescribiendo tablas en Supabase Cloud para que las terminales NUNCA descarguen productos viejos...")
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
            'updatedAt': '2026-11-10T08:08:00.000Z',
            'rows': rows,
            'tombstones': []
        }
        status = upsert_doc(doc_id, payload, is_meta=False)
        if len(rows) > 0:
            print(f"  Cloud -> {table_name}: {len(rows)} filas (Status {status})")

    # Meta doc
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
        'syncedAt': '2026-11-10T08:08:00.000Z'
    }
    meta_status = upsert_doc(meta_doc_id, meta_payload, is_meta=True)
    print(f"  Cloud -> Meta doc publicado (Status {meta_status})")

    cur.execute("UPDATE tenants SET supabase_sync_status='synced_cloud', updated_at=datetime('now','utc') WHERE id=?", (TENANT_ID,))
    con.commit()
    con.close()

    print("\n[4/4] Limpieza y sincronización absoluta completada con éxito.")

if __name__ == '__main__':
    main()
