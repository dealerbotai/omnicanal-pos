import argparse
import collections
import decimal
import os
import sqlite3
import sys

DECIMAL_TWO = decimal.Decimal("0.01")


def round2(value):
    return float(decimal.Decimal(str(value or 0)).quantize(DECIMAL_TWO, rounding=decimal.ROUND_HALF_UP))


def supplier_key(value):
    return " ".join(str(value or "").split()).upper()


def calculate(rows):
    grouped = collections.defaultdict(list)
    for row in rows:
        grouped[(row["tenant_id"], supplier_key(row["supplier_name"]))].append(row)

    result = {}
    for group_rows in grouped.values():
        ordered = sorted(group_rows, key=lambda row: (
            str(row["invoice_date"] or ""),
            str(row["entry_num"] or ""),
            str(row["id"] or "")
        ))
        lots = collections.deque()
        for row in ordered:
            raw = round2(round2(row["total_amount"]) - round2(row["paid_amount"]))
            used = 0.0
            while raw - used > 0.005 and lots:
                lot = lots[0]
                take = min(lot["amount"], raw - used)
                lot["amount"] = round2(lot["amount"] - take)
                used = round2(used + take)
                result[lot["id"]] = round2(result[lot["id"]] + take)
                if lot["amount"] <= 0.005:
                    lots.popleft()
            net = round2(raw - used)
            result[row["id"]] = net
            if net < -0.005:
                lots.append({"id": row["id"], "amount": round2(-net)})
    return result


def status_for(net):
    if abs(net) < 0.005:
        return "pagado"
    if net > 0:
        return "pendiente"
    return "saldo_a_favor"


def main():
    appdata = os.environ.get("APPDATA", os.path.join(os.path.expanduser("~"), "AppData", "Roaming"))
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default=os.path.join(appdata, "eskinboots-pos", "pos.db"))
    parser.add_argument("--tenant", default="")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row
    sql = "SELECT id, tenant_id, supplier_name, invoice_date, entry_num, total_amount, paid_amount, balance_due, status FROM production_supplier_invoices"
    params = []
    if args.tenant:
        sql += " WHERE tenant_id = ?"
        params.append(args.tenant)
    rows = conn.execute(sql, params).fetchall()
    netted = calculate(rows)

    charges = sum(round2(row["total_amount"]) for row in rows)
    payments = sum(round2(row["paid_amount"]) for row in rows)
    change_count = 0
    supplier_totals = collections.defaultdict(float)
    for row in rows:
        net = netted.get(row["id"], round2(round2(row["total_amount"]) - round2(row["paid_amount"])))
        status = status_for(net)
        supplier_totals[(row["tenant_id"], supplier_key(row["supplier_name"]))] += net
        stored_balance = row["balance_due"]
        stored_balance = round2(stored_balance) if stored_balance is not None else None
        if stored_balance != net or str(row["status"] or "").strip() != status:
            change_count += 1

    positive = sum(value for value in supplier_totals.values() if value > 0.005)
    negative = sum(value for value in supplier_totals.values() if value < -0.005)
    cercos = [(row["id"], netted.get(row["id"])) for row in rows if supplier_key(row["supplier_name"]) == "CERCOS LARA"]
    print("Movimientos: " + str(len(rows)))
    print("Cargos: " + str(round2(charges)))
    print("Abonos: " + str(round2(payments)))
    print("Saldo neto: " + str(round2(charges - payments)))
    print("Suma balances neteados: " + str(round2(sum(netted.values()))))
    print("Pendiente por proveedor: " + str(round2(positive)))
    print("Saldo a favor por proveedor: " + str(round2(negative)))
    print("Proveedores pendientes: " + str(sum(1 for value in supplier_totals.values() if value > 0.005)))
    print("Movimientos a corregir: " + str(change_count))
    print("Cercos Lara: " + str(cercos))

    if args.apply and change_count:
        transaction = []
        for row in rows:
            net = netted.get(row["id"], round2(round2(row["total_amount"]) - round2(row["paid_amount"])))
            status = status_for(net)
            stored_balance = row["balance_due"]
            stored_balance = round2(stored_balance) if stored_balance is not None else None
            if stored_balance != net or str(row["status"] or "").strip() != status:
                transaction.append((net, status, row["id"], row["tenant_id"]))
        conn.executemany(
            "UPDATE production_supplier_invoices SET balance_due = ?, status = ?, updated_at = datetime('now','utc') WHERE id = ? AND tenant_id = ?",
            transaction
        )
        conn.commit()
        print("Aplicados: " + str(len(transaction)))
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
