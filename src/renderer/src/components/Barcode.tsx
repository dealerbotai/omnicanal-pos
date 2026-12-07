import { code128Bars, ean13Bars, isValidCode128, isValidEan13 } from '../lib/barcode'
import { cn } from '../lib/cn'

export type Symbology = 'auto' | 'ean13' | 'code128'

/**
 * Resuelve qué simbología usar. En 'auto' elige EAN-13 si el código es un
 * EAN-13 válido y, si no, cae a Code 128 (alfanumérico).
 */
function resolveSymbology(code: string, symbology: Symbology): 'ean13' | 'code128' | null {
  const ean = (code || '').replace(/\D/g, '')
  if (symbology === 'ean13') return isValidEan13(ean) ? 'ean13' : null
  if (symbology === 'code128') return isValidCode128(code) ? 'code128' : null
  if (isValidEan13(ean)) return 'ean13'
  if (isValidCode128(code)) return 'code128'
  return null
}

/**
 * Código de barras en SVG (se imprime nítido a cualquier tamaño).
 * Soporta EAN-13 (numérico) y Code 128 (alfanumérico). Si el código no es
 * válido se avisa en lugar de dibujar barras incorrectas.
 */
export function Barcode({
  code,
  height = 54,
  moduleWidth = 2,
  showDigits = true,
  symbology = 'auto',
  className
}: {
  code: string
  height?: number
  moduleWidth?: number
  showDigits?: boolean
  symbology?: Symbology
  className?: string
}) {
  const kind = resolveSymbology(code, symbology)

  if (!kind) {
    return (
      <span className={cn('inline-block text-xs text-danger-ink', className)}>
        Código inválido: {code || '—'}
      </span>
    )
  }

  const ean = (code || '').replace(/\D/g, '')
  const { bars, width } = kind === 'ean13' ? ean13Bars(ean, moduleWidth, height) : code128Bars(code, moduleWidth, height)
  // EAN-13 pide 5 módulos de silencio; Code 128 pide 10 a cada lado.
  const quiet = moduleWidth * (kind === 'ean13' ? 5 : 10)
  const caption = kind === 'ean13' ? ean : code

  return (
    <span className={cn('inline-flex flex-col items-center gap-0.5', className)}>
      <svg
        width={width + quiet * 2}
        height={height}
        viewBox={`0 0 ${width + quiet * 2} ${height}`}
        role="img"
        aria-label={`Código de barras ${caption}`}
        shapeRendering="crispEdges"
      >
        <rect width={width + quiet * 2} height={height} fill="#fff" />
        <g transform={`translate(${quiet},0)`}>
          {bars.map((b, i) => (
            <rect key={i} x={b.x} y={0} width={b.width} height={height} fill="#000" />
          ))}
        </g>
      </svg>
      {showDigits ? (
        <span className="font-mono text-[10px] tracking-[0.25em] text-black nums">{caption}</span>
      ) : null}
    </span>
  )
}
