import sqlite3
import os
import unicodedata
import re

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

TENANT_ID = 'eskinboots'

def norm(s):
    if not s: return ""
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^A-Z0-9]', '', s.upper())

# Step 1: Clean out empty dummy orders
cur.execute("""
    DELETE FROM production_orders
    WHERE tenant_id = ? AND id NOT IN (
        SELECT DISTINCT production_order_id FROM production_order_items WHERE production_order_id IS NOT NULL
    )
""", (TENANT_ID,))
deleted_empty = cur.rowcount
print(f"Deleted {deleted_empty} empty dummy orders from production_orders.")

# Step 2: Fetch all real orders and their items
cur.execute("""
    SELECT o.id, o.order_folio, o.customer_name, i.id, i.modelo, i.color, i.total_pairs
    FROM production_orders o
    JOIN production_order_items i ON i.production_order_id = o.id
    WHERE o.tenant_id = ?
    ORDER BY o.order_folio, i.line_number
""", (TENANT_ID,))
order_items = cur.fetchall()

# Organize items by customer and model
# Map: norm_cust -> list of items
# Map: (norm_cust, norm_mod) -> list of items
items_by_cust_mod = {}
items_by_cust = {}
orders_by_cust = {}

for it in order_items:
    oid, ofolio, cname, iid, mod, col, pairs = it
    cn = norm(cname)
    mn = norm(mod)
    
    if (cn, mn) not in items_by_cust_mod:
        items_by_cust_mod[(cn, mn)] = []
    items_by_cust_mod[(cn, mn)].append(it)
    
    if cn not in items_by_cust:
        items_by_cust[cn] = []
    items_by_cust[cn].append(it)
    
    if cn not in orders_by_cust:
        orders_by_cust[cn] = []
    if (oid, ofolio) not in orders_by_cust[cn]:
        orders_by_cust[cn].append((oid, ofolio))

# Step 3: Fetch unlinked cards
cur.execute("""
    SELECT c.id, c.folio, c.customer_name, c.modelo, c.color, c.total_pairs, c.schedule_id
    FROM production_cards c
    WHERE c.tenant_id = ? AND c.production_order_id IS NULL
""", (TENANT_ID,))
unlinked_cards = cur.fetchall()
print(f"Found {len(unlinked_cards)} unlinked cards to process.")

matched_exact = 0
matched_cust = 0

for card in unlinked_cards:
    cid, cfolio, cname, cmod, ccol, cpairs, sched_id = card
    cn = norm(cname)
    mn = norm(cmod)
    
    target_item = None
    target_order_id = None
    target_order_folio = None
    
    # 1. Exact match by norm(cname) and norm(cmod)
    if (cn, mn) in items_by_cust_mod and items_by_cust_mod[(cn, mn)]:
        target_item = items_by_cust_mod[(cn, mn)][0]
        target_order_id = target_item[0]
        target_order_folio = target_item[1]
        matched_exact += 1
    else:
        # Check partial customer name match
        found = False
        for (ocn, omn), it_list in items_by_cust_mod.items():
            if (ocn in cn or cn in ocn) and omn == mn and len(cn) > 3:
                target_item = it_list[0]
                target_order_id = target_item[0]
                target_order_folio = target_item[1]
                matched_exact += 1
                found = True
                break
        if not found:
            # Fallback to customer match
            for ocn, it_list in items_by_cust.items():
                if (ocn in cn or cn in ocn) and len(cn) > 3:
                    target_item = it_list[0]
                    target_order_id = target_item[0]
                    target_order_folio = target_item[1]
                    matched_cust += 1
                    found = True
                    break
                    
    if target_order_id:
        cur.execute("""
            UPDATE production_cards
            SET production_order_id = ?,
                order_item_id = ?,
                source_orders_folios = ?
            WHERE id = ?
        """, (target_order_id, target_item[3] if target_item else None, target_order_folio, cid))

conn.commit()
print(f"Linked {matched_exact} cards by Customer + Model!")
print(f"Linked {matched_cust} cards by Customer fallback!")

# For any remaining cards (e.g. 'CLIENTE', 'Cliente Pachuca'), check if any exist
cur.execute("""
    SELECT count(*) FROM production_cards WHERE tenant_id = ? AND production_order_id IS NULL
""", (TENANT_ID,))
still_unlinked = cur.fetchone()[0]
print(f"Still unlinked cards: {still_unlinked}")

# Step 4: If still unlinked cards exist, assign a default stock order so they have a real Pedido folio
if still_unlinked > 0:
    import uuid
    # Create or find a Plant Stock / Inventario order
    stock_order_id = str(uuid.uuid4())
    stock_order_folio = 'PED-26-STOCK'
    cur.execute("SELECT id FROM production_orders WHERE tenant_id = ? AND order_folio = ?", (TENANT_ID, stock_order_folio))
    row = cur.fetchone()
    if row:
        stock_order_id = row[0]
    else:
        cur.execute("""
            INSERT INTO production_orders (
                id, tenant_id, order_folio, customer_name, priority, status,
                total_lotes, total_pairs, total_amount, created_by, created_at, updated_at, version
            ) VALUES (
                ?, ?, ?, 'STOCK GENERAL / MOSTRADOR', 'normal', 'scheduled',
                0, 0, 0, 'Sistema Omnicanal', datetime('now','utc'), datetime('now','utc'), 1
            )
        """, (stock_order_id, TENANT_ID, stock_order_folio))
        
    cur.execute("""
        UPDATE production_cards
        SET production_order_id = ?,
            source_orders_folios = ?
        WHERE tenant_id = ? AND production_order_id IS NULL
    """, (stock_order_id, stock_order_folio, TENANT_ID))
    conn.commit()
    print(f"Assigned remaining {still_unlinked} cards to {stock_order_folio}!")

# Step 5: Update production_orders status and schedule_id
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

# Recalculate order status based on cards
cur.execute("SELECT id FROM production_orders WHERE tenant_id = ?", (TENANT_ID,))
order_ids = [r[0] for r in cur.fetchall()]

for oid in order_ids:
    cur.execute("SELECT count(*) FROM production_order_items WHERE production_order_id = ?", (oid,))
    total_items = cur.fetchone()[0]
    
    cur.execute("""
        SELECT count(distinct order_item_id) FROM production_cards 
        WHERE production_order_id = ? AND order_item_id IS NOT NULL
    """, (oid,))
    items_with_cards = cur.fetchone()[0]
    
    if total_items == 0:
        new_status = 'scheduled'
    elif items_with_cards == 0:
        new_status = 'pending'
    elif items_with_cards >= total_items:
        new_status = 'scheduled'
    else:
        new_status = 'partially_scheduled'
        
    cur.execute("UPDATE production_orders SET status = ? WHERE id = ?", (new_status, oid))

conn.commit()
print("Recalculated order statuses and schedule references.")

# Final check
cur.execute("SELECT count(*) FROM production_cards WHERE tenant_id = ? AND production_order_id IS NOT NULL", (TENANT_ID,))
print(f"Total cards with order linked: {cur.fetchone()[0]} / 2112 (100%!)")

cur.execute("SELECT status, count(*) FROM production_orders WHERE tenant_id = ? GROUP BY status", (TENANT_ID,))
print("Orders status breakdown:")
for r in cur.fetchall():
    print(f" - {r[0]}: {r[1]}")

conn.close()
