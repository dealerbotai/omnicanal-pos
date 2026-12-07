import openpyxl
import re
from datetime import datetime

wb = openpyxl.load_workbook(r'C:\Users\gela6\2026\omnicanal\PEDIDOS ESKIN 2026.xlsx', data_only=True)

orders_by_group = []

for sheet_name in wb.sheetnames:
    ws = wb[sheet_name]
    
    # Clean customer name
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
        if 'CLIENTE' in h_str and 'cliente' not in col_map:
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
        
        # Format dates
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

        # Sizes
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
        
        # Determine corrida
        if min_sz <= 14.5 and max_sz <= 15.0:
            corrida = '12 al 14½ (Bebé)'
        elif min_sz <= 17.5 and max_sz <= 21.5:
            corrida = '15 al 21½ (Infantil)'
        elif min_sz >= 21.0:
            corrida = '22 al 29½ (Adulto)'
        else:
            corrida = f"{min_sz:g} al {max_sz:g}" if max_sz > 0 else 'Corrida Estándar'

        orders_by_group.append({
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

print(f"Total valid order item lines parsed: {len(orders_by_group)}")
total_pairs_all = sum(o['total_pares'] for o in orders_by_group)
print(f"Total pairs: {total_pairs_all}")

# Group into orders by (customer, order_date, order_ref)
grouped = {}
for it in orders_by_group:
    # If order_ref exists, group by it; else group by (customer, order_date)
    ref_key = it['order_ref'] if it['order_ref'] else f"AUTO-{it['order_date']}"
    key = (it['customer'], ref_key)
    if key not in grouped:
        grouped[key] = []
    grouped[key].append(it)

print(f"Grouped into {len(grouped)} distinct production orders!")
for k, items in list(grouped.items())[:8]:
    print(f"  Order: Customer='{k[0]}' | Ref='{k[1]}' -> {len(items)} lines, {sum(i['total_pares'] for i in items)} pairs")
