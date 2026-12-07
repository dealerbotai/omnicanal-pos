import openpyxl

wb = openpyxl.load_workbook(r'C:\Users\gela6\2026\omnicanal\PEDIDOS ESKIN 2026.xlsx', data_only=True)

test_sheets = ['"EL CACHORRO"', 'CARMELO LÓPEZ', 'ZAPATERIAS D´ LEÓN', 'RENATO GALAN 15-21', 'HEIDI']

for s_name in test_sheets:
    ws = wb[s_name]
    print(f"\n==================== SHEET: {s_name} ====================")
    # find header
    h_row = 1
    for r in range(1, 5):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        str_vals = [str(v).strip().upper() for v in row_vals if v is not None]
        if any('MODELO' in v for v in str_vals):
            h_row = r
            break
            
    headers = [ws.cell(h_row, c).value for c in range(1, ws.max_column + 1)]
    print(f"Header Row {h_row}: {[h for h in headers if h is not None]}")
    
    for r in range(h_row + 1, min(h_row + 8, ws.max_row + 1)):
        vals = [ws.cell(r, c).value for c in range(1, len(headers) + 1)]
        if any(v is not None for v in vals):
            non_null = [(headers[c_i], v) for c_i, v in enumerate(vals) if v is not None and headers[c_i] is not None]
            print(f"  Row {r}: {non_null[:8]}")
