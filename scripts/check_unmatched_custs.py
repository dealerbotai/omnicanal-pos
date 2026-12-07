import sqlite3
import os
import unicodedata
import re

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

def norm(s):
    if not s: return ""
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^A-Z0-9]', '', s.upper())

cur.execute("SELECT o.order_folio, o.customer_name FROM production_orders o WHERE o.tenant_id = 'eskinboots'")
orders = cur.fetchall()
order_custs = {norm(o[1]): o[0] for o in orders}

cur.execute("""
    SELECT c.id, c.customer_name, c.modelo, count(*)
    FROM production_cards c
    WHERE c.tenant_id = 'eskinboots' AND c.production_order_id IS NULL
    GROUP BY c.customer_name
    ORDER BY count(*) DESC
""")
rows = cur.fetchall()
unmatched_custs = []
for r in rows:
    c_norm = norm(r[1])
    matched = any(oc in c_norm or c_norm in oc for oc in order_custs.keys() if len(oc) > 3)
    if not matched:
        unmatched_custs.append((r[1], r[3]))

print("Unmatched customer names in cards:")
for u in unmatched_custs:
    print(f" - {u[0]}: {u[1]} cards")

conn.close()
