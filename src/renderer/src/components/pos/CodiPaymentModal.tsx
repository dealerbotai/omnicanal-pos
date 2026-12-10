import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, QrCode, RefreshCw, Smartphone, Timer, XCircle } from 'lucide-react'
import { Alert, Badge, Button, Modal } from '../ui'
import { money } from '../../lib/helpers'
import { cn } from '../../lib/cn'
import type { CodiChargeDto } from '@shared/types/contracts/codi.contract'

const POLL_MS = 4000

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e ?? 'Error desconocido')
}

/**
 * Modal de cobro CoDi (CobroDirecto — Hackatón México 2026).
 * Muestra el QR generado por pey, el importe y el contador de 10 minutos,
 * y consulta el estado del cobro cada 4 s hasta que se paga o expira.
 * La venta / orden NO se registra aquí: al confirmarse el pago, el botón de
 * confirmación (por defecto "Registrar venta y liberar ticket") la registra
 * con el pago CoDi. En lavandería se reutiliza con `confirmLabel` y
 * `description` propios ("Registrar pago y liberar entrega").
 */
export function CodiPaymentModal({
  open,
  tenantId,
  charge,
  onChargeUpdate,
  onClose,
  onNewCharge,
  onRegisterSale,
  registeringSale,
  error,
  confirmLabel = 'Registrar venta y liberar ticket',
  description = 'El cliente escanea el QR con su app bancaria y autoriza el pago. La venta se registra solo cuando el pago queda confirmado.'
}: {
  open: boolean
  tenantId: string
  charge: CodiChargeDto | null
  onChargeUpdate: (charge: CodiChargeDto) => void
  onClose: () => void
  onNewCharge: () => void
  onRegisterSale: (charge: CodiChargeDto) => void
  registeringSale: boolean
  error: string
  /** Texto del botón de confirmación (POS: venta; lavandería: pago de orden). */
  confirmLabel?: string
  /** Descripción bajo el título (POS: venta; lavandería: pago de orden). */
  description?: string
}) {
  const [now, setNow] = useState(() => Date.now())
  const [pollError, setPollError] = useState('')
  const [simulating, setSimulating] = useState(false)

  const remainingSeconds = useMemo(() => {
    if (!charge) return 0
    return Math.max(0, (new Date(charge.expiresAt).getTime() - now) / 1000)
  }, [charge, now])

  // Reloj del contador.
  useEffect(() => {
    if (!open || !charge || charge.status !== 'CREATED') return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [open, charge?.status])

  // Polling del estado del cobro (el main pregunta a pey).
  useEffect(() => {
    if (!open || !charge || charge.status !== 'CREATED') return
    let cancelled = false
    const chargeId = charge.id
    async function poll() {
      try {
        const next = await window.posApi.codi.getChargeStatus({ tenantId, chargeId })
        if (!cancelled) {
          setPollError('')
          onChargeUpdate(next)
        }
      } catch (e) {
        if (!cancelled) setPollError(errMessage(e))
      }
    }
    void poll()
    const t = window.setInterval(() => void poll(), POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, charge?.id, charge?.status])

  async function simulatePayment() {
    if (!charge) return
    setSimulating(true)
    setPollError('')
    try {
      const next = await window.posApi.codi.simulatePayment({ tenantId, chargeId: charge.id })
      onChargeUpdate(next)
    } catch (e) {
      setPollError(errMessage(e))
    } finally {
      setSimulating(false)
    }
  }

  const status = charge?.status ?? 'CREATED'
  const isDemo = charge?.mode === 'demo'
  const extraPayments = charge?.extraPayments ?? []
  const qrSrc = useMemo(() => {
    const raw = charge?.qrImageBase64
    if (!raw) return null
    return raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`
  }, [charge?.qrImageBase64])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cobrar con CoDi"
      description={description}
      size="md"
      footer={
        <>
          {status === 'CREATED' ? (
            <>
              <Button variant="secondary" onClick={onClose}>
                Cancelar cobro
              </Button>
              {isDemo ? (
                <Button
                  variant="primary"
                  icon={<Smartphone size={15} />}
                  onClick={() => void simulatePayment()}
                  loading={simulating}
                >
                  Simular pago recibido
                </Button>
              ) : null}
            </>
          ) : status === 'PAID' ? (
            <>
              <Button variant="secondary" onClick={onClose}>
                Cerrar
              </Button>
              {!charge?.saleId && !charge?.laundryOrderId ? (
                <Button
                  variant="success"
                  icon={<CheckCircle2 size={16} />}
                  onClick={() => charge && onRegisterSale(charge)}
                  loading={registeringSale}
                  data-autofocus
                >
                  {confirmLabel}
                </Button>
              ) : null}
            </>
          ) : status === 'EXPIRED' ? (
            <>
              <Button variant="secondary" onClick={onClose}>
                Volver
              </Button>
              <Button variant="primary" icon={<RefreshCw size={15} />} onClick={onNewCharge} data-autofocus>
                Generar nuevo QR
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        {pollError ? <Alert variant="warning">{pollError}</Alert> : null}

        {!charge ? (
          <p className="text-sm text-ink-muted">Generando el QR CoDi…</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={isDemo ? 'warning' : 'brand'}>{isDemo ? 'MODO DEMO' : 'CoDi · pey'}</Badge>
              <Badge
                tone={status === 'PAID' ? 'success' : status === 'EXPIRED' ? 'danger' : 'neutral'}
              >
                {status === 'CREATED'
                  ? 'Esperando pago…'
                  : status === 'PAID'
                    ? 'Pagado ✓'
                    : status === 'EXPIRED'
                      ? 'QR expirado'
                      : 'Error'}
              </Badge>
              {isDemo ? (
                <span className="text-[11px] text-ink-muted">
                  QR simulado: no mueve dinero real. Usa “Simular pago recibido” para la demo.
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-surface-muted px-4 py-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-muted">Importe a cobrar</p>
                <p className="text-2xl font-bold font-mono nums text-ink">{money(charge.amount)}</p>
                <p className="text-xs text-ink-muted">{charge.concept}</p>
              </div>
              {status === 'CREATED' ? (
                <div className="text-right">
                  <p className="text-[11px] uppercase tracking-wide text-ink-muted flex items-center gap-1 justify-end">
                    <Timer size={12} /> Expira en
                  </p>
                  <p
                    className={cn(
                      'text-xl font-semibold font-mono nums',
                      remainingSeconds <= 60 ? 'text-danger-ink' : 'text-ink'
                    )}
                  >
                    {formatCountdown(remainingSeconds)}
                  </p>
                </div>
              ) : null}
            </div>

            {status === 'CREATED' ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-surface px-4 py-5">
                {qrSrc ? (
                  <img
                    src={qrSrc}
                    alt="Código QR CoDi para pagar"
                    className="h-56 w-56 rounded-md border border-line bg-white p-2"
                  />
                ) : (
                  <div className="w-full max-w-sm rounded-md border border-dashed border-line bg-surface-muted p-3">
                    <p className="text-[11px] uppercase tracking-wide text-ink-muted flex items-center gap-1">
                      <QrCode size={12} /> Código CoDi (qrString)
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-ink">
                      {charge.qrString}
                    </p>
                    <p className="mt-2 text-[11px] text-ink-muted">
                      {isDemo
                        ? 'Modo demo: este código es simulado y no mueve dinero. Usa «Simular pago recibido».'
                        : 'pey no devolvió la imagen del QR; vuelve a generar el cobro para obtenerla.'}
                    </p>
                  </div>
                )}
                <p className="text-xs text-ink-muted text-center">
                  Ref. CoDi: <span className="font-mono">{charge.codiQrId}</span>
                </p>
              </div>
            ) : null}

            {status === 'PAID' ? (
              <Alert variant="success">
                <span className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 size={16} /> Pago confirmado por {money(charge.amount)}
                </span>
                <span className="mt-1 block text-xs">
                  Transacción: <span className="font-mono">{charge.transactionId || '—'}</span>
                  {charge.datePaid
                    ? ` · ${new Date(charge.datePaid * 1000).toLocaleString('es-MX')}`
                    : ''}
                </span>
                {extraPayments.length > 0 ? (
                  <span className="mt-1 block text-xs">
                    Se recibió un segundo pago del mismo QR ({extraPayments.length} extra
                    {extraPayments.length > 1 ? 's' : ''}); quedó registrado y no generó otra
                    venta.
                  </span>
                ) : null}
              </Alert>
            ) : null}

            {status === 'EXPIRED' ? (
              <Alert variant="warning">
                <span className="flex items-center gap-2 font-semibold">
                  <XCircle size={16} /> El QR expiró sin pago
                </span>
                <span className="mt-1 block text-xs">
                  Genera un nuevo QR o cobra con otra forma de pago. La venta aún no se ha
                  registrado.
                </span>
              </Alert>
            ) : null}

            {status === 'ERROR' ? (
              <Alert variant="error">
                No se pudo generar el cobro CoDi: {charge.errorMessage || 'error desconocido'}.
              </Alert>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  )
}
