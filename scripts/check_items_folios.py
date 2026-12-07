import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# Check sample order items with notes or folio
cur.execute("""
    SELECT i.id, i.production_order_id, o.order_folio, o.customer_name, i.modelo, i.color, i.total_pairs, i.notes
    FROM production_order_items i
    JOIN production_orders o ON o.id = i.production_order_id
    WHERE i.notes LIKE '%Folio%'
    LIMIT 10
""")
print("Order items with Folio in notes:")
for r in cur.fetchall():
    print(r)

# Check cards
cur.execute("""
    SELECT count(*), 
           sum(case when production_order_id is not null then 1 else 0 end) as with_order,
           sum(case when order_item_id is not null then 1 else 0 end) as with_item
    FROM production_cards
""")
print("Cards counts:", cur.fetchone())

conn.close()
