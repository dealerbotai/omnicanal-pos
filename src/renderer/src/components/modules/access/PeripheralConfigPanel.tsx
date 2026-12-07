import { useState } from 'react'
import {
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Fingerprint,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
  Usb,
  Wifi
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDateTime } from '../../../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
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
} from '../../ui'
import { QrCodeMatrixSvg } from './QrCodeMatrixSvg'
import type {
  BiometricDeviceRow,
  BiometricHardwareStatus,
  BiometricProfileRow,
  PairingQrPayload
} from '@shared/types/pos-api'

const USB_SCANNER_MODELS = [
  {
    modelName: 'DigitalPersona U.are.U 4500 Optical HID',
    vendorId: '0x05BA',
    productId: '0x000A',
    portPath: 'USB::VID_05BA&PID_000A::BUS_001'
  },
  {
    modelName: 'ZKTeco SLK20R / ZK4500 Lector Biométrico USB',
    vendorId: '0x1B55',
    productId: '0x0120',
    portPath: 'USB::VID_1B55&PID_0120::BUS_002'
  },
  {
    modelName: 'Suprema BioMini Plus 2 FAP20',
    vendorId: '0x2009',
    productId: '0x0407',
    portPath: 'USB::VID_2009&PID_0407::BUS_001'
  },
  {
    modelName: 'Lector Biométrico Genérico HID (Auto-Detect)',
    vendorId: 'AUTO',
    productId: 'AUTO',
    portPath: 'HID_AUTO_DETECT_USB_01'
  }
]

const DEVICE_GROUP_OPTIONS: TableGroupOption<BiometricDeviceRow>[] = [
  {
    value: 'deviceType',
    label: 'Tipo de Dispositivo',
    key: (d) => (d.deviceType === 'USB_SCANNER' ? 'Biométrico USB/Serial' : 'Terminal Celular')
  },
  {
    value: 'operatingMode',
    label: 'Modo de Operación',
    key: (d) => (d.assignedDisplayName ? `Asignado: ${d.assignedDisplayName}` : 'Terminal Fija (Todos)')
  },
  {
    value: 'syncStatus',
    label: 'Estado de Sincronización',
    key: (d) => (d.isOnline === 1 ? 'Sincronizado en Vivo' : 'En espera')
  }
]

type PeripheralConfigPanelProps = {
  hwStatus: BiometricHardwareStatus | null
  devices: BiometricDeviceRow[]
  profiles: BiometricProfileRow[]
  canManage: boolean
  onRefresh: () => Promise<void>
}

export function PeripheralConfigPanel({
  hwStatus,
  devices,
  profiles,
  canManage,
  onRefresh
}: PeripheralConfigPanelProps) {
  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(devices, DEVICE_GROUP_OPTIONS)

  const [qrModalOpen, setQrModalOpen] = useState(false)
  const [qrPayload, setQrPayload] = useState<PairingQrPayload | null>(null)
  const [selectedUserForQr, setSelectedUserForQr] = useState<string>('')
  const [newDeviceName, setNewDeviceName] = useState('Celular Terminal de Lectura Entrada Principal')
  const [newDevicePlatform, setNewDevicePlatform] = useState<'ios' | 'android'>('android')
  const [generatingQr, setGeneratingQr] = useState(false)
  const [pairingSim, setPairingSim] = useState(false)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function handleToggleUsb() {
    setError('')
    try {
      const nextConnected = !(hwStatus?.usbScanner.connected ?? true)
      await window.posApi.biometric.usbConfigure({
        tenantId: TENANT_ID,
        connected: nextConnected
      })
      setNotice(
        nextConnected
          ? 'Lector biométrico físico sincronizado y en escucha de entradas/salidas.'
          : 'Lector biométrico USB en pausa (Operando con Terminal Celular en red LAN).'
      )
      await onRefresh()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleChangeUsbModel(modelName: string) {
    const preset = USB_SCANNER_MODELS.find((m) => m.modelName === modelName)
    if (!preset) return
    setError('')
    try {
      await window.posApi.biometric.usbConfigure({
        tenantId: TENANT_ID,
        connected: true,
        modelName: preset.modelName,
        vendorId: preset.vendorId,
        productId: preset.productId,
        portPath: preset.portPath
      })
      setNotice(`Lector biométrico configurado: ${preset.modelName} (${preset.vendorId}:${preset.productId})`)
      await onRefresh()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleOpenPairingQr() {
    setGeneratingQr(true)
    setError('')
    try {
      const payload = await window.posApi.biometric.deviceGeneratePairingQr({
        tenantId: TENANT_ID,
        assignedUserId: selectedUserForQr || null,
        deviceLabel: newDeviceName
      })
      setQrPayload(payload)
      setQrModalOpen(true)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setGeneratingQr(false)
    }
  }

  async function handleSimulateMobilePair() {
    if (!qrPayload) return
    setPairingSim(true)
    setError('')
    try {
      const randomSuffix = Math.random().toString(16).slice(2, 6).toUpperCase()
      await window.posApi.biometric.devicePairConfirm({
        tenantId: TENANT_ID,
        pairingToken: qrPayload.pairingToken,
        deviceUuid: `TERM-CEL-${randomSuffix}`,
        deviceName: newDeviceName.trim() || `Terminal Celular ${randomSuffix}`,
        platform: newDevicePlatform,
        assignedUserId: selectedUserForQr || null,
        ipAddress: qrPayload.hostIp
      })
      setNotice(
        `Celular "${newDeviceName}" vinculado y habilitado como Terminal de Lectura de Entradas y Salidas.`
      )
      setQrModalOpen(false)
      await onRefresh()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setPairingSim(false)
    }
  }

  async function handleRevokeDevice(id: string, name: string) {
    if (!window.confirm(`¿Desvincular la terminal de lectura "${name}"?`)) return
    setError('')
    try {
      await window.posApi.biometric.deviceRevoke({ tenantId: TENANT_ID, id })
      setNotice(`Terminal "${name}" desvinculada.`)
      await onRefresh()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function copyToClipboard(text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 1800)
    })
  }

  return (
    <div className="space-y-4">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Paneles de Sincronización: Lector Biométrico Físico vs Celular como Terminal de Lectura */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* TARJETA 1: Sincronización con Lector Biométrico Físico */}
        <Card>
          <CardHeader
            title="1. Sincronización con Lector Biométrico Físico (USB / Serial)"
            description="Conecta un sensor óptico/capacitivo para registro directo de entradas y salidas (Art. 132 LFT)"
            actions={
              <Badge tone={hwStatus?.usbScanner.connected ? 'success' : 'danger'}>
                <Usb size={12} />
                {hwStatus?.usbScanner.connected ? 'BIOMÉTRICO ACTIVO' : 'EN PAUSA'}
              </Badge>
            }
          />
          <div className="p-4 space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-muted border border-line p-3">
              <div>
                <span className="text-[10px] font-mono uppercase text-ink-muted block">Dispositivo Biométrico</span>
                <span className="font-semibold text-ink">{hwStatus?.usbScanner.modelName || 'Cargando...'}</span>
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-ink-muted block">Hardware ID (VID:PID)</span>
                <span className="font-mono font-semibold text-brand-700">
                  {hwStatus?.usbScanner.vendorId}:{hwStatus?.usbScanner.productId}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-ink-muted block">Puerto / Bus Local</span>
                <span className="font-mono text-ink-soft">{hwStatus?.usbScanner.portPath}</span>
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-ink-muted block">Protocolo Plantilla</span>
                <span className="font-mono text-ink-soft">{hwStatus?.usbScanner.sdkDriver}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-[11px] font-medium text-ink-soft mb-1">
                  Modelo de Lector Biométrico Conectado
                </label>
                <Select
                  value={hwStatus?.usbScanner.modelName || USB_SCANNER_MODELS[0].modelName}
                  onChange={(e) => void handleChangeUsbModel(e.target.value)}
                  className="h-8 text-xs"
                >
                  {USB_SCANNER_MODELS.map((m) => (
                    <option key={m.modelName} value={m.modelName}>
                      {m.modelName} ({m.vendorId}:{m.productId})
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                size="sm"
                variant={hwStatus?.usbScanner.connected ? 'secondary' : 'primary'}
                icon={<Power size={13} />}
                onClick={() => void handleToggleUsb()}
              >
                {hwStatus?.usbScanner.connected ? 'Pausar Lector USB' : 'Activar Lector USB'}
              </Button>
            </div>

            <div className="rounded bg-emerald-50/70 border border-emerald-200 px-3 py-2 flex items-center justify-between text-[11px]">
              <span className="text-emerald-900 font-medium flex items-center gap-1.5">
                <Cpu size={13} className="text-emerald-600" />
                Modo: <strong>Escucha continua 1:N de Entradas y Salidas LFT</strong>
              </span>
              {hwStatus?.usbScanner.lastScanAt ? (
                <span className="font-mono text-emerald-700">
                  Últ. lectura: {fmtDateTime(hwStatus.usbScanner.lastScanAt)}
                </span>
              ) : null}
            </div>
          </div>
        </Card>

        {/* TARJETA 2: Celular como Terminal de Lectura Biométrica (WebSocket LAN) */}
        <Card>
          <CardHeader
            title="2. Celular como Terminal de Lectura (Kiosco Móvil LAN)"
            description="Sincroniza un smartphone por Wi-Fi local para dejarlo fijo en la entrada como reloj checador"
            actions={
              <Badge tone={hwStatus?.lanWsServer.running ? 'info' : 'warning'}>
                <Wifi size={12} />
                {hwStatus?.lanWsServer.running
                  ? `RED LAN (${hwStatus.lanWsServer.hostIp}:${hwStatus.lanWsServer.port})`
                  : 'INICIANDO...'}
              </Badge>
            }
          />
          <div className="p-4 space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-900 text-slate-100 border border-slate-800 p-3">
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-400 block">Servidor WebSocket Local</span>
                <span className="font-mono font-semibold text-sky-400 break-all">
                  {hwStatus?.lanWsServer.wsUrl || 'ws://127.0.0.1:45890/ws'}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-400 block">Terminales Móviles en Vivo</span>
                <span className="font-mono font-bold text-emerald-400">
                  {hwStatus?.lanWsServer.connectedClientsCount ?? 0} celulares sincronizados
                </span>
              </div>
              <div className="col-span-2 pt-1 border-t border-slate-800 flex items-center justify-between gap-2">
                <div className="truncate">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    URL de Terminal de Lectura para el Celular
                  </span>
                  <span className="font-mono text-[11px] text-amber-300 truncate block">
                    {hwStatus?.lanWsServer.pwaUrl || 'http://127.0.0.1:45890/pair'}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={12} />}
                  onClick={() => copyToClipboard(hwStatus?.lanWsServer.pwaUrl || '')}
                >
                  {copiedUrl ? 'Copiado' : 'Copiar Link'}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-ink-muted">
                Escanea el código QR desde un celular para convertirlo en Terminal de Lectura de Entradas y Salidas.
              </p>
              {canManage ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<QrCode size={14} />}
                  loading={generatingQr}
                  onClick={() => void handleOpenPairingQr()}
                >
                  Vincular Celular como Terminal (QR)
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      </div>

      {/* Tabla de Terminales y Lectores Biométricos Sincronizados */}
      <Card>
        <TableToolbar
          title="Terminales de Lectura Sincronizadas (Biométricos Físicos y Celulares)"
          count={devices.length}
          countLabel="terminales"
          icon={<Smartphone size={15} />}
          primaryAction={
            <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => void onRefresh()}>
              Actualizar Estado
            </Button>
          }
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={DEVICE_GROUP_OPTIONS}
        />
        {devices.length === 0 ? (
          <EmptyState
            icon={Smartphone}
            title="Sin terminales vinculadas"
            description="Genera un código QR para dejar un celular como terminal de lectura de entradas y salidas."
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Terminal de Lectura</TH>
                <TH>Tipo de Dispositivo</TH>
                <TH>UUID de Terminal</TH>
                <TH>Modo de Operación</TH>
                <TH>IP / Bus Local</TH>
                <TH>Estado de Sincronización</TH>
                <TH className="data-cell-date">Última Lectura / Pulso</TH>
                {canManage ? <TH align="right" className="data-cell-actions">Acciones</TH> : null}
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) =>
                row.kind === 'group' ? (
                  <TableGroupRow
                    key={`group-${row.key}`}
                    group={row}
                    colSpan={canManage ? 8 : 7}
                    onToggle={() => toggleGroup(row.key)}
                  />
                ) : (
                  <TR key={row.row.id}>
                    <TD className="data-cell-primary font-semibold text-xs text-ink">
                      <div className="flex items-center gap-2">
                        {row.row.deviceType === 'USB_SCANNER' ? (
                          <Usb size={14} className="text-brand-600 shrink-0" />
                        ) : (
                          <Smartphone size={14} className="text-indigo-600 shrink-0" />
                        )}
                        <span>{row.row.deviceName}</span>
                      </div>
                    </TD>
                    <TD>
                      <Badge tone={row.row.deviceType === 'USB_SCANNER' ? 'brand' : 'info'}>
                        {row.row.deviceType === 'USB_SCANNER'
                          ? 'Biométrico USB/Serial'
                          : `Terminal Celular (${row.row.platform.toUpperCase()})`}
                      </Badge>
                    </TD>
                    <TD className="font-mono text-[11px] text-ink-muted">{row.row.deviceUuid}</TD>
                    <TD className="text-xs">
                      {row.row.assignedDisplayName ? (
                        <span className="font-medium text-ink">Asignado a: {row.row.assignedDisplayName}</span>
                      ) : (
                        <span className="font-semibold text-emerald-700">Terminal de Lectura Fija (Todos los Trabajadores)</span>
                      )}
                    </TD>
                    <TD className="font-mono text-xs">{row.row.lastIp || '-'}</TD>
                    <TD>
                      <Badge tone={row.row.isOnline === 1 ? 'success' : 'neutral'}>
                        {row.row.isOnline === 1 ? '● Sincronizado en Vivo' : '○ En espera'}
                      </Badge>
                    </TD>
                    <TD className="data-cell-date nums text-xs">{fmtDateTime(row.row.lastSeenAt)}</TD>
                    {canManage ? (
                      <TD align="right" className="data-cell-actions">
                        {row.row.deviceType === 'MOBILE_DEVICE' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Trash2 size={12} />}
                            onClick={() => void handleRevokeDevice(row.row.id, row.row.deviceName)}
                          >
                            Desvincular
                          </Button>
                        ) : (
                          <span className="text-[11px] font-mono text-ink-muted">Lector Principal</span>
                        )}
                      </TD>
                    ) : null}
                  </TR>
                )
              )}
            </TBody>
          </Table>
        )}
      </Card>

      {/* Modal de Emparejamiento QR para dejar Celular como Terminal de Lectura */}
      <Modal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="Configurar Celular como Terminal de Lectura (Checador LFT)"
        description="Escanea el código QR desde el celular conectado al Wi-Fi para dejarlo como terminal de registro de entradas y salidas"
        size="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="secondary" onClick={() => setQrModalOpen(false)}>
              Cerrar
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={14} />}
              loading={pairingSim}
              onClick={() => void handleSimulateMobilePair()}
            >
              Registrar Terminal Celular Ahora
            </Button>
          </div>
        }
      >
        {qrPayload ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-5 flex flex-col items-center text-center space-y-2">
              <QrCodeMatrixSvg value={qrPayload.pwaUrl} size={190} />
              <Badge tone="brand">
                <Fingerprint size={12} />
                Token: {qrPayload.pairingToken}
              </Badge>
              <p className="text-[11px] text-ink-muted">
                Expira a las {new Date(qrPayload.expiresAt).toLocaleTimeString('es-MX')}
              </p>
            </div>

            <div className="md:col-span-7 space-y-3">
              <div className="rounded-lg bg-surface-muted border border-line p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">Pantalla de Terminal Móvil en Red Local:</span>
                  <a
                    href={qrPayload.pwaUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline"
                  >
                    Abrir Terminal Móvil <ExternalLink size={11} />
                  </a>
                </div>
                <p className="font-mono text-[11px] text-brand-700 break-all bg-surface p-2 rounded border border-line">
                  {qrPayload.pwaUrl}
                </p>
              </div>

              <Field label="Nombre / Ubicación de la Terminal Celular">
                <Input
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder="Ej. Celular Terminal Entrada Personal / Bodega"
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Sistema del Celular">
                  <Select
                    value={newDevicePlatform}
                    onChange={(e) => setNewDevicePlatform(e.target.value as 'ios' | 'android')}
                  >
                    <option value="android">Android (Sensor Huella / Rostro)</option>
                    <option value="ios">iPhone / iPad (FaceID / TouchID)</option>
                  </Select>
                </Field>

                <Field label="Modo de Terminal">
                  <Select value={selectedUserForQr} onChange={(e) => setSelectedUserForQr(e.target.value)}>
                    <option value="">Terminal Fija (Todos los Trabajadores)</option>
                    {profiles.map((p) => (
                      <option key={p.userId} value={p.userId}>
                        Individual: [{p.employeeCode}] {p.displayName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="rounded bg-indigo-50 border border-indigo-200 px-3 py-2 text-[11px] text-indigo-900 flex items-center gap-2">
                <CheckCircle2 size={14} className="text-indigo-600 shrink-0" />
                <span>
                  Al abrir el enlace o escanear el QR, el celular queda en modo Kiosco Checador sincronizado por
                  WebSocket con esta computadora sin depender de internet.
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
