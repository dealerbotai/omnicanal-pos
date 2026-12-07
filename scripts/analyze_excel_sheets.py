import openpyxl

wb = openpyxl.load_workbook(r'C:\Users\gela6\Downloads\DOC-20261106-WA0124.xlsx', data_only=True)
print(f'Total sheets: {len(wb.sheetnames)}')

for name in wb.sheetnames:
    ws = wb[name]
    # Check non-empty rows
    non_empty = 0
    header_row = None
    for r in range(1, min(10, ws.max_row + 1)):
        vals = [ws.cell(r, c).value for c in range(1, min(15, ws.max_column + 1))]
        if any(v is not None for v in vals):
            row_str = ' '.join(str(v).lower() for v in vals if v is not None)
            if 'cliente' in row_str or 'modelo' in row_str:
                header_row = (r, vals)
                break
    
    print(f'Sheet "{name}": max_row={ws.max_row}, max_col={ws.max_column}, header_at_row={header_row[0] if header_row else "none"}')
    if header_row:
        print(f'   Headers: {[v for v in header_row[1] if v is not None][:8]}')
