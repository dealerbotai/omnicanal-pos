import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Delete,
  Fingerprint,
  KeyRound,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Smartphone,
  Usb,
  X
} from 'lucide-react'
import type {
  AttendanceSummaryResult,
  BiometricAttendanceStage,
  BiometricEvent,
  BiometricHardwareStatus,
  BiometricProfileRow
} from '@shared/types/pos-api'
import { useAuth } from '../app/AuthProvider'
import { TrafficLights } from '../components/ui/TrafficLights'
import { TENANT_ID, getActiveWarehouse, errMessage } from '../lib/helpers'

const STAGE_LABELS: Record<BiometricAttendanceStage, string> = {
  CHECK_IN: 'Entrada Laboral',
  BREAK_START: 'Salida a Comer',
  BREAK_END: 'Regreso de Comida',
  CHECK_OUT: 'Salida de Turno'
}

export function ChecadorVentanaOperativaPage() {
  const { session } = useAuth()

  const tenantId = session?.tenantId || TENANT_ID
  const warehouseId = getActiveWarehouse()

  const [clockNow, setClockNow] = useState<Date>(() => new Date())
  const [status, setStatus] = useState<BiometricHardwareStatus | null>(null)
  const [summary, setSummary] = useState<AttendanceSummaryResult | null>(null)
  const [profiles, setProfiles] = useState<BiometricProfileRow[]>([])
  const [hrEmployees, setHrEmployees] = useState<any[]>([])
  const [errorMsg, setErrorMsg] = useState<string>('')

  const [employeeKeyInput, setEmployeeKeyInput] = useState('')
  const [selectedStageMode, setSelectedStageMode] = useState<'AUTO' | BiometricAttendanceStage>('AUTO')
  const [checkingIn, setCheckingIn] = useState(false)
  const [lastCheckConfirmation, setLastCheckConfirmation] = useState<{
    displayName: string
    employeeCode: string
    positionTitle: string
    stageLabel: string
    timeText: string
    deviceLabel: string
    signature: string
    punctuality?: string
  } | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(true)

  const keyInputRef = useRef<HTMLInputElement | null>(null)

  const loadData = useCallback(async () => {
    try {
      const [hw, sum, profs, emps] = await Promise.all([
        window.posApi.biometric.status({ tenantId }),
        window.posApi.biometric.attendanceSummary({ tenantId }),
        window.posApi.biometric.profilesList({ tenantId }),
        window.posApi.hr?.employeesList ? window.posApi.hr.employeesList({ tenantId, status: 'active' }).catch(() => []) : []
      ])
      setStatus(hw)
      setSummary(sum)
      setProfiles(profs)
      setHrEmployees(emps || [])
    } catch (err) {
      setErrorMsg(errMessage(err))
    }
  }, [tenantId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Reloj en tiempo real cada segundo
  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(new Date())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Atajo Esc para cerrar ventana operativa
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        window.close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Suscripción en tiempo real a eventos del Lector USB o Celular Terminal LAN
  useEffect(() => {
    const offEvent = window.posApi.on<BiometricEvent>('pos:biometric:event', (_e, ev) => {
      const stageLabel = ev.attendanceStage ? STAGE_LABELS[ev.attendanceStage] : 'Registro Biométrico'
      setErrorMsg('')
      setLastCheckConfirmation({
        displayName: ev.displayName,
        employeeCode: ev.employeeCode,
        positionTitle: ev.positionTitle,
        stageLabel,
        timeText: new Date(ev.timestamp).toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        deviceLabel: ev.deviceType === 'USB_SCANNER' ? 'Lector de Huella USB' : 'Terminal Móvil LAN',
        signature: ev.digitalSignature,
        punctuality: ev.metadata?.punctuality
      })
      void loadData()
    })

    const offStatus = window.posApi.on<BiometricHardwareStatus>('pos:biometric:status', (_e, st) => {
      setStatus(st)
    })

    return () => {
      offEvent()
      offStatus()
    }
  }, [loadData])

  const resolveNextCheckStage = useCallback(
    (userId: string): BiometricAttendanceStage => {
      if (selectedStageMode !== 'AUTO') return selectedStageMode
      const empStatus = summary?.employeesStatus.find((e) => e.userId === userId)
      const last = empStatus?.lastStage
      if (!last || last === 'CHECK_OUT') return 'CHECK_IN'
      if (last === 'CHECK_IN') return 'BREAK_START'
      if (last === 'BREAK_START') return 'BREAK_END'
      return 'CHECK_OUT'
    },
    [selectedStageMode, summary]
  )

  const handleKeyCheckIn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMsg('')
    const cleanKey = employeeKeyInput.trim().toUpperCase()
    if (!cleanKey) {
      setErrorMsg('Ingresa tu Clave de Usuario o No. de Empleado (ej. EMP-001, 002 o 003)')
      keyInputRef.current?.focus()
      return
    }

    const cleanDigits = cleanKey.replace(/[^0-9]/g, '')

    // 1. Prioridad: Buscar en los colaboradores registrados en Recursos Humanos (RRHH)
    const matchedEmp = hrEmployees.find(
      (e) =>
        e.employeeCode?.toUpperCase() === cleanKey ||
        (cleanDigits && e.employeeCode?.replace(/[^0-9]/g, '') === cleanDigits) ||
        e.fullName?.toUpperCase().includes(cleanKey)
    )

    // 2. Fallback: Buscar en perfiles biométricos previos
    const matchedProfile = profiles.find(
      (p) =>
        p.isActive === 1 &&
        (p.employeeCode.toUpperCase() === cleanKey ||
          p.username.toUpperCase() === cleanKey ||
          (cleanDigits && p.employeeCode.replace(/[^0-9]/g, '') === cleanDigits))
    )

    if (!matchedEmp && !matchedProfile) {
      setErrorMsg(`No se encontró un colaborador registrado en Recursos Humanos con la clave "${cleanKey}"`)
      return
    }

    const targetUserId = matchedEmp?.id || matchedProfile?.userId || cleanKey
    const targetCode = matchedEmp?.employeeCode || matchedProfile?.employeeCode || cleanKey

    const stage = resolveNextCheckStage(targetUserId)
    setCheckingIn(true)
    try {
      const ev = await window.posApi.biometric.attendanceCheck({
        tenantId,
        warehouseId,
        userId: targetUserId,
        stage,
        deviceType: 'USB_SCANNER',
        notes: `Checada en Ventana Operativa por Clave de Empleado RRHH (${targetCode})`
      })
      setEmployeeKeyInput('')
      setLastCheckConfirmation({
        displayName: ev.displayName,
        employeeCode: ev.employeeCode,
        positionTitle: ev.positionTitle,
        stageLabel: STAGE_LABELS[stage],
        timeText: new Date(ev.timestamp).toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        deviceLabel: 'Clave de Usuario + Verificación en Ventana Operativa',
        signature: ev.digitalSignature,
        punctuality: ev.metadata?.punctuality
      })
      await loadData()
      keyInputRef.current?.focus()
    } catch (err) {
      setErrorMsg(errMessage(err))
    } finally {
      setCheckingIn(false)
    }
  }

  const handleQuickFingerprintRead = async (profile: BiometricProfileRow) => {
    setErrorMsg('')
    const stage = resolveNextCheckStage(profile.userId)
    setCheckingIn(true)
    try {
      const ev = await window.posApi.biometric.attendanceCheck({
        tenantId,
        warehouseId,
        userId: profile.userId,
        stage,
        deviceType: 'USB_SCANNER',
        notes: 'Lectura de huella en Ventana Operativa Pantalla Completa'
      })
      setLastCheckConfirmation({
        displayName: ev.displayName,
        employeeCode: ev.employeeCode,
        positionTitle: ev.positionTitle,
        stageLabel: STAGE_LABELS[stage],
        timeText: new Date(ev.timestamp).toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        deviceLabel: `Huella Digital (${status?.usbScanner.modelName || 'Lector USB'})`,
        signature: ev.digitalSignature,
        punctuality: ev.metadata?.punctuality
      })
      await loadData()
    } catch (err) {
      setErrorMsg(errMessage(err))
    } finally {
      setCheckingIn(false)
    }
  }

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        setIsFullscreen(true)
      } else {
        await document.exitFullscreen()
        setIsFullscreen(false)
      }
    } catch {
      setIsFullscreen((prev) => !prev)
    }
  }

  return (
    <div className="min-h-screen w-screen bg-slate-950 text-white flex flex-col justify-between p-4 sm:p-6 lg:p-8 select-none overflow-y-auto">
      {/* Barra Superior de Control de la Ventana Independiente */}
      <header data-window-drag="true" className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3">
          <TrafficLights className="mr-1" />
          <div className="w-11 h-11 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shadow-lg">
            <Fingerprint className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-widest text-indigo-400">
                Omnicanal ERP • Terminal de Asistencia
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Art. 132 Fracc. XXXIV LFT
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-white">
              Ventana Operativa de Checador en Tiempo Real
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              status?.usbScanner.connected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            <Usb className="w-3.5 h-3.5" />
            {status?.usbScanner.connected ? status.usbScanner.modelName : 'USB en espera'}
          </span>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-200 border border-indigo-500/30">
            <Smartphone className="w-3.5 h-3.5" />
            {status?.lanWsServer.connectedClientsCount || 0} Celulares Terminal
          </span>

          <button
            type="button"
            onClick={() => void toggleBrowserFullscreen()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            title="Alternar modo pantalla completa"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            Pantalla Completa
          </button>

          <button
            type="button"
            onClick={() => window.close()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-rose-600/90 hover:bg-rose-600 text-white shadow-sm transition-colors"
            title="Cerrar ventana operativa (Esc)"
          >
            <X className="w-4 h-4" />
            Cerrar Ventana (Esc)
          </button>
        </div>
      </header>

      {/* Cuerpo Central: Reloj Gigante + Confirmación + Captura Dual */}
      <main className="my-auto py-4 space-y-6 max-w-7xl w-full mx-auto">
        {errorMsg ? (
          <div className="rounded-2xl bg-rose-950/90 border border-rose-500/50 px-4 py-3 text-xs font-semibold text-rose-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg('')} className="text-rose-300 hover:text-white underline">
              Cerrar
            </button>
          </div>
        ) : null}

        {/* Reloj Digital en Grande */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950/90 to-slate-900 border border-indigo-500/30 p-6 sm:p-8 shadow-2xl text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-semibold uppercase tracking-widest mb-2">
            <Clock className="w-3.5 h-3.5 text-indigo-300 animate-pulse" />
            Hora Oficial del Centro de Trabajo
          </div>

          <div className="text-6xl sm:text-8xl lg:text-9xl font-mono font-black tracking-tight text-white drop-shadow leading-none my-2 tabular-nums">
            {clockNow.toLocaleTimeString('es-MX', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false
            })}
          </div>

          <p className="text-sm sm:text-lg text-indigo-200 font-medium capitalize">
            {clockNow.toLocaleDateString('es-MX', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric'
            })}
          </p>

          {/* Selector de Tipo de Movimiento */}
          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-200 mr-1">
              Movimiento a registrar:
            </span>
            {(
              [
                { id: 'AUTO', label: 'Automático (Según Historial del Día)' },
                { id: 'CHECK_IN', label: 'Entrada Laboral' },
                { id: 'BREAK_START', label: 'Salida a Comer' },
                { id: 'BREAK_END', label: 'Regreso de Comida' },
                { id: 'CHECK_OUT', label: 'Salida de Turno' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedStageMode(opt.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  selectedStageMode === opt.id
                    ? 'bg-white text-slate-900 shadow-md scale-105'
                    : 'bg-white/10 text-indigo-100 hover:bg-white/20 border border-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Banner de Confirmación Instantánea de Checada */}
        {lastCheckConfirmation && (
          <div className="rounded-2xl bg-emerald-950/90 border-2 border-emerald-500/60 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950">
                    {lastCheckConfirmation.stageLabel}
                  </span>
                  {lastCheckConfirmation.punctuality && (
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        lastCheckConfirmation.punctuality === 'RETARDO'
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-emerald-800 text-emerald-100'
                      }`}
                    >
                      {lastCheckConfirmation.punctuality === 'RETARDO' ? 'RETARDO' : 'A TIEMPO'}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-emerald-300">
                    • Registrado a las {lastCheckConfirmation.timeText} ({lastCheckConfirmation.deviceLabel})
                  </span>
                </div>
                <h3 className="text-xl font-black text-white mt-1">
                  {lastCheckConfirmation.displayName}{' '}
                  <span className="text-sm font-mono font-semibold text-emerald-300">
                    ({lastCheckConfirmation.employeeCode} • {lastCheckConfirmation.positionTitle})
                  </span>
                </h3>
                <p className="text-[11px] font-mono text-emerald-400/90 mt-0.5">
                  Sello Digital LFT: {lastCheckConfirmation.signature}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCheckConfirmation(null)}
              className="text-xs font-semibold text-emerald-200 hover:text-white underline self-end sm:self-center"
            >
              Ocultar aviso
            </button>
          </div>
        )}

        {/* Dos Columnas Operativas: 1) Clave de Usuario / Empleado y 2) Lectura de Huella */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Columna 1: Ingreso por Clave de Usuario / No. de Empleado */}
          <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-6 flex flex-col justify-between shadow-xl">
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 flex items-center justify-center">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">Opción 1: Clave de Usuario o Empleado</h2>
                    <p className="text-xs text-slate-400">
                      Digita tu clave (ej. <code className="font-mono font-bold text-indigo-300">EMP-001</code>,{' '}
                      <code className="font-mono font-bold text-indigo-300">002</code>,{' '}
                      <code className="font-mono font-bold text-indigo-300">003</code>) y presiona Enter
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={(e) => void handleKeyCheckIn(e)} className="space-y-4">
                <div className="flex gap-2">
                  <input
                    ref={keyInputRef}
                    type="text"
                    value={employeeKeyInput}
                    onChange={(e) => setEmployeeKeyInput(e.target.value.toUpperCase())}
                    placeholder="EMP-001 / 002 / 003"
                    autoFocus
                    className="flex-1 rounded-2xl border-2 border-slate-700 bg-slate-950 px-4 py-3.5 text-2xl font-mono font-bold tracking-wider text-center text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={checkingIn}
                    className="px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg transition-colors shrink-0"
                  >
                    {checkingIn ? 'Registrando…' : 'Checar (Enter)'}
                  </button>
                </div>

                {/* Teclado Numérico Táctil */}
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {['1', '2', '3', 'EMP-', '4', '5', '6', '0', '7', '8', '9'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setEmployeeKeyInput((prev) =>
                          key === 'EMP-' ? (prev.startsWith('EMP-') ? prev : `EMP-${prev}`) : `${prev}${key}`
                        )
                        keyInputRef.current?.focus()
                      }}
                      className="py-3 rounded-xl bg-slate-800/90 hover:bg-indigo-950/80 border border-slate-700 hover:border-indigo-500/50 text-lg font-mono font-bold text-white transition-colors"
                    >
                      {key}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setEmployeeKeyInput((prev) => prev.slice(0, -1))
                      keyInputRef.current?.focus()
                    }}
                    className="py-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 flex items-center justify-center transition-colors"
                    title="Borrar último carácter"
                  >
                    <Delete className="w-5 h-5" />
                  </button>
                </div>
              </form>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Claves activas: {profiles.map((p) => p.employeeCode).join(', ')}</span>
              <button
                type="button"
                onClick={() => {
                  setEmployeeKeyInput('')
                  keyInputRef.current?.focus()
                }}
                className="text-indigo-400 hover:underline font-medium"
              >
                Limpiar clave
              </button>
            </div>
          </div>

          {/* Columna 2: Espera Activa de Lectura de Huella */}
          <div className="rounded-3xl bg-slate-900/90 border border-slate-800 p-6 flex flex-col justify-between shadow-xl">
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 flex items-center justify-center">
                    <Fingerprint className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">Opción 2: Lectura de Huella Biométrica</h2>
                    <p className="text-xs text-slate-400">
                      Coloca tu dedo en el lector físico USB o en el celular configurado como terminal
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  Sensor Activo
                </span>
              </div>

              {/* Área Visual del Sensor de Huella */}
              <div className="rounded-2xl bg-slate-950 border border-slate-800 p-5 text-center flex flex-col items-center justify-center">
                <div className="w-20 h-20 rounded-full bg-emerald-500/10 border-2 border-emerald-400/50 flex items-center justify-center mb-2.5 shadow-[0_0_30px_rgba(16,185,129,0.2)] animate-pulse">
                  <Fingerprint className="w-11 h-11 text-emerald-400" />
                </div>
                <p className="text-sm font-bold text-white">Esperando Lectura de Huella Digital…</p>
                <p className="text-xs text-slate-400 mt-1">
                  Lector conectado: <strong className="text-emerald-300">{status?.usbScanner.modelName || 'USB HID'}</strong> •
                  O selecciona tu huella directa para checar:
                </p>

                {/* Botones de Lectura Directa de Huella por Colaborador */}
                <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
                  {profiles
                    .filter((p) => p.isActive === 1)
                    .map((emp) => {
                      const nextStage = resolveNextCheckStage(emp.userId)
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          disabled={checkingIn}
                          onClick={() => void handleQuickFingerprintRead(emp)}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900 hover:bg-emerald-950/60 border border-slate-800 hover:border-emerald-500/40 text-left transition-all group"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate group-hover:text-emerald-200">
                              {emp.displayName}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {emp.employeeCode} • Siguiente:{' '}
                              <span className="text-emerald-400 font-semibold">{STAGE_LABELS[nextStage]}</span>
                            </div>
                          </div>
                          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0 group-hover:bg-emerald-500 group-hover:text-slate-950 transition-colors">
                            <Fingerprint className="w-4 h-4" />
                          </div>
                        </button>
                      )
                    })}
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Firma HMAC-SHA256 por evento (Art. 804 LFT)
              </span>
              <span>Presentes en turno: {summary?.currentlyOnFloor ?? 0}</span>
            </div>
          </div>
        </div>
      </main>

      {/* Pie de Ventana Operativa */}
      <footer className="border-t border-slate-800/80 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div>
          Terminal Kiosco de Asistencia Biométrica • Sucursal Principal • Presiona{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono">Esc</kbd> para cerrar esta ventana
        </div>
        <div>
          Sincronización LAN Móvil activa en{' '}
          <code className="font-mono text-indigo-300">{status?.lanWsServer.pwaUrl || 'http://localhost:45890/pair'}</code>
        </div>
      </footer>
    </div>
  )
}
