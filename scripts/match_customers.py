import sqlite3
import os
import openpyxl
import re

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path)
cur = con.cursor()

cur.execute("SELECT id, name FROM customers WHERE tenant_id='eskinboots'")
db_customers = {r[1].strip().upper(): r[0] for r in cur.fetchall()}

excel_path = r'C:\Users\gela6\2026\omnicanal\PEDIDOS ESKIN 2026.xlsx'
wb = openpyxl.load_workbook(excel_path, data_only=True)

excel_customers = set()
for name in wb.sheetnames:
    cust_name = name.replace('"', '').strip()
    cust_base = re.sub(r'\s*\b\d+\s*[-–]\s*\d+\b.*$', '', cust_name).strip()
    cust_base = re.sub(r'\s*\b2\s*[-–]\s*5\b.*$', '', cust_base).strip()
    excel_customers.add(cust_base.upper())

matched = 0
missing = []
for c in sorted(excel_customers):
    # Try exact match or partial match
    found_id = db_customers.get(c)
    if not found_id:
        # Check partial
        for db_name, cid in db_customers.items():
            if c in db_name or db_name in c:
                found_id = cid
                break
    if found_id:
        matched += 1
        print(f"✔ MATCHED: '{c}'")
    else:
        missing.append(c)
        print(f"✖ MISSING: '{c}'")

print(f"\nMatched: {matched}/{len(excel_customers)}, Missing to insert: {len(missing)}")

con.close()
