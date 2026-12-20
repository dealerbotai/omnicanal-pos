import React, { useEffect, useMemo, useState } from 'react'
import { Printer, X, Wallet, Users, Clock, FileText } from 'lucide-react'
import type { ProductionSupplierInvoiceRow, CompanyDynamicConfig } from '@shared/types/pos-api'

interface SupplierPayablesPrintSheetProps {
  tenantId: string
  rows: ProductionSupplierInvoiceRow[]
  subtitle?: string
  onClose: () => void
}

interface SupplierStatement {
  key: string
  label: string
  rows: ProductionSupplierInvoiceRow[]
  count: number
  pendingCount: number
  cargos: number
  abonado: number
  saldo: number
  paidPct: number
  maxPendingAgeDays: number
}

function fmtMoney(n: number): string {
  return '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function normalizeSupplierKey(name?: string | null): string {
  return String(name || '').trim().replace(/\s+/g, ' ').toUpperCase() || 'SIN PROVEEDOR'
}

function formatSupplierDisplay(name?: string | null): string {
  return String(name || '').trim().replace(/\s+/g, ' ') || 'Sin proveedor'
}

function getInvoiceAgeDays(invoiceDate?: string | null, todayMs = Date.now()): number | null {
  const raw = String(invoiceDate || '').trim()
  if (!raw) return null
  let parsedMs = NaN
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    parsedMs = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime()
  } else {
    const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/)
    if (dmy) {
      const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3])
      parsedMs = new Date(year, Number(dmy[2]) - 1, Number(dmy[1])).getTime()
    } else {
      parsedMs = Date.parse(raw)
    }
  }
  if (!Number.isFinite(parsedMs)) return null
  const diff = Math.floor((todayMs - parsedMs) / 86400000)
  return diff >= 0 ? diff : 0
}

function buildStatements(list: ProductionSupplierInvoiceRow[], todayMs: number): SupplierStatement[] {
  const buckets = new Map<string, { label: string; rows: ProductionSupplierInvoiceRow[] }>()
  for (const row of list) {
    const key = normalizeSupplierKey(row.supplierName)
    const existing = buckets.get(key)
    if (existing) {
      existing.rows.push(row)
    } else {
      buckets.set(key, { label: formatSupplierDisplay(row.supplierName), rows: [row] })
    }
  }

  const statements: SupplierStatement[] = []
  for (const [key, bucket] of buckets.entries()) {
    let pendingCount = 0
    let cargos = 0
    let abonado = 0
    let saldo = 0
    let maxPendingAgeDays = 0

    for (const item of bucket.rows) {
      const itemCargos = Number(item.totalAmount || 0)
      const itemAbonado = Number(item.paidAmount || 0)
      const itemSaldo = Number(item.balanceDue ?? (itemCargos - itemAbonado))
      cargos += itemCargos
      abonado += itemAbonado
      saldo += itemSaldo
      if (itemSaldo > 0.005) {
        pendingCount += 1
        const age = getInvoiceAgeDays(item.invoiceDate, todayMs) ?? 0
        if (age > maxPendingAgeDays) maxPendingAgeDays = age
      }
    }

    statements.push({
      key,
      label: bucket.label,
      rows: bucket.rows.slice().sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate)),
      count: bucket.rows.length,
      pendingCount,
      cargos,
      abonado,
      saldo,
      paidPct: cargos > 0 ? Math.min(100, Math.max(0, (abonado / cargos) * 100)) : 100,
      maxPendingAgeDays
    })
  }

  statements.sort((a, b) => {
    if (Math.abs(b.saldo - a.saldo) > 0.005) return b.saldo - a.saldo
    if (Math.abs(b.cargos - a.cargos) > 0.005) return b.cargos - a.cargos
    return a.label.localeCompare(b.label)
  })

  return statements
}

export function SupplierPayablesPrintSheet({
  tenantId,
  rows,
  subtitle,
  onClose
}: SupplierPayablesPrintSheetProps) {
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)
  const [includeDetail, setIncludeDetail] = useState(true)

  useEffect(() => {
    window.posApi?.system
      ?.getCompanyConfig?.({ tenantId })
      .then((cfg) => {
        if (cfg) setCompanyCfg(cfg)
      })
      .catch((err) => console.error('Error loading companyConfig for supplier payables print:', err))
  }, [tenantId])

  const todayMs = useMemo(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  }, [])

  const statements = useMemo(() => buildStatements(rows, todayMs), [rows, todayMs])

  const totals = useMemo(() => {
    let cargos = 0
    let abonado = 0
    let saldo = 0
    let pendingCount = 0
    for (const r of rows) {
      const c = Number(r.totalAmount || 0)
      const a = Number(r.paidAmount || 0)
      const s = Number(r.balanceDue ?? (c - a))
      cargos += c
      abonado += a
      saldo += s
      if (s > 0.005) pendingCount += 1
    }
    const withDebt = statements.filter((st) => st.saldo > 0.005).length
    return { cargos, abonado, saldo, pendingCount, withDebt, suppliers: statements.length }
  }, [rows, statements])

  const generatedAt = useMemo(
    () =>
      new Date().toLocaleString('es-MX', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }),
    []
  )

  function handlePrint() {
    window.print()
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 md:p-6">
      <style>{`
        @media print {
          @page {
            size: letter portrait;
            margin: 9mm;
          }
          body * {
            visibility: hidden !important;
          }
          .supplier-saldos-print, .supplier-saldos-print * {
            visibility: visible !important;
          }
          .supplier-saldos-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .supplier-saldos-no-print {
            display: none !important;
          }
          .supplier-saldos-table {
            page-break-inside: auto;
          }
          .supplier-saldos-tr {
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .supplier-saldos-block {
            page-break-inside: avoid;
            break-inside: avoid;
            margin-bottom: 14px !important;
          }
        }
      `}</style>

      {/* Barra de herramientas (no se imprime) */}
      <div className="supplier-saldos-no-print max-w-5xl mx-auto mb-4 bg-slate-900 text-white border border-slate-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <Wallet size={22} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>Estado de Cuentas por Pagar por Proveedor</span>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-xs font-mono">
                {totals.suppliers} proveedores · {rows.length} comprobantes
              </span>
            </h3>
            <p className="text-xs text-slate-300">
              Reporte de saldos (cargos, abonado y saldo pendiente) agrupado por proveedor.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeDetail}
              onChange={(e) => setIncludeDetail(e.target.checked)}
              className="accent-amber-500"
            />
            <span>Incluir detalle de comprobantes</span>
          </label>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors cursor-pointer shadow-md"
          >
            <Printer size={15} />
            <span>Imprimir Saldos</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 transition-colors cursor-pointer"
          >
            <X size={15} />
            <span>Cerrar</span>
          </button>
        </div>
      </div>

      {/* Contenedor imprimible */}
      <div className="supplier-saldos-print max-w-5xl mx-auto bg-white text-black p-6 rounded-lg shadow-xl border border-slate-300 font-sans text-xs">
        {/* Encabezado corporativo */}
        <div className="border-b-2 border-black pb-3 mb-4 flex flex-wrap justify-between items-start gap-4">
          <div className="flex items-center gap-3.5">
            {companyCfg?.logoDataUrl && (
              <img
                src={companyCfg.logoDataUrl}
                alt={companyCfg.companyName || 'Logo'}
                className="h-14 w-auto max-w-[130px] object-contain border border-slate-300 p-0.5 rounded"
              />
            )}
            <div>
              <div className="text-[10px] uppercase font-black tracking-widest text-slate-800">
                {companyCfg?.legalName || companyCfg?.companyName || 'OMNICANAL ERP & POS'}
                {companyCfg?.taxId ? ` · RFC: ${companyCfg.taxId}` : ''}
              </div>
              <h1 className="text-lg font-black uppercase text-slate-900 tracking-tight leading-tight">
                Estado de Cuentas por Pagar
              </h1>
              <div className="text-[10px] text-slate-600 font-medium">
                {companyCfg?.letterheadHeader ||
                  [companyCfg?.addressLine1, companyCfg?.cityState].filter(Boolean).join(' · ') ||
                  'SALDOS POR PROVEEDOR'}
                {companyCfg?.phonePrimary ? ` · Tel. ${companyCfg.phonePrimary}` : ''}
              </div>
            </div>
          </div>

          <div className="text-right text-[10px] text-slate-600">
            <div className="inline-block border-2 border-black bg-slate-100 px-3 py-1.5 text-center rounded">
              <div className="text-[9px] font-bold text-slate-600 uppercase">Saldo Neto por Pagar</div>
              <div className="text-sm font-black font-mono text-slate-900">{fmtMoney(totals.saldo)}</div>
            </div>
            <div className="mt-1.5 font-mono">Generado: {generatedAt}</div>
            {subtitle && <div className="mt-0.5">Filtro: {subtitle}</div>}
          </div>
        </div>

        {/* Banda de totales */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4 text-center">
          <div className="border border-slate-400 rounded p-1.5">
            <div className="text-[9px] uppercase font-bold text-slate-500">Proveedores</div>
            <div className="font-mono font-black text-sm">{totals.suppliers}</div>
            <div className="text-[9px] text-slate-500">{totals.withDebt} con adeudo</div>
          </div>
          <div className="border border-slate-400 rounded p-1.5">
            <div className="text-[9px] uppercase font-bold text-slate-500">Comprobantes</div>
            <div className="font-mono font-black text-sm">{rows.length}</div>
            <div className="text-[9px] text-slate-500">{totals.pendingCount} pendientes</div>
          </div>
          <div className="border border-slate-400 rounded p-1.5">
            <div className="text-[9px] uppercase font-bold text-slate-500">Cargos</div>
            <div className="font-mono font-black text-sm">{fmtMoney(totals.cargos)}</div>
            <div className="text-[9px] text-slate-500">Total facturado</div>
          </div>
          <div className="border border-slate-400 rounded p-1.5">
            <div className="text-[9px] uppercase font-bold text-slate-500">Abonado</div>
            <div className="font-mono font-black text-sm text-emerald-700">{fmtMoney(totals.abonado)}</div>
            <div className="text-[9px] text-slate-500">
              {totals.cargos > 0 ? ((totals.abonado / totals.cargos) * 100).toFixed(1) : '0'}% liquidado
            </div>
          </div>
          <div className="border-2 border-black bg-slate-100 rounded p-1.5">
            <div className="text-[9px] uppercase font-bold text-slate-600">Saldo Neto</div>
            <div className="font-mono font-black text-sm text-amber-700">{fmtMoney(totals.saldo)}</div>
            <div className="text-[9px] text-slate-600">Por pagar</div>
          </div>
        </div>

        {/* Resumen por proveedor */}
        <div className="supplier-saldos-block mb-5">
          <div className="bg-slate-800 text-white px-3 py-1 font-bold text-xs uppercase tracking-wide flex items-center gap-2">
            <Users size={13} />
            <span>Resumen de Saldos por Proveedor</span>
          </div>
          <div className="overflow-x-auto border border-black border-t-0">
            <table className="supplier-saldos-table w-full border-collapse text-[10px]">
              <thead>
                <tr className="bg-slate-200 text-black border-b border-black font-bold">
                  <th className="border-r border-black p-1 text-center w-7">#</th>
                  <th className="border-r border-black p-1 text-left">Proveedor</th>
                  <th className="border-r border-black p-1 text-center w-14">Comp.</th>
                  <th className="border-r border-black p-1 text-center w-14">Pend.</th>
                  <th className="border-r border-black p-1 text-center w-12">Máx.</th>
                  <th className="border-r border-black p-1 text-right w-24">Cargos</th>
                  <th className="border-r border-black p-1 text-right w-24">Abonado</th>
                  <th className="border-r border-black p-1 text-right w-12">% Pag.</th>
                  <th className="p-1 text-right w-24">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {statements.map((st, idx) => (
                  <tr key={st.key} className="supplier-saldos-tr border-b border-slate-300 leading-tight">
                    <td className="border-r border-slate-300 p-1 text-center font-mono text-slate-500">{idx + 1}</td>
                    <td className="border-r border-slate-300 p-1 font-semibold text-slate-900">{st.label}</td>
                    <td className="border-r border-slate-300 p-1 text-center font-mono">{st.count}</td>
                    <td className="border-r border-slate-300 p-1 text-center font-mono">{st.pendingCount}</td>
                    <td className="border-r border-slate-300 p-1 text-center font-mono">
                      {st.maxPendingAgeDays > 0 ? `${st.maxPendingAgeDays}d` : '—'}
                    </td>
                    <td className="border-r border-slate-300 p-1 text-right font-mono">{fmtMoney(st.cargos)}</td>
                    <td className="border-r border-slate-300 p-1 text-right font-mono text-emerald-700">
                      {fmtMoney(st.abonado)}
                    </td>
                    <td className="border-r border-slate-300 p-1 text-center font-mono">{st.paidPct.toFixed(0)}%</td>
                    <td
                      className={`p-1 text-right font-mono font-bold ${
                        st.saldo > 0.005 ? 'text-amber-700' : st.saldo < -0.005 ? 'text-sky-700' : 'text-emerald-700'
                      }`}
                    >
                      {fmtMoney(st.saldo)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-200 text-black border-t-2 border-black font-black">
                  <td colSpan={5} className="border-r border-black p-1 text-right uppercase tracking-wider text-[9px]">
                    Totales generales ({totals.suppliers} proveedores / {rows.length} comp.):
                  </td>
                  <td className="border-r border-black p-1 text-right font-mono">{fmtMoney(totals.cargos)}</td>
                  <td className="border-r border-black p-1 text-right font-mono text-emerald-700">{fmtMoney(totals.abonado)}</td>
                  <td className="border-r border-black p-1 text-center font-mono">
                    {totals.cargos > 0 ? ((totals.abonado / totals.cargos) * 100).toFixed(0) : '0'}%
                  </td>
                  <td className="p-1 text-right font-mono text-amber-700 text-xs">{fmtMoney(totals.saldo)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Detalle opcional por proveedor */}
        {includeDetail && (
          <div className="space-y-4">
            <div className="bg-slate-800 text-white px-3 py-1 font-bold text-xs uppercase tracking-wide flex items-center gap-2">
              <FileText size={13} />
              <span>Detalle de Comprobantes por Proveedor</span>
            </div>
            {statements.map((st) => (
              <div key={`det-${st.key}`} className="supplier-saldos-block">
                <div className="bg-slate-100 border border-black px-2.5 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                  <span className="text-slate-900">{st.label}</span>
                  <span className="font-mono text-slate-600">
                    {st.count} comp. · Cargos: {fmtMoney(st.cargos)} · Abonado: {fmtMoney(st.abonado)} ·{' '}
                    <span className={st.saldo > 0.005 ? 'text-amber-700' : 'text-emerald-700'}>
                      Saldo: {fmtMoney(st.saldo)}
                    </span>
                    {st.maxPendingAgeDays > 0 && (
                      <span className="ml-2 inline-flex items-center gap-0.5 text-rose-700">
                        <Clock size={10} /> {st.maxPendingAgeDays}d máx.
                      </span>
                    )}
                  </span>
                </div>
                <div className="overflow-x-auto border border-black border-t-0">
                  <table className="supplier-saldos-table w-full border-collapse text-[9.5px]">
                    <thead>
                      <tr className="bg-slate-200 text-black border-b border-black font-bold">
                        <th className="border-r border-black p-1 text-center w-6">#</th>
                        <th className="border-r border-black p-1 text-center w-16">Fecha</th>
                        <th className="border-r border-black p-1 text-center w-14">Tipo</th>
                        <th className="border-r border-black p-1 text-center w-20">Folio</th>
                        <th className="border-r border-black p-1 text-left">Material / Insumo</th>
                        <th className="border-r border-black p-1 text-right w-20">Cargos</th>
                        <th className="border-r border-black p-1 text-right w-20">Abonado</th>
                        <th className="p-1 text-right w-20">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {st.rows.map((r, i) => {
                        const saldo = Number(r.balanceDue ?? (Number(r.totalAmount || 0) - Number(r.paidAmount || 0)))
                        return (
                          <tr key={r.id} className="supplier-saldos-tr border-b border-slate-300 leading-tight">
                            <td className="border-r border-slate-300 p-1 text-center font-mono text-slate-500">{i + 1}</td>
                            <td className="border-r border-slate-300 p-1 text-center font-mono">{r.invoiceDate}</td>
                            <td className="border-r border-slate-300 p-1 text-center">{r.method}</td>
                            <td className="border-r border-slate-300 p-1 text-center font-mono">{r.folio || '—'}</td>
                            <td className="border-r border-slate-300 p-1">{r.description}</td>
                            <td className="border-r border-slate-300 p-1 text-right font-mono">{fmtMoney(Number(r.totalAmount || 0))}</td>
                            <td className="border-r border-slate-300 p-1 text-right font-mono text-emerald-700">
                              {fmtMoney(Number(r.paidAmount || 0))}
                            </td>
                            <td
                              className={`p-1 text-right font-mono font-bold ${
                                saldo > 0.005 ? 'text-amber-700' : saldo < -0.005 ? 'text-sky-700' : 'text-emerald-700'
                              }`}
                            >
                              {fmtMoney(saldo)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 text-black border-t-2 border-black font-bold">
                        <td colSpan={5} className="border-r border-black p-1 text-right uppercase tracking-wider text-[8.5px]">
                          Subtotal {st.label}:
                        </td>
                        <td className="border-r border-black p-1 text-right font-mono">{fmtMoney(st.cargos)}</td>
                        <td className="border-r border-black p-1 text-right font-mono text-emerald-700">{fmtMoney(st.abonado)}</td>
                        <td className="p-1 text-right font-mono text-amber-700">{fmtMoney(st.saldo)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Gran total y firmas */}
        <div className="mt-6 pt-3 border-t-2 border-black flex flex-wrap justify-between items-end gap-6">
          <div className="flex gap-8 text-[10px]">
            <div>
              <div className="border-b border-black w-40 pb-0.5 text-center font-semibold text-slate-800">&nbsp;</div>
              <div className="text-[9px] text-center text-slate-600 uppercase pt-1">Elaboró (CxP)</div>
            </div>
            <div>
              <div className="border-b border-black w-40 pb-0.5 text-center font-semibold text-slate-800">&nbsp;</div>
              <div className="text-[9px] text-center text-slate-600 uppercase pt-1">Autorizó (Gerencia)</div>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] uppercase font-bold text-slate-600 mr-2">Gran Total Saldo:</span>
            <span className="font-mono font-black text-sm text-slate-950 px-2 py-0.5 bg-slate-200 border border-black rounded">
              {fmtMoney(totals.saldo)}
            </span>
          </div>
        </div>

        <div className="mt-2 text-[8px] text-slate-500 text-center">
          {companyCfg?.letterheadFooter || 'Documento interno · Estado de cuenta de proveedores generado por Omnicanal ERP & POS'}
        </div>
      </div>
    </div>
  )
}
