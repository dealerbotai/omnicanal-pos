import sqlite3
import os
import unicodedata
import re

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

def normalize_text(s):
    if not s:
        return ""
    # strip accents, uppercase, collapse whitespace
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = re.sub(r'[^A-Z0-9]', '', s.upper())
    return s

print("--- Checking ARTURO LOPEZ ---")
cur.execute("SELECT o.order_folio, o.customer_name, i.id, i.modelo, i.color, i.total_pairs FROM production_orders o JOIN production_order_items i ON i.production_order_id = o.id WHERE o.customer_name LIKE '%ARTURO%'")
for r in cur.fetchall():
    print("ORDER ITEM:", r)

cur.execute("SELECT c.id, c.folio, c.customer_name, c.modelo, c.color, c.total_pairs FROM production_cards c WHERE c.customer_name LIKE '%ARTURO%'")
for r in cur.fetchall():
    print("CARD:", r)

conn.close()
