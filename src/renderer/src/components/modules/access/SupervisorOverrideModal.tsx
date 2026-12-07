import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Usb,
  Wifi
} from 'lucide-react'
import { TENANT_ID, errMessage } from '../../../lib/helpers'
import { Alert, Badge, Button, Modal, Select } from '../../ui'
import type {
  BiometricDeviceType,
  BiometricEvent,
  BiometricHardwareStatus,
  BiometricOverrideChallenge,
  BiometricOverrideScope,
  BiometricProfileRow
} from '@shared/types/pos-api'

const SCOPE_LABELS: Record<BiometricOverrideScope, string> = {
  SALE_VOID: 'Cancelación / Anulación de Folio de Venta',
  HIGH_DISCOUNT: 'Autorización de Descuento Especial (>10%)',
  PRICE_CHANGE: 'Modificación Manual de Precio en Caja',
  CASH_DRAWER_OPEN: 'Apertura Extraordinaria de Cajón de Dinero',
  CART_CLEAR: 'Vaciado Total de Ticket en Curso',
  RETURN_REFUND: 'Devolución de Mercancía / Reembolso',
  GENERAL_AUTH: 'Autorización Operativa de Supervisor'
}

export type SupervisorOverrideModalProps = {
  open: boolean
  scope: BiometricOverrideScope
  reason: string
  referenceEntityId?: string | null
  requestedAmount?: number
  warehouseId?: string
  onClose: () => void
  onAuthorized: (event: BiometricEvent) => void
}

export function SupervisorOverrideModal({
  open,
  scope,
  reason,
  referenceEntityId,
  requestedAmount,
  warehouseId = 'main',
  onClose,
  onAuthorized
}: SupervisorOverrideModalProps) {
  const [challenge, setChallenge] = useState<BiometricOverrideChallenge | null>(null)
  const [hwStatus, setHwStatus] = useState<BiometricHardwareStatus | null>(null)
  const [supervisors, setSupervisors] = useState<BiometricProfileRow[]>([])
  const [selectedSupervisorId, setSelectedSupervisorId] = useState<string>('')
  const [scanningSource, setScanningSource] = useState<BiometricDeviceType | null>(null)
  const [verifiedEvent, setVerifiedEvent] = useState<BiometricEvent | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) {
      setChallenge(null)
      setVerifiedEvent(null)
      setScanningSource(null)
      setError('')
      return
    }

    let cancelled = false
    setError('')
    setVerifiedEvent(null)

    Promise.all([
      window.posApi.biometric.requestOverride({
        tenantId: TENANT_ID,
        warehouseId,
        overrideScope: scope,
        reason,
        referenceEntityId: referenceEntityId || null,
        requestedAmount
      }),
      window.posApi.biometric.status({ tenantId: TENANT_ID }),
      window.posApi.biometric.profilesList({ tenantId: TENANT_ID })
    ])
      .then(([chal, status, profiles]) => {
        if (cancelled) return
        setChallenge(chal)
        setHwStatus(status)
        const sups = (profiles || []).filter(
          (p) => p.isActive === 1 && (p.canOverridePos === 1 || ['superadmin', 'admin', 'supervisor'].includes(p.role))
        )
        setSupervisors(sups)
        if (sups.length > 0) {
          const defaultSup = sups.find((s) => s.role === 'supervisor') || sups[0]
          setSelectedSupervisorId(defaultSup.userId)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(errMessage(e))
      })

    // Escucha reactiva en tiempo real si el supervisor pone su dedo o autoriza desde la PWA móvil LAN
    const unsubscribe = window.posApi.on<BiometricEvent>('pos:biometric:event', (_ev, bioEvent) => {
      if (cancelled) return
      if (bioEvent && bioEvent.actionType === 'POS_OVERRIDE') {
        setVerifiedEvent(bioEvent)
        setScanningSource(null)
        window.setTimeout(() => {
          onAuthorized(bioEvent)
        }, 900)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [open, scope, reason, referenceEntityId, requestedAmount, warehouseId, onAuthorized])

  async function handleClose() {
    if (challenge) {
      await window.posApi.biometric.cancelOverride({ challengeId: challenge.challengeId }).catch(() => {})
    }
    onClose()
  }

  async function triggerAuth(deviceType: BiometricDeviceType) {
    if (!selectedSupervisorId || scanningSource || verifiedEvent) return
    setScanningSource(deviceType)
    setError('')
    try {
      await window.posApi.biometric.simulateScan({
        tenantId: TENANT_ID,
        warehouseId,
        userId: selectedSupervisorId,
        deviceType,
        actionType: 'POS_OVERRIDE',
        overrideScope: scope,
        overrideReason: reason,
        referenceEntityId: referenceEntityId || null,
        challengeId: challenge?.challengeId || null
      })
    } catch (e) {
      setError(errMessage(e))
      setScanningSource(null)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => void handleClose()}
      title="Autorización Biométrica de Supervisor (POS Override)"
      description="Validación criptográfica en tiempo real sin contraseñas en texto plano"
      size="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[11px] font-mono text-ink-muted">
            {challenge ? `Desafío: ${challenge.challengeId}` : 'Iniciando canal seguro BAL...'}
          </span>
          <Button variant="secondary" onClick={() => void handleClose()}>
            Cancelar Operación
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}

        {/* Resumen de la Acción Crítica Solicitada */}
        <div className="rounded-lg bg-amber-50/90 border border-amber-300/90 p-3.5 flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <ShieldAlert size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-900">
                {SCOPE_LABELS[scope] || scope}
              </span>
              <Badge tone="warning">Requiere Huella / FaceID Supervisor</Badge>
            </div>
            <p className="text-xs text-amber-950 font-medium mt-1">{reason}</p>
            {referenceEntityId ? (
              <p className="text-[11px] font-mono text-amber-800 mt-0.5">
                Referencia / Folio: <strong>{referenceEntityId}</strong>
              </p>
            ) : null}
          </div>
        </div>

        {/* Estado de Éxito cuando se recibe el BiometricEvent */}
        {verifiedEvent ? (
          <div className="rounded-xl bg-emerald-950 text-emerald-100 border-2 border-emerald-500 p-5 text-center space-y-2 animate-pulse">
            <div className="mx-auto h-12 w-12 rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center text-emerald-300">
              <CheckCircle2 size={28} />
            </div>
            <h3 className="text-sm font-bold text-white">
              ¡Identidad Biométrica Verificada ({verifiedEvent.confidenceScore}% Confianza)!
            </h3>
            <p className="text-xs text-emerald-200">
              Autorizado por: <strong>{verifiedEvent.displayName}</strong> ({verifiedEvent.employeeCode}) vía{' '}
              <strong>{verifiedEvent.deviceType === 'USB_SCANNER' ? 'Lector Físico USB' : 'Smartphone LAN'}</strong>
            </p>
            <p className="text-[11px] font-mono text-emerald-400 bg-black/30 px-2.5 py-1 rounded inline-block">
              Sello Digital: {verifiedEvent.digitalSignature}
            </p>
          </div>
        ) : (
          <>
            {/* Selector de Supervisor a Validar */}
            <div className="bg-surface-muted border border-line rounded-lg p-3">
              <label className="block text-[11px] font-semibold text-ink-soft mb-1.5">
                Supervisor / Administrador Autorizador en Piso o Remoto
              </label>
              <Select
                value={selectedSupervisorId}
                onChange={(e) => setSelectedSupervisorId(e.target.value)}
                className="h-9 text-xs font-medium"
              >
                {supervisors.map((sup) => (
                  <option key={sup.userId} value={sup.userId}>
                    [{sup.employeeCode}] {sup.displayName} — {sup.positionTitle} (Tope Desc: {sup.maxDiscountOverride}%)
                  </option>
                ))}
              </Select>
            </div>

            {/* Dos Vías Híbridas de Autenticación */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* VÍA 1: Lector Físico USB/Serial */}
              <div className="rounded-xl border-2 border-brand-200 bg-surface p-4 flex flex-col justify-between space-y-3 hover:border-brand-500 transition-all">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                      <Usb size={15} className="text-brand-600" />
                      1. Lector Físico USB
                    </span>
                    <Badge tone={hwStatus?.usbScanner.connected !== false ? 'success' : 'danger'}>
                      {hwStatus?.usbScanner.connected !== false ? 'USB Listo' : 'Desconectado'}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    {hwStatus?.usbScanner.modelName || 'DigitalPersona U.are.U 4500 Optical HID'}
                  </p>
                  <div className="py-3 flex flex-col items-center justify-center">
                    <div className="h-16 w-16 rounded-full bg-brand-50 border-2 border-brand-400 flex items-center justify-center text-brand-600 shadow-inner">
                      {scanningSource === 'USB_SCANNER' ? (
                        <Loader2 size={30} className="animate-spin" />
                      ) : (
                        <Fingerprint size={32} />
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-brand-700 font-semibold mt-2">
                      Colocar dedo índice o pulgar
                    </span>
                  </div>
                </div>

                <Button
                  variant="primary"
                  fullWidth
                  icon={<Fingerprint size={15} />}
                  loading={scanningSource === 'USB_SCANNER'}
                  disabled={hwStatus?.usbScanner.connected === false}
                  onClick={() => void triggerAuth('USB_SCANNER')}
                >
                  Validar con Huella USB
                </Button>
              </div>

              {/* VÍA 2: Smartphone Remoto en Red Local (WebSocket LAN) */}
              <div className="rounded-xl border-2 border-indigo-200 bg-surface p-4 flex flex-col justify-between space-y-3 hover:border-indigo-500 transition-all">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                      <Smartphone size={15} className="text-indigo-600" />
                      2. Smartphone LAN
                    </span>
                    <Badge tone="info">
                      <Wifi size={11} />
                      WS Activo
                    </Badge>
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Notificación enviada por WebSocket local (
                    <code className="font-mono text-[10px]">
                      {hwStatus?.lanWsServer.wsUrl || 'ws://LAN:45890'}
                    </code>
                    )
                  </p>
                  <div className="py-3 flex flex-col items-center justify-center">
                    <div className="h-16 w-16 rounded-full bg-indigo-50 border-2 border-indigo-400 flex items-center justify-center text-indigo-600 shadow-inner">
                      {scanningSource === 'MOBILE_DEVICE' ? (
                        <Loader2 size={30} className="animate-spin" />
                      ) : (
                        <ShieldCheck size={32} />
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-indigo-700 font-semibold mt-2">
                      BiometricPrompt / FaceID Móvil
                    </span>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  fullWidth
                  icon={<Smartphone size={15} />}
                  loading={scanningSource === 'MOBILE_DEVICE'}
                  onClick={() => void triggerAuth('MOBILE_DEVICE')}
                >
                  Aprobar desde Celular LAN
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
