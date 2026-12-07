import { BrowserWindow } from 'electron'
import { EventEmitter } from 'events'
import { v4 as uuidv4 } from 'uuid'
import { UsbScannerDriver, type UsbRawCapturePayload } from './usb-scanner.driver'
import { LanBiometricWsServer, type MobileRawBiometricPayload } from './lan-ws.server'
import {
  listBiometricDevices,
  markDeviceOnlineStatus,
  recordBiometricEvent,
  upsertPairedBiometricDevice
} from '../../db/repositories/biometric.repo'
import type {
  BiometricActionType,
  BiometricAttendanceStage,
  BiometricDeviceRow,
  BiometricDeviceType,
  BiometricEvent,
  BiometricHardwareStatus,
  BiometricOverrideChallenge,
  BiometricOverrideScope,
  PairingQrPayload
} from '../../../shared/types/pos-api'

/**
 * Biometric Abstraction Layer (BAL)
 * ---------------------------------
 * Interfaz unificada en el proceso principal de Electron que normaliza
 * eventos de autenticación (`BiometricEvent`) provenientes tanto del
 * lector físico USB/Serial como del servidor WebSocket móvil en red LAN.
 */
export interface BiometricLayerDeps {
  usbDriver?: UsbScannerDriver
  wsServer?: LanBiometricWsServer
}

export class BiometricAbstractionLayer extends EventEmitter {
  private usbDriver: UsbScannerDriver
  private wsServer: LanBiometricWsServer
  private activeChallenge: BiometricOverrideChallenge | null = null
  private initialized = false

  constructor(deps: BiometricLayerDeps = {}) {
    super()
    this.usbDriver = deps.usbDriver ?? new UsbScannerDriver()
    this.wsServer = deps.wsServer ?? new LanBiometricWsServer()
  }

  public init(): void {
    if (this.initialized) return
    this.initialized = true

    this.wsServer.start()

    // 1. Eventos provenientes del Lector Físico USB/Serial
    this.usbDriver.on('capture', (raw: UsbRawCapturePayload) => {
      try {
        const effectiveAction =
          this.activeChallenge && raw.actionType === 'POS_OVERRIDE' ? 'POS_OVERRIDE' : raw.actionType
        const effectiveScope =
          effectiveAction === 'POS_OVERRIDE'
            ? raw.overrideScope || this.activeChallenge?.overrideScope || 'GENERAL_AUTH'
            : null
        const effectiveReason =
          effectiveAction === 'POS_OVERRIDE'
            ? raw.overrideReason || this.activeChallenge?.reason || 'Autorizado por Huella USB'
            : raw.overrideReason || 'Registro biométrico en lector físico USB (Art. 132 LFT)'

        const event = recordBiometricEvent({
          tenantId: raw.tenantId,
          warehouseId: raw.warehouseId || this.activeChallenge?.warehouseId || 'main',
          userId: raw.userId,
          deviceId: 'bio-dev-usb-01',
          deviceType: 'USB_SCANNER',
          actionType: effectiveAction,
          attendanceStage: effectiveAction === 'ATTENDANCE_CHECKIN' ? raw.attendanceStage || 'CHECK_IN' : null,
          overrideScope: effectiveScope,
          overrideReason: effectiveReason,
          referenceEntityId: raw.referenceEntityId || this.activeChallenge?.referenceEntityId || null,
          metadata: {
            deviceName: raw.sensorModel,
            deviceUuid: `${raw.vendorId}:${raw.productId}`,
            portPath: raw.portPath,
            challengeId: raw.challengeId || this.activeChallenge?.challengeId || null
          }
        })

        if (effectiveAction === 'POS_OVERRIDE' && this.activeChallenge) {
          this.activeChallenge = null
          this.usbDriver.setOverrideListening(false)
        }

        this.dispatchNormalizedEvent(event)
      } catch (err) {
        console.error('[BAL] Error procesando captura USB:', err)
      }
    })

    // 2. Eventos provenientes del Servidor WebSocket Móvil LAN
    this.wsServer.on('biometric-auth', (raw: MobileRawBiometricPayload) => {
      try {
        const devices = listBiometricDevices({ tenantId: raw.tenantId })
        const matchedDev = devices.find((d) => d.deviceUuid === raw.deviceUuid)

        const effectiveAction =
          this.activeChallenge && raw.actionType === 'POS_OVERRIDE' ? 'POS_OVERRIDE' : raw.actionType
        const effectiveScope =
          effectiveAction === 'POS_OVERRIDE'
            ? raw.overrideScope || this.activeChallenge?.overrideScope || 'GENERAL_AUTH'
            : null
        const effectiveReason =
          effectiveAction === 'POS_OVERRIDE'
            ? raw.overrideReason || this.activeChallenge?.reason || 'Autorizado desde Smartphone Remoto LAN'
            : raw.overrideReason || 'Asistencia registrada vía Smartphone Biométrico LAN (Art. 132 LFT)'

        const event = recordBiometricEvent({
          tenantId: raw.tenantId,
          warehouseId: raw.warehouseId || this.activeChallenge?.warehouseId || 'main',
          userId: raw.userId,
          deviceId: matchedDev?.id || 'bio-dev-mob-01',
          deviceType: 'MOBILE_DEVICE',
          actionType: effectiveAction,
          attendanceStage: effectiveAction === 'ATTENDANCE_CHECKIN' ? raw.attendanceStage || 'CHECK_IN' : null,
          overrideScope: effectiveScope,
          overrideReason: effectiveReason,
          referenceEntityId: raw.referenceEntityId || this.activeChallenge?.referenceEntityId || null,
          metadata: {
            deviceName: raw.deviceName,
            deviceUuid: raw.deviceUuid,
            ipAddress: raw.ipAddress,
            challengeId: raw.challengeId || this.activeChallenge?.challengeId || null
          }
        })

        if (effectiveAction === 'POS_OVERRIDE' && this.activeChallenge) {
          this.activeChallenge = null
          this.usbDriver.setOverrideListening(false)
        }

        this.dispatchNormalizedEvent(event)
      } catch (err) {
        console.error('[BAL] Error procesando autenticación móvil WS:', err)
      }
    })

    this.wsServer.on('pair-request', (req: any) => {
      try {
        const paired = this.confirmDevicePairing({
          tenantId: req.tenantId,
          pairingToken: req.pairingToken,
          deviceUuid: req.deviceUuid,
          deviceName: req.deviceName,
          platform: req.platform,
          assignedUserId: req.assignedUserId,
          ipAddress: req.ipAddress
        })
        req.reply({
          type: 'ACK',
          message: `Dispositivo "${paired.deviceName}" vinculado exitosamente.`
        })
        this.broadcastHardwareStatus(req.tenantId)
      } catch (err: any) {
        req.reply({
          type: 'ERROR',
          message: err?.message || 'Error vinculando dispositivo'
        })
      }
    })

    this.wsServer.on('client-hello', (client: any) => {
      try {
        markDeviceOnlineStatus({
          tenantId: client.tenantId,
          deviceUuid: client.deviceUuid,
          isOnline: true,
          ipAddress: client.ipAddress
        })
        this.broadcastHardwareStatus(client.tenantId)
      } catch {
        // ignore
      }
    })

    this.wsServer.on('client-disconnected', (client: any) => {
      try {
        markDeviceOnlineStatus({
          tenantId: client.tenantId,
          deviceUuid: client.deviceUuid,
          isOnline: false
        })
        this.broadcastHardwareStatus(client.tenantId)
      } catch {
        // ignore
      }
    })

    this.usbDriver.on('status-changed', () => {
      this.broadcastHardwareStatus('eskinboots')
    })

    this.wsServer.on('status-changed', () => {
      this.broadcastHardwareStatus('eskinboots')
    })
  }

  public shutdown(): void {
    try {
      this.wsServer.stop()
      this.initialized = false
    } catch {
      // ignore shutdown errors
    }
  }

  public getHardwareStatus(_tenantId?: string): BiometricHardwareStatus {
    return {
      usbScanner: this.usbDriver.getStatus(),
      lanWsServer: this.wsServer.getStatus(),
      activeChallenge: this.activeChallenge
    }
  }

  public configureUsbScanner(params: {
    tenantId: string
    connected?: boolean
    modelName?: string
    portPath?: string
    vendorId?: string
    productId?: string
  }): BiometricHardwareStatus {
    this.usbDriver.configure(params)
    return this.getHardwareStatus(params.tenantId)
  }

  public generatePairingQr(params: {
    tenantId: string
    assignedUserId?: string | null
    deviceLabel?: string
  }): PairingQrPayload {
    return this.wsServer.generatePairingQr(params)
  }

  public confirmDevicePairing(params: {
    tenantId: string
    pairingToken: string
    deviceUuid: string
    deviceName: string
    platform: 'ios' | 'android' | 'usb_hid' | 'serial'
    assignedUserId?: string | null
    ipAddress?: string
  }): BiometricDeviceRow {
    // Valida el token si fue emitido por QR o permite token directo en red local
    this.wsServer.consumePairingToken(params.pairingToken)
    const sessionToken = `sess_${uuidv4().replace(/-/g, '')}`

    const device = upsertPairedBiometricDevice({
      tenantId: params.tenantId,
      deviceUuid: params.deviceUuid,
      deviceName: params.deviceName,
      deviceType: params.platform === 'usb_hid' || params.platform === 'serial' ? 'USB_SCANNER' : 'MOBILE_DEVICE',
      platform: params.platform,
      assignedUserId: params.assignedUserId || null,
      sessionToken,
      ipAddress: params.ipAddress || this.wsServer.getLanIp(),
      meta: {
        pairedVia: 'QR_LAN_WEBSOCKET',
        biometricApi: params.platform === 'ios' ? 'LocalAuthentication (FaceID/TouchID)' : 'Android BiometricPrompt'
      }
    })

    this.broadcastHardwareStatus(params.tenantId)
    return device
  }

  public requestSupervisorOverride(params: {
    tenantId: string
    warehouseId?: string
    overrideScope: BiometricOverrideScope
    reason: string
    referenceEntityId?: string | null
    requestedAmount?: number
  }): BiometricOverrideChallenge {
    const now = Date.now()
    const challenge: BiometricOverrideChallenge = {
      challengeId: `OVR-CHAL-${uuidv4().slice(0, 8).toUpperCase()}`,
      tenantId: params.tenantId,
      warehouseId: params.warehouseId || 'main',
      overrideScope: params.overrideScope,
      reason: params.reason,
      referenceEntityId: params.referenceEntityId || null,
      requestedAmount: params.requestedAmount,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 2 * 60 * 1000).toISOString(),
      notifiedMobileCount: 0,
      usbListening: this.usbDriver.getStatus().connected
    }

    this.activeChallenge = challenge
    this.usbDriver.setOverrideListening(true)
    challenge.notifiedMobileCount = this.wsServer.broadcastOverrideChallenge(challenge)
    this.broadcastHardwareStatus(params.tenantId)
    return challenge
  }

  public cancelSupervisorOverride(_challengeId?: string): { ok: boolean } {
    this.activeChallenge = null
    this.usbDriver.setOverrideListening(false)
    this.broadcastHardwareStatus('eskinboots')
    return { ok: true }
  }

  /**
   * Dispara una lectura biométrica por cualquiera de las dos vías (USB_SCANNER o MOBILE_DEVICE)
   * pasando por toda la tubería real de validación, firma HMAC-SHA256, SQLite y broadcast IPC.
   */
  public triggerBiometricScan(params: {
    tenantId: string
    warehouseId?: string
    userId: string
    deviceType: BiometricDeviceType
    actionType: BiometricActionType
    attendanceStage?: BiometricAttendanceStage | null
    overrideScope?: BiometricOverrideScope | null
    overrideReason?: string | null
    referenceEntityId?: string | null
    challengeId?: string | null
  }): BiometricEvent {
    if (params.deviceType === 'USB_SCANNER') {
      const usbStatus = this.usbDriver.getStatus()
      if (!usbStatus.connected) {
        throw new Error('El lector físico USB está desconectado. Conéctalo o usa el Smartphone vinculado en red LAN.')
      }
    }

    const devices = listBiometricDevices({ tenantId: params.tenantId })
    const matchingDevice =
      devices.find((d) => d.deviceType === params.deviceType && d.isOnline === 1) ||
      devices.find((d) => d.deviceType === params.deviceType)

    const effectiveScope =
      params.actionType === 'POS_OVERRIDE'
        ? params.overrideScope || this.activeChallenge?.overrideScope || 'GENERAL_AUTH'
        : null

    const effectiveReason =
      params.actionType === 'POS_OVERRIDE'
        ? params.overrideReason ||
          this.activeChallenge?.reason ||
          (params.deviceType === 'USB_SCANNER'
            ? 'Autorizado con Huella en Lector USB'
            : 'Autorizado en Smartphone por WebSocket LAN')
        : params.overrideReason ||
          `Registro de asistencia (${params.attendanceStage || 'CHECK_IN'}) conforme al Art. 132 Fracc. XXXIV LFT`

    const event = recordBiometricEvent({
      tenantId: params.tenantId,
      warehouseId: params.warehouseId || this.activeChallenge?.warehouseId || 'main',
      userId: params.userId,
      deviceId: matchingDevice?.id || (params.deviceType === 'USB_SCANNER' ? 'bio-dev-usb-01' : 'bio-dev-mob-01'),
      deviceType: params.deviceType,
      actionType: params.actionType,
      attendanceStage: params.actionType === 'ATTENDANCE_CHECKIN' ? params.attendanceStage || 'CHECK_IN' : null,
      overrideScope: effectiveScope,
      overrideReason: effectiveReason,
      referenceEntityId: params.referenceEntityId || this.activeChallenge?.referenceEntityId || null,
      metadata: {
        deviceName:
          matchingDevice?.deviceName ||
          (params.deviceType === 'USB_SCANNER'
            ? this.usbDriver.getStatus().modelName
            : 'Smartphone Biométrico LAN'),
        deviceUuid:
          matchingDevice?.deviceUuid ||
          (params.deviceType === 'USB_SCANNER' ? 'HID-VID05BA-PID000A' : 'MOB-UUID-SUPERVISOR-A92F'),
        ipAddress:
          matchingDevice?.lastIp ||
          (params.deviceType === 'USB_SCANNER' ? 'USB::LOCAL_BUS' : this.wsServer.getLanIp()),
        challengeId: params.challengeId || this.activeChallenge?.challengeId || null
      }
    })

    if (params.actionType === 'POS_OVERRIDE' && this.activeChallenge) {
      this.activeChallenge = null
      this.usbDriver.setOverrideListening(false)
    }

    this.dispatchNormalizedEvent(event)
    this.broadcastHardwareStatus(params.tenantId)
    return event
  }

  private dispatchNormalizedEvent(event: BiometricEvent) {
    this.emit('biometric-event', event)
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('pos:biometric:event', event)
      }
    }
  }

  private broadcastHardwareStatus(tenantId: string) {
    const status = this.getHardwareStatus(tenantId)
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('pos:biometric:status', status)
      }
    }
  }
}

export const biometricBAL = new BiometricAbstractionLayer()
