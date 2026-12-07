import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

cur.execute("SELECT created_by, count(*) FROM production_orders GROUP BY created_by")
print("Orders by created_by:")
for r in cur.fetchall():
    print(" ", r)

cur.execute("SELECT count(distinct production_order_id) FROM production_order_items")
print("Orders with items:", cur.fetchone()[0])

cur.execute("SELECT count(*) FROM production_orders WHERE id NOT IN (SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL)")
print("Orders without items:", cur.fetchone()[0])

# Check how many cards reference orders that have no items
cur.execute("""
    SELECT count(*) 
    FROM production_cards c
    WHERE c.production_order_id IN (
        SELECT id FROM production_orders 
        WHERE id NOT IN (SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL)
    )
""")
print("Cards pointing to orders without items:", cur.fetchone()[0])

# Check how many cards are linked to real orders
cur.execute("""
    SELECT count(*) 
    FROM production_cards c
    WHERE c.production_order_id IN (
        SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL
    )
""")
print("Cards pointing to orders WITH items:", cur.fetchone()[0])

conn.close()
