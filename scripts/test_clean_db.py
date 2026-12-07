import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# 1. Inspect customers
cur.execute("""
    SELECT UPPER(TRIM(name)) as norm_name, COUNT(*) as cnt, GROUP_CONCAT(id) as all_ids
    FROM customers
    GROUP BY UPPER(TRIM(name))
    HAVING cnt > 1
""")
dups = cur.fetchall()
print(f"Duplicate customer groups: {len(dups)}")
for norm_name, cnt, all_ids_str in dups:
    ids = all_ids_str.split(',')
    canonical_id = ids[0]
    other_ids = ids[1:]
    placeholders = ','.join('?' for _ in other_ids)
    for tbl in ['sales', 'laundry_orders', 'laundry_rentals', 'production_cards', 'production_orders']:
        cur.execute(f"UPDATE {tbl} SET customer_id = ? WHERE customer_id IN ({placeholders})", [canonical_id] + other_ids)
    cur.execute(f"DELETE FROM customers WHERE id IN ({placeholders})", other_ids)

conn.commit()
cur.execute("SELECT count(*) FROM customers")
print("Unique customers after dedup:", cur.fetchone()[0])

# 2. Inspect production_orders
# Why are there 4381?
cur.execute("SELECT created_by, count(*) FROM production_orders GROUP BY created_by")
print("Orders by created_by before delete:", cur.fetchall())

# Delete empty dummy orders
cur.execute("""
    DELETE FROM production_orders 
    WHERE id NOT IN (SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL)
""")
print(f"Deleted {cur.rowcount} empty dummy orders.")
conn.commit()

cur.execute("SELECT count(*) FROM production_orders")
print("Production orders remaining:", cur.fetchone()[0])

# 3. Check items count
cur.execute("SELECT count(*) FROM production_order_items")
print("Production order items count:", cur.fetchone()[0])

conn.close()
