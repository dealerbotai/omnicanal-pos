import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# Get duplicate groups
cur.execute("""
    SELECT UPPER(TRIM(name)) as norm_name, COUNT(*) as cnt, GROUP_CONCAT(id) as all_ids
    FROM customers
    GROUP BY UPPER(TRIM(name))
    HAVING cnt > 1
""")
dups = cur.fetchall()

total_reassigned = 0
total_deleted = 0

for norm_name, cnt, all_ids_str in dups:
    ids = all_ids_str.split(',')
    # Pick the first one as canonical
    canonical_id = ids[0]
    other_ids = ids[1:]
    
    placeholders = ','.join('?' for _ in other_ids)
    
    # Update referencing tables
    for tbl in ['sales', 'laundry_orders', 'laundry_rentals', 'production_cards', 'production_orders']:
        cur.execute(f"UPDATE {tbl} SET customer_id = ? WHERE customer_id IN ({placeholders})", [canonical_id] + other_ids)
        if cur.rowcount > 0:
            print(f"Updated {cur.rowcount} rows in {tbl} from duplicates to {canonical_id}")
            total_reassigned += cur.rowcount
            
    # Delete duplicate customers
    cur.execute(f"DELETE FROM customers WHERE id IN ({placeholders})", other_ids)
    total_deleted += cur.rowcount

conn.commit()

cur.execute("SELECT COUNT(*) FROM customers")
remaining = cur.fetchone()[0]

print(f"\nDeduplication complete!")
print(f"Total deleted duplicate customers: {total_deleted}")
print(f"Total remaining unique customers: {remaining}")

conn.close()
