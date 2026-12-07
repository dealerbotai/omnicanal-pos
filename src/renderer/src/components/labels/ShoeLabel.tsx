import { useId } from 'react'
import { code128Modules, ean13Modules, isValidCode128, isValidEan13, modulesToBars } from '../../lib/barcode'

export type ShoeLabelData = {
  productName?: string | null
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  modelCode?: string | null
  internalCode?: string | null
  size?: string | null
  color?: string | null
  barcode?: string | null
}

const FONT = 'Arial, Helvetica, sans-serif'
const MONO = '"Courier New", monospace'

const clean = (v?: string | null): string => (v ?? '').toString().trim()

/** Módulos del código de barras: EAN-13 si es válido, si no Code 128. */
function barcodeModules(code: string): string | null {
  const c = clean(code)
  const digits = c.replace(/\D/g, '')
  if (isValidEan13(digits)) return ean13Modules(digits)
  if (isValidCode128(c)) return code128Modules(c)
  return null
}

type TextProps = {
  x: number
  y: number
  size: number
  maxWidth: number
  anchor?: 'start' | 'middle' | 'end'
  bold?: boolean
  mono?: boolean
  fill?: string
  children: string
}

/** Texto que se comprime (textLength) si excede el ancho disponible. */
function FitText({ x, y, size, maxWidth, anchor = 'start', bold, mono, fill = '#000', children }: TextProps) {
  const text = clean(children)
  if (!text) return null
  const est = text.length * size * (mono ? 0.62 : 0.56)
  const compress = est > maxWidth
  return (
    <text
      x={x}
      y={y}
      fontFamily={mono ? MONO : FONT}
      fontSize={size}
      fontWeight={bold ? 700 : 400}
      textAnchor={anchor}
      fill={fill}
      textLength={compress ? maxWidth : undefined}
      lengthAdjust={compress ? 'spacingAndGlyphs' : undefined}
    >
      {text}
    </text>
  )
}

/**
 * Etiqueta de calzado tipo sticker (50 × 30 mm), reconstruida de la referencia
 * IMG-20261008-WA0043: título + código, materiales, número de talla grande,
 * color y código de barras, con bloque negro vertical a la derecha.
 */
export function ShoeLabel({ data }: { data: ShoeLabelData }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const modules = barcodeModules(clean(data.barcode))
  const bars = modules ? modulesToBars(modules, 1, 1).bars : []
  const barCount = modules ? modules.length : 1

  // Caja de la barra: ancho útil 40 mm, alto 5 mm.
  const barX = 1.8
  const barW = 40
  const barY = 22.2
  const barH = 5
  const barMod = barW / barCount

  return (
    <svg
      className="shoe-label"
      width="50mm"
      height="30mm"
      viewBox="0 0 50 30"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={`Etiqueta ${clean(data.productName) || clean(data.labelSubline)}`}
    >
      <defs>
        <clipPath id={`clip-${uid}`}>
          <rect x="0" y="0" width="50" height="30" rx="1.2" />
        </clipPath>
      </defs>

      <g clipPath={`url(#clip-${uid})`}>
        <rect x="0" y="0" width="50" height="30" fill="#ffffff" />

        {/* Bloque negro vertical derecho */}
        <rect x="43.2" y="0" width="6.8" height="21.9" fill="#000000" />
        <text
          x="46.45"
          y="11.1"
          fontFamily={FONT}
          fontSize="3.6"
          fontWeight={700}
          fill="#ffffff"
          textAnchor="middle"
          transform="rotate(-90 46.45 11.1)"
        >
          {clean(data.internalCode)}
        </text>

        {/* Código modelo-color (bajo el bloque, vertical) */}
        <text
          x="46.45"
          y="25.8"
          fontFamily={MONO}
          fontSize="2.1"
          fill="#000000"
          textAnchor="middle"
          transform="rotate(-90 46.45 25.8)"
        >
          {clean(data.modelCode)}
        </text>

        {/* Bloque izquierdo: título, línea y código de estilo */}
        <FitText x={2} y={3.7} size={2.0} maxWidth={20}>
          {clean(data.labelLine)}
        </FitText>
        <FitText x={2} y={6.0} size={2.0} maxWidth={20}>
          {clean(data.labelSubline)}
        </FitText>
        <FitText x={2} y={9.6} size={3.6} maxWidth={14} bold>
          {clean(data.styleCode)}
        </FitText>

        {/* Rango de tallas (arriba-derecha) */}
        <FitText x={41.8} y={3.7} size={2.2} maxWidth={16} anchor="end" bold>
          {clean(data.sizeRange)}
        </FitText>

        {/* Materiales (centro-derecha) */}
        <FitText x={41.8} y={7.1} size={1.7} maxWidth={20} anchor="end">
          {clean(data.materialUpper)}
        </FitText>
        <FitText x={41.8} y={9.0} size={1.7} maxWidth={20} anchor="end">
          {clean(data.materialLining)}
        </FitText>

        {/* Talla grande (foco) */}
        <FitText x={19} y={20} size={14} maxWidth={24} anchor="middle" bold>
          {clean(data.size)}
        </FitText>

        {/* Color */}
        <FitText x={2} y={16} size={2.2} maxWidth={9} bold>
          {clean(data.color)}
        </FitText>

        {/* Código de barras */}
        <g transform={`translate(${barX},${barY})`} shapeRendering="crispEdges" fill="#000">
          {bars.map((b, i) => (
            <rect key={i} x={b.x * barMod} y={0} width={b.width * barMod} height={barH} />
          ))}
        </g>
        <FitText x={barX + barW / 2} y={29.3} size={2.0} maxWidth={barW} anchor="middle" mono>
          {clean(data.barcode)}
        </FitText>

        {/* Marco fino */}
        <rect x="0.2" y="0.2" width="49.6" height="29.6" rx="1.05" fill="none" stroke="#000" strokeWidth="0.2" />
      </g>
    </svg>
  )
}
