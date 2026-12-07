import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Fingerprint,
  LogIn,
  LogOut,
  Maximize2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Usb,
  UserPlus,
  Utensils
} from 'lucide-react'
import type {
  AttendanceSummaryResult,
  BiometricAttendanceStage,
  BiometricDeviceRow,
  BiometricEvent,
  BiometricFingerIndex,
  BiometricHardwareStatus,
  BiometricLogRow,
  BiometricProfileRow
} from '@shared/types/pos-api'
import { useAuth } from '../app/AuthProvider'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardKpi,
  Field,
  Input,
  PageHeader,
  Select,
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import { TENANT_ID, getActiveWarehouse, errMessage } from '../lib/helpers'
import { PeripheralConfigPanel } from '../components/modules/access/PeripheralConfigPanel'

type SystemUserItem = {
  id: string
  username: string
  displayName?: string
  display_name?: string
  role: string
}

const STAGE_LABELS: Record<BiometricAttendanceStage, string> = {
  CHECK_IN: 'Entrada Laboral',
  BREAK_START: 'Salida a Comer',
  BREAK_END: 'Regreso de Comida',
  CHECK_OUT: 'Salida de Turno'
}

const FINGER_LABELS: Record<BiometricFingerIndex, string> = {
  RIGHT_INDEX: 'Índice Derecho (Principal)',
  RIGHT_THUMB: 'Pulgar Derecho',
  LEFT_INDEX: 'Índice Izquierdo',
  LEFT_THUMB: 'Pulgar Izquierdo',
  FACE_ID: 'Reconocimiento Facial',
  BIOMETRIC_MOBILE: 'Sensor Biométrico Celular'
}

type EmployeeStatusRow = AttendanceSummaryResult['employeesStatus'][number]

const EMP_STATUS_GROUP_OPTIONS: TableGroupOption<EmployeeStatusRow>[] = [
  { value: 'workSchedule', label: 'Horario LFT', key: (r) => r.workSchedule || 'Sin horario' },
  {
    value: 'lastStage',
    label: 'Estado Actual',
    key: (r) =>
      !r.lastStage
        ? 'Sin Registro Hoy'
        : r.lastStage === 'CHECK_IN' || r.lastStage === 'BREAK_END'
          ? STAGE_LABELS[r.lastStage]
          : r.lastStage === 'BREAK_START'
            ? 'En Comida'
            : 'Jornada Concluida'
  }
]

const LOG_GROUP_OPTIONS: TableGroupOption<BiometricLogRow>[] = [
  {
    value: 'stage',
    label: 'Registro LFT',
    key: (r) => (r.attendanceStage ? STAGE_LABELS[r.attendanceStage] : 'Entrada Laboral')
  },
  {
    value: 'deviceType',
    label: 'Terminal de Lectura',
    key: (r) => (r.deviceType === 'USB_SCANNER' ? 'Lector Biométrico USB' : 'Celular Terminal LAN')
  },
  { value: 'syncStatus', label: 'Sync', key: (r) => r.syncStatus || 'Sin estado' }
]

const PROFILE_GROUP_OPTIONS: TableGroupOption<BiometricProfileRow>[] = [
  { value: 'fingerIndex', label: 'Sensor', key: (r) => FINGER_LABELS[r.fingerIndex] || 'Sin sensor' },
  { value: 'workSchedule', label: 'Jornada', key: (r) => r.workSchedule || 'Sin jornada' }
]

export function ChecadorPage() {
  const { session, can } = useAuth()
  const canManage = can('biometrics.manage')

  const tenantId = session?.tenantId || TENANT_ID
  const warehouseId = getActiveWarehouse()

  const [activeTab, setActiveTab] = useState<'asistencia' | 'perifericos' | 'enrolamiento'>('asistencia')
  const [status, setStatus] = useState<BiometricHardwareStatus | null>(null)
  const [summary, setSummary] = useState<AttendanceSummaryResult | null>(null)
  const [profiles, setProfiles] = useState<BiometricProfileRow[]>([])
  const [devices, setDevices] = useState<BiometricDeviceRow[]>([])
  const [logs, setLogs] = useState<BiometricLogRow[]>([])
  const [users, setUsers] = useState<SystemUserItem[]>([])
  const [hrEmployees, setHrEmployees] = useState<any[]>([])
  const {
    groupBy: statusGroupBy,
    changeGroupBy: changeStatusGroupBy,
    groupedRows: statusGroupedRows,
    toggleGroup: toggleStatusGroup
  } = useTableGrouping(summary?.employeesStatus || [], EMP_STATUS_GROUP_OPTIONS)
  const {
    groupBy: logGroupBy,
    changeGroupBy: changeLogGroupBy,
    groupedRows: logGroupedRows,
    toggleGroup: toggleLogGroup
  } = useTableGrouping(logs, LOG_GROUP_OPTIONS)
  const {
    groupBy: profileGroupBy,
    changeGroupBy: changeProfileGroupBy,
    groupedRows: profileGroupedRows,
    toggleGroup: toggleProfileGroup
  } = useTableGrouping(profiles, PROFILE_GROUP_OPTIONS)
  const [loading, setLoading] = useState(false)
  const [launchingWindow, setLaunchingWindow] = useState(false)
  const [clearingLogs, setClearingLogs] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Checador rápido en bitácora administrativa
  const [selectedUserId, setSelectedUserId] = useState<string>('')
  const [checkingIn, setCheckingIn] = useState(false)

  // Formulario de enrolamiento de empleado (Art. 132 LFT)
  const [enrollUserId, setEnrollUserId] = useState('')
  const [enrollCode, setEnrollCode] = useState('EMP-004')
  const [enrollCurp, setEnrollCurp] = useState('')
  const [enrollNss, setEnrollNss] = useState('')
  const [enrollPosition, setEnrollPosition] = useState('Ejecutivo de Piso')
  const [enrollSchedule, setEnrollSchedule] = useState('L-S 09:00 - 18:00')
  const [enrollFinger, setEnrollFinger] = useState<BiometricFingerIndex>('RIGHT_INDEX')

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [hw, sum, profs, devs, logRows, userRows, emps] = await Promise.all([
        window.posApi.biometric.status({ tenantId }),
        window.posApi.biometric.attendanceSummary({ tenantId }),
        window.posApi.biometric.profilesList({ tenantId }),
        window.posApi.biometric.devicesList({ tenantId }),
        window.posApi.biometric.logsList({ tenantId, actionType: 'ATTENDANCE_CHECKIN', limit: 60 }),
        window.posApi.auth.usersList({ tenantId }).catch(() => [] as SystemUserItem[]),
        window.posApi.hr?.employeesList
          ? window.posApi.hr.employeesList({ tenantId, status: 'active' }).catch(() => [])
          : []
      ])
      setStatus(hw)
      setSummary(sum)
      setProfiles(profs)
      setDevices(devs)
      setLogs(logRows)
      setUsers(userRows)
      setHrEmployees(emps || [])
      if (!selectedUserId && emps && emps.length > 0) {
        setSelectedUserId(emps[0].id)
      } else if (!selectedUserId && profs.length > 0) {
        setSelectedUserId(profs[0].userId)
      }
      if (!enrollUserId && emps && emps.length > 0) {
        setEnrollUserId(emps[0].userId || emps[0].id)
        setEnrollCode(emps[0].employeeCode)
        setEnrollCurp(emps[0].curp || '')
        setEnrollNss(emps[0].nss || '')
        setEnrollPosition(emps[0].positionTitle || 'Colaborador')
      } else if (!enrollUserId && userRows.length > 0) {
        setEnrollUserId(userRows[0].id)
      }
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setLoading(false)
    }
  }, [tenantId, selectedUserId, enrollUserId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Suscripción en tiempo real a eventos del Lector Biométrico USB o Celular Terminal LAN
  useEffect(() => {
    const offEvent = window.posApi.on<BiometricEvent>('pos:biometric:event', (_e, ev) => {
      const stageLabel = ev.attendanceStage ? STAGE_LABELS[ev.attendanceStage] : 'Registro Biométrico'
      setNotice(
        `${stageLabel}: ${ev.displayName} (${ev.employeeCode}) vía ${
          ev.deviceType === 'USB_SCANNER' ? 'Lector Biométrico USB' : 'Celular Terminal LAN'
        } • Firma: ${ev.digitalSignature}`
      )
      void loadAll()
    })

    const offStatus = window.posApi.on<BiometricHardwareStatus>('pos:biometric:status', (_e, st) => {
      setStatus(st)
    })

    return () => {
      offEvent()
      offStatus()
    }
  }, [loadAll])

  const handleLaunchKioskWindow = async () => {
    setLaunchingWindow(true)
    setError('')
    try {
      await window.posApi.biometric.openKioskWindow()
      setNotice('Ventana Operativa lanzada como ventana independiente a pantalla completa.')
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setLaunchingWindow(false)
    }
  }

  const handleAttendanceCheck = async (stage: BiometricAttendanceStage) => {
    const targetUser = selectedUserId || session?.userId
    if (!targetUser) {
      setError('Selecciona un colaborador para registrar su checada')
      return
    }
    setCheckingIn(true)
    setError('')
    try {
      await window.posApi.biometric.attendanceCheck({
        tenantId,
        warehouseId,
        userId: targetUser,
        stage,
        deviceType: 'USB_SCANNER',
        notes: 'Registro en Reloj Checador Biométrico LFT'
      })
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setCheckingIn(false)
    }
  }

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!enrollUserId || !enrollCode.trim()) {
      setError('Selecciona un colaborador e ingresa su código de empleado')
      return
    }
    setError('')
    try {
      await window.posApi.biometric.profileEnroll({
        tenantId,
        userId: enrollUserId,
        employeeCode: enrollCode.trim().toUpperCase(),
        curp: enrollCurp.trim().toUpperCase() || null,
        nss: enrollNss.trim() || null,
        positionTitle: enrollPosition.trim(),
        workSchedule: enrollSchedule.trim(),
        fingerIndex: enrollFinger,
        canOverridePos: false,
        maxDiscountOverride: 0
      })
      setNotice('Plantilla biométrica del trabajador enrolada y cifrada')
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    }
  }

  const handleClearLogs = async () => {
    if (
      !window.confirm(
        '¿Deseas vaciar todos los registros del reloj checador? La bitácora quedará limpia para registrar únicamente la asistencia real de los colaboradores de Recursos Humanos.'
      )
    ) {
      return
    }
    setClearingLogs(true)
    setError('')
    try {
      const res = await window.posApi.biometric.clearLogs({ tenantId })
      setNotice(`Se limpiaron ${res.count} registros del reloj checador correctamente.`)
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setClearingLogs(false)
    }
  }

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="Checador — Control de Entradas y Salidas (LFT)"
        subtitle="Módulo independiente de asistencia laboral conforme al Art. 132 Fracc. XXXIV y Art. 804 Fracc. III de la Ley Federal del Trabajo. Sincronizable con Lector Biométrico Físico o con un Celular como Terminal de Lectura."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleLaunchKioskWindow()}
              disabled={launchingWindow}
              icon={<Maximize2 className="w-4 h-4" />}
            >
              {launchingWindow ? 'Abriendo Ventana…' : 'Lanzar Ventana Operativa (Pantalla Completa)'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setActiveTab('perifericos')}
              icon={<Smartphone className="w-4 h-4" />}
            >
              Vincular Celular / Biométrico
            </Button>
            {canManage && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleClearLogs()}
                disabled={clearingLogs}
                icon={<Trash2 className="w-4 h-4" />}
                title="Elimina registros previos de prueba y deja la bitácora limpia"
              >
                {clearingLogs ? 'Limpiando…' : 'Limpiar Registros'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadAll()}
              disabled={loading}
              icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Actualizar
            </Button>
          </div>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Banner con Botón para Lanzar la Ventana Operativa Independiente a Pantalla Completa */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 border border-indigo-500/30 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-300">
                Modo Kiosco / Terminal Dedicada
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Ventana Independiente a Pantalla Completa
              </span>
            </div>
            <h3 className="text-base font-bold text-white mt-0.5">
              Ventana Operativa con Reloj en Tiempo Real, Clave de Usuario y Lectura de Huella
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Presiona el botón para abrir la ventana independiente a pantalla completa lista para recepción o entrada de personal.
            </p>
          </div>
        </div>
        <Button
          variant="primary"
          size="md"
          onClick={() => void handleLaunchKioskWindow()}
          disabled={launchingWindow}
          icon={<Maximize2 className="w-4 h-4" />}
          className="shrink-0"
        >
          Abrir Ventana Operativa a Pantalla Completa
        </Button>
      </div>

      {/* KPIs de Asistencia y Sincronización de Terminales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <CardKpi
          label="Personal Presente en Turno"
          value={`${summary?.currentlyOnFloor ?? 0} / ${summary?.totalEmployeesEnrolled ?? 0}`}
          subtitle={`${summary?.checkedInToday ?? 0} entradas registradas hoy`}
          accent="primary"
        />
        <CardKpi
          label="Lector Biométrico Físico"
          value={status?.usbScanner.connected ? 'Conectado' : 'Desconectado'}
          subtitle={status?.usbScanner.modelName || 'Sin lector USB/Serial'}
          accent={status?.usbScanner.connected ? 'success' : 'warning'}
        />
        <CardKpi
          label="Celulares como Terminal LAN"
          value={String(status?.lanWsServer.connectedClientsCount ?? 0)}
          subtitle={`URL Terminal: ${status?.lanWsServer.pwaUrl || 'Iniciando...'}`}
          accent="info"
        />
        <CardKpi
          label="Sellos LFT (Art. 132 XXXIV)"
          value={String(logs.length)}
          subtitle={`${summary?.pendingSyncCount ?? 0} pendientes de nube`}
          accent="success"
        />
      </div>

      {/* Navegación de Pestañas Administrativas del Módulo Checador */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('asistencia')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'asistencia'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          1. Bitácora y Asistencia LFT
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('perifericos')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'perifericos'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          2. Periféricos (Lector USB y Celular Terminal)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('enrolamiento')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            activeTab === 'enrolamiento'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          3. Enrolamiento de Empleados ({profiles.length})
        </button>
      </div>

      {activeTab === 'asistencia' && (
        <div className="space-y-6">
          {/* Terminal de Checada Rápida Administrativa y Estado del Personal */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="p-5 space-y-4 border-indigo-200 bg-gradient-to-b from-indigo-50/40 to-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                    <Fingerprint className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Registro Manual / Lector USB</h3>
                    <p className="text-xs text-slate-500">Art. 132 Fracc. XXXIV y Art. 804 LFT</p>
                  </div>
                </div>
                <Badge tone="success">En Línea</Badge>
              </div>

              <Field label="Colaborador Registrado en Recursos Humanos (RRHH)" hint="Solo los empleados dados de alta en RRHH pueden checar asistencia">
                <Select value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
                  {hrEmployees.length > 0
                    ? hrEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.employeeCode} — {emp.fullName} ({emp.positionTitle || 'Colaborador'}) [{emp.departmentName || 'General'}]
                        </option>
                      ))
                    : profiles.map((p) => (
                        <option key={p.userId} value={p.userId}>
                          {p.employeeCode} — {p.displayName} ({p.positionTitle})
                        </option>
                      ))}
                </Select>
              </Field>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={checkingIn}
                  onClick={() => void handleAttendanceCheck('CHECK_IN')}
                  icon={<LogIn className="w-4 h-4" />}
                  className="justify-start"
                >
                  1. Entrada
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={checkingIn}
                  onClick={() => void handleAttendanceCheck('BREAK_START')}
                  icon={<Utensils className="w-4 h-4" />}
                  className="justify-start"
                >
                  2. Salida Comida
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={checkingIn}
                  onClick={() => void handleAttendanceCheck('BREAK_END')}
                  icon={<Clock className="w-4 h-4" />}
                  className="justify-start"
                >
                  3. Regreso Comida
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={checkingIn}
                  onClick={() => void handleAttendanceCheck('CHECK_OUT')}
                  icon={<LogOut className="w-4 h-4" />}
                  className="justify-start"
                >
                  4. Salida Turno
                </Button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Validez Probatoria Laboral (Art. 804 LFT)
                </div>
                <p>
                  Cada checada recibida desde el lector USB o desde el celular configurado como terminal genera un sello{' '}
                  <code className="font-mono font-semibold">LFT132-HMAC-SHA256</code> inalterable.
                </p>
              </div>
            </Card>

            {/* Tabla de Estado de Jornada Diaria por Colaborador */}
            <Card className="lg:col-span-2 p-5 space-y-4">
              <TableToolbar
                title={`Control de Jornada del Día (${summary?.date || ''})`}
                count={summary?.employeesStatus.length ?? 0}
                countLabel="colaboradores"
                icon={<Clock size={15} />}
                groupBy={statusGroupBy}
                onGroupByChange={changeStatusGroupBy}
                groupOptions={EMP_STATUS_GROUP_OPTIONS}
              />

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                      <th className="py-2.5 px-3 data-cell-primary">Empleado</th>
                      <th className="py-2.5 px-3">Horario LFT</th>
                      <th className="py-2.5 px-3 data-cell-date">Entrada</th>
                      <th className="py-2.5 px-3 data-cell-date">Salida</th>
                      <th className="py-2.5 px-3 data-cell-num">Hrs Hoy</th>
                      <th className="py-2.5 px-3">Estado Actual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {statusGroupedRows.map((row) =>
                      row.kind === 'group' ? (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={6}
                          onToggle={() => toggleStatusGroup(row.key)}
                        />
                      ) : (
                        <tr key={row.row.userId} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3 data-cell-primary">
                            <div className="font-bold text-slate-900">{row.row.displayName}</div>
                            <div className="text-[11px] text-slate-500">
                              {row.row.employeeCode} • {row.row.positionTitle}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-slate-600">{row.row.workSchedule}</td>
                          <td className="py-3 px-3 font-mono text-slate-700 data-cell-date">
                            {row.row.checkInAt
                              ? new Date(row.row.checkInAt).toLocaleTimeString('es-MX', {
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                              : '-'}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-700 data-cell-date">
                            {row.row.checkOutAt
                              ? new Date(row.row.checkOutAt).toLocaleTimeString('es-MX', {
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                              : '-'}
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-900 data-cell-num">{row.row.workedHoursToday.toFixed(2)} h</td>
                          <td className="py-3 px-3">
                            {!row.row.lastStage ? (
                              <Badge tone="neutral">Sin Registro Hoy</Badge>
                            ) : row.row.lastStage === 'CHECK_IN' || row.row.lastStage === 'BREAK_END' ? (
                              <Badge tone="success">{STAGE_LABELS[row.row.lastStage]}</Badge>
                            ) : row.row.lastStage === 'BREAK_START' ? (
                              <Badge tone="warning">En Comida</Badge>
                            ) : (
                              <Badge tone="info">Jornada Concluida</Badge>
                            )}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Bitácora de Checadas Biométricas con Sello Digital LFT */}
          <Card className="p-5 space-y-4">
            <TableToolbar
              title="Bitácora de Entradas, Comidas y Salidas con Firma Digital LFT"
              count={logs.length}
              countLabel="registros"
              icon={<Fingerprint size={15} />}
              groupBy={logGroupBy}
              onGroupByChange={changeLogGroupBy}
              groupOptions={LOG_GROUP_OPTIONS}
            />

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                    <th className="py-2.5 px-3 data-cell-date">Fecha / Hora</th>
                    <th className="py-2.5 px-3 data-cell-primary">Colaborador</th>
                    <th className="py-2.5 px-3">Terminal de Lectura</th>
                    <th className="py-2.5 px-3">Registro LFT</th>
                    <th className="py-2.5 px-3">Puntualidad</th>
                    <th className="py-2.5 px-3 data-cell-num">Confianza</th>
                    <th className="py-2.5 px-3">Firma Criptográfica (Art. 132 XXXIV)</th>
                    <th className="py-2.5 px-3">Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {logGroupedRows.map((row) =>
                    row.kind === 'group' ? (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={8}
                        onToggle={() => toggleLogGroup(row.key)}
                      />
                    ) : (
                      <tr key={row.row.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap data-cell-date">
                          {new Date(row.row.eventTimestamp).toLocaleString('es-MX')}
                        </td>
                        <td className="py-2.5 px-3 data-cell-primary">
                          <div className="font-bold text-slate-900">{row.row.displayName}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.row.employeeCode} • {row.row.positionTitle}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                            {row.row.deviceType === 'USB_SCANNER' ? (
                              <Usb className="w-3.5 h-3.5 text-indigo-600" />
                            ) : (
                              <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                            {row.row.deviceType === 'USB_SCANNER' ? 'Lector Biométrico USB' : 'Celular Terminal LAN'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            tone={
                              row.row.attendanceStage === 'CHECK_IN' || row.row.attendanceStage === 'BREAK_END'
                                ? 'success'
                                : row.row.attendanceStage === 'BREAK_START'
                                ? 'warning'
                                : 'info'
                            }
                          >
                            {row.row.attendanceStage ? STAGE_LABELS[row.row.attendanceStage] : 'Entrada Laboral'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3">
                          {row.row.metadata?.punctuality === 'RETARDO' ? (
                            <Badge tone="warning">Retardo</Badge>
                          ) : (
                            <Badge tone="success">A Tiempo</Badge>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-emerald-700 data-cell-num">
                          {row.row.confidenceScore.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3">
                          <code className="text-[10px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                            {row.row.digitalSignature}
                          </code>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge tone={row.row.syncStatus === 'synced' ? 'success' : 'info'}>{row.row.syncStatus}</Badge>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'perifericos' && (
        <PeripheralConfigPanel
          hwStatus={status}
          devices={devices}
          profiles={profiles}
          canManage={canManage}
          onRefresh={loadAll}
        />
      )}

      {activeTab === 'enrolamiento' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Enrolar Huella / Rostro de Empleado</h3>
                <p className="text-xs text-slate-500">Vincula al trabajador con su plantilla biométrica cifrada</p>
              </div>
            </div>

            <form onSubmit={(e) => void handleEnrollSubmit(e)} className="space-y-3">
              <Field label="Colaborador del Sistema">
                <Select value={enrollUserId} onChange={(e) => setEnrollUserId(e.target.value)}>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName || u.display_name || u.username} (@{u.username} — {u.role})
                    </option>
                  ))}
                </Select>
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="No. Empleado (LFT)">
                  <Input
                    value={enrollCode}
                    onChange={(e) => setEnrollCode(e.target.value)}
                    placeholder="EMP-004"
                    required
                  />
                </Field>
                <Field label="Puesto Laboral">
                  <Input
                    value={enrollPosition}
                    onChange={(e) => setEnrollPosition(e.target.value)}
                    placeholder="Cajero / Almacén"
                    required
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="CURP (Opcional)">
                  <Input
                    value={enrollCurp}
                    onChange={(e) => setEnrollCurp(e.target.value)}
                    placeholder="18 caracteres"
                  />
                </Field>
                <Field label="NSS IMSS (Opcional)">
                  <Input
                    value={enrollNss}
                    onChange={(e) => setEnrollNss(e.target.value)}
                    placeholder="11 dígitos"
                  />
                </Field>
              </div>

              <Field label="Jornada / Horario Asignado (Art. 804 LFT)">
                <Input
                  value={enrollSchedule}
                  onChange={(e) => setEnrollSchedule(e.target.value)}
                  placeholder="L-S 09:00 - 18:00"
                />
              </Field>

              <Field label="Dedo / Sensor de Referencia">
                <Select
                  value={enrollFinger}
                  onChange={(e) => setEnrollFinger(e.target.value as BiometricFingerIndex)}
                >
                  {Object.entries(FINGER_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Button type="submit" variant="primary" className="w-full" icon={<Fingerprint className="w-4 h-4" />}>
                Capturar y Guardar Plantilla Cifrada
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-2 p-5 space-y-4">
            <TableToolbar
              title="Padrón Biométrico de Trabajadores Activos"
              count={profiles.length}
              countLabel="perfiles"
              icon={<Fingerprint size={15} />}
              groupBy={profileGroupBy}
              onGroupByChange={changeProfileGroupBy}
              groupOptions={PROFILE_GROUP_OPTIONS}
            />

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                    <th className="py-2.5 px-3 data-cell-primary">Código / Empleado</th>
                    <th className="py-2.5 px-3">CURP / NSS</th>
                    <th className="py-2.5 px-3">Jornada</th>
                    <th className="py-2.5 px-3">Sensor / Hash Plantilla</th>
                    <th className="py-2.5 px-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {profileGroupedRows.map((row) =>
                    row.kind === 'group' ? (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={5}
                        onToggle={() => toggleProfileGroup(row.key)}
                      />
                    ) : (
                      <tr key={row.row.id} className="hover:bg-slate-50">
                        <td className="py-3 px-3 data-cell-primary">
                          <div className="font-bold text-slate-900">
                            {row.row.employeeCode} - {row.row.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.row.positionTitle}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                          <div>{row.row.curp || 'Sin CURP'}</div>
                          <div className="text-slate-400">NSS: {row.row.nss || '-'}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600">{row.row.workSchedule}</td>
                        <td className="py-3 px-3">
                          <div className="text-[11px] font-semibold text-slate-700">{FINGER_LABELS[row.row.fingerIndex]}</div>
                          <code className="text-[10px] font-mono text-slate-400">
                            SHA256: {row.row.templateHash.slice(0, 18)}…
                          </code>
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone="success">
                            <CheckCircle2 className="w-3 h-3 mr-1 inline" />
                            Activo
                          </Badge>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
