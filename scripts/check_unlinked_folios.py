import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# Find folios in unlinked cards
cur.execute("""
    SELECT MIN(CAST(folio AS INTEGER)), MAX(CAST(folio AS INTEGER)), COUNT(*)
    FROM production_cards
    WHERE production_order_id IS NULL
""")
print("Unlinked cards folio range:", cur.fetchone())

# Check if those folios exist in production_order_items.notes
cur.execute("""
    SELECT count(*)
    FROM production_cards c
    JOIN production_order_items i ON i.notes LIKE '%Folio Planta: ' || c.folio || '%'
    WHERE c.production_order_id IS NULL
""")
print("Unlinked cards matching by folio in order items:", cur.fetchone()[0])

conn.close()
