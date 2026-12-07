import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

cur.execute("""
    SELECT s.week_code, c.folio, c.customer_name, c.modelo, c.color, c.total_pairs
    FROM production_cards c
    JOIN production_schedules s ON s.id = c.schedule_id
    WHERE c.production_order_id IS NULL
    ORDER BY s.week_code, CAST(c.folio AS INTEGER)
    LIMIT 30
""")
print("Unlinked cards:")
for r in cur.fetchall():
    print(r)

conn.close()
