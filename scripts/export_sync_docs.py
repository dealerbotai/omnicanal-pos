import argparse
import datetime
import hashlib
import json
import os
import sqlite3
import sys

SYNC_TABLES = [
    "warehouses", "users", "products", "product_variants", "inventory",
    "customers", "suppliers", "purchase_orders", "purchase_order_items",
    "pos_sessions", "sales", "sale_items", "sale_payments", "stock_transfers",
    "transfer_items", "sales_channels", "label_templates", "laundry_machines",
    "laundry_services_catalog", "laundry_supplies", "laundry_rentals",
    "laundry_orders", "laundry_order_items", "laundry_supply_sales",
    "laundry_supply_sale_items", "production_schedules", "production_orders",
    "production_order_items", "production_work_orders", "production_cards",
    "production_material_suppliers", "production_materials",
    "production_material_purchases", "production_material_purchase_items",
    "production_material_dispatches", "production_material_dispatch_items",
    "biometric_devices", "biometric_profiles", "biometric_logs",
    "hr_departments", "hr_employees", "hr_incidents", "hr_payrolls",
    "tannery_chemicals", "tannery_recipes", "tannery_recipe_items",
    "tannery_batches", "tannery_batch_consumptions", "tannery_outputs",
    "product_technical_sheets", "production_supplier_invoices",
    "production_piecework_rates", "production_piecework_logs",
    "production_department_progress", "production_piochas", "system_audit_logs"
]


def doc_id_to_uuid(doc_id):
    h = hashlib.sha1(("omnicanal-v1:" + doc_id).encode("utf-8")).hexdigest()
    return "-".join([h[0:8], h[8:12], "5" + h[13:16], "8" + h[17:20], h[20:32]])


def iso_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def compact(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def jsify(value):
    if isinstance(value, float):
        if value.is_integer() and abs(value) < 1e21:
            return int(value)
        return value
    if isinstance(value, dict):
        return {key: jsify(item) for key, item in value.items()}
    if isinstance(value, list):
        return [jsify(item) for item in value]
    return value


def normalize_row(table_name, row, main_wh_id):
    copy = dict(row)
    if "tenant_id" in copy:
        copy["tenant_id"] = "__TENANT__"
    if table_name == "warehouses" and copy.get("code") == "main":
        copy["id"] = "__WH_MAIN__"
    for key in ("warehouse_id", "from_warehouse_id", "to_warehouse_id"):
        if key in copy and (copy[key] == main_wh_id or copy[key] == "main"):
            copy[key] = "__WH_MAIN__"
    return jsify(copy)


def js_sort_key(value):
    key = []
    for char in str(value):
        if char == "_":
            key.append((0, ""))
        elif char in "-./ ":
            key.append((1, ""))
        elif char.isdigit():
            key.append((2, char))
        elif char.isalpha():
            key.append((3, char.lower(), 0 if char.islower() else 1))
        else:
            key.append((0, char))
    return key


def table_hash(rows, tombstones):
    sorted_rows = sorted(rows, key=lambda item: js_sort_key(item.get("id")))
    sorted_tombs = sorted(tombstones, key=lambda item: js_sort_key(item.get("id")))
    return hashlib.sha1(compact({"r": sorted_rows, "t": sorted_tombs}).encode("utf-8")).hexdigest()


def fetch_rows(conn, table_name, tenant_id):
    try:
        cur = conn.execute('SELECT * FROM "' + table_name + '" WHERE tenant_id = ?', (tenant_id,))
    except sqlite3.Error:
        return []
    columns = [item[0] for item in cur.description]
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def fetch_tombstones(conn, tenant_id, table_name):
    cur = conn.execute(
        "SELECT record_id as id, deleted_at as deletedAt FROM sync_tombstones WHERE tenant_id = ? AND table_name = ?",
        (tenant_id, table_name)
    )
    columns = [item[0] for item in cur.description]
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def make_doc(doc_id, payload, orden, now):
    uuid = doc_id_to_uuid(doc_id)
    return {
        "id": uuid,
        "doc_id": doc_id,
        "mensaje": compact({"__omnicanal_id": doc_id, "data": payload}),
        "activo": 0,
        "orden": orden,
        "created_at": now,
        "updated_at": now
    }


def build_tenant_docs(conn, tenant, now):
    tenant_id = tenant["id"]
    license_row = conn.execute(
        "SELECT * FROM licenses WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1",
        (tenant_id,)
    ).fetchone()
    license_dict = dict(license_row) if license_row else {}
    raw_key = tenant.get("license_key") or license_dict.get("license_key") or tenant_id
    cloud_key = str(raw_key).strip().upper()
    main_wh = conn.execute(
        "SELECT id FROM warehouses WHERE tenant_id = ? AND code = 'main' LIMIT 1",
        (tenant_id,)
    ).fetchone()
    main_wh_id = main_wh[0] if main_wh else ("main" if tenant_id == "eskinboots" else tenant_id + "-wh-main")

    docs = {}
    table_hashes = {}
    total_rows = 0

    for table_name in SYNC_TABLES:
        raw_rows = fetch_rows(conn, table_name, tenant_id)
        tombstones = fetch_tombstones(conn, tenant_id, table_name)
        if not raw_rows and not tombstones:
            continue
        normalized = [normalize_row(table_name, row, main_wh_id) for row in raw_rows]
        tombstones = jsify(tombstones)
        doc_id = "omnicanal:lic:" + cloud_key + ":tbl:" + table_name
        payload = {
            "licenseKey": cloud_key,
            "tableName": table_name,
            "updatedAt": now,
            "rows": normalized,
            "tombstones": tombstones
        }
        docs[doc_id_to_uuid(doc_id)] = make_doc(doc_id, payload, -9999, now)
        table_hashes[table_name] = table_hash(normalized, tombstones)
        total_rows += len(normalized)

    if not docs:
        return {}, 0

    meta_doc_id = "omnicanal:lic:" + cloud_key + ":meta"
    meta_payload = {
        "licenseKey": cloud_key,
        "canonicalTenantId": tenant_id,
        "updatedAt": now,
        "tenant": {
            "id": tenant.get("id"),
            "slug": tenant.get("slug"),
            "name": tenant.get("name"),
            "is_active": tenant.get("is_active"),
            "plan": tenant.get("plan"),
            "license_key": cloud_key,
            "license_status": tenant.get("license_status"),
            "license_expires_at": tenant.get("license_expires_at"),
            "allowed_modules": tenant.get("allowed_modules"),
            "max_users": tenant.get("max_users"),
            "max_warehouses": tenant.get("max_warehouses"),
            "settings": tenant.get("settings")
        },
        "tableHashes": table_hashes
    }
    meta_payload = jsify(meta_payload)
    docs[doc_id_to_uuid(meta_doc_id)] = make_doc(meta_doc_id, meta_payload, -9998, now)
    return docs, total_rows


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    appdata = os.environ.get("APPDATA", os.path.join(os.path.expanduser("~"), "AppData", "Roaming"))
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default=os.path.join(appdata, "eskinboots-pos", "pos.db"))
    parser.add_argument("--out-dir", default=os.path.join(root, "backup"))
    parser.add_argument("--tenants", default="")
    args = parser.parse_args()

    if not os.path.isfile(args.db):
        print("No existe la base de datos: " + args.db)
        return 1

    os.makedirs(args.out_dir, exist_ok=True)
    conn = sqlite3.connect("file:" + args.db.replace("\\", "/") + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    tenants = conn.execute("SELECT * FROM tenants WHERE id <> 'system' ORDER BY id").fetchall()
    selected = [item.strip() for item in args.tenants.split(",") if item.strip()]
    if selected:
        tenants = [tenant for tenant in tenants if tenant["id"] in selected or str(tenant["license_key"] or "").upper() in [item.upper() for item in selected]]

    now = iso_now()
    output = {}
    print("Tenants exportados:")
    for tenant in tenants:
        docs, rows = build_tenant_docs(conn, dict(tenant), now)
        output.update(docs)
        print("  " + tenant["id"] + " -> " + str(len(docs)) + " docs, " + str(rows) + " filas")

    conn.close()
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    out_path = os.path.join(args.out_dir, "docs-local-" + stamp + ".json")
    with open(out_path, "w", encoding="utf-8") as handle:
        json.dump(output, handle, ensure_ascii=False, indent=2)

    print("Archivo: " + out_path)
    print("Total docs: " + str(len(output)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
