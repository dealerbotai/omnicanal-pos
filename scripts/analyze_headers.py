import openpyxl

wb = openpyxl.load_workbook(r'C:\Users\gela6\Downloads\DOC-20261106-WA0124.xlsx', data_only=True)

header_types = {}

for name in wb.sheetnames:
    ws = wb[name]
    title_cell = ws.cell(1, 1).value
    # find row with 'cliente'
    h_row = None
    headers = []
    for r in range(1, 10):
        row_vals = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        str_vals = [str(v).strip().upper() for v in row_vals if v is not None]
        if any('CLIENTE' in v for v in str_vals):
            h_row = r
            headers = [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
            break
    
    if h_row:
        # inspect first non-empty data row
        sample_row = None
        data_count = 0
        for r in range(h_row + 1, ws.max_row + 1):
            row_vals = [ws.cell(r, c).value for c in range(1, len(headers) + 1)]
            if any(v is not None and str(v).strip() != '' for v in row_vals):
                # check if it's not a summary row like 'TOTAL'
                c1 = str(row_vals[0] or '').strip().upper()
                c2 = str(row_vals[1] or '').strip().upper()
                if 'TOTAL' in c1 or 'TOTAL' in c2:
                    continue
                data_count += 1
                if sample_row is None:
                    sample_row = row_vals
        
        non_empty_headers = [(idx, h) for idx, h in enumerate(headers) if h is not None]
        h_signature = tuple(str(h).strip().upper() for idx, h in non_empty_headers[:6])
        if h_signature not in header_types:
            header_types[h_signature] = []
        header_types[h_signature].append((name, title_cell, data_count, non_empty_headers[:10], sample_row[:10] if sample_row else None))
    else:
        print(f"Sheet '{name}' has NO CLIENTE header: title={title_cell}")

print("\n--- Header Signatures Found ---")
for sig, sheets in header_types.items():
    print(f"\nSignature: {sig} (Count: {len(sheets)})")
    for s in sheets[:3]:
        print(f"  Sheet: {s[0]} | Title: {s[1]} | Data rows: {s[2]}")
        print(f"    Headers: {s[3]}")
        print(f"    Sample:  {s[4]}")
