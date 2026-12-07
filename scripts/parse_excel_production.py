import openpyxl
import re

wb = openpyxl.load_workbook(r'C:\Users\gela6\Downloads\DOC-20261106-WA0124.xlsx', data_only=True)

print(f"Total sheets: {len(wb.sheetnames)}")

sheets_summary = []

for sheet_name in wb.sheetnames:
    ws = wb[sheet_name]
    title = str(ws.cell(1, 1).value or '').strip()
    
    # Find header row
    header_row_idx = None
    headers = []
    for r in range(1, 10):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        str_vals = [str(v).strip().upper() for v in row_vals if v is not None]
        if any('CLIENTE' in v for v in str_vals):
            header_row_idx = r
            headers = row_vals
            break
            
    if not header_row_idx:
        sheets_summary.append({'name': sheet_name, 'title': title, 'valid': False, 'reason': 'No header row with CLIENTE'})
        continue

    # Map column names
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
            # Check if this column is a shoe size (e.g. 15, 15.5, 22, 22.5, etc.)
            try:
                val = float(str(h).strip())
                if 10.0 <= val <= 35.0:
                    size_cols.append((c_idx, str(val) if val % 1 != 0 else str(int(val))))
            except ValueError:
                pass

    # Read data rows
    data_rows = []
    for r in range(header_row_idx + 1, ws.max_row + 1):
        cliente_val = ws.cell(r, col_map['cliente'] + 1).value if 'cliente' in col_map else None
        if not cliente_val:
            continue
        c_str = str(cliente_val).strip()
        if not c_str or 'TOTAL' in c_str.upper() or 'PROGRAMACIÓN' in c_str.upper():
            continue
            
        modelo_val = ws.cell(r, col_map['modelo'] + 1).value if 'modelo' in col_map else ''
        folio_val = ws.cell(r, col_map['folio'] + 1).value if 'folio' in col_map else ''
        piel_val = ws.cell(r, col_map['piel'] + 1).value if 'piel' in col_map else ''
        color_val = ws.cell(r, col_map['color'] + 1).value if 'color' in col_map else ''
        
        # Calculate sizes
        tallas = {}
        total_from_sizes = 0
        for c_idx, sz_label in size_cols:
            val = ws.cell(r, c_idx + 1).value
            if val is not None:
                try:
                    num = int(float(str(val).strip()))
                    if num > 0:
                        tallas[sz_label] = num
                        total_from_sizes += num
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
            
        data_rows.append({
            'cliente': c_str,
            'modelo': str(modelo_val).replace('.0', '').strip(),
            'folio': str(folio_val).replace('.0', '').strip(),
            'piel': str(piel_val or '').strip(),
            'color': str(color_val or '').strip(),
            'total_pares': total_p,
            'tallas': tallas
        })

    sheets_summary.append({
        'name': sheet_name,
        'title': title,
        'valid': True,
        'rows_count': len(data_rows),
        'total_pairs': sum(d['total_pares'] for d in data_rows),
        'cols_found': list(col_map.keys()),
        'size_cols_count': len(size_cols),
        'sample': data_rows[0] if data_rows else None
    })

print(f"Analyzed {len(sheets_summary)} sheets:")
valid_count = 0
total_pairs_all = 0
total_cards_all = 0
for s in sheets_summary:
    if s.get('valid') and s['rows_count'] > 0:
        valid_count += 1
        total_pairs_all += s['total_pairs']
        total_cards_all += s['rows_count']
        print(f"✔ Sheet '{s['name']}': {s['rows_count']} cards, {s['total_pairs']} pairs | cols: {s['cols_found']}")
    else:
        print(f"✖ Sheet '{s['name']}': invalid or 0 rows (reason: {s.get('reason', '0 rows')})")

print(f"\nTOTAL: {valid_count} valid week schedules, {total_cards_all} production cards, {total_pairs_all} pairs across all weeks.")
