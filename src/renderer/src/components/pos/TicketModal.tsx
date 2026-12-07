import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { Button, Modal, Spinner } from '../ui'
import { TENANT_ID, money } from '../../lib/helpers'
import { Barcode } from '../Barcode'
import { ean13FromSku } from '../../lib/barcode'
import { PAYMENT_LABELS } from './payment-labels'
import type { CompanyDynamicConfig } from '@shared/types/pos-api'

export type TicketLine = {
  name: string
  qty: number
  priceUnit: number
  lineTotal: number
  sku?: string
  isClearance?: boolean | number
}
export type TicketPayment = { method: string; amount: number; reference?: string | null }
export type TicketSale = {
  saleNumber: string
  soldAt?: string | null
  warehouseCode?: string | null
  items: TicketLine[]
  payments: TicketPayment[]
  subtotal: number
  discountPercent?: number
  discountAmount?: number
  taxAmount: number
  totalAmount: number
  cashReceived?: number | null
  changeAmount?: number | null
  isCredit?: boolean | number
  creditDays?: number
  dueAt?: string | null
  paidAmount?: number
  balanceDue?: number
  customerName?: string | null
  customerCode?: string | null
  customerTier?: string | null
  status?: string
}

function fmtDateTime(s?: string | null): string {
  if (!s) return new Date().toLocaleString('es-MX', { hour12: false })
  return String(s).slice(0, 16).replace('T', ' ')
}

/**
 * Ticket de venta. El bloque #ticket-print es lo único que se imprime
 * (ver la regla @media print en styles/index.css).
 */
export function TicketModal({
  open,
  onClose,
  sale,
  loading
}: {
  open: boolean
  onClose: () => void
  sale: TicketSale | null
  loading?: boolean
}) {
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)
  const isCreditSale = Boolean(sale?.isCredit) || (Number(sale?.balanceDue) || 0) > 0.009

  useEffect(() => {
    if (!open || !window.posApi.system?.getCompanyConfig) return
    window.posApi.system
      .getCompanyConfig({ tenantId: TENANT_ID })
      .then((cfg) => {
        if (cfg) setCompanyCfg(cfg)
      })
      .catch(() => {})
  }, [open])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Ticket ${sale?.saleNumber ?? ''}`}
      description="Revisa el detalle y envíalo a la impresora térmica."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
          <Button variant="primary" icon={<Printer size={16} />} onClick={() => window.print()} disabled={!sale}>
            Imprimir
          </Button>
        </>
      }
    >
      {loading || !sale ? (
        <Spinner label="Cargando ticket" />
      ) : (
        <div id="ticket-print" className="mx-auto w-[275px] max-w-full bg-white text-black font-mono text-[12px] leading-snug pl-3 pr-6 py-3 box-border overflow-x-hidden">
          <div className="text-center leading-tight space-y-0.5 text-black" style={{ textAlign: 'center', lineHeight: 1.25, color: '#000000' }}>
            {companyCfg?.logoDataUrl ? (
              <img
                src={companyCfg.logoDataUrl}
                alt="Logo"
                style={{ maxHeight: '42px', maxWidth: '160px', margin: '0 auto 4px auto', objectFit: 'contain' }}
              />
            ) : null}
            <p className="text-[13.5px] font-bold" style={{ fontWeight: 'bold', fontSize: '13.5px', color: '#000000' }}>
              {companyCfg?.companyName || 'Eskinboots Calzado'}
            </p>
            {companyCfg?.taxId ? (
              <p className="text-[11px]" style={{ fontSize: '11px', color: '#000000' }}>
                RFC: {companyCfg.taxId}
              </p>
            ) : null}
            {companyCfg?.addressLine1 ? (
              <p className="text-[11px]" style={{ fontSize: '11px', color: '#000000' }}>
                {companyCfg.addressLine1} {companyCfg.cityState ? `· ${companyCfg.cityState}` : ''}
              </p>
            ) : null}
            {companyCfg?.phonePrimary ? (
              <p className="text-[11px]" style={{ fontSize: '11px', textAlign: 'center', color: '#000000' }}>
                <span style={{ color: '#000000', fontWeight: 500 }}>Tel.: {companyCfg.phonePrimary}</span>
              </p>
            ) : null}
            {(companyCfg?.ticketHeaderLines || []).map((line, i) => (
              <p key={i} className="text-[10.5px]" style={{ fontSize: '10.5px', color: '#000000' }}>
                {line}
              </p>
            ))}
          </div>

          <p className="my-1.5 border-t border-dashed border-black" />

          <div className="text-center leading-tight">
            {sale.warehouseCode ? <p className="text-[11px]">Punto de venta {sale.warehouseCode}</p> : null}
            <p className="text-[11px] font-semibold">
              Ticket {sale.saleNumber} · {isCreditSale ? 'CRÉDITO' : 'CONTADO'}
            </p>
            <p className="text-[11px]">{fmtDateTime(sale.soldAt)}</p>
          </div>

          <p className="my-2 border-t border-dashed border-black" />

          <div className="text-[11px] space-y-0.5">
            <div className="flex justify-between gap-2">
              <span>Cliente:</span>
              <span className="font-bold text-right truncate">
                {sale.customerName
                  ? `${sale.customerCode ? `[${sale.customerCode}] ` : ''}${sale.customerName}`
                  : 'PÚBLICO EN GENERAL'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Categoría:</span>
              <span>{sale.customerTier === 'wholesale' ? 'MAYORISTA' : 'PÚBLICO GENERAL'}</span>
            </div>
          </div>

          <p className="my-2 border-t border-dashed border-black" />

          <table className="w-full">
            <tbody>
              {sale.items.map((l, i) => (
                <tr key={i} className="align-top">
                  <td className="pr-1">
                    <span className="block">
                      {l.name}
                      {Boolean(l.isClearance) ? (
                        <span className="ml-1 text-[10px] font-bold tracking-tight text-red-700">
                          [REMATE]
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-[10px]">
                      {l.qty} x {money(l.priceUnit)}
                      {l.sku ? ` · ${l.sku}` : ''}
                    </span>
                  </td>
                  <td className="text-right whitespace-nowrap nums">{money(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="my-2 border-t border-dashed border-black" />

          <div className="space-y-0.5">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="nums">{money(sale.subtotal)}</span>
            </div>
            {(Number(sale.discountAmount) || 0) > 0 ? (
              <div>
                <div className="flex justify-between font-semibold">
                  <span>Descuento ({sale.discountPercent || 0}%)</span>
                  <span className="nums">-{money(Number(sale.discountAmount) || 0)}</span>
                </div>
                {sale.items.some((it) => Boolean(it.isClearance)) ? (
                  <p className="text-[9px] text-gray-600 italic">
                    * Partidas en [REMATE] exentas de descuento adicional.
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="flex justify-between">
              <span>IVA</span>
              <span className="nums">{money(sale.taxAmount)}</span>
            </div>
            <div className="flex justify-between font-bold text-[13px]">
              <span>TOTAL</span>
              <span className="nums">{money(sale.totalAmount)}</span>
            </div>
          </div>

          <p className="my-2 border-t border-dashed border-black" />

          {isCreditSale ? (
            <div className="space-y-0.5 text-[11px]">
              <p className="font-bold text-center uppercase">VENTA A CRÉDITO ({sale.creditDays || 30} DÍAS)</p>
              {sale.dueAt ? (
                <div className="flex justify-between">
                  <span>Fecha vencimiento:</span>
                  <span className="font-bold nums">{String(sale.dueAt).slice(0, 10)}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span>Abonado a cuenta:</span>
                <span className="nums">{money(Number(sale.paidAmount) || 0)}</span>
              </div>
              <div className="flex justify-between font-bold text-[12px]">
                <span>SALDO PENDIENTE:</span>
                <span className="nums">{money(Number(sale.balanceDue) || 0)}</span>
              </div>
              {sale.payments.length > 0 ? (
                <div className="pt-1 border-t border-dotted border-black mt-1">
                  {sale.payments.map((p, i) => (
                    <div key={i} className="flex justify-between text-[10px]">
                      <span>
                        Abono {PAYMENT_LABELS[p.method] || p.method}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </span>
                      <span className="nums">{money(p.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="pt-6 pb-1 text-center">
                <p className="border-t border-black pt-1 text-[10px]">Firma de conformidad del cliente</p>
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              {sale.payments.map((p, i) => (
                <div key={i} className="flex justify-between">
                  <span>
                    {PAYMENT_LABELS[p.method] || p.method}
                    {p.reference ? ` · ${p.reference}` : ''}
                  </span>
                  <span className="nums">{money(p.amount)}</span>
                </div>
              ))}
              {sale.cashReceived && sale.cashReceived > 0 ? (
                <div className="flex justify-between">
                  <span>Recibido</span>
                  <span className="nums">{money(sale.cashReceived)}</span>
                </div>
              ) : null}
              {sale.changeAmount && sale.changeAmount > 0 ? (
                <div className="flex justify-between">
                  <span>Cambio</span>
                  <span className="nums">{money(sale.changeAmount)}</span>
                </div>
              ) : null}
            </div>
          )}

          <p className="my-2 border-t border-dashed border-black" />

          <div className="flex flex-col items-center gap-1">
            <Barcode code={ean13FromSku(sale.saleNumber, '211')} showDigits={false} height={44} />
            <p className="text-[11px]">{sale.saleNumber}</p>
          </div>

          <p className="mt-2 text-center text-[11px]">¡Gracias por su compra!</p>
          <p className="text-center text-[10px]">
            {companyCfg?.ticketFooterNotice || 'Conserve este ticket para cambios y devoluciones.'}
          </p>
        </div>
      )}
    </Modal>
  )
}
