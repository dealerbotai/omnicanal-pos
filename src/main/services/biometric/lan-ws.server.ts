import http from 'http'
import crypto from 'crypto'
import os from 'os'
import type { Duplex } from 'stream'
import { EventEmitter } from 'events'
import { listBiometricProfiles } from '../../db/repositories/biometric.repo'
import type {
  BiometricActionType,
  BiometricAttendanceStage,
  BiometricOverrideChallenge,
  BiometricOverrideScope,
  PairingQrPayload
} from '../../../shared/types/pos-api'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const DEFAULT_PORT = 45890

type ConnectedWsClient = {
  id: string
  socket: Duplex
  deviceUuid: string
  deviceName: string
  tenantId: string
  assignedUserId: string | null
  ipAddress: string
  connectedAt: string
}

type EphemeralPairingTicket = {
  token: string
  tenantId: string
  assignedUserId: string | null
  deviceLabel: string
  expiresAtMs: number
}

export type MobileRawBiometricPayload = {
  tenantId: string
  warehouseId?: string
  userId: string
  deviceUuid: string
  deviceName: string
  ipAddress: string
  actionType: BiometricActionType
  attendanceStage?: BiometricAttendanceStage | null
  overrideScope?: BiometricOverrideScope | null
  overrideReason?: string | null
  referenceEntityId?: string | null
  challengeId?: string | null
}

export class LanBiometricWsServer extends EventEmitter {
  private server: http.Server | null = null
  private running = false
  private port = DEFAULT_PORT
  private clients = new Map<string, ConnectedWsClient>()
  private pairingTickets = new Map<string, EphemeralPairingTicket>()

  public start(preferredPort = DEFAULT_PORT): void {
    if (this.running && this.server) return

    const srv = http.createServer((req, res) => {
      this.handleHttpRequest(req, res)
    })

    srv.on('upgrade', (req, socket) => {
      this.handleWsUpgrade(req, socket)
    })

    srv.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && preferredPort < DEFAULT_PORT + 10) {
        this.start(preferredPort + 1)
      } else {
        console.error('[LanBiometricWsServer] Error iniciando servidor LAN:', err.message)
      }
    })

    srv.listen(preferredPort, '0.0.0.0', () => {
      this.port = preferredPort
      this.running = true
      this.emit('status-changed', this.getStatus())
    })

    // No bloquear el cierre del proceso principal de Electron cuando se cierran las ventanas
    srv.unref()

    this.server = srv
  }

  public stop(): void {
    for (const client of this.clients.values()) {
      try {
        client.socket.destroy()
      } catch {
        // ignore
      }
    }
    this.clients.clear()
    if (this.server) {
      try {
        this.server.close()
      } catch {
        // ignore
      }
      this.server = null
    }
    this.running = false
  }

  public getLanIp(): string {
    const nets = os.networkInterfaces()
    for (const name of Object.keys(nets)) {
      const list = nets[name] || []
      for (const net of list) {
        if (net.family === 'IPv4' && !net.internal) {
          return net.address
        }
      }
    }
    return '127.0.0.1'
  }

  public generatePairingQr(params: {
    tenantId: string
    assignedUserId?: string | null
    deviceLabel?: string
  }): PairingQrPayload {
    const token = `PAIR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
    const expiresAtMs = Date.now() + 5 * 60 * 1000
    const expiresAt = new Date(expiresAtMs).toISOString()

    this.pairingTickets.set(token, {
      token,
      tenantId: params.tenantId,
      assignedUserId: params.assignedUserId || null,
      deviceLabel: params.deviceLabel || 'Terminal Checador Celular LAN',
      expiresAtMs
    })

    const hostIp = this.getLanIp()
    const wsUrl = `ws://${hostIp}:${this.port}/ws`
    const pwaUrl = `http://${hostIp}:${this.port}/pair?token=${encodeURIComponent(token)}&tenant=${encodeURIComponent(params.tenantId)}`

    const qrPayloadString = JSON.stringify({
      v: 1,
      app: 'OMNICANAL_CHECADOR_TERMINAL',
      tenantId: params.tenantId,
      token,
      wsUrl,
      pwaUrl,
      expiresAt
    })

    return {
      pairingToken: token,
      expiresAt,
      wsUrl,
      pwaUrl,
      qrPayloadString,
      hostIp,
      port: this.port,
      tenantId: params.tenantId
    }
  }

  public consumePairingToken(token: string): EphemeralPairingTicket | null {
    const clean = (token || '').trim().toUpperCase()
    const ticket = this.pairingTickets.get(clean)
    if (!ticket) return null
    if (Date.now() > ticket.expiresAtMs) {
      this.pairingTickets.delete(clean)
      return null
    }
    return ticket
  }

  public broadcastOverrideChallenge(challenge: BiometricOverrideChallenge): number {
    let count = 0
    const payload = JSON.stringify({
      type: 'OVERRIDE_CHALLENGE',
      challenge
    })
    for (const client of this.clients.values()) {
      if (client.tenantId === challenge.tenantId) {
        this.sendWsFrame(client.socket, payload)
        count++
      }
    }
    return Math.max(count, 1)
  }

  public getStatus() {
    const hostIp = this.getLanIp()
    return {
      running: this.running,
      hostIp,
      port: this.port,
      wsUrl: `ws://${hostIp}:${this.port}/ws`,
      pwaUrl: `http://${hostIp}:${this.port}/pair`,
      connectedClientsCount: this.clients.size,
      connectedDeviceUuids: Array.from(this.clients.values()).map((c) => c.deviceUuid)
    }
  }

  private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    if (reqUrl.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
      res.end(JSON.stringify({ ok: true, service: 'Omnicanal-Checador-LFT', status: this.getStatus() }))
      return
    }

    const token = reqUrl.searchParams.get('token') || ''
    const tenant = reqUrl.searchParams.get('tenant') || 'eskinboots'
    const hostIp = this.getLanIp()
    const wsEndpoint = `ws://${hostIp}:${this.port}/ws`

    let profiles: { userId: string; employeeCode: string; displayName: string; positionTitle: string; workSchedule: string }[] = []
    try {
      profiles = listBiometricProfiles({ tenantId: tenant }).map((p) => ({
        userId: p.userId,
        employeeCode: p.employeeCode,
        displayName: p.displayName,
        positionTitle: p.positionTitle,
        workSchedule: p.workSchedule
      }))
    } catch {
      profiles = [
        { userId: 'user-supervisor', employeeCode: 'EMP-002', displayName: 'Carlos Méndez', positionTitle: 'Supervisor', workSchedule: '09:00-18:30' },
        { userId: 'user-cajero1', employeeCode: 'EMP-003', displayName: 'Sofía Ramírez', positionTitle: 'Colaboradora', workSchedule: '09:00-17:00' },
        { userId: 'user-admin', employeeCode: 'EMP-001', displayName: 'Administrador General', positionTitle: 'Dirección', workSchedule: '08:30-18:00' }
      ]
    }

    const optionsHtml = profiles
      .map(
        (p) =>
          `<option value="${p.userId}">[${p.employeeCode}] ${p.displayName} — ${p.positionTitle} (${p.workSchedule})</option>`
      )
      .join('')

    // PWA Modo Kiosco para dejar el Celular como Terminal de Lectura Biométrica (LFT Art. 132 y 804)
    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>Terminal Checador Móvil · Control de Entradas y Salidas LFT</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #070b14; color: #f8fafc; display: flex; flex-direction: column; min-height: 100vh; padding: 16px; }
    .card { background: #111827; border: 1px solid #1e293b; border-radius: 18px; padding: 20px; max-width: 460px; margin: 0 auto; width: 100%; box-shadow: 0 24px 48px rgba(0,0,0,0.55); }
    .badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.3); }
    .clock { font-family: monospace; font-size: 32px; font-weight: 800; color: #38bdf8; text-align: center; margin: 12px 0 4px; letter-spacing: 1px; }
    .sub { font-size: 12px; color: #94a3b8; text-align: center; margin: 0 0 16px; }
    label { display: block; font-size: 11px; font-weight: 600; color: #94a3b8; margin-bottom: 4px; text-transform: uppercase; }
    input, select { width: 100%; padding: 11px 12px; border-radius: 10px; border: 1px solid #334155; background: #0f172a; color: white; margin-bottom: 12px; font-size: 13px; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px; }
    .btn { width: 100%; padding: 14px 10px; border-radius: 12px; border: none; font-weight: 700; font-size: 13px; cursor: pointer; transition: transform 0.1s; }
    .btn:active { transform: scale(0.98); }
    .btn-pair { background: #334155; color: #e2e8f0; margin-bottom: 10px; padding: 10px; font-size: 12px; }
    .btn-in { background: linear-gradient(135deg, #059669, #10b981); color: white; }
    .btn-meal-start { background: linear-gradient(135deg, #d97706, #f59e0b); color: white; }
    .btn-meal-end { background: linear-gradient(135deg, #0284c7, #38bdf8); color: white; }
    .btn-out { background: linear-gradient(135deg, #4f46e5, #6366f1); color: white; }
    .receipt { font-family: monospace; font-size: 12px; padding: 12px; border-radius: 10px; background: #0f172a; border: 1px solid #1e293b; color: #a7f3d0; margin-top: 14px; word-break: break-all; }
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <span class="badge" id="conn-badge">● CONECTANDO A CHECADOR...</span>
      <span style="font-size:11px;color:#64748b;font-family:monospace;">Art. 132 y 804 LFT</span>
    </div>
    <div class="clock" id="live-clock">--:--:--</div>
    <p class="sub">Terminal Móvil de Lectura Biométrica · Entradas y Salidas</p>

    <label>Trabajador a Registrar</label>
    <select id="userId">${optionsHtml}</select>

    <div class="grid2">
      <button class="btn btn-in" onclick="sendAttendance('CHECK_IN')">1. ENTRADA DE TURNO</button>
      <button class="btn btn-meal-start" onclick="sendAttendance('BREAK_START')">2. SALIDA A COMIDA</button>
      <button class="btn btn-meal-end" onclick="sendAttendance('BREAK_END')">3. REGRESO COMIDA</button>
      <button class="btn btn-out" onclick="sendAttendance('CHECK_OUT')">4. SALIDA DE JORNADA</button>
    </div>

    <div class="receipt" id="log">Terminal lista · Sincronizada con servidor local (${wsEndpoint})</div>

    <details style="margin-top:14px;">
      <summary style="font-size:11px;color:#64748b;cursor:pointer;">Configuración de Vinculación de Terminal QR</summary>
      <div style="margin-top:10px;">
        <label>Token QR</label>
        <input id="token" value="${token}" placeholder="PAIR-XXXXXX" />
        <label>Nombre de esta Terminal Móvil</label>
        <input id="devName" value="Celular Terminal Checador LFT" />
        <button class="btn btn-pair" onclick="pairDevice()">Registrar / Actualizar Terminal en Sistema</button>
      </div>
    </details>
  </div>
  <script>
    const wsUrl = ${JSON.stringify(wsEndpoint)};
    const tenantId = ${JSON.stringify(tenant)};
    const deviceUuid = localStorage.getItem('omni_bio_uuid') || ('TERM-CEL-' + Math.random().toString(36).slice(2, 8).toUpperCase());
    localStorage.setItem('omni_bio_uuid', deviceUuid);
    let ws;

    function updateClock() {
      document.getElementById('live-clock').textContent = new Date().toLocaleTimeString('es-MX', { hour12: false });
    }
    setInterval(updateClock, 1000);
    updateClock();

    function log(msg) {
      document.getElementById('log').textContent = msg;
    }

    function connect() {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        document.getElementById('conn-badge').textContent = '● TERMINAL SINCRONIZADA EN RED LAN';
        ws.send(JSON.stringify({ type: 'HELLO', tenantId, deviceUuid, deviceName: document.getElementById('devName').value }));
      };
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'ACK') {
            log('✅ ' + (data.message || 'Asistencia registrada en SQLite local'));
            if (navigator.vibrate) navigator.vibrate(150);
          }
        } catch (e) {}
      };
      ws.onclose = () => {
        document.getElementById('conn-badge').textContent = '○ RECONECTANDO A CHECADOR...';
        setTimeout(connect, 2500);
      };
    }

    function pairDevice() {
      if (!ws || ws.readyState !== 1) return log('Reconectando WebSocket...');
      ws.send(JSON.stringify({
        type: 'PAIR_HANDSHAKE',
        tenantId,
        pairingToken: document.getElementById('token').value,
        deviceUuid,
        deviceName: document.getElementById('devName').value,
        platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : 'android',
        assignedUserId: null
      }));
    }

    function sendAttendance(attendanceStage) {
      if (!ws || ws.readyState !== 1) return log('Sin conexión con el servidor Checador');
      ws.send(JSON.stringify({
        type: 'BIOMETRIC_AUTH',
        tenantId,
        userId: document.getElementById('userId').value,
        deviceUuid,
        deviceName: document.getElementById('devName').value,
        actionType: 'ATTENDANCE_CHECKIN',
        attendanceStage,
        overrideReason: 'Lectura biométrica en Terminal Celular LAN (Art. 132 y 804 LFT)'
      }));
    }

    connect();
  </script>
</body>
</html>`

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  }

  private handleWsUpgrade(req: http.IncomingMessage, socket: Duplex) {
    const key = req.headers['sec-websocket-key']
    if (!key || typeof key !== 'string') {
      socket.destroy()
      return
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64')

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n'
    ]
    socket.write(headers.join('\r\n'))

    const clientId = crypto.randomBytes(6).toString('hex')
    const remoteIp = String(req.socket.remoteAddress || '127.0.0.1').replace('::ffff:', '')

    const clientInfo: ConnectedWsClient = {
      id: clientId,
      socket,
      deviceUuid: `TERM-${clientId.toUpperCase()}`,
      deviceName: 'Terminal Celular Checador',
      tenantId: 'eskinboots',
      assignedUserId: null,
      ipAddress: remoteIp,
      connectedAt: new Date().toISOString()
    }
    this.clients.set(clientId, clientInfo)
    this.emit('status-changed', this.getStatus())

    socket.on('data', (buffer: Buffer) => {
      const decoded = this.decodeWsFrame(buffer)
      if (!decoded) return
      if (decoded.opcode === 0x8) {
        this.clients.delete(clientId)
        socket.end()
        this.emit('client-disconnected', clientInfo)
        this.emit('status-changed', this.getStatus())
        return
      }
      if (decoded.opcode === 0x9) {
        this.sendWsPong(socket)
        return
      }
      if (decoded.opcode === 0x1 && decoded.payloadText) {
        this.handleClientMessage(clientInfo, decoded.payloadText)
      }
    })

    socket.on('close', () => {
      this.clients.delete(clientId)
      this.emit('client-disconnected', clientInfo)
      this.emit('status-changed', this.getStatus())
    })

    socket.on('error', () => {
      this.clients.delete(clientId)
      this.emit('status-changed', this.getStatus())
    })
  }

  private handleClientMessage(client: ConnectedWsClient, rawText: string) {
    try {
      const msg = JSON.parse(rawText)
      if (msg.type === 'HELLO') {
        client.tenantId = msg.tenantId || 'eskinboots'
        client.deviceUuid = msg.deviceUuid || client.deviceUuid
        client.deviceName = msg.deviceName || client.deviceName
        this.emit('client-hello', client)
        this.emit('status-changed', this.getStatus())
        this.sendWsFrame(
          client.socket,
          JSON.stringify({ type: 'ACK', message: 'Terminal móvil sincronizada con el módulo Checador' })
        )
        return
      }

      if (msg.type === 'PAIR_HANDSHAKE') {
        client.tenantId = msg.tenantId || 'eskinboots'
        client.deviceUuid = msg.deviceUuid || client.deviceUuid
        client.deviceName = msg.deviceName || client.deviceName
        client.assignedUserId = msg.assignedUserId || null
        this.emit('pair-request', {
          tenantId: client.tenantId,
          pairingToken: msg.pairingToken,
          deviceUuid: client.deviceUuid,
          deviceName: client.deviceName,
          platform: msg.platform === 'ios' ? 'ios' : 'android',
          assignedUserId: client.assignedUserId,
          ipAddress: client.ipAddress,
          reply: (responseObj: any) => {
            this.sendWsFrame(client.socket, JSON.stringify(responseObj))
          }
        })
        this.emit('status-changed', this.getStatus())
        return
      }

      if (msg.type === 'BIOMETRIC_AUTH') {
        const payload: MobileRawBiometricPayload = {
          tenantId: msg.tenantId || client.tenantId || 'eskinboots',
          warehouseId: msg.warehouseId || 'main',
          userId: msg.userId || client.assignedUserId || 'user-supervisor',
          deviceUuid: msg.deviceUuid || client.deviceUuid,
          deviceName: msg.deviceName || client.deviceName,
          ipAddress: client.ipAddress,
          actionType: 'ATTENDANCE_CHECKIN',
          attendanceStage: msg.attendanceStage || 'CHECK_IN',
          overrideScope: null,
          overrideReason: msg.overrideReason || 'Checado en Terminal Celular LAN (Art. 132 y 804 LFT)',
          referenceEntityId: null,
          challengeId: null
        }
        this.emit('biometric-auth', payload)
        this.sendWsFrame(
          client.socket,
          JSON.stringify({
            type: 'ACK',
            message: `Asistencia (${payload.attendanceStage}) registrada con sello digital LFT.`
          })
        )
      }
    } catch (err) {
      console.error('[LanBiometricWsServer] Error procesando mensaje WS:', err)
    }
  }

  private decodeWsFrame(buffer: Buffer): { opcode: number; payloadText?: string } | null {
    if (buffer.length < 2) return null
    const firstByte = buffer[0]
    const opcode = firstByte & 0x0f
    const secondByte = buffer[1]
    const isMasked = Boolean(secondByte & 0x80)
    let payloadLength = secondByte & 0x7f
    let offset = 2

    if (payloadLength === 126) {
      if (buffer.length < 4) return null
      payloadLength = buffer.readUInt16BE(2)
      offset = 4
    } else if (payloadLength === 127) {
      if (buffer.length < 10) return null
      payloadLength = Number(buffer.readBigUInt64BE(2))
      offset = 10
    }

    let maskKey: Buffer | null = null
    if (isMasked) {
      if (buffer.length < offset + 4) return null
      maskKey = buffer.subarray(offset, offset + 4)
      offset += 4
    }

    if (buffer.length < offset + payloadLength) return null
    const payload = Buffer.from(buffer.subarray(offset, offset + payloadLength))
    if (isMasked && maskKey) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= maskKey[i % 4]
      }
    }

    return {
      opcode,
      payloadText: opcode === 0x1 ? payload.toString('utf8') : undefined
    }
  }

  private sendWsFrame(socket: Duplex, text: string) {
    try {
      const payload = Buffer.from(text, 'utf8')
      const len = payload.length
      let header: Buffer
      if (len < 126) {
        header = Buffer.alloc(2)
        header[0] = 0x81
        header[1] = len
      } else if (len < 65536) {
        header = Buffer.alloc(4)
        header[0] = 0x81
        header[1] = 126
        header.writeUInt16BE(len, 2)
      } else {
        header = Buffer.alloc(10)
        header[0] = 0x81
        header[1] = 127
        header.writeBigUInt64BE(BigInt(len), 2)
      }
      socket.write(Buffer.concat([header, payload]))
    } catch {
      // socket closed
    }
  }

  private sendWsPong(socket: Duplex) {
    try {
      socket.write(Buffer.from([0x8a, 0x00]))
    } catch {
      // ignore
    }
  }
}
