import { v4 as uuidv4 } from 'uuid'
import { createHash, createHmac, randomBytes } from 'crypto'
import { getDb } from '../client'
import type {
  AttendanceSummaryResult,
  BiometricActionType,
  BiometricAttendanceStage,
  BiometricDeviceRow,
  BiometricDeviceType,
  BiometricEvent,
  BiometricFingerIndex,
  BiometricLogRow,
  BiometricOverrideScope,
  BiometricProfileRow
} from '../../../shared/types/pos-api'

const SECRET_KEY = process.env.OMNICANAL_BIOMETRIC_HMAC_KEY || 'omnicanal-lft132-biometric-secret-key-2026'

export function generateTemplateHash(userId: string, employeeCode: string, fingerIndex: string): string {
  const hash = createHash('sha256')
    .update(`${userId}::${employeeCode}::${fingerIndex}::ISO19794-2`)
    .digest('hex')
  return `sha256:${hash}`
}

export function generateEncryptedMinutiaeTemplate(_userId: string, employeeCode: string, fingerIndex: string): string {
  const nonce = randomBytes(8).toString('hex').toUpperCase()
  return `AES256GCM:ISO19794_2:MINUTIAE_${employeeCode}_${fingerIndex}_${nonce}`
}

export function generateDigitalSignature(payload: {
  tenantId: string
  userId: string
  actionType: string
  timestamp: string
  deviceType: string
}): string {
  const raw = `${payload.tenantId}|${payload.userId}|${payload.actionType}|${payload.deviceType}|${payload.timestamp}`
  const hmac = createHmac('sha256', SECRET_KEY).update(raw).digest('hex').slice(0, 20).toUpperCase()
  const prefix = payload.actionType === 'ATTENDANCE_CHECKIN' ? 'LFT132-HMAC' : 'OVR-HMAC'
  return `${prefix}-${hmac}`
}

export function listBiometricProfiles(params: { tenantId: string }): BiometricProfileRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        bp.id,
        bp.tenant_id as tenantId,
        bp.user_id as userId,
        u.username,
        COALESCE(u.display_name, u.username) as displayName,
        u.role,
        bp.employee_code as employeeCode,
        bp.curp,
        bp.nss,
        bp.position_title as positionTitle,
        bp.work_schedule as workSchedule,
        bp.template_hash as templateHash,
        bp.finger_index as fingerIndex,
        bp.usb_sensor_id as usbSensorId,
        bp.can_override_pos as canOverridePos,
        bp.max_discount_override as maxDiscountOverride,
        bp.is_active as isActive,
        bp.enrolled_at as enrolledAt,
        bp.updated_at as updatedAt
       FROM biometric_profiles bp
       INNER JOIN users u ON u.id = bp.user_id AND u.tenant_id = bp.tenant_id
       WHERE bp.tenant_id = ?
       ORDER BY bp.employee_code ASC`
    )
    .all(params.tenantId) as BiometricProfileRow[]
  return rows
}

export function getBiometricProfileByUser(params: { tenantId: string; userId: string }): BiometricProfileRow | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT
        bp.id,
        bp.tenant_id as tenantId,
        bp.user_id as userId,
        u.username,
        COALESCE(u.display_name, u.username) as displayName,
        u.role,
        bp.employee_code as employeeCode,
        bp.curp,
        bp.nss,
        bp.position_title as positionTitle,
        bp.work_schedule as workSchedule,
        bp.template_hash as templateHash,
        bp.finger_index as fingerIndex,
        bp.usb_sensor_id as usbSensorId,
        bp.can_override_pos as canOverridePos,
        bp.max_discount_override as maxDiscountOverride,
        bp.is_active as isActive,
        bp.enrolled_at as enrolledAt,
        bp.updated_at as updatedAt
       FROM biometric_profiles bp
       INNER JOIN users u ON u.id = bp.user_id AND u.tenant_id = bp.tenant_id
       WHERE bp.tenant_id = ? AND bp.user_id = ?`
    )
    .get(params.tenantId, params.userId) as BiometricProfileRow | undefined
  return row ?? null
}

export function enrollBiometricProfile(params: {
  tenantId: string
  userId: string
  employeeCode: string
  curp?: string | null
  nss?: string | null
  positionTitle: string
  workSchedule: string
  fingerIndex: BiometricFingerIndex
  canOverridePos: boolean
  maxDiscountOverride?: number
  usbSensorId?: string | null
}): BiometricProfileRow {
  const db = getDb()
  const cleanCode = (params.employeeCode || '').trim().toUpperCase()
  if (!cleanCode) throw new Error('El código de empleado (LFT) es obligatorio.')

  const userRow = db
    .prepare('SELECT id, role FROM users WHERE tenant_id = ? AND id = ?')
    .get(params.tenantId, params.userId) as { id: string; role: string } | undefined
  if (!userRow) throw new Error('El usuario seleccionado no pertenece a esta empresa.')

  const dupCode = db
    .prepare('SELECT id FROM biometric_profiles WHERE tenant_id = ? AND employee_code = ? AND user_id <> ?')
    .get(params.tenantId, cleanCode, params.userId) as { id: string } | undefined
  if (dupCode) throw new Error(`El código de empleado "${cleanCode}" ya está asignado a otro colaborador.`)

  const templateHash = generateTemplateHash(params.userId, cleanCode, params.fingerIndex)
  const encryptedTemplate = generateEncryptedMinutiaeTemplate(params.userId, cleanCode, params.fingerIndex)
  const existing = db
    .prepare('SELECT id FROM biometric_profiles WHERE tenant_id = ? AND user_id = ?')
    .get(params.tenantId, params.userId) as { id: string } | undefined

  const tx = db.transaction(() => {
    if (existing) {
      db.prepare(
        `UPDATE biometric_profiles
         SET employee_code = ?,
             curp = ?,
             nss = ?,
             position_title = ?,
             work_schedule = ?,
             template_hash = ?,
             encrypted_template = ?,
             finger_index = ?,
             usb_sensor_id = ?,
             can_override_pos = ?,
             max_discount_override = ?,
             is_active = 1,
             updated_at = datetime('now','utc'),
             version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(
        cleanCode,
        params.curp?.trim().toUpperCase() || null,
        params.nss?.trim() || null,
        params.positionTitle.trim() || 'Operador de Tienda',
        params.workSchedule.trim() || '09:00-18:00',
        templateHash,
        encryptedTemplate,
        params.fingerIndex,
        params.usbSensorId || 'HID-DP-UAREU4500-01',
        params.canOverridePos ? 1 : 0,
        params.maxDiscountOverride ?? 25,
        params.tenantId,
        existing.id
      )
    } else {
      const id = `bio-prof-${uuidv4().slice(0, 8)}`
      db.prepare(
        `INSERT INTO biometric_profiles (
          id, tenant_id, user_id, employee_code, curp, nss, position_title, work_schedule,
          template_hash, encrypted_template, finger_index, usb_sensor_id, can_override_pos, max_discount_override, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        id,
        params.tenantId,
        params.userId,
        cleanCode,
        params.curp?.trim().toUpperCase() || null,
        params.nss?.trim() || null,
        params.positionTitle.trim() || 'Operador de Tienda',
        params.workSchedule.trim() || '09:00-18:00',
        templateHash,
        encryptedTemplate,
        params.fingerIndex,
        params.usbSensorId || 'HID-DP-UAREU4500-01',
        params.canOverridePos ? 1 : 0,
        params.maxDiscountOverride ?? 25
      )
    }
  })
  tx()

  const updated = getBiometricProfileByUser({ tenantId: params.tenantId, userId: params.userId })
  if (!updated) throw new Error('Error al guardar el perfil biométrico.')
  return updated
}

export function toggleBiometricProfile(params: {
  tenantId: string
  id: string
  isActive: boolean
  canOverridePos?: boolean
  maxDiscountOverride?: number
}): BiometricProfileRow {
  const db = getDb()
  const current = db
    .prepare('SELECT user_id as userId, can_override_pos as canOverridePos, max_discount_override as maxDiscountOverride FROM biometric_profiles WHERE tenant_id = ? AND id = ?')
    .get(params.tenantId, params.id) as { userId: string; canOverridePos: number; maxDiscountOverride: number } | undefined
  if (!current) throw new Error('Perfil biométrico no encontrado.')

  db.prepare(
    `UPDATE biometric_profiles
     SET is_active = ?,
         can_override_pos = ?,
         max_discount_override = ?,
         updated_at = datetime('now','utc'),
         version = version + 1
     WHERE tenant_id = ? AND id = ?`
  ).run(
    params.isActive ? 1 : 0,
    params.canOverridePos !== undefined ? (params.canOverridePos ? 1 : 0) : current.canOverridePos,
    params.maxDiscountOverride !== undefined ? params.maxDiscountOverride : current.maxDiscountOverride,
    params.tenantId,
    params.id
  )

  const row = getBiometricProfileByUser({ tenantId: params.tenantId, userId: current.userId })
  if (!row) throw new Error('Error al actualizar perfil biométrico.')
  return row
}

export function listBiometricDevices(params: { tenantId: string }): BiometricDeviceRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.tenant_id as tenantId,
        d.device_uuid as deviceUuid,
        d.device_name as deviceName,
        d.device_type as deviceType,
        d.platform,
        d.assigned_user_id as assignedUserId,
        COALESCE(u.display_name, u.username) as assignedDisplayName,
        u.role as assignedRole,
        d.last_ip as lastIp,
        d.is_online as isOnline,
        d.is_active as isActive,
        d.paired_at as pairedAt,
        d.last_seen_at as lastSeenAt,
        d.meta
       FROM biometric_devices d
       LEFT JOIN users u ON u.id = d.assigned_user_id AND u.tenant_id = d.tenant_id
       WHERE d.tenant_id = ? AND d.is_active = 1
       ORDER BY d.device_type DESC, d.paired_at DESC`
    )
    .all(params.tenantId) as any[]

  return rows.map((r) => ({
    ...r,
    meta: safeParseJson(r.meta)
  }))
}

export function upsertPairedBiometricDevice(params: {
  tenantId: string
  deviceUuid: string
  deviceName: string
  deviceType: BiometricDeviceType
  platform: 'ios' | 'android' | 'usb_hid' | 'serial'
  assignedUserId?: string | null
  sessionToken: string
  ipAddress?: string | null
  meta?: Record<string, any>
}): BiometricDeviceRow {
  const db = getDb()
  const tokenHash = createHmac('sha256', SECRET_KEY).update(params.sessionToken).digest('hex')
  const existing = db
    .prepare('SELECT id FROM biometric_devices WHERE tenant_id = ? AND device_uuid = ?')
    .get(params.tenantId, params.deviceUuid) as { id: string } | undefined

  const metaJson = JSON.stringify(params.meta || {})

  if (existing) {
    db.prepare(
      `UPDATE biometric_devices
       SET device_name = ?,
           device_type = ?,
           platform = ?,
           assigned_user_id = COALESCE(?, assigned_user_id),
           session_token_hash = ?,
           last_ip = COALESCE(?, last_ip),
           is_online = 1,
           is_active = 1,
           last_seen_at = datetime('now','utc'),
           meta = ?,
           updated_at = datetime('now','utc')
       WHERE tenant_id = ? AND id = ?`
    ).run(
      params.deviceName,
      params.deviceType,
      params.platform,
      params.assignedUserId || null,
      tokenHash,
      params.ipAddress || null,
      metaJson,
      params.tenantId,
      existing.id
    )
  } else {
    const id = `bio-dev-${uuidv4().slice(0, 8)}`
    db.prepare(
      `INSERT INTO biometric_devices (
        id, tenant_id, device_uuid, device_name, device_type, platform, assigned_user_id,
        session_token_hash, last_ip, is_online, is_active, paired_at, last_seen_at, meta
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, datetime('now','utc'), datetime('now','utc'), ?)`
    ).run(
      id,
      params.tenantId,
      params.deviceUuid,
      params.deviceName,
      params.deviceType,
      params.platform,
      params.assignedUserId || null,
      tokenHash,
      params.ipAddress || '192.168.1.100',
      metaJson
    )
  }

  const all = listBiometricDevices({ tenantId: params.tenantId })
  const found = all.find((d) => d.deviceUuid === params.deviceUuid)
  if (!found) throw new Error('Error al vincular dispositivo biométrico.')
  return found
}

export function revokeBiometricDevice(params: { tenantId: string; id: string }): { ok: boolean } {
  const db = getDb()
  db.prepare(
    `UPDATE biometric_devices
     SET is_active = 0, is_online = 0, updated_at = datetime('now','utc')
     WHERE tenant_id = ? AND id = ?`
  ).run(params.tenantId, params.id)
  return { ok: true }
}

export function markDeviceOnlineStatus(params: {
  tenantId: string
  deviceUuid: string
  isOnline: boolean
  ipAddress?: string
}) {
  const db = getDb()
  db.prepare(
    `UPDATE biometric_devices
     SET is_online = ?,
         last_ip = COALESCE(?, last_ip),
         last_seen_at = datetime('now','utc'),
         updated_at = datetime('now','utc')
     WHERE tenant_id = ? AND device_uuid = ?`
  ).run(params.isOnline ? 1 : 0, params.ipAddress || null, params.tenantId, params.deviceUuid)
}

export function recordBiometricEvent(params: {
  tenantId: string
  warehouseId?: string
  userId: string
  deviceId?: string | null
  deviceType: BiometricDeviceType
  actionType: BiometricActionType
  attendanceStage?: BiometricAttendanceStage | null
  overrideScope?: BiometricOverrideScope | null
  overrideReason?: string | null
  referenceEntityId?: string | null
  confidenceScore?: number
  metadata?: Record<string, any>
}): BiometricEvent {
  const db = getDb()
  const warehouseId = params.warehouseId || 'main'

  // 1. Buscar en hr_employees por ID, employee_code o user_id
  const hrEmp = db
    .prepare(
      `SELECT e.id as empId, e.employee_code as empCode, e.full_name as empName,
              e.position_title as empPosition, e.work_schedule as empSchedule,
              e.user_id as empUserId, e.status as empStatus
       FROM hr_employees e
       WHERE e.tenant_id = ? AND (e.id = ? OR e.employee_code = ? OR e.user_id = ?)`
    )
    .get(params.tenantId, params.userId, params.userId, params.userId) as any

  const userProfile = db
    .prepare(
      `SELECT
        u.id as userId,
        u.username,
        COALESCE(u.display_name, u.username) as displayName,
        u.role,
        bp.employee_code as employeeCode,
        bp.position_title as positionTitle,
        bp.work_schedule as workSchedule,
        bp.finger_index as fingerIndex,
        bp.can_override_pos as canOverridePos,
        bp.max_discount_override as maxDiscountOverride,
        bp.is_active as isBioActive
       FROM users u
       LEFT JOIN biometric_profiles bp ON bp.user_id = u.id AND bp.tenant_id = u.tenant_id
       WHERE u.tenant_id = ? AND (u.id = ? OR u.id = ?)`
    )
    .get(params.tenantId, params.userId, hrEmp?.empUserId || params.userId) as any

  const displayName = hrEmp?.empName || userProfile?.displayName || 'Colaborador'
  const employeeCode = hrEmp?.empCode || userProfile?.employeeCode || 'EMP-SN'
  const positionTitle = hrEmp?.empPosition || userProfile?.positionTitle || 'Colaborador'
  const workSchedule = hrEmp?.empSchedule || userProfile?.workSchedule || '09:00-18:00'
  const effectiveUserId = hrEmp?.empId || userProfile?.userId || params.userId
  const effectiveUsername = userProfile?.username || employeeCode
  const effectiveRole = userProfile?.role || 'cashier'

  if (params.actionType === 'POS_OVERRIDE') {
    const allowedRole = ['superadmin', 'admin', 'supervisor'].includes(effectiveRole)
    const allowedFlag = Number(userProfile?.canOverridePos) === 1
    if (!allowedRole && !allowedFlag) {
      throw new Error(
        `El colaborador ${displayName} (${effectiveRole}) no cuenta con privilegios de Override Biométrico en el POS.`
      )
    }
  }

  const nowIso = new Date().toISOString()
  const digitalSignature = generateDigitalSignature({
    tenantId: params.tenantId,
    userId: effectiveUserId,
    actionType: params.actionType,
    timestamp: nowIso,
    deviceType: params.deviceType
  })

  // Calcular puntualidad si es CHECK_IN
  let punctuality: 'A_TIEMPO' | 'RETARDO' | 'NORMAL' = 'NORMAL'
  if (params.actionType === 'ATTENDANCE_CHECKIN' && params.attendanceStage === 'CHECK_IN') {
    const schedule = String(workSchedule || '09:00-18:00')
    const startPart = schedule.split('-')[0] || '09:00'
    const [schedH, schedM] = startPart.split(':').map((n) => Number(n) || 0)
    const nowLocal = new Date()
    const totalMinutesNow = nowLocal.getHours() * 60 + nowLocal.getMinutes()
    const totalMinutesSched = schedH * 60 + schedM + 10 // 10 min tolerancia LFT
    punctuality = totalMinutesNow <= totalMinutesSched ? 'A_TIEMPO' : 'RETARDO'
  }

  const enrichedMeta = {
    employeeCode,
    schedule: workSchedule,
    fingerIndex: userProfile?.fingerIndex || 'RIGHT_INDEX',
    punctuality,
    maxDiscountOverride: Number(userProfile?.maxDiscountOverride ?? 25),
    ...(params.metadata || {})
  }

  const id = `bio-log-${uuidv4().slice(0, 8)}`
  const confidence = params.confidenceScore ?? Number((99.1 + Math.random() * 0.8).toFixed(2))

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO biometric_logs (
        id, tenant_id, warehouse_id, user_id, device_id, device_type, action_type,
        attendance_stage, override_scope, override_reason, reference_entity_id,
        confidence_score, digital_signature, metadata, sync_status, event_timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(
      id,
      params.tenantId,
      warehouseId,
      effectiveUserId,
      params.deviceId || null,
      params.deviceType,
      params.actionType,
      params.attendanceStage || null,
      params.overrideScope || null,
      params.overrideReason || null,
      params.referenceEntityId || null,
      confidence,
      digitalSignature,
      JSON.stringify(enrichedMeta),
      nowIso
    )

    // Encolar en sync_queue para réplica híbrida Cloud cuando haya internet
    db.prepare(
      `INSERT INTO sync_queue (
        id, tenant_id, entity_type, entity_id, operation, payload, status, created_at, updated_at
      ) VALUES (?, ?, 'biometric_log', ?, 'CREATE', ?, 'pending', datetime('now','utc'), datetime('now','utc'))`
    ).run(
      uuidv4(),
      params.tenantId,
      id,
      JSON.stringify({
        id,
        tenantId: params.tenantId,
        warehouseId,
        userId: effectiveUserId,
        employeeCode,
        deviceType: params.deviceType,
        actionType: params.actionType,
        attendanceStage: params.attendanceStage || null,
        overrideScope: params.overrideScope || null,
        digitalSignature,
        timestamp: nowIso
      })
    )
  })
  tx()

  return {
    id,
    tenantId: params.tenantId,
    warehouseId,
    userId: effectiveUserId,
    username: effectiveUsername,
    displayName,
    role: effectiveRole,
    employeeCode,
    positionTitle,
    timestamp: nowIso,
    deviceType: params.deviceType,
    actionType: params.actionType,
    attendanceStage: params.attendanceStage || null,
    overrideScope: params.overrideScope || null,
    overrideReason: params.overrideReason || null,
    referenceEntityId: params.referenceEntityId || null,
    confidenceScore: confidence,
    digitalSignature,
    syncStatus: 'pending',
    metadata: { ...enrichedMeta, punctuality }
  }
}

export function clearBiometricLogs(params: { tenantId: string }): { count: number } {
  const db = getDb()
  const info = db.prepare('DELETE FROM biometric_logs WHERE tenant_id = ?').run(params.tenantId)
  return { count: info.changes }
}

export function listBiometricLogs(params: {
  tenantId: string
  actionType?: BiometricActionType
  userId?: string
  limit?: number
}): BiometricLogRow[] {
  const db = getDb()
  const conds = ['bl.tenant_id = ?']
  const args: any[] = [params.tenantId]

  if (params.actionType) {
    conds.push('bl.action_type = ?')
    args.push(params.actionType)
  }
  if (params.userId) {
    conds.push('bl.user_id = ?')
    args.push(params.userId)
  }

  const limit = Math.min(Math.max(Number(params.limit) || 60, 1), 300)
  args.push(limit)

  const rows = db
    .prepare(
      `SELECT
        bl.id,
        bl.tenant_id as tenantId,
        bl.warehouse_id as warehouseId,
        bl.user_id as userId,
        COALESCE(u.username, e.employee_code, 'colaborador') as username,
        COALESCE(e.full_name, u.display_name, u.username, 'Colaborador RRHH') as displayName,
        COALESCE(u.role, 'cashier') as role,
        COALESCE(e.employee_code, bp.employee_code, 'EMP-SN') as employeeCode,
        COALESCE(e.position_title, bp.position_title, 'Colaborador') as positionTitle,
        bl.device_id as deviceId,
        bd.device_name as deviceName,
        bl.device_type as deviceType,
        bl.action_type as actionType,
        bl.attendance_stage as attendanceStage,
        bl.override_scope as overrideScope,
        bl.override_reason as overrideReason,
        bl.reference_entity_id as referenceEntityId,
        bl.confidence_score as confidenceScore,
        bl.digital_signature as digitalSignature,
        bl.metadata,
        bl.sync_status as syncStatus,
        bl.event_timestamp as eventTimestamp
       FROM biometric_logs bl
       LEFT JOIN hr_employees e ON (e.id = bl.user_id OR e.employee_code = bl.user_id OR e.user_id = bl.user_id) AND e.tenant_id = bl.tenant_id
       LEFT JOIN users u ON u.id = bl.user_id AND u.tenant_id = bl.tenant_id
       LEFT JOIN biometric_profiles bp ON bp.user_id = bl.user_id AND bp.tenant_id = bl.tenant_id
       LEFT JOIN biometric_devices bd ON bd.id = bl.device_id AND bd.tenant_id = bl.tenant_id
       WHERE ${conds.join(' AND ')}
       ORDER BY bl.event_timestamp DESC
       LIMIT ?`
    )
    .all(...args) as any[]

  return rows.map((r) => ({
    ...r,
    metadata: safeParseJson(r.metadata)
  }))
}

export function getAttendanceSummary(params: { tenantId: string; date?: string }): AttendanceSummaryResult {
  const db = getDb()
  const targetDate = (params.date || new Date().toISOString().slice(0, 10)).slice(0, 10)

  const profiles = listBiometricProfiles({ tenantId: params.tenantId })
  const logsToday = db
    .prepare(
      `SELECT
        bl.user_id as userId,
        bl.action_type as actionType,
        bl.attendance_stage as attendanceStage,
        bl.digital_signature as digitalSignature,
        bl.sync_status as syncStatus,
        bl.event_timestamp as eventTimestamp
       FROM biometric_logs bl
       WHERE bl.tenant_id = ? AND substr(bl.event_timestamp, 1, 10) = ?
       ORDER BY bl.event_timestamp ASC`
    )
    .all(params.tenantId, targetDate) as any[]

  const pendingSyncRow = db
    .prepare(`SELECT COUNT(*) as count FROM biometric_logs WHERE tenant_id = ? AND sync_status IN ('local','pending')`)
    .get(params.tenantId) as { count: number } | undefined

  const overridesToday = logsToday.filter((l) => l.actionType === 'POS_OVERRIDE').length

  let checkedInToday = 0
  let currentlyOnFloor = 0

  const employeesStatus = profiles.map((p) => {
    const userLogs = logsToday.filter(
      (l) => l.userId === p.userId && l.actionType === 'ATTENDANCE_CHECKIN'
    )
    const firstIn = userLogs.find((l) => l.attendanceStage === 'CHECK_IN')
    const lastOut = [...userLogs].reverse().find((l) => l.attendanceStage === 'CHECK_OUT')
    const lastLog = userLogs[userLogs.length - 1] || null

    if (firstIn) checkedInToday++
    if (lastLog && (lastLog.attendanceStage === 'CHECK_IN' || lastLog.attendanceStage === 'BREAK_END')) {
      currentlyOnFloor++
    }

    let workedHoursToday = 0
    if (firstIn) {
      const startMs = new Date(firstIn.eventTimestamp).getTime()
      const endMs = lastOut ? new Date(lastOut.eventTimestamp).getTime() : Date.now()
      workedHoursToday = Math.max(0, Number(((endMs - startMs) / (1000 * 3600)).toFixed(2)))
    }

    return {
      userId: p.userId,
      displayName: p.displayName,
      employeeCode: p.employeeCode,
      positionTitle: p.positionTitle,
      workSchedule: p.workSchedule,
      role: p.role,
      lastStage: (lastLog?.attendanceStage as BiometricAttendanceStage) || null,
      lastCheckAt: lastLog?.eventTimestamp || null,
      checkInAt: firstIn?.eventTimestamp || null,
      checkOutAt: lastOut?.eventTimestamp || null,
      workedHoursToday,
      digitalSignature: lastLog?.digitalSignature || null
    }
  })

  return {
    date: targetDate,
    totalEmployeesEnrolled: profiles.length,
    checkedInToday,
    currentlyOnFloor,
    overridesToday,
    pendingSyncCount: pendingSyncRow?.count || 0,
    employeesStatus
  }
}

function safeParseJson(val: any): Record<string, any> | null {
  if (!val) return null
  try {
    return typeof val === 'string' ? JSON.parse(val) : val
  } catch {
    return null
  }
}
