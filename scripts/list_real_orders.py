import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

cur.execute("""
    SELECT o.order_folio, o.customer_name, COUNT(i.id) as item_count, SUM(i.total_pairs) as total_p
    FROM production_orders o
    JOIN production_order_items i ON i.production_order_id = o.id
    GROUP BY o.id
    ORDER BY o.order_folio
""")
rows = cur.fetchall()
print(f"Total orders with items: {len(rows)}")
for r in rows[:25]:
    print(r)

conn.close()
