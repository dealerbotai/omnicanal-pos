import sqlite3

conn = sqlite3.connect(r'C:\Users\gela6\AppData\Roaming\eskinboots-pos\pos.db')
c = conn.cursor()
c.execute("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%prod%' OR name LIKE '%sched%')")
print('Production tables:', c.fetchall())

tables = [
    'production_orders', 'production_order_items',
    'production_schedules', 'production_schedule_items',
    'production_cards', 'production_work_orders'
]

for tbl in tables:
    try:
        c.execute(f'PRAGMA table_info({tbl})')
        cols = [r[1] for r in c.fetchall()]
        print(f'{tbl} columns: {cols}')
        c.execute(f'SELECT count(*) FROM {tbl}')
        print(f'{tbl} count: {c.fetchone()[0]}')
    except Exception as e:
        print(f'{tbl} error: {e}')

conn.close()
