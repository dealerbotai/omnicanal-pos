import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeftRight,
  CheckCircle2,
  GripHorizontal,
  Mic,
  Send,
  Settings,
  Sparkles,
  Square,
  Volume2,
  X
} from 'lucide-react'
import { useAuth } from '../../app/AuthProvider'
import { TENANT_ID, errMessage, getActiveWarehouse } from '../../lib/helpers'
import { Button } from '../ui'
import type {
  AssistantConfigInfo,
  AssistantPendingAction,
  OmniAssistantResponse
} from '@shared/types/pos-api'

type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  isVoice?: boolean
  transcription?: string | null
  mode?: 'gemini' | 'groq' | 'offline_local'
  highlights?: { label: string; value: string }[]
  pendingAction?: AssistantPendingAction | null
  actionExecuted?: { ok: boolean; message: string }
  createdAt: string
}

const QUICK_PROMPTS = [
  { label: 'Resumen de ventas', text: 'Dame el resumen de ventas y estado del inventario' },
  { label: 'Existencias por almacén', text: 'Consulta el stock disponible en los almacenes' },
  { label: 'Borrador de traspaso', text: 'Transfiere 2 unidades del primer producto disponible' }
]

export function OmniAssistantDock() {
  const { session } = useAuth()
  const navigate = useNavigate()

  // Invisible por defecto: SOLO visible al pulsar Ctrl + Espacio
  const [open, setOpen] = useState(false)
  const [config, setConfig] = useState<AssistantConfigInfo | null>(null)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [error, setError] = useState('')
  const [executingActionId, setExecutingActionId] = useState<string | null>(null)
  const [showHero, setShowHero] = useState(false)

  // Posición flotante arrastrable (Drag and Drop)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try {
      const saved = localStorage.getItem('aura_position')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          return {
            x: Math.min(Math.max(10, parsed.x), Math.max(10, window.innerWidth - 450)),
            y: Math.min(Math.max(10, parsed.y), Math.max(10, window.innerHeight - 200))
          }
        }
      }
    } catch {}
    return {
      x: Math.max(16, window.innerWidth - 460),
      y: 60
    }
  })

  const [isDragging, setIsDragging] = useState(false)
  const isDraggingRef = useRef(false)
  const dragStartRef = useRef({ mouseX: 0, mouseY: 0, posX: 0, posY: 0 })

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hola, soy tu Asistente Operativo. Puedes escribirme o usar el micrófono para consultar existencias por almacén, revisar ventas del día o preparar traspasos.',
      createdAt: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
    }
  ])

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const timerRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const tenantId = session?.tenantId || TENANT_ID

  useEffect(() => {
    if (!open) return
    window.posApi.assistant
      .getConfig({ tenantId })
      .then(setConfig)
      .catch(() => {})
  }, [open, tenantId])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, loading, showHero])

  // Atajo global Ctrl+Espacio para alternar visibilidad de Aura
  useEffect(() => {
    function handleShortcut(e: KeyboardEvent) {
      // Atajo Ctrl+Espacio o Shift+F2
      if ((e.ctrlKey && (e.code === 'Space' || e.key === ' ' || e.keyCode === 32)) || (e.shiftKey && e.key === 'F2')) {
        e.preventDefault()
        setOpen((prev) => !prev)
      } else if (e.key === 'Escape' && open) {
        setOpen(false)
      }
    }

    function handleOpenEvent() {
      setOpen(true)
    }

    function handleToggleEvent() {
      setOpen((prev) => !prev)
    }

    function handleCloseEvent() {
      setOpen(false)
    }

    window.addEventListener('keydown', handleShortcut)
    window.addEventListener('omni-assistant:open', handleOpenEvent)
    window.addEventListener('omni-assistant:toggle', handleToggleEvent)
    window.addEventListener('omni-assistant:close', handleCloseEvent)
    return () => {
      window.removeEventListener('keydown', handleShortcut)
      window.removeEventListener('omni-assistant:open', handleOpenEvent)
      window.removeEventListener('omni-assistant:toggle', handleToggleEvent)
      window.removeEventListener('omni-assistant:close', handleCloseEvent)
    }
  }, [open])

  // Lógica Drag and Drop para reposicionar a Aura en cualquier parte de la pantalla
  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (target.closest('button') || target.closest('input') || target.closest('a')) {
      return
    }
    isDraggingRef.current = true
    setIsDragging(true)
    dragStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      posX: pos.x,
      posY: pos.y
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {}
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!isDraggingRef.current) return
    const dx = e.clientX - dragStartRef.current.mouseX
    const dy = e.clientY - dragStartRef.current.mouseY
    const panelWidth = 440
    const newX = Math.min(Math.max(10, dragStartRef.current.posX + dx), Math.max(10, window.innerWidth - panelWidth))
    const newY = Math.min(Math.max(10, dragStartRef.current.posY + dy), Math.max(10, window.innerHeight - 80))
    setPos({ x: newX, y: newY })
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (isDraggingRef.current) {
      isDraggingRef.current = false
      setIsDragging(false)
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {}
      try {
        localStorage.setItem('aura_position', JSON.stringify(pos))
      } catch {}
    }
  }

  function nowTime() {
    return new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
  }

  function appendResponse(res: OmniAssistantResponse) {
    setMessages((prev) => [
      ...prev,
      {
        id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        role: 'assistant',
        text: res.reply,
        transcription: res.transcription,
        mode: res.mode,
        highlights: res.highlights,
        pendingAction: res.pendingAction || null,
        createdAt: nowTime()
      }
    ])
  }

  async function sendTextPrompt(textToSend?: string) {
    const clean = (textToSend ?? input).trim()
    if (!clean || loading) return
    setError('')
    if (!textToSend) setInput('')

    setMessages((prev) => [
      ...prev,
      {
        id: 'usr-' + Date.now(),
        role: 'user',
        text: clean,
        createdAt: nowTime()
      }
    ])

    setLoading(true)
    try {
      const warehouseId = getActiveWarehouse()
      const res = await window.posApi.assistant.askText({
        tenantId,
        warehouseId,
        text: clean
      })
      appendResponse(res)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  async function startVoiceRecording() {
    if (recording || loading) return
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : 'audio/webm'

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime })
      chunksRef.current = []

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data)
        }
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        if (timerRef.current) {
          window.clearInterval(timerRef.current)
          timerRef.current = null
        }
        setRecording(false)
        setRecordSeconds(0)

        const blob = new Blob(chunksRef.current, { type: preferredMime })
        if (blob.size < 200) return

        setMessages((prev) => [
          ...prev,
          {
            id: 'usr-voice-' + Date.now(),
            role: 'user',
            text: 'Nota de voz operativa enviada a Aura',
            isVoice: true,
            createdAt: nowTime()
          }
        ])

        setLoading(true)
        try {
          const base64 = await blobToBase64(blob)
          const warehouseId = getActiveWarehouse()
          const res = await window.posApi.assistant.askAudio({
            tenantId,
            warehouseId,
            audioBase64: base64,
            mimeType: preferredMime.split(';')[0]
          })
          appendResponse(res)
        } catch (e) {
          setError(errMessage(e))
        } finally {
          setLoading(false)
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start()
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1)
      }, 1000)
    } catch (e) {
      setError('No se pudo acceder al micrófono: ' + errMessage(e))
    }
  }

  function stopVoiceRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  async function confirmPendingAction(msgId: string, action: AssistantPendingAction) {
    if (executingActionId) return
    setExecutingActionId(msgId)
    setError('')
    try {
      if (action.type === 'create_transfer') {
        const created = await window.posApi.transfers.create({
          tenantId: action.payload.tenantId,
          fromWarehouseId: action.payload.fromWarehouseId,
          toWarehouseId: action.payload.toWarehouseId,
          items: action.payload.items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId || null,
            qty: i.qty
          })),
          notes: action.payload.notes || 'Creado desde Asistente Aura'
        })

        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  actionExecuted: {
                    ok: true,
                    message: `Transferencia ${created?.transferNumber || ''} creada en tránsito exitosamente.`
                  }
                }
              : m
          )
        )
      }
    } catch (e) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                actionExecuted: {
                  ok: false,
                  message: errMessage(e)
                }
              }
            : m
        )
      )
    } finally {
      setExecutingActionId(null)
    }
  }

  // Si está cerrado, es 100% invisible en pantalla
  if (!open) {
    return null
  }

  return (
    <aside
      aria-label="Agente IA Aura — Contenedor Orgánico Fluido"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`
      }}
      className={[
        'fixed z-50 w-[94vw] sm:w-[440px] max-h-[88vh]',
        'flex flex-col select-none animate-pop-in',
        isDragging ? 'opacity-95 scale-[1.01]' : ''
      ].join(' ')}
    >
      {/* Resplandor orgánico ambiental (Aura ambient glow orbs) */}
      <div className="absolute -top-10 -left-10 w-44 h-44 bg-fuchsia-600/25 rounded-full blur-[45px] pointer-events-none animate-glow" />
      {/* Panel Ejecutivo del Asistente Operativo */}
      <div className="glass-panel-aura w-full rounded-xl flex flex-col shadow-2xl relative overflow-hidden text-slate-100 max-h-[85vh]">
        {/* Barra Superior / Drag Handle */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={[
            'flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900',
            'cursor-grab active:cursor-grabbing transition-colors'
          ].join(' ')}
          title="Arrastra para mover el asistente"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="text-slate-500 hover:text-slate-300 transition-colors">
              <GripHorizontal size={16} />
            </div>

            <div className="relative w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Sparkles size={14} className="text-blue-400" />
              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 border border-slate-900" />
            </div>

            <div className="leading-tight min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold tracking-tight text-white truncate">
                  Asistente Operativo
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                  {config?.configured
                    ? config.provider === 'groq'
                      ? 'Groq IA'
                      : 'Gemini IA'
                    : 'Consulta Local'}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {recording
                  ? `Grabando voz… (${recordSeconds}s)`
                  : loading
                    ? 'Consultando datos…'
                    : 'Disponible'}
              </p>
            </div>
          </div>

          {/* Acciones de Cabecera */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowHero((prev) => !prev)}
              title={showHero ? 'Ocultar control de voz expandido' : 'Mostrar control de voz'}
              className="p-1.5 rounded-md text-slate-400 hover:text-blue-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Mic size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate('/config')
              }}
              title="Configuración del Asistente"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Settings size={14} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              title="Cerrar Asistente (Ctrl+Espacio)"
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Control de Voz Push-to-Talk Sobrio */}
        {showHero ? (
          <div className="p-4 flex flex-col items-center justify-center border-b border-slate-800 bg-slate-900/60">
            <button
              type="button"
              onClick={recording ? stopVoiceRecording : startVoiceRecording}
              disabled={loading}
              title={recording ? 'Detener y enviar consulta' : 'Pulsar para dictar consulta'}
              className={[
                'w-16 h-16 rounded-full cursor-pointer transition-all duration-150 flex flex-col items-center justify-center border',
                recording
                  ? 'bg-rose-600/20 border-rose-500 text-rose-300 ring-4 ring-rose-500/20'
                  : 'bg-blue-600/15 border-blue-500/40 text-blue-300 hover:bg-blue-600/25 hover:border-blue-400'
              ].join(' ')}
            >
              {recording ? (
                <>
                  <Square size={18} className="text-rose-400 mb-0.5" />
                  <span className="text-[10px] font-bold font-mono nums">{recordSeconds}s</span>
                </>
              ) : loading ? (
                <Sparkles size={18} className="text-blue-400 animate-spin" />
              ) : (
                <>
                  <Mic size={18} className="text-blue-300 mb-0.5" />
                  <span className="text-[9px] font-semibold uppercase">Dictar</span>
                </>
              )}
            </button>
            <span className="mt-2 text-[11px] text-slate-400">
              {recording ? 'Pulsa para finalizar y enviar' : 'Pulsa el micrófono para dictar una consulta'}
            </span>
          </div>
        ) : null}

        {/* Chips de consulta rápida */}
        <div className="px-3 py-2 bg-slate-950/50 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={loading || recording}
              onClick={() => sendTextPrompt(q.text)}
              className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700/80 text-slate-300 hover:border-blue-500/60 hover:text-white whitespace-nowrap transition-colors cursor-pointer select-none"
            >
              {q.label}
            </button>
          ))}
        </div>

        {/* Historial de conversación */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-[220px] max-h-[380px] select-text"
        >
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={[
                  'max-w-[88%] px-3.5 py-2.5 text-xs leading-relaxed shadow-md',
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-fuchsia-600 via-pink-600 to-indigo-600 text-white rounded-2xl rounded-tr-xs'
                    : 'bg-slate-900/90 border border-white/10 text-slate-200 rounded-2xl rounded-tl-xs backdrop-blur-md'
                ].join(' ')}
              >
                {m.isVoice ? (
                  <div className="flex items-center gap-1.5 font-medium mb-1 text-pink-200">
                    <Volume2 size={13} />
                    <span>Nota de voz Push-to-Talk</span>
                  </div>
                ) : null}

                {m.transcription ? (
                  <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-fuchsia-500/20 text-[11px] text-fuchsia-300 italic">
                    🎙️ Transcripción: &ldquo;{m.transcription}&rdquo;
                  </div>
                ) : null}

                <div className="whitespace-pre-line">{m.text}</div>

                {m.highlights && m.highlights.length > 0 ? (
                  <div className="grid grid-cols-3 gap-1.5 mt-2.5 pt-2 border-t border-white/10">
                    {m.highlights.map((h, idx) => (
                      <div key={idx} className="bg-slate-950/80 px-2 py-1 rounded-lg border border-white/5">
                        <span className="block text-[10px] text-slate-400 truncate">{h.label}</span>
                        <span className="font-semibold text-[11px] text-fuchsia-300 nums">{h.value}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Confirmación Humana para Transferencias */}
                {m.pendingAction ? (
                  <div className="mt-3 p-3 rounded-xl bg-slate-950/90 border border-fuchsia-500/40 space-y-2">
                    <div className="flex items-center gap-1.5 font-semibold text-fuchsia-300">
                      <ArrowLeftRight size={14} />
                      <span>{m.pendingAction.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-300">{m.pendingAction.summary}</p>
                    <div className="text-[11px] text-slate-400 space-y-0.5">
                      <div>
                        <strong className="text-slate-300">Origen:</strong> {m.pendingAction.payload.fromWarehouseName}
                      </div>
                      <div>
                        <strong className="text-slate-300">Destino:</strong> {m.pendingAction.payload.toWarehouseName}
                      </div>
                    </div>

                    {m.actionExecuted ? (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-medium pt-1 ${
                          m.actionExecuted.ok ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        <CheckCircle2 size={14} />
                        <span>{m.actionExecuted.message}</span>
                      </div>
                    ) : (
                      <div className="pt-1">
                        <Button
                          size="sm"
                          variant="primary"
                          loading={executingActionId === m.id}
                          onClick={() => confirmPendingAction(m.id, m.pendingAction!)}
                        >
                          Confirmar Transferencia
                        </Button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
              <span className="text-[10px] text-slate-500 mt-0.5 px-1">{m.createdAt}</span>
            </div>
          ))}

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-fuchsia-300 px-3 py-2 rounded-xl bg-slate-950/60 border border-fuchsia-500/20 animate-pulse">
              <Sparkles size={13} className="animate-spin text-fuchsia-400" />
              <span>Aura está consultando los repositorios del sistema…</span>
            </div>
          ) : null}

          {error ? (
            <div className="text-xs text-rose-300 bg-rose-950/60 px-3 py-2 rounded-xl border border-rose-500/30">
              {error}
            </div>
          ) : null}
        </div>

        {/* Barra Inferior: Push-to-Talk y Entrada de Texto */}
        <div className="p-3 bg-slate-950/80 border-t border-white/10 space-y-2">
          {recording ? (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-200 text-xs shadow-lg">
              <div className="flex items-center gap-2 font-semibold">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-ping" />
                <span>Grabando nota de voz… {recordSeconds}s</span>
              </div>
              <button
                type="button"
                onClick={stopVoiceRecording}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                <Square size={12} />
                Enviar a Aura
              </button>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              sendTextPrompt()
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={loading}
              onClick={recording ? stopVoiceRecording : startVoiceRecording}
              title={recording ? 'Detener y enviar nota' : 'Hablar con Aura (Voz Push-to-Talk)'}
              className={[
                'p-2.5 rounded-xl border transition-all shrink-0 cursor-pointer',
                recording
                  ? 'bg-rose-600 text-white border-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.5)]'
                  : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border-white/10'
              ].join(' ')}
            >
              <Mic size={16} />
            </button>

            <input
              type="text"
              value={input}
              disabled={loading || recording}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Pregúntale a Aura o pulsa el micrófono…"
              className="flex-1 text-xs px-3.5 py-2.5 rounded-xl border border-white/10 bg-slate-900/90 text-white placeholder:text-slate-500 focus:outline-none focus:border-fuchsia-500 focus:ring-2 focus:ring-fuchsia-500/20"
            />

            <button
              type="submit"
              disabled={loading || recording || !input.trim()}
              title="Enviar consulta a Aura"
              className="p-2.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 text-white hover:opacity-95 disabled:opacity-40 transition-all shrink-0 cursor-pointer shadow-md"
            >
              <Send size={15} />
            </button>
          </form>

          {/* Atajo de teclado en el pie */}
          <div className="flex items-center justify-between text-[10px] text-slate-400 px-1 pt-1 font-mono">
            <span>Arrastra para mover a Aura</span>
            <span>
              Ocultar: <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">Ctrl + Espacio</kbd>
            </span>
          </div>
        </div>
      </div>
    </aside>
  )
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const res = String(reader.result || '')
      const commaIdx = res.indexOf(',')
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res)
    }
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}
