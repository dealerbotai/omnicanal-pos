import sqlite3
import os

db_path = os.path.expandvars(r'%APPDATA%\eskinboots-pos\pos.db')
conn = sqlite3.connect(db_path)
cur = conn.cursor()

# Find tables referencing customers
cur.execute("SELECT name, sql FROM sqlite_master WHERE type='table'")
tables = cur.fetchall()
ref_tables = []
for name, sql in tables:
    if sql and 'customer' in sql.lower():
        ref_tables.append((name, sql))

print("Tables with customer references:")
for name, sql in ref_tables:
    print(f" - {name}")

# Check duplicate customer names
cur.execute("""
    SELECT UPPER(TRIM(name)) as norm_name, COUNT(*) as cnt, MIN(id) as keep_id, GROUP_CONCAT(id) as all_ids
    FROM customers
    GROUP BY UPPER(TRIM(name))
    HAVING cnt > 1
""")
dups = cur.fetchall()
print(f"\nDuplicate customer groups found: {len(dups)}")
total_dups_to_remove = sum(d[1] - 1 for d in dups)
print(f"Total duplicate rows to remove: {total_dups_to_remove}")
for d in dups:
    print(f"Name: {d[0]}, Count: {d[1]}, Keep ID: {d[2]}")

conn.close()
