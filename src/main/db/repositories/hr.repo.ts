import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { hashPassword } from '../../security/passwords'
import type {
  HrDepartmentRow,
  HrEmployeeRow,
  HrIncidentRow,
  HrPayrollItemLine,
  HrPayrollRow,
  HrStatsSummary,
  SaveHrDepartmentInput,
  SaveHrEmployeeInput,
  SaveHrIncidentInput,
  SaveHrPayrollInput
} from '../../../shared/types/pos-api'

function safeJsonParse<T>(raw: any, fallback: T): T {
  try {
    if (!raw) return fallback
    return typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return fallback
  }
}

export function listHrDepartments(params: { tenantId: string }): HrDepartmentRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT d.id, d.tenant_id as tenantId, d.code, d.name,
              d.manager_name as managerName, d.description,
              d.is_active as isActive, d.created_at as createdAt, d.updated_at as updatedAt,
              (SELECT COUNT(*) FROM hr_employees e WHERE e.tenant_id = d.tenant_id AND e.department_id = d.id AND e.is_active = 1) as employeesCount
       FROM hr_departments d
       WHERE d.tenant_id = ? AND d.is_active = 1
       ORDER BY d.code ASC`
    )
    .all(params.tenantId) as any[]
  return rows.map((r) => ({
    ...r,
    employeesCount: Number(r.employeesCount || 0)
  }))
}

export function saveHrDepartment(input: SaveHrDepartmentInput): HrDepartmentRow {
  const db = getDb()
  const name = (input.name || '').trim()
  if (!name) throw new Error('El nombre del departamento es obligatorio')

  let code = (input.code || '').trim().toUpperCase()
  if (!code) {
    const count =
      (db.prepare('SELECT COUNT(*) as c FROM hr_departments WHERE tenant_id = ?').get(input.tenantId) as any)?.c || 0
    code = `DEP-${String(count + 1).padStart(2, '0')}`
  }

  let savedId = input.id
  const tx = db.transaction(() => {
    if (savedId) {
      db.prepare(
        `UPDATE hr_departments SET
           code = ?, name = ?, manager_name = ?, description = ?,
           is_active = ?, updated_at = datetime('now','utc'), version = version + 1
         WHERE id = ? AND tenant_id = ?`
      ).run(
        code,
        name,
        input.managerName?.trim() || null,
        input.description?.trim() || null,
        input.isActive === false ? 0 : 1,
        savedId,
        input.tenantId
      )
    } else {
      const existingByCode = db
        .prepare('SELECT id FROM hr_departments WHERE tenant_id = ? AND code = ?')
        .get(input.tenantId, code) as { id: string } | undefined
      if (existingByCode) {
        savedId = existingByCode.id
        db.prepare(
          `UPDATE hr_departments SET
             name = ?, manager_name = ?, description = ?, is_active = 1,
             updated_at = datetime('now','utc'), version = version + 1
           WHERE id = ? AND tenant_id = ?`
        ).run(
          name,
          input.managerName?.trim() || null,
          input.description?.trim() || null,
          savedId,
          input.tenantId
        )
      } else {
        savedId = uuidv4()
        db.prepare(
          `INSERT INTO hr_departments (
             id, tenant_id, code, name, manager_name, description, is_active, created_at, updated_at, version
           ) VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now','utc'), datetime('now','utc'), 1)`
        ).run(
          savedId,
          input.tenantId,
          code,
          name,
          input.managerName?.trim() || null,
          input.description?.trim() || null
        )
      }
    }
  })
  tx()

  const list = listHrDepartments({ tenantId: input.tenantId })
  return list.find((d) => d.id === savedId) || list[0]
}

export function deleteHrDepartment(params: { tenantId: string; id: string }): { ok: boolean } {
  const db = getDb()
  db.prepare(
    `UPDATE hr_departments SET is_active = 0, updated_at = datetime('now','utc'), version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(params.tenantId, params.id)
  return { ok: true }
}

const EMP_SELECT = `
  SELECT e.id, e.tenant_id as tenantId, e.employee_code as employeeCode,
         e.user_id as userId, u.username as username,
         e.department_id as departmentId, d.name as departmentName,
         e.warehouse_id as warehouseId, w.name as warehouseName,
         e.first_name as firstName, e.last_name as lastName, e.full_name as fullName,
         e.curp, e.rfc, e.nss, e.phone, e.email, e.address,
         e.emergency_contact_name as emergencyContactName,
         e.emergency_contact_phone as emergencyContactPhone,
         e.position_title as positionTitle, e.contract_type as contractType,
         e.payment_period as paymentPeriod, e.base_salary as baseSalary,
         e.daily_salary as dailySalary, e.piece_rate as pieceRate,
         IFNULL(e.piece_unit, 'par') as pieceUnit,
         e.work_schedule as workSchedule, e.hire_date as hireDate,
         e.termination_date as terminationDate, e.bank_name as bankName,
         e.bank_clabe as bankClabe, e.status, e.notes,
         e.is_active as isActive, e.created_at as createdAt, e.updated_at as updatedAt
  FROM hr_employees e
  LEFT JOIN hr_departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
  LEFT JOIN warehouses w ON w.id = e.warehouse_id AND w.tenant_id = e.tenant_id
  LEFT JOIN users u ON u.id = e.user_id AND u.tenant_id = e.tenant_id
`

export function listHrEmployees(params: {
  tenantId: string
  departmentId?: string
  status?: string
  q?: string
}): HrEmployeeRow[] {
  const db = getDb()
  const where: string[] = ['e.tenant_id = ?', 'e.is_active = 1']
  const args: any[] = [params.tenantId]

  if (params.departmentId?.trim()) {
    where.push('e.department_id = ?')
    args.push(params.departmentId.trim())
  }
  if (params.status?.trim()) {
    where.push('e.status = ?')
    args.push(params.status.trim())
  }
  if (params.q?.trim()) {
    const q = `%${params.q.trim()}%`
    where.push(
      '(e.full_name LIKE ? OR e.employee_code LIKE ? OR IFNULL(e.position_title, "") LIKE ? OR IFNULL(e.curp, "") LIKE ?)'
    )
    args.push(q, q, q, q)
  }

  return db
    .prepare(`${EMP_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.employee_code ASC`)
    .all(...args) as HrEmployeeRow[]
}

export function getHrEmployeeById(params: { tenantId: string; id: string }): HrEmployeeRow | null {
  const db = getDb()
  const row = db
    .prepare(`${EMP_SELECT} WHERE e.tenant_id = ? AND e.id = ?`)
    .get(params.tenantId, params.id) as HrEmployeeRow | undefined
  return row || null
}

export function saveHrEmployee(input: SaveHrEmployeeInput): HrEmployeeRow {
  const db = getDb()
  const firstName = (input.firstName || '').trim()
  const lastName = (input.lastName || '').trim()
  if (!firstName) throw new Error('El nombre del colaborador es obligatorio')

  const fullName = `${firstName} ${lastName}`.trim()
  let employeeCode = (input.employeeCode || '').trim().toUpperCase()
  if (!employeeCode) {
    const existing = db.prepare('SELECT employee_code FROM hr_employees WHERE tenant_id = ?').all(input.tenantId) as { employee_code: string }[]
    let maxNum = 0
    for (const r of existing) {
      const match = (r.employee_code || '').match(/(\d+)/)
      if (match) {
        const n = parseInt(match[1], 10)
        if (n > maxNum) maxNum = n
      }
    }
    const nextNum = maxNum > 0 ? maxNum + 1 : existing.length + 1
    let candidate = `EMP-${String(nextNum).padStart(3, '0')}`
    let i = nextNum
    while (existing.some((r) => (r.employee_code || '').toUpperCase() === candidate)) {
      i++
      candidate = `EMP-${String(i).padStart(3, '0')}`
    }
    employeeCode = candidate
  }

  const baseSalary = Math.max(0, Number(input.baseSalary || 0))
  const contractType = input.contractType || 'indeterminado'
  const paymentPeriod = input.paymentPeriod || (contractType === 'destajo' ? 'destajo' : 'semanal')
  const divisor = paymentPeriod === 'semanal' ? 7 : paymentPeriod === 'quincenal' ? 15 : 30
  const dailySalary =
    contractType === 'destajo' && baseSalary === 0
      ? 0
      : input.dailySalary !== undefined && Number(input.dailySalary) > 0
        ? Number(input.dailySalary)
        : Math.round((baseSalary / divisor) * 100) / 100
  const pieceRate = Math.max(0, Number(input.pieceRate || 0))
  const pieceUnit = (input.pieceUnit || (contractType === 'freelance' || contractType === 'honorarios' ? 'entregable' : 'par')).trim()
  const hireDate = input.hireDate || new Date().toISOString().slice(0, 10)

  let savedId = input.id
  const tx = db.transaction(() => {
    let linkedUserId = input.userId || null

    // Si solicita crear simultáneamente usuario de sistema para este colaborador
    if (input.createSystemUser && input.systemUsername?.trim()) {
      const cleanUser = input.systemUsername.trim().toLowerCase()
      const existingUser = db
        .prepare('SELECT id FROM users WHERE tenant_id = ? AND username = ?')
        .get(input.tenantId, cleanUser) as { id: string } | undefined

      if (existingUser) {
        linkedUserId = existingUser.id
      } else {
        const newUserId = uuidv4()
        const rawPwd = input.systemPassword?.trim() || '123456'
        const role = input.systemRole || 'cashier'
        db.prepare(
          `INSERT INTO users (id, tenant_id, username, password_hash, display_name, role, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now','utc'), datetime('now','utc'))`
        ).run(newUserId, input.tenantId, cleanUser, hashPassword(rawPwd), fullName, role)
        linkedUserId = newUserId
      }
    }

    if (savedId) {
      db.prepare(
        `UPDATE hr_employees SET
           employee_code = ?, user_id = ?, department_id = ?, warehouse_id = ?,
           first_name = ?, last_name = ?, full_name = ?,
           curp = ?, rfc = ?, nss = ?, phone = ?, email = ?, address = ?,
           emergency_contact_name = ?, emergency_contact_phone = ?,
           position_title = ?, contract_type = ?, payment_period = ?,
           base_salary = ?, daily_salary = ?, piece_rate = ?, piece_unit = ?,
           work_schedule = ?, hire_date = ?, termination_date = ?,
           bank_name = ?, bank_clabe = ?, status = ?, notes = ?,
           updated_at = datetime('now','utc'), version = version + 1
         WHERE id = ? AND tenant_id = ?`
      ).run(
        employeeCode,
        linkedUserId,
        input.departmentId || null,
        input.warehouseId || null,
        firstName,
        lastName,
        fullName,
        input.curp?.trim().toUpperCase() || null,
        input.rfc?.trim().toUpperCase() || null,
        input.nss?.trim() || null,
        input.phone?.trim() || null,
        input.email?.trim() || null,
        input.address?.trim() || null,
        input.emergencyContactName?.trim() || null,
        input.emergencyContactPhone?.trim() || null,
        input.positionTitle || 'Operador General',
        contractType,
        paymentPeriod,
        baseSalary,
        dailySalary,
        pieceRate,
        pieceUnit,
        input.workSchedule || 'L-S 09:00 - 18:00',
        hireDate,
        input.terminationDate || null,
        input.bankName?.trim() || null,
        input.bankClabe?.trim() || null,
        input.status || 'active',
        input.notes?.trim() || null,
        savedId,
        input.tenantId
      )
    } else {
      const existingByCode = db
        .prepare('SELECT id FROM hr_employees WHERE tenant_id = ? AND employee_code = ?')
        .get(input.tenantId, employeeCode) as { id: string } | undefined

      if (existingByCode) {
        savedId = existingByCode.id
        db.prepare(
          `UPDATE hr_employees SET
             user_id = COALESCE(?, user_id), department_id = ?, warehouse_id = ?,
             first_name = ?, last_name = ?, full_name = ?,
             curp = ?, rfc = ?, nss = ?, phone = ?, email = ?, address = ?,
             position_title = ?, contract_type = ?, payment_period = ?,
             base_salary = ?, daily_salary = ?, piece_rate = ?, piece_unit = ?,
             work_schedule = ?, hire_date = ?, status = ?, is_active = 1,
             updated_at = datetime('now','utc'), version = version + 1
           WHERE id = ? AND tenant_id = ?`
        ).run(
          linkedUserId,
          input.departmentId || null,
          input.warehouseId || null,
          firstName,
          lastName,
          fullName,
          input.curp?.trim().toUpperCase() || null,
          input.rfc?.trim().toUpperCase() || null,
          input.nss?.trim() || null,
          input.phone?.trim() || null,
          input.email?.trim() || null,
          input.address?.trim() || null,
          input.positionTitle || 'Operador General',
          contractType,
          paymentPeriod,
          baseSalary,
          dailySalary,
          pieceRate,
          pieceUnit,
          input.workSchedule || 'L-S 09:00 - 18:00',
          hireDate,
          input.status || 'active',
          savedId,
          input.tenantId
        )
      } else {
        savedId = uuidv4()
        db.prepare(
          `INSERT INTO hr_employees (
             id, tenant_id, employee_code, user_id, department_id, warehouse_id,
             first_name, last_name, full_name, curp, rfc, nss, phone, email, address,
             emergency_contact_name, emergency_contact_phone,
             position_title, contract_type, payment_period,
             base_salary, daily_salary, piece_rate, piece_unit, work_schedule,
             hire_date, termination_date, bank_name, bank_clabe,
             status, notes, is_active, created_at, updated_at, version
           ) VALUES (
             ?, ?, ?, ?, ?, ?,
             ?, ?, ?, ?, ?, ?, ?, ?, ?,
             ?, ?,
             ?, ?, ?,
             ?, ?, ?, ?, ?,
             ?, ?, ?, ?,
             ?, ?, 1, datetime('now','utc'), datetime('now','utc'), 1
           )`
        ).run(
          savedId,
          input.tenantId,
          employeeCode,
          linkedUserId,
          input.departmentId || null,
          input.warehouseId || null,
          firstName,
          lastName,
          fullName,
          input.curp?.trim().toUpperCase() || null,
          input.rfc?.trim().toUpperCase() || null,
          input.nss?.trim() || null,
          input.phone?.trim() || null,
          input.email?.trim() || null,
          input.address?.trim() || null,
          input.emergencyContactName?.trim() || null,
          input.emergencyContactPhone?.trim() || null,
          input.positionTitle || 'Operador General',
          contractType,
          paymentPeriod,
          baseSalary,
          dailySalary,
          pieceRate,
          pieceUnit,
          input.workSchedule || 'L-S 09:00 - 18:00',
          hireDate,
          input.terminationDate || null,
          input.bankName?.trim() || null,
          input.bankClabe?.trim() || null,
          input.status || 'active',
          input.notes?.trim() || null
        )
      }
    }
  })
  tx()

  const emp = getHrEmployeeById({ tenantId: input.tenantId, id: savedId! })
  if (!emp) throw new Error('Error al recuperar el expediente del colaborador')
  return emp
}

export function deleteHrEmployee(params: { tenantId: string; id: string }): { ok: boolean } {
  const db = getDb()
  db.prepare(
    `UPDATE hr_employees SET is_active = 0, status = 'terminated', updated_at = datetime('now','utc'), version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(params.tenantId, params.id)
  return { ok: true }
}

export function listHrIncidents(params: {
  tenantId: string
  employeeId?: string
  incidentType?: string
  status?: string
}): HrIncidentRow[] {
  const db = getDb()
  const where: string[] = ['i.tenant_id = ?']
  const args: any[] = [params.tenantId]

  if (params.employeeId?.trim()) {
    where.push('i.employee_id = ?')
    args.push(params.employeeId.trim())
  }
  if (params.incidentType?.trim()) {
    where.push('i.incident_type = ?')
    args.push(params.incidentType.trim())
  }
  if (params.status?.trim()) {
    where.push('i.status = ?')
    args.push(params.status.trim())
  }

  return db
    .prepare(
      `SELECT i.id, i.tenant_id as tenantId, i.folio, i.employee_id as employeeId,
              e.employee_code as employeeCode, e.full_name as employeeName,
              d.name as departmentName, e.position_title as positionTitle,
              i.incident_type as incidentType, i.start_date as startDate, i.end_date as endDate,
              i.days_count as daysCount, i.amount, i.status, i.reason,
              i.approved_by as approvedBy, i.notes,
              i.created_at as createdAt, i.updated_at as updatedAt
       FROM hr_incidents i
       JOIN hr_employees e ON e.id = i.employee_id AND e.tenant_id = i.tenant_id
       LEFT JOIN hr_departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
       WHERE ${where.join(' AND ')}
       ORDER BY i.start_date DESC, i.created_at DESC`
    )
    .all(...args) as HrIncidentRow[]
}

export function saveHrIncident(input: SaveHrIncidentInput): HrIncidentRow {
  const db = getDb()
  if (!input.employeeId) throw new Error('Selecciona el colaborador')
  if (!input.reason?.trim()) throw new Error('El motivo o concepto de la incidencia es obligatorio')

  const count =
    (db.prepare('SELECT COUNT(*) as c FROM hr_incidents WHERE tenant_id = ?').get(input.tenantId) as any)?.c || 0
  const folio = `INC-${String(count + 1).padStart(4, '0')}`
  const id = input.id || uuidv4()
  const daysCount = Math.max(0, Number(input.daysCount ?? 1))
  const amount = Number(input.amount || 0)

  if (input.id) {
    db.prepare(
      `UPDATE hr_incidents SET
         employee_id = ?, incident_type = ?, start_date = ?, end_date = ?,
         days_count = ?, amount = ?, status = ?, reason = ?, approved_by = ?, notes = ?,
         updated_at = datetime('now','utc'), version = version + 1
       WHERE id = ? AND tenant_id = ?`
    ).run(
      input.employeeId,
      input.incidentType,
      input.startDate,
      input.endDate || input.startDate,
      daysCount,
      amount,
      input.status || 'approved',
      input.reason.trim(),
      input.approvedBy?.trim() || null,
      input.notes?.trim() || null,
      id,
      input.tenantId
    )
  } else {
    db.prepare(
      `INSERT INTO hr_incidents (
         id, tenant_id, folio, employee_id, incident_type,
         start_date, end_date, days_count, amount, status,
         reason, approved_by, notes, created_at, updated_at, version
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'), 1)`
    ).run(
      id,
      input.tenantId,
      folio,
      input.employeeId,
      input.incidentType,
      input.startDate,
      input.endDate || input.startDate,
      daysCount,
      amount,
      input.status || 'approved',
      input.reason.trim(),
      input.approvedBy?.trim() || 'Recursos Humanos',
      input.notes?.trim() || null
    )
  }

  // Si es vacación o incapacidad aprobada, actualizar estado del empleado si aplica
  if (input.incidentType === 'vacation' || input.incidentType === 'incapacity') {
    db.prepare(`UPDATE hr_employees SET status = 'on_leave', updated_at = datetime('now','utc') WHERE id = ? AND tenant_id = ?`).run(
      input.employeeId,
      input.tenantId
    )
  }

  const all = listHrIncidents({ tenantId: input.tenantId })
  return all.find((x) => x.id === id) || all[0]
}

export function deleteHrIncident(params: { tenantId: string; id: string }): { ok: boolean } {
  const db = getDb()
  db.prepare('DELETE FROM hr_incidents WHERE tenant_id = ? AND id = ?').run(params.tenantId, params.id)
  return { ok: true }
}

export function listHrPayrolls(params: { tenantId: string }): HrPayrollRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT id, tenant_id as tenantId, folio, period_label as periodLabel,
              period_type as periodType, start_date as startDate, end_date as endDate,
              employees_count as employeesCount, total_perceptions as totalPerceptions,
              total_deductions as totalDeductions, total_net as totalNet,
              status, items_json as itemsJson, notes, created_by as createdBy,
              paid_at as paidAt, created_at as createdAt, updated_at as updatedAt
       FROM hr_payrolls
       WHERE tenant_id = ?
       ORDER BY start_date DESC, created_at DESC`
    )
    .all(params.tenantId) as any[]

  return rows.map((r) => ({
    ...r,
    items: safeJsonParse<HrPayrollItemLine[]>(r.itemsJson, [])
  }))
}

export function saveHrPayroll(input: SaveHrPayrollInput): HrPayrollRow {
  const db = getDb()
  const periodLabel = (input.periodLabel || '').trim()
  if (!periodLabel) throw new Error('La etiqueta del periodo de nómina es obligatoria')

  let items: HrPayrollItemLine[] = input.items || []
  if (items.length === 0) {
    // Calcular automáticamente la pre-nómina con base en los colaboradores activos y sus incidencias del periodo
    const employees = listHrEmployees({ tenantId: input.tenantId }).filter((e) => e.status !== 'terminated')
    const incidents = listHrIncidents({ tenantId: input.tenantId })
    const defaultDays = input.periodType === 'semanal' ? 7 : input.periodType === 'quincenal' ? 15 : 30

    items = employees.map((emp) => {
      const empIncidents = incidents.filter(
        (inc) =>
          inc.employeeId === emp.id &&
          inc.status !== 'rejected' &&
          inc.startDate >= input.startDate &&
          inc.startDate <= input.endDate
      )
      const absenceDays = empIncidents
        .filter((i) => i.incidentType === 'absence')
        .reduce((s, i) => s + Number(i.daysCount || 0), 0)
      const workedDays = emp.contractType === 'destajo' ? 0 : Math.max(0, defaultDays - absenceDays)

      // Cálculo de Sueldo Base / Iguala según esquema de contratación
      let basePay = 0
      if (emp.contractType === 'freelance' || emp.contractType === 'honorarios') {
        basePay = Math.round(Number(emp.baseSalary || 0) * 100) / 100
      } else if (emp.contractType === 'destajo') {
        // Garantía fija si tuviera baseSalary > 0, de lo contrario 0
        basePay = Math.round(Number(emp.baseSalary || 0) * 100) / 100
      } else {
        basePay = Math.round(workedDays * Number(emp.dailySalary || 0) * 100) / 100
      }

      // Cálculo de Destajo (Pares/Piezas producidas) o Entregables Freelance registrados en el periodo
      const pieceworkIncidents = empIncidents.filter(
        (i) => i.incidentType === 'piecework' || i.incidentType === 'freelance_fee'
      )
      const piecesProduced = pieceworkIncidents.reduce((s, i) => s + Number(i.daysCount || 0), 0)
      const pieceRate = Number(emp.pieceRate || 0)
      const pieceworkPay =
        Math.round(
          pieceworkIncidents.reduce(
            (s, i) => s + (Number(i.amount || 0) > 0 ? Number(i.amount) : Number(i.daysCount || 0) * pieceRate),
            0
          ) * 100
        ) / 100

      const bonuses = empIncidents
        .filter((i) => i.incidentType === 'bonus')
        .reduce((s, i) => s + Number(i.amount || 0), 0)
      const overtimePay = empIncidents
        .filter((i) => i.incidentType === 'overtime')
        .reduce((s, i) => s + Number(i.amount || 0), 0)
      const deductionIncs = empIncidents.filter((i) => i.incidentType === 'deduction' || i.incidentType === 'absence')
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

  const totalPerceptions =
    Math.round(
      items.reduce(
        (s, l) => s + Number(l.basePay || 0) + Number(l.pieceworkPay || 0) + Number(l.bonuses || 0) + Number(l.overtimePay || 0),
        0
      ) * 100
    ) / 100
  const totalDeductions = Math.round(items.reduce((s, l) => s + l.deductions, 0) * 100) / 100
  const totalNet = Math.round(items.reduce((s, l) => s + l.netPay, 0) * 100) / 100

  const count =
    (db.prepare('SELECT COUNT(*) as c FROM hr_payrolls WHERE tenant_id = ?').get(input.tenantId) as any)?.c || 0
  const folio = `NOM-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`
  const id = input.id || uuidv4()

  if (input.id) {
    db.prepare(
      `UPDATE hr_payrolls SET
         period_label = ?, period_type = ?, start_date = ?, end_date = ?,
         employees_count = ?, total_perceptions = ?, total_deductions = ?, total_net = ?,
         items_json = ?, notes = ?, updated_at = datetime('now','utc'), version = version + 1
       WHERE id = ? AND tenant_id = ?`
    ).run(
      periodLabel,
      input.periodType,
      input.startDate,
      input.endDate,
      items.length,
      totalPerceptions,
      totalDeductions,
      totalNet,
      JSON.stringify(items),
      input.notes?.trim() || null,
      id,
      input.tenantId
    )
  } else {
    db.prepare(
      `INSERT INTO hr_payrolls (
         id, tenant_id, folio, period_label, period_type, start_date, end_date,
         employees_count, total_perceptions, total_deductions, total_net,
         status, items_json, notes, created_by, created_at, updated_at, version
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, 'Recursos Humanos', datetime('now','utc'), datetime('now','utc'), 1)`
    ).run(
      id,
      input.tenantId,
      folio,
      periodLabel,
      input.periodType,
      input.startDate,
      input.endDate,
      items.length,
      totalPerceptions,
      totalDeductions,
      totalNet,
      JSON.stringify(items),
      input.notes?.trim() || null
    )
  }

  const all = listHrPayrolls({ tenantId: input.tenantId })
  return all.find((p) => p.id === id) || all[0]
}

export function updateHrPayrollStatus(params: {
  tenantId: string
  id: string
  status: 'open' | 'closed' | 'paid' | 'cancelled'
}): HrPayrollRow {
  const db = getDb()
  const paidAt = params.status === 'paid' ? new Date().toISOString() : null
  db.prepare(
    `UPDATE hr_payrolls SET
       status = ?, paid_at = COALESCE(?, paid_at),
       updated_at = datetime('now','utc'), version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(params.status, paidAt, params.tenantId, params.id)

  const all = listHrPayrolls({ tenantId: params.tenantId })
  const found = all.find((p) => p.id === params.id)
  if (!found) throw new Error('Periodo de nómina no encontrado')
  return found
}

export function getHrStats(params: { tenantId: string }): HrStatsSummary {
  const db = getDb()
  const activeEmployees =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status = 'active'")
        .get(params.tenantId) as any
    )?.c || 0
  const onLeaveEmployees =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status = 'on_leave'")
        .get(params.tenantId) as any
    )?.c || 0
  const departmentsCount =
    (
      db
        .prepare('SELECT COUNT(*) as c FROM hr_departments WHERE tenant_id = ? AND is_active = 1')
        .get(params.tenantId) as any
    )?.c || 0
  const openIncidents =
    (
      db
        .prepare("SELECT COUNT(*) as c FROM hr_incidents WHERE tenant_id = ? AND status IN ('pending','approved')")
        .get(params.tenantId) as any
    )?.c || 0
  const weeklySalarySum =
    (
      db
        .prepare(
          "SELECT IFNULL(SUM(daily_salary * 7), 0) as s FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status IN ('active','on_leave')"
        )
        .get(params.tenantId) as any
    )?.s || 0
  const biometricEnrolledCount =
    (
      db
        .prepare('SELECT COUNT(*) as c FROM biometric_profiles WHERE tenant_id = ? AND is_active = 1')
        .get(params.tenantId) as any
    )?.c || 0
  const payrollEmployeesCount =
    (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('indeterminado','temporal','prueba')"
        )
        .get(params.tenantId) as any
    )?.c || 0
  const pieceworkEmployeesCount =
    (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('destajo','mixto')"
        )
        .get(params.tenantId) as any
    )?.c || 0
  const freelanceEmployeesCount =
    (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM hr_employees WHERE tenant_id = ? AND is_active = 1 AND status IN ('active','on_leave') AND contract_type IN ('freelance','honorarios')"
        )
        .get(params.tenantId) as any
    )?.c || 0

  return {
    activeEmployees: Number(activeEmployees),
    onLeaveEmployees: Number(onLeaveEmployees),
    departmentsCount: Number(departmentsCount),
    openIncidents: Number(openIncidents),
    weeklyPayrollEstimate: Math.round(Number(weeklySalarySum) * 100) / 100,
    biometricEnrolledCount: Number(biometricEnrolledCount),
    payrollEmployeesCount: Number(payrollEmployeesCount),
    pieceworkEmployeesCount: Number(pieceworkEmployeesCount),
    freelanceEmployeesCount: Number(freelanceEmployeesCount)
  }
}
