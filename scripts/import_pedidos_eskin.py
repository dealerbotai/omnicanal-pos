import openpyxl
import sqlite3
import json
import uuid
import re
import os
from datetime import datetime

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path, timeout=20.0)
cur = con.cursor()

TENANT_ID = 'eskinboots'

excel_path = r'C:\Users\gela6\2026\omnicanal\PEDIDOS ESKIN 2026.xlsx'
print(f"Reading Excel: {excel_path}")
wb = openpyxl.load_workbook(excel_path, data_only=True)

# 1. Ensure all customers exist
cur.execute("SELECT id, name FROM customers WHERE tenant_id=?", (TENANT_ID,))
db_customers = {}
for r in cur.fetchall():
    db_customers[r[1].strip().upper()] = r[0]

print(f"Existing DB customers: {len(db_customers)}")

# 2. Parse all sheets
raw_items = []
all_customer_names = set()

for sheet_name in wb.sheetnames:
    ws = wb[sheet_name]
    cust_name = sheet_name.replace('"', '').strip()
    cust_base = re.sub(r'\s*\b\d+\s*[-–]\s*\d+\b.*$', '', cust_name).strip()
    cust_base = re.sub(r'\s*\b2\s*[-–]\s*5\b.*$', '', cust_base).strip()
    
    # Find header row
    h_row = None
    headers = []
    for r in range(1, 10):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        str_vals = [str(v).strip().upper() for v in row_vals if v is not None]
        if any('MODELO' in v for v in str_vals) or any('FECHA' in v for v in str_vals):
            h_row = r
            headers = row_vals
            break
            
    if not h_row:
        continue
        
    col_map = {}
    size_cols = []
    for c_idx, h in enumerate(headers):
        if h is None: continue
        h_str = str(h).strip().upper()
        if 'CLIENTE' in h_str and 'sub_cliente' not in col_map:
            col_map['sub_cliente'] = c_idx
        elif 'OBSERV' in h_str or 'OBERV' in h_str:
            col_map['observacion'] = c_idx
        elif 'FECHA' in h_str and ('PEDIDO' in h_str or h_str == 'FECHA'):
            col_map['fecha_pedido'] = c_idx
        elif 'PROG' in h_str or 'FECHA P' in h_str:
            col_map['fecha_progr'] = c_idx
        elif 'FOLIO' in h_str:
            col_map['folio'] = c_idx
        elif 'O DE C' in h_str or '# PEDIDO' in h_str or 'PEDIDO' in h_str:
            col_map['pedido_ref'] = c_idx
        elif 'TIENDA' in h_str or 'SUCURSAL' in h_str:
            col_map['tienda'] = c_idx
        elif 'MODELO' in h_str:
            col_map['modelo'] = c_idx
        elif 'PIEL' in h_str or 'MATERIAL' in h_str:
            col_map['piel'] = c_idx
        elif 'COLOR' in h_str:
            col_map['color'] = c_idx
        elif 'TOTAL' in h_str or 'PARES' in h_str:
            col_map['total_pares'] = c_idx
        elif 'STATUS' in h_str:
            col_map['status'] = c_idx
        else:
            try:
                val = float(str(h).strip())
                if 10.0 <= val <= 35.0:
                    sz_str = str(val) if val % 1 != 0 else str(int(val))
                    size_cols.append((c_idx, sz_str, val))
            except ValueError:
                pass

    if 'modelo' not in col_map:
        continue

    for r in range(h_row + 1, ws.max_row + 1):
        mod_val = ws.cell(r, col_map['modelo'] + 1).value
        if not mod_val: continue
        mod_str = str(mod_val).replace('.0', '').strip()
        if not mod_str or 'TOTAL' in mod_str.upper():
            continue
            
        obs = str(ws.cell(r, col_map['observacion'] + 1).value or '').strip() if 'observacion' in col_map else ''
        f_ped = ws.cell(r, col_map['fecha_pedido'] + 1).value if 'fecha_pedido' in col_map else None
        f_prog = ws.cell(r, col_map['fecha_progr'] + 1).value if 'fecha_progr' in col_map else None
        folio = str(ws.cell(r, col_map['folio'] + 1).value or '').replace('.0', '').strip() if 'folio' in col_map else ''
        ped_ref = str(ws.cell(r, col_map['pedido_ref'] + 1).value or '').replace('.0', '').strip() if 'pedido_ref' in col_map else ''
        tienda = str(ws.cell(r, col_map['tienda'] + 1).value or '').strip() if 'tienda' in col_map else ''
        sub_c = str(ws.cell(r, col_map['sub_cliente'] + 1).value or '').strip() if 'sub_cliente' in col_map else ''
        piel = str(ws.cell(r, col_map['piel'] + 1).value or '').strip() if 'piel' in col_map else ''
        color = str(ws.cell(r, col_map['color'] + 1).value or '').strip() if 'color' in col_map else ''
        
        ped_date_str = None
        if isinstance(f_ped, datetime):
            ped_date_str = f_ped.strftime('%Y-%m-%d')
        elif f_ped:
            ped_date_str = str(f_ped)[:10]
            
        prog_date_str = None
        if isinstance(f_prog, datetime):
            prog_date_str = f_prog.strftime('%Y-%m-%d')
        elif f_prog:
            prog_date_str = str(f_prog)[:10]

        tallas = {}
        total_from_sizes = 0
        min_sz = 999.0
        max_sz = 0.0
        for c_idx, sz_label, num_val in size_cols:
            val = ws.cell(r, c_idx + 1).value
            if val is not None:
                try:
                    qty = int(float(str(val).strip()))
                    if qty > 0:
                        tallas[sz_label] = qty
                        total_from_sizes += qty
                        if num_val < min_sz: min_sz = num_val
                        if num_val > max_sz: max_sz = num_val
                except ValueError:
                    pass
                    
        total_p = 0
        if 'total_pares' in col_map:
            tp_val = ws.cell(r, col_map['total_pares'] + 1).value
            try:
                total_p = int(float(str(tp_val).strip()))
            except (ValueError, TypeError):
                total_p = total_from_sizes
        else:
            total_p = total_from_sizes
            
        if total_p == 0 and total_from_sizes > 0:
            total_p = total_from_sizes
            
        if total_p <= 0 and not tallas:
            continue
            
        final_customer = sub_c if (sub_c and cust_base in ['RENATO GALAN']) else cust_base
        all_customer_names.add(final_customer)

        if min_sz <= 14.5 and max_sz <= 15.0:
            corrida = '12 al 14½ (Bebé)'
        elif min_sz <= 17.5 and max_sz <= 21.5:
            corrida = '15 al 21½ (Infantil)'
        elif min_sz >= 21.0:
            corrida = '22 al 29½ (Adulto)'
        else:
            corrida = f"{min_sz:g} al {max_sz:g}" if max_sz > 0 else 'Corrida Estándar'

        raw_items.append({
            'sheet': sheet_name,
            'customer': final_customer,
            'order_date': ped_date_str or '2026-01-15',
            'prog_date': prog_date_str,
            'folio': folio,
            'order_ref': ped_ref,
            'tienda': tienda,
            'obs': obs,
            'modelo': mod_str,
            'piel': piel or 'Crazy',
            'color': color or 'Natural',
            'corrida': corrida,
            'tallas': tallas,
            'total_pares': total_p
        })

print(f"Total raw items parsed: {len(raw_items)}")

# 3. Insert any missing customers into customers table
new_cust_count = 0
for c_name in all_customer_names:
    norm_c = c_name.strip().upper()
    found_id = db_customers.get(norm_c)
    if not found_id:
        for db_name, cid in db_customers.items():
            if norm_c in db_name or db_name in norm_c:
                found_id = cid
                break
    if not found_id:
        new_id = str(uuid.uuid4())
        code_str = f"CLI-{len(db_customers) + 1:04d}"
        cur.execute("""
            INSERT INTO customers (
                id, tenant_id, code, name, type, is_active, created_at, updated_at, version, customer_tier
            ) VALUES (?, ?, ?, ?, 'business', 1, datetime('now','utc'), datetime('now','utc'), 1, 'wholesale')
        """, (new_id, TENANT_ID, code_str, c_name.strip()))
        db_customers[norm_c] = new_id
        new_cust_count += 1

print(f"Inserted {new_cust_count} new customers into DB.")

# 4. Group raw items into production orders
# Group by (customer, order_ref if exists else order_date)
grouped_orders = {}
for it in raw_items:
    ref_key = it['order_ref'] if it['order_ref'] else f"FECHA-{it['order_date']}"
    k = (it['customer'], ref_key)
    if k not in grouped_orders:
        grouped_orders[k] = []
    grouped_orders[k].append(it)

print(f"Grouped into {len(grouped_orders)} production orders.")

# Clear any previous production_order_items and production_orders
cur.execute("DELETE FROM production_order_items WHERE tenant_id=?", (TENANT_ID,))
cur.execute("DELETE FROM production_orders WHERE tenant_id=?", (TENANT_ID,))
con.commit()

# Insert orders and items
inserted_orders = 0
inserted_items = 0
total_pairs_orders = 0

order_num_seq = 1

for (cust_name, ref_key), items in grouped_orders.items():
    order_id = str(uuid.uuid4())
    norm_c = cust_name.strip().upper()
    cust_id = db_customers.get(norm_c)
    if not cust_id:
        for db_name, cid in db_customers.items():
            if norm_c in db_name or db_name in norm_c:
                cust_id = cid
                break

    # Determine order folio
    if ref_key.startswith('FECHA-'):
        order_folio = f"PED-26-{order_num_seq:04d}"
        order_num_seq += 1
    else:
        order_folio = f"PED-26-{ref_key}"
        
    order_pairs = sum(it['total_pares'] for it in items)
    first_item = items[0]
    created_at_date = first_item['order_date']
    promised_date = first_item['prog_date'] or created_at_date
    
    # Priority & status
    obs_all = ' '.join(it['obs'] for it in items).upper()
    priority = 'urgente' if 'URGENTE' in obs_all else ('alta' if 'ENTREGA' in obs_all else 'normal')
    status = 'scheduled' if any(it['folio'] or it['prog_date'] for it in items) else 'pending'
    
    notes_list = list(dict.fromkeys(it['obs'] for it in items if it['obs']))
    if any(it['tienda'] for it in items):
        tiendas = list(dict.fromkeys(it['tienda'] for it in items if it['tienda']))
        notes_list.append(f"Sucursales: {', '.join(tiendas)}")
    notes_str = ' · '.join(notes_list)

    cur.execute("""
        INSERT INTO production_orders (
            id, tenant_id, order_folio, customer_id, customer_name,
            priority, status, total_lotes, total_pairs, total_amount,
            promised_date, notes, created_by, created_at, updated_at, version
        ) VALUES (
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, 'Sistema Omnicanal', ?, datetime('now','utc'), 1
        )
    """, (
        order_id, TENANT_ID, order_folio, cust_id, cust_name,
        priority, status, len(items), order_pairs, order_pairs * 550.0,
        promised_date, notes_str, f"{created_at_date} 10:00:00"
    ))
    inserted_orders += 1

    # Insert items
    for line_idx, it in enumerate(items):
        item_id = str(uuid.uuid4())
        item_notes = []
        if it['obs']: item_notes.append(it['obs'])
        if it['tienda']: item_notes.append(f"Tienda: {it['tienda']}")
        if it['folio']: item_notes.append(f"Folio Planta: {it['folio']}")
        
        cur.execute("""
            INSERT INTO production_order_items (
                id, tenant_id, production_order_id, line_number,
                modelo, estilo, color, material_corte, material_forro, material_suela,
                corrida, lotes_count, tallas_json, pairs_per_lote, total_pairs,
                unit_price, subtotal, notes, created_at, updated_at
            ) VALUES (
                ?, ?, ?, ?,
                ?, ?, ?, ?, 'Textil', 'TR',
                ?, 1, ?, ?, ?,
                550.0, ?, ?, datetime('now','utc'), datetime('now','utc')
            )
        """, (
            item_id, TENANT_ID, order_id, line_idx + 1,
            it['modelo'], it['modelo'], it['color'], it['piel'],
            it['corrida'], json.dumps(it['tallas'], ensure_ascii=False), it['total_pares'], it['total_pares'],
            it['total_pares'] * 550.0, ' · '.join(item_notes)
        ))
        inserted_items += 1
        total_pairs_orders += it['total_pares']

        # 5. Link with production_cards if folio matches
        if it['folio']:
            cur.execute("""
                UPDATE production_cards
                SET production_order_id = ?,
                    order_item_id = ?,
                    updated_at = datetime('now','utc')
                WHERE tenant_id = ? AND folio = ?
            """, (order_id, item_id, TENANT_ID, it['folio']))

con.commit()

# 6. Link production_orders.schedule_id from matched cards
cur.execute("""
    UPDATE production_orders
    SET schedule_id = (
        SELECT c.schedule_id FROM production_cards c
        WHERE c.production_order_id = production_orders.id AND c.schedule_id IS NOT NULL
        LIMIT 1
    )
    WHERE tenant_id = ? AND EXISTS (
        SELECT 1 FROM production_cards c
        WHERE c.production_order_id = production_orders.id AND c.schedule_id IS NOT NULL
    )
""", (TENANT_ID,))
con.commit()

# Check linked cards count
cur.execute("SELECT count(*) FROM production_cards WHERE tenant_id=? AND production_order_id IS NOT NULL", (TENANT_ID,))
linked_cards = cur.fetchone()[0]

print(f"\nIMPORT OF PEDIDOS ESKIN 2026 COMPLETE:")
print(f"  Production Orders: {inserted_orders}")
print(f"  Production Order Items: {inserted_items}")
print(f"  Total Pairs in Orders: {total_pairs_orders}")
print(f"  Cards linked to Parent Orders: {linked_cards}")

con.close()
