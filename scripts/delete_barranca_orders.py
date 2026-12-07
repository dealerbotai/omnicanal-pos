import sqlite3
import os
import shutil
from datetime import datetime

timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

db_targets = [
    os.path.expandvars(r"%APPDATA%\eskinboots-pos\pos.db"),
    os.path.join(os.getcwd(), "resources", "seed-database.db"),
    os.path.join(os.getcwd(), "dist", "win-unpacked", "resources", "app.asar.unpacked", "resources", "seed-database.db")
]

TENANT_ID = 'barranca'
OTHER_TENANT = 'eskinboots'

print(f"=== INICIANDO BORRADO DE PEDIDOS DE {TENANT_ID.upper()} ===")
print(f"Timestamp: {timestamp}\n")

for db_path in db_targets:
    if not os.path.exists(db_path):
        print(f"[-] Omitiendo (no existe): {db_path}")
        continue

    print("=" * 70)
    print(f"PROCESANDO BASE DE DATOS: {db_path}")
    print("=" * 70)

    # 1. Crear backup de seguridad
    backup_path = f"{db_path}.backup_{timestamp}"
    try:
        shutil.copy2(db_path, backup_path)
        print(f"[+] Backup de seguridad creado exitosamente:\n    -> {backup_path}")
    except Exception as e:
        print(f"[!] Error al crear backup de {db_path}: {e}")
        continue

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    # Activar foreign keys
    cur.execute("PRAGMA foreign_keys = ON;")

    # Contar antes
    def get_stat(t_name, tenant):
        try:
            cur.execute(f"SELECT count(*) FROM {t_name} WHERE tenant_id = ?", (tenant,))
            return cur.fetchone()[0]
        except Exception:
            return 0

    orders_before = get_stat('production_orders', TENANT_ID)
    items_before = get_stat('production_order_items', TENANT_ID)
    cards_before = get_stat('production_cards', TENANT_ID)
    work_orders_before = get_stat('production_work_orders', TENANT_ID)
    piochas_before = get_stat('production_piochas', TENANT_ID)
    prog_before = get_stat('production_department_progress', TENANT_ID)

    eskin_orders_before = get_stat('production_orders', OTHER_TENANT)
    eskin_items_before = get_stat('production_order_items', OTHER_TENANT)
    barranca_products_before = get_stat('products', TENANT_ID)
    barranca_invoices_before = get_stat('production_supplier_invoices', TENANT_ID)

    print("\nRegistros detectados antes del borrado para BARRANCA:")
    print(f"  - production_orders:              {orders_before}")
    print(f"  - production_order_items:        {items_before}")
    print(f"  - production_cards:              {cards_before}")
    print(f"  - production_work_orders:        {work_orders_before}")
    print(f"  - production_piochas:            {piochas_before}")
    print(f"  - production_department_progress: {prog_before}")

    print("\nRegistros de control que DEBEN mantenerse intactos:")
    print(f"  - eskinboots production_orders:  {eskin_orders_before}")
    print(f"  - eskinboots order_items:        {eskin_items_before}")
    print(f"  - barranca products:             {barranca_products_before}")
    print(f"  - barranca supplier_invoices:    {barranca_invoices_before}")

    # Ejecutar borrado dentro de una transacción
    try:
        cur.execute("BEGIN TRANSACTION;")

        # 1. Borrar tarjetas de producción de barranca
        cur.execute("DELETE FROM production_cards WHERE tenant_id = ?", (TENANT_ID,))
        cards_deleted = cur.rowcount
        print(f"\n[OK] Borradas {cards_deleted} tarjetas de producción (production_cards).")

        # 2. Borrar órdenes de trabajo de barranca
        cur.execute("DELETE FROM production_work_orders WHERE tenant_id = ?", (TENANT_ID,))
        wo_deleted = cur.rowcount
        print(f"[OK] Borradas {wo_deleted} órdenes de trabajo (production_work_orders).")

        # 3. Borrar partidas de pedidos de barranca
        cur.execute("DELETE FROM production_order_items WHERE tenant_id = ?", (TENANT_ID,))
        items_deleted = cur.rowcount
        print(f"[OK] Borradas {items_deleted} partidas de pedidos (production_order_items).")

        # 4. Borrar pedidos de barranca
        cur.execute("DELETE FROM production_orders WHERE tenant_id = ?", (TENANT_ID,))
        orders_deleted = cur.rowcount
        print(f"[OK] Borrados {orders_deleted} pedidos de producción (production_orders).")

        # 5. Borrar piochas/mermas de pedidos de barranca
        cur.execute("DELETE FROM production_piochas WHERE tenant_id = ?", (TENANT_ID,))
        piochas_deleted = cur.rowcount
        print(f"[OK] Borradas {piochas_deleted} piochas/defectos (production_piochas).")

        # 6. Borrar avances por departamento de pedidos de barranca
        cur.execute("DELETE FROM production_department_progress WHERE tenant_id = ?", (TENANT_ID,))
        prog_deleted = cur.rowcount
        print(f"[OK] Borrados {prog_deleted} avances de departamento (production_department_progress).")

        # 7. Restablecer estatus de programaciones semanales a 'open'
        try:
            cur.execute("UPDATE production_schedules SET status = 'open' WHERE tenant_id = ?", (TENANT_ID,))
            print(f"[OK] Restablecidas {cur.rowcount} programaciones semanales a estatus 'open'.")
        except Exception:
            pass

        # 8. Limpiar elementos de asignación de pedidos en sync_queue
        try:
            cur.execute("""
                DELETE FROM sync_queue 
                WHERE tenant_id = ? 
                  AND (entity_type LIKE 'production:schedules:assignOrders' 
                       OR entity_type LIKE 'production:orders:%')
            """, (TENANT_ID,))
            print(f"[OK] Limpiados {cur.rowcount} eventos de cola de sincronización de pedidos.")
        except Exception:
            pass

        conn.commit()
        print("\n[SUCCESS] Transacción confirmada exitosamente (COMMIT).")
    except Exception as e:
        conn.rollback()
        print(f"\n[ERROR] Falló la transacción, se realizó ROLLBACK: {e}")
        conn.close()
        continue

    # Verificaciones posteriores
    orders_after = get_stat('production_orders', TENANT_ID)
    items_after = get_stat('production_order_items', TENANT_ID)
    cards_after = get_stat('production_cards', TENANT_ID)
    wo_after = get_stat('production_work_orders', TENANT_ID)
    piochas_after = get_stat('production_piochas', TENANT_ID)
    prog_after = get_stat('production_department_progress', TENANT_ID)

    eskin_orders_after = get_stat('production_orders', OTHER_TENANT)
    eskin_items_after = get_stat('production_order_items', OTHER_TENANT)
    barranca_products_after = get_stat('products', TENANT_ID)
    barranca_invoices_after = get_stat('production_supplier_invoices', TENANT_ID)

    print("\nVERIFICACIÓN FINAL:")
    assert orders_after == 0, f"Error: Quedaron {orders_after} pedidos de barranca"
    assert items_after == 0, f"Error: Quedaron {items_after} partidas de barranca"
    assert cards_after == 0, f"Error: Quedaron {cards_after} tarjetas de barranca"
    assert wo_after == 0, f"Error: Quedaron {wo_after} órdenes de trabajo de barranca"
    assert piochas_after == 0, f"Error: Quedaron {piochas_after} piochas de barranca"
    assert prog_after == 0, f"Error: Quedaron {prog_after} avances de barranca"
    print("  -> Barranca pedidos y tablas relacionadas: 0 (LIMPIO)")

    assert eskin_orders_after == eskin_orders_before, "Error: Se alteraron pedidos de eskinboots!"
    assert eskin_items_after == eskin_items_before, "Error: Se alteraron partidas de eskinboots!"
    assert barranca_products_after == barranca_products_before, "Error: Se alteró el catálogo de barranca!"
    assert barranca_invoices_after == barranca_invoices_before, "Error: Se alteraron facturas de barranca!"
    print(f"  -> EskinBoots pedidos intactos: {eskin_orders_after}")
    print(f"  -> EskinBoots partidas intactas: {eskin_items_after}")
    print(f"  -> Barranca productos intactos: {barranca_products_after}")
    print(f"  -> Barranca facturas intactas: {barranca_invoices_after}")

    # Checkpoint WAL y compactar
    try:
        cur.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        cur.execute("VACUUM;")
        print("[+] Checkpoint WAL y VACUUM completados.")
    except Exception as e:
        print(f"[!] Aviso checkpoint/vacuum: {e}")

    conn.close()

print("\n=== PROCESO COMPLETADO SATISFACTORIAMENTE ===")
