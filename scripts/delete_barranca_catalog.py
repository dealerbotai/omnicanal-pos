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

print(f"=== INICIANDO BORRADO DE CATÁLOGO Y VARIANTES DE {TENANT_ID.upper()} ===")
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

    cur.execute("PRAGMA foreign_keys = ON;")

    def get_stat(t_name, tenant):
        try:
            cur.execute(f"SELECT count(*) FROM {t_name} WHERE tenant_id = ?", (tenant,))
            return cur.fetchone()[0]
        except Exception:
            return 0

    prods_before = get_stat('products', TENANT_ID)
    vars_before = get_stat('product_variants', TENANT_ID)

    eskin_prods_before = get_stat('products', OTHER_TENANT)
    eskin_vars_before = get_stat('product_variants', OTHER_TENANT)
    barranca_customers_before = get_stat('customers', TENANT_ID)
    barranca_suppliers_before = get_stat('suppliers', TENANT_ID)
    barranca_invoices_before = get_stat('production_supplier_invoices', TENANT_ID)
    barranca_materials_before = get_stat('production_materials', TENANT_ID)

    print("\nRegistros detectados antes del borrado para BARRANCA:")
    print(f"  - products:         {prods_before}")
    print(f"  - product_variants: {vars_before}")

    print("\nRegistros de control que DEBEN mantenerse intactos:")
    print(f"  - eskinboots products:         {eskin_prods_before}")
    print(f"  - eskinboots product_variants: {eskin_vars_before}")
    print(f"  - barranca customers:          {barranca_customers_before}")
    print(f"  - barranca suppliers:          {barranca_suppliers_before}")
    print(f"  - barranca supplier_invoices:  {barranca_invoices_before}")
    print(f"  - barranca materials:          {barranca_materials_before}")

    try:
        cur.execute("BEGIN TRANSACTION;")

        # 1. Borrar variantes de productos de barranca
        cur.execute("DELETE FROM product_variants WHERE tenant_id = ?", (TENANT_ID,))
        vars_deleted = cur.rowcount
        print(f"\n[OK] Borradas {vars_deleted} variantes (product_variants).")

        # 2. Borrar productos de barranca
        cur.execute("DELETE FROM products WHERE tenant_id = ?", (TENANT_ID,))
        prods_deleted = cur.rowcount
        print(f"[OK] Borrados {prods_deleted} productos (products).")

        # 3. Limpiar sync_queue si hubiera eventos de productos de barranca
        try:
            cur.execute("""
                DELETE FROM sync_queue 
                WHERE tenant_id = ? 
                  AND (entity_type LIKE 'products:%' 
                       OR entity_type LIKE 'catalog:%')
            """, (TENANT_ID,))
            print(f"[OK] Limpiados {cur.rowcount} eventos de sync_queue.")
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
    prods_after = get_stat('products', TENANT_ID)
    vars_after = get_stat('product_variants', TENANT_ID)

    eskin_prods_after = get_stat('products', OTHER_TENANT)
    eskin_vars_after = get_stat('product_variants', OTHER_TENANT)
    barranca_customers_after = get_stat('customers', TENANT_ID)
    barranca_suppliers_after = get_stat('suppliers', TENANT_ID)
    barranca_invoices_after = get_stat('production_supplier_invoices', TENANT_ID)
    barranca_materials_after = get_stat('production_materials', TENANT_ID)

    print("\nVERIFICACIÓN FINAL:")
    assert prods_after == 0, f"Error: Quedaron {prods_after} productos de barranca"
    assert vars_after == 0, f"Error: Quedaron {vars_after} variantes de barranca"
    print("  -> Barranca productos y variantes: 0 (LIMPIO)")

    assert eskin_prods_after == eskin_prods_before, "Error: Se alteraron productos de eskinboots!"
    assert eskin_vars_after == eskin_vars_before, "Error: Se alteraron variantes de eskinboots!"
    assert barranca_customers_after == barranca_customers_before, "Error: Se alteraron clientes de barranca!"
    assert barranca_suppliers_after == barranca_suppliers_before, "Error: Se alteraron proveedores de barranca!"
    assert barranca_invoices_after == barranca_invoices_before, "Error: Se alteraron facturas de barranca!"
    assert barranca_materials_after == barranca_materials_before, "Error: Se alteraron insumos de barranca!"
    print(f"  -> EskinBoots productos intactos: {eskin_prods_after}")
    print(f"  -> EskinBoots variantes intactas: {eskin_vars_after}")
    print(f"  -> Barranca clientes intactos: {barranca_customers_after}")
    print(f"  -> Barranca proveedores intactos: {barranca_suppliers_after}")
    print(f"  -> Barranca facturas intactas: {barranca_invoices_after}")
    print(f"  -> Barranca insumos intactos: {barranca_materials_after}")

    # Checkpoint WAL y compactar
    try:
        cur.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        cur.execute("VACUUM;")
        print("[+] Checkpoint WAL y VACUUM completados.")
    except Exception as e:
        print(f"[!] Aviso checkpoint/vacuum: {e}")

    conn.close()

print("\n=== PROCESO COMPLETADO SATISFACTORIAMENTE ===")
