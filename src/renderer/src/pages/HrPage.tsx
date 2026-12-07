import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  DollarSign,
  FileText,
  Hammer,
  Plus,
  Printer,
  Scissors,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { PieceworkTab } from '../components/hr/PieceworkTab'
import { ROLES, ROLE_KEYS, type Role } from '@shared/auth/permissions'
import { TENANT_ID, errMessage, money } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  CardKpi,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import type {
  CompanyDynamicConfig,
  HrContractType,
  HrDepartmentRow,
  HrEmployeeRow,
  HrEmployeeStatus,
  HrIncidentRow,
  HrIncidentType,
  HrPaymentPeriod,
  HrPayrollItemLine,
  HrPayrollRow,
  HrStatsSummary
} from '@shared/types/pos-api'

type HrTab = 'employees' | 'incidents' | 'payrolls' | 'departments' | 'destajos'
type SchemeFilter = 'all' | 'payroll' | 'piecework' | 'freelance'

const CONTRACT_LABELS: Record<HrContractType, { label: string; badgeTone: 'brand' | 'warning' | 'success' | 'neutral' }> = {
  indeterminado: { label: 'Nómina Fija (LFT)', badgeTone: 'brand' },
  temporal: { label: 'Nómina Temporal', badgeTone: 'brand' },
  prueba: { label: 'Periodo de Prueba', badgeTone: 'neutral' },
  destajo: { label: 'A Destajo (Por Par/Pieza)', badgeTone: 'warning' },
  mixto: { label: 'Mixto (Base + Destajo)', badgeTone: 'warning' },
  freelance: { label: 'Freelancer / Externo', badgeTone: 'success' },
  honorarios: { label: 'Honorarios / Iguala', badgeTone: 'success' }
}

const INCIDENT_LABELS: Record<
  HrIncidentType,
  { label: string; tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  piecework: { label: '🔨 Producción a Destajo (Pares/Piezas)', tone: 'warning' },
  freelance_fee: { label: '💼 Entregable / Honorario Freelance', tone: 'brand' },
  vacation: { label: '🏖️ Vacaciones LFT', tone: 'success' },
  permission: { label: '📋 Permiso con/sin goce', tone: 'neutral' },
  incapacity: { label: '🏥 Incapacidad IMSS', tone: 'warning' },
  absence: { label: '❌ Falta Injustificada', tone: 'danger' },
  bonus: { label: '⭐ Bono / Premio Productividad', tone: 'success' },
  overtime: { label: '⏱️ Horas Extra', tone: 'brand' },
  deduction: { label: '➖ Descuento / Abono Préstamo', tone: 'danger' },
  administrative_act: { label: '⚠️ Acta Administrativa', tone: 'danger' }
}

const EMPLOYEE_GROUP_OPTIONS: TableGroupOption<HrEmployeeRow>[] = [
  {
    value: 'department',
    label: 'Departamento',
    key: (emp) => emp.departmentName || 'General'
  },
  {
    value: 'contractType',
    label: 'Esquema de Pago',
    key: (emp) => CONTRACT_LABELS[emp.contractType]?.label || emp.contractType
  },
  {
    value: 'active',
    label: 'Situación',
    key: (emp) =>
      emp.status === 'active'
        ? 'Activo'
        : emp.status === 'on_leave'
          ? 'Vacaciones/Permiso'
          : 'Baja'
  }
]

const INCIDENT_GROUP_OPTIONS: TableGroupOption<HrIncidentRow>[] = [
  {
    value: 'incidentType',
    label: 'Tipo de Registro',
    key: (inc) => INCIDENT_LABELS[inc.incidentType]?.label || inc.incidentType
  },
  {
    value: 'employee',
    label: 'Colaborador',
    key: (inc) => inc.employeeName || inc.employeeCode || 'Sin colaborador'
  }
]

const PAYROLL_GROUP_OPTIONS: TableGroupOption<HrPayrollRow>[] = [
  {
    value: 'status',
    label: 'Estado',
    key: (p) => (p.status === 'paid' ? 'PAGADA' : 'ABIERTA')
  },
  {
    value: 'period',
    label: 'Periodo',
    key: (p) => p.periodLabel || 'Sin periodo'
  }
]

const DEPARTMENT_GROUP_OPTIONS: TableGroupOption<HrDepartmentRow>[] = [
  {
    value: 'departmentName',
    label: 'Departamento',
    key: (dep) => dep.name || 'Sin departamento'
  }
]

export function HrPage() {
  const { can, session } = useAuth()
  const canManage = can('hr.manage')
  const tenantId = session?.tenantId || TENANT_ID
  const { warehouses } = useWarehouses()

  const [activeTab, setActiveTab] = useState<HrTab>('employees')
  const [schemeFilter, setSchemeFilter] = useState<SchemeFilter>('all')
  const [search, setSearch] = useState('')
  const [depFilter, setDepFilter] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [stats, setStats] = useState<HrStatsSummary | null>(null)
  const [departments, setDepartments] = useState<HrDepartmentRow[]>([])
  const [employees, setEmployees] = useState<HrEmployeeRow[]>([])
  const [incidents, setIncidents] = useState<HrIncidentRow[]>([])
  const [payrolls, setPayrolls] = useState<HrPayrollRow[]>([])
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)

  // Modal Expediente de Colaborador
  const [empModalOpen, setEmpModalOpen] = useState(false)
  const [savingEmp, setSavingEmp] = useState(false)
  const [empForm, setEmpForm] = useState({
    id: '',
    employeeCode: '',
    departmentId: '',
    warehouseId: 'wh-main',
    firstName: '',
    lastName: '',
    positionTitle: 'Operador General',
    contractType: 'indeterminado' as HrContractType,
    paymentPeriod: 'semanal' as HrPaymentPeriod,
    baseSalary: 2800,
    dailySalary: 400,
    pieceRate: 0,
    pieceUnit: 'par',
    workSchedule: 'L-S 08:00 - 17:00',
    hireDate: new Date().toISOString().slice(0, 10),
    curp: '',
    rfc: '',
    nss: '',
    phone: '',
    email: '',
    bankName: '',
    bankClabe: '',
    status: 'active' as HrEmployeeStatus,
    notes: '',
    createSystemUser: false,
    systemUsername: '',
    systemPassword: '',
    systemRole: 'cashier' as Role
  })

  // Modal Incidencia / Destajo / Freelance
  const [incModalOpen, setIncModalOpen] = useState(false)
  const [savingInc, setSavingInc] = useState(false)
  const [incForm, setIncForm] = useState({
    id: '',
    employeeId: '',
    incidentType: 'piecework' as HrIncidentType,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    daysCount: 12,
    amount: 0,
    status: 'approved' as 'pending' | 'approved' | 'rejected' | 'applied',
    reason: '',
    approvedBy: 'Recursos Humanos',
    notes: ''
  })

  // Modal Pre-Nómina + Liquidación Destajo/Freelance
  const [payModalOpen, setPayModalOpen] = useState(false)
  const [savingPay, setSavingPay] = useState(false)
  const [payForm, setPayForm] = useState({
    id: '',
    periodLabel: `Semana ${new Date().toISOString().slice(0, 10)} · Nómina, Destajo y Freelance`,
    periodType: 'semanal' as 'semanal' | 'quincenal' | 'mensual',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    notes: '',
    items: [] as HrPayrollItemLine[]
  })

  // Modal Recibo Imprimible de Nómina
  const [printPayroll, setPrintPayroll] = useState<HrPayrollRow | null>(null)

  // Modal Departamento
  const [depModalOpen, setDepModalOpen] = useState(false)
  const [savingDep, setSavingDep] = useState(false)
  const [depForm, setDepForm] = useState({
    id: '',
    code: '',
    name: '',
    managerName: '',
    description: ''
  })

  const loadAll = useCallback(async () => {
    if (!window.posApi?.hr) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const [st, deps, emps, incs, pays, comp] = await Promise.all([
        window.posApi.hr.stats({ tenantId: TENANT_ID }),
        window.posApi.hr.departmentsList({ tenantId: TENANT_ID }),
        window.posApi.hr.employeesList({ tenantId: TENANT_ID }),
        window.posApi.hr.incidentsList({ tenantId: TENANT_ID }),
        window.posApi.hr.payrollsList({ tenantId: TENANT_ID }),
        window.posApi.system?.getCompanyConfig
          ? window.posApi.system.getCompanyConfig({ tenantId: TENANT_ID })
          : Promise.resolve(null)
      ])
      setStats(st)
      setDepartments(deps || [])
      setEmployees(emps || [])
      setIncidents(incs || [])
      setPayrolls(pays || [])
      if (comp) setCompanyCfg(comp)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase()
    return employees.filter((emp) => {
      if (depFilter && emp.departmentId !== depFilter) return false
      if (schemeFilter === 'payroll' && !['indeterminado', 'temporal', 'prueba'].includes(emp.contractType)) {
        return false
      }
      if (schemeFilter === 'piecework' && !['destajo', 'mixto'].includes(emp.contractType)) {
        return false
      }
      if (schemeFilter === 'freelance' && !['freelance', 'honorarios'].includes(emp.contractType)) {
        return false
      }
      if (!q) return true
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.positionTitle.toLowerCase().includes(q) ||
        (emp.departmentName || '').toLowerCase().includes(q)
      )
    })
  }, [employees, depFilter, schemeFilter, search])

  const {
    groupBy: employeeGroupBy,
    changeGroupBy: changeEmployeeGroupBy,
    groupedRows: employeeTableRows,
    toggleGroup: toggleEmployeeGroup
  } = useTableGrouping(filteredEmployees, EMPLOYEE_GROUP_OPTIONS)
  const {
    groupBy: incidentGroupBy,
    changeGroupBy: changeIncidentGroupBy,
    groupedRows: incidentTableRows,
    toggleGroup: toggleIncidentGroup
  } = useTableGrouping(incidents, INCIDENT_GROUP_OPTIONS, (inc) => Number(inc.amount) || 0)
  const {
    groupBy: payrollGroupBy,
    changeGroupBy: changePayrollGroupBy,
    groupedRows: payrollTableRows,
    toggleGroup: togglePayrollGroup
  } = useTableGrouping(payrolls, PAYROLL_GROUP_OPTIONS, (p) => Number(p.totalNet) || 0)
  const {
    groupBy: departmentGroupBy,
    changeGroupBy: changeDepartmentGroupBy,
    groupedRows: departmentTableRows,
    toggleGroup: toggleDepartmentGroup
  } = useTableGrouping(departments, DEPARTMENT_GROUP_OPTIONS, (dep) => Number(dep.employeesCount) || 0)

  function computeNextEmployeeCode(contract: HrContractType = 'indeterminado'): string {
    const isFree = contract === 'freelance' || contract === 'honorarios'
    const prefix = isFree ? 'FREE' : 'EMP'
    let maxNum = 0
    for (const emp of employees) {
      const code = (emp.employeeCode || '').toUpperCase()
      const match = code.match(/(\d+)/)
      if (match) {
        const num = parseInt(match[1], 10)
        if (num > maxNum) maxNum = num
      }
    }
    const nextNum = maxNum > 0 ? maxNum + 1 : employees.length + 1
    let candidate = `${prefix}-${String(nextNum).padStart(3, '0')}`
    let i = nextNum
    while (employees.some((e) => (e.employeeCode || '').toUpperCase() === candidate)) {
      i++
      candidate = `${prefix}-${String(i).padStart(3, '0')}`
    }
    return candidate
  }

  function openNewEmployee(defaultContract: HrContractType = 'indeterminado') {
    const isDestajo = defaultContract === 'destajo'
    const isFree = defaultContract === 'freelance' || defaultContract === 'honorarios'
    const nextCode = computeNextEmployeeCode(defaultContract)
    setEmpForm({
      id: '',
      employeeCode: nextCode,
      departmentId: departments[0]?.id || '',
      warehouseId: warehouses[0]?.id || 'wh-main',
      firstName: '',
      lastName: '',
      positionTitle: isDestajo
        ? 'Cortador / Pespuntador a Destajo'
        : isFree
          ? 'Especialista / Consultor Freelance'
          : 'Operador General',
      contractType: defaultContract,
      paymentPeriod: isDestajo ? 'destajo' : isFree ? 'proyecto' : 'semanal',
      baseSalary: isDestajo ? 0 : isFree ? 2500 : 2800,
      dailySalary: isDestajo || isFree ? 0 : 400,
      pieceRate: isDestajo ? 14.5 : isFree ? 650 : 0,
      pieceUnit: isFree ? 'entregable' : 'par',
      workSchedule: isFree ? 'Remoto / Por Entregable' : 'L-S 08:00 - 17:00',
      hireDate: new Date().toISOString().slice(0, 10),
      curp: '',
      rfc: '',
      nss: '',
      phone: '',
      email: '',
      bankName: '',
      bankClabe: '',
      status: 'active',
      notes: '',
      createSystemUser: false,
      systemUsername: '',
      systemPassword: '',
      systemRole: 'cashier'
    })
    setEmpModalOpen(true)
  }

  function openEditEmployee(emp: HrEmployeeRow) {
    setEmpForm({
      id: emp.id,
      employeeCode: emp.employeeCode,
      departmentId: emp.departmentId || '',
      warehouseId: emp.warehouseId || 'wh-main',
      firstName: emp.firstName,
      lastName: emp.lastName,
      positionTitle: emp.positionTitle,
      contractType: emp.contractType,
      paymentPeriod: emp.paymentPeriod,
      baseSalary: emp.baseSalary,
      dailySalary: emp.dailySalary,
      pieceRate: emp.pieceRate,
      pieceUnit: emp.pieceUnit || 'par',
      workSchedule: emp.workSchedule || '',
      hireDate: emp.hireDate,
      curp: emp.curp || '',
      rfc: emp.rfc || '',
      nss: emp.nss || '',
      phone: emp.phone || '',
      email: emp.email || '',
      bankName: emp.bankName || '',
      bankClabe: emp.bankClabe || '',
      status: emp.status,
      notes: emp.notes || '',
      createSystemUser: false,
      systemUsername: emp.username || '',
      systemPassword: '',
      systemRole: 'cashier'
    })
    setEmpModalOpen(true)
  }

  async function handleSaveEmployee(e: FormEvent) {
    e.preventDefault()
    if (!canManage || savingEmp) return
    setSavingEmp(true)
    setError('')
    setNotice('')
    try {
      await window.posApi.hr.employeeSave({
        ...empForm,
        tenantId: TENANT_ID,
        id: empForm.id || undefined
      })
      setEmpModalOpen(false)
      setNotice(
        empForm.createSystemUser
          ? 'Expediente y usuario de sistema creados y sincronizados con las tablas de autenticación.'
          : 'Expediente del colaborador guardado correctamente.'
      )
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSavingEmp(false)
    }
  }

  function openNewIncident(defaultType: HrIncidentType = 'piecework', preselectedEmp?: HrEmployeeRow) {
    const emp = preselectedEmp || employees[0]
    const rate = emp ? Number(emp.pieceRate || 0) : 0
    const defaultUnits = defaultType === 'piecework' ? 60 : 1
    setIncForm({
      id: '',
      employeeId: emp?.id || '',
      incidentType: defaultType,
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date().toISOString().slice(0, 10),
      daysCount: defaultUnits,
      amount:
        defaultType === 'piecework' || defaultType === 'freelance_fee'
          ? Math.round(defaultUnits * rate * 100) / 100
          : 0,
      status: 'approved',
      reason:
        defaultType === 'piecework'
          ? `Producción a destajo (${defaultUnits} ${emp?.pieceUnit || 'pares'})`
          : defaultType === 'freelance_fee'
            ? 'Entregable de servicio profesional freelance'
            : '',
      approvedBy: 'Recursos Humanos',
      notes: ''
    })
    setIncModalOpen(true)
  }

  async function handleSaveIncident(e: FormEvent) {
    e.preventDefault()
    if (!canManage || savingInc) return
    setSavingInc(true)
    setError('')
    try {
      await window.posApi.hr.incidentSave({
        ...incForm,
        tenantId: TENANT_ID,
        id: incForm.id || undefined
      })
      setIncModalOpen(false)
      setNotice('Registro de destajo / incidencia guardado.')
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSavingInc(false)
    }
  }

  function buildInitialPayrollItems(
    periodType: 'semanal' | 'quincenal' | 'mensual',
    startDate: string,
    endDate: string
  ): HrPayrollItemLine[] {
    const defaultDays = periodType === 'semanal' ? 7 : periodType === 'quincenal' ? 15 : 30
    return employees
      .filter((e) => e.status !== 'terminated')
      .map((emp) => {
        const empIncs = incidents.filter(
          (i) =>
            i.employeeId === emp.id &&
            i.status !== 'rejected' &&
            i.startDate >= startDate &&
            i.startDate <= endDate
        )
        const absenceDays = empIncs
          .filter((i) => i.incidentType === 'absence')
          .reduce((s, i) => s + Number(i.daysCount || 0), 0)
        const workedDays = emp.contractType === 'destajo' ? 0 : Math.max(0, defaultDays - absenceDays)

        let basePay = 0
        if (emp.contractType === 'freelance' || emp.contractType === 'honorarios') {
          basePay = Math.round(Number(emp.baseSalary || 0) * 100) / 100
        } else if (emp.contractType === 'destajo') {
          basePay = Math.round(Number(emp.baseSalary || 0) * 100) / 100
        } else {
          basePay = Math.round(workedDays * Number(emp.dailySalary || 0) * 100) / 100
        }

        const pieceIncs = empIncs.filter(
          (i) => i.incidentType === 'piecework' || i.incidentType === 'freelance_fee'
        )
        const piecesProduced = pieceIncs.reduce((s, i) => s + Number(i.daysCount || 0), 0)
        const pieceRate = Number(emp.pieceRate || 0)
        const pieceworkPay = Math.round(piecesProduced * pieceRate * 100) / 100

        const bonuses = empIncs
          .filter((i) => i.incidentType === 'bonus')
          .reduce((s, i) => s + Number(i.amount || 0), 0)
        const overtimePay = empIncs
          .filter((i) => i.incidentType === 'overtime')
          .reduce((s, i) => s + Number(i.amount || 0), 0)
        const deductionIncs = empIncs.filter((i) => i.incidentType === 'deduction' || i.incidentType === 'absence')
        const deductions = deductionIncs.reduce(
          (s, i) =>
            s +
            (i.incidentType === 'absence' && emp.contractType !== 'destajo'
              ? Number(i.daysCount || 0) * Number(emp.dailySalary || 0)
              : Number(i.amount || 0)),
          0
        )
        const deductionConcept = deductionIncs.length > 0
          ? deductionIncs.map((i) => i.reason || (i.incidentType === 'absence' ? 'Falta / Retardo LFT' : 'Descuento')).filter(Boolean).join(', ')
          : ''
        const netPay = Math.max(
          0,
          Math.round((basePay + pieceworkPay + bonuses + overtimePay - deductions) * 100) / 100
        )

        return {
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          positionTitle: emp.positionTitle,
          departmentName: emp.departmentName || 'General',
          contractType: emp.contractType,
          paymentPeriod: emp.paymentPeriod,
          workedDays,
          dailySalary: Number(emp.dailySalary || 0),
          basePay,
          piecesProduced,
          pieceRate,
          pieceUnit: emp.pieceUnit || 'par',
          pieceworkPay,
          bonuses,
          overtimePay,
          deductions: Math.round(deductions * 100) / 100,
          deductionConcept,
          netPay
        }
      })
  }

  function openNewPayroll() {
    const today = new Date().toISOString().slice(0, 10)
    const items = buildInitialPayrollItems('semanal', today, today)
    setPayForm({
      id: '',
      periodLabel: `Corte Semanal (${today}) · Nómina, Destajo y Freelance`,
      periodType: 'semanal',
      startDate: today,
      endDate: today,
      notes: 'Incluye sueldos base LFT, liquidación de pares a destajo y honorarios freelance.',
      items
    })
    setPayModalOpen(true)
  }

  function updatePayrollLine(idx: number, patch: Partial<HrPayrollItemLine>) {
    setPayForm((prev) => {
      const nextItems = prev.items.map((line, i) => {
        if (i !== idx) return line
        const updated = { ...line, ...patch }
        const isFreeOrDestajo =
          updated.contractType === 'freelance' ||
          updated.contractType === 'honorarios' ||
          updated.contractType === 'destajo'
        const basePay =
          patch.basePay !== undefined
            ? Number(patch.basePay)
            : isFreeOrDestajo
              ? Number(updated.basePay || 0)
              : Math.round(Number(updated.workedDays || 0) * Number(updated.dailySalary || 0) * 100) / 100
        const pieceworkPay =
          Math.round(Number(updated.piecesProduced || 0) * Number(updated.pieceRate || 0) * 100) / 100
        const netPay = Math.max(
          0,
          Math.round(
            (basePay +
              pieceworkPay +
              Number(updated.bonuses || 0) +
              Number(updated.overtimePay || 0) -
              Number(updated.deductions || 0)) *
              100
          ) / 100
        )
        return { ...updated, basePay, pieceworkPay, netPay }
      })
      return { ...prev, items: nextItems }
    })
  }

  async function handleSavePayroll(e: FormEvent) {
    e.preventDefault()
    if (!canManage || savingPay) return
    setSavingPay(true)
    setError('')
    try {
      await window.posApi.hr.payrollSave({
        ...payForm,
        tenantId: TENANT_ID,
        id: payForm.id || undefined
      })
      setPayModalOpen(false)
      setNotice('Pre-nómina y liquidación de destajo/freelance guardada.')
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSavingPay(false)
    }
  }

  async function handleMarkPayrollPaid(id: string) {
    try {
      await window.posApi.hr.payrollUpdateStatus({
        tenantId: TENANT_ID,
        id,
        status: 'paid'
      })
      setNotice('Nómina marcada como PAGADA.')
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    }
  }

  async function handleSaveDepartment(e: FormEvent) {
    e.preventDefault()
    if (!canManage || savingDep) return
    setSavingDep(true)
    setError('')
    try {
      await window.posApi.hr.departmentSave({
        ...depForm,
        tenantId: TENANT_ID,
        id: depForm.id || undefined
      })
      setDepModalOpen(false)
      setNotice('Departamento guardado.')
      await loadAll()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSavingDep(false)
    }
  }

  return (
    <div className="p-6 space-y-5">
      <PageHeader
        title="Recursos Humanos (RRHH): Nómina, Destajo y Freelancers"
        subtitle="Gestión integral de expedientes laborales, trabajadores por sueldo fijo, pago a destajo por par/pieza, esquema mixto y freelancers."
        helpSectionId="hr"
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<Hammer size={15} />}
                onClick={() => openNewIncident('piecework')}
              >
                Capturar Destajo / Pares
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<DollarSign size={15} />}
                onClick={openNewPayroll}
              >
                Generar Pre-Nómina
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<UserPlus size={15} />}
                onClick={() => openNewEmployee('indeterminado')}
              >
                Nuevo Colaborador
              </Button>
            </div>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* TARJETAS KPI DE RECURSOS HUMANOS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <CardKpi
          label="Plantilla Activa Total"
          value={stats?.activeEmployees ?? employees.length}
          subtitle={`${stats?.payrollEmployeesCount ?? 0} Nómina · ${stats?.pieceworkEmployeesCount ?? 0} Destajo/Mixto · ${stats?.freelanceEmployeesCount ?? 0} Freelance`}
          accent="primary"
        />
        <CardKpi
          label="En Vacaciones / Permiso"
          value={stats?.onLeaveEmployees ?? 0}
          subtitle={`${stats?.openIncidents ?? incidents.length} registros e incidencias en periodo`}
          accent="warning"
        />
        <CardKpi
          label="Departamentos Operativos"
          value={stats?.departmentsCount ?? departments.length}
          subtitle={`${stats?.biometricEnrolledCount ?? 0} enrolados en Checador Biométrico`}
          accent="info"
        />
        <CardKpi
          label="Base Nómina Fija Semanal"
          value={money(stats?.weeklyPayrollEstimate ?? 0)}
          subtitle="+ Liquidación variable de Destajo y Freelance"
          accent="success"
        />
      </div>

      {/* BARRA DE PESTAÑAS DEL MÓDULO RRHH */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('employees')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'employees'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Users size={15} />
          1. Expedientes de Personal ({employees.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('incidents')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'incidents'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Hammer size={15} />
          2. Destajo, Entregables e Incidencias ({incidents.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payrolls')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'payrolls'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <DollarSign size={15} />
          3. Pre-Nómina, Destajo y Recibos ({payrolls.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('departments')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'departments'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Building2 size={15} />
          4. Departamentos y Áreas ({departments.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('destajos')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'destajos'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Scissors size={15} />
          5. Destajos por Fracción LFT (Manufactura)
        </button>
      </div>

      {/* PESTAÑA 1: EXPEDIENTES DE PERSONAL (NÓMINA, DESTAJO, MIXTO Y FREELANCE) */}
      {activeTab === 'employees' ? (
        <Card>
          <TableToolbar
            title="Directorio de Colaboradores por Esquema de Pago"
            count={filteredEmployees.length}
            countLabel="colaboradores"
            icon={<Users size={15} />}
            primaryAction={
              canManage ? (
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => openNewEmployee('destajo')}>
                    + Alta Destajo
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openNewEmployee('freelance')}>
                    + Alta Freelancer
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => openNewEmployee('indeterminado')}>
                    + Alta Nómina
                  </Button>
                </div>
              ) : null
            }
            filters={
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all', label: 'Todos los Esquemas' },
                    { id: 'payroll', label: '🏢 Nómina Fija (LFT)' },
                    { id: 'piecework', label: '🔨 A Destajo / Mixto' },
                    { id: 'freelance', label: '💼 Freelancers / Honorarios' }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSchemeFilter(f.id as SchemeFilter)}
                      className={`px-2.5 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                        schemeFilter === f.id
                          ? 'bg-brand-600 text-white'
                          : 'bg-surface text-ink-soft border border-line hover:bg-surface-sunken'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
                  />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nombre, código o puesto..."
                    className="pl-8 h-9 text-xs w-[260px]"
                  />
                </div>
                <Select
                  value={depFilter}
                  onChange={(e) => setDepFilter(e.target.value)}
                  className="h-9 text-xs w-44"
                >
                  <option value="">Todos los Deptos.</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </>
            }
            groupBy={employeeGroupBy}
            onGroupByChange={changeEmployeeGroupBy}
            groupOptions={EMPLOYEE_GROUP_OPTIONS}
          />

          {loading ? (
            <SkeletonRows rows={5} cols={7} />
          ) : filteredEmployees.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Sin colaboradores en este filtro"
              description="Registra personal de nómina, cortadores/pespuntadores a destajo o freelancers."
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Código</TH>
                  <TH>Colaborador</TH>
                  <TH>Departamento / Puesto</TH>
                  <TH>Esquema de Pago</TH>
                  <TH className="data-cell-num">Sueldo Base / Tarifa Destajo</TH>
                  <TH>Acceso ERP</TH>
                  <TH>Estado</TH>
                  {canManage ? <TH align="right" className="data-cell-actions">Acciones</TH> : null}
                </TR>
              </THead>
              <TBody>
                {employeeTableRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={canManage ? 8 : 7}
                        onToggle={() => toggleEmployeeGroup(row.key)}
                      />
                    )
                  }
                  const emp = row.row
                  const cInfo = CONTRACT_LABELS[emp.contractType] || {
                    label: emp.contractType,
                    badgeTone: 'neutral'
                  }
                  return (
                    <TR key={emp.id}>
                      <TD className="data-cell-primary font-mono text-xs font-bold text-ink">{emp.employeeCode}</TD>
                      <TD>
                        <div className="font-semibold text-xs text-ink">{emp.fullName}</div>
                        <div className="text-[11px] text-ink-muted">
                          {emp.phone || emp.email || emp.curp || 'Sin contacto'}
                        </div>
                      </TD>
                      <TD>
                        <div className="text-xs font-medium text-ink">{emp.positionTitle}</div>
                        <div className="text-[11px] text-ink-muted">{emp.departmentName || 'General'}</div>
                      </TD>
                      <TD>
                        <Badge tone={cInfo.badgeTone}>{cInfo.label}</Badge>
                        <div className="text-[10px] text-ink-muted mt-0.5 uppercase font-mono">
                          Corte: {emp.paymentPeriod}
                        </div>
                      </TD>
                      <TD className="data-cell-num nums text-xs">
                        {emp.baseSalary > 0 ? (
                          <div>
                            <span className="font-bold text-ink">{money(emp.baseSalary)}</span>
                            <span className="text-[10px] text-ink-muted"> / {emp.paymentPeriod}</span>
                            {emp.dailySalary > 0 ? (
                              <span className="block text-[10px] text-ink-muted">
                                Diario: {money(emp.dailySalary)}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {emp.pieceRate > 0 ? (
                          <div className="text-amber-700 font-semibold">
                            🔨 {money(emp.pieceRate)} / {emp.pieceUnit || 'par'}
                          </div>
                        ) : null}
                      </TD>
                      <TD>
                        {emp.username ? (
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-brand-50 text-brand-700 border border-brand-200">
                            @{emp.username}
                          </span>
                        ) : (
                          <span className="text-[11px] text-ink-muted">Sólo RRHH</span>
                        )}
                      </TD>
                      <TD>
                        <Badge
                          tone={
                            emp.status === 'active'
                              ? 'success'
                              : emp.status === 'on_leave'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {emp.status === 'active'
                            ? 'Activo'
                            : emp.status === 'on_leave'
                              ? 'Vacaciones/Permiso'
                              : 'Baja'}
                        </Badge>
                      </TD>
                      {canManage ? (
                        <TD align="right" className="data-cell-actions">
                          <div className="flex items-center justify-end gap-1.5">
                            {(emp.contractType === 'destajo' ||
                              emp.contractType === 'mixto' ||
                              emp.contractType === 'freelance' ||
                              emp.contractType === 'honorarios') && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  openNewIncident(
                                    emp.contractType === 'freelance' || emp.contractType === 'honorarios'
                                      ? 'freelance_fee'
                                      : 'piecework',
                                    emp
                                  )
                                }
                              >
                                + {emp.contractType === 'freelance' ? 'Entregable' : 'Destajo'}
                              </Button>
                            )}
                            <Button size="sm" variant="secondary" onClick={() => openEditEmployee(emp)}>
                              Expediente
                            </Button>
                          </div>
                        </TD>
                      ) : null}
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          )}
        </Card>
      ) : null}

      {/* PESTAÑA 2: CAPTURA DE DESTAJO, ENTREGABLES FREELANCE E INCIDENCIAS */}
      {activeTab === 'incidents' ? (
        <Card>
          <TableToolbar
            title="Bitácora de Producción a Destajo, Entregables Freelance e Incidencias LFT"
            count={incidents.length}
            countLabel="registros"
            icon={<Calendar size={15} />}
            primaryAction={
              canManage ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Hammer size={14} />}
                    onClick={() => openNewIncident('piecework')}
                  >
                    + Ticket de Destajo (Pares)
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Briefcase size={14} />}
                    onClick={() => openNewIncident('freelance_fee')}
                  >
                    + Entregable Freelance
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Calendar size={14} />}
                    onClick={() => openNewIncident('vacation')}
                  >
                    + Incidencia / Vacaciones
                  </Button>
                </div>
              ) : null
            }
            groupBy={incidentGroupBy}
            onGroupByChange={changeIncidentGroupBy}
            groupOptions={INCIDENT_GROUP_OPTIONS}
          />
          {incidents.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="Sin incidencias ni tickets de destajo"
              description="Registra pares producidos a destajo, entregables freelance, vacaciones o bonos."
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Folio</TH>
                  <TH className="data-cell-date">Fecha</TH>
                  <TH>Colaborador</TH>
                  <TH>Tipo de Registro</TH>
                  <TH>Concepto / Detalle</TH>
                  <TH align="right" className="data-cell-num">Cant. (Días / Pares)</TH>
                  <TH align="right" className="data-cell-num">Importe ($)</TH>
                </TR>
              </THead>
              <TBody>
                {incidentTableRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={7}
                        onToggle={() => toggleIncidentGroup(row.key)}
                        sumLabel="Importe"
                      />
                    )
                  }
                  const inc = row.row
                  const meta = INCIDENT_LABELS[inc.incidentType] || {
                    label: inc.incidentType,
                    tone: 'neutral'
                  }
                  return (
                    <TR key={inc.id}>
                      <TD className="data-cell-primary font-mono text-xs font-bold">{inc.folio}</TD>
                      <TD className="data-cell-date nums text-xs">
                        {inc.startDate}
                        {inc.endDate && inc.endDate !== inc.startDate ? ` → ${inc.endDate}` : ''}
                      </TD>
                      <TD>
                        <div className="text-xs font-semibold text-ink">{inc.employeeName}</div>
                        <div className="text-[10px] font-mono text-ink-muted">{inc.employeeCode}</div>
                      </TD>
                      <TD>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </TD>
                      <TD className="text-xs text-ink-soft max-w-xs truncate">{inc.reason}</TD>
                      <TD align="right" className="data-cell-num nums font-mono text-xs font-semibold">
                        {inc.daysCount}{' '}
                        {inc.incidentType === 'piecework'
                          ? 'unid/pares'
                          : inc.incidentType === 'freelance_fee'
                            ? 'entregables'
                            : 'días'}
                      </TD>
                      <TD align="right" className="data-cell-num nums font-mono text-xs font-bold text-ink">
                        {inc.amount > 0 ? money(inc.amount) : '—'}
                      </TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          )}
        </Card>
      ) : null}

      {/* PESTAÑA 3: PRE-NÓMINA, LIQUIDACIÓN DE DESTAJO Y RECIBOS */}
      {activeTab === 'payrolls' ? (
        <Card>
          <TableToolbar
            title="Cortes de Pre-Nómina, Liquidación de Destajo y Honorarios Freelance"
            count={payrolls.length}
            countLabel="cortes"
            icon={<DollarSign size={15} />}
            primaryAction={
              canManage ? (
                <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={openNewPayroll}>
                  Nuevo Corte de Nómina / Destajo
                </Button>
              ) : null
            }
            groupBy={payrollGroupBy}
            onGroupByChange={changePayrollGroupBy}
            groupOptions={PAYROLL_GROUP_OPTIONS}
          />
          {payrolls.length === 0 ? (
            <EmptyState
              icon={DollarSign}
              title="Sin cortes de nómina registrados"
              description="Genera el primer corte semanal o quincenal."
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Folio</TH>
                  <TH>Periodo</TH>
                  <TH className="data-cell-date">Fechas</TH>
                  <TH align="right" className="data-cell-num">Colaboradores</TH>
                  <TH align="right" className="data-cell-num">Percepciones (Base+Destajo)</TH>
                  <TH align="right" className="data-cell-num">Deducciones</TH>
                  <TH align="right" className="data-cell-num">Neto a Pagar</TH>
                  <TH>Estado</TH>
                  <TH align="right" className="data-cell-actions">Acciones</TH>
                </TR>
              </THead>
              <TBody>
                {payrollTableRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={9}
                        onToggle={() => togglePayrollGroup(row.key)}
                        sumLabel="Neto a Pagar"
                      />
                    )
                  }
                  const p = row.row
                  return (
                    <TR key={p.id}>
                      <TD className="data-cell-primary font-mono text-xs font-bold">{p.folio}</TD>
                    <TD className="text-xs font-semibold text-ink">{p.periodLabel}</TD>
                    <TD className="data-cell-date nums text-xs text-ink-muted">
                      {p.startDate} al {p.endDate}
                    </TD>
                    <TD align="right" className="data-cell-num nums text-xs font-mono">
                      {p.employeesCount}
                    </TD>
                    <TD align="right" className="data-cell-num nums text-xs text-emerald-700 font-semibold">
                      {money(p.totalPerceptions)}
                    </TD>
                    <TD align="right" className="data-cell-num nums text-xs text-rose-600">
                      {money(p.totalDeductions)}
                    </TD>
                    <TD align="right" className="data-cell-num nums text-sm font-bold text-ink">
                      {money(p.totalNet)}
                    </TD>
                    <TD>
                      <Badge tone={p.status === 'paid' ? 'success' : 'warning'}>
                        {p.status === 'paid' ? 'PAGADA' : 'ABIERTA'}
                      </Badge>
                    </TD>
                    <TD align="right" className="data-cell-actions">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Printer size={13} />}
                          onClick={() => setPrintPayroll(p)}
                        >
                          Ver / Imprimir Recibos
                        </Button>
                        {canManage && p.status !== 'paid' ? (
                          <Button
                            size="sm"
                            variant="primary"
                            icon={<CheckCircle2 size={13} />}
                            onClick={() => void handleMarkPayrollPaid(p.id)}
                          >
                            Marcar Pagada
                          </Button>
                        ) : null}
                      </div>
                    </TD>
                    </TR>
                  )
                })}
               </TBody>
             </Table>
           )}
         </Card>
       ) : null}

      {/* PESTAÑA 4: DEPARTAMENTOS Y ÁREAS */}
      {activeTab === 'departments' ? (
        <Card>
          <TableToolbar
            title="Departamentos de Planta, Sucursales y Equipos Externos"
            count={departments.length}
            countLabel="departamentos"
            icon={<Building2 size={15} />}
            primaryAction={
              canManage ? (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={() => {
                    setDepForm({ id: '', code: '', name: '', managerName: '', description: '' })
                    setDepModalOpen(true)
                  }}
                >
                  Nuevo Departamento
                </Button>
              ) : null
            }
            groupBy={departmentGroupBy}
            onGroupByChange={changeDepartmentGroupBy}
            groupOptions={DEPARTMENT_GROUP_OPTIONS}
          />
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Código</TH>
                <TH>Departamento / Área</TH>
                <TH>Responsable / Jefe de Área</TH>
                <TH>Descripción</TH>
                <TH align="right" className="data-cell-num">Colaboradores</TH>
              </TR>
            </THead>
            <TBody>
              {departmentTableRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={5}
                      onToggle={() => toggleDepartmentGroup(row.key)}
                      sumLabel="Colaboradores"
                    />
                  )
                }
                const d = row.row
                return (
                  <TR key={d.id}>
                    <TD className="data-cell-primary font-mono text-xs font-bold">{d.code}</TD>
                  <TD className="font-semibold text-xs text-ink">{d.name}</TD>
                  <TD className="text-xs">{d.managerName || '—'}</TD>
                  <TD className="text-xs text-ink-muted">{d.description || '—'}</TD>
                  <TD align="right" className="data-cell-num nums font-mono text-xs font-bold">
                    {d.employeesCount}
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        </Card>
      ) : null}

      {/* PESTAÑA 5: DESTAJOS POR FRACCIÓN LFT (MANUFACTURA) */}
      {activeTab === 'destajos' ? (
        <PieceworkTab tenantId={tenantId} canManage={canManage} />
      ) : null}

      {/* MODAL 1: CREAR / EDITAR EXPEDIENTE DE COLABORADOR */}
      <Modal
        open={empModalOpen}
        onClose={() => setEmpModalOpen(false)}
        title={empForm.id ? `Editar Expediente: ${empForm.firstName} ${empForm.lastName}` : 'Alta de Colaborador (Nómina, Destajo o Freelance)'}
        description="Configura sus datos personales, esquema de pago (Nómina Fija, Destajo por Par, Mixto o Freelance) y acceso opcional al sistema."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEmpModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="hr-emp-form" variant="primary" loading={savingEmp}>
              Guardar Expediente
            </Button>
          </div>
        }
      >
        <form id="hr-emp-form" onSubmit={handleSaveEmployee} className="space-y-4 max-h-[72vh] overflow-y-auto pr-1">
          {/* Selector prominente del Esquema de Trabajo */}
          <div className="p-3 rounded-lg bg-brand-50/60 border border-brand-200 space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-brand-900">
              1. Esquema de Contratación y Pago del Trabajador
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              {[
                {
                  key: 'indeterminado',
                  title: '🏢 Nómina Fija',
                  desc: 'Sueldo base diario/semanal + prestaciones LFT'
                },
                {
                  key: 'destajo',
                  title: '🔨 A Destajo Puro',
                  desc: 'Pago por par, pieza o lote producido'
                },
                {
                  key: 'mixto',
                  title: '⚡ Mixto (Base+Destajo)',
                  desc: 'Sueldo garantía + tarifa por par producido'
                },
                {
                  key: 'freelance',
                  title: '💼 Freelancer / Honorarios',
                  desc: 'Iguala por proyecto o pago por entregable'
                }
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    const cType = opt.key as HrContractType
                    setEmpForm((prev) => ({
                      ...prev,
                      contractType: cType,
                      paymentPeriod:
                        cType === 'destajo'
                          ? 'destajo'
                          : cType === 'freelance'
                            ? 'proyecto'
                            : 'semanal',
                      pieceUnit: cType === 'freelance' ? 'entregable' : 'par'
                    }))
                  }}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    empForm.contractType === opt.key
                      ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                      : 'bg-white text-ink border-line hover:border-brand-300'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.title}</div>
                  <div
                    className={`text-[10px] mt-0.5 leading-tight ${
                      empForm.contractType === opt.key ? 'text-white/90' : 'text-ink-muted'
                    }`}
                  >
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Datos Generales */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Nombre(s)" required>
              <Input
                required
                value={empForm.firstName}
                onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })}
                placeholder="Ej. José Guadalupe"
              />
            </Field>
            <Field label="Apellidos" required>
              <Input
                required
                value={empForm.lastName}
                onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })}
                placeholder="Ej. Hernández Lira"
              />
            </Field>
            <Field
              label="Código Empleado / No. Nómina"
              hint={empForm.id ? 'Identificador del colaborador' : 'Consecutivo generado automáticamente'}
            >
              <div className="flex gap-1.5 items-center">
                <Input
                  value={empForm.employeeCode}
                  onChange={(e) => setEmpForm({ ...empForm, employeeCode: e.target.value.toUpperCase() })}
                  placeholder="EMP-001"
                  className="font-mono uppercase font-bold"
                  required
                />
                {!empForm.id && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setEmpForm((prev) => ({
                        ...prev,
                        employeeCode: computeNextEmployeeCode(prev.contractType)
                      }))
                    }
                    title="Recalcular consecutivo siguiente"
                    className="shrink-0 text-xs px-2"
                  >
                    Auto
                  </Button>
                )}
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Departamento / Área">
              <Select
                value={empForm.departmentId}
                onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })}
              >
                <option value="">— Seleccionar —</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Puesto / Especialidad" required>
              <Input
                required
                value={empForm.positionTitle}
                onChange={(e) => setEmpForm({ ...empForm, positionTitle: e.target.value })}
                placeholder="Ej. Maestro Cortador / Cajero / Diseñador"
              />
            </Field>
            <Field label="Periodicidad de Corte">
              <Select
                value={empForm.paymentPeriod}
                onChange={(e) => setEmpForm({ ...empForm, paymentPeriod: e.target.value as HrPaymentPeriod })}
              >
                <option value="semanal">Semanal (7 días)</option>
                <option value="quincenal">Quincenal (15 días)</option>
                <option value="mensual">Mensual (30 días)</option>
                <option value="destajo">Liquidación por Destajo</option>
                <option value="proyecto">Por Proyecto / Entregable (Freelance)</option>
              </Select>
            </Field>
          </div>

          {/* Compensación dinámica según esquema */}
          <div className="p-3 rounded-lg bg-surface-muted border border-line grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field
              label={
                empForm.contractType === 'freelance' || empForm.contractType === 'honorarios'
                  ? 'Iguala / Honorario Base ($)'
                  : 'Sueldo Base del Periodo ($)'
              }
              hint={empForm.contractType === 'destajo' ? '0 si es 100% destajo' : undefined}
            >
              <Input
                type="number"
                step="0.01"
                value={empForm.baseSalary}
                onChange={(e) => {
                  const base = Number(e.target.value) || 0
                  const div = empForm.paymentPeriod === 'quincenal' ? 15 : empForm.paymentPeriod === 'mensual' ? 30 : 7
                  setEmpForm({
                    ...empForm,
                    baseSalary: base,
                    dailySalary:
                      empForm.contractType === 'destajo' || empForm.contractType === 'freelance'
                        ? 0
                        : Math.round((base / div) * 100) / 100
                  })
                }}
                className="font-mono font-bold"
              />
            </Field>

            <Field label="Salario Diario Integrado ($)">
              <Input
                type="number"
                step="0.01"
                value={empForm.dailySalary}
                onChange={(e) => setEmpForm({ ...empForm, dailySalary: Number(e.target.value) || 0 })}
                className="font-mono"
              />
            </Field>

            <Field
              label="Tarifa Destajo / Entregable ($)"
              hint="Pago por cada par, pieza o entregable"
            >
              <Input
                type="number"
                step="0.50"
                value={empForm.pieceRate}
                onChange={(e) => setEmpForm({ ...empForm, pieceRate: Number(e.target.value) || 0 })}
                className="font-mono font-bold text-amber-700"
              />
            </Field>

            <Field label="Unidad de Destajo">
              <Select
                value={empForm.pieceUnit}
                onChange={(e) => setEmpForm({ ...empForm, pieceUnit: e.target.value })}
              >
                <option value="par">Por Par (Calzado)</option>
                <option value="pieza">Por Pieza / Fracción</option>
                <option value="lote">Por Lote (12 pares)</option>
                <option value="entregable">Por Entregable (Freelance)</option>
                <option value="hora">Por Hora</option>
              </Select>
            </Field>
          </div>

          {/* Datos Fiscales y Bancarios */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field label="RFC">
              <Input
                value={empForm.rfc}
                onChange={(e) => setEmpForm({ ...empForm, rfc: e.target.value.toUpperCase() })}
                className="font-mono uppercase text-xs"
              />
            </Field>
            <Field label="CURP">
              <Input
                value={empForm.curp}
                onChange={(e) => setEmpForm({ ...empForm, curp: e.target.value.toUpperCase() })}
                className="font-mono uppercase text-xs"
              />
            </Field>
            <Field label="NSS (IMSS)">
              <Input
                value={empForm.nss}
                onChange={(e) => setEmpForm({ ...empForm, nss: e.target.value })}
                className="font-mono text-xs"
              />
            </Field>
            <Field label="Teléfono / WhatsApp">
              <Input
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                className="text-xs"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Banco para Dispersión">
              <Input
                value={empForm.bankName}
                onChange={(e) => setEmpForm({ ...empForm, bankName: e.target.value })}
                placeholder="BBVA, Banorte, Santander, SPEI..."
              />
            </Field>
            <Field label="Cuenta CLABE (18 dígitos)">
              <Input
                value={empForm.bankClabe}
                onChange={(e) => setEmpForm({ ...empForm, bankClabe: e.target.value })}
                className="font-mono text-xs"
              />
            </Field>
            <Field label="Estado Laboral">
              <Select
                value={empForm.status}
                onChange={(e) => setEmpForm({ ...empForm, status: e.target.value as HrEmployeeStatus })}
              >
                <option value="active">Activo</option>
                <option value="on_leave">En Vacaciones / Incapacidad</option>
                <option value="suspended">Suspendido</option>
                <option value="terminated">Baja Laboral</option>
              </Select>
            </Field>
          </div>

          {/* Creación simultánea de usuario de sistema multiterminal */}
          {!empForm.id ? (
            <div className="p-3 rounded-lg border border-brand-200 bg-brand-50/40 space-y-3">
              <label className="flex items-center gap-2 text-xs font-bold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={empForm.createSystemUser}
                  onChange={(e) => setEmpForm({ ...empForm, createSystemUser: e.target.checked })}
                  className="h-4 w-4 rounded accent-brand-600"
                />
                <UserCheck size={15} className="text-brand-600" />
                Dar de alta también como Usuario del Sistema ERP/POS (sincronizado en tablas de auth multiterminal)
              </label>

              {empForm.createSystemUser ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <Field label="Nombre de Usuario (@login)" required>
                    <Input
                      required
                      value={empForm.systemUsername}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, systemUsername: e.target.value.toLowerCase().trim() })
                      }
                      placeholder="ej. juan.corte"
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label="Contraseña Inicial" required>
                    <Input
                      required
                      type="password"
                      value={empForm.systemPassword}
                      onChange={(e) => setEmpForm({ ...empForm, systemPassword: e.target.value })}
                      placeholder="Mínimo 6 caracteres"
                    />
                  </Field>
                  <Field label="Rol en el Sistema">
                    <Select
                      value={empForm.systemRole}
                      onChange={(e) => setEmpForm({ ...empForm, systemRole: e.target.value as Role })}
                    >
                      {ROLE_KEYS.map((rk) => (
                        <option key={rk} value={rk}>
                          {ROLES[rk].label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              ) : null}
            </div>
          ) : null}
        </form>
      </Modal>

      {/* MODAL 2: CAPTURAR DESTAJO, ENTREGABLE FREELANCE O INCIDENCIA */}
      <Modal
        open={incModalOpen}
        onClose={() => setIncModalOpen(false)}
        title="Registrar Ticket de Destajo, Entregable Freelance o Incidencia"
        description="Se integrará automáticamente al cálculo de la Pre-Nómina del periodo."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIncModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="hr-inc-form" variant="primary" loading={savingInc}>
              Guardar Registro
            </Button>
          </div>
        }
      >
        <form id="hr-inc-form" onSubmit={handleSaveIncident} className="space-y-3">
          <Field label="Colaborador" required>
            <Select
              required
              value={incForm.employeeId}
              onChange={(e) => {
                const empId = e.target.value
                const emp = employees.find((x) => x.id === empId)
                const rate = Number(emp?.pieceRate || 0)
                setIncForm((prev) => ({
                  ...prev,
                  employeeId: empId,
                  amount:
                    prev.incidentType === 'piecework' || prev.incidentType === 'freelance_fee'
                      ? Math.round(prev.daysCount * rate * 100) / 100
                      : prev.amount
                }))
              }}
            >
              <option value="">— Seleccionar colaborador —</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employeeCode} · {emp.fullName} ({CONTRACT_LABELS[emp.contractType]?.label || emp.contractType})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Tipo de Registro" required>
            <Select
              value={incForm.incidentType}
              onChange={(e) => {
                const nextType = e.target.value as HrIncidentType
                const emp = employees.find((x) => x.id === incForm.employeeId)
                const rate = Number(emp?.pieceRate || 0)
                setIncForm((prev) => ({
                  ...prev,
                  incidentType: nextType,
                  amount:
                    nextType === 'piecework' || nextType === 'freelance_fee'
                      ? Math.round(prev.daysCount * rate * 100) / 100
                      : prev.amount
                }))
              }}
            >
              {Object.entries(INCIDENT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Fecha Inicio" required>
              <Input
                type="date"
                required
                value={incForm.startDate}
                onChange={(e) =>
                  setIncForm({ ...incForm, startDate: e.target.value, endDate: e.target.value })
                }
              />
            </Field>
            <Field label="Fecha Fin">
              <Input
                type="date"
                value={incForm.endDate}
                onChange={(e) => setIncForm({ ...incForm, endDate: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-surface-muted border border-line">
            <Field
              label={
                incForm.incidentType === 'piecework'
                  ? 'Cantidad de Pares / Piezas'
                  : incForm.incidentType === 'freelance_fee'
                    ? 'Cantidad de Entregables'
                    : 'Cantidad de Días'
              }
            >
              <Input
                type="number"
                step="0.5"
                value={incForm.daysCount}
                onChange={(e) => {
                  const qty = Number(e.target.value) || 0
                  const emp = employees.find((x) => x.id === incForm.employeeId)
                  const rate = Number(emp?.pieceRate || 0)
                  setIncForm((prev) => ({
                    ...prev,
                    daysCount: qty,
                    amount:
                      prev.incidentType === 'piecework' || prev.incidentType === 'freelance_fee'
                        ? Math.round(qty * rate * 100) / 100
                        : prev.amount
                  }))
                }}
                className="font-mono font-bold"
              />
            </Field>
            <Field label="Importe Total ($ MXN)">
              <Input
                type="number"
                step="0.01"
                value={incForm.amount}
                onChange={(e) => setIncForm({ ...incForm, amount: Number(e.target.value) || 0 })}
                className="font-mono font-bold text-emerald-700"
              />
            </Field>
          </div>

          {incForm.incidentType === 'deduction' && (
            <div className="space-y-1.5 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900">
              <span className="text-[11px] font-bold text-rose-800 dark:text-rose-200 block">
                Seleccionar Concepto de Descuento:
              </span>
              <div className="flex flex-wrap gap-1">
                {[
                  'Préstamo / Anticipo',
                  'Uniforme / Calzado',
                  'Falta / Retardo LFT',
                  'Daño a Material / Merma',
                  'Pensión Alimenticia',
                  'Caja de Ahorro',
                  'Seguro / IMSS',
                  'Herramienta de Trabajo'
                ].map((concept) => (
                  <button
                    key={concept}
                    type="button"
                    onClick={() => setIncForm((prev) => ({ ...prev, reason: concept }))}
                    className={`text-[10px] px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                      incForm.reason === concept
                        ? 'bg-rose-600 text-white border-rose-600 font-bold'
                        : 'bg-surface text-ink border-line hover:border-rose-300'
                    }`}
                  >
                    {concept}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Field label="Concepto / Motivo / Lotes Producidos" required>
            <Input
              required
              value={incForm.reason}
              onChange={(e) => setIncForm({ ...incForm, reason: e.target.value })}
              placeholder="Ej. Préstamo de nómina, Uniforme, etc."
            />
          </Field>
        </form>
      </Modal>

      {/* MODAL 3: GENERAR / EDITAR CORTE DE PRE-NÓMINA + DESTAJO + FREELANCE */}
      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Generar Corte de Pre-Nómina, Destajo y Freelancers"
        description="Puedes ajustar en vivo los días trabajados, los pares producidos o los descuentos con su concepto específico."
        size="xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <div className="text-xs font-mono">
              Total Neto a Dispersar:{' '}
              <strong className="text-sm text-emerald-700">
                {money(payForm.items.reduce((s, i) => s + Number(i.netPay || 0), 0))}
              </strong>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setPayModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" form="hr-pay-form" variant="primary" loading={savingPay}>
                Guardar Corte de Nómina
              </Button>
            </div>
          </div>
        }
      >
        <form id="hr-pay-form" onSubmit={handleSavePayroll} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <Field label="Nombre del Periodo" required>
                <Input
                  required
                  value={payForm.periodLabel}
                  onChange={(e) => setPayForm({ ...payForm, periodLabel: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Fecha Inicial">
              <Input
                type="date"
                value={payForm.startDate}
                onChange={(e) => {
                  const start = e.target.value
                  setPayForm((prev) => ({
                    ...prev,
                    startDate: start,
                    items: buildInitialPayrollItems(prev.periodType, start, prev.endDate)
                  }))
                }}
              />
            </Field>
            <Field label="Fecha Final">
              <Input
                type="date"
                value={payForm.endDate}
                onChange={(e) => {
                  const end = e.target.value
                  setPayForm((prev) => ({
                    ...prev,
                    endDate: end,
                    items: buildInitialPayrollItems(prev.periodType, prev.startDate, end)
                  }))
                }}
              />
            </Field>
          </div>

          <div className="max-h-[46vh] overflow-y-auto border border-line rounded-lg">
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Colaborador / Esquema</TH>
                  <TH align="right" className="data-cell-num">Días Trab.</TH>
                  <TH align="right" className="data-cell-num">Sueldo/Iguala ($)</TH>
                  <TH align="right" className="data-cell-num">Pares / Entreg.</TH>
                  <TH align="right" className="data-cell-num">Pago Destajo ($)</TH>
                  <TH align="right" className="data-cell-num">Bonos ($)</TH>
                  <TH align="right" className="data-cell-num">Descuentos ($)</TH>
                  <TH>Concepto de Descuento</TH>
                  <TH align="right" className="data-cell-num">Neto ($)</TH>
                </TR>
              </THead>
              <TBody>
                {payForm.items.map((line, idx) => (
                  <TR key={line.employeeId}>
                    <TD className="data-cell-primary">
                      <div className="text-xs font-bold text-ink">{line.fullName}</div>
                      <div className="text-[10px] text-ink-muted">
                        {line.employeeCode} ·{' '}
                        {CONTRACT_LABELS[line.contractType || 'indeterminado']?.label || line.contractType}
                      </div>
                    </TD>
                    <TD align="right" className="data-cell-num">
                      <Input
                        type="number"
                        step="0.5"
                        value={line.workedDays}
                        onChange={(e) =>
                          updatePayrollLine(idx, { workedDays: Number(e.target.value) || 0 })
                        }
                        className="w-16 h-7 text-xs font-mono text-right"
                      />
                    </TD>
                    <TD align="right" className="data-cell-num nums font-mono text-xs">
                      {money(line.basePay)}
                    </TD>
                    <TD align="right" className="data-cell-num">
                      <div className="flex items-center justify-end gap-1">
                        <Input
                          type="number"
                          step="1"
                          value={line.piecesProduced || 0}
                          onChange={(e) =>
                            updatePayrollLine(idx, { piecesProduced: Number(e.target.value) || 0 })
                          }
                          className="w-20 h-7 text-xs font-mono text-right"
                        />
                        <span className="text-[10px] text-ink-muted font-mono">
                          ×${line.pieceRate || 0}
                        </span>
                      </div>
                    </TD>
                    <TD align="right" className="data-cell-num nums font-mono text-xs font-semibold text-amber-700">
                      {money(line.pieceworkPay || 0)}
                    </TD>
                    <TD align="right" className="data-cell-num">
                      <Input
                        type="number"
                        step="10"
                        value={line.bonuses}
                        onChange={(e) =>
                          updatePayrollLine(idx, { bonuses: Number(e.target.value) || 0 })
                        }
                        className="w-20 h-7 text-xs font-mono text-right"
                      />
                    </TD>
                    <TD align="right" className="data-cell-num">
                      <Input
                        type="number"
                        step="10"
                        value={line.deductions}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0
                          updatePayrollLine(idx, {
                            deductions: val,
                            deductionConcept:
                              val > 0 && (!line.deductionConcept || line.deductionConcept === 'Sin descuento')
                                ? 'Préstamo / Anticipo'
                                : line.deductionConcept
                          })
                        }}
                        className="w-20 h-7 text-xs font-mono text-right"
                        placeholder="0.00"
                      />
                    </TD>
                    <TD>
                      <select
                        value={line.deductionConcept || (Number(line.deductions) > 0 ? 'Préstamo / Anticipo' : 'Sin descuento')}
                        onChange={(e) => {
                          const concept = e.target.value
                          updatePayrollLine(idx, { deductionConcept: concept })
                        }}
                        className="w-44 h-7 text-xs bg-surface border border-line rounded px-2 py-0.5 text-ink font-semibold focus:outline-none focus:border-brand-500 shadow-sm"
                      >
                        <option value="Sin descuento">— Sin descuento —</option>
                        <option value="Préstamo / Anticipo">Préstamo / Anticipo</option>
                        <option value="Uniforme / Calzado">Uniforme / Calzado</option>
                        <option value="Falta / Retardo LFT">Falta / Retardo LFT</option>
                        <option value="Daño a Material / Merma">Daño a Material / Merma</option>
                        <option value="Pensión Alimenticia">Pensión Alimenticia</option>
                        <option value="Caja de Ahorro">Caja de Ahorro</option>
                        <option value="Seguro / IMSS">Seguro / IMSS</option>
                        <option value="Herramienta de Trabajo">Herramienta de Trabajo</option>
                        <option value="Otro Descuento">Otro Descuento</option>
                      </select>
                    </TD>
                    <TD align="right" className="data-cell-num nums font-mono text-xs font-bold text-emerald-700">
                      {money(line.netPay)}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </form>
      </Modal>

      {/* MODAL 4: IMPRESIÓN DE SÁBANA Y RECIBOS DE NÓMINA CON MEMBRETE */}
      <Modal
        open={!!printPayroll}
        onClose={() => setPrintPayroll(null)}
        title={`Recibos de Nómina y Destajo · ${printPayroll?.folio || ''}`}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPrintPayroll(null)}>
              Cerrar
            </Button>
            <Button variant="primary" icon={<Printer size={15} />} onClick={() => window.print()}>
              Imprimir Hoja Oficial
            </Button>
          </div>
        }
      >
        {printPayroll ? (
          <div className="bg-white text-slate-900 p-4 rounded border border-slate-300 space-y-4 text-xs">
            {/* Membrete Corporativo Dinámico */}
            <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                {companyCfg?.logoDataUrl ? (
                  <img
                    src={companyCfg.logoDataUrl}
                    alt="Logo"
                    className="h-12 w-16 object-contain"
                  />
                ) : null}
                <div>
                  <h3 className="text-base font-black uppercase">
                    {companyCfg?.companyName || 'ESKINBOOTS CALZADO'}
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-700">
                    {companyCfg?.letterheadHeader}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    RFC: {companyCfg?.taxId || 'ESK260101AAA'} · {companyCfg?.addressLine1}
                  </p>
                </div>
              </div>
              <div className="text-right font-mono">
                <p className="font-bold text-sm">{printPayroll.folio}</p>
                <p className="text-[11px]">{printPayroll.periodLabel}</p>
                <p className="text-[10px] text-slate-500">
                  Del {printPayroll.startDate} al {printPayroll.endDate}
                </p>
              </div>
            </div>

            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-100 text-left">
                  <th className="p-1.5">Código / Colaborador</th>
                  <th className="p-1.5">Esquema</th>
                  <th className="p-1.5 text-right">Días</th>
                  <th className="p-1.5 text-right">Sueldo/Iguala</th>
                  <th className="p-1.5 text-right">Destajo (Pares)</th>
                  <th className="p-1.5 text-right">Bonos</th>
                  <th className="p-1.5 text-right">Deducciones</th>
                  <th className="p-1.5 text-right">Neto Pagado</th>
                  <th className="p-1.5 text-center">Firma de Recibido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {printPayroll.items.map((it) => (
                  <tr key={it.employeeId}>
                    <td className="p-1.5">
                      <div className="font-bold">{it.fullName}</div>
                      <div className="text-[10px] text-slate-500">
                        {it.employeeCode} · {it.positionTitle}
                      </div>
                    </td>
                    <td className="p-1.5">
                      {CONTRACT_LABELS[it.contractType || 'indeterminado']?.label || it.contractType}
                    </td>
                    <td className="p-1.5 text-right font-mono">{it.workedDays}</td>
                    <td className="p-1.5 text-right font-mono">{money(it.basePay)}</td>
                    <td className="p-1.5 text-right font-mono">
                      {it.pieceworkPay && it.pieceworkPay > 0
                        ? `${money(it.pieceworkPay)} (${it.piecesProduced} ${it.pieceUnit || 'par'})`
                        : '—'}
                    </td>
                    <td className="p-1.5 text-right font-mono">
                      {money((it.bonuses || 0) + (it.overtimePay || 0))}
                    </td>
                    <td className="p-1.5 text-right font-mono">
                      <div>{money(it.deductions)}</div>
                      {it.deductions > 0 && it.deductionConcept ? (
                        <div className="text-[9px] text-slate-500 font-sans italic">
                          {it.deductionConcept}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-1.5 text-right font-mono font-bold">{money(it.netPay)}</td>
                    <td className="p-1.5 text-center text-slate-400">__________________</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-900 font-bold bg-slate-50">
                  <td colSpan={3} className="p-2 text-right uppercase">
                    Totales del Periodo:
                  </td>
                  <td colSpan={3} className="p-2 text-right font-mono text-emerald-800">
                    Percepciones: {money(printPayroll.totalPerceptions)}
                  </td>
                  <td className="p-2 text-right font-mono text-rose-700">
                    -{money(printPayroll.totalDeductions)}
                  </td>
                  <td className="p-2 text-right font-mono text-sm">
                    {money(printPayroll.totalNet)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>

            <div className="pt-2 border-t border-slate-300 text-center text-[10px] text-slate-500">
              {companyCfg?.letterheadFooter}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* MODAL 5: DEPARTAMENTO */}
      <Modal
        open={depModalOpen}
        onClose={() => setDepModalOpen(false)}
        title="Departamento o Área Operativa"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDepModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="hr-dep-form" variant="primary" loading={savingDep}>
              Guardar
            </Button>
          </div>
        }
      >
        <form id="hr-dep-form" onSubmit={handleSaveDepartment} className="space-y-3">
          <Field label="Código Corto" hint="Ej. DEP-CORTE">
            <Input
              value={depForm.code}
              onChange={(e) => setDepForm({ ...depForm, code: e.target.value.toUpperCase() })}
              className="font-mono uppercase"
            />
          </Field>
          <Field label="Nombre del Departamento" required>
            <Input
              required
              value={depForm.name}
              onChange={(e) => setDepForm({ ...depForm, name: e.target.value })}
            />
          </Field>
          <Field label="Encargado / Jefe de Área">
            <Input
              value={depForm.managerName}
              onChange={(e) => setDepForm({ ...depForm, managerName: e.target.value })}
            />
          </Field>
          <Field label="Descripción">
            <Input
              value={depForm.description}
              onChange={(e) => setDepForm({ ...depForm, description: e.target.value })}
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}
