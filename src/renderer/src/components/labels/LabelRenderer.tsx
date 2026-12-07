import { useId } from 'react'
import type { LabelElement } from '@shared/types/labels.types'
import { code128Bars, ean13Bars, isValidCode128, isValidEan13 } from '../../lib/barcode'
import { money } from '../../lib/helpers'

export type LabelDataRecord = {
  productId?: string
  variantId?: string | null
  productName?: string
  sku?: string
  barcode?: string | null
  size?: string | null
  color?: string | null
  salePrice?: number | null
  clearancePrice?: number | null
  effectivePrice?: number | null
  isClearance?: number | boolean
  quantityOnHand?: number
  quantityAvailable?: number
  warehouseName?: string | null
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
  imageUrl?: string | null
  [key: string]: any
}

// Factor de conversión milímetros a píxeles a 96 DPI (1 in = 25.4 mm -> 96 / 25.4 = 3.779527559)
export const MM_TO_PX = 3.779527559

export function resolveElementText(el: LabelElement, data?: LabelDataRecord | null): string {
  let val = ''
  if (el.field && data) {
    const raw = data[el.field]
    if (raw != null) {
      if (el.field === 'effectivePrice' || el.field === 'salePrice' || el.field === 'clearancePrice') {
        val = money(Number(raw) || 0).replace('$', '').trim()
      } else {
        val = String(raw).trim()
      }
    }
  }

  if (!val && el.staticText) {
    val = el.staticText.trim()
  }

  if (!val) {
    // Si no hay datos ni texto fijo, mostramos un placeholder legible en diseñador
    if (el.field) val = `[${el.name}]`
  }

  const prefix = el.prefix ?? ''
  const suffix = el.suffix ?? ''
  return val ? `${prefix}${val}${suffix}` : ''
}

export function LabelRenderer({
  widthMm,
  heightMm,
  elements,
  data,
  zoom = 1,
  selectedId,
  onSelect,
  isInteractive = false,
  showGrid = false,
  gridStepMm = 0.5
}: {
  widthMm: number
  heightMm: number
  elements: LabelElement[]
  data?: LabelDataRecord | null
  zoom?: number
  selectedId?: string | null
  onSelect?: (id: string) => void
  isInteractive?: boolean
  showGrid?: boolean
  gridStepMm?: number
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const widthPx = widthMm * MM_TO_PX * zoom
  const heightPx = heightMm * MM_TO_PX * zoom

  return (
    <svg
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${widthMm} ${heightMm}`}
      xmlns="http://www.w3.org/2000/svg"
      className="bg-white overflow-hidden select-none"
      style={{
        boxShadow: isInteractive ? '0 4px 14px rgba(0,0,0,0.1)' : 'none',
        display: 'block'
      }}
    >
      <defs>
        <clipPath id={`clip-label-${uid}`}>
          <rect x="0" y="0" width={widthMm} height={heightMm} rx="0.8" />
        </clipPath>
        {showGrid ? (
          <pattern id={`grid-label-${uid}`} width={gridStepMm} height={gridStepMm} patternUnits="userSpaceOnUse">
            <path d={`M ${gridStepMm} 0 L 0 0 0 ${gridStepMm}`} fill="none" stroke="#94a3b8" strokeWidth="0.12" strokeOpacity="0.55" />
          </pattern>
        ) : null}
      </defs>

      <g clipPath={`url(#clip-label-${uid})`}>
        {/* Fondo blanco base */}
        <rect x="0" y="0" width={widthMm} height={heightMm} fill="#ffffff" />
        {showGrid ? <rect x="0" y="0" width={widthMm} height={heightMm} fill={`url(#grid-label-${uid})`} /> : null}

        {elements.map((el) => {
          if (el.hidden) return null

          const isSelected = isInteractive && selectedId === el.id
          const rot = el.rotation || 0
          const isQuarterTurn = rot === 90 || rot === 270
          const cx = el.x + el.width / 2
          const cy = el.y + el.height / 2
          const transform = rot !== 0 ? `rotate(${rot} ${cx} ${cy})` : undefined
          const isLocked = Boolean(el.locked)

          // Cuando el elemento está girado 90° o 270°, su caja selectora en el lienzo mide (el.width × el.height),
          // por lo que el contenido interno antes de girar debe dibujarse con dimensiones (el.height × el.width)
          // centrado en (cx, cy). Así el elemento girado coincide 1:1 con el selector y puede pegarse al borde 0mm.
          const renderEl: LabelElement = isQuarterTurn
            ? {
                ...el,
                x: el.x + (el.width - el.height) / 2,
                y: el.y + (el.height - el.width) / 2,
                width: el.height,
                height: el.width
              }
            : el

          return (
            <g
              key={el.id}
              onClick={(e) => {
                if (isInteractive && !isLocked && onSelect) {
                  e.stopPropagation()
                  onSelect(el.id)
                }
              }}
              style={{
                cursor: isInteractive ? (isLocked ? 'default' : 'pointer') : 'default',
                pointerEvents: isInteractive && isLocked ? 'none' : 'auto'
              }}
            >
              <g transform={transform}>
                {renderElementContent(renderEl, data)}
              </g>

              {/* Indicador de Selección en Diseñador (siempre alineado 1:1 con el selector) */}
              {isSelected ? (
                <rect
                  x={el.x - 0.25}
                  y={el.y - 0.25}
                  width={el.width + 0.5}
                  height={el.height + 0.5}
                  fill="none"
                  stroke={isLocked ? '#d97706' : '#2563eb'}
                  strokeWidth="0.4"
                  strokeDasharray="1 0.8"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </g>
          )
        })}
      </g>
    </svg>
  )
}

function renderElementContent(el: LabelElement, data?: LabelDataRecord | null) {
  switch (el.type) {
    case 'text': {
      const text = resolveElementText(el, data)
      const fontSizeMm = (el.fontSize || 8) * 0.352778 // 1 pt = 0.352778 mm
      const fontFamily = el.fontFamily || 'Arial, Helvetica, sans-serif'
      const fontWeight = el.fontWeight || 'normal'
      const fontStyle = el.fontStyle || 'normal'
      const fill = el.color || '#000000'

      let textAnchor: 'start' | 'middle' | 'end' = 'start'
      let textX = el.x
      if (el.textAlign === 'center') {
        textAnchor = 'middle'
        textX = el.x + el.width / 2
      } else if (el.textAlign === 'right') {
        textAnchor = 'end'
        textX = el.x + el.width
      }

      // Posicionamiento vertical: baseline dentro de la caja
      const textY = el.y + fontSizeMm * 0.95

      return (
        <text
          x={textX}
          y={textY}
          fontFamily={fontFamily}
          fontSize={fontSizeMm}
          fontWeight={fontWeight}
          fontStyle={fontStyle}
          textAnchor={textAnchor}
          fill={fill}
          lengthAdjust="spacingAndGlyphs"
        >
          {text}
        </text>
      )
    }

    case 'inverted_block': {
      const text = resolveElementText(el, data)
      const bg = el.backgroundColor || '#000000'
      const textColor = el.invertedTextColor || '#ffffff'
      const rx = el.borderRadius || 0.6
      const fontSizeMm = (el.fontSize || 8) * 0.352778
      const fontFamily = el.fontFamily || 'Impact, Arial, sans-serif'
      const textY = el.y + el.height / 2 + fontSizeMm * 0.35
      const textX = el.x + el.width / 2

      return (
        <g>
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={rx}
            fill={bg}
          />
          <text
            x={textX}
            y={textY}
            fontFamily={fontFamily}
            fontSize={fontSizeMm}
            fontWeight="bold"
            textAnchor="middle"
            fill={textColor}
          >
            {text}
          </text>
        </g>
      )
    }

    case 'badge': {
      const text = resolveElementText(el, data)
      const bg = el.backgroundColor || (el.badgeTone === 'danger' ? '#dc2626' : '#2563eb')
      const textColor = el.color || '#ffffff'
      const rx = el.borderRadius || 1
      const fontSizeMm = (el.fontSize || 7) * 0.352778
      const textY = el.y + el.height / 2 + fontSizeMm * 0.35
      const textX = el.x + el.width / 2

      return (
        <g>
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={rx}
            fill={bg}
          />
          <text
            x={textX}
            y={textY}
            fontFamily={el.fontFamily || 'Arial, sans-serif'}
            fontSize={fontSizeMm}
            fontWeight="bold"
            textAnchor="middle"
            fill={textColor}
          >
            {text}
          </text>
        </g>
      )
    }

    case 'barcode': {
      let code = resolveElementText(el, data)
      if (!code || code.startsWith('[')) {
        code = '1C2779R8S4'
      }

      const showDigits = el.showHumanReadable !== false
      const barHeightMm = showDigits ? Math.max(el.height - 3, 3) : el.height
      const digitsHeightMm = 2.4
      const bColor = el.color || '#000000'

      // Resolver simbología
      const cleanDigits = code.replace(/\D/g, '')
      const isEan = (el.barcodeType === 'ean13' || cleanDigits.length === 13) && isValidEan13(cleanDigits)

      let bars: { x: number; width: number }[] = []
      let totalWidth = 100

      if (isEan) {
        const res = ean13Bars(cleanDigits, 1, 100)
        bars = res.bars
        totalWidth = res.width
      } else {
        const safeCode = isValidCode128(code) ? code : 'CODIGO128'
        const res = code128Bars(safeCode, 1, 100)
        bars = res.bars
        totalWidth = res.width
      }

      const scaleX = el.width / (totalWidth || 1)

      return (
        <g>
          <g transform={`translate(${el.x}, ${el.y})`}>
            {bars.map((b, i) => (
              <rect
                key={i}
                x={b.x * scaleX}
                y={0}
                width={Math.max(b.width * scaleX, 0.2)}
                height={barHeightMm}
                fill={bColor}
                shapeRendering="crispEdges"
              />
            ))}
          </g>
          {showDigits ? (
            <text
              x={el.x + el.width / 2}
              y={el.y + el.height - 0.3}
              fontFamily='"Courier New", monospace'
              fontSize={digitsHeightMm}
              textAnchor="middle"
              fill={bColor}
              letterSpacing="0.2"
            >
              {code}
            </text>
          ) : null}
        </g>
      )
    }

    case 'qr': {
      // Dibujo esquemático limpio de código QR en SVG escalable
      const size = Math.min(el.width, el.height)
      const bColor = el.color || '#000000'

      return (
        <g transform={`translate(${el.x}, ${el.y})`}>
          <rect width={size} height={size} fill="#ffffff" />
          {/* Patrones de esquina (Position Detection Patterns) */}
          <rect x={0} y={0} width={size * 0.3} height={size * 0.3} fill={bColor} rx={size * 0.04} />
          <rect x={size * 0.05} y={size * 0.05} width={size * 0.2} height={size * 0.2} fill="#ffffff" />
          <rect x={size * 0.09} y={size * 0.09} width={size * 0.12} height={size * 0.12} fill={bColor} />

          <rect x={size * 0.7} y={0} width={size * 0.3} height={size * 0.3} fill={bColor} rx={size * 0.04} />
          <rect x={size * 0.75} y={size * 0.05} width={size * 0.2} height={size * 0.2} fill="#ffffff" />
          <rect x={size * 0.79} y={size * 0.09} width={size * 0.12} height={size * 0.12} fill={bColor} />

          <rect x={0} y={size * 0.7} width={size * 0.3} height={size * 0.3} fill={bColor} rx={size * 0.04} />
          <rect x={size * 0.05} y={size * 0.75} width={size * 0.2} height={size * 0.2} fill="#ffffff" />
          <rect x={size * 0.09} y={size * 0.79} width={size * 0.12} height={size * 0.12} fill={bColor} />

          {/* Módulos centrales decorativos */}
          <rect x={size * 0.36} y={size * 0.1} width={size * 0.08} height={size * 0.08} fill={bColor} />
          <rect x={size * 0.48} y={size * 0.1} width={size * 0.08} height={size * 0.08} fill={bColor} />
          <rect x={size * 0.36} y={size * 0.25} width={size * 0.2} height={size * 0.08} fill={bColor} />
          <rect x={size * 0.36} y={size * 0.42} width={size * 0.28} height={size * 0.16} fill={bColor} />
          <rect x={size * 0.1} y={size * 0.42} width={size * 0.18} height={size * 0.16} fill={bColor} />
          <rect x={size * 0.72} y={size * 0.42} width={size * 0.18} height={size * 0.16} fill={bColor} />
          <rect x={size * 0.36} y={size * 0.7} width={size * 0.12} height={size * 0.2} fill={bColor} />
          <rect x={size * 0.54} y={size * 0.7} width={size * 0.26} height={size * 0.2} fill={bColor} />
        </g>
      )
    }

    case 'rect': {
      const bg = el.backgroundColor || 'none'
      const border = el.borderColor || '#000000'
      const strokeW = el.borderWidth || 0.4
      const rx = el.borderRadius || 0

      return (
        <rect
          x={el.x}
          y={el.y}
          width={el.width}
          height={el.height}
          rx={rx}
          fill={bg}
          stroke={border}
          strokeWidth={strokeW}
        />
      )
    }

    case 'line': {
      const border = el.borderColor || '#000000'
      const strokeW = el.borderWidth || 0.4
      const isVert = el.lineOrientation === 'vertical' || el.width < el.height

      if (isVert) {
        return (
          <line
            x1={el.x + el.width / 2}
            y1={el.y}
            x2={el.x + el.width / 2}
            y2={el.y + el.height}
            stroke={border}
            strokeWidth={strokeW}
          />
        )
      }

      return (
        <line
          x1={el.x}
          y1={el.y + el.height / 2}
          x2={el.x + el.width}
          y2={el.y + el.height / 2}
          stroke={border}
          strokeWidth={strokeW}
        />
      )
    }

    case 'image': {
      let src = el.imageUrl || ''
      if (el.field && data && data[el.field]) {
        src = String(data[el.field])
      }
      const fit = el.imageFit || 'contain'
      const par =
        fit === 'cover' ? 'xMidYMid slice' : fit === 'fill' ? 'none' : 'xMidYMid meet'
      const bg = el.backgroundColor && el.backgroundColor !== 'transparent' ? el.backgroundColor : 'none'
      const border = el.borderColor || 'none'
      const strokeW = el.borderWidth || 0
      const rx = el.borderRadius || 0

      if (!src) {
        const fontSizeMm = Math.min(2.4, Math.max(1.4, el.height * 0.22))
        return (
          <g>
            <rect
              x={el.x}
              y={el.y}
              width={el.width}
              height={el.height}
              rx={rx || 0.6}
              fill="#f8fafc"
              stroke="#94a3b8"
              strokeWidth="0.3"
              strokeDasharray="0.8 0.8"
            />
            <text
              x={el.x + el.width / 2}
              y={el.y + el.height / 2 + fontSizeMm * 0.35}
              fontFamily="Arial, sans-serif"
              fontSize={fontSizeMm}
              fontWeight="bold"
              textAnchor="middle"
              fill="#64748b"
            >
              IMG / LOGO
            </text>
          </g>
        )
      }

      return (
        <g>
          {bg !== 'none' || strokeW > 0 ? (
            <rect
              x={el.x}
              y={el.y}
              width={el.width}
              height={el.height}
              rx={rx}
              fill={bg}
              stroke={strokeW > 0 ? border : 'none'}
              strokeWidth={strokeW}
            />
          ) : null}
          <image
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            href={src}
            preserveAspectRatio={par}
          />
        </g>
      )
    }

    default:
      return null
  }
}

/**
 * Miniatura de capa estilo Photoshop:
 * Muestra el contenido vectorial de la capa individual dentro de un marco transparente cuadriculado.
 */
export function LayerThumbnail({
  element,
  data,
  size = 32
}: {
  element: LabelElement
  data?: LabelDataRecord | null
  size?: number
}) {
  const pad = Math.max(0.4, Math.min(element.width, element.height) * 0.08)
  const vbX = element.x - pad
  const vbY = element.y - pad
  const vbW = Math.max(1, element.width + pad * 2)
  const vbH = Math.max(1, element.height + pad * 2)
  const rot = element.rotation || 0
  const isQuarterTurn = rot === 90 || rot === 270
  const cx = element.x + element.width / 2
  const cy = element.y + element.height / 2
  const transform = rot !== 0 ? `rotate(${rot} ${cx} ${cy})` : undefined
  const renderEl: LabelElement = isQuarterTurn
    ? {
        ...element,
        x: element.x + (element.width - element.height) / 2,
        y: element.y + (element.height - element.width) / 2,
        width: element.height,
        height: element.width
      }
    : element

  return (
    <div
      className="relative shrink-0 rounded overflow-hidden border border-slate-300 dark:border-slate-700 bg-white flex items-center justify-center shadow-2xs"
      style={{
        width: size,
        height: size,
        backgroundImage:
          'linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)',
        backgroundSize: '8px 8px',
        backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px'
      }}
      title={`Miniatura de capa: ${element.name}`}
    >
      <svg
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        className="w-full h-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <g transform={transform}>
          {renderElementContent(renderEl, data)}
        </g>
      </svg>
    </div>
  )
}

