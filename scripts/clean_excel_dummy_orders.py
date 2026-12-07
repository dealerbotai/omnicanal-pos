import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# Check orders by created_by
cur.execute("SELECT created_by, count(*) FROM production_orders GROUP BY created_by")
print("Before deletion:", cur.fetchall())

# Delete Importador Excel orders
cur.execute("DELETE FROM production_order_items WHERE production_order_id IN (SELECT id FROM production_orders WHERE created_by = 'Importador Excel')")
print(f"Deleted {cur.rowcount} items from Importador Excel.")

cur.execute("DELETE FROM production_orders WHERE created_by = 'Importador Excel'")
print(f"Deleted {cur.rowcount} orders from Importador Excel.")

conn.commit()

cur.execute("SELECT created_by, count(*) FROM production_orders GROUP BY created_by")
print("After deletion:", cur.fetchall())

conn.close()
