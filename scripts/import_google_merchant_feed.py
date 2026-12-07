import csv
import json
import os
import sqlite3
import uuid

def parse_price(price_str):
    if not price_str:
        return 0.0
    cleaned = ''.join(c for c in price_str if c.isdigit() or c in '.,')
    cleaned = cleaned.replace(',', '.')
    try:
        return float(cleaned)
    except ValueError:
        return 0.0

def main():
    db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
    print(f"Abriendo base de datos: {db_path}")
    con = sqlite3.connect(db_path, timeout=15.0)
    cur = con.cursor()

    TENANT_ID = 'eskinboots'
    WAREHOUSE_ID = 'main'

    # Verificar existencia del almacén main
    cur.execute("SELECT id FROM warehouses WHERE tenant_id=? AND code='main'", (TENANT_ID,))
    wh_row = cur.fetchone()
    if not wh_row:
        cur.execute(
            """INSERT INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, created_at, updated_at)
               VALUES ('main', ?, 'main', 'Almacén Principal', 'mixed', 1, 1, datetime('now','utc'), datetime('now','utc'))""",
            (TENANT_ID,)
        )
        wh_id = 'main'
    else:
        wh_id = wh_row[0]

    feed_file = 'google_merchant_feed.csv'
    if not os.path.exists(feed_file):
        print(f"Error: No se encontró el archivo {feed_file}")
        return

    with open(feed_file, mode='r', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        rows = list(reader)

    print(f"Total productos en feed: {len(rows)}")

    # Colores base
    color_map = [
        ('Café', 'CAFE', '_cafe.jpg'),
        ('Camel', 'CAMEL', '_camel.jpg'),
        ('Negro', 'NEGRO', '_negro.jpg')
    ]

    inserted_prods = 0
    inserted_variants = 0
    inserted_inventory = 0

    for r in rows:
        sku = r.get('id', '').strip()
        if not sku:
            continue

        prod_id = str(uuid.uuid4())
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

        # 1. Insertar producto
        cur.execute(
            """INSERT INTO products (
                id, tenant_id, sku, barcode, name, description,
                sale_price, cost_price, has_variants, image_url,
                material_upper, model_code, style_code, external_id,
                external_type, meta, created_at, updated_at, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0.0, 1, ?, ?, ?, ?, ?, 'google_merchant_feed', ?, datetime('now','utc'), datetime('now','utc'), 1)
            ON CONFLICT(tenant_id, sku) DO UPDATE SET
                name=excluded.name,
                description=excluded.description,
                sale_price=excluded.sale_price,
                image_url=excluded.image_url,
                material_upper=excluded.material_upper,
                meta=excluded.meta,
                updated_at=datetime('now','utc'),
                version=version+1
            RETURNING id""",
            (
                prod_id, TENANT_ID, sku, sku, name, description,
                price, image_url, material, model_code, style_code, sku,
                json.dumps(meta_obj, ensure_ascii=False)
            )
        )
        returned_id = cur.fetchone()
        real_prod_id = returned_id[0] if returned_id else prod_id
        inserted_prods += 1

        # 2. Insertar las 3 variantes de color (Café, Camel, Negro)
        for color_name, color_code, img_suffix in color_map:
            v_sku = f"{sku}-{color_code}"
            v_id = str(uuid.uuid4())

            cur.execute(
                """INSERT INTO product_variants (
                    id, tenant_id, product_id, size, color, sku,
                    price_override, is_active, created_at, updated_at, version
                ) VALUES (?, ?, ?, NULL, ?, ?, NULL, 1, datetime('now','utc'), datetime('now','utc'), 1)
                ON CONFLICT(product_id, IFNULL(size,''), IFNULL(color,'')) DO UPDATE SET
                    sku=excluded.sku,
                    updated_at=datetime('now','utc')
                RETURNING id""",
                (v_id, TENANT_ID, real_prod_id, color_name, v_sku)
            )
            v_ret = cur.fetchone()
            real_var_id = v_ret[0] if v_ret else v_id
            inserted_variants += 1

            # 3. Insertar inventario inicial en almacén main (10 pares por variante)
            inv_id = str(uuid.uuid4())
            cur.execute(
                """INSERT INTO inventory (
                    id, tenant_id, warehouse_id, product_id, variant_id,
                    quantity_on_hand, quantity_available, created_at, updated_at, version
                ) VALUES (?, ?, ?, ?, ?, 10, 10, datetime('now','utc'), datetime('now','utc'), 1)
                ON CONFLICT(tenant_id, warehouse_id, product_id, variant_id) DO UPDATE SET
                    quantity_on_hand=10,
                    quantity_available=10,
                    updated_at=datetime('now','utc')""",
                (inv_id, TENANT_ID, wh_id, real_prod_id, real_var_id)
            )
            inserted_inventory += 1

    con.commit()

    print("\n--- RESUMEN DE IMPORTACIÓN EXITOSA ---")
    print(f"  Productos insertados/actualizados: {inserted_prods}")
    print(f"  Variantes de color creadas: {inserted_variants}")
    print(f"  Registros de inventario creados: {inserted_inventory}")

    # Verificación final
    cur.execute("SELECT count(*) FROM products WHERE tenant_id=?", (TENANT_ID,))
    p_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM product_variants WHERE tenant_id=?", (TENANT_ID,))
    v_cnt = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM inventory WHERE tenant_id=?", (TENANT_ID,))
    i_cnt = cur.fetchone()[0]

    print(f"\nVerificación en base de datos real ({db_path}):")
    print(f"  Total products: {p_cnt}")
    print(f"  Total product_variants: {v_cnt}")
    print(f"  Total inventory: {i_cnt}")

    # Muestra de los primeros 3 productos importados
    cur.execute("SELECT sku, name, sale_price, image_url FROM products WHERE tenant_id=? LIMIT 3", (TENANT_ID,))
    sample = cur.fetchall()
    print("\nMuestra de productos:")
    for s in sample:
        print(f"  {s[0]} | {s[1]} | ${s[2]} | {s[3]}")

    con.close()

if __name__ == '__main__':
    main()
