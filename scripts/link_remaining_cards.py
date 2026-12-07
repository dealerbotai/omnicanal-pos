import sqlite3
import os

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path)
cur = con.cursor()

TENANT_ID = 'eskinboots'

# Try matching unlinked cards by customer_name and modelo
cur.execute("""
    SELECT c.id, c.customer_name, c.modelo, c.color
    FROM production_cards c
    WHERE c.tenant_id = ? AND c.production_order_id IS NULL
""", (TENANT_ID,))
unlinked = cur.fetchall()
print(f"Unlinked cards before: {len(unlinked)}")

linked_more = 0
for card_id, cust_name, modelo, color in unlinked:
    # Look for matching order item
    cur.execute("""
        SELECT i.id, i.production_order_id
        FROM production_order_items i
        JOIN production_orders o ON o.id = i.production_order_id
        WHERE i.tenant_id = ?
          AND (UPPER(o.customer_name) = UPPER(?) OR UPPER(o.customer_name) LIKE UPPER(?))
          AND i.modelo = ?
        LIMIT 1
    """, (TENANT_ID, cust_name, f"%{cust_name}%", modelo))
    row = cur.fetchone()
    if row:
        item_id, order_id = row
        cur.execute("""
            UPDATE production_cards
            SET production_order_id = ?,
                order_item_id = ?
            WHERE id = ?
        """, (order_id, item_id, card_id))
        linked_more += 1

con.commit()
print(f"Linked {linked_more} additional cards by customer and model match!")

# Re-link schedule_id on orders
cur.execute("""
    UPDATE production_orders
    SET schedule_id = (
        SELECT c.schedule_id FROM production_cards c
        WHERE c.production_order_id = production_orders.id AND c.schedule_id IS NOT NULL
        LIMIT 1
    )
    WHERE tenant_id = ? AND schedule_id IS NULL AND EXISTS (
        SELECT 1 FROM production_cards c
        WHERE c.production_order_id = production_orders.id AND c.schedule_id IS NOT NULL
    )
""", (TENANT_ID,))
con.commit()

cur.execute("SELECT count(*) FROM production_cards WHERE tenant_id=? AND production_order_id IS NOT NULL", (TENANT_ID,))
print(f"Total cards linked now: {cur.fetchone()[0]} / 2112")

cur.execute("SELECT count(*) FROM production_orders WHERE tenant_id=? AND schedule_id IS NOT NULL", (TENANT_ID,))
print(f"Orders linked to schedules: {cur.fetchone()[0]} / 222")

con.close()
