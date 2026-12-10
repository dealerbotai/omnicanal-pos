import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { openChecadorKioskWindow } from '../app/window'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveOperationsService } from '../modules/operations/operations.service'
import { biometricBAL } from '../services/biometric/biometric-abstraction.service'

export function registerBiometricHandlers(): void {
  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.status, requireSession: true },
    (params) => biometricBAL.getHardwareStatus(params?.tenantId || 'eskinboots')
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.profilesList, requireSession: true },
    (params) => resolveOperationsService().biometric.profilesList(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.profileEnroll,
      permission: 'biometrics.manage',
      mutation: {
        module: 'biometric',
        action: 'PROFILES_ENROLL',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) =>
      resolveOperationsService().biometric.profileEnroll({
        tenantId: params.tenantId,
        userId: params.userId,
        employeeCode: params.employeeCode,
        curp: params.curp,
        nss: params.nss,
        positionTitle: params.positionTitle,
        workSchedule: params.workSchedule,
        fingerIndex: params.fingerIndex,
        canOverridePos: Boolean(params.canOverridePos),
        maxDiscountOverride: params.maxDiscountOverride
      })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.profileToggle,
      permission: 'biometrics.manage',
      mutation: {
        module: 'biometric',
        action: 'PROFILES_TOGGLE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) =>
      resolveOperationsService().biometric.profileToggle({
        tenantId: params.tenantId,
        id: params.id,
        isActive: Boolean(params.isActive),
        canOverridePos: params.canOverridePos,
        maxDiscountOverride: params.maxDiscountOverride
      })
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.devicesList, requireSession: true },
    (params) => resolveOperationsService().biometric.devicesList(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.deviceGeneratePairingQr, permission: 'biometrics.manage' },
    (params) =>
      biometricBAL.generatePairingQr({
        tenantId: params.tenantId,
        assignedUserId: params.assignedUserId,
        deviceLabel: params.deviceLabel
      })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.devicePairConfirm,
      permission: 'biometrics.manage',
      mutation: {
        module: 'biometric',
        action: 'DEVICES_PAIRCONFIRM',
        operation: 'UPDATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) =>
      biometricBAL.confirmDevicePairing({
        tenantId: params.tenantId,
        pairingToken: params.pairingToken,
        deviceUuid: params.deviceUuid,
        deviceName: params.deviceName,
        platform: params.platform,
        assignedUserId: params.assignedUserId,
        ipAddress: params.ipAddress
      })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.deviceRevoke,
      permission: 'biometrics.manage',
      mutation: {
        module: 'biometric',
        action: 'DEVICES_REVOKE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.id
      }
    },
    (params) => resolveOperationsService().biometric.deviceRevoke(params)
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.usbConfigure, permission: 'biometrics.manage' },
    (params) => biometricBAL.configureUsbScanner(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.simulateScan,
      permission: 'biometrics.manage',
      warehouseFields: ['warehouseId']
    },
    (params) =>
      biometricBAL.triggerBiometricScan({
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        userId: params.userId,
        deviceType: params.deviceType,
        actionType: params.actionType,
        attendanceStage: params.attendanceStage,
        overrideScope: params.overrideScope,
        overrideReason: params.overrideReason,
        referenceEntityId: params.referenceEntityId,
        challengeId: params.challengeId
      })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.requestOverride,
      requireSession: true,
      warehouseFields: ['warehouseId']
    },
    (params) =>
      biometricBAL.requestSupervisorOverride({
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        overrideScope: params.overrideScope,
        reason: params.reason,
        referenceEntityId: params.referenceEntityId,
        requestedAmount: params.requestedAmount
      })
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.cancelOverride, requireSession: true },
    (params) => biometricBAL.cancelSupervisorOverride(params?.challengeId)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.attendanceCheck,
      requireSession: true,
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'biometric',
        action: 'ATTENDANCE_CHECK',
        operation: 'CREATE',
        resolveEntityId: (_p, res) => res?.id
      }
    },
    (params) =>
      biometricBAL.triggerBiometricScan({
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        userId: params.userId,
        deviceType: params.deviceType || 'USB_SCANNER',
        actionType: 'ATTENDANCE_CHECKIN',
        attendanceStage: params.stage,
        overrideReason: params.notes || null
      })
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.logsList, requireSession: true },
    (params) =>
      resolveOperationsService().biometric.logsList({
        tenantId: params.tenantId,
        actionType: params?.actionType,
        userId: params?.userId,
        limit: params?.limit
      })
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.clearLogs, permission: 'biometrics.manage' },
    (params) => resolveOperationsService().biometric.clearLogs({ tenantId: params.tenantId })
  )

  registerModularIpcHandler(
    { channel: IPC_CHANNELS.biometric.attendanceSummary, requireSession: true },
    (params) =>
      resolveOperationsService().biometric.attendanceSummary({
        tenantId: params.tenantId,
        date: params?.date
      })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.biometric.openKioskWindow,
      requireSession: true,
      tenantScoped: false
    },
    async () => {
      openChecadorKioskWindow()
      return { ok: true }
    }
  )
}
