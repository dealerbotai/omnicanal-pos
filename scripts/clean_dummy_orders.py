import sqlite3
import os

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path)
cur = con.cursor()

TENANT_ID = 'eskinboots'

# Check what starts with PED-26-
cur.execute("SELECT count(*) FROM production_orders WHERE tenant_id=? AND order_folio LIKE 'PED-26-%'", (TENANT_ID,))
ped26_count = cur.fetchone()[0]
print(f"Orders with PED-26- prefix: {ped26_count}")

# Check what does NOT start with PED-26-
cur.execute("SELECT count(*) FROM production_orders WHERE tenant_id=? AND order_folio NOT LIKE 'PED-26-%'", (TENANT_ID,))
old_count = cur.fetchone()[0]
print(f"Old dummy orders: {old_count}")

# Delete old dummy orders and their items
cur.execute("""
    DELETE FROM production_order_items
    WHERE tenant_id = ? AND production_order_id IN (
        SELECT id FROM production_orders WHERE tenant_id = ? AND order_folio NOT LIKE 'PED-26-%'
    )
""", (TENANT_ID, TENANT_ID))

cur.execute("DELETE FROM production_orders WHERE tenant_id=? AND order_folio NOT LIKE 'PED-26-%'", (TENANT_ID,))
con.commit()

cur.execute("SELECT count(*) FROM production_orders WHERE tenant_id=?", (TENANT_ID,))
print(f"Clean production_orders count: {cur.fetchone()[0]}")

cur.execute("SELECT count(*) FROM production_order_items WHERE tenant_id=?", (TENANT_ID,))
print(f"Clean production_order_items count: {cur.fetchone()[0]}")

con.close()
