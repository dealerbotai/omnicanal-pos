import { useRef, useState, useEffect, useMemo, type MouseEvent } from 'react'
import type { LabelElement } from '@shared/types/labels.types'
import { LabelRenderer, MM_TO_PX, type LabelDataRecord } from './LabelRenderer'

type DragMode = 'move' | 'resize-se' | 'resize-e' | 'resize-s' | null
export type RulerUnit = 'mm' | 'cm'

const RULER_SIZE_PX = 22
const UNIT_FACTOR: Record<RulerUnit, number> = { mm: 1, cm: 10 }

function formatRulerValue(mm: number, unit: RulerUnit, precise = false): string {
  const value = mm / UNIT_FACTOR[unit]
  const digits = precise ? (unit === 'mm' ? 1 : 2) : unit === 'mm' ? 0 : 1
  return `${Number(value.toFixed(digits))}${unit}`
}

function majorStepMm(zoom: number, unit: RulerUnit): number {
  const candidates = unit === 'mm' ? [1, 2, 5, 10, 20, 50, 100, 200] : [5, 10, 20, 50, 100, 200, 500]
  const pxPerMm = MM_TO_PX * zoom
  return candidates.find((step) => step * pxPerMm >= 42) ?? candidates[candidates.length - 1]
}

function rulerTicks(lengthMm: number, majorMm: number) {
  const minorMm = majorMm / 5
  const ticks: { mm: number; major: boolean }[] = []
  for (let mm = 0; mm <= lengthMm + 1e-6; mm += minorMm) {
    const major = Math.abs(mm / majorMm - Math.round(mm / majorMm)) < 1e-6
    ticks.push({ mm, major })
  }
  return ticks
}

export function LabelCanvas({
  widthMm,
  heightMm,
  elements,
  onChangeElements,
  selectedId,
  onSelectId,
  sampleData,
  zoom = 1.8,
  snapGrid = true,
  gridStepMm = 0.5,
  showGrid = false,
  rulerUnit = 'mm'
}: {
  widthMm: number
  heightMm: number
  elements: LabelElement[]
  onChangeElements: (next: LabelElement[]) => void
  selectedId: string | null
  onSelectId: (id: string | null) => void
  sampleData?: LabelDataRecord | null
  zoom?: number
  snapGrid?: boolean
  gridStepMm?: number
  showGrid?: boolean
  rulerUnit?: RulerUnit
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [pointerMm, setPointerMm] = useState<{ x: number; y: number } | null>(null)
  const [dragState, setDragState] = useState<{
    mode: DragMode
    elementId: string
    startX: number
    startY: number
    origX: number
    origY: number
    origW: number
    origH: number
  } | null>(null)

  const selectedEl = elements.find((e) => e.id === selectedId) || null
  const widthPx = widthMm * MM_TO_PX * zoom
  const heightPx = heightMm * MM_TO_PX * zoom
  const pxPerMm = MM_TO_PX * zoom
  const majorMm = useMemo(() => majorStepMm(zoom, rulerUnit), [zoom, rulerUnit])
  const xTicks = useMemo(() => rulerTicks(widthMm, majorMm), [widthMm, majorMm])
  const yTicks = useMemo(() => rulerTicks(heightMm, majorMm), [heightMm, majorMm])

  const snap = (val: number): number => {
    if (!snapGrid) return Math.round(val * 10) / 10
    return Math.round(val / gridStepMm) * gridStepMm
  }

  function handlePointerMove(e: MouseEvent) {
    const rect = contentRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = Math.max(0, Math.min(widthMm, (e.clientX - rect.left) / (MM_TO_PX * zoom)))
    const y = Math.max(0, Math.min(heightMm, (e.clientY - rect.top) / (MM_TO_PX * zoom)))
    setPointerMm({ x, y })
  }

  function handleMouseDown(e: MouseEvent, el: LabelElement, mode: DragMode) {
    e.stopPropagation()
    if (el.locked) return
    onSelectId(el.id)
    setDragState({
      mode,
      elementId: el.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height
    })
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!selectedEl || selectedEl.locked) return
      const target = e.target as HTMLElement
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return
      }

      const step = e.shiftKey ? 1 : gridStepMm || 0.5
      let dx = 0
      let dy = 0

      if (e.key === 'ArrowLeft') dx = -step
      else if (e.key === 'ArrowRight') dx = step
      else if (e.key === 'ArrowUp') dy = -step
      else if (e.key === 'ArrowDown') dy = step
      else if (e.key === 'Escape') {
        onSelectId(null)
        return
      } else {
        return
      }

      e.preventDefault()
      const nextX = snap(Math.max(0, Math.min(widthMm - selectedEl.width, selectedEl.x + dx)))
      const nextY = snap(Math.max(0, Math.min(heightMm - selectedEl.height, selectedEl.y + dy)))
      onChangeElements(
        elements.map((el) => (el.id === selectedEl.id ? { ...el, x: nextX, y: nextY } : el))
      )
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedEl, elements, onChangeElements, widthMm, heightMm, snapGrid, gridStepMm, onSelectId])

  useEffect(() => {
    function handleMouseMove(e: globalThis.MouseEvent) {
      if (!dragState) return
      const deltaXPx = e.clientX - dragState.startX
      const deltaYPx = e.clientY - dragState.startY
      const deltaXMm = deltaXPx / (MM_TO_PX * zoom)
      const deltaYMm = deltaYPx / (MM_TO_PX * zoom)

      onChangeElements(
        elements.map((el) => {
          if (el.id !== dragState.elementId) return el

          if (dragState.mode === 'move') {
            const nextX = snap(Math.max(0, Math.min(widthMm - el.width, dragState.origX + deltaXMm)))
            const nextY = snap(Math.max(0, Math.min(heightMm - el.height, dragState.origY + deltaYMm)))
            return { ...el, x: nextX, y: nextY }
          }

          if (dragState.mode === 'resize-se') {
            const nextW = snap(Math.max(1, Math.min(widthMm - el.x, dragState.origW + deltaXMm)))
            const nextH = snap(Math.max(1, Math.min(heightMm - el.y, dragState.origH + deltaYMm)))
            return { ...el, width: nextW, height: nextH }
          }

          if (dragState.mode === 'resize-e') {
            const nextW = snap(Math.max(1, Math.min(widthMm - el.x, dragState.origW + deltaXMm)))
            return { ...el, width: nextW }
          }

          if (dragState.mode === 'resize-s') {
            const nextH = snap(Math.max(1, Math.min(heightMm - el.y, dragState.origH + deltaYMm)))
            return { ...el, height: nextH }
          }

          return el
        })
      )
    }

    function handleMouseUp() {
      if (dragState) setDragState(null)
    }

    if (dragState) {
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', handleMouseUp)
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [dragState, elements, heightMm, onChangeElements, snapGrid, gridStepMm, widthMm, zoom])

  return (
    <div
      ref={containerRef}
      onClick={() => onSelectId(null)}
      onMouseMove={handlePointerMove}
      onMouseLeave={() => setPointerMm(null)}
      className="relative flex items-start justify-start p-6 min-w-full min-h-[500px] bg-slate-900/95 overflow-auto select-none rounded-xl border border-slate-800"
      style={{
        backgroundImage: `radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)`,
        backgroundSize: '16px 16px'
      }}
    >
      <div className="relative shrink-0" style={{ width: RULER_SIZE_PX + widthPx, height: RULER_SIZE_PX + heightPx }}>
        <div
          className="absolute left-0 top-0 flex items-center justify-center bg-yellow-300 text-[8px] font-mono text-black border border-black/40"
          style={{ width: RULER_SIZE_PX, height: RULER_SIZE_PX }}
        >
          0,0
        </div>

        <div
          className="absolute top-0"
          style={{ left: RULER_SIZE_PX, width: widthPx, height: RULER_SIZE_PX }}
        >
          <svg width={widthPx} height={RULER_SIZE_PX} className="block bg-yellow-300 border-y border-r border-black/40">
            {xTicks.map((tick) => {
              const x = tick.mm * pxPerMm
              return (
                <g key={`x-${tick.mm}`}>
                  <line
                    x1={x}
                    x2={x}
                    y1={RULER_SIZE_PX - (tick.major ? 9 : 5)}
                    y2={RULER_SIZE_PX}
                    stroke="#000000"
                    strokeWidth={tick.major ? 1.4 : 1}
                  />
                  {tick.major && tick.mm > 0 ? (
                    <text x={x + 2} y={9} fill="#000000" fontSize="8" fontFamily="monospace">
                      {formatRulerValue(tick.mm, rulerUnit)}
                    </text>
                  ) : null}
                </g>
              )
            })}
          </svg>
          {pointerMm ? (
            <div
              className="absolute top-0 z-40 -translate-x-1/2 bg-yellow-300 text-black text-[9px] font-mono px-1 rounded-b shadow border-x border-b border-black/40"
              style={{ left: Math.max(18, Math.min(widthPx - 18, pointerMm.x * pxPerMm)) }}
            >
              {formatRulerValue(pointerMm.x, rulerUnit, true)}
            </div>
          ) : null}
        </div>

        <div
          className="absolute left-0"
          style={{ top: RULER_SIZE_PX, width: RULER_SIZE_PX, height: heightPx }}
        >
          <svg width={RULER_SIZE_PX} height={heightPx} className="block bg-yellow-300 border-b border-l border-black/40">
            {yTicks.map((tick) => {
              const y = tick.mm * pxPerMm
              return (
                <g key={`y-${tick.mm}`}>
                  <line
                    x1={RULER_SIZE_PX - (tick.major ? 9 : 5)}
                    x2={RULER_SIZE_PX}
                    y1={y}
                    y2={y}
                    stroke="#000000"
                    strokeWidth={tick.major ? 1.4 : 1}
                  />
                  {tick.major && tick.mm > 0 ? (
                    <text x={2} y={y + 7} fill="#000000" fontSize="7" fontFamily="monospace">
                      {formatRulerValue(tick.mm, rulerUnit)}
                    </text>
                  ) : null}
                </g>
              )
            })}
          </svg>
          {pointerMm ? (
            <div
              className="absolute left-0 z-40 -translate-y-1/2 bg-yellow-300 text-black text-[8px] font-mono px-0.5 rounded-r shadow border-y border-r border-black/40"
              style={{ top: Math.max(10, Math.min(heightPx - 10, pointerMm.y * pxPerMm)) }}
            >
              {formatRulerValue(pointerMm.y, rulerUnit, true)}
            </div>
          ) : null}
        </div>

        <div
          ref={contentRef}
          className="absolute shadow-2xl rounded-sm transition-all duration-75"
          style={{ left: RULER_SIZE_PX, top: RULER_SIZE_PX, width: widthPx, height: heightPx }}
        >
          <div className="absolute inset-0">
            <LabelRenderer
              widthMm={widthMm}
              heightMm={heightMm}
              elements={elements}
              data={sampleData}
              zoom={zoom}
              selectedId={selectedId}
              onSelect={onSelectId}
              isInteractive
              showGrid={showGrid}
              gridStepMm={gridStepMm}
            />
          </div>

          {pointerMm ? (
            <>
              <div
                className="pointer-events-none absolute z-20 border-t border-dashed border-red-500"
                style={{ left: 0, top: pointerMm.y * pxPerMm, width: pointerMm.x * pxPerMm }}
              />
              <div
                className="pointer-events-none absolute z-20 border-l border-dashed border-red-500"
                style={{ left: pointerMm.x * pxPerMm, top: 0, height: pointerMm.y * pxPerMm }}
              />
            </>
          ) : null}

          {selectedEl && !selectedEl.hidden ? (
            selectedEl.locked ? (
              <div
                className="absolute pointer-events-none border-2 border-amber-500/80 border-dashed z-30"
                style={{
                  left: selectedEl.x * MM_TO_PX * zoom,
                  top: selectedEl.y * MM_TO_PX * zoom,
                  width: selectedEl.width * MM_TO_PX * zoom,
                  height: selectedEl.height * MM_TO_PX * zoom
                }}
              >
                <div className="absolute -top-5 left-0 bg-amber-600 text-white text-[9px] font-mono px-1.5 py-0.2 rounded shadow whitespace-nowrap flex items-center gap-1">
                  <span>🔒 Bloqueado</span>
                  <span>
                    · {formatRulerValue(selectedEl.width, rulerUnit, true)}×
                    {formatRulerValue(selectedEl.height, rulerUnit, true)}
                  </span>
                </div>
              </div>
            ) : (
              <div
                className="absolute pointer-events-none border-2 border-brand-500 z-30"
                style={{
                  left: selectedEl.x * MM_TO_PX * zoom,
                  top: selectedEl.y * MM_TO_PX * zoom,
                  width: selectedEl.width * MM_TO_PX * zoom,
                  height: selectedEl.height * MM_TO_PX * zoom
                }}
              >
                <div className="absolute -top-5 left-0 bg-brand-600 text-white text-[9px] font-mono px-1 py-0.2 rounded shadow whitespace-nowrap">
                  X:{formatRulerValue(selectedEl.x, rulerUnit, true)} Y:{formatRulerValue(selectedEl.y, rulerUnit, true)} ·{' '}
                  {formatRulerValue(selectedEl.width, rulerUnit, true)}×
                  {formatRulerValue(selectedEl.height, rulerUnit, true)}
                  {selectedEl.rotation ? ` · ↻${selectedEl.rotation}°` : ''}
                </div>

                <div
                  onMouseDown={(e) => handleMouseDown(e, selectedEl, 'move')}
                  className="absolute inset-0 pointer-events-auto cursor-move bg-brand-500/10 hover:bg-brand-500/20 transition-colors"
                  title="Arrastra para mover el elemento"
                />

                <div
                  onMouseDown={(e) => handleMouseDown(e, selectedEl, 'resize-e')}
                  className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-3 bg-white border-2 border-brand-600 rounded-full pointer-events-auto cursor-ew-resize hover:scale-125 transition-transform"
                  title="Redimensionar ancho"
                />

                <div
                  onMouseDown={(e) => handleMouseDown(e, selectedEl, 'resize-s')}
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-2 border-brand-600 rounded-full pointer-events-auto cursor-ns-resize hover:scale-125 transition-transform"
                  title="Redimensionar alto"
                />

                <div
                  onMouseDown={(e) => handleMouseDown(e, selectedEl, 'resize-se')}
                  className="absolute -bottom-2 -right-2 w-4 h-4 bg-brand-600 border-2 border-white rounded-full pointer-events-auto cursor-nwse-resize shadow hover:scale-125 transition-transform"
                  title="Redimensionar proporcionalmente"
                />
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
