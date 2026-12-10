import { useEffect, useMemo, useState } from 'react'
import {
  Banknote,
  Building2,
  CalendarClock,
  CreditCard,
  Landmark,
  Percent,
  QrCode,
  ShieldCheck,
  UserCheck,
  Users
} from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Modal, Select } from '../ui'
import { money, round2 } from '../../lib/helpers'
import { cn } from '../../lib/cn'

const METHODS = [
  { id: 'cash', label: 'Efectivo', icon: Banknote },
  { id: 'card', label: 'Tarjeta', icon: CreditCard },
  { id: 'transfer', label: 'Transferencia', icon: Landmark },
  { id: 'deposit', label: 'Depósito', icon: Building2 },
  { id: 'codi', label: 'CoDi (QR)', icon: QrCode }
] as const

const QUICK_CASH = [50, 100, 200, 500, 1000]

export type PaymentDraft = { method: string; amount: number; reference?: string | null }

export type PosCustomerOption = {
  id: string
  code: string | null
  name: string
  customerTier: 'general' | 'wholesale'
  discountPercent: number
  creditLimit: number
  creditDays: number
  creditBalance: number
  availableCredit: number
}

export type CheckoutConfirmPayload = {
  payments: PaymentDraft[]
  cashReceived: number
  isCredit: boolean
  creditDays: number
  customerId?: string | null
}

type Row = { enabled: boolean; amount: string; reference: string }

function blankRows(): Record<string, Row> {
  const out: Record<string, Row> = {}
  for (const m of METHODS) out[m.id] = { enabled: m.id === 'cash', amount: '', reference: '' }
  return out
}

function addDaysIso(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + Math.max(1, days))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Cobro en mostrador:
 * - Permite cobrar de Contado (una o varias formas de pago) o Otorgar a Crédito.
 * - En ventas a crédito permite seleccionar el plazo configurado (días),
 *   registrar un abono inicial/enganche opcional y valida el límite de crédito disponible.
 */
export function PaymentModal({
  open,
  subtotal = 0,
  discountPercent = 0,
  discountAmount = 0,
  total,
  customer,
  customers = [],
  creditTerms = [7, 15, 30, 45, 60, 90],
  defaultCreditDays = 30,
  onSelectCustomer,
  onClose,
  onConfirm,
  /** CobroDirecto: si se define, CoDi aparece como forma de pago y al confirmar
   *  con CoDi se genera el QR en lugar de registrar la venta de contado. */
  onCodi,
  submitting,
  error
}: {
  open: boolean
  subtotal?: number
  discountPercent?: number
  discountAmount?: number
  total: number
  customer?: PosCustomerOption | null
  customers?: PosCustomerOption[]
  creditTerms?: number[]
  defaultCreditDays?: number
  onSelectCustomer?: (customerId: string | null) => void
  onClose: () => void
  onConfirm: (payload: CheckoutConfirmPayload) => void
  onCodi?: (payload: { amount: number }) => void
  submitting: boolean
  error: string
}) {
  const [mode, setMode] = useState<'cash_sale' | 'credit_sale'>('cash_sale')
  const [rows, setRows] = useState<Record<string, Row>>(blankRows)
  const [received, setReceived] = useState('')

  // Estado para venta a crédito
  const [creditDays, setCreditDays] = useState<number>(defaultCreditDays)
  const [initialPaymentAmount, setInitialPaymentAmount] = useState<string>('0')
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<string>('cash')
  const [initialPaymentRef, setInitialPaymentRef] = useState<string>('')

  useEffect(() => {
    if (!open) return
    const next = blankRows()
    next.cash.amount = String(round2(total))
    setRows(next)
    setReceived('')
    setMode('cash_sale')
    const custDays = customer?.creditDays && customer.creditDays > 0 ? customer.creditDays : defaultCreditDays
    setCreditDays(custDays || 30)
    setInitialPaymentAmount('0')
    setInitialPaymentMethod('cash')
    setInitialPaymentRef('')
  }, [open, total, customer?.id, customer?.creditDays, defaultCreditDays])

  // Cálculos Contado
  const paid = useMemo(
    () => round2(METHODS.reduce((s, m) => s + (rows[m.id]?.enabled ? Number(rows[m.id].amount) || 0 : 0), 0)),
    [rows]
  )
  const remaining = round2(total - paid)
  const cashAmount = rows.cash?.enabled ? round2(Number(rows.cash.amount) || 0) : 0
  const receivedNum = round2(Number(received) || 0)
  const change = cashAmount > 0 && receivedNum > cashAmount ? round2(receivedNum - cashAmount) : 0
  const validCashSale = paid > 0 && remaining <= 0.009
  const otherPaid = round2(paid - cashAmount)

  // Cálculos Crédito
  const downPayment = useMemo(() => {
    const val = round2(Number(initialPaymentAmount) || 0)
    return Math.max(0, Math.min(total, val))
  }, [initialPaymentAmount, total])
  const creditBalanceToFinance = round2(Math.max(0, total - downPayment))
  const availableCredit = customer ? round2(Number(customer.availableCredit) || 0) : 0
  const creditLimit = customer ? round2(Number(customer.creditLimit) || 0) : 0
  const isGeneralPublic = !customer || customer.code === '0001'
  const creditExceedsLimit =
    mode === 'credit_sale' &&
    creditBalanceToFinance > 0.009 &&
    (!customer || creditLimit <= 0 || creditBalanceToFinance > availableCredit + 0.01)
  const validCreditSale =
    mode === 'credit_sale' &&
    Boolean(customer) &&
    !isGeneralPublic &&
    creditDays > 0 &&
    !creditExceedsLimit

  const valid = mode === 'cash_sale' ? validCashSale : validCreditSale

  function patch(id: string, patchRow: Partial<Row>) {
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...patchRow } }))
  }

  // CoDi cubre el total por sí solo: al activarlo se apagan las demás formas
  // y al activar otra se apaga CoDi.
  const codiSelected = mode === 'cash_sale' && Boolean(rows.codi?.enabled) && Boolean(onCodi)
  function toggleMethod(id: string, enabled: boolean) {
    setRows((prev) => {
      const next = { ...prev }
      if (id === 'codi' && enabled) {
        for (const m of METHODS) {
          next[m.id] = { ...next[m.id], enabled: m.id === 'codi', amount: m.id === 'codi' ? String(round2(total)) : '' }
        }
      } else if (id !== 'codi' && enabled) {
        next.codi = { ...next.codi, enabled: false, amount: '' }
        next[id] = { ...next[id], enabled: true }
      } else {
        next[id] = { ...next[id], enabled }
      }
      return next
    })
  }

  function completeWithCash() {
    patch('cash', { enabled: true, amount: String(Math.max(0, round2(total - otherPaid))) })
    setReceived('')
  }

  function submit() {
    if (mode === 'cash_sale' && codiSelected) {
      // CobroDirecto: se genera el QR CoDi; la venta se registra solo cuando
      // el pago queda confirmado (ver CodiPaymentModal).
      onCodi?.({ amount: round2(total) })
      return
    }
    if (mode === 'credit_sale') {
      const payments: PaymentDraft[] =
        downPayment > 0
          ? [
              {
                method: initialPaymentMethod,
                amount: downPayment,
                reference: initialPaymentRef.trim() || 'Abono inicial en mostrador'
              }
            ]
          : []
      onConfirm({
        payments,
        cashReceived: initialPaymentMethod === 'cash' ? downPayment : 0,
        isCredit: true,
        creditDays: Math.max(1, Math.trunc(Number(creditDays) || 30)),
        customerId: customer?.id || null
      })
      return
    }

    const payments: PaymentDraft[] = METHODS.filter((m) => rows[m.id]?.enabled)
      .map((m) => ({
        method: m.id,
        amount: round2(Number(rows[m.id].amount) || 0),
        reference: rows[m.id].reference.trim() || null
      }))
      .filter((p) => p.amount > 0)
    onConfirm({
      payments,
      cashReceived: receivedNum > 0 ? receivedNum : cashAmount,
      isCredit: false,
      creditDays: 0,
      customerId: customer?.id || null
    })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cobrar Venta en Mostrador"
      description="Selecciona condición de pago (Contado o Crédito), revisa el descuento del cliente y confirma la operación."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button variant="success" onClick={submit} loading={submitting} disabled={!valid} data-autofocus>
            {mode === 'credit_sale'
              ? `Otorgar Crédito (${creditDays} días) · Saldo ${money(creditBalanceToFinance)}`
              : codiSelected
                ? `Generar QR CoDi · ${money(total)}`
                : `Confirmar Cobro de Contado · ${money(total)}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {/* Selector de Condición de Venta: Contado vs Crédito */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-surface-muted border border-line">
          <button
            type="button"
            onClick={() => setMode('cash_sale')}
            className={cn(
              'flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer',
              mode === 'cash_sale'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-ink-soft hover:text-ink hover:bg-surface'
            )}
          >
            <Banknote size={15} />
            Pago de Contado (Liquidado)
          </button>
          <button
            type="button"
            onClick={() => setMode('credit_sale')}
            className={cn(
              'flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-semibold transition-all cursor-pointer',
              mode === 'credit_sale'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-ink-soft hover:text-ink hover:bg-surface'
            )}
          >
            <CalendarClock size={15} />
            Otorgar a Crédito (Plazo en días)
          </button>
        </div>

        {/* Resumen de Cliente, Descuento e Importe */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-surface-muted px-4 py-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                {customer?.customerTier === 'wholesale' ? (
                  <UserCheck size={14} className="text-brand-600" />
                ) : (
                  <Users size={14} className="text-ink-muted" />
                )}
                {customer ? `${customer.code ? `[${customer.code}] ` : ''}${customer.name}` : 'Público en General'}
              </span>
              <Badge tone={customer?.customerTier === 'wholesale' ? 'brand' : 'neutral'}>
                {customer?.customerTier === 'wholesale' ? 'Cliente Mayorista' : 'Público en General'}
              </Badge>
              {discountPercent > 0 ? (
                <Badge tone="success">
                  <Percent size={10} /> Desc. {discountPercent}% (-{money(discountAmount)})
                </Badge>
              ) : null}
            </div>
            {subtotal > total ? (
              <p className="text-[11px] text-ink-muted font-mono">
                Subtotal lista: <span className="line-through">{money(subtotal)}</span> · Ahorro aplicado:{' '}
                <strong className="text-emerald-700">{money(discountAmount)}</strong>
              </p>
            ) : null}
          </div>

          <div className="flex items-end gap-5 ml-auto">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-ink-muted">Total Neto</p>
              <p className="text-2xl font-bold font-mono nums text-ink">{money(total)}</p>
            </div>
            {mode === 'cash_sale' ? (
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wide text-ink-muted">
                  {remaining > 0.009 ? 'Falta' : 'Cambio'}
                </p>
                <p
                  className={cn(
                    'text-xl font-semibold font-mono nums',
                    remaining > 0.009 ? 'text-danger-ink' : 'text-success-ink'
                  )}
                >
                  {money(remaining > 0.009 ? remaining : change)}
                </p>
              </div>
            ) : (
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wide text-amber-700">Saldo a Crédito</p>
                <p className="text-xl font-bold font-mono nums text-amber-700">
                  {money(creditBalanceToFinance)}
                </p>
              </div>
            )}
          </div>
        </div>

        {mode === 'cash_sale' ? (
          <>
            <div className="space-y-2">
              {METHODS.filter((m) => m.id !== 'codi' || Boolean(onCodi)).map((m) => {
                const row = rows[m.id]
                const Icon = m.icon
                const active = row.enabled
                return (
                  <div
                    key={m.id}
                    className={cn(
                      'rounded-lg border px-3 py-2 transition-colors duration-150',
                      active ? 'border-brand-line bg-brand-soft/40' : 'border-line bg-surface'
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) => toggleMethod(m.id, e.target.checked)}
                          className="h-4 w-4 rounded border-line-strong accent-brand-600"
                        />
                        <Icon size={16} aria-hidden="true" className={active ? 'text-brand-700' : 'text-ink-muted'} />
                        <span className={cn('text-sm font-medium', active ? 'text-ink' : 'text-ink-muted')}>
                          {m.label}
                        </span>
                      </label>

                      <div className="ml-auto w-36">
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          aria-label={`Importe en ${m.label}`}
                          value={row.amount}
                          disabled={!active || m.id === 'codi'}
                          onChange={(e) => patch(m.id, { amount: e.target.value })}
                          className="text-right nums"
                          placeholder="0.00"
                        />
                      </div>
                    </div>

                    {active && m.id === 'codi' ? (
                      <p className="mt-2 text-[11px] text-ink-muted">
                        Genera un QR CoDi por el total. El cliente paga con su app bancaria y la
                        venta se registra solo cuando el pago queda confirmado.
                      </p>
                    ) : null}

                    {active && m.id !== 'cash' && m.id !== 'codi' ? (
                      <div className="mt-2">
                        <Input
                          aria-label={`Referencia de ${m.label}`}
                          value={row.reference}
                          onChange={(e) => patch(m.id, { reference: e.target.value })}
                          placeholder="Referencia / autorización (opcional)"
                          className="h-9 text-xs"
                        />
                      </div>
                    ) : null}

                    {active && m.id === 'cash' ? (
                      <div className="mt-2.5 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              patch('cash', { enabled: true, amount: String(round2(total)) })
                              setReceived(String(round2(total)))
                            }}
                          >
                            Exacto
                          </Button>
                          {QUICK_CASH.map((v) => (
                            <Button key={v} size="sm" variant="secondary" onClick={() => setReceived(String(v))}>
                              ${v}
                            </Button>
                          ))}
                        </div>
                        <div className="flex items-end gap-3">
                          <div className="flex-1">
                            <Field label="Efectivo recibido" hint="Para calcular el cambio.">
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                inputMode="decimal"
                                value={received}
                                onChange={(e) => setReceived(e.target.value)}
                                placeholder={String(cashAmount)}
                                className="h-9 text-right nums"
                              />
                            </Field>
                          </div>
                          <div className="pb-1 text-right">
                            <p className="text-xs text-ink-muted">Cambio</p>
                            <p className="text-base font-semibold nums text-ink">{money(change)}</p>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>

            {remaining > 0.009 ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-warning-line bg-warning-soft px-3 py-2">
                <p className="text-sm text-warning-ink">
                  Faltan <span className="font-semibold nums">{money(remaining)}</span> por cubrir.
                </p>
                <Button size="sm" variant="secondary" onClick={completeWithCash}>
                  Completar en efectivo
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          /* Panel de Otorgamiento de Crédito */
          <div className="space-y-4">
            {onSelectCustomer && customers.length > 0 ? (
              <Field
                label="Cliente acreditado"
                hint="Para otorgar crédito debes elegir un cliente mayorista o registrado con línea de crédito autorizada."
              >
                <Select
                  value={customer?.id || ''}
                  onChange={(e) => {
                    const nextId = e.target.value || null
                    onSelectCustomer(nextId)
                    const found = customers.find((c) => c.id === nextId)
                    if (found?.creditDays && found.creditDays > 0) {
                      setCreditDays(found.creditDays)
                    }
                  }}
                >
                  <option value="">— Seleccionar cliente para crédito —</option>
                  {customers
                    .filter((c) => c.code !== '0001')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `[${c.code}] ` : ''}
                        {c.name} · {c.customerTier === 'wholesale' ? 'Mayorista' : 'General'} · Disp:{' '}
                        {money(c.availableCredit)} ({c.creditDays || defaultCreditDays} días)
                      </option>
                    ))}
                </Select>
              </Field>
            ) : null}

            {!customer || isGeneralPublic ? (
              <Alert variant="warning">
                No se puede otorgar crédito a <strong>Público en General</strong>. Selecciona un cliente registrado en el
                selector superior para habilitar su línea de crédito.
              </Alert>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 rounded-lg border border-line bg-surface p-3 text-xs">
                <div>
                  <span className="text-ink-muted block">Límite Autorizado</span>
                  <span className="font-mono font-bold text-sm text-ink">{money(creditLimit)}</span>
                </div>
                <div>
                  <span className="text-ink-muted block">Saldo Pendiente Actual</span>
                  <span className="font-mono font-bold text-sm text-amber-700">
                    {money(customer.creditBalance || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-ink-muted block">Crédito Disponible</span>
                  <span
                    className={cn(
                      'font-mono font-bold text-sm',
                      creditBalanceToFinance > availableCredit ? 'text-danger-ink' : 'text-emerald-700'
                    )}
                  >
                    {money(availableCredit)}
                  </span>
                </div>
              </div>
            )}

            {creditExceedsLimit && customer && !isGeneralPublic ? (
              <Alert variant="error">
                El saldo a financiar ({money(creditBalanceToFinance)}) supera el crédito disponible del cliente (
                {money(availableCredit)}). Registra un abono inicial mayor o amplía su límite de crédito en el módulo
                Clientes.
              </Alert>
            ) : null}

            {/* Selección de Plazo de Crédito */}
            <div className="rounded-lg border border-line bg-surface p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <CalendarClock size={14} className="text-amber-600" />
                  Plazo de Crédito (Días)
                </label>
                <span className="text-xs font-mono text-ink-soft">
                  Vencimiento estimado: <strong className="text-ink">{addDaysIso(creditDays)}</strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {creditTerms.map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setCreditDays(days)}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-all cursor-pointer',
                      creditDays === days
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-surface-muted text-ink border-line hover:border-amber-400'
                    )}
                  >
                    {days} días
                  </button>
                ))}
                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-xs text-ink-muted">Otro plazo:</span>
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={String(creditDays)}
                    onChange={(e) => setCreditDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                    className="w-20 h-8 text-center font-mono text-xs nums"
                  />
                  <span className="text-xs text-ink-muted">días</span>
                </div>
              </div>
            </div>

            {/* Abono Inicial / Enganche Opcional */}
            <div className="rounded-lg border border-line bg-surface p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-brand-600" />
                  Abono Inicial / Enganche en Mostrador (Opcional)
                </span>
                <span className="text-[11px] text-ink-muted">Deja en $0.00 si es 100% a crédito</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Abono inicial ($)">
                  <Input
                    type="number"
                    min={0}
                    max={total}
                    step="0.01"
                    value={initialPaymentAmount}
                    onChange={(e) => setInitialPaymentAmount(e.target.value)}
                    className="font-mono text-right nums"
                    placeholder="0.00"
                  />
                </Field>
                <Field label="Forma de pago del abono">
                  <Select
                    value={initialPaymentMethod}
                    disabled={downPayment <= 0}
                    onChange={(e) => setInitialPaymentMethod(e.target.value)}
                  >
                    {METHODS.filter((m) => m.id !== 'codi').map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Referencia / Folio">
                  <Input
                    value={initialPaymentRef}
                    disabled={downPayment <= 0}
                    onChange={(e) => setInitialPaymentRef(e.target.value)}
                    placeholder="Opcional"
                  />
                </Field>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
