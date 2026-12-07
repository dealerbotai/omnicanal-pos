import sqlite3
import os

db_path = os.path.join(os.environ['APPDATA'], 'eskinboots-pos', 'pos.db')
con = sqlite3.connect(db_path)
cur = con.cursor()

cur.execute("PRAGMA table_info(customers)")
print("customers columns:", [r[1] for r in cur.fetchall()])

cur.execute("SELECT count(*) FROM customers WHERE tenant_id='eskinboots'")
print("eskinboots customers count:", cur.fetchone()[0])

cur.execute("SELECT id, name, code, phone, email, city FROM customers WHERE tenant_id='eskinboots' LIMIT 5")
for r in cur.fetchall():
    print("Sample customer:", r)

con.close()
