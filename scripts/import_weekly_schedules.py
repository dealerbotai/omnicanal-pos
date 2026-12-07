import openpyxl
import sqlite3
import json
import uuid
import re
import os

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path, timeout=15.0)
cur = con.cursor()

excel_path = r'C:\Users\gela6\Downloads\DOC-20261106-WA0124.xlsx'
wb = openpyxl.load_workbook(excel_path, data_only=True)

TENANT_ID = 'eskinboots'

# Clear existing production schedules, work orders, cards for this tenant
cur.execute("DELETE FROM production_cards WHERE tenant_id=?", (TENANT_ID,))
cur.execute("DELETE FROM production_work_orders WHERE tenant_id=?", (TENANT_ID,))
cur.execute("DELETE FROM production_schedules WHERE tenant_id=?", (TENANT_ID,))
# Keep production_orders and production_order_items empty
cur.execute("DELETE FROM production_order_items WHERE tenant_id=?", (TENANT_ID,))
cur.execute("DELETE FROM production_orders WHERE tenant_id=?", (TENANT_ID,))
con.commit()

print("Cleared existing production records for tenant 'eskinboots'.")

total_schedules = 0
total_work_orders = 0
total_cards = 0
total_pairs_all = 0

for s_idx, sheet_name in enumerate(wb.sheetnames):
    ws = wb[sheet_name]
    raw_title = str(ws.cell(1, 1).value or '').strip()
    title = raw_title if raw_title else f"Semana {sheet_name}"
    
    # Header row
    h_row = None
    headers = []
    for r in range(1, 10):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        str_vals = [str(v).strip().upper() for v in row_vals if v is not None]
        if any('CLIENTE' in v for v in str_vals):
            h_row = r
            headers = row_vals
            break
            
    if not h_row:
        continue

    col_map = {}
    size_cols = []
    for c_idx, h in enumerate(headers):
        if h is None:
            continue
        h_str = str(h).strip().upper()
        if 'CLIENTE' in h_str:
            col_map['cliente'] = c_idx
        elif 'FOLIO' in h_str:
            col_map['folio'] = c_idx
        elif 'MODELO' in h_str:
            col_map['modelo'] = c_idx
        elif 'PARES' in h_str or 'TOTAL' in h_str:
            col_map['total_pares'] = c_idx
        elif 'PIEL' in h_str or 'CORTE' in h_str:
            col_map['piel'] = c_idx
        elif 'COLOR' in h_str:
            col_map['color'] = c_idx
        else:
            try:
                val = float(str(h).strip())
                if 10.0 <= val <= 35.0:
                    sz_str = str(val) if val % 1 != 0 else str(int(val))
                    size_cols.append((c_idx, sz_str, val))
            except ValueError:
                pass

    cards_data = []
    for r in range(h_row + 1, ws.max_row + 1):
        cliente_val = ws.cell(r, col_map['cliente'] + 1).value if 'cliente' in col_map else None
        if not cliente_val:
            continue
        c_str = str(cliente_val).strip()
        if not c_str or 'TOTAL' in c_str.upper() or 'PROGRAMACIÓN' in c_str.upper():
            continue
            
        modelo_val = str(ws.cell(r, col_map['modelo'] + 1).value or '').replace('.0', '').strip() if 'modelo' in col_map else ''
        folio_val = str(ws.cell(r, col_map['folio'] + 1).value or '').replace('.0', '').strip() if 'folio' in col_map else ''
        piel_val = str(ws.cell(r, col_map['piel'] + 1).value or '').strip() if 'piel' in col_map else ''
        color_val = str(ws.cell(r, col_map['color'] + 1).value or '').strip() if 'color' in col_map else ''
        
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
            
        # Determine corrida label
        if min_sz <= 14.5 and max_sz <= 15.0:
            corrida_label = '12 al 14½ (Bebé)'
        elif min_sz <= 17.5 and max_sz <= 21.5:
            corrida_label = '15 al 21½ (Infantil)'
        elif min_sz >= 21.0:
            corrida_label = '22 al 29½ (Adulto)'
        else:
            corrida_label = f"{min_sz:g} al {max_sz:g}" if max_sz > 0 else 'Corrida Estándar'

        cards_data.append({
            'cliente': c_str,
            'modelo': modelo_val or 'MOD-GRAL',
            'folio': folio_val,
            'piel': piel_val or 'Crazy',
            'color': color_val or 'Natural',
            'total_pares': total_p,
            'tallas': tallas,
            'corrida': corrida_label
        })

    if not cards_data:
        continue

    # Create production schedule
    sched_id = str(uuid.uuid4())
    week_code = f"SEM-{s_idx+1:02d}"
    year = 2026
    week_num = s_idx + 1
    sched_pairs = sum(c['total_pares'] for c in cards_data)
    capacity = max(1200, sched_pairs + 200)

    cur.execute("""
        INSERT INTO production_schedules (
            id, tenant_id, week_code, year, week_number, label,
            start_date, end_date, capacity_pairs, status, supervisor_name, notes,
            created_at, updated_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, '2026-01-01', '2026-12-31', ?, 'open', 'Supervisor de Planta', ?, datetime('now','utc'), datetime('now','utc'), 1)
    """, (sched_id, TENANT_ID, week_code, year, week_num, title, capacity, f"Importado de hoja '{sheet_name}'"))
    total_schedules += 1

    # Create production work order
    wo_id = str(uuid.uuid4())
    wo_folio = f"OP-26S{s_idx+1:02d}-001"
    customers = list(dict.fromkeys(c['cliente'] for c in cards_data))
    cust_summary = ', '.join(customers[:4]) + (f" (+{len(customers)-4} más)" if len(customers) > 4 else "")
    models = list(dict.fromkeys(c['modelo'] for c in cards_data))

    cur.execute("""
        INSERT INTO production_work_orders (
            id, tenant_id, work_order_folio, schedule_id, title, status,
            customers_count, customers_summary, source_orders_json, models_count,
            total_lotes, total_pairs, notes, created_at, updated_at, version
        ) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, '[]', ?, ?, ?, '', datetime('now','utc'), datetime('now','utc'), 1)
    """, (wo_id, TENANT_ID, wo_folio, sched_id, f"OP {week_code} - {sheet_name}", len(customers), cust_summary, len(models), len(cards_data), sched_pairs))
    total_work_orders += 1

    # Create production cards, ensuring unique folio per schedule
    used_folios = set()
    for c_i, card in enumerate(cards_data):
        card_id = str(uuid.uuid4())
        base_folio = card['folio'] if card['folio'] else f"{s_idx+1:02d}-{c_i+1:03d}"
        card_folio = base_folio
        suffix_n = 1
        while card_folio in used_folios:
            suffix_n += 1
            card_folio = f"{base_folio}-{suffix_n}"
        used_folios.add(card_folio)

        barcode = f"PROD-{card_folio}"

        cur.execute("""
            INSERT INTO production_cards (
                id, tenant_id, folio, barcode, schedule_id, work_order_id, work_order_folio,
                production_order_id, order_item_id, model_key, customer_id, customer_name,
                customer_city, customers_breakdown_json, source_orders_folios, priority,
                marca, modelo, estilo, color, material_corte, material_forro, material_suela,
                horma, corrida, lotes_count, tallas_json, total_pairs, current_stage,
                stage_history_json, printed_count, notes, created_at, updated_at, version
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                NULL, NULL, ?, NULL, ?,
                '', '[]', '', 'normal',
                'Eskin', ?, ?, ?, ?, 'Textil', 'TR',
                '', ?, 1, ?, ?, 'programado',
                '[]', 0, '', datetime('now','utc'), datetime('now','utc'), 1
            )
        """, (
            card_id, TENANT_ID, card_folio, barcode, sched_id, wo_id, wo_folio,
            card['modelo'], card['cliente'], card['modelo'], card['modelo'],
            card['color'], card['piel'], card['corrida'],
            json.dumps(card['tallas'], ensure_ascii=False), card['total_pares']
        ))
        total_cards += 1
        total_pairs_all += card['total_pares']

con.commit()
con.close()

print(f"\nIMPORT COMPLETE:")
print(f"  Production Schedules: {total_schedules}")
print(f"  Production Work Orders: {total_work_orders}")
print(f"  Production Cards: {total_cards}")
print(f"  Total Pairs: {total_pairs_all}")
