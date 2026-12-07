import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

cur.execute("""
    SELECT c.id, c.folio, typeof(c.folio), i.id, i.production_order_id, i.notes
    FROM production_cards c
    JOIN production_order_items i ON i.notes LIKE '%Folio Planta: ' || c.folio || '%'
    WHERE c.production_order_id IS NULL
    LIMIT 10
""")
for r in cur.fetchall():
    print(r)

conn.close()
