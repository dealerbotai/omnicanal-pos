import sqlite3
import os
import unicodedata
import re

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

def norm(s):
    if not s:
        return ""
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^A-Z0-9]', '', s.upper())

# Get all real orders with their items
cur.execute("""
    SELECT o.id, o.order_folio, o.customer_name, i.id, i.modelo, i.color, i.total_pairs, i.notes
    FROM production_orders o
    JOIN production_order_items i ON i.production_order_id = o.id
    WHERE o.tenant_id = 'eskinboots'
""")
items = cur.fetchall()
print(f"Total order items: {len(items)}")

# Get unlinked cards
cur.execute("""
    SELECT c.id, c.folio, c.customer_name, c.modelo, c.color, c.total_pairs, s.week_code
    FROM production_cards c
    JOIN production_schedules s ON s.id = c.schedule_id
    WHERE c.tenant_id = 'eskinboots' AND c.production_order_id IS NULL
""")
unlinked = cur.fetchall()
print(f"Total unlinked cards: {len(unlinked)}")

# Let's test matching
matched = 0
for cid, folio, cname, cmod, ccol, cpairs, cweek in unlinked:
    cname_n = norm(cname)
    cmod_n = norm(cmod)
    
    # 1. Try matching by exact customer + model
    candidates = []
    for it in items:
        it_oid, it_ofolio, it_cname, it_iid, it_mod, it_col, it_pairs, it_notes = it
        if norm(it_cname) in cname_n or cname_n in norm(it_cname):
            if norm(it_mod) == cmod_n:
                candidates.append(it)
                
    if candidates:
        matched += 1

print(f"Cards matchable by Customer + Model: {matched} / {len(unlinked)}")

# What if customer matches?
cust_matched = 0
for cid, folio, cname, cmod, ccol, cpairs, cweek in unlinked:
    cname_n = norm(cname)
    for it in items:
        if norm(it[2]) in cname_n or cname_n in norm(it[2]):
            cust_matched += 1
            break

print(f"Cards matchable by Customer alone: {cust_matched} / {len(unlinked)}")

conn.close()
