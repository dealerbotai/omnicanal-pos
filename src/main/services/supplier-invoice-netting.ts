const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

export type SupplierInvoiceNetStatus = 'pagado' | 'pendiente' | 'saldo_a_favor'

export interface SupplierInvoiceNetInput {
  id: string
  tenantId?: string | null
  supplierName?: string | null
  invoiceDate?: string | null
  entryNum?: string | number | null
  totalAmount: number
  paidAmount: number
}

export interface SupplierInvoiceNetResult {
  balanceDue: number
  status: SupplierInvoiceNetStatus
}

function supplierKey(value?: string | null): string {
  return String(value || '').trim().replace(/\s+/g, ' ').toUpperCase()
}

export function statusFromBalance(balanceDue: number): SupplierInvoiceNetStatus {
  const value = round2(balanceDue)
  if (Math.abs(value) < 0.005) return 'pagado'
  if (value > 0) return 'pendiente'
  return 'saldo_a_favor'
}

export function calculateSupplierInvoiceNet(rows: SupplierInvoiceNetInput[]): Map<string, SupplierInvoiceNetResult> {
  const grouped = new Map<string, SupplierInvoiceNetInput[]>()
  for (const row of rows) {
    const key = `${row.tenantId || ''}::${supplierKey(row.supplierName)}`
    const list = grouped.get(key) || []
    list.push(row)
    grouped.set(key, list)
  }

  const output = new Map<string, SupplierInvoiceNetResult>()
  for (const list of grouped.values()) {
    const ordered = [...list].sort((a, b) => {
      const dateCompare = String(a.invoiceDate || '').localeCompare(String(b.invoiceDate || ''))
      if (dateCompare !== 0) return dateCompare
      const entryCompare = String(a.entryNum || '').localeCompare(String(b.entryNum || ''))
      if (entryCompare !== 0) return entryCompare
      return String(a.id || '').localeCompare(String(b.id || ''))
    })

    const netByRow = new Map<string, number>()
    const creditLots: Array<{ id: string; amount: number }> = []

    for (const row of ordered) {
      const raw = round2(round2(row.totalAmount) - round2(row.paidAmount))
      let used = 0
      while (raw - used > 0.005 && creditLots.length > 0) {
        const lot = creditLots[0]
        const take = Math.min(lot.amount, round2(raw - used))
        lot.amount = round2(lot.amount - take)
        used = round2(used + take)
        netByRow.set(lot.id, round2((netByRow.get(lot.id) || 0) + take))
        if (lot.amount <= 0.005) creditLots.shift()
      }
      const net = round2(raw - used)
      netByRow.set(row.id, net)
      if (net < -0.005) {
        creditLots.push({ id: row.id, amount: round2(-net) })
      }
    }

    for (const [id, balanceDue] of netByRow.entries()) {
      output.set(id, { balanceDue, status: statusFromBalance(balanceDue) })
    }
  }

  return output
}
