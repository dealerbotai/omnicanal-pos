import openpyxl
import re

wb = openpyxl.load_workbook(r'C:\Users\gela6\2026\omnicanal\PEDIDOS ESKIN 2026.xlsx', data_only=True)
print(f"Total customer sheets: {len(wb.sheetnames)}")

customers_found = set()
total_order_lines = 0

for name in wb.sheetnames:
    ws = wb[name]
    # Clean customer name by removing size ranges like " 22 - 25", " 12-14", " 2-5", quotes
    cust_name = name.replace('"', '').strip()
    cust_base = re.sub(r'\s*\b\d+\s*[-–]\s*\d+\b.*$', '', cust_name).strip()
    cust_base = re.sub(r'\s*\b2\s*[-–]\s*5\b.*$', '', cust_base).strip()
    customers_found.add(cust_base)
    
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
            
    col_names = [str(h).strip().upper() if h is not None else '' for h in headers]
    
    # Count rows with a model
    rows_with_data = 0
    mod_col = None
    for idx, c in enumerate(col_names):
        if 'MODELO' in c:
            mod_col = idx
            break
            
    if mod_col is not None and h_row is not None:
        for r in range(h_row + 1, ws.max_row + 1):
            val = ws.cell(r, mod_col + 1).value
            if val is not None and str(val).strip() != '':
                val_s = str(val).strip().upper()
                if 'TOTAL' not in val_s:
                    rows_with_data += 1
                    
    total_order_lines += rows_with_data
    print(f"Sheet '{name}' -> Customer: '{cust_base}' | Header at row {h_row} | Lines: {rows_with_data} | Cols: {[c for c in col_names if c][:7]}")

print(f"\nUnique Customers ({len(customers_found)}):")
for c in sorted(customers_found):
    print(f"  - {c}")
print(f"Total order item lines across all sheets: {total_order_lines}")
